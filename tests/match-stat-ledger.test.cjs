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

const identityHelpers = section('function footmotPlayerIdKey(id) {', '\nfunction getSeasonPlayerStats(pid)');

function leagueHarness(season) {
  const context = { SEASON: season };
  const code = [
    identityHelpers,
    section('function eventPlayerId(event) {', '\n// Toàn bộ trận của cầu thủ'),
    section('function ensureSeasonPlayerStats(pid) {', '\nfunction calcRatingAvg'),
    section('function ensureAppliedMatchStatIds() {', '\nfunction applyDetailToPlayerStats'),
    section('function applyDetailToPlayerStats(detail, ...rest) {', '\nfunction autoRankCurrentLeague')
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
    identityHelpers,
    section('function eventPlayerId(event) {', '\n// Toàn bộ trận của cầu thủ'),
    section('function addCareer(pid, field, n) {', '\n// Cộng bù 1 lần'),
    section('function cupDetailContribution(detail) {', '\nfunction readAvailability')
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

test('league stats reconcile missing legacy IDs into an existing partial ledger', () => {
  const season = {
    matchHistory: [{ id: 'legacy-match-missing-from-ledger' }],
    appliedMatchStatIds: { 'already-recorded-match': true },
    playerSeasonStats: {
      p1: {
        matches: 1, minutes: 90, goals: 1, assists: 0, ratings: [8],
        injured: 0, suspended: 0, yellowCards: 0, redCards: 0
      }
    }
  };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'legacy-match-missing-from-ledger',
    ratings: { p1: 9 },
    events: [{ type: 'goal', scorerId: 'p1' }]
  };
  const beforeStats = JSON.stringify(season.playerSeasonStats);

  assert.equal(ctx.applyDetailToPlayerStats(detail), false);
  assert.equal(JSON.stringify(season.playerSeasonStats), beforeStats);
  assert.equal(season.appliedMatchStatIds['already-recorded-match'], true);
  assert.equal(season.appliedMatchStatIds['legacy-match-missing-from-ledger'], true);
});

test('league player stats apply a new match exactly once and ignore generated-player IDs', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'league-match-2026-01',
    ratings: { p1: 8.25, p2: 7.5, 'gen-temporary': 6.5 },
    minutes: { p1: 68, p2: 22, 'gen-temporary': 90 },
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
  assert.equal(season.playerSeasonStats.p1.minutes, 68,
    'a substituted starter must receive only the minutes actually played');
  assert.equal(season.playerSeasonStats.p1.goals, 1);
  assert.equal(season.playerSeasonStats.p1.assists, 1, 'a real player still receives assist credit when the scorer is a generated filler');
  assert.equal(season.playerSeasonStats.p1.ratings[0], 8.25);
  assert.equal(season.playerSeasonStats.p2.matches, 1);
  assert.equal(season.playerSeasonStats.p2.minutes, 22,
    'a late substitute must not be credited with a full match');
  assert.equal(season.playerSeasonStats.p2.assists, 1);
  assert.equal(season.playerSeasonStats.p2.yellowCards, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, 'gen-temporary'), false);
  assert.equal(season.appliedMatchStatIds['league-match-2026-01'], true);
});


test('legacy playerId-only league goal events count for string and numeric-zero player IDs exactly once', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'legacy-player-id-only-goals',
    ratings: { p1: 8, '0': 7.5 },
    events: [
      { type: 'goal', playerId: 'p1' },
      { type: 'goal', playerId: 0 }
    ]
  };

  assert.equal(ctx.applyDetailToPlayerStats(detail), true);
  assert.equal(ctx.applyDetailToPlayerStats(detail), false);
  assert.equal(season.playerSeasonStats.p1.goals, 1);
  assert.equal(season.playerSeasonStats['0'].goals, 1);
  assert.equal(season.playerSeasonStats.p1.matches, 1);
  assert.equal(season.playerSeasonStats['0'].matches, 1);
});


test('player league statistics remain attached to the same ID across a confirmed transfer and later match', () => {
  const players = [
    { id: 'p1', name: 'Transferred Player', club: 'Alpha', matches: 5, goals: 4, assists: 2, transfers: [] },
    ...Array.from({ length: 7 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha', matches: 0, goals: 0, assists: 0
    })),
    ...Array.from({ length: 7 }, (_, index) => ({
      id: 'beta-' + index, name: 'Beta ' + index, club: 'Beta', matches: 0, goals: 0, assists: 0
    }))
  ];
  const season = {
    seasonId: '2036/37',
    matchHistory: [],
    playerSeasonStats: { p1: { matches: 5, minutes: 450, goals: 4, assists: 2, ratings: [7, 8, 8, 7, 8], injured: 0, suspended: 0, yellowCards: 0, redCards: 0 } },
    budgets: { Alpha: 100, Beta: 100 }
  };
  const ctx = leagueHarness(season);
  ctx.PLAYERS = players;
  ctx.CLUBS = [{ name: 'Alpha' }, { name: 'Beta' }];
  ctx.MK_MAX_DEALS = 5;
  ctx.managerCareerFinanceApi=()=>null;
  ctx.syncManagerCareerFinanceBudgetSeason=()=>({ok:true});
  ctx.mkSquad = club => ctx.PLAYERS.filter(player => player.club === club);
  ctx.mkClubs = () => ctx.CLUBS.map(club => club.name);
  ctx.mkStartYear = () => 2036;

  const transferSource = [
    section('function parseSeasonStartYear(seasonId) {', '\nfunction formatSeasonFromYear'),
    section('const mkSquad = c => PLAYERS.filter(p => p.club === c);', '\nfunction mkEnsureMarket()'),
    section('function mkEnsureMarket() {', '\nasync function mkGenerateProposals()')
  ].join('\n');
  vm.runInNewContext(transferSource, ctx);

  const player = players[0];
  const careerBefore = { matches: player.matches, goals: player.goals, assists: player.assists };
  const seasonBefore = JSON.stringify(season.playerSeasonStats.p1);
  const deal = ctx.mkMove(player, 'Beta', 15, 'ai-approved');

  assert.equal(deal.from, 'Alpha');
  assert.equal(deal.to, 'Beta');
  assert.equal(player.club, 'Beta');
  assert.deepEqual(careerBefore, { matches: player.matches, goals: player.goals, assists: player.assists });
  assert.equal(JSON.stringify(season.playerSeasonStats.p1), seasonBefore);

  const nextMatch = {
    id: 'after-transfer-match',
    ratings: { p1: 8.5 },
    events: [{ type: 'goal', scorerId: 'p1' }]
  };
  assert.equal(ctx.applyDetailToPlayerStats(nextMatch), true);
  assert.equal(ctx.applyDetailToPlayerStats(nextMatch), false);
  assert.equal(season.playerSeasonStats.p1.matches, 6);
  assert.equal(season.playerSeasonStats.p1.goals, 5);
  assert.equal(player.club, 'Beta');
});


test('generated goal scorers do not erase assists credited to real players', () => {
  const season = { matchHistory: [], playerSeasonStats: {} };
  const ctx = leagueHarness(season);
  const detail = {
    id: 'generated-scorer-real-assist',
    ratings: { 'real-assist': 8.2, '0': 7.8, 'gen-temporary': 6.1 },
    events: [
      { type: 'goal', scorerId: 'gen-temporary', assistId: 'real-assist' },
      { type: 'goal', playerId: 0, assistId: 'real-assist' }
    ]
  };

  assert.equal(ctx.applyDetailToPlayerStats(detail), true);
  assert.equal(ctx.applyDetailToPlayerStats(detail), false);
  assert.equal(season.playerSeasonStats['real-assist'].assists, 2);
  assert.equal(season.playerSeasonStats['real-assist'].goals, 0);
  assert.equal(season.playerSeasonStats['0'].goals, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, 'gen-temporary'), false);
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
    minutes: { p1: 63, p2: 27 },
    events: [
      { type: 'goal', scorerId: 'p1', assistId: 'p2' },
      { type: 'yellow', playerId: 'p2' }
    ]
  };

  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), true);
  assert.equal(ctx.updateCupStats('Test Cup', detail, 1), false);
  assert.equal(season.cupStats['Test Cup'].p1.matches, 1);
  assert.equal(season.cupStats['Test Cup'].p1.goals, 1);
  assert.equal(season.cupStats['Test Cup'].p1.minutes, 63);
  assert.equal(season.cupStats['Test Cup'].p2.minutes, 27);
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
    identityHelpers,
    section('function eventPlayerId(event) {', '\n// Toàn bộ trận của cầu thủ'),
    section('function ensureSeasonPlayerStats(pid) {', '\nfunction calcRatingAvg'),
    section('function addCareer(pid, field, n) {', '\n// Cộng bù 1 lần'),
    section('function cupDetailContribution(detail) {', '\nfunction readAvailability'),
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

test('knockout cup contribution ledger retains numeric player ID zero', () => {
  const ctx = knockoutHarness({ playerSeasonStats: {} }, []);
  const contribution = ctx.cupDetailContribution({
    ratings: { 0: 8 },
    events: [
      { type: 'goal', playerId: 0, minute: 10 },
      { type: 'goal', playerId: 7, assistId: 0, minute: 20 },
      { type: 'yellow', playerId: 0, minute: 30 },
      { type: 'red', playerId: 0, minute: 80 }
    ],
    minutes: { 0: 90 }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(contribution['0'])), {
    matches: 1, goals: 1, assists: 1, yellow: 1, red: 1, ratings: [8], minutes: 90
  });
});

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


test('season archive preserves complete league and ghost match history as detached snapshots', () => {
  const archiveSource = section('function createSeasonArchive(', '\nfunction getNextSeasonId');
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const context = {
    SEASON: {},
    PLAYERS: [],
    cloneFootmotValue: clone,
    window: {
      FOOTMOTSeasonHistory: {
        createArchiveSnapshot: ({ season, players }) => ({
          snapshotVersion: 1,
          seasonId: season.seasonId,
          leagues: {},
          brackets: clone(season.brackets || {}),
          matchHistory: clone(season.matchHistory || []),
          ghostHistory: clone(season.ghostHistory || []),
          playerSnapshots: clone(players || [])
        })
      }
    }
  };
  vm.runInNewContext(archiveSource + '\nthis.createSeasonArchive = createSeasonArchive;', context);

  const matches = [
    { id: 'league-archive-1', home: 'Alpha', away: 'Beta', scoreHome: 2, scoreAway: 1, events: [{ type: 'goal', scorerId: 'p1' }] }
  ];
  const ghostMatches = [
    { id: 'ghost-archive-1', club: 'Alpha', gf: 3, ga: 0 }
  ];
  const brackets = { Cup: { final: { winner: 'Alpha', detail: { id: 'cup-archive-1' } } } };

  const archive = context.createSeasonArchive('2036/37', brackets, matches, ghostMatches);
  assert.equal(archive.seasonId, '2036/37');
  assert.deepEqual(JSON.parse(JSON.stringify(archive.matchHistory)), matches);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.ghostHistory)), ghostMatches);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.brackets)), brackets);

  matches[0].scoreHome = 9;
  ghostMatches[0].gf = 10;
  brackets.Cup.final.winner = 'Beta';
  assert.equal(archive.matchHistory[0].scoreHome, 2);
  assert.equal(archive.ghostHistory[0].gf, 3);
  assert.equal(archive.brackets.Cup.final.winner, 'Alpha');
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


function standingsHarness() {
  const context = {};
  const start = source.indexOf('function applyDetailToStandings(rowH, rowA, detail) {');
  const end = source.indexOf('\nfunction ensureAppliedMatchStatIds()', start);
  assert.ok(start >= 0 && end > start, 'standings updater source markers must exist');
  vm.runInNewContext(source.slice(start, end) + '\nthis.applyDetailToStandings = applyDetailToStandings;', context);
  return context;
}

test('standings reject malformed scores before changing either team row', () => {
  const ctx = standingsHarness();
  const home = { played: 3, win: 2, draw: 0, loss: 1, gf: 5, ga: 3, form: ['W', 'W', 'L'] };
  const away = { played: 3, win: 1, draw: 0, loss: 2, gf: 3, ga: 5, form: ['L', 'L', 'W'] };
  for (const detail of [
    { scoreHome: NaN, scoreAway: 0 },
    { scoreHome: Infinity, scoreAway: 0 },
    { scoreHome: -1, scoreAway: 0 },
    { scoreHome: 1.5, scoreAway: 0 },
    { scoreHome: 1, scoreAway: 'not-a-score' },
    null
  ]) {
    const before = JSON.stringify([home, away]);
    assert.throws(
      () => ctx.applyDetailToStandings(home, away, detail),
      /Từ chối cập nhật BXH/
    );
    assert.equal(JSON.stringify([home, away]), before);
  }
});

test('standings reject malformed existing counters and same-row updates atomically', () => {
  const ctx = standingsHarness();
  const home = { played: 3, win: 2, draw: 0, loss: 1, gf: 5, ga: 3, form: ['W', 'W', 'L'] };
  const badAway = { played: 3, win: 1, draw: 0, loss: 2, gf: Infinity, ga: 5, form: ['L', 'L', 'W'] };
  const before = JSON.stringify([home, badAway]);
  assert.throws(
    () => ctx.applyDetailToStandings(home, badAway, { scoreHome: 1, scoreAway: 0 }),
    /Từ chối cập nhật BXH/
  );
  assert.equal(JSON.stringify([home, badAway]), before);
  const badFormAway = { played: 3, win: 1, draw: 0, loss: 2, gf: 3, ga: 5, form: { invalid: true } };
  const beforeBadForm = JSON.stringify([home, badFormAway]);
  assert.throws(
    () => ctx.applyDetailToStandings(home, badFormAway, { scoreHome: 2, scoreAway: 1 }),
    /Từ chối cập nhật BXH/
  );
  assert.equal(JSON.stringify([home, badFormAway]), beforeBadForm);
  assert.throws(
    () => ctx.applyDetailToStandings(home, home, { scoreHome: 1, scoreAway: 0 }),
    /Từ chối cập nhật BXH/
  );
  assert.equal(home.played, 3);
});

test('valid standings result updates both teams with consistent match and goal totals', () => {
  const ctx = standingsHarness();
  const home = { played: 3, win: 2, draw: 0, loss: 1, gf: 5, ga: 3, form: ['W', 'W', 'L'] };
  const away = { played: 3, win: 1, draw: 0, loss: 2, gf: 3, ga: 5, form: ['L', 'L', 'W'] };
  assert.doesNotThrow(() => ctx.applyDetailToStandings(home, away, { scoreHome: 2, scoreAway: 2 }));
  assert.equal(
    JSON.stringify({ played: home.played, win: home.win, draw: home.draw, loss: home.loss, gf: home.gf, ga: home.ga, form: home.form }),
    JSON.stringify({ played: 4, win: 2, draw: 1, loss: 1, gf: 7, ga: 5, form: ['W', 'W', 'L', 'D'] })
  );
  assert.equal(
    JSON.stringify({ played: away.played, win: away.win, draw: away.draw, loss: away.loss, gf: away.gf, ga: away.ga, form: away.form }),
    JSON.stringify({ played: 4, win: 1, draw: 1, loss: 2, gf: 5, ga: 7, form: ['L', 'L', 'W', 'D'] })
  );
});


test('prototype-like player IDs remain ordinary own keys in season and cup stat maps',()=>{
 const season={};
 const league=leagueHarness(season);
 const row=league.ensureSeasonPlayerStats('__proto__');
 assert.ok(row);
 assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats,'__proto__'),true);
 assert.equal(row.matches,0);
 const players=[{id:'__proto__',matches:0,goals:0,assists:0}];
 const cupSeason={};
 const cup=cupHarness(cupSeason,players);
 const contribution=cup.cupDetailContribution({
  ratings:{},
  events:[{type:'goal',team:'North FC',playerId:'__proto__',scorerId:'__proto__',assistId:null}]
 });
 assert.equal(Object.prototype.hasOwnProperty.call(contribution,'__proto__'),true);
 cup.applyCupContribution('Cup',contribution,1);
 assert.equal(Object.prototype.hasOwnProperty.call(cupSeason.cupStats.Cup,'__proto__'),true);
 assert.equal(cupSeason.cupStats.Cup['__proto__'].goals,1);
 assert.equal(players[0].goals,1);
});
