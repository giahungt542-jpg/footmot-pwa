'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('function pickScorerWeighted(');
const end = html.indexOf('\n/* ============================================================', start);
assert.ok(start >= 0 && end > start, 'production scorer-weight source markers must exist');
const scorerSource = html.slice(start, end);

function measureSelectionRatio(players, role, seed, iterations = 120000) {
  let state = seed >>> 0;
  const math = Object.create(Math);
  math.random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const context = { Math: math, seasonGoals: () => 0 };
  vm.runInNewContext(scorerSource, context);
  const counts = new Map(players.map(player => [player.id, 0]));
  for (let i = 0; i < iterations; i++) {
    const selected = context.pickScorerWeighted(players, role, false, false);
    counts.set(selected.id, counts.get(selected.id) + 1);
  }
  return counts.get(players[0].id) / counts.get(players[1].id);
}

function assertNearRatio(actual, expected, tolerance, label) {
  const relativeError = Math.abs(actual - expected) / expected;
  assert.ok(relativeError <= tolerance,
    label + ': observed ratio ' + actual.toFixed(3) +
    ', expected ' + expected.toFixed(3) +
    ', relative error ' + (relativeError * 100).toFixed(2) + '%');
}

test('simulated goal selection reflects OVR, superstar status and goal-specialist traits', () => {
  const ovrRatio = measureSelectionRatio([
    { id: 'elite-90', position: 'ST', ovr: 90, status: '' },
    { id: 'standard-80', position: 'ST', ovr: 80, status: '' }
  ], 'goal', 101);
  assertNearRatio(ovrRatio, Math.pow(1.12, 10), 0.035, 'OVR 90 vs OVR 80');

  const statusRatio = measureSelectionRatio([
    { id: 'superstar', position: 'ST', ovr: 85, status: 'Siêu sao' },
    { id: 'ordinary', position: 'ST', ovr: 85, status: '' }
  ], 'goal', 202);
  assertNearRatio(statusRatio, 1.15, 0.035, 'superstar label vs no status multiplier');

  const traitRatio = measureSelectionRatio([
    { id: 'poacher', position: 'ST', ovr: 85, status: '', trait: 'Sát thủ vòng cấm' },
    { id: 'standard', position: 'ST', ovr: 85, status: '', trait: '' }
  ], 'goal', 303);
  assertNearRatio(traitRatio, 1.55, 0.035, 'goal-specialist trait vs no trait');
});

test('simulated assist selection reflects playmaker traits while keeping OVR neutral in the assist branch', () => {
  const traitRatio = measureSelectionRatio([
    { id: 'playmaker', position: 'CAM', ovr: 85, trait: 'Nhạc trưởng' },
    { id: 'creator', position: 'CAM', ovr: 85, trait: '' }
  ], 'assist', 404);
  assertNearRatio(traitRatio, 1.4, 0.035, 'playmaker trait vs no trait');

  const ovrRatio = measureSelectionRatio([
    { id: 'elite-90', position: 'CAM', ovr: 90, trait: '' },
    { id: 'standard-80', position: 'CAM', ovr: 80, trait: '' }
  ], 'assist', 505);
  assertNearRatio(ovrRatio, 1, 0.001, 'assist weights should not silently apply the goal OVR multiplier');
});
