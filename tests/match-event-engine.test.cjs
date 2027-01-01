'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../ai/ai-match-event-engine.js');
const Squad = require('../ai/ai-squad-match-engine.js');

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


test('red-card probabilities are far below the match yellow-card event volume in leagues and knockouts', () => {
  const league = Engine.redCardProbabilities('league');
  const knockout = Engine.redCardProbabilities('knockout');
  assert.ok(league.direct <= 0.02);
  assert.ok(league.secondYellow <= 0.015);
  assert.ok(knockout.direct <= 0.02);
  assert.ok(knockout.secondYellow <= 0.02);
  assert.ok(league.direct + league.secondYellow < 0.04);
  assert.ok(knockout.direct + knockout.secondYellow < 0.045);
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


test('trait highlight allocator emits bounded, typed events for both trait roles', () => {
  const traits = {
    'Nhạc trưởng': {},
    'Sát thủ vòng cấm': {},
    'Nỗ lực đến cùng': {},
    'Cao thủ tắc bóng': {},
    'Bậc thầy chạy chỗ': {},
    'Bậc thầy không chiến': {}
  };
  const defenseTraits = new Set(['Cao thủ tắc bóng', 'Bậc thầy không chiến']);
  const events = [];
  const added = Engine.appendTraitHighlightEvents(events, {
    homePlayers: [
      { id: 'playmaker', name: 'Playmaker', trait: 'Nhạc trưởng' },
      { id: 'finisher', name: 'Finisher', trait: 'Sát thủ vòng cấm' },
      { id: 'worker', name: 'Worker', trait: 'Nỗ lực đến cùng' },
      { id: 'tackler', name: 'Tackler', trait: 'Cao thủ tắc bóng' },
      { id: 'runner', name: 'Runner', trait: 'Bậc thầy chạy chỗ' },
      { id: 'aerial', name: 'Aerial', trait: 'Bậc thầy không chiến' }
    ],
    awayPlayers: [],
    traits,
    isDefenseTrait: trait => defenseTraits.has(trait),
    buildHighlight: (trait, player) => ({ desc: player + ' tạo dấu ấn ' + trait, isGoal: false, isAssist: false }),
    pickPartner: () => null,
    random: () => 0
  });

  assert.equal(added, 4);
  assert.equal(events.length, 4);
  assert.ok(events.every(event => event.team === 'home' && event.type === 'trait'));
  assert.ok(events.every(event => event.playerId && event.traitName && event.traitDesc));
  assert.equal(events.filter(event => ['Nhạc trưởng', 'Sát thủ vòng cấm', 'Nỗ lực đến cùng', 'Bậc thầy không chiến'].includes(event.traitName)).length, 2);
  assert.equal(events.filter(event => ['Cao thủ tắc bóng', 'Bậc thầy chạy chỗ'].includes(event.traitName)).length, 2);
  const lateWorker = events.find(event => event.traitName === 'Nỗ lực đến cùng');
  assert.ok(lateWorker && lateWorker.minute >= 70 && lateWorker.minute <= 90);
});

test('trait highlight allocator passes the correct team side to its partner selector', () => {
  const calls = [];
  const events = [];
  const added = Engine.appendTraitHighlightEvents(events, {
    homePlayers: [{ id: 'home-creator', name: 'Home Creator', trait: 'Nhạc trưởng' }],
    awayPlayers: [{ id: 'away-creator', name: 'Away Creator', trait: 'Nhạc trưởng' }],
    traits: { 'Nhạc trưởng': {} },
    buildHighlight: (trait, player) => ({
      desc: player + ' tạo dấu ấn ' + trait,
      isGoal: false,
      isAssist: false
    }),
    pickPartner: (pool, playerId, side) => {
      calls.push({ playerId, side });
      return null;
    },
    maxPerSide: 1,
    random: () => 0
  });

  assert.equal(added, 2);
  assert.deepEqual(calls, [
    { playerId: 'home-creator', side: 'home' },
    { playerId: 'away-creator', side: 'away' }
  ]);
  assert.deepEqual(events.map(event => event.team), ['home', 'away']);
});

test('league and knockout entry points use match-available trait rosters and shared trait highlights', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(source, /function getTeamTraitProfile\(clubName, opponentClubName = '', playersOverride = null, opponentOverride = null\)/);
  assert.match(source, /getTeamTraitProfile\(homeClub, awayClub, homePlayers, awayPlayers\)/);
  assert.match(source, /getTeamTraitProfile\(awayClub, homeClub, awayPlayers, homePlayers\)/);
  assert.match(source, /FOOTMOTMatchEventEngine\.appendTraitHighlightEvents\(events/);
  assert.ok((source.match(/appendTraitHighlightEvents\(events/g) || []).length >= 2);
  assert.match(source, /FOOTMOTMatchEventEngine\.applySubstitutionImpact\(events/);
  assert.ok((source.match(/applySubstitutionImpact\(events/g) || []).length >= 2,
    'league and knockout match paths must both apply post-substitution scoring influence');
});


test('post-substitution attacking upgrades can convert a later chance but never an earlier one', () => {
  const starter = { id: 'starter-lb', name: 'Starting Fullback', position: 'LB', ovr: 70 };
  const substitute = { id: 'super-sub', name: 'Impact Forward', position: 'ST', ovr: 80 };
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOn: substitute.name, playerOnId: substitute.id,
      playerOff: starter.name, playerOffId: starter.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    },
    { minute: 59, team: 'home', type: 'chance', player: starter.name, playerId: starter.id },
    { minute: 72, team: 'home', type: 'chance', player: substitute.name, playerId: substitute.id }
  ];

  const converted = Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [starter, substitute],
    awayPlayers: [],
    random: () => 0
  });

  assert.equal(converted, 1);
  assert.equal(events.find(event => event.minute === 59).type, 'chance');
  const laterChance = events.find(event => event.minute === 72);
  assert.equal(laterChance.type, 'goal');
  assert.equal(laterChance.scorerId, substitute.id);
  assert.equal(laterChance.substitutionImpactApplied, true);
  assert.match(laterChance.note, /tác động của những điều chỉnh nhân sự/i);
});

test('a defensive substitution reduces the opponent chance-conversion benefit', () => {
  const striker = { id: 'home-st', name: 'Starting Striker', position: 'ST', ovr: 78 };
  const defender = { id: 'home-cb', name: 'Defensive Cover', position: 'CB', ovr: 80 };
  const awayAttacker = { id: 'away-st', name: 'Away Striker', position: 'ST', ovr: 82 };
  const events = [
    {
      minute: 65, team: 'home', type: 'substitution',
      playerOnId: defender.id, playerOffId: striker.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    { minute: 74, team: 'away', type: 'chance', player: awayAttacker.name, playerId: awayAttacker.id }
  ];

  const converted = Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [striker, defender],
    awayPlayers: [awayAttacker],
    random: () => 0
  });

  assert.equal(converted, 0);
  assert.equal(events.find(event => event.type === 'chance').type, 'chance');
});

test('substitution scoring impact is bounded and does not reprocess already converted chances', () => {
  const players = [];
  const events = [];
  for (let index = 0; index < 8; index++) {
    const outgoing = { id: 'out-' + index, name: 'Out ' + index, position: 'LB', ovr: 60 };
    const incoming = { id: 'in-' + index, name: 'In ' + index, position: 'ST', ovr: 90 };
    players.push(outgoing, incoming);
    events.push({
      minute: 50 + index, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: incoming.position, positionOff: outgoing.position,
      tacticalIntent: 'attack'
    });
  }
  events.push({ minute: 89, team: 'home', type: 'chance', player: 'Final Sub', playerId: 'in-7' });
  const options = { homeTeam: 'home', awayTeam: 'away', homePlayers: players, awayPlayers: [], random: () => 0 };
  assert.equal(Engine.applySubstitutionImpact(events, options), 1);
  assert.equal(Engine.applySubstitutionImpact(events, options), 0);
  const goal = events.find(event => event.type === 'goal');
  assert.ok(goal.substitutionImpact <= 0.10);
});


test('substitution-driven chance conversion respects the scorer seasonal goal cap', () => {
  const outgoing = { id: 'out-fullback', name: 'Outgoing Fullback', position: 'LB', ovr: 70 };
  const incoming = { id: 'in-forward', name: 'Incoming Forward', position: 'ST', ovr: 82 };
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: incoming.position, positionOff: outgoing.position,
      tacticalIntent: 'attack'
    },
    { minute: 70, team: 'home', type: 'chance', player: incoming.name, playerId: incoming.id }
  ];
  const converted = Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming],
    awayPlayers: [],
    random: () => 0,
    canScore: () => false
  });
  assert.equal(converted, 0);
  assert.equal(events.find(event => event.type === 'chance').type, 'chance');
});


test('a strong attacking substitute can create a later chance during their own appearance', () => {
  const outgoing = { id: 'starting-lb', name: 'Starting LB', position: 'LB', ovr: 70 };
  const incoming = { id: 'attacking-sub', name: 'Attacking Sub', position: 'ST', ovr: 80 };
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    },
    {
      minute: 70, team: 'home', type: 'substitution',
      playerOnId: 'fresh-wing', playerOffId: incoming.id,
      positionOn: 'LW', positionOff: 'ST', tacticalIntent: 'fresh'
    }
  ];
  const converted = Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming, { id: 'fresh-wing', name: 'Fresh Wing', position: 'LW', ovr: 78 }],
    awayPlayers: [],
    generateAttackingChances: true,
    maxMinute: 90,
    random: () => 0
  });
  const generated = events.find(event => event.createdBySubstitution);
  assert.ok(generated);
  assert.equal(generated.playerId, incoming.id);
  assert.ok(generated.minute > 60 && generated.minute < 70);
  assert.equal(generated.type, 'goal');
  assert.equal(converted, 1);
});


test('failed substitution chance and conversion rolls are not retried on a second pass', () => {
  const outgoing = { id: 'retry-out', name: 'Retry Out', position: 'LB', ovr: 70 };
  const incoming = { id: 'retry-in', name: 'Retry In', position: 'ST', ovr: 80 };
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    }
  ];
  const options = {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming],
    awayPlayers: [],
    generateAttackingChances: true,
    maxMinute: 90,
    random: () => 0.999
  };
  assert.equal(Engine.applySubstitutionImpact(events, options), 0);
  assert.equal(events.some(event => event.createdBySubstitution), false);
  // The original substitution was already evaluated; a later pass cannot
  // roll the same opportunity again with a more favorable random value.
  assert.equal(Engine.applySubstitutionImpact(events, { ...options, random: () => 0 }), 0);
  assert.equal(events.some(event => event.createdBySubstitution), false);
});


test('a missed set-piece chance is not rewritten as an open-play substitution goal', () => {
  const outgoing = { id: 'fk-out', name: 'Free Kick Taker', position: 'CM', ovr: 76 };
  const incoming = { id: 'fk-in', name: 'Attacking Midfielder', position: 'CAM', ovr: 82 };
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'CAM', positionOff: 'CM', tacticalIntent: 'attack'
    },
    {
      minute: 72, team: 'home', type: 'chance', player: outgoing.name,
      playerId: outgoing.id, set: 'fk', note: 'đá phạt bị thủ môn cản phá'
    }
  ];
  Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming],
    awayPlayers: [],
    random: () => 0
  });
  assert.equal(events.find(event => event.set === 'fk').type, 'chance');
});


test('a defensive substitution can prevent a later open-play goal for the opponent', () => {
  const outgoing = { id: 'home-st', name: 'Outgoing Striker', position: 'ST', ovr: 78 };
  const incoming = { id: 'home-cb', name: 'Defensive Cover', position: 'CB', ovr: 80 };
  const awayScorer = { id: 'away-st', name: 'Away Scorer', position: 'ST', ovr: 82 };
  const events = [
    {
      minute: 65, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    {
      minute: 74, team: 'away', type: 'goal',
      player: awayScorer.name, playerId: awayScorer.id,
      scorer: awayScorer.name, scorerId: awayScorer.id
    }
  ];
  Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming],
    awayPlayers: [awayScorer],
    random: () => 0
  });
  const prevented = events.find(event => event.preventedBySubstitution);
  assert.ok(prevented);
  assert.equal(prevented.type, 'chance');
  assert.equal(prevented.playerId, awayScorer.id);
  assert.match(prevented.note, /gia cố phòng ngự/i);
});

test('defensive substitutions never rewrite later penalty or free-kick goals', () => {
  const outgoing = { id: 'home-st2', name: 'Outgoing Striker', position: 'ST', ovr: 78 };
  const incoming = { id: 'home-cb2', name: 'Defensive Cover', position: 'CB', ovr: 80 };
  const awayScorer = { id: 'away-st2', name: 'Away Set Piece Scorer', position: 'ST', ovr: 82 };
  const events = [
    {
      minute: 65, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    {
      minute: 74, team: 'away', type: 'goal', set: 'pen',
      player: awayScorer.name, playerId: awayScorer.id,
      scorer: awayScorer.name, scorerId: awayScorer.id
    }
  ];
  Engine.applySubstitutionImpact(events, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [outgoing, incoming],
    awayPlayers: [awayScorer],
    random: () => 0
  });
  assert.equal(events.find(event => event.set === 'pen').type, 'goal');
});


test('substitution impact honors a knockout tie guard for both scoring and prevention', () => {
  const homeOut = { id: 'guard-out', name: 'Guard Out', position: 'LB', ovr: 70 };
  const homeIn = { id: 'guard-in', name: 'Guard In', position: 'ST', ovr: 82 };
  const awayOut = { id: 'away-out', name: 'Away Out', position: 'ST', ovr: 78 };
  const awayIn = { id: 'away-in', name: 'Away Defender', position: 'CB', ovr: 82 };
  const attackEvents = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: homeIn.id, playerOffId: homeOut.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    },
    { minute: 70, team: 'home', type: 'chance', player: homeIn.name, playerId: homeIn.id }
  ];
  const attackResult = Engine.applySubstitutionImpact(attackEvents, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [homeOut, homeIn],
    awayPlayers: [],
    random: () => 0,
    canScore: () => false
  });
  assert.equal(attackResult, 0);
  assert.equal(attackEvents.find(event => event.type === 'chance').type, 'chance');

  const defenseEvents = [
    {
      minute: 60, team: 'away', type: 'substitution',
      playerOnId: awayIn.id, playerOffId: awayOut.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    {
      minute: 70, team: 'home', type: 'goal',
      player: homeIn.name, playerId: homeIn.id,
      scorer: homeIn.name, scorerId: homeIn.id
    }
  ];
  Engine.applySubstitutionImpact(defenseEvents, {
    homeTeam: 'home',
    awayTeam: 'away',
    homePlayers: [homeOut, homeIn],
    awayPlayers: [awayOut, awayIn],
    random: () => 0,
    canPrevent: () => false
  });
  assert.equal(defenseEvents.find(event => event.type === 'goal').type, 'goal');
});


function timelineSide(starters, bench, changes = []) {
  let active = [...starters];
  const lineupTimeline = [{ minute: 0, type: 'kickoff', players: [...active] }];
  changes.forEach(change => {
    if (change.type === 'substitution') {
      active = active.filter(player => String(player.id) !== String(change.playerOffId));
      const incoming = [...starters, ...bench].find(player => String(player.id) === String(change.playerOnId));
      if (incoming) active.push(incoming);
    } else if (change.type === 'red') {
      active = active.filter(player => String(player.id) !== String(change.playerId));
    }
    lineupTimeline.push({ minute: change.minute, type: change.type, players: [...active] });
  });
  return { starters, bench, activePlayers: active, lineupTimeline };
}

test('chronological actor reconciliation assigns goals only to players active at the event minute', () => {
  const keeper = { id: 'timeline-gk', name: 'Keeper', position: 'GK', ovr: 80 };
  const injured = { id: 'timeline-st', name: 'Injured Starter', position: 'ST', ovr: 82, trait: 'Sát thủ vòng cấm' };
  const substitute = { id: 'timeline-sub', name: 'Active Substitute', position: 'ST', ovr: 80, trait: '' };
  const awayKeeper = { id: 'timeline-away-gk', name: 'Away Keeper', position: 'GK', ovr: 78 };
  const awayStriker = { id: 'timeline-away-st', name: 'Away Striker', position: 'ST', ovr: 78 };
  const home = timelineSide([keeper, injured], [substitute], [
    { minute: 30, type: 'substitution', playerOffId: injured.id, playerOnId: substitute.id }
  ]);
  const away = timelineSide([awayKeeper, awayStriker], []);
  const events = [
    {
      minute: 30, team: 'home', type: 'substitution',
      playerOnId: substitute.id, playerOffId: injured.id
    },
    {
      minute: 62, team: 'home', type: 'goal',
      player: injured.name, playerId: injured.id,
      scorer: injured.name, scorerId: injured.id,
      traitName: 'Sát thủ vòng cấm',
      traitDesc: 'Cầu thủ đã rời sân ghi bàn'
    },
    {
      minute: 63, team: 'home', type: 'trait',
      player: injured.name, playerId: injured.id,
      traitName: 'Sát thủ vòng cấm',
      traitDesc: 'Highlight của cầu thủ đã rời sân'
    }
  ];
  const result = Engine.reconcileTimelineActors(events, {
    home, away, homeTeam: 'home', awayTeam: 'away',
    chooseGoalScorer: pool => pool.find(player => player.id === substitute.id)
  });
  const goal = result.events.find(event => event.type === 'goal');
  assert.equal(goal.scorerId, substitute.id);
  assert.equal(goal.playerId, substitute.id);
  assert.equal(goal.traitName, null);
  assert.equal(goal.traitDesc, null);
  assert.equal(result.events.some(event => event.type === 'trait' && event.playerId === injured.id), false);
  assert.ok(result.reassignedActors >= 1);
});

test('chronological replay converts a chance using the active lineup, but never rewrites an earlier chance', () => {
  const outgoing = { id: 'phase-out', name: 'Outgoing Fullback', position: 'LB', ovr: 65 };
  const incoming = { id: 'phase-in', name: 'Fresh Striker', position: 'ST', ovr: 90 };
  const homeKeeper = { id: 'phase-home-gk', name: 'Home Keeper', position: 'GK', ovr: 80 };
  const awayKeeper = { id: 'phase-away-gk', name: 'Away Keeper', position: 'GK', ovr: 80 };
  const awayStriker = { id: 'phase-away-st', name: 'Away Striker', position: 'ST', ovr: 80 };
  const home = timelineSide([homeKeeper, outgoing], [incoming], [
    { minute: 60, type: 'substitution', playerOffId: outgoing.id, playerOnId: incoming.id }
  ]);
  const away = timelineSide([awayKeeper, awayStriker], []);
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: incoming.id, playerOffId: outgoing.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    },
    { minute: 59, team: 'home', type: 'chance', player: outgoing.name, playerId: outgoing.id },
    { minute: 72, team: 'home', type: 'chance', player: incoming.name, playerId: incoming.id }
  ];
  const result = Engine.applyChronologicalMatchImpact(events, {
    home, away, homeTeam: 'home', awayTeam: 'away',
    getTeamStrength: players => players.reduce((sum, player) => sum + player.ovr, 0) / players.length,
    random: () => 0
  });
  assert.equal(result.events.find(event => event.minute === 59).type, 'chance');
  const later = result.events.find(event => event.minute === 72);
  assert.equal(later.type, 'goal');
  assert.equal(later.scorerId, incoming.id);
  assert.equal(result.converted, 1);
});

test('chronological replay can prevent an open-play goal using the active defensive XI', () => {
  const outgoing = { id: 'def-out', name: 'Outgoing Striker', position: 'ST', ovr: 65 };
  const defender = { id: 'def-in', name: 'Defensive Cover', position: 'CB', ovr: 95 };
  const homeKeeper = { id: 'def-home-gk', name: 'Home Keeper', position: 'GK', ovr: 80 };
  const awayKeeper = { id: 'def-away-gk', name: 'Away Keeper', position: 'GK', ovr: 80 };
  const awayStriker = { id: 'def-away-st', name: 'Away Scorer', position: 'ST', ovr: 82 };
  const home = timelineSide([homeKeeper, outgoing], [defender], [
    { minute: 60, type: 'substitution', playerOffId: outgoing.id, playerOnId: defender.id }
  ]);
  const away = timelineSide([awayKeeper, awayStriker], []);
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: defender.id, playerOffId: outgoing.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    {
      minute: 75, team: 'away', type: 'goal',
      player: awayStriker.name, playerId: awayStriker.id,
      scorer: awayStriker.name, scorerId: awayStriker.id
    }
  ];
  const result = Engine.applyChronologicalMatchImpact(events, {
    home, away, homeTeam: 'home', awayTeam: 'away',
    getTeamStrength: players => players.reduce((sum, player) => sum + player.ovr, 0) / players.length,
    random: () => 0
  });
  const prevented = result.events.find(event => event.preventedBySubstitution);
  assert.ok(prevented);
  assert.equal(prevented.type, 'chance');
  assert.equal(prevented.playerId, awayStriker.id);
  assert.equal(result.prevented, 1);
});

test('chronological impact keeps set-piece goals untouched and honours the seasonal goal cap', () => {
  const homeKeeper = { id: 'guard-home-gk', name: 'Home Keeper', position: 'GK', ovr: 80 };
  const fullback = { id: 'guard-home-lb', name: 'Home Fullback', position: 'LB', ovr: 65 };
  const striker = { id: 'guard-home-st', name: 'Home Striker', position: 'ST', ovr: 92 };
  const awayKeeper = { id: 'guard-away-gk', name: 'Away Keeper', position: 'GK', ovr: 80 };
  const awayStriker = { id: 'guard-away-st', name: 'Away Striker', position: 'ST', ovr: 80 };
  const home = timelineSide([homeKeeper, fullback], [striker], [
    { minute: 60, type: 'substitution', playerOffId: fullback.id, playerOnId: striker.id }
  ]);
  const away = timelineSide([awayKeeper, awayStriker], []);
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: striker.id, playerOffId: fullback.id,
      positionOn: 'ST', positionOff: 'LB', tacticalIntent: 'attack'
    },
    { minute: 72, team: 'home', type: 'goal', set: 'pen', player: striker.name, playerId: striker.id, scorer: striker.name, scorerId: striker.id },
    { minute: 74, team: 'home', type: 'chance', player: striker.name, playerId: striker.id }
  ];
  const result = Engine.applyChronologicalMatchImpact(events, {
    home, away, homeTeam: 'home', awayTeam: 'away',
    getTeamStrength: players => players.reduce((sum, player) => sum + player.ovr, 0) / players.length,
    canScore: () => false,
    random: () => 0
  });
  assert.equal(result.events.find(event => event.set === 'pen').type, 'goal');
  assert.equal(result.events.find(event => event.type === 'chance').type, 'chance');
});


test('chronological replay can lower a later goal when the team replaces its main attacker with a weaker role', () => {
  const keeper = { id: 'attack-drop-gk', name: 'Keeper', position: 'GK', ovr: 80 };
  const starter = { id: 'attack-drop-st', name: 'Main Striker', position: 'ST', ovr: 94 };
  const defender = { id: 'attack-drop-cb', name: 'Defensive Substitute', position: 'CB', ovr: 62 };
  const awayKeeper = { id: 'attack-drop-away-gk', name: 'Away Keeper', position: 'GK', ovr: 80 };
  const awayStriker = { id: 'attack-drop-away-st', name: 'Away Striker', position: 'ST', ovr: 80 };
  const home = timelineSide([keeper, starter], [defender], [
    { minute: 60, type: 'substitution', playerOffId: starter.id, playerOnId: defender.id }
  ]);
  const away = timelineSide([awayKeeper, awayStriker], []);
  const events = [
    {
      minute: 60, team: 'home', type: 'substitution',
      playerOnId: defender.id, playerOffId: starter.id,
      positionOn: 'CB', positionOff: 'ST', tacticalIntent: 'defend'
    },
    {
      minute: 76, team: 'home', type: 'goal',
      player: defender.name, playerId: defender.id,
      scorer: defender.name, scorerId: defender.id
    }
  ];
  const result = Engine.applyChronologicalMatchImpact(events, {
    home, away, homeTeam: 'home', awayTeam: 'away',
    getAttackStrength: players => players.reduce((sum, player) => sum + player.ovr, 0) / players.length,
    getDefensiveStrength: players => players.reduce((sum, player) => sum + player.ovr, 0) / players.length,
    random: () => 0
  });
  const suppressed = result.events.find(event => event.type === 'chance');
  assert.ok(suppressed);
  assert.equal(suppressed.preventedBySubstitution, true);
  assert.match(suppressed.note, /khả năng dứt điểm giảm/i);
});
