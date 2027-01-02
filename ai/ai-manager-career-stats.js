/* FOOTMOT Manager Career — competition-scoped player season statistics. */
(function(root){
 'use strict';
 const VERSION=1;
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 const clone=value=>JSON.parse(JSON.stringify(value));
 const realId=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&!String(value).startsWith('gen-');
 const number=(value,fallback=0)=>{
  if(value===null||value===undefined||value==='')return fallback;
  const result=Number(value);return Number.isFinite(result)?result:fallback;
 };
 function createState(seasonId,careerId){
  const season=clean(seasonId),career=clean(careerId);
  if(!season||!career)return {ok:false,error:'invalid-career-stats-owner'};
  return {ok:true,state:{version:VERSION,seasonId:season,careerId:career,ledger:Object.create(null)}};
 }
 function validContribution(contribution){
  if(!isRecord(contribution))return false;
  return Object.entries(contribution).every(([pid,row])=>{
   if(!clean(pid)||!isRecord(row))return false;
   for(const field of ['matches','minutes','goals','assists','yellowCards','redCards']){
    if(!Number.isSafeInteger(Number(row[field]??0))||Number(row[field]??0)<0)return false;
   }
   return Array.isArray(row.ratings)&&row.ratings.every(value=>
    Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=10);
  });
 }
 function readState(raw,seasonId,careerId){
  if(raw==null)return createState(seasonId,careerId);
  if(!isRecord(raw)||raw.version!==VERSION||raw.seasonId!==clean(seasonId)||
     raw.careerId!==clean(careerId)||!isRecord(raw.ledger))
   return {ok:false,error:'invalid-career-stats-state'};
  const ledger=Object.create(null);
  for(const [competition,fixtures] of Object.entries(raw.ledger)){
   if(!clean(competition)||!isRecord(fixtures))return {ok:false,error:'invalid-career-stats-ledger'};
   const fixtureCopy=Object.create(null);
   for(const [fixtureId,contribution] of Object.entries(fixtures)){
    if(!clean(fixtureId)||!validContribution(contribution))
     return {ok:false,error:'invalid-career-stats-contribution'};
    fixtureCopy[fixtureId]=clone(contribution);
   }
   ledger[competition]=fixtureCopy;
  }
  return {ok:true,state:{version:VERSION,seasonId:raw.seasonId,careerId:raw.careerId,ledger}};
 }
 function buildContribution(detail,players){
  if(!isRecord(detail))return {ok:false,error:'invalid-match-detail'};
  const playerById=new Map();
  (Array.isArray(players)?players:[]).forEach(player=>{
   if(isRecord(player)&&realId(player.id))playerById.set(String(player.id),player);
  });
  const people=Object.create(null);
  const row=pid=>{
   if(!realId(pid))return null;
   const key=String(pid);
   if(!own(people,key)){
    const player=playerById.get(key);
    people[key]={matches:0,minutes:0,goals:0,assists:0,yellowCards:0,redCards:0,
     ratings:[],name:clean(player?.name),club:clean(player?.club)};
   }
   return people[key];
  };
  const ratings=isRecord(detail.ratings)?detail.ratings:{};
  Object.entries(ratings).forEach(([pid,rating])=>{
   const target=row(pid);if(!target)return;
   const value=Number(rating);
   if(!Number.isFinite(value)||value<0||value>10)return;
   target.matches++;
   target.ratings.push(value);
   const minutes=number(detail.minutes?.[pid],90);
   target.minutes=Math.max(0,Math.min(120,Math.round(minutes)));
  });
  (Array.isArray(detail.events)?detail.events:[]).forEach(event=>{
   if(!isRecord(event))return;
   if(event.type==='goal'){
    const scorer=row(event.scorerId??event.playerId);
    if(scorer)scorer.goals++;
    const assister=row(event.assistId);
    if(assister)assister.assists++;
   }else if(event.type==='yellow'){
    const player=row(event.playerId);if(player)player.yellowCards++;
   }else if(event.type==='red'){
    const player=row(event.playerId);if(player)player.redCards++;
   }
  });
  return {ok:true,contribution:people};
 }
 function recordMatch(raw,seasonId,careerId,competition,fixtureId,detail,players){
  const checked=readState(raw,seasonId,careerId);
  if(!checked.ok)return checked;
  const name=clean(competition),id=clean(fixtureId);
  if(!name||!id)return {ok:false,error:'invalid-career-stats-match-key'};
  const contribution=buildContribution(detail,players);
  if(!contribution.ok||!validContribution(contribution.contribution))
   return {ok:false,error:contribution.error||'invalid-career-stats-contribution'};
  const fixtures=checked.state.ledger[name]||Object.create(null);
  if(own(fixtures,id))return {ok:false,error:'duplicate-career-stats-match'};
  fixtures[id]=contribution.contribution;
  checked.state.ledger[name]=fixtures;
  return {ok:true,state:checked.state,playerCount:Object.keys(contribution.contribution).length};
 }
 function aggregate(raw,competition='all',clubName=null){
  const checked=readState(raw,raw?.seasonId,raw?.careerId);
  if(!checked.ok)return {ok:false,error:checked.error,players:[],totals:{matches:0,goals:0,assists:0}};
  const filter=clean(competition)||'all',club=clean(clubName);
  const rows=new Map(),competitions=Object.keys(checked.state.ledger)
   .filter(name=>filter==='all'||name===filter);
  competitions.forEach(name=>{
   Object.entries(checked.state.ledger[name]).forEach(([fixtureId,contribution])=>{
    Object.entries(contribution).forEach(([pid,delta])=>{
     if(club&&delta.club!==club)return;
     if(!rows.has(pid))rows.set(pid,{playerId:pid,name:delta.name||pid,club:delta.club||'',
      matches:0,minutes:0,goals:0,assists:0,yellowCards:0,redCards:0,ratingTotal:0,ratingCount:0});
     const row=rows.get(pid);
     ['matches','minutes','goals','assists','yellowCards','redCards'].forEach(field=>{
      row[field]+=Number(delta[field]||0);
     });
     (delta.ratings||[]).forEach(rating=>{row.ratingTotal+=Number(rating);row.ratingCount++;});
    });
   });
  });
  const players=[...rows.values()].map(row=>({...row,
   averageRating:row.ratingCount?Math.round(row.ratingTotal/row.ratingCount*100)/100:0
  })).sort((a,b)=>b.goals-a.goals||b.assists-a.assists||b.matches-a.matches||
   b.averageRating-a.averageRating||a.name.localeCompare(b.name));
  const totals=players.reduce((sum,row)=>{
   sum.matches+=row.matches;sum.goals+=row.goals;sum.assists+=row.assists;return sum;
  },{matches:0,goals:0,assists:0});
  return {ok:true,competition:filter,players,totals,competitionNames:competitions};
 }
 function playerStats(raw,playerId,clubName=null){
  const key=String(playerId??'').trim();
  if(!key)return {ok:false,error:'invalid-player-id'};
  const result=aggregate(raw,'all',clubName);
  if(!result.ok)return result;
  return {ok:true,stats:result.players.find(row=>row.playerId===key)||{
   playerId:key,matches:0,minutes:0,goals:0,assists:0,yellowCards:0,redCards:0,averageRating:0
  }};
 }
 const api=Object.freeze({VERSION,createState,readState,buildContribution,recordMatch,aggregate,playerStats});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerStats=api;
})(typeof globalThis!=='undefined'?globalThis: this);
