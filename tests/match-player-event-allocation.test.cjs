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
  const endMarker = '\n\nconst TACTICS = {';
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


test('match power removes unavailable stars while retaining supplied form and swing modifiers', () => {
  const players = [
    { id: 'star', name: 'Unavailable Star', club: 'Alpha', position: 'ST', ovr: 95, status: 'Siêu sao' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha',
      position: index === 0 ? 'GK' : 'CM', ovr: 80
    }))
  ];
  const context = matchStrengthHarness(players);
  const eligible = players.filter(player => player.id !== 'star');
  const registeredBaseline = context.getTeamPowerRating('Alpha');
  const eligibleBaseline = context.computeMatchPowerRating('Alpha', eligible);

  assert.equal(context.matchPowerWithExistingAdjustments('Alpha', eligible, undefined), eligibleBaseline);
  assert.equal(context.matchPowerWithExistingAdjustments('Alpha', eligible, registeredBaseline + 1.75), eligibleBaseline + 1.75);
});

test('match power refuses to use a registered-squad fallback when fewer than seven players are eligible', () => {
  const players = [
    { id: 'star', name: 'Unavailable Star', club: 'Alpha', position: 'ST', ovr: 95, status: 'Siêu sao' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'alpha-' + index, name: 'Alpha ' + index, club: 'Alpha',
      position: index === 0 ? 'GK' : 'CM', ovr: 80
    }))
  ];
  const context = matchStrengthHarness(players);
  const sixEligible = players.slice(1, 7);

  assert.throws(() => context.computeMatchPowerRating('Alpha', sixEligible), /không đủ 7 cầu thủ sẵn sàng/);
  assert.throws(
    () => context.matchPowerWithExistingAdjustments('Alpha', sixEligible, 88),
    /không đủ 7 cầu thủ sẵn sàng/,
    'a caller-supplied strength override must not bypass minimum eligible-player validation'
  );
});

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
  const beta = [
    { id: 'star-defender', name: 'Unavailable Defender', club: 'Beta', position: 'CB', ovr: 95, status: 'Siêu sao' },
    ...Array.from({ length: 10 }, (_, index) => ({
      id: 'beta-' + index, name: 'Beta ' + index, club: 'Beta',
      position: index === 0 ? 'GK' : index < 4 ? 'CB' : 'CM', ovr: 80
    }))
  ];
  const context = matchStrengthHarness([...alpha, ...beta]);
  const attackWithEligibleOpponent = context.starFactor(
    'Alpha', 'Beta', alpha, beta.filter(player => player.id !== 'star-defender')
  );
  const defenseWithEligibleAttacker = context.starFactor(
    'Alpha', 'Beta', alpha.filter(player => player.id !== 'star-forward'), beta
  );
  const bothUnavailableExcluded = context.starFactor(
    'Alpha', 'Beta',
    alpha.filter(player => player.id !== 'star-forward'),
    beta.filter(player => player.id !== 'star-defender')
  );

  assert.ok(attackWithEligibleOpponent > 1, 'an eligible attacking superstar should boost their side');
  assert.ok(defenseWithEligibleAttacker < 1, 'an eligible defensive superstar should reduce opponent leverage');
  assert.equal(bothUnavailableExcluded, 1, 'unavailable attacking and defensive stars must not influence the match');
});

test('league and knockout simulations pass their eligible player pools to match strength and star leverage', () => {
  const leagueStart = source.indexOf('function simulateMatchDetail(');
  const knockoutStart = source.indexOf('function simulateKnockoutMatch(homeClub');
  assert.ok(leagueStart >= 0 && knockoutStart > leagueStart);
  const league = source.slice(leagueStart, knockoutStart);
  const knockout = source.slice(knockoutStart, knockoutStart + 18000);
  const bracketStart = source.indexOf('function buildNextBracketsFromStandings()');
  const bracketEnd = source.indexOf('\nfunction ', bracketStart + 12);
  const bracketBuild = source.slice(bracketStart, bracketEnd);

  assert.match(league, /matchPowerWithExistingAdjustments\(homeClub, homePlayers, overrideStrH\)/);
  assert.match(league, /matchPowerWithExistingAdjustments\(awayClub, awayPlayers, overrideStrA\)/);
  assert.match(league, /playersA:\s*homePlayers, playersB:\s*awayPlayers/);
  assert.match(knockout, /computeMatchPowerRating\(homeClub, homePlayers\)/);
  assert.match(knockout, /computeMatchPowerRating\(awayClub, awayPlayers\)/);
  assert.match(knockout, /playersA:\s*homePlayers, playersB:\s*awayPlayers/);
  assert.match(bracketBuild, /computeMatchPowerRating\(a.club, homePlayers\)/);
  assert.match(bracketBuild, /computeMatchPowerRating\(b.club, awayPlayers\)/);
  assert.match(bracketBuild, /playersA:\s*homePlayers, playersB:\s*awayPlayers/);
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

test('opponent pressing makes press-resistant players relatively more likely to receive assist attribution', () => {
  const pick = weightedScorerHarness(0.48);
  const players = [
    { id: 'ordinary', name: 'Ordinary Midfielder', position: 'CM', ovr: 82, status: 'Đá chính', trait: '' },
    { id: 'resistant', name: 'Press-resistant Midfielder', position: 'CM', ovr: 82, status: 'Đá chính', trait: 'Thánh thoát pressing' }
  ];

  const withoutPress = pick(players, 'assist', false);
  const facingPress = pick(players, 'assist', true);

  assert.equal(withoutPress.id, 'ordinary', 'equal profiles should retain their baseline order without pressing');
  assert.equal(facingPress.id, 'resistant', 'press resistance should preserve relative assist weight under Áp đảo');
});

test('league and knockout assist paths propagate opponent pressing into weighted selection', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const engineSource = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-match-event-engine.js'), 'utf8');
  const dramaStart = source.indexOf('function addDrama(');
  const dramaEnd = source.indexOf('\n// Loại lỗi:', dramaStart);
  const drama = source.slice(dramaStart, dramaEnd);
  const knockoutStart = source.indexOf('function simulateKnockoutMatch(');
  const knockoutEnd = source.indexOf('\nfunction simulateKnockoutMatchStaged(', knockoutStart);
  const knockout = source.slice(knockoutStart, knockoutEnd);

  assert.match(source, /pickScorerWeighted\(assistPool, 'assist', oppHasPress, oppHasTackle\)/);
  assert.match(source, /pickAssister: \(pool, event, attackingSide\) => pickScorerWeighted\([\s\S]*?attackingSide === 'home' \? tH\.oppHasPress : tA\.oppHasPress/);
  assert.match(drama, /function addDrama\(events, pools, tacticAt, pressProfile = \{\}\)/);
  assert.match(drama, /pickScorerWeighted\(rest, 'assist', oppHasPress\)/);
  assert.match(knockout, /pickPartner\(pool, scorer\.id, oppHasPress\)/);
  assert.match(knockout, /addDrama\(events, \{ home: homePlayers, away: awayPlayers \}, tacticAt, \{[\s\S]*?tH\.oppHasPress[\s\S]*?tA\.oppHasPress/);
  assert.match(knockout, /pickAssister: \(pool, event, attackingSide\) => pickPartner\([\s\S]*?attackingSide === 'home' \? tH\.oppHasPress : tA\.oppHasPress/);
  assert.match(engineSource, /pickPartner\(pool, player\.id, side\)/);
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
