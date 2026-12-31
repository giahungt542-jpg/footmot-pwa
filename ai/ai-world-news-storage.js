/* FOOTMOT Newsroom local draft storage.
 * Device-local only. Corrupt stores are never silently replaced.
 * Version 2 keeps deletion tombstones so generated drafts do not reappear.
 */
(function(root){
 'use strict';
 const KEY='footmot_ai_news_drafts_v1', VERSION=2, MAX_DRAFTS=500, MAX_REMOVED=5000, MAX_TEXT=12000;
 const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const clean=v=>typeof v==='string'?v.trim():'';
 const validDraft=d=>record(d)&&typeof d.id==='string'&&!!d.id.trim()&&d.id.length<=MAX_TEXT&&
  typeof d.sourceEventId==='string'&&!!d.sourceEventId.trim()&&d.sourceEventId.length<=MAX_TEXT&&
  typeof d.type==='string'&&!!d.type.trim()&&d.type.length<=120&&
  typeof d.headline==='string'&&d.headline.length>0&&d.headline.length<=MAX_TEXT&&
  typeof d.body==='string'&&d.body.length>0&&d.body.length<=MAX_TEXT&&
  typeof d.competition==='string'&&d.competition.length<=MAX_TEXT&&
  (d.round===undefined||(typeof d.round==='string'&&d.round.length<=MAX_TEXT))&&
  (d.matchId===null||(typeof d.matchId==='string'&&d.matchId.length<=MAX_TEXT))&&
  (d.priority==='high'||d.priority==='normal')&&
  (d.status==='DRAFT'||d.status==='EDITED')&&
  (d.sourceFingerprint===undefined||(typeof d.sourceFingerprint==='string'&&d.sourceFingerprint.length<=64))&&
  (d.sourceChanged===undefined||typeof d.sourceChanged==='boolean')&&
  (d.sourceUnavailable===undefined||typeof d.sourceUnavailable==='boolean')&&
  typeof d.updatedAt==='string'&&Number.isFinite(Date.parse(d.updatedAt));
 function create(storage){
  let store=storage;
  if(storage===undefined){try{store=root.localStorage;}catch(error){store=null;}}
  function read(){
   if(!store)return {ok:false,error:'Bộ nhớ cục bộ không khả dụng.',drafts:[],removedIds:[]};
   let raw;
   try{raw=store.getItem(KEY)}catch(error){return {ok:false,error:'Không đọc được bộ nhớ bản nháp.',drafts:[],removedIds:[]};}
   if(raw===null)return {ok:true,exists:false,drafts:[],removedIds:[]};
   let data;
   try{data=JSON.parse(raw)}catch(error){return {ok:false,corrupt:true,error:'Dữ liệu bản nháp bị lỗi định dạng; không ghi đè để tránh mất dữ liệu.',drafts:[],removedIds:[]};}
   if(!record(data)||(data.version!==1&&data.version!==VERSION)||!Array.isArray(data.drafts)||data.drafts.length>MAX_DRAFTS||!data.drafts.every(validDraft)){
    return {ok:false,corrupt:true,error:'Cấu trúc bản nháp không hợp lệ; dữ liệu gốc được giữ nguyên.',drafts:[],removedIds:[]};
   }
   const removedIds=data.version===1?[]:data.removedIds;
   if(!Array.isArray(removedIds)||removedIds.length>MAX_REMOVED||!removedIds.every(id=>typeof id==='string'&&!!id.trim()&&id.length<=MAX_TEXT)){
    return {ok:false,corrupt:true,error:'Danh sách bản nháp đã xoá không hợp lệ; dữ liệu gốc được giữ nguyên.',drafts:[],removedIds:[]};
   }
   const ids=new Set(),removed=new Set();
   for(const id of removedIds){if(removed.has(id))return {ok:false,corrupt:true,error:'Phát hiện ID xoá trùng; dữ liệu gốc được giữ nguyên.',drafts:[],removedIds:[]};removed.add(id);}
   for(const draft of data.drafts){if(ids.has(draft.id)||removed.has(draft.id))return {ok:false,corrupt:true,error:'ID bản nháp bị trùng hoặc xung đột với danh sách đã xoá; dữ liệu gốc được giữ nguyên.',drafts:[],removedIds:[]};ids.add(draft.id);}
   return {ok:true,exists:true,drafts:data.drafts.map(d=>({...d,round:typeof d.round==='string'?d.round:''})),removedIds:Array.from(removed)};
  }
  function write(drafts,removedIds){
   if(!store)return {ok:false,error:'Bộ nhớ cục bộ không khả dụng.'};
   if(!Array.isArray(drafts)||drafts.length>MAX_DRAFTS||!drafts.every(validDraft)||
      !Array.isArray(removedIds)||removedIds.length>MAX_REMOVED||!removedIds.every(id=>typeof id==='string'&&!!id.trim()&&id.length<=MAX_TEXT))return {ok:false,error:'Bản nháp hoặc lịch sử xoá không hợp lệ; chưa lưu.'};
   try{
    const payload=JSON.stringify({version:VERSION,drafts,removedIds});
    store.setItem(KEY,payload);
    if(store.getItem(KEY)!==payload)return {ok:false,error:'Kiểm tra sau lưu không khớp; hãy kiểm tra bộ nhớ bản nháp.'};
    return {ok:true};
   }catch(error){return {ok:false,error:'Không lưu được bản nháp. Hãy kiểm tra dung lượng bộ nhớ.'};}
  }
  function sourceFingerprint(item){
   const payload=JSON.stringify({
    sourceEventId:clean(item.sourceEventId),type:clean(item.type),
    headline:clean(item.headline),body:clean(item.body),competition:clean(item.competition),
    round:clean(item.round),matchId:typeof item.matchId==='string'?item.matchId:null,
    priority:item.priority==='high'?'high':'normal'
   });
   // FNV-1a is used only as a compact change marker, never as a security hash.
   let hash=2166136261;
   for(let i=0;i<payload.length;i++){hash^=payload.charCodeAt(i);hash=Math.imul(hash,16777619);}
   return 'fnv1a-'+(hash>>>0).toString(16).padStart(8,'0');
  }
  function normalizedSource(item,fingerprint){
   return {
    sourceEventId:clean(item.sourceEventId),type:clean(item.type),
    headline:clean(item.headline),body:clean(item.body),competition:clean(item.competition),
    round:clean(item.round),matchId:typeof item.matchId==='string'?item.matchId:null,
    priority:item.priority==='high'?'high':'normal',sourceFingerprint:fingerprint
   };
  }
  function syncGenerated(generated){
   const current=read();if(!current.ok)return current;
   if(!Array.isArray(generated))return {
    ok:false,error:'Danh sách sự kiện nguồn không hợp lệ; bản nháp hiện có được giữ nguyên.',
    drafts:current.drafts,removedIds:current.removedIds
   };
   const drafts=current.drafts.slice(),removed=new Set(current.removedIds);
   const sourceIds=new Set(),processedIds=new Set();
   let changed=false,added=0;
   const now=()=>new Date().toISOString();
   for(const item of generated){
    if(!record(item)||typeof item.id!=='string'||!item.id.trim()||
       typeof item.sourceEventId!=='string'||!item.sourceEventId.trim()||
       processedIds.has(item.id))continue;
    processedIds.add(item.id);
    const sourceEventId=clean(item.sourceEventId);
    sourceIds.add(sourceEventId);
    if(removed.has(item.id))continue;
    const fingerprint=sourceFingerprint(item);
    const source=normalizedSource(item,fingerprint);
    const index=drafts.findIndex(d=>d.id===item.id);
    if(index<0){
     const draft={id:item.id,...source,status:'DRAFT',sourceChanged:false,
      sourceUnavailable:false,updatedAt:now()};
     if(validDraft(draft)){drafts.unshift(draft);added++;changed=true;}
     continue;
    }
    const existing=drafts[index];
    // A stable draft ID must never be rebound to a different source event.
    if(existing.sourceEventId!==sourceEventId)continue;
    let next;
    if(existing.status==='EDITED'){
     // Preserve editorial work. Track source changes without replacing the user's text.
     const baseline=typeof existing.sourceFingerprint==='string'
      ?existing.sourceFingerprint:fingerprint;
     next={...existing,sourceFingerprint:baseline,
      sourceChanged:baseline!==fingerprint,sourceUnavailable:false};
    }else{
     // Generated-only drafts follow replayed/updated match data automatically.
     const contentChanged=existing.headline!==source.headline||existing.body!==source.body||
      existing.type!==source.type||existing.competition!==source.competition||
      (existing.round||'')!==source.round||existing.matchId!==source.matchId||
      existing.priority!==source.priority||existing.sourceFingerprint!==fingerprint||
      existing.sourceUnavailable===true||existing.sourceChanged===true;
     next={...existing,...source,status:'DRAFT',sourceChanged:false,sourceUnavailable:false,
      ...(contentChanged?{updatedAt:now()}:{})};
    }
    if(JSON.stringify(next)!==JSON.stringify(existing)){
     drafts[index]=next;
     changed=true;
    }
   }
   // Retain old drafts and editorial decisions, but make missing source records visible.
   for(let i=0;i<drafts.length;i++){
    const draft=drafts[i],unavailable=!sourceIds.has(draft.sourceEventId);
    if(Boolean(draft.sourceUnavailable)!==unavailable){
     drafts[i]={...draft,sourceUnavailable:unavailable};
     changed=true;
    }
   }
   if(drafts.length>MAX_DRAFTS)return {ok:false,error:'Đã đạt giới hạn bản nháp; chưa thay đổi dữ liệu.',drafts:current.drafts,removedIds:current.removedIds};
   if(!changed&&current.exists)return {...current};
   const saved=write(drafts,current.removedIds);
   return saved.ok?{ok:true,exists:true,drafts,removedIds:current.removedIds,added}
    :{...saved,drafts:current.drafts,removedIds:current.removedIds};
  }
  function save(id,headline,body){
   const current=read();if(!current.ok)return current;
   const index=current.drafts.findIndex(d=>d.id===id);if(index<0)return {ok:false,error:'Không tìm thấy bản nháp cần sửa.'};
   headline=clean(headline);body=clean(body);
   if(!headline||!body||headline.length>MAX_TEXT||body.length>MAX_TEXT)return {ok:false,error:'Tiêu đề và nội dung phải có dữ liệu, tối đa 12.000 ký tự mỗi trường.'};
   const drafts=current.drafts.slice();drafts[index]={...drafts[index],headline,body,status:'EDITED',updatedAt:new Date().toISOString()};
   const result=write(drafts,current.removedIds);return result.ok?{ok:true,drafts,removedIds:current.removedIds}:result;
  }
  function remove(id){
   const current=read();if(!current.ok)return current;
   if(!current.drafts.some(d=>d.id===id))return {ok:false,error:'Không tìm thấy bản nháp.'};
   if(current.removedIds.length>=MAX_REMOVED)return {ok:false,error:'Đã đạt giới hạn lịch sử xoá; chưa thay đổi dữ liệu.'};
   const drafts=current.drafts.filter(d=>d.id!==id),removedIds=[...current.removedIds,id];
   const result=write(drafts,removedIds);return result.ok?{ok:true,drafts,removedIds}:result;
  }
  return Object.freeze({read,syncGenerated,save,remove});
 }
 const api=Object.freeze({create,validDraft,KEY});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTNewsStorage=api;
})(typeof globalThis!=='undefined'?globalThis:this);
