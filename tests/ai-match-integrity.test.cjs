'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Integrity = require('../ai/ai-match-integrity.js');

function match(events) {
  return {
    home: 'North FC', away: 'South FC',
    scoreHome: events.filter(e => e.type === 'goal' && e.team === 'North FC').length,
    scoreAway: events.filter(e => e.type === 'goal' && e.team === 'South FC').length,
    events
  };
}

test('zero-valued player IDs are audited after a red card', () => {
  const result = Integrity.auditMatch(match([
    { type: 'red', team: 'South FC', playerId: 0, minute: 20 },
    { type: 'goal', team: 'South FC', scorerId: 0, minute: 35 }
  ]));
  assert.ok(result.issues.some(issue => issue.code === 'EVENT_AFTER_RED_CARD'));
  assert.equal(result.summary.redCards, 1);
});

test('zero-valued dismissed player IDs are checked when credited with an assist', () => {
  const result = Integrity.auditMatch(match([
    { type: 'red', team: 'South FC', playerId: 0, minute: 20 },
    { type: 'goal', team: 'North FC', scorerId: 7, assistId: 0, minute: 35 }
  ]));
  assert.ok(result.issues.some(issue => issue.code === 'ASSIST_AFTER_RED_CARD'));
});

test('numeric and string forms of a player ID are treated as the same identity', () => {
  const result = Integrity.auditMatch(match([
    { type: 'red', team: 'South FC', playerId: 0, minute: 20 },
    { type: 'red', team: 'South FC', scorerId: '0', minute: 30 }
  ]));
  assert.ok(result.issues.some(issue => issue.code === 'DUPLICATE_RED_CARD'));
  assert.equal(result.summary.redCards, 1);
});

test('second-yellow linkage supports zero-valued player IDs without flagging the linked caution', () => {
  const first = { type: 'yellow', team: 'South FC', playerId: 0, minute: 20 };
  const second = { type: 'yellow', team: 'South FC', playerId: 0, minute: 60 };
  const result = Integrity.auditMatch(match([
    first, second,
    { type: 'red', team: 'South FC', playerId: 0, minute: 60, of: second }
  ]));
  assert.equal(result.issues.some(issue => issue.code === 'SECOND_YELLOW_SEQUENCE_INVALID'), false);
  assert.equal(result.issues.some(issue => issue.code === 'EVENT_AFTER_RED_CARD'), false);
});

test('auditMany continues to report invalid records independently', () => {
  const result = Integrity.auditMany([
    match([{ type: 'red', team: 'South FC', playerId: 0, minute: 20 },
      { type: 'goal', team: 'South FC', scorerId: 0, minute: 35 }]),
    match([{ type: 'goal', team: 'North FC', scorerId: 9, minute: 12 }])
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.invalid, 1);
  assert.equal(result.valid, 1);
});
