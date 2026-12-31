'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-operations-tasks.js'), 'utf8');
const KEY = 'footmot_ai_tasks_v1';

function createHarness(initialRaw = null) {
  let raw = initialRaw;
  let failWrites = false;
  let failReads = false;
  let silentWrites = false;
  const calls = { reads: 0, writes: 0 };
  const storage = {
    getItem(key) {
      assert.equal(key, KEY);
      calls.reads += 1;
      if (failReads) throw new Error('storage read blocked');
      return raw;
    },
    setItem(key, value) {
      assert.equal(key, KEY);
      calls.writes += 1;
      if (failWrites) throw new Error('storage quota exceeded');
      if (!silentWrites) raw = value;
    }
  };
  const context = vm.createContext({ localStorage: storage });
  vm.runInContext(source, context, { filename: 'ai-operations-tasks.js' });
  return {
    api: context.FOOTMOTTasks,
    calls,
    get raw() { return raw; },
    set failWrites(value) { failWrites = value; },
    set failReads(value) { failReads = value; },
    set silentWrites(value) { silentWrites = value; }
  };
}

const redCard = { id: 'match:m1:red-cards', type: 'red_card', summary: 'Một thẻ đỏ được ghi nhận.', matchId: 'm1', competition: 'League One', round: 'Tứ kết · Lượt đi' };
const hatTrick = { id: 'match:m2:hat-trick:p1', type: 'hat_trick', summary: 'Cầu thủ A ghi 3 bàn.' };

test('task builder accepts only supported events with stable string IDs', () => {
  const h = createHarness();
  const tasks = h.api.build([
    redCard,
    hatTrick,
    { id: 'unsupported', type: 'match_result' },
    { id: '__proto__', type: 'red_card', summary: 'Edge ID' },
    { id: {}, type: 'red_card' },
    { id: '   ', type: 'hat_trick' },
    null
  ]);

  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].id, 'task:' + redCard.id);
  assert.equal(tasks[0].type, 'review_discipline');
  assert.equal(tasks[0].matchId, 'm1');
  assert.equal(tasks[0].competition, 'League One');
  assert.equal(tasks[0].round, 'Tứ kết · Lượt đi');
  assert.equal(tasks[1].type, 'review_player_performance');
  assert.equal(tasks[2].id, 'task:__proto__');
});

test('task sync is idempotent and preserves a user decision', () => {
  const h = createHarness();
  const first = h.api.sync([redCard, hatTrick]);
  assert.equal(first.ok, true);
  assert.equal(first.tasks.length, 2);
  assert.ok(first.tasks.every(task => task.status === 'NEW'));

  const id = 'task:' + redCard.id;
  const approved = h.api.setStatus(id, 'APPROVED');
  assert.equal(approved.ok, true);
  assert.equal(approved.task.status, 'APPROVED');
  assert.ok(approved.task.approvedAt);

  const writesBeforeRepeat = h.calls.writes;
  const second = h.api.sync([redCard, hatTrick, redCard]);
  assert.equal(second.ok, true);
  assert.equal(second.unchanged, true);
  assert.equal(h.calls.writes, writesBeforeRepeat, 'unchanged sync must not rewrite local storage');
  assert.equal(second.tasks.length, 2, 'repeated events must not duplicate tasks');
  assert.equal(second.tasks.find(task => task.id === id).status, 'APPROVED');
  assert.equal(second.tasks.find(task => task.id === id).approvedAt, approved.task.approvedAt);
});

test('task lifecycle only allows reviewable transitions and completion after approval', () => {
  const h = createHarness();
  const id = 'task:' + redCard.id;
  h.api.sync([redCard]);

  assert.equal(h.api.canTransition('NEW', 'APPROVED'), true);
  assert.equal(h.api.canTransition('NEW', 'COMPLETED'), false);
  assert.equal(h.api.canTransition('APPROVED', 'COMPLETED'), true);
  assert.equal(h.api.canTransition('COMPLETED', 'APPROVED'), false);

  assert.equal(h.api.setStatus(id, 'COMPLETED').ok, false, 'a new task cannot skip approval');
  assert.equal(h.api.setStatus(id, 'APPROVED').ok, true);
  const completed = h.api.setStatus(id, 'COMPLETED');
  assert.equal(completed.ok, true);
  assert.equal(completed.task.status, 'COMPLETED');
  assert.ok(completed.task.completedAt);

  for (const status of ['NEW', 'APPROVED', 'REJECTED', 'IGNORED']) {
    assert.equal(h.api.setStatus(id, status).ok, false, 'completed tasks are terminal');
  }
  assert.equal(h.api.setStatus(id, 'COMPLETED').unchanged, true, 'repeated completion is harmless');
});

test('rejected and ignored tasks are terminal; invalid task IDs and statuses are refused', () => {
  for (const finalStatus of ['REJECTED', 'IGNORED']) {
    const h = createHarness();
    h.api.sync([redCard]);
    const id = 'task:' + redCard.id;
    assert.equal(h.api.setStatus(id, finalStatus).ok, true);
    assert.equal(h.api.setStatus(id, 'APPROVED').ok, false);
    assert.equal(h.api.setStatus(id, 'COMPLETED').ok, false);
  }

  const h = createHarness();
  assert.equal(h.api.setStatus('__proto__', 'APPROVED').ok, false);
  assert.equal(h.api.setStatus('task:missing', 'APPROVED').ok, false);
  h.api.sync([redCard]);
  assert.equal(h.api.setStatus('task:' + redCard.id, 'NOT_A_STATUS').ok, false);
});

test('corrupt task records are rejected without trusting inherited properties or overwriting data', () => {
  const corrupt = JSON.stringify({
    'task:valid': { id: 'task:valid', type: 'review_discipline', title: 'Valid', sourceEventId: 'event', status: 'NEW' },
    'task:wrong-key': { id: 'task:other', type: 'review_discipline', title: 'Mismatch', sourceEventId: 'event', status: 'NEW' },
    'task:bad-status': { id: 'task:bad-status', type: 'review_discipline', title: 'Bad', sourceEventId: 'event', status: 'ROOT' },
    'task:null': null
  });
  const h = createHarness(corrupt);
  const rows = h.api.read();
  assert.equal(Object.getPrototypeOf(rows), null);
  assert.deepEqual(Object.keys(rows), []);
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, false);
  assert.match(result.error, /bản ghi tác vụ không hợp lệ/);
  assert.equal(h.raw, corrupt, 'invalid nested records must remain untouched');
  assert.equal(h.api.setStatus('constructor', 'APPROVED').ok, false);

  for (const malformed of ['{bad json', '[]', 'null', '42', '"string"']) {
    const isolated = createHarness(malformed);
    assert.deepEqual(Object.keys(isolated.api.read()), []);
  }
});

test('task sync refuses to overwrite malformed or unreadable storage', () => {
  for (const malformed of ['{bad json', '[]', 'null', '42', '"string"']) {
    const h = createHarness(malformed);
    const before = h.raw;
    const result = h.api.sync([redCard]);
    assert.equal(result.ok, false);
    assert.match(result.error, /Dữ liệu tác vụ|Cấu trúc bộ nhớ tác vụ/);
    assert.equal(h.raw, before, 'corrupt data must remain untouched');
    assert.equal(h.api.setStatus('task:' + redCard.id, 'APPROVED').ok, false);
  }
});

test('task sync and status changes refuse to mutate storage when reads fail', () => {
  const h = createHarness();
  h.failReads = true;
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, false);
  assert.match(result.error, /storage read blocked/);
  assert.equal(h.calls.writes, 0);
  assert.equal(h.api.setStatus('task:' + redCard.id, 'APPROVED').ok, false);
  assert.equal(h.calls.writes, 0);
});

test('task sync and status changes report storage failures without claiming success', () => {
  const h = createHarness();
  h.failWrites = true;
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, false);
  assert.match(result.error, /quota exceeded/);

  h.failWrites = false;
  const id = 'task:' + redCard.id;
  h.api.sync([redCard]);
  h.failWrites = true;
  const failedUpdate = h.api.setStatus(id, 'APPROVED');
  assert.equal(failedUpdate.ok, false);
  assert.match(failedUpdate.error, /quota exceeded/);
  assert.equal(h.api.read()[id].status, 'NEW', 'failed persistence must leave the durable status unchanged');
});

test('task sync and status changes verify readback after silent storage writes', () => {
  const h = createHarness();
  h.silentWrites = true;
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, false);
  assert.match(result.error, /Không xác minh được dữ liệu tác vụ sau khi ghi/);
  assert.equal(h.raw, null, 'silent write failure must not be reported as persisted');

  h.silentWrites = false;
  h.api.sync([redCard]);
  const id = 'task:' + redCard.id;
  h.silentWrites = true;
  const changed = h.api.setStatus(id, 'APPROVED');
  assert.equal(changed.ok, false);
  assert.match(changed.error, /Không xác minh được dữ liệu tác vụ sau khi ghi/);
  assert.equal(h.api.read()[id].status, 'NEW');
});


test('Task Center backfills match provenance without changing the saved user decision', () => {
  const taskId = 'task:' + redCard.id;
  const prior = {
    [taskId]: {
      id: taskId, type: 'review_discipline', priority: 'high',
      title: 'Rà soát trận đấu có thẻ đỏ', detail: redCard.summary,
      sourceEventId: redCard.id, createdFrom: 'match-history',
      status: 'APPROVED', createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      approvedAt: '2026-01-02T00:00:00.000Z'
    }
  };
  const h = createHarness(JSON.stringify(prior));
  const result = h.api.sync([{ ...redCard, matchId: 'match-123', competition: 'League One', round: 'Tứ kết · Lượt đi' }]);
  assert.equal(result.ok, true);
  const task = result.tasks.find(item => item.id === taskId);
  assert.equal(task.matchId, 'match-123');
  assert.equal(task.competition, 'League One');
  assert.equal(task.round, 'Tứ kết · Lượt đi');
  assert.equal(task.status, 'APPROVED');
  assert.equal(task.createdAt, '2026-01-01T00:00:00.000Z');
  assert.equal(task.updatedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(task.approvedAt, '2026-01-02T00:00:00.000Z');
});

test('Task Center rejects malformed match provenance without overwriting storage', () => {
  const taskId = 'task:' + redCard.id;
  const raw = JSON.stringify({
    [taskId]: {
      id: taskId, type: 'review_discipline', title: 'Rà soát',
      sourceEventId: redCard.id, status: 'NEW', matchId: { id: 'bad' }, round: 'Lượt đi'
    }
  });
  const h = createHarness(raw);
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, false);
  assert.match(result.error, /bản ghi tác vụ không hợp lệ/);
  assert.equal(h.raw, raw);
});

test('Task Center backfills only missing round labels on legacy tasks', () => {
  const taskId = 'task:' + redCard.id;
  const prior = {
    [taskId]: {
      id: taskId, type: 'review_discipline', title: 'Rà soát',
      sourceEventId: redCard.id, status: 'APPROVED',
      matchId: 'm1', competition: 'League One'
    }
  };
  const h = createHarness(JSON.stringify(prior));
  const result = h.api.sync([redCard]);
  assert.equal(result.ok, true);
  const task = result.tasks.find(item => item.id === taskId);
  assert.equal(task.round, 'Tứ kết · Lượt đi');
  assert.equal(task.status, 'APPROVED');
});


test('new Task Center records refresh their detail when the source event is replayed',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const updated={...redCard,summary:'Hai thẻ đỏ được ghi nhận sau khi mô phỏng lại.',competition:'Cup',round:'Bán kết'};
 const result=h.api.sync([updated]);
 const task=result.tasks.find(item=>item.id==='task:'+redCard.id);
 assert.equal(result.ok,true);
 assert.equal(task.status,'NEW');
 assert.equal(task.detail,updated.summary);
 assert.equal(task.competition,'Cup');
 assert.equal(task.round,'Bán kết');
 assert.equal(task.sourceChanged,false);
 assert.equal(task.sourceUnavailable,false);
});

test('approved Task Center records preserve the decision and flag changed source data',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const id='task:'+redCard.id;
 h.api.setStatus(id,'APPROVED');
 const before=h.api.read()[id];
 const updated={...redCard,summary:'Nội dung nguồn đã thay đổi.',competition:'Cup'};
 const result=h.api.sync([updated]);
 const task=result.tasks.find(item=>item.id===id);
 assert.equal(task.status,'APPROVED');
 assert.equal(task.detail,before.detail);
 assert.equal(task.title,before.title);
 assert.equal(task.approvedAt,before.approvedAt);
 assert.equal(task.sourceFingerprint,before.sourceFingerprint);
 assert.equal(task.sourceChanged,true);
 assert.equal(task.sourceUnavailable,false);
});

test('Task Center keeps historical tasks visible when a source event disappears and returns',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const id='task:'+redCard.id;
 assert.equal(h.api.setStatus(id,'APPROVED').ok,true);
 assert.equal(h.api.setStatus(id,'COMPLETED').ok,true);
 const removed=h.api.sync([]);
 assert.equal(removed.ok,true);
 assert.equal(removed.tasks.length,1);
 assert.equal(removed.tasks[0].status,'COMPLETED');
 assert.equal(removed.tasks[0].sourceUnavailable,true);
 const restored=h.api.sync([redCard]);
 assert.equal(restored.ok,true);
 assert.equal(restored.tasks[0].sourceUnavailable,false);
 assert.equal(restored.tasks[0].sourceChanged,false);
});

test('legacy Task Center records gain a source fingerprint without losing a prior decision',()=>{
 const id='task:'+redCard.id;
 const legacy={ [id]: {
  id,type:'review_discipline',priority:'high',title:'Rà soát trận đấu có thẻ đỏ',
  detail:'Nội dung lịch sử đã duyệt',sourceEventId:redCard.id,createdFrom:'match-history',
  status:'APPROVED',createdAt:'2026-01-01T00:00:00.000Z',
  updatedAt:'2026-01-02T00:00:00.000Z',approvedAt:'2026-01-02T00:00:00.000Z'
 }};
 const h=createHarness(JSON.stringify(legacy));
 const result=h.api.sync([redCard]);
 const task=result.tasks.find(item=>item.id===id);
 assert.equal(result.ok,true);
 assert.equal(task.status,'APPROVED');
 assert.equal(task.detail,'Nội dung lịch sử đã duyệt');
 assert.equal(typeof task.sourceFingerprint,'string');
 assert.equal(task.sourceChanged,false);
});

test('Task Center refuses a non-array event snapshot without marking tasks unavailable',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const before=h.api.read()['task:'+redCard.id];
 const result=h.api.sync(null);
 assert.equal(result.ok,false);
 assert.equal(h.api.read()['task:'+redCard.id].sourceUnavailable,false);
 assert.equal(h.api.read()['task:'+redCard.id].status,before.status);
});

test('Task Center UI displays source drift without deleting historical tasks',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/t\.sourceUnavailable/);
 assert.match(ui,/t\.sourceChanged/);
 assert.match(ui,/Tác vụ cũ được giữ nguyên/);
 assert.match(ui,/Quyết định và nội dung cũ được giữ nguyên/);
});


test('Task Center blocks approval while a NEW task has no current source event',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const id='task:'+redCard.id;
 h.api.sync([]);
 const blocked=h.api.setStatus(id,'APPROVED');
 assert.equal(blocked.ok,false);
 assert.match(blocked.error,/sự kiện nguồn không còn/);
 assert.equal(h.api.read()[id].status,'NEW');
 assert.equal(h.api.setStatus(id,'IGNORED').ok,true,
  'a stale task may be explicitly ignored rather than approved');
});

test('Task Center allows approval again after the source event is restored',()=>{
 const h=createHarness();
 h.api.sync([redCard]);
 const id='task:'+redCard.id;
 h.api.sync([]);
 h.api.sync([redCard]);
 const approved=h.api.setStatus(id,'APPROVED');
 assert.equal(approved.ok,true);
 assert.equal(approved.task.status,'APPROVED');
});

test('Task Center UI does not offer approval for a task whose source disappeared',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const ui=fs.readFileSync(path.join(__dirname,'..','ai','ai-operations-ui.js'),'utf8');
 assert.match(ui,/const availableActions=t\.sourceUnavailable/);
 assert.match(ui,/\[\['REJECTED','Từ chối'\],\['IGNORED','Bỏ qua'\]\]/);
});
