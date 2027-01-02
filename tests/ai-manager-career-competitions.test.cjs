'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');
const Competitions=require('../ai/ai-manager-career-competitions.js');

const clubs=Array.from({length:36},(_,index)=>({
 name:'Real Club '+String(index+1).padStart(2,'0'),
 powerRating:60+index
}));
const names=clubs.map(club=>club.name);
const careerTeams=names.slice(0,20);
const c1Teams=names.slice(0,36);
const gwcTeams=names.slice(0,32);
const build=()=>Competitions.build({
 seasonId:'2037/38',
 realClubNames:names,
 careerLeagueTeams:careerTeams,
 championsLeagueTeams:c1Teams,
 globalClubWCTeams:gwcTeams
},Fixtures);

test('Career League selection always keeps the selected real club and fills 19 places by strength',()=>{
 const result=Competitions.selectCareerLeagueTeams(clubs,'Real Club 36',(name,club)=>club.powerRating);
 assert.equal(result.ok,true);
 assert.equal(result.teamCount,20);
 assert.equal(result.teams.includes('Real Club 36'),true);
 assert.equal(new Set(result.teams).size,20);
 assert.deepEqual(result.teams.slice(0,3),['Real Club 36','Real Club 35','Real Club 34']);
 assert.equal(result.excludedCount,16);
 assert.equal(result.teams.includes('Real Club 36'),true);
 const keepRhinewald=Competitions.selectCareerLeagueTeams([...clubs,{name:'Rhinewald FC',powerRating:1}],
  'Real Club 36',(name,club)=>club.powerRating);
 assert.equal(keepRhinewald.ok,true);
 assert.equal(keepRhinewald.teams.includes('Rhinewald FC'),true);
});

test('Career League refuses an unknown or ambiguous selected club',()=>{
 assert.equal(Competitions.selectCareerLeagueTeams(clubs,'Imaginary FC',()=>70).error,
  'selected-club-not-real-or-unique');
 const duplicate=[...clubs,{...clubs[0]}];
 assert.equal(Competitions.selectCareerLeagueTeams(duplicate,'Real Club 01',()=>70).error,
  'selected-club-not-real-or-unique');
});

test('qualification is merit ordered and never auto-inserts the selected club',()=>{
 const ranked=names.slice(0,32);
 const result=Competitions.selectQualifiedTeams(clubs,ranked,32,{selectedClub:'Real Club 36'});
 assert.equal(result.ok,true);
 assert.equal(result.selectedClubQualified,false);
 assert.equal(result.selectedClubRank,0);
 assert.equal(result.teams.includes('Real Club 36'),false);
 const titleholder=Competitions.selectQualifiedTeams(clubs,ranked.slice(0,31),32,{
  titleholders:['Real Club 36'],selectedClub:'Real Club 36'
 });
 assert.equal(titleholder.ok,true);
 assert.equal(titleholder.teams[0],'Real Club 36');
 assert.equal(titleholder.selectedClubQualified,true);
});

test('qualification refuses to invent missing clubs or fill slots with duplicates',()=>{
 const result=Competitions.selectQualifiedTeams(clubs,names.slice(0,28),32);
 assert.equal(result.ok,false);
 assert.equal(result.error,'not-enough-qualified-real-clubs');
 assert.equal(result.qualified,28);
 const invalid=Competitions.selectQualifiedTeams(clubs,[...names.slice(0,31),'Placeholder FC'],32);
 assert.equal(invalid.ok,false);
 assert.equal(invalid.rejected.includes('Placeholder FC'),true);
});

test('parallel calendar builds a 20-club league, 36-club C1 and annual 32-club GWC',()=>{
 const result=build();
 assert.equal(result.ok,true,result.error||result.detail);
 assert.equal(Competitions.validate(result,Fixtures).ok,true);
 assert.equal(result.frequency,'annual');
 assert.equal(result.careerLeague.calendar.roundCount,38);
 assert.equal(result.careerLeague.calendar.fixtureCount,380);
 assert.equal(result.careerLeague.calendar.fixtures.length,380);
 assert.equal(result.championsLeague.fixtures.length,144);
 assert.equal(result.globalClubWC.fixtures.length,48);
 assert.equal(result.championsLeague.matchdays,8);
 assert.equal(result.globalClubWC.groupCount,8);
 assert.equal(result.globalClubWC.teamsPerGroup,4);
});

test('C1 league phase gives every club eight unique opponents, four home and four away',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const counts=new Map(names.map(name=>[name,{played:0,home:0,away:0,opponents:new Set()}]));
 for(const fixture of result.championsLeague.fixtures){
  const home=counts.get(fixture.home),away=counts.get(fixture.away);
  home.played++;home.home++;home.opponents.add(fixture.away);
  away.played++;away.away++;away.opponents.add(fixture.home);
 }
 for(const value of counts.values()){
  assert.equal(value.played,8);
  assert.equal(value.home,4);
  assert.equal(value.away,4);
  assert.equal(value.opponents.size,8);
 }
 for(let round=1;round<=8;round++){
  const matchday=result.championsLeague.fixtures.filter(fixture=>fixture.round===round);
  assert.equal(matchday.length,18);
  assert.equal(new Set(matchday.flatMap(fixture=>[fixture.home,fixture.away])).size,36);
 }
});

test('GWC draws eight groups of four and schedules three complete group matchdays',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const gwc=result.globalClubWC;
 assert.deepEqual(Object.keys(gwc.groups),['A','B','C','D','E','F','G','H']);
 for(const group of Object.values(gwc.groups))assert.equal(group.length,4);
 for(let round=1;round<=3;round++){
  const fixtures=gwc.fixtures.filter(item=>item.round===round);
  assert.equal(fixtures.length,16);
  assert.equal(new Set(fixtures.flatMap(item=>[item.home,item.away])).size,32);
 }
});

test('the three group-stage schedules use separate midweek slots and no same-day club collisions',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const events=[...result.championsLeague.fixtures,...result.globalClubWC.fixtures];
 const keySet=new Set();
 for(const fixture of events){
  const key=[fixture.week,fixture.slot,fixture.home].join('|');
  const reverse=[fixture.week,fixture.slot,fixture.away].join('|');
  assert.equal(keySet.has(key),false);
  assert.equal(keySet.has(reverse),false);
  keySet.add(key);keySet.add(reverse);
 }
 assert.deepEqual(result.schedule.championsLeagueWeeks,[1,3,5,7,9,11,13,15]);
 assert.deepEqual(result.schedule.globalClubWCWeeks,[4,12,20]);
});

test('fixture completion is immutable, guarded and validates score/time',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const original=result.championsLeague.fixtures;
 const fixture=original[0];
 const completed=Competitions.completeFixture(original,fixture.id,2,1,'2037-08-01T18:00:00.000Z');
 assert.equal(completed.ok,true);
 assert.equal(completed.fixture.status,'played');
 assert.deepEqual(completed.fixture.result,{homeGoals:2,awayGoals:1,playedAt:'2037-08-01T18:00:00.000Z'});
 assert.equal(original[0].status,'scheduled');
 assert.equal(Competitions.completeFixture(completed.fixtures,fixture.id,1,0,
  '2037-08-01T18:00:00.000Z').error,'fixture-already-played');
 assert.equal(Competitions.completeFixture(original,fixture.id,-1,0,
  '2037-08-01T18:00:00.000Z').error,'invalid-result');
});

test('C1 league phase does not resolve until every fixture is played and then assigns fair merit places',()=>{
 const result=build();
 assert.equal(result.ok,true);
 assert.equal(Competitions.resolveC1LeaguePhase(result.championsLeague,'2037/38').error,
  'c1-league-phase-not-complete');
 let fixtures=result.championsLeague.fixtures;
 fixtures.forEach((fixture,index)=>{
  const played=Competitions.completeFixture(fixtures,fixture.id,
   index%3===0?2:1,index%3===0?0:1,'2038-05-01T18:00:00.000Z');
  assert.equal(played.ok,true);
  fixtures=played.fixtures;
 });
 const stage={...result.championsLeague,fixtures};
 const resolved=Competitions.resolveC1LeaguePhase(stage);
 assert.equal(resolved.ok,true);
 assert.equal(resolved.direct.length,8);
 assert.equal(resolved.playoff.length,16);
 assert.equal(resolved.eliminated.length,12);
 assert.equal(new Set([...resolved.direct,...resolved.playoff,...resolved.eliminated]).size,36);
 const playoff=Competitions.buildC1Playoffs(stage,'2037/38');
 assert.equal(playoff.ok,true);
 assert.equal(playoff.fixtures.length,16);
 assert.equal(playoff.fixtures.filter(fixture=>fixture.leg===1).length,8);
 assert.equal(playoff.fixtures.filter(fixture=>fixture.leg===2).length,8);
 assert.deepEqual([...new Set(playoff.fixtures.map(fixture=>fixture.week))].sort((a,b)=>a-b),[17,18]);
});

test('GWC group stage sends only the top two from each group to its round of 16',()=>{
 const result=build();
 assert.equal(result.ok,true);
 let fixtures=result.globalClubWC.fixtures;
 fixtures.forEach((fixture,index)=>{
  const homeGoals=index%2===0?2:0,awayGoals=index%2===0?0:1;
  const played=Competitions.completeFixture(fixtures,fixture.id,homeGoals,awayGoals,
   '2038-05-01T18:00:00.000Z');
  assert.equal(played.ok,true);
  fixtures=played.fixtures;
 });
 const stage={...result.globalClubWC,fixtures};
 const standings=Competitions.gwcGroupStandings(stage);
 assert.equal(standings.ok,true);
 assert.equal(standings.completed,true);
 const knockout=Competitions.buildGWCFinal16(stage,'2037/38');
 assert.equal(knockout.ok,true);
 assert.equal(knockout.fixtures.length,8);
 assert.equal(new Set(knockout.qualified).size,16);
 assert.ok(knockout.fixtures.every(fixture=>fixture.week===24&&fixture.slot==='gwc-midweek'));
});

test('calendar validator catches mutated C1 fixture identity and incomplete GWC groups',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const tampered=structuredClone(result);
 tampered.championsLeague.fixtures[0].away=tampered.championsLeague.fixtures[1].home;
 assert.equal(Competitions.validate(tampered,Fixtures).ok,false);
 const broken=structuredClone(result);
 broken.globalClubWC.groups.A.pop();
 assert.equal(Competitions.validate(broken,Fixtures).ok,false);
});


test('C1 progresses through playoff, round of 16, quarter-finals, semi-finals and final with no away-goals rule',()=>{
 const result=build();
 assert.equal(result.ok,true);
 const scoreFixtures=(fixtures,mode='two-leg')=>{
  let current=fixtures;
  fixtures.forEach((fixture,index)=>{
   const score=mode==='single'?[1,1,fixture.home]:[1,0,
    fixture.leg===2?fixture.home:null];
   const played=Competitions.completeFixture(current,fixture.id,...score.slice(0,2),
    '2038-05-01T18:00:00.000Z',score[2]);
   assert.equal(played.ok,true,played.error);
   current=played.fixtures;
  });
  return current;
 };
 let leagueFixtures=scoreFixtures(result.championsLeague.fixtures,'single');
 const c1={...result.championsLeague,fixtures:leagueFixtures};
 const playoffs=Competitions.buildC1Playoffs(c1,'2037/38');
 assert.equal(playoffs.ok,true);
 const playoffFixtures=scoreFixtures(playoffs.fixtures);
 const r16=Competitions.buildC1RoundOf16(c1,playoffFixtures,'2037/38');
 assert.equal(r16.ok,true);
 assert.equal(r16.fixtures.length,16);
  assert.deepEqual([...new Set(r16.fixtures.map(fixture=>fixture.week))].sort((a,b)=>a-b),[19,21]);
 const r16Fixtures=scoreFixtures(r16.fixtures);
 const qf=Competitions.buildC1QuarterFinals(r16Fixtures,'2037/38');
 assert.equal(qf.ok,true);
 assert.equal(qf.fixtures.length,8);
  assert.deepEqual([...new Set(qf.fixtures.map(fixture=>fixture.week))].sort((a,b)=>a-b),[22,23]);
 const qfFixtures=scoreFixtures(qf.fixtures);
 const sf=Competitions.buildC1SemiFinals(qfFixtures,'2037/38');
 assert.equal(sf.ok,true);
 assert.equal(sf.fixtures.length,4);
  assert.deepEqual([...new Set(sf.fixtures.map(fixture=>fixture.week))].sort((a,b)=>a-b),[25,26]);
 const sfFixtures=scoreFixtures(sf.fixtures);
 const final=Competitions.buildC1Final(sfFixtures,'2037/38');
 assert.equal(final.ok,true);
 assert.equal(final.fixtures.length,1);
 assert.equal(final.fixtures[0].week,28);
  assert.ok(final.fixtures.every(fixture=>fixture.week<=38));
 const invalidPenalty=Competitions.completeFixture(final.fixtures,final.fixtures[0].id,1,1,
  '2038-06-01T18:00:00.000Z','not-a-finalist');
 assert.equal(invalidPenalty.error,'invalid-penalty-winner');
 const completedFinal=Competitions.completeFixture(final.fixtures,final.fixtures[0].id,1,1,
  '2038-06-01T18:00:00.000Z',final.fixtures[0].home);
 assert.equal(completedFinal.ok,true);
 const champion=Competitions.resolveSingleLegTies(completedFinal.fixtures,1);
 assert.equal(champion.ok,true);
 assert.equal(champion.winners[0],final.fixtures[0].home);
});

test('Global Club WC progresses annually through group stage, round of 16, quarter-finals, semi-finals and final',()=>{
 const result=build();
 assert.equal(result.ok,true);
 let groupFixtures=result.globalClubWC.fixtures;
 groupFixtures.forEach((fixture,index)=>{
  const played=Competitions.completeFixture(groupFixtures,fixture.id,index%2?2:0,index%2?0:1,
   '2038-05-01T18:00:00.000Z');
  assert.equal(played.ok,true);
  groupFixtures=played.fixtures;
 });
 const groups={...result.globalClubWC,fixtures:groupFixtures};
 const r16=Competitions.buildGWCFinal16(groups,'2037/38');
 assert.equal(r16.ok,true);
 let stageFixtures=r16.fixtures;
 stageFixtures.forEach(fixture=>{
  const played=Competitions.completeFixture(stageFixtures,fixture.id,1,1,
   '2038-05-10T18:00:00.000Z',fixture.home);
  assert.equal(played.ok,true);
  stageFixtures=played.fixtures;
 });
 const qf=Competitions.buildGWCQuarterFinals(stageFixtures,'2037/38');
 assert.equal(qf.ok,true);
 assert.equal(qf.fixtures.length,4);
 stageFixtures=qf.fixtures;
 stageFixtures.forEach(fixture=>{
  const played=Competitions.completeFixture(stageFixtures,fixture.id,2,0,
   '2038-05-20T18:00:00.000Z');
  assert.equal(played.ok,true);
  stageFixtures=played.fixtures;
 });
 const sf=Competitions.buildGWCSemiFinals(stageFixtures,'2037/38');
 assert.equal(sf.ok,true);
 assert.equal(sf.fixtures.length,2);
 stageFixtures=sf.fixtures;
 stageFixtures.forEach(fixture=>{
  const played=Competitions.completeFixture(stageFixtures,fixture.id,1,0,
   '2038-05-25T18:00:00.000Z');
  assert.equal(played.ok,true);
  stageFixtures=played.fixtures;
 });
 const final=Competitions.buildGWCFinal(stageFixtures,'2037/38');
 assert.equal(final.ok,true);
 assert.equal(final.fixtures.length,1);
 assert.equal(final.fixtures[0].week,35);
 const played=Competitions.completeFixture(final.fixtures,final.fixtures[0].id,0,1,
  '2038-05-30T18:00:00.000Z');
 assert.equal(played.ok,true);
 const champion=Competitions.resolveSingleLegTies(played.fixtures,1);
 assert.equal(champion.ok,true);
 assert.equal(champion.winners[0],final.fixtures[0].away);
});

test('knockout resolution refuses draws without a valid shootout winner and duplicate teams',()=>{
 const fixtures=[
  {tie:1,home:'A',away:'B',status:'played',result:{homeGoals:1,awayGoals:1}},
 ];
 assert.equal(Competitions.resolveSingleLegTies(fixtures,1).error,'penalties-required');
 const invalid=Competitions.resolveSingleLegTies([
  {tie:1,home:'A',away:'B',status:'played',result:{homeGoals:2,awayGoals:0}},
  {tie:2,home:'C',away:'A',status:'played',result:{homeGoals:1,awayGoals:0}}
 ],2);
 assert.equal(invalid.error,'duplicate-knockout-team');
});


test('shared Career cup calendar advances stages automatically and resolves every annual champion',()=>{
 const result=build();
 assert.equal(result.ok,true);
 let competitions={
  version:Competitions.VERSION,seasonId:'2037/38',
  championsLeague:result.championsLeague,
  globalClubWC:result.globalClubWC
 };
 assert.equal(Competitions.fixturesForWeek(competitions,1).fixtures.length,18);
 assert.equal(Competitions.fixturesForWeek(competitions,4).fixtures.length,16);
 assert.equal(Competitions.nextDueWeek(competitions,1),1);
 const complete=(items,score)=>{
  let current=items;
  items.forEach(fixture=>{
   const [homeGoals,awayGoals,penaltyWinner]=score(fixture);
   const saved=Competitions.completeFixture(current,fixture.id,homeGoals,awayGoals,
    '2038-05-01T18:00:00.000Z',penaltyWinner||null);
   assert.equal(saved.ok,true,saved.error);
   current=saved.fixtures;
  });
  return current;
 };
 const advance=(field,stageName,fixtures)=>{
  const key=field==='Champions League'?'championsLeague':'globalClubWC';
  const current=competitions[key];
  const updated=stageName
   ? {...current,stages:{...(current.stages||{}),[stageName]:fixtures}}
   : {...current,fixtures};
  const result=key==='championsLeague'
   ? Competitions.advanceC1Stages(updated,competitions.seasonId)
   : Competitions.advanceGWCStages(updated,competitions.seasonId);
  assert.equal(result.ok,true,result.error);
  competitions={...competitions,[key]:result.competition};
  return result.created;
 };
 assert.equal(advance('Champions League',null,complete(competitions.championsLeague.fixtures,()=>[1,0])),'playoff');
 const playoff=competitions.championsLeague.stages.playoff;
 assert.equal(playoff.length,16);
 assert.equal(advance('Champions League','playoff',complete(playoff,f=>[1,0,f.leg===2?f.home:null])),'round-of-16');
 const c1r16=competitions.championsLeague.stages.roundOf16;
 assert.equal(advance('Champions League','roundOf16',complete(c1r16,f=>[1,0,f.leg===2?f.home:null])),'quarter-final');
 const c1qf=competitions.championsLeague.stages.quarterFinal;
 assert.equal(advance('Champions League','quarterFinal',complete(c1qf,f=>[1,0,f.leg===2?f.home:null])),'semi-final');
 const c1sf=competitions.championsLeague.stages.semiFinal;
 assert.equal(advance('Champions League','semiFinal',complete(c1sf,f=>[1,0,f.leg===2?f.home:null])),'final');
 const c1final=competitions.championsLeague.stages.final;
 advance('Champions League','final',complete(c1final,()=>[2,1]));
 assert.equal(competitions.championsLeague.champion,c1final[0].home);
 advance('Global Club WC',null,complete(competitions.globalClubWC.fixtures,f=>[
  f.round===1?2:f.round===2?0:1,f.round===1?0:f.round===2?2:1
 ]));
 assert.equal(advance('Global Club WC',competitions.globalClubWC.fixtures),'round-of-16');
 const gwc16=competitions.globalClubWC.stages.roundOf16;
 assert.equal(advance('Global Club WC','roundOf16',complete(gwc16,f=>[1,1,f.home])),'quarter-final');
 const gwcqf=competitions.globalClubWC.stages.quarterFinal;
 assert.equal(advance('Global Club WC','quarterFinal',complete(gwcqf,()=>[2,0])),'semi-final');
 const gwcsf=competitions.globalClubWC.stages.semiFinal;
 assert.equal(advance('Global Club WC','semiFinal',complete(gwcsf,()=>[0,1])),'final');
 const gwcfinal=competitions.globalClubWC.stages.final;
 advance('Global Club WC','final',complete(gwcfinal,()=>[0,1]));
 assert.equal(competitions.globalClubWC.champion,gwcfinal[0].away);
 const audit=Competitions.validateCompetitions(competitions,'2037/38');
 assert.equal(audit.ok,true,audit.error);
 assert.equal(audit.completed,true);
 assert.equal(Competitions.nextDueWeek(competitions,1),null);
});

test('shared cup week query rejects collisions rather than silently double-booking a club',()=>{
 const result=build();
 const competitions={version:Competitions.VERSION,seasonId:'2037/38',
  championsLeague:result.championsLeague,globalClubWC:result.globalClubWC};
 const bad=JSON.parse(JSON.stringify(competitions));
 bad.globalClubWC.fixtures[0].week=bad.championsLeague.fixtures[0].week;
 bad.globalClubWC.fixtures[0].slot=bad.championsLeague.fixtures[0].slot;
 bad.globalClubWC.fixtures[0].home=bad.championsLeague.fixtures[0].home;
 const audit=Competitions.validateCompetitions(bad,'2037/38');
 assert.equal(audit.ok,false);
 assert.equal(audit.error,'career-competition-week-collision');
});


test('annual GWC qualification gives 16 Career League places and 16 external places without privileging the managed club',()=>{
 const all=Array.from({length:36},(_,index)=>'Club '+String(index+1));
 const career=all.slice(0,20);
 const rankedCareer=career.slice();
 const external=all.slice(20);
 const ordinary=Competitions.selectAnnualGWCParticipants(
  all,career,rankedCareer,external,{selectedClub:'Club 20'}
 );
 assert.equal(ordinary.ok,true);
 assert.equal(ordinary.teams.length,32);
 assert.equal(ordinary.careerLeaguePlaces.length,16);
 assert.equal(ordinary.externalPlaces.length,16);
 assert.equal(ordinary.teams.includes('Club 20'),false);
 assert.equal(ordinary.selectedClubQualified,false);
 assert.equal(ordinary.selectedClubCareerRank,20);
 assert.equal(ordinary.rule,'top-16-career-league-plus-16-external-real-clubs');
 const titleholder=Competitions.selectAnnualGWCParticipants(
  all,career,rankedCareer,external,{selectedClub:'Club 20',titleholders:['Club 20']}
 );
 assert.equal(titleholder.ok,true);
 assert.equal(titleholder.teams.includes('Club 20'),true);
 assert.equal(titleholder.selectedClubQualified,true);
 assert.equal(titleholder.usedTitleholderPlaces,1);
 const invalid=Competitions.selectAnnualGWCParticipants(
  all,career,rankedCareer,['Club 20',...external.slice(0,15)],{selectedClub:'Club 20'}
 );
 assert.equal(invalid.ok,false);
 assert.equal(invalid.error,'invalid-annual-gwc-qualification-input');
});
