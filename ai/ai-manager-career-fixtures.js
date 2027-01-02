/* FOOTMOT Manager Career — deterministic double round-robin for real clubs only. */
(function(root){
 'use strict';
 const VERSION=1;
 const clean=value=>typeof value==='string'?value.trim():'';
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const validScore=value=>Number.isSafeInteger(value)&&value>=0&&value<=99;
 const validDate=value=>Boolean(clean(value)&&Number.isFinite(Date.parse(value)));
 function dimensions(teamCount){
  if(!Number.isSafeInteger(teamCount)||teamCount<2||teamCount>64)return null;
  const paddedCount=teamCount%2===0?teamCount:teamCount+1;
  const roundsPerLeg=paddedCount-1;
  return {
   teamCount,roundsPerLeg,roundCount:roundsPerLeg*2,
   matchesPerRound:Math.floor(teamCount/2),
   fixturesPerClub:(teamCount-1)*2,
   fixtureCount:teamCount*(teamCount-1)
  };
 }
 function fixtureId(seasonId,leagueName,round,home,away){
  return ['mc',encodeURIComponent(seasonId),encodeURIComponent(leagueName),'r'+String(round).padStart(2,'0'),encodeURIComponent(home),encodeURIComponent(away)].join(':');
 }
 function roundPairs(teams,roundIndex){
  const d=dimensions(teams.length);
  if(!d||!Number.isSafeInteger(roundIndex)||roundIndex<0||roundIndex>=d.roundCount)return [];
  const ring=teams.length%2===0?teams.slice():[...teams,null];
  const size=ring.length,m=size-1,leg=Math.floor(roundIndex/m),r=roundIndex%m;
  const rest=ring.slice(1);
  const order=[ring[0],...rest.slice(r),...rest.slice(0,r)];
  const pairs=[];
  for(let index=0;index<size/2;index++){
   let pair=[order[index],order[size-1-index]];
   if(pair.includes(null))continue;
   if(index===0&&r%2)pair.reverse();
   if(leg===1)pair.reverse();
   pairs.push(pair);
  }
  return pairs;
 }
 function build(seasonId,leagueName,teams){
  const season=clean(seasonId),league=clean(leagueName);
  if(!season||!league||!Array.isArray(teams))return {ok:false,error:'invalid-input'};
  const names=teams.map(clean),d=dimensions(names.length);
  if(!d||names.some(name=>!name)||new Set(names).size!==names.length)
   return {ok:false,error:'requires-2-or-more-unique-real-teams'};
  // The participant list contains real catalogue clubs only. Odd-sized leagues
  // receive a bye in the round rotation; no synthetic club or standings row is made.
  const fixtures=[];
  for(let roundIndex=0;roundIndex<d.roundCount;roundIndex++){
   const leg=roundIndex<d.roundsPerLeg?1:2;
   const pairs=roundPairs(names,roundIndex);
   pairs.forEach((pair,index)=>{
    const home=pair[0],away=pair[1],round=roundIndex+1;
    fixtures.push({
     id:fixtureId(season,league,round,home,away),
     seasonId:season,leagueName:league,round,leg,matchIndex:index+1,
     home,away,status:'scheduled',result:null
    });
   });
  }
  const calendar={
   version:VERSION,seasonId:season,leagueName:league,
   teamCount:d.teamCount,roundCount:d.roundCount,
   roundsPerLeg:d.roundsPerLeg,matchesPerRound:d.matchesPerRound,
   fixturesPerClub:d.fixturesPerClub,fixtureCount:d.fixtureCount,
   teams:names.slice(),fixtures
  };
  const check=validate(calendar);
  return check.ok?{ok:true,...calendar}:{ok:false,error:check.error};
 }
 function validate(calendar){
  if(!isRecord(calendar)||calendar.version!==VERSION||!clean(calendar.seasonId)||
     !clean(calendar.leagueName)||!Array.isArray(calendar.teams)||
     calendar.teams.some(name=>!clean(name))||
     new Set(calendar.teams.map(clean)).size!==calendar.teams.length)
   return {ok:false,error:'invalid-calendar'};
  const d=dimensions(calendar.teams.length);
  if(!d||calendar.teamCount!==d.teamCount||calendar.roundCount!==d.roundCount||
     (calendar.roundsPerLeg!=null&&calendar.roundsPerLeg!==d.roundsPerLeg)||
     (calendar.matchesPerRound!=null&&calendar.matchesPerRound!==d.matchesPerRound)||
     (calendar.fixturesPerClub!=null&&calendar.fixturesPerClub!==d.fixturesPerClub)||
     (calendar.fixtureCount!=null&&calendar.fixtureCount!==d.fixtureCount)||
     !Array.isArray(calendar.fixtures)||calendar.fixtures.length!==d.fixtureCount)
   return {ok:false,error:'invalid-calendar'};
  const teams=new Set(calendar.teams.map(clean));
  const ids=new Set(),roundCounts=new Map(),roundTeams=new Map(),roundIndexes=new Map();
  const meetings=new Map(),clubFixtures=new Map([...teams].map(name=>[name,[]]));
  for(const fixture of calendar.fixtures){
   if(!isRecord(fixture)||!clean(fixture.id)||ids.has(fixture.id)||
      fixture.seasonId!==calendar.seasonId||fixture.leagueName!==calendar.leagueName||
      !Number.isInteger(fixture.round)||fixture.round<1||fixture.round>d.roundCount||
      fixture.leg!==(fixture.round<=d.roundsPerLeg?1:2)||
      !Number.isInteger(fixture.matchIndex)||fixture.matchIndex<1||fixture.matchIndex>d.matchesPerRound||
      !teams.has(clean(fixture.home))||!teams.has(clean(fixture.away))||
      fixture.home===fixture.away||
      fixture.id!==fixtureId(calendar.seasonId,calendar.leagueName,fixture.round,fixture.home,fixture.away)||
      !['scheduled','played','historical'].includes(fixture.status))
    return {ok:false,error:'invalid-fixture'};
   if((fixture.status==='scheduled'||fixture.status==='historical')&&fixture.result!==null)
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
   clubFixtures.get(fixture.home).push(fixture);
   clubFixtures.get(fixture.away).push(fixture);
  }
  for(let round=1;round<=d.roundCount;round++){
   const participants=d.teamCount%2===0?d.teamCount:d.teamCount-1;
   if(roundCounts.get(round)!==d.matchesPerRound||
      roundTeams.get(round)?.size!==participants||
      roundIndexes.get(round)?.size!==d.matchesPerRound)
    return {ok:false,error:'invalid-fixture-balance'};
  }
  if(meetings.size!==d.teamCount*(d.teamCount-1)/2)
   return {ok:false,error:'invalid-fixture-balance'};
  for(const list of meetings.values()){
   if(list.length!==2||list[0].home!==list[1].away||list[0].away!==list[1].home||
      list[0].round===list[1].round)
    return {ok:false,error:'invalid-home-away-balance'};
  }
  for(const fixtures of clubFixtures.values()){
   if(fixtures.length!==d.fixturesPerClub)return {ok:false,error:'invalid-club-fixture-count'};
   fixtures.sort((a,b)=>a.round-b.round);
   let hasPendingEarlier=false;
   for(const fixture of fixtures){
    if(fixture.status==='scheduled')hasPendingEarlier=true;
    else if(hasPendingEarlier)return {ok:false,error:'fixture-out-of-order'};
   }
  }
  const pendingRounds=calendar.fixtures.filter(fixture=>fixture.status==='scheduled')
   .map(fixture=>fixture.round);
  const earliestPendingRound=pendingRounds.length?Math.min(...pendingRounds):null;
  if(earliestPendingRound!==null&&calendar.fixtures.some(fixture=>
    fixture.status!=='scheduled'&&fixture.round>earliestPendingRound))
   return {ok:false,error:'fixture-out-of-order'};
  return {ok:true,fixtureCount:d.fixtureCount,teamCount:d.teamCount,
   roundCount:d.roundCount,matchesPerRound:d.matchesPerRound,fixturesPerClub:d.fixturesPerClub};
 }
 function expectedPlayedCounts(calendar,completedRounds){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const completed=Number(completedRounds);
  if(!Number.isSafeInteger(completed)||completed<0||completed>calendar.roundCount)
   return {ok:false,error:'invalid-completed-rounds'};
  const counts=Object.fromEntries(calendar.teams.map(name=>[name,0]));
  for(const fixture of calendar.fixtures){
   if(fixture.round<=completed){counts[fixture.home]++;counts[fixture.away]++;}
  }
  return {ok:true,counts,completedRounds:completed};
 }
 function inferCompletedRounds(calendar,rows){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  if(!Array.isArray(rows)||rows.length!==calendar.teamCount)
   return {ok:false,error:'inconsistent-league-progress'};
  const byName=new Map();
  for(const row of rows){
   if(!isRecord(row)||!clean(row.club)||byName.has(clean(row.club)))
    return {ok:false,error:'inconsistent-league-progress'};
   const played=row.played==null?0:Number(row.played);
   if(!Number.isSafeInteger(played)||played<0||played>calendar.fixturesPerClub)
    return {ok:false,error:'inconsistent-league-progress'};
   byName.set(clean(row.club),played);
  }
  if(calendar.teams.some(name=>!byName.has(name))||[...byName.keys()].some(name=>!calendar.teams.includes(name)))
   return {ok:false,error:'inconsistent-league-progress'};
  const matches=[];
  for(let round=0;round<=calendar.roundCount;round++){
   const expected=expectedPlayedCounts(calendar,round);
   if(expected.ok&&calendar.teams.every(name=>byName.get(name)===expected.counts[name]))
    matches.push(round);
  }
  if(matches.length!==1)return {ok:false,error:'inconsistent-league-progress'};
  return {ok:true,completedRounds:matches[0],
   playedByClub:Object.fromEntries(byName),teamCount:calendar.teamCount,
   roundCount:calendar.roundCount,fixturesPerClub:calendar.fixturesPerClub};
 }
 function markPriorRounds(calendar,completedRounds){
  const check=validate(calendar);
  if(!check.ok)return {ok:false,error:check.error};
  const completed=Number(completedRounds);
  if(!Number.isSafeInteger(completed)||completed<0||completed>calendar.roundCount)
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
  if(!pending.length)return {ok:true,round:null,fixtures:[],remaining:0,total:dMatches(calendar)};
  const round=Math.min(...pending.map(fixture=>fixture.round));
  const fixtures=pending.filter(fixture=>fixture.round===round)
   .sort((a,b)=>a.matchIndex-b.matchIndex);
  const involved=new Set(fixtures.flatMap(fixture=>[fixture.home,fixture.away]));
  const byeTeams=calendar.teams.filter(name=>!involved.has(name));
  return {ok:true,round,fixtures,remaining:fixtures.length,total:dMatches(calendar),
   totalRounds:calendar.roundCount,byeTeams};
 }
 function dMatches(calendar){return Math.floor(calendar.teamCount/2);}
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
  version:VERSION,build,validate,fixtureId,roundPairs,expectedPlayedCounts,
  inferCompletedRounds,nextFixture,nextRound,markPriorRounds,complete
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerFixtures=api;
})(typeof globalThis!=='undefined'?globalThis:this);
