'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function sliceBetween(startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, label + ' source markers must exist');
  return source.slice(start, end);
}

function readDefaultPlayers() {
  const marker = 'const DEFAULT_PLAYERS = ';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'default player roster marker must exist');
  const arrayStart = start + marker.length;
  const arrayEnd = source.indexOf('];', arrayStart);
  assert.ok(arrayEnd > arrayStart, 'default player roster must have a closing array');
  return JSON.parse(source.slice(arrayStart, arrayEnd + 1));
}

const DEFAULT_PLAYERS = readDefaultPlayers();
const TRAIT_CATALOGUE_SOURCE = sliceBetween(
  'const TRAITS =',
  '\n\nfunction traitIconSvg',
  'trait catalogue'
);
const TEAM_TRAIT_SOURCE = sliceBetween(
  'function getTeamTraitProfile(',
  '\n\n/* ============================================================\n   DỮ LIỆU GỐC',
  'team trait profile'
);
const PLAYER_PICKER_SOURCE = sliceBetween(
  'function pickScorerWeighted(',
  '\n/* ============================================================\n   INJURY / SUSPENSION',
  'weighted player picker'
);
const POWER_SOURCE = sliceBetween(
  'const starTier =',
  'function samplePoisson(',
  'team power functions'
);
const AVAILABLE_POOL_SOURCE = sliceBetween(
  'function getClubAvailablePool(clubName, options = {}) {',
  '\nfunction tickUnavailableForMatch',
  'available player pool'
);
const TACTICS_SOURCE = sliceBetween(
  'const TACTICS = {',
  'const TACTIC_DEFAULTS =',
  'tactic catalogue'
);
const TACTIC_COUNTER_SOURCE = sliceBetween(
  'const TACTIC_COUNTERS =',
  '\nfunction tacticMinute',
  'tactic counter and factor'
);
const GET_TACTIC_SOURCE = sliceBetween(
  'function getTactic(name) {',
  '\n// Chỉ lưu tên chiến thuật',
  'get tactic'
);
const TACTIC_DESCRIPTION_SOURCE = sliceBetween(
  'function tacticDesc(key) {',
  '\n// Hệ số bàn thắng',
  'tactic description'
);
const STRONGEST_ELEVEN_SOURCE = sliceBetween(
  'function strongestEleven(pool) {',
  '\nfunction buildPlayingPool',
  'strongest eleven'
);

function makeRandom(seed) {
  let state = seed >>> 0 || 0x6d2b79f5;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function makeTraitContext(players) {
  const context = {
    PLAYERS: players,
    SEASON: { playerSeasonStats: Object.create(null) },
    Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    normClub: value => String(value || '').trim().toLowerCase(),
    roleOf: player => /^(GK|CB|LB|RB|CDM)/.test(player?.position || '') ? 'def' : 'atk',
    seasonGoals: () => 0
  };
  vm.runInNewContext(
    TRAIT_CATALOGUE_SOURCE + '\n' +
    TEAM_TRAIT_SOURCE + '\n' +
    PLAYER_PICKER_SOURCE + '\n' +
    'this.getTeamTraitProfile = getTeamTraitProfile;' +
    'this.pickScorerWeighted = pickScorerWeighted;',
    context
  );
  return context;
}

function makePowerContext(players) {
  const context = {
    PLAYERS: players,
    CLUBS: [{ name: 'Test FC', tprOffset: 0 }],
    SEASON: { teamPowerMods: Object.create(null) },
    posList: position => String(position || '').split('/').filter(Boolean)
  };
  vm.runInNewContext(
    POWER_SOURCE + '\n' +
    'this.bestRatedXI = bestRatedXI;' +
    'this.starsFromPlayers = starsFromPlayers;' +
    'this.computeBasePowerRating = computeBasePowerRating;' +
    'this.computeMatchPowerRating = computeMatchPowerRating;' +
    'this.getTeamPowerRating = getTeamPowerRating;' +
    'this.starTier = starTier;',
    context
  );
  return context;
}

test('saved trait assignment and removal are read dynamically by the match trait profile', () => {
  const presser = { id: 'p1', name: 'Presser', club: 'Away FC', position: 'CB', ovr: 87, status: 'Trụ cột', trait: '' };
  const resistant = { id: 'p2', name: 'Resistant', club: 'Home FC', position: 'CM', ovr: 88, status: 'Siêu sao', trait: '' };
  const home = [resistant];
  const away = [presser];
  const context = makeTraitContext([...home, ...away]);

  assert.equal(context.getTeamTraitProfile('Home FC', 'Away FC', home, away).oppHasPress, false);

  // This is the same in-memory mutation performed by savePlayer before persistence.
  presser.trait = 'Áp đảo';
  let profile = context.getTeamTraitProfile('Home FC', 'Away FC', home, away);
  assert.equal(profile.oppHasPress, true);

  resistant.trait = 'Thánh thoát pressing';
  profile = context.getTeamTraitProfile('Home FC', 'Away FC', home, away);
  assert.equal(profile.activeTraits.some(row => row.player.id === 'p2'), true);

  presser.trait = '';
  resistant.trait = '';
  profile = context.getTeamTraitProfile('Home FC', 'Away FC', home, away);
  assert.equal(profile.oppHasPress, false);
  assert.equal(profile.activeTraits.length, 0);
});

test('adding or removing Thánh thoát pressing changes assist selection immediately for any eligible player', () => {
  const resistant = { id: 'res', name: 'Resistant', club: 'Home FC', position: 'CAM', ovr: 86, status: 'Đội một', trait: '' };
  const ordinary = { id: 'ord', name: 'Ordinary', club: 'Home FC', position: 'CAM', ovr: 86, status: 'Đội một', trait: '' };
  const context = makeTraitContext([resistant, ordinary]);

  const countResistantSelections = (trait, underPressure) => {
    resistant.trait = trait;
    context.Math = Object.assign(Object.create(Math), { random: makeRandom(0x51a7cafe) });
    let selected = 0;
    for (let i = 0; i < 16000; i++) {
      if (context.pickScorerWeighted([resistant, ordinary], 'assist', underPressure).id === 'res') selected++;
    }
    return selected;
  };

  const withoutTrait = countResistantSelections('', true);
  const withTrait = countResistantSelections('Thánh thoát pressing', true);
  const afterRemoval = countResistantSelections('', true);
  const traitWithoutPress = countResistantSelections('Thánh thoát pressing', false);

  assert.ok(withTrait > withoutTrait + 150,
    'a newly assigned press-resistance trait should improve relative assist selection under pressure');
  assert.equal(afterRemoval, withoutTrait,
    'removing the trait should immediately restore ordinary assist weighting');
  assert.equal(traitWithoutPress, withoutTrait,
    'the press-resistance modifier should be conditional on actually facing Áp đảo');
});

test('Bậc thầy chạy chỗ uses its registered assist trait in the weighted assister allocator', () => {
  const runner = { id: 'runner', name: 'Runner', club: 'Home FC', position: 'CAM', ovr: 86, status: 'Đội một', trait: '' };
  const ordinary = { id: 'ordinary', name: 'Ordinary', club: 'Home FC', position: 'CAM', ovr: 86, status: 'Đội một', trait: '' };
  const context = makeTraitContext([runner, ordinary]);
  const selections = trait => {
    runner.trait = trait;
    context.Math = Object.assign(Object.create(Math), { random: makeRandom(0x27a4b13d) });
    let count = 0;
    for (let i = 0; i < 16000; i++) {
      if (context.pickScorerWeighted([runner, ordinary], 'assist', false).id === 'runner') count++;
    }
    return count;
  };
  const baseline = selections('');
  const withRunnerTrait = selections('Bậc thầy chạy chỗ');
  const afterRemoval = selections('');

  assert.ok(withRunnerTrait > baseline + 600,
    'the runner trait should receive a meaningful assist-selection advantage');
  assert.equal(afterRemoval, baseline,
    'removing the runner trait should restore the ordinary assist-selection weight');
});

test('default roster trait audit has no unknown trait labels and reports elite players needing review', () => {
  const context = {};
  vm.runInNewContext(TRAIT_CATALOGUE_SOURCE + '\nthis.TRAITS = TRAITS;', context);
  const registered = Object.keys(context.TRAITS);
  const unknown = DEFAULT_PLAYERS.filter(player => player.trait && !registered.includes(player.trait));
  const elite = DEFAULT_PLAYERS.filter(player => Number(player.ovr) >= 88);
  const missingEliteSignal = elite.filter(player => player.status !== 'Siêu sao' && !player.trait);

  assert.equal(registered.length, 16, 'all 16 supported player traits should be registered');
  assert.equal(unknown.length, 0, 'every saved player trait should exist in the match trait catalogue');

  console.log('[elite-roster-audit] ' + JSON.stringify({
    players: DEFAULT_PLAYERS.length,
    registeredTraits: registered.length,
    assignedTraitPlayers: DEFAULT_PLAYERS.filter(player => Boolean(player.trait)).length,
    highOvrAtLeast88: elite.length,
    highOvrWithSuperstarStatusOrTrait: elite.length - missingEliteSignal.length,
    needsReview: missingEliteSignal.map(player => ({
      name: player.name, club: player.club, ovr: player.ovr,
      status: player.status, position: player.position
    }))
  }));
});

test('elite-star selection ranks the best two outfield players after reserving the goalkeeper slot', () => {
  const players = [
    { id: 'keeper', name: 'Keeper', club: 'Test FC', position: 'GK', ovr: 70, status: 'Đội một' },
    ...[90, 89, 88, 87, 86, 85, 84, 83, 82, 81, 80].map((ovr, index) => ({
      id: 'out-' + index, name: 'Outfield ' + index, club: 'Test FC',
      position: index === 0 ? 'ST' : 'CM', ovr, status: 'Trụ cột'
    }))
  ];
  const context = makePowerContext(players);
  const xi = context.bestRatedXI(players);
  const stars = context.starsFromPlayers(xi);

  assert.equal(xi.length, 11);
  assert.equal(xi[0].id, 'keeper', 'the goalkeeper should remain in the XI');
  assert.deepEqual(Array.from(stars, player => player.id), ['out-0', 'out-1'],
    'the top two outfield stars must be selected, not goalkeeper plus one outfielder');
});

test('team power ratings update for both clubs after a player transfer', () => {
  const alpha = [
    { id: 'alpha-gk', name: 'Alpha GK', club: 'Alpha FC', position: 'GK', ovr: 80, status: 'Trụ cột' },
    ...Array.from({ length: 9 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha FC',
      position: 'CM', ovr: 85, status: 'Trụ cột'
    })),
    { id: 'transferred-star', name: 'Transferred Star', club: 'Alpha FC', position: 'ST', ovr: 94, status: 'Siêu sao' }
  ];
  const beta = [
    { id: 'beta-gk', name: 'Beta GK', club: 'Beta FC', position: 'GK', ovr: 77, status: 'Trụ cột' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'beta-' + index, name: 'Beta ' + index, club: 'Beta FC',
      position: 'CM', ovr: 75, status: 'Trụ cột'
    }))
  ];
  const context = makePowerContext([...alpha, ...beta]);
  context.CLUBS = [
    { name: 'Alpha FC', tprOffset: 0 },
    { name: 'Beta FC', tprOffset: 0 }
  ];

  const alphaBefore = context.getTeamPowerRating('Alpha FC');
  const betaBefore = context.getTeamPowerRating('Beta FC');
  alpha.find(player => player.id === 'transferred-star').club = 'Beta FC';
  const alphaAfter = context.getTeamPowerRating('Alpha FC');
  const betaAfter = context.getTeamPowerRating('Beta FC');

  assert.ok(alphaAfter < alphaBefore, 'the selling club should lose the transferred player contribution');
  assert.ok(betaAfter > betaBefore, 'the receiving club should gain the transferred player contribution');
});

test('team OVR and match OVR use the same best-rated XI and always include an available goalkeeper', () => {
  const players = [
    { id: 'keeper', name: 'Keeper', club: 'Test FC', position: 'GK', ovr: 70, status: 'Đội một' },
    ...[90, 89, 88, 87, 86, 85, 84, 83, 82, 81, 80].map((ovr, index) => ({
      id: 'out-' + index, name: 'Outfield ' + index, club: 'Test FC',
      position: index === 0 ? 'ST' : 'CM', ovr, status: 'Đội một'
    }))
  ];
  const context = makePowerContext(players);
  const xi = context.bestRatedXI(players);

  assert.equal(xi.length, 11);
  assert.equal(xi.filter(player => player.position === 'GK').length, 1);
  assert.equal(xi.some(player => player.id === 'out-10'), false,
    'the lowest-rated outfielder should be the one omitted to keep the goalkeeper');

  const teamRating = context.getTeamPowerRating('Test FC');
  const matchRating = context.computeMatchPowerRating('Test FC', players);
  assert.equal(teamRating, matchRating,
    'the displayed registered-team rating and the full-availability match baseline should share one XI rule');

  players.find(player => player.id === 'out-0').ovr = 95;
  const improvedRating = context.getTeamPowerRating('Test FC');
  assert.ok(improvedRating > teamRating,
    'editing a player OVR should change the team rating without a cache refresh');
  assert.equal(context.computeMatchPowerRating('Test FC', players), improvedRating);

  const unavailableStar = players.filter(player => player.id !== 'out-0');
  assert.ok(context.computeMatchPowerRating('Test FC', unavailableStar) < improvedRating,
    'an unavailable star should not continue boosting the in-match OVR');
});

test('available match pools create a temporary goalkeeper when the registered goalkeeper is unavailable', () => {
  const players = [
    { id: 'keeper', name: 'Keeper', club: 'Test FC', position: 'GK', ovr: 84 },
    ...Array.from({ length: 11 }, (_, index) => ({
      id: 'field-' + index, name: 'Field ' + index, club: 'Test FC',
      position: index === 0 ? 'ST' : 'CM', ovr: 80
    }))
  ];
  const stats = { keeper: { injured: 2, suspended: 0 } };
  const context = {
    PLAYERS: players,
    ensureSeasonPlayerStats: id => stats[String(id)] || { injured: 0, suspended: 0 }
  };
  vm.runInNewContext(AVAILABLE_POOL_SOURCE + '\nthis.getClubAvailablePool = getClubAvailablePool;', context);

  const result = context.getClubAvailablePool('Test FC');
  const keepers = result.available.filter(player => /^GK/i.test(player.position || ''));
  const emergency = result.available.find(player => String(player.id).includes('-emergency-'));

  assert.equal(result.unavailable[0].id, 'keeper');
  assert.equal(keepers.length, 1, 'an outfield-heavy roster must not be allowed to play with no goalkeeper');
  assert.ok(emergency && /^GK/.test(emergency.position));
  assert.equal(emergency.ovr, 66);
  assert.equal(players.length, 12, 'the generated goalkeeper must not be inserted into the saved roster');
});

test('emergency replacements do not add a second goalkeeper when a keeper is already available', () => {
  const players = [
    { id: 'keeper', name: 'Keeper', club: 'Test FC', position: 'GK', ovr: 84 },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'field-' + index, name: 'Field ' + index, club: 'Test FC', position: 'CM', ovr: 80
    }))
  ];
  const stats = Object.create(null);
  for (let index = 0; index < 5; index++) stats['field-' + index] = { injured: 1, suspended: 0 };
  const context = {
    PLAYERS: players,
    ensureSeasonPlayerStats: id => stats[String(id)] || { injured: 0, suspended: 0 }
  };
  vm.runInNewContext(AVAILABLE_POOL_SOURCE + '\nthis.getClubAvailablePool = getClubAvailablePool;', context);

  const result = context.getClubAvailablePool('Test FC');
  assert.equal(result.available.length, 7);
  assert.equal(result.available.filter(player => /^GK/i.test(player.position || '')).length, 1);
  const emergency = result.available.find(player => String(player.id).includes('-emergency-'));
  assert.equal(emergency.position, 'CB',
    'when a goalkeeper is available, the emergency slot should fill an outfield position');
});

test('tactic changes are read dynamically and alter match goal multipliers', () => {
  const context = {
    CLUBS: [{ name: 'Test FC', tactic: 'press' }],
    PLAYERS: []
  };
  vm.runInNewContext(
    TACTICS_SOURCE + '\n' +
    GET_TACTIC_SOURCE + '\n' +
    TACTIC_COUNTER_SOURCE + '\n' +
    'this.getTactic = getTactic;' +
    'this.tacticFactor = tacticFactor;' +
    'this.TACTICS = TACTICS;',
    context
  );

  const initial = context.getTactic('Test FC');
  const initialFactor = context.tacticFactor(initial, 'possession');
  context.CLUBS[0].tactic = 'counter';
  const changed = context.getTactic('Test FC');
  const changedFactor = context.tacticFactor(changed, 'possession');

  assert.equal(initial, 'press');
  assert.equal(changed, 'counter');
  assert.notEqual(changedFactor, initialFactor,
    'a changed persisted tactic should affect the next match multiplier');
  assert.equal(Object.keys(context.TACTICS).length, 6);
});

test('saved manager formations now drive league and knockout XI selection and are recorded in match details', () => {
  const managerStart = source.indexOf('<!-- FOOTMOT 2.0 · GĐ5: Manager');
  const managerEnd = source.indexOf('<!-- FOOTMOT 2.0 · GĐ6:', managerStart);
  assert.ok(managerStart >= 0 && managerEnd > managerStart,
    'the manager formation module should remain present');
  const managerSource = source.slice(managerStart, managerEnd);
  const lineupSource = sliceBetween(
    'function getClubMatchLineup(',
    '\nfunction buildPlayingPool',
    'shared matchday lineup selector'
  );
  const leagueMatch = sliceBetween(
    'function simulateMatchDetail(',
    '\nfunction simulateGhostMatchForClub',
    'league match'
  );
  const knockoutMatch = sliceBetween(
    'function simulateKnockoutMatch(',
    '\nfunction simulateKnockoutMatchStaged',
    'knockout match'
  );

  assert.ok(managerSource.includes("const KEY='footmot-squads-v1'"));
  assert.ok(managerSource.includes("const F={"));
  assert.ok(managerSource.includes("localStorage.setItem(KEY,JSON.stringify(s))"));
  assert.ok(lineupSource.includes('footmot-squads-v1'));
  assert.ok(lineupSource.includes('engine.selectStartingXI'));
  assert.ok(lineupSource.includes('selected.bench = selected.bench.filter'));

  assert.ok(leagueMatch.includes('getClubMatchLineup(homeClub, homeStatus.available)'));
  assert.ok(leagueMatch.includes('getClubMatchLineup(awayClub, awayStatus.available)'));
  assert.ok(leagueMatch.includes('runSubstitutionEngine'));
  assert.ok(leagueMatch.includes('formation: { home: homeLineup.formation, away: awayLineup.formation }'));

  assert.ok(knockoutMatch.includes('getClubMatchLineup(homeClub, homeAvail)'));
  assert.ok(knockoutMatch.includes('getClubMatchLineup(awayClub, awayAvail)'));
  assert.ok(knockoutMatch.includes('runSubstitutionEngine'));
  assert.ok(knockoutMatch.includes('formation: { home: homeLineup.formation, away: awayLineup.formation }'));

  console.log('[formation-audit] ' + JSON.stringify({
    availableManagerFormations: ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '3-4-3', '4-1-4-1'],
    leagueUsesSavedXI: true,
    knockoutUsesSavedXI: true,
    substitutions: 'shared injury, red-card and score-aware engine'
  }));
});
