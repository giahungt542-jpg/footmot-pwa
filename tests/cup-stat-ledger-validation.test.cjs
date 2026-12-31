'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'cup stat source markers must exist');
  return source.slice(start, end);
}

function cupHarness(season, players) {
  const context = {
    SEASON: season,
    PLAYERS: players,
    inSandbox: () => false
  };
  const code = [
    section('function addCareer(pid, field, n) {', '\n// Cộng bù 1 lần'),
    section('function cupDetailContribution(detail) {', '\nfunction readAvailability')
  ].join('\n');
  vm.runInNewContext(code, context);
  return context;
}

test('cup ledger rejects malformed saved contributions before reversing or mutating stats', () => {
  const players = [{ id: 'p1', matches: 1, goals: 1, assists: 0 }];
  const season = {
    brackets: {},
    cupStats: {
      'Test Cup': { p1: { matches: 1, goals: 1, assists: 0, yellow: 0, red: 0, ratings: [8] } }
    },
    cupStatLedger: {
      'Test Cup': {
        'cup-corrupt': {
          p1: { matches: 1, goals: 'not-a-number', assists: 0, yellow: 0, red: 0, ratings: [8] }
        }
      }
    }
  };
  const ctx = cupHarness(season, players);
  const before = JSON.stringify({ season, players });

  assert.throws(
    () => ctx.updateCupStats('Test Cup', { id: 'cup-corrupt' }, -1),
    /Bản ghi đóng góp thống kê cúp bị lỗi/
  );
  assert.equal(JSON.stringify({ season, players }), before);
});

test('cup ledger rejects malformed competition containers and invalid new match contributions', () => {
  const players = [{ id: 'p1', matches: 0, goals: 0, assists: 0 }];
  const malformedSeason = { brackets: {}, cupStatLedger: { 'Test Cup': [] } };
  const malformedCtx = cupHarness(malformedSeason, players);
  assert.throws(
    () => malformedCtx.updateCupStats('Test Cup', { id: 'cup-1' }, 1),
    /Sổ thống kê cúp của giải không hợp lệ/
  );

  const season = { brackets: {} };
  const ctx = cupHarness(season, players);
  const before = JSON.stringify({ season, players });
  assert.throws(
    () => ctx.updateCupStats('Test Cup', { id: 'cup-invalid-rating', ratings: { p1: NaN }, events: [] }, 1),
    /Dữ liệu thống kê của trận cúp không hợp lệ/
  );
  assert.equal(JSON.stringify({ season, players }), before);
});

test('missing cup reversal is a no-op and does not create a ledger', () => {
  const season = { brackets: {} };
  const ctx = cupHarness(season, []);
  assert.equal(ctx.updateCupStats('Test Cup', { id: 'missing-cup-match' }, -1), false);
  assert.equal(Object.prototype.hasOwnProperty.call(season, 'cupStatLedger'), false);
});
