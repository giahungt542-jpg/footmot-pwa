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


test('a core CDM is protected from routine attacking substitutions when midfield alternatives exist', () => {
  const squad = makeSquad('home');
  const coreCdm = squad.starters.find(player => player.id === 'home-cdm');
  const replaceableCentralMid = squad.starters.find(player => player.id === 'home-cm1');
  coreCdm.status = 'Trụ cột';
  replaceableCentralMid.status = 'Tân binh';

  const outgoing = Squad.chooseOutgoingPlayer(
    [coreCdm, replaceableCentralMid, squad.starters.find(player => player.id === 'home-cm2')],
    'attack',
    { tactic: 'balanced', minute: 57, difference: -2, bench: squad.bench }
  );

  assert.notEqual(outgoing.id, coreCdm.id,
    'the engine should prefer an available central-midfield alternative over the core CDM');
});

test('substitution events retain both roles so the match timeline can explain the position change', () => {
  const squad = makeSquad('home');
  squad.bench = [player('home-cdm-cover', 'CDM', 74)];
  const result = Squad.runSubstitutionEngine({
    events: [{ minute: 29, team: 'home', type: 'injury', playerId: 'home-cdm' }],
    home: side('home', squad),
    away: side('away', makeSquad('away')),
    random: () => 0.5
  });

  const sub = result.sides.home.substitutions[0];
  assert.ok(sub);
  assert.equal(sub.playerOffPosition, 'CDM');
  assert.equal(sub.playerOnPosition, 'CDM');
});


test('a substitute cannot inherit the outgoing scorer trait badge or its player-specific description', () => {
  const drogbak = player('drogbak', 'ST', 90, { name: 'Didie Drogbak', trait: 'Sát thủ vòng cấm' });
  const fran = player('fran-lampardio', 'ST', 88, { name: 'Fran Lampardio', trait: 'Sút xa' });
  const events = [
    {
      minute: 83, team: 'home', type: 'substitution',
      playerOff: drogbak.name, playerOffId: drogbak.id,
      playerOn: fran.name, playerOnId: fran.id
    },
    {
      minute: 85, team: 'home', type: 'trait',
      player: drogbak.name, playerId: drogbak.id,
      traitName: 'Sát thủ vòng cấm',
      traitDesc: 'Didie Drogbak thực hiện pha dứt điểm đặc trưng'
    },
    {
      minute: 90, team: 'home', type: 'goal',
      player: drogbak.name, playerId: drogbak.id,
      scorer: drogbak.name, scorerId: drogbak.id,
      traitName: 'Sát thủ vòng cấm',
      traitDesc: 'Didie Drogbak thực hiện cú sút chìm hiểm hóc'
    }
  ];

  const reconciled = Squad.reconcileEventActors(events, [{
    sideKey: 'home', eventKey: 'home', teamName: 'home',
    starters: [drogbak], bench: [fran]
  }]);

  const goal = reconciled.find(event => event.type === 'goal');
  assert.ok(goal);
  assert.equal(goal.scorerId, fran.id);
  assert.equal(goal.scorer, fran.name);
  assert.equal(goal.traitName, null,
    'a remapped goal must not keep the outgoing scorer trait');
  assert.equal(goal.traitDesc, null,
    'a player-specific trait description must not be attributed to the substitute');
  assert.equal(reconciled.some(event => event.type === 'trait'), false,
    'a trait highlight belonging to a player who has left the pitch must be dropped');
});
