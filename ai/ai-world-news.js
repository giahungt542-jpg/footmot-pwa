/* FOOTMOT AI World Newsroom
 * Produces factual Vietnamese news drafts from deterministic event records.
 * No external model, publication, or core-data mutation.
 */
(function(root){
 'use strict';
 const templates={
  match_result:e=>({
   headline:e.scoreHome===e.scoreAway
    ? e.home+' và '+e.away+' bất phân thắng bại'
    : (e.scoreHome>e.scoreAway?e.home:e.away)+' giành trọn chiến thắng',
   body:e.home+' '+e.scoreHome+'–'+e.scoreAway+' '+e.away+'. '+e.competition+(e.round?' · '+e.round:'')+'.'
  }),
  red_card:e=>({headline:'Thẻ đỏ trở thành điểm nhấn ở trận '+e.home+' – '+e.away,body:e.summary}),
  hat_trick:e=>({headline:e.summary.split(' ghi ')[0]+' lập hat-trick',body:e.summary+' Tình huống được ghi nhận trong dữ liệu trận đấu.'}),
  high_scoring:e=>({headline:'Trận đấu nhiều bàn thắng giữa '+e.home+' và '+e.away,body:e.summary})
 };
 function generate(events){
  return (Array.isArray(events)?events:[]).filter(e=>e&&e.id&&templates[e.type]).map(e=>{
   const copy=templates[e.type](e);
   return {id:'news:'+e.id,sourceEventId:e.id,type:e.type,priority:e.priority||'normal',headline:copy.headline,body:copy.body,competition:e.competition||'Chưa rõ giải',matchId:e.matchId||null,status:'DRAFT'};
  });
 }
 const api=Object.freeze({generate});
 if(typeof module!=='undefined'&&module.exports) module.exports=api;
 root.FOOTMOTNewsroom=api;
})(typeof globalThis!=='undefined'?globalThis:this);
