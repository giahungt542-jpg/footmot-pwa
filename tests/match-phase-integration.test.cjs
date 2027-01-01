'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const MatchEvents=require('../ai/ai-match-event-engine.js');
const Squad=require('../ai/ai-squad-match-engine.js');

function seededRandom(seed){
 let state=seed>>>0;
 return ()=>{
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  return state/0x100000000;
 };
}
function buildSide(prefix){
 const make=(id,position,ovr=75)=>({id:prefix+'-'+id,name:prefix+' '+id,position,ovr,age:25,potential:78,trait:''});
 return {
  starters:[
   make('gk','GK',80),make('lb','LB'),make('cb1','CB'),make('cb2','CB'),
   make('rb','RB'),make('cdm','CDM'),make('cm1','CM'),make('cm2','CM'),
   make('lw','LW'),make('st','ST'),make('rw','RW')
  ],
  bench:[
   make('gk2','GK',65),make('cb3','CB'),make('fb2','LB/RB'),make('cm3','CM'),
   make('cam2','CAM'),make('st2','ST'),make('wing2','RW'),make('young','LW',70)
  ]
 };
}
function side(key,squad,tactic='balanced'){
 return {sideKey:key,eventKey:key,teamName:key,tactic,starters:squad.starters,bench:squad.bench};
}

test('red-card phase integration links dismissal, discipline, numerical advantage and post-dismissal substitutions',()=>{
 const home=buildSide('home'),away=buildSide('away');
 const dismissed=home.starters.find(player=>player.id==='home-cb1');
 const events=[
  {type:'red',team:'home',player:dismissed.name,playerId:dismissed.id,minute:30},
  {type:'goal',team:'home',scorer:'home-st',scorerId:'home-st',player:'home-st',playerId:'home-st',minute:52},
  {type:'chance',team:'away',player:'away-st',playerId:'away-st',minute:64}
 ];
 const redState=MatchEvents.applyRedCardTacticalEffects(events,{
  homeTeam:'home',awayTeam:'away',homePlayers:home.starters,awayPlayers:away.starters,
  homeTactic:'press',awayTactic:'balanced',maxMinute:90,
  random:()=>0,pickScorer:pool=>pool[0],pickAssister:pool=>pool[0]
 });
 const disciplined=MatchEvents.enforceRedCardDiscipline(events);
 const substitution=Squad.runSubstitutionEngine({
  events:disciplined,
  home:side('home',home,'press'),away:side('away',away,'balanced'),
  duration:90,maxSubstitutions:5,maxWindows:3,
  scoreContext:{home:0,away:0},random:seededRandom(0x51f007)
 });
 const homeResult=substitution.sides.home;
 const awayResult=substitution.sides.away;

 assert.equal(redState.redAt.home,30);
 assert.equal(redState.redCounts.home,1);
 assert.ok(redState.effects.home.attackFactor<1);
 assert.ok(redState.effects.home.defensiveTendency>1);
 assert.ok(redState.effects.away.pressureFactor>1);
 assert.ok(redState.effects.away.chanceFactor>1);
 assert.ok(disciplined.some(event=>event.type==='red'&&event.playerId===dismissed.id));
 assert.equal(disciplined.some(event=>
  (event.type==='goal'||event.type==='chance')&&
  String(event.playerId??event.scorerId??'')===dismissed.id&&Number(event.minute)>30
 ),false,'dismissed player must not contribute after the dismissal');
 assert.equal(homeResult.activePlayers.length,10,'dismissed team must remain one player down');
 assert.equal(homeResult.activePlayers.some(player=>player.id===dismissed.id),false);
 assert.equal(homeResult.minutes[dismissed.id],30);
 assert.ok(homeResult.substitutions.length>0);
 for(const event of homeResult.substitutions){
  const homeGoals=disciplined.filter(row=>row.type==='goal'&&row.team==='home'&&Number(row.minute)<=event.minute).length;
  const awayGoals=disciplined.filter(row=>row.type==='goal'&&row.team==='away'&&Number(row.minute)<=event.minute).length;
  const difference=homeGoals-awayGoals;
  assert.notEqual(event.tacticalIntent,'fresh','substitutions after a dismissal must react to the reduced player count');
  if(difference>=-1)assert.equal(event.tacticalIntent,'defend','the ten-player team should protect its shape unless trailing by two');
  else assert.equal(event.tacticalIntent,'attack','a two-goal deficit may justify an attacking response even with ten players');
 }
 assert.equal(homeResult.substitutions.some(event=>
  event.playerOnId===dismissed.id||event.playerOffId===dismissed.id
 ),false);
 assert.ok(homeResult.substitutionCount<=5);
 assert.ok(homeResult.substitutionWindows.length<=3);
 assert.equal(homeResult.substitutionCount,homeResult.substitutions.length);
 assert.ok(awayResult.activePlayers.length>=11);
 assert.ok(disciplined.some(event=>event.team==='away'&&event.type==='goal'&&Number(event.minute)>30),
  'numerical advantage can convert existing pressure into a goal');
});

test('extra-time aggregate tie allows a fourth substitution wave without exceeding six players',()=>{
 const home=buildSide('et-home'),away=buildSide('et-away');
 const values=[0.5,0.1,0.5,0.4,0.5,0.9,0.5,0.9,0.5];
 let cursor=0;
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),away:side('away',away),
  duration:120,maxSubstitutions:6,maxWindows:4,
  random:()=>values[cursor++]??0.9
 });
 const row=result.sides.home;
 assert.equal(row.substitutionCount,6);
 assert.equal(row.substitutionWindows.length,4);
 assert.ok(row.substitutionWindows.includes(105));
 assert.equal(row.substitutionCount,row.substitutions.length);
});


test('league and knockout match paths replay events through the chronological active-XI engine', () => {
 const fs=require('node:fs');
 const path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.ok((source.match(/applyChronologicalMatchImpact\(events/g)||[]).length>=2,
  'both league and knockout matches must use chronological lineup replay');
 assert.ok(source.includes("getAttackStrength: players => currentActiveLineupSkill(players, 'attack')"));
 assert.ok(source.includes("getDefensiveStrength: players => currentActiveLineupSkill(players, 'defense')"));
 assert.ok(source.includes('maxMinute: aet ? 120 : 90'));
});

test('active lineup history retains the extra-time substitution window', () => {
 const home=buildSide('timeline-et-home'),away=buildSide('timeline-et-away');
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),away:side('away',away),
  duration:120,maxSubstitutions:6,maxWindows:4,
  random:()=>0.5
 });
 const timeline=result.sides.home.lineupTimeline;
 assert.ok(timeline.some(entry=>entry.minute===0&&entry.type==='kickoff'));
 assert.ok(timeline.every(entry=>Array.isArray(entry.players)));
 assert.equal(result.sides.home.substitutionWindows.length<=4,true);
 assert.equal(Squad.getActivePlayersAtMinute(result.sides.home,120).length,
  result.sides.home.activePlayers.length);
});
