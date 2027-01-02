'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Tactics=require('../ai/ai-manager-career-tactics.js');

test('Career tactics expose only the four approved formations and normalize defaults',()=>{
 assert.deepEqual(Object.keys(Tactics.FORMATIONS),['4-3-3','4-4-2','4-2-3-1','3-5-2']);
 assert.deepEqual(Tactics.normalize({}),Tactics.DEFAULTS);
 assert.equal(Tactics.validate({...Tactics.DEFAULTS,formation:'4-2-4'}).ok,false);
});

test('wrong-position assignments reduce effective OVR without mutating the source player',()=>{
 const player={id:'p1',name:'Player',position:'ST',ovr:84};
 const result=Tactics.effectiveLineup({slots:['GK','CB'],starters:[
  {id:'gk',name:'Keeper',position:'GK',ovr:80},player
 ]});
 assert.equal(result.players[1].originalOvr,84);
 assert.equal(result.players[1].effectiveOvr,18.5);
 assert.equal(player.ovr,84);
 assert.ok(result.players[1].positionPenalty>60);
});

test('a secondary position is penalized less than an unrelated position',()=>{
 assert.ok(Tactics.positionFit({position:'ST/CF'},'CF')>
  Tactics.positionFit({position:'ST'},'CB'));
});

test('attacking mentality creates more attacking output and more defensive exposure',()=>{
 const impact=Tactics.deriveImpact({...Tactics.DEFAULTS,mentality:'attacking',counterAttack:false},
  [{position:'LW',ovr:82},{position:'RW',ovr:82}],Tactics.DEFAULTS);
 assert.ok(impact.attackMultiplier>1);
 assert.ok(impact.concedingMultiplier>1);
});

test('high pressing has a measurable stamina cost and low pressing has a lighter one',()=>{
 const players=[{position:'LW',ovr:82},{position:'RW',ovr:82}];
 const high=Tactics.deriveImpact({...Tactics.DEFAULTS,pressing:'high'},players);
 const low=Tactics.deriveImpact({...Tactics.DEFAULTS,pressing:'low'},players);
 assert.ok(high.staminaCost>1);
 assert.ok(low.staminaCost<1);
 assert.ok(high.staminaCost>low.staminaCost);
});

test('wide and central focus react to the quality of their matching players',()=>{
 const players=[{position:'LW',ovr:90},{position:'RW',ovr:90},
  {position:'CDM',ovr:62},{position:'CM',ovr:62}];
 const wide=Tactics.deriveImpact({...Tactics.DEFAULTS,attackChannel:'wide'},players);
 const central=Tactics.deriveImpact({...Tactics.DEFAULTS,attackChannel:'central'},players);
 assert.ok(wide.channelMultiplier>central.channelMultiplier);
});

test('counter-attacking is more useful against a high-press attacking opponent',()=>{
 const own={...Tactics.DEFAULTS,counterAttack:true};
 const againstPress=Tactics.deriveImpact(own,[],{...Tactics.DEFAULTS,mentality:'attacking',pressing:'high'});
 const againstLowBlock=Tactics.deriveImpact(own,[],{...Tactics.DEFAULTS,mentality:'defensive',pressing:'low'});
 assert.ok(againstPress.counterBonus>againstLowBlock.counterBonus);
});
