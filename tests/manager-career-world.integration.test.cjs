'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const World=require('../ai/ai-manager-career-world.js');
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
 const context={CLUBS:clubs,SEASON:season};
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

test('appointment order is explicit confirmation, durable backup, then one-time migration',()=>{
 const block=sourceBetween(html,'async function startManagerCareer(name){',
  'async function switchManagerCareerClub(){');
 const confirm=block.indexOf("askConfirm('Xác nhận trở thành HLV trưởng");
 const backup=block.indexOf('worldApi.createBackup(');
 const durableBackup=block.indexOf('persistMutationOrRollback(rollbackSnapshot,restoreSnapshot');
 const migration=block.indexOf('worldApi.initialize(');
 assert.ok(confirm>=0&&backup>confirm,'migration cannot start before the user confirms');
 assert.ok(durableBackup>backup,'backup must be committed before migration');
 assert.ok(migration>durableBackup,'finance initialization must run after the durable backup');
 assert.match(block,/calendar\.teamCount!==20/);
 assert.match(block,/calendar\.roundCount!==38/);
 assert.match(block,/calendar\.fixtures\.length!==380/);
});

test('ordinary save persists Career World data while preserving a separate baseline copy',()=>{
 assert.match(html,/function captureManagerCareerWorldForSave\(\)[\s\S]*?api\.captureCurrent\(world,PLAYERS,CLUBS,SEASON\)/);
 assert.match(html,/async function saveData\(options = \{\}\)[\s\S]*?captureManagerCareerWorldForSave\(\)[\s\S]*?const payload = \{ players: PLAYERS, clubs: CLUBS, season: SEASON \}/);
 assert.match(html,/function renderManagerCareerDeleteControl\(\)[\s\S]*?deleteManagerCareer\(\)/);
 assert.match(html,/async function deleteManagerCareer\(\)[\s\S]*?worldApi\.restore\(world\)[\s\S]*?persistMutationOrRollback/);
});

test('an interrupted backup-only migration is restored before normal app migration proceeds',async()=>{
 const source={players:[{id:'p1',club:'Alpha FC'}],
  clubs:[{name:'Alpha FC',domesticLeague:'League A'}],
  season:{seasonId:'2037/38',budgets:{'Alpha FC':12}}};
 const backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 assert.equal(backup.ok,true);
 const block=sourceBetween(html,'async function reconcileManagerCareerWorldOnLoad(){',
  'function captureManagerCareerWorldForSave(){');
 let durableWrites=0;
 const context={SEASON:{seasonId:'2037/38',managerCareer:{world:backup.world}},
  PLAYERS:[{id:'partially-migrated'}],CLUBS:[],
  window:{FOOTMOTManagerCareerWorld:World},
  saveData:async options=>{assert.equal(options.strict,true);durableWrites++;}};
 vm.runInNewContext(block+'\nthis.reconcile=reconcileManagerCareerWorldOnLoad;',context);
 const result=await context.reconcile();
 assert.equal(result.recovered,true);
 assert.equal(durableWrites,1);
 assert.equal(World.hash({players:context.PLAYERS,clubs:context.CLUBS,season:context.SEASON}),World.hash(source));
});

test('the checked-in catalogue does not silently qualify partial leagues as 20-club competitions',()=>{
 const counts=new Map();
 for(const club of data.clubs||[]){
  const league=String(club.domesticLeague||'').trim();
  if(league)counts.set(league,(counts.get(league)||0)+1);
 }
 assert.ok(counts.size>0);
 for(const [league,count] of counts){
  const rows=data.season?.standings?.[league]||[];
  const state=runLeagueHelpers(data.clubs,data.season);
  const ready=state.readiness(league,rows);
  assert.equal(ready.ok,false,league+' currently has '+count+' catalogue clubs');
  assert.equal(ready.error,'requires-20-real-clubs');
  assert.equal(state.schedule(league,rows).error,'requires-20-real-clubs');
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
