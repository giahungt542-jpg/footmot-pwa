'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../ai/ai-match-event-engine.js');

test('yellow-card assignment keeps the two teams reasonably balanced', () => {
  let home = 0, away = 0;
  for (let i = 0; i < 9; i++) {
    const side = Engine.chooseCardSide(home, away, () => 0.9);
    if (side === 'home') home++;
    else away++;
    assert.ok(Math.abs(home - away) <= 2);
  }
});

test('goal scorer selection prefers a teammate after a player has scored twice', () => {
  const pool = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
  const events = [
    { type: 'goal', team: 'home', scorerId: 'p1' },
    { type: 'goal', team: 'home', scorerId: 'p1' }
  ];
  const pickFirst = players => players[0];
  const chosen = Engine.chooseGoalScorer(pool, events, 'home', pickFirst, () => 0.5);
  assert.equal(chosen.id, 'p2');
});

test('goal scorer selection still permits an occasional hat-trick', () => {
  const pool = [{ id: 'p1' }, { id: 'p2' }];
  const events = [
    { type: 'goal', team: 'home', scorerId: 'p1' },
    { type: 'goal', team: 'home', scorerId: 'p1' }
  ];
  const chosen = Engine.chooseGoalScorer(pool, events, 'home', players => players[0], () => 0.1);
  assert.equal(chosen.id, 'p1');
});

test('card timing avoids consecutive-minute cautions and keeps second-yellow red linked', () => {
  const first = { id: 'y1', type: 'yellow', team: 'home', playerId: 'p1', minute: 20 };
  const second = { id: 'y2', type: 'yellow', team: 'away', playerId: 'p2', minute: 21 };
  const linkedRed = { id: 'r2', type: 'red', team: 'away', playerId: 'p2', minute: 21, of: second };
  const events = [first, second, linkedRed];
  Engine.spaceCardEvents(events, 2);
  assert.ok(Math.abs(first.minute - second.minute) >= 2);
  assert.equal(second.minute, linkedRed.minute);
  assert.equal(linkedRed.of.minute, second.minute);
  assert.ok(first.minute < second.minute);
});

test('red-card discipline filters scorerId after dismissal and removes dismissed assists', () => {
  const events = [
    { type: 'goal', team: 'home', minute: 20, scorerId: 'p1', assistId: 'p2', assist: 'P2' },
    { type: 'red', team: 'away', minute: 45, playerId: 'p1' },
    { type: 'goal', team: 'home', minute: 60, scorerId: 'p1', assistId: 'p3', assist: 'P3' },
    { type: 'red', team: 'away', minute: 50, playerId: 'p2' },
    { type: 'goal', team: 'home', minute: 70, scorerId: 'p3', assistId: 'p2', assist: 'P2' }
  ];

  const clean = Engine.enforceRedCardDiscipline(events);
  assert.equal(clean.some(event => event.type === 'goal' && event.scorerId === 'p1' && event.minute === 60), false);
  assert.equal(clean.some(event => event.type === 'goal' && event.scorerId === 'p1' && event.minute === 20), true);
  const assistedAfterDismissal = clean.find(event =>
    event.type === 'goal' && event.scorerId === 'p3' && event.minute === 70
  );
  assert.ok(assistedAfterDismissal);
  assert.equal(assistedAfterDismissal.assistId, null);
  assert.equal(assistedAfterDismissal.assist, null);
});

test('red-card discipline preserves the second-yellow event and its linked dismissal', () => {
  const firstYellow = { type: 'yellow', team: 'home', playerId: 'p1', minute: 20 };
  const secondYellow = { type: 'yellow', team: 'home', playerId: 'p1', minute: 61 };
  const linkedRed = { type: 'red', team: 'home', playerId: 'p1', minute: 61, of: secondYellow };
  const events = [firstYellow, secondYellow, linkedRed];

  const clean = Engine.enforceRedCardDiscipline(events);
  assert.equal(clean.includes(firstYellow), true);
  assert.equal(clean.includes(secondYellow), true);
  assert.equal(clean.includes(linkedRed), true);
});
