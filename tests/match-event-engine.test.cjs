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
