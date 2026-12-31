'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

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
    cupStatLedger: { Cup: { 'cup-1': { p1: { matches: 1, goals: 1, ratings: [8.5] } } } }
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
  for (const field of ['standings', 'playerSeasonStats', 'cupStats', 'cupStatLedger']) {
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
