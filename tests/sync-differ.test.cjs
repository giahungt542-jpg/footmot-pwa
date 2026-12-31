'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
const start = source.indexOf('  function differ(a, b) {');
const end = source.indexOf('  async function sync(manual) {', start);
assert.ok(start >= 0 && end > start, 'production differ function markers must exist');
const differSource = source.slice(start, end).trim();

const canon = value => Array.isArray(value)
  ? '[' + value.map(item => canon(item) ?? 'null').join() + ']'
  : value && typeof value === 'object'
    ? '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canon(value[key])).join() + '}'
    : JSON.stringify(value);

const createDiffer = new Function('canon', differSource + '; return differ;');
const differ = createDiffer(canon);
const bundle = players => ({ players, clubs: [], season: {} });

test('numeric zero and string zero are treated as the same stable player ID', () => {
  const local = bundle([{ id: 0, name: 'Zero ID', position: 'CB' }]);
  const cloud = bundle([{ id: '0', name: 'Zero ID', position: 'CB' }]);
  assert.match(differ(local, cloud), /^Khác nhau: 0 cầu thủ, 0 CLB, mùa giải giống nhau\\.$/);
});

test('a changed player with ID zero is reported as one changed player', () => {
  const local = bundle([{ id: 0, name: 'Zero ID', position: 'CB' }]);
  const cloud = bundle([{ id: '0', name: 'Zero ID', position: 'ST' }]);
  assert.match(differ(local, cloud), /Khác nhau: 1 cầu thủ \(Zero ID\)/);
});

test('duplicate zero-valued IDs are not silently overwritten in the comparison map', () => {
  const local = bundle([
    { id: 0, name: 'Zero A', position: 'CB' },
    { id: 0, name: 'Zero B', position: 'LB' }
  ]);
  const cloud = bundle([
    { id: '0', name: 'Zero A', position: 'CB' },
    { id: '0', name: 'Zero B', position: 'RB' }
  ]);
  assert.match(differ(local, cloud), /Khác nhau: 1 cầu thủ \(Zero B\)/);
});
