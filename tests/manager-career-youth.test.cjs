'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Youth=require('../ai/ai-manager-career-youth.js');
const season='2041/42',career='career-youth-fixture';
test('international scouting returns youth with positions, OVR floor and potential ceiling',()=>{
 let state=Youth.createState(season,career).state;
 const sent=Youth.sendScout(state,season,career,{country:'Brazil',managedClub:'Alpha FC',currentRound:0});
 assert.equal(sent.ok,true);
 assert.equal(sent.assignment.prospects.length,4);
 assert.equal(sent.assignment.status,'scouting');
 assert.equal(Youth.advanceRound(sent.state,season,career,1).state.prospects.length,0);
 assert.equal(Youth.advanceRound(sent.state,season,career,2).state.prospects.length,0);
 const completed=Youth.advanceRound(sent.state,season,career,3);
 assert.equal(completed.ok,true);
 assert.equal(completed.completed,1);
 assert.equal(completed.state.prospects.length,4);
 completed.state.prospects.forEach(player=>{
  assert.ok(player.ovr>=60&&player.ovr<=70);
  assert.ok(player.potentialOvr>=85&&player.potentialOvr<=92);
  assert.ok(player.potentialOvr>player.ovr);
  assert.ok(player.position);
  assert.equal(player.country,'Brazil');
 });
});
test('a signed youth player can be loaned, developed, returned and loaned again in a later season',()=>{
 let state=Youth.createState(season,career).state;
 const sent=Youth.sendScout(state,season,career,{country:'Japan',managedClub:'Parent FC',currentRound:0});
 state=Youth.advanceRound(sent.state,season,career,3).state;
 const prospect=state.prospects[0];
 const signed=Youth.signProspect(state,season,career,prospect.id);
 assert.equal(signed.ok,true);
 state=signed.state;
 const player={id:prospect.id,name:prospect.name,club:'Parent FC',ovr:prospect.ovr,
  potentialOvr:prospect.potentialOvr,youthLoan:null};
 const loaned=Youth.createLoan(state,season,career,{
  playerId:player.id,parentClub:'Parent FC',loanClub:'Loan FC'
 });
 assert.equal(loaned.ok,true);
 player.club='Loan FC';player.youthLoan={...loaned.loan,status:'active'};
 const rolled=Youth.rollover(loaned.state,[player],'2042/43',{
  playerStats:(id,club)=>({matches:22,averageRating:7.6,club})
 });
 assert.equal(rolled.ok,true);
 assert.equal(rolled.players[0].club,'Parent FC');
 assert.equal(rolled.players[0].youthLoan.status,'completed');
 assert.equal(rolled.summary[0].appearances,22);
 assert.equal(rolled.players[0].ovr,Math.min(prospect.potentialOvr,prospect.ovr+3));
 const secondLoan=Youth.createLoan(rolled.state,'2042/43',career,{
  playerId:player.id,parentClub:'Parent FC',loanClub:'Second Loan FC'
 });
 assert.equal(secondLoan.ok,true);
 assert.equal(secondLoan.state.loans.filter(item=>item.playerId===player.id).length,2);
});

test('an unfinished international scout report carries its remaining rounds into the next season',()=>{
 let state=Youth.createState(season,career).state;
 const sent=Youth.sendScout(state,season,career,{
  country:'Germany',managedClub:'Alpha FC',currentRound:36
 });
 const moved=Youth.rollover(sent.state,[],'2042/43',null,38);
 assert.equal(moved.ok,true);
 assert.equal(moved.state.assignments.length,1);
 assert.equal(moved.state.assignments[0].status,'scouting');
 assert.equal(moved.state.assignments[0].startedRound,0);
 assert.equal(moved.state.assignments[0].dueRound,1);
 const complete=Youth.advanceRound(moved.state,'2042/43',career,1);
 assert.equal(complete.completed,1);
 assert.equal(complete.state.prospects.length,4);
});

test('scouting allows one active assignment and enforces the saved-state scope',()=>{
 const state=Youth.createState(season,career).state;
 const sent=Youth.sendScout(state,season,career,{country:'France',managedClub:'Alpha FC',currentRound:4});
 const again=Youth.sendScout(sent.state,season,career,{country:'Germany',managedClub:'Alpha FC',currentRound:4});
 assert.equal(again.ok,false);
 assert.equal(again.error,'scout-already-assigned');
 assert.equal(Youth.readState(sent.state,'different-season',career).ok,false);
});
