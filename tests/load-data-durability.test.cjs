'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('function isFootmotBundleShapeValid(data) {');
const end = html.indexOf('\nasync function saveData(options = {})', start);
assert.ok(start >= 0 && end > start, 'bundle loader source boundaries must exist');
const loaderSource = html.slice(start, end);

function createLoader({ raw = null, desktopEnabled = false, desktopData = null } = {}) {
  const state = {
    migrations: 0,
    saves: [],
    alerts: [],
    reads: [],
    writes: [],
    initialPlayers: [{ id: 'untouched-player' }]
  };
  const context = {
    LS_BUNDLE: 'footmot_v5_bundle',
    LS_CAREER_BUNDLE: 'footmot_v5_career_bundle',
    PLAYERS: state.initialPlayers,
    CLUBS: [{ name: 'untouched-club' }],
    SEASON: { seasonId: 'untouched-season' },
    DEFAULT_PLAYERS: [{ id: 'default-player' }],
    DEFAULT_CLUBS: [{ name: 'default-club' }],
    DEFAULT_SEASON: { seasonId: 'default-season' },
    window: desktopEnabled ? {
      footmot: { loadData: async () => desktopData },
      FOOTMOTRosterDepth: { version: 1, TARGET_POWER: {}, apply: () => ({ changed: false }) }
    } : {
      footmot: null,
      FOOTMOTRosterDepth: { version: 1, TARGET_POWER: {}, apply: () => ({ changed: false }) }
    },
    localStorage: {
      getItem(key) {
        state.reads.push(key);
        return key === 'footmot_v5_bundle' ? raw : null;
      },
      setItem(key, value) {
        state.writes.push({ key, value });
      },
      removeItem(key) { state.writes.push({ key, remove: true }); }
    },
    migrateData() { state.migrations += 1; },
    saveData: async options => { state.saves.push(options); },
    alert: message => state.alerts.push(message),
    console: { error() {} }
  };
  context.setFootmotDataContext=scope=>{
    if(scope?.kind==='career'){
      context.window.FOOTMOTDataContext={kind:'career',careerId:scope.careerId,
        baselineHash:scope.baselineHash,seasonId:scope.seasonId};
      context.window.FOOTMOTCareerScopeActive=true;
      return {ok:true,kind:'career'};
    }
    context.window.FOOTMOTDataContext={kind:'ordinary'};
    context.window.FOOTMOTCareerScopeActive=false;
    return {ok:true,kind:'ordinary'};
  };
  if(!context.window.FOOTMOTDataContext)context.window.FOOTMOTDataContext={kind:'ordinary'};
  const loadData = vm.runInNewContext(loaderSource + '\nloadData', context);
  return { loadData, context, state };
}

test('malformed browser JSON is preserved and never replaced with default data', async () => {
  const raw = '{broken-json';
  const h = createLoader({ raw });

  await assert.rejects(h.loadData(), /Không thể đọc bundle trình duyệt/);
  assert.equal(h.state.migrations, 0);
  assert.equal(h.state.saves.length, 0, 'loader must not save defaults over the malformed bundle');
  assert.equal(h.state.writes.length, 0);
  assert.equal(h.state.alerts.length, 1);
  assert.equal(h.state.reads[0], 'footmot_v5_bundle');
});

test('malformed browser bundle shapes are rejected before migration or persistence', async () => {
  const base = {
    players: [{ id: 'saved-player' }],
    clubs: [{ name: 'saved-club' }],
    season: { seasonId: 'saved-season' }
  };
  for (const malformed of [
    { ...base, players: new Array(1) },
    { ...base, clubs: new Array(1) },
    { ...base, players: [null] },
    { ...base, players: ['not-an-object'] },
    { ...base, players: [[]] },
    { ...base, clubs: [null] },
    { ...base, clubs: ['not-an-object'] },
    { ...base, clubs: [[]] },
    { ...base, season: 'not-an-object' },
    { ...base, season: [] },
    { ...base, season: 7 },
    null,
    []
  ]) {
    const h = createLoader({ raw: JSON.stringify(malformed) });
    await assert.rejects(h.loadData(), /Bundle trình duyệt không hợp lệ/);
    assert.equal(h.state.migrations, 0);
    assert.equal(h.state.saves.length, 0);
    assert.equal(h.state.writes.length, 0);
  }
});

test('valid browser bundle without a season remains compatible and gets the default season in memory', async () => {
  const h = createLoader({
    raw: JSON.stringify({
      players: [{ id: 'saved-player' }],
      clubs: [{ name: 'saved-club' }],
      season: null
    })
  });

  await h.loadData();
  assert.equal(h.context.PLAYERS[0].id, 'saved-player');
  assert.equal(h.context.CLUBS[0].name, 'saved-club');
  assert.equal(h.context.SEASON.seasonId, 'default-season');
  assert.equal(h.state.migrations, 1);
  assert.equal(h.state.saves.length, 0);
});

test('missing browser bundle initializes defaults and persists them strictly', async () => {
  const h = createLoader({ raw: null });

  await h.loadData();
  assert.equal(h.context.PLAYERS[0].id, 'default-player');
  assert.equal(h.context.CLUBS[0].name, 'default-club');
  assert.equal(h.context.SEASON.seasonId, 'default-season');
  assert.equal(h.state.migrations, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.saves)), [{ strict: true }]);
});

test('malformed Electron bundle stops loading without falling back to browser cache', async () => {
  const h = createLoader({
    raw: JSON.stringify({ players: [{ id: 'stale-browser' }], clubs: [], season: { seasonId: 'stale' } }),
    desktopEnabled: true,
    desktopData: { players: [{ id: 'desktop-player' }], clubs: [], season: 'damaged' }
  });

  await assert.rejects(h.loadData(), /Không thể đọc dữ liệu desktop an toàn/);
  assert.equal(h.state.reads.length, 0, 'desktop data remains authoritative');
  assert.equal(h.state.migrations, 0);
  assert.equal(h.state.saves.length, 0);
  assert.equal(h.state.alerts.length, 1);
});
