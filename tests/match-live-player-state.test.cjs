'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function sliceBetween(startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, label + ' source markers must exist');
  return source.slice(start, end);
}

function traitHarness(players) {
  const traitSource = sliceBetween(
    'function getTeamTraitProfile(',
    '/* ============================================================\n   DỮ LIỆU GỐC',
    'trait profile'
  );
  const context = {
    PLAYERS: players,
    SEASON: { playerSeasonStats: Object.create(null) },
    normClub: value => String(value || '').trim().toLowerCase(),
    roleOf: player => /^(GK|CB|LB|RB|CDM)/.test(player?.position || '') ? 'def' : 'atk',
    TRAITS: {
      'Áp đảo': { key: 'press', bonus: { press: 1.4 } },
      'Thánh thoát pressing': { key: 'press-resist', bonus: { win: 0.2 } },
      'Nhạc trưởng': { key: 'playmaker', bonus: { win: 0.8, assist: 4.7 } },
      'Bậc thầy chạy chỗ': { key: 'runner', bonus: { assist: 4, goal: 3 } }
    }
  };
  vm.runInNewContext(traitSource, context);
  return context;
}

function pickerHarness(randomValue = 0.52) {
  const pickerSource = sliceBetween(
    'function pickScorerWeighted(',
    '\n/* ============================================================\n   INJURY / SUSPENSION',
    'weighted player picker'
  );
  const math = Object.assign(Object.create(Math), { random: () => randomValue });
  const context = {
    Math: math,
    SEASON: { playerSeasonStats: Object.create(null) }
  };
  vm.runInNewContext(
    'const seasonGoals = p => Number(SEASON.playerSeasonStats[p.id]?.goals || 0);\n' +
    pickerSource + '\npickScorerWeighted;',
    context
  );
  return context.pickScorerWeighted;
}

function powerHarness(players, clubs = [{ name: 'North FC' }]) {
  const powerSource = sliceBetween(
    'const starTier =',
    '\n// Keep caller-supplied form/swing adjustments',
    'team power rating'
  );
  const context = { PLAYERS: players, CLUBS: clubs, SEASON: { teamPowerMods: {} } };
  vm.runInNewContext(powerSource + '\ngetTeamPowerRating; computeMatchPowerRating;', context);
  return context;
}

test('adding and removing a trait is reflected by the next live team-trait calculation', () => {
  const players = [
    { id: 'press', name: 'Press player', club: 'Away FC', position: 'ST', trait: '' },
    { id: 'resist', name: 'Resistant player', club: 'Home FC', position: 'CAM', trait: '' },
    { id: 'mate', name: 'Teammate', club: 'Home FC', position: 'CM', trait: '' }
  ];
  const context = traitHarness(players);

  assert.equal(context.getTeamTraitProfile('Home FC', 'Away FC').oppHasPress, false);
  assert.equal(context.getTeamTraitProfile('Home FC', 'Away FC').activeTraits.length, 0);

  players[0].trait = 'Áp đảo';
  players[1].trait = 'Thánh thoát pressing';
  const afterAssign = context.getTeamTraitProfile('Home FC', 'Away FC');
  assert.equal(afterAssign.oppHasPress, true);
  assert.deepEqual(Array.from(afterAssign.activeTraits, row => row.player.id), ['resist']);

  players[0].trait = '';
  players[1].trait = '';
  const afterRemove = context.getTeamTraitProfile('Home FC', 'Away FC');
  assert.equal(afterRemove.oppHasPress, false);
  assert.equal(afterRemove.activeTraits.length, 0);
});

test('player status and OVR edits change weighted event allocation on the next picker call', () => {
  const players = [
    { id: 'first', position: 'CM', ovr: 82, status: 'Trụ cột', trait: '' },
    { id: 'second', position: 'CM', ovr: 82, status: 'Trụ cột', trait: '' }
  ];
  const pick = pickerHarness(0.52);

  assert.equal(pick(players, 'goal').id, 'second',
    'equal players should fall on the second player at this deterministic threshold');

  players[0].status = 'Siêu sao';
  assert.equal(pick(players, 'goal').id, 'first',
    'the superstar status multiplier should be read from the current player object');

  players[0].status = 'Trụ cột';
  players[0].ovr = 86;
  assert.equal(pick(players, 'goal').id, 'first',
    'the OVR exponent should be recalculated from the current player object');
});

test('registered and match-eligible team power ratings recalculate after OVR edits', () => {
  const players = Array.from({ length: 12 }, (_, index) => ({
    id: 'p' + index,
    name: 'Player ' + index,
    club: 'North FC',
    position: index === 0 ? 'GK' : 'CM',
    ovr: 80,
    status: 'Trụ cột',
    trait: ''
  }));
  const context = powerHarness(players);
  const registeredBefore = context.getTeamPowerRating('North FC');
  const matchBefore = context.computeMatchPowerRating('North FC', players.slice(0, 11));

  players[11].ovr = 92;
  const registeredAfter = context.getTeamPowerRating('North FC');
  const matchAfter = context.computeMatchPowerRating('North FC', players.slice(0, 11).concat(players[11]));

  assert.ok(registeredAfter > registeredBefore,
    'registered team rating should reflect an OVR edit without a stale cache');
  assert.ok(matchAfter > matchBefore,
    'match rating should reflect the updated eligible top-11 pool');
});

test('player editor persists trait, status and OVR on the same roster record for later matches', () => {
  const saveSource = sliceBetween(
    'async function savePlayer(){',
    '\nfunction deletePlayer(',
    'player editor save'
  );
  assert.match(saveSource, /Object\.assign\(p, \{[^}]*ovr, [^}]*status, trait,/s,
    'editing a player should update OVR, status and trait on the live PLAYERS object');
  assert.match(saveSource, /persistMutationOrRollback\(/,
    'the edited player state should be persisted before the editor closes');
  assert.match(saveSource, /snapshot => \{ PLAYERS = snapshot\.players; \}/,
    'failed persistence should restore the previous player roster');
});

test('tactical style affects match scoring, while formation shape remains presentation metadata', () => {
  const tacticStart = source.indexOf('const TACTICS = {');
  const tacticEnd = source.indexOf('\nconst TACTIC_DEFAULTS', tacticStart);
  const factorStart = source.indexOf('function tacticFactor(');
  const factorEnd = source.indexOf('\nfunction tacticMinute', factorStart);
  const scoreStart = source.indexOf('function simulateScore(');
  const scoreEnd = source.indexOf('\n/* ============================================================', scoreStart);
  assert.ok(tacticStart >= 0 && tacticEnd > tacticStart);
  assert.ok(factorStart >= 0 && factorEnd > factorStart);
  assert.ok(scoreStart >= 0 && scoreEnd > scoreStart);

  const tacticsSource = source.slice(tacticStart, tacticEnd);
  const factorSource = source.slice(factorStart, factorEnd);
  const scoreSource = source.slice(scoreStart, scoreEnd);

  assert.match(tacticsSource, /shape:\s*'4-3-3'/);
  assert.match(tacticsSource, /shape:\s*'3-5-2'/);
  assert.match(factorSource, /TACTICS\[a\]\.atk \* TACTICS\[b\]\.con/);
  assert.match(scoreSource, /tacticFactor\(opts\.tacticA, opts\.tacticB\)/);
  assert.doesNotMatch(scoreSource, /\.shape\b/,
    'current match-score calculation does not use the displayed formation shape');
});
