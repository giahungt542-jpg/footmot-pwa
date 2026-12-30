'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'footmot-sync.js'), 'utf8');
function extractFunction(source, signature, nextMarker) {
  const start = source.indexOf(signature);
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, 'production function markers must exist');
  return source.slice(start, end).trim();
}
const queueSource = `let localWriteQueue = Promise.resolve();
const queueLocalWrite = task => {
  const next = localWriteQueue.then(task, task);
  localWriteQueue = next.catch(() => {});
  return next;
};`;
const applySource = extractFunction(source, 'async function applyLocal(d, expectedLocalHash = null) {', '  const hasActiveEditor');

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
function harness({ pc = false, write, storageWrite, editor = () => false } = {}) {
  const state = {
    PLAYERS: [{ id: 'local', name: 'Local' }],
    CLUBS: [{ id: 'club-local' }],
    SEASON: { round: 1 },
    stored: null
  };
  const clone = x => JSON.parse(JSON.stringify(x));
  const payload = () => ({ players: state.PLAYERS, clubs: state.CLUBS, season: state.SEASON });
  const canon = v => Array.isArray(v) ? '[' + v.map(x => canon(x) ?? 'null').join() + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}'
    : JSON.stringify(v);
  const hashOf = d => {
    const c = canon(clone(d)); let h = 2166136261;
    for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 16777619);
    return c.length + ':' + (h >>> 0);
  };
  const context = {
    ...state,
    get PLAYERS() { return state.PLAYERS; },
    set PLAYERS(v) { state.PLAYERS = v; },
    get CLUBS() { return state.CLUBS; },
    set CLUBS(v) { state.CLUBS = v; },
    get SEASON() { return state.SEASON; },
    set SEASON(v) { state.SEASON = v; },
    snap: () => clone(payload()),
    hashOf,
    hasActiveEditor: editor,
    isPC: pc,
    LS_BUNDLE: 'bundle',
    window: { footmot: { saveData: write || (async data => { state.stored = clone(data); return { ok: true }; }) } },
    localStorage: { setItem: storageWrite || ((key, value) => { state.stored = JSON.parse(value); }) },
    console
  };
  vm.createContext(context);
  vm.runInContext(queueSource + '\n' + applySource + '\nglobalThis.__queueLocalWriteForTest = queueLocalWrite;', context);
  return { state, applyLocal: context.applyLocal, queueLocalWrite: context.__queueLocalWriteForTest, hashOf, context };
}

test('successful web apply commits bundle and swaps all live references', async () => {
  const h = harness();
  const incoming = { players: [{ id: 'cloud' }], clubs: [{ id: 'c' }], season: { round: 8 } };
  await h.applyLocal(incoming);
  assert.equal(h.state.PLAYERS[0].id, 'cloud');
  assert.equal(h.state.CLUBS[0].id, 'c');
  assert.equal(h.state.SEASON.round, 8);
  assert.equal(h.state.stored.players[0].id, 'cloud');
});

test('edit during delayed Electron write aborts cloud apply and preserves latest local state', async () => {
  const gate = deferred();
  const writes = [];
  const h = harness({ pc: true, write: async data => {
    writes.push(JSON.parse(JSON.stringify(data)));
    if (writes.length === 1) { await gate.promise; }
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const incoming = { players: [{ id: 'cloud' }], clubs: [{ id: 'cloud-club' }], season: { round: 9 } };
  const pending = h.applyLocal(incoming);
  await new Promise(resolve => setImmediate(resolve));
  h.state.PLAYERS[0].name = 'Edited during IPC';
  gate.resolve();
  await assert.rejects(pending, /thay đổi trong lúc ghi bản đồng bộ/);
  assert.equal(h.state.PLAYERS[0].name, 'Edited during IPC');
  assert.equal(h.state.stored.players[0].name, 'Edited during IPC');
  assert.equal(writes.length, 2, 'incoming write followed by preservation write');
});

test('opening an editor during delayed Electron write aborts apply', async () => {
  const gate = deferred();
  let editing = false;
  const h = harness({ pc: true, editor: () => editing, write: async data => {
    await gate.promise;
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const pending = h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} });
  await new Promise(resolve => setImmediate(resolve));
  editing = true;
  gate.resolve();
  await assert.rejects(pending, /thay đổi trong lúc ghi bản đồng bộ/);
  assert.equal(h.state.PLAYERS[0].id, 'local');
  assert.equal(h.state.stored.players[0].id, 'local');
});

test('failed incoming Electron write leaves live data untouched and reports failure', async () => {
  const h = harness({ pc: true, write: async () => ({ ok: false }) });
  await assert.rejects(h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} }), /Không ghi được vào thư mục data/);
  assert.equal(h.state.PLAYERS[0].id, 'local');
});

test('localStorage failure rejects web apply without swapping live references', async () => {
  const h = harness({ storageWrite: () => { throw new Error('quota exceeded'); } });
  await assert.rejects(h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} }), /quota exceeded/);
  assert.equal(h.state.PLAYERS[0].id, 'local');
});

test('local saves queued behind apply run after the apply decision', async () => {
  const gate = deferred();
  const h = harness({ pc: true, write: async data => {
    await gate.promise;
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const incoming = { players: [{ id: 'cloud' }], clubs: [], season: {} };
  const applying = h.applyLocal(incoming);
  await new Promise(resolve => setImmediate(resolve));
  const queued = h.queueLocalWrite(async () => { h.state.stored = { players: [{ id: 'later-save' }], clubs: [], season: {} }; });
  gate.resolve();
  await applying;
  await queued;
  assert.equal(h.state.PLAYERS[0].id, 'cloud');
  assert.equal(h.state.stored.players[0].id, 'later-save');
});


test('local edit while apply waits in the persistence queue aborts before cloud write', async () => {
  const gate = deferred();
  const writes = [];
  const h = harness({ pc: true, write: async data => {
    writes.push(JSON.parse(JSON.stringify(data)));
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const expectedHash = h.hashOf({
    players: h.state.PLAYERS,
    clubs: h.state.CLUBS,
    season: h.state.SEASON
  });
  const blocker = h.queueLocalWrite(() => gate.promise);
  const applying = h.applyLocal(
    { players: [{ id: 'cloud' }], clubs: [], season: {} },
    expectedHash
  );

  // This mutation happens after pull's pre-queue hash check but before
  // applyLocal's queued callback starts.
  h.state.PLAYERS[0].name = 'Edited while queued';
  gate.resolve();
  await blocker;

  await assert.rejects(applying, /thay đổi trong lúc chờ đồng bộ/);
  assert.equal(h.state.PLAYERS[0].name, 'Edited while queued');
  assert.equal(writes.length, 0, 'cloud payload must not be written');
});
