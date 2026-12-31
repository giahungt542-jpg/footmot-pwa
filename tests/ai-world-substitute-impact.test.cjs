'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WorldEvents = require('../ai/ai-world-events.js');
const Newsroom = require('../ai/ai-world-news.js');

function match(id, contribution) {
  const goal = contribution === 'assist'
    ? { type: 'goal', minute: 74, team: 'North FC', scorerId: 'other-player', scorer: 'Other Player', assistId: 'super-zero', assist: 'Super Sub' }
    : { type: 'goal', minute: 74, team: 'North FC', scorerId: 'super-zero', scorer: 'Super Sub' };
  return {
    id,
    home: 'North FC',
    away: 'South FC',
    competition: 'League One',
    round: 'Vòng 8',
    scoreHome: 1,
    scoreAway: 0,
    events: [
      {
        type: 'substitution',
        minute: 60,
        team: 'North FC',
        playerOnId: 'super-zero',
        playerOn: 'Super Sub',
        playerOffId: 'starter-' + id,
        playerOff: 'Starter'
      },
      goal
    ]
  };
}

test('AI World records substitute goals and assists only inside the player appearance interval', () => {
  const snapshot = {
    players: [{ id: 0, name: 'A. Player', age: 20, club: 'North FC', position: 'LW' }],
    season: {
      matchHistory: [{
        id: 'sub-impact-01',
        home: 'North FC',
        away: 'South FC',
        competition: 'League One',
        round: 'Vòng 8',
        scoreHome: 3,
        scoreAway: 0,
        events: [
          { type: 'goal', minute: 50, team: 'North FC', scorerId: 0, scorer: 'A. Player' },
          {
            type: 'substitution', minute: 60, team: 'North FC',
            playerOnId: 0, playerOn: 'A. Player',
            playerOffId: 'starter-1', playerOff: 'Starter'
          },
          { type: 'goal', minute: 72, team: 'North FC', scorerId: 0, scorer: 'A. Player' },
          { type: 'goal', minute: 80, team: 'North FC', scorerId: 'other', scorer: 'Other', assistId: 0, assist: 'A. Player' },
          {
            type: 'substitution', minute: 84, team: 'North FC',
            playerOnId: 'replacement', playerOn: 'Replacement',
            playerOffId: 0, playerOff: 'A. Player'
          },
          { type: 'goal', minute: 86, team: 'North FC', scorerId: 0, scorer: 'A. Player' }
        ]
      }]
    }
  };

  const before = JSON.stringify(snapshot);
  const events = WorldEvents.detect(snapshot);
  const impact = events.find(event => event.type === 'young_substitute_impact');
  assert.ok(impact);
  assert.equal(impact.playerId, 0);
  assert.equal(impact.age, 20);
  assert.equal(impact.substitutionMinute, 60);
  assert.equal(impact.goals, 1);
  assert.equal(impact.assists, 1);
  assert.equal(impact.goalContributions, 2);
  assert.deepEqual(impact.evidence.contributionMinutes, [72, 80]);
  assert.deepEqual(impact.evidence.contributionTypes, ['goal', 'assist']);
  assert.equal(impact.evidence.age, 20);
  assert.equal(JSON.stringify(snapshot), before, 'AI World must remain read-only');

  const drafts = Newsroom.generate([impact]);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].type, 'young_substitute_impact');
  assert.equal(drafts[0].status, 'DRAFT');
  assert.match(drafts[0].headline, /A\\. Player/);
  assert.ok(Newsroom.validEvent(impact));
});

test('substitute impact without a unique youth profile is reported without an age claim', () => {
  const record = {
    id: 'generic-sub-impact',
    home: 'North FC',
    away: 'South FC',
    scoreHome: 1,
    scoreAway: 0,
    events: [
      {
        type: 'substitution', minute: 55, team: 'North FC',
        playerOnId: 'unprofiled-player', playerOn: 'Unprofiled Player',
        playerOffId: 'starter', playerOff: 'Starter'
      },
      { type: 'goal', minute: 65, team: 'North FC', scorerId: 'unprofiled-player', scorer: 'Unprofiled Player' }
    ]
  };
  const events = WorldEvents.detect({ season: { matchHistory: [record] } });
  const impact = events.find(event => event.type === 'substitute_impact');
  assert.ok(impact);
  assert.equal(impact.age, null);
  assert.equal(events.some(event => event.type === 'young_substitute_impact'), false);
  assert.equal(Newsroom.generate([impact]).length, 1);
});

test('AI World aggregates a season super-sub only after repeat substitute contributions', () => {
  const snapshot = {
    players: [{ id: 'super-zero', name: 'Super Sub', age: 20, club: 'North FC', position: 'ST' }],
    season: {
      matchHistory: [
        match('super-match-1', 'goal'),
        match('super-match-2', 'assist'),
        match('super-match-3', 'goal')
      ]
    }
  };
  const events = WorldEvents.detect(snapshot);
  const seasonEvent = events.find(event => event.type === 'super_sub');
  assert.ok(seasonEvent);
  assert.equal(seasonEvent.playerId, 'super-zero');
  assert.equal(seasonEvent.seasonId, 'current');
  assert.equal(seasonEvent.evidence.seasonId, 'current');
  assert.equal(seasonEvent.evidence.substitutionAppearances, 3);
  assert.equal(seasonEvent.evidence.matchesWithContribution, 3);
  assert.equal(seasonEvent.evidence.goals, 2);
  assert.equal(seasonEvent.evidence.assists, 1);
  assert.equal(seasonEvent.evidence.goalContributions, 3);
  assert.equal(seasonEvent.evidence.matchIds.length, 3);
  assert.equal(seasonEvent.evidence.contributionMatchIds.length, 3);
  assert.ok(Newsroom.validEvent(seasonEvent));
  assert.ok(Newsroom.generate([seasonEvent]).some(draft => draft.type === 'super_sub'));
});

test('Newsroom rejects fabricated or internally inconsistent substitute evidence', () => {
  const event = {
    id: 'match:bad:substitute-impact:1',
    type: 'substitute_impact',
    playerId: 'player-1',
    playerName: 'Player One',
    matchId: 'bad',
    competition: 'League One',
    home: 'North FC',
    away: 'South FC',
    substitutionMinute: 60,
    goals: 1,
    assists: 0,
    goalContributions: 1,
    age: null,
    evidence: {
      source: 'match.events',
      matchId: 'bad',
      playerId: 'player-1',
      substitutionMinute: 60,
      age: null,
      goals: 1,
      assists: 0,
      goalContributions: 1,
      contributionMinutes: [70],
      contributionTypes: ['goal']
    }
  };
  assert.equal(Newsroom.validEvent(event), true);
  assert.equal(Newsroom.validEvent({ ...event, goalContributions: 2 }), false);
  assert.equal(Newsroom.validEvent({ ...event, playerId: 'gen-fake' }), false);
  assert.equal(Newsroom.validEvent({ ...event, evidence: { ...event.evidence, contributionTypes: ['assist'] } }), false);
});

test('synthetic and ambiguous duplicate roster identities do not create substitute stories', () => {
  const snapshot = {
    players: [
      { id: 'duplicate-id', name: 'First Profile', age: 19 },
      { id: 'duplicate-id', name: 'Second Profile', age: 20 }
    ],
    season: {
      matchHistory: [{
        id: 'ambiguous-sub',
        home: 'North FC', away: 'South FC', scoreHome: 1, scoreAway: 0,
        events: [
          { type: 'substitution', minute: 50, team: 'North FC', playerOnId: 'duplicate-id', playerOn: 'Duplicate', playerOffId: 'starter-1' },
          { type: 'goal', minute: 65, team: 'North FC', scorerId: 'duplicate-id', scorer: 'Duplicate' },
          { type: 'substitution', minute: 51, team: 'North FC', playerOnId: 'gen-emergency-1', playerOn: 'Generated', playerOffId: 'starter-2' },
          { type: 'goal', minute: 66, team: 'North FC', scorerId: 'gen-emergency-1', scorer: 'Generated' }
        ]
      }]
    }
  };
  const events = WorldEvents.detect(snapshot);
  assert.equal(events.some(event => ['substitute_impact', 'young_substitute_impact', 'super_sub'].includes(event.type)), false);
});
