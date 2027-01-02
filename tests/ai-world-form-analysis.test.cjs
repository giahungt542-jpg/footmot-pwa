'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Form=require('../ai/ai-world-form-analysis.js');
const Newsroom=require('../ai/ai-world-news.js');
const Storage=require('../ai/ai-world-news-storage.js');

function memory(initial=null){
 let value=initial;
 return {getItem(){return value;},setItem(key,next){value=next;},raw(){return value;}};
}

function match(id,home,away,scoreHome,scoreAway,competition='League One',round=''){
 return {id,home,away,scoreHome,scoreAway,competition,round};
}

test('AI World detects consecutive wins and clean sheets with exact match evidence',()=>{
 const history=[
  match('m1','North FC','South FC',2,0,'League One','Vòng 1'),
  match('m2','North FC','East FC',1,0,'League One','Vòng 2'),
  match('m3','West FC','North FC',0,3,'League One','Vòng 3')
 ];
 const before=JSON.stringify(history);
 const result=Form.analyze({matchHistory:history});
 const north=result.storylines.filter(x=>x.team==='North FC');
 const wins=north.find(x=>x.trendType==='winning_streak');
 const clean=north.find(x=>x.trendType==='clean_sheet_run');
 assert.equal(wins.runLength,3);
 assert.deepEqual(wins.sampleMatchIds,['m1','m2','m3']);
 assert.equal(wins.matchId,'m3');
 assert.equal(clean.runLength,3);
 assert.equal(result.coverage.validMatches,3);
 assert.equal(result.mode,'read-only');
 assert.equal(JSON.stringify(history),before);
});

test('AI World keeps competition histories separate instead of combining streaks',()=>{
 const result=Form.analyze({matchHistory:[
  match('a1','North FC','South FC',2,0,'League One'),
  match('a2','North FC','East FC',1,0,'League One'),
  match('b1','North FC','West FC',2,0,'Cup One'),
  match('b2','North FC','South FC',1,0,'Cup One')
 ]});
 assert.equal(result.storylines.filter(x=>x.team==='North FC'&&x.trendType==='winning_streak').length,0);
});

test('AI World distinguishes unbeaten, winless and losing runs',()=>{
 const unbeaten=Form.analyze({matchHistory:[
  match('u1','North FC','A',1,0),match('u2','North FC','B',0,0),
  match('u3','North FC','C',2,0),match('u4','North FC','D',1,1)
 ]}).storylines.find(x=>x.team==='North FC');
 assert.equal(unbeaten.trendType,'unbeaten_run');
 assert.equal(unbeaten.runLength,4);
 const winless=Form.analyze({matchHistory:[
  match('w1','North FC','A',0,0),match('w2','North FC','B',0,1),
  match('w3','North FC','C',0,0),match('w4','North FC','D',0,2)
 ]}).storylines.find(x=>x.team==='North FC');
 assert.equal(winless.trendType,'winless_run');
 assert.equal(winless.runLength,4);
 const losing=Form.analyze({matchHistory:[
  match('l1','North FC','A',0,1),match('l2','North FC','B',1,2),
  match('l3','North FC','C',0,3)
 ]}).storylines.find(x=>x.team==='North FC');
 assert.equal(losing.trendType,'losing_streak');
 assert.equal(losing.runLength,3);
});

test('AI World does not create streaks below the threshold or across a broken run',()=>{
 const result=Form.analyze({matchHistory:[
  match('m1','North FC','A',2,0),
  match('m2','North FC','B',1,0),
  match('m3','North FC','C',0,1),
  match('m4','North FC','D',2,0)
 ]});
 assert.equal(result.storylines.filter(x=>x.team==='North FC'&&x.trendType==='winning_streak').length,0);
});

test('AI World suppresses duplicate match IDs and skips malformed or incomplete records',()=>{
 const result=Form.analyze({matchHistory:[
  match('duplicate','North FC','A',1,0),
  match('duplicate','North FC','B',2,0),
  match('bad-score','North FC','C',null,0),
  null,
  match('valid-1','North FC','D',1,0),
  match('valid-2','North FC','E',1,0)
 ]});
 assert.equal(result.coverage.duplicateMatches,2);
 assert.equal(result.coverage.invalidMatches,2);
 assert.equal(result.coverage.validMatches,2);
 assert.equal(result.storylines.length,0);
});

test('AI World storyline IDs stay stable while latest-match evidence refreshes',()=>{
 const first=Form.analyze({matchHistory:[
  match('m1','North FC','A',1,0),match('m2','North FC','B',2,0),match('m3','North FC','C',3,0)
 ]}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 const second=Form.analyze({matchHistory:[
  match('m1','North FC','A',1,0),match('m2','North FC','B',2,0),match('m3','North FC','C',3,0),match('m4','North FC','D',1,0)
 ]}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 assert.equal(first.id,second.id);
 assert.equal(first.runLength,3);
 assert.equal(second.runLength,4);
 assert.equal(second.matchId,'m4');
});

test('AI World assigns a new stable identity when the same trend restarts after a break',()=>{
 const firstHistory=[
  match('m1','North FC','A',1,0),match('m2','North FC','B',2,0),match('m3','North FC','C',3,0)
 ];
 const first=Form.analyze({matchHistory:firstHistory}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 const restarted=Form.analyze({matchHistory:[
  ...firstHistory,
  match('m4','North FC','D',0,1),
  match('m5','North FC','E',1,0),match('m6','North FC','F',2,0),match('m7','North FC','G',3,0)
 ]}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 assert.ok(first);
 assert.ok(restarted);
 assert.notEqual(restarted.id,first.id);
 assert.equal(restarted.runLength,3);
 assert.deepEqual(restarted.sampleMatchIds,['m5','m6','m7']);
});

test('Newsroom can save a new trend after an earlier trend draft was removed',()=>{
 const firstHistory=[
  match('m1','North FC','A',1,0),match('m2','North FC','B',2,0),match('m3','North FC','C',3,0)
 ];
 const firstStory=Form.analyze({matchHistory:firstHistory}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 const restartedStory=Form.analyze({matchHistory:[
  ...firstHistory,
  match('m4','North FC','D',0,1),
  match('m5','North FC','E',1,0),match('m6','North FC','F',2,0),match('m7','North FC','G',3,0)
 ]}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 const db=memory(),storage=Storage.create(db);
 const [firstDraft]=Newsroom.generate([firstStory]);
 const saved=storage.syncGenerated([firstDraft]);
 assert.equal(saved.ok,true);
 assert.equal(storage.remove(firstDraft.id).ok,true);
 const [newDraft]=Newsroom.generate([restartedStory]);
 assert.notEqual(newDraft.id,firstDraft.id);
 const refreshed=Storage.create(db).syncGenerated([newDraft]);
 assert.equal(refreshed.ok,true);
 assert.equal(refreshed.drafts.length,1);
 assert.equal(refreshed.drafts[0].id,newDraft.id);
});

test('Newsroom creates a grounded draft for a validated team-form storyline',()=>{
 const story=Form.analyze({matchHistory:[
  match('m1','North FC','A',1,0),match('m2','North FC','B',2,0),match('m3','North FC','C',3,0)
 ]}).storylines.find(x=>x.team==='North FC'&&x.trendType==='winning_streak');
 const [draft]=Newsroom.generate([story]);
 assert.equal(draft.sourceEventId,story.id);
 assert.equal(draft.headline,story.title);
 assert.match(draft.body,/không phải dự đoán kết quả tương lai/);
 assert.equal(draft.matchId,'m3');
});

test('Newsroom rejects malformed team-form storylines',()=>{
 assert.deepEqual(Newsroom.generate([
  {id:'bad',type:'team_trend',team:'North FC',competition:'League',summary:'Bad',runLength:2},
  {id:'bad-score',type:'team_trend',team:'North FC',competition:'League',summary:'Bad',runLength:'3'}
 ]),[]);
});

test('application shell and service worker include and precache the World Form Analysis module',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const sw=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
 assert.match(html,/<script src="ai\/ai-world-form-analysis\.js"><\/script>/);
 assert.match(sw,/'ai\/ai-world-form-analysis\.js'/);
 assert.match(sw,/footmot-v30/);
 assert.match(sw,/'ai\/ai-roster-depth\.js'/);
 assert.match(sw,/'ai\\/ai-manager-career-season\\.js'/);
});
