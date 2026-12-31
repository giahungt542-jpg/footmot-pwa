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

test('simulated assist selection reflects playmaker traits and the shared OVR multiplier', () => {
  const traitRatio = measureSelectionRatio([
    { id: 'playmaker', position: 'CAM', ovr: 85, trait: 'Nhạc trưởng' },
    { id: 'creator', position: 'CAM', ovr: 85, trait: '' }
  ], 'assist', 404);
  assertNearRatio(traitRatio, 1.4, 0.035, 'playmaker trait vs no trait');

  const ovrRatio = measureSelectionRatio([
    { id: 'elite-90', position: 'CAM', ovr: 90, trait: '' },
    { id: 'standard-80', position: 'CAM', ovr: 80, trait: '' }
  ], 'assist', 505);
  assertNearRatio(ovrRatio, Math.pow(1.12, 10), 0.035, 'OVR 90 vs OVR 80 in assist selection');
});


test('default 220-player roster sampling reports observed goal and assist selection by elite profile', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'footmot-data.json'), 'utf8'));
  const players = Array.isArray(data.players) ? data.players : [];
  const season = data.season && typeof data.season === 'object' ? data.season : {};
  const stats = season.playerSeasonStats && typeof season.playerSeasonStats === 'object'
    ? season.playerSeasonStats : {};
  const clubs = [...new Set(players.map(player => player.club).filter(Boolean))];
  const metricDefs = {
    goal: {
      ovr88: player => Number(player.ovr) >= 88,
      superstar: player => player.status === 'Siêu sao',
      goalTrait: player => ['Nỗ lực đến cùng', 'Bậc thầy không chiến', 'Sát thủ vòng cấm', 'Sút 1 chạm', 'Bậc thầy chạy chỗ'].includes(player.trait)
    },
    assist: {
      ovr88: player => Number(player.ovr) >= 88,
      superstar: player => player.status === 'Siêu sao',
      assistTrait: player => ['Nhạc trưởng', 'Ảo thuật gia', 'Nỗ lực đến cùng'].includes(player.trait)
    }
  };
  const totals = Object.fromEntries(Object.keys(metricDefs).map(role => [
    role,
    Object.fromEntries(Object.keys(metricDefs[role]).map(metric => [metric, { candidates: 0, uniformShare: 0, selected: 0 }]))
  ]));
  let totalDraws = 0;
  let seed = 0x51f15e;

  for (const club of clubs) {
    const pool = players.filter(player => {
      if (player.club !== club) return false;
      const stat = Object.prototype.hasOwnProperty.call(stats, String(player.id)) ? stats[String(player.id)] : null;
      return !(Number(stat?.injured || 0) > 0 || Number(stat?.suspended || 0) > 0);
    });
    if (!pool.length) continue;
    for (const role of Object.keys(metricDefs)) {
      const math = Object.create(Math);
      math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      const context = {
        Math: math,
        SEASON: season,
        seasonGoals: player => Number(stats[String(player.id)]?.goals || 0)
      };
      vm.runInNewContext(scorerSource, context);
      const metrics = metricDefs[role];
      for (const [metric, predicate] of Object.entries(metrics)) {
        const candidateCount = pool.filter(predicate).length;
        totals[role][metric].candidates += candidateCount;
        totals[role][metric].uniformShare += candidateCount / pool.length;
      }
      for (let draw = 0; draw < 5000; draw++) {
        const selected = context.pickScorerWeighted(pool, role, false, false);
        assert.ok(pool.some(player => player.id === selected.id), 'selection must remain inside the available club pool');
        for (const [metric, predicate] of Object.entries(metrics)) {
          if (predicate(selected)) totals[role][metric].selected++;
        }
      }
      totalDraws += 5000;
    }
  }

  const report = { players: players.length, clubs: clubs.length, draws: totalDraws, roles: {} };
  for (const [role, metrics] of Object.entries(totals)) {
    report.roles[role] = {};
    for (const [metric, values] of Object.entries(metrics)) {
      const uniformShare = values.uniformShare / clubs.length;
      const observedShare = values.selected / (totalDraws / 2);
      report.roles[role][metric] = {
        candidateCount: values.candidates,
        uniformShare: Number(uniformShare.toFixed(4)),
        observedShare: Number(observedShare.toFixed(4)),
        lift: uniformShare > 0 ? Number((observedShare / uniformShare).toFixed(3)) : null
      };
      assert.ok(values.candidates > 0, role + ' ' + metric + ' should have current roster examples');
    }
  }
  console.log('[FOOTMOT actual-roster event distribution]', JSON.stringify(report));
  assert.ok(players.length >= 200, 'sample should include the current complete roster-scale data set');
  assert.ok(totalDraws >= 100000, 'the actual roster sample should contain enough selection draws');
});
