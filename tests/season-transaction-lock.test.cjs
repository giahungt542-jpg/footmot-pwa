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

test('season transaction gate is exclusive, restores inert state and permits a later retry', async () => {
  const start = source.indexOf('let activeSeasonMutation = null;');
  const end = source.indexOf('let phaseAdvanceBusy = false;', start);
  assert.ok(start >= 0 && end > start, 'season transaction gate source must exist');
  const gateSource = source.slice(start, end);

  const originalPage = { inert: false };
  const alreadyInert = { inert: true };
  const syncDecision = { id: 'syncAsk', style: { cssText: 'z-index:500' }, inert: false };
  const appDecision = { style: {}, inert: false, querySelector: selector => selector === '[role="dialog"]' ? {} : null };
  const liveCard = { style: { cssText: 'z-index:9998' }, inert: false };
  const children = [originalPage, alreadyInert, syncDecision, appDecision, liveCard];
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

  assert.equal(await context.begin('league-phase', 'Simulate phase'), true);
  assert.equal(children.length, 6);
  assert.equal(originalPage.inert, true, 'existing app UI must be inert while the transaction is active');
  assert.equal(alreadyInert.inert, true, 'pre-existing inert state must remain intact');
  assert.equal(children[5].id, 'seasonMutationLock');
  assert.equal(children[5].attributes.role, 'status');
  assert.equal(syncDecision.inert, false, 'an active sync decision must remain interactive');
  assert.equal(appDecision.inert, false, 'an active application confirmation must remain interactive');
  assert.equal(liveCard.inert, false, 'an active prediction card must remain interactive');
  assert.equal(focused, true);

  assert.equal(await context.begin('standings-reset', 'Reset standings'), false);
  assert.equal(children.length, 6, 'a competing transaction must not create a second lock');
  assert.equal(warnings.length, 1);

  assert.equal(context.end('wrong-owner'), false, 'a different workflow cannot release the active lock');
  assert.equal(children.length, 6);
  assert.equal(context.end('league-phase'), true);
  assert.equal(children.length, 5);
  assert.equal(originalPage.inert, false, 'the original interactive state must be restored');
  assert.equal(alreadyInert.inert, true, 'elements already inert must remain inert');

  assert.equal(await context.begin('standings-reset', 'Retry reset'), true, 'the gate must be reusable after release');
  assert.equal(context.end('standings-reset'), true);
  assert.equal(children.length, 5);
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
    const acquire = fn.indexOf(`await beginSeasonMutation('${owner}'`);
    const nextAwait = fn.indexOf('await ', acquire + 1);
    assert.ok(acquire >= 0, name + ' must enter and await the shared lock');
    assert.ok(nextAwait < 0 || acquire < nextAwait, name + ' must acquire the lock before its next awaited action');
    assert.ok(fn.includes(`endSeasonMutation('${owner}')`), name + ' must release its own lock');
    assert.match(fn, /finally\s*\{/m, name + ' must release on confirmation cancellation and exceptions');
  }
});


function makeLockDom() {
  const children = [{ inert: false }];
  const body = {
    children,
    appendChild(element) { children.push(element); element.parentNode = body; }
  };
  const document = {
    body,
    createElement(tag) {
      return {
        tagName: tag,
        style: {},
        setAttribute() {},
        focus() {},
        remove() {
          const index = children.indexOf(this);
          if (index >= 0) children.splice(index, 1);
        }
      };
    }
  };
  return { document, children, pageRoot: children[0] };
}

test('standings-reset confirmation cancellation and save failure both release the UI lock', async () => {
  const gateStart = source.indexOf('let activeSeasonMutation = null;');
  const gateEnd = source.indexOf('let phaseAdvanceBusy = false;', gateStart);
  assert.ok(gateStart >= 0 && gateEnd > gateStart);
  const gate = source.slice(gateStart, gateEnd);
  const reset = section('async function resetStandingsZero() {', '\n/* ============================================================\n   SEASON SUMMARY');

  // First confirmation cancellation: no season state may be changed.
  const cancelledDom = makeLockDom();
  const cancelledContext = {
    ...cancelledDom,
    escapeAttr: String,
    console,
    SEASON: { standings: {} },
    managerCareerBlockAction: () => false,
    blockedInSandbox: () => false,
    askConfirm: async () => false,
    alert: () => {},
    renderSeason: () => {}
  };
  vm.runInNewContext(gate + reset + '\nthis.runReset = resetStandingsZero;', cancelledContext);
  await cancelledContext.runReset();
  assert.equal(cancelledDom.children.length, 1);
  assert.equal(cancelledDom.pageRoot.inert, false);

  // A durable-write failure follows the production rollback path and must
  // still release the lock even if the rollback save also fails.
  const failedDom = makeLockDom();
  const originalSeason = {
    seasonId: '2035/36',
    standings: { EPL: [{ rank: 1, club: 'Alpha', played: 1, win: 1, draw: 0, loss: 0, gf: 1, ga: 0, form: ['W'] }] },
    matchHistory: [{ id: 'match-1' }],
    appliedMatchStatIds: { 'match-1': true },
    ghostHistory: [],
    playerSeasonStats: { p1: { matches: 1, goals: 1 } }
  };
  let saves = 0;
  const failedContext = {
    ...failedDom,
    escapeAttr: String,
    console,
    SEASON: originalSeason,
    CLUBS: [{ name: 'Alpha', h2h: [{ season: '2035/36' }] }],
    managerCareerBlockAction: () => false,
    blockedInSandbox: () => false,
    askConfirm: async () => true,
    cloneFootmotValue: value => value == null ? value : JSON.parse(JSON.stringify(value)),
    saveData: async () => { saves++; throw new Error('injected durable write failure'); },
    renderSeason: () => {},
    alert: () => {}
  };
  vm.runInNewContext(gate + reset + '\nthis.runReset = resetStandingsZero;', failedContext);
  await failedContext.runReset();
  assert.equal(saves, 2, 'commit failure must attempt to persist the rollback');
  assert.equal(failedContext.SEASON.matchHistory.length, 1, 'the pre-reset season snapshot must be restored');
  assert.equal(failedContext.SEASON.playerSeasonStats.p1.goals, 1);
  assert.equal(failedDom.children.length, 1);
  assert.equal(failedDom.pageRoot.inert, false);
});


test('season transaction gate releases cleanly when the active-edit drain refuses to complete', async () => {
  const start = source.indexOf('let activeSeasonMutation = null;');
  const end = source.indexOf('let phaseAdvanceBusy = false;', start);
  assert.ok(start >= 0 && end > start);
  const gate = source.slice(start, end);
  const dom = makeLockDom();
  const alerts = [];
  const context = {
    ...dom,
    escapeAttr: String,
    console,
    window: {
      __footmotWaitForMutationWorkflows: async ownCount => {
        assert.equal(ownCount, 1);
        return false;
      },
      alert: message => alerts.push(message)
    }
  };
  vm.runInNewContext(gate + '\nthis.begin = beginSeasonMutation;', context);
  assert.equal(await context.begin('league-phase', 'Wait for ongoing edits'), false);
  assert.equal(dom.children.length, 1, 'failed drain must remove the status overlay');
  assert.equal(dom.pageRoot.inert, false, 'failed drain must restore the app UI');
  assert.equal(alerts.length, 1, 'the user should be told the operation was cancelled safely');
});

test('season lock stays held while an earlier edit drains and then releases normally', async () => {
  const start = source.indexOf('let activeSeasonMutation = null;');
  const end = source.indexOf('let phaseAdvanceBusy = false;', start);
  assert.ok(start >= 0 && end > start);
  const gate = source.slice(start, end);
  const dom = makeLockDom();
  let releaseDrain;
  let drainStarted = false;
  const pendingDrain = new Promise(resolve => { releaseDrain = resolve; });
  const context = {
    ...dom,
    escapeAttr: String,
    console,
    window: {
      __footmotWaitForMutationWorkflows: async ownCount => {
        assert.equal(ownCount, 1);
        drainStarted = true;
        return pendingDrain;
      },
      alert: () => {}
    }
  };
  vm.runInNewContext(gate + '\nthis.begin = beginSeasonMutation; this.end = endSeasonMutation;', context);
  const beginPromise = context.begin('season-close', 'Wait for an earlier edit');
  assert.equal(drainStarted, true, 'the gate must ask the sync tracker to drain earlier edits');
  assert.equal(dom.children.length, 2, 'the lock overlay must stay visible while waiting');
  assert.equal(dom.pageRoot.inert, true, 'the normal app UI must remain blocked while waiting');
  releaseDrain(true);
  assert.equal(await beginPromise, true);
  assert.equal(context.end('season-close'), true);
  assert.equal(dom.children.length, 1);
  assert.equal(dom.pageRoot.inert, false);
});

test('sync mutation drain waits for another tracked workflow but not the current season workflow', async () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  const start = syncSource.indexOf('let activeMutationWorkflows = 0;');
  const end = syncSource.indexOf('\n\n  // Global async entry points', start);
  const helperStart = syncSource.indexOf('window.__footmotWaitForMutationWorkflows = async function');
  const helperEnd = syncSource.indexOf('\n\n  try {', helperStart);
  assert.ok(start >= 0 && end > start, 'the production tracker block must be extractable');
  assert.ok(helperStart > end && helperEnd > helperStart, 'the production drain function must be extractable');
  const tracker = syncSource.slice(start, end);
  const drainHelper = syncSource.slice(helperStart, helperEnd);
  const context = {
    window: {},
    status: () => {},
    console,
    Date,
    Promise,
    setTimeout
  };
  vm.runInNewContext(tracker + drainHelper + `
    let finishEdit;
    window.editWorkflow = () => new Promise(resolve => { finishEdit = resolve; });
    window.seasonWorkflow = async () => window.__footmotWaitForMutationWorkflows(1);
    trackMutationWorkflow(window, 'editWorkflow');
    trackMutationWorkflow(window, 'seasonWorkflow');
    this.startEdit = () => window.editWorkflow();
    this.startSeason = () => window.seasonWorkflow();
    this.finishEdit = () => finishEdit();
  `, context);

  const editPromise = context.startEdit();
  let seasonResult = null;
  const seasonPromise = context.startSeason().then(value => { seasonResult = value; });
  await Promise.resolve();
  assert.equal(seasonResult, null, 'season transaction must wait while another edit remains active');
  context.finishEdit();
  await Promise.all([editPromise, seasonPromise]);
  assert.equal(seasonResult, true, 'season transaction proceeds after the earlier edit settles');
});

test('sync mutation tracker exposes a bounded drain for already-running workflows', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', 'footmot-sync.js'), 'utf8');
  assert.match(syncSource, /window\.__footmotWaitForMutationWorkflows\s*=\s*async function/);
  assert.match(syncSource, /while \(activeMutationWorkflows > ownCount && Date\.now\(\) < deadline\)/);
  assert.match(syncSource, /return activeMutationWorkflows <= ownCount/);
});

test('existing per-workflow busy guards remain in place alongside the shared lock', () => {
  const phase = section('async function advancePhase() {', '\nfunction renderPhaseBar');
  const close = section('async function confirmCloseSeason() {', '\n/* ============================================================\n   TRAITS SYSTEM');
  const knockout = section('async function simulateBracketMatch(round, idx) {', '\n// Tổng tỉ số');
  assert.match(phase, /if \(phaseAdvanceBusy\) return/);
  assert.match(close, /if \(closeSeasonBusy\) return/);
  assert.match(knockout, /if \(bracketSimulationBusy\) return/);
});
