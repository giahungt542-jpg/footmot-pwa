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
  const trigger = workflow.match(/^  pull_request:\\n([\\s\\S]*?)(?=^  push:)/m)?.[1];
  assert.ok(trigger, 'the Windows package workflow must run for pull requests');
  assert.match(trigger, /branches:\\n\\s+- "feat\\/footmot-autonomous-world"/);
  const paths = [...trigger.matchAll(/^      - "([^"]+)"$/gm)].map(match => match[1]);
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
  assert.match(workflow, /permissions:\\n  contents: read/);
  assert.match(workflow, /Build Windows x64 NSIS installer/);
  assert.match(workflow, /Install and smoke-test packaged Windows app/);
  assert.doesNotMatch(workflow, /pull_request_target:/,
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
