'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { audit } = require('../ai/ai-operations-core.js');

function validSnapshot() {
  return {
    players: [{ id: 'p1', name: 'Player One', ovr: 75, matches: 2, goals: 1, assists: 0 }],
    clubs: [{ name: 'Test FC' }],
    season: { seasonId: 'test', matchHistory: [], standings: {} }
  };
}

test('valid populated snapshot is clean and read-only', () => {
  const snapshot = validSnapshot();
  const before = JSON.stringify(snapshot);
  const report = audit(snapshot);
  assert.equal(report.summary.status, 'clean');
  assert.equal(report.summary.players, 1);
  assert.equal(report.summary.clubs, 1);
  assert.equal(JSON.stringify(snapshot), before);
});

test('null and non-object snapshots are never reported clean', () => {
  for (const snapshot of [null, undefined, [], 'invalid', 42]) {
    const report = audit(snapshot);
    assert.notEqual(report.summary.status, 'clean');
    assert.ok(report.issues.some(x => x.code === 'SNAPSHOT_INVALID'));
  }
});

test('missing or malformed collections are reported', () => {
  const report = audit({ players: {}, clubs: null, season: [] });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('PLAYER_COLLECTION_INVALID'));
  assert.ok(codes.includes('CLUB_COLLECTION_INVALID'));
  assert.ok(codes.includes('SEASON_INVALID'));
  assert.equal(report.summary.status, 'review-required');
});

test('empty player and club collections cannot pass as clean', () => {
  const report = audit({ players: [], clubs: [], season: { matchHistory: [], standings: {} } });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('PLAYER_COLLECTION_EMPTY'));
  assert.ok(codes.includes('CLUB_COLLECTION_EMPTY'));
  assert.equal(report.summary.status, 'review-required');
});

test('malformed match history and standings are reported', () => {
  const report = audit({ players: [{ id: 'p1', name: 'Player One', ovr: 70 }], clubs: [{ name: 'Test FC' }], season: { seasonId: 'test', matchHistory: {}, standings: [] } });
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('MATCH_HISTORY_INVALID'));
  assert.ok(codes.includes('STANDINGS_INVALID'));
  assert.equal(report.summary.status, 'review-required');
});

test('malformed match records and missing match IDs are reported', () => {
  const snapshot = validSnapshot();
  snapshot.season.matchHistory = [null, { id: '   ', home: 'A', away: 'B' }, { matchId: 'm-2' }];
  const report = audit(snapshot);
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('MATCH_RECORD_INVALID'));
  assert.ok(codes.includes('MATCH_ID_MISSING'));
  assert.equal(report.summary.status, 'review-required');
});

test('duplicate match IDs are normalized before comparison', () => {
  const snapshot = validSnapshot();
  snapshot.season.matchHistory = [{ id: ' match-1 ' }, { id: 'match-1' }];
  const report = audit(snapshot);
  const duplicate = report.issues.find(x => x.code === 'DUPLICATE_MATCH_ID');
  assert.equal(duplicate?.count, 1);
});

test('duplicate identities and invalid player ratings remain visible', () => {
  const snapshot = validSnapshot();
  snapshot.players.push({ id: 'p1', name: 'Duplicate', ovr: 120 });
  snapshot.clubs.push({ name: ' test fc ' });
  const report = audit(snapshot);
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('DUPLICATE_PLAYER_ID'));
  assert.ok(codes.includes('DUPLICATE_CLUB_NAME'));
  assert.ok(codes.includes('PLAYER_OVR_INVALID'));
});
