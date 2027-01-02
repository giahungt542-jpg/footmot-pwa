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


test('phased scoring selects goal scorers from the lineup active at that minute',()=>{
 const fs=require('node:fs');
 const vm=require('node:vm');
 const source=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
 const begin=source.indexOf('function expectedScoreLambdas(tprA, tprB, opts = {}) {');
 const end=source.indexOf('\n/* ============================================================\n   INJURY / SUSPENSION / AVAILABLE POOL',begin);
 assert.ok(begin>=0&&end>begin,'phase-scoring helpers must be present in the app');
 const home=buildSide('phase-home');
 const away=buildSide('phase-away');
 const incoming={id:'phase-home-super-sub',name:'Phase Home Super Sub',position:'ST',ovr:75,trait:''};
 home.bench.push(incoming);
 const deterministicMath=Object.create(Math);
 // Each Poisson sample gets a high then low roll, producing exactly one
 // goal per side/phase while leaving event-minute rolls deterministic.
 const phaseRolls=[0.99,0.01,0.45,0.99,0.01,0.45,0.99,0.01,0.45,0.99,0.01,0.45];
 let phaseRollIndex=0;
 deterministicMath.random=()=>phaseRolls[phaseRollIndex++ % phaseRolls.length];
 const context={
  window:{FOOTMOTSquadMatchEngine:Squad},
  Math:deterministicMath,
  SEASON:{playerSeasonStats:{}},
  CLUBS:[],
  GOAL_CAP:35,
  TRAITS:{},
  expectedWinRateFromTPR:()=>0.5,
  tacticFactor:()=>1,
  starFactor:()=>1,
  starsFromPlayers:()=>[],
  starTier:()=>0,
  getTeamTraitProfile:()=>({totals:{},oppHasPress:false}),
  seasonGoals:()=>0,
  pickScorerWeighted:(pool,role)=>pool.find(player=>player.position==='ST')||pool[0],
  FOOTMOTMatchEventEngine:{
   chooseGoalScorer:(pool,events,team,pick)=>pick(pool)
  },
  buildTraitAction:()=>null
 };
 vm.runInNewContext(source.slice(begin,end)+'\nthis.createPhasedOpenPlayGoals=createPhasedOpenPlayGoals;',context);
 const events=[{
  minute:30,team:'home',type:'substitution',
  playerOff:'phase-home-st',playerOffId:'phase-home-st',
  playerOn:incoming.name,playerOnId:incoming.id,
  positionOff:'ST',positionOn:'ST',tacticalIntent:'attack'
 }];
 const result=context.createPhasedOpenPlayGoals({
  events,
  homeClub:'Home FC',
  awayClub:'Away FC',
  eventHome:'home',
  eventAway:'away',
  homePlayers:home.starters,
  awayPlayers:away.starters,
  homeBench:home.bench,
  awayBench:away.bench,
  duration:90,
  initialHomePower:75,
  initialAwayPower:75,
  tacticHome:'balanced',
  tacticAway:'balanced'
 });
 const homeGoals=result.events.filter(event=>event.type==='goal'&&event.team==='home');
 const allGoalMinutes=result.events.filter(event=>event.type==='goal').map(event=>event.minute);
 assert.equal(new Set(allGoalMinutes).size,allGoalMinutes.length,
  'new phase scoring must not place two goals in the same match minute');
 assert.ok(homeGoals.some(event=>event.minute<=30&&event.scorerId==='phase-home-st'));
 assert.ok(homeGoals.some(event=>event.minute>30&&event.scorerId===incoming.id));
 assert.equal(homeGoals.some(event=>event.minute>30&&event.scorerId==='phase-home-st'),false,
  'a substituted striker must not score after leaving the pitch');
 const segments=Squad.buildMatchTimeline({
  events:result.events,
  home:side('home',home),
  away:side('away',away),
  duration:90,
  phaseLength:15
 });
 for(const goal of homeGoals){
  const segment=segments.find(item=>goal.minute>=item.fromMinute&&goal.minute<=item.toMinute);
  assert.ok(segment);
  assert.ok(segment.homePlayerIds.includes(goal.scorerId),
   'every goal actor must belong to the actual active lineup at that minute');
 }

 const preservedGoals=Array.from({length:7},(_,index)=>({
  minute:5+index*10,team:'home',type:'goal',
  player:'Preserved scorer',playerId:'phase-home-st',
  scorer:'Preserved scorer',scorerId:'phase-home-st',
  scoringSource:'red_card_drama'
 }));
 const capped=context.createPhasedOpenPlayGoals({
  events:preservedGoals,
  homeClub:'Home FC',
  awayClub:'Away FC',
  eventHome:'home',
  eventAway:'away',
  homePlayers:home.starters,
  awayPlayers:away.starters,
  homeBench:home.bench,
  awayBench:away.bench,
  duration:90,
  initialHomePower:75,
  initialAwayPower:75,
  tacticHome:'balanced',
  tacticAway:'balanced'
 });
 assert.equal(capped.goalsHome,7,
  'preserved set-piece/red-card goals must count toward the overall team score ceiling');

 // addStoppage stores goals at fractional match-clock values. Those goals
 // must not disappear when the regulation open-play sample is regenerated.
 deterministicMath.random=()=>0.1;
 const stoppageEvents=[
  {minute:45.02,team:'home',type:'goal',player:'First-half stoppage scorer',
   playerId:'phase-home-st',scorer:'First-half stoppage scorer',scorerId:'phase-home-st',
   scoringSource:'initial_open_play'},
  {minute:90.04,team:'home',type:'goal',player:'Second-half stoppage scorer',
   playerId:'phase-home-st',scorer:'Second-half stoppage scorer',scorerId:'phase-home-st',
   scoringSource:'initial_open_play'}
 ];
 const stoppageResult=context.createPhasedOpenPlayGoals({
  events:stoppageEvents,
  homeClub:'Home FC',
  awayClub:'Away FC',
  eventHome:'home',
  eventAway:'away',
  homePlayers:home.starters,
  awayPlayers:away.starters,
  homeBench:home.bench,
  awayBench:away.bench,
  duration:90,
  initialHomePower:75,
  initialAwayPower:75,
  tacticHome:'balanced',
  tacticAway:'balanced'
 });
 const preservedStoppageGoals=stoppageResult.events.filter(event=>
  event.type==='goal'&&event.team==='home'&&[45.02,90.04].includes(event.minute)
 );
 assert.equal(preservedStoppageGoals.length,2,
  'first- and second-half stoppage goals must survive phase resampling');
 assert.ok(preservedStoppageGoals.every(event=>!event.scoringSource),
  'retained stoppage goals must not be removed again on a later phase pass');

 deterministicMath.random=()=>0.9;
 const extraTimeEvents=[
  {
   minute:57,team:'home',type:'substitution',
   playerOffId:'phase-home-st',playerOnId:'phase-home-st2',
   positionOff:'ST',positionOn:'ST'
  },
  {
   minute:105,team:'home',type:'substitution',
   playerOffId:'phase-home-st2',playerOnId:incoming.id,
   positionOff:'ST',positionOn:'ST'
  },
  {
   minute:84,team:'home',type:'goal',
   player:'Phase Home Second Striker',playerId:'phase-home-st2',
   scorer:'Phase Home Second Striker',scorerId:'phase-home-st2',
   scoringSource:'phased_open_play'
  }
 ];
 const extraTime=context.createPhasedOpenPlayGoals({
  events:extraTimeEvents,
  homeClub:'Home FC',
  awayClub:'Away FC',
  eventHome:'home',
  eventAway:'away',
  homePlayers:home.starters,
  awayPlayers:away.starters,
  homeBench:home.bench,
  awayBench:away.bench,
  duration:120,
  fromMinute:91,
  initialHomePower:75,
  initialAwayPower:75,
  tacticHome:'balanced',
  tacticAway:'balanced',
  isKnockout:true,
  includeTraitMetadata:true
 });
 const extraTimeHomeGoals=extraTime.events.filter(event=>
  event.type==='goal'&&event.team==='home'&&event.minute>90
 );
 assert.ok(extraTimeHomeGoals.some(event=>
  event.minute<=105&&event.scorerId==='phase-home-st2'
 ));
 assert.ok(extraTimeHomeGoals.some(event=>
  event.minute>105&&event.scorerId===incoming.id
 ));
 assert.equal(extraTimeHomeGoals.some(event=>
  event.minute>105&&event.scorerId==='phase-home-st2'
 ),false,'the 105th-minute extra-time substitution must affect scoring from 106 onward');
});


test('pre-match lineup preview shows the expected XI before prediction and the reversed XI before the return leg', () => {
 const fs=require('node:fs');
 const path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(source,/function renderPreMatchLineupHtml\(home, away\)/);
 assert.match(source,/function showPreMatchLineup\(home, away(?:, managerNote = '')?(?:, substitutionPlan = null)?\)/);
 assert.match(source,/renderPreMatchLineupHtml\(h, a\)/);
 assert.match(source,/if \(isManagedFixture\)[\s\S]*?showPreMatchLineup\(h,a,note,managerSubstitutionPlan\)/);
 assert.match(source,/else if \(leg === 1 && !await showPreMatchLineup\(h, a\)\) return/);
 assert.match(source,/Đội hình dự kiến trước giờ bóng lăn/);
});

test('pre-match lineup previews read availability and saved tactics without mutating season or club data', () => {
 const fs=require('node:fs');
 const path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(source,/function getClubAvailablePool\(clubName, options = \{\}\)/);
 assert.match(source,/if \(options\.readOnly !== true\) return ensureSeasonPlayerStats\(playerId\)/);
 assert.match(source,/function getClubMatchLineup\(clubName, eligiblePlayers, options = \{\}\)/);
 assert.match(source,/options\.readOnly === true[\s\S]{0,180}suggestTactic\(clubName\)/);
 assert.match(source,/getClubAvailablePool\(clubName, \{ readOnly: true \}\)/);
 assert.match(source,/getClubMatchLineup\(clubName, status\.available, \{ readOnly: true \}\)/);
});


test('read-only pre-match pool does not mutate saved season or club state', () => {
 const fs=require('node:fs');
 const vm=require('node:vm');
 const path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const poolStart=source.indexOf('function getClubAvailablePool(clubName, options = {})');
 const poolEnd=source.indexOf(String.fromCharCode(10)+'function tickUnavailableForMatch(',poolStart);
 const lineupStart=source.indexOf('function getClubMatchLineup(clubName, eligiblePlayers, options = {})');
 const lineupEnd=source.indexOf(String.fromCharCode(10)+'function buildPlayingPool(',lineupStart);
 assert.ok(poolStart>=0&&poolEnd>poolStart,'the match availability resolver must expose its read-only preview mode');
 assert.ok(lineupStart>=0&&lineupEnd>lineupStart,'the lineup selector must expose read-only tactic lookup');
 const players=Array.from({length:11},(_,index)=>({
  id:'preview-player-'+index,
  name:'Preview Player '+index,
  club:'Preview FC',
  position:index===0?'GK':index===10?'ST':index<5?'CB':'CM',
  ovr:70,
  trait:''
 }));
 const context={
  PLAYERS:players,
  CLUBS:[{name:'Preview FC',tactic:'legacy-invalid-tactic'}],
  SEASON:{playerSeasonStats:{'preview-player-10':{injured:2,suspended:0}}},
  footmotPlayerIdKey:id=>typeof id==='string'&&id.trim()?id:String(id),
  ensureSeasonPlayerStats:()=>{throw new Error('preview must not create or normalize season-stat rows');},
  TACTICS:{balanced:{shape:'4-3-3'}},
  suggestTactic:()=> 'balanced',
  strongestEleven:list=>list.slice(0,11),
  window:{
   FOOTMOTSquadMatchEngine:{
    FORMATIONS:{'4-3-3':{}},
    selectStartingXI:(list,options)=>({
     formation:options.formation,
     starters:list.slice(0,11),
     bench:list.slice(11)
    })
   }
  },
  localStorage:{getItem:()=> '{}'},
  console:{warn:()=>{}}
 };
 vm.runInNewContext(source.slice(poolStart,poolEnd)+String.fromCharCode(10)+source.slice(lineupStart,lineupEnd),context);
 const before=JSON.stringify(context.SEASON);
 const pool=context.getClubAvailablePool('Preview FC',{readOnly:true});
 assert.equal(pool.available.length,10);
 assert.equal(pool.unavailable.length,1);
 assert.equal(pool.unavailable[0].id,'preview-player-10');
 const lineup=context.getClubMatchLineup('Preview FC',pool.available,{readOnly:true});
 assert.equal(lineup.starters.length,10);
 assert.equal(context.CLUBS[0].tactic,'legacy-invalid-tactic',
  'preview must not persist a suggested tactic onto the club');
 assert.equal(JSON.stringify(context.SEASON),before,
  'preview must not create, normalize or otherwise mutate season-stat rows');
});
