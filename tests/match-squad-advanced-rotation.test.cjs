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
  assert.match(source, /getClubMatchLineup\(clubName, status\.available\)/);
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


test('substitution timeline exposes the correct active XI immediately before and after an injury change', () => {
  const home = {
    starters: [
      player('timeline-gk', 'GK', 82),
      player('timeline-cb', 'CB', 78)
    ],
    bench: [player('timeline-cb-reserve', 'CB', 77)]
  };
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 30, team: 'home', type: 'injury', player: 'timeline-cb', playerId: 'timeline-cb' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });
  const timeline = result.sides.home.lineupTimeline;
  assert.ok(timeline.some(entry => entry.minute === 0 && entry.type === 'kickoff'));
  assert.ok(timeline.some(entry => entry.minute === 30 && entry.type === 'substitution'));
  const before = Squad.getActivePlayersAtMinute(result.sides.home, 30, { moment: 'before' });
  const after = Squad.getActivePlayersAtMinute(result.sides.home, 30, { moment: 'after' });
  assert.ok(before.some(player => player.id === 'timeline-cb'));
  assert.ok(!before.some(player => player.id === 'timeline-cb-reserve'));
  assert.ok(after.some(player => player.id === 'timeline-cb-reserve'));
  assert.ok(!after.some(player => player.id === 'timeline-cb'));
  assert.deepEqual(
    result.sides.home.appearanceIntervals.find(row => row.playerId === 'timeline-cb'),
    { playerId: 'timeline-cb', enteredAt: 0, exitedAt: 30 }
  );
});

test('red-card timeline records a permanent reduction in the active XI', () => {
  const home = {
    starters: [player('red-timeline-gk', 'GK', 82), player('red-timeline-cb', 'CB', 78)],
    bench: [player('red-timeline-cover', 'CB', 77)]
  };
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 35, team: 'home', type: 'red', player: 'red-timeline-cb', playerId: 'red-timeline-cb' }
    ],
    home: side('home', home),
    away: side('away', makeSquad('away')),
    random: () => 0.9
  });
  const before = Squad.getActivePlayersAtMinute(result.sides.home, 35, { moment: 'before' });
  const after = Squad.getActivePlayersAtMinute(result.sides.home, 35, { moment: 'after' });
  assert.ok(before.some(player => player.id === 'red-timeline-cb'));
  assert.ok(!after.some(player => player.id === 'red-timeline-cb'));
  assert.equal(after.length, 1);
  assert.equal(result.sides.home.minutes['red-timeline-cb'], 35);
});
