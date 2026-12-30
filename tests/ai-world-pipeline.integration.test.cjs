'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WorldEvents = require('../ai/ai-world-events.js');
const Newsroom = require('../ai/ai-world-news.js');
const NewsStorage = require('../ai/ai-world-news-storage.js');
const tasksSource = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-operations-tasks.js'), 'utf8');

function createTaskHarness() {
  let raw = null;
  const storage = {
    getItem() { return raw; },
    setItem(_key, value) { raw = value; }
  };
  const context = vm.createContext({ localStorage: storage });
  vm.runInContext(tasksSource, context, { filename: 'ai-operations-tasks.js' });
  return context.FOOTMOTTasks;
}

function memoryStorage() {
  let raw = null;
  return {
    getItem() { return raw; },
    setItem(_key, value) { raw = value; },
    raw() { return raw; }
  };
}

test('AI World Events, Task Center and Newsroom stay aligned on one completed match', () => {
  const snapshot = {
    season: {
      matchHistory: [{
        id: 'integration-match-01',
        home: 'North FC',
        away: 'South FC',
        competition: 'League One',
        round: 'Vòng 8',
        scoreHome: 5,
        scoreAway: 0,
        events: [
          { type: 'red', team: 'South FC' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' },
          { type: 'goal', team: 'North FC', scorerId: 'player-1', scorer: 'A. Player' }
        ]
      }]
    }
  };

  const events = WorldEvents.detect(snapshot);
  assert.deepEqual(
    events.map(event => event.type).sort(),
    ['hat_trick', 'high_scoring', 'match_result', 'red_card']
  );
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.ok(events.every(event => event.matchId === 'integration-match-01'));

  const drafts = Newsroom.generate(events);
  assert.equal(drafts.length, events.length);
  assert.deepEqual(
    drafts.map(draft => draft.sourceEventId).sort(),
    events.map(event => event.id).sort()
  );
  assert.ok(drafts.every(draft => draft.status === 'DRAFT' && draft.headline && draft.body));

  const db = memoryStorage();
  const newsroom = NewsStorage.create(db);
  const firstSave = newsroom.syncGenerated(drafts);
  assert.equal(firstSave.ok, true);
  assert.equal(firstSave.drafts.length, drafts.length);

  const editedId = drafts.find(draft => draft.type === 'match_result').id;
  assert.equal(newsroom.save(editedId, 'Tiêu đề do người dùng sửa', 'Nội dung đã biên tập.').ok, true);
  const refreshed = newsroom.syncGenerated(Newsroom.generate(WorldEvents.detect(snapshot)));
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.drafts.length, drafts.length);
  assert.equal(refreshed.drafts.find(draft => draft.id === editedId).headline, 'Tiêu đề do người dùng sửa');

  const tasks = createTaskHarness();
  const taskResult = tasks.sync(events);
  assert.equal(taskResult.ok, true);
  assert.ok(taskResult.tasks.every(task => task.matchId === 'integration-match-01' && task.competition === 'League One'));
  assert.deepEqual(
    Array.from(taskResult.tasks, task => task.sourceEventId).sort(),
    events.filter(event => event.type === 'red_card' || event.type === 'hat_trick')
      .map(event => event.id).sort()
  );
  assert.equal(tasks.sync(events).tasks.length, taskResult.tasks.length);
});
