/* FOOTMOT AI World Newsroom
 * Produces factual Vietnamese news drafts from validated deterministic event records.
 * No external model, publication, or core-data mutation.
 */
(function(root){
 'use strict';
 const templates=Object.freeze({
  match_result:e=>({
   headline:e.scoreHome===e.scoreAway
    ? e.home+' và '+e.away+' bất phân thắng bại'
    : (e.scoreHome>e.scoreAway?e.home:e.away)+' giành trọn chiến thắng',
   body:e.home+' '+e.scoreHome+'–'+e.scoreAway+' '+e.away+'. '+e.competition+(e.round?' · '+e.round:'')+'.'
  }),
  red_card:e=>({headline:'Thẻ đỏ trở thành điểm nhấn ở trận '+e.home+' – '+e.away,body:e.summary}),
  hat_trick:e=>{
   const scorer=typeof e.playerName==='string'&&e.playerName.trim()?e.playerName.trim():
    (typeof e.summary==='string'&&e.summary.includes(' ghi ')?e.summary.split(' ghi ')[0]:'Cầu thủ');
   const summary=typeof e.summary==='string'?e.summary.trim():'';
   return {headline:scorer+' lập hat-trick',body:(summary||scorer+' ghi ít nhất ba bàn trong trận đấu.')+' Tình huống được ghi nhận trong dữ liệu trận đấu.'};
  },
  high_scoring:e=>({headline:'Trận đấu nhiều bàn thắng giữa '+e.home+' và '+e.away,body:e.summary}),
  league_leader:e=>({headline:e.title,body:e.summary}),
  title_race:e=>({headline:e.title,body:e.summary}),
  team_form:e=>({headline:e.title,body:e.summary}),
  league_attack:e=>({headline:e.title,body:e.summary}),
  league_defence:e=>({headline:e.title,body:e.summary}),
  league_top_scorer:e=>({headline:e.title,body:e.summary}),
  league_top_assist:e=>({headline:e.title,body:e.summary}),
  player_form:e=>({headline:e.title,body:e.summary})
 });
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const text=v=>typeof v==='string'?v.trim():'';
 const score=v=>Number.isInteger(v)&&v>=0;
 function validEvent(e){
  if(!isRecord(e)||typeof e.id!=='string'||!e.id.trim()||
     !Object.prototype.hasOwnProperty.call(templates,e.type)) return false;
  if(e.type==='match_result') return !!text(e.home)&&!!text(e.away)&&score(e.scoreHome)&&score(e.scoreAway);
  if(e.type==='red_card'||e.type==='high_scoring') return !!text(e.home)&&!!text(e.away)&&!!text(e.summary);
  if(e.type==='hat_trick') return !!text(e.summary)||!!text(e.playerName);
  if(['league_leader','title_race','team_form','league_attack','league_defence','league_top_scorer','league_top_assist','player_form'].includes(e.type)) return !!text(e.title)&&!!text(e.summary)&&!!text(e.competition);
  return false;
 }
 function generate(events){
  const out=[];
  for(const e of Array.isArray(events)?events:[]){
   if(!validEvent(e)) continue;
   const copy=templates[e.type](e);
   if(!copy||!text(copy.headline)||!text(copy.body)) continue;
   out.push({
    id:'news:'+e.id,sourceEventId:e.id,type:e.type,
    priority:e.priority==='high'?'high':'normal',
    headline:text(copy.headline),body:text(copy.body),
    competition:text(e.competition)||'Chưa rõ giải',
    round:text(e.round),
    matchId:typeof e.matchId==='string'&&e.matchId.trim()?e.matchId:null,
    status:'DRAFT'
   });
  }
  return out;
 }
 const api=Object.freeze({generate,validEvent});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTNewsroom=api;
})(typeof globalThis!=='undefined'?globalThis:this);
