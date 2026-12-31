'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const MatchEventEngine = require('../ai/ai-match-event-engine.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function makeCardGenerator(mode, seed) {
  let start;
  let end;
  let league = '';
  let competition = '';
  let roundLabel = '';

  if (mode === 'league') {
    start = source.indexOf('  const cardCount = Math.max');
    end = source.indexOf('  const ratings = {};', start);
    league = 'Bundesliga';
  } else {
    start = source.indexOf('  // Thẻ vàng theo mật độ của giải;');
    end = source.indexOf('  // Bàn thắng nền', start);
    competition = 'Champions League';
    roundLabel = 'Tứ kết';
  }

  assert.ok(start >= 0 && end > start, mode + ' card-generation source markers must exist');
  const cardCode = source.slice(start, end);
  const context = {
    FOOTMOTMatchEventEngine: MatchEventEngine,
    CARD_RATE: { Bundesliga: 3.8 },
    Math: Object.create(Math)
  };
  context.Math.random = seededRandom(seed);

  const wrapper = `
    function generateCards() {
      const events = [];
      const homeClub = 'Home FC';
      const awayClub = 'Away FC';
      const league = ${JSON.stringify(league)};
      const competition = ${JSON.stringify(competition)};
      const roundLabel = ${JSON.stringify(roundLabel)};
      const homePlayers = Array.from({ length: 11 }, (_, index) => ({
        id: 'home-' + index, name: 'Home ' + index, position: index === 0 ? 'GK' : 'CM'
      }));
      const awayPlayers = Array.from({ length: 11 }, (_, index) => ({
        id: 'away-' + index, name: 'Away ' + index, position: index === 0 ? 'GK' : 'CM'
      }));
      function pickSpread(pick) { return pick(); }
      function pickCardPlayer(pool, skipGoalkeeper) {
        const eligible = skipGoalkeeper ? pool.filter(player => player.position !== 'GK') : pool;
        const selected = eligible.length ? eligible : pool;
        return selected[Math.floor(Math.random() * selected.length)];
      }
      ${cardCode}
      return events;
    }
  `;
  vm.runInNewContext(wrapper, context);
  return context.generateCards;
}

function summarize(generator, count) {
  let yellow = 0;
  let red = 0;
  let fixturesWithRed = 0;
  for (let index = 0; index < count; index++) {
    const events = generator();
    const yellows = events.filter(event => event.type === 'yellow').length;
    const reds = events.filter(event => event.type === 'red').length;
    yellow += yellows;
    red += reds;
    if (reds) fixturesWithRed++;
  }
  return {
    averageYellowCards: yellow / count,
    redEvents: red,
    redPerFixture: red / count,
    fixturesWithRedRate: fixturesWithRed / count,
    redToYellowRatio: red / Math.max(1, yellow)
  };
}

for (const mode of ['league', 'knockout']) {
  test(mode + ' match generation keeps red cards rare compared with yellow cards', () => {
    const generator = makeCardGenerator(mode, mode === 'league' ? 0x31f0a7 : 0x7c2e19);
    const result = summarize(generator, 12000);

    assert.ok(result.averageYellowCards >= 3.0 && result.averageYellowCards <= 5.5,
      'yellow-card volume should remain in the intended match range: ' + JSON.stringify(result));
    assert.ok(result.redPerFixture < 0.05,
      'fewer than 5% of fixtures should contain a dismissal in this calibrated model: ' + JSON.stringify(result));
    assert.ok(result.redToYellowRatio < 0.04,
      'red-card events should remain far below yellow-card events: ' + JSON.stringify(result));
  });
}
