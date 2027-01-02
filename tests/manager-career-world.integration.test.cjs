'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const World=require('../ai/ai-manager-career-world.js');
const Market=require('../ai/ai-manager-career-market.js');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');
const ROOT=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
const data=JSON.parse(fs.readFileSync(path.join(ROOT,'footmot-data.json'),'utf8'));
function sourceBetween(source,startText,endText){
 const start=source.indexOf(startText);
 const end=source.indexOf(endText,start);
 assert.ok(start>=0&&end>start,'source block must exist: '+startText);
 return source.slice(start,end);
}
function runLeagueHelpers(clubs,season){
 const block=sourceBetween(html,'function managerCareerRealLeagueReadiness(league,rows){',
  'function managerCareerErrorMessage(code){');
 const context={CLUBS:clubs,SEASON:season,cloneFootmotValue:value=>structuredClone(value),
  window:{FOOTMOTManagerCareerFixtures:Fixtures},MANAGER_CAREER_MAX_TEAMS:64,
  MANAGER_CAREER_LEAGUE_NAME:'Manager Career League',PLAYERS:[]};
 vm.runInNewContext(block+
  '\nthis.readiness=managerCareerRealLeagueReadiness;this.schedule=managerCareerRealLeagueSchedule;',context);
 return context;
}

test('normal app boot and legacy finance helpers do not run initializeWorld',()=>{
 const block=sourceBetween(html,'function managerCareerFinanceApi(){',
  'function financeMoneyM(value,decimals=1){');
 let initializeCalls=0;
 const finance={initializeWorld(){initializeCalls++;return {ok:true,players:[],clubs:[]};}};
 const world={validate(){return {ok:true};}};
 const context={SEASON:{seasonId:'2037/38'},PLAYERS:[],CLUBS:[],
  window:{FOOTMOTManagerCareerFinance:finance,FOOTMOTManagerCareerWorld:world}};
 vm.runInNewContext(block+
  '\nthis.refresh=refreshManagerCareerFinanceWorld;this.sync=syncManagerCareerFinanceBudgetSeason;',context);
 assert.equal(context.refresh().skipped,true);
 assert.equal(context.sync().skipped,true);
 assert.equal(initializeCalls,0);
});

test('appointment order is confirmation, isolated durable backup, then one-time migration',()=>{
 const block=sourceBetween(html,'async function startManagerCareer(name){',
  'function renderManagerCareerDeleteControl(){');
 const confirm=block.indexOf("askConfirm('Xác nhận trở thành HLV trưởng");
 const backup=block.indexOf('worldApi.createBackup(');
 const durableBackup=block.indexOf('persistManagerCareerBundle(backupBundle)');
 const migration=block.indexOf('worldApi.initialize(');
 assert.ok(confirm>=0&&backup>confirm,'migration cannot start before the user confirms');
 assert.ok(durableBackup>backup,'Career backup must be stored separately before migration');
 assert.ok(migration>durableBackup,'finance initialization must run after the durable isolated backup');
 assert.match(block,/const careerSeason=cloneFootmotValue\(rollbackSnapshot\.season\)/);
 assert.match(block,/managerCareerRealLeagueSchedule\(careerLeagueName,careerRows,careerSeason\)/);
 assert.match(block,/calendar\.teamCount!==20/);
 assert.match(block,/calendar\.roundCount!==38/);
 assert.match(block,/calendar\.fixtures\.length!==380/);
 assert.match(block,/schedule\.fill\.length!==0/);
 assert.match(block,/calendar\.fixturesPerClub/);
 assert.match(block,/recoveryBundle=backupBundle/);
 assert.match(block,/careerCommitted=true/);
 assert.match(block,/setFootmotDataContext\(\{kind:'career',careerId:captured\.world\.careerId/);
 assert.match(block,/if\(careerCommitted\)[\s\S]*?setFootmotDataContext\(\{kind:'career'/,
  'a post-commit UI error cannot roll back a durable Career World');
});

test('Career saves and deletion use only the separate Career World store',()=>{
 assert.ok(html.includes("const LS_CAREER_BUNDLE = 'footmot_v5_career_bundle'"));
 const save=sourceBetween(html,'async function saveData(options = {}){','async function rollbackMutationSnapshot');
 assert.ok(save.includes('FOOTMOTCareerScopeActive===true'));
 assert.ok(save.includes('persistManagerCareerBundle(payload)'));
 assert.ok(save.includes('captureManagerCareerWorldForSave()'));
 assert.ok(html.includes('window.footmot.saveCareerData(bundle)'));
 const deletion=sourceBetween(html,'async function deleteManagerCareer(){','async function switchManagerCareerClub(){');
 assert.ok(deletion.includes('deleteManagerCareerBundle()'));
 assert.doesNotMatch(deletion,/persistMutationOrRollback|saveData\(/,
  'deleting Career must not write to the ordinary save');
});
function buildAppointmentHarness(options={}){
 const managerApi=require('../ai/ai-manager-career.js');
 const Finance=require('../ai/ai-manager-career-finance.js');
 const names=['North FC','South FC'];
 const players=names.map((club,index)=>({
  id:'career-player-'+index,name:'Career Player '+index,club,
  position:'ST',ovr:72,valueNum:2,age:25,status:'Dự bị'
 }));
 const clubs=names.map(name=>({
  name,domesticLeague:'Premier League',powerRating:72,value:20
 }));
 const season={
  seasonId:'2037/38',
  standings:{'Premier League':names.map(club=>({
   club,played:0,win:0,draw:0,loss:0,gf:0,ga:0,points:0
  }))},
  sched:{'Premier League':{season:'2037/38',teams:names.slice(),fill:[]}},
  phaseByLeague:{'Premier League':1}
 };
 const ordinary={players:structuredClone(players),clubs:structuredClone(clubs),season:structuredClone(season)};
 let careerStore=null,writes=0,deletes=0,ordinaryWrites=0;
 const alerts=[];
 const context={
  PLAYERS:players,CLUBS:clubs,SEASON:season,
  MANAGER_CAREER_LEAGUE_NAME:'Manager Career League',
  window:{FOOTMOTCareerScopeActive:false,FOOTMOTDataContext:{kind:'ordinary'},
   FOOTMOTManagerCareerFixtures:Fixtures},
  managerCareerApi:()=>managerApi,
  managerCareerWorldApi:()=>World,
  managerCareerFinanceApi:()=>Finance,
   managerCareerMarketApi:()=>Market,
  managerCareerBuildCompetitionTeams(selectedClub){
   const teams=['North FC','South FC','Rhinewald FC',...Array.from({length:17},(_,index)=>'Mock Career FC '+String(index+4).padStart(2,'0'))];
   return {ok:true,teams,teamCount:20,selectedClub,realTeams:teams.slice(),fill:[]};
  },
  managerCareerBuildAnnualCompetitionState(baseSeason,careerTeams,selectedClub,targetSeasonId){
   const seasonId=targetSeasonId||baseSeason.seasonId;
   return {ok:true,competitions:{
    version:1,seasonId,frequency:'annual',schedule:{},
    championsLeague:{teams:[],fixtures:[],stages:{}},
    globalClubWC:{teams:[],fixtures:[],stages:{}}
   }};
  },
  managerCareerRealLeagueSchedule(league,rows,targetSeason){
   const teams=rows.map(row=>String(row.club));
   const schedule={season:targetSeason.seasonId,teams:teams.slice(),realTeams:teams.slice(),fill:[]};
   targetSeason.managerCareerSchedules={
    ...(targetSeason.managerCareerSchedules||{}),[league]:schedule
   };
   return {ok:true,schedule,teams:teams.slice(),realTeams:teams.slice(),fill:[],
    realTeamCount:teams.length,scheduleTeamCount:teams.length};
  },
  managerCareerErrorMessage:code=>String(code),
  teamStrength:()=>72,
  blockedInSandbox:()=>false,
  beginSeasonMutation:async()=>true,endSeasonMutation:()=>{},
  askConfirm:async()=>true,alert:message=>alerts.push(String(message)),
  cloneFootmotValue:value=>JSON.parse(JSON.stringify(value)),
  persistManagerCareerBundle:async bundle=>{
   writes++;
   if(options.failWrite===writes)throw new Error('injected Career store write failure '+writes);
   careerStore=structuredClone(bundle);
   return {ok:true};
  },
  deleteManagerCareerBundle:async()=>{
   deletes++;
   if(options.failDelete)throw new Error('injected Career store delete failure');
   careerStore=null;
   return {ok:true};
  },
  openManagerCareer:()=>{}
 };
 context.setFootmotDataContext=scope=>{
  if(scope?.kind==='career'){
   context.window.FOOTMOTDataContext={
    kind:'career',careerId:scope.careerId,
    baselineHash:scope.baselineHash,seasonId:scope.seasonId
   };
   context.window.FOOTMOTCareerScopeActive=true;
   return {ok:true,kind:'career'};
  }else{
   context.window.FOOTMOTDataContext={kind:'ordinary'};
   context.window.FOOTMOTCareerScopeActive=false;
   return {ok:true,kind:'ordinary'};
  }
 };
 const block=sourceBetween(html,'async function startManagerCareer(name){',
  'function renderManagerCareerDeleteControl(){');
 vm.runInNewContext(block+'\nthis.__startCareer=startManagerCareer;',context);
 return {
  context,ordinary,alerts,
  get careerStore(){return careerStore;},
  get writes(){return writes;},
  get deletes(){return deletes;},
  get ordinaryWrites(){return ordinaryWrites;},
  start(){return context.__startCareer('North FC');}
 };
}

test('a successful appointment commits only the separate Career World context',async()=>{
 const h=buildAppointmentHarness();
 await h.start();
 assert.equal(h.context.window.FOOTMOTCareerScopeActive,true);
 assert.equal(h.context.window.FOOTMOTDataContext.kind,'career');
 assert.equal(h.context.SEASON.managerCareer.world.status,'initialized');
 assert.equal(h.careerStore.season.managerCareer.world.status,'initialized');
 assert.equal(h.writes,2,'backup is durably stored before the initialized Career World');
 assert.equal(h.deletes,0);
 assert.equal(h.ordinaryWrites,0);
 assert.deepEqual(h.ordinary.players.map(player=>player.id),['career-player-0','career-player-1']);
 assert.deepEqual(h.ordinary.clubs.map(club=>club.name),['North FC','South FC']);
 assert.equal(h.ordinary.season.managerCareer,undefined,
  'the original ordinary season snapshot is not given a Career profile');
 assert.ok(h.context.PLAYERS.every(player=>player.contract),
  'contracts are migrated only onto the Career working copy');
});

test('failure after Career backup persists a recovery marker before failed cleanup',async()=>{
 const h=buildAppointmentHarness({failWrite:2,failDelete:true});
 const original=structuredClone(h.ordinary);
 await h.start();
 assert.equal(h.context.window.FOOTMOTCareerScopeActive,false);
 assert.equal(h.context.window.FOOTMOTDataContext.kind,'ordinary');
 assert.deepEqual(h.ordinary,original);
 assert.equal(h.ordinaryWrites,0);
 assert.equal(h.careerStore.season.managerCareer.world.status,'backup-created',
  'failed cleanup leaves a recovery marker, never an incomplete initialized Career');
 assert.equal(h.writes,3,'the backup-created marker is rewritten after the failed final write');
 assert.equal(h.deletes,1);
});

test('an interrupted backup-only migration discards only the Career store and keeps the base save',async()=>{
 const source={players:[{id:'p1',club:'Alpha FC'}],
  clubs:[{name:'Alpha FC',domesticLeague:'League A'}],
  season:{seasonId:'2037/38',budgets:{'Alpha FC':12}}};
 const backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 assert.equal(backup.ok,true);
 const careerBundle={players:source.players,clubs:source.clubs,
  season:{...source.season,managerCareer:{world:backup.world}}};
 const block=sourceBetween(html,'async function reconcileManagerCareerWorldOnLoad(){',
  'function captureManagerCareerWorldForSave(){');
 let deleted=0;
 const context={SEASON:source.season,PLAYERS:source.players,CLUBS:source.clubs,
  window:{FOOTMOTManagerCareerWorld:World,FOOTMOTCareerScopeActive:false,FOOTMOTDataContext:{kind:'ordinary'}},
  loadManagerCareerBundle:async()=>careerBundle,
  deleteManagerCareerBundle:async()=>{deleted++;}};
 context.setFootmotDataContext=scope=>{
  if(scope?.kind==='career'){
   context.window.FOOTMOTDataContext={kind:'career',careerId:scope.careerId,
    baselineHash:scope.baselineHash,seasonId:scope.seasonId};
   context.window.FOOTMOTCareerScopeActive=true;
   return {ok:true,kind:'career'};
  }else{
   context.window.FOOTMOTDataContext={kind:'ordinary'};
   context.window.FOOTMOTCareerScopeActive=false;
   return {ok:true,kind:'ordinary'};
  }
 };
 vm.runInNewContext(block+'\nthis.reconcile=reconcileManagerCareerWorldOnLoad;',context);
 const result=await context.reconcile();
 assert.equal(result.recovered,true);
 assert.equal(deleted,1);
 assert.equal(context.window.FOOTMOTCareerScopeActive,false);
 assert.equal(World.hash({players:context.PLAYERS,clubs:context.CLUBS,season:context.SEASON}),World.hash(source),
  'the ordinary world is already the durable baseline and must not be overwritten');
});

test('a valid initialized Career World resumes from its own bundle without replacing the base bundle',async()=>{
 const Finance=require('../ai/ai-manager-career-finance.js');
 const base={players:[{id:'base-player',club:'Base FC'}],
  clubs:[{name:'Base FC',domesticLeague:'Base League'}],
  season:{seasonId:'2037/38',budgets:{'Base FC':7}}};
 const original={players:[{id:'career-player',club:'Career FC',ovr:71,valueNum:4,age:24}],
  clubs:[{name:'Career FC',domesticLeague:'Career League',powerRating:71,value:20}],
  season:{seasonId:'2037/38',budgets:{'Career FC':9}}};
 const backup=World.createBackup(original.players,original.clubs,original.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,Finance,'2027-01-02T00:01:00.000Z');
 assert.equal(initialized.ok,true);
 const careerSeason={...original.season,budgets:initialized.budgets,
  managerCareer:{active:{clubName:'Career FC',leagueName:'Career League'},world:initialized.world}};
 const captured=World.captureCurrent(initialized.world,initialized.players,initialized.clubs,careerSeason);
 assert.equal(captured.ok,true);
 careerSeason.managerCareer.world=captured.world;
 const bundle={players:initialized.players,clubs:initialized.clubs,season:careerSeason};
 const block=sourceBetween(html,'async function reconcileManagerCareerWorldOnLoad(){',
  'function captureManagerCareerWorldForSave(){');
 const context={SEASON:base.season,PLAYERS:base.players,CLUBS:base.clubs,
  window:{FOOTMOTManagerCareerWorld:World,FOOTMOTCareerScopeActive:false,FOOTMOTDataContext:{kind:'ordinary'}},
  loadManagerCareerBundle:async()=>bundle};
 context.setFootmotDataContext=scope=>{
  if(scope?.kind==='career'){
   context.window.FOOTMOTDataContext={kind:'career',careerId:scope.careerId,
    baselineHash:scope.baselineHash,seasonId:scope.seasonId};
   context.window.FOOTMOTCareerScopeActive=true;
   return {ok:true,kind:'career'};
  }else{
   context.window.FOOTMOTDataContext={kind:'ordinary'};
   context.window.FOOTMOTCareerScopeActive=false;
   return {ok:true,kind:'ordinary'};
  }
 };
 vm.runInNewContext(block+'\nthis.reconcile=reconcileManagerCareerWorldOnLoad;',context);
 const result=await context.reconcile();
 assert.equal(result.ok,true);
 assert.equal(result.isolated,true);
 assert.equal(context.window.FOOTMOTCareerScopeActive,true);
 assert.equal(context.PLAYERS[0].id,'career-player');
 assert.equal(context.CLUBS[0].name,'Career FC');
 assert.equal(base.players[0].id,'base-player',
  'the ordinary base snapshot remains a separate object and is not mutated');
});

test('a tampered Career bundle is rejected before it can replace the ordinary in-memory world',async()=>{
 const Finance=require('../ai/ai-manager-career-finance.js');
 const base={players:[{id:'base-player',club:'Base FC'}],
  clubs:[{name:'Base FC',domesticLeague:'Base League'}],
  season:{seasonId:'2037/38',budgets:{'Base FC':7}}};
 const original={players:[{id:'career-player',club:'Career FC',ovr:71,valueNum:4,age:24}],
  clubs:[{name:'Career FC',domesticLeague:'Career League',powerRating:71,value:20}],
  season:{seasonId:'2037/38',budgets:{'Career FC':9}}};
 const backup=World.createBackup(original.players,original.clubs,original.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,Finance,'2027-01-02T00:01:00.000Z');
 assert.equal(initialized.ok,true);
 const careerSeason={...original.season,budgets:initialized.budgets,
  managerCareer:{active:{clubName:'Career FC',leagueName:'Career League'},world:initialized.world}};
 const captured=World.captureCurrent(initialized.world,initialized.players,initialized.clubs,careerSeason);
 assert.equal(captured.ok,true);
 careerSeason.managerCareer.world=captured.world;
 const bundle={players:structuredClone(initialized.players),clubs:structuredClone(initialized.clubs),season:careerSeason};
 bundle.players[0].name='Tampered after the durable Career commit';
 const ordinary={players:base.players,clubs:base.clubs,season:base.season};
 const block=sourceBetween(html,'async function reconcileManagerCareerWorldOnLoad(){',
  'function captureManagerCareerWorldForSave(){');
 const context={PLAYERS:ordinary.players,CLUBS:ordinary.clubs,SEASON:ordinary.season,
  window:{FOOTMOTManagerCareerWorld:World,FOOTMOTCareerScopeActive:false,FOOTMOTDataContext:{kind:'ordinary'}},
  loadManagerCareerBundle:async()=>bundle};
 context.setFootmotDataContext=scope=>{
  if(scope?.kind==='career'){
   context.window.FOOTMOTDataContext={kind:'career',careerId:scope.careerId,
    baselineHash:scope.baselineHash,seasonId:scope.seasonId};
   context.window.FOOTMOTCareerScopeActive=true;
   return {ok:true,kind:'career'};
  }else{
   context.window.FOOTMOTDataContext={kind:'ordinary'};
   context.window.FOOTMOTCareerScopeActive=false;
   return {ok:true,kind:'ordinary'};
  }
 };
 vm.runInNewContext(block+'\nthis.reconcile=reconcileManagerCareerWorldOnLoad;',context);
 await assert.rejects(()=>context.reconcile(),/không khớp bản lưu đã xác nhận/i);
 assert.equal(context.PLAYERS,ordinary.players);
 assert.equal(context.CLUBS,ordinary.clubs);
 assert.equal(context.SEASON,ordinary.season);
 assert.equal(context.window.FOOTMOTDataContext.kind,'ordinary');
 assert.equal(context.window.FOOTMOTCareerScopeActive,false);
 assert.equal(base.players[0].id,'base-player');
});

test('checked-in league standings build private calendars from real catalogue clubs only',()=>{
 const leagues=Object.entries(data.season?.standings||{});
 assert.ok(leagues.length>0);
 for(const [league,rows] of leagues){
  const registered=(data.clubs||[]).filter(club=>
   String(club.domesticLeague||'').trim()===league
  );
  const teams=rows.map(row=>String(row?.club||'').trim());
  assert.ok(teams.length>=2&&teams.length<=64,league+' must have 2–64 real participants');
  assert.ok(teams.every(team=>registered.filter(club=>String(club.name||'').trim()===team).length===1),
   league+' standings participants must resolve to exactly one real catalogue club');
  const current=runLeagueHelpers(data.clubs,data.season);
  const ready=current.readiness(league,rows);
  assert.equal(ready.ok,true,league+' must recognize its current real standings roster');
  assert.equal(ready.realTeamCount,teams.length);
  assert.equal(ready.scheduleTeamCount,teams.length);
  const historical=current.schedule(league,rows);
  assert.equal(historical.ok,false,
   'a completed legacy season without a verified real-club schedule must not be silently rewritten');
  assert.equal(historical.error,'cannot-replace-started-real-league-schedule');

  const freshSeason={...data.season,seasonId:'2036/37',
   phaseByLeague:{...(data.season.phaseByLeague||{}),[league]:1},
   standings:{...data.season.standings,[league]:rows.map(row=>({...row,played:0}))},
   managerCareerSchedules:{},
   sched:{[league]:{season:String(data.season?.seasonId||'2035/36'),
    teams:['stale schedule'],fill:[{club:'stale filler',played:38,str:70}]}}};
  const originalWorldSchedule=structuredClone(freshSeason.sched[league]);
  const fresh=runLeagueHelpers(data.clubs,freshSeason);
  const scheduled=fresh.schedule(league,freshSeason.standings[league]);
  assert.equal(scheduled.ok,true,league+' should create a real-team-only schedule in a clean season');
  assert.equal(scheduled.teams.length,teams.length);
  assert.equal(scheduled.realTeams.length,teams.length);
  assert.deepEqual(new Set(scheduled.realTeams),new Set(teams));
  assert.equal(scheduled.fill.length,0);
  assert.deepEqual(scheduled.teams.slice().sort(),teams.slice().sort());
  assert.deepEqual(freshSeason.sched[league],originalWorldSchedule,
   'creating a Career calendar must not rewrite the ordinary AI World schedule');
  const calendar=Fixtures.build(freshSeason.seasonId,league,scheduled.teams);
  calendar.realTeams=scheduled.realTeams;
  const expectedRounds=teams.length%2===0?2*(teams.length-1):2*teams.length;
  assert.equal(calendar.teamCount,teams.length);
  assert.equal(calendar.roundCount,expectedRounds);
  assert.equal(calendar.fixtures.length,teams.length*(teams.length-1));
  assert.equal(calendar.fixturesPerClub,2*(teams.length-1));
  assert.ok(calendar.fixtures.every(fixture=>teams.includes(fixture.home)&&teams.includes(fixture.away)));
 }
});

test('a complete exact catalogue of 20 real clubs creates 38 rounds and 380 fixtures',()=>{
 const teams=Array.from({length:20},(_,index)=>'Real Club '+String(index+1).padStart(2,'0'));
 const clubs=teams.map(name=>({name,domesticLeague:'Premier League'}));
 const rows=teams.map(club=>({club,played:0}));
 const season={seasonId:'2037/38',standings:{'Premier League':rows}};
 const state=runLeagueHelpers(clubs,season);
 const ready=state.readiness('Premier League',rows);
 assert.equal(ready.ok,true);
 const scheduled=state.schedule('Premier League',rows);
 assert.equal(scheduled.ok,true);
 assert.equal(scheduled.teams.length,20);
 assert.equal(scheduled.schedule.fill.length,0);
 const calendar=Fixtures.build('2037/38','Premier League',scheduled.teams);
 assert.equal(calendar.ok,true);
 assert.equal(calendar.teamCount,20);
 assert.equal(calendar.roundCount,38);
 assert.equal(calendar.fixtures.length,380);
 assert.ok(calendar.fixtures.every(fixture=>teams.includes(fixture.home)&&teams.includes(fixture.away)));
});

test('a standings table with a missing or substituted catalogue club is rejected',()=>{
 const teams=Array.from({length:20},(_,index)=>'Real Club '+(index+1));
 const clubs=teams.map(name=>({name,domesticLeague:'Premier League'}));
 const rows=teams.map(club=>({club,played:0}));
 rows[19]={club:'Placeholder FC',played:0};
 const state=runLeagueHelpers(clubs,{seasonId:'2037/38'});
 assert.equal(state.readiness('Premier League',rows).error,'real-club-list-mismatch');
 assert.equal(state.schedule('Premier League',rows).error,'real-club-list-mismatch');
});

test('a started real 20-club league cannot get a replacement calendar when none is saved',()=>{
 const teams=Array.from({length:20},(_,index)=>'Real Club '+(index+1));
 const clubs=teams.map(name=>({name,domesticLeague:'Premier League'}));
 const rows=teams.map((club,index)=>({club,played:index===0?1:0}));
 const state=runLeagueHelpers(clubs,{seasonId:'2037/38'});
 assert.equal(state.readiness('Premier League',rows).ok,true);
 assert.equal(state.schedule('Premier League',rows).error,'cannot-replace-started-real-league-schedule');
});


test('app initialization waits until Manager Career modules have loaded',()=>{
 const initCall=html.indexOf("window.addEventListener('DOMContentLoaded', () => {");
 const worldScript=html.indexOf('<script src="ai/ai-manager-career-world.js"></script>');
 const careerScript=html.indexOf('<script src="ai/ai-manager-career.js"></script>');
 assert.ok(initCall>=0,'application startup is deferred to DOMContentLoaded');
 assert.ok(worldScript>initCall,'Career World script is loaded after the main inline script');
 assert.ok(careerScript>worldScript,'career domain is loaded after Career World');
 assert.match(html,/window\.addEventListener\('DOMContentLoaded', \(\) => \{\s*init\(\)\.catch/);
});
