'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');
const http = require('node:http');

const mainSource = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const preloadSource = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeMainHarness(root, shouldFailRename = () => false, onOpenExternal = () => undefined, options = {}) {
  const handlers = new Map();
  const warnings = [];
  const electron = {
    app: {
      isPackaged: options.isPackaged === true,
      getPath: name => {
        assert.equal(name, 'userData');
        return options.userDataPath || path.join(root, 'mock-user-data');
      },
      whenReady: () => ({ then: () => undefined }),
      on: () => undefined,
      quit: () => undefined
    },
    BrowserWindow: function BrowserWindow() {},
    screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1200, height: 800 } }) },
    ipcMain: {
      handle: (channel, handler) => {
        assert.equal(handlers.has(channel), false, 'IPC channel must only be registered once');
        const trustedEvent = {
          senderFrame: { url: pathToFileURL(path.join(root, 'index.html')).href }
        };
        handlers.set(channel, (event, ...args) => {
          const senderEvent = event && Object.hasOwn(event, 'senderFrame') ? event : trustedEvent;
          return handler(senderEvent, ...args);
        });
      }
    },
    shell: { openExternal: url => onOpenExternal(url) }
  };

  const fsProxy = new Proxy(fs, {
    get(target, key) {
      if (key === 'renameSync') {
        return (from, to) => {
          if (shouldFailRename(from, to)) throw new Error('injected atomic rename failure');
          return fs.renameSync(from, to);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });

  const context = {
    require(id) {
      if (id === 'electron') return electron;
      if (id === 'fs') return fsProxy;
      return require(id);
    },
    __dirname: root,
    process,
    console: {
      error: () => undefined,
      warn: (...args) => warnings.push(args),
      log: () => undefined
    },
    URL,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(mainSource, context, { filename: 'main.js' });
  return { handlers, warnings };
}

function makeTempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'footmot-electron-integration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function bundle(name, round = 1) {
  return {
    players: [{ id: name, name }],
    clubs: [{ name: 'Test FC' }],
    season: { round }
  };
}

test('Electron preload exposes narrow ordinary and isolated Career World storage methods', async () => {
  const calls = [];
  const exposed = new Map();
  const electron = {
    contextBridge: {
      exposeInMainWorld(name, api) {
        assert.equal(exposed.has(name), false, 'bridge names must be unique');
        exposed.set(name, api);
      }
    },
    ipcRenderer: {
      invoke: async (channel, ...args) => {
        calls.push({ channel, args: normalize(args) });
        return { ok: true };
      }
    }
  };

  vm.runInNewContext(preloadSource, {
    require: id => {
      assert.equal(id, 'electron');
      return electron;
    },
    Object
  }, { filename: 'preload.js' });

  assert.deepEqual([...exposed.keys()].sort(), ['footmot', 'footmotAuth']);
  const exposedApi = exposed.get('footmot');
  assert.deepEqual(Object.keys(exposedApi).sort(), [
    'deleteCareerData', 'loadCareerData', 'loadData', 'resetData', 'saveCareerData', 'saveData'
  ]);
  const sample = bundle('renderer');
  const careerSample = {
    ...bundle('career-renderer', 2),
    season: { seasonId: '2037/38', managerCareer: { world: {
      version: 1, status: 'backup-created', careerId: 'mc-renderer-test', seasonId: '2037/38'
    } } }
  };
  await exposedApi.loadData();
  await exposedApi.saveData(sample);
  await exposedApi.resetData(sample);
  await exposedApi.loadCareerData();
  await exposedApi.saveCareerData(careerSample);
  await exposedApi.deleteCareerData();

  assert.deepEqual(calls, [
    { channel: 'load-data', args: [] },
    { channel: 'save-data', args: [sample] },
    { channel: 'reset-data', args: [sample] },
    { channel: 'load-career-data', args: [] },
    { channel: 'save-career-data', args: [careerSample] },
    { channel: 'delete-career-data', args: [] }
  ]);
  assert.equal(Object.hasOwn(exposedApi, 'send'), false);
  assert.equal(Object.hasOwn(exposedApi, 'invoke'), false);
  assert.equal(Object.hasOwn(exposedApi, 'ipcRenderer'), false);
});


test('Electron GitHub OAuth IPC rejects non-allowlisted authorization URLs', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'footmot-oauth-'));
  try {
    const { handlers } = makeMainHarness(root);
    const login = handlers.get('github-login');
    const invalid = [
      'not a URL',
      'http://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback',
      'https://scqyszutvugmdxaphrlc.supabase.co.evil.test/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback',
      'https://scqyszutvugmdxaphrlc.supabase.co/other?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback',
      'https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=google&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback',
      'https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=https%3A%2F%2Fevil.test%2Fcallback',
      'https://user@scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback'
    ];
    for (const url of invalid) {
      await assert.rejects(login({}, url), /URL không hợp lệ/);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Electron GitHub OAuth callback resolves the authorization code over loopback HTTP', async t => {
  const root = makeTempRoot(t);
  let openedResolve;
  const opened = new Promise(resolve => { openedResolve = resolve; });
  let openedUrl = null;
  const { handlers } = makeMainHarness(root, () => false, url => {
    openedUrl = url;
    openedResolve(url);
  });
  const allowedUrl = 'https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback';
  const loginPromise = handlers.get('github-login')({}, allowedUrl);
  // Attach a rejection observer immediately; the test also awaits the original promise below.
  loginPromise.catch(() => undefined);

  let completed = false;
  try {
    const launchedUrl = await Promise.race([
      opened,
      new Promise((_, reject) => setTimeout(() => reject(new Error('OAuth browser launch was not requested')), 3000))
    ]);
    assert.equal(launchedUrl, allowedUrl);
    assert.equal(openedUrl, allowedUrl);

    const rejectedMethod = await new Promise((resolve, reject) => {
      const request = http.request('http://127.0.0.1:54321/callback?code=must-not-be-accepted', { method: 'POST' }, res => {
        res.resume();
        res.on('end', () => resolve({ statusCode: res.statusCode, allow: res.headers.allow }));
      });
      request.on('error', reject);
      request.end();
    });
    assert.equal(rejectedMethod.statusCode, 405);
    assert.equal(rejectedMethod.allow, 'GET');

    const rejectedHost = await new Promise((resolve, reject) => {
      const request = http.get({
        hostname: '127.0.0.1',
        port: 54321,
        path: '/callback?code=must-not-be-accepted',
        headers: { Host: 'attacker.example' }
      }, res => {
        res.resume();
        res.on('end', () => resolve({ statusCode: res.statusCode }));
      });
      request.on('error', reject);
    });
    assert.equal(rejectedHost.statusCode, 403);

    const response = await new Promise((resolve, reject) => {
      const request = http.get('http://127.0.0.1:54321/callback?code=isolated-test-code', res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ statusCode: res.statusCode, body }));
      });
      request.on('error', reject);
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /quay lại app FOOTMOT/);
    assert.equal(await loginPromise, 'isolated-test-code');
    completed = true;
  } finally {
    if (!completed) {
      // Close the test listener even when an assertion or request fails.
      await new Promise(resolve => {
        const request = http.get('http://127.0.0.1:54321/callback?error_description=test-cleanup', res => {
          res.resume();
          res.on('end', resolve);
        });
        request.on('error', resolve);
      });
      await loginPromise.catch(() => undefined);
    }
  }
});


test('a second Electron GitHub OAuth attempt cancels and cleans up the previous callback listener', async t => {
  const root = makeTempRoot(t);
  let openCount = 0;
  const { handlers } = makeMainHarness(root, () => false, () => { openCount += 1; });
  const login = handlers.get('github-login');
  const allowedUrl = 'https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback';
  const first = login({}, allowedUrl);
  const firstRejected = assert.rejects(first, /Phiên đăng nhập trước đã được thay thế/);
  const second = login({}, allowedUrl);
  let completed = false;
  try {
    await firstRejected;
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Replacement OAuth listener did not open')), 3000);
      const poll = () => {
        if (openCount >= 2) { clearTimeout(deadline); resolve(); }
        else setTimeout(poll, 10);
      };
      poll();
    });
    const code = await new Promise((resolve, reject) => {
      const request = http.get('http://127.0.0.1:54321/callback?code=replacement-code', res => {
        res.resume();
        res.on('end', () => resolve('callback-received'));
      });
      request.on('error', reject);
    });
    assert.equal(code, 'callback-received');
    assert.equal(await second, 'replacement-code');
    completed = true;
  } finally {
    if (!completed) {
      await new Promise(resolve => {
        const request = http.get('http://127.0.0.1:54321/callback?error_description=test-cleanup', res => {
          res.resume();
          res.on('end', resolve);
        });
        request.on('error', resolve);
      });
      await second.catch(() => undefined);
    }
  }
});

test('packaged Electron first-run backup is stored outside read-only app.asar', t => {
  const root = makeTempRoot(t);
  const installDir = path.join(root, 'resources', 'app.asar');
  const userData = path.join(root, 'user-profile');
  const dataDir = path.join(userData, 'data');
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify(bundle('existing-user-data', 4)));

  const backupFunction = mainSource.match(/function backupOnce\(\) \{[\s\S]*?\n\}/);
  assert.ok(backupFunction, 'main process must define the one-time backup helper');
  const warnings = [];
  vm.runInNewContext(backupFunction[0] + '\nbackupOnce();', {
    DATA_DIR: dataDir,
    __dirname: installDir,
    path,
    fs,
    console: { warn: (...args) => warnings.push(args) }
  });

  const backupDir = path.join(userData, 'data-backup-truoc-dong-bo');
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(backupDir, 'bundle.json'), 'utf8')),
    bundle('existing-user-data', 4)
  );
  assert.equal(fs.existsSync(path.join(installDir, 'data-backup-truoc-dong-bo')), false);
  assert.equal(warnings.length, 0);
});

test('a partial one-time backup is discarded and a later startup can retry safely', t => {
  const root = makeTempRoot(t);
  const userDataDir = path.join(root, 'user-data');
  const dataDir = path.join(userDataDir, 'data');
  const backupDir = path.join(userDataDir, 'data-backup-truoc-dong-bo');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify(bundle('complete-source')));

  const backupFunction = mainSource.match(/function backupOnce\(\) \{[\s\S]*?\n\}/);
  assert.ok(backupFunction);
  const warnings = [];
  let failFirstCopy = true;
  const fsProxy = new Proxy(fs, {
    get(target, key) {
      if (key === 'cpSync') {
        return (source, destination, options) => {
          if (failFirstCopy) {
            failFirstCopy = false;
            fs.mkdirSync(destination, { recursive: true });
            fs.writeFileSync(path.join(destination, 'bundle.json'), 'partial-copy');
            throw new Error('injected mid-copy disk failure');
          }
          return fs.cpSync(source, destination, options);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  const runBackup = () => vm.runInNewContext(backupFunction[0] + '\nbackupOnce();', {
    DATA_DIR: dataDir,
    __dirname: root,
    path,
    fs: fsProxy,
    console: { warn: (...args) => warnings.push(args) }
  });

  assert.doesNotThrow(runBackup);
  assert.equal(warnings.length, 1);
  assert.equal(fs.existsSync(backupDir), false, 'a failed copy must not publish a partial backup');
  assert.deepEqual(
    fs.readdirSync(userDataDir).filter(name => name.startsWith('.footmot-data-backup-')),
    [],
    'the failed staging directory must be cleaned up'
  );

  assert.doesNotThrow(runBackup);
  assert.equal(warnings.length, 1, 'the successful retry should not emit another warning');
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(backupDir, 'bundle.json'), 'utf8')).players[0].id,
    'complete-source'
  );
});

test('packaged Electron stores writable data under the OS userData directory', t => {
  const root = makeTempRoot(t);
  const userDataPath = path.join(root, 'user-profile');
  const { handlers } = makeMainHarness(root, () => false, () => undefined, {
    isPackaged: true,
    userDataPath
  });
  const data = bundle('packaged-install', 5);
  assert.equal(handlers.get('save-data')({}, data).ok, true);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(userDataPath, 'data', 'bundle.json'), 'utf8')),
    data
  );
  assert.equal(fs.existsSync(path.join(root, 'data')), false, 'packaged app must not write inside its installation folder');
});

test('Electron data IPC rejects untrusted renderer frames', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const untrustedEvent = { senderFrame: { url: 'https://attacker.example/index.html' } };

  assert.throws(() => handlers.get('load-data')(untrustedEvent), /không đáng tin cậy/i);
  const result = handlers.get('save-data')(untrustedEvent, bundle('blocked'));
  assert.equal(result.ok, false);
  assert.match(result.error, /không đáng tin cậy/i);
  assert.equal(fs.existsSync(path.join(root, 'data')), false, 'untrusted IPC must not create or alter the data directory');
});

test('Electron save-data writes a complete atomic bundle and keeps legacy mirrors', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const data = bundle('first', 3);

  const result = handlers.get('save-data')({}, data);
  assert.equal(result.ok, true);

  const dataDir = path.join(root, 'data');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'bundle.json'), 'utf8')), data);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'players.json'), 'utf8')), data.players);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'clubs.json'), 'utf8')), data.clubs);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'season.json'), 'utf8')), data.season);
  assert.equal(fs.readdirSync(dataDir).some(name => name.endsWith('.tmp')), false);
});

test('Electron Career World storage is durable and never overwrites the ordinary bundle', async t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const base = bundle('ordinary-save', 11);
  const career = {
    ...bundle('career-save', 2),
    season: { seasonId: '2037/38', managerCareer: { world: {
      version: 1, status: 'initialized', careerId: 'mc-isolated', seasonId: '2037/38'
    } } }
  };
  const savedBase = await handlers.get('save-data')({}, base);
  const savedCareer = await handlers.get('save-career-data')({}, career);
  assert.equal(savedBase.ok, true);
  assert.equal(savedCareer.ok, true);
  const directory = path.join(root, 'data');
  const baseBefore = fs.readFileSync(path.join(directory, 'bundle.json'), 'utf8');
  const careerPath = path.join(directory, 'career-bundle.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(careerPath, 'utf8')), career);
  assert.deepEqual(JSON.parse(JSON.stringify(await handlers.get('load-data')({}))), base);
  assert.deepEqual(JSON.parse(JSON.stringify(await handlers.get('load-career-data')({}))), career);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'bundle.json'), 'utf8')), base);
  assert.equal(fs.readFileSync(path.join(directory, 'bundle.json'), 'utf8'), baseBefore);
  const invalidCareerSave = handlers.get('save-career-data')({}, {
    ...career, season: { seasonId: '2037/38', managerCareer: { world: { status: 'broken' } } }
  });
  assert.equal(invalidCareerSave.ok, false);
  assert.match(invalidCareerSave.error, /Career World bundle không hợp lệ/);
  assert.deepEqual(JSON.parse(JSON.stringify(await handlers.get('load-career-data')({}))), career);
  const deletedCareer = await handlers.get('delete-career-data')({});
  assert.equal(deletedCareer.ok, true);
  assert.equal(await handlers.get('load-career-data')({}), null);
  assert.deepEqual(JSON.parse(JSON.stringify(await handlers.get('load-data')({}))), base);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'bundle.json'), 'utf8')), base);
});

test('Electron load-data prefers the bundle over stale legacy mirrors', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify(bundle('bundle', 8)));
  fs.writeFileSync(path.join(dataDir, 'players.json'), JSON.stringify([{ id: 'stale' }]));
  fs.writeFileSync(path.join(dataDir, 'clubs.json'), JSON.stringify([{ name: 'Old FC' }]));

  const loaded = handlers.get('load-data')({});
  assert.deepEqual(normalize(loaded), bundle('bundle', 8));
});

test('Electron migrates the legacy three-file layout into a single bundle', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const dataDir = path.join(root, 'data');
  const legacy = bundle('legacy', 4);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'players.json'), JSON.stringify(legacy.players));
  fs.writeFileSync(path.join(dataDir, 'clubs.json'), JSON.stringify(legacy.clubs));
  fs.writeFileSync(path.join(dataDir, 'season.json'), JSON.stringify(legacy.season));

  assert.deepEqual(normalize(handlers.get('load-data')({})), legacy);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'bundle.json'), 'utf8')), legacy);
});

test('corrupt bundle fails closed instead of falling back to valid legacy files', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), '{broken json');
  fs.writeFileSync(path.join(dataDir, 'players.json'), JSON.stringify(bundle('legacy').players));
  fs.writeFileSync(path.join(dataDir, 'clubs.json'), JSON.stringify(bundle('legacy').clubs));

  assert.throws(() => handlers.get('load-data')({}), /JSON|position|property/i);
});

test('Electron load rejects non-object records in an otherwise valid JSON bundle', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify({
    ...bundle('damaged'),
    players: [null]
  }));
  fs.writeFileSync(path.join(dataDir, 'players.json'), JSON.stringify(bundle('legacy').players));
  fs.writeFileSync(path.join(dataDir, 'clubs.json'), JSON.stringify(bundle('legacy').clubs));

  assert.throws(() => handlers.get('load-data')({}), /Bundle dữ liệu không hợp lệ/);
});

test('failed atomic bundle rename preserves the previous bundle and removes temp file', t => {
  const root = makeTempRoot(t);
  let failBundleRename = false;
  const { handlers } = makeMainHarness(root, (_from, to) => failBundleRename && path.basename(to) === 'bundle.json');
  const previous = bundle('previous', 2);
  const attempted = bundle('must-not-commit', 9);

  assert.equal(handlers.get('save-data')({}, previous).ok, true);
  failBundleRename = true;
  const result = handlers.get('save-data')({}, attempted);
  assert.equal(result.ok, false);
  assert.match(result.error, /injected atomic rename failure/);

  const dataDir = path.join(root, 'data');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'bundle.json'), 'utf8')), previous);
  assert.equal(fs.readdirSync(dataDir).some(name => name.endsWith('.tmp')), false);
});

test('legacy mirror failure does not invalidate an already committed bundle', t => {
  const root = makeTempRoot(t);
  let failPlayerMirror = false;
  const { handlers, warnings } = makeMainHarness(root, (_from, to) => failPlayerMirror && path.basename(to) === 'players.json');
  const previous = bundle('previous');
  const next = bundle('bundle-committed');

  assert.equal(handlers.get('save-data')({}, previous).ok, true);
  failPlayerMirror = true;
  const result = handlers.get('save-data')({}, next);
  assert.equal(result.ok, true);

  const dataDir = path.join(root, 'data');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'bundle.json'), 'utf8')), next);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'players.json'), 'utf8')), previous.players);
  assert.ok(warnings.length > 0, 'mirror failure should be logged');
});

test('invalid data is rejected without overwriting a valid Electron bundle', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const previous = bundle('safe');
  assert.equal(handlers.get('save-data')({}, previous).ok, true);

  const sparsePlayers = new Array(1);
  const sparseClubs = new Array(1);
  const invalidBundles = [
    { players: [], clubs: 'not-an-array' },
    { ...previous, players: sparsePlayers },
    { ...previous, clubs: sparseClubs },
    { ...previous, players: [null] },
    { ...previous, players: ['not-an-object'] },
    { ...previous, players: [[]] },
    { ...previous, clubs: [null] },
    { ...previous, clubs: ['not-an-object'] },
    { ...previous, clubs: [[]] },
    { ...previous, season: 'not-an-object' },
    { ...previous, season: [] },
    { ...previous, season: 7 },
    []
  ];
  for (const invalidBundle of invalidBundles) {
    const invalid = handlers.get('save-data')({}, invalidBundle);
    assert.equal(invalid.ok, false, 'malformed bundles must be rejected');
    assert.match(invalid.error, /không hợp lệ/i);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(root, 'data', 'bundle.json'), 'utf8')),
      previous,
      'a rejected bundle must not overwrite the previous durable copy'
    );
  }

  // Older three-file installs may not have a season yet; null is migrated
  // to DEFAULT_SEASON by the renderer, so preserve that compatibility.
  assert.equal(handlers.get('save-data')({}, { ...previous, season: null }).ok, true);
});

test('reset-data uses the same validated atomic persistence path', t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const reset = bundle('reset', 12);

  assert.equal(handlers.get('reset-data')({}, reset).ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'data', 'bundle.json'), 'utf8')), reset);
});


test('renderer preload API round-trips through main IPC into the atomic bundle', async t => {
  const root = makeTempRoot(t);
  const { handlers } = makeMainHarness(root);
  const exposed = new Map();
  const electron = {
    contextBridge: { exposeInMainWorld: (name, value) => { exposed.set(name, value); } },
    ipcRenderer: {
      invoke: async (channel, ...args) => {
        const handler = handlers.get(channel);
        assert.equal(typeof handler, 'function', 'main process must register ' + channel);
        return handler({}, ...args);
      }
    }
  };
  vm.runInNewContext(preloadSource, { require: id => {
    assert.equal(id, 'electron');
    return electron;
  }}, { filename: 'preload.js' });

  const api = exposed.get('footmot');
  assert.ok(api, 'data bridge must be exposed');
  const first = bundle('renderer-to-main', 6);
  assert.equal((await api.saveData(first)).ok, true);
  assert.deepEqual(normalize(await api.loadData()), first);

  const second = bundle('renderer-reset', 11);
  assert.equal((await api.resetData(second)).ok, true);
  assert.deepEqual(normalize(await api.loadData()), second);
});

test('Electron BrowserWindow points to the checked-in preload with isolation enabled', t => {
  const root = makeTempRoot(t);
  fs.writeFileSync(path.join(root, 'preload.js'), preloadSource);
  const capture = {};
  const electron = {
    app: {
      whenReady: () => ({ then: callback => { callback(); } }),
      on: () => undefined,
      quit: () => undefined
    },
    BrowserWindow: class {
      constructor(options) {
        capture.options = options;
        this.webContents = {
          on: (event, callback) => {
            capture.webContentsEvents ||= {};
            capture.webContentsEvents[event] = callback;
            if (event === 'did-finish-load') capture.didFinishLoad = callback;
          },
          setWindowOpenHandler: callback => { capture.windowOpenHandler = callback; },
          executeJavaScript: async code => { capture.injectedCode = code; }
        };
      }
      loadFile(file) { capture.loadedFile = file; }
      once(event, callback) { capture.ready = callback; }
      maximize() { capture.maximized = true; }
      show() { capture.shown = true; }
    },
    screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1200, height: 800 } }) },
    ipcMain: { handle: () => undefined },
    shell: { openExternal: () => undefined }
  };
  const context = {
    require(id) {
      if (id === 'electron') return electron;
      return require(id);
    },
    __dirname: root,
    process,
    console: { error: () => undefined, warn: () => undefined, log: () => undefined },
    URL,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(mainSource, context, { filename: 'main.js' });

  assert.equal(capture.options.webPreferences.contextIsolation, true);
  assert.equal(capture.options.webPreferences.nodeIntegration, false);
  assert.equal(capture.options.webPreferences.sandbox, true);
  assert.equal(capture.options.webPreferences.webSecurity, true);
  assert.equal(typeof capture.windowOpenHandler, 'function');
  assert.equal(typeof capture.webContentsEvents['will-navigate'], 'function');
  assert.equal(capture.options.webPreferences.preload, path.join(root, 'preload.js'));
  assert.equal(fs.existsSync(capture.options.webPreferences.preload), true);
  assert.equal(capture.loadedFile, path.join(root, 'index.html'));
  assert.equal(capture.windowOpenHandler({ url: 'javascript:alert(1)' }).action, 'deny');
  let unsafeNavigationPrevented = false;
  capture.webContentsEvents['will-navigate']({
    preventDefault() { unsafeNavigationPrevented = true; }
  }, 'javascript:alert(1)');
  assert.equal(unsafeNavigationPrevented, true);
});



test('one-time backup stays beside writable data and never overwrites an existing backup', t => {
  const root = makeTempRoot(t);
  const dataDir = path.join(root, 'user-data', 'data');
  const backupDir = path.join(root, 'user-data', 'data-backup-truoc-dong-bo');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify(bundle('current')));
  const backupSource = mainSource.slice(
    mainSource.indexOf('function backupOnce() {'),
    mainSource.indexOf('\n\napp.whenReady()', mainSource.indexOf('function backupOnce() {'))
  );
  assert.ok(backupSource.startsWith('function backupOnce() {'), 'production backupOnce function must be found');

  const runBackup = () => vm.runInNewContext(
    backupSource + '\nbackupOnce();',
    { DATA_DIR: dataDir, fs, path, console: { warn: () => undefined } },
    { filename: 'main.js:backupOnce' }
  );

  runBackup();
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(backupDir, 'bundle.json'), 'utf8')).players[0].id,
    'current'
  );

  fs.writeFileSync(path.join(backupDir, 'bundle.json'), JSON.stringify(bundle('user-preserved')));
  fs.writeFileSync(path.join(dataDir, 'bundle.json'), JSON.stringify(bundle('new-current')));
  runBackup();
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(backupDir, 'bundle.json'), 'utf8')).players[0].id,
    'user-preserved',
    'an existing one-time backup must never be overwritten'
  );
});

test('Electron preload exposes a narrow OAuth bridge mapped to the main-process login handler', async () => {
  const calls = [];
  const exposed = new Map();
  const electron = {
    contextBridge: {
      exposeInMainWorld(name, api) {
        assert.equal(exposed.has(name), false, 'bridge names must be unique');
        exposed.set(name, api);
      }
    },
    ipcRenderer: {
      invoke: async (channel, ...args) => {
        calls.push({ channel, args });
        return 'oauth-code';
      }
    }
  };

  vm.runInNewContext(preloadSource, {
    require: id => {
      assert.equal(id, 'electron');
      return electron;
    },
    Object
  }, { filename: 'preload.js' });

  assert.deepEqual([...exposed.keys()].sort(), ['footmot', 'footmotAuth']);
  const auth = exposed.get('footmotAuth');
  assert.deepEqual(Object.keys(auth), ['login']);
  assert.equal(await auth.login('https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github'), 'oauth-code');
  assert.deepEqual(calls, [{
    channel: 'github-login',
    args: ['https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github']
  }]);
  assert.equal(Object.hasOwn(auth, 'send'), false);
  assert.equal(Object.hasOwn(auth, 'invoke'), false);
  assert.equal(Object.hasOwn(auth, 'ipcRenderer'), false);
});


test('Electron GitHub OAuth cancellation shows a failure page and preserves the provider error', async t => {
  const root = makeTempRoot(t);
  let openedResolve;
  const opened = new Promise(resolve => { openedResolve = resolve; });
  const { handlers } = makeMainHarness(root, () => false, url => openedResolve(url));
  const allowedUrl = 'https://scqyszutvugmdxaphrlc.supabase.co/auth/v1/authorize?provider=github&redirect_to=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback';
  const loginPromise = handlers.get('github-login')({}, allowedUrl);
  loginPromise.catch(() => undefined);

  let completed = false;
  try {
    assert.equal(await Promise.race([
      opened,
      new Promise((_, reject) => setTimeout(() => reject(new Error('OAuth browser launch was not requested')), 3000))
    ]), allowedUrl);

    const response = await new Promise((resolve, reject) => {
      const request = http.get(
        'http://127.0.0.1:54321/callback?error=access_denied&error_description=User%20cancelled',
        res => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { body += chunk; });
          res.on('end', () => resolve({ statusCode: res.statusCode, body }));
        }
      );
      request.on('error', reject);
    });

    assert.equal(response.statusCode, 200);
    assert.match(response.body, /Đăng nhập chưa hoàn tất/);
    assert.doesNotMatch(response.body, /Đăng nhập hoàn tất\./);
    await assert.rejects(loginPromise, /User cancelled/);
    completed = true;
  } finally {
    if (!completed) {
      await new Promise(resolve => {
        const request = http.get('http://127.0.0.1:54321/callback?error_description=test-cleanup', res => {
          res.resume();
          res.on('end', resolve);
        });
        request.on('error', resolve);
      });
      await loginPromise.catch(() => undefined);
    }
  }
});
