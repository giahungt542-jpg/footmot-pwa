/* FOOTMOT Newsroom local draft storage.
 * Device-local only. Corrupt stores are never silently replaced.
 */
(function(root){
 'use strict';
 const KEY='footmot_ai_news_drafts_v1', VERSION=1, MAX_DRAFTS=500, MAX_TEXT=12000;
 const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const clean=v=>typeof v==='string'?v.trim():'';
 const validDraft=d=>record(d)&&typeof d.id==='string'&&!!d.id.trim()&&d.id.length<=MAX_TEXT&&
  typeof d.sourceEventId==='string'&&!!d.sourceEventId.trim()&&d.sourceEventId.length<=MAX_TEXT&&
  typeof d.type==='string'&&!!d.type.trim()&&d.type.length<=120&&
  typeof d.headline==='string'&&d.headline.length>0&&d.headline.length<=MAX_TEXT&&
  typeof d.body==='string'&&d.body.length>0&&d.body.length<=MAX_TEXT&&
  typeof d.competition==='string'&&d.competition.length<=MAX_TEXT&&
  (d.matchId===null||(typeof d.matchId==='string'&&d.matchId.length<=MAX_TEXT))&&
  (d.priority==='high'||d.priority==='normal')&&
  (d.status==='DRAFT'||d.status==='EDITED')&&typeof d.updatedAt==='string'&&Number.isFinite(Date.parse(d.updatedAt));
 function create(storage){
  let store=storage;
  if(storage===undefined){try{store=root.localStorage;}catch(error){store=null;}}
  function read(){
   if(!store)return {ok:false,error:'Bộ nhớ cục bộ không khả dụng.',drafts:[]};
   let raw;
   try{raw=store.getItem(KEY)}catch(error){return {ok:false,error:'Không đọc được bộ nhớ bản nháp.',drafts:[]};}
   if(raw===null)return {ok:true,exists:false,drafts:[]};
   let data;
   try{data=JSON.parse(raw)}catch(error){return {ok:false,corrupt:true,error:'Dữ liệu bản nháp bị lỗi định dạng; không ghi đè để tránh mất dữ liệu.',drafts:[]};}
   if(!record(data)||data.version!==VERSION||!Array.isArray(data.drafts)||data.drafts.length>MAX_DRAFTS||!data.drafts.every(validDraft)){
    return {ok:false,corrupt:true,error:'Cấu trúc bản nháp không hợp lệ; dữ liệu gốc được giữ nguyên.',drafts:[]};
   }
   const ids=new Set();
   for(const draft of data.drafts){if(ids.has(draft.id))return {ok:false,corrupt:true,error:'Phát hiện ID bản nháp trùng; dữ liệu gốc được giữ nguyên.',drafts:[]};ids.add(draft.id);}
   return {ok:true,exists:true,drafts:data.drafts.map(d=>({...d}))};
  }
  function write(drafts){
   if(!store)return {ok:false,error:'Bộ nhớ cục bộ không khả dụng.'};
   if(!Array.isArray(drafts)||drafts.length>MAX_DRAFTS||!drafts.every(validDraft))return {ok:false,error:'Bản nháp không hợp lệ; chưa lưu.'};
   try{
    const payload=JSON.stringify({version:VERSION,drafts});
    store.setItem(KEY,payload);
    if(store.getItem(KEY)!==payload)return {ok:false,error:'Kiểm tra sau lưu không khớp; hãy kiểm tra bộ nhớ bản nháp.'};
    return {ok:true};
   }catch(error){return {ok:false,error:'Không lưu được bản nháp. Hãy kiểm tra dung lượng bộ nhớ.'};}
  }
  function syncGenerated(generated){
   const current=read();if(!current.ok)return current;
   const drafts=current.drafts.slice(),ids=new Set(drafts.map(d=>d.id));
   for(const item of Array.isArray(generated)?generated:[]){
    if(!record(item)||typeof item.id!=='string'||ids.has(item.id))continue;
    const d={id:item.id,sourceEventId:clean(item.sourceEventId),type:clean(item.type),
     headline:clean(item.headline),body:clean(item.body),competition:clean(item.competition),
     matchId:typeof item.matchId==='string'?item.matchId:null,priority:item.priority==='high'?'high':'normal',
     status:'DRAFT',updatedAt:new Date().toISOString()};
    if(validDraft(d)){drafts.unshift(d);ids.add(d.id);}
   }
   if(drafts.length>MAX_DRAFTS)return {ok:false,error:'Đã đạt giới hạn bản nháp; chưa thay đổi dữ liệu.',drafts:current.drafts};
   if(drafts.length===current.drafts.length)return {...current};
   const saved=write(drafts);return saved.ok?{ok:true,exists:true,drafts}: {...saved,drafts:current.drafts};
  }
  function save(id,headline,body){
   const current=read();if(!current.ok)return current;
   const index=current.drafts.findIndex(d=>d.id===id);if(index<0)return {ok:false,error:'Không tìm thấy bản nháp cần sửa.'};
   headline=clean(headline);body=clean(body);
   if(!headline||!body||headline.length>MAX_TEXT||body.length>MAX_TEXT)return {ok:false,error:'Tiêu đề và nội dung phải có dữ liệu, tối đa 12.000 ký tự mỗi trường.'};
   const drafts=current.drafts.slice();drafts[index]={...drafts[index],headline,body,status:'EDITED',updatedAt:new Date().toISOString()};
   const result=write(drafts);return result.ok?{ok:true,drafts}:result;
  }
  function remove(id){
   const current=read();if(!current.ok)return current;
   if(!current.drafts.some(d=>d.id===id))return {ok:false,error:'Không tìm thấy bản nháp.'};
   const result=write(current.drafts.filter(d=>d.id!==id));return result.ok?{ok:true,drafts:current.drafts.filter(d=>d.id!==id)}:result;
  }
  return Object.freeze({read,syncGenerated,save,remove});
 }
 const api=Object.freeze({create,validDraft,KEY});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTNewsStorage=api;
})(typeof globalThis!=='undefined'?globalThis:this);
