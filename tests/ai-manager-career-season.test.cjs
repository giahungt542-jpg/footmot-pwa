'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Career=require('../ai/ai-manager-career-season.js');
const Manager=require('../ai/ai-manager-career.js');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');
const Finance=require('../ai/ai-manager-career-finance.js');
const World=require('../ai/ai-manager-career-world.js');

function buildScenario({complete=true,otherLeagueComplete=true}={}){
 const seasonId='2037/38';
 const teams=['Alpha FC','Beta FC','Gamma FC','Delta FC'];
 const otherTeams=['Other One FC','Other Two FC'];
 const clubs=[
  ...teams.map((name,index)=>({name,domesticLeague:'League A',powerRating:76+index,value:20})),
  ...otherTeams.map((name,index)=>({name,domesticLeague:'League B',powerRating:70+index,value:12}))
 ];
 const players=clubs.map((club,index)=>({
  id:'career-player-'+index,name:'Player '+index,club:club.name,
  position:'CM',age:24+index,ovr:76+index,valueNum:12,status:'Trụ cột'
 }));
 const season={
  seasonId,
  phaseByLeague:{'League A':1,'League B':4},
  standings:{
   'League A':teams.map((club,index)=>({
    club,played:0,win:0,draw:0,loss:0,gf:0,ga:0,points:0,rank:index+1
   })),
   'League B':otherTeams.map((club,index)=>({
    club,played:otherLeagueComplete?38:12,win:10,draw:8,loss:otherLeagueComplete?20:2,
    gf:35,ga:40,points:38,rank:index+1
   }))
  },
  sched:{'League A':{season:seasonId,teams:teams.slice(),fill:[],marker:'shared-ai-world'}},
  history:[],matchHistory:[],playerSeasonStats:{},cupStats:{},cupStatLedger:{},
  budgets:{},brackets:{'Champions League':{qf:[],sf:[],final:{winner:'Winner FC'}}}
 };
 const appointment=Manager.takeOffice(season,clubs,'Alpha FC','2027-01-02T09:00:00.000Z');
 assert.equal(appointment.ok,true);
 const calendar=Fixtures.build(seasonId,'League A',teams);
 assert.equal(calendar.ok,true);
 calendar.realTeams=teams.slice();
 let next=calendar;
 if(complete){
  for(let round=1;round<=calendar.roundCount;round++){
   const pending=Fixtures.nextRound(next);
   assert.equal(pending.round,round);
   for(const fixture of pending.fixtures){
    const result=Fixtures.complete(next,fixture.id,
     fixture.home==='Alpha FC'?2:0,fixture.away==='Alpha FC'?2:0,
     '2027-01-02T10:00:00.000Z');
    assert.equal(result.ok,true);
    next=result.calendar;
   }
  }
  season.standings['League A'].forEach(row=>{row.played=calendar.fixturesPerClub;});
 }else{
  const fixture=next.fixtures[0];
  const result=Fixtures.complete(next,fixture.id,1,0,'2027-01-02T10:00:00.000Z');
  assert.equal(result.ok,true);
  next=result.calendar;
  season.standings['League A'][0].played=1;
  season.standings['League A'][1].played=1;
 }
 const boardBase=Manager.createBoardPlan(seasonId,'Alpha FC','League A',80,teams.length,calendar.fixturesPerClub);
 assert.equal(boardBase.ok,true);
 let board=boardBase.board;
 const managedFixtures=calendar.fixtures.filter(f=>f.home==='Alpha FC'||f.away==='Alpha FC')
  .sort((a,b)=>a.round-b.round);
 if(complete){
  managedFixtures.forEach((fixture,index)=>{
   const recorded=Manager.recordBoardMatch(board,{
    home:fixture.home,away:fixture.away,
    scoreHome:fixture.home==='Alpha FC'?2:0,
    scoreAway:fixture.away==='Alpha FC'?2:0,
    round:index+1,rank:1,playedAt:'2027-01-02T10:00:00.000Z'
   });
   assert.equal(recorded.ok,true);
   board=recorded.board;
  });
 }
 season.managerCareerSchedules={
  'League A':{season:seasonId,teams:teams.slice(),realTeams:teams.slice(),fill:[],swing:{}}
 };
 const decision=appointment.career;
 decision.active.calendar=next;
 decision.active.board=board;
 decision.active.substitutionPlan={version:1,orders:[]};
 const backup=World.createBackup(players,clubs,season,'2027-01-02T08:59:00.000Z');
 assert.equal(backup.ok,true);
 const initialized=World.initialize(backup.world,Finance,'2027-01-02T09:01:00.000Z');
 assert.equal(initialized.ok,true);
 season.budgets=initialized.budgets;
 season.financeBudgetSeasonId=seasonId;
 season.financeBudgetModelV1=true;
 season.managerCareer={...decision,world:initialized.world};
 const captured=World.captureCurrent(initialized.world,initialized.players,initialized.clubs,season);
 assert.equal(captured.ok,true);
 season.managerCareer={...season.managerCareer,world:captured.world};
 return {
  season,players:initialized.players,clubs:initialized.clubs,active:season.managerCareer.active,
  originalPlayers:structuredClone(initialized.players),
  originalClubs:structuredClone(initialized.clubs),
  originalSeason:structuredClone(season),
  originalBaseline:structuredClone(backup.world.baseline),
  teams,otherTeams,world:captured.world
 };
}

test('complete Manager Career season rolls forward privately with a fresh real-club calendar and board',()=>{
 const scenario=buildScenario();
 const sharedSchedule=structuredClone(scenario.season.sched);
 const archive={seasonId:'2037/38',leagues:{}};
 const nextBrackets={brackets:{'Champions League':{qf:[],sf:[],final:{winner:null}}}};
 const result=Career.rollover({
  ...scenario,fixturesApi:Fixtures,managerApi:Manager,financeApi:Finance,
  archive,nextBrackets,nextClubStrength:82
 });
 assert.equal(result.ok,true);
 assert.equal(result.season.seasonId,'2038/39');
 assert.equal(result.season.history.length,1);
 assert.equal(result.season.history[0].seasonId,'2037/38');
 assert.equal(result.season.managerCareer.active.clubName,'Alpha FC');
 assert.equal(result.season.managerCareer.active.currentSeasonId,'2038/39');
 assert.equal(result.season.managerCareer.active.board.seasonId,'2038/39');
 assert.equal(result.season.managerCareer.active.board.completedMatches,0);
 assert.equal(result.season.managerCareer.active.board.matchesManaged,0);
 assert.deepEqual(result.season.managerCareer.active.substitutionPlan,{version:1,orders:[]});
 assert.equal(result.season.managerCareer.active.calendar.seasonId,'2038/39');
 assert.deepEqual(result.season.managerCareer.active.calendar.teams,scenario.teams);
 assert.equal(result.season.managerCareer.active.calendar.fill,undefined);
 assert.equal(result.season.managerCareer.active.calendar.roundCount,6);
 assert.equal(result.season.managerCareer.active.calendar.fixtures.length,12);
 assert.ok(result.season.managerCareer.active.calendar.fixtures.every(f=>
  scenario.teams.includes(f.home)&&scenario.teams.includes(f.away)));
 assert.deepEqual(result.season.managerCareerSchedules['League A'].teams,scenario.teams);
 assert.deepEqual(result.season.managerCareerSchedules['League A'].fill,[]);
 assert.deepEqual(result.season.sched,sharedSchedule,
  'ordinary AI World schedules remain unchanged');
 assert.deepEqual(result.season.standings['League A'].map(row=>row.played),[0,0,0,0]);
 assert.deepEqual(result.season.standings['League B'].map(row=>row.played),[0,0]);
 assert.equal(result.season.phaseByLeague['League A'],1);
 assert.equal(result.season.phaseByLeague['League B'],1);
 assert.deepEqual(result.season.matchHistory,[]);
 assert.deepEqual(result.season.playerSeasonStats,{});
 assert.equal(result.players[0].age,scenario.originalPlayers[0].age+1);
 assert.equal(result.clubs.every(club=>club.finance.seasonId==='2038/39'),true);
 assert.equal(result.season.financeBudgetSeasonId,'2038/39');
 assert.equal(scenario.season.seasonId,'2037/38','source season object is not mutated');
 assert.equal(scenario.players[0].age,scenario.originalPlayers[0].age,'source roster is not mutated');

 const captured=World.captureCurrent(result.season.managerCareer.world,
  result.players,result.clubs,result.season);
 assert.equal(captured.ok,true);
 assert.equal(captured.world.seasonId,'2037/38','initial season remains the immutable baseline identifier');
 assert.equal(captured.world.currentSeasonId,'2038/39');
 assert.equal(captured.world.data.season.seasonId,'2038/39');
 assert.equal(World.validate(captured.world).ok,true);
 assert.equal(World.matchesCurrent(captured.world,result.players,result.clubs,result.season).matches,true);
 const restored=World.restore(captured.world);
 assert.equal(restored.ok,true);
 const restoredSnapshot={players:restored.players,clubs:restored.clubs,season:restored.season};
 assert.equal(World.hash(restoredSnapshot),World.hash(scenario.originalBaseline),
  'the original universe backup remains byte-for-byte restorable after rollover');
});

test('season rollover accepts a mid-season appointment with only the post-appointment matches managed',()=>{
 const scenario=buildScenario();
 const total=scenario.active.calendar.fixturesPerClub;
 const startMatchesPlayed=2;
 let board=Manager.createBoardPlan('2037/38','Alpha FC','League A',80,4,total).board;
 board.completedMatches=startMatchesPlayed;
 const managerFixtures=scenario.active.calendar.fixtures
  .filter(f=>f.home==='Alpha FC'||f.away==='Alpha FC')
  .sort((a,b)=>a.round-b.round);
 managerFixtures.slice(startMatchesPlayed).forEach((fixture,index)=>{
  const round=startMatchesPlayed+index+1;
  const recorded=Manager.recordBoardMatch(board,{
   home:fixture.home,away:fixture.away,
   scoreHome:fixture.home==='Alpha FC'?2:0,
   scoreAway:fixture.away==='Alpha FC'?2:0,
   round,rank:1,playedAt:'2027-01-02T10:00:00.000Z'
  });
  assert.equal(recorded.ok,true);
  board=recorded.board;
 });
 scenario.active.startMatchesPlayed=startMatchesPlayed;
 scenario.active.board=board;
 scenario.season.managerCareer.active.startMatchesPlayed=startMatchesPlayed;
 scenario.season.managerCareer.active.board=board;
 const result=Career.rollover({
  ...scenario,fixturesApi:Fixtures,managerApi:Manager,financeApi:Finance,
  archive:{seasonId:'2037/38',leagues:{}},
  nextBrackets:{brackets:{'Champions League':{qf:[],sf:[],final:{winner:null}}}},
  nextClubStrength:82
 });
 assert.equal(result.ok,true);
 assert.equal(result.summary.matchesManaged,total-startMatchesPlayed);
 assert.equal(result.season.managerCareer.active.startMatchesPlayed,0);
});

test('rollover refuses a partially played Manager Career calendar without mutating its source',()=>{
 const scenario=buildScenario({complete:false});
 const before=structuredClone({players:scenario.players,clubs:scenario.clubs,season:scenario.season});
 const result=Career.rollover({
  ...scenario,fixturesApi:Fixtures,managerApi:Manager,financeApi:Finance,
  archive:{seasonId:'2037/38'},nextBrackets:{brackets:{}},nextClubStrength:82
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'career-league-progress-invalid');
 assert.deepEqual({players:scenario.players,clubs:scenario.clubs,season:scenario.season},before);
});

test('rollover waits for the other domestic leagues to finish as well',()=>{
 const scenario=buildScenario({otherLeagueComplete:false});
 const result=Career.rollover({
  ...scenario,fixturesApi:Fixtures,managerApi:Manager,financeApi:Finance,
  archive:{seasonId:'2037/38'},nextBrackets:{brackets:{}},nextClubStrength:82
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'other-leagues-not-complete');
 assert.deepEqual(result.leagues,['League B']);
});

test('rollover requires the current season to be archived only once',()=>{
 const scenario=buildScenario();
 scenario.season.history=[{seasonId:'2037/38'}];
 const result=Career.validate({
  season:scenario.season,active:scenario.active,
  fixturesApi:Fixtures,managerApi:Manager
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'season-already-archived');
});


test('dedicated 20-club Career League rollover keeps the domestic board identity and full 38-round format',()=>{
 const seasonId='2037/38',competition='Manager Career League';
 const teams=Array.from({length:20},(_,index)=>'Career Club '+String(index+1).padStart(2,'0'));
 const otherTeams=['Domestic One','Domestic Two'];
 const clubs=[
  ...teams.map((name,index)=>({name,domesticLeague:'League A',powerRating:74+index%12,value:20})),
  ...otherTeams.map((name,index)=>({name,domesticLeague:'League A',powerRating:70+index,value:12}))
 ];
 const players=clubs.flatMap((club,index)=>Array.from({length:club.domesticLeague==='League A'&&
   teams.includes(club.name)?11:1},(_,squadIndex)=>({
  id:'mcl-player-'+index+'-'+squadIndex,name:'MCL Player '+index+'-'+squadIndex,
  club:club.name,position:'CM',age:22+(index+squadIndex)%10,
  ovr:70+(index+squadIndex)%20,valueNum:12,status:'Trụ cột'
 })));
 const baseSeason={
  seasonId,phaseByLeague:{'League A':4},
  standings:{'League A':otherTeams.map((club,index)=>({
   club,rank:index+1,played:38,win:15,draw:8,loss:15,gf:40,ga:38,form:['W']
  }))},
  sched:{'League A':{season:seasonId,teams:otherTeams.slice(),fill:[],marker:'ordinary-ai-world'}},
  history:[],matchHistory:[],playerSeasonStats:{},cupStats:{},cupStatLedger:{},
  budgets:{},brackets:{'Champions League':{qf:[],sf:[],final:{winner:null}}}
 };
 const backup=World.createBackup(players,clubs,baseSeason,'2027-01-02T08:59:00.000Z');
 assert.equal(backup.ok,true);
 const careerSeason=structuredClone(baseSeason);
 const appointment=Manager.takeCareerOffice(careerSeason,clubs,teams[0],'2027-01-02T09:00:00.000Z');
 assert.equal(appointment.ok,true);
 careerSeason.standings[competition]=teams.map((club,index)=>({
  club,rank:index+1,played:0,win:0,draw:0,loss:0,gf:0,ga:0,form:[]
 }));
 careerSeason.phaseByLeague={...careerSeason.phaseByLeague,[competition]:1};
 careerSeason.managerCareerCompetition={version:1,leagueName:competition,teams:teams.slice()};
 const calendar=Fixtures.build(seasonId,competition,teams);
 assert.equal(calendar.ok,true);
 calendar.realTeams=teams.slice();
 let complete=calendar;
 for(let round=1;round<=38;round++){
  const pending=Fixtures.nextRound(complete);
  assert.equal(pending.ok,true);
  assert.equal(pending.round,round);
  for(const fixture of pending.fixtures){
   const result=Fixtures.complete(complete,fixture.id,1,0,'2027-06-01T10:00:00.000Z');
   assert.equal(result.ok,true);
   complete=result.calendar;
  }
 }
 careerSeason.standings[competition].forEach(row=>{row.played=38;});
 let board=Manager.createBoardPlan(seasonId,teams[0],'League A',82,20,38).board;
 for(const fixture of complete.fixtures.filter(item=>item.home===teams[0]||item.away===teams[0])){
  const recorded=Manager.recordBoardMatch(board,{
   home:fixture.home,away:fixture.away,
   scoreHome:fixture.result.homeGoals,scoreAway:fixture.result.awayGoals,
   round:fixture.round,rank:1,playedAt:fixture.result.playedAt
  });
  assert.equal(recorded.ok,true);
  board=recorded.board;
 }
 const active={
  ...appointment.career.active,careerLeagueName:competition,careerTeams:teams.slice(),
  calendar:complete,board,substitutionPlan:{version:1,orders:[]}
 };
 careerSeason.managerCareerSchedules={[competition]:{
  season:seasonId,teams:teams.slice(),realTeams:teams.slice(),fill:[],swing:{}
 }};
 const initialized=World.initialize(backup.world,Finance,'2027-01-02T09:01:00.000Z');
 assert.equal(initialized.ok,true);
 careerSeason.budgets=initialized.budgets;
 careerSeason.financeBudgetSeasonId=seasonId;
 careerSeason.financeBudgetModelV1=true;
 careerSeason.managerCareer={...appointment.career,active,world:initialized.world};
 const captured=World.captureCurrent(initialized.world,initialized.players,initialized.clubs,careerSeason);
 assert.equal(captured.ok,true);
 careerSeason.managerCareer={...careerSeason.managerCareer,world:captured.world};
 const result=Career.rollover({
  players:initialized.players,clubs:initialized.clubs,season:careerSeason,active,
  fixturesApi:Fixtures,managerApi:Manager,financeApi:Finance,
  archive:{seasonId,leagues:{[competition]:{champion:teams[0]}}},
  nextBrackets:{brackets:{'Champions League':{qf:[],sf:[],final:{winner:null}}}},
  nextClubStrength:82
 });
 assert.equal(result.ok,true);
 assert.equal(result.season.seasonId,'2038/39');
 assert.equal(result.season.managerCareer.active.careerLeagueName,competition);
 assert.deepEqual(result.season.managerCareer.active.careerTeams,teams);
 assert.equal(result.season.managerCareer.active.calendar.teamCount,20);
 assert.equal(result.season.managerCareer.active.calendar.roundCount,38);
 assert.equal(result.season.managerCareer.active.calendar.fixtureCount,380);
 assert.equal(result.season.managerCareer.active.calendar.fixtures.length,380);
 assert.equal(result.season.managerCareer.active.board.leagueName,'League A');
 assert.equal(result.season.managerCareer.active.board.totalMatches,38);
 assert.equal(result.season.managerCareerSchedules[competition].teams.length,20);
 assert.deepEqual(result.season.sched['League A'].teams,otherTeams,
  'the separate competition never rewrites the ordinary domestic schedule');
 assert.equal(result.season.history.length,1);
 const newCapture=World.captureCurrent(result.season.managerCareer.world,
  result.players,result.clubs,result.season);
 assert.equal(newCapture.ok,true);
 assert.equal(World.matchesCurrent(newCapture.world,result.players,result.clubs,result.season).matches,true);
});
