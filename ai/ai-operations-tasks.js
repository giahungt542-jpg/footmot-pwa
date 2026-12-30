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
   if(e.type==='red_card') out.push({id:'task:'+e.id,type:'review_discipline',priority:'high',title:'Rà soát trận đấu có thẻ đỏ',detail,sourceEventId:e.id,createdFrom:'match-history'});
   if(e.type==='hat_trick') out.push({id:'task:'+e.id,type:'review_player_performance',priority:'high',title:'Đánh giá màn trình diễn lập hat-trick',detail,sourceEventId:e.id,createdFrom:'match-history'});
  }
  return out;
 }
 function read(){
  try{
   const raw=localStorage.getItem(KEY);
   if(raw==null||raw==='')return Object.create(null);
   const parsed=JSON.parse(raw);
   if(!isRecord(parsed))return Object.create(null);
   const store=Object.create(null);
   for(const [id,t] of Object.entries(parsed)){
    if(!id.startsWith('task:')||!isRecord(t)||t.id!==id||!VALID.has(t.status))continue;
    if(typeof t.type!=='string'||typeof t.title!=='string'||typeof t.sourceEventId!=='string')continue;
    store[id]={...t};
   }
   return store;
  }catch(_){return Object.create(null);}
 }
 function tasksArray(store){return Object.values(store);}
 function sync(events){
  const store=read(),now=new Date().toISOString();
  for(const t of build(events)){
   if(!Object.prototype.hasOwnProperty.call(store,t.id)){
    store[t.id]={...t,status:'NEW',createdAt:now,updatedAt:now};
   }
  }
  try{localStorage.setItem(KEY,JSON.stringify(store));return {ok:true,tasks:tasksArray(store)};}
  catch(e){return {ok:false,error:String(e&&e.message||e),tasks:tasksArray(store)};}
 }
 function setStatus(id,status){
  if(typeof id!=='string'||!id.startsWith('task:'))return {ok:false,error:'Mã tác vụ không hợp lệ.'};
  if(!VALID.has(status))return {ok:false,error:'Trạng thái không hợp lệ.'};
  const store=read();
  if(!Object.prototype.hasOwnProperty.call(store,id))return {ok:false,error:'Không tìm thấy tác vụ.'};
  const current=store[id].status;
  if(current===status)return {ok:true,task:store[id],unchanged:true};
  if(!canTransition(current,status))return {ok:false,error:'Không thể chuyển tác vụ từ trạng thái '+current+' sang '+status+'.'};
  const updated={...store[id],status,updatedAt:new Date().toISOString()};
  if(status==='APPROVED')updated.approvedAt=updated.updatedAt;
  if(status==='COMPLETED')updated.completedAt=updated.updatedAt;
  if(status==='REJECTED')updated.rejectedAt=updated.updatedAt;
  if(status==='IGNORED')updated.ignoredAt=updated.updatedAt;
  store[id]=updated;
  try{
   localStorage.setItem(KEY,JSON.stringify(store));
   return {ok:true,task:updated};
  }catch(e){return {ok:false,error:String(e&&e.message||e)};}
 }
 const api=Object.freeze({build,sync,setStatus,read,canTransition});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTTasks=api;
})(typeof globalThis!=='undefined'?globalThis:this);
