'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Phase = require('../ai/ai-match-phase-engine.js');

function player(id, position, ovr, extra = {}) {
  return { id, name: id, position, ovr, ...extra };
}

function side(key, starters, bench = []) {
  return { sideKey: key, eventKey: key, teamName: key, starters, bench };
}

test('a stronger attacking substitute can convert a later chance but cannot change an earlier chance', () => {
  const striker = player('striker', 'ST', 70);
  const replacement = player('replacement', 'ST', 94);
  const opponent = [
    player('gk', 'GK', 80), player('cb1', 'CB', 80), player('cb2', 'CB', 80),
    player('lb', 'LB', 80), player('rb', 'RB', 80), player('cdm', 'CDM', 80),
    player('cm1', 'CM', 80), player('cm2', 'CM', 80), player('lw', 'LW', 80),
    player('rw', 'RW', 80), player('st', 'ST', 80)
  ];
  const home = [
    player('gk-h', 'GK', 80), player('cb1-h', 'CB', 80), player('cb2-h', 'CB', 80),
    player('lb-h', 'LB', 80), player('rb-h', 'RB', 80), player('cdm-h', 'CDM', 80),
    player('cm1-h', 'CM', 80), player('cm2-h', 'CM', 80), player('lw-h', 'LW', 80),
    player('rw-h', 'RW', 80), striker
  ];
  const events = [
    { minute: 20, team: 'home', type: 'chance', player: 'striker', playerId: striker.id },
    { minute: 60, team: 'home', type: 'substitution', playerOffId: striker.id, playerOnId: replacement.id },
    { minute: 75, team: 'home', type: 'chance', player: replacement.name, playerId: replacement.id }
  ];
  const result = Phase.applySubstitutionImpact(events, {
    home: side('home', home, [replacement]),
    away: side('away', opponent),
    random: () => 0
  });

  assert.equal(result.find(event => event.minute === 20).type, 'chance',
    'a later substitute must not affect an earlier phase');
  const later = result.find(event => event.minute === 75);
  assert.equal(later.type, 'goal');
  assert.equal(later.scorerId, replacement.id);
  assert.equal(later.substitutionImpact, true);
});

test('a weaker replacement can reduce the conversion of a later goal without rewriting earlier events', () => {
  const starter = player('star', 'ST', 96);
  const replacement = player('reserve', 'ST', 68);
  const home = [
    player('gk-h', 'GK', 80), player('cb1-h', 'CB', 80), player('cb2-h', 'CB', 80),
    player('lb-h', 'LB', 80), player('rb-h', 'RB', 80), player('cdm-h', 'CDM', 80),
    player('cm1-h', 'CM', 80), player('cm2-h', 'CM', 80), player('lw-h', 'LW', 80),
    player('rw-h', 'RW', 80), starter
  ];
  const away = [
    player('gk-a', 'GK', 80), player('cb1-a', 'CB', 80), player('cb2-a', 'CB', 80),
    player('lb-a', 'LB', 80), player('rb-a', 'RB', 80), player('cdm-a', 'CDM', 80),
    player('cm1-a', 'CM', 80), player('cm2-a', 'CM', 80), player('lw-a', 'LW', 80),
    player('rw-a', 'RW', 80), player('st-a', 'ST', 80)
  ];
  const events = [
    { minute: 30, team: 'home', type: 'goal', player: starter.name, playerId: starter.id, scorer: starter.name, scorerId: starter.id },
    { minute: 60, team: 'home', type: 'substitution', playerOffId: starter.id, playerOnId: replacement.id },
    { minute: 80, team: 'home', type: 'goal', player: replacement.name, playerId: replacement.id, scorer: replacement.name, scorerId: replacement.id, traitName: 'Sát thủ vòng cấm', traitDesc: 'old player action' }
  ];
  const result = Phase.applySubstitutionImpact(events, {
    home: side('home', home, [replacement]),
    away: side('away', away),
    random: () => 0
  });

  assert.equal(result.find(event => event.minute === 30).type, 'goal');
  const later = result.find(event => event.minute === 80);
  assert.equal(later.type, 'chance');
  assert.equal(later.scorerId, undefined);
  assert.equal(later.traitName, undefined);
  assert.equal(later.substitutionImpact, true);
});

test('phase-aware engine is wired into both league and knockout score finalization', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(source, /ai\/ai-match-phase-engine\.js/);
  assert.ok((source.match(/FOOTMOTMatchPhaseEngine\.applySubstitutionImpact\(events/g) || []).length >= 2);
  assert.match(source, /goalsA = events\.filter\(event => event\.type === 'goal'/);
  assert.match(source, /scoreHome = events\.filter\(event => event\.type === 'goal'/);
});


test('extra-time fixtures preserve the 90-minute score state before adjusting extra-time events', () => {
  const starter = player('et-starter', 'ST', 70);
  const replacement = player('et-replacement', 'ST', 96);
  const home = [
    player('et-gk-h', 'GK', 80), player('et-cb1-h', 'CB', 80), player('et-cb2-h', 'CB', 80),
    player('et-lb-h', 'LB', 80), player('et-rb-h', 'RB', 80), player('et-cdm-h', 'CDM', 80),
    player('et-cm1-h', 'CM', 80), player('et-cm2-h', 'CM', 80), player('et-lw-h', 'LW', 80),
    player('et-rw-h', 'RW', 80), starter
  ];
  const away = [
    player('et-gk-a', 'GK', 80), player('et-cb1-a', 'CB', 80), player('et-cb2-a', 'CB', 80),
    player('et-lb-a', 'LB', 80), player('et-rb-a', 'RB', 80), player('et-cdm-a', 'CDM', 80),
    player('et-cm1-a', 'CM', 80), player('et-cm2-a', 'CM', 80), player('et-lw-a', 'LW', 80),
    player('et-rw-a', 'RW', 80), player('et-st-a', 'ST', 80)
  ];
  const events = [
    { minute: 60, team: 'home', type: 'substitution', playerOffId: starter.id, playerOnId: replacement.id },
    { minute: 88, team: 'home', type: 'chance', player: replacement.name, playerId: replacement.id },
    { minute: 110, team: 'home', type: 'goal', player: replacement.name, playerId: replacement.id, scorer: replacement.name, scorerId: replacement.id }
  ];
  const result = Phase.applySubstitutionImpact(events, {
    home: side('home', home, [replacement]),
    away: side('away', away),
    duration: 120,
    random: () => 0
  });

  assert.equal(result.find(event => event.minute === 88).type, 'chance',
    'a tied regulation-time state must remain unchanged in a fixture that entered extra time');
  assert.equal(result.find(event => event.minute === 110).type, 'goal',
    'the phase engine can still process actual extra-time scoring events');
});
