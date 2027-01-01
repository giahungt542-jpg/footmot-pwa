'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'footmot-sync.js'), 'utf8');

test('cloud and restore payload validation rejects a missing or malformed season object', () => {
  const declaration = source.match(/const valid = d => [^;]+;/)?.[0];
  assert.ok(declaration, 'production payload validator must exist');
  const valid = vm.runInNewContext(declaration + '\nvalid');
  const base = { players: [{ id: 'p1' }], clubs: [], season: { round: 1 } };
  assert.equal(valid(base), true);
  assert.equal(valid({ ...base, players: new Array(1) }), false, 'sparse player records must be rejected');
  assert.equal(valid({ ...base, clubs: new Array(1) }), false, 'sparse club records must be rejected');
  assert.equal(valid({ ...base, players: [null] }), false, 'null player records must be rejected');
  assert.equal(valid({ ...base, players: ['not-an-object'] }), false, 'primitive player records must be rejected');
  assert.equal(valid({ ...base, players: [[]] }), false, 'array player records must be rejected');
  assert.equal(valid({ ...base, clubs: [null] }), false, 'null club records must be rejected');
  assert.equal(valid({ ...base, clubs: ['not-an-object'] }), false, 'primitive club records must be rejected');
  assert.equal(valid({ ...base, clubs: [[]] }), false, 'array club records must be rejected');
  assert.equal(valid({ ...base, season: undefined }), false, 'missing season must not be merged with an old local season');
  assert.equal(valid({ ...base, season: null }), false, 'null season must be rejected');
  assert.equal(valid({ ...base, season: [] }), false, 'array is not a valid season object');
  assert.equal(valid({ ...base, season: 'round 1' }), false, 'string is not a valid season object');
});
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
const earlyGateSource = extractFunction(source, '// ---- application-wide edit barrier for remote apply/restore ----', '\n\n  try {\n    await new Promise((ok, fail) => {');
const gateSource = extractFunction(source, '  const hasActiveEditor = () =>', '\n  async function pull(remote)');

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
function fakeDocument(editor = () => false) {
  const listeners = new Map();
  function node() {
    return {
      id: '', inert: false, style: { overflow: '', cssText: '' }, attrs: {},
      children: [], parentNode: null,
      setAttribute(key, value) { this.attrs[key] = String(value); },
      getAttribute(key) { return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null; },
      hasAttribute(key) { return Object.prototype.hasOwnProperty.call(this.attrs, key); },
      removeAttribute(key) { delete this.attrs[key]; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      remove() {
        if (!this.parentNode) return;
        const list = this.parentNode.children, at = list.indexOf(this);
        if (at >= 0) list.splice(at, 1);
        this.parentNode = null;
      }
    };
  }
  const body = node();
  body.appendChild(node());
  const historyView = { onclick: async () => {} };
  const document = {
    body, activeElement: { matches: () => editor() },
    createElement: () => node(),
    getElementById: id => id === 'view-his' ? historyView : null,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      listeners.set(type, (listeners.get(type) || []).filter(fn => fn !== handler));
    }
  };
  return {
    document, body, historyView,
    dispatch(type) {
      const event = {
        type, cancelable: true, defaultPrevented: false,
        propagationStopped: false, immediateStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
        stopImmediatePropagation() { this.immediateStopped = true; }
      };
      for (const handler of listeners.get(type) || []) {
        handler(event);
        if (event.immediateStopped) break;
      }
      return event;
    }
  };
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
  const doc = fakeDocument(editor);
  const mutationNames = [
    'resetDefaultData', 'savePlayer', 'deletePlayer', 'deleteClub', 'saveClub', 'saveStandings',
    'applyChangeSeason', 'confirmDeleteAndChangeSeason', 'openSandbox',
    'advancePhase', 'resetStandingsZero', 'confirmCloseSeason', 'startManagerCareer', 'resignManagerCareer',
    'closeSandbox', 'simulateBracketMatch', 'saveBracketTeam', 'clearBracketTeam', 'pickBracketWinner', 'setTactic',
    'updateSeasonField', 'addMatchRating', 'removeMatchRating', 'setLeg', 'setMainPos', 'dropPlayer', 'swapPlayers', 'setTraitRole', 'autoRankAndSave',
    'uvPickBallon', 'mkConfirmProposal', 'mkRejectProposal', 'mkManual', 'mkGenerateProposals',
    'fmReveal', 'fmRejudge', 'fmYouth'
  ];
  const syncMutationNames = [
    'refreshClub', 'autoRankCurrentLeague'
  ];
  const windowObject = {
    footmot: { saveData: write || (async data => { state.stored = clone(data); return { ok: true }; }) }
  };
  mutationNames.forEach(name => { windowObject[name] = async () => true; });
  syncMutationNames.forEach(name => { windowObject[name] = () => 'sync-return'; });
  const context = {
    get PLAYERS() { return state.PLAYERS; },
    set PLAYERS(v) { state.PLAYERS = v; },
    get CLUBS() { return state.CLUBS; },
    set CLUBS(v) { state.CLUBS = v; },
    get SEASON() { return state.SEASON; },
    set SEASON(v) { state.SEASON = v; },
    snap: () => clone(payload()),
    hashOf,
    hasActiveEditor: () => editor(),
    status: () => {},
    isPC: pc,
    LS_BUNDLE: 'bundle',
    window: windowObject,
    localStorage: { setItem: storageWrite || ((key, value) => { state.stored = JSON.parse(value); }) },
    document: doc.document,
    setTimeout,
    console
  };
  vm.createContext(context);
  vm.runInContext(
    queueSource + '\n' + applySource + '\n' + earlyGateSource + '\n' + gateSource +
    '\nglobalThis.__queueLocalWriteForTest = queueLocalWrite;' +
    '\nglobalThis.__trackMutationForTest = trackMutationWorkflow;' +
    '\nglobalThis.__trackSyncMutationForTest = trackSynchronousMutation;' +
    '\nglobalThis.__activeMutationCountForTest = () => activeMutationWorkflows;' +
    '\nglobalThis.__remoteApplyLockedForTest = () => remoteApplyLocked;',
    context
  );
  return {
    state, applyLocal: context.applyLocal, queueLocalWrite: context.__queueLocalWriteForTest,
    trackMutation: context.__trackMutationForTest,
    trackSyncMutation: context.__trackSyncMutationForTest,
    activeMutationCount: context.__activeMutationCountForTest,
    isLocked: context.__remoteApplyLockedForTest,
    hashOf, doc, window: windowObject, historyView: doc.historyView, context
  };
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

test('failed preservation of an in-flight local edit rolls durable storage back to the pre-apply snapshot', async () => {
  const gate = deferred();
  const writes = [];
  const h = harness({ pc: true, write: async data => {
    const copy = JSON.parse(JSON.stringify(data));
    writes.push(copy);
    if (writes.length === 1) {
      await gate.promise;
      h.state.stored = copy;
      return { ok: true };
    }
    if (writes.length === 2) return { ok: false };
    h.state.stored = copy;
    return { ok: true };
  }});
  const incoming = { players: [{ id: 'cloud' }], clubs: [{ id: 'cloud-club' }], season: { round: 9 } };
  const pending = h.applyLocal(incoming);
  await new Promise(resolve => setImmediate(resolve));
  h.state.PLAYERS[0].name = 'Edited during IPC';
  gate.resolve();

  await assert.rejects(pending, /Bản lưu bền vững trước đó đã được khôi phục/);
  assert.equal(h.state.PLAYERS[0].name, 'Edited during IPC', 'the live edit remains available in memory');
  assert.equal(h.state.stored.players[0].id, 'local', 'the incoming cloud snapshot is not left as the durable copy');
  assert.equal(h.state.stored.players[0].name, 'Local');
  assert.equal(writes.length, 3, 'incoming write, failed preservation write, then rollback to the original durable snapshot');
  assert.equal(h.isLocked(), false, 'the edit gate is released after the failed preservation path');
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
  assert.equal(h.isLocked(), false, 'failed Electron write must release the edit gate');
  assert.equal(h.doc.body.children[0].inert, false, 'failed Electron write must restore the app UI');
});

test('localStorage failure rejects web apply without swapping live references', async () => {
  const h = harness({ storageWrite: () => { throw new Error('quota exceeded'); } });
  await assert.rejects(h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} }), /quota exceeded/);
  assert.equal(h.state.PLAYERS[0].id, 'local');
  assert.equal(h.isLocked(), false, 'failed browser write must release the edit gate');
  assert.equal(h.doc.body.children[0].inert, false, 'failed browser write must restore the app UI');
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


test('remote apply waits for an already-running async mutation before taking the UI lock', async () => {
  const gate = deferred();
  const h = harness();
  const target = { mutate: async () => { await gate.promise; } };
  h.trackMutation(target, 'mutate');
  const workflow = target.mutate();
  const expectedHash = h.hashOf({
    players: h.state.PLAYERS, clubs: h.state.CLUBS, season: h.state.SEASON
  });
  const applying = h.applyLocal(
    { players: [{ id: 'cloud' }], clubs: [], season: {} },
    expectedHash
  );
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.activeMutationCount(), 1);
  assert.equal(h.isLocked(), false, 'the UI stays usable while the earlier workflow finishes');
  gate.resolve();
  await workflow;
  await applying;
  assert.equal(h.state.PLAYERS[0].id, 'cloud');
  assert.equal(h.isLocked(), false);
});

test('a completed in-flight mutation invalidates the old snapshot before remote apply', async () => {
  const gate = deferred();
  const writes = [];
  const h = harness({ pc: true, write: async data => {
    writes.push(JSON.parse(JSON.stringify(data)));
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const expectedHash = h.hashOf({
    players: h.state.PLAYERS, clubs: h.state.CLUBS, season: h.state.SEASON
  });
  const target = { mutate: async () => {
    h.state.PLAYERS[0].name = 'Changed by pending workflow';
    await gate.promise;
  }};
  h.trackMutation(target, 'mutate');
  const workflow = target.mutate();
  const applying = h.applyLocal(
    { players: [{ id: 'cloud' }], clubs: [], season: {} },
    expectedHash
  );
  await new Promise(resolve => setImmediate(resolve));
  gate.resolve();
  await workflow;
  await assert.rejects(applying, /đã thay đổi trong lúc chờ thao tác hiện tại/);
  assert.equal(h.state.PLAYERS[0].name, 'Changed by pending workflow');
  assert.equal(writes.length, 0, 'remote payload must not be written after the old snapshot changes');
  assert.equal(h.isLocked(), false);
});

test('remote apply locks UI events and rejects new tracked mutation workflows until commit finishes', async () => {
  const ipc = deferred();
  const h = harness({ pc: true, write: async data => {
    await ipc.promise;
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const pending = h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.isLocked(), true);
  assert.equal(h.doc.body.children[0].inert, true, 'the existing app root is inert during commit');

  const click = h.doc.dispatch('click');
  const input = h.doc.dispatch('input');
  assert.equal(click.defaultPrevented, true);
  assert.equal(click.immediateStopped, true);
  assert.equal(input.defaultPrevented, true);

  let invoked = false;
  const target = { mutate: async () => { invoked = true; } };
  h.trackMutation(target, 'mutate');
  assert.equal(await target.mutate(), false);
  assert.equal(invoked, false, 'a programmatic tracked mutation is rejected while locked');

  ipc.resolve();
  await pending;
  assert.equal(h.isLocked(), false);
  assert.equal(h.doc.body.children[0].inert, false, 'the app root is restored after commit');
  assert.equal(h.doc.dispatch('click').defaultPrevented, false, 'event handlers are restored after commit');
});


test('sync startup tracks asynchronous and synchronous app mutation entry points', () => {
  const h = harness();
  const asyncNames = [
    'resetDefaultData', 'savePlayer', 'deletePlayer', 'deleteClub', 'saveClub', 'saveStandings',
    'applyChangeSeason', 'confirmDeleteAndChangeSeason', 'openSandbox',
    'advancePhase', 'resetStandingsZero', 'confirmCloseSeason', 'startManagerCareer', 'resignManagerCareer',
    'closeSandbox', 'simulateBracketMatch', 'saveBracketTeam', 'clearBracketTeam', 'pickBracketWinner', 'setTactic',
    'updateSeasonField', 'addMatchRating', 'removeMatchRating', 'setMainPos', 'dropPlayer', 'swapPlayers', 'setTraitRole',
    'uvPickBallon', 'mkConfirmProposal', 'mkRejectProposal', 'mkManual', 'mkGenerateProposals',
    'setLeg', 'fmReveal', 'fmRejudge', 'fmYouth'
  ];
  const syncNames = [
    'refreshClub', 'autoRankCurrentLeague'
  ];
  for (const name of asyncNames.concat(syncNames)) {
    assert.equal(h.window[name].__footmotSyncTracked, true, name + ' should be tracked');
  }
  assert.equal(h.historyView.onclick.__footmotSyncTracked, true, 'private history editor handler should be tracked');
});

test('synchronous mutation wrappers preserve return values and reject calls during the lock', async () => {
  const gate = deferred();
  const h = harness({ pc: true, write: async data => {
    await gate.promise;
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  assert.equal(h.window.autoRankCurrentLeague(), 'sync-return', 'sync wrappers preserve normal return values');
  const pending = h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.isLocked(), true);
  assert.equal(h.window.autoRankCurrentLeague(), false, 'sync mutation is rejected while the gate is active');
  gate.resolve();
  await pending;
  assert.equal(h.window.autoRankCurrentLeague(), 'sync-return', 'sync wrapper resumes after the gate releases');
});


test('an in-flight mutation can finish its queued local save without deadlocking remote apply', async () => {
  const localSaveGate = deferred();
  const h = harness({ pc: true, write: async data => {
    h.state.stored = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }});
  const target = {
    mutate: async () => {
      await h.queueLocalWrite(async () => {
        await localSaveGate.promise;
        h.state.stored = {
          players: [{ id: 'local-save-completed' }],
          clubs: [{ id: 'club-local' }],
          season: { round: 2 }
        };
      });
    }
  };
  h.trackMutation(target, 'mutate');
  const mutation = target.mutate();
  const applying = h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} });

  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.activeMutationCount(), 1);
  assert.equal(h.isLocked(), false, 'remote apply must wait outside the write queue');

  localSaveGate.resolve();
  await mutation;
  await applying;

  assert.equal(h.state.PLAYERS[0].id, 'cloud');
  assert.equal(h.isLocked(), false);
});


test('an editor already open prevents remote apply before any durable write', async () => {
  const writes = [];
  const h = harness({
    pc: true,
    editor: () => true,
    write: async data => {
      writes.push(JSON.parse(JSON.stringify(data)));
      h.state.stored = JSON.parse(JSON.stringify(data));
      return { ok: true };
    }
  });
  await assert.rejects(
    h.applyLocal({ players: [{ id: 'cloud' }], clubs: [], season: {} }),
    /Đang mở trình chỉnh sửa/
  );
  assert.equal(writes.length, 0, 'no cloud snapshot may be written while an editor is already open');
  assert.equal(h.state.PLAYERS[0].id, 'local');
  assert.equal(h.isLocked(), false, 'the refused apply must not leave the UI locked');
  assert.equal(h.doc.body.children[0].inert, false);
});


test('production sync instrumentation matches the actual async and sync app function types', () => {
  const appSource = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  const asyncStart = source.indexOf('// Global async entry points');
  const asyncEnd = source.indexOf('// Current synchronous user mutation entry points', asyncStart);
  const syncEnd = source.indexOf('// This private async delegated handler', asyncEnd);
  assert.ok(asyncStart >= 0 && asyncEnd > asyncStart && syncEnd > asyncEnd,
    'production instrumentation sections must exist');
  const asyncInstrumentation = source.slice(asyncStart, asyncEnd);
  const syncInstrumentation = source.slice(asyncEnd, syncEnd);

  const asyncNames = [
    'resetDefaultData', 'savePlayer', 'deletePlayer', 'deleteClub', 'saveClub', 'saveStandings',
    'advancePhase', 'resetStandingsZero', 'confirmCloseSeason', 'startManagerCareer', 'resignManagerCareer', 'closeSandbox', 'openSandbox',
    'simulateBracketMatch', 'uvPickBallon', 'mkConfirmProposal', 'mkRejectProposal', 'mkManual',
    'applyChangeSeason', 'confirmDeleteAndChangeSeason', 'mkGenerateProposals', 'saveBracketTeam',
    'clearBracketTeam', 'pickBracketWinner', 'setTactic', 'updateSeasonField', 'addMatchRating',
    'removeMatchRating', 'setLeg', 'setMainPos', 'dropPlayer', 'swapPlayers', 'setTraitRole',
    'autoRankAndSave', 'fmReveal', 'fmRejudge', 'fmYouth'
  ];
  const appLines = appSource.split(String.fromCharCode(10));
  for (const name of asyncNames) {
    const declaredAsync = name.startsWith('fm')
      ? appLines.some(line => line.trim().startsWith('window.' + name + '=async function'))
      : appLines.some(line => line.trim().startsWith('async function ' + name + '(')
          || line.trim().startsWith('async function ' + name + ' ('));
    assert.equal(declaredAsync, true, name + ' must be declared async in the app');
    assert.ok(asyncInstrumentation.includes("'" + name + "'"),
      name + ' must use the async mutation tracker');
  }

  for (const name of ['refreshClub', 'autoRankCurrentLeague']) {
    const declaredSync = appLines.some(line => line.trim().startsWith('function ' + name + '(')
      || line.trim().startsWith('function ' + name + ' ('));
    const declaredAsync = appLines.some(line => line.trim().startsWith('async function ' + name + '(')
      || line.trim().startsWith('async function ' + name + ' ('));
    assert.equal(declaredSync, true, name + ' must remain synchronous in the app');
    assert.equal(declaredAsync, false, name + ' must not be classified as async');
    assert.ok(syncInstrumentation.includes("'" + name + "'"),
      name + ' must use the synchronous mutation tracker');
  }
});


test('sync decision dialogs are exclusive and a second prompt safely cancels', async () => {
  const askSource = extractFunction(
    source,
    '  function ask(text, choices) {',
    '  // ---- bản sao trên thiết bị (IndexedDB) ----'
  );
  function makeNode() {
    return {
      children: [], style: {}, parentNode: null, textContent: '',
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      remove() {
        if (!this.parentNode) return;
        const siblings = this.parentNode.children;
        const index = siblings.indexOf(this);
        if (index >= 0) siblings.splice(index, 1);
        this.parentNode = null;
      }
    };
  }
  const body = makeNode();
  const listeners = new Map();
  const document = { body, createElement: () => makeNode() };
  const add = (type, handler) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(handler);
  };
  const remove = (type, handler) => {
    listeners.set(type, (listeners.get(type) || []).filter(item => item !== handler));
  };
  const createHarness = new Function('document', 'addEventListener', 'removeEventListener', `
    let asking = false;
    ${askSource}
    return { ask, get asking() { return asking; } };
  `);
  const h = createHarness(document, add, remove);

  const first = h.ask('first prompt', [['Continue', 'continue']]);
  assert.equal(h.asking, true);
  assert.equal(body.children.length, 1, 'the first prompt should be visible');

  assert.equal(await h.ask('second prompt', [['Continue', 'second']]), null,
    'a second concurrent prompt must cancel without opening another dialog');
  assert.equal(body.children.length, 1, 'only one dialog may exist at a time');
  assert.equal(body.children[0].children[0].textContent, 'first prompt');

  body.children[0].children[0].children[0].onclick();
  assert.equal(await first, 'continue');
  assert.equal(h.asking, false, 'closing the first prompt releases the dialog lock');
  assert.equal(body.children.length, 0, 'the resolved prompt is removed');
  assert.equal((listeners.get('keydown') || []).length, 0, 'the keyboard listener is cleaned up');
});


function createRestoreHarness(options = {}) {
  const restoreSource = extractFunction(
    source,
    '  async function restore({ x, where }) {',
    '  let wait = 0;'
  );
  const factory = new Function('options', `
    let busy = false;
    const user = { id: 'test-user' };
    const clone = value => JSON.parse(JSON.stringify(value));
    const backupPayload = clone(options.backupPayload || options.cloudPayload || {
      players: [{ id: 'backup' }],
      clubs: [{ id: 'backup-club' }],
      season: { round: 1 }
    });
    const selection = options.selection || {
      id: 'backup-id',
      created_at: '2026-12-30T10:00:00.000Z',
      device: 'test-device',
      reason: 'before-restore',
      players: backupPayload.players.length
    };
    const localRow = options.localRow || { ...selection, uid: user.id, payload: clone(backupPayload) };
    const state = {
      live: clone(options.current || {
        players: [{ id: 'local', name: 'Local' }],
        clubs: [{ id: 'local-club' }],
        season: { round: 2 }
      }),
      deviceBackups: [],
      cloudBackups: [],
      applied: [],
      alerts: [],
      reloads: 0,
      localReads: [],
      cloudColumns: []
    };
    const ask = async () => options.confirm !== false;
    const snap = () => clone(state.live);
    const hashOf = value => JSON.stringify(value);
    const valid = value => Array.isArray(value?.players) && value.players.length > 0 &&
      Array.isArray(value?.clubs) && value.season && typeof value.season === 'object' && !Array.isArray(value.season);
    const validOwnedBackupEntry = value => Boolean(value && value.uid === user.id &&
      typeof value.id === 'string' && value.id.length > 0 &&
      typeof value.created_at === 'string' && Number.isFinite(Date.parse(value.created_at)) &&
      typeof value.device === 'string' && typeof value.reason === 'string' &&
      Number.isInteger(value.players) && value.players >= 0);
    const tx = async (mode, operation) => operation({
      get(id) { state.localReads.push(id); return clone(localRow); }
    });
    const saveOnDevice = async (data, reason) => state.deviceBackups.push({ data: clone(data), reason });
    const saveOnCloud = async (data, reason) => {
      state.cloudBackups.push({ data: clone(data), reason });
      if (options.cloudGate) await options.cloudGate;
    };
    const hasActiveEditor = () => Boolean(options.editorOpen);
    const applyLocal = async (data, expectedHash) => state.applied.push({ data: clone(data), expectedHash });
    const location = { reload: () => { state.reloads += 1; } };
    const alert = message => state.alerts.push(message);
    const cloudFilters = [], cloudTables = [];
    const db = {
      from(table) {
        cloudTables.push(table);
        const query = {
          select(columns) { state.cloudColumns.push(columns); return query; },
          eq(column, value) { cloudFilters.push([column, value]); return query; },
          async single() {
            return {
              data: options.cloudRow || { ...selection, owner_id: user.id, payload: clone(options.cloudPayload || backupPayload) },
              error: null
            };
          }
        };
        return query;
      }
    };
    ${restoreSource}
    return {
      restore, state, snap, hashOf, cloudFilters, cloudTables, selection,
      get busy() { return busy; }
    };
  `);
  return factory(options);
}

test('restore aborts when local data changes while the pre-restore cloud backup is pending', async () => {
  const gate = deferred();
  const h = createRestoreHarness({ cloudGate: gate.promise });
  const backup = {
    players: [{ id: 'backup' }],
    clubs: [{ id: 'backup-club' }],
    season: { round: 1 }
  };
  const pending = h.restore({ x: { ...h.selection, payload: backup }, where: '💾' });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(h.busy, true);
  assert.equal(h.state.deviceBackups.length, 1);
  assert.equal(h.state.cloudBackups.length, 1);
  h.state.live.players[0].name = 'Edited during restore preparation';
  gate.resolve();
  await pending;

  assert.equal(h.state.live.players[0].name, 'Edited during restore preparation',
    'the in-memory edit must remain untouched');
  assert.equal(h.state.applied.length, 0, 'the backup must not be applied after the local snapshot changes');
  assert.equal(h.state.reloads, 0, 'the app must not reload after aborting restore');
  assert.equal(h.busy, false, 'restore must release the busy flag after abort');
  assert.match(h.state.alerts[0], /Bạn vừa chỉnh sửa dữ liệu trong lúc chuẩn bị khôi phục/);
});

test('restore applies only after both pre-restore backups complete and passes the captured local hash', async () => {
  const backup = {
    players: [{ id: 'backup' }],
    clubs: [{ id: 'backup-club' }],
    season: { round: 1 }
  };
  const h = createRestoreHarness({ backupPayload: backup });
  const originalHash = h.hashOf(h.snap());
  await h.restore({ x: { ...h.selection, payload: backup }, where: '💾' });

  assert.equal(h.state.deviceBackups.length, 1);
  assert.equal(h.state.cloudBackups.length, 1);
  assert.equal(h.state.applied.length, 1);
  assert.deepEqual(h.state.applied[0].data, backup);
  assert.equal(h.state.applied[0].expectedHash, originalHash,
    'applyLocal must revalidate against the snapshot captured before backup writes');
  assert.equal(h.state.reloads, 1, 'the app reloads only after a successful restore');
  assert.equal(h.busy, false);
  assert.deepEqual(h.state.alerts, []);
});


test('cloud restore lookup is explicitly scoped to the signed-in owner', async () => {
  const payload = {
    players: [{ id: 'cloud-backup' }],
    clubs: [{ id: 'cloud-club' }],
    season: { round: 4 }
  };
  const h = createRestoreHarness({ cloudPayload: payload });
  const selected = { ...h.selection };
  await h.restore({ x: selected, where: '☁️' });

  assert.deepEqual(h.cloudTables, ['footmot_backups']);
  assert.deepEqual(h.state.cloudColumns, ['id,owner_id,created_at,device,reason,players,payload']);
  assert.deepEqual(h.cloudFilters, [
    ['id', selected.id],
    ['owner_id', 'test-user']
  ], 'cloud backup payload must be fetched using both its ID and authenticated owner');
  assert.equal(h.state.applied.length, 1);
  assert.deepEqual(h.state.applied[0].data, payload);
});


test('blocked IndexedDB backup opens fail safely and close a late connection', async () => {
  const start = source.indexOf("  const idb = new Promise((ok, fail) => {");
  const end = source.indexOf("  const tx = async", start);
  assert.ok(start >= 0 && end > start, 'production IndexedDB open block must exist');
  const openSource = source.slice(start, end).trim();
  let request;
  const context = {
    indexedDB: {
      open(name, version) {
        assert.equal(name, 'footmot_backups');
        assert.equal(version, 1);
        request = {};
        return request;
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(openSource + '\nglobalThis.__idbForTest = idb;', context);

  const pending = context.__idbForTest;
  request.onblocked();
  await assert.rejects(pending, /đang bị khóa bởi cửa sổ FOOTMOT khác/);

  let closed = false;
  request.result = { close() { closed = true; } };
  request.onsuccess();
  assert.equal(closed, true, 'a connection that succeeds after rejection must be closed');
});


test('IndexedDB backup connection closes when another tab requests a version change', async () => {
  const start = source.indexOf("  const idb = new Promise((ok, fail) => {");
  const end = source.indexOf("  const tx = async", start);
  assert.ok(start >= 0 && end > start, 'production IndexedDB open block must exist');
  const openSource = source.slice(start, end).trim();
  let request;
  let closed = false;
  const connection = { onversionchange: null, close() { closed = true; } };
  const context = {
    indexedDB: {
      open() {
        request = {};
        return request;
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(openSource + '\nglobalThis.__idbForTest = idb;', context);

  request.result = connection;
  request.onsuccess();
  assert.equal(await context.__idbForTest, connection);
  assert.equal(typeof connection.onversionchange, 'function');
  connection.onversionchange();
  assert.equal(closed, true, 'the old connection must release the database for upgrades');
});


test('device backup readback verifies owner, reason, identity, and payload integrity', async () => {
  const start = source.indexOf('  async function saveOnDevice(data, reason, id) {');
  const end = source.indexOf('  async function saveOnCloud(data, reason)', start);
  assert.ok(start >= 0 && end > start, 'production device backup function must exist');
  const fnSource = source.slice(start, end).trim();
  const stored = new Map();
  let corruptReadback = false;
  const user = { id: 'owner-1' };
  const hashOf = value => JSON.stringify(value);
  const tx = async (mode, operation) => {
    const store = {
      put(row) { stored.set(row.id, structuredClone(row)); return { result: row.id }; },
      get(id) {
        const row = stored.get(id);
        return { result: corruptReadback ? { ...row, payload: { ...row.payload, players: [] } } : row };
      }
    };
    const result = operation(store).result;
    if (mode === 'readonly') return result;
    return result;
  };
  const saveOnDevice = new Function('user', 'DEV', 'tx', 'hashOf', fnSource + '; return saveOnDevice;')(user, 'test-device', tx, hashOf);
  const data = { players: [{ id: 'p1' }], clubs: [], season: { round: 1 } };
  await assert.doesNotReject(saveOnDevice(data, 'before-sync', 'backup-1'));
  assert.equal(stored.get('backup-1').uid, 'owner-1');

  corruptReadback = true;
  await assert.rejects(
    saveOnDevice(data, 'before-sync', 'backup-1'),
    /không khớp dữ liệu cần lưu/
  );
});

test('device backup readback rejects a record belonging to a different owner or reason', async () => {
  const start = source.indexOf('  async function saveOnDevice(data, reason, id) {');
  const end = source.indexOf('  async function saveOnCloud(data, reason)', start);
  assert.ok(start >= 0 && end > start, 'production device backup function must exist');
  const fnSource = source.slice(start, end).trim();
  const stored = new Map();
  let corruptField = 'uid';
  const user = { id: 'owner-1' };
  const hashOf = value => JSON.stringify(value);
  const tx = async (_mode, operation) => {
    const store = {
      put(row) {
        const copy = structuredClone(row);
        if (corruptField === 'uid') copy.uid = 'other-owner';
        if (corruptField === 'reason') copy.reason = 'unexpected-reason';
        if (corruptField === 'device') copy.device = 'unexpected-device';
        if (corruptField === 'players') copy.players += 1;
        stored.set(row.id, copy);
        return { result: row.id };
      },
      get(id) { return { result: stored.get(id) }; }
    };
    return operation(store).result;
  };
  const saveOnDevice = new Function('user', 'DEV', 'tx', 'hashOf', fnSource + '; return saveOnDevice;')(user, 'test-device', tx, hashOf);
  const data = { players: [{ id: 'p1' }], clubs: [], season: {} };
  await assert.rejects(
    saveOnDevice(data, 'before-sync', 'backup-owner-mismatch'),
    /không khớp dữ liệu cần lưu/
  );
  for (const field of ['reason', 'device', 'players']) {
    corruptField = field;
    await assert.rejects(
      saveOnDevice(data, 'before-sync', 'backup-' + field + '-mismatch'),
      /không khớp dữ liệu cần lưu/
    );
  }
});


test('backup history hides malformed metadata before rendering labels', () => {
  const declaration = source.match(/const validBackupEntry = x => [\s\S]*?x\.players >= 0;/)?.[0];
  assert.ok(declaration, 'production backup metadata validator must exist');
  const validBackupEntry = vm.runInNewContext(declaration + '; validBackupEntry');
  const good = { id: 'backup-1', created_at: '2026-12-30T12:00:00.000Z', device: 'dien-thoai', reason: 'tu-dong', players: 24 };
  assert.equal(validBackupEntry(good), true);
  for (const bad of [
    null,
    { ...good, id: '' },
    { ...good, created_at: 'not-a-date' },
    { ...good, device: null },
    { ...good, reason: 4 },
    { ...good, players: '24' },
    { ...good, players: -1 }
  ]) assert.equal(validBackupEntry(bad), false);

  const ownedStart = source.indexOf('  const validOwnedBackupEntry = x => ');
  const ownedEnd = ownedStart >= 0 ? source.indexOf(';', ownedStart) + 1 : -1;
  const ownedDeclaration = ownedEnd > ownedStart ? source.slice(ownedStart, ownedEnd) : '';
  assert.ok(ownedDeclaration, 'production owner-scoped local backup predicate must exist');
  const validOwnedBackupEntry = vm.runInNewContext(
    declaration + ';' + ownedDeclaration + '; validOwnedBackupEntry',
    { user: { id: 'owner-1' } }
  );
  assert.equal(validOwnedBackupEntry({ ...good, uid: 'owner-1' }), true);
  for (const malformed of [
    null,
    undefined,
    { ...good, uid: 'another-owner' },
    { ...good, uid: null }
  ]) assert.equal(validOwnedBackupEntry(malformed), false);
});

test('IndexedDB backup transactions reject on abort and error instead of reporting success', async () => {
  const start = source.indexOf('  const tx = async (mode, fn) =>');
  const end = source.indexOf('  async function saveOnDevice', start);
  assert.ok(start >= 0 && end > start, 'production IndexedDB transaction helper must exist');
  const txSource = source.slice(start, end).trim();

  for (const eventName of ['onabort', 'onerror']) {
    let transaction;
    const context = {
      idb: Promise.resolve({
        transaction(storeName, mode) {
          assert.equal(storeName, 'b');
          assert.equal(mode, 'readwrite');
          transaction = {
            error: new Error('synthetic IndexedDB failure'),
            objectStore(name) {
              assert.equal(name, 'b');
              return { put() { return { result: 'backup-id' }; } };
            }
          };
          return transaction;
        }
      })
    };
    vm.createContext(context);
    vm.runInContext(txSource + '\nglobalThis.__txForTest = tx;', context);

    const pending = context.__txForTest('readwrite', store => store.put({ id: 'backup-id' }));
    // Let the vm context's async continuation resume after awaiting its IDB promise.
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(transaction, 'IndexedDB transaction must be created');
    assert.equal(typeof transaction[eventName], 'function', eventName + ' handler must be installed');
    transaction[eventName]();
    await assert.rejects(pending, /synthetic IndexedDB failure/);
  }
});


const pullSource = extractFunction(
  source,
  '  async function pull(remote) {',
  '  async function push(remote, reason) {'
);

function createPullHarness(options = {}) {
  const state = {
    live: {
      players: [{ id: 'local' }],
      clubs: [{ id: 'local-club' }],
      season: { round: 2 }
    },
    events: [],
    applied: [],
    metadata: [],
    reloads: 0,
    again: false
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const snap = () => clone(state.live);
  const hashOf = value => JSON.stringify(value);
  const mineHash = hashOf(snap());
  const meta = () => options.meta ?? null;
  const saveOnDevice = async (data, reason) => {
    state.events.push('device-backup');
    if (options.deviceBackup) await options.deviceBackup(state, data, reason);
  };
  const saveOnCloud = async (data, reason) => {
    state.events.push('cloud-backup');
    if (options.cloudBackup) await options.cloudBackup(state, data, reason);
  };
  const hasActiveEditor = () => Boolean(options.editorOpen);
  const applyLocal = async (data, expectedHash) => {
    state.events.push('apply');
    state.applied.push({ data: clone(data), expectedHash });
    state.live = clone(data);
  };
  const setMeta = (revision, hash) => state.metadata.push({ revision, hash });
  const hash = () => hashOf(snap());
  const location = { reload: () => { state.reloads += 1; } };
  const status = value => state.events.push('status:' + value);
  const factory = new Function(
    'snap', 'hashOf', 'meta', 'saveOnDevice', 'saveOnCloud',
    'hasActiveEditor', 'applyLocal', 'setMeta', 'hash', 'location',
    'status', `let again = false; ${pullSource}; return { pull, get again() { return again; } };`
  );
  const instance = factory(
    snap, hashOf, meta, saveOnDevice, saveOnCloud,
    hasActiveEditor, applyLocal, setMeta, hash, location, status
  );
  return { pull: instance.pull, get again() { return instance.again; }, state, mineHash };
}

test('pull backs up local data before applying cloud and advances metadata only after apply', async () => {
  const h = createPullHarness();
  const remote = {
    updated_at: 'revision-2',
    payload: {
      players: [{ id: 'cloud' }],
      clubs: [{ id: 'cloud-club' }],
      season: { round: 9 }
    }
  };

  await h.pull(remote);

  assert.deepEqual(h.state.events.slice(0, 3), ['device-backup', 'cloud-backup', 'apply']);
  assert.equal(h.state.applied.length, 1);
  assert.equal(h.state.applied[0].expectedHash, h.mineHash);
  assert.deepEqual(h.state.metadata, [{
    revision: 'revision-2',
    hash: JSON.stringify(h.state.live)
  }]);
  assert.equal(h.state.reloads, 1);
});

test('pull refuses to apply cloud when either pre-pull backup fails', async () => {
  for (const failedBackup of ['device', 'cloud']) {
    const h = createPullHarness({
      deviceBackup: async () => {
        if (failedBackup === 'device') throw new Error('device backup failed');
      },
      cloudBackup: async () => {
        if (failedBackup === 'cloud') throw new Error('cloud backup failed');
      }
    });
    const remote = {
      updated_at: 'revision-2',
      payload: {
        players: [{ id: 'cloud' }],
        clubs: [],
        season: { round: 9 }
      }
    };

    await assert.rejects(h.pull(remote), /backup failed/);
    assert.equal(h.state.applied.length, 0, failedBackup + ' backup failure must block cloud apply');
    assert.equal(h.state.metadata.length, 0, 'failed backup must not advance sync metadata');
    assert.equal(h.state.reloads, 0, 'failed backup must not reload the app');
  }
});

test('pull aborts if local data changes while backups are being written', async () => {
  const h = createPullHarness({
    cloudBackup: async state => {
      state.live.players[0].name = 'new local edit';
    }
  });
  const remote = {
    updated_at: 'revision-2',
    payload: {
      players: [{ id: 'cloud' }],
      clubs: [],
      season: { round: 9 }
    }
  };

  await h.pull(remote);

  assert.equal(h.state.live.players[0].name, 'new local edit');
  assert.equal(h.state.applied.length, 0);
  assert.equal(h.state.metadata.length, 0);
  assert.equal(h.state.reloads, 0);
  assert.equal(h.again, true, 'the next sync must re-evaluate the new local revision');
});
