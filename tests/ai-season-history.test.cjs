'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SeasonHistory = require('../ai/ai-season-history.js');

test('season archive snapshots preserve league, cup and match data as independent copies', () => {
  const season = {
    seasonId: '2035/36',
    brackets: { 'Champions League': { final: { winner: 'North FC' } } },
    standings: { League: [{ club: 'North FC', played: 38, win: 28 }] },
    matchHistory: [{ id: 'league-1', ratings: { p1: 8.2 } }],
    ghostHistory: [{ id: 'ghost-1', score: [2, 1] }],
    playerSeasonStats: { p1: { matches: 3, goals: 2, ratings: [7.8, 8.2] } },
    cupStats: { Cup: { p1: { matches: 1, goals: 1, ratings: [8.5] } } },
    cupStatLedger: { Cup: { 'cup-1': { p1: { matches: 1, goals: 1, ratings: [8.5] } } } },
    managerCareerStats: { version: 1, seasonId: '2035/36', careerId: 'career-1',
      ledger: { 'Career League': { 'fixture-1': { p1: {
        matches: 1, minutes: 90, goals: 1, assists: 0,
        yellowCards: 0, redCards: 0, ratings: [8.5], name: 'Player One', club: 'North FC'
      } } } } }
  };
  const players = [
    { id: 'p1', name: 'Player One', club: 'North FC', nationality: 'VN', position: 'ST', age: 24, ovr: 83 },
    { id: 0, name: 'Zero ID', club: 'South FC', nationality: 'GB', position: 'GK', age: 20, ovr: 70 }
  ];
  const seasonBefore = structuredClone(season);
  const playersBefore = structuredClone(players);

  const archive = SeasonHistory.createArchiveSnapshot({ season, players });

  assert.equal(archive.snapshotVersion, 1);
  assert.equal(archive.seasonId, '2035/36');
  assert.deepEqual(archive.brackets, season.brackets);
  assert.deepEqual(archive.standings, season.standings);
  assert.deepEqual(archive.matchHistory, season.matchHistory);
  assert.deepEqual(archive.ghostHistory, season.ghostHistory);
  assert.deepEqual(archive.playerSeasonStats, season.playerSeasonStats);
  assert.deepEqual(archive.cupStats, season.cupStats);
  assert.deepEqual(archive.cupStatLedger, season.cupStatLedger);
  assert.deepEqual(archive.managerCareerStats, season.managerCareerStats);
  assert.deepEqual(archive.playerSnapshots, [
    {
      id: 'p1', name: 'Player One', clubAtSeasonEnd: 'North FC',
      nationality: 'VN', position: 'ST', age: 24, ovr: 83
    },
    {
      id: 0, name: 'Zero ID', clubAtSeasonEnd: 'South FC',
      nationality: 'GB', position: 'GK', age: 20, ovr: 70
    }
  ]);
  assert.deepEqual(season, seasonBefore, 'the source season must remain unchanged');
  assert.deepEqual(players, playersBefore, 'the source roster must remain unchanged');

  archive.playerSeasonStats.p1.ratings.push(1);
  archive.cupStatLedger.Cup['cup-1'].p1.goals = 9;
  archive.matchHistory[0].ratings.p1 = 1;
  archive.playerSnapshots[0].name = 'Changed archive copy';
  assert.deepEqual(season, seasonBefore, 'editing an archive copy must not mutate the active season');
  assert.deepEqual(players, playersBefore, 'editing an archive copy must not mutate the roster');
});

test('season archive keeps older optional history domains absent instead of inventing totals', () => {
  const archive = SeasonHistory.createArchiveSnapshot({
    season: { seasonId: '2032/33', brackets: {}, matchHistory: [] },
    players: []
  });

  assert.equal(archive.seasonId, '2032/33');
  assert.deepEqual(archive.matchHistory, []);
  assert.deepEqual(archive.ghostHistory, []);
  assert.deepEqual(archive.playerSnapshots, []);
  for (const field of ['standings', 'playerSeasonStats', 'cupStats', 'cupStatLedger', 'managerCareerStats']) {
    assert.equal(Object.hasOwn(archive, field), false, field + ' should remain absent for legacy input');
  }
});

test('season archive preserves explicit null legacy fields and skips invalid player rows', () => {
  const archive = SeasonHistory.createArchiveSnapshot({
    season: {
      seasonId: '2034/35',
      standings: null,
      playerSeasonStats: null,
      cupStats: null,
      cupStatLedger: null
    },
    players: [null, {}, { id: '', name: 'Missing ID' }, { id: 'valid', name: 'Valid', age: null, ovr: '' }]
  });

  assert.equal(archive.standings, null);
  assert.equal(archive.playerSeasonStats, null);
  assert.equal(archive.cupStats, null);
  assert.equal(archive.cupStatLedger, null);
  assert.deepEqual(archive.playerSnapshots, [{
    id: 'valid', name: 'Valid', clubAtSeasonEnd: null,
    nationality: null, position: null, age: null, ovr: null
  }]);
});

test('player career timeline keeps repeated season archives distinct and marks legacy data gaps', () => {
  const season = {
    seasonId: '2037/38',
    playerSeasonStats: { p1: { matches: 2, goals: 1, assists: 1, ratings: [7, 8] } },
    cupStats: { 'Champions League': { p1: { matches: 1, goals: 1, assists: 0, yellow: 1, red: 0, ratings: [8.5] } } },
    history: [
      { seasonId: '2035/36', leagues: {}, brackets: {} },
      {
        snapshotVersion: 1, seasonId: '2036/37',
        playerSnapshots: [{ id: 'p1', name: 'Player One', clubAtSeasonEnd: 'North FC', age: 24, ovr: 83 }],
        playerSeasonStats: { p1: { matches: 10, goals: 5, assists: 3, ratings: [7, 8, 9] } },
        cupStats: {
          'Champions League': { p1: { matches: 2, goals: 1, assists: 1, yellow: 0, red: 0, ratings: [7.5, 8] } },
          'Global Club WC': { p1: { matches: 1, goals: 0, assists: 0, yellow: 1, red: 0, ratings: [6.5] } }
        }
      },
      {
        snapshotVersion: 1, seasonId: '2036/37',
        playerSnapshots: [{ id: 'p1', name: 'Player One', clubAtSeasonEnd: 'South FC', age: 25, ovr: 84 }],
        playerSeasonStats: { p1: { matches: 12, goals: 6, assists: 4, ratings: [8, 8.5] } },
        cupStats: {}
      },
      {
        snapshotVersion: 1, seasonId: '2036/37',
        playerSnapshots: [{ id: 'another', name: 'Another Player', clubAtSeasonEnd: 'Other FC' }],
        playerSeasonStats: { another: { matches: 4, goals: 2, assists: 0 } }
      }
    ]
  };
  const before = structuredClone(season);
  const timeline = SeasonHistory.buildPlayerTimeline({ season, playerId: 'p1' });

  assert.equal(timeline.archiveCount, 4);
  assert.equal(timeline.unavailableArchiveCount, 1);
  assert.equal(timeline.rows.length, 3);
  assert.equal(timeline.rows[0].seasonId, '2036/37');
  assert.equal(timeline.rows[0].displayLabel, '2036/37 · Bản lưu 1/3');
  assert.equal(timeline.rows[0].clubAtSeasonEnd, 'North FC');
  assert.equal(timeline.rows[0].stats.goals, 5);
  assert.deepEqual(timeline.rows[0].cupStats.competitions, ['Champions League', 'Global Club WC']);
  assert.equal(timeline.rows[0].cupStats.matches, 3);
  assert.equal(timeline.rows[0].cupStats.goals, 1);
  assert.equal(timeline.rows[0].cupStats.assists, 1);
  assert.equal(timeline.rows[1].displayLabel, '2036/37 · Bản lưu 2/3');
  assert.equal(timeline.rows[1].clubAtSeasonEnd, 'South FC');
  assert.equal(timeline.rows[1].stats.goals, 6);
  assert.equal(timeline.rows[2].isCurrent, true);
  assert.equal(timeline.rows[2].displayLabel, '2037/38 · Đang diễn ra');
  assert.equal(timeline.rows[2].stats.goals, 1);
  assert.deepEqual(season, before, 'building a career timeline must not mutate any saved season');
});

test('player career timeline supports numeric player ID zero and surfaces malformed cup rows', () => {
  const timeline = SeasonHistory.buildPlayerTimeline({
    playerId: 0,
    season: {
      seasonId: '2038/39',
      history: [{
        seasonId: '2037/38',
        playerSnapshots: [{ id: 0, name: 'Zero ID', clubAtSeasonEnd: 'Zero FC' }],
        playerSeasonStats: { '0': { matches: 1, goals: 0, assists: 0 } },
        cupStats: { Cup: { '0': { matches: 'invalid' } } }
      }]
    }
  });

  assert.equal(timeline.rows.length, 2);
  assert.equal(timeline.rows[0].clubAtSeasonEnd, 'Zero FC');
  assert.equal(timeline.rows[0].cupStats.available, false);
  assert.equal(timeline.rows[0].cupStats.invalid, true);
  assert.equal(timeline.rows[1].isCurrent, true);
  assert.equal(timeline.rows[1].stats, null);
});

test('player profile timeline labels duplicate archives and escapes saved club names', () => {
  const htmlSource = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const start = htmlSource.indexOf('function playerSeasonHistoryHtml(p) {');
  const end = htmlSource.indexOf('\nlet currentOverlay', start);
  assert.ok(start >= 0 && end > start, 'player career timeline renderer must exist');
  const context = {
    window: { FOOTMOTSeasonHistory: SeasonHistory },
    SEASON: {
      seasonId: '2037/38',
      history: [
        {
          seasonId: '2036/37',
          playerSnapshots: [{ id: 'p1', clubAtSeasonEnd: 'North <FC>' }],
          playerSeasonStats: { p1: { matches: 10, goals: 4, assists: 2, ratings: [7, 8] } },
          cupStats: { Cup: { p1: { matches: 1, goals: 1, assists: 0, yellow: 0, red: 0 } } }
        },
        {
          seasonId: '2036/37',
          playerSnapshots: [{ id: 'p1', clubAtSeasonEnd: 'South FC' }],
          playerSeasonStats: { p1: { matches: 8, goals: 2, assists: 1, ratings: [] } },
          cupStats: {}
        },
        { seasonId: '2035/36', leagues: {}, brackets: {} }
      ],
      playerSeasonStats: { p1: { matches: 1, goals: 0, assists: 1, ratings: [7.5] } }
    },
    escapeAttr: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  };
  vm.runInNewContext(htmlSource.slice(start, end) + '\nthis.playerSeasonHistoryHtml = playerSeasonHistoryHtml;', context);
  const html = context.playerSeasonHistoryHtml({ id: 'p1' });

  assert.match(html, /2036\/37 · Bản lưu 1\/2/);
  assert.match(html, /2036\/37 · Bản lưu 2\/2/);
  assert.match(html, /North &lt;FC&gt;/);
  assert.match(html, /10 trận · 4 bàn · 2 kiến tạo/);
  assert.match(html, /1 trận · 1 bàn · 0 kiến tạo · Cup/);
  assert.match(html, /1 bản lưu cũ không có thống kê theo từng cầu thủ/);
  assert.match(html, /2037\/38 · Đang diễn ra/);
});


test('player career timeline preserves non-empty string IDs exactly like the season ledger', () => {
  const exactId = ' player-with-spaces ';
  const timeline = SeasonHistory.buildPlayerTimeline({
    playerId: exactId,
    season: {
      seasonId: '2039/40',
      playerSeasonStats: { [exactId]: { matches: 2, goals: 1, assists: 0 } },
      cupStats: { Cup: { [exactId]: { matches: 1, goals: 1, ratings: [8] } } },
      history: [{
        seasonId: '2038/39',
        playerSnapshots: [{ id: exactId, name: 'Exact ID Player', clubAtSeasonEnd: 'North FC' }],
        playerSeasonStats: { [exactId]: { matches: 4, goals: 2, assists: 1 } },
        cupStats: { Cup: { [exactId]: { matches: 2, goals: 1, ratings: [7, 8] } } }
      }]
    }
  });

  assert.equal(timeline.rows.length, 2);
  assert.equal(timeline.rows[0].playerSnapshot.name, 'Exact ID Player');
  assert.equal(timeline.rows[0].stats.goals, 2);
  assert.equal(timeline.rows[0].cupStats.available, true);
  assert.equal(timeline.rows[0].cupStats.goals, 1);
  assert.equal(timeline.rows[1].stats.goals, 1);
  assert.equal(timeline.rows[1].cupStats.goals, 1);
});

test('player career timeline rejects sparse cup rating arrays instead of counting them', () => {
  const sparseRatings = new Array(2);
  sparseRatings[1] = 8;
  const timeline = SeasonHistory.buildPlayerTimeline({
    playerId: 'p1',
    season: {
      seasonId: '2040/41',
      history: [{
        seasonId: '2039/40',
        playerSnapshots: [{ id: 'p1', name: 'Player One' }],
        playerSeasonStats: { p1: { matches: 1, goals: 0, assists: 0 } },
        cupStats: { Cup: { p1: { matches: 2, goals: 0, assists: 0, ratings: sparseRatings } } }
      }]
    }
  });

  assert.equal(timeline.rows.length, 2);
  assert.equal(timeline.rows[0].cupStats.available, false);
  assert.equal(timeline.rows[0].cupStats.invalid, true);
});


test('player career timeline marks duplicate player snapshots as unavailable instead of silently omitting them', () => {
  const timeline = SeasonHistory.buildPlayerTimeline({
    playerId: 'p1',
    season: {
      seasonId: '2041/42',
      history: [{
        seasonId: '2040/41',
        playerSnapshots: [
          { id: 'p1', name: 'First copy', clubAtSeasonEnd: 'North FC' },
          { id: 'p1', name: 'Conflicting copy', clubAtSeasonEnd: 'South FC' }
        ],
        playerSeasonStats: { p1: { matches: 8, goals: 3, assists: 2 } },
        cupStats: { Cup: { p1: { matches: 2, goals: 1, assists: 0 } } }
      }]
    }
  });

  assert.equal(timeline.archiveCount, 1);
  assert.equal(timeline.unavailableArchiveCount, 1);
  assert.equal(timeline.rows.length, 1);
  assert.equal(timeline.rows[0].isCurrent, true);
});

test('player career timeline flags malformed cup competition roots even when another competition has valid player stats', () => {
  const timeline = SeasonHistory.buildPlayerTimeline({
    playerId: 'p1',
    season: {
      seasonId: '2042/43',
      history: [{
        seasonId: '2041/42',
        playerSnapshots: [{ id: 'p1', name: 'Player One' }],
        playerSeasonStats: { p1: { matches: 3, goals: 1, assists: 1 } },
        cupStats: {
          BrokenCup: [],
          ValidCup: { p1: { matches: 1, goals: 1, assists: 0, ratings: [8] } }
        }
      }]
    }
  });

  assert.equal(timeline.rows.length, 2);
  assert.equal(timeline.rows[0].cupStats.available, false);
  assert.equal(timeline.rows[0].cupStats.invalid, true);
});
