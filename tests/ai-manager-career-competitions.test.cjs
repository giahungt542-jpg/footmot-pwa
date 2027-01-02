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
 assert.deepEqual(result.schedule.championsLeagueWeeks,[2,6,10,14,18,22,26,30]);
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
 assert.ok(playoff.fixtures.every(fixture=>fixture.week===32||fixture.week===34));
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


function playFixtureList(fixtures,{homeGoals=1,awayGoals=0,firstLegGoals=null,secondLegGoals=null}={}){
 let next=fixtures;
 for(const fixture of fixtures){
  const legScore=fixture.leg===1?firstLegGoals:fixture.leg===2?secondLegGoals:null;
  const hg=legScore?legScore[0]:homeGoals,ag=legScore?legScore[1]:awayGoals;
  const winner=hg>ag?fixture.home:ag>hg?fixture.away:null;
  const played=Competitions.completeFixture(next,fixture.id,hg,ag,
   '2038-05-01T18:00:00.000Z',winner?{winner}:{});
  assert.equal(played.ok,true,fixture.id+' should be recordable');
  next=played.fixtures;
 }
 return next;
}

test('C1 progresses from league phase through fair playoff, two-leg rounds and final',()=>{
 const original=build();
 assert.equal(original.ok,true);
 let c1=structuredClone(original.championsLeague);
 c1.fixtures=playFixtureList(c1.fixtures);
 c1.leagueFixtures=c1.fixtures;
 let transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 c1=transition.competition;
 assert.equal(c1.phase,'playoff');
 assert.equal(c1.fixtures.length,16);
 assert.equal(c1.direct.length,8);
 assert.equal(c1.playoff.length,16);

 c1.fixtures=playFixtureList(c1.fixtures,{firstLegGoals:[1,0],secondLegGoals:[0,0]});
 transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 c1=transition.competition;
 assert.equal(c1.phase,'round-of-16');
 assert.equal(c1.fixtures.length,16);
 assert.equal(c1.fixtures.every(f=>f.week===36||f.week===38),true);

 c1.fixtures=playFixtureList(c1.fixtures,{firstLegGoals:[1,0],secondLegGoals:[0,0]});
 transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 c1=transition.competition;
 assert.equal(c1.phase,'quarter-finals');
 assert.equal(c1.fixtures.length,8);
 assert.equal(c1.fixtures.every(f=>f.week===40||f.week===42),true);

 c1.fixtures=playFixtureList(c1.fixtures,{firstLegGoals:[1,0],secondLegGoals:[0,0]});
 transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 c1=transition.competition;
 assert.equal(c1.phase,'semi-finals');
 assert.equal(c1.fixtures.length,4);
 assert.equal(c1.fixtures.every(f=>f.week===44||f.week===46),true);

 c1.fixtures=playFixtureList(c1.fixtures,{firstLegGoals:[1,0],secondLegGoals:[0,0]});
 transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 c1=transition.competition;
 assert.equal(c1.phase,'final');
 assert.equal(c1.fixtures.length,1);
 assert.equal(c1.fixtures[0].week,48);

 c1.fixtures=playFixtureList(c1.fixtures,{homeGoals:2,awayGoals:0});
 transition=Competitions.advanceC1(c1,'2037/38');
 assert.equal(transition.ok,true);
 assert.equal(transition.competition.phase,'complete');
 assert.equal(typeof transition.competition.winner,'string');
});

test('a tied C1 aggregate needs an explicit extra-time or penalty winner',()=>{
 const c1=build().championsLeague;
 let fixtures=playFixtureList(c1.fixtures);
 let transition=Competitions.advanceC1({...c1,fixtures,leagueFixtures:fixtures},'2037/38');
 let playoff=transition.competition;
 fixtures=playFixtureList(playoff.fixtures,{firstLegGoals:[1,0],secondLegGoals:[1,0]});
 const unresolved=Competitions.resolveTwoLegWinners(fixtures);
 assert.equal(unresolved.ok,false);
 assert.equal(unresolved.error,'aggregate-tie-needs-decider');
 const pending=fixtures.map(fixture=>({...fixture,status:'scheduled',result:null}));
 const resolvedFixture=Competitions.completeFixture(pending,pending[1].id,1,0,
  '2038-05-01T18:00:00.000Z',{winner:pending[1].home});
 assert.equal(resolvedFixture.ok,true);
 const resolved=Competitions.resolveTwoLegWinners(resolvedFixture.fixtures);
 assert.equal(resolved.ok,true);
});

test('annual GWC progresses from eight groups through round of 16, quarter-finals, semi-finals and final',()=>{
 const original=build();
 assert.equal(original.ok,true);
 let gwc=structuredClone(original.globalClubWC);
 gwc.fixtures=playFixtureList(gwc.fixtures);
 gwc.groupFixtures=gwc.fixtures;
 let transition=Competitions.advanceGWC(gwc,'2037/38');
 assert.equal(transition.ok,true);
 gwc=transition.competition;
 assert.equal(gwc.phase,'round-of-16');
 assert.equal(gwc.fixtures.length,8);
 assert.equal(gwc.fixtures.every(f=>f.week===24),true);

 gwc.fixtures=playFixtureList(gwc.fixtures);
 transition=Competitions.advanceGWC(gwc,'2037/38');
 assert.equal(transition.ok,true);
 gwc=transition.competition;
 assert.equal(gwc.phase,'quarter-finals');
 assert.equal(gwc.fixtures.length,4);
 assert.equal(gwc.fixtures.every(f=>f.week===26),true);

 gwc.fixtures=playFixtureList(gwc.fixtures);
 transition=Competitions.advanceGWC(gwc,'2037/38');
 assert.equal(transition.ok,true);
 gwc=transition.competition;
 assert.equal(gwc.phase,'semi-finals');
 assert.equal(gwc.fixtures.length,2);
 assert.equal(gwc.fixtures.every(f=>f.week===28),true);

 gwc.fixtures=playFixtureList(gwc.fixtures);
 transition=Competitions.advanceGWC(gwc,'2037/38');
 assert.equal(transition.ok,true);
 gwc=transition.competition;
 assert.equal(gwc.phase,'final');
 assert.equal(gwc.fixtures.length,1);
 assert.equal(gwc.fixtures[0].week,30);

 gwc.fixtures=playFixtureList(gwc.fixtures,{homeGoals:2,awayGoals:0});
 transition=Competitions.advanceGWC(gwc,'2037/38');
 assert.equal(transition.ok,true);
 assert.equal(transition.competition.phase,'complete');
 assert.equal(typeof transition.competition.winner,'string');
});
