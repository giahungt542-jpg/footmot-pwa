'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'match-stat source markers must exist');
  return source.slice(start, end);
}

function leagueHarness(season) {
  const math = Object.create(Math);
  math.random = () => 0.5;
  const context = { SEASON: season, Math: math };
  const code = [
    section('function footmotPlayerIdKey(id) {', '\nfunction calcRatingAvg'),
    section('function ensureAppliedMatchStatIds() {', '\nfunction applyDetailToPlayerStats'),
    section('function applyDetailToPlayerStats(detail, ...rest) {', '\nfunction autoRankCurrentLeague'),
    section('function applyInjuryAndRedCards(pool, events) {', '\nfunction cardWeight')
  ].join('\n');
  vm.runInNewContext(code, context);
  return context;
}

function cupHarness(season, players) {
  const context = {
    SEASON: season,
    PLAYERS: players,
    inSandbox: () => false
  };
  const code = [
    section('function findSeasonArchivePlayerById(id) {', '\nfunction createSeasonArchive'),
    section('function addCareer(pid, field, n) {', '\n// Cộng bù 1 lần'),
    section('function backfillCupCareer() {', '\n// Giải mô phỏng'),
    section('function isCupRecord(value) {', '\nfunction readAvailability')
  ].join('\n');
  vm.runInNewContext(code, context);
  return context;
}

test('league player stats seed legacy match IDs and refuse to apply an already-recorded match', () => {
  const season = {
    matchHistory: [{ id: 'legacy-match-1' }],
    playerSeasonStats: {
      p1: { matches: 4, minutes: 360, goals: 2, assists: 1, ratings: [7, 8], injured: 0, suspended: 0, yellowCards: 0, redCards: 0 }
    }
  };
  const ctx = leagueHarness(season);
  const legacyDetail = {
    id: 'legacy-match-1',
    ratings: { p1: 9 },
    events: [{ type: 'goal', scorerId: 'p1' }]
  };

  assert.equal(ctx.applyDetailToPlayerStats(legacyDetail), false);
  assert.equal(JSON.stringify(season.playerSeasonStats.p1), JSON.stringify({
    matches: 4, minutes: 360, goals: 2, assists: 1, ratings: [7, 8],
    injured: 0, suspended: 0, yellowCards: 0, redCards: 0
  }));
  assert.equal(season.appliedMatchStatIds['legacy-match-1'], true);
});

test('league player stats apply a new match exactly once and ignore generated-player IDs', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'league-match-2026-01',
    ratings: { p1: 8.25, p2: 7.5, 'gen-temporary': 6.5 },
    events: [
      { type: 'goal', scorerId: 'p1', assistId: 'p2' },
      { type: 'yellow', playerId: 'p2' },
      { type: 'goal', scorerId: 'gen-temporary', assistId: 'p1' }
    ]
  };

  assert.equal(ctx.applyDetailToPlayerStats(detail), true);
  const afterFirstApply = JSON.stringify(season.playerSeasonStats);
  assert.equal(ctx.applyDetailToPlayerStats(detail), false);
  assert.equal(JSON.stringify(season.playerSeasonStats), afterFirstApply);

  assert.equal(season.playerSeasonStats.p1.matches, 1);
  assert.equal(season.playerSeasonStats.p1.minutes, 90);
  assert.equal(season.playerSeasonStats.p1.goals, 1);
  assert.equal(season.playerSeasonStats.p1.assists, 0);
  assert.equal(season.playerSeasonStats.p1.ratings[0], 8.25);
  assert.equal(season.playerSeasonStats.p2.matches, 1);
  assert.equal(season.playerSeasonStats.p2.assists, 1);
  assert.equal(season.playerSeasonStats.p2.yellowCards, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, 'gen-temporary'), false);
  assert.equal(season.appliedMatchStatIds['league-match-2026-01'], true);
});


test('league stats and dismissal availability preserve a numeric zero player ID', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'league-match-zero-player-id',
    ratings: { '0': 8.25, p2: 7.5 },
    events: [
      { type: 'goal', scorerId: 0, assistId: 'p2' },
      { type: 'goal', scorerId: 'p2', assistId: 0 },
      { type: 'yellow', playerId: 0 },
      { type: 'red', playerId: 0 }
    ]
  };

  assert.equal(ctx.applyDetailToPlayerStats(detail), true);
  const zero = season.playerSeasonStats['0'];
  const p2 = season.playerSeasonStats.p2;
  assert.equal(zero.matches, 1);
  assert.equal(zero.minutes, 90);
  assert.deepEqual(JSON.parse(JSON.stringify(zero.ratings)), [8.25]);
  assert.equal(zero.goals, 1);
  assert.equal(zero.assists, 1);
  assert.equal(zero.yellowCards, 1);
  assert.equal(zero.redCards, 1);
  assert.equal(p2.goals, 1);
  assert.equal(p2.assists, 1);

  ctx.applyInjuryAndRedCards([{ id: 0 }], [{ type: 'red', playerId: 0 }]);
  assert.equal(season.playerSeasonStats['0'].suspended, 1);
});

test('league stats reject missing match IDs and malformed persisted ledgers before changing player data', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  assert.throws(
    () => ctx.applyDetailToPlayerStats({ ratings: { p1: 8 }, events: [] }),
    /ID ổn định/
  );
  assert.deepEqual(JSON.parse(JSON.stringify(season.playerSeasonStats)), {});

  season.appliedMatchStatIds = ['not-a-record'];
  assert.throws(
    () => ctx.applyDetailToPlayerStats({ id: 'league-match-2', ratings: { p1: 8 }, events: [] }),
    /Sổ ghi nhận thống kê trận không hợp lệ/
  );
  assert.deepEqual(JSON.parse(JSON.stringify(season.playerSeasonStats)), {});
});

test('cup match ledger makes stat application idempotent and reverses exactly once', () => {
  const players = [
    { id: 'p1', matches: 0, goals: 0, assists: 0 },
    { id: 'p2', matches: 0, goals: 0, assists: 0 }
  ];
  const season = { brackets: {} };
  const ctx = cupHarness(season, players);
  const detail = {
    id: 'cup-match-1',
    ratings: { p1: 8, p2: 7 },
    events: [
      { type: 'goal', scorerId: 'p1', assistId: 'p2' },
      { type: 'yellow', playerId: 'p2' }
    ]
  };

  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), true);
  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), false);
  assert.equal(season.cupStats['Test Cup'].p1.matches, 1);
  assert.equal(season.cupStats['Test Cup'].p1.goals, 1);
  assert.equal(season.cupStats['Test Cup'].p2.assists, 1);
  assert.equal(players[0].matches, 1);
  assert.equal(players[1].assists, 1);

  assert.equal(ctx.updateCupStats('Test Cup', detail, -1), true);
  assert.equal(ctx.updateCupStats('Test Cup', detail, -1), false);
  assert.deepEqual(JSON.parse(JSON.stringify(season.cupStats['Test Cup'])), {});
  assert.equal(players[0].matches, 0);
  assert.equal(players[0].goals, 0);
  assert.equal(players[1].matches, 0);
  assert.equal(players[1].assists, 0);
});

test('cup reversal validates every contributor before mutating any statistics', () => {
  const players = [
    { id: 'p1', matches: 0, goals: 0, assists: 0 },
    { id: 'p2', matches: 0, goals: 0, assists: 0 }
  ];
  const season = { brackets: {} };
  const ctx = cupHarness(season, players);
  const detail = {
    id: 'cup-match-2',
    ratings: { p1: 8, p2: 7 },
    events: [{ type: 'goal', scorerId: 'p1', assistId: 'p2' }]
  };

  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), true);
  players[1].assists = 0; // Make the second contributor impossible to reverse safely.
  const beforeStats = JSON.stringify(season.cupStats);
  const beforeLedger = JSON.stringify(season.cupStatLedger);
  const beforePlayers = JSON.stringify(players);

  assert.throws(
    () => ctx.updateCupStats('Test Cup', detail, -1),
    /Thống kê sự nghiệp không đủ để hoàn tác/
  );
  assert.equal(JSON.stringify(season.cupStats), beforeStats);
  assert.equal(JSON.stringify(season.cupStatLedger), beforeLedger);
  assert.equal(JSON.stringify(players), beforePlayers);
});

test('legacy cup bracket records seed the ledger without applying their statistics again', () => {
  const players = [{ id: 'p1', matches: 1, goals: 1, assists: 0 }];
  const detail = {
    id: 'legacy-cup-match',
    ratings: { p1: 8 },
    events: [{ type: 'goal', scorerId: 'p1' }]
  };
  const season = {
    brackets: {
      'Test Cup': {
        qf: [{ legs: [detail] }],
        sf: [],
        final: { teamA: null, teamB: null, winner: null }
      }
    },
    cupStats: {
      'Test Cup': {
        p1: { matches: 1, goals: 1, assists: 0, yellow: 0, red: 0, ratings: [8] }
      }
    }
  };
  const ctx = cupHarness(season, players);

  const ledger = ctx.ensureCupStatLedger('Test Cup');
  assert.equal(ledger['legacy-cup-match'].p1.matches, 1);
  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), false);
  assert.equal(season.cupStats['Test Cup'].p1.matches, 1);
  assert.equal(season.cupStats['Test Cup'].p1.goals, 1);
  assert.equal(players[0].matches, 1);
  assert.equal(players[0].goals, 1);
});


function knockoutHarness(season, players) {
  const context = {
    SEASON: season,
    PLAYERS: players,
    inSandbox: () => false,
    cloneFootmotValue: value => value == null ? value : JSON.parse(JSON.stringify(value))
  };
  const code = [
    section('function footmotPlayerIdKey(id) {', '\nfunction calcRatingAvg'),
    section('function findSeasonArchivePlayerById(id) {', '\nfunction createSeasonArchive'),
    section('function addCareer(pid, field, n) {', '\n// Cộng bù 1 lần'),
    section('function backfillCupCareer() {', '\n// Giải mô phỏng'),
    section('function isCupRecord(value) {', '\nfunction readAvailability'),
    section('function readAvailability(pid) {', '\n// Stage injury/suspension'),
    section("function applyKnockoutAvailability(detail, direction = 'forward') {", '\nfunction bracketNodeDetails'),
    section('function bracketNodeDetails(node) {', '\nfunction clearBracketNodeResult'),
    section('function clearBracketNodeResult(node) {', '\nfunction captureBracketTransaction'),
    section('function captureBracketTransaction(competition, br) {', '\nfunction restoreBracketTransaction'),
    section('function restoreBracketTransaction(competition, snapshot) {', '\nfunction discardBracketNodeEffects'),
    section('function discardBracketNodeEffects(competition, node) {', '\nlet bracketSimulationBusy')
  ].join('\n');
  vm.runInNewContext(code, context);
  return context;
}

function availabilityChange(playerId, before, after, existedBefore) {
  return {
    playerId,
    existedBefore,
    before,
    after
  };
}

test('two-leg cup rollback reverses availability and player contributions in reverse order', () => {
  const players = [{ id: 'p1', matches: 0, goals: 0, assists: 0 }];
  const season = { brackets: {}, playerSeasonStats: {} };
  const ctx = knockoutHarness(season, players);
  const beforeAbsent = { injured: 0, suspended: 0, hasInjured: false, hasSuspended: false };
  const afterFirst = { injured: 2, suspended: 0, hasInjured: true, hasSuspended: true };
  const afterSecond = { injured: 1, suspended: 1, hasInjured: true, hasSuspended: true };
  const firstLeg = {
    id: 'two-leg-first',
    ratings: { p1: 8 },
    events: [{ type: 'goal', scorerId: 'p1' }],
    availabilityJournal: {
      version: 1,
      changes: [availabilityChange('p1', beforeAbsent, afterFirst, false)]
    }
  };
  const secondLeg = {
    id: 'two-leg-second',
    ratings: { p1: 7 },
    events: [{ type: 'yellow', playerId: 'p1' }],
    availabilityJournal: {
      version: 1,
      changes: [availabilityChange('p1', afterFirst, afterSecond, true)]
    }
  };
  const node = { teamA: 'Alpha', teamB: 'Beta', winner: 'Alpha', detail: secondLeg, legs: [firstLeg, secondLeg] };
  const bracket = { qf: [node], sf: [], final: { teamA: null, teamB: null, winner: null } };
  season.brackets.Cup = bracket;

  assert.equal(ctx.applyKnockoutAvailability(firstLeg, 'forward'), true);
  assert.equal(ctx.updateCupStats('Cup', firstLeg, 1), true);
  assert.equal(ctx.applyKnockoutAvailability(secondLeg, 'forward'), true);
  assert.equal(ctx.updateCupStats('Cup', secondLeg, 1), true);
  assert.equal(season.playerSeasonStats.p1.injured, 1);
  assert.equal(season.playerSeasonStats.p1.suspended, 1);
  assert.equal(players[0].matches, 2);
  assert.equal(players[0].goals, 1);

  ctx.discardBracketNodeEffects('Cup', node);

  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, 'p1'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(season.cupStats.Cup)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(season.cupStatLedger.Cup)), {});
  assert.equal(players[0].matches, 0);
  assert.equal(players[0].goals, 0);
  assert.equal(node.winner, null);
  assert.equal(Object.prototype.hasOwnProperty.call(node, 'detail'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(node, 'legs'), false);
});

test('failed two-leg cup rollback can restore the complete pre-transaction snapshot', () => {
  const players = [{ id: 'p1', matches: 0, goals: 0, assists: 0 }];
  const season = { brackets: {}, playerSeasonStats: {} };
  const ctx = knockoutHarness(season, players);
  const beforeAbsent = { injured: 0, suspended: 0, hasInjured: false, hasSuspended: false };
  const afterFirst = { injured: 2, suspended: 0, hasInjured: true, hasSuspended: true };
  const afterSecond = { injured: 1, suspended: 1, hasInjured: true, hasSuspended: true };
  const firstLeg = {
    id: 'rollback-first',
    ratings: { p1: 8 },
    events: [{ type: 'goal', scorerId: 'p1' }],
    availabilityJournal: {
      version: 1,
      changes: [availabilityChange('p1', beforeAbsent, afterFirst, false)]
    }
  };
  const secondLeg = {
    id: 'rollback-second-without-ledger',
    ratings: { p1: 7 },
    events: [],
    availabilityJournal: {
      version: 1,
      changes: [availabilityChange('p1', afterFirst, afterSecond, true)]
    }
  };
  const node = { teamA: 'Alpha', teamB: 'Beta', winner: 'Alpha', detail: secondLeg, legs: [firstLeg, secondLeg] };
  const bracket = { qf: [node], sf: [], final: { teamA: null, teamB: null, winner: null } };
  season.brackets.Cup = bracket;

  assert.equal(ctx.applyKnockoutAvailability(firstLeg, 'forward'), true);
  assert.equal(ctx.updateCupStats('Cup', firstLeg, 1), true);
  assert.equal(ctx.applyKnockoutAvailability(secondLeg, 'forward'), true);
  const snapshot = ctx.captureBracketTransaction('Cup', bracket);
  const before = JSON.stringify({ season, players });

  assert.throws(() => ctx.discardBracketNodeEffects('Cup', node), /Không tìm thấy bản ghi đóng góp thống kê/);
  ctx.restoreBracketTransaction('Cup', snapshot);
  assert.equal(JSON.stringify({ season, players }), before);
});


test('season archive preserves complete league, cup and match history as detached snapshots', () => {
  const archiveSource = section('function createSeasonArchive(', '\nfunction getNextSeasonId');
  const matches = [
    { id: 'league-archive-1', home: 'Alpha', away: 'Beta', scoreHome: 2, scoreAway: 1, events: [{ type: 'goal', scorerId: 'p1' }] }
  ];
  const ghostMatches = [
    { id: 'ghost-archive-1', club: 'Alpha', gf: 3, ga: 0 }
  ];
  const brackets = { Cup: { final: { winner: 'Alpha', detail: { id: 'cup-archive-1' } } } };
  const season = {
    seasonId: '2036/37',
    playerSeasonStats: { p1: { matches: 2, goals: 1, ratings: [7, 8] } },
    cupStats: { Cup: { p1: { matches: 1, goals: 1, ratings: [8.5] } } },
    cupStatLedger: { Cup: { 'cup-archive-1': { p1: { matches: 1, goals: 1, ratings: [8.5] } } } }
  };
  const players = [{ id: 'p1', name: 'Archive Player', club: 'Alpha', age: 24, ovr: 82 }];
  const context = {
    SEASON: season,
    PLAYERS: players,
    window: { FOOTMOTSeasonHistory: require('../ai/ai-season-history.js') }
  };
  vm.runInNewContext(archiveSource + '\nthis.createSeasonArchive = createSeasonArchive;', context);

  const archive = context.createSeasonArchive('2036/37', brackets, matches, ghostMatches);
  assert.equal(archive.seasonId, '2036/37');
  assert.deepEqual(JSON.parse(JSON.stringify(archive.matchHistory)), matches);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.ghostHistory)), ghostMatches);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.brackets)), brackets);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.playerSeasonStats)), season.playerSeasonStats);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.cupStats)), season.cupStats);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.cupStatLedger)), season.cupStatLedger);
  assert.equal(archive.playerSnapshots.length, 1);
  assert.equal(archive.playerSnapshots[0].clubAtSeasonEnd, 'Alpha');

  matches[0].scoreHome = 9;
  ghostMatches[0].gf = 10;
  brackets.Cup.final.winner = 'Beta';
  season.playerSeasonStats.p1.goals = 8;
  players[0].name = 'Changed';
  assert.equal(archive.matchHistory[0].scoreHome, 2);
  assert.equal(archive.ghostHistory[0].gf, 3);
  assert.equal(archive.brackets.Cup.final.winner, 'Alpha');
  assert.equal(archive.playerSeasonStats.p1.goals, 1);
  assert.equal(archive.playerSnapshots[0].name, 'Archive Player');
});

test('season rollover snapshots both match-history collections before clearing the new season', () => {
  const rollover = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  const archiveAt = rollover.indexOf('createSeasonArchive(');
  const clearLeagueHistoryAt = rollover.indexOf('SEASON.matchHistory = []');
  const clearGhostHistoryAt = rollover.indexOf('SEASON.ghostHistory = []');
  assert.ok(archiveAt >= 0, 'rollover must build an archive');
  assert.ok(archiveAt < clearLeagueHistoryAt, 'league history must be archived before reset');
  assert.ok(archiveAt < clearGhostHistoryAt, 'ghost history must be archived before reset');
  assert.match(rollover, /SEASON\.matchHistory\s*,/);
  assert.match(rollover, /SEASON\.ghostHistory\s*\)/);
});


test('season archive append is covered by the full-domain close-season rollback checkpoint', () => {
  const rollover = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  const checkpointAt = rollover.indexOf('const rollbackSnapshot = {');
  const archiveAt = rollover.indexOf('createSeasonArchive(');
  const appendAt = rollover.indexOf('SEASON.history.push(archived)');
  const commitAt = rollover.indexOf('await saveData({ strict:true });');
  const catchAt = rollover.indexOf('} catch (error) {', commitAt);
  assert.ok(checkpointAt >= 0 && checkpointAt < archiveAt, 'rollback checkpoint must precede archive creation');
  assert.ok(archiveAt < appendAt && appendAt < commitAt, 'archive must be appended before the strict season commit');
  assert.ok(catchAt > commitAt, 'the rollover must catch a failed strict commit');
  const rollback = rollover.slice(catchAt);
  assert.match(rollback, /PLAYERS = rollbackSnapshot\.players;/);
  assert.match(rollback, /CLUBS = rollbackSnapshot\.clubs;/);
  assert.match(rollback, /SEASON = rollbackSnapshot\.season;/);
  assert.match(rollback, /await saveData\(\{ strict:true \}\);/);
});


test('season rollover resolves numeric player IDs and refuses ambiguous aliases', () => {
  const htmlSource = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const helper = section('function findSeasonArchivePlayerById(id) {', '\nfunction createSeasonArchive');
  const players = [
    { id: 0, name: 'Numeric Zero' },
    { id: ' spaced-id ', name: 'Exact String ID' }
  ];
  const context = { PLAYERS: players };
  vm.runInNewContext(helper + '\nthis.findSeasonArchivePlayerById = findSeasonArchivePlayerById;', context);

  assert.equal(context.findSeasonArchivePlayerById(0), players[0]);
  assert.equal(context.findSeasonArchivePlayerById(' spaced-id '), players[1]);
  assert.equal(context.findSeasonArchivePlayerById('spaced-id'), null);
  players.push({ id: '0', name: 'String Zero Alias' });
  assert.equal(context.findSeasonArchivePlayerById(0), null);

  const rollover = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  assert.equal((rollover.match(/findSeasonArchivePlayerById\(pid\)/g) || []).length, 1,
    'cup award lookups must use the stable-ID resolver');
  const leagueCareer = section('function applySeasonLeagueCareerTotals(playerSeasonStats) {', '\nfunction getNextSeasonId');
  assert.ok(leagueCareer.includes('findSeasonArchivePlayerById(pid)'),
    'league career increments must use the same stable-ID resolver');
});


test('cup ledger preserves numeric zero and prototype-sensitive player IDs through apply and reversal', () => {
  const players = [
    { id: 0, matches: 0, goals: 0, assists: 0 },
    { id: '__proto__', matches: 0, goals: 0, assists: 0 }
  ];
  const season = { brackets: {} };
  const ctx = cupHarness(season, players);
  const detail = {
    id: 'cup-zero-and-prototype',
    ratings: JSON.parse('{"0":8.25,"__proto__":7.75}'),
    events: [
      { type: 'goal', scorerId: 0, assistId: '__proto__' },
      { type: 'yellow', playerId: '__proto__' }
    ]
  };

  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), true);
  const rows = season.cupStats['Test Cup'];
  assert.equal(Object.prototype.hasOwnProperty.call(rows, '0'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(rows, '__proto__'), true);
  assert.equal(rows['0'].matches, 1);
  assert.equal(rows['0'].goals, 1);
  assert.equal(rows['__proto__'].matches, 1);
  assert.equal(rows['__proto__'].assists, 1);
  assert.equal(rows['__proto__'].yellow, 1);
  assert.equal(players[0].matches, 1);
  assert.equal(players[0].goals, 1);
  assert.equal(players[1].matches, 1);
  assert.equal(players[1].assists, 1);

  assert.equal(ctx.updateCupStats('Test Cup', detail, -1), true);
  assert.deepEqual(JSON.parse(JSON.stringify(season.cupStats['Test Cup'])), {});
  assert.equal(players[0].matches, 0);
  assert.equal(players[0].goals, 0);
  assert.equal(players[1].matches, 0);
  assert.equal(players[1].assists, 0);
});

test('cup ledger refuses malformed containers and invalid match ratings without partial writes', () => {
  const players = [{ id: 'p1', matches: 0, goals: 0, assists: 0 }];
  const malformedLedger = {
    brackets: {},
    cupStatLedger: { 'Test Cup': [] }
  };
  const malformedLedgerContext = cupHarness(malformedLedger, players);
  const beforeLedger = JSON.stringify({ season: malformedLedger, players });
  assert.throws(
    () => malformedLedgerContext.updateCupStats('Test Cup', {
      id: 'cup-1', ratings: { p1: 8 }, events: []
    }, 1),
    /Sổ thống kê cúp của giải không hợp lệ/
  );
  assert.equal(JSON.stringify({ season: malformedLedger, players }), beforeLedger);

  const malformedStats = {
    brackets: {},
    cupStats: { 'Test Cup': [] }
  };
  const malformedStatsContext = cupHarness(malformedStats, players);
  const beforeStats = JSON.stringify({ season: malformedStats, players });
  assert.throws(
    () => malformedStatsContext.updateCupStats('Test Cup', {
      id: 'cup-2', ratings: { p1: 8 }, events: []
    }, 1),
    /Bảng thống kê của giải không hợp lệ/
  );
  assert.equal(JSON.stringify({ season: malformedStats, players }), beforeStats);

  const invalidDetailSeason = { brackets: {} };
  const invalidDetailContext = cupHarness(invalidDetailSeason, players);
  const beforeInvalid = JSON.stringify({ season: invalidDetailSeason, players });
  assert.throws(
    () => invalidDetailContext.updateCupStats('Test Cup', {
      id: 'cup-invalid', ratings: { p1: NaN }, events: []
    }, 1),
    /Dữ liệu thống kê của trận cúp không hợp lệ/
  );
  assert.equal(JSON.stringify({ season: invalidDetailSeason, players }), beforeInvalid);
});

test('legacy cup-ledger seeding validates every bracket contribution before changing the ledger or match IDs', () => {
  const invalidDetail = {
    ratings: { p1: 12 },
    events: [{ type: 'goal', scorerId: 'p1' }]
  };
  const season = {
    brackets: {
      'Test Cup': {
        qf: [{ detail: invalidDetail }],
        sf: [],
        final: null
      }
    }
  };
  const ctx = cupHarness(season, [{ id: 'p1', matches: 0, goals: 0, assists: 0 }]);
  assert.throws(
    () => ctx.ensureCupStatLedger('Test Cup'),
    /Dữ liệu đóng góp của trận cúp không hợp lệ/
  );
  assert.equal(Object.prototype.hasOwnProperty.call(season, 'cupStatLedger'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(invalidDetail, 'id'), false);
});

test('legacy cup career backfill is validated, ID-safe and idempotent', () => {
  const players = [{ id: 0, matches: 2, goals: 3, assists: 1 }];
  const season = {
    brackets: {},
    cupStats: {
      'Test Cup': {
        '0': { matches: 2, goals: 1, assists: 1, yellow: 0, red: 0, ratings: [8, 8.5] }
      }
    }
  };
  const ctx = cupHarness(season, players);

  assert.equal(ctx.backfillCupCareer(), true);
  assert.equal(players[0].matches, 4);
  assert.equal(players[0].goals, 4);
  assert.equal(players[0].assists, 2);
  assert.equal(season.cupCareerDone, true);
  assert.equal(ctx.backfillCupCareer(), false);
  assert.equal(players[0].matches, 4);
  assert.equal(players[0].goals, 4);
  assert.equal(players[0].assists, 2);
});

test('legacy cup career backfill rejects malformed aggregates without changing career totals or migration flag', () => {
  const players = [{ id: 'p1', matches: 2, goals: 3, assists: 1 }];
  const season = {
    brackets: {},
    cupStats: {
      'Test Cup': {
        p1: { matches: 1, goals: 'bad-counter', assists: 0, yellow: 0, red: 0, ratings: [8] }
      }
    }
  };
  const ctx = cupHarness(season, players);
  const before = JSON.stringify({ season, players });

  assert.throws(() => ctx.backfillCupCareer(), /Bảng thống kê cúp bị lỗi/);
  assert.equal(JSON.stringify({ season, players }), before);
  assert.equal(Object.prototype.hasOwnProperty.call(season, 'cupCareerDone'), false);
});


test('season-close league career totals stage valid rows and preserve numeric player ID zero', () => {
  const resolver = section('function findSeasonArchivePlayerById(id) {', '\nfunction createSeasonArchive');
  const cupRecord = section('function isCupRecord(value) {', '\nfunction cupPlayerIdKey');
  const career = section('function applySeasonLeagueCareerTotals(playerSeasonStats) {', '\nfunction getNextSeasonId');
  const players = [
    { id: 0, matches: 3, goals: 2, assists: 1 },
    { id: 'p1', matches: 5, goals: 4, assists: 2, trophies: ['Existing'] }
  ];
  const context = { PLAYERS: players };
  vm.runInNewContext(resolver + '\n' + cupRecord + '\n' + career +
    '\nthis.applySeasonLeagueCareerTotals = applySeasonLeagueCareerTotals;', context);

  assert.equal(context.applySeasonLeagueCareerTotals({
    '0': { matches: 2, goals: '3', assists: 0 },
    p1: { matches: 1, goals: 0, assists: 2 }
  }), 2);
  assert.deepEqual(players.map(player => [player.matches, player.goals, player.assists]), [
    [5, 5, 1],
    [6, 4, 4]
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(players[0].trophies)), []);
  assert.deepEqual(JSON.parse(JSON.stringify(players[1].trophies)), ['Existing']);
});

test('season-close league career totals reject malformed or overflowing rows without partial mutation', () => {
  const resolver = section('function findSeasonArchivePlayerById(id) {', '\nfunction createSeasonArchive');
  const cupRecord = section('function isCupRecord(value) {', '\nfunction cupPlayerIdKey');
  const career = section('function applySeasonLeagueCareerTotals(playerSeasonStats) {', '\nfunction getNextSeasonId');
  const players = [
    { id: 'p1', matches: 10, goals: 7, assists: 3 },
    { id: 'p2', matches: Number.MAX_SAFE_INTEGER, goals: 1, assists: 1 }
  ];
  const context = { PLAYERS: players };
  vm.runInNewContext(resolver + '\n' + cupRecord + '\n' + career +
    '\nthis.applySeasonLeagueCareerTotals = applySeasonLeagueCareerTotals;', context);

  const before = JSON.stringify(players);
  assert.throws(() => context.applySeasonLeagueCareerTotals({
    p1: { matches: 2, goals: 1, assists: 0 },
    p2: { matches: 1, goals: 0, assists: 0 }
  }), /Thống kê sự nghiệp không hợp lệ khi chốt mùa/);
  assert.equal(JSON.stringify(players), before);

  assert.throws(() => context.applySeasonLeagueCareerTotals({
    p1: { matches: 2, goals: 'not-a-number', assists: 0 }
  }), /Bộ đếm thống kê VĐQG không hợp lệ/);
  assert.equal(JSON.stringify(players), before);

  assert.throws(() => context.applySeasonLeagueCareerTotals([
    { matches: 1, goals: 0, assists: 0 }
  ]), /Sổ thống kê VĐQG theo mùa không hợp lệ/);
  assert.equal(JSON.stringify(players), before);

  assert.throws(() => context.applySeasonLeagueCareerTotals({
    p1: { matches: true, goals: 0, assists: 0 }
  }), /Bộ đếm thống kê VĐQG không hợp lệ/);
  assert.equal(JSON.stringify(players), before);
});


test('league season stat storage treats prototype-sensitive player IDs as own IDs', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const ratings = JSON.parse('{"__proto__":8.25,"constructor":7.5,"0":9}');
  const detail = {
    id: 'league-prototype-player-ids',
    ratings,
    events: [
      { type: 'goal', scorerId: '__proto__', assistId: 'constructor' },
      { type: 'goal', scorerId: 'constructor', assistId: 0 },
      { type: 'red', playerId: 0 }
    ]
  };

  assert.equal(ctx.applyDetailToPlayerStats(detail), true);
  const root = season.playerSeasonStats;
  for (const id of ['__proto__', 'constructor', '0']) {
    assert.equal(Object.prototype.hasOwnProperty.call(root, id), true, id);
  }
  assert.equal(Object.getPrototypeOf(root), Object.prototype);
  assert.equal(root['__proto__'].matches, 1);
  assert.equal(root['__proto__'].goals, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(root['__proto__'].ratings)), [8.25]);
  assert.equal(root.constructor.matches, 1);
  assert.equal(root.constructor.goals, 1);
  assert.equal(root.constructor.assists, 1);
  assert.equal(root['0'].matches, 1);
  assert.equal(root['0'].assists, 1);
  assert.equal(root['0'].redCards, 1);

  assert.equal(ctx.getSeasonPlayerStats('toString').matches, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'ratings'), false);
});


test('goal-cap redistribution resolves numeric zero scorer IDs without falling back to another player', () => {
  const statsHelpers = section('function footmotPlayerIdKey(id) {', '\nfunction calcRatingAvg');
  const capEngine = section('const GOAL_CAP = 35;', '\n// Xoay tua nhẹ');
  const season = {
    playerSeasonStats: {
      '0': { matches: 10, minutes: 900, goals: 35, assists: 0, ratings: [] },
      mate: { matches: 10, minutes: 900, goals: 0, assists: 0, ratings: [] }
    }
  };
  const context = { SEASON: season };
  vm.runInNewContext(statsHelpers + '\n' + capEngine +
    '\nthis.capGoals = capGoals;', context);
  const zero = { id: 0, name: 'Zero', club: 'North FC', position: 'ST' };
  const mate = { id: 'mate', name: 'Mate', club: 'North FC', position: 'ST' };
  const events = [{
    type: 'goal', scorerId: 0, playerId: 'fallback-player',
    scorer: 'Zero', player: 'Zero', assistId: null
  }];

  context.capGoals(events, [zero, mate]);
  assert.equal(events[0].scorerId, 'mate');
  assert.equal(events[0].playerId, 'mate');
});

test('match ratings use numeric zero as a valid scorer when weighting goal impact', () => {
  const source = section(
    'function rateSquad(players, gf, ga, events) {',
    '\n/* ============================================================\n   TRAIT ENGINE EFFECTS'
  );
  const math = Object.create(Math);
  math.random = () => 0.5;
  const context = {
    Math: math,
    RATE_ACTIONS: { gk: [], cb: [], fb: [], mid: [], fwd: [] },
    rollCount: mean => mean
  };
  vm.runInNewContext(source + '\nthis.rateSquad = rateSquad;', context);
  const zero = { id: 0, name: 'Zero', position: 'ST', ovr: 80 };
  const mate = { id: 'mate', name: 'Mate', position: 'CM', ovr: 80 };
  const ratings = context.rateSquad([zero, mate], 1, 1, [
    { type: 'goal', scorerId: 0, playerId: 'fallback-player', assistId: 'mate', minute: 10 },
    { type: 'goal', scorerId: 'opponent', playerId: 'opponent', minute: 20 }
  ]);

  assert.ok(ratings['0'] > 7.4, 'zero-ID scorer should receive the higher-impact goal weighting');
  assert.ok(ratings['0'] > ratings.mate);
});

test('event diversification reserves numeric zero IDs before assigning repeated events', () => {
  const source = section('function diversifyEvents(events, pools) {', '\nfunction');
  const math = Object.create(Math);
  math.random = () => 0.5;
  const context = {
    Math: math,
    pickCardPlayer: pool => pool[0]
  };
  vm.runInNewContext(source + '\nthis.diversifyEvents = diversifyEvents;', context);
  const zeroGoal = { type: 'goal', playerId: 0, scorerId: 0, team: 'home' };
  const repeatedYellow = { type: 'yellow', playerId: 0, team: 'home' };
  const events = [zeroGoal, repeatedYellow];

  context.diversifyEvents(events, {
    home: [{ id: 'mate', name: 'Mate', position: 'CM' }],
    away: []
  });

  assert.equal(zeroGoal.playerId, 0);
  assert.equal(repeatedYellow.playerId, 'mate');
});


test('knockout availability journal reverses a numeric zero player ID and removes a newly created row', () => {
  const season = { brackets: {}, playerSeasonStats: {} };
  const players = [{ id: 0, matches: 0, goals: 0, assists: 0 }];
  const ctx = knockoutHarness(season, players);
  const detail = {
    id: 'knockout-availability-zero-id',
    availabilityJournal: {
      version: 1,
      changes: [{
        playerId: 0,
        existedBefore: false,
        before: { injured: 0, suspended: 0, hasInjured: false, hasSuspended: false },
        after: { injured: 2, suspended: 1, hasInjured: true, hasSuspended: true }
      }]
    }
  };

  assert.equal(ctx.applyKnockoutAvailability(detail, 'forward'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, '0'), true);
  assert.equal(season.playerSeasonStats['0'].injured, 2);
  assert.equal(season.playerSeasonStats['0'].suspended, 1);

  assert.equal(ctx.applyKnockoutAvailability(detail, 'reverse'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, '0'), false);
});
