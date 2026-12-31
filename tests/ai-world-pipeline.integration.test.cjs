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
   {id:0,name:'Zero Scorer',club:'North FC'},
   {id:'p2',name:'Assist Maker',club:'North FC'},
   {id:'p3',name:'Rival Scorer',club:'South FC'}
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
 assert.equal(assist.playerId,'p2');
 assert.equal(assist.evidence.leaderValue,8);
 assert.equal(assist.evidence.leaders[0].playerName,'Assist Maker');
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

test('Newsroom converts World Intelligence insights into evidence-grounded drafts',()=>{
 const snapshot={
  players:[{id:0,name:'Rising Player',club:'North FC',position:'CM'}],
  clubs:[{name:'North FC'},{name:'South FC'}],
  season:{
   matchHistory:[
    {id:'pulse-1',competition:'League One',home:'North FC',away:'South FC',scoreHome:2,scoreAway:0},
    {id:'pulse-2',competition:'League One',home:'North FC',away:'East FC',scoreHome:1,scoreAway:0},
    {id:'pulse-3',competition:'League One',home:'West FC',away:'North FC',scoreHome:0,scoreAway:3}
   ],
   standings:{'League One':[
    {rank:1,club:'North FC',played:3,win:3,draw:0,loss:0,gf:6,ga:0,form:['W','W','W']},
    {rank:2,club:'South FC',played:3,win:2,draw:0,loss:1,gf:4,ga:2,form:['W','L','W']}
   ]},
   playerSeasonStats:{0:{ratings:[6,6,6,6,6,7,7,8,8,9]}}
  }
 };
 const report=WorldIntelligence.analyze(snapshot);
 const leagueInsight=report.insights.find(item=>item.type==='league_pulse');
 assert.ok(leagueInsight,JSON.stringify(report.insights));
 assert.equal(Newsroom.validEvent(leagueInsight),true,JSON.stringify(leagueInsight));
 const leagueDraft=Newsroom.generate([leagueInsight]);
 assert.equal(leagueDraft.length,1,JSON.stringify(leagueInsight));
 const drafts=Newsroom.generate(report.insights);
 assert.ok(drafts.some(d=>d.type==='league_pulse'&&d.headline.includes('League One')),JSON.stringify(drafts));
 assert.ok(drafts.some(d=>d.type==='winning_streak'&&d.body.includes('3 trận liên tiếp')));
 assert.ok(drafts.some(d=>d.type==='player_rising'&&d.body.includes('7.8')));
 assert.ok(drafts.every(d=>d.status==='DRAFT'));
 assert.ok(drafts.every(d=>d.sourceEventId.startsWith('world:')));
 assert.ok(drafts.every(d=>d.matchId===null));
 const db=memoryStorage(),storage=NewsStorage.create(db);
 const saved=storage.syncGenerated(drafts);
 assert.equal(saved.ok,true);
 assert.equal(saved.drafts.length,drafts.length);
 assert.ok(saved.drafts.every(d=>d.status==='DRAFT'));
});

test('Newsroom rejects World Intelligence records without a recognized evidence source',()=>{
 const valid={
  id:'world:fake:1',type:'form_drop',title:'Form drops',
  summary:'A team lost points.',evidence:{source:'external-model'}
 };
 assert.equal(Newsroom.validEvent(valid),false);
 assert.deepEqual(Newsroom.generate([valid]),[]);
});

test('World Intelligence Newsroom drafts refresh when evidence-backed summaries change and preserve edits',()=>{
 const first={id:'world:form:test',type:'form_drop',title:'North form drops',
  summary:'North lost five points.',competition:'League One',
  evidence:{source:'season.matchHistory'}};
 const updated={...first,title:'North form falls further',summary:'North lost eight points.'};
 const db=memoryStorage(),storage=NewsStorage.create(db);
 const generated=Newsroom.generate([first]);
 assert.equal(generated.length,1,JSON.stringify(first));
 const firstDraft=generated[0];
 const initial=storage.syncGenerated(generated);
 assert.equal(initial.ok,true,JSON.stringify(initial));
 assert.equal(initial.drafts.length,1,JSON.stringify(initial));
 const edit=storage.save(firstDraft.id,'Editor headline','Editor body');
 assert.equal(edit.ok,true,JSON.stringify(edit));
 const refreshed=storage.syncGenerated(Newsroom.generate([updated]));
 assert.equal(refreshed.ok,true);
 assert.equal(refreshed.drafts[0].headline,'Editor headline');
 assert.equal(refreshed.drafts[0].body,'Editor body');
 assert.equal(refreshed.drafts[0].status,'EDITED');
});


test('Newsroom converts player goal and assist leaders into factual season-analysis drafts',()=>{
 const snapshot={
  players:[
   {id:0,name:'Zero Scorer',club:'North FC'},
   {id:'maker',name:'Assist Maker',club:'North FC'},
   {id:'rival',name:'Rival Scorer',club:'South FC'}
  ],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:'South FC',domesticLeague:'League One'}
  ],
  season:{
   standings:{'League One':[
    {rank:1,club:'North FC',played:3,win:3,draw:0,loss:0,gf:7,ga:1},
    {rank:2,club:'South FC',played:3,win:2,draw:0,loss:1,gf:4,ga:3}
   ]},
   playerSeasonStats:{
    0:{matches:3,goals:7,assists:1},
    maker:{matches:3,goals:1,assists:8},
    rival:{matches:3,goals:5,assists:0}
   }
  }
 };
 const report=WorldIntelligence.analyze(snapshot);
 const scorer=report.insights.find(item=>item.type==='player_top_scorer');
 const assist=report.insights.find(item=>item.type==='player_top_assist');
 const contributions=report.insights.find(item=>item.type==='player_top_contributions');
 assert.ok(scorer);
 assert.ok(assist);
 assert.ok(contributions);
 assert.equal(Newsroom.validEvent(scorer),true);
 assert.equal(Newsroom.validEvent(assist),true);
 assert.equal(Newsroom.validEvent(contributions),true);
 const drafts=Newsroom.generate([scorer,assist,contributions]);
 assert.equal(drafts.length,3);
 assert.ok(drafts.every(draft=>draft.status==='DRAFT'&&draft.matchId===null));
 assert.ok(drafts.every(draft=>draft.competition==='League One'));
 assert.ok(drafts.some(draft=>draft.headline.includes('vua phá lưới')));
 assert.ok(drafts.some(draft=>draft.headline.includes('kiến tạo')));
 assert.ok(drafts.every(draft=>draft.body.includes('hồ sơ cầu thủ có thống kê hợp lệ')));
 assert.equal(Newsroom.validEvent({...scorer,evidence:{...scorer.evidence,source:'external-model'}}),false);
});

test('Newsroom rejects player leaderboard stories with incomplete or inconsistent leader evidence',()=>{
 const source={
  players:[{id:0,name:'Zero Scorer',club:'North FC'}],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   standings:{'League One':[{rank:1,club:'North FC',played:2,points:6}]},
   playerSeasonStats:{0:{matches:2,goals:4,assists:2}}
  }
 };
 const insight=WorldIntelligence.analyze(source).insights.find(item=>item.type==='player_top_contributions');
 assert.ok(insight);
 assert.equal(Newsroom.validEvent(insight),true);
 const invalid=[
  {...insight,evidence:{...insight.evidence,leaders:[{...insight.evidence.leaders[0],playerName:' ' }]}},
  {...insight,evidence:{...insight.evidence,leaders:[{...insight.evidence.leaders[0],value:insight.evidence.leaderValue+1}]}},
  {...insight,evidence:{...insight.evidence,leaders:[insight.evidence.leaders[0],{...insight.evidence.leaders[0]}]}},
  {...insight,evidence:{...insight.evidence,trackedPlayers:0}},
  {...insight,competition:''}
 ];
 for(const event of invalid){
  assert.equal(Newsroom.validEvent(event),false,JSON.stringify(event));
  assert.deepEqual(Newsroom.generate([event]),[]);
 }
});



test('Newsroom drafts factual brace and multi-assist stories from saved league and knockout match events',()=>{
 const snapshot={season:{
  matchHistory:[{
   id:'player-milestone-league',competition:'League One',round:'Vòng 12',
   home:'North FC',away:'South FC',scoreHome:2,scoreAway:0,
   events:[
    {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward',assistId:55,assist:'Creative Midfielder'},
    {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward',assistId:55,assist:'Creative Midfielder'}
   ]
  }],
  brackets:{
   'Champions League':{
    qf:[{legs:[{
     id:'player-milestone-knockout',round:'Tứ kết · Lượt đi',home:'North FC',away:'East FC',scoreHome:2,scoreAway:1,
     events:[
      {type:'goal',team:'home',scorerId:'p3',scorer:'Cup Striker',assistId:77,assist:'Cup Creator'},
      {type:'goal',team:'home',scorerId:'p4',scorer:'Second Striker',assistId:77,assist:'Cup Creator'}
     ]
    }]}],
    sf:[],final:null
   }
  }
 }};
 const before=JSON.stringify(snapshot);
 const events=WorldEvents.detect(snapshot);
 const leagueBrace=events.find(event=>event.type==='brace'&&event.matchId==='player-milestone-league');
 const leagueAssists=events.find(event=>event.type==='multi_assist'&&event.matchId==='player-milestone-league');
 const cupAssists=events.find(event=>event.type==='multi_assist'&&event.matchId==='player-milestone-knockout');
 assert.ok(leagueBrace);
 assert.ok(leagueAssists);
 assert.ok(cupAssists);
 assert.equal(leagueBrace.playerId,0);
 assert.equal(leagueAssists.playerId,55);
 assert.equal(cupAssists.playerId,77);
 assert.equal(leagueBrace.competition,'League One');
 assert.equal(cupAssists.competition,'Champions League');
 assert.equal(events.some(event=>event.type==='hat_trick'&&event.matchId==='player-milestone-league'),false);

 const drafts=Newsroom.generate(events);
 const braceDraft=drafts.find(draft=>draft.sourceEventId===leagueBrace.id);
 const assistDraft=drafts.find(draft=>draft.sourceEventId===leagueAssists.id);
 const cupDraft=drafts.find(draft=>draft.sourceEventId===cupAssists.id);
 assert.ok(braceDraft&&braceDraft.status==='DRAFT');
 assert.match(braceDraft.headline,/Star Forward.*cú đúp/);
 assert.ok(assistDraft&&assistDraft.status==='DRAFT');
 assert.match(assistDraft.headline,/Creative Midfielder.*kiến tạo/);
 assert.ok(cupDraft&&cupDraft.status==='DRAFT');
 assert.equal(cupDraft.competition,'Champions League');
 assert.equal(cupDraft.round,'Tứ kết · Lượt đi');
 assert.equal(JSON.stringify(snapshot),before);
});

test('AI World Events ignores invalid or unlinked assist records when making multi-assist stories',()=>{
 const events=WorldEvents.detect({season:{matchHistory:[{
  id:'invalid-assist-match',competition:'League One',home:'North FC',away:'South FC',scoreHome:2,scoreAway:0,
  events:[
   {type:'goal',team:'North FC',scorerId:'p1',scorer:'Scorer',assist:'Unlinked Name'},
   {type:'goal',team:'North FC',scorerId:'p2',scorer:'Second Scorer',assistId:null,assist:'Unlinked Name'}
  ]
 }] }});
 assert.equal(events.some(event=>event.type==='multi_assist'),false);
});



test('Newsroom converts knockout leaderboards, rating leaders, trait spotlights and elite performances into drafts',()=>{
 const insight=(type,evidence,summary='Dữ liệu knock-out đã lưu được tổng hợp.')=>({
  id:'world:'+type+':champions-league',
  type,priority:'normal',title:'Báo cáo '+type+' tại Champions League',
  summary,competition:'Champions League',playerId:0,playerName:'Cup Star',
  evidence:{competition:'Champions League',...evidence}
 });
 const rankedLeader={
  playerId:0,playerName:'Cup Star',club:'North FC',value:4,
  matches:3,goals:3,assists:1,averageRating:8.4,ratingSampleSize:3,
  rounds:['Tứ kết · Lượt đi','Bán kết','Chung kết']
 };
 const validEvents=[
  insight('knockout_top_scorer',{
   statistic:'goals',leaderValue:3,matchesAnalyzed:5,trackedPlayers:12,
   source:'season.brackets.matchDetails',
   leaders:[{...rankedLeader,value:3}]
  }),
  insight('knockout_top_assist',{
   statistic:'assists',leaderValue:2,matchesAnalyzed:5,trackedPlayers:12,
   source:'season.brackets.matchDetails',
   leaders:[{...rankedLeader,assists:2,value:2}]
  }),
  insight('knockout_player_impact',{
   statistic:'goalContributions',leaderValue:4,matchesAnalyzed:5,trackedPlayers:12,
   source:'season.brackets.matchDetails',
   leaders:[rankedLeader]
  }),
  insight('knockout_top_rated',{
   averageRating:8.4,matchesAnalyzed:5,
   source:'season.brackets.matchDetails.ratings',
   leaders:[{...rankedLeader,ratingSampleSize:3}]
  }),
  insight('knockout_trait_spotlight',{
   minimumRecordedTraitEvents:2,matchesAnalyzed:5,
   source:'season.brackets.matchDetails.traits',
   leaders:[{
    playerId:0,playerName:'Cup Star',club:'North FC',traitHighlights:2,traitGoals:1,
    traitEventCounts:{'Ảo thuật gia':2},traitGoalCounts:{'Ảo thuật gia':1},
    matches:3,rounds:['Bán kết','Chung kết']
   }]
  }),
  insight('knockout_elite_performance',{
   minimumAppearances:2,source:'season.brackets.matchDetails',
   leaders:[{
    playerId:0,playerName:'Cup Star',club:'North FC',ovr:90,status:'Siêu sao',trait:'Ảo thuật gia',
    goals:3,assists:1,goalContributions:4,averageRating:8.4,ratingSampleSize:3,
    traitHighlights:2,traitGoals:1,matches:3,rounds:['Bán kết','Chung kết']
   }]
  })
 ];
 assert.ok(validEvents.every(event=>Newsroom.validEvent(event)));
 const drafts=Newsroom.generate(validEvents);
 assert.equal(drafts.length,validEvents.length);
 assert.ok(drafts.every(draft=>draft.status==='DRAFT'));
 assert.ok(drafts.every(draft=>draft.competition==='Champions League'));
 assert.ok(drafts.every(draft=>draft.body===validEvents.find(event=>event.id===draft.sourceEventId).summary));
 assert.equal(new Set(drafts.map(draft=>draft.sourceEventId)).size,validEvents.length);
});

test('Newsroom rejects malformed knockout player evidence and does not draft ungrounded cup stories',()=>{
 const base={
  id:'world:knockout_top_scorer:bad',type:'knockout_top_scorer',priority:'high',
  title:'Vua phá lưới Champions League',summary:'Cup Player ghi ba bàn.',
  competition:'Champions League',
  evidence:{
   competition:'Champions League',statistic:'goals',leaderValue:3,
   matchesAnalyzed:4,trackedPlayers:10,source:'season.brackets.matchDetails',
   leaders:[{playerId:'cup-1',playerName:'Cup Player',club:'North FC',value:3,matches:2}]
  }
 };
 const invalid=[
  {...base,evidence:{...base.evidence,source:'external-model'}},
  {...base,evidence:{...base.evidence,leaderValue:-1}},
  {...base,evidence:{...base.evidence,leaders:[{...base.evidence.leaders[0],playerId:null}]}},
  {...base,evidence:{...base.evidence,leaders:[{...base.evidence.leaders[0],value:4}]}},
  {...base,evidence:{...base.evidence,leaders:[base.evidence.leaders[0],{...base.evidence.leaders[0]}]}},
  {...base,evidence:{...base.evidence,matchesAnalyzed:0}},
  {...base,competition:'La Liga'}
 ];
 for(const event of invalid){
  assert.equal(Newsroom.validEvent(event),false);
  assert.deepEqual(Newsroom.generate([event]),[]);
 }
 const badRating={
  ...base,id:'bad-rating',type:'knockout_top_rated',
  evidence:{
   competition:'Champions League',averageRating:12,matchesAnalyzed:2,
   source:'season.brackets.matchDetails.ratings',
   leaders:[{playerId:'cup-1',playerName:'Cup Player',club:'North FC',matches:2,ratingSampleSize:2}]
  }
 };
 assert.equal(Newsroom.validEvent(badRating),false);
 const badTrait={
  ...base,id:'bad-trait',type:'knockout_trait_spotlight',
  evidence:{
   competition:'Champions League',minimumRecordedTraitEvents:2,matchesAnalyzed:2,
   source:'season.brackets.matchDetails.traits',
   leaders:[{playerId:'cup-1',playerName:'Cup Player',club:'North FC',traitHighlights:1,traitGoals:0,matches:2,rounds:['Bán kết']}]
  }
 };
 assert.equal(Newsroom.validEvent(badTrait),false);
 const badElite={
  ...base,id:'bad-elite',type:'knockout_elite_performance',
  evidence:{
   competition:'Champions League',minimumAppearances:2,
   source:'season.brackets.matchDetails',
   leaders:[{playerId:'cup-1',playerName:'Cup Player',club:'North FC',ovr:90,status:'Siêu sao',
    goals:0,assists:0,matches:1,averageRating:8.0,rounds:['Chung kết']}]
  }
 };
 assert.equal(Newsroom.validEvent(badElite),false);
});
