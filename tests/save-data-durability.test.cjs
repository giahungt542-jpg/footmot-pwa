'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('async function saveData(options = {})');
const end = html.indexOf('\nasync function rollbackMutationSnapshot', start);
assert.ok(start >= 0 && end > start, 'saveData source boundaries must exist');
const saveDataSource = html.slice(start, end);
const validatorStart = html.indexOf('function isFootmotBundleShapeValid(data) {');
const validatorEnd = html.indexOf('\\nasync function loadData()', validatorStart);
assert.ok(validatorStart >= 0 && validatorEnd > validatorStart, 'bundle validator source boundaries must exist');
const validatorSource = html.slice(validatorStart, validatorEnd);

function createSaveData({ desktopSave, localStorageError } = {}) {
  const calls = { desktop: [], local: [] };
  const context = {
    LS_BUNDLE: 'footmot_v5_bundle',
    PLAYERS: [{ id: 'p1' }],
    CLUBS: [{ name: 'North FC' }],
    SEASON: { seasonId: '2035/36' },
    window: { footmot: desktopSave ? {
      saveData: async payload => {
        calls.desktop.push(JSON.parse(JSON.stringify(payload)));
        return desktopSave(payload);
      }
    } : null },
    localStorage: {
      setItem: (key, value) => {
        calls.local.push({ key, value });
        if (localStorageError) throw localStorageError;
      }
    },
    console: { error() {} }
  };
  const fn = vm.runInNewContext(validatorSource + '\\n(' + saveDataSource + ')', context);
  return { saveData: fn, calls, context };
}

test('strict Electron save succeeds when browser cache is full but desktop bundle is committed', async () => {
  const { saveData, calls } = createSaveData({
    localStorageError: new Error('quota exceeded'),
    desktopSave: async () => ({ ok: true })
  });
  await assert.doesNotReject(saveData({ strict: true }));
  assert.equal(calls.desktop.length, 1, 'authoritative desktop save must still run');
  assert.equal(calls.desktop[0].players[0].id, 'p1');
  assert.equal(calls.local.length, 1, 'browser cache remains a best-effort mirror');
});

test('strict Electron save rejects when the authoritative desktop write is not confirmed', async () => {
  const { saveData, calls } = createSaveData({
    desktopSave: async () => ({ ok: false, error: 'disk full' })
  });
  await assert.rejects(saveData({ strict: true }), /Không thể lưu dữ liệu vào thư mục data: disk full/);
  assert.equal(calls.desktop.length, 1);
});

test('strict browser save rejects when localStorage is the only persistence backend and fails', async () => {
  const { saveData, calls } = createSaveData({
    localStorageError: new Error('quota exceeded')
  });
  await assert.rejects(saveData({ strict: true }), /Không thể lưu dữ liệu vào bộ nhớ trình duyệt: quota exceeded/);
  assert.equal(calls.desktop.length, 0);
});

test('strict browser save commits a serialized bundle when localStorage succeeds', async () => {
  const { saveData, calls } = createSaveData();
  await assert.doesNotReject(saveData({ strict: true }));
  assert.equal(calls.local.length, 1);
  assert.equal(calls.local[0].key, 'footmot_v5_bundle');
  const bundle = JSON.parse(calls.local[0].value);
  assert.equal(bundle.season.seasonId, '2035/36');
});


test('saveData rejects malformed and sparse player/club records before either persistence backend', async () => {
  const malformedCases = [
    ['players', [null]],
    ['players', ['not-an-object']],
    ['players', [[]]],
    ['players', new Array(1)],
    ['clubs', [null]],
    ['clubs', ['not-an-object']],
    ['clubs', [[]]],
    ['clubs', new Array(1)]
  ];

  for (const [field, rows] of malformedCases) {
    const desktop = createSaveData({ desktopSave: async () => ({ ok: true }) });
    desktop.context[field === 'players' ? 'PLAYERS' : 'CLUBS'] = rows;
    await assert.rejects(desktop.saveData({ strict: true }), /Không thể lưu bundle/);
    assert.equal(desktop.calls.local.length, 0, 'malformed data must not enter localStorage');
    assert.equal(desktop.calls.desktop.length, 0, 'malformed data must not reach Electron IPC');

    const browser = createSaveData();
    browser.context[field === 'players' ? 'PLAYERS' : 'CLUBS'] = rows;
    await assert.rejects(browser.saveData({ strict: true }), /Không thể lưu bundle/);
    assert.equal(browser.calls.local.length, 0, 'malformed data must not enter browser persistence');
  }
});

test('every application saveData call site explicitly requests strict durability', () => {
  const calls = /(?<![\w.$])saveData\s*\(/g;
  let match;
  let callCount = 0;
  while ((match = calls.exec(html))) {
    const prefix = html.slice(Math.max(0, match.index - 80), match.index);
    if (/\bfunction\s*$/.test(prefix)) continue; // Skip the saveData function declaration.

    const args = html.slice(calls.lastIndex, calls.lastIndex + 120).match(/^\s*\{([^}]*)\}/);
    assert.ok(args, 'application saveData calls must pass an options object');
    assert.match(args[1], /\bstrict\s*:\s*true\b/, 'application writes must use strict persistence');
    callCount++;
  }
  assert.ok(callCount >= 20, 'the guard must cover the app-level persistence call sites');
});


test('application initialization failure is explicitly handled without an unhandled rejection', () => {
  assert.match(html, /window\.__footmotDataReady = false/);
  assert.match(html, /window\.__footmotDataError = null/);
  assert.match(html, /init\(\)\.catch\(error => console\.error\('FOOTMOT initialization failed:', error\)\)/);
  assert.doesNotMatch(html, /\ninit\(\);\n/);
});
