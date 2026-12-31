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



test('superstar labels below the UI OVR threshold are flagged for review without mutation', () => {
  const snapshot = validSnapshot();
  snapshot.players = [
    { id: 'p1', name: 'Below Threshold Star', ovr: 87, age: 28, status: 'Siêu sao' },
    { id: 'p2', name: 'Valid Star', ovr: 88, age: 28, status: 'Siêu sao' }
  ];
  const before = JSON.stringify(snapshot);
  const report = audit(snapshot);
  const issue = report.issues.find(row => row.code === 'PLAYER_SUPERSTAR_OVR_REVIEW');

  assert.equal(issue?.count, 1);
  assert.deepEqual(issue.samples, ['Below Threshold Star (OVR 87)']);
  assert.equal(JSON.stringify(snapshot), before);
});

test('assist history audit flags generated-scorer assists missing from real player stats', () => {
  const snapshot = validSnapshot();
  snapshot.players = [
    { id: 'p1', name: 'Real Assister', ovr: 80 },
    { id: 0, name: 'Zero Assister', ovr: 79 },
    { id: 'gen-temporary', name: 'Temporary Filler', ovr: 60 }
  ];
  snapshot.season.matchHistory = [{
    id: 'assist-audit-1',
    ratings: { p1: 8.2, '0': 7.9, 'gen-temporary': 6.1 },
    events: [
      { type: 'goal', scorerId: 'gen-temporary', assistId: 'p1' },
      { type: 'goal', scorerId: 'gen-temporary', assistId: 0 },
      { type: 'goal', scorerId: 'p1', assistId: 'gen-temporary' }
    ]
  }];
  snapshot.season.ghostHistory = [];
  snapshot.season.playerSeasonStats = {
    p1: { matches: 1, assists: 0 },
    '0': { matches: 1, assists: 0 },
    'gen-temporary': { matches: 0, assists: 0 }
  };
  const before = JSON.stringify(snapshot);
  const report = audit(snapshot);
  const issue = report.issues.find(row => row.code === 'PLAYER_ASSIST_HISTORY_MISMATCH');

  assert.equal(issue?.count, 2);
  assert.deepEqual(issue.samples.map(row => row.playerId).sort(), ['0', 'p1']);
  assert.deepEqual(issue.samples.map(row => row.historyAssists).sort((a, b) => a - b), [1, 1]);
  assert.equal(report.summary.status, 'warning');
  assert.equal(JSON.stringify(snapshot), before, 'the audit must not rewrite player or season data');
});


test('assist history audit combines league and ghost history only when appearance coverage matches', () => {
  const snapshot = validSnapshot();
  snapshot.players = [{ id: 'p1', name: 'Player One', ovr: 80 }];
  snapshot.season.matchHistory = [{
    id: 'league-assist-1',
    ratings: { p1: 8 },
    events: [{ type: 'goal', scorerId: 'gen-fill', assistId: 'p1' }]
  }];
  snapshot.season.ghostHistory = [{
    club: 'Test FC',
    ratings: { p1: 7.5 },
    events: [{ type: 'goal', scorerId: 'another-gen-fill', assistId: 'p1' }]
  }];
  snapshot.season.playerSeasonStats = {
    p1: { matches: 2, assists: 1 }
  };

  const report = audit(snapshot);
  const issue = report.issues.find(row => row.code === 'PLAYER_ASSIST_HISTORY_MISMATCH');
  assert.equal(issue?.count, 1);
  assert.equal(issue.samples[0].appearances, 2);
  assert.equal(issue.samples[0].savedAssists, 1);
  assert.equal(issue.samples[0].historyAssists, 2);
});


test('assist history audit stays silent when match IDs are duplicated', () => {
  const snapshot = validSnapshot();
  snapshot.players = [{ id: 'p1', name: 'Player One', ovr: 80 }];
  snapshot.season.matchHistory = [
    {
      id: 'duplicate-assist-source',
      ratings: { p1: 8 },
      events: [{ type: 'goal', scorerId: 'gen-temp', assistId: 'p1' }]
    },
    {
      id: 'duplicate-assist-source',
      ratings: { p1: 7 },
      events: []
    }
  ];
  snapshot.season.playerSeasonStats = {
    p1: { matches: 2, assists: 0 }
  };
  const report = audit(snapshot);
  assert.ok(report.issues.some(row => row.code === 'DUPLICATE_MATCH_ID'));
  assert.equal(report.issues.some(row => row.code === 'PLAYER_ASSIST_HISTORY_MISMATCH'), false);
});

test('assist history audit skips players whose saved appearance coverage is incomplete', () => {
  const snapshot = validSnapshot();
  snapshot.players = [{ id: 'p1', name: 'Player One', ovr: 80 }];
  snapshot.season.matchHistory = [{
    id: 'partial-assist-audit',
    ratings: { p1: 8 },
    events: [{ type: 'goal', scorerId: 'gen-temporary', assistId: 'p1' }]
  }];
  snapshot.season.playerSeasonStats = {
    p1: { matches: 2, assists: 0 }
  };
  const report = audit(snapshot);
  assert.equal(report.issues.some(row => row.code === 'PLAYER_ASSIST_HISTORY_MISMATCH'), false);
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


test('high-OVR players with an assigned trait are not flagged as missing elite-profile signals', () => {
  const snapshot = validSnapshot();
  snapshot.players = [
    { id: 'p1', name: 'Trait-Qualified Player', ovr: 88, age: 29, status: 'Trụ cột', trait: 'Nhãn quang' },
    { id: 'p2', name: 'Unqualified Player', ovr: 89, age: 27, status: 'Trụ cột', trait: '' },
    { id: 'p3', name: 'Already Superstar', ovr: 90, age: 26, status: 'Siêu sao', trait: '' }
  ];
  const before = JSON.stringify(snapshot);
  const report = audit(snapshot);
  const issue = report.issues.find(row => row.code === 'PLAYER_SUPERSTAR_STATUS_REVIEW');

  assert.equal(issue?.count, 1);
  assert.deepEqual(issue.samples, ['Unqualified Player (OVR 89)']);
  assert.equal(JSON.stringify(snapshot), before, 'elite profile review must remain read-only');
});
