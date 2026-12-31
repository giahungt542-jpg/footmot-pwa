'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
const start = source.indexOf('  async function restore({ x, where }) {');
const end = source.indexOf('\n\n  let wait = 0;', start);
assert.ok(start >= 0 && end > start, 'production restore function boundaries must exist');
const restoreSource = source.slice(start, end).trim();

const clone = value => JSON.parse(JSON.stringify(value));
const canonical = value => Array.isArray(value)
  ? '[' + value.map(entry => canonical(entry) ?? 'null').join() + ']'
  : value && typeof value === 'object'
    ? '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join() + '}'
    : JSON.stringify(value);
const hashOf = value => {
  const text = canonical(clone(value));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return text.length + ':' + (hash >>> 0);
};

const backupData = {
  players: [{ id: 'p1', name: 'Player One' }, { id: 'p2', name: 'Player Two' }],
  clubs: [{ id: 'club-1', name: 'Test FC' }],
  season: { seasonId: '2035/36', round: 5 }
};
const currentData = {
  players: [{ id: 'local-1', name: 'Local Player' }],
  clubs: [{ id: 'local-club', name: 'Local FC' }],
  season: { seasonId: '2034/35', round: 2 }
};
const selected = {
  id: 'backup-1',
  created_at: '2026-12-30T10:00:00.000Z',
  device: 'dien-thoai',
  reason: 'truoc-khoi-phuc',
  players: backupData.players.length
};
const cloudRow = {
  ...selected,
  owner_id: 'owner-1',
  payload: clone(backupData)
};
const localRow = {
  ...selected,
  uid: 'owner-1',
  payload: clone(backupData)
};
const localSelection = { ...selected, payload: clone(backupData) };

function harness(options = {}) {
  const calls = {
    selects: [],
    filters: [],
    txReads: [],
    deviceBackups: [],
    cloudBackups: [],
    applies: [],
    alerts: [],
    reloads: 0
  };
  const row = options.cloudRow === undefined ? clone(cloudRow) : options.cloudRow;
  const db = {
    from(table) {
      assert.equal(table, 'footmot_backups');
      return {
        select(columns) {
          calls.selects.push(columns);
          const query = {
            eq(column, value) {
              calls.filters.push([column, value]);
              return query;
            },
            async single() {
              return { data: row, error: options.cloudError || null };
            }
          };
          return query;
        }
      };
    }
  };
  const deps = {
    ask: async () => options.confirm === false ? null : 1,
    alert: message => calls.alerts.push(message),
    db,
    user: { id: 'owner-1' },
    tx: async (mode, storeFn) => {
      assert.equal(mode, 'readonly');
      const store = {
        get(id) {
          calls.txReads.push(id);
          return options.localRow === undefined ? clone(localRow) : options.localRow;
        }
      };
      return storeFn(store);
    },
    valid: value => Boolean(
      value && Array.isArray(value.players) && value.players.length > 0 &&
      Array.isArray(value.clubs) &&
      value.season && typeof value.season === 'object' && !Array.isArray(value.season)
    ),
    validOwnedBackupEntry: value => Boolean(
      value && value.uid === 'owner-1' &&
      typeof value.id === 'string' && value.id.length > 0 &&
      typeof value.created_at === 'string' && Number.isFinite(Date.parse(value.created_at)) &&
      typeof value.device === 'string' && typeof value.reason === 'string' &&
      Number.isInteger(value.players) && value.players >= 0
    ),
    hashOf,
    snap: () => clone(currentData),
    saveOnDevice: async (data, reason) => calls.deviceBackups.push({ data: clone(data), reason }),
    saveOnCloud: async (data, reason) => calls.cloudBackups.push({ data: clone(data), reason }),
    hasActiveEditor: () => false,
    applyLocal: async (data, expectedHash) => calls.applies.push({ data: clone(data), expectedHash }),
    location: { reload: () => { calls.reloads++; } }
  };
  const factorySource = [
    'let busy = false;',
    'const { ask, alert, db, user, tx, valid, validOwnedBackupEntry, hashOf, snap, saveOnDevice, saveOnCloud, hasActiveEditor, applyLocal, location } = deps;',
    restoreSource,
    'return { restore, setBusy(value) { busy = value; }, getBusy() { return busy; } };'
  ].join('\n');
  const factory = new Function('deps', factorySource);
  return { ...factory(deps), calls };
}

test('cloud restore re-reads the selected row by ID and owner, then verifies every displayed metadata field', async () => {
  const h = harness();
  await h.restore({ x: selected, where: '☁️' });

  assert.deepEqual(h.calls.selects, ['id,owner_id,created_at,device,reason,players,payload']);
  assert.deepEqual(h.calls.filters, [['id', 'backup-1'], ['owner_id', 'owner-1']]);
  assert.equal(h.calls.deviceBackups.length, 1);
  assert.equal(h.calls.cloudBackups.length, 1);
  assert.deepEqual(h.calls.applies[0].data, backupData);
  assert.equal(h.calls.applies[0].expectedHash, hashOf(currentData));
  assert.equal(h.calls.reloads, 1);
  assert.equal(h.getBusy(), false);
});

test('cloud restore fails closed when the selected row metadata changes or belongs to another owner', async () => {
  const mismatches = [
    ['id', 'different-id'],
    ['owner_id', 'other-owner'],
    ['created_at', '2026-12-30T10:01:00.000Z'],
    ['device', 'may-tinh'],
    ['reason', 'other-reason'],
    ['players', 99]
  ];

  for (const [field, value] of mismatches) {
    const row = { ...clone(cloudRow), [field]: value };
    const h = harness({ cloudRow: row });
    await h.restore({ x: selected, where: '☁️' });
    assert.equal(h.calls.deviceBackups.length, 0, field + ' mismatch must stop before making a new backup');
    assert.equal(h.calls.cloudBackups.length, 0);
    assert.equal(h.calls.applies.length, 0);
    assert.equal(h.calls.reloads, 0);
    assert.equal(h.calls.alerts.length, 1);
    assert.equal(h.getBusy(), false);
  }
});

test('cloud restore rejects read errors, missing rows, and payload/count mismatches', async () => {
  for (const options of [
    { cloudError: new Error('read denied') },
    { cloudRow: null },
    { cloudRow: { ...clone(cloudRow), payload: { ...clone(backupData), players: [{ id: 'only-one' }] } } }
  ]) {
    const h = harness(options);
    await h.restore({ x: selected, where: '☁️' });
    assert.equal(h.calls.deviceBackups.length, 0);
    assert.equal(h.calls.applies.length, 0);
    assert.equal(h.calls.reloads, 0);
    assert.equal(h.calls.alerts.length, 1);
  }
});

test('local restore re-reads the selected IndexedDB row and verifies metadata and payload hash', async () => {
  const h = harness();
  await h.restore({ x: localSelection, where: '💾' });

  assert.deepEqual(h.calls.txReads, ['backup-1']);
  assert.equal(h.calls.selects.length, 0);
  assert.equal(h.calls.deviceBackups.length, 1);
  assert.equal(h.calls.cloudBackups.length, 1);
  assert.deepEqual(h.calls.applies[0].data, backupData);
  assert.equal(h.calls.reloads, 1);
  assert.equal(h.getBusy(), false);
});

test('local restore fails closed when the selected IndexedDB row was replaced or corrupted', async () => {
  const changedRows = [
    { ...clone(localRow), uid: 'other-owner' },
    { ...clone(localRow), created_at: '2026-12-30T10:01:00.000Z' },
    { ...clone(localRow), players: 99 },
    { ...clone(localRow), payload: { ...clone(backupData), season: [] } },
    null
  ];

  for (const localRow of changedRows) {
    const h = harness({ localRow });
    await h.restore({ x: localSelection, where: '💾' });
    assert.equal(h.calls.deviceBackups.length, 0);
    assert.equal(h.calls.cloudBackups.length, 0);
    assert.equal(h.calls.applies.length, 0);
    assert.equal(h.calls.reloads, 0);
    assert.equal(h.calls.alerts.length, 1);
    assert.equal(h.getBusy(), false);
  }
});

test('local restore aborts if the selected payload changed after the history list was rendered', async () => {
  const tamperedSelection = { ...localSelection, payload: { ...clone(backupData), season: { round: 999 } } };
  const h = harness();
  await h.restore({ x: tamperedSelection, where: '💾' });

  assert.equal(h.calls.txReads.length, 1);
  assert.equal(h.calls.deviceBackups.length, 0);
  assert.equal(h.calls.applies.length, 0);
  assert.equal(h.calls.reloads, 0);
  assert.equal(h.calls.alerts.length, 1);
});

test('restore cancellation and unknown source never write or reload', async () => {
  const cancelled = harness({ confirm: false });
  await cancelled.restore({ x: selected, where: '☁️' });
  assert.equal(cancelled.calls.selects.length, 0);
  assert.equal(cancelled.calls.deviceBackups.length, 0);
  assert.equal(cancelled.calls.reloads, 0);

  const unknown = harness();
  await unknown.restore({ x: selected, where: 'other' });
  assert.equal(unknown.calls.deviceBackups.length, 0);
  assert.equal(unknown.calls.applies.length, 0);
  assert.equal(unknown.calls.reloads, 0);
  assert.equal(unknown.calls.alerts.length, 1);
});
