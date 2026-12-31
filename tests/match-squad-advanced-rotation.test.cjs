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
  assert.equal(result.sides.home.minutes[first.playerOnId], 33);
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
