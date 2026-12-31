'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const pickerStart = source.indexOf('function pickScorerWeighted(');
const pickerMarker = '\n}\n\n/* ============================================================\n   INJURY / SUSPENSION';
const pickerEnd = source.indexOf(pickerMarker, pickerStart);
assert.ok(pickerStart >= 0 && pickerEnd > pickerStart, 'the production player-weighting function must exist');
const pickerSource = source.slice(pickerStart, pickerEnd + 2);

function createPicker(seed = 123456789) {
  const math = Object.create(Math);
  math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const context = {
    Math: math,
    seasonGoals: player => Number(player.seasonGoals || 0)
  };
  vm.createContext(context);
  vm.runInContext(pickerSource + '\nthis.pickScorerWeighted = pickScorerWeighted;', context);
  return context.pickScorerWeighted;
}

function selectionShare(picker, players, selectedId, role, oppHasPress = false, oppHasTackle = false, trials = 30000) {
  let selected = 0;
  for (let i = 0; i < trials; i++) {
    if (picker(players, role, oppHasPress, oppHasTackle)?.id === selectedId) selected++;
  }
  return selected / trials;
}

test('production scorer weights give a clear advantage to high-OVR superstars with relevant attacking traits', () => {
  const picker = createPicker();
  const players = [
    { id: 'elite', name: 'Elite Star', position: 'ST', ovr: 90, status: 'Siêu sao', trait: 'Sút 1 chạm' },
    { id: 'base', name: 'Baseline Striker', position: 'ST', ovr: 82, status: 'Trụ cột', trait: '' }
  ];
  const eliteShare = selectionShare(picker, players, 'elite', 'goal');
  assert.ok(eliteShare > 0.78 && eliteShare < 0.84, 'observed elite scorer share should reflect OVR, status and trait weights: ' + eliteShare);
});

test('production scorer weights make a goal-scoring trait materially affect attribution at equal OVR', () => {
  const picker = createPicker(987654321);
  const players = [
    { id: 'trait', name: 'Trait Striker', position: 'ST', ovr: 84, status: 'Trụ cột', trait: 'Sút 1 chạm' },
    { id: 'plain', name: 'Plain Striker', position: 'ST', ovr: 84, status: 'Trụ cột', trait: '' }
  ];
  const traitShare = selectionShare(picker, players, 'trait', 'goal');
  assert.ok(traitShare > 0.59 && traitShare < 0.63, 'observed trait scorer share should be close to its 1.55x modifier: ' + traitShare);
});

test('opponent pressing makes press-resistant players relatively more likely to receive assist attribution', () => {
  const picker = createPicker(246813579);
  const players = [
    { id: 'resistant', name: 'Press Resistant Midfielder', position: 'CM', ovr: 84, status: 'Trụ cột', trait: 'Thánh thoát pressing' },
    { id: 'ordinary', name: 'Ordinary Midfielder', position: 'CM', ovr: 84, status: 'Trụ cột', trait: '' }
  ];
  const noPress = selectionShare(picker, players, 'resistant', 'assist', false);
  const facingPress = selectionShare(picker, players, 'resistant', 'assist', true);
  assert.ok(noPress > 0.49 && noPress < 0.51, 'without pressing, equal profiles should be near even: ' + noPress);
  assert.ok(facingPress > noPress + 0.02, 'press-resistance should improve relative assist attribution: ' + facingPress);
});

test('knockout scoring and chance selection use the attacking side own opponent-profile context', () => {
  const start = source.indexOf('function simulateKnockoutMatch(');
  const end = source.indexOf('function simulateBracketMatch', start);
  assert.ok(start >= 0 && end > start, 'production knockout simulator markers must exist');
  const knockout = source.slice(start, end);
  assert.match(knockout, /addGoal\('home', homePlayers, tH\.oppHasPress, false\)/);
  assert.match(knockout, /addGoal\('away', awayPlayers, tA\.oppHasPress, false\)/);
  assert.match(knockout, /addGoal\('home', homePlayers, tH\.oppHasPress, true\)/);
  assert.match(knockout, /addGoal\('away', awayPlayers, tA\.oppHasPress, true\)/);
  assert.match(knockout, /side === 'home' \? tH : tA/);
});
