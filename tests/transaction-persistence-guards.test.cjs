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
  assert.ok(start >= 0 && end > start, 'transaction source markers must exist');
  return source.slice(start, end);
}

const identityHelpers = section('function footmotPlayerIdKey(id) {', '\nfunction getSeasonPlayerStats(pid)');

test('league phase advancement requires durable confirmation and durable rollback', () => {
  const fn = section('async function advancePhase() {', '\nfunction renderPhaseBar');
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /Phase rollback persistence/);
  assert.match(fn, /hadPhaseMap/);
  assert.doesNotMatch(fn, /await saveData\(\s*\)/);
});

test('knockout match commit and full-domain rollback both require durable confirmation', () => {
  const fn = section('async function simulateBracketMatch(round, idx) {', '\n// Tổng tỉ số');
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /PLAYERS\s*=\s*fullSnapshot\.players/);
  assert.match(fn, /CLUBS\s*=\s*fullSnapshot\.clubs/);
  assert.match(fn, /SEASON\s*=\s*fullSnapshot\.season/);
  assert.match(fn, /Bracket rollback persistence/);
  assert.doesNotMatch(fn, /await saveData\(\s*\)/);
});

function standingsResetHarness(season, clubs, saveData) {
  const alerts = [];
  const context = {
    SEASON: season,
    CLUBS: clubs,
    blockedInSandbox: () => false,
    managerCareerBlockAction: () => false,
    beginSeasonMutation: () => true,
    endSeasonMutation: () => true,
    askConfirm: async () => true,
    cloneFootmotValue: value => value == null ? value : JSON.parse(JSON.stringify(value)),
    saveData,
    renderSeason: () => {},
    alert: message => alerts.push(message),
    console
  };
  const fn = section('async function resetStandingsZero() {', '\n/* ============================================================\n   SEASON SUMMARY');
  vm.runInNewContext(fn + '\nthis.runReset = resetStandingsZero;', context);
  context.alerts = alerts;
  return context;
}

test('standings reset removes only current-season H2H results used by future predictions', async () => {
  const season = {
    seasonId: '2035/36',
    standings: { EPL: [{ rank: 1, club: 'Alpha', played: 4, win: 3, draw: 0, loss: 1, gf: 8, ga: 3, form: ['W'] }] },
    phaseSnap: { 'EPL|1': [{ club: 'Alpha' }] },
    phaseByLeague: { EPL: 2 },
    matchHistory: [{ id: 'league-now' }],
    appliedMatchStatIds: { 'league-now': true },
    ghostHistory: [{ id: 'ghost-now' }],
    playerSeasonStats: { p1: { matches: 4, goals: 3, ratings: [8] } }
  };
  const clubs = [
    { name: 'Alpha', h2h: [
      { opponent: 'Beta', scoreFor: 2, scoreAgainst: 0, season: '2035/36', round: 'Vòng 1' },
      { opponent: 'Beta', scoreFor: 0, scoreAgainst: 1, season: '2034/35', round: 'Vòng 2' },
      { opponent: 'Beta', scoreFor: 1, scoreAgainst: 1, round: 'Legacy without season' }
    ] },
    { name: 'Beta', h2h: [
      { opponent: 'Alpha', scoreFor: 0, scoreAgainst: 2, season: '2035/36', round: 'Vòng 1' },
      { opponent: 'Alpha', scoreFor: 1, scoreAgainst: 0, season: '2034/35', round: 'Vòng 2' }
    ] },
    { name: 'Gamma' }
  ];
  const ctx = standingsResetHarness(season, clubs, async () => {});
  await ctx.runReset();

  assert.equal(ctx.SEASON.matchHistory.length, 0);
  assert.equal(ctx.SEASON.ghostHistory.length, 0);
  assert.equal(ctx.SEASON.appliedMatchStatIds && Object.keys(ctx.SEASON.appliedMatchStatIds).length, 0);
  assert.equal(ctx.SEASON.playerSeasonStats && Object.keys(ctx.SEASON.playerSeasonStats).length, 0);
  assert.equal(ctx.SEASON.standings.EPL[0].played, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(clubs[0].h2h)), [
    { opponent: 'Beta', scoreFor: 0, scoreAgainst: 1, season: '2034/35', round: 'Vòng 2' },
    { opponent: 'Beta', scoreFor: 1, scoreAgainst: 1, round: 'Legacy without season' }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(clubs[1].h2h)), [
    { opponent: 'Alpha', scoreFor: 1, scoreAgainst: 0, season: '2034/35', round: 'Vòng 2' }
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(clubs[2], 'h2h'), false);
});

test('standings reset restores current-season H2H records when durable save fails', async () => {
  const season = {
    seasonId: '2035/36',
    standings: { EPL: [{ rank: 1, club: 'Alpha', played: 1, win: 1, draw: 0, loss: 0, gf: 1, ga: 0, form: ['W'] }] },
    matchHistory: [{ id: 'league-now' }],
    ghostHistory: [],
    playerSeasonStats: { p1: { matches: 1, goals: 1, ratings: [8] } }
  };
  const clubs = [
    { name: 'Alpha', h2h: [{ opponent: 'Beta', scoreFor: 1, scoreAgainst: 0, season: '2035/36' }] },
    { name: 'Beta' }
  ];
  const beforeH2H = JSON.stringify(clubs.map(club => ({
    had: Object.prototype.hasOwnProperty.call(club, 'h2h'),
    value: club.h2h
  })));
  let saves = 0;
  const ctx = standingsResetHarness(season, clubs, async () => {
    saves++;
    if (saves === 1) throw new Error('simulated durable save failure');
  });

  await ctx.runReset();

  assert.equal(saves, 2, 'failed commit must attempt a durable rollback save');
  assert.equal(JSON.stringify(clubs.map(club => ({
    had: Object.prototype.hasOwnProperty.call(club, 'h2h'),
    value: club.h2h
  }))), beforeH2H);
  assert.equal(ctx.SEASON.matchHistory.length, 1);
  assert.equal(ctx.SEASON.playerSeasonStats.p1.goals, 1);
});

test('destructive defaults and standings resets strictly persist and restore their pre-reset snapshot', () => {
  const defaults = section('async function resetDefaultData() {', '\n/* ============================================================\n   HELPERS');
  assert.match(defaults, /players:\s*cloneFootmotValue\(PLAYERS\)/);
  assert.match(defaults, /clubs:\s*cloneFootmotValue\(CLUBS\)/);
  assert.match(defaults, /season:\s*cloneFootmotValue\(SEASON\)/);
  assert.match(defaults, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(defaults, /Default data reset rollback persistence/);
  assert.doesNotMatch(defaults, /window\.footmot\.resetData/);

  const standings = section('async function resetStandingsZero()', '\n/* ============================================================\n   SEASON SUMMARY');
  assert.match(standings, /cloneFootmotValue\(SEASON\)/);
  assert.match(standings, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(standings, /Standings reset rollback persistence/);
  assert.doesNotMatch(standings, /\bsaveData\(\s*\);/);
});

test('player, club and standings edits use durable persistence with rollback', () => {
  const playerSave = section('async function savePlayer()', '\nasync function deletePlayer(id)');
  const playerDelete = section('async function deletePlayer(id)', '\n/* ============================================================\n   CRUD — CLUB MODAL');
  const clubSave = section('async function saveClub()', '\nasync function deleteClub(name)');
  const clubDelete = section('async function deleteClub(name)', '\n/* ============================================================\n   LEAGUE & TROPHY');
  const standings = section('async function saveStandings()', '\n/* ============================================================\n   BRACKET VIEW');

  for (const [name, fn] of [
    ['player save', playerSave], ['player delete', playerDelete],
    ['club save', clubSave], ['club delete', clubDelete],
    ['standings save', standings]
  ]) {
    assert.ok(fn.includes('persistMutationOrRollback'), name + ' must use the transactional save helper');
    assert.ok(fn.includes('await persistMutationOrRollback'), name + ' must wait for confirmed persistence');
    assert.doesNotMatch(fn, /\bsaveData\(\s*\);/, name + ' must not silently use a non-strict save');
  }

  assert.match(clubSave, /async function saveClub/);
  assert.match(standings, /async function saveStandings/);
  assert.ok(clubDelete.includes('SEASON?.standings'));
  assert.ok(clubDelete.includes('filter(row => row?.club !== name)'));
  assert.ok(clubDelete.includes('if (Array.isArray(rows))'));
  assert.ok(clubDelete.includes('delete SEASON.teamPowerMods[name]'));
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'deleteClub', 'saveClub', 'saveStandings'/);
  assert.doesNotMatch(syncSource, /'saveClub', 'saveStandings', 'setLeg'/);
});

test('player season statistics, ratings, positions and trait roles require durable save', () => {
  const stats = section('async function updateSeasonField(pid, field, val)', '\nfunction ratingColorClass');
  for (const name of ['updateSeasonField', 'addMatchRating', 'removeMatchRating']) {
    const start = stats.indexOf('async function ' + name + '(');
    assert.ok(start >= 0);
    const candidates = [stats.indexOf('\nasync function ', start + 1), stats.indexOf('\nfunction ', start + 1)].filter(x => x > start);
    const end = candidates.length ? Math.min(...candidates) : stats.length;
    const fn = stats.slice(start, end);
    assert.ok(fn.includes('await persistMutationOrRollback'));
    assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
  }
  const positions = section('async function setMainPos(id, pos)', '\nconst MIRROR');
  const drag = section('async function dropPlayer(ev, group)', '\n// Mùa 2035/36');
  const trait = section('async function setTraitRole(playerId, role, clubName)', '\nfunction traitDiamondHtml');
  for (const [name, fn] of [['main position', positions], ['drag/drop ordering', drag], ['trait role', trait]]) {
    assert.ok(fn.includes('await persistMutationOrRollback'), name + ' must save transactionally');
    assert.doesNotMatch(fn, /\bsaveData\(\s*\);/, name + ' must not silently save');
  }
  assert.ok(drag.includes('async function swapPlayers'));
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'updateSeasonField', 'addMatchRating', 'removeMatchRating'/);
  assert.match(syncSource, /'setMainPos', 'dropPlayer', 'swapPlayers', 'setTraitRole'/);
});

test('bracket leg selection is serialized behind the sync barrier and strictly saved', () => {
  const fn = section('async function setLeg(round, idx, v)', '\n// Dựng từng quả luân lưu');
  assert.ok(fn.includes('await persistMutationOrRollback'));
  assert.ok(fn.includes('const rollbackSnapshot = cloneFootmotValue(SEASON)'));
  assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'updateSeasonField', 'addMatchRating', 'removeMatchRating', 'setLeg'/);
  assert.doesNotMatch(syncSource, /'refreshClub', 'setLeg'/);
});

test('transfer market proposal cleanup is included in the rollback checkpoint', () => {
  const fn = section('async function mkGenerateProposals()', '\nasync function mkConfirmProposal');
  assert.ok(fn.indexOf('cloneFootmotValue(SEASON)') < fn.indexOf('mkEnsureMarket()'));
  assert.ok(fn.includes('await persistMutationOrRollback'));
});

test('direct player edit cannot persist a changed club before transfer approval', () => {
  const fn = section('const mkSaveOriginal = savePlayer;', '\nconst mkAdvanceOriginal');
  assert.ok(fn.indexOf("if (blocked) $('#pm-club').value = existing.club;") < fn.indexOf('await mkSaveOriginal.apply'));
  assert.doesNotMatch(fn, /await saveData\(\)/);
});

test('standings auto-rank and award/history mutations require confirmed storage writes', () => {
  const rank = section('async function autoRankAndSave()', '\nconst LEAGUE_SIZE');
  assert.ok(rank.includes('await persistMutationOrRollback'));
  assert.doesNotMatch(rank, /\bsaveData\(\s*\);/);

  const awardWrapper = section('const uvCloseOriginal = confirmCloseSeason;', '\n/* ----- Kỳ chuyển nhượng');
  assert.ok(awardWrapper.includes('await persistMutationOrRollback'));
  assert.ok(awardWrapper.includes('await rollbackMutationSnapshot'));

  const history = section("view.onclick=async e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;", '\nconst tab=document.createElement');
  assert.equal((history.match(/await persistMutationOrRollback/g) || []).length, 2);
  assert.doesNotMatch(history, /await saveData\(\)/);

  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(source.includes('window.fmReveal=async function(options = {})'));
  const reveal = section('window.fmReveal=async function(options = {})', '\nuvBallonHtml=function');
  assert.ok(reveal.includes('await persistMutationOrRollback'));
  assert.match(reveal, /rollbackMutationSnapshot\(rollbackSnapshot,\s*restore,/);
  const rejudge = section('window.fmRejudge=async function()', '\nuvBallonHtml=function');
  const rejudgeSnapshot = rejudge.indexOf('const rollbackSnapshot =');
  assert.ok(rejudgeSnapshot >= 0 && rejudgeSnapshot < rejudge.indexOf('delete b.frozen;'));
  assert.ok(rejudge.includes('await fmReveal({ rollbackSnapshot });'));

  const guess = section('uvPickBallon=async function(id)', '\nwindow.fmReveal=');
  assert.ok(guess.includes('await persistMutationOrRollback'));

  const offseason = section('const mkAdvanceOriginal = advancePhase;', '\nfunction uvOpen');
  assert.ok(offseason.includes('await persistMutationOrRollback'));
  assert.doesNotMatch(offseason, /await saveData\(\)/);

  const youth = section('window.fmYouth=async function()', '\nconst baseMk=mkHtml');
  assert.ok(youth.includes('await persistMutationOrRollback'));
  assert.doesNotMatch(youth, /await saveData\(\)/);
});

test('startup bracket reconciliation is transactional and rendering is read-only', () => {
  const init = section('async function init(){', '\nfunction updateStrips(){');
  assert.ok(init.indexOf('await reconcileBracketState();') >= 0);
  assert.ok(init.indexOf('await reconcileBracketState();') < init.indexOf('initFilters();'));

  const reconcile = section('async function reconcileBracketState()', '\nfunction renderBracket(){');
  assert.ok(reconcile.includes('syncBracket(bracket, key)'));
  assert.ok(reconcile.includes('return await persistMutationOrRollback'));
  assert.ok(reconcile.includes('await rollbackMutationSnapshot'));

  const render = section('function renderBracket(){', '\nasync function saveBracketTeam(');
  assert.doesNotMatch(render, /syncBracket\(|backfillCupCareer\(|backfillHonours\(|awardC1\(|saveData\(/);
});

test('C1 awards are withheld while bracket reconciliation reports an integrity warning', () => {
  const award = section('function awardC1()', '\n// Bù danh hiệu CLB');
  assert.ok(award.includes('if (!SEASON?.brackets?.[C1] || SEASON.brackets[C1].integrityWarning) return false;'));
});

test('C1 award corrections remove pre-existing and legacy-tracked honours', () => {
  const award = section('function awardC1()', '\n// Bù danh hiệu CLB');
  const season = '2035/36';
  const championTrophy = 'Vô địch C1 ' + season;
  const scorerTrophy = 'Vua phá lưới C1 ' + season;

  const makeHarness = (winner, previousAward = null) => {
    const context = {
      C1: 'Champions League',
      PLAYERS: [
        { id: 'alpha-captain', club: 'Alpha', trophies: [championTrophy] },
        { id: 'alpha-scorer', club: 'Alpha', trophies: [scorerTrophy] },
        { id: 'beta-captain', club: 'Beta', trophies: [] },
        { id: 'beta-scorer', club: 'Beta', trophies: [] }
      ],
      CLUBS: [
        { name: 'Alpha', league: { 'Champions League': [season] } },
        { name: 'Beta', league: { 'Champions League': [] } }
      ],
      SEASON: {
        c1Season: season,
        brackets: { 'Champions League': { final: { winner } } },
        cupStats: {
          'Champions League': {
            'alpha-scorer': { matches: 3, goals: 4, assists: 1, ratings: [8, 8] },
            'beta-scorer': { matches: 3, goals: 2, assists: 1, ratings: [7, 7] }
          }
        },
        c1Award: previousAward
      }
    };
    const harnessCode =
      identityHelpers + '\n' +
      'function getC1Season() { return SEASON.c1Season; }\n' +
      'function addClubHonour(name, competition, year) {' +
      ' const club = CLUBS.find(item => item.name === name);' +
      ' if (!club) return false;' +
      ' if (!club.league || typeof club.league !== "object") club.league = {};' +
      ' const years = club.league[competition] || (club.league[competition] = []);' +
      ' if (years.includes(year)) return false;' +
      ' years.push(year); years.sort(); return true; }\n' +
      award + '\nthis.runAwardC1 = awardC1;';
    vm.runInNewContext(harnessCode, context);
    return context;
  };

  // New records must include all recipients even when their trophies and the
  // club honour were already backfilled before the award routine ran.
  const current = makeHarness('Alpha');
  assert.equal(current.runAwardC1(), true);
  assert.equal(current.SEASON.c1Award.club, 'Alpha');
  assert.ok(current.SEASON.c1Award.players.some(([id, trophy]) => id === 'alpha-captain' && trophy === championTrophy));
  assert.ok(current.SEASON.c1Award.players.some(([id, trophy]) => id === 'alpha-scorer' && trophy === scorerTrophy));

  current.SEASON.brackets['Champions League'].final.winner = 'Beta';
  current.SEASON.cupStats['Champions League'] = {
    'beta-scorer': { matches: 3, goals: 5, assists: 2, ratings: [9, 9] }
  };
  assert.equal(current.runAwardC1(), true);
  assert.equal(current.CLUBS.find(club => club.name === 'Alpha').league['Champions League'].includes(season), false);
  assert.equal(current.PLAYERS.find(player => player.id === 'alpha-captain').trophies.includes(championTrophy), false);
  assert.equal(current.PLAYERS.find(player => player.id === 'alpha-scorer').trophies.includes(scorerTrophy), false);
  assert.equal(current.CLUBS.find(club => club.name === 'Beta').league['Champions League'].includes(season), true);
  assert.equal(current.PLAYERS.find(player => player.id === 'beta-captain').trophies.includes(championTrophy), true);

  // Older c1Award records may have empty players and club:null; the stable key
  // still contains enough information to reverse that old award.
  const legacyKey = JSON.stringify([season, 'Alpha', [
    ['alpha-captain', championTrophy],
    ['alpha-scorer', scorerTrophy]
  ]]);
  const legacy = makeHarness('Beta', { key: legacyKey, season, players: [], club: null });
  legacy.SEASON.cupStats['Champions League'] = {
    'beta-scorer': { matches: 3, goals: 5, assists: 2, ratings: [9, 9] }
  };
  assert.equal(legacy.runAwardC1(), true);
  assert.equal(legacy.CLUBS.find(club => club.name === 'Alpha').league['Champions League'].includes(season), false);
  assert.equal(legacy.PLAYERS.find(player => player.id === 'alpha-captain').trophies.includes(championTrophy), false);
  assert.equal(legacy.PLAYERS.find(player => player.id === 'alpha-scorer').trophies.includes(scorerTrophy), false);
});

test('unsafe bracket warnings prevent award and career backfill mutations', () => {
  const awardSource = section('function awardC1()', '\n// Bù danh hiệu CLB');
  const careerSource = section('function backfillCupCareer()', '\n// Giải mô phỏng được lưu cùng dữ liệu');
  let careerWrites = 0;
  const context = {
    C1: 'Champions League',
    SEASON: {
      cupCareerDone: false,
      brackets: {
        'Champions League': {
          integrityWarning: 'legacy match cannot be reversed safely',
          final: { winner: 'North FC' }
        }
      },
      cupStats: {
        'Champions League': {
          p1: { matches: 1, goals: 1, assists: 0, ratings: [8] }
        }
      },
      c1Award: { key: 'existing-award' }
    },
    PLAYERS: [{ id: 'p1', club: 'North FC', trophies: ['existing trophy'] }],
    CLUBS: [{ name: 'North FC', league: { 'Champions League': ['2035/36'] } }],
    addCareer() { careerWrites++; }
  };
  const before = JSON.stringify({
    season: context.SEASON,
    players: context.PLAYERS,
    clubs: context.CLUBS
  });
  const awardC1 = vm.runInNewContext('(' + awardSource + ')', context);
  const backfillCupCareer = vm.runInNewContext('(' + careerSource + ')', context);

  assert.equal(awardC1(), false);
  assert.equal(backfillCupCareer(), false);
  assert.equal(careerWrites, 0);
  assert.equal(context.SEASON.cupCareerDone, false);
  assert.equal(JSON.stringify({
    season: context.SEASON,
    players: context.PLAYERS,
    clubs: context.CLUBS
  }), before);
});

test('club tactical changes wait for durable persistence and restore on failure', () => {
  const fn = section('async function setTactic(name, el)', '\nfunction tacticDesc');
  assert.ok(fn.includes('const rollbackSnapshot = cloneFootmotValue(CLUBS)'));
  assert.ok(fn.includes('await persistMutationOrRollback'));
  assert.ok(fn.includes('Không thể lưu chiến thuật CLB'));
  assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'pickBracketWinner', 'setTactic'/);
});

test('bracket rendering is read-only and reconciliation persists inside startup transaction', () => {
  const render = section('function renderBracket(){', '\nasync function saveBracketTeam(');
  assert.doesNotMatch(render, /saveData\(|syncBracket\(|backfillCupCareer\(|backfillHonours\(|awardC1\(/);

  const reconcile = section('async function reconcileBracketState()', '\nfunction renderBracket(){');
  assert.ok(reconcile.includes('syncBracket(bracket, key)'));
  assert.ok(reconcile.includes('backfillCupCareer()'));
  const careerBackfill = section('function backfillCupCareer()', '\n// Giải mô phỏng được lưu cùng dữ liệu');
  assert.ok(careerBackfill.includes('if (Object.values(SEASON.brackets || {}).some(br => br?.integrityWarning)) return false;'));
  assert.ok(reconcile.includes('backfillHonours()'));
  assert.ok(reconcile.includes('awardC1()'));
  assert.ok(reconcile.includes('await persistMutationOrRollback'));

  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const init = source.slice(source.indexOf('async function init()'), source.indexOf('\nfunction updateStrips'));
  assert.ok(init.includes('await reconcileBracketState()'));
});

test('knockout match save commits award changes and restores the full domain snapshot on failure', () => {
  const fn = section('async function simulateBracketMatch(', '\n// Tổng tỉ số');
  assert.ok(fn.includes('const fullSnapshot = { players: cloneFootmotValue(PLAYERS), clubs: cloneFootmotValue(CLUBS), season: cloneFootmotValue(SEASON) }'));
  assert.ok(fn.includes('if (!inSandbox()) awardC1()'));
  assert.ok(fn.includes('PLAYERS = fullSnapshot.players'));
  assert.ok(fn.includes('CLUBS = fullSnapshot.clubs'));
  assert.ok(fn.includes('SEASON = fullSnapshot.season'));
});

test('bracket participant and winner edits persist with full match-effect rollback', () => {
  const bracket = section('async function saveBracketTeam()', '\n/* ============================================================\n   SEASON SIMULATION ENGINE');
  for (const name of ['saveBracketTeam', 'clearBracketTeam', 'pickBracketWinner']) {
    const start = bracket.indexOf('async function ' + name + '(');
    assert.ok(start >= 0, name + ' must be asynchronous');
    const candidates = [bracket.indexOf('\nasync function ', start + 1), bracket.indexOf('\nfunction ', start + 1)].filter(x => x > start);
    const end = candidates.length ? Math.min(...candidates) : bracket.length;
    const fn = bracket.slice(start, end);
    assert.ok(fn.includes('players: cloneFootmotValue(PLAYERS)'));
    assert.ok(fn.includes('season: cloneFootmotValue(SEASON)'));
    assert.ok(fn.includes('await persistMutationOrRollback'));
    assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
  }
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'saveBracketTeam', 'clearBracketTeam', 'pickBracketWinner'/);
});

test('transfer handlers restore snapshots when match processing throws before persistence', () => {
  const transfers = section('async function mkConfirmProposal(id)', '\nfunction mkHtml(');
  assert.ok(transfers.includes('let rollbackSnapshot = null'));
  assert.ok(transfers.includes('await rollbackMutationSnapshot'));
  assert.ok(transfers.includes('Không thể hoàn tất thương vụ đã xác nhận'));
  assert.ok(transfers.includes('Không thể hoàn tất giao dịch chuyển nhượng'));
  const helper = section('async function rollbackMutationSnapshot(', '\nasync function persistMutationOrRollback');
  assert.ok(helper.includes('await saveData({ strict:true })'));
  assert.ok(helper.includes('durable rollback failed'));
});

test('transfer proposal generation, approval, rejection and manual deals roll back on save failure', () => {
  const transfers = section('async function mkGenerateProposals()', '\nfunction mkHtml(');
  for (const name of ['mkGenerateProposals', 'mkConfirmProposal', 'mkRejectProposal', 'mkManual']) {
    const start = transfers.indexOf('async function ' + name + '(');
    assert.ok(start >= 0, name + ' must remain asynchronous');
    const candidates = [transfers.indexOf('\nasync function ', start + 1), transfers.indexOf('\nfunction ', start + 1)].filter(x => x > start);
    const end = candidates.length ? Math.min(...candidates) : transfers.length;
    const fn = transfers.slice(start, end);
    assert.ok(fn.includes('persistMutationOrRollback'), name + ' must use rollback persistence');
    assert.ok(fn.includes('await persistMutationOrRollback'), name + ' must await persistence confirmation');
    assert.doesNotMatch(fn, /\bsaveData\(\s*\)/, name + ' must not use non-strict persistence');
  }
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'confirmDeleteAndChangeSeason', 'mkGenerateProposals'/);
  assert.doesNotMatch(syncSource, /'mkGenerateProposals', 'autoRankCurrentLeague'/);
});

test('data export refuses to create a file when latest state cannot be saved', () => {
  const fn = section('async function exportData() {', '\nfunction cupHeaderHtml');
  assert.ok(fn.includes('await saveData({ strict:true });'));
  assert.ok(fn.includes('chưa tạo file xuất'));
  assert.doesNotMatch(fn, /await saveData\(\s*\)/);
});

test('season-date edits and under-age deletions strictly persist and can roll back', () => {
  const fn = section('async function applyChangeSeason()', '\n/* ============================================================\n   HOME DASHBOARD RENDER');
  assert.ok(fn.includes('async function confirmDeleteAndChangeSeason()'));
  assert.ok(fn.includes('players: cloneFootmotValue(PLAYERS)'));
  assert.ok(fn.includes('season: cloneFootmotValue(SEASON)'));
  assert.equal((fn.match(/await saveData\(\{ strict:true \}\)/g) || []).length, 4);
  assert.ok(fn.includes('Season date change rollback persistence'));
  assert.ok(fn.includes('Under-age player removal rollback persistence'));
  assert.doesNotMatch(fn, /saveData\(\s*\);/);

  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'applyChangeSeason', 'confirmDeleteAndChangeSeason'/);
  assert.doesNotMatch(syncSource, /'saveClub', 'saveStandings', 'applyChangeSeason'/);
});

test('sandbox entry and exit strictly persist and can restore the previous sandbox snapshot', () => {
  const sandbox = section('async function openSandbox()', '\nfunction blockedInSandbox');
  assert.ok(sandbox.includes('const rollbackSnapshot = cloneFootmotValue(SEASON);'));
  assert.ok(sandbox.includes("await saveData({ strict:true });"));
  assert.ok(sandbox.includes('Sandbox open rollback persistence'));
  assert.ok(sandbox.includes('Sandbox close rollback persistence'));
  assert.equal((sandbox.match(/await saveData\(\{ strict:true \}\)/g) || []).length, 4);

  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /'closeSandbox', 'openSandbox', 'simulateBracketMatch'/);
  assert.doesNotMatch(syncSource, /'confirmDeleteAndChangeSeason', 'openSandbox', 'setLeg'/);
});

test('season rollover snapshots all affected data and strictly persists commit and rollback', () => {
  const fn = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  assert.match(fn, /closeSeasonBusy/);
  assert.match(fn, /players:\s*cloneFootmotValue\(PLAYERS\)/);
  assert.match(fn, /clubs:\s*cloneFootmotValue\(CLUBS\)/);
  assert.match(fn, /season:\s*cloneFootmotValue\(SEASON\)/);
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /Season close rollback persistence/);
  assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
});


test('individual career trophy grants are idempotent across legacy and repeated season awards', () => {
  const source = section('function addPlayerTrophy(player, trophy) {', '\nfunction addClubHonour');
  const context = {};
  vm.runInNewContext(source + '\nthis.addPlayerTrophy = addPlayerTrophy;', context);

  const trophy = 'Vua phá lưới Premier League 2036/37';
  const player = {
    id: 'p1',
    trophies: [trophy, 'MVP Premier League 2035/36']
  };

  assert.equal(context.addPlayerTrophy(player, trophy), false);
  assert.equal(player.trophies.filter(item => item === trophy).length, 1);
  assert.equal(context.addPlayerTrophy(player, 'MVP Premier League 2036/37'), true);
  assert.equal(context.addPlayerTrophy(player, 'MVP Premier League 2036/37'), false);
  assert.deepEqual(player.trophies, [
    trophy,
    'MVP Premier League 2035/36',
    'MVP Premier League 2036/37'
  ]);

  const legacyPlayer = { id: 'p2', trophies: null };
  assert.equal(context.addPlayerTrophy(legacyPlayer, 'Vua kiến tạo C1 2036/37'), true);
  assert.deepEqual(Array.from(legacyPlayer.trophies), ['Vua kiến tạo C1 2036/37']);
  assert.equal(context.addPlayerTrophy(null, trophy), false);
});


test('cup individual awards use the selected player record', () => {
  const closeSeason = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  assert.ok(closeSeason.includes('addPlayerTrophy(topScorer.p,'));
  assert.ok(closeSeason.includes('addPlayerTrophy(topAssist.p,'));
  assert.ok(closeSeason.includes('addPlayerTrophy(topRating.p,'));
  assert.equal(closeSeason.includes('addPlayerTrophy(p, `Vua phá lưới ${compShort}'), false);
  assert.equal(closeSeason.includes('addPlayerTrophy(p, `Vua kiến tạo ${compShort}'), false);
  assert.equal(closeSeason.includes('addPlayerTrophy(p, `Rating TB cao nhất ${compShort}'), false);
});


test('stale transfer proposals are rejected before charging or moving a player', () => {
  const fn = section('async function mkConfirmProposal(id)', '\nfunction mkHtml(');
  const staleGuard = fn.indexOf('if (!p || p.club !== q.from)');
  const snapshot = fn.indexOf('const staleSnapshot = cloneFootmotValue(SEASON);', staleGuard);
  const staleStatus = fn.indexOf("q.status = 'stale';", staleGuard);
  const persist = fn.indexOf('await persistMutationOrRollback(', staleStatus);
  const move = fn.indexOf('mkMove(p, q.to', staleGuard);
  assert.ok(staleGuard >= 0, 'must compare the player current club with proposal origin');
  assert.ok(snapshot > staleGuard && snapshot < staleStatus, 'rollback snapshot must precede stale status mutation');
  assert.ok(staleStatus < persist && persist < move, 'stale proposal must be persisted and returned before any move');
  assert.ok(fn.includes('đã hết hiệu lực'), 'user must be told why the proposal cannot be accepted');
});
