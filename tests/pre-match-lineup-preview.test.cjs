'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('pre-match preview uses the same saved-XI selection and current availability as the match engines', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(source, /function openPreMatchLineup\(homeClub, awayClub/);
  assert.match(source, /getClubAvailablePool\(homeClub\)/);
  assert.match(source, /getClubAvailablePool\(awayClub\)/);
  assert.match(source, /getClubMatchLineup\(homeClub, homePool\.available\)/);
  assert.match(source, /getClubMatchLineup\(awayClub, awayPool\.available\)/);
  assert.match(source, /function openLeagueRoundLineups\(\)/);
  assert.match(source, /openPreMatchLineup/);
  assert.match(source, /ĐỘI HÌNH XUẤT PHÁT DỰ KIẾN/);
  assert.match(source, /11 cầu thủ dự kiến đá chính/);
  assert.match(source, /👥 Đội hình vòng tới/);
});

test('pre-match preview reports formation, starting XI, bench and unavailable players', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(source, /lineup\?\.formation/);
  assert.match(source, /lineup\?\.starters/);
  assert.match(source, /lineup\?\.bench/);
  assert.match(source, /availablePool\?\.unavailable/);
  assert.match(source, /THỦ MÔN/);
  assert.match(source, /HÀNG THỦ/);
  assert.match(source, /TUYẾN GIỮA/);
  assert.match(source, /HÀNG CÔNG/);
});
