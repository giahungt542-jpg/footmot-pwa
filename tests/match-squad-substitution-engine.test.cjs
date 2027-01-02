'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Squad = require('../ai/ai-squad-match-engine.js');

function player(id, position, ovr = 75) {
  return { id, name: id, position, ovr, trait: '' };
}

function makeSquad() {
  return {
    starters: [
      player('gk', 'GK', 82),
      player('lb', 'LB'), player('cb1', 'CB'), player('cb2', 'CB'), player('rb', 'RB'),
      player('cm1', 'CM'), player('cdm', 'CDM'), player('cm2', 'CM'),
      player('lw', 'LW'), player('st', 'ST'), player('rw', 'RW')
    ],
    bench: [
      player('gk2', 'GK', 65), player('cb3', 'CB', 73), player('fb2', 'LB/RB', 72),
      player('cm3', 'CM', 74), player('cam2', 'CAM', 76),
      player('st2', 'ST', 78), player('wing2', 'LW/RW', 77)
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


test('manager-planned substitution orders override AI tactical waves and return explicit feedback', () => {
  const homeSquad = makeSquad();
  const awaySquad = makeSquad();
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', homeSquad),
    away: side('away', awaySquad),
    plannedSubstitutions: {
      home: [{
        minute: 57,
        playerOffId: 'cm1',
        playerOnId: 'cm3',
        intent: 'attack'
      }]
    },
    random: () => 0.5
  });

  const managerOrder = result.sides.home.plannedSubstitutionResults;
  assert.equal(managerOrder.length, 1);
  assert.equal(managerOrder[0].status, 'applied');
  assert.equal(managerOrder[0].playerOffId, 'cm1');
  assert.equal(managerOrder[0].playerOnId, 'cm3');
  assert.equal(result.sides.home.substitutions.filter(event => event.managerPlanned).length, 1);
  assert.equal(result.sides.home.activePlayers.some(player => player.id === 'cm3'), true);
  assert.equal(result.sides.home.activePlayers.some(player => player.id === 'cm1'), false);
  assert.equal(result.sides.away.plannedSubstitutionResults.length, 0,
    'the opponent remains under AI substitution control');
});

test('formation selector respects saved XI IDs and builds a distinct, position-aware bench', () => {
  const squad = makeSquad();
  const all = [...squad.starters, ...squad.bench];
  const saved = squad.starters.map(p => p.id);
  const selected = Squad.selectStartingXI(all, {
    formation: '4-3-3',
    preferredIds: saved
  });

  assert.equal(selected.formation, '4-3-3');
  assert.equal(selected.starters.length, 11);
  assert.equal(selected.bench.length, all.length - 11);
  assert.deepEqual(selected.starters.map(p => p.id), saved);
  assert.equal(new Set([...selected.starters, ...selected.bench].map(p => p.id)).size, all.length);
  assert.equal(Squad.positionFit(squad.starters[0], 'GK'), 1);
  assert.ok(Squad.positionFit(squad.starters[1], 'LB') > Squad.positionFit(squad.starters[1], 'ST'));
});

test('injured starter is replaced by an available player with the closest role', () => {
  const squad = makeSquad();
  const result = Squad.runSubstitutionEngine({
    events: [{ minute: 33, team: 'home', type: 'injury', player: 'cb1', playerId: 'cb1' }],
    home: side('home', squad),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  const sub = result.sides.home.substitutions[0];
  assert.ok(sub);
  assert.equal(sub.minute, 33);
  assert.equal(sub.playerOffId, 'cb1');
  assert.equal(sub.playerOnId, 'cb3');
  assert.equal(sub.reason, 'Chấn thương');
  assert.equal(result.sides.home.activePlayers.some(p => p.id === 'cb1'), false);
  assert.equal(result.sides.home.activePlayers.some(p => p.id === 'cb3'), true);
  assert.equal(result.sides.home.minutes.cb1, 33);
  assert.equal(result.sides.home.minutes.cb3, 57);
});

test('a two-goal deficit triggers attacking changes and a two-goal lead triggers defensive cover', () => {
  const homeSquad = makeSquad();
  const awaySquad = makeSquad();
  const events = [
    { minute: 18, team: 'away', type: 'goal', playerId: 'st', scorerId: 'st' },
    { minute: 41, team: 'away', type: 'goal', playerId: 'st', scorerId: 'st' }
  ];
  const result = Squad.runSubstitutionEngine({
    events,
    home: side('home', homeSquad),
    away: side('away', awaySquad),
    random: () => 0.5
  });

  const homeSubs = result.sides.home.substitutions;
  const awaySubs = result.sides.away.substitutions;
  assert.ok(homeSubs.some(event => event.tacticalIntent === 'attack'));
  assert.ok(homeSubs.some(event => ['st2', 'wing2'].includes(event.playerOnId)));
  assert.ok(awaySubs.some(event => event.tacticalIntent === 'defend'));
  assert.ok(awaySubs.some(event => ['cb3', 'fb2'].includes(event.playerOnId)));
});

test('red cards reduce the active side to ten and never directly replace the dismissed player', () => {
  const squad = makeSquad();
  const result = Squad.runSubstitutionEngine({
    events: [{ minute: 52, team: 'home', type: 'red', player: 'cb1', playerId: 'cb1' }],
    home: side('home', squad),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  assert.equal(result.sides.home.activePlayers.length, 10);
  assert.equal(result.sides.home.activePlayers.some(p => p.id === 'cb1'), false);
  assert.equal(result.sides.home.substitutions.some(event =>
    event.playerOffId === 'cb1' || event.playerOnId === 'cb1'
  ), false);
});


test('second-yellow dismissals remove the player and preserve the linked yellow event', () => {
  const squad = makeSquad();
  const secondYellow = {
    minute: 35, team: 'home', type: 'yellow', player: 'cb1', playerId: 'cb1'
  };
  const dismissal = {
    minute: 35, team: 'home', type: 'red', player: 'cb1', playerId: 'cb1',
    of: secondYellow
  };
  const result = Squad.runSubstitutionEngine({
    events: [secondYellow, dismissal],
    home: side('home', squad),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  assert.equal(result.sides.home.activePlayers.length, 10);
  assert.equal(result.sides.home.activePlayers.some(player => player.id === 'cb1'), false);
  assert.equal(result.events.some(event => event.type === 'yellow' && event.playerId === 'cb1'), true);
  assert.equal(result.events.some(event => event.type === 'red' && event.playerId === 'cb1'), true);
  assert.equal(result.sides.home.substitutions.some(event =>
    event.playerOffId === 'cb1' || event.playerOnId === 'cb1'
  ), false);
  assert.ok(result.sides.home.substitutions.every(event => event.tacticalIntent === 'defend'));
});

test('an injury without a suitable available replacement leaves the side one player down', () => {
  const squad = makeSquad();
  squad.bench = [];
  const result = Squad.runSubstitutionEngine({
    events: [{ minute: 29, team: 'home', type: 'injury', player: 'gk', playerId: 'gk' }],
    home: side('home', squad),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  assert.equal(result.sides.home.substitutions.length, 0);
  assert.equal(result.sides.home.activePlayers.length, 10);
  assert.equal(result.sides.home.activePlayers.some(p => p.id === 'gk'), false);
});

test('later events are attributed only to players on the pitch after a substitution', () => {
  const squad = makeSquad();
  const result = Squad.runSubstitutionEngine({
    events: [
      { minute: 30, team: 'home', type: 'injury', player: 'cb1', playerId: 'cb1' },
      { minute: 68, team: 'home', type: 'goal', player: 'cb1', playerId: 'cb1', scorer: 'cb1', scorerId: 'cb1' }
    ],
    home: side('home', squad),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  const goal = result.events.find(event => event.type === 'goal' && event.team === 'home');
  assert.ok(goal);
  assert.notEqual(goal.scorerId, 'cb1');
  assert.ok(result.sides.home.activePlayers.some(p => p.id === goal.scorerId));
});

test('substitution limits are capped at five players and three windows', () => {
  const home = makeSquad();
  home.bench = [
    player('b1', 'ST'), player('b2', 'LW'), player('b3', 'RW'),
    player('b4', 'CB'), player('b5', 'CM'), player('b6', 'CDM'), player('b7', 'RB')
  ];
  const events = [
    { minute: 10, team: 'home', type: 'injury', playerId: 'lb' },
    { minute: 15, team: 'home', type: 'injury', playerId: 'cb1' },
    { minute: 20, team: 'home', type: 'injury', playerId: 'cb2' },
    { minute: 25, team: 'home', type: 'injury', playerId: 'rb' },
    { minute: 30, team: 'home', type: 'injury', playerId: 'cm1' },
    { minute: 40, team: 'home', type: 'injury', playerId: 'cm2' },
    { minute: 50, team: 'home', type: 'injury', playerId: 'cdm' },
    { minute: 52, team: 'away', type: 'goal' },
    { minute: 53, team: 'away', type: 'goal' }
  ];
  const result = Squad.runSubstitutionEngine({
    events,
    home: side('home', home),
    away: side('away', makeSquad()),
    random: () => 0.5
  });

  assert.ok(result.sides.home.substitutionCount <= 5);
  assert.ok(result.sides.home.substitutionWindows.length <= 3);
  assert.equal(result.sides.home.substitutions.length, result.sides.home.substitutionCount);
});


test('club depth generation fills to a realistic squad target with stable real-player IDs', () => {
  const club = { name: 'Devilguy FC', domesticLeague: 'Premier League', size: 24, powerRating: 82 };
  const starters = makeSquad().starters;
  const added = Squad.createDepthPlayers(club, starters, club.size);
  const repeated = Squad.createDepthPlayers(club, [...starters, ...added], club.size);

  assert.equal(added.length, 13);
  assert.equal(repeated.length, 0);
  assert.equal(new Set(added.map(p => p.id)).size, added.length);
  assert.ok(added.every(p => p.club === club.name && p.rosterGenerated === true));
  assert.ok(added.every(p => !String(p.id).startsWith('gen-')));
  assert.ok(added.some(p => p.position === 'GK'));
  assert.ok(added.some(p => ['CB','LB','RB','LWB','RWB'].includes(p.position)));
  assert.ok(added.some(p => ['CM','CDM','CAM','LM','RM'].includes(p.position)));
  assert.ok(added.some(p => ['ST','CF','SS','LW','RW'].includes(p.position)));
});


test('knockout substitutions use the aggregate score as well as the current leg score', () => {
  const home = makeSquad();
  const away = makeSquad();
  const result = Squad.runSubstitutionEngine({
    events: [],
    home: side('home', home),
    away: side('away', away),
    scoreContext: { home: 0, away: 2 },
    random: () => 0.5
  });

  assert.ok(result.sides.home.substitutions.some(event => event.tacticalIntent === 'attack'));
  assert.ok(result.sides.away.substitutions.some(event => event.tacticalIntent === 'defend'));
});


test('exactly eleven registered players produce a starting XI with no substitutes', () => {
  const squad = makeSquad();
  const players = squad.starters;
  const selected = Squad.selectStartingXI(players, { formation: '4-3-3' });
  assert.equal(selected.starters.length, 11);
  assert.equal(selected.bench.length, 0);
  assert.equal(selected.starters.length + selected.bench.length, players.length);
});

test('synthetic emergency fillers can never be left on the substitute bench', () => {
  const squad = makeSquad();
  const all = [...squad.starters, player('gen-emergency-1', 'LW', 40)];
  const selected = Squad.selectStartingXI(all, { formation: '4-3-3' });
  assert.equal(selected.bench.some(p => String(p.id).startsWith('gen-')), false);
  assert.equal(selected.bench.length, 0);
});
