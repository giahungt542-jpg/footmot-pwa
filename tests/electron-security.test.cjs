'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fileURLToPath, pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function loadSecurityHelpers(shell = { openExternal: () => Promise.resolve() }) {
  const start = mainSource.indexOf('function isTrustedRenderer(');
  const end = mainSource.indexOf('\nfunction writeAtomicJson', start);
  assert.ok(start >= 0 && end > start, 'Electron security helper source markers must exist');
  const context = {
    APP_HTML: path.resolve(root, 'index.html'),
    path,
    fileURLToPath,
    URL,
    Promise,
    shell,
    console: { warn() {} }
  };
  vm.runInNewContext(
    mainSource.slice(start, end) +
      '\nthis.isTrustedRenderer = isTrustedRenderer;' +
      '\nthis.openExternalHttps = openExternalHttps;',
    context
  );
  return context;
}

test('trusted renderer validation accepts only the local FOOTMOT document', () => {
  const helpers = loadSecurityHelpers();
  const appUrl = pathToFileURL(path.join(root, 'index.html')).href;
  const otherFileUrl = pathToFileURL(path.join(root, 'README.md')).href;

  assert.equal(helpers.isTrustedRenderer({ senderFrame: { url: appUrl } }), true);
  assert.equal(helpers.isTrustedRenderer({ senderFrame: { url: 'https://example.com/' } }), false);
  assert.equal(helpers.isTrustedRenderer({ senderFrame: { url: otherFileUrl } }), false);
  assert.equal(helpers.isTrustedRenderer({ senderFrame: null }), false);
  assert.equal(helpers.isTrustedRenderer(null), false);
});

test('external navigation helper opens HTTPS only and rejects credentials or unsafe schemes', async () => {
  const opened = [];
  const helpers = loadSecurityHelpers({
    openExternal: url => {
      opened.push(url);
      return Promise.resolve();
    }
  });

  assert.equal(helpers.openExternalHttps('https://github.com/'), true);
  assert.equal(helpers.openExternalHttps('http://example.com/'), false);
  assert.equal(helpers.openExternalHttps('javascript:alert(1)'), false);
  assert.equal(helpers.openExternalHttps('file:///etc/passwd'), false);
  assert.equal(helpers.openExternalHttps('https://user:pass@example.com/'), false);
  assert.deepEqual(opened, ['https://github.com/']);
});

test('all privileged Electron IPC handlers reject untrusted renderer documents', () => {
  for (const channel of ['load-data', 'save-data', 'reset-data', 'load-career-data', 'save-career-data', 'delete-career-data', 'github-login']) {
    const start = mainSource.indexOf(`ipcMain.handle('${channel}'`);
    assert.ok(start >= 0, channel + ' handler must exist');
    const next = mainSource.indexOf('\nipcMain.handle(', start + 1);
    const handler = mainSource.slice(start, next >= 0 ? next : mainSource.length);
    assert.ok(handler.includes('assertTrustedRenderer(e)'), channel + ' must validate its sender');
  }
});

test('Electron window hardens renderer isolation and blocks in-app external navigation', () => {
  assert.match(mainSource, /contextIsolation:\s*true/);
  assert.match(mainSource, /nodeIntegration:\s*false/);
  assert.match(mainSource, /sandbox:\s*true/);
  assert.match(mainSource, /webSecurity:\s*true/);
  assert.match(mainSource, /setWindowOpenHandler\(/);
  assert.match(mainSource, /on\('will-navigate'/);
  assert.match(mainSource, /event\.preventDefault\(\)/);
  assert.match(mainSource, /openExternalHttps\(url\)/);
});
