'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function weightedScorerHarness(randomValue) {
  const startMarker = 'const seasonGoals = p => Number(SEASON?.playerSeasonStats?.[p.id]?.goals || 0);';
  const endMarker = '\n/* ============================================================\n   INJURY / SUSPENSION / AVAILABLE POOL';
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'scorer-weight source markers must exist');

  const math = Object.create(Math);
  math.random = () => randomValue;
  const context = {
    SEASON: { playerSeasonStats: Object.create(null) },
    Math: math
  };
  vm.runInNewContext(source.slice(start, end), context);
  return context.pickScorerWeighted;
}

test('goal scorer allocation gives a meaningful weight advantage to higher OVR and superstar status', () => {
  const pick = weightedScorerHarness(0.25);
  const selected = pick([
    { id: 'regular', name: 'Regular', position: 'ST', ovr: 80, status: 'Trụ cột' },
    { id: 'elite', name: 'Elite', position: 'ST', ovr: 90, status: 'Siêu sao' }
  ], 'goal');

  assert.equal(selected.id, 'elite');
});

test('goal scorer allocation gives a trait-bearing finisher more weight without forcing a goal', () => {
  const pick = weightedScorerHarness(0.45);
  const selected = pick([
    { id: 'ordinary', name: 'Ordinary', position: 'ST', ovr: 82, status: 'Đá chính', trait: '' },
    { id: 'finisher', name: 'Finisher', position: 'ST', ovr: 82, status: 'Đá chính', trait: 'Sát thủ vòng cấm' }
  ], 'goal');

  assert.equal(selected.id, 'finisher');
});

test('assist allocation gives playmaking traits a meaningful weight advantage', () => {
  const pick = weightedScorerHarness(0.48);
  const selected = pick([
    { id: 'ordinary', name: 'Ordinary', position: 'CAM', ovr: 82, trait: '' },
    { id: 'playmaker', name: 'Playmaker', position: 'CAM', ovr: 82, trait: 'Nhạc trưởng' }
  ], 'assist');

  assert.equal(selected.id, 'playmaker');
});

test('goal scorer selection is deterministic for a fixed random source and does not mutate the roster', () => {
  const pick = weightedScorerHarness(0.25);
  const players = [
    { id: 'regular', name: 'Regular', position: 'ST', ovr: 80, status: 'Trụ cột' },
    { id: 'elite', name: 'Elite', position: 'ST', ovr: 90, status: 'Siêu sao' }
  ];
  const before = JSON.stringify(players);

  const first = pick(players, 'goal');
  const second = pick(players, 'goal');

  assert.equal(first.id, 'elite');
  assert.equal(second.id, 'elite');
  assert.equal(JSON.stringify(players), before);
});
