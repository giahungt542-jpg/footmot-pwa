/* FOOTMOT AI Task Center
 * Creates advisory tasks from factual AI World events.
 * Status is stored separately; approving or completing a task never mutates core football data.
 */
(function(root){
 'use strict';
 const KEY='footmot_ai_tasks_v1';
 const VALID=new Set(['NEW','APPROVED','REJECTED','COMPLETED','IGNORED']);
 const TRANSITIONS=Object.freeze({
  NEW:new Set(['APPROVED','REJECTED','IGNORED']),
  APPROVED:new Set(['COMPLETED','REJECTED','IGNORED']),
  REJECTED:new Set(),
  COMPLETED:new Set(),
  IGNORED:new Set()
 });
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 function canTransition(from,to){
  return from===to ? VALID.has(from) : !!TRANSITIONS[from]?.has(to);
 }
 function build(events){
  const out=[];
  for(const e of Array.isArray(events)?events:[]){
   if(!e||typeof e.id!=='string'||!e.id.trim()) continue;
   const detail=typeof e.summary==='string'?e.summary:'';
   const source={matchId:typeof e.matchId==='string'&&e.matchId.trim()?e.matchId.trim():null,competition:typeof e.competition==='string'?e.competition.trim():'',round:typeof e.round==='string'?e.round.trim():''};
   if(e.type==='red_card') out.push({id:'task:'+e.id,type:'review_discipline',priority:'high',title:'Rà soát trận đấu có thẻ đỏ',detail,sourceEventId:e.id,createdFrom:'match-history',...source});
   if(e.type==='hat_trick') out.push({id:'task:'+e.id,type:'review_player_performance',priority:'high',title:'Đánh giá màn trình diễn lập hat-trick',detail,sourceEventId:e.id,createdFrom:'match-history',...source});
   if(e.type==='trait_spotlight') out.push({id:'task:'+e.id,type:'review_player_performance',priority:'normal',title:'Đánh giá đóng góp từ trait cầu thủ',detail,sourceEventId:e.id,createdFrom:'match-history',...source});
  }
  return out;
 }
 function load(){
  let raw;
  try{raw=localStorage.getItem(KEY);}
  catch(error){return {ok:false,error:'Không đọc được bộ nhớ tác vụ: '+String(error&&error.message||error),store:Object.create(null)};}
  if(raw==null)return {ok:true,store:Object.create(null)};
  let parsed;
  try{parsed=JSON.parse(raw);}
  catch(_){return {ok:false,error:'Dữ liệu tác vụ bị lỗi định dạng; không ghi đè để tránh mất dữ liệu.',store:Object.create(null)};}
  if(!isRecord(parsed))return {ok:false,error:'Cấu trúc bộ nhớ tác vụ không hợp lệ; dữ liệu gốc được giữ nguyên.',store:Object.create(null)};
  const store=Object.create(null);
  for(const [id,t] of Object.entries(parsed)){
   if(!id.startsWith('task:')||!isRecord(t)||t.id!==id||!VALID.has(t.status)||
      typeof t.type!=='string'||typeof t.title!=='string'||typeof t.sourceEventId!=='string'||
      (t.matchId!==undefined&&t.matchId!==null&&typeof t.matchId!=='string')||
      (t.competition!==undefined&&typeof t.competition!=='string')||
      (t.round!==undefined&&typeof t.round!=='string')||
      (t.sourceFingerprint!==undefined&&(typeof t.sourceFingerprint!=='string'||t.sourceFingerprint.length>64))||
      (t.sourceChanged!==undefined&&typeof t.sourceChanged!=='boolean')||
      (t.sourceUnavailable!==undefined&&typeof t.sourceUnavailable!=='boolean')){
    return {ok:false,error:'Có bản ghi tác vụ không hợp lệ; dữ liệu gốc được giữ nguyên để tránh mất dữ liệu.',store:Object.create(null)};
   }
   store[id]={...t,matchId:typeof t.matchId==='string'?t.matchId:null,competition:typeof t.competition==='string'?t.competition:'',round:typeof t.round==='string'?t.round:''};
  }
  return {ok:true,store};
 }
 function read(){return load().store;}
 function tasksArray(store){return Object.values(store);}
 function persist(store){
  const serialized=JSON.stringify(store);
  try{
   localStorage.setItem(KEY,serialized);
   const verified=localStorage.getItem(KEY);
   if(verified!==serialized)return {ok:false,error:'Không xác minh được dữ liệu tác vụ sau khi ghi; hãy kiểm tra bộ nhớ thiết bị.'};
   return {ok:true};
  }catch(e){return {ok:false,error:String(e&&e.message||e)};}
 }
 function sourceFingerprint(task){
  const payload=JSON.stringify({
   sourceEventId:task.sourceEventId,type:task.type,title:task.title,
   detail:task.detail,priority:task.priority,matchId:task.matchId,
   competition:task.competition,round:task.round
  });
  // FNV-1a is a compact source-change marker, not a security hash.
  let hash=2166136261;
  for(let i=0;i<payload.length;i++){hash^=payload.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return 'fnv1a-'+(hash>>>0).toString(16).padStart(8,'0');
 }
 function sync(events){
  const loaded=load();
  if(!loaded.ok)return {ok:false,error:loaded.error,tasks:[]};
  if(!Array.isArray(events))return {ok:false,error:'Danh sách sự kiện nguồn không hợp lệ; tác vụ hiện có được giữ nguyên.',tasks:tasksArray(loaded.store)};
  const store=loaded.store,now=new Date().toISOString(),sourceIds=new Set();
  let changed=false;
  const processed=new Set();
  for(const task of build(events)){
   if(processed.has(task.id))continue;
   processed.add(task.id);
   sourceIds.add(task.sourceEventId);
   const fingerprint=sourceFingerprint(task);
   if(!Object.prototype.hasOwnProperty.call(store,task.id)){
    store[task.id]={...task,status:'NEW',sourceFingerprint:fingerprint,
     sourceChanged:false,sourceUnavailable:false,createdAt:now,updatedAt:now};
    changed=true;
    continue;
   }
   const current=store[task.id];
   if(current.sourceEventId!==task.sourceEventId)continue;
   let next;
   if(current.status==='NEW'){
    // No user decision exists yet: keep the task aligned with the latest source event.
    next={...current,type:task.type,priority:task.priority,title:task.title,
     detail:task.detail,matchId:task.matchId,competition:task.competition,
     round:task.round,sourceFingerprint:fingerprint,sourceChanged:false,
     sourceUnavailable:false};
   }else{
    // Approved or closed tasks are historical decisions; flag drift but never rewrite them.
    const baseline=typeof current.sourceFingerprint==='string'
     ?current.sourceFingerprint:fingerprint;
    next={...current,matchId:current.matchId||task.matchId,
     competition:current.competition||task.competition,round:current.round||task.round,
     sourceFingerprint:baseline,sourceChanged:baseline!==fingerprint,
     sourceUnavailable:false};
   }
   if(JSON.stringify(next)!==JSON.stringify(current)){
    store[task.id]=next;
    changed=true;
   }
  }
  // Keep historical tasks, but show when their source is no longer in saved match events.
  for(const [id,task] of Object.entries(store)){
   const unavailable=!sourceIds.has(task.sourceEventId);
   if(Boolean(task.sourceUnavailable)!==unavailable){
    store[id]={...task,sourceUnavailable:unavailable};
    changed=true;
   }
  }
  if(!changed)return {ok:true,tasks:tasksArray(store),unchanged:true};
  const saved=persist(store);
  return saved.ok?{ok:true,tasks:tasksArray(store)}:{ok:false,error:saved.error,tasks:tasksArray(store)};
 }
 function setStatus(id,status){
  if(typeof id!=='string'||!id.startsWith('task:'))return {ok:false,error:'Mã tác vụ không hợp lệ.'};
  if(!VALID.has(status))return {ok:false,error:'Trạng thái không hợp lệ.'};
  const loaded=load();
  if(!loaded.ok)return {ok:false,error:loaded.error};
  const store=loaded.store;
  if(!Object.prototype.hasOwnProperty.call(store,id))return {ok:false,error:'Không tìm thấy tác vụ.'};
  const current=store[id].status;
  if(current==='NEW'&&store[id].sourceUnavailable&&status==='APPROVED'){
   return {ok:false,error:'Không thể duyệt tác vụ vì sự kiện nguồn không còn trong dữ liệu trận.'};
  }
  if(current===status)return {ok:true,task:store[id],unchanged:true};
  if(!canTransition(current,status))return {ok:false,error:'Không thể chuyển tác vụ từ trạng thái '+current+' sang '+status+'.'};
  const updated={...store[id],status,updatedAt:new Date().toISOString()};
  if(status==='APPROVED')updated.approvedAt=updated.updatedAt;
  if(status==='COMPLETED')updated.completedAt=updated.updatedAt;
  if(status==='REJECTED')updated.rejectedAt=updated.updatedAt;
  if(status==='IGNORED')updated.ignoredAt=updated.updatedAt;
  store[id]=updated;
  const saved=persist(store);
  return saved.ok?{ok:true,task:updated}:{ok:false,error:saved.error};
 }
 const api=Object.freeze({build,sync,setStatus,read,readResult:()=>{const result=load();return {ok:result.ok,error:result.error,tasks:tasksArray(result.store)};},canTransition});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTTasks=api;
})(typeof globalThis!=='undefined'?globalThis:this);
