'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Storage=require('../ai/ai-world-news-storage.js');
function memory(initial=null,fail=false){
 let value=initial;
 return {getItem(){return value;},setItem(key,next){if(fail)throw new Error('quota');value=next;},raw(){return value;}};
}
const event={id:'news:event-1',sourceEventId:'event-1',type:'match_result',headline:'North thắng',body:'North 2–0 South.',competition:'League',round:'Vòng 8',matchId:'m1',priority:'normal',status:'DRAFT'};
test('Newsroom draft storage starts empty and refreshes generated-only drafts when their source changes',()=>{
 const db=memory(),api=Storage.create(db);
 assert.deepEqual(api.read().drafts,[]);
 const first=api.syncGenerated([event]);assert.equal(first.ok,true);assert.equal(first.drafts.length,1);
 const second=api.syncGenerated([{...event,headline:'Regenerated headline'}]);
  assert.equal(second.drafts.length,1);assert.equal(second.drafts[0].headline,'Regenerated headline');
  assert.equal(second.drafts[0].sourceChanged,false);
  assert.equal(second.drafts[0].sourceUnavailable,false);
});
test('Newsroom edits survive generated refresh and can be recovered after reload',()=>{
 const db=memory(),api=Storage.create(db);api.syncGenerated([event]);
 const saved=api.save(event.id,'Tiêu đề đã sửa','Nội dung biên tập');
 assert.equal(saved.ok,true);assert.equal(saved.drafts[0].status,'EDITED');
 const reopened=Storage.create(db).read();
 assert.equal(reopened.drafts[0].headline,'Tiêu đề đã sửa');
 assert.equal(reopened.drafts[0].body,'Nội dung biên tập');
 assert.equal(reopened.drafts[0].round,'Vòng 8');
 assert.equal(Storage.create(db).syncGenerated([event]).drafts[0].headline,'Tiêu đề đã sửa');
});
test('Newsroom storage refuses malformed, duplicate, or oversized stores without overwriting',()=>{
 for(const raw of ['{bad json',JSON.stringify({version:2,drafts:[]}),JSON.stringify({version:1,drafts:[{...event,updatedAt:'bad'}]}),JSON.stringify({version:1,drafts:[{...event,updatedAt:new Date().toISOString()},{...event,updatedAt:new Date().toISOString()}]})]){
  const db=memory(raw),api=Storage.create(db);const result=api.syncGenerated([event]);
  assert.equal(result.ok,false);assert.equal(db.raw(),raw);
 }
});
test('Newsroom storage rejects malformed metadata fields without overwriting the original store',()=>{
 for(const patch of [
  {sourceEventId:''},{type:''},{competition:42},{matchId:42},{priority:'urgent'},{id:' '}
 ]){
  const malformed={...event,...patch,updatedAt:new Date().toISOString()};
  const raw=JSON.stringify({version:1,drafts:[malformed]});
  const db=memory(raw),result=Storage.create(db).syncGenerated([event]);
  assert.equal(result.ok,false);
  assert.equal(db.raw(),raw);
 }
});

test('Newsroom storage reports read and quota failures without claiming a save',()=>{
 const db=memory(null,true),api=Storage.create(db);api.syncGenerated([event]);
 assert.equal(api.save(event.id,'Edited','Body').ok,false);
 const broken={getItem(){throw new Error('blocked');},setItem(){throw new Error('should not write');}};
 assert.equal(Storage.create(broken).syncGenerated([event]).ok,false);
});
test('Newsroom draft deletion is explicit and leaves unrelated drafts intact',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event,{...event,id:'news:event-2',sourceEventId:'event-2'}]);
 const result=api.remove(event.id);assert.equal(result.ok,true);
 assert.deepEqual(result.drafts.map(x=>x.id),['news:event-2']);
});

test('Newsroom storage verifies writes by reading the exact payload back',()=>{
 const silent={getItem(){return null;},setItem(){return undefined;}};
 const result=Storage.create(silent).syncGenerated([event]);
 assert.equal(result.ok,false);
 assert.match(result.error,/Kiểm tra sau lưu/);
});

test('Newsroom UI keeps unsaved form contents visible when save or delete fails',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 const save=ui.slice(ui.indexOf("host.querySelectorAll('[data-news-save]')"),ui.indexOf("host.querySelectorAll('[data-news-delete]')"));
 const remove=ui.slice(ui.indexOf("host.querySelectorAll('[data-news-delete]')"),ui.indexOf("document.getElementById('ao-refresh')"));
 assert.match(save,/if\(!result\.ok\)\{window\.alert\([\s\S]*?\);return;\}/);
 assert.match(remove,/if\(!result\.ok\)\{window\.alert\([\s\S]*?\);return;\}/);
 assert.doesNotMatch(ui,/CSS\.escape/);
 assert.match(ui,/field=>field\.dataset\.newsTitle===id/);
 assert.match(ui,/field=>field\.dataset\.newsBody===id/);
 assert.match(ui,/\.ao-news-field\{[^}]*box-sizing:border-box/);
 assert.match(ui,/\.ao-news-body\{min-height:110px;resize:vertical/);
 assert.match(ui,/class="ao-news-field ao-news-body"/);
});

test('Newsroom deleted drafts stay deleted when the same event is generated again',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event]);
 const removed=api.remove(event.id);
 assert.equal(removed.ok,true);
 assert.deepEqual(removed.removedIds,[event.id]);
 const refreshed=Storage.create(db).syncGenerated([event]);
 assert.equal(refreshed.ok,true);
 assert.equal(refreshed.drafts.length,0);
 assert.deepEqual(refreshed.removedIds,[event.id]);
 assert.equal(JSON.parse(db.raw()).version,2);
});

test('Newsroom upgrades valid version 1 stores when a new draft is added',()=>{
 const {round:_legacyRound,...legacyDraft}=event;
 const legacy={version:1,drafts:[{...legacyDraft,updatedAt:new Date().toISOString()}]};
 const db=memory(JSON.stringify(legacy)),api=Storage.create(db);
 const result=api.syncGenerated([{...event,id:'news:event-2',sourceEventId:'event-2'}]);
 assert.equal(result.ok,true);
 assert.equal(result.drafts.length,2);
 assert.equal(result.drafts.find(d=>d.id===event.id).round,'');
 assert.equal(result.drafts.find(d=>d.id==='news:event-2').round,'Vòng 8');
 assert.equal(JSON.parse(db.raw()).version,2);
 assert.deepEqual(JSON.parse(db.raw()).removedIds,[]);
});

test('Newsroom keeps optional round metadata backwards-compatible with older draft rows',()=>{
 const {round:_round,...legacyDraft}=event;
 const raw=JSON.stringify({version:2,drafts:[{...legacyDraft,updatedAt:new Date().toISOString()}],removedIds:[]});
 const db=memory(raw),api=Storage.create(db);
 const result=api.syncGenerated([{...event,id:'news:event-2',sourceEventId:'event-2'}]);
 assert.equal(result.ok,true);
 assert.equal(result.drafts.find(d=>d.id===event.id).round,'');
 assert.equal(result.drafts.find(d=>d.id==='news:event-2').round,'Vòng 8');
});

test('generated Newsroom drafts refresh when a saved match is replayed with new source data',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event]);
 const replayed={...event,headline:'South thắng',body:'South 3–1 North.',competition:'Cup',round:'Bán kết'};
 const result=api.syncGenerated([replayed]);
 assert.equal(result.ok,true);
 assert.equal(result.drafts[0].headline,'South thắng');
 assert.equal(result.drafts[0].body,'South 3–1 North.');
 assert.equal(result.drafts[0].competition,'Cup');
 assert.equal(result.drafts[0].round,'Bán kết');
 assert.equal(result.drafts[0].status,'DRAFT');
 assert.equal(result.drafts[0].sourceChanged,false);
 assert.equal(result.drafts[0].sourceUnavailable,false);
});

test('edited Newsroom drafts are preserved and flagged when the source match changes',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event]);
 api.save(event.id,'Biên tập riêng','Nội dung do người dùng viết');
 const before=api.read().drafts[0].sourceFingerprint;
 const result=api.syncGenerated([{...event,headline:'Kết quả mới',body:'Tỷ số đã thay đổi.'}]);
 const draft=result.drafts[0];
 assert.equal(draft.headline,'Biên tập riêng');
 assert.equal(draft.body,'Nội dung do người dùng viết');
 assert.equal(draft.status,'EDITED');
 assert.equal(draft.sourceFingerprint,before);
 assert.equal(draft.sourceChanged,true);
 assert.equal(draft.sourceUnavailable,false);
});

test('Newsroom drafts remain available but are marked when their source event disappears',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event]);
 api.save(event.id,'Bản biên tập','Nội dung được giữ lại');
 const missing=api.syncGenerated([]);
 assert.equal(missing.ok,true);
 assert.equal(missing.drafts.length,1);
 assert.equal(missing.drafts[0].sourceUnavailable,true);
 assert.equal(missing.drafts[0].headline,'Bản biên tập');
 const restored=api.syncGenerated([event]);
 assert.equal(restored.ok,true);
 assert.equal(restored.drafts[0].sourceUnavailable,false);
 assert.equal(restored.drafts[0].sourceChanged,false);
});

test('legacy edited drafts without source fingerprints are backfilled without losing editorial text',()=>{
 const legacyDraft={...event,headline:'Tiêu đề đã biên tập từ bản cũ',body:'Nội dung đã biên tập từ bản cũ',status:'EDITED',updatedAt:new Date().toISOString()};
 const legacy={version:2,drafts:[legacyDraft],removedIds:[]};
 const db=memory(JSON.stringify(legacy)),api=Storage.create(db);
 const result=api.syncGenerated([event]);
 assert.equal(result.ok,true);
 assert.equal(result.drafts[0].headline,legacyDraft.headline);
 assert.equal(result.drafts[0].body,legacyDraft.body);
 assert.equal(result.drafts[0].status,'EDITED');
 assert.equal(typeof result.drafts[0].sourceFingerprint,'string');
 assert.equal(result.drafts[0].sourceUnavailable,false);
 assert.equal(result.drafts[0].sourceChanged,false);
});

test('Newsroom UI explains missing or changed source data without removing saved drafts',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/n\.sourceUnavailable/);
 assert.match(ui,/n\.sourceChanged/);
 assert.match(ui,/Bản nháp được giữ nguyên/);
 assert.match(ui,/Nội dung biên tập được giữ nguyên/);
});

test('Newsroom storage refuses invalid source snapshots without marking saved drafts unavailable',()=>{
 const db=memory(),api=Storage.create(db);
 api.syncGenerated([event]);
 for(const invalid of [null,undefined,{},'not-an-array']){
  const result=api.syncGenerated(invalid);
  assert.equal(result.ok,false);
  assert.equal(result.drafts.length,1);
  assert.equal(result.drafts[0].sourceUnavailable,false);
  assert.equal(result.drafts[0].headline,event.headline);
 }
 assert.equal(JSON.parse(db.raw()).drafts[0].sourceUnavailable,false);
});

test('Newsroom UI passes a missing generator as invalid input rather than an empty event list',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
  assert.match(ui,/const newsroomEvents=\[\.\.\.worldEvents,\.\.\.intelligenceInsights,\.\.\.formStorylines\]/);
  assert.match(ui,/syncGenerated\(window\.FOOTMOTNewsroom\?window\.FOOTMOTNewsroom\.generate\(newsroomEvents\):null\)/);
});
