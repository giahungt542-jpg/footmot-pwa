'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
const start = source.indexOf('  // Supabase PKCE stores one pending verifier');
const end = source.indexOf('  pill.onclick = async () => {', start);
assert.ok(start >= 0 && end > start, 'production login function markers must exist');
const loginSource = source.slice(start, end).trim();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function harness() {
  const firstCallback = deferred();
  const state = { oauthCalls: 0, callbackCalls: 0, exchanges: [], alerts: [], statuses: [] };
  const db = {
    auth: {
      signInWithOAuth: async () => {
        state.oauthCalls++;
        return { data: { url: 'https://supabase.example/auth/v1/authorize' }, error: null };
      },
      exchangeCodeForSession: async code => {
        state.exchanges.push(code);
        return { data: { session: true }, error: null };
      }
    }
  };
  const window = {
    footmotAuth: {
      login: async () => {
        state.callbackCalls++;
        return state.callbackCalls === 1 ? firstCallback.promise : 'retry-auth-code';
      }
    }
  };
  const login = new Function(
    'isPC', 'db', 'window', 'location', 'status', 'alert',
    loginSource + '; return login;'
  )(
    true,
    db,
    window,
    { origin: 'file://', pathname: '/index.html' },
    value => state.statuses.push(value),
    value => state.alerts.push(value)
  );
  return { login, firstCallback, state };
}

test('desktop login ignores duplicate clicks while a PKCE callback is pending and allows retry after failure', async () => {
  const h = harness();

  const firstAttempt = h.login();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.oauthCalls, 1);
  assert.equal(h.state.callbackCalls, 1);

  await h.login();
  assert.equal(h.state.oauthCalls, 1, 'a duplicate click must not start a second PKCE flow');
  assert.equal(h.state.callbackCalls, 1, 'a duplicate click must not replace the pending loopback flow');

  h.firstCallback.reject(new Error('User cancelled'));
  await firstAttempt;
  assert.deepEqual(h.state.alerts, ['Đăng nhập lỗi: User cancelled']);

  await h.login();
  assert.equal(h.state.oauthCalls, 2, 'a new attempt must be allowed after the previous attempt settles');
  assert.equal(h.state.callbackCalls, 2);
  assert.deepEqual(h.state.exchanges, ['retry-auth-code']);
});
