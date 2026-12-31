'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
const start = source.indexOf('  async function push(remote, reason) {');
const end = source.indexOf('  function differ(a, b) {', start);
assert.ok(start >= 0 && end > start, 'production push function markers must exist');
const pushSource = source.slice(start, end).trim();

function harness(overrides = {}) {
  const state = {
    data: { players: [{ id: 'local' }], clubs: [{ id: 'club' }], season: { round: 1 } },
    activeEditor: false,
    backupCalls: [],
    rpcCalls: [],
    metaCalls: [],
    fetchCalls: 0
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const canon = value => Array.isArray(value) ? '[' + value.map(x => canon(x) ?? 'null').join() + ']'
    : value && typeof value === 'object' ? '{' + Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(value[k])).join() + '}'
    : JSON.stringify(value);
  const hashOf = value => {
    const text = canon(clone(value)); let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return text.length + ':' + (hash >>> 0);
  };
  const deps = {
    snap: () => clone(state.data),
    hashOf,
    valid: value => Array.isArray(value?.players) && value.players.length > 0 &&
      Array.from(value.players).every(player => !!player && typeof player === 'object' && !Array.isArray(player)) &&
      Array.isArray(value?.clubs) &&
      Array.from(value.clubs).every(club => !!club && typeof club === 'object' && !Array.isArray(club)) &&
      !!value.season && typeof value.season === 'object' && !Array.isArray(value.season),
    hasActiveEditor: () => state.activeEditor,
    saveOnDevice: async (payload, reason) => { state.backupCalls.push({ payload: clone(payload), reason }); if (overrides.afterBackup) await overrides.afterBackup(state); },
    db: { rpc: async (name, args) => { state.rpcCalls.push({ name, args: clone(args) }); return overrides.rpc ? overrides.rpc(state, name, args) : { data: 'revision-2', error: null }; } },
    DEV: 'dien-thoai',
    fetchCloud: async () => { state.fetchCalls++; return overrides.fetchCloud ? overrides.fetchCloud(state) : { updated_at: 'revision-2', payload: clone(state.data) }; },
    setMeta: (revision, hash) => state.metaCalls.push({ revision, hash })
  };
  const factory = new Function(...Object.keys(deps), `let again = false; ${pushSource}; return { push, getAgain: () => again };`);
  return { ...factory(...Object.values(deps)), state, hashOf };
}

test('push uses the expected cloud revision and confirms the committed payload', async () => {
  const h = harness();
  await h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong');
  assert.equal(h.state.backupCalls.length, 1);
  assert.equal(h.state.rpcCalls.length, 1);
  assert.equal(h.state.rpcCalls[0].name, 'footmot_save');
  assert.equal(h.state.rpcCalls[0].args.p_expected, 'revision-1');
  assert.equal(h.state.rpcCalls[0].args.p_device, 'dien-thoai');
  assert.deepEqual(h.state.metaCalls, [{ revision: 'revision-2', hash: h.hashOf(h.state.data) }]);
  assert.equal(h.getAgain(), false);
});

test('push does not send a stale snapshot if local data changes during backup', async () => {
  const h = harness({ afterBackup: async state => { state.data.players[0].id = 'edited-during-backup'; } });
  await assert.rejects(h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong'), /vừa thay đổi/);
  assert.equal(h.state.rpcCalls.length, 0);
  assert.equal(h.state.metaCalls.length, 0);
});

test('null compare-and-swap revision is treated as a conflict, not success', async () => {
  const h = harness({ rpc: async () => ({ data: null, error: null }) });
  await h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong');
  assert.equal(h.getAgain(), true);
  assert.equal(h.state.fetchCalls, 0);
  assert.equal(h.state.metaCalls.length, 0);
});

test('cloud confirmation mismatch never advances local sync metadata', async () => {
  const h = harness({ fetchCloud: async () => ({ updated_at: 'revision-3', payload: { players: [{ id: 'other' }], clubs: [], season: {} } }) });
  await h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong');
  assert.equal(h.getAgain(), true);
  assert.equal(h.state.metaCalls.length, 0);
});

test('push refuses invalid local data and active editors before cloud writes', async () => {
  const empty = harness();
  empty.state.data.players = [];
  await assert.rejects(empty.push(null, 'tu-dong'), /trống/);
  assert.equal(empty.state.rpcCalls.length, 0);

  for (const [field, malformedRows] of [
    ['players', new Array(1)],
    ['clubs', new Array(1)],
    ['players', [null]],
    ['players', ['not-an-object']],
    ['players', [[]]],
    ['clubs', [null]],
    ['clubs', ['not-an-object']],
    ['clubs', [[]]]
  ]) {
    const invalid = harness();
    invalid.state.data[field] = malformedRows;
    await assert.rejects(invalid.push(null, 'tu-dong'), /trống/);
    assert.equal(invalid.state.backupCalls.length, 0, 'invalid local records must be rejected before backup');
    assert.equal(invalid.state.rpcCalls.length, 0, 'invalid local records must never reach the cloud RPC');
  }

  const editing = harness();
  editing.state.activeEditor = true;
  await assert.rejects(editing.push(null, 'tu-dong'), /trình chỉnh sửa/);
  assert.equal(editing.state.rpcCalls.length, 0);
});

test('first cloud write uses a null expected revision and still confirms success', async () => {
  const h = harness();
  await h.push(null, 'tu-dong');
  assert.equal(h.state.backupCalls.length, 0);
  assert.equal(h.state.rpcCalls[0].args.p_expected, null);
  assert.equal(h.state.metaCalls.length, 1);
});


test('push stops before the compare-and-swap RPC when the remote backup fails', async () => {
  const h = harness({
    afterBackup: async () => { throw new Error('device backup failed'); }
  });
  await assert.rejects(
    h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong'),
    /device backup failed/
  );
  assert.equal(h.state.backupCalls.length, 1);
  assert.equal(h.state.rpcCalls.length, 0, 'the cloud payload must not be changed when its pre-write backup fails');
  assert.equal(h.state.metaCalls.length, 0);
});

test('push RPC errors never advance local sync metadata', async () => {
  const h = harness({
    rpc: async () => ({ data: null, error: new Error('compare-and-swap failed') })
  });
  await assert.rejects(
    h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong'),
    /compare-and-swap failed/
  );
  assert.equal(h.state.rpcCalls.length, 1);
  assert.equal(h.state.fetchCalls, 0);
  assert.equal(h.state.metaCalls.length, 0);
});

test('push keeps metadata unchanged when post-commit cloud confirmation is unavailable', async () => {
  const h = harness({
    fetchCloud: async () => { throw new Error('cloud readback unavailable'); }
  });
  await assert.rejects(
    h.push({ updated_at: 'revision-1', payload: { players: [{ id: 'remote' }], clubs: [], season: {} } }, 'tu-dong'),
    /cloud readback unavailable/
  );
  assert.equal(h.state.rpcCalls.length, 1, 'the compare-and-swap may already have committed');
  assert.equal(h.state.metaCalls.length, 0, 'unconfirmed writes must not be marked synchronized locally');
});


test('sync failure status does not falsely claim cloud was untouched after an uncertain commit', () => {
  assert.match(source, /Lỗi đồng bộ\. Hãy kiểm tra trạng thái cloud trước khi thử lại/);
  assert.doesNotMatch(source, /Lỗi đồng bộ, chưa ghi đè gì/);
});


test('sync startup waits for completed application initialization instead of a non-empty player list', () => {
  assert.match(source, /window\.__footmotDataReady/);
  assert.match(source, /window\.__footmotDataError/);
  assert.match(source, /readyDeadline = Date\.now\(\) \+ 30000/);
  assert.doesNotMatch(source, /while \(!PLAYERS\.length\)/);
  assert.match(source, /Chưa có cầu thủ; đồng bộ tạm dừng để bảo vệ dữ liệu cloud/);
});


test('sync ignores timer ticks while another decision dialog is open, including during an active sync', async () => {
  const start = source.indexOf('  async function sync(manual) {');
  const end = source.indexOf('  async function history() {', start);
  assert.ok(start >= 0 && end > start, 'production sync function markers must exist');
  const syncSource = source.slice(start, end).trim();
  const createHarness = new Function('dialogOpen', 'alreadyBusy', `
    let user = { id: 'test-user' };
    let busy = alreadyBusy, again = false, paused = false, asking = dialogOpen;
    const statuses = [];
    const status = value => statuses.push(value);
    const navigator = { onLine: true };
    const db = { from() { throw new Error('sync must not reach Supabase while a dialog is open'); } };
    ${syncSource}
    return {
      run: () => sync(),
      get busy() { return busy; },
      get again() { return again; },
      get statuses() { return statuses; }
    };
  `);
  for (const alreadyBusy of [false, true]) {
    const h = createHarness(true, alreadyBusy);
    await h.run();
    assert.equal(h.busy, alreadyBusy, 'a dialog must not change the existing sync busy state');
    assert.equal(h.again, false, 'a dialog must not queue a stale retry even during an active sync');
    assert.deepEqual(h.statuses, [], 'sync must not start network work or show a second prompt');
  }
});
