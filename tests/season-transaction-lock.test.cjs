'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'transaction source markers must exist');
  return source.slice(start, end);
}

test('season transaction gate is exclusive, restores inert state and permits a later retry', () => {
  const start = source.indexOf('let activeSeasonMutation = null;');
  const end = source.indexOf('let phaseAdvanceBusy = false;', start);
  assert.ok(start >= 0 && end > start, 'season transaction gate source must exist');
  const gateSource = source.slice(start, end);

  const originalPage = { inert: false };
  const alreadyInert = { inert: true };
  const children = [originalPage, alreadyInert];
  const warnings = [];
  let focused = false;

  const body = {
    children,
    appendChild(element) {
      children.push(element);
      element.parentNode = body;
    }
  };
  const document = {
    body,
    createElement(tag) {
      return {
        tagName: tag,
        style: {},
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        focus() { focused = true; },
        remove() {
          const index = children.indexOf(this);
          if (index >= 0) children.splice(index, 1);
        }
      };
    }
  };
  const context = {
    document,
    escapeAttr: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    console: { warn: (...args) => warnings.push(args) }
  };

  vm.runInNewContext(
    gateSource + '\nthis.begin = beginSeasonMutation; this.end = endSeasonMutation;',
    context
  );

  assert.equal(context.begin('league-phase', 'Simulate phase'), true);
  assert.equal(children.length, 3);
  assert.equal(originalPage.inert, true, 'existing app UI must be inert while the transaction is active');
  assert.equal(alreadyInert.inert, true, 'pre-existing inert state must remain intact');
  assert.equal(children[2].id, 'seasonMutationLock');
  assert.equal(children[2].attributes.role, 'status');
  assert.equal(focused, true);

  assert.equal(context.begin('standings-reset', 'Reset standings'), false);
  assert.equal(children.length, 3, 'a competing transaction must not create a second lock');
  assert.equal(warnings.length, 1);

  assert.equal(context.end('wrong-owner'), false, 'a different workflow cannot release the active lock');
  assert.equal(children.length, 3);
  assert.equal(context.end('league-phase'), true);
  assert.equal(children.length, 2);
  assert.equal(originalPage.inert, false, 'the original interactive state must be restored');
  assert.equal(alreadyInert.inert, true, 'elements already inert must remain inert');

  assert.equal(context.begin('standings-reset', 'Retry reset'), true, 'the gate must be reusable after release');
  assert.equal(context.end('standings-reset'), true);
  assert.equal(children.length, 2);
});

test('all high-impact season workflows acquire the shared lock before awaiting and release it in finally', () => {
  const workflows = [
    ['league phase', section('async function advancePhase() {', '\nfunction renderPhaseBar'), 'league-phase'],
    ['standings reset', section('async function resetStandingsZero() {', '\n/* ============================================================\n   SEASON SUMMARY'), 'standings-reset'],
    ['season close', section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM'), 'season-close'],
    ['knockout simulation', section('async function simulateBracketMatch(round, idx) {', '\n// Tổng tỉ số'), 'knockout-match'],
    ['full data reset', section('async function resetDefaultData() {', '\n/* ============================================================\n   HELPERS'), 'default-reset'],
    ['offseason wrapper', section('const mkAdvanceOriginal = advancePhase;', '\nfunction uvOpen'), 'season-offseason']
  ];

  for (const [name, fn, owner] of workflows) {
    const acquire = fn.indexOf(`beginSeasonMutation('${owner}'`);
    const firstAwait = fn.indexOf('await ');
    assert.ok(acquire >= 0, name + ' must enter the shared lock');
    assert.ok(firstAwait < 0 || acquire < firstAwait, name + ' must acquire the lock before the first await');
    assert.ok(fn.includes(`endSeasonMutation('${owner}')`), name + ' must release its own lock');
    assert.match(fn, /finally\s*\{/m, name + ' must release on confirmation cancellation and exceptions');
  }
});

test('existing per-workflow busy guards remain in place alongside the shared lock', () => {
  const phase = section('async function advancePhase() {', '\nfunction renderPhaseBar');
  const close = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  const knockout = section('async function simulateBracketMatch(round, idx) {', '\n// Tổng tỉ số');
  assert.match(phase, /if \(phaseAdvanceBusy\) return/);
  assert.match(close, /if \(closeSeasonBusy\) return/);
  assert.match(knockout, /if \(bracketSimulationBusy\) return/);
});
