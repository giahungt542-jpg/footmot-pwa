/* FOOTMOT AI World Form Analysis
 * Deterministic, evidence-led club storylines from chronological saved league matches.
 * History is append-only in the season model; this module never mutates it.
 */
(function(root){
 'use strict';
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const clean=v=>typeof v==='string'?v.trim():'';
 function score(v){
  if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return null;
  if(typeof v!=='number'&&typeof v!=='string')return null;
  const n=Number(v);return Number.isInteger(n)&&n>=0?n:null;
 }
 function hash(value){
  let h=2166136261;
  for(let i=0;i<value.length;i++){h^=value.charCodeAt(i);h=Math.imul(h,16777619);}
  return (h>>>0).toString(16).padStart(8,'0');
 }
 function trailingRun(rows,predicate){
  const picked=[];
  for(let i=rows.length-1;i>=0;i--){
   if(!predicate(rows[i]))break;
   picked.push(rows[i]);
  }
  return picked;
 }
 function analyze(season){
  const history=Array.isArray(season?.matchHistory)?season.matchHistory:[];
  const idCounts=new Map();
  for(const match of history){
   if(!isRecord(match)||typeof match.id!=='string'||!match.id.trim())continue;
   const id=match.id.trim();idCounts.set(id,(idCounts.get(id)||0)+1);
  }
  const duplicates=new Set([...idCounts].filter(([,count])=>count>1).map(([id])=>id));
  const groups=new Map();
  let invalidMatches=0,duplicateMatches=0,validMatches=0;
  history.forEach((match,index)=>{
   if(!isRecord(match)||typeof match.id!=='string'||!match.id.trim()||
      duplicates.has(match.id.trim())||!clean(match.home)||!clean(match.away)||
      clean(match.home)===clean(match.away)||!clean(match.competition)){
    if(isRecord(match)&&typeof match.id==='string'&&duplicates.has(match.id.trim()))duplicateMatches++;
    else invalidMatches++;
    return;
   }
   const home=clean(match.home),away=clean(match.away);
   const homeGoals=score(match.scoreHome),awayGoals=score(match.scoreAway);
   if(homeGoals===null||awayGoals===null){invalidMatches++;return;}
   validMatches++;
   const competition=clean(match.competition),round=clean(match.round);
   const add=(team,goalsFor,goalsAgainst)=>{
    const key=JSON.stringify([competition,team]);
    if(!groups.has(key))groups.set(key,{team,competition,rows:[]});
    groups.get(key).rows.push({
     index,matchId:match.id.trim(),round,goalsFor,goalsAgainst,
     result:goalsFor>goalsAgainst?'W':goalsFor<goalsAgainst?'L':'D'
    });
   };
   add(home,homeGoals,awayGoals);
   add(away,awayGoals,homeGoals);
  });
  const storylines=[];
  for(const group of groups.values()){
   const rows=group.rows,latest=rows[rows.length-1];
   const addStory=(kind,run,title,summary)=>{
    if(run.length<3)return;
    const streakStartMatchId=run[run.length-1]?.matchId||latest.matchId;
    const sourceKey=JSON.stringify([group.competition,group.team,kind,streakStartMatchId]);
    storylines.push({
     id:'trend:'+kind+':'+hash(sourceKey),
     type:'team_trend',trendType:kind,priority:run.length>=5?'high':'normal',
     title,summary,team:group.team,competition:group.competition,
     round:latest.round,matchId:latest.matchId,runLength:run.length,
     sampleMatchIds:run.slice().reverse().map(row=>row.matchId),
     evidence:{source:'season.matchHistory',runLength:run.length,goalsFor:run.reduce((sum,row)=>sum+row.goalsFor,0),
      goalsAgainst:run.reduce((sum,row)=>sum+row.goalsAgainst,0)}
    });
   };
   const winning=trailingRun(rows,row=>row.result==='W');
   const unbeaten=trailingRun(rows,row=>row.result==='W'||row.result==='D');
   const winless=trailingRun(rows,row=>row.result==='L'||row.result==='D');
   const losing=trailingRun(rows,row=>row.result==='L');
   if(winning.length>=3)addStory('winning_streak',winning,
    group.team+' thắng '+winning.length+' trận liên tiếp',
    group.team+' đang có chuỗi '+winning.length+' chiến thắng liên tiếp tại '+group.competition+'. Trận gần nhất'+(latest.round?' ('+latest.round+')':'')+' kết thúc với '+latest.goalsFor+'–'+latest.goalsAgainst+'.');
   else if(unbeaten.length>=4)addStory('unbeaten_run',unbeaten,
    group.team+' bất bại '+unbeaten.length+' trận liên tiếp',
    group.team+' đã bất bại '+unbeaten.length+' trận liên tiếp tại '+group.competition+' ('+unbeaten.filter(row=>row.result==='W').length+' thắng, '+unbeaten.filter(row=>row.result==='D').length+' hòa).');
   else if(losing.length>=3)addStory('losing_streak',losing,
    group.team+' thua '+losing.length+' trận liên tiếp',
    group.team+' đang trải qua chuỗi '+losing.length+' thất bại liên tiếp tại '+group.competition+'.');
   else if(winless.length>=4)addStory('winless_run',winless,
    group.team+' chưa thắng '+winless.length+' trận',
    group.team+' chưa thắng trong '+winless.length+' trận liên tiếp tại '+group.competition+' ('+winless.filter(row=>row.result==='L').length+' thua, '+winless.filter(row=>row.result==='D').length+' hòa).');
   const cleanSheets=trailingRun(rows,row=>row.goalsAgainst===0);
   if(cleanSheets.length>=3)addStory('clean_sheet_run',cleanSheets,
    group.team+' giữ sạch lưới '+cleanSheets.length+' trận liên tiếp',
    group.team+' đã không để thủng lưới trong '+cleanSheets.length+' trận liên tiếp tại '+group.competition+'.');
   const scoreless=trailingRun(rows,row=>row.goalsFor===0);
   if(scoreless.length>=3)addStory('scoreless_run',scoreless,
    group.team+' không ghi bàn '+scoreless.length+' trận liên tiếp',
    group.team+' không ghi được bàn thắng trong '+scoreless.length+' trận liên tiếp tại '+group.competition+'.');
  }
  storylines.sort((a,b)=>b.runLength-a.runLength||a.team.localeCompare(b.team,'vi'));
  return {
   storylines,
   coverage:{matchesInHistory:history.length,validMatches,invalidMatches,duplicateMatches,
    teamsTracked:groups.size,storylines:storylines.length},
   mode:'read-only'
  };
 }
 const api=Object.freeze({analyze});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldFormAnalysis=api;
})(typeof globalThis!=='undefined'?globalThis:this);
