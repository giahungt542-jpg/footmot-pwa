'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Supabase diagnostic SQL remains read-only and inspects RLS and effective ACLs', () => {
  const sql = read('supabase/diagnostics/inspect-footmot-save.sql');
  const executable = sql.replace(/--[^\n]*/g, '').toLowerCase();

  assert.doesNotMatch(executable, /\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/,
    'diagnostic SQL must not mutate schema, permissions, or user data');
  assert.match(executable, /from pg_policies/);
  assert.match(executable, /relrowsecurity/);
  assert.match(executable, /aclexplode/);
  assert.match(executable, /pg_get_functiondef/);
  assert.match(executable, /footmot_data/);
  assert.match(executable, /footmot_backups/);
});

test('proposed footmot_save validates JSON container types before array-only operations', () => {
  const sql = read('supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql');
  const playerTypeCheck = sql.indexOf("if jsonb_typeof(p_payload->'players') is distinct from 'array' then");
  const playerLengthCheck = sql.indexOf("if jsonb_array_length(p_payload->'players') = 0 then");
  const clubTypeCheck = sql.indexOf("if jsonb_typeof(p_payload->'clubs') is distinct from 'array' then");

  assert.ok(playerTypeCheck >= 0, 'players must be verified as an array');
  assert.ok(playerLengthCheck > playerTypeCheck, 'players length is checked only after its type');
  assert.ok(clubTypeCheck > playerLengthCheck, 'clubs must be verified as an array');
  assert.doesNotMatch(sql, /jsonb_typeof\(p_payload->'players'\)[\s\S]{0,180}or\s+jsonb_array_length/i,
    'do not combine type and array-length checks in one OR expression');
});

test('proposed footmot_save preserves authenticated ownership and compare-and-swap ordering', () => {
  const sql = read('supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql').toLowerCase();
  const authCheck = sql.indexOf('if auth.uid() is null then');
  const rowLock = sql.indexOf('for update;');
  const expectedRevision = sql.indexOf('cur.updated_at is distinct from p_expected');
  const timestamp = sql.indexOf('stamp := greatest(clock_timestamp()');
  const backup = sql.indexOf('insert into public.footmot_backups');
  const update = sql.indexOf('update public.footmot_data');

  assert.ok(authCheck >= 0);
  assert.ok(rowLock > authCheck, 'the owner-scoped row must be locked after authentication');
  assert.ok(expectedRevision > rowLock, 'expected revision must be checked after acquiring the row lock');
  assert.ok(timestamp > expectedRevision, 'new revision timestamp must be generated after the CAS check');
  assert.ok(backup > timestamp, 'the previous payload must be backed up before update');
  assert.ok(update > backup, 'the data row must update only after backup insertion');
  assert.match(sql, /where owner_id = auth\.uid\(\)/);
  assert.doesNotMatch(sql, /security\s+definer/i, 'proposal must not elevate RPC privileges');
  assert.match(sql, /returns timestamp with time zone/);
});

test('proposed RPC explicitly rejects unauthenticated and malformed payloads', () => {
  const sql = read('supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql').toLowerCase();
  assert.match(sql, /if auth\.uid\(\) is null then/);
  assert.match(sql, /jsonb_typeof\(p_payload->'players'\) is distinct from 'array'/);
  assert.match(sql, /jsonb_array_length\(p_payload->'players'\) = 0/);
  assert.match(sql, /jsonb_typeof\(p_payload->'clubs'\) is distinct from 'array'/);
});
