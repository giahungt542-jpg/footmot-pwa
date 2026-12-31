'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const MatchEventEngine = require('../ai/ai-match-event-engine.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extractDefaultPlayers() {
  const marker = 'const DEFAULT_PLAYERS = ';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'default player roster marker must exist');
  const arrayStart = start + marker.length;
  const arrayEnd = source.indexOf('];', arrayStart);
  assert.ok(arrayEnd > arrayStart, 'default player roster must have a closing array');
  return JSON.parse(source.slice(arrayStart, arrayEnd + 1));
}

function extractPickerSource() {
  const start = source.indexOf('function pickScorerWeighted(');
  const end = source.indexOf(
    '\n/* ============================================================\n   INJURY / SUSPENSION',
    start
  );
  assert.ok(start >= 0 && end > start, 'weighted scorer/assister picker markers must exist');
  return source.slice(start, end);
}

function seededRandom(seed) {
  let state = seed >>> 0;
  if (!state) state = 0x6d2b79f5;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function samplePoisson(lambda, random) {
  const limit = Math.exp(-lambda);
  let product = 1;
  let count = 0;
  do {
    count++;
    product *= random();
  } while (product > limit);
  return count - 1;
}

const PRESS_CLUB = 'Devilguy FC';
const PRESS_TRAIT = 'Áp đảo';
const RESISTANCE_TRAIT = 'Thánh thoát pressing';
const RESISTANT_CLUBS = ['WSG', 'Varcerona FC', 'Baron Zurich'];
const SEASONS_PER_TIE = 1000;
const KNOCKOUT_BASE_LAMBDA = 1.25;
const DEFAULT_PLAYERS = extractDefaultPlayers();
const PICKER_SOURCE = extractPickerSource();

function rosterFor(club) {
  return DEFAULT_PLAYERS.filter(player => player.club === club);
}

function makePicker(random, seasonStats) {
  const math = Object.assign(Object.create(Math), { random });
  const context = {
    Math: math,
    seasonGoals: player => Number(seasonStats[String(player.id)]?.goals || 0)
  };
  return vm.runInNewContext(PICKER_SOURCE + '\npickScorerWeighted;', context);
}

function createSummary() {
  return {
    totalGoals: 0,
    totalAssists: 0,
    superstarGoals: 0,
    ordinaryGoals: 0,
    superstarAssists: 0,
    ordinaryAssists: 0,
    pressuredGoals: 0,
    pressuredAssistTotal: 0,
    pressuredSuperstarAssists: 0,
    pressuredOrdinaryAssists: 0,
    superstarPlayerSeasons: 0,
    ordinaryPlayerSeasons: 0,
    protectedPlayers: Object.create(null)
  };
}

function recordGoal(summary, player) {
  summary.totalGoals++;
  if (player.status === 'Siêu sao') summary.superstarGoals++;
  else summary.ordinaryGoals++;
}

function recordAssist(summary, player, underPressure) {
  summary.totalAssists++;
  if (player.status === 'Siêu sao') summary.superstarAssists++;
  else summary.ordinaryAssists++;

  if (underPressure) {
    summary.pressuredAssistTotal++;
    if (player.status === 'Siêu sao') summary.pressuredSuperstarAssists++;
    else summary.pressuredOrdinaryAssists++;
  }

  if (player.trait === RESISTANCE_TRAIT) {
    const record = summary.protectedPlayers[player.name] || { club: player.club, goals: 0, assists: 0 };
    record.assists++;
    summary.protectedPlayers[player.name] = record;
  }
}

function runCrossLeagueKnockoutSimulation(applyPressCounter) {
  const summary = createSummary();
  const matchupSeeds = [0x1a2b3c4d, 0x3c4d5e6f, 0x7a8b9cad];
  const pressRoster = rosterFor(PRESS_CLUB);

  assert.equal(pressRoster.length, 11, PRESS_CLUB + ' should use its real 11-player roster');
  assert.ok(pressRoster.some(player => player.trait === PRESS_TRAIT),
    PRESS_CLUB + ' must contain the actual pressing-trait player');

  for (let matchupIndex = 0; matchupIndex < RESISTANT_CLUBS.length; matchupIndex++) {
    const opponentClub = RESISTANT_CLUBS[matchupIndex];
    const opponentRoster = rosterFor(opponentClub);
    assert.equal(opponentRoster.length, 11, opponentClub + ' should use its real 11-player roster');
    assert.ok(opponentRoster.some(player => player.trait === RESISTANCE_TRAIT),
      opponentClub + ' must contain its actual press-resistant player');

    const tieTeams = [PRESS_CLUB, opponentClub];
    const tieRosters = {
      [PRESS_CLUB]: pressRoster,
      [opponentClub]: opponentRoster
    };

    for (let season = 0; season < SEASONS_PER_TIE; season++) {
      const random = seededRandom((matchupSeeds[matchupIndex] ^ Math.imul(season + 1, 0x9e3779b1)) >>> 0);
      const seasonStats = Object.create(null);

      for (const club of tieTeams) {
        for (const player of tieRosters[club]) {
          if (player.status === 'Siêu sao') summary.superstarPlayerSeasons++;
          else summary.ordinaryPlayerSeasons++;
        }
      }

      // A controlled two-leg knockout tie: each leg has no home advantage and
      // uses the app's 1.25-goal knockout baseline to isolate event allocation.
      for (let leg = 0; leg < 2; leg++) {
        const homeClub = leg === 0 ? PRESS_CLUB : opponentClub;
        const awayClub = leg === 0 ? opponentClub : PRESS_CLUB;
        const pools = {
          home: tieRosters[homeClub],
          away: tieRosters[awayClub]
        };
        const events = [];
        const matchGoalDeltas = Object.create(null);

        for (const side of ['home', 'away']) {
          const ownPool = pools[side];
          const opponentPool = pools[side === 'home' ? 'away' : 'home'];
          const opponentHasPress = opponentPool.some(player => player.trait === PRESS_TRAIT);
          const goals = samplePoisson(KNOCKOUT_BASE_LAMBDA, random);
          const pickWeighted = makePicker(random, seasonStats);

          for (let goalIndex = 0; goalIndex < goals; goalIndex++) {
            // Match the knockout addGoal sequence: minute draw, weighted scorer,
            // 70% assist roll, then weighted assist selection.
            random();
            const scorer = MatchEventEngine.chooseGoalScorer(
              ownPool,
              events,
              side,
              candidates => pickWeighted(candidates, 'goal', applyPressCounter && opponentHasPress),
              random
            );
            if (!scorer) continue;

            const scorerKey = String(scorer.id);
            matchGoalDeltas[scorerKey] = (matchGoalDeltas[scorerKey] || 0) + 1;
            recordGoal(summary, scorer);

            const assistPool = ownPool.filter(player => player.id !== scorer.id);
            const assister = random() < 0.70 && assistPool.length
              ? pickWeighted(assistPool, 'assist', applyPressCounter && opponentHasPress)
              : null;

            const event = {
              type: 'goal',
              team: side,
              scorerId: scorer.id,
              assistId: assister ? assister.id : null
            };
            events.push(event);
            if (assister) {
              recordAssist(summary, assister, opponentHasPress);
            }

            if (opponentHasPress) summary.pressuredGoals++;
          }
        }

        // The app applies season-goal damping from previously completed matches,
        // not from goals still being generated in the current match.
        for (const [playerId, goals] of Object.entries(matchGoalDeltas)) {
          const current = seasonStats[playerId] || { goals: 0 };
          seasonStats[playerId] = { goals: current.goals + goals };
        }
      }
    }
  }

  return summary;
}

function percentage(part, total) {
  return total ? Number((part * 100 / total).toFixed(2)) : 0;
}

function summarize(summary) {
  return {
    goals: summary.totalGoals,
    assists: summary.totalAssists,
    superstarGoalSharePct: percentage(summary.superstarGoals, summary.totalGoals),
    ordinaryGoalSharePct: percentage(summary.ordinaryGoals, summary.totalGoals),
    superstarAssists: summary.superstarAssists,
    ordinaryAssists: summary.ordinaryAssists,
    superstarAssistSharePct: percentage(summary.superstarAssists, summary.totalAssists),
    ordinaryAssistSharePct: percentage(summary.ordinaryAssists, summary.totalAssists),
    pressuredSuperstarAssists: summary.pressuredSuperstarAssists,
    pressuredOrdinaryAssists: summary.pressuredOrdinaryAssists,
    protectedPlayers: Object.fromEntries(
      Object.entries(summary.protectedPlayers).map(([name, player]) => [
        name,
        { club: player.club, assists: player.assists, assistsPer1000TwoLegTies: player.assists / SEASONS_PER_TIE }
      ])
    )
  };
}

test('cross-league two-leg knockout simulation shows the pressing counter changing assist allocation, not goals', () => {
  const beforeRaw = runCrossLeagueKnockoutSimulation(false);
  const afterRaw = runCrossLeagueKnockoutSimulation(true);
  const before = summarize(beforeRaw);
  const after = summarize(afterRaw);

  assert.equal(after.goals, before.goals,
    'the pressing counter is an assist-allocation modifier and must not alter goal totals');
  assert.equal(after.assists, before.assists,
    'the same 70% assist opportunities must be preserved');
  assert.equal(afterRaw.superstarGoals, beforeRaw.superstarGoals,
    'superstar goal allocation must remain unchanged by pressing');
  assert.equal(afterRaw.ordinaryGoals, beforeRaw.ordinaryGoals,
    'ordinary goal allocation must remain unchanged by pressing');
  assert.ok(afterRaw.pressuredSuperstarAssists > beforeRaw.pressuredSuperstarAssists,
    'press-resistant superstar(s) should gain assist share in the fixtures where they face Áp đảo');
  assert.ok(afterRaw.pressuredOrdinaryAssists < beforeRaw.pressuredOrdinaryAssists,
    'ordinary teammates should lose the corresponding share under pressure');

  for (const player of Object.keys(before.protectedPlayers)) {
    assert.ok(after.protectedPlayers[player].assists > before.protectedPlayers[player].assists,
      player + ' should receive more assists when the pressing counter is active');
  }

  const report = {
    scope: '3 independent cross-league, two-legged knockout stress-test matchups',
    seasonsPerTie: SEASONS_PER_TIE,
    ties: RESISTANT_CLUBS.length * SEASONS_PER_TIE,
    matches: RESISTANT_CLUBS.length * SEASONS_PER_TIE * 2,
    baseline: summarize(beforeRaw),
    pressingCounter: summarize(afterRaw),
    delta: {
      goals: after.goals - before.goals,
      assists: after.assists - before.assists,
      pressuredSuperstarAssists: after.pressuredSuperstarAssists - before.pressuredSuperstarAssists,
      pressuredOrdinaryAssists: after.pressuredOrdinaryAssists - before.pressuredOrdinaryAssists,
      superstarAssistSharePercentagePoints:
        Number((after.superstarAssistSharePct - before.superstarAssistSharePct).toFixed(2))
    },
    methodology: {
      roster: 'real DEFAULT_PLAYERS rosters for Devilguy FC, WSG, Varcerona FC and Baron Zurich',
      eventAllocation: 'source-extracted pickScorerWeighted plus the app MatchEventEngine.chooseGoalScorer',
      goals: 'Poisson 1.25 per team per leg, the neutral knockout baseline; goal attribution uses the real source picker',
      assists: 'same 70% assist roll as knockout addGoal; only the opposing Áp đảo flag differs between baseline and patched run',
      limitations: 'controlled event-allocation stress test, not the complete UI match engine, tournament draw, injuries, suspensions, tactics or red-card simulation'
    }
  };

  console.log('[press-cross-league-simulation] ' + JSON.stringify(report));
});
