'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function sourceBlock(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'expected production source markers to exist');
  return source.slice(start, end);
}

const emergencyHelperSource = sourceBlock(
  'function addEmergencyMatchPlayers(clubName, allPlayers, availablePlayers, minimumPlayers = 7) {',
  '\nfunction getClubAvailablePool(clubName) {'
);
const availabilitySource = emergencyHelperSource + '\n' + sourceBlock(
  'function buildKnockoutAvailablePool(clubName) {',
  '\n// Chia sự kiện phụ'
);
const leagueAvailabilitySource = emergencyHelperSource + '\n' + sourceBlock(
  'function getClubAvailablePool(clubName) {',
  '\nfunction tickUnavailableForMatch'
);

function leagueAvailabilityHarness(roster, stats) {
  const context = {
    PLAYERS: roster.map(player => ({ ...player })),
    ensureSeasonPlayerStats: id => stats[String(id)] || {}
  };
  vm.runInNewContext(leagueAvailabilitySource, context);
  return context;
}

test('league availability supplies an emergency goalkeeper when the registered keeper is unavailable', () => {
  const roster = Array.from({ length: 11 }, (_, index) => ({
    id: 'league-p' + index,
    name: 'League Player ' + index,
    club: 'Turino',
    position: ['GK', 'CB', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'ST', 'RW'][index],
    ovr: 84 - index,
    trait: ''
  }));
  const stats = { 'league-p0': { injured: 0, suspended: 1 } };
  const result = leagueAvailabilityHarness(roster, stats).getClubAvailablePool('Turino');

  assert.equal(result.unavailable.length, 1);
  assert.equal(result.available.length, 11);
  assert.equal(result.emergencyCount, 1);
  assert.ok(result.available.some(player => player.emergencyReplacement && player.position === 'GK'));
  assert.equal(result.available.some(player => player.id === 'league-p0'), false);
});

function availabilityHarness(roster, stats) {
  const context = {
    getSquad: () => roster.map(player => ({ ...player })),
    ensureSeasonPlayerStats: id => stats[String(id)] || null
  };
  vm.runInNewContext(availabilitySource, context);
  return context;
}

test('knockout availability never restores unavailable players and fills the seven-player minimum', () => {
  const roster = Array.from({ length: 11 }, (_, index) => ({
    id: 'p' + index,
    name: 'Player ' + index,
    club: 'North FC',
    position: ['GK', 'CB', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'][index],
    ovr: 80 - index,
    trait: ''
  }));
  const stats = Object.fromEntries(roster.slice(0, 5).map(player => [
    player.id,
    { injured: player.id === 'p1' ? 0 : 2, suspended: player.id === 'p1' ? 1 : 0 }
  ]));
  const result = availabilityHarness(roster, stats).buildKnockoutAvailablePool('North FC');

  assert.equal(result.unavailable.length, 5);
  assert.equal(result.available.length, 7);
  assert.equal(result.emergencyCount, 1, 'a replacement goalkeeper is required when the only goalkeeper is unavailable');
  assert.ok(result.available.every(player => !result.unavailable.some(row => row.id === player.id)));
  assert.ok(result.available.some(player => player.emergencyReplacement && player.position === 'GK'));
  assert.equal(result.available.filter(player => !player.emergencyReplacement).length, 6);
  assert.equal(result.rosterCount, 11);
});

test('knockout availability supplies enough emergency players without reusing suspended squad members', () => {
  const roster = Array.from({ length: 11 }, (_, index) => ({
    id: 'p' + index,
    name: 'Player ' + index,
    club: 'South FC',
    position: ['GK', 'CB', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'][index],
    ovr: 80 - index,
    trait: ''
  }));
  const stats = Object.fromEntries(roster.slice(0, 8).map(player => [
    player.id, { injured: 0, suspended: 2 }
  ]));
  const result = availabilityHarness(roster, stats).buildKnockoutAvailablePool('South FC');

  assert.equal(result.unavailable.length, 8);
  assert.equal(result.available.length, 7);
  assert.equal(result.emergencyCount, 4);
  assert.equal(result.available.filter(player => player.emergencyReplacement).length, 4);
  assert.ok(result.available.every(player => !result.unavailable.some(row => row.id === player.id)));
  assert.equal(new Set(result.available.map(player => player.id)).size, result.available.length);
});

const scorerSource = sourceBlock(
  'function pickScorerWeighted(players, role = \'goal\', oppHasPress = false, oppHasTackle = false) {',
  '\n\n/* ============================================================\n   INJURY'
);
function scorerHarness() {
  const math = Object.create(Math);
  math.random = () => 0;
  const context = {
    Math: math,
    SEASON: { playerSeasonStats: {} },
    seasonGoals: player => Number(context.SEASON.playerSeasonStats?.[player.id]?.goals || 0)
  };
  vm.runInNewContext(scorerSource, context);
  return context;
}

function sampledDistribution(engine, players, role, oppHasPress = false, count = 20000) {
  const hits = Object.fromEntries(players.map(player => [player.id, 0]));
  for (let index = 0; index < count; index++) {
    engine.Math.random = () => (index + 0.5) / count;
    const selected = engine.pickScorerWeighted(players, role, oppHasPress, false);
    hits[selected.id]++;
  }
  return Object.fromEntries(Object.entries(hits).map(([id, value]) => [id, value / count]));
}

test('actual scorer selection weights give meaningful OVR, superstar-status and goal-trait advantages', () => {
  const engine = scorerHarness();
  const candidates = [
    { id: 'base', name: 'Baseline ST', position: 'ST', ovr: 82, status: 'Trụ cột', trait: '' },
    { id: 'star', name: 'Superstar ST', position: 'ST', ovr: 82, status: 'Siêu sao', trait: '' },
    { id: 'elite', name: 'High OVR ST', position: 'ST', ovr: 88, status: 'Trụ cột', trait: '' },
    { id: 'trait', name: 'Trait ST', position: 'ST', ovr: 82, status: 'Trụ cột', trait: 'Sát thủ vòng cấm' }
  ];
  const distribution = sampledDistribution(engine, candidates, 'goal');
  assert.ok(Math.abs(distribution.star / distribution.base - (1.15 / 1.07)) < 0.01);
  assert.ok(Math.abs(distribution.elite / distribution.base - Math.pow(1.12, 6)) < 0.02);
  assert.ok(Math.abs(distribution.trait / distribution.base - 1.55) < 0.02);
});

test('status alone does not inflate assist selection, while press resistance matters against Áp đảo', () => {
  const engine = scorerHarness();
  const starPair = [
    { id: 'base', name: 'Baseline CM', position: 'CM', ovr: 82, status: 'Trụ cột', trait: '' },
    { id: 'star', name: 'Superstar CM', position: 'CM', ovr: 82, status: 'Siêu sao', trait: '' }
  ];
  const statusDistribution = sampledDistribution(engine, starPair, 'assist');
  assert.ok(Math.abs(statusDistribution.star - 0.5) < 0.002,
    'superstar label should not add a hidden assist multiplier');

  const pressPair = [
    { id: 'ordinary', name: 'Ordinary CM', position: 'CM', ovr: 82, status: 'Trụ cột', trait: '' },
    { id: 'resistant', name: 'Press-resistant CM', position: 'CM', ovr: 82, status: 'Trụ cột', trait: 'Thánh thoát pressing' }
  ];
  const openPlay = sampledDistribution(engine, pressPair, 'assist', false);
  const underPressure = sampledDistribution(engine, pressPair, 'assist', true);
  assert.ok(Math.abs(openPlay.resistant - 0.5) < 0.002);
  assert.ok(underPressure.resistant > 0.52 && underPressure.resistant < 0.54,
    'press-resistant players should retain a larger share of assist selection under an active press');
});


const strongestElevenSource = sourceBlock(
  'function strongestEleven(pool) {',
  '\n\nfunction buildPlayingPool'
);
const knockoutSetupSource = sourceBlock(
  'function simulateKnockoutMatch(homeClub, awayClub, competition, roundLabel, opts = {}) {',
  '\n  const initialTactics ='
) + `
  return {
    homePlayers, awayPlayers,
    homeProfile: tH.totals, awayProfile: tA.totals,
    effectiveHomeStrength: effH, effectiveAwayStrength: effA,
    homeTraitIds: homePlayers.filter(player => player.trait).map(player => player.id),
    awayTraitIds: awayPlayers.filter(player => player.trait).map(player => player.id)
  };
}`;

test('knockout strength modifiers are calculated after the actual starting XI trait profiles', () => {
  const rosterFor = (club, includeBenchStar) => {
    const positions = ['GK','CB','CB','LB','RB','CDM','CM','CAM','LW','RW','ST'];
    const players = positions.map((position, index) => ({
      id: club + '-' + index, club, position, name: club + ' ' + index,
      ovr: position === 'GK' ? 75 : 91 - index, trait: ''
    }));
    if (includeBenchStar) players.push({
      id: club + '-bench-trait', club, position: 'ST',
      name: club + ' Bench Trait', ovr: 50, trait: 'Sát thủ vòng cấm'
    });
    return players;
  };
  const rosters = {
    'Home FC': rosterFor('Home FC', true),
    'Away FC': rosterFor('Away FC', false)
  };
  rosters['Away FC'][1].trait = 'Cao thủ tắc bóng';
  const profileCalls = [];
  const context = {
    teamStrength: club => club === 'Home FC' ? 82 : 80,
    buildKnockoutAvailablePool: club => ({ available: rosters[club], unavailable: [] }),
    getTeamTraitProfile: (club, opponent, players, opponentPlayers) => {
      profileCalls.push({ club, ids: players.map(player => player.id) });
      return {
        totals: {
          goal: players.some(player => player.trait === 'Sát thủ vòng cấm') ? 4 : 0,
          win: 0,
          prevent: players.some(player => player.trait === 'Cao thủ tắc bóng') ? 2 : 0,
          press: 0
        },
        oppHasPress: opponentPlayers.some(player => player.trait === 'Áp đảo'),
        oppHasTackle: opponentPlayers.some(player => player.trait === 'Cao thủ tắc bóng')
      };
    }
  };
  vm.runInNewContext(strongestElevenSource + '\n' + knockoutSetupSource, context);
  const report = context.simulateKnockoutMatch('Home FC', 'Away FC', 'Champions League', 'Tứ kết');

  assert.equal(report.homePlayers.length, 11);
  assert.equal(report.awayPlayers.length, 11);
  assert.equal(report.homeTraitIds.includes('Home FC-bench-trait'), false,
    'a high-impact trait on a non-selected substitute must not buff the knockout XI');
  assert.deepEqual(Array.from(report.homeTraitIds), []);
  assert.deepEqual(Array.from(report.awayTraitIds), ['Away FC-1']);
  assert.equal(report.homeProfile.goal, 0);
  assert.equal(report.awayProfile.prevent, 2);
  assert.equal(report.effectiveHomeStrength, 81.5,
    'home effective strength should include the selected opponent XI defensive trait');
  assert.equal(report.effectiveAwayStrength, 80,
    'the unselected home bench trait must not inflate away opposition strength');
  assert.deepEqual(profileCalls.map(call => call.club), ['Home FC', 'Away FC']);
});


test('production scorer weighting Monte Carlo stays star/trait-led without allowing a tiny elite group to dominate', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'footmot-data.json'), 'utf8'));
  const statRows = JSON.parse(JSON.stringify(data.season?.playerSeasonStats || {}));
  const availabilityContext = {
    PLAYERS: data.players.map(player => ({ ...player })),
    ensureSeasonPlayerStats(id) {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(statRows, key)) statRows[key] = {};
      return statRows[key];
    }
  };
  vm.runInNewContext(leagueAvailabilitySource, availabilityContext);
  const engine = scorerHarness();
  engine.SEASON = { playerSeasonStats: statRows };

  let seed = 0x5eed1234;
  engine.Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const clubs = [...new Set(data.players.map(player => player.club))].sort();
  const metrics = {
    goalPicks: 0, topOvrPicks: 0, superstarGoalPicks: 0, traitGoalPicks: 0,
    eligibleSlots: 0, topOvrSlots: 0, superstarSlots: 0, traitSlots: 0,
    assistOpenPicks: 0, assistPressPicks: 0,
    pressResistantOpenPicks: 0, pressResistantPressPicks: 0,
    pressResistantPools: 0
  };
  const picksPerClub = 2000;

  for (const club of clubs) {
    const pool = availabilityContext.getClubAvailablePool(club).available;
    if (!pool.length) continue;
    const topCount = Math.max(1, Math.ceil(pool.length * 0.2));
    const topIds = new Set([...pool]
      .sort((a, b) => Number(b.ovr || 0) - Number(a.ovr || 0))
      .slice(0, topCount).map(player => String(player.id)));
    const resistant = pool.some(player => player.trait === 'Thánh thoát pressing') &&
      pool.some(player => player.trait !== 'Thánh thoát pressing');
    metrics.eligibleSlots += pool.length;
    metrics.topOvrSlots += topIds.size;
    metrics.superstarSlots += pool.filter(player => player.status === 'Siêu sao').length;
    metrics.traitSlots += pool.filter(player => !!player.trait).length;
    if (resistant) metrics.pressResistantPools++;

    for (let index = 0; index < picksPerClub; index++) {
      const scorer = engine.pickScorerWeighted(pool, 'goal', false, false);
      metrics.goalPicks++;
      if (topIds.has(String(scorer.id))) metrics.topOvrPicks++;
      if (scorer.status === 'Siêu sao') metrics.superstarGoalPicks++;
      if (scorer.trait) metrics.traitGoalPicks++;

      // Compare pressing vs open-play attribution only inside clubs that
      // actually have both a press-resistant player and an ordinary teammate.
      // Otherwise unrelated clubs dilute the relative share towards zero.
      if (resistant) {
        const openAssister = engine.pickScorerWeighted(pool, 'assist', false, false);
        const pressuredAssister = engine.pickScorerWeighted(pool, 'assist', true, false);
        metrics.assistOpenPicks++;
        metrics.assistPressPicks++;
        if (openAssister.trait === 'Thánh thoát pressing') metrics.pressResistantOpenPicks++;
        if (pressuredAssister.trait === 'Thánh thoát pressing') metrics.pressResistantPressPicks++;
      }
    }
  }

  const share = (part, total) => total ? part / total : 0;
  const goalMetrics = {
    topOvrSelectionShare: Number(share(metrics.topOvrPicks, metrics.goalPicks).toFixed(3)),
    topOvrRosterShare: Number(share(metrics.topOvrSlots, metrics.eligibleSlots).toFixed(3)),
    superstarSelectionShare: Number(share(metrics.superstarGoalPicks, metrics.goalPicks).toFixed(3)),
    superstarRosterShare: Number(share(metrics.superstarSlots, metrics.eligibleSlots).toFixed(3)),
    traitSelectionShare: Number(share(metrics.traitGoalPicks, metrics.goalPicks).toFixed(3)),
    traitRosterShare: Number(share(metrics.traitSlots, metrics.eligibleSlots).toFixed(3))
  };
  const pressMetrics = {
    openPlayShare: Number(share(metrics.pressResistantOpenPicks, metrics.assistOpenPicks).toFixed(3)),
    underPressShare: Number(share(metrics.pressResistantPressPicks, metrics.assistPressPicks).toFixed(3)),
    poolsWithBothProfileTypes: metrics.pressResistantPools
  };
  console.log('[FOOTMOT selector audit]', JSON.stringify({
    clubs: clubs.length, eligibleRosterSlots: metrics.eligibleSlots, picksPerClub,
    goalMetrics, pressMetrics
  }));

  assert.ok(goalMetrics.topOvrSelectionShare > goalMetrics.topOvrRosterShare + 0.08);
  assert.ok(goalMetrics.superstarSelectionShare > goalMetrics.superstarRosterShare + 0.04);
  assert.ok(goalMetrics.traitSelectionShare > goalMetrics.traitRosterShare + 0.04);
  assert.ok(pressMetrics.poolsWithBothProfileTypes > 0);
  assert.ok(pressMetrics.underPressShare > pressMetrics.openPlayShare + 0.001,
    'press-resistant players should gain a measurable share; the current roster has only two clubs with both profile types');
});
