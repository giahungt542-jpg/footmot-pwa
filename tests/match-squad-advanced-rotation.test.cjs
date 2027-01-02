'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Squad = require('../ai/ai-squad-match-engine.js');

function player(id, position, ovr = 75, extra = {}) {
  return { id, name: id, position, ovr, trait: '', ...extra };
}

function makeSquad(prefix = 'h') {
  return {
    starters: [
      player(prefix + '-gk', 'GK', 82),
      player(prefix + '-lb', 'LB', 75),
      player(prefix + '-cb1', 'CB', 79),
      player(prefix + '-cb2', 'CB', 78),
      player(prefix + '-rb', 'RB', 75),
      player(prefix + '-cdm', 'CDM', 75),
      player(prefix + '-cm1', 'CM', 76),
      player(prefix + '-cm2', 'CM', 75),
      player(prefix + '-lw', 'LW', 72),
      player(prefix + '-st', 'ST', 75),
      player(prefix + '-rw', 'RW', 74)
    ],
    bench: [
      player(prefix + '-gk2', 'GK', 60),
      player(prefix + '-cb3', 'CB', 73),
      player(prefix + '-fb2', 'LB/RB', 73),
      player(prefix + '-cm3', 'CM', 72),
      player(prefix + '-cam2', 'CAM', 74),
      player(prefix + '-st2', 'ST', 78),
      player(prefix + '-wing2', 'RW', 76),
      player(prefix + '-young-lw', 'LW', 75, { age: 19, potential: 86 })
    ]
  };
}

function side(key, squad, tactic = 'balanced') {
  return {
    sideKey: key,
    eventKey: key,
    teamName: key,
    tactic,
    starters: squad.starters,
    bench: squad.bench
  };
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

test('half-time can replace the first substitution wave without creating an extra window', () => {
  const home = makeSquad('home');
  const away = makeSquad('away');
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', home),
    away: side('away', away),
    random: () => 0.1
  });

  const changes = result.sides.home.substitutions;
  assert.ok(changes.length > 0);
  assert.ok(changes.every(event => [46, 73, 83].includes(event.minute)));
  assert.equal(result.sides.home.halftimeSubstitutionCount, 2);
  assert.ok(result.sides.home.substitutionWindows.length <= 3);
  assert.equal(result.sides.home.substitutionWindows.includes(46), false);
});

test('normal first wave is near minute 57 and minutes are reconciled for both players', () => {
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', makeSquad('home')),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const first = result.sides.home.substitutions[0];
  assert.ok(first);
  assert.equal(first.minute, 57);
  assert.equal(result.sides.home.minutes[first.playerOffId], 57);
  const laterExit = result.sides.home.substitutions.find(event =>
    event.playerOffId === first.playerOnId
  );
  const expectedMinutes = (laterExit ? laterExit.minute : 90) - first.minute;
  assert.equal(result.sides.home.minutes[first.playerOnId], expectedMinutes,
    'the incoming player receives minutes only until their actual exit, including a later tactical substitution');
});

test('a trailing team adds attacking options while a leading team adds defensive cover', () => {
  const events = [
    { minute: 18, team: 'away', type: 'goal', scorerId: 'away-st' },
    { minute: 41, team: 'away', type: 'goal', scorerId: 'away-st' }
  ];
  const result = Squad.runSubstitutionEngine({
    events,
    home: side('home', makeSquad('home')),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });

  const homeChanges = result.sides.home.substitutions;
  const awayChanges = result.sides.away.substitutions;
  assert.ok(homeChanges.some(event => event.tacticalIntent === 'attack'));
  assert.ok(homeChanges.some(event => ['home-st2', 'home-wing2'].includes(event.playerOnId)));
  assert.ok(awayChanges.some(event => event.tacticalIntent === 'defend'));
  assert.ok(awayChanges.some(event => ['away-cb3', 'away-fb2'].includes(event.playerOnId)));
});

test('pressing and total-football rotations can give a suitable young wide prospect a real appearance', () => {
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', makeSquad('home'), 'total'),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const youthChange = result.sides.home.substitutions.find(event =>
    event.playerOnId === 'home-young-lw'
  );
  assert.ok(youthChange);
  assert.equal(youthChange.developmentalOpportunity, true);
  assert.equal(youthChange.reason, 'Trao cơ hội cho cầu thủ trẻ');
  assert.ok(['fresh', 'attack', 'defend'].includes(youthChange.tacticalIntent));
  assert.ok(youthChange.minute >= 57);
});

test('high-intensity rotation prioritizes high-running wide roles without forcing goalkeeper or centre-back changes', () => {
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', makeSquad('home'), 'press'),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const earlyOutgoing = result.sides.home.substitutions.slice(0, 2).map(event => event.playerOffId);
  assert.ok(earlyOutgoing.some(id => ['home-lw', 'home-rw', 'home-lb', 'home-rb'].includes(id)));
  assert.equal(earlyOutgoing.includes('home-gk'), false);
  assert.equal(earlyOutgoing.includes('home-cb1'), false);
});

test('simulated substitution volume remains close to the observed five-substitute match profile', () => {
  let total = 0;
  const samples = 300;
  for (let index = 1; index <= samples; index++) {
    const result = Squad.runSubstitutionEngine({
      events: [],
      home: side('home', makeSquad('home'), 'balanced'),
      away: side('away', makeSquad('away'), 'balanced'),
      random: seededRandom(index)
    });
    const home = result.sides.home;
    total += home.substitutionCount;
    assert.ok(home.substitutionCount <= 5);
    assert.ok(home.substitutionWindows.length <= 3);
    assert.equal(home.substitutions.length, home.substitutionCount);
    assert.equal(new Set(home.substitutions.map(event => event.playerOnId)).size, home.substitutions.length);
  }
  const average = total / samples;
  assert.ok(average >= 3.8 && average <= 4.7, 'average substitute count was ' + average);
});


test('half-time selection uses its baseline rate and rises for pressing or a two-goal deficit', () => {
  const firstSubMinute = (tactic, events, randomValue) => {
    const result = Squad.runSubstitutionEngine({
      events,
      home: side('home', makeSquad('home'), tactic),
      away: side('away', makeSquad('away')),
      random: () => randomValue
    });
    return result.sides.home.substitutions[0]?.minute;
  };

  assert.equal(firstSubMinute('balanced', [], 0.23), 46,
    'a draw below the baseline 24% threshold selects the half-time wave');
  assert.equal(firstSubMinute('balanced', [], 0.25), 57,
    'a draw above the baseline threshold keeps the first wave near 57 minutes');
  assert.equal(firstSubMinute('press', [], 0.27), 46,
    'pressing adds four percentage points to the half-time chance');
  assert.equal(firstSubMinute('balanced', [], 0.27), 57,
    'the same draw does not trigger half-time for a balanced team');
  const twoGoalDeficit = [
    { minute: 18, team: 'away', type: 'goal' },
    { minute: 41, team: 'away', type: 'goal' }
  ];
  assert.equal(firstSubMinute('balanced', twoGoalDeficit, 0.29), 46,
    'a two-goal deficit increases the chance to 30%');
  assert.equal(firstSubMinute('balanced', twoGoalDeficit, 0.31), 57);
});


test('a dismissal late in the match does not make earlier substitutions defensive', () => {
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 85, team: 'home', type: 'red', playerId: 'home-cb1' }
    ],
    home: side('home', makeSquad('home')),
    away: side('away', makeSquad('away')),
    random: () => 0.1
  });

  const changes = result.sides.home.substitutions;
  assert.ok(changes.length > 0);
  assert.ok(changes.every(event => event.minute < 85));
  assert.ok(changes.every(event => event.tacticalIntent === 'fresh'),
    'the team should not defend with ten before the dismissal actually happens');
});

test('a dismissal changes substitution intent only for waves after the red card', () => {
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 70, team: 'home', type: 'red', playerId: 'home-cb1' }
    ],
    home: side('home', makeSquad('home')),
    away: side('away', makeSquad('away')),
    random: () => 0.1
  });

  const changes = result.sides.home.substitutions;
  const beforeDismissal = changes.filter(event => event.minute < 70);
  const afterDismissal = changes.filter(event => event.minute > 70);
  assert.ok(beforeDismissal.length > 0);
  assert.ok(afterDismissal.length > 0);
  assert.ok(beforeDismissal.every(event => event.tacticalIntent === 'fresh'));
  assert.ok(afterDismissal.every(event => event.tacticalIntent === 'defend'));
});

test('extra-time knockouts can use a fourth window and a sixth substitution', () => {
  const values = [0.5, 0.1, 0.5, 0.4, 0.5, 0.9, 0.5, 0.9, 0.5];
  let cursor = 0;
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', makeSquad('home')),
    away: side('away', makeSquad('away')),
    duration: 120,
    maxSubstitutions: 6,
    maxWindows: 4,
    random: () => values[cursor++] ?? 0.9
  });

  const home = result.sides.home;
  assert.equal(home.substitutionCount, 6);
  assert.ok(home.substitutions.some(event => event.minute === 105));
  assert.ok(home.substitutionWindows.includes(105));
  assert.equal(home.substitutionWindows.length, 4);
});

test('a substitute injured after entering receives only the minutes actually played', () => {
  const home = makeSquad('home');
  const replacement = player('home-late-sub', 'ST', 78);
  home.bench = [replacement];

  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 70, team: 'home', type: 'injury', playerId: replacement.id }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });

  const entry = result.sides.home.substitutions.find(event => event.playerOnId === replacement.id);
  assert.ok(entry);
  assert.equal(entry.minute, 57);
  assert.equal(result.sides.home.minutes[replacement.id], 13,
    'a substitute who enters at 57 and leaves injured at 70 must receive 13 minutes, not 33');
  assert.equal(result.sides.home.activePlayers.some(player => player.id === replacement.id), false);
  assert.ok(result.sides.home.participants.some(player => player.id === replacement.id));
});

test('a substitute sent off after entering receives only the minutes actually played', () => {
  const home = makeSquad('home');
  const replacement = player('home-late-red', 'ST', 78);
  home.bench = [replacement];

  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 70, team: 'home', type: 'red', playerId: replacement.id }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });

  const entry = result.sides.home.substitutions.find(event => event.playerOnId === replacement.id);
  assert.ok(entry);
  assert.equal(entry.minute, 57);
  assert.equal(result.sides.home.minutes[replacement.id], 13,
    'a substitute who enters at 57 and is dismissed at 70 must receive 13 minutes, not 33');
  assert.equal(result.sides.home.activePlayers.some(player => player.id === replacement.id), false);
  assert.ok(result.sides.home.participants.some(player => player.id === replacement.id));
});


test('a sole starting CDM is protected from routine attacking substitutions', () => {
  const home = makeSquad('home');
  home.starters = home.starters.map(player =>
    player.id === 'home-cdm' ? { ...player, ovr: 88 } : player
  );
  home.bench = [
    player('home-cam-bench', 'CAM', 80),
    player('home-wing-bench', 'LW', 79),
    player('home-cdm-bench', 'CDM', 77)
  ];
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 18, team: 'away', type: 'goal', playerId: 'away-st' },
      { minute: 41, team: 'away', type: 'goal', playerId: 'away-st' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  assert.equal(result.sides.home.substitutions.some(event =>
    event.playerOffId === 'home-cdm'
  ), false, 'the only CDM should remain unless the team has a compelling structural reason');
});


test('remapped goal actors lose the original scorer trait and off-pitch trait highlights are removed', () => {
  const home = makeSquad('home');
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 30, team: 'home', type: 'injury', player: 'home-cb1', playerId: 'home-cb1' },
      {
        minute: 68, team: 'home', type: 'goal',
        player: 'home-cb1', playerId: 'home-cb1',
        scorer: 'home-cb1', scorerId: 'home-cb1',
        traitName: 'Sát thủ vòng cấm',
        traitDesc: 'home-cb1 dứt điểm trong vòng cấm'
      },
      {
        minute: 69, team: 'home', type: 'trait',
        player: 'home-cb1', playerId: 'home-cb1',
        traitName: 'Sát thủ vòng cấm',
        traitDesc: 'home-cb1 tạo dấu ấn'
      }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const goal = result.events.find(event => event.type === 'goal' && event.team === 'home');
  assert.ok(goal);
  assert.notEqual(goal.scorerId, 'home-cb1');
  assert.equal(goal.traitName, null);
  assert.equal(goal.traitDesc, null);
  assert.equal(result.events.some(event => event.type === 'trait' && event.playerId === 'home-cb1'), false);
});


test('knockout fixtures expose a pre-match starting XI preview for both teams', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(source.includes('openBracketPreMatchLineups'));
  assert.match(source, /function openBracketPreMatchLineups\(round, idx\)/);
  assert.match(source, /Đội hình xuất phát/);
  assert.match(source, /getClubMatchLineup\(clubName, status\.available,\s*\{\s*readOnly:\s*true\s*\}\)/);
});

test('central roles are less likely than wide attackers to be rotated, but remain eligible', () => {
  const home = makeSquad('home');
  home.starters = home.starters.map(player => {
    if (player.id === 'home-cb1') return { ...player, ovr: 72 };
    if (player.id === 'home-cm1') return { ...player, ovr: 72 };
    if (player.id === 'home-cdm') return { ...player, ovr: 72 };
    return player;
  });
  home.bench = [
    player('home-st-bench', 'ST', 77),
    player('home-lw-bench', 'LW', 77),
    player('home-rw-bench', 'RW', 77),
    player('home-cb-bench', 'CB', 80),
    player('home-cm-bench', 'CM', 80),
    player('home-cdm-bench', 'CDM', 80)
  ];
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 18, team: 'away', type: 'goal', playerId: 'away-st' },
      { minute: 41, team: 'away', type: 'goal', playerId: 'away-st' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const outgoing = result.sides.home.substitutions.map(event => event.playerOffId);
  assert.ok(outgoing.some(id => ['home-lw', 'home-rw', 'home-st'].includes(id)),
    'wide and forward roles should remain the first refresh targets');
  assert.ok(outgoing.every(id => id !== 'home-cdm'),
    'the only holding midfielder should be retained during ordinary chasing changes');
});

test('a much stronger reserve goalkeeper can enter as a rare late tactical change', () => {
  const home = makeSquad('home');
  home.starters = home.starters.map(player =>
    player.id === 'home-gk' ? { ...player, ovr: 65 } : player
  );
  home.bench = [
    player('home-gk-elite-reserve', 'GK', 80),
    player('home-st-bench', 'ST', 75),
    player('home-lw-bench', 'LW', 75)
  ];
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 12, team: 'away', type: 'goal', playerId: 'away-st' },
      { minute: 41, team: 'away', type: 'goal', playerId: 'away-st' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  assert.ok(result.sides.home.substitutions.some(event =>
    event.playerOffId === 'home-gk' && event.playerOnId === 'home-gk-elite-reserve'
  ), 'a keeper change is possible only for a compelling late-game quality gap');
});

test('an unavailable reserve goalkeeper is never selected for an outfield player', () => {
  const home = makeSquad('home');
  home.bench = [
    player('home-gk-only-bench', 'GK', 90),
    player('home-wing-bench', 'RW', 76)
  ];
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', home, 'press'),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  assert.ok(result.sides.home.substitutions.every(event =>
    event.playerOnId !== 'home-gk-only-bench'
  ), 'a goalkeeper may replace only another goalkeeper');
});

test('centre-backs remain eligible for a late attacking change when no other outfield role is available', () => {
  const home = {
    starters: [player('home-gk', 'GK', 82), player('home-cb', 'CB', 78)],
    bench: [player('home-cb-reserve', 'CB', 77)]
  };
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 18, team: 'away', type: 'goal', playerId: 'away-st' },
      { minute: 41, team: 'away', type: 'goal', playerId: 'away-st' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    maxSubstitutions: 1,
    random: () => 0.5
  });
  assert.equal(result.sides.home.substitutions.length, 1);
  assert.equal(result.sides.home.substitutions[0].playerOffId, 'home-cb');
  assert.equal(result.sides.home.substitutions[0].playerOnId, 'home-cb-reserve');
});

test('central midfielders remain eligible for a fresh-legs change when required', () => {
  const home = {
    starters: [player('home-gk', 'GK', 82), player('home-cm', 'CM', 72)],
    bench: [player('home-cm-reserve', 'CM', 78)]
  };
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    maxSubstitutions: 1,
    random: () => 0.5
  });
  assert.equal(result.sides.home.substitutions.length, 1);
  assert.equal(result.sides.home.substitutions[0].playerOffId, 'home-cm');
  assert.equal(result.sides.home.substitutions[0].playerOnId, 'home-cm-reserve');
});


test('substitution events preserve both players positions and explain tactical role changes', () => {
  const home = {
    starters: [player('home-gk', 'GK', 82), player('home-lb', 'LB', 75)],
    bench: [player('home-wing', 'LW', 82)]
  };
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 18, team: 'away', type: 'goal', playerId: 'away-st' },
      { minute: 41, team: 'away', type: 'goal', playerId: 'away-st' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    maxSubstitutions: 1,
    random: () => 0.5
  });
  const substitution = result.sides.home.substitutions[0];
  assert.ok(substitution);
  assert.equal(substitution.positionOff, 'LB');
  assert.equal(substitution.positionOn, 'LW');
  assert.equal(substitution.roleFit, 0.22);
  assert.equal(substitution.roleChange, 'Đổi vai trò');
});


test('match timeline applies substitutions only after their displayed minute', () => {
  const home = makeSquad('timeline-home');
  const away = makeSquad('timeline-away');
  const incoming = home.bench.find(item => item.id === 'timeline-home-wing2');
  const events = [{
    minute: 57,
    team: 'home',
    type: 'substitution',
    playerOffId: 'timeline-home-lw',
    playerOnId: incoming.id
  }];
  const segments = Squad.buildMatchTimeline({
    events,
    home: side('home', home),
    away: side('away', away),
    duration: 90,
    phaseLength: 15
  });
  const beforeChange = segments.find(segment => segment.fromMinute === 46);
  const changeMinute = segments.find(segment => segment.fromMinute === 58);
  assert.ok(beforeChange);
  assert.ok(changeMinute);
  assert.equal(beforeChange.toMinute, 57);
  assert.equal(beforeChange.homePlayerIds.includes('timeline-home-lw'), true);
  assert.equal(beforeChange.homePlayerIds.includes(incoming.id), false);
  assert.equal(changeMinute.homePlayerIds.includes('timeline-home-lw'), false);
  assert.equal(changeMinute.homePlayerIds.includes(incoming.id), true);
  assert.equal(changeMinute.homePlayers.length, 11);
});

test('match timeline handles injury replacement and red-card dismissal at the correct minute', () => {
  const home = makeSquad('timeline-exit-home');
  const away = makeSquad('timeline-exit-away');
  const replacement = home.bench.find(item => item.id === 'timeline-exit-home-cb3');
  const events = [
    {
      minute: 40,
      team: 'home',
      type: 'injury',
      playerId: 'timeline-exit-home-cb1'
    },
    {
      minute: 40,
      team: 'home',
      type: 'substitution',
      playerOffId: 'timeline-exit-home-cb1',
      playerOnId: replacement.id
    },
    {
      minute: 72,
      team: 'away',
      type: 'red',
      playerId: 'timeline-exit-away-cm1'
    }
  ];
  const segments = Squad.buildMatchTimeline({
    events,
    home: side('home', home),
    away: side('away', away),
    duration: 90
  });
  const afterInjurySub = segments.find(segment => segment.fromMinute === 41);
  const beforeRed = segments.find(segment => segment.fromMinute === 61);
  const afterRed = segments.find(segment => segment.fromMinute === 73);
  assert.ok(afterInjurySub && beforeRed && afterRed);
  assert.equal(afterInjurySub.homePlayers.length, 11);
  assert.equal(afterInjurySub.homePlayerIds.includes(replacement.id), true);
  assert.equal(afterRed.awayPlayers.length, 10);
  assert.equal(afterRed.awayPlayerIds.includes('timeline-exit-away-cm1'), false);
  assert.equal(beforeRed.awayPlayers.length, 11);
});

test('match timeline includes extra-time substitution waves and injury exits without replacements', () => {
  const home = makeSquad('timeline-et-home');
  const away = makeSquad('timeline-et-away');
  const events = [
    {
      minute: 96,
      team: 'home',
      type: 'substitution',
      playerOffId: 'timeline-et-home-st',
      playerOnId: 'timeline-et-home-st2'
    },
    {
      minute: 109,
      team: 'away',
      type: 'injury',
      playerId: 'timeline-et-away-cb1'
    }
  ];
  const segments = Squad.buildMatchTimeline({
    events,
    home: side('home', home),
    away: side('away', away),
    duration: 120
  });
  const beforeEtSub = segments.find(segment => segment.fromMinute === 91);
  const afterEtSub = segments.find(segment => segment.fromMinute === 97);
  const afterEtInjury = segments.find(segment => segment.fromMinute === 110);
  assert.ok(beforeEtSub && afterEtSub && afterEtInjury);
  assert.equal(beforeEtSub.homePlayerIds.includes('timeline-et-home-st'), true);
  assert.equal(afterEtSub.homePlayerIds.includes('timeline-et-home-st'), false);
  assert.equal(afterEtSub.homePlayerIds.includes('timeline-et-home-st2'), true);
  assert.equal(afterEtInjury.awayPlayers.length, 10);
});


test('extra-time continuation replays first-leg substitutions and schedules only the 105-minute wave', () => {
  const home = makeSquad('continuation-home');
  const away = makeSquad('continuation-away');
  const existing = {
    minute: 57,
    team: 'home',
    type: 'substitution',
    player: 'continuation-home-st2',
    playerOn: 'continuation-home-st2',
    playerOnId: 'continuation-home-st2',
    playerOff: 'continuation-home-st',
    playerOffId: 'continuation-home-st',
    positionOn: 'ST',
    positionOff: 'ST',
    windowType: 'first',
    tacticalIntent: 'attack'
  };
  const result = Squad.runSubstitutionEngine({
    events: [existing],
    home: side('home', home),
    away: side('away', away),
    duration: 120,
    maxSubstitutions: 6,
    maxWindows: 4,
    fromMinute: 91,
    preserveExistingSubstitutions: true,
    random: () => 0
  });
  const homeSubs = result.sides.home.substitutions;
  assert.equal(homeSubs.filter(event => event.minute === 57).length, 1);
  assert.equal(homeSubs.some(event => event.minute < 91 && event.minute !== 57), false,
    'the continuation must not invent new first-half or second-half waves');
  assert.equal(homeSubs.some(event => event.minute === 105), true);
  assert.equal(result.sides.home.substitutionCount, homeSubs.length);
  assert.equal(result.events.filter(event =>
    event.type === 'substitution' && event.minute === 57
  ).length, 1);
});


test('elite status and captaincy protect a player from routine rotation when an alternative can be selected', () => {
  const squad = makeSquad('protected');
  const active = squad.starters.map(candidate => ({ ...candidate, stamina: 100 }));
  const widePlayer = active.find(candidate => candidate.id === 'protected-rw');
  widePlayer.ovr = 60;
  widePlayer.stamina = 0;

  const context = { tactic: 'balanced', minute: 60, difference: 0, bench: squad.bench };
  const ordinaryChoice = Squad.chooseOutgoingPlayer(active, 'fresh', context);
  assert.equal(ordinaryChoice.id, widePlayer.id,
    'the exhausted wide player is the natural rotation choice before protection is applied');

  widePlayer.status = 'Siêu sao';
  const superstarChoice = Squad.chooseOutgoingPlayer(active, 'fresh', context);
  assert.notEqual(superstarChoice.id, widePlayer.id,
    'a superstar should be retained when another suitable player can be rotated');

  widePlayer.status = 'Trụ cột';
  const coreChoice = Squad.chooseOutgoingPlayer(active, 'fresh', context);
  assert.notEqual(coreChoice.id, widePlayer.id,
    'a core player should receive additional retention protection');

  widePlayer.status = '';
  widePlayer.stamina = 80;
  widePlayer.isCaptain = true;
  const captainChoice = Squad.chooseOutgoingPlayer(active, 'fresh', context);
  assert.notEqual(captainChoice.id, widePlayer.id,
    'captaincy should also influence routine substitution selection');
});

test('a goal in the same displayed minute as a substitution belongs to the pre-change lineup', () => {
  const home = makeSquad('same-minute-home');
  const away = makeSquad('same-minute-away');
  const outgoing = home.starters.find(candidate => candidate.id === 'same-minute-home-rw');
  const incoming = home.bench.find(candidate => candidate.id === 'same-minute-home-wing2');
  const result = Squad.runSubstitutionEngine({
    events: [
      {
        minute: 57, team: 'home', type: 'substitution',
        playerOffId: outgoing.id, playerOnId: incoming.id,
        player: incoming.name, playerId: incoming.id
      },
      {
        minute: 57, team: 'home', type: 'goal',
        player: outgoing.name, playerId: outgoing.id,
        scorer: outgoing.name, scorerId: outgoing.id
      }
    ],
    home: side('home', home),
    away: side('away', away),
    maxSubstitutions: 0,
    maxWindows: 0,
    random: () => 0.5
  });

  const goal = result.events.find(event => event.type === 'goal' && event.team === 'home');
  assert.equal(goal.scorerId, outgoing.id,
    'a substitution at 57 minutes must not rewrite a goal credited at 57 minutes');

  const segments = Squad.buildMatchTimeline({
    events: result.events,
    home: side('home', home),
    away: side('away', away),
    duration: 90
  });
  const minute57 = segments.find(segment => segment.fromMinute <= 57 && segment.toMinute >= 57);
  const minute58 = segments.find(segment => segment.fromMinute === 58);
  assert.ok(minute57.homePlayerIds.includes(outgoing.id));
  assert.equal(minute57.homePlayerIds.includes(incoming.id), false);
  assert.equal(minute58.homePlayerIds.includes(outgoing.id), false);
  assert.ok(minute58.homePlayerIds.includes(incoming.id));
});

test('a goal in the same displayed minute as a red card belongs to the pre-dismissal lineup', () => {
  const home = makeSquad('same-red-home');
  const away = makeSquad('same-red-away');
  const scorer = home.starters.find(candidate => candidate.id === 'same-red-home-st');
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 68, team: 'home', type: 'red', player: scorer.name, playerId: scorer.id },
      {
        minute: 68, team: 'home', type: 'goal',
        player: scorer.name, playerId: scorer.id,
        scorer: scorer.name, scorerId: scorer.id
      }
    ],
    home: side('home', home),
    away: side('away', away),
    maxSubstitutions: 0,
    maxWindows: 0,
    random: () => 0.5
  });

  const goal = result.events.find(event => event.type === 'goal' && event.team === 'home');
  assert.equal(goal.scorerId, scorer.id,
    'a red card at 68 minutes must affect the lineup from 69, not retroactively remove the scorer');
  const segments = Squad.buildMatchTimeline({
    events: result.events,
    home: side('home', home),
    away: side('away', away),
    duration: 90
  });
  const minute69 = segments.find(segment => segment.fromMinute === 69);
  assert.ok(minute69);
  assert.equal(minute69.homePlayerIds.includes(scorer.id), false);
});


test('active-player trait provenance is validated before AI World receives match events', () => {
  const home = makeSquad('trait-provenance-home');
  const away = makeSquad('trait-provenance-away');
  const striker = home.starters.find(player => player.id === 'trait-provenance-home-st');
  const result = Squad.runSubstitutionEngine({
    events: [
      {
        minute: 22, team: 'home', type: 'trait',
        player: striker.name, playerId: striker.id,
        traitName: 'Sát thủ vòng cấm',
        traitDesc: 'Trait không thuộc cầu thủ này'
      },
      {
        minute: 54, team: 'home', type: 'goal',
        player: away.starters[0].name, playerId: away.starters[0].id,
        scorer: striker.name, scorerId: striker.id,
        assist: striker.name, assistId: striker.id,
        traitName: 'Sát thủ vòng cấm',
        traitDesc: 'Trait không thuộc người ghi bàn'
      }
    ],
    home: side('home', home),
    away: side('away', away),
    maxSubstitutions: 0,
    maxWindows: 0,
    random: () => 0.5
  });
  assert.equal(result.events.some(event => event.type === 'trait'), false,
    'a trait highlight with the wrong player trait must be removed at source');
  const goal = result.events.find(event => event.type === 'goal' && event.team === 'home');
  assert.ok(goal, 'the valid goal itself must remain in the match');
  assert.equal(goal.traitName, null);
  assert.equal(goal.traitDesc, null);
  assert.equal(goal.scorerId, striker.id);
  assert.equal(goal.playerId, striker.id,
    'playerId and scorerId must resolve to the same active goal scorer');
  assert.equal(goal.player, striker.name);
  assert.equal(goal.assistId, null,
    'a remapped scorer must never remain their own assister');
  assert.equal(goal.assist, null);
});


test('off-pitch yellow cards and fouls are not transferred to the incoming substitute', () => {
  const home = makeSquad('off-pitch-discipline-home');
  const away = makeSquad('off-pitch-discipline-away');
  const outgoing = home.starters.find(player => player.id === 'off-pitch-discipline-home-rw');
  const incoming = home.bench.find(player => player.id === 'off-pitch-discipline-home-wing2');
  const result = Squad.runSubstitutionEngine({
    events: [
      {
        minute: 57, team: 'home', type: 'substitution',
        playerOff: outgoing.name, playerOffId: outgoing.id,
        playerOn: incoming.name, playerOnId: incoming.id,
        player: incoming.name, playerId: incoming.id
      },
      {
        minute: 58, team: 'home', type: 'yellow',
        player: outgoing.name, playerId: outgoing.id
      },
      {
        minute: 59, team: 'home', type: 'foul',
        player: outgoing.name, playerId: outgoing.id
      }
    ],
    home: side('home', home),
    away: side('away', away),
    maxSubstitutions: 0,
    maxWindows: 0,
    random: () => 0.5
  });
  assert.equal(result.events.some(event =>
    event.type === 'yellow' && event.playerId === outgoing.id
  ), false);
  assert.equal(result.events.some(event =>
    event.type === 'foul' && event.playerId === outgoing.id
  ), false);
  assert.equal(result.events.some(event =>
    (event.type === 'yellow' || event.type === 'foul') && event.playerId === incoming.id
  ), false, 'disciplinary events must never be reassigned to a substitute');
});


test('a same-minute substitution cannot replace a player who was sent off', () => {
  const home = makeSquad('same-minute-red-home');
  const away = makeSquad('same-minute-red-away');
  const outgoing = home.starters.find(player => player.id === 'same-minute-red-home-rw');
  const incoming = home.bench.find(player => player.id === 'same-minute-red-home-wing2');
  const events = [
    { minute: 57, team: 'home', type: 'red', player: outgoing.name, playerId: outgoing.id },
    {
      minute: 57, team: 'home', type: 'substitution',
      playerOff: outgoing.name, playerOffId: outgoing.id,
      playerOn: incoming.name, playerOnId: incoming.id,
      player: incoming.name, playerId: incoming.id
    }
  ];
  const timeline = Squad.buildMatchTimeline({
    events,
    home: side('home', home),
    away: side('away', away),
    duration: 90
  });
  const afterMinute = timeline.find(segment => segment.fromMinute === 58);
  assert.ok(afterMinute);
  assert.equal(afterMinute.homePlayers.length,10,
    'the dismissed player must leave the team short-handed');
  assert.equal(afterMinute.homePlayerIds.includes(incoming.id),false,
    'a same-minute substitution cannot restore the dismissed player count');

  const result = Squad.runSubstitutionEngine({
    events,
    home: side('home', home),
    away: side('away', away),
    maxSubstitutions:0,
    maxWindows:0,
    random:()=>0.5
  });
  assert.equal(result.events.some(event=>event.type==='substitution'),false);
  assert.equal(result.sides.home.activePlayers.length,10);
});


test('a manager substitution order replaces automatic waves and executes the chosen players at the chosen minute',()=>{
 const home=makeSquad('home'),away=makeSquad('away');
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),
  away:side('away',away),
  plannedSubstitutions:{
   home:[{minute:57,playerOffId:'home-st',playerOnId:'home-st2',intent:'attack'}]
  },
  random:()=>0.5
 });
 const changes=result.sides.home.substitutions;
 assert.equal(changes.length,1,
  'a saved manager plan suppresses AI tactical waves for that side');
 assert.equal(changes[0].minute,57);
 assert.equal(changes[0].playerOffId,'home-st');
 assert.equal(changes[0].playerOnId,'home-st2');
 assert.equal(changes[0].managerPlanned,true);
 assert.equal(changes[0].reason,'Theo kế hoạch HLV');
 assert.equal(result.sides.home.minutes['home-st'],57);
 assert.equal(result.sides.home.minutes['home-st2'],33);
 assert.deepEqual(result.sides.home.plannedSubstitutionResults.map(item=>item.status),['applied']);
 assert.ok(result.sides.away.substitutions.length>0,
  'the unmanaged opponent still uses normal AI substitution behaviour');
});

test('manager plans can use half-time and three in-play windows within the five-sub cap',()=>{
 const home=makeSquad('home'),away=makeSquad('away');
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),
  away:side('away',away),
  plannedSubstitutions:{
   home:[
    {minute:46,playerOffId:'home-lw',playerOnId:'home-wing2',intent:'attack'},
    {minute:46,playerOffId:'home-st',playerOnId:'home-st2',intent:'attack'},
    {minute:57,playerOffId:'home-cm1',playerOnId:'home-cam2',intent:'fresh'},
    {minute:73,playerOffId:'home-rw',playerOnId:'home-young-lw',intent:'attack'},
    {minute:83,playerOffId:'home-cdm',playerOnId:'home-cb3',intent:'defend'}
   ]
  },
  random:()=>0.5
 });
 const homeResult=result.sides.home;
 assert.equal(homeResult.substitutions.length,5);
 assert.equal(homeResult.substitutionCount,5);
 assert.equal(homeResult.halftimeSubstitutionCount,2);
 assert.deepEqual(homeResult.substitutionWindows,[57,73,83]);
 assert.equal(homeResult.plannedSubstitutionResults.filter(item=>item.status==='applied').length,5);
 assert.ok(homeResult.substitutions.every(event=>event.managerPlanned===true));
});

test('invalid or unavailable manager substitution orders are reported and never replaced by random AI waves',()=>{
 const home=makeSquad('home'),away=makeSquad('away');
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),
  away:side('away',away),
  plannedSubstitutions:{
   home:[{minute:57,playerOffId:'home-not-on-pitch',playerOnId:'home-st2',intent:'attack'}]
  },
  random:()=>0.5
 });
 assert.equal(result.sides.home.substitutions.length,0);
 assert.deepEqual(result.sides.home.plannedSubstitutionResults.map(item=>({
  status:item.status,reason:item.reason
 })),[{status:'skipped',reason:'player-not-on-pitch'}]);
});
