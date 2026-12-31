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
  assert.equal(pkg.devDependencies.electron, '45.8.3');
  assert.equal(pkg.devDependencies['electron-builder'], '26.18.1');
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


test('desktop test runtime is pinned and lockfile is required for reproducible installs', () => {
  assert.equal(pkg.devDependencies.playwright, '1.66.0');
  assert.ok(fs.existsSync(path.join(root, 'package-lock.json')), 'package-lock.json must be committed');
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.packages['node_modules/electron'].version, '45.8.3');
  assert.equal(lock.packages['node_modules/electron-builder'].version, '26.18.1');
  assert.equal(lock.packages['node_modules/playwright'].version, '1.66.0');
});
