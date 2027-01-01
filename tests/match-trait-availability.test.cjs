'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = source.indexOf('function getTeamTraitProfile(');
const end = source.indexOf('/* ============================================================\n   DỮ LIỆU GỐC', start);
assert.ok(start >= 0 && end > start, 'trait simulation source markers must exist');
const traitSource = source.slice(start, end);

function harness(players, playerSeasonStats) {
  const context = {
    PLAYERS: players,
    SEASON: { playerSeasonStats },
    normClub: value => String(value || '').trim().toLowerCase(),
    roleOf: player => player?.traitRole || (/^(GK|CB|LB|RB|CDM)/.test(player?.position || '') ? 'def' : 'atk'),
    TRAITS: {
      'Nhạc trưởng': { key: 'playmaker', bonus: { win: 0.8, assist: 4.7 } },
      'Bậc thầy chạy chỗ': { key: 'runner', bonus: { assist: 4, goal: 3 } },
      'Siêu phản xạ': { key: 'save', bonus: { win: 1.2 } },
      'Cao thủ tắc bóng': { key: 'tackle', bonus: { prevent: 5.8 } }
    }
  };
  vm.runInNewContext(traitSource, context);
  return context;
}

test('league match availability adds temporary emergency players without restoring unavailable roster members', () => {
  const availabilityStart = source.indexOf('function getClubAvailablePool(clubName, options = {}) {');
  const availabilityEnd = source.indexOf('\nfunction tickUnavailableForMatch', availabilityStart);
  assert.ok(availabilityStart >= 0 && availabilityEnd > availabilityStart,
    'match availability source markers must exist');

  const players = Array.from({ length: 11 }, (_, index) => ({
    id: 'p' + index,
    name: 'Player ' + index,
    club: 'North FC',
    position: index === 0 ? 'GK' : 'CB'
  }));
  const stats = Object.create(null);
  for (let index = 0; index < 5; index++) {
    stats['p' + index] = { injured: 1, suspended: 0 };
  }
  const context = {
    PLAYERS: players,
    ensureSeasonPlayerStats: id => {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(stats, key)) {
        stats[key] = { injured: 0, suspended: 0 };
      }
      return stats[key];
    }
  };
  vm.runInNewContext(
    source.slice(availabilityStart, availabilityEnd) + '\ngetClubAvailablePool;',
    context
  );

  const result = context.getClubAvailablePool('North FC');
  assert.equal(result.available.length, 7);
  assert.deepEqual(Array.from(result.unavailable, player => player.id), ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.equal(result.available.some(player => ['p0', 'p1', 'p2', 'p3', 'p4'].includes(player.id)), false);
  assert.equal(result.available.filter(player => String(player.id).startsWith('gen-')).length, 1);
  assert.equal(players.length, 11, 'emergency players must not be inserted into the saved PLAYERS roster');
});

test('league match availability stops when more than four emergency players would be needed', () => {
  const availabilityStart = source.indexOf('function getClubAvailablePool(clubName, options = {}) {');
  const availabilityEnd = source.indexOf('\nfunction tickUnavailableForMatch', availabilityStart);
  assert.ok(availabilityStart >= 0 && availabilityEnd > availabilityStart);

  const players = Array.from({ length: 11 }, (_, index) => ({
    id: 'p' + index, name: 'Player ' + index, club: 'North FC', position: index === 0 ? 'GK' : 'CB'
  }));
  const stats = Object.create(null);
  for (let index = 0; index < 9; index++) stats['p' + index] = { injured: 1, suspended: 0 };
  const context = {
    PLAYERS: players,
    ensureSeasonPlayerStats: id => {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(stats, key)) stats[key] = { injured: 0, suspended: 0 };
      return stats[key];
    }
  };
  vm.runInNewContext(
    source.slice(availabilityStart, availabilityEnd) + '\ngetClubAvailablePool;',
    context
  );
  assert.throws(() => context.getClubAvailablePool('North FC'), /quá ít cầu thủ sẵn sàng/);
});

test('injured and suspended players do not contribute active match traits or team synergies', () => {
  const players = [
    { id: 'home-playmaker', name: 'Unavailable Playmaker', club: 'Home FC', position: 'CAM', trait: 'Nhạc trưởng' },
    { id: 'home-runner', name: 'Available Runner', club: 'Home FC', position: 'ST', trait: 'Bậc thầy chạy chỗ' },
    { id: 'away-keeper', name: 'Suspended Keeper', club: 'Away FC', position: 'GK', trait: 'Siêu phản xạ' },
    { id: 'away-defender', name: 'Available Defender', club: 'Away FC', position: 'CB', trait: 'Cao thủ tắc bóng' }
  ];
  const stats = {
    'home-playmaker': { injured: 2, suspended: 0 },
    'away-keeper': { injured: 0, suspended: 1 }
  };
  const before = JSON.stringify({ players, stats });
  const ctx = harness(players, stats);

  const availableFor = club => players.filter(player =>
    player.club === club &&
    Number(stats[player.id]?.injured || 0) <= 0 &&
    Number(stats[player.id]?.suspended || 0) <= 0
  );
  const homeAvailable = availableFor('Home FC');
  const awayAvailable = availableFor('Away FC');
  const home = ctx.getTeamTraitProfile('Home FC', 'Away FC', homeAvailable, awayAvailable);
  const away = ctx.getTeamTraitProfile('Away FC', 'Home FC', awayAvailable, homeAvailable);

  assert.deepEqual(Array.from(home.activeTraits, row => row.player.id), ['home-runner']);
  assert.equal(home.hasDuoSynergy, false, 'an injured playmaker cannot activate a team synergy');
  assert.equal(home.activeTraits[0].bonus.goal, 3);
  assert.equal(home.activeTraits[0].bonus.assist, 4, 'the unavailable goalkeeper must not suppress the runner trait');
  assert.equal(Array.from(away.activeTraits, row => row.player.id).includes('away-keeper'), false);
  assert.deepEqual(Array.from(away.activeTraits, row => row.player.id), ['away-defender']);
  assert.equal(JSON.stringify({ players, stats }), before, 'trait eligibility checks must remain read-only');
});

test('available opponent traits still apply their intended counters', () => {
  const players = [
    { id: 'home-playmaker', name: 'Playmaker', club: 'Home FC', position: 'CAM', trait: 'Nhạc trưởng' },
    { id: 'away-keeper', name: 'Keeper', club: 'Away FC', position: 'GK', trait: 'Siêu phản xạ' }
  ];
  const ctx = harness(players, {});
  const home = ctx.getTeamTraitProfile('Home FC', 'Away FC');
  assert.equal(home.activeTraits[0].bonus.assist, 3.7, 'active elite goalkeeper trait should reduce the playmaker assist bonus');
});


test('knockout trait bonuses and counters are restricted to the selected match squads', () => {
  const players = [
    { id: 'home-starter', name: 'Starting Playmaker', club: 'Home FC', position: 'CAM', trait: 'Nhạc trưởng' },
    { id: 'home-bench-runner', name: 'Bench Runner', club: 'Home FC', position: 'ST', trait: 'Bậc thầy chạy chỗ' },
    { id: 'away-starter', name: 'Starting Defender', club: 'Away FC', position: 'CB', trait: '' },
    { id: 'away-bench-keeper', name: 'Bench Keeper', club: 'Away FC', position: 'GK', trait: 'Siêu phản xạ' }
  ];
  const ctx = harness(players, {});
  const homeXI = [players[0]];
  const awayXI = [players[2]];
  const home = ctx.getTeamTraitProfile('Home FC', 'Away FC', homeXI, awayXI);
  const away = ctx.getTeamTraitProfile('Away FC', 'Home FC', awayXI, homeXI);

  assert.deepEqual(Array.from(home.activeTraits, row => row.player.id), ['home-starter']);
  assert.equal(home.hasDuoSynergy, false, 'a bench runner cannot activate a starting playmaker synergy');
  assert.equal(home.activeTraits[0].bonus.assist, 4.7, 'a bench goalkeeper cannot suppress the starting playmaker');
  assert.equal(away.activeTraits.length, 0);
});





test('unavailable knockout squads return a clear prediction stop instead of an unhandled error', async () => {
  const start = source.indexOf('async function askPrediction(');
  const end = source.indexOf('\nfunction ', start + 1);
  assert.ok(start >= 0 && end > start, 'prediction function markers must exist');

  let alertMessage = '';
  const context = {
    matchOdds: () => { throw new Error('Home FC không đủ 7 cầu thủ sẵn sàng thi đấu ở trận knock-out.'); },
    alert: message => { alertMessage = String(message); }
  };
  vm.runInNewContext(source.slice(start, end), context);
  const result = await context.askPrediction('Home FC', 'Away FC', 'Champions League', false);

  assert.equal(result, false);
  assert.match(alertMessage, /không đủ 7 cầu thủ sẵn sàng/);

  const bracketStart = source.indexOf('async function simulateBracketMatch(');
  const bracketEnd = source.indexOf('\nfunction ', bracketStart + 1);
  assert.ok(bracketStart >= 0 && bracketEnd > bracketStart);
  assert.match(source.slice(bracketStart, bracketEnd), /if \(guess === false\) return;/);
});

test('league and knockout squads use temporary emergency players instead of restoring unavailable players', () => {
  const poolStart = source.indexOf('function getClubAvailablePool(clubName, options = {}) {');
  const poolEnd = source.indexOf('\nfunction tickUnavailableForMatch', poolStart);
  const injuryStart = source.indexOf('function applyInjuryAndRedCards(pool, events, minutesMap = {}) {');
  const injuryEnd = source.indexOf('\nfunction cardWeight', injuryStart);
  const knockoutStart = source.indexOf('function simulateKnockoutMatch(homeClub');
  const splitLine = source.slice(knockoutStart, source.indexOf('\n  const homeStatus = split(homeClub);', knockoutStart));
  assert.ok(poolStart >= 0 && poolEnd > poolStart && injuryStart > poolEnd && injuryEnd > injuryStart);
  assert.match(splitLine, /const split = name => getClubAvailablePool\(name\)/,
    'knockout matches must use the same eligible pool as league matches');

  const players = Array.from({ length: 11 }, (_, index) => ({
    id: 'p' + index, name: 'Player ' + index, club: 'Home FC',
    position: index === 0 ? 'GK' : 'CB', ovr: 80
  }));
  const stats = Object.create(null);
  for (let index = 0; index < 5; index++) stats['p' + index] = { injured: 1, suspended: 0 };
  const context = {
    PLAYERS: players,
    Math: Object.assign(Object.create(Math), { random: () => 0 }),
    ensureSeasonPlayerStats: id => {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(stats, key)) {
        stats[key] = { injured: 0, suspended: 0 };
      }
      return stats[key];
    }
  };
  const code = source.slice(poolStart, poolEnd) + '\n' + source.slice(injuryStart, injuryEnd);
  vm.runInNewContext(code, context);

  const result = context.getClubAvailablePool('Home FC');
  assert.equal(result.unavailable.length, 5);
  assert.equal(result.available.length, 7);
  assert.equal(result.available.some(player => ['p0','p1','p2','p3','p4'].includes(player.id)), false);
  const emergency = result.available.find(player => String(player.id).includes('-emergency-'));
  assert.ok(emergency);
  assert.ok(String(emergency.id).startsWith('gen-'));
  assert.equal(emergency.ovr, 66);
  assert.equal(emergency.trait, '');

  context.applyInjuryAndRedCards(result.available, [
    { type: 'red', playerId: emergency.id },
    { type: 'yellow', playerId: emergency.id }
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(stats, emergency.id), false,
    'temporary emergency players must not accumulate persisted injury or suspension rows');

  for (let index = 0; index < 9; index++) stats['p' + index] = { injured: 1, suspended: 0 };
  assert.throws(() => context.getClubAvailablePool('Home FC'), /quá ít cầu thủ sẵn sàng/,
    'the system must still stop if more than four emergency replacements would be required');
});


test('numeric player ID 0 is captured in staged knockout availability snapshots and then restored', () => {
  const readStart = source.indexOf('function readAvailability(pid) {');
  const stageStart = source.indexOf('function simulateKnockoutMatchStaged(');
  const stageEnd = source.indexOf('\nfunction applyKnockoutAvailability(', stageStart);
  assert.ok(readStart >= 0 && stageStart > readStart && stageEnd > stageStart);

  const players = [{ id: 0, name: 'Zero Player' }, { id: 'away-1', name: 'Away Player' }];
  const season = { playerSeasonStats: Object.assign(Object.create(null), {
    '0': { injured: 0, suspended: 0 }
  }) };
  const context = {
    SEASON: season,
    CLUBS: [],
    getSquad: name => name === 'Home FC' ? [players[0]] : [players[1]],
    cloneFootmotValue: value => value == null ? value : JSON.parse(JSON.stringify(value)),
    simulateKnockoutMatch: () => {
      season.playerSeasonStats['0'].injured = 2;
      return { id: 'staged-zero-id' };
    }
  };
  const code = source.slice(readStart, source.indexOf('\n// Stage injury/suspension', readStart)) +
    '\n' + source.slice(stageStart, stageEnd);
  vm.runInNewContext(code, context);

  const detail = context.simulateKnockoutMatchStaged('Home FC', 'Away FC', 'Smoke Cup', 'Quarter-final');
  assert.equal(detail.availabilityJournal.changes.length, 1);
  assert.equal(detail.availabilityJournal.changes[0].playerId, 0);
  assert.equal(detail.availabilityJournal.changes[0].before.injured, 0);
  assert.equal(detail.availabilityJournal.changes[0].after.injured, 2);
  assert.equal(season.playerSeasonStats['0'].injured, 0, 'staged simulation must restore the source availability row');
});

test('numeric player ID 0 can apply and reverse a knockout availability journal', () => {
  const readStart = source.indexOf('function readAvailability(pid) {');
  const stageComment = source.indexOf('\n// Stage injury/suspension', readStart);
  const applyStart = source.indexOf("function applyKnockoutAvailability(detail, direction = 'forward') {");
  const applyEnd = source.indexOf('\nfunction bracketNodeDetails', applyStart);
  assert.ok(readStart >= 0 && stageComment > readStart && applyStart > stageComment && applyEnd > applyStart);

  const season = { playerSeasonStats: Object.create(null) };
  const context = {
    SEASON: season,
    ensureSeasonPlayerStats: pid => {
      const key = String(pid);
      if (!Object.prototype.hasOwnProperty.call(season.playerSeasonStats, key)) {
        Object.defineProperty(season.playerSeasonStats, key, {
          configurable: true, enumerable: true, writable: true,
          value: { matches: 0, goals: 0, assists: 0, ratings: [], injured: 0, suspended: 0 }
        });
      }
      return season.playerSeasonStats[key];
    }
  };
  const code = source.slice(readStart, stageComment) + '\n' + source.slice(applyStart, applyEnd);
  vm.runInNewContext(code, context);

  const detail = {
    availabilityJournal: {
      version: 1,
      changes: [{
        playerId: 0,
        existedBefore: false,
        before: { injured: 0, suspended: 0, hasInjured: false, hasSuspended: false },
        after: { injured: 0, suspended: 1, hasInjured: false, hasSuspended: true }
      }]
    }
  };

  assert.equal(context.applyKnockoutAvailability(detail, 'forward'), true);
  assert.equal(season.playerSeasonStats['0'].suspended, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats['0'], 'injured'), false);
  assert.equal(context.applyKnockoutAvailability(detail, 'reverse'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(season.playerSeasonStats, '0'), false);
});

test('knockout match engine builds the actual starting XIs before calculating trait bonuses', () => {
  const start = source.indexOf('function simulateKnockoutMatch(');
  const end = source.indexOf('\nfunction ', start + 1);
  assert.ok(start >= 0 && end > start, 'knockout match function markers must exist');
  const engine = source.slice(start, end);
  const homeXI = engine.indexOf('const homeLineup = getClubMatchLineup(homeClub, homeAvail)');
  const awayXI = engine.indexOf('const awayLineup = getClubMatchLineup(awayClub, awayAvail)');
  const homeTraits = engine.indexOf('getTeamTraitProfile(homeClub, awayClub, homePlayers, awayPlayers)');
  const awayTraits = engine.indexOf('getTeamTraitProfile(awayClub, homeClub, awayPlayers, homePlayers)');
  assert.ok(homeXI >= 0 && awayXI > homeXI);
  assert.ok(homeTraits > awayXI && awayTraits > homeTraits);
  assert.equal(engine.slice(0, homeXI).includes('getTeamTraitProfile('), false,
    'the knockout path must not compute squad-wide trait effects before it selects the XI');
});


test('knockout red cards and injuries never persist against temporary generated players', () => {
  const injuryStart = source.indexOf('function applyInjuryAndRedCards(pool, events, minutesMap = {}) {');
  const injuryEnd = source.indexOf('\nfunction cardWeight', injuryStart);
  assert.ok(injuryStart >= 0 && injuryEnd > injuryStart,
    'shared injury and dismissal persistence helper must exist');

  const stats = Object.create(null);
  const players = [
    { id: 'gen-home-emergency-0', name: 'Temporary', position: 'CB' },
    { id: 'real-red-player', name: 'Real Red', position: 'CB' },
    { id: 'real-injured-player', name: 'Real Injured', position: 'ST' }
  ];
  const context = {
    Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    ensureSeasonPlayerStats: id => {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(stats, key)) {
        stats[key] = { injured: 0, suspended: 0 };
      }
      return stats[key];
    }
  };
  vm.runInNewContext(source.slice(injuryStart, injuryEnd) + '\nthis.applyInjuryAndRedCards = applyInjuryAndRedCards;', context);
  context.applyInjuryAndRedCards(players, [
    { type: 'red', playerId: 'gen-home-emergency-0' },
    { type: 'injury', playerId: 'gen-home-emergency-0' },
    { type: 'red', playerId: 'real-red-player' },
    { type: 'injury', playerId: 'real-injured-player' }
  ]);

  assert.deepEqual(Object.keys(stats).sort(), ['real-injured-player', 'real-red-player']);
  assert.equal(stats['real-red-player'].suspended, 1);
  assert.equal(stats['real-red-player'].injured, 0);
  assert.equal(stats['real-injured-player'].injured, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(stats, 'gen-home-emergency-0'), false);
});


test('undersized club rosters keep generated fillers temporary and never tick their availability rows', () => {
  const availabilityStart = source.indexOf('function getClubAvailablePool(clubName, options = {}) {');
  const availabilityEnd = source.indexOf('\nfunction applyInjuryAndRedCards', availabilityStart);
  assert.ok(availabilityStart >= 0 && availabilityEnd > availabilityStart,
    'availability and recovery source markers must exist');

  const players = Array.from({ length: 8 }, (_, index) => ({
    id: 'real-' + index,
    name: 'Registered Player ' + index,
    club: 'North FC',
    position: index === 0 ? 'GK' : 'CB'
  }));
  const stats = Object.create(null);
  const context = {
    PLAYERS: players,
    ensureSeasonPlayerStats: id => {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(stats, key)) {
        stats[key] = { injured: 0, suspended: 0 };
      }
      return stats[key];
    }
  };
  vm.runInNewContext(
    source.slice(availabilityStart, availabilityEnd) +
      '\ngetClubAvailablePool; tickUnavailableForMatch;',
    context
  );

  const result = context.getClubAvailablePool('North FC');
  const generated = result.available.filter(player => String(player.id).startsWith('gen-'));
  assert.equal(result.available.length, 11);
  assert.equal(generated.length, 3);
  assert.equal(Object.keys(stats).length, 8,
    'only the eight registered players may receive season-stat rows');
  assert.equal(players.length, 8, 'generated fillers must not be inserted into the registered roster');

  stats['gen-legacy-row'] = { injured: 4, suspended: 2 };
  context.tickUnavailableForMatch([
    generated[0],
    { id: 'gen-legacy-row', name: 'Legacy Placeholder' },
    { id: 'real-0', name: 'Registered Player 0' }
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(stats, generated[0].id), false);
  assert.deepEqual(
    { injured: stats['gen-legacy-row'].injured, suspended: stats['gen-legacy-row'].suspended },
    { injured: 4, suspended: 2 },
    'legacy rows belonging to generated IDs must not be updated'
  );
  assert.deepEqual(
    { injured: stats['real-0'].injured, suspended: stats['real-0'].suspended },
    { injured: 0, suspended: 0 },
    'registered available players remain unchanged'
  );
});
