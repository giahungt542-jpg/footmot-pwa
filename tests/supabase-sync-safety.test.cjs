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

test('first cloud save uses an insert-once compare-and-swap path when no head row exists', () => {
  const sql = read('supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql').toLowerCase();
  const missingRow = sql.indexOf('if not found then');
  const expectedGuard = sql.indexOf('if p_expected is not null then', missingRow);
  const insert = sql.indexOf('insert into public.footmot_data(owner_id, payload, updated_at)');
  const insertConflict = sql.indexOf('on conflict do nothing;', insert);
  const insertResultGuard = sql.indexOf('if not found then', insertConflict);

  assert.ok(missingRow >= 0);
  assert.ok(expectedGuard > missingRow,
    'a missing cloud head must reject a stale non-null expected revision');
  assert.ok(insert > expectedGuard,
    'the first row may be inserted only when the expected revision is null');
  assert.ok(insertConflict > insert,
    'concurrent first writers must use conflict-safe insert semantics');
  assert.ok(insertResultGuard > insertConflict,
    'a writer that loses the insert race must return no revision, not success');
  assert.ok(/if not found then\s+return null;\s+end if;/.test(sql), 'a losing first writer must return null');
});

test('existing cloud revisions generate a monotonic timestamp only after row lock and CAS validation', () => {
  const sql = read('supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql').toLowerCase();
  const rowLock = sql.indexOf('for update;');
  const revisionCheck = sql.indexOf('cur.updated_at is distinct from p_expected');
  const stamp = sql.indexOf('stamp := greatest(clock_timestamp(), cur.updated_at + interval \'1 microsecond\')');
  const backup = sql.indexOf('insert into public.footmot_backups');
  const update = sql.indexOf('update public.footmot_data');

  assert.ok(rowLock >= 0);
  assert.ok(revisionCheck > rowLock);
  assert.ok(stamp > revisionCheck,
    'timestamp must be assigned after the transaction acquires the row lock and verifies its expected revision');
  assert.ok(backup > stamp, 'the previous payload must be backed up before the row changes');
  assert.ok(update > backup, 'the compare-and-swap update must follow backup insertion');
});
