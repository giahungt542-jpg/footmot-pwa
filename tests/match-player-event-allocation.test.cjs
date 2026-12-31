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


function matchStrengthHarness(players, clubs) {
  const startMarker = 'function expectedWinRateFromTPR(tpr){';
  const endMarker = '\\n\\nconst TACTICS = {';
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'match-strength source markers must exist');
  const context = {
    PLAYERS: players,
    CLUBS: clubs || [{ name: 'Alpha' }, { name: 'Beta' }],
    SEASON: { teamPowerMods: Object.create(null) },
    posList: position => String(position || '').split('/').map(part => part.trim()).filter(Boolean)
  };
  vm.runInNewContext(source.slice(start, end), context);
  return context;
}

test('match baseline power excludes unavailable high-OVR players', () => {
  const players = [
    { id: 'star', name: 'Unavailable Star', club: 'Alpha', position: 'ST', ovr: 95, status: 'Siêu sao' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha',
      position: index === 0 ? 'GK' : 'CM', ovr: 80
    }))
  ];
  const context = matchStrengthHarness(players);
  const fullSquadPower = context.getTeamPowerRating('Alpha');
  const eligiblePower = context.computeMatchPowerRating('Alpha', players.filter(player => player.id !== 'star'));

  assert.ok(fullSquadPower > eligiblePower, 'the unavailable superstar must not keep boosting match strength');
  assert.equal(eligiblePower, 80);
});

test('match superstar goal and defensive leverage uses only eligible players when supplied', () => {
  const alpha = [
    { id: 'star-forward', name: 'Unavailable Star', club: 'Alpha', position: 'ST', ovr: 95, status: 'Siêu sao' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha',
      position: index === 0 ? 'GK' : 'CM', ovr: 80
    }))
  ];
  const beta = Array.from({ length: 11 }, (_, index) => ({
    id: 'beta-' + index, name: 'Beta ' + index, club: 'Beta',
    position: index === 0 ? 'GK' : index < 4 ? 'CB' : 'CM', ovr: 80
  }));
  const context = matchStrengthHarness([...alpha, ...beta]);
  const registeredRosterFactor = context.starFactor('Alpha', 'Beta');
  const eligibleRosterFactor = context.starFactor(
    'Alpha', 'Beta',
    alpha.filter(player => player.id !== 'star-forward'),
    beta
  );

  assert.ok(registeredRosterFactor > 1, 'registered superstar should influence the legacy roster-wide calculation');
  assert.equal(eligibleRosterFactor, 1, 'an unavailable superstar must not receive in-match star leverage');
});

test('league and knockout simulations pass their eligible player pools to match strength and star leverage', () => {
  const leagueStart = source.indexOf('function simulateMatchDetail(');
  const knockoutStart = source.indexOf('function simulateKnockoutMatch(homeClub');
  assert.ok(leagueStart >= 0 && knockoutStart > leagueStart);
  const league = source.slice(leagueStart, knockoutStart);
  const knockout = source.slice(knockoutStart, knockoutStart + 18000);

  assert.match(league, /computeMatchPowerRating\\(homeClub, homePlayers\\)/);
  assert.match(league, /computeMatchPowerRating\\(awayClub, awayPlayers\\)/);
  assert.match(league, /playersA:\\s*homePlayers, playersB:\\s*awayPlayers/);
  assert.match(knockout, /computeMatchPowerRating\\(homeClub, homePlayers\\)/);
  assert.match(knockout, /computeMatchPowerRating\\(awayClub, awayPlayers\\)/);
  assert.match(knockout, /playersA:\\s*homePlayers, playersB:\\s*awayPlayers/);
});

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
