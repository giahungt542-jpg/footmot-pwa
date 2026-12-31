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
 assert.ok(scorer);
 assert.ok(assist);
 assert.equal(Newsroom.validEvent(scorer),true);
 assert.equal(Newsroom.validEvent(assist),true);
 const drafts=Newsroom.generate([scorer,assist]);
 assert.equal(drafts.length,2);
 assert.ok(drafts.every(draft=>draft.status==='DRAFT'&&draft.matchId===null));
 assert.ok(drafts.every(draft=>draft.competition==='League One'));
 assert.ok(drafts.some(draft=>draft.headline.includes('vua phá lưới')));
 assert.ok(drafts.some(draft=>draft.headline.includes('kiến tạo')));
 assert.ok(drafts.every(draft=>draft.body.includes('hồ sơ cầu thủ có thống kê hợp lệ')));
 assert.equal(Newsroom.validEvent({...scorer,evidence:{...scorer.evidence,source:'external-model'}}),false);
});