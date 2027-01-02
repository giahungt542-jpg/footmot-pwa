/* FOOTMOT Manager Career — deterministic 38-round domestic fixture calendar. */
(function(root){
 'use strict';
 const VERSION=1;
 const TEAM_COUNT=20;
 const ROUNDS=38;
 const FIXTURE_COUNT=TEAM_COUNT*ROUNDS/2;
 const HALF_ROUNDS=TEAM_COUNT-1;
 const clean=value=>typeof value==='string'?value.trim():'';
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const validScore=value=>Number.isSafeInteger(value)&&value>=0&&value<=99;
 const validDate=value=>Boolean(clean(value)&&Number.isFinite(Date.parse(value)));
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
  // Match the exact legacy roundPairs() rotation used by advancePhase().
  // A separate but merely "valid" round robin would show the wrong opponent
  // in the Manager Career calendar when the existing engine simulates a round.
  const fixtures=[];
  for(let round=0;round<ROUNDS;round++){
   const size=names.length,m=size-1,r=round%m,rest=names.slice(1);
   const order=[names[0],...rest.slice(r),...rest.slice(0,r)];
   const pairs=Array.from({length:size/2},(_,index)=>{
    let pair=[order[index],order[size-1-index]];
    if(index===0&&r%2)pair.reverse();
    return round>=m?pair.reverse():pair;
   });
   const leg=round<HALF_ROUNDS?1:2;
   pairs.forEach((pair,index)=>{
    const home=pair[0],away=pair[1];
    const roundNumber=round+1;
    fixtures.push({
     id:fixtureId(season,league,roundNumber,home,away),
     seasonId:season,leagueName:league,round:roundNumber,
     leg,matchIndex:index+1,home,away,status:'scheduled',result:null
    });
   });
  }
  const calendar={
   version:VERSION,seasonId:season,leagueName:league,
   teamCount:TEAM_COUNT,roundCount:ROUNDS,teams:names.slice(),fixtures
  };
  const check=validate(calendar);
  return check.ok?{ok:true,...calendar}:{ok:false,error:check.error};
 }
 function validate(calendar){
  if(!isRecord(calendar)||calendar.version!==VERSION||!clean(calendar.seasonId)||
     !clean(calendar.leagueName)||calendar.teamCount!==TEAM_COUNT||
     calendar.roundCount!==ROUNDS||!Array.isArray(calendar.teams)||
     calendar.teams.length!==TEAM_COUNT||calendar.teams.some(name=>!clean(name))||
     new Set(calendar.teams.map(clean)).size!==TEAM_COUNT||
     !Array.isArray(calendar.fixtures)||calendar.fixtures.length!==FIXTURE_COUNT)
   return {ok:false,error:'invalid-calendar'};
  const teams=new Set(calendar.teams.map(clean));
  const ids=new Set(),roundCounts=new Map(),roundTeams=new Map(),roundIndexes=new Map();
  const meetings=new Map();
  for(const fixture of calendar.fixtures){
   if(!isRecord(fixture)||!clean(fixture.id)||ids.has(fixture.id)||
      fixture.seasonId!==calendar.seasonId||fixture.leagueName!==calendar.leagueName||
      !Number.isInteger(fixture.round)||fixture.round<1||fixture.round>ROUNDS||
      fixture.leg!==(fixture.round<=HALF_ROUNDS?1:2)||
      !Number.isInteger(fixture.matchIndex)||fixture.matchIndex<1||fixture.matchIndex>TEAM_COUNT/2||
      !teams.has(clean(fixture.home))||!teams.has(clean(fixture.away))||
      fixture.home===fixture.away||
      fixture.id!==fixtureId(calendar.seasonId,calendar.leagueName,fixture.round,fixture.home,fixture.away)||
      !['scheduled','played','historical'].includes(fixture.status))
    return {ok:false,error:'invalid-fixture'};
   if(fixture.status==='scheduled'&&fixture.result!==null)
    return {ok:false,error:'invalid-fixture-result'};
   if(fixture.status==='historical'&&fixture.result!==null)
    return {ok:false,error:'invalid-fixture-result'};
   if(fixture.status==='played'&&(!isRecord(fixture.result)||
      !validScore(fixture.result.homeGoals)||!validScore(fixture.result.awayGoals)||
      !validDate(fixture.result.playedAt)))
    return {ok:false,error:'invalid-fixture-result'};
   ids.add(fixture.id);
   roundCounts.set(fixture.round,(roundCounts.get(fixture.round)||0)+1);
   if(!roundTeams.has(fixture.round))roundTeams.set(fixture.round,new Set());
   const participants=roundTeams.get(fixture.round);
   if(participants.has(fixture.home)||participants.has(fixture.away))
    return {ok:false,error:'duplicate-team-in-round'};
   participants.add(fixture.home);participants.add(fixture.away);
   if(!roundIndexes.has(fixture.round))roundIndexes.set(fixture.round,new Set());
   const indexes=roundIndexes.get(fixture.round);
   if(indexes.has(fixture.matchIndex))return {ok:false,error:'duplicate-match-index'};
   indexes.add(fixture.matchIndex);
   const pair=[fixture.home,fixture.away].sort().join('\u0000');
   if(!meetings.has(pair))meetings.set(pair,[]);
   meetings.get(pair).push(fixture);
  }
  if([...Array(ROUNDS)].some((_,index)=>{
      const round=index+1;
      return roundCounts.get(round)!==TEAM_COUNT/2||
       roundTeams.get(round)?.size!==TEAM_COUNT||
       roundIndexes.get(round)?.size!==TEAM_COUNT/2;
     })||
     meetings.size!==TEAM_COUNT*(TEAM_COUNT-1)/2)
   return {ok:false,error:'invalid-fixture-balance'};
  for(const list of meetings.values()){
   if(list.length!==2||list[0].home!==list[1].away||list[0].away!==list[1].home||
      list[0].round===list[1].round)
    return {ok:false,error:'invalid-home-away-balance'};
  }
  // A club cannot have a later-round result while an earlier fixture remains
  // unplayed. This prevents skipped rounds even if a caller edits save data.
  const clubFixtures=new Map([...teams].map(name=>[name,[]]));
  for(const fixture of calendar.fixtures){
   clubFixtures.get(fixture.home).push(fixture);
   clubFixtures.get(fixture.away).push(fixture);
  }
  for(const fixtures of clubFixtures.values()){
   fixtures.sort((a,b)=>a.round-b.round);
   let hasPendingEarlier=false;
   for(const fixture of fixtures){
    if(fixture.status==='scheduled')hasPendingEarlier=true;
    else if(hasPendingEarlier)return {ok:false,error:'fixture-out-of-order'};
   }
  }
  // The whole league moves round by round. A later round cannot start while
  // even an unrelated fixture from an earlier round remains scheduled.
  const pendingRounds=calendar.fixtures
   .filter(fixture=>fixture.status==='scheduled').map(fixture=>fixture.round);
  const earliestPendingRound=pendingRounds.length?Math.min(...pendingRounds):null;
  if(earliestPendingRound!==null&&calendar.fixtures.some(fixture=>
    fixture.status!=='scheduled'&&fixture.round>earliestPendingRound))
   return {ok:false,error:'fixture-out-of-order'};
  return {ok:true,fixtureCount:FIXTURE_COUNT};
 }
 function markPriorRounds(calendar,completedRounds){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const completed=Number(completedRounds);
  if(!Number.isSafeInteger(completed)||completed<0||completed>ROUNDS)
   return {ok:false,error:'invalid-completed-rounds'};
  if(calendar.fixtures.some(fixture=>fixture.status!=='scheduled'))
   return {ok:false,error:'calendar-already-progressed'};
  const next={
   ...calendar,teams:calendar.teams.slice(),
   fixtures:calendar.fixtures.map(fixture=>fixture.round<=completed
    ? {...fixture,status:'historical',result:null}
    : {...fixture})
  };
  const validated=validate(next);
  return validated.ok
   ? {ok:true,calendar:next,completedRounds:completed}
   : {ok:false,error:validated.error};
 }
 function nextRound(calendar){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const pending=calendar.fixtures.filter(fixture=>fixture.status==='scheduled');
  if(!pending.length)return {ok:true,round:null,fixtures:[],remaining:0,total:TEAM_COUNT/2};
  const round=Math.min(...pending.map(fixture=>fixture.round));
  const fixtures=pending.filter(fixture=>fixture.round===round)
   .sort((a,b)=>a.matchIndex-b.matchIndex);
  return {ok:true,round,fixtures,remaining:fixtures.length,total:TEAM_COUNT/2};
 }
 function nextFixture(calendar,clubName){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const club=clean(clubName);
  if(!club||!calendar.teams.includes(club))return {ok:false,error:'unknown-club'};
  const fixtures=calendar.fixtures.filter(fixture=>
   fixture.status==='scheduled'&&(fixture.home===club||fixture.away===club)
  ).sort((a,b)=>a.round-b.round||a.matchIndex-b.matchIndex);
  return {ok:true,fixture:fixtures[0]||null,remaining:fixtures.length};
 }
 function complete(calendar,id,homeGoals,awayGoals,playedAt){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const fixture=calendar.fixtures.find(item=>item.id===id);
  if(!fixture)return {ok:false,error:'fixture-not-found'};
  if(fixture.status!=='scheduled')return {ok:false,error:'fixture-already-played'};
  if(!validScore(homeGoals)||!validScore(awayGoals)||!validDate(playedAt))
   return {ok:false,error:'invalid-result'};
  const currentRound=nextRound(calendar);
  if(!currentRound.ok||currentRound.round!==fixture.round)
   return {ok:false,error:'fixture-out-of-order'};
  const homeNext=nextFixture(calendar,fixture.home);
  const awayNext=nextFixture(calendar,fixture.away);
  if(homeNext.fixture?.id!==fixture.id||awayNext.fixture?.id!==fixture.id)
   return {ok:false,error:'fixture-out-of-order'};
  const completedFixture={
   ...fixture,status:'played',
   result:{homeGoals,awayGoals,playedAt:clean(playedAt)}
  };
  const next={
   ...calendar,
   teams:calendar.teams.slice(),
   fixtures:calendar.fixtures.map(item=>item.id===id?completedFixture:item)
  };
  const validated=validate(next);
  return validated.ok?{ok:true,calendar:next,fixture:completedFixture}:{ok:false,error:validated.error};
 }
 const api=Object.freeze({
  version:VERSION,teamCount:TEAM_COUNT,roundCount:ROUNDS,
  build,validate,fixtureId,nextFixture,nextRound,markPriorRounds,complete
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerFixtures=api;
})(typeof globalThis!=='undefined'?globalThis:this);
