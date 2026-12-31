'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WorldEvents = require('../ai/ai-world-events.js');
const WorldIntelligence = require('../ai/ai-world-intelligence.js');
const Newsroom = require('../ai/ai-world-news.js');
const NewsStorage = require('../ai/ai-world-news-storage.js');
const tasksSource = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-operations-tasks.js'), 'utf8');

function createTaskHarness() {
  let raw = null;
  const storage = {
    getItem() { return raw; },
    setItem(_key, value) { raw = value; }
  };
  const context = vm.createContext({ localStorage: storage });
  vm.runInContext(tasksSource, context, { filename: 'ai-operations-tasks.js' });
  return context.FOOTMOTTasks;
}

function memoryStorage() {
  let raw = null;
  return {
    getItem() { return raw; },
    setItem(_key, value) { raw = value; },
    raw() { return raw; }
  };
}

test('AI World Events, Task Center and Newsroom stay aligned on one completed match', () => {
  const snapshot = {
    season: {
      matchHistory: [{
        id: 'integration-match-01',
        home: 'North FC',
        away: 'South FC',
        competition: 'League One',
        round: 'Vòng 8',
        scoreHome: 5,
        scoreAway: 0,
        events: [
          { type: 'red', team: 'South FC' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' }
        ]
      }]
    }
  };

  const events = WorldEvents.detect(snapshot);
  assert.deepEqual(
    events.map(event => event.type).sort(),
    ['hat_trick', 'high_scoring', 'match_result', 'red_card']
  );
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.ok(events.every(event => event.matchId === 'integration-match-01'));

  const drafts = Newsroom.generate(events);
  assert.equal(drafts.length, events.length);
  assert.deepEqual(
    drafts.map(draft => draft.sourceEventId).sort(),
    events.map(event => event.id).sort()
  );
  assert.ok(drafts.every(draft => draft.status === 'DRAFT' && draft.headline && draft.body));
  assert.ok(drafts.every(draft => draft.round === 'Vòng 8'));

  const db = memoryStorage();
  const newsroom = NewsStorage.create(db);
  const firstSave = newsroom.syncGenerated(drafts);
  assert.equal(firstSave.ok, true);
  assert.equal(firstSave.drafts.length, drafts.length);

  const editedId = drafts.find(draft => draft.type === 'match_result').id;
  assert.equal(newsroom.save(editedId, 'Tiêu đề do người dùng sửa', 'Nội dung đã biên tập.').ok, true);
  const refreshed = newsroom.syncGenerated(Newsroom.generate(WorldEvents.detect(snapshot)));
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.drafts.length, drafts.length);
  assert.equal(refreshed.drafts.find(draft => draft.id === editedId).headline, 'Tiêu đề do người dùng sửa');

  const tasks = createTaskHarness();
  const taskResult = tasks.sync(events);
  assert.equal(taskResult.ok, true);
  assert.ok(taskResult.tasks.every(task => task.matchId === 'integration-match-01' && task.competition === 'League One' && task.round === 'Vòng 8'));
  assert.deepEqual(
    Array.from(taskResult.tasks, task => task.sourceEventId).sort(),
    events.filter(event => event.type === 'red_card' || event.type === 'hat_trick')
      .map(event => event.id).sort()
  );
  assert.equal(tasks.sync(events).tasks.length, taskResult.tasks.length);
});


test('AI World includes saved knockout legs with competition and leg-specific provenance', () => {
  const firstLeg = {
    id: 'ko-first-leg-001', home: 'North FC', away: 'South FC',
    scoreHome: 3, scoreAway: 0,
    events: [
      { type: 'red', team: 'South FC' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' }
    ]
  };
  const secondLeg = {
    id: 'ko-second-leg-001', home: 'South FC', away: 'North FC',
    scoreHome: 2, scoreAway: 3,
    events: []
  };
  const snapshot = {
    season: {
      matchHistory: [],
      brackets: {
        'Champions League': {
          qf: [{ teamA: 'North FC', teamB: 'South FC', legs: [firstLeg, secondLeg], detail: secondLeg }],
          sf: [],
          final: null
        }
      }
    }
  };

  const events = WorldEvents.detect(snapshot);
  assert.equal(events.length, 5);
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.ok(events.every(event => event.competition === 'Champions League'));
  assert.equal(events.filter(event => event.matchId === firstLeg.id).length, 3);
  assert.equal(events.filter(event => event.matchId === secondLeg.id).length, 2);
  assert.ok(events.filter(event => event.matchId === firstLeg.id).every(event => event.round === 'Tứ kết · Lượt đi'));
  assert.ok(events.filter(event => event.matchId === secondLeg.id).every(event => event.round === 'Tứ kết · Lượt về'));
  assert.ok(events.some(event => event.type === 'hat_trick' && event.matchId === firstLeg.id));
  assert.ok(events.some(event => event.type === 'red_card' && event.matchId === firstLeg.id));

  const drafts = Newsroom.generate(events);
  assert.equal(drafts.length, events.length);
  assert.ok(drafts.every(draft => draft.matchId && draft.competition === 'Champions League'));
  assert.ok(drafts.every(draft => draft.round === 'Tứ kết · Lượt đi' || draft.round === 'Tứ kết · Lượt về'));
  assert.ok(drafts.some(draft => draft.matchId === firstLeg.id && draft.type === 'hat_trick'));

  const tasks = createTaskHarness();
  const result = tasks.sync(events);
  assert.equal(result.ok, true);
  assert.equal(result.tasks.length, 2);
  assert.ok(result.tasks.every(task => task.matchId === firstLeg.id && task.competition === 'Champions League' && task.round === 'Tứ kết · Lượt đi'));
});

test('AI World suppresses a duplicate match ID shared by league and knockout history', () => {
  const shared = {
    id: 'shared-match-id', home: 'North FC', away: 'South FC',
    scoreHome: 3, scoreAway: 0,
    events: [
      { type: 'goal', scorerId: 'p1', scorer: 'Player One' },
      { type: 'goal', scorerId: 'p1', scorer: 'Player One' },
      { type: 'goal', scorerId: 'p1', scorer: 'Player One' }
    ]
  };
  const events = WorldEvents.detect({
    season: {
      matchHistory: [shared],
      brackets: {
        'Global Club WC': {
          qf: [{ detail: { ...shared, scoreHome: 0, scoreAway: 3 } }],
          sf: [],
          final: null
        }
      }
    }
  });
  assert.deepEqual(events, []);
});


test('Operations Center shows source match, competition and round on World, Task and Newsroom rows', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-operations-ui.js'), 'utf8');
  assert.match(ui, /Trận: \$\{esc\(e\.matchId\)\} · \$\{esc\(e\.competition\)\}/);
  assert.match(ui, /t\.round\?' · '\+esc\(t\.round\)/);
  assert.match(ui, /n\.round\?' · '\+esc\(n\.round\)/);
});


test('World Intelligence produces evidence-linked league, club and player insights without mutating the snapshot',()=>{
 const matches=[
  {id:'league-m1',competition:'League One',home:'North FC',away:'South FC',scoreHome:2,scoreAway:0},
  {id:'league-m2',competition:'League One',home:'North FC',away:'East FC',scoreHome:1,scoreAway:0},
  {id:'league-m3',competition:'League One',home:'West FC',away:'North FC',scoreHome:0,scoreAway:3}
 ];
 const snapshot={
  players:[
   {id:0,name:'Rising Player',club:'North FC',position:'CM'},
   {id:'stable',name:'Stable Player',club:'South FC',position:'CB'}
  ],
  clubs:[{name:'North FC',domesticLeague:'League One'},{name:'South FC',domesticLeague:'League One'}],
  season:{
   matchHistory:matches,
   standings:{
    'League One':[
     {rank:1,club:'North FC',played:3,win:3,draw:0,loss:0,gf:6,ga:0,form:['W','W','W']},
     {rank:2,club:'South FC',played:3,win:2,draw:0,loss:1,gf:4,ga:2,form:['W','L','W']}
    ]
   },
   playerSeasonStats:{
    0:{ratings:[6,6,6,6,6,7,7,8,8,9]},
    stable:{ratings:[7,7,7,7,7,7,7,7,7,7]}
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const types=new Set(result.insights.map(item=>item.type));
 assert.ok(types.has('league_pulse'));
 assert.ok(types.has('winning_streak'));
 assert.ok(types.has('player_rising'));
 const league=result.insights.find(item=>item.type==='league_pulse');
 assert.equal(league.evidence.leader.club,'North FC');
 assert.equal(league.evidence.pointsGap,3);
 const form=result.insights.find(item=>item.type==='winning_streak');
 assert.equal(form.evidence.winStreak,3);
 assert.deepEqual(form.evidence.recentForm,['W','W','W']);
 const player=result.insights.find(item=>item.type==='player_rising');
 assert.equal(player.playerId,0);
 assert.equal(player.evidence.sampleSize,10);
 assert.equal(player.evidence.ratingChange,1.8);
 assert.equal(JSON.stringify(snapshot),before);
 const repeated=WorldIntelligence.analyze(snapshot);
 assert.deepEqual(repeated.insights,result.insights);
 assert.equal(result.mode,'deterministic-read-only');
});

test('World Intelligence identifies five-match form changes using non-overlapping match windows',()=>{
 const makeMatch=(index)=>{
  const recent=['W','L','W','L','W'];
  const result=index<5?'L':recent[index-5];
  const home='North FC',away='South FC';
  const wins=result==='W';
  return {id:'form-'+index,competition:'League One',home,away,scoreHome:wins?2:0,scoreAway:wins?0:1};
 };
 const rise=WorldIntelligence.analyze({season:{matchHistory:Array.from({length:10},(_,i)=>makeMatch(i))}});
 const signal=rise.insights.find(item=>item.type==='form_rise');
 assert.ok(signal);
 assert.equal(signal.evidence.recentPoints,9);
 assert.equal(signal.evidence.previousFivePoints,0);
 assert.equal(signal.evidence.pointsDelta,9);
});

test('World Intelligence treats malformed or insufficient snapshots as data gaps, not strong claims',()=>{
 for(const snapshot of [null,undefined,[],{},'broken']){
  const result=WorldIntelligence.analyze(snapshot);
  assert.ok(result&&result.summary);
  assert.ok(Array.isArray(result.insights));
  assert.equal(result.mode,'deterministic-read-only');
 }
 const result=WorldIntelligence.analyze({
  players:[{id:'young',name:'Young Player',club:'North FC'}],
  season:{matchHistory:[{id:'m1',competition:'League One',home:'North FC',away:'South FC',scoreHome:null,scoreAway:0}],playerSeasonStats:{young:{ratings:[9,9,9]}}}
 });
 assert.equal(result.summary.trackedMatches,0);
 assert.equal(result.summary.playersCompared,0);
 assert.deepEqual(result.insights,[]);
});


test('World Intelligence ignores duplicate match IDs when calculating form and coverage',()=>{
 const duplicate={id:'same-id',competition:'League One',home:'North FC',away:'South FC',scoreHome:2,scoreAway:0};
 const result=WorldIntelligence.analyze({season:{matchHistory:[
  duplicate,{...duplicate,scoreHome:0,scoreAway:4},
  {id:'m2',competition:'League One',home:'North FC',away:'East FC',scoreHome:1,scoreAway:0},
  {id:'m3',competition:'League One',home:'West FC',away:'North FC',scoreHome:0,scoreAway:2}
 ]}});
 assert.equal(result.summary.trackedMatches,3);
 const story=result.insights.find(item=>item.type==='winning_streak'&&item.club==='North FC');
 assert.ok(story);
 assert.equal(story.evidence.winStreak,3);
 assert.deepEqual(story.evidence.recentMatches.map(match=>match.id),['same-id','m2','m3']);
});

test('World Intelligence gives a restarted club winning streak a fresh source identity',()=>{
 const first=[
  {id:'m1',competition:'League One',home:'North FC',away:'A FC',scoreHome:1,scoreAway:0},
  {id:'m2',competition:'League One',home:'North FC',away:'B FC',scoreHome:2,scoreAway:0},
  {id:'m3',competition:'League One',home:'North FC',away:'C FC',scoreHome:3,scoreAway:0}
 ];
 const original=WorldIntelligence.analyze({season:{matchHistory:first}})
  .insights.find(item=>item.type==='winning_streak'&&item.club==='North FC');
 const restarted=WorldIntelligence.analyze({season:{matchHistory:[
  ...first,
  {id:'m4',competition:'League One',home:'North FC',away:'D FC',scoreHome:0,scoreAway:1},
  {id:'m5',competition:'League One',home:'North FC',away:'E FC',scoreHome:1,scoreAway:0},
  {id:'m6',competition:'League One',home:'North FC',away:'F FC',scoreHome:2,scoreAway:0},
  {id:'m7',competition:'League One',home:'North FC',away:'G FC',scoreHome:3,scoreAway:0}
 ]}}).insights.find(item=>item.type==='winning_streak'&&item.club==='North FC');
 assert.ok(original);
 assert.ok(restarted);
 assert.notEqual(restarted.id,original.id);
 assert.equal(restarted.evidence.streakStartMatchId,'m5');
});

test('World Intelligence skips rating trends with missing recent samples or duplicate roster identities',()=>{
 const baseRatings=Array(10).fill(7);
 const malformed=[...baseRatings,null,9,9,9,9,9];
 const result=WorldIntelligence.analyze({
  players:[
   {id:'gap',name:'Gap Player',club:'North FC'},
   {id:'duplicate',name:'First Identity',club:'North FC'},
   {id:'duplicate',name:'Second Identity',club:'South FC'}
  ],
  season:{playerSeasonStats:{
   gap:{matches:15,ratings:malformed},
   duplicate:{matches:10,ratings:[5,5,5,5,5,8,8,8,8,8]}
  }}
 });
 assert.equal(result.summary.playersCompared,0);
 assert.equal(result.summary.ambiguousRosterIds,1);
 assert.equal(result.insights.some(item=>item.type==='player_rising'||item.type==='player_falling'),false);
});

test('World Intelligence reports league player goal and assist leaders with source evidence',()=>{
 const snapshot={
  players:[
   {id:0,name:'Zero Scorer',club:'North FC',ovr:90,status:'Siêu sao',trait:'Sát thủ vòng cấm'},
   {id:'p2',name:'Assist Maker',club:'North FC',ovr:88,status:'Trụ cột',trait:'Nhạc trưởng'},
   {id:'p3',name:'Rival Scorer',club:'South FC',ovr:87,status:'Trụ cột',trait:''}
  ],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:'South FC',domesticLeague:'League One'}
  ],
  season:{
   standings:{'League One':[
    {rank:1,club:'North FC',points:9,played:3,win:3,draw:0,loss:0,gf:7,ga:1},
    {rank:2,club:'South FC',points:6,played:3,win:2,draw:0,loss:1,gf:4,ga:3}
   ]},
   playerSeasonStats:{
    0:{matches:3,goals:7,assists:1,ratings:[7,7,8]},
    p2:{matches:3,goals:1,assists:8,ratings:[7,8,8]},
    p3:{matches:3,goals:5,assists:0,ratings:[8,8,7]}
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const scorer=result.insights.find(item=>item.type==='player_top_scorer');
 const assist=result.insights.find(item=>item.type==='player_top_assist');
 const contributions=result.insights.find(item=>item.type==='player_top_contributions');
 assert.ok(scorer);
 assert.ok(assist);
 assert.ok(contributions);
 assert.equal(scorer.playerId,0);
 assert.equal(scorer.evidence.leaderValue,7);
 assert.equal(scorer.evidence.source,'season.playerSeasonStats');
 assert.equal(scorer.evidence.leaders[0].ovr,90);
 assert.equal(scorer.evidence.leaders[0].status,'Siêu sao');
 assert.equal(scorer.evidence.leaders[0].trait,'Sát thủ vòng cấm');
 assert.match(scorer.summary,/OVR 90 · Siêu sao · trait Sát thủ vòng cấm/);
 assert.equal(assist.playerId,'p2');
 assert.equal(assist.evidence.leaderValue,8);
 assert.equal(assist.evidence.leaders[0].playerName,'Assist Maker');
 assert.equal(assist.evidence.leaders[0].ovr,88);
 assert.equal(assist.evidence.leaders[0].trait,'Nhạc trưởng');
 assert.equal(contributions.playerId,'p2');
 assert.equal(contributions.evidence.leaderValue,9);
 assert.equal(contributions.evidence.leaders[0].value,9);
 assert.equal(contributions.evidence.source,'season.playerSeasonStats');
 assert.equal(JSON.stringify(snapshot),before);
});

test('World Intelligence refuses fractional standing counters and falls back to valid W/D totals',()=>{
 const result=WorldIntelligence.analyze({season:{
  standings:{'League One':[
   {rank:1,club:'North FC',points:-4,played:3,win:2,draw:1,loss:0,gf:5,ga:1},
   {rank:2,club:'South FC',points:6.5,played:3,win:2,draw:0,loss:1,gf:4,ga:2}
  ]}
 }});
 const pulse=result.insights.find(item=>item.type==='league_pulse');
 assert.ok(pulse);
 assert.equal(pulse.evidence.leader.club,'North FC');
 assert.equal(pulse.evidence.leader.points,7);
 assert.equal(pulse.evidence.pointsGap,1);
});

test('World Intelligence skips incomplete table rows before deduplicating repeated club entries',()=>{
 const result=WorldIntelligence.analyze({season:{
  standings:{'League One':[
   {rank:1,club:'North FC',played:1,win:null,draw:null,loss:0,points:null,gf:null,ga:null},
   {rank:2,club:'North FC',played:10,win:8,draw:1,loss:1,points:25,gf:22,ga:6},
   {rank:3,club:'South FC',played:10,win:5,draw:2,loss:3,points:17,gf:15,ga:10}
  ]}
 }});
 const pulse=result.insights.find(item=>item.type==='league_pulse');
 assert.ok(pulse);
 assert.equal(pulse.evidence.leader.club,'North FC');
 assert.equal(pulse.evidence.leader.points,25);
 assert.equal(pulse.evidence.tableRows,2);
 assert.equal(pulse.evidence.runnerUp.club,'South FC');
});

test('World Intelligence skips player league leaderboards when club identity is ambiguous',()=>{
 const result=WorldIntelligence.analyze({
  players:[{id:'p1',name:'North Player',club:'North FC'}],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:' north fc ',domesticLeague:'La Liga'}
  ],
  season:{
   standings:{
    'League One':[{rank:1,club:'North FC',played:3,points:9}],
    'La Liga':[{rank:1,club:'Other FC',played:3,points:9}]
   },
   playerSeasonStats:{p1:{matches:3,goals:10,assists:3}}
  }
 });
 assert.equal(result.summary.ambiguousClubNames,1);
 assert.equal(result.insights.some(item=>item.type.startsWith('player_top_')),false);
});

test('World Intelligence does not overflow goal-contribution totals beyond safe integers',()=>{
 const result=WorldIntelligence.analyze({
  players:[{id:'p1',name:'Large Counter Player',club:'North FC'}],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   standings:{'League One':[{rank:1,club:'North FC',played:3,points:9}]},
   playerSeasonStats:{p1:{matches:3,goals:Number.MAX_SAFE_INTEGER,assists:1}}
  }
 });
 assert.ok(result.insights.some(item=>item.type==='player_top_scorer'));
 assert.equal(result.insights.some(item=>item.type==='player_top_contributions'),false);
});



test('World Intelligence flags only high-OVR profiles missing both superstar status and a trait',()=>{
 const snapshot={players:[
  {id:'review',name:'Review Candidate',club:'North FC',ovr:89,status:'Trụ cột',trait:''},
  {id:'trait',name:'Trait Profile',club:'North FC',ovr:88,status:'Trụ cột',trait:'Vua sút phạt'},
  {id:'star',name:'Star Profile',club:'South FC',ovr:90,status:'Siêu sao',trait:''},
  {id:'below',name:'Below Threshold',club:'South FC',ovr:87,status:'Trụ cột',trait:''},
  {id:'duplicate',name:'Duplicate A',club:'South FC',ovr:95,status:'Trụ cột',trait:''},
  {id:'duplicate',name:'Duplicate B',club:'South FC',ovr:94,status:'Trụ cột',trait:''}
 ]};
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const report=result.insights.find(item=>item.type==='elite_profile_review');
 assert.ok(report);
 assert.deepEqual(report.evidence.candidates.map(player=>player.playerId),['review']);
 assert.equal(report.evidence.elitePlayerCount,3);
 assert.equal(report.evidence.superstarLabelCount,1);
 assert.equal(report.evidence.traitCount,1);
 assert.equal(result.summary.eliteReviewCandidates,1);
 assert.equal(JSON.stringify(snapshot),before);
});



test('World Intelligence ranks knockout player impact from unique bracket legs and saved ratings',()=>{
 const snapshot={
  players:[
   {id:0,name:'Star Forward',club:'North FC',ovr:90,status:'Siêu sao',trait:'Sát thủ vòng cấm'},
   {id:'p2',name:'Support Midfielder',club:'North FC',ovr:84,status:'Trụ cột',trait:'Nhạc trưởng'},
   {id:'opp',name:'Opposition Player',club:'South FC',ovr:82,status:'Trụ cột',trait:''}
  ],
  season:{
   matchHistory:[
    {id:'league-duplicate',competition:'Premier League',home:'North FC',away:'South FC',scoreHome:1,scoreAway:0}
   ],
   brackets:{
    'Champions League':{
     qf:[
      {legs:[
       {
        id:'qf-leg-1',home:'North FC',away:'South FC',scoreHome:2,scoreAway:1,
        homePlayers:[0,'p2'],awayPlayers:['opp'],
        events:[
         {type:'goal',team:'home',scorerId:0,player:'Star Forward',assistId:'opp',traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm sở trường'},
         {type:'goal',team:'home',scorerId:'p2',player:'Support Midfielder',assistId:0,assist:'Star Forward'},
         {type:'trait',team:'home',playerId:0,traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm sở trường'},
         {type:'goal',team:'away',scorerId:'p2',player:'Support Midfielder'}
        ],
        ratings:{'0':8.8,p2:8.2,'gen-temporary':9.9}
       },
       {
        id:'qf-leg-2',home:'South FC',away:'North FC',scoreHome:0,scoreAway:1,
        homePlayers:['opp'],awayPlayers:[0,'p2'],
        events:[{type:'goal',team:'away',scorerId:0,player:'Star Forward',traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm chính xác'}],
        ratings:{'0':9.0,p2:7.9}
       }
      ]},
      {detail:{
       id:'duplicate-bracket-id',home:'North FC',away:'West FC',scoreHome:5,scoreAway:0,
       events:[{type:'goal',team:'home',scorerId:0}],
       ratings:{'0':10}
      }}
     ],
     sf:[
      {detail:{
       id:'duplicate-bracket-id',home:'East FC',away:'North FC',scoreHome:0,scoreAway:4,
       events:[{type:'goal',team:'away',scorerId:0}],
       ratings:{'0':10}
      }},
      {detail:{
       id:'league-duplicate',home:'North FC',away:'South FC',scoreHome:7,scoreAway:0,
       events:[{type:'goal',team:'home',scorerId:0}],
       ratings:{'0':10}
      }}
     ],
     final:{
      detail:{
       id:'final-match',home:'North FC',away:'East FC',scoreHome:1,scoreAway:0,
       homePlayers:[0,'p2'],awayPlayers:['opp'],
       events:[{type:'goal',team:'home',scorerId:0,player:'Star Forward'}],
       ratings:{'0':8.5,p2:8.0}
      }
     }
    }
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const impact=result.insights.find(item=>item.type==='knockout_player_impact');
 const scorer=result.insights.find(item=>item.type==='knockout_top_scorer');
 const assister=result.insights.find(item=>item.type==='knockout_top_assist');
 const rated=result.insights.find(item=>item.type==='knockout_top_rated');
 const elite=result.insights.find(item=>item.type==='knockout_elite_performance');
 const traitSpotlight=result.insights.find(item=>item.type==='knockout_trait_spotlight');

 assert.ok(impact);
 assert.ok(scorer);
 assert.ok(assister);
 assert.ok(rated);
 assert.ok(elite);
 assert.ok(traitSpotlight);
 assert.equal(result.summary.knockoutMatchesInspected,3);
 assert.equal(result.summary.knockoutCompetitionsInspected,1);
 assert.equal(result.summary.knockoutPlayersWithContributions,2);
 assert.equal(impact.playerId,0);
 assert.equal(impact.evidence.leaderValue,4);
 assert.equal(impact.evidence.leaders[0].goals,3);
 assert.equal(impact.evidence.leaders[0].assists,1);
 assert.equal(impact.evidence.leaders[0].matches,3);
 assert.equal(impact.evidence.leaders[0].goals,3,'a player event attributed to the other team must be ignored');
 assert.equal(scorer.evidence.leaderValue,3);
 assert.equal(assister.playerId,0);
 assert.equal(rated.playerId,0);
 assert.equal(rated.evidence.leaders[0].ratingSampleSize,3);
 assert.equal(elite.playerId,0);
 assert.equal(elite.evidence.leaders[0].ovr,90);
 assert.equal(elite.evidence.leaders[0].status,'Siêu sao');
 assert.equal(elite.evidence.leaders[0].trait,'Sát thủ vòng cấm');
 assert.equal(elite.evidence.leaders[0].traitHighlights,1);
 assert.equal(elite.evidence.leaders[0].traitGoals,2);
 assert.equal(elite.evidence.leaders[0].traitEventCounts['Sát thủ vòng cấm'],1);
 assert.equal(elite.evidence.leaders[0].traitGoalCounts['Sát thủ vòng cấm'],2);
 assert.equal(traitSpotlight.playerId,0);
 assert.equal(traitSpotlight.evidence.leaders[0].traitHighlights,1);
 assert.equal(traitSpotlight.evidence.leaders[0].traitGoals,2);
 assert.equal(traitSpotlight.evidence.leaders[0].traitEventSamples.length,3);
 assert.equal(impact.evidence.source,'season.brackets.matchDetails');
 assert.equal(JSON.stringify(snapshot),before);
});

test('World Intelligence ignores knockout match details with malformed scores or ambiguous player IDs',()=>{
 const snapshot={
  players:[
   {id:'dup',name:'Duplicate One',club:'North FC'},
   {id:'dup',name:'Duplicate Two',club:'North FC'},
   {id:'ok',name:'Valid Player',club:'North FC'}
  ],
  season:{brackets:{'Champions League':{
   qf:[{legs:[
    {id:'bad-score',home:'North FC',away:'South FC',scoreHome:-1,scoreAway:0,events:[{type:'goal',team:'home',scorerId:'ok'}],ratings:{ok:10}},
    {id:'valid-match',home:'North FC',away:'South FC',scoreHome:1,scoreAway:0,events:[
     {type:'goal',team:'home',scorerId:'dup'},
     {type:'goal',team:'home',scorerId:'ok'}
    ],ratings:{dup:10,ok:8}}
   ]}]
  }}}
 };
 const result=WorldIntelligence.analyze(snapshot);
 assert.equal(result.summary.knockoutMatchesInspected,1);
 assert.equal(result.insights.some(item=>item.type==='knockout_top_rated'),false);
 const scorer=result.insights.find(item=>item.type==='knockout_top_scorer');
 assert.ok(scorer);
 assert.equal(scorer.playerId,'ok');
 assert.equal(scorer.evidence.trackedPlayers,1);
});


test('AI World spotlights repeated knockout trait events without inventing historical trait names', () => {
 const snapshot={
  players:[{id:'trait-star',name:'Trait Star',club:'North FC',ovr:91,status:'Siêu sao',trait:'Sát thủ vòng cấm'}],
  season:{matchHistory:[],brackets:{'Champions League':{
   qf:[{legs:[
    {id:'trait-leg-1',home:'North FC',away:'South FC',scoreHome:1,scoreAway:0,
     events:[{type:'trait',team:'home',playerId:'trait-star',traitName:'Sát thủ vòng cấm',traitDesc:'Tình huống tạo khác biệt'}],
     ratings:{'trait-star':8.2}},
    {id:'trait-leg-2',home:'South FC',away:'North FC',scoreHome:0,scoreAway:1,
     events:[{type:'trait',team:'away',playerId:'trait-star'}],
     ratings:{'trait-star':8.4}}
   ]}],sf:[],final:null
  }}}
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const spotlight=result.insights.find(item=>item.type==='knockout_trait_spotlight');
 assert.ok(spotlight);
 const leader=spotlight.evidence.leaders[0];
 assert.equal(leader.playerId,'trait-star');
 assert.equal(leader.traitHighlights,2);
 assert.equal(leader.currentTrait,'Sát thủ vòng cấm');
 assert.equal(leader.traitEventCounts['Sát thủ vòng cấm'],1,
  'only the saved historical event name may be counted');
 assert.equal(leader.traitEventSamples.length,2);
 assert.equal(leader.traitEventSamples[1].traitName,null,
  'missing historical trait metadata must remain missing');
 assert.equal(spotlight.evidence.matchesAnalyzed,2);
 assert.equal(spotlight.evidence.source,'season.brackets.matchDetails.traits');
 assert.equal(JSON.stringify(snapshot),before);
});

test('Operations Center labels knockout trait spotlights with a readable category', () => {
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/knockout_trait_spotlight:'DẤU ẤN TRAIT Ở CÚP'/);
 assert.equal((ui.match(/knockout_trait_spotlight:/g)||[]).length,1,
  'the UI label map must not define the same insight type more than once');
 assert.ok(ui.includes("if(source==='season.brackets.matchDetails.traits')"));
});


test('World Intelligence warns about active clubs with fewer than eleven saved player profiles',()=>{
 const players=[];
 for(let i=0;i<10;i++)players.push({id:'north-'+i,name:'North Player '+i,club:'North FC'});
 for(let i=0;i<11;i++)players.push({id:'east-'+i,name:'East Player '+i,club:'East FC'});
 players.push({id:'cup-one',name:'Cup Only Player',club:'Cup Only FC'});
 players.push({id:'duplicate',name:'Duplicate Identity A',club:'Duplicate FC'});
 players.push({id:'duplicate',name:'Duplicate Identity B',club:'Duplicate FC'});
 const snapshot={
  players,
  clubs:[{name:'North FC'},{name:'East FC'},{name:'South FC'},{name:'Cup Only FC'}],
  season:{
   standings:{
    'League One':[
     {rank:1,club:'East FC',played:1,win:1,draw:0,loss:0,points:3},
     {rank:2,club:'North FC',played:1,win:0,draw:1,loss:0,points:1},
     {rank:3,club:'South FC',played:1,win:0,draw:0,loss:1,points:0}
    ]
   },
   brackets:{
    'Global Club WC':{
     qf:[{teamA:'North FC',teamB:'Cup Only FC',detail:null}],
     sf:[],final:{teamA:'South FC',teamB:'East FC'}
    }
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const report=result.insights.find(item=>item.type==='squad_roster_gaps');
 assert.ok(report);
 assert.equal(report.priority,'high');
 assert.equal(report.evidence.activeClubCount,4);
 assert.equal(report.evidence.clubsWithRosterGaps,3);
 assert.equal(report.evidence.clubsWithNoProfiles,1);
 const byClub=new Map(report.evidence.clubs.map(row=>[row.club,row]));
 assert.equal(byClub.get('North FC').playerProfiles,10);
 assert.equal(byClub.get('North FC').missingSlots,1);
 assert.deepEqual(byClub.get('North FC').competitions,['Global Club WC','League One']);
 assert.equal(byClub.get('South FC').playerProfiles,0);
 assert.equal(byClub.get('South FC').missingSlots,11);
 assert.equal(byClub.get('Cup Only FC').playerProfiles,1);
 assert.equal(byClub.has('East FC'),false,'a fully registered 11-player club should not be flagged');
 assert.equal(byClub.has('Duplicate FC'),false,'ambiguous duplicate player identities are excluded from named-roster counts');
 assert.equal(result.summary.activeClubsInspected,4);
 assert.equal(result.summary.clubsWithRosterGaps,3);
 assert.equal(JSON.stringify(snapshot),before,'the roster-quality report must be read-only');
});

test('Operations Center exposes the active-club roster-gap warning and source provenance',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/squad_roster_gaps:'CẢNH BÁO THIẾU HỒ SƠ ĐỘI HÌNH'/);
 assert.ok(ui.includes('players\\.club\\/season\\.standings\\/season\\.brackets'));
});
