'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Audit = require('../ai/ai-operations-core.js');
const Analytics = require('../ai/ai-analytics-engine.js');
const ScoutTactics = require('../ai/ai-scout-tactical-analyst.js');
const MatchIntegrity = require('../ai/ai-match-integrity.js');
const WorldEvents = require('../ai/ai-world-events.js');
const Newsroom = require('../ai/ai-world-news.js');

test('data audit reports malformed identity and numeric fields without throwing', () => {
  const report = Audit.audit({
    players: [
      null,
      { id: ' ', name: '', ovr: null, matches: '', goals: -1, assists: 0 }
    ],
    clubs: [null, { name: 7 }, { name: 'North FC' }, { name: ' north fc ' }],
    season: { matchHistory: [null, { id: 'same' }, { id: 'same' }] }
  });

  const codes = new Set(report.issues.map(issue => issue.code));
  assert.ok(codes.has('PLAYER_IDENTITY_MISSING'));
  assert.ok(codes.has('PLAYER_OVR_INVALID'));
  assert.ok(codes.has('PLAYER_STATS_INVALID'));
  assert.ok(codes.has('CLUB_IDENTITY_MISSING'));
  assert.ok(codes.has('DUPLICATE_CLUB_NAME'));
  assert.ok(codes.has('DUPLICATE_MATCH_ID'));
});

test('analytics preserves missing values instead of treating them as zero', () => {
  const engine = Analytics.create({
    players: [
      { id: 'unknown', name: 'Unknown Player', club: 'North FC', age: null, ovr: null },
      { id: 'known', name: 'Known Player', club: 'North FC', age: 21, ovr: 80 }
    ],
    clubs: [{ name: 'North FC', domesticLeague: 'League One' }],
    season: {
      playerSeasonStats: {
        unknown: { matches: null, goals: null, assists: null, minutes: null, ratings: [null, '', 7, 8], injured: null },
        known: { matches: 3, goals: 2, assists: 1, minutes: 270, ratings: [7, 8, 9], injured: 0 }
      },
      standings: {
        'League One': [{ club: 'North FC', rank: 1, played: 3, win: 2, draw: 1, loss: 0, gf: null, ga: 1, form: ['W', 'D', 'W'] }]
      }
    }
  });

  const unknown = engine.playerReport('unknown');
  assert.equal(unknown.age, null);
  assert.equal(unknown.ovr, null);
  assert.equal(unknown.averageRating, 7.5);
  assert.equal(unknown.ratingSampleSize, 2);
  assert.equal(unknown.goals, null);
  assert.equal(unknown.assists, null);
  assert.equal(unknown.goalContributionsPer90, null);
  assert.equal(unknown.injuryCount, null);

  assert.deepEqual(engine.playerRanking('goals').map(player => player.id), ['known']);
  const club = engine.clubReport('North FC');
  assert.equal(club.standing.goalDifference, null);
  assert.equal(club.topScorers.length, 1);
  assert.equal(club.topScorers[0].id, 'known');
  assert.ok(club.findings.some(item => item.kind === 'data_gap' && item.text.includes('không tính hiệu số')));
});

test('scout excludes null rating samples and tactical averages exclude matches without scores', () => {
  const engine = ScoutTactics.create({
    players: [
      { id: 'valid', name: 'Valid Prospect', club: 'North FC', age: 21, ovr: 70, position: 'CM' },
      { id: 'unknown-age', name: 'Unknown Age', club: 'North FC', age: null, ovr: null, position: 'CM' },
      { id: 'no-samples', name: 'No Samples', club: 'North FC', age: 20, ovr: 75, position: 'CM' }
    ],
    clubs: [{ name: 'North FC', tactic: 'press' }],
    season: {
      playerSeasonStats: {
        valid: { ratings: [null, '', 7, 8], matches: 2, goals: 1, assists: 0 },
        'unknown-age': { ratings: [8, 8, 8, 8, 8], matches: 5 },
        'no-samples': { ratings: [null, ''], matches: 0 }
      },
      matchHistory: [
        { id: 'm1', home: 'North FC', away: 'South FC', scoreHome: 2, scoreAway: 1, tactics: { home: 'press' } },
        { id: 'm2', home: 'North FC', away: 'East FC', scoreHome: null, scoreAway: 0, tactics: { home: 'press' } },
        { id: 'm3', home: 'West FC', away: 'North FC', scoreHome: 0, scoreAway: 0, tactics: { away: 'press' } }
      ]
    }
  });

  const prospects = engine.scout({ maxAge: 23, minRating: 7, minMatches: 2 });
  assert.deepEqual(prospects.map(player => player.id), ['valid']);
  assert.equal(prospects[0].averageRating, 7.5);
  assert.equal(prospects[0].ratingSampleSize, 2);

  const tactic = engine.clubTactics('North FC').tactics[0];
  assert.equal(tactic.matches, 3);
  assert.equal(tactic.resultMatches, 2);
  assert.equal(tactic.scoredMatches, 2);
  assert.equal(tactic.wins, 1);
  assert.equal(tactic.draws, 1);
  assert.equal(tactic.pointsPerMatch, 2);
  assert.equal(tactic.goalsFor, 2);
  assert.equal(tactic.goalsAgainst, 1);
  assert.equal(tactic.goalDifference, 1);
});

test('match integrity handles null events and treats explicit null scores/minutes as missing', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC',
    away: 'South FC',
    scoreHome: null,
    scoreAway: 0,
    events: [
      null,
      { type: 'goal', team: 'North FC', minute: null }
    ]
  });

  const codes = new Set(report.issues.map(issue => issue.code));
  assert.ok(codes.has('SCORE_INVALID'));
  assert.ok(codes.has('EVENT_MINUTE_INVALID'));
  assert.ok(codes.has('EVENT_TEAM_INVALID'));
  assert.equal(report.valid, false);
});

test('world events ignore incomplete scores and safely identify hat-trick scorers', () => {
  const events = WorldEvents.detect({
    season: {
      matchHistory: [
        { id: 'incomplete', home: 'North FC', away: 'South FC', scoreHome: null, scoreAway: 2 },
        {
          id: 'complete', home: 'North FC', away: 'South FC', scoreHome: 5, scoreAway: 0,
          events: [
            { type: 'goal', team: 'North FC', scorerId: '__proto__', scorer: 'A. Player' },
            { type: 'goal', team: 'North FC', scorerId: '__proto__', scorer: 'A. Player' },
            { type: 'goal', team: 'North FC', scorerId: '__proto__', scorer: 'A. Player' }
          ]
        }
      ]
    }
  });

  assert.ok(events.every(event => event.matchId === 'complete'));
  const hatTrick = events.find(event => event.type === 'hat_trick');
  assert.ok(hatTrick);
  assert.equal(hatTrick.playerId, '__proto__');
  assert.equal(hatTrick.goals, 3);
});

test('high-scoring newsroom draft uses a factual rather than inferred headline', () => {
  const [draft] = Newsroom.generate([{
    id: 'match:test:high-scoring',
    type: 'high_scoring',
    home: 'North FC',
    away: 'South FC',
    summary: 'Có 5 bàn thắng được ghi.',
    matchId: 'test',
    competition: 'League One'
  }]);

  assert.match(draft.headline, /Trận đấu nhiều bàn thắng/);
  assert.doesNotMatch(draft.headline, /rượt đuổi/);
});


test('newsroom validates event identity and fields and never calls inherited template keys', () => {
  const drafts = Newsroom.generate([
    { id: 'valid-red', type: 'red_card', home: 'North FC', away: 'South FC', summary: 'Một thẻ đỏ.' },
    { id: 'valid-hat', type: 'hat_trick', playerName: 'A. Player', summary: '' },
    { id: 'bad-id', type: 'red_card', home: 'North FC', away: 'South FC', summary: 'Thẻ đỏ.', id: 42 },
    { id: 'bad-score', type: 'match_result', home: 'North FC', away: 'South FC', scoreHome: '2', scoreAway: 1, competition: 'League' },
    { id: 'missing-summary', type: 'high_scoring', home: 'North FC', away: 'South FC', summary: null },
    { id: 'constructor', type: 'constructor' },
    { id: 'to-string', type: 'toString' },
    { id: 'proto', type: '__proto__' },
    null,
    []
  ]);

  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts.map(draft => draft.id), ['news:valid-red', 'news:valid-hat']);
  assert.equal(drafts[0].status, 'DRAFT');
  assert.equal(drafts[1].headline, 'A. Player lập hat-trick');
  assert.ok(drafts.every(draft => typeof draft.headline === 'string' && draft.headline.length));
  assert.ok(drafts.every(draft => typeof draft.body === 'string' && draft.body.length));
});

test('newsroom skips malformed collections and safely drafts a hat-trick with missing summary', () => {
  assert.deepEqual(Newsroom.generate(null), []);
  assert.deepEqual(Newsroom.generate({}), []);
  const [draft] = Newsroom.generate([{
    id: 'hat-player',
    type: 'hat_trick',
    playerName: 'B. Player',
    summary: null
  }]);
  assert.equal(draft.headline, 'B. Player lập hat-trick');
  assert.match(draft.body, /ít nhất ba bàn/);
});


test('AI World suppresses all duplicate match IDs instead of creating ambiguous event links', () => {
  const duplicate = {
    id: 'same-match-id', home: 'North FC', away: 'South FC',
    scoreHome: 3, scoreAway: 0, competition: 'League One',
    events: [
      { type: 'goal', scorerId: 'player-1', scorer: 'A. Player', team: 'North FC' },
      { type: 'goal', scorerId: 'player-1', scorer: 'A. Player', team: 'North FC' },
      { type: 'goal', scorerId: 'player-1', scorer: 'A. Player', team: 'North FC' },
      { type: 'red', team: 'South FC' }
    ]
  };
  const unique = {
    id: 'unique-match-id', home: 'East FC', away: 'West FC',
    scoreHome: 1, scoreAway: 0, competition: 'League Two', events: []
  };
  const events = WorldEvents.detect({
    season: { matchHistory: [duplicate, { ...duplicate, scoreHome: 0, scoreAway: 4 }, unique] }
  });
  assert.ok(events.length > 0);
  assert.ok(events.every(event => event.matchId === 'unique-match-id'));
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
});

test('AI World rejects malformed match identities and non-numeric score types', () => {
  const events = WorldEvents.detect({
    season: {
      matchHistory: [
        { id: 123, home: 'North FC', away: 'South FC', scoreHome: 1, scoreAway: 0 },
        { id: {}, home: 'North FC', away: 'South FC', scoreHome: 1, scoreAway: 0 },
        { id: 'boolean-score', home: 'North FC', away: 'South FC', scoreHome: true, scoreAway: 0 },
        { id: 'object-score', home: 'North FC', away: 'South FC', scoreHome: {}, scoreAway: 0 },
        { id: 'same-teams', home: 'North FC', away: 'North FC', scoreHome: 1, scoreAway: 0 }
      ]
    }
  });
  assert.deepEqual(events, []);
});


test('AI World extracts distinct cup-leg events with competition and round provenance', () => {
  const legOne = {
    id: 'cup-leg-one', home: 'North FC', away: 'South FC',
    scoreHome: 3, scoreAway: 1, events: [
      { type: 'goal', scorerId: 'cup-player', scorer: 'A. Player', team: 'home' },
      { type: 'goal', scorerId: 'cup-player', scorer: 'A. Player', team: 'home' },
      { type: 'goal', scorerId: 'cup-player', scorer: 'A. Player', team: 'home' },
      { type: 'red', playerId: 'south-player', team: 'away' }
    ]
  };
  const legTwo = {
    id: 'cup-leg-two', home: 'South FC', away: 'North FC',
    scoreHome: 0, scoreAway: 2, events: [
      { type: 'goal', scorerId: 'north-player', scorer: 'B. Player', team: 'away' },
      { type: 'goal', scorerId: 'north-player', scorer: 'B. Player', team: 'away' }
    ]
  };
  const events = WorldEvents.detect({
    season: {
      matchHistory: [],
      brackets: {
        'Champions League': {
          qf: [{ legs: [legOne, legTwo] }],
          sf: [],
          final: null
        }
      }
    }
  });
  const legOneEvents = events.filter(event => event.matchId === 'cup-leg-one');
  const legTwoEvents = events.filter(event => event.matchId === 'cup-leg-two');
  assert.ok(legOneEvents.some(event => event.type === 'red_card'));
  assert.ok(legOneEvents.some(event => event.type === 'hat_trick'));
  assert.ok(legTwoEvents.some(event => event.type === 'match_result'));
  assert.ok(events.every(event => event.competition === 'Champions League'));
  assert.ok(legOneEvents.every(event => event.round === 'Tứ kết · Lượt đi'));
  assert.ok(legTwoEvents.every(event => event.round === 'Tứ kết · Lượt về'));
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
});

test('AI World suppresses duplicate match IDs across league history and cup brackets', () => {
  const shared = {
    id: 'shared-match', home: 'North FC', away: 'South FC',
    scoreHome: 1, scoreAway: 0, events: []
  };
  const events = WorldEvents.detect({
    season: {
      matchHistory: [shared],
      brackets: {
        'National Cup': { qf: [{ detail: { ...shared } }], sf: [], final: null }
      }
    }
  });
  assert.deepEqual(events, []);
});

test('AI World ignores malformed knockout bracket containers and match details', () => {
  const events = WorldEvents.detect({
    season: {
      matchHistory: [],
      brackets: {
        'Broken Cup': {
          qf: [null, [], { legs: [null, 'not-a-match', { id: 7, scoreHome: 1, scoreAway: 0 }] }],
          sf: {},
          final: []
        }
      }
    }
  });
  assert.deepEqual(events, []);
});


test('match integrity catches score/event mismatches, duplicate event IDs and invalid knockout winners', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC',
    away: 'South FC',
    scoreHome: 3,
    scoreAway: 0,
    winner: 'East FC',
    events: [
      { id: 'goal-1', type: 'goal', team: 'North FC', minute: 12 },
      { id: 'goal-1', type: 'goal', team: 'North FC', minute: 31 }
    ]
  });
  const codes = new Set(report.issues.map(issue => issue.code));
  assert.ok(codes.has('HOME_GOAL_MISMATCH'));
  assert.ok(codes.has('DUPLICATE_EVENT_ID'));
  assert.ok(codes.has('WINNER_INVALID'));
  assert.equal(report.valid, false);
});

test('match integrity rejects events after dismissal and penalty logs that disagree with the score', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC',
    away: 'South FC',
    scoreHome: 0,
    scoreAway: 0,
    aet: true,
    pens: { home: 2, away: 1 },
    kicks: [
      { side: 0, goal: true },
      { side: 1, goal: true },
      { side: 0, goal: false }
    ],
    winner: 'North FC',
    events: [
      { id: 'red-1', type: 'red', team: 'South FC', playerId: 'p1', minute: 40 },
      { id: 'goal-after-red', type: 'goal', team: 'South FC', scorerId: 'p1', minute: 55 }
    ]
  });
  const codes = new Set(report.issues.map(issue => issue.code));
  assert.ok(codes.has('EVENT_AFTER_RED_CARD'));
  assert.ok(codes.has('PENALTY_KICK_LOG_MISMATCH'));
  assert.equal(report.valid, false);
});

test('match integrity accepts a consistent extra-time penalty decision', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC',
    away: 'South FC',
    scoreHome: 1,
    scoreAway: 1,
    aet: true,
    pens: { home: 4, away: 3 },
    kicks: [
      { side: 0, goal: true }, { side: 1, goal: true },
      { side: 0, goal: true }, { side: 1, goal: true },
      { side: 0, goal: true }, { side: 1, goal: true },
      { side: 0, goal: true }, { side: 1, goal: false }
    ],
    winner: 'North FC',
    events: [
      { id: 'home-goal', type: 'goal', team: 'North FC', minute: 20 },
      { id: 'away-goal', type: 'goal', team: 'South FC', minute: 75 }
    ]
  });
  assert.equal(report.valid, true);
  assert.equal(report.issueCount, 0);
});

test('match integrity accepts legacy penalty results without a kick-by-kick log', () => {
  const report = MatchIntegrity.auditMatch({
    id: 'legacy-penalty-match',
    home: 'North FC',
    away: 'South FC',
    scoreHome: 2,
    scoreAway: 2,
    aet: true,
    pens: { home: 3, away: 4 },
    winner: 'South FC',
    events: [
      { id: 'legacy-home-1', type: 'goal', team: 'North FC', minute: 15 },
      { id: 'legacy-home-2', type: 'goal', team: 'North FC', minute: 70 },
      { id: 'legacy-away-1', type: 'goal', team: 'South FC', minute: 28 },
      { id: 'legacy-away-2', type: 'goal', team: 'South FC', minute: 81 }
    ]
  });
  assert.equal(report.valid, true);
  assert.equal(report.issueCount, 0);
});

test('match integrity reports malformed null events without throwing', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC',
    away: 'South FC',
    scoreHome: 0,
    scoreAway: 0,
    events: [null]
  });
  assert.equal(report.valid, false);
  assert.ok(report.issues.some(issue => issue.code === 'EVENT_TEAM_INVALID'));
});


test('match integrity accepts a correctly linked second-yellow dismissal', () => {
  const firstYellow = { id: 'yellow-1', type: 'yellow', team: 'North FC', playerId: 'p1', minute: 22 };
  const secondYellow = { id: 'yellow-2', type: 'yellow', team: 'North FC', playerId: 'p1', minute: 61 };
  const report = MatchIntegrity.auditMatch({
    home: 'North FC', away: 'South FC', scoreHome: 0, scoreAway: 0,
    events: [
      firstYellow,
      secondYellow,
      { id: 'red-1', type: 'red', team: 'North FC', playerId: 'p1', minute: 61, of: secondYellow }
    ]
  });
  assert.equal(report.valid, true);
  assert.equal(report.issueCount, 0);
});

test('match integrity rejects a red event whose second-yellow link is inconsistent', () => {
  const report = MatchIntegrity.auditMatch({
    home: 'North FC', away: 'South FC', scoreHome: 0, scoreAway: 0,
    events: [
      { id: 'yellow-1', type: 'yellow', team: 'North FC', playerId: 'p1', minute: 22 },
      { id: 'yellow-2', type: 'yellow', team: 'North FC', playerId: 'p1', minute: 61 },
      { id: 'red-1', type: 'red', team: 'North FC', playerId: 'p1', minute: 61,
        of: { type: 'yellow', team: 'South FC', playerId: 'p1', minute: 61 } }
    ]
  });
  assert.ok(report.issues.some(issue => issue.code === 'SECOND_YELLOW_SEQUENCE_INVALID'));
});



test('analytics does not backfill recent rating gaps and skips ambiguous player IDs',()=>{
 const engine=Analytics.create({
  players:[
   {id:'broken',name:'Broken Sample',club:'North FC',age:22,ovr:78},
   {id:'duplicate',name:'Duplicate One',club:'North FC',age:20,ovr:80},
   {id:'duplicate',name:'Duplicate Two',club:'North FC',age:20,ovr:81},
   {id:0,name:'Numeric Zero',club:'South FC',age:21,ovr:79},
   {id:'__proto__',name:'Prototype Safe',club:'South FC',age:21,ovr:77}
  ],
  clubs:[{name:'North FC',domesticLeague:'League One'},{name:'South FC',domesticLeague:'League One'}],
  season:{
   playerSeasonStats:JSON.parse('{"broken":{"matches":10,"goals":2,"assists":1,"minutes":900,"ratings":[6,7,8,9,10,null,8,9,9,9]},"duplicate":{"matches":10,"goals":8,"assists":3,"minutes":900,"ratings":[8,8,8,8,8,9,9,9,9,9]},"0":{"matches":10,"goals":4,"assists":2,"minutes":900,"ratings":[7,7,8,8,8,8,8,8,8,8]},"__proto__":{"matches":2,"goals":0,"assists":0,"minutes":180,"ratings":[7,8]}}')
  }
 });
 const broken=engine.playerReport('broken');
 assert.equal(broken.ratingSampleSize,9);
 assert.equal(broken.averageRating,8.33);
 assert.equal(broken.recentRating,null);
 assert.equal(broken.previousFiveRating,null);
 assert.equal(broken.ratingTrend,null);
 assert.ok(broken.findings.some(item=>item.kind==='data_gap'&&item.text.includes('10 rating gần nhất')));
 assert.equal(engine.playerReport('duplicate'),null);
 assert.equal(engine.counts.ambiguousPlayerIds,1);
 assert.deepEqual(engine.playerRanking('goals').map(player=>player.id),[0,'broken','__proto__']);
 assert.deepEqual(engine.comparePlayers(['duplicate',0,'0','broken']).map(player=>player.id),[0,'broken']);
 assert.doesNotThrow(()=>engine.clubReport('North FC'));
 assert.equal(engine.playerReport('__proto__').goals,0);
});

test('scout skips ambiguous player IDs, invalid ages and duplicate tactical match records',()=>{
 const stats=JSON.parse(JSON.stringify({
  valid:{matches:5,ratings:[7,7,8,8,9],goals:1,assists:1},
  negative:{matches:5,ratings:[9,9,9,9,9]},
  duplicate:{matches:5,ratings:[8,8,8,8,8]},
  ['__proto__']:{matches:5,ratings:[7,8,8,9,9]}
 }));
 const engine=ScoutTactics.create({
  players:[
   {id:'valid',name:'Valid Prospect',club:'North FC',age:21,ovr:72,position:'CM'},
   {id:'negative',name:'Invalid Age',club:'North FC',age:-1,ovr:90,position:'ST'},
   {id:'duplicate',name:'Duplicate One',club:'North FC',age:20,ovr:85,position:'CB'},
   {id:'duplicate',name:'Duplicate Two',club:'North FC',age:20,ovr:86,position:'CB'},
   {id:'__proto__',name:'Prototype Safe',club:'North FC',age:21,ovr:71,position:'RB'}
  ],
  clubs:[{name:'North FC',tactic:'press'}],
  season:{
   playerSeasonStats:stats,
   matchHistory:[
    {id:'m1',home:'North FC',away:'South FC',scoreHome:2,scoreAway:1,tactics:{home:'press'}},
    {id:'m1',home:'North FC',away:'South FC',scoreHome:5,scoreAway:0,tactics:{home:'press'}},
    {id:'m2',home:'North FC',away:'East FC',scoreHome:null,scoreAway:0,tactics:{home:'press'}}
   ]
  }
 });
 const results=engine.scout({maxAge:23,minRating:7,minMatches:5});
 assert.deepEqual(results.map(player=>player.id),['__proto__','valid']);
 assert.equal(engine.counts.ambiguousPlayerIds,1);
 const tactics=engine.clubTactics('North FC').tactics[0];
 assert.equal(tactics.matches,2);
 assert.equal(tactics.resultMatches,1);
 assert.equal(tactics.goalsFor,2);
 assert.equal(tactics.goalsAgainst,1);
});

test('analytics club reports skip null standings rows and invalid form marks',()=>{
 const engine=Analytics.create({
  players:[{id:'p1',name:'Player One',club:'North FC',ovr:75}],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{standings:{'League One':[
   null,
   {club:'North FC',rank:1,played:2,win:1,draw:1,loss:0,gf:3,ga:2,form:'bad'}
  ]}}
 });
 const report=engine.clubReport('North FC');
 assert.ok(report);
 assert.equal(report.standing.club,'North FC');
 assert.equal(report.standing.goalDifference,1);
 assert.equal(report.findings.some(item=>item.kind==='form'),false);
});

test('AI Analyst search checks roster and club rows before reading player or club names',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/const roster=Array\.isArray\(snapshot\.players\)\?snapshot\.players:\[\]/);
 assert.match(ui,/p&&typeof p==='object'&&!Array\.isArray\(p\)&&norm\(p\.name\)\.includes\(key\)/);
 assert.match(ui,/x&&typeof x==='object'&&!Array\.isArray\(x\)&&norm\(x\.name\)\.includes\(key\)/);
});
 
test('data audit flags likely elite-player status mismatches without rewriting player profiles', () => {
  const snapshot = {
    players: [
      { id: 'elite-1', name: 'Elite Striker', ovr: 89, age: 29, status: 'Trụ cột' },
      { id: 'elite-2', name: 'Elite Defender', ovr: 88, age: 27, status: 'Đá chính' },
      { id: 'veteran', name: 'Veteran Keeper', ovr: 88, age: 40, status: 'Trụ cột' },
      { id: 'rookie', name: 'New Star', ovr: 90, age: 24, status: 'Tân binh' },
      { id: 'old-pro', name: 'Veteran Star', ovr: 88, age: 38, status: 'Lão tướng' },
      { id: 'star', name: 'Recognized Star', ovr: 89, age: 26, status: 'Siêu sao' },
      { id: 'below', name: 'Core Player', ovr: 87, age: 25, status: 'Trụ cột' }
    ],
    clubs: [{ name: 'North FC' }],
    season: { matchHistory: [], standings: {} }
  };
  const before = JSON.stringify(snapshot);
  const report = Audit.audit(snapshot);
  const issue = report.issues.find(item => item.code === 'PLAYER_SUPERSTAR_STATUS_REVIEW');
  assert.ok(issue);
  assert.equal(issue.severity, 'medium');
  assert.equal(issue.count, 2);
  assert.deepEqual(issue.samples, ['Elite Striker (OVR 89)', 'Elite Defender (OVR 88)']);
  assert.equal(JSON.stringify(snapshot), before);
});


test('data audit flags lower-OVR superstar labels for review without changing their status', () => {
  const snapshot = {
    players: [
      { id: 'star-below', name: 'Below Threshold Star', ovr: 87, age: 28, status: 'Siêu sao' },
      { id: 'star-at', name: 'At Threshold Star', ovr: 88, age: 27, status: 'Siêu sao' },
      { id: 'star-unknown', name: 'Unknown Rating Star', ovr: null, age: 26, status: 'Siêu sao' }
    ],
    clubs: [{ name: 'North FC' }],
    season: { matchHistory: [], standings: {} }
  };
  const before = JSON.stringify(snapshot);
  const report = Audit.audit(snapshot);
  const issue = report.issues.find(item => item.code === 'PLAYER_SUPERSTAR_OVR_REVIEW');

  assert.ok(issue);
  assert.equal(issue.severity, 'medium');
  assert.equal(issue.count, 1);
  assert.deepEqual(issue.samples, ['Below Threshold Star (OVR 87)']);
  assert.equal(JSON.stringify(snapshot), before,
    'lower-OVR labels are advisory only and the audit must not rewrite player profiles');
});

test('data audit validates player-season counter rows and ratings without mutating the snapshot', () => {
  const valid = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      playerSeasonStats: {
        p1: {
          matches: 2, minutes: 180, goals: 1, assists: 0,
          injured: 0, suspended: 0, yellowCards: 1, redCards: 0,
          ratings: [7.5, 8]
        },
        'gen-academy-0': {
          matches: 1, minutes: 90, goals: 0, assists: 0,
          ratings: [7.1]
        }
      }
    }
  };
  const before = structuredClone(valid);
  const report = Audit.audit(valid);
  assert.equal(report.issues.some(issue => issue.code.startsWith('PLAYER_SEASON_')), false,
    'valid rows and historical/generated IDs need no roster match to be accepted');
  assert.deepEqual(valid, before, 'the audit must not mutate season statistics');

  const malformed = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      playerSeasonStats: {
        nullRow: null,
        arrayRow: [],
        badCounters: {
          matches: -1, minutes: 90, goals: 'not-a-number', assists: 0,
          injured: 0, suspended: 0, yellowCards: 0, redCards: 0,
          ratings: [7, 8]
        },
        badRatings: { matches: 2, ratings: [7, 11] },
        sparseRatings: { matches: 2, ratings: new Array(2) },
        countMismatch: { matches: 1, ratings: [7, 8] }
      }
    }
  };
  const issues = Audit.audit(malformed).issues;
  const byCode = new Map(issues.map(issue => [issue.code, issue.count]));
  assert.equal(byCode.get('PLAYER_SEASON_STATS_ROW_INVALID'), 2);
  assert.equal(byCode.get('PLAYER_SEASON_COUNTER_INVALID'), 1);
  assert.equal(byCode.get('PLAYER_SEASON_RATINGS_INVALID'), 2);
  assert.equal(byCode.get('PLAYER_SEASON_RATING_COUNT_MISMATCH'), 1);
  assert.equal(malformed.season.playerSeasonStats.sparseRatings.ratings.length, 2,
    'sparse rating entries must not be rewritten during auditing');
});

test('data audit accepts the checked-in player-season ledger without false positives', () => {
  const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'footmot-data.json'), 'utf8'));
  const rows = snapshot.season?.playerSeasonStats || {};
  assert.ok(Object.keys(rows).length > 0, 'the default FOOTMOT dataset should exercise persisted season statistics');
  const report = Audit.audit(snapshot);
  assert.deepEqual(
    report.issues.filter(issue => issue.code.startsWith('PLAYER_SEASON_')),
    [],
    'valid first-team and generated-player history must not trigger player-season ledger warnings'
  );
});

test('data audit rejects a malformed player-season stats root but remains compatible with legacy seasons', () => {
  const base = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: { matchHistory: [], standings: {} }
  };
  const legacy = Audit.audit(base);
  assert.equal(legacy.issues.some(issue => issue.code.startsWith('PLAYER_SEASON_')), false);

  const nullLegacy = Audit.audit({ ...base, season: { ...base.season, playerSeasonStats: null } });
  assert.equal(nullLegacy.issues.some(issue => issue.code.startsWith('PLAYER_SEASON_')), false);

  const malformed = Audit.audit({
    ...base,
    season: { ...base.season, playerSeasonStats: [] }
  });
  assert.ok(malformed.issues.some(issue => issue.code === 'PLAYER_SEASON_STATS_INVALID'));
  assert.equal(malformed.summary.status, 'review-required');
});

test('data audit rejects string-valued player season counters and rating entries',()=>{
 const report=Audit.audit({
  players:[{id:'p1',name:'Player One',ovr:80}],
  clubs:[{name:'North FC'}],
  season:{
   matchHistory:[],
   standings:{},
   playerSeasonStats:{
    p1:{matches:'2',goals:2,assists:0},
    p2:{matches:1,ratings:['8']}
   }
  }
 });
 const counts=new Map(report.issues.map(issue=>[issue.code,issue.count]));
 assert.equal(counts.get('PLAYER_SEASON_COUNTER_INVALID'),1);
 assert.equal(counts.get('PLAYER_SEASON_RATINGS_INVALID'),1);
});

test('data audit validates cup aggregates and per-match contribution ledgers without mutation', () => {
  const valid = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      cupStats: {
        'Champions League': {
          p1: { matches: 1, goals: 2, assists: 0, yellow: 1, red: 0, ratings: [8.1] }
        }
      },
      cupStatLedger: {
        'Champions League': {
          'match-1': {
            p1: { matches: 1, goals: 2, assists: 0, yellow: 1, red: 0, ratings: [8.1] }
          }
        }
      }
    }
  };
  const before = structuredClone(valid);
  const report = Audit.audit(valid);
  assert.equal(report.issues.some(issue => issue.code.startsWith('CUP_')), false);
  assert.deepEqual(valid, before, 'cup audit must be read-only');

  const malformed = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      cupStats: {
        '': {},
        'Bad competition': [],
        'Champions League': {
          '': { matches: 1 },
          nullRow: null,
          badCounter: { matches: -1, yellow: 'not-a-number', ratings: [7] },
          stringCounter: { matches: '1', goals: 1 },
          badRatings: { matches: 1, ratings: [11] },
          stringRating: { matches: 1, ratings: ['8'] },
          sparseRatings: { matches: 2, ratings: new Array(2) },
          countMismatch: { matches: 1, ratings: [7, 8] }
        }
      },
      cupStatLedger: {
        '': {},
        'Champions League': {
          '': {},
          'bad-match': [],
          'match-1': {
            '': { matches: 1 },
            nullRow: [],
            badCounter: { red: -1 },
            stringCounter: { red: '1' },
            badRatings: { matches: 1, ratings: [null] },
            stringRating: { matches: 1, ratings: ['8'] },
            countMismatch: { matches: 0, ratings: [8] }
          }
        }
      }
    }
  };
  const codes = new Map(Audit.audit(malformed).issues.map(issue => [issue.code, issue.count]));
  assert.equal(codes.get('CUP_STATS_COMPETITION_INVALID'), 2);
  assert.equal(codes.get('CUP_STATS_ROW_INVALID'), 2);
  assert.equal(codes.get('CUP_STATS_COUNTER_INVALID'), 2);
  assert.equal(codes.get('CUP_STATS_RATINGS_INVALID'), 3);
  assert.equal(codes.get('CUP_STATS_RATING_COUNT_MISMATCH'), 1);
  assert.equal(codes.get('CUP_STAT_LEDGER_COMPETITION_INVALID'), 1);
  assert.equal(codes.get('CUP_STAT_LEDGER_CONTRIBUTION_INVALID'), 2);
  assert.equal(codes.get('CUP_STAT_LEDGER_ROW_INVALID'), 2);
  assert.equal(codes.get('CUP_STAT_LEDGER_COUNTER_INVALID'), 2);
  assert.equal(codes.get('CUP_STAT_LEDGER_RATINGS_INVALID'), 2);
  assert.equal(codes.get('CUP_STAT_LEDGER_RATING_COUNT_MISMATCH'), 1);
});

test('data audit accepts the checked-in default cup aggregates and legacy missing ledger', () => {
  const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'footmot-data.json'), 'utf8'));
  const report = Audit.audit(snapshot);
  assert.deepEqual(
    report.issues.filter(issue => issue.code.startsWith('CUP_')),
    [],
    'default cup statistics must not trigger cup-ledger warnings'
  );
});

test('data audit flags malformed cup roots but accepts legacy seasons without cup ledgers', () => {
  const base = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: { matchHistory: [], standings: {} }
  };
  const legacy = Audit.audit(base);
  assert.equal(legacy.issues.some(issue => issue.code.startsWith('CUP_')), false);

  const nullLegacy = Audit.audit({
    ...base,
    season: { ...base.season, cupStats: null, cupStatLedger: null }
  });
  assert.equal(nullLegacy.issues.some(issue => issue.code.startsWith('CUP_')), false);

  const malformed = Audit.audit({
    ...base,
    season: { ...base.season, cupStats: [], cupStatLedger: [] }
  });
  assert.ok(malformed.issues.some(issue => issue.code === 'CUP_STATS_INVALID'));
  assert.ok(malformed.issues.some(issue => issue.code === 'CUP_STAT_LEDGER_INVALID'));
});

test('data audit reconciles cup aggregates against per-match ledger without mutating either source', () => {
  const snapshot = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      cupStats: {
        'National Cup': {
          p1: { matches: 2, goals: 1, assists: 1, yellow: 1, red: 0, ratings: [7, 8] }
        }
      },
      cupStatLedger: {
        'National Cup': {
          'cup-match-1': {
            p1: { matches: 1, goals: 1, assists: 0, yellow: 1, red: 0, ratings: [7] }
          },
          'cup-match-2': {
            p1: { matches: 1, goals: 0, assists: 1, yellow: 0, red: 0, ratings: [8] }
          }
        }
      }
    }
  };
  const before = structuredClone(snapshot);
  assert.equal(Audit.audit(snapshot).issues.some(issue => issue.code === 'CUP_STAT_LEDGER_AGGREGATE_MISMATCH'), false);
  assert.deepEqual(snapshot, before);

  snapshot.season.cupStats['National Cup'].p1.goals = 2;
  snapshot.season.cupStats['National Cup'].p1.ratings = [7, 7];
  const report = Audit.audit(snapshot);
  const mismatch = report.issues.find(issue => issue.code === 'CUP_STAT_LEDGER_AGGREGATE_MISMATCH');
  assert.equal(mismatch?.severity, 'high');
  assert.equal(mismatch?.count, 1);
});

test('data audit detects cup ledger players missing from aggregate totals', () => {
  const snapshot = {
    players: [{ id: 'p1', name: 'Player One', ovr: 80 }],
    clubs: [{ name: 'North FC' }],
    season: {
      matchHistory: [],
      standings: {},
      cupStats: { 'National Cup': {} },
      cupStatLedger: {
        'National Cup': {
          'cup-match-1': {
            p1: { matches: 1, goals: 0, assists: 0, yellow: 0, red: 0, ratings: [7] }
          }
        }
      }
    }
  };
  const report = Audit.audit(snapshot);
  assert.equal(
    report.issues.find(issue => issue.code === 'CUP_STAT_LEDGER_AGGREGATE_MISMATCH')?.count,
    1
  );
});

test('analytics reports combined goal contributions, ranks players and lists club leaders',()=>{
 const engine=Analytics.create({
  players:[
   {id:0,name:'Alpha Forward',club:'North FC',ovr:80},
   {id:'b',name:'Bravo Midfielder',club:'North FC',ovr:78},
   {id:'c',name:'Charlie Wing',club:'North FC',ovr:79},
   {id:'incomplete',name:'Incomplete Record',club:'North FC',ovr:70}
  ],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   playerSeasonStats:{
    0:{matches:10,goals:4,assists:3,minutes:900,ratings:[7,8]},
    b:{matches:10,goals:5,assists:1,minutes:900,ratings:[8,8]},
    c:{matches:10,goals:3,assists:4,minutes:900,ratings:[8,7]},
    incomplete:{matches:10,goals:2,assists:null,minutes:900}
   },
   standings:{'League One':[{club:'North FC',rank:1,played:10,win:8,draw:1,loss:1,gf:20,ga:5}]}
  }
 });
 assert.equal(engine.playerReport(0).goalContributions,7);
 assert.equal(engine.playerReport(0).goalContributionsPer90,0.7);
 assert.equal(engine.playerReport('incomplete').goalContributions,null);
 assert.deepEqual(engine.playerRanking('goalContributions').map(row=>row.id),[0,'c','b']);
 assert.deepEqual(engine.clubReport('North FC').topContributors.map(row=>row.id),[0,'c','b']);
 assert.equal(engine.clubReport('North FC').topContributors.length,3);
});

test('analytics suppresses overflowed contribution totals and ambiguous club reports',()=>{
 const engine=Analytics.create({
  players:[
   {id:'overflow',name:'Overflow Player',club:'North FC',ovr:75},
   {id:'normal',name:'Normal Player',club:'South FC',ovr:75}
  ],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:' north fc ',domesticLeague:'La Liga'},
   {name:'South FC',domesticLeague:'La Liga'}
  ],
  season:{
   playerSeasonStats:{
    overflow:{matches:5,goals:Number.MAX_SAFE_INTEGER,assists:1,minutes:450},
    normal:{matches:5,goals:2,assists:1,minutes:450}
   }
  }
 });
 const overflow=engine.playerReport('overflow');
 assert.equal(overflow.goalContributions,null);
 assert.equal(overflow.goalContributionsPer90,null);
 assert.equal(engine.counts.ambiguousClubNames,1);
 assert.equal(engine.clubReport('North FC'),null);
 assert.ok(engine.clubReport('South FC'));
});

test('analytics never substitutes cumulative career matches for missing season match totals', () => {
  const engine = Analytics.create({
    players: [
      { id: 'legacy-total', name: 'Legacy Total', club: 'North FC', matches: 145, goals: 80, assists: 30 },
      { id: 'missing-season', name: 'Missing Season Row', club: 'North FC', matches: 50, goals: 20, assists: 15 }
    ],
    clubs: [{ name: 'North FC', domesticLeague: 'League One' }],
    season: {
      playerSeasonStats: {
        'legacy-total': { goals: null, assists: null, minutes: null, ratings: [] },
        'missing-season': {}
      }
    }
  });

  const legacy = engine.playerReport('legacy-total');
  const missing = engine.playerReport('missing-season');
  assert.equal(legacy.matches, null);
  assert.equal(missing.matches, null);
  assert.ok(legacy.findings.some(item => item.kind === 'data_gap' && item.text.includes('không thay bằng tổng số trận sự nghiệp')));
  assert.ok(missing.findings.some(item => item.kind === 'data_gap' && item.text.includes('không thay bằng tổng số trận sự nghiệp')));
  assert.equal(engine.playerRanking('ovr').length, 0);
});
