'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Engine=require('../ai/ai-squad-selection-engine.js');

function player(id,position,ovr=80,extra={}){
 return {id,name:id,position,ovr,status:'Trụ cột',...extra};
}
function XI(){
 return [
  player('gk','GK',82),player('lb','LB',80),player('cb1','CB',83),player('cb2','CB',82),player('rb','RB',80),
  player('dm','CDM',82),player('cm','CM',81),player('cam','CAM',84),player('lw','LW',83),player('st','ST',86),player('rw','RW',82)
 ];
}

test('formation-aware selection fills a 3-5-2 with a goalkeeper and position-compatible defenders and forwards',()=>{
 const roster=[
  player('gk','GK'),player('cb1','CB'),player('cb2','CB'),player('cb3','CB'),
  player('lwb','LWB'),player('rwb','RWB'),player('dm','CDM'),player('cm','CM'),player('cam','CAM'),
  player('st1','ST'),player('st2','ST'),player('bench','LW',90)
 ];
 const plan=Engine.selectSquad(roster,'3-5-2');
 assert.equal(plan.startingXI.length,11);
 assert.equal(plan.formation,'3-5-2');
 assert.equal(plan.startingXI.filter(p=>String(p.position).startsWith('GK')).length,1);
 assert.equal(plan.startingXI.filter(p=>p.position==='CB').length,3);
 assert.equal(plan.startingXI.filter(p=>p.position==='ST').length,2);
 assert.deepEqual(plan.bench.map(p=>p.id),['bench']);
});

test('a club with exactly eleven registered players has no substitute bench',()=>{
 const roster=XI();
 const plan=Engine.selectSquad(roster,'4-3-3');
 assert.equal(plan.startingXI.length,11);
 assert.equal(plan.bench.length,0);
 assert.equal(plan.registeredCount,11);
 assert.equal(plan.syntheticStarters,0);
});

test('synthetic match fillers may cover an undersized starting XI but never appear on the real bench',()=>{
 const roster=[player('gk','GK'),player('cb','CB'),player('cm','CM'),player('st','ST'),
  ...Array.from({length:7},(_,i)=>player('gen-Test-'+i,'CM',66))];
 const plan=Engine.selectSquad(roster,'4-3-3');
 assert.equal(plan.startingXI.length,11);
 assert.equal(plan.bench.length,0);
 assert.ok(plan.syntheticStarters>=1);
 assert.ok(plan.bench.every(p=>!String(p.id).startsWith('gen-')));
});

test('injury substitution selects a real positional replacement and tracks minutes',()=>{
 const starters=XI();
 const bench=[player('backup-cb','CB',78),player('backup-st','ST',79)];
 const result=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:starters,bench,events:[
   {type:'injury',team:'home',playerId:'cb1',minute:28}
  ],random:()=>0
 });
 const event=result.events.find(e=>e.reason==='injury');
 assert.ok(event);
 assert.equal(event.playerOutId,'cb1');
 assert.equal(event.playerInId,'backup-cb');
 assert.equal(result.minutesPlayed.cb1,28);
 assert.equal(result.minutesPlayed['backup-cb'],62);
 assert.equal(result.lineup.substitutionCount,1);
});

test('a losing team prioritizes an attacking substitute while a leading team protects its advantage',()=>{
 const starters=XI();
 const bench=[player('sub-def','CB',78),player('sub-att','ST',79)];
 const losing=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:starters,bench,
  events:[{type:'goal',team:'away',minute:25}],random:()=>0
 });
 const attacking=losing.events.find(e=>e.reason==='tactical');
 assert.ok(attacking);
 assert.equal(attacking.intent,'attack');
 assert.equal(attacking.playerInId,'sub-att');
 assert.equal(attacking.playerOutId,'cb1');

 const winning=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:starters,bench,
  events:[{type:'goal',team:'home',minute:25}],random:()=>0
 });
 const defensive=winning.events.find(e=>e.reason==='tactical');
 assert.ok(defensive);
 assert.equal(defensive.intent,'protect-lead');
 assert.equal(defensive.playerInId,'sub-def');
 assert.ok(['lw','rw','st'].includes(defensive.playerOutId));
});

test('a squad with no bench cannot create a fake injury or tactical replacement',()=>{
 const starters=XI();
 const result=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:starters,bench:[],
  events:[{type:'injury',team:'home',playerId:'cb1',minute:34}],random:()=>0
 });
 assert.equal(result.events.length,0);
 assert.equal(result.lineup.noBench,true);
 assert.equal(result.lineup.shortHanded,true);
 assert.equal(result.minutesPlayed.cb1,34);
 assert.equal(result.lineup.substitutionCount,0);
});

test('red-card dismissal removes a player without consuming a substitution',()=>{
 const result=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:XI(),bench:[player('backup','CB')],
  events:[{type:'red',team:'home',playerId:'cb1',minute:41}],random:()=>0
 });
 assert.equal(result.events.some(e=>e.playerOutId==='cb1'),false);
 assert.equal(result.minutesPlayed.cb1,41);
 assert.equal(result.lineup.substitutionCount,0);
});

test('substitution count never exceeds the competition limit',()=>{
 const result=Engine.planSubstitutions({
  team:'home',side:'home',startingXI:XI(),
  bench:Array.from({length:8},(_,i)=>player('sub-'+i,['CB','RB','CM','CAM','ST','LW','CDM','RW'][i],76+i)),
  events:[
   {type:'injury',team:'home',playerId:'cb1',minute:12},
   {type:'injury',team:'home',playerId:'cm',minute:25},
   {type:'injury',team:'home',playerId:'st',minute:39}
  ],random:()=>0,maxSubs:5
 });
 assert.ok(result.lineup.substitutionCount<=5);
 assert.ok(result.events.every(e=>!String(e.playerInId).startsWith('gen-')));
});
