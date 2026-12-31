'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../ai/ai-match-event-engine.js');
const fs = require('node:fs');
const path = require('node:path');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('yellow-card assignment keeps the two teams reasonably balanced', () => {
  let home = 0, away = 0;
  for (let i = 0; i < 9; i++) {
    const side = Engine.chooseCardSide(home, away, () => 0.9);
    if (side === 'home') home++;
    else away++;
    assert.ok(Math.abs(home - away) <= 2);
  }
});

test('goal scorer selection prefers a teammate after a player has scored twice', () => {
  const pool = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
  const events = [
    { type: 'goal', team: 'home', scorerId: 'p1' },
    { type: 'goal', team: 'home', scorerId: 'p1' }
  ];
  const pickFirst = players => players[0];
  const chosen = Engine.chooseGoalScorer(pool, events, 'home', pickFirst, () => 0.5);
  assert.equal(chosen.id, 'p2');
});

test('goal scorer selection still permits an occasional hat-trick', () => {
  const pool = [{ id: 'p1' }, { id: 'p2' }];
  const events = [
    { type: 'goal', team: 'home', scorerId: 'p1' },
    { type: 'goal', team: 'home', scorerId: 'p1' }
  ];
  const chosen = Engine.chooseGoalScorer(pool, events, 'home', players => players[0], () => 0.1);
  assert.equal(chosen.id, 'p1');
});

test('card timing avoids consecutive-minute cautions and keeps second-yellow red linked', () => {
  const first = { id: 'y1', type: 'yellow', team: 'home', playerId: 'p1', minute: 20 };
  const second = { id: 'y2', type: 'yellow', team: 'away', playerId: 'p2', minute: 21 };
  const linkedRed = { id: 'r2', type: 'red', team: 'away', playerId: 'p2', minute: 21, of: second };
  const events = [first, second, linkedRed];
  Engine.spaceCardEvents(events, 2);
  assert.ok(Math.abs(first.minute - second.minute) >= 2);
  assert.equal(second.minute, linkedRed.minute);
  assert.equal(linkedRed.of.minute, second.minute);
  assert.ok(first.minute < second.minute);
});

test('red-card discipline filters scorerId after dismissal and removes dismissed assists', () => {
  const events = [
    { type: 'goal', team: 'home', minute: 20, scorerId: 'p1', assistId: 'p2', assist: 'P2' },
    { type: 'red', team: 'away', minute: 45, playerId: 'p1' },
    { type: 'goal', team: 'home', minute: 60, scorerId: 'p1', assistId: 'p3', assist: 'P3' },
    { type: 'red', team: 'away', minute: 50, playerId: 'p2' },
    { type: 'goal', team: 'home', minute: 70, scorerId: 'p3', assistId: 'p2', assist: 'P2' }
  ];

  const clean = Engine.enforceRedCardDiscipline(events);
  assert.equal(clean.some(event => event.type === 'goal' && event.scorerId === 'p1' && event.minute === 60), false);
  assert.equal(clean.some(event => event.type === 'goal' && event.scorerId === 'p1' && event.minute === 20), true);
  const assistedAfterDismissal = clean.find(event =>
    event.type === 'goal' && event.scorerId === 'p3' && event.minute === 70
  );
  assert.ok(assistedAfterDismissal);
  assert.equal(assistedAfterDismissal.assistId, null);
  assert.equal(assistedAfterDismissal.assist, null);
});

test('red-card discipline preserves the second-yellow event and its linked dismissal', () => {
  const firstYellow = { type: 'yellow', team: 'home', playerId: 'p1', minute: 20 };
  const secondYellow = { type: 'yellow', team: 'home', playerId: 'p1', minute: 61 };
  const linkedRed = { type: 'red', team: 'home', playerId: 'p1', minute: 61, of: secondYellow };
  const events = [firstYellow, secondYellow, linkedRed];

  const clean = Engine.enforceRedCardDiscipline(events);
  assert.equal(clean.includes(firstYellow), true);
  assert.equal(clean.includes(secondYellow), true);
  assert.equal(clean.includes(linkedRed), true);
});


test('red-card probabilities remain much lower than yellow-card volume but are not vanishingly rare', () => {
  const league = Engine.redCardProbabilities('league');
  const knockout = Engine.redCardProbabilities('knockout');
  assert.equal(league.direct, 0.07);
  assert.equal(league.secondYellow, 0.06);
  assert.equal(knockout.direct, 0.08);
  assert.equal(knockout.secondYellow, 0.06);

  const anyRedChance = rates => 1 - (1 - rates.direct) * (1 - rates.secondYellow);
  const leagueAnyRed = anyRedChance(league);
  const knockoutAnyRed = anyRedChance(knockout);
  assert.ok(leagueAnyRed >= 0.12 && leagueAnyRed <= 0.13);
  assert.ok(knockoutAnyRed >= 0.13 && knockoutAnyRed <= 0.14);

  // Against roughly four yellow cards per match, dismissals still remain rare.
  assert.ok(league.direct + league.secondYellow < 0.15);
  assert.ok(knockout.direct + knockout.secondYellow < 0.15);
});

test('early dismissal shifts the reduced team to a low block and boosts the opponent pressure profile', () => {
  const events = [
    { type: 'red', team: 'home', playerId: 'home-red', minute: 25 }
  ];
  const state = Engine.buildRedCardTacticalState(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homeTactic: 'press',
    awayTactic: 'balanced',
    maxMinute: 90
  });

  assert.equal(state.redAt.home, 25);
  assert.equal(state.redAt.away, null);
  assert.equal(state.tacticalShifts.length, 1);
  assert.equal(state.tacticalShifts[0].to, 'counter');
  assert.equal(state.tacticalShifts[0].from, 'press');
  assert.ok(state.effects.home.attackFactor < 1);
  assert.ok(state.effects.home.defensiveTendency > 1);
  assert.ok(state.effects.away.pressureFactor > 1);
  assert.ok(state.effects.away.chanceFactor > 1);
  assert.ok(state.effects.away.goalFactor > 1);

  const late = Engine.buildRedCardTacticalState([
    { type: 'red', team: 'home', playerId: 'home-red', minute: 86 }
  ], { homeTeam: 'home', awayTeam: 'away', maxMinute: 90 });
  assert.ok(state.effects.away.pressureFactor > late.effects.away.pressureFactor);
  assert.ok(state.effects.away.chanceFactor > late.effects.away.chanceFactor);
});

test('red-card advantage creates opponent pressure events, assists and occasional extra goals', () => {
  const homePlayers = [
    { id: 'h1', name: 'Home Defender', position: 'CB' },
    { id: 'h2', name: 'Home Striker', position: 'ST' }
  ];
  const awayPlayers = [
    { id: 'a1', name: 'Away Striker', position: 'ST' },
    { id: 'a2', name: 'Away Playmaker', position: 'CAM' }
  ];
  const events = [
    { type: 'red', team: 'home', playerId: 'h1', minute: 30 },
    { type: 'goal', team: 'home', playerId: 'h2', scorerId: 'h2', scorer: 'Home Striker', minute: 52 },
    { type: 'goal', team: 'away', playerId: 'a1', scorerId: 'a1', scorer: 'Away Striker', minute: 60 },
    { type: 'chance', team: 'away', playerId: 'a1', player: 'Away Striker', minute: 64, note: 'sút bị thủ môn cản phá' }
  ];

  const state = Engine.applyRedCardTacticalEffects(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers,
    awayPlayers,
    maxMinute: 90,
    random: () => 0,
    pickScorer: pool => pool[0],
    pickAssister: pool => pool[0]
  });

  assert.equal(state.addedEvents, 2);
  assert.ok(events.some(event =>
    event.type === 'chance' && event.team === 'home' && event.playerId === 'h2'
  ), "the short-handed team's attack should become less effective");
  assert.ok(events.some(event =>
    event.type === 'goal' && event.team === 'away' && event.note === 'Tận dụng lợi thế hơn người'
  ), 'the team with eleven should occasionally convert a pressure chance');
  const awayGoals = events.filter(event => event.type === 'goal' && event.team === 'away');
  assert.ok(awayGoals.some(event => event.minute === 64 && event.note === 'Tận dụng lợi thế hơn người'),
    'the team with eleven should convert some existing post-dismissal chances more often');
  assert.ok(awayGoals.some(event => event.assistId === 'a2'), 'the numerical advantage should improve combination/assist creation');
  assert.ok(events.some(event =>
    event.type === 'chance' && event.team === 'away' &&
    event.note.includes('Ép sân và tạo thêm cơ hội')
  ) === false, 'with deterministic conversion rolls, the generated pressure chances can become goals');
});

test('red-card effects do not alter a match that has no dismissal', () => {
  const events = [
    { type: 'yellow', team: 'home', playerId: 'h1', minute: 20 }
  ];
  const state = Engine.applyRedCardTacticalEffects(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [{ id: 'h1', name: 'H' }],
    awayPlayers: [{ id: 'a1', name: 'A' }],
    random: () => 0
  });
  assert.equal(state.addedEvents, 0);
  assert.equal(state.tacticalShifts.length, 0);
  assert.equal(events.length, 1);
});

test('red-card discipline recognizes scorerId-only dismissals and normalizes player IDs', () => {
  const events = [
    { type: 'red', team: 'away', minute: 38, scorerId: 77 },
    { type: 'goal', team: 'home', minute: 51, scorerId: '77' },
    { type: 'goal', team: 'home', minute: 62, scorerId: 88, assistId: 77, assist: 'Dismissed player' },
    { type: 'goal', team: 'home', minute: 25, scorerId: 77 }
  ];

  const clean = Engine.enforceRedCardDiscipline(events);
  assert.equal(clean.some(event => event.type === 'red' && event.scorerId === 77), true);
  assert.equal(clean.some(event => event.type === 'goal' && event.minute === 51), false);
  const assisted = clean.find(event => event.type === 'goal' && event.minute === 62);
  assert.ok(assisted);
  assert.equal(assisted.assistId, null);
  assert.equal(assisted.assist, null);
  assert.equal(clean.some(event => event.type === 'goal' && event.minute === 25), true);
});

test('simultaneous dismissals exclude scorerId-only and numeric-ID players from pressure actors', () => {
  const events = [
    { type: 'red', team: 'home', minute: 20, scorerId: 0 },
    { type: 'red', team: 'home', minute: 21, scorerId: '0' },
    { type: 'red', team: 'away', minute: 30, playerId: 'a1' }
  ];
  const state = Engine.applyRedCardTacticalEffects(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [
      { id: 0, name: 'Dismissed Home Player', position: 'ST' },
      { id: 2, name: 'Active Home Player', position: 'ST' }
    ],
    awayPlayers: [
      { id: 'a1', name: 'Dismissed Away Player', position: 'ST' },
      { id: 'a2', name: 'Active Away Player', position: 'ST' }
    ],
    maxMinute: 90,
    random: () => 0,
    pickScorer: pool => pool[0],
    pickAssister: pool => pool[0]
  });

  assert.equal(state.redCounts.home, 1);
  assert.equal(state.redCounts.away, 1);
  const generated = events.filter(event =>
    event.note === 'Tận dụng lợi thế hơn người' ||
    event.note === 'Ép sân và tạo thêm cơ hội nhờ lợi thế hơn người'
  );
  assert.equal(generated.length, 4);
  assert.ok(generated.some(event => event.team === 'home' && event.playerId === 2));
  assert.equal(generated.some(event => event.team === 'home' && event.playerId === 0), false);
  assert.ok(generated.some(event => event.team === 'away' && event.playerId === 'a1'),
    'a player dismissed later must remain eligible before their dismissal minute');
});
test('zero-valued scorer IDs survive red-card chance conversion and cannot assist themselves', () => {
  const events = [
    { type: 'red', team: 'home', playerId: 'h1', minute: 20 },
    { type: 'chance', team: 'away', playerId: 0, scorerId: 0, player: 'Zero Striker', minute: 50 }
  ];
  Engine.applyRedCardTacticalEffects(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [{ id: 'h1', name: 'Home Defender', position: 'CB' }],
    awayPlayers: [
      { id: 0, name: 'Zero Striker', position: 'ST' },
      { id: 1, name: 'Teammate', position: 'CAM' }
    ],
    maxMinute: 90,
    random: () => 0,
    pickScorer: pool => pool[0],
    pickAssister: pool => pool[0]
  });

  const converted = events.find(event => event.minute === 50);
  assert.ok(converted);
  assert.equal(converted.type, 'goal');
  assert.equal(converted.scorerId, 0);
  assert.equal(converted.assistId, 1);
});


test('league and knockout match flows both wire calibrated red-card probabilities and tactical effects', () => {
  assert.match(indexHtml, /redCardProbabilities\\('league'\\)/,
    'league simulation must use league-specific dismissal rates');
  assert.match(indexHtml, /redCardProbabilities\\('knockout'\\)/,
    'knockout simulation must use knockout-specific dismissal rates');
  assert.match(indexHtml, /redRates\\.direct/);
  assert.match(indexHtml, /redRates\\.secondYellow/);
  assert.match(indexHtml, /ghostRedRates\\.direct/);
  assert.match(indexHtml, /ghostRedRates\\.secondYellow/);
  assert.match(indexHtml, /applyRedCardTacticalEffects\\(events, \\{/);
  assert.match(indexHtml, /tacticalShifts: redTacticalState\\.tacticalShifts/);
  assert.match(indexHtml, /const tacticAt = \\(side, minute\\) => events\\.some\\(e =>[\\s\\S]{0,180}\\? 'counter' : initialTactics\\[side\\]/);
  assert.match(indexHtml, /lùi sâu phòng ngự; đối thủ gia tăng sức ép/);
  assert.match(indexHtml, /chuyển sang khối thấp, ưu tiên phòng ngự; đối thủ tăng sức ép/);
});
