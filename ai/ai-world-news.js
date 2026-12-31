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
  league_pulse:e=>({headline:e.title,body:e.summary}),
  winning_streak:e=>({headline:e.title,body:e.summary}),
  unbeaten_run:e=>({headline:e.title,body:e.summary}),
  clean_sheet_run:e=>({headline:e.title,body:e.summary}),
  form_rise:e=>({headline:e.title,body:e.summary}),
  form_drop:e=>({headline:e.title,body:e.summary}),
  player_rising:e=>({headline:e.title,body:e.summary}),
  player_falling:e=>({headline:e.title,body:e.summary}),
  player_top_scorer:e=>({headline:e.title,body:e.summary}),
  player_top_assist:e=>({headline:e.title,body:e.summary}),
  player_top_contributions:e=>({headline:e.title,body:e.summary})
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
  if(['league_pulse','winning_streak','unbeaten_run','clean_sheet_run','form_rise','form_drop','player_rising','player_falling'].includes(e.type)){
   return !!text(e.title)&&!!text(e.summary)&&isRecord(e.evidence)&&
    ['season.standings','season.matchHistory','season.playerSeasonStats.ratings'].includes(e.evidence.source);
  }
  if(e.type==='player_top_scorer'||e.type==='player_top_assist'||e.type==='player_top_contributions'){
   return !!text(e.title)&&!!text(e.summary)&&isRecord(e.evidence)&&
    e.evidence.source==='season.playerSeasonStats'&&
    (e.type==='player_top_scorer'?e.evidence.statistic==='goals':
     e.type==='player_top_assist'?e.evidence.statistic==='assists':e.evidence.statistic==='goalContributions')&&
    Number.isSafeInteger(e.evidence.leaderValue)&&e.evidence.leaderValue>0&&
    Array.isArray(e.evidence.leaders)&&e.evidence.leaders.length>0;
  }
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
