'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Electron packaging manifest defines a pinned desktop runtime and Windows installer', () => {
  assert.equal(pkg.name, 'footmot');
  assert.equal(pkg.main, 'main.js');
  assert.equal(pkg.devDependencies.electron, '35.7.5');
  assert.equal(pkg.devDependencies['electron-builder'], '26.0.12');
  assert.equal(pkg.scripts['dist:win'], 'node scripts/create-win-icon.cjs && electron-builder --win nsis --x64 --publish never');
  assert.equal(pkg.build.appId, 'vn.footmot.desktop');
  assert.equal(pkg.build.productName, 'FOOTMOT');
  assert.equal(pkg.build.win.icon, 'icon.ico');
  assert.ok(pkg.scripts['dist:win'].includes('create-win-icon.cjs'));
  assert.equal(pkg.build.asar, true);
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.equal(pkg.build.nsis.oneClick, false);
  assert.equal(pkg.build.nsis.perMachine, true);
  assert.equal(pkg.build.nsis.include, undefined);
});

test('Windows installer build and install smoke test runs for pull requests that change packaged assets', () => {
  const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'package-windows.yml'), 'utf8');
  const normalizedWorkflow = workflow.replaceAll('\r', '');
  const workflowLines = normalizedWorkflow.split('\n');
  const triggerStart = normalizedWorkflow.indexOf('  pull_request:');
  const triggerEnd = normalizedWorkflow.indexOf('  push:', triggerStart);
  assert.ok(triggerStart >= 0 && triggerEnd > triggerStart, 'the Windows package workflow must run for pull requests');
  const trigger = normalizedWorkflow.slice(triggerStart, triggerEnd);
  assert.ok(trigger.includes('      - "feat/footmot-autonomous-world"'),
    'the PR workflow must target the development branch');
  const paths = trigger.split(String.fromCharCode(10))
    .map(line => line.trim())
    .filter(line => line.startsWith('- "'))
    .map(line => line.slice(3, -1));
  for (const file of [
    'package.json',
    'main.js',
    'preload.js',
    'index.html',
    'footmot-sync.js',
    'footmot-data.json',
    'manifest.webmanifest',
    'icon-*.png',
    'scripts/create-win-icon.cjs',
    'ai/**',
    'tests/electron-packaging-config.test.cjs',
    '.github/workflows/package-windows.yml'
  ]) {
    assert.ok(paths.includes(file), 'Windows package PR trigger must cover ' + file);
  }
  const permissionsIndex = workflowLines.indexOf('permissions:');
  assert.ok(permissionsIndex >= 0, 'workflow permissions must be explicit');
  assert.equal(workflowLines[permissionsIndex + 1]?.trim(), 'contents: read',
    'the installer workflow must use read-only repository permissions');
  assert.ok(workflow.includes('Build Windows x64 NSIS installer'));
  assert.ok(workflow.includes('Install and smoke-test packaged Windows app'));
  const pushStart = normalizedWorkflow.indexOf('  push:');
  assert.ok(pushStart >= 0, 'the existing push trigger must remain');
  const pushPathsStart = normalizedWorkflow.indexOf('    paths:', pushStart);
  const pushPathsEnd = normalizedWorkflow.indexOf('\\n\\npermissions:', pushPathsStart);
  assert.ok(pushPathsStart > pushStart && pushPathsEnd > pushPathsStart,
    'the push trigger must keep its packaging path filter');
  const pushPaths = normalizedWorkflow.slice(pushPathsStart, pushPathsEnd);
  assert.ok(pushPaths.includes('      - "scripts/create-win-icon.cjs"'),
    'the icon generator must also trigger packaging on direct pushes');
  assert.equal(workflow.includes('pull_request_target:'), false,
    'packaging must use the unprivileged pull_request event');
});


test('Windows icon generator uses the existing 512x512 PWA icon', () => {
  const generator = path.join(root, 'scripts', 'create-win-icon.cjs');
  assert.ok(fs.existsSync(generator));
  const source = fs.readFileSync(generator, 'utf8');
  assert.ok(source.includes('icon-512.png'));
  assert.ok(source.includes('icon.ico'));
  const png = fs.readFileSync(path.join(root, 'icon-512.png'));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.ok(png.readUInt32BE(16) >= 256);
  assert.ok(png.readUInt32BE(20) >= 256);
});

test('Electron package allowlist includes every required local runtime asset', () => {
  const required = [
    'main.js',
    'preload.js',
    'index.html',
    'footmot-sync.js',
    'footmot-data.json',
    'manifest.webmanifest',
    'icon-192.png',
    'icon-512.png'
  ];
  for (const file of required) {
    assert.ok(pkg.build.files.includes(file), `Missing packaged runtime file: ${file}`);
    assert.ok(fs.existsSync(path.join(root, file)), `Runtime file does not exist: ${file}`);
  }
  assert.ok(pkg.build.files.includes('ai/**/*'));
  for (const file of fs.readdirSync(path.join(root, 'ai'))) {
    if (file.endsWith('.js')) assert.ok(fs.statSync(path.join(root, 'ai', file)).isFile());
  }
  assert.ok(!pkg.build.files.includes('tests/**/*'));
  assert.ok(!pkg.build.files.includes('supabase/**/*'));
});
