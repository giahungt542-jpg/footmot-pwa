'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const World=require('../ai/ai-manager-career-world.js');
function fixture(){
 const players=[{id:'p1',name:'Player 1',club:'Alpha FC',ovr:80},
  {id:'p2',name:'Player 2',club:'Beta FC',ovr:75}];
 const clubs=[{name:'Alpha FC',domesticLeague:'League A',powerRating:80},
  {name:'Beta FC',domesticLeague:'League A',powerRating:75}];
 const season={seasonId:'2037/38',budgets:{'Alpha FC':3,'Beta FC':4},
  standings:{'League A':[{club:'Alpha FC',played:0},{club:'Beta FC',played:0}]}};
 return {players,clubs,season};
}
function fakeFinance(){
 let calls=0;
 return {get calls(){return calls;},initializeWorld(players,clubs,seasonId){
  calls++;
  const nextPlayers=players.map(player=>({...player,contract:{version:1,playerId:player.id,
   clubName:player.club,signedSeasonId:seasonId,annualWageM:1,status:'active'}}));
  const nextClubs=clubs.map(club=>({...club,finance:{version:1,seasonId,transferBudgetM:10,
   cashM:20,wageBudgetM:30,annualWageBillM:1,ffp:{status:'compliant'}}}));
  return {ok:true,players:nextPlayers,clubs:nextClubs,
   summary:{players:players.length,contractedPlayers:players.length,
    clubs:clubs.length,clubsWithFinance:clubs.length}};
 }};
}
test('backup creation is detached and does not mutate the ordinary world',()=>{
 const source=fixture(),before=World.hash(source);
 const backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 assert.equal(backup.ok,true);assert.equal(backup.world.status,'backup-created');
 assert.equal(World.validate(backup.world).ok,true);assert.equal(World.hash(source),before);
 assert.notEqual(backup.world.baseline.players,source.players);
 assert.notEqual(backup.world.baseline.clubs,source.clubs);
 assert.notEqual(backup.world.baseline.season,source.season);
});
test('finance migration initializes every player and club on copies',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const finance=fakeFinance(),result=World.initialize(backup.world,finance,'2027-01-02T00:00:01.000Z');
 assert.equal(result.ok,true);assert.equal(finance.calls,1);
 assert.equal(result.players.length,2);assert.equal(result.clubs.length,2);
 assert.ok(result.players.every(player=>player.contract));
 assert.ok(result.clubs.every(club=>club.finance));
 assert.equal(World.validate(result.world).ok,true);
 assert.equal(source.players.every(player=>!player.contract),true);
 assert.equal(source.clubs.every(club=>!club.finance),true);
});
test('completed migration cannot be executed a second time',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const finance=fakeFinance(),initialized=World.initialize(backup.world,finance,'2027-01-02T00:00:01.000Z');
 const again=World.initialize(initialized.world,finance,'2027-01-03T00:00:00.000Z');
 assert.equal(again.ok,false);assert.equal(again.error,'career-world-already-initialized');
 assert.equal(finance.calls,1);
});
test('Career World captures current career data without changing its baseline',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,fakeFinance(),'2027-01-02T00:00:01.000Z');
 const careerPlayers=initialized.players.map(player=>({...player,goals:4}));
 const careerSeason={...source.season,managerCareer:{active:{clubName:'Alpha FC'}},
  budgets:{'Alpha FC':8,'Beta FC':9}};
 const captured=World.captureCurrent(initialized.world,careerPlayers,initialized.clubs,careerSeason);
 assert.equal(captured.ok,true);assert.equal(captured.world.data.players[0].goals,4);
 assert.deepEqual(captured.world.data.budgets,careerSeason.budgets);
 assert.equal(captured.world.data.season.managerCareer,undefined);
 assert.equal(captured.world.baselineHash,initialized.world.baselineHash);
 assert.equal(World.validate(captured.world).ok,true);
});
test('Career World accepts signed youth additions from its own scouting network only',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,fakeFinance(),'2027-01-02T00:00:01.000Z');
 const youth={
  id:'youth-authorized-1',name:'Young Prospect',club:'Alpha FC',position:'ST',
  age:17,ovr:64,potentialOvr:90,
  youthScouting:{careerId:initialized.world.careerId,prospectId:'youth-authorized-1',potentialOvr:90,scoutingGrade:4}
 };
 const captured=World.captureCurrent(initialized.world,[...initialized.players,youth],initialized.clubs,source.season);
 assert.equal(captured.ok,true);
 assert.equal(captured.world.data.players.length,3);
 assert.equal(World.validate(captured.world).ok,true);
 assert.equal(World.matchesCurrent(captured.world,[...initialized.players,youth],initialized.clubs,source.season).matches,true);
});
test('Career World rejects arbitrary player injection and replacement of a baseline player',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,fakeFinance(),'2027-01-02T00:00:01.000Z');
 const arbitrary={id:'fake',name:'Fake',club:'Alpha FC',position:'ST',age:18,ovr:65,potentialOvr:90};
 const injection=World.captureCurrent(initialized.world,[...initialized.players,arbitrary],initialized.clubs,source.season);
 assert.equal(injection.ok,false);
 const forged={...arbitrary,id:'youth-forged',youthScouting:{
  careerId:initialized.world.careerId,prospectId:'youth-forged',potentialOvr:90,scoutingGrade:4
 }};
 const replacement=World.captureCurrent(initialized.world,[initialized.players[0],forged],initialized.clubs,source.season);
 assert.equal(replacement.ok,false);
});

test('restore returns the exact original players, clubs, budgets and season',()=>{
 const source=fixture(),before=World.hash(source);
 const backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const initialized=World.initialize(backup.world,fakeFinance(),'2027-01-02T00:00:01.000Z');
 const restored=World.restore(initialized.world);
 assert.equal(restored.ok,true);
 assert.equal(World.hash({players:restored.players,clubs:restored.clubs,season:restored.season}),before);
});
test('corrupted backup fails closed and cannot be restored',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 backup.world.baseline.players[0].club='Corrupted FC';
 assert.equal(World.validate(backup.world).ok,false);
 assert.equal(World.restore(backup.world).ok,false);
});
test('failed finance initialization leaves the backup reusable for restore',()=>{
 const source=fixture(),backup=World.createBackup(source.players,source.clubs,source.season,'2027-01-02T00:00:00.000Z');
 const failed=World.initialize(backup.world,{initializeWorld:()=>({ok:false,error:'injected-write-failure'})},
  '2027-01-02T00:00:01.000Z');
 assert.equal(failed.ok,false);assert.equal(World.validate(backup.world).ok,true);
 const restored=World.restore(backup.world);
 assert.equal(World.hash({players:restored.players,clubs:restored.clubs,season:restored.season}),World.hash(source));
});
