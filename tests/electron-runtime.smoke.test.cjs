'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('real Electron runtime loads preload and completes data IPC roundtrips', { timeout: 120000 }, async t => {
  if (process.platform !== 'linux') {
    t.skip('Electron runtime smoke is currently provisioned on Linux CI only');
    return;
  }

  const repoRoot = path.join(__dirname, '..');
  const electronBin = path.join(repoRoot, 'node_modules', '.bin', 'electron');
  assert.equal(fs.existsSync(electronBin), true, 'Electron binary must be installed by CI');

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'footmot-electron-runtime-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const appRoot = path.join(tempRoot, 'app');
  fs.mkdirSync(appRoot, { recursive: true });
  fs.cpSync(repoRoot, appRoot, {
    recursive: true,
    filter: source => {
      const relative = path.relative(repoRoot, source);
      if (!relative) return true;
      const first = relative.split(path.sep)[0];
      return first !== '.git' && first !== 'node_modules' && first !== 'data' &&
        first !== 'data-backup-truoc-dong-bo';
    }
  });
  fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({
    name: 'footmot-electron-smoke',
    version: '1.0.0',
    main: 'main.js'
  }));

  const child = spawn(electronBin, ['--no-sandbox', appRoot], {
    cwd: repoRoot,
    env: {
      ...process.env,
      FOOTMOT_ELECTRON_SMOKE: '1',
      FOOTMOT_DATA_DIR: path.join(tempRoot, 'data'),
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });

  const exit = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Electron runtime smoke timed out.\n' + stderr.slice(-6000)));
    }, 90000);
    child.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });

  assert.equal(exit.code, 0, 'Electron exited unsuccessfully.\nstdout:\n' + stdout.slice(-6000) + '\nstderr:\n' + stderr.slice(-6000));
  assert.match(stdout + stderr, /FOOTMOT_ELECTRON_RUNTIME_SMOKE_OK/);
  const bundlePath = path.join(tempRoot, 'data', 'bundle.json');
  assert.equal(fs.existsSync(bundlePath), true, 'real Electron IPC should persist the bundle');
  const stored = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  assert.equal(stored.players[0].id, 'electron-runtime-reset');
  assert.equal(stored.season.round, 8);
});
