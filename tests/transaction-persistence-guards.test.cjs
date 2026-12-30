'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'transaction source markers must exist');
  return source.slice(start, end);
}

test('league phase advancement requires durable confirmation and durable rollback', () => {
  const fn = section('async function advancePhase() {', '\nfunction renderPhaseBar');
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /Phase rollback persistence/);
  assert.match(fn, /hadPhaseMap/);
  assert.doesNotMatch(fn, /await saveData\(\s*\)/);
});

test('knockout match commit and rollback both require durable confirmation', () => {
  const fn = section('async function simulateBracketMatch(round, idx) {', '\n// Tổng tỉ số');
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /restoreBracketTransaction\(key, transaction\)/);
  assert.match(fn, /Bracket rollback persistence/);
  assert.doesNotMatch(fn, /await saveData\(\s*\)/);
});

test('season rollover snapshots all affected data and strictly persists commit and rollback', () => {
  const fn = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  assert.match(fn, /closeSeasonBusy/);
  assert.match(fn, /players:\s*cloneFootmotValue\(PLAYERS\)/);
  assert.match(fn, /clubs:\s*cloneFootmotValue\(CLUBS\)/);
  assert.match(fn, /season:\s*cloneFootmotValue\(SEASON\)/);
  assert.match(fn, /await saveData\(\{\s*strict:\s*true\s*\}\)/);
  assert.match(fn, /Season close rollback persistence/);
  assert.doesNotMatch(fn, /\bsaveData\(\s*\);/);
});
