/* FOOTMOT Manager Career — deterministic 38-round domestic fixture calendar. */
(function(root){
 'use strict';
 const VERSION=1;
 const TEAM_COUNT=20;
 const ROUNDS=38;
 const clean=value=>typeof value==='string'?value.trim():'';
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 function fixtureId(seasonId,leagueName,round,home,away){
  return ['mc',encodeURIComponent(seasonId),encodeURIComponent(leagueName),'r'+String(round).padStart(2,'0'),encodeURIComponent(home),encodeURIComponent(away)].join(':');
 }
 function build(seasonId,leagueName,teams){
  const season=clean(seasonId),league=clean(leagueName);
  if(!season||!league||!Array.isArray(teams))return {ok:false,error:'invalid-input'};
  const names=teams.map(clean);
  if(names.length!==TEAM_COUNT||names.some(name=>!name)||new Set(names).size!==TEAM_COUNT)
   return {ok:false,error:'requires-20-unique-teams'};
  // Keep the supplied league order as the stable seed. No randomness and no
  // mutation: rebuilding the same season input always produces identical IDs.
  const anchor=names[0],rotating=names.slice(1),firstLeg=[];
  for(let round=0;round<TEAM_COUNT-1;round++){
   const order=[anchor,...rotating];
   const matches=[];
   for(let pair=0;pair<TEAM_COUNT/2;pair++){
    let home=order[pair],away=order[TEAM_COUNT-1-pair];
    if((round+pair)%2===1)[home,away]=[away,home];
    matches.push({home,away});
   }
   firstLeg.push(matches);
   rotating.unshift(rotating.pop());
  }
  const fixtures=[];
  for(let round=0;round<ROUNDS;round++){
   const leg=round<TEAM_COUNT-1?0:1;
   const base=firstLeg[round%(TEAM_COUNT-1)];
   base.forEach((match,index)=>{
    const home=leg?match.away:match.home;
    const away=leg?match.home:match.away;
    const roundNumber=round+1;
    fixtures.push({
     id:fixtureId(season,league,roundNumber,home,away),
     seasonId:season,leagueName:league,round:roundNumber,
     leg:leg+1,matchIndex:index+1,home,away,status:'scheduled',
     result:null
    });
   });
  }
  return {ok:true,version:VERSION,seasonId:season,leagueName:league,teamCount:TEAM_COUNT,roundCount:ROUNDS,fixtures};
 }
 function validate(calendar){
  if(!isRecord(calendar)||calendar.version!==VERSION||!clean(calendar.seasonId)||
     !clean(calendar.leagueName)||calendar.teamCount!==TEAM_COUNT||
     calendar.roundCount!==ROUNDS||!Array.isArray(calendar.fixtures)||
     calendar.fixtures.length!==TEAM_COUNT*ROUNDS/2)
   return {ok:false,error:'invalid-calendar'};
  const ids=new Set(),roundCounts=new Map(),roundTeams=new Map(),pairHome=new Map();
  for(const fixture of calendar.fixtures){
   if(!isRecord(fixture)||!clean(fixture.id)||ids.has(fixture.id)||
      fixture.seasonId!==calendar.seasonId||fixture.leagueName!==calendar.leagueName||
      !Number.isInteger(fixture.round)||fixture.round<1||fixture.round>ROUNDS||
      !clean(fixture.home)||!clean(fixture.away)||fixture.home===fixture.away||
      !['scheduled','played','cancelled'].includes(fixture.status))
    return {ok:false,error:'invalid-fixture'};
   ids.add(fixture.id);
   roundCounts.set(fixture.round,(roundCounts.get(fixture.round)||0)+1);
   if(!roundTeams.has(fixture.round))roundTeams.set(fixture.round,new Set());
   const participants=roundTeams.get(fixture.round);
   if(participants.has(fixture.home)||participants.has(fixture.away))return {ok:false,error:'duplicate-team-in-round'};
   participants.add(fixture.home);participants.add(fixture.away);
   const pair=[fixture.home,fixture.away].sort().join('\u0000');
   pairHome.set(pair,(pairHome.get(pair)||0)+1);
  }
  if([...roundCounts.values()].some(count=>count!==TEAM_COUNT/2)||roundCounts.size!==ROUNDS||
     [...roundTeams.values()].some(participants=>participants.size!==TEAM_COUNT)||
     [...pairHome.values()].some(count=>count!==2)||pairHome.size!==TEAM_COUNT*(TEAM_COUNT-1)/2)
   return {ok:false,error:'invalid-fixture-balance'};
  return {ok:true,fixtureCount:calendar.fixtures.length};
 }
 const api=Object.freeze({version:VERSION,teamCount:TEAM_COUNT,roundCount:ROUNDS,build,validate,fixtureId});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerFixtures=api;
})(typeof globalThis!=='undefined'?globalThis:this);
