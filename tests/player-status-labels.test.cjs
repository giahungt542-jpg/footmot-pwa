'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('player status filters do not advertise age or OVR limits that the saved data does not enforce', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /<option value="Siêu sao">Siêu sao<\/option>/);
  assert.match(html, /<option value="Trụ cột">Trụ cột<\/option>/);
  assert.match(html, /<option value="Lão tướng">Lão tướng<\/option>/);
  assert.match(html, /<option value="Tân binh">Tân binh \/ Mới nổi<\/option>/);
  assert.doesNotMatch(html, /Siêu sao \(88[–-]90\)|Trụ cột \(23[–-]30t\)|Lão tướng \(30t\+\)|Tân binh \/ Mới nổi \(≤22t\)/);
});
