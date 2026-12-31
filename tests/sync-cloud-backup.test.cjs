'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
const start = source.indexOf('  async function saveOnCloud(data, reason) {');
const end = source.indexOf('  async function fetchCloud()', start);
assert.ok(start >= 0 && end > start, 'production cloud backup function markers must exist');
const saveSource = source.slice(start, end).trim();

const clone = value => JSON.parse(JSON.stringify(value));
const hashOf = value => {
  const canon = item => Array.isArray(item)
    ? '[' + item.map(entry => canon(entry) ?? 'null').join() + ']'
    : item && typeof item === 'object'
      ? '{' + Object.keys(item).sort().filter(key => item[key] !== undefined)
        .map(key => JSON.stringify(key) + ':' + canon(item[key])).join() + '}'
      : JSON.stringify(item);
  const text = canon(clone(value));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return text.length + ':' + (hash >>> 0);
};

function harness(options = {}) {
  const state = { inserts: [], reads: [], filters: [], readColumns: null };
  const user = { id: 'owner-1' };
  const data = {
    players: [{ id: 'p1', name: 'Player One' }, { id: 0, name: 'Zero ID' }],
    clubs: [{ id: 'club-1' }],
    season: { round: 4 }
  };
  const db = {
    from(table) {
      assert.equal(table, 'footmot_backups');
      return {
        insert(row) {
          state.inserts.push(clone(row));
          return {
            async select(columns) {
              assert.equal(columns, 'id');
              return options.insertResult || { data: [{ id: 'backup-1' }], error: null };
            }
          };
        },
        select(columns) {
          state.readColumns = columns;
          const query = {
            eq(column, value) { state.filters.push([column, value]); return query; },
            async single() {
              state.reads.push(true);
              if (options.readResult) return options.readResult;
              return {
                data: {
                  id: 'backup-1',
                  owner_id: 'owner-1',
                  device: 'dien-thoai',
                  reason: 'truoc-khoi-phuc',
                  players: data.players.length,
                  payload: clone(data)
                },
                error: null
              };
            }
          };
          return query;
        }
      };
    }
  };
  const save = new Function('db', 'user', 'DEV', 'hashOf', saveSource + '; return saveOnCloud;')(
    db, user, 'dien-thoai', hashOf
  );
  return { save, data, state };
}

test('cloud backup is only accepted after owner-scoped payload readback matches exactly', async () => {
  const h = harness();
  await h.save(h.data, 'truoc-khoi-phuc');
  assert.deepEqual(h.state.inserts, [{
    owner_id: 'owner-1',
    device: 'dien-thoai',
    reason: 'truoc-khoi-phuc',
    players: 2,
    payload: h.data
  }]);
  assert.equal(h.state.readColumns, 'id,owner_id,device,reason,players,payload');
  assert.deepEqual(h.state.filters, [['id', 'backup-1'], ['owner_id', 'owner-1']]);
  assert.equal(h.state.reads.length, 1);
});

test('cloud backup stops when insert is not confirmed with an ID', async () => {
  for (const insertResult of [
    { data: null, error: new Error('insert denied') },
    { data: [], error: null },
    { data: [{}], error: null }
  ]) {
    const h = harness({ insertResult });
    await assert.rejects(h.save(h.data, 'truoc-khoi-phuc'), /Không sao lưu được lên cloud/);
    assert.equal(h.state.reads.length, 0, 'readback must not run without a confirmed backup ID');
  }
});

test('cloud backup stops when readback fails or the stored row belongs to another owner', async () => {
  const failedRead = harness({ readResult: { data: null, error: new Error('readback denied') } });
  await assert.rejects(failedRead.save(failedRead.data, 'truoc-khoi-phuc'), /không xác nhận được.*readback denied/);

  const wrongOwner = harness({ readResult: {
    data: {
      id: 'backup-1', owner_id: 'other-owner', device: 'dien-thoai',
      reason: 'truoc-khoi-phuc', players: 2, payload: null
    },
    error: null
  } });
  await assert.rejects(wrongOwner.save(wrongOwner.data, 'truoc-khoi-phuc'), /không xác nhận được/);
});

test('cloud backup stops when metadata or payload differs from the requested snapshot', async () => {
  const h = harness({ readResult: {
    data: {
      id: 'backup-1', owner_id: 'owner-1', device: 'may-tinh',
      reason: 'xung-dot', players: 99,
      payload: { players: [], clubs: [], season: {} }
    },
    error: null
  } });
  await assert.rejects(h.save(h.data, 'truoc-khoi-phuc'), /không xác nhận được/);
});
