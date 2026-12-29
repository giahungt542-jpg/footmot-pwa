/* FOOTMOT AI Task Center
 * Creates advisory tasks from factual AI World events.
 * Status is stored separately; approving a task never executes a core-data mutation.
 */
(function(root){
 'use strict';
 const KEY='footmot_ai_tasks_v1';
 const VALID=new Set(['NEW','APPROVED','REJECTED','COMPLETED','IGNORED']);
 function build(events){
  const out=[];
  for(const e of Array.isArray(events)?events:[]){
   if(!e||!e.id) continue;
   if(e.type==='red_card') out.push({id:'task:'+e.id,type:'review_discipline',priority:'high',title:'Rà soát trận đấu có thẻ đỏ',detail:e.summary,sourceEventId:e.id,createdFrom:'match-history'});
   if(e.type==='hat_trick') out.push({id:'task:'+e.id,type:'review_player_performance',priority:'high',title:'Đánh giá màn trình diễn lập hat-trick',detail:e.summary,sourceEventId:e.id,createdFrom:'match-history'});
  }
  return out;
 }
 function read(){
  try{const v=JSON.parse(localStorage.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch(_){return {};}
 }
 function sync(events){
  const store=read(), now=new Date().toISOString();
  for(const t of build(events)) if(!store[t.id]) store[t.id]={...t,status:'NEW',createdAt:now,updatedAt:now};
  try{localStorage.setItem(KEY,JSON.stringify(store));return {ok:true,tasks:Object.values(store)};}
  catch(e){return {ok:false,error:String(e&&e.message||e),tasks:Object.values(store)};}
 }
 function setStatus(id,status){
  if(!VALID.has(status)) return {ok:false,error:'Trạng thái không hợp lệ.'};
  const store=read();if(!store[id]) return {ok:false,error:'Không tìm thấy tác vụ.'};
  store[id]={...store[id],status,updatedAt:new Date().toISOString()};
  try{localStorage.setItem(KEY,JSON.stringify(store));return {ok:true,task:store[id]};}
  catch(e){return {ok:false,error:String(e&&e.message||e)};}
 }
 const api=Object.freeze({build,sync,setStatus,read});
 if(typeof module!=='undefined'&&module.exports) module.exports=api;
 root.FOOTMOTTasks=api;
})(typeof globalThis!=='undefined'?globalThis:this);
