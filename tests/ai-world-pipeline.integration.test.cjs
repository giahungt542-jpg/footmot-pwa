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
          { type: 'goal', team: 'North FC', minute: 60, scorerId: 0, scorer: 'A. Player', traitName: 'Sát thủ vòng cấm', traitDesc: 'A. Player tạo khác biệt bằng pha kết thúc sở trường.' },
          { type: 'goal', team: 'North FC', minute: 70, scorerId: 0, scorer: 'A. Player' },
          { type: 'goal', team: 'North FC', minute: 80, scorerId: 0, scorer: 'A. Player' },
          { type: 'trait', team: 'North FC', minute: 60, playerId: 0, player: 'A. Player', traitName: 'Sát thủ vòng cấm', traitDesc: 'A. Player tạo khác biệt bằng pha kết thúc sở trường.' },
          { type: 'trait', team: 'North FC', minute: 72, playerId: 0, player: 'A. Player', traitName: 'Sát thủ vòng cấm', traitDesc: 'A. Player tạo khác biệt bằng pha kết thúc sở trường.' }
        ]
      }]
    }
  };

  const events = WorldEvents.detect(snapshot);
  assert.deepEqual(
    events.map(event => event.type).sort(),
    ['hat_trick', 'high_scoring', 'match_result', 'red_card', 'trait_spotlight']
  );
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.ok(events.every(event => event.matchId === 'integration-match-01'));
  const numericHatTrick = events.find(event => event.type === 'hat_trick');
  assert.equal(numericHatTrick.playerId, 0);
  const traitSpotlight = events.find(event => event.type === 'trait_spotlight');
  assert.equal(traitSpotlight.playerId, 0);
  assert.equal(traitSpotlight.evidence.source, 'match.events');
  assert.equal(traitSpotlight.actionCount, 2, 'identical descriptions must still count as two saved actions');
  assert.equal(traitSpotlight.evidence.actionCount, 2);
  assert.deepEqual([...traitSpotlight.evidence.eventTypes].sort(), ['goal', 'trait'],
    'a goal and its same-minute trait highlight are one action while the later repeated highlight is another');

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
    events.filter(event => ['red_card', 'hat_trick', 'trait_spotlight'].includes(event.type))
      .map(event => event.id).sort()
  );
  assert.equal(tasks.sync(events).tasks.length, taskResult.tasks.length);
});



test('AI World does not publish individual milestones for generated match fillers', () => {
  const snapshot = {
    season: {
      matchHistory: [{
        id: 'generated-filler-milestones',
        home: 'North FC', away: 'South FC',
        competition: 'League One', round: 'Vòng 9',
        scoreHome: 6, scoreAway: 0,
        events: [
          { type: 'goal', team: 'North FC', scorerId: 'gen-North FC-0', scorer: 'North FC #1' },
          { type: 'goal', team: 'North FC', scorerId: 'gen-North FC-0', scorer: 'North FC #1' },
          { type: 'goal', team: 'North FC', scorerId: 'gen-North FC-0', scorer: 'North FC #1' },
          { type: 'trait', team: 'North FC', playerId: 'gen-North FC-0', player: 'North FC #1', traitName: 'Sát thủ vòng cấm', traitDesc: 'Cầu thủ tạm tạo dấu ấn.' },
          { type: 'goal', team: 'North FC', scorerId: 'real-player', scorer: 'Real Player' },
          { type: 'goal', team: 'North FC', scorerId: 'real-player', scorer: 'Real Player' },
          { type: 'goal', team: 'North FC', scorerId: 'real-player', scorer: 'Real Player' }
        ]
      }]
    }
  };

  const events = WorldEvents.detect(snapshot);
  const milestones = events.filter(event => ['hat_trick', 'trait_spotlight'].includes(event.type));
  assert.equal(milestones.length, 1);
  assert.equal(milestones[0].type, 'hat_trick');
  assert.equal(milestones[0].playerId, 'real-player');
  assert.equal(milestones.some(event => String(event.playerId).startsWith('gen-')), false);
  assert.ok(events.some(event => event.type === 'match_result'));
});

test('AI World includes saved knockout legs, trait spotlights and leg-specific provenance', () => {
  const firstLeg = {
    id: 'ko-first-leg-001', home: 'North FC', away: 'South FC',
    scoreHome: 3, scoreAway: 0,
    events: [
      { type: 'red', team: 'South FC' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' },
      { type: 'goal', team: 'North FC', scorerId: 'cup-player', scorer: 'Cup Player' },
      { type: 'trait', team: 'North FC', playerId: 'cup-player', player: 'Cup Player', traitName: 'Bậc thầy không chiến', traitDesc: 'Cup Player chiếm ưu thế trong pha không chiến.' }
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
  assert.equal(events.length, 6);
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.ok(events.every(event => event.competition === 'Champions League'));
  assert.equal(events.filter(event => event.matchId === firstLeg.id).length, 4);
  assert.equal(events.filter(event => event.matchId === secondLeg.id).length, 2);
  assert.ok(events.filter(event => event.matchId === firstLeg.id).every(event => event.round === 'Tứ kết · Lượt đi'));
  assert.ok(events.filter(event => event.matchId === secondLeg.id).every(event => event.round === 'Tứ kết · Lượt về'));
  assert.ok(events.some(event => event.type === 'hat_trick' && event.matchId === firstLeg.id));
  assert.ok(events.some(event => event.type === 'red_card' && event.matchId === firstLeg.id));
  assert.ok(events.some(event => event.type === 'trait_spotlight' && event.matchId === firstLeg.id && event.round === 'Tứ kết · Lượt đi'));

  const drafts = Newsroom.generate(events);
  assert.equal(drafts.length, events.length);
  assert.ok(drafts.every(draft => draft.matchId && draft.competition === 'Champions League'));
  assert.ok(drafts.every(draft => draft.round === 'Tứ kết · Lượt đi' || draft.round === 'Tứ kết · Lượt về'));
  assert.ok(drafts.some(draft => draft.matchId === firstLeg.id && draft.type === 'hat_trick'));

  const tasks = createTaskHarness();
  const result = tasks.sync(events);
  assert.equal(result.ok, true);
  assert.equal(result.tasks.length, 3);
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


test('Operations Center shows readable match context without exposing internal match IDs', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-operations-ui.js'), 'utf8');
  assert.match(ui, /const eventContext=e=>\[e\.competition,e\.round\]/);
  assert.match(ui, /const taskContext=\[t\.competition,t\.round\]/);
  assert.ok(ui.includes("n.matchId?'Trận đã lưu':'Phân tích mùa giải'"));
  assert.match(ui, /esc\(n\.competition\)/);
  assert.match(ui, /esc\(n\.round\)/);
  assert.ok(!ui.includes("Trận: '+esc(e.matchId)"));
  assert.ok(!ui.includes("Trận: '+esc(t.matchId"));
  assert.ok(!ui.includes("Trận: '+esc(n.matchId"));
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


test('Newsroom turns validated knockout leaders, elite output and trait spotlights into draft-only stories',()=>{
 const common={
  playerId:0,playerName:'Knockout Star',club:'North FC',value:3,matches:2,
  goals:2,assists:1,averageRating:8.7,ratingSampleSize:2,rounds:['Tứ kết · Lượt đi','Tứ kết · Lượt về']
 };
 const leaderInsight=(type,statistic)=>({
  id:'world:'+type,type,priority:'high',title:'Knockout Star dẫn đầu '+statistic,
  summary:'Knockout Star dẫn đầu với ba đóng góp trong các trận knock-out.',competition:'Champions League',
  evidence:{source:'season.brackets.matchDetails',statistic,leaderValue:3,trackedPlayers:5,matchesAnalyzed:4,
   leaders:[{...common,value:3}]}
 });
 const insights=[
  leaderInsight('knockout_top_scorer','goals'),
  leaderInsight('knockout_top_assist','assists'),
  leaderInsight('knockout_player_impact','goalContributions'),
  {
   id:'world:knockout-rating:1',type:'knockout_top_rated',priority:'normal',
   title:'Knockout Star có rating nổi bật',summary:'Rating trung bình 8.7 qua hai trận knock-out.',competition:'Champions League',
   evidence:{source:'season.brackets.matchDetails.ratings',averageRating:8.7,matchesAnalyzed:4,
    leaders:[{playerId:0,playerName:'Knockout Star',club:'North FC',averageRating:8.7,ratingSampleSize:2,matches:2,goals:2,assists:1,rounds:common.rounds}]}
  },
  {
   id:'world:knockout-elite:1',type:'knockout_elite_performance',priority:'normal',
   title:'Hồ sơ cầu thủ nổi bật ở Champions League',summary:'Knockout Star đóng góp bàn thắng qua hai trận.',competition:'Champions League',
   evidence:{source:'season.brackets.matchDetails',minimumAppearances:2,
    leaders:[{playerId:0,playerName:'Knockout Star',club:'North FC',ovr:90,status:'Siêu sao',trait:'Sát thủ vòng cấm',
     goals:2,assists:1,goalContributions:3,averageRating:8.7,ratingSampleSize:2,traitHighlights:1,traitGoals:2,matches:2,rounds:common.rounds}]}
  },
  {
   id:'world:knockout-trait:1',type:'knockout_trait_spotlight',priority:'normal',
   title:'Những dấu ấn trait được ghi nhận tại Champions League',summary:'Knockout Star có ba tình huống trait được lưu.',competition:'Champions League',
   evidence:{source:'season.brackets.matchDetails',minimumRecordedTraitEvents:2,matchesAnalyzed:4,
    leaders:[{playerId:0,playerName:'Knockout Star',club:'North FC',currentOvr:90,currentStatus:'Siêu sao',currentTrait:'Sát thủ vòng cấm',
     traitHighlights:1,traitGoals:2,traitEventCounts:{'Sát thủ vòng cấm':1},traitGoalCounts:{'Sát thủ vòng cấm':2},
     traitEventSamples:[
      {matchId:'qf-leg-1',round:'Tứ kết · Lượt đi',eventType:'trait',traitName:'Sát thủ vòng cấm',description:'Dứt điểm sở trường'},
      {matchId:'qf-leg-1',round:'Tứ kết · Lượt đi',eventType:'goal',traitName:'Sát thủ vòng cấm',description:'Ghi bàn'}
     ],matches:2,rounds:common.rounds}]}
  }
 ];
 assert.ok(insights.every(event=>Newsroom.validEvent(event)),insights.filter(event=>!Newsroom.validEvent(event)).map(event=>event.type).join(','));
 const drafts=Newsroom.generate(insights);
 assert.equal(drafts.length,insights.length);
 assert.ok(drafts.every(draft=>draft.status==='DRAFT'&&draft.matchId===null));
 assert.ok(drafts.every(draft=>draft.competition==='Champions League'));
 assert.ok(drafts.every(draft=>draft.headline&&draft.body));
 const storage=NewsStorage.create(memoryStorage());
 const stored=storage.syncGenerated(drafts);
 assert.equal(stored.ok,true);
 assert.equal(stored.drafts.length,6);
 assert.ok(stored.drafts.every(draft=>draft.status==='DRAFT'));
});

test('Newsroom rejects knockout stories with fabricated, duplicate or weak evidence',()=>{
 const valid={
  id:'world:knockout-trait:valid',type:'knockout_trait_spotlight',priority:'normal',
  title:'Trait spotlight',summary:'Two trait events recorded.',competition:'Champions League',
  evidence:{source:'season.brackets.matchDetails',minimumRecordedTraitEvents:2,matchesAnalyzed:2,
   leaders:[{playerId:'p1',playerName:'Trait Player',club:'North FC',traitHighlights:2,traitGoals:0,
    traitEventCounts:{'Nhạc trưởng':2},traitGoalCounts:{},matches:2,rounds:['Tứ kết'],
    traitEventSamples:[{matchId:'qf-1',round:'Tứ kết',eventType:'trait',traitName:'Nhạc trưởng',description:'Chọc khe'}]}]}
 };
 assert.equal(Newsroom.validEvent(valid),true);
 const invalid=[
  {...valid,evidence:{...valid.evidence,source:'external-model'}},
  {...valid,evidence:{...valid.evidence,leaders:[valid.evidence.leaders[0],valid.evidence.leaders[0]]}},
  {...valid,evidence:{...valid.evidence,leaders:[{...valid.evidence.leaders[0],traitHighlights:1,traitGoals:0}]}},
  {...valid,evidence:{...valid.evidence,leaders:[{...valid.evidence.leaders[0],traitEventSamples:[{matchId:'qf-1',round:'',eventType:'unknown',traitName:null}]}]}}
 ];
 for(const event of invalid){
  assert.equal(Newsroom.validEvent(event),false);
  assert.deepEqual(Newsroom.generate([event]),[]);
 }
});


test('Newsroom rejects generated placeholder IDs in knockout leaderboard evidence',()=>{
 const insight={
  id:'world:knockout-top-scorer:generated-id',
  type:'knockout_top_scorer',
  priority:'normal',
  title:'Bàn thắng ở knock-out',
  summary:'Cầu thủ có bàn thắng được ghi nhận.',
  competition:'Champions League',
  evidence:{
   source:'season.brackets.matchDetails',
   statistic:'goals',
   leaderValue:2,
   trackedPlayers:3,
   matchesAnalyzed:2,
   leaders:[{
    playerId:'real-player',
    playerName:'Real Player',
    club:'North FC',
    value:2,
    matches:2
   }]
  }
 };
 assert.equal(Newsroom.validEvent(insight),true);
 const generated={
  ...insight,
  evidence:{
   ...insight.evidence,
   leaders:[{...insight.evidence.leaders[0],playerId:'gen-emergency-1'}]
  }
 };
 assert.equal(Newsroom.validEvent(generated),false);
 assert.deepEqual(Newsroom.generate([generated]),[]);
});

test('Newsroom generates a factual draft from a validated team-form storyline', () => {
  const story = {
    id: 'trend:winning_streak:abc123',
    type: 'team_trend',
    trendType: 'winning_streak',
    priority: 'normal',
    title: 'North FC thắng 3 trận liên tiếp',
    summary: 'North FC đang có chuỗi 3 chiến thắng liên tiếp tại League One.',
    team: 'North FC',
    competition: 'League One',
    round: 'Vòng 12',
    matchId: 'league-match-12',
    runLength: 3,
    sampleMatchIds: ['league-match-10', 'league-match-11', 'league-match-12'],
    evidence: {
      source: 'season.matchHistory',
      runLength: 3,
      goalsFor: 7,
      goalsAgainst: 1
    }
  };
  const [draft] = Newsroom.generate([story]);
  assert.ok(draft);
  assert.equal(draft.sourceEventId, story.id);
  assert.equal(draft.type, 'team_trend');
  assert.equal(draft.matchId, story.matchId);
  assert.equal(draft.headline, story.title);
  assert.match(draft.body, /không phải dự đoán kết quả tương lai/);
});

test('Newsroom refuses incomplete or fabricated team-form storylines', () => {
  const validBase = {
    id: 'trend:unbeaten_run:abc123',
    type: 'team_trend',
    trendType: 'unbeaten_run',
    priority: 'normal',
    title: 'North FC bất bại 4 trận',
    summary: 'North FC bất bại trong 4 trận League One.',
    team: 'North FC',
    competition: 'League One',
    matchId: 'match-4',
    runLength: 4,
    sampleMatchIds: ['match-1', 'match-2', 'match-3', 'match-4'],
    evidence: { source: 'season.matchHistory', runLength: 4, goalsFor: 6, goalsAgainst: 2 }
  };
  const malformed = [
    { ...validBase, runLength: 2 },
    { ...validBase, sampleMatchIds: ['match-1', 'match-2', 'match-3'] },
    { ...validBase, matchId: 'not-in-evidence', sampleMatchIds: ['match-1', 'match-2', 'match-3', 'match-4'] },
    { ...validBase, evidence: { ...validBase.evidence, source: 'generated-text' } },
    { ...validBase, evidence: { ...validBase.evidence, goalsFor: -1 } }
  ];
  assert.deepEqual(Newsroom.generate(malformed), []);
});



test('World Intelligence reports club-to-standings coverage gaps without treating unlisted clubs as invalid',()=>{
 const snapshot={
  players:[],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:'South FC',domesticLeague:'League One'},
   {name:'Wrong League FC',domesticLeague:'League Two'}
  ],
  season:{
   standings:{
    'League One':[
     {club:'North FC',played:1,win:1,draw:0,loss:0,gf:1,ga:0},
     {club:'Unregistered FC',played:1,win:0,draw:0,loss:1,gf:0,ga:1},
     {club:'Wrong League FC',played:1,win:0,draw:1,loss:0,gf:0,ga:0}
    ],
    'League Two':[
     {club:'Wrong League FC',played:1,win:0,draw:1,loss:0,gf:0,ga:0},
     {club:'Wrong League FC',played:1,win:0,draw:1,loss:0,gf:0,ga:0}
    ]
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const insight=result.insights.find(item=>item.type==='club_competition_coverage');
 assert.ok(insight);
 assert.equal(insight.priority,'high');
 assert.deepEqual(
  insight.evidence.clubsNotListedInStandings.map(row=>row.club),
  ['South FC']
 );
 assert.deepEqual(
  insight.evidence.standingsRowsWithoutClubRecord.map(row=>row.club),
  ['Unregistered FC']
 );
 assert.deepEqual(
  insight.evidence.standingsLeagueMismatches.map(row=>row.club),
  ['Wrong League FC']
 );
 assert.deepEqual(
  insight.evidence.duplicateStandingsRows.map(row=>row.club),
  ['Wrong League FC']
 );
 assert.equal(result.summary.clubsNotListedInStandings,1);
 assert.equal(result.summary.standingsRowsWithoutClubRecord,1);
 assert.equal(result.summary.standingsLeagueMismatches,1);
 assert.equal(result.summary.duplicateStandingsRows,1);
 assert.equal(JSON.stringify(snapshot),before,'World Intelligence must remain read-only');
});

test('World Intelligence recognizes Manager Career synthetic league fillers separately from missing club records',()=>{
 const snapshot={
  players:[],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   managerCareer:{active:{clubName:'North FC',leagueName:'League One'}},
   standings:{
    'League One':[
     {club:'North FC',played:0},
     {club:'League One · Đội 1',played:0}
    ]
   }
  }
 };
 const result=WorldIntelligence.analyze(snapshot);
 const insight=result.insights.find(item=>item.type==='club_competition_coverage');
 assert.equal(insight,undefined,'a recognized Manager Career filler must not create a missing-club warning');
 assert.equal(result.summary.syntheticLeagueFillerRows,1);
 assert.equal(result.summary.standingsRowsWithoutClubRecord,0);
});


test('World Intelligence gives actionable roster-gap evidence for a club present only in a knockout bracket',()=>{
 const snapshot={
  players:[
   ...Array.from({length:11},(_,index)=>({
    id:'north-'+index,name:'North Player '+index,club:'North FC',position:index===0?'GK':'CM'
   }))
  ],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   standings:{'League One':[{club:'North FC',played:0}]},
   matchHistory:[],
   brackets:{
    'Global Club WC':{
     qf:[{teamA:'North FC',teamB:'Marcini Vezodo',legs:[],detail:null}],
     sf:[],final:null
    }
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const insight=result.insights.find(item=>item.type==='squad_roster_gaps');
 assert.ok(insight);
 assert.equal(insight.priority,'high');
 const missing=insight.evidence.clubs.find(row=>row.club==='Marcini Vezodo');
 assert.ok(missing);
 assert.equal(missing.playerProfiles,0);
 assert.equal(missing.missingSlots,11);
 assert.deepEqual(missing.competitions,['Global Club WC']);
 assert.equal(JSON.stringify(snapshot),before,'roster-gap analysis must remain read-only');
});

test('Operations Center renders the individual clubs behind roster and competition coverage warnings',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/function intelligenceEvidenceDetails\(e\)/);
 assert.match(ui,/evidence\.clubs/);
 assert.match(ui,/evidence\.clubsNotListedInStandings/);
 assert.match(ui,/row\.playerProfiles/);
 assert.match(ui,/row\.missingSlots/);
 assert.match(ui,/intelligenceEvidenceDetails\(e\)/);
});
