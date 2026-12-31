'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch (_) {
  // Local runs without the optional browser dependency skip this integration
  // test; CI installs Playwright and Chromium before invoking the suite.
}

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function createStaticServer() {
  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (_) {
      res.writeHead(400).end('Bad request');
      return;
    }
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(ROOT, relative);
    const rel = path.relative(ROOT, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.stat(file, (statError, stat) => {
      if (statError || !stat.isFile()) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(file).pipe(res);
    });
  });
}

test('Chromium boots the real PWA and persists renderer data across reload', {
  skip: chromium ? false : 'Playwright is installed in CI only'
}, async t => {
  const server = createStaticServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));

  const address = server.address();
  const origin = 'http://127.0.0.1:' + address.port;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  // Keep the smoke test deterministic and offline: serve only checked-in app
  // assets and deliberately block CDNs/auth endpoints.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return route.continue();
  });

  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    try {
      return typeof PLAYERS !== 'undefined' &&
        Array.isArray(PLAYERS) && PLAYERS.length > 0 &&
        Array.isArray(CLUBS) && CLUBS.length > 0 &&
        localStorage.getItem('footmot_v5_bundle') !== null;
    } catch (_) { return false; }
  }, undefined, { timeout: 20000 });

  const before = await page.evaluate(() => ({
    title: document.title,
    players: PLAYERS.length,
    clubs: CLUBS.length,
    hasElectronBridge: Boolean(window.footmot),
    hasNodeRequire: typeof window.require !== 'undefined',
    saved: JSON.parse(localStorage.getItem('footmot_v5_bundle'))
  }));
  assert.ok(before.title.includes('FOOTMOT'));
  assert.ok(before.players > 0);
  assert.ok(before.clubs > 0);
  assert.equal(before.hasElectronBridge, false);
  assert.equal(before.hasNodeRequire, false);
  assert.equal(before.saved.players.length, before.players);

  const createdName = 'Chromium UI Test Player';
  const countBefore = before.players;
  await page.locator('button[onclick="openPlayerModal()"]').click();
  await page.locator('#playerModal').waitFor({ state: 'visible' });
  await page.locator('#pm-name').fill(createdName);
  const club = await page.locator('#pm-club').inputValue();
  assert.ok(club, 'the player form should have a selected club');
  await page.locator('#pm-pos').selectOption('CM');
  await page.locator('#pm-nat').fill('Brazil');
  await page.locator('#playerModal button[onclick="savePlayer()"]').click();

  await page.waitForFunction(name => {
    const stored = JSON.parse(localStorage.getItem('footmot_v5_bundle') || 'null');
    return typeof PLAYERS !== 'undefined' &&
      PLAYERS.some(player => player.name === name) &&
      stored?.players?.some(player => player.name === name);
  }, createdName, { timeout: 20000 });

  const persisted = await page.evaluate(name => {
    const data = JSON.parse(localStorage.getItem('footmot_v5_bundle'));
    const player = data.players.find(item => item.name === name);
    return { player, count: data.players.length };
  }, createdName);
  assert.ok(persisted.player, 'the real player-save flow should write the new player');
  assert.equal(persisted.player.club, club);
  assert.equal(persisted.player.position.split('/')[0], 'CM');
  assert.equal(persisted.player.nationality, 'Brazil');
  assert.equal(persisted.count, countBefore + 1);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(name => {
    return typeof PLAYERS !== 'undefined' && PLAYERS.some(player => player.name === name);
  }, createdName, { timeout: 20000 });

  const after = await page.evaluate(name => ({
    player: PLAYERS.find(item => item.name === name),
    stored: JSON.parse(localStorage.getItem('footmot_v5_bundle')).players.find(item => item.name === name)
  }), createdName);
  assert.ok(after.player);
  assert.ok(after.stored);
  assert.equal(after.player.id, after.stored.id);
  assert.equal(after.player.name, createdName);

  // Return to the player directory before locating the newly-created card.
  // The app starts on its home view, so player cards are not mounted yet.
  await page.locator('button.tab[data-view="players"]').click();
  await page.locator('[data-pid]').filter({ hasText: createdName }).waitFor({ state: 'visible' });

  // Exercise the real player detail -> edit modal -> save flow as well.
  await page.locator('[data-pid]').filter({ hasText: createdName }).first().click();
  await page.locator('#overlay').waitFor({ state: 'visible' });
  await page.locator('#overlay-actions button').filter({ hasText: 'Sửa cầu thủ' }).click();
  await page.locator('#playerModal').waitFor({ state: 'visible' });
  const editedName = 'Chromium UI Edited Player';
  await page.locator('#pm-name').fill(editedName);
  await page.locator('#playerModal button[onclick="savePlayer()"]').click();

  await page.waitForFunction(name => {
    const stored = JSON.parse(localStorage.getItem('footmot_v5_bundle') || 'null');
    return PLAYERS.some(player => player.name === name) &&
      stored?.players?.some(player => player.name === name);
  }, editedName, { timeout: 20000 });
  const editCounts = await page.evaluate(({ oldName, newName }) => {
    const data = JSON.parse(localStorage.getItem('footmot_v5_bundle'));
    return {
      oldLive: PLAYERS.filter(player => player.name === oldName).length,
      newLive: PLAYERS.filter(player => player.name === newName).length,
      oldStored: data.players.filter(player => player.name === oldName).length,
      newStored: data.players.filter(player => player.name === newName).length
    };
  }, { oldName: createdName, newName: editedName });
  assert.deepEqual(editCounts, { oldLive: 0, newLive: 1, oldStored: 0, newStored: 1 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(name => PLAYERS.some(player => player.name === name), editedName, { timeout: 20000 });
  assert.equal(await page.evaluate(name => PLAYERS.find(player => player.name === name)?.name, editedName), editedName);

  // Exercise the real Operations Center route and confirm its read-only
  // modules load without mutating the football-data snapshot.
  const coreBeforeOperations = await page.evaluate(() => JSON.stringify({
    players: PLAYERS, clubs: CLUBS, season: SEASON
  }));
  await page.locator('button.tab[data-view="aiops"]').click();
  await page.waitForFunction(() =>
    typeof window.FOOTMOTRenderOperations === 'function' &&
    document.querySelectorAll('#ao-content .ao-panel').length >= 5
  , undefined, { timeout: 15000 });
  const operationsState = await page.evaluate(() => ({
    modules: {
      audit: Boolean(window.FOOTMOTOperationsCore),
      matchIntegrity: Boolean(window.FOOTMOTMatchIntegrity),
      matchEventEngine: Boolean(window.FOOTMOTMatchEventEngine),
      worldEvents: Boolean(window.FOOTMOTWorldEvents),
      worldIntelligence: Boolean(window.FOOTMOTWorldIntelligence),
      tasks: Boolean(window.FOOTMOTTasks),
      newsroom: Boolean(window.FOOTMOTNewsroom),
      assistantContext: Boolean(window.FOOTMOTAssistantContext),
      analytics: Boolean(window.FOOTMOTAnalytics),
      scoutTactics: Boolean(window.FOOTMOTScoutTactics)
    },
    headings: [...document.querySelectorAll('#ao-content .ao-panel h2')].map(node => node.textContent),
    coreSnapshot: JSON.stringify({ players: PLAYERS, clubs: CLUBS, season: SEASON })
  }));
  assert.ok(Object.values(operationsState.modules).every(Boolean), 'every read-only Operations Center module should load');
  assert.ok(operationsState.headings.some(text => text.includes('Data Audit')));
  assert.ok(operationsState.headings.some(text => text.includes('Match Integrity')));
  assert.ok(operationsState.headings.some(text => text.includes('World Intelligence')));
  assert.equal(operationsState.coreSnapshot, coreBeforeOperations, 'opening Operations Center must not mutate players, clubs or season data');
  // Exercise one real league phase in the isolated Chromium profile. This
  // covers the production match engine, standings, match-history ledger and
  // strict local persistence together, without touching any user data.
  const phaseSetup = await page.evaluate(() => {
    const league = Object.keys(SEASON.standings || {})[0];
    if (!league || !Array.isArray(SEASON.standings[league]) || !SEASON.standings[league].length) {
      throw new Error('The seed season must contain at least one populated league');
    }
    state.league = league;
    const rows = SEASON.standings[league];
    rows.forEach(row => {
      row.played = 0;
      row.win = 0;
      row.draw = 0;
      row.loss = 0;
      row.gf = 0;
      row.ga = 0;
      row.form = [];
    });
    SEASON.phaseByLeague ||= {};
    SEASON.phaseByLeague[league] = 1;
    SEASON.phaseSnap ||= {};
    delete SEASON.phaseSnap[`${league}|1`];
    if (SEASON.sched) delete SEASON.sched[league];
    return {
      league,
      rows: rows.length,
      beforeHistory: SEASON.matchHistory.filter(match => match.competition === league).length
    };
  });

  await page.evaluate(() => {
    window.__phaseSmokePromise = window.advancePhase();
  });
  const confirmDialog = page.locator('[role="dialog"]');
  await confirmDialog.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await confirmDialog.innerText(), /Mô phỏng Giai đoạn 1/);
  await confirmDialog.locator('button[data-v="1"]').click();

  await page.waitForFunction(() =>
    document.querySelector('[role="dialog"]')?.textContent?.includes('Đã mô phỏng GĐ1!')
  , undefined, { timeout: 45000 });
  await page.evaluate(() => window.__phaseSmokePromise);

  const phaseResult = await page.evaluate(({ league, beforeHistory }) => {
    const rows = SEASON.standings[league];
    const saved = JSON.parse(localStorage.getItem('footmot_v5_bundle') || 'null');
    const allMatches = SEASON.matchHistory.filter(match => match.competition === league);
    const newMatches = allMatches.slice(beforeHistory);
    const audits = newMatches.map(match => window.FOOTMOTMatchIntegrity.auditMatch(match));
    const issueCodes = new Set(audits.flatMap(report => report.issues.map(issue => issue.code)));
    const primaryCards = match => (match.events || [])
      .filter(event => event && (event.type === 'yellow' || (event.type === 'red' && !event.of)))
      .sort((a, b) => Number(a.minute) - Number(b.minute));
    const cardSpacingValid = newMatches.every(match => {
      const cards = primaryCards(match);
      return cards.every((event, index) =>
        index === 0 || Number(event.minute) - Number(cards[index - 1].minute) >= 2
      );
    });
    const cardBalanceValid = newMatches.every(match => {
      const cards = primaryCards(match);
      const homeCards = cards.filter(event => event.team === match.home || event.team === 'home').length;
      const awayCards = cards.filter(event => event.team === match.away || event.team === 'away').length;
      return Math.abs(homeCards - awayCards) <= 2;
    });
    return {
      phase: SEASON.phaseByLeague[league],
      played: rows.map(row => Number(row.played || 0)),
      newHistory: SEASON.matchHistory.filter(match => match.competition === league).length - beforeHistory,
      phaseSnapshot: Array.isArray(SEASON.phaseSnap[`${league}|1`]),
      savedPhase: saved?.season?.phaseByLeague?.[league],
      savedPlayed: saved?.season?.standings?.[league]?.map(row => Number(row.played || 0)),
      matchEngineAuditValid: audits.length > 0 && audits.every(report => report.valid),
      auditIssueDetails: audits.flatMap((report, index) => report.valid ? [] : [{
        matchId: newMatches[index]?.id,
        home: newMatches[index]?.home,
        away: newMatches[index]?.away,
        score: [newMatches[index]?.scoreHome, newMatches[index]?.scoreAway],
        issues: report.issues
      }]),
      cardSpacingValid,
      cardBalanceValid,
      noPostDismissalActions: ![
        'EVENT_AFTER_RED_CARD',
        'ASSIST_AFTER_RED_CARD',
        'SECOND_YELLOW_SEQUENCE_INVALID',
        'DUPLICATE_RED_CARD'
      ].some(code => issueCodes.has(code))
    };
  }, phaseSetup);
  assert.deepEqual(phaseResult.played, Array(phaseSetup.rows).fill(7));
  assert.ok(phaseResult.newHistory > 0, 'the actual match simulator should create real-club match history');
  assert.equal(phaseResult.phase, 2, 'a completed first phase should advance the league to phase two');
  assert.equal(phaseResult.phaseSnapshot, true);
  assert.equal(phaseResult.savedPhase, 2, 'the strict save should persist the next phase marker');
  assert.deepEqual(phaseResult.savedPlayed, Array(phaseSetup.rows).fill(7));
  assert.equal(phaseResult.matchEngineAuditValid, true, 'generated match scores and event logs should agree: ' + JSON.stringify(phaseResult.auditIssueDetails));
  assert.equal(phaseResult.cardSpacingValid, true, 'independent card incidents should not be consecutive-minute events');
  assert.equal(phaseResult.cardBalanceValid, true, 'card incidents should not be heavily concentrated on one team');
  assert.equal(phaseResult.noPostDismissalActions, true, 'dismissed players must not receive later goal or assist credit');

  // Close the phase-one success dialog before opening phase two; the app
  // intentionally allows only one active confirmation/result dialog at a time.
  await page.locator('[role="dialog"] button[data-v="1"]').click();
  await page.locator('[role="dialog"]').waitFor({ state: 'hidden', timeout: 10000 });

  // Continue the same isolated league through the second real phase, proving
  // the 7 -> 24 match boundary and durable next-phase transition.
  const phaseTwoSetup = await page.evaluate(({ league }) => ({
    league,
    beforeHistory: SEASON.matchHistory.filter(match => match.competition === league).length
  }), phaseSetup);
  await page.evaluate(() => {
    window.__phaseTwoSmokePromise = window.advancePhase();
  });
  await confirmDialog.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await confirmDialog.innerText(), /Mô phỏng Giai đoạn 2/);
  await confirmDialog.locator('button[data-v="1"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[role="dialog"]')?.textContent?.includes('Đã mô phỏng GĐ2!')
  , undefined, { timeout: 60000 });
  await page.evaluate(() => window.__phaseTwoSmokePromise);

  const phaseTwoResult = await page.evaluate(({ league, beforeHistory }) => {
    const rows = SEASON.standings[league];
    const saved = JSON.parse(localStorage.getItem('footmot_v5_bundle') || 'null');
    return {
      phase: SEASON.phaseByLeague[league],
      played: rows.map(row => Number(row.played || 0)),
      newHistory: SEASON.matchHistory.filter(match => match.competition === league).length - beforeHistory,
      phaseSnapshot: Array.isArray(SEASON.phaseSnap[`${league}|2`]),
      savedPhase: saved?.season?.phaseByLeague?.[league],
      savedPlayed: saved?.season?.standings?.[league]?.map(row => Number(row.played || 0))
    };
  }, phaseTwoSetup);
  assert.deepEqual(phaseTwoResult.played, Array(phaseSetup.rows).fill(24));
  assert.ok(phaseTwoResult.newHistory > 0, 'phase two should add real-club match history');
  assert.equal(phaseTwoResult.phase, 3, 'the second phase should advance the league to phase three');
  assert.equal(phaseTwoResult.phaseSnapshot, true);
  assert.equal(phaseTwoResult.savedPhase, 3, 'the strict save should persist the phase-three marker');
  assert.deepEqual(phaseTwoResult.savedPlayed, Array(phaseSetup.rows).fill(24));

  // Finish the same isolated league through the third phase and verify the
  // full 38-match season boundary, history ledger, snapshot and durable save.
  await page.locator('[role="dialog"] button[data-v="1"]').click();
  await page.locator('[role="dialog"]').waitFor({ state: 'hidden', timeout: 10000 });
  const phaseThreeSetup = await page.evaluate(({ league }) => ({
    league,
    beforeHistory: SEASON.matchHistory.filter(match => match.competition === league).length
  }), phaseSetup);
  await page.evaluate(() => {
    window.__phaseThreeSmokePromise = window.advancePhase();
  });
  await confirmDialog.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await confirmDialog.innerText(), /Mô phỏng Giai đoạn 3/);
  await confirmDialog.locator('button[data-v="1"]').click();
  await page.waitForFunction(() =>
    document.querySelector('[role="dialog"]')?.textContent?.includes('Đã mô phỏng GĐ3!')
  , undefined, { timeout: 90000 });
  await page.evaluate(() => window.__phaseThreeSmokePromise);

  const phaseThreeResult = await page.evaluate(({ league, beforeHistory }) => {
    const rows = SEASON.standings[league];
    const saved = JSON.parse(localStorage.getItem('footmot_v5_bundle') || 'null');
    return {
      phase: SEASON.phaseByLeague[league],
      played: rows.map(row => Number(row.played || 0)),
      newHistory: SEASON.matchHistory.filter(match => match.competition === league).length - beforeHistory,
      phaseSnapshot: Array.isArray(SEASON.phaseSnap[league + '|3']),
      savedPhase: saved?.season?.phaseByLeague?.[league],
      savedPlayed: saved?.season?.standings?.[league]?.map(row => Number(row.played || 0))
    };
  }, phaseThreeSetup);
  assert.deepEqual(phaseThreeResult.played, Array(phaseSetup.rows).fill(38));
  assert.ok(phaseThreeResult.newHistory > 0, 'phase three should add real-club match history');
  assert.equal(phaseThreeResult.phase, 4, 'the third phase should advance the league beyond the completed season');
  assert.equal(phaseThreeResult.phaseSnapshot, true);
  assert.equal(phaseThreeResult.savedPhase, 4, 'the strict save should persist the completed-season marker');
  assert.deepEqual(phaseThreeResult.savedPlayed, Array(phaseSetup.rows).fill(38));

  const knockoutEngineResult = await page.evaluate(() => {
    const league = Object.keys(SEASON.standings || {})[0];
    const seedMatch = SEASON.matchHistory.find(match => match.competition === league);
    if (!seedMatch) throw new Error('A completed league simulation should provide clubs for the knockout engine smoke test');
    const matches = Array.from({ length: 12 }, () =>
      simulateKnockoutMatch(seedMatch.home, seedMatch.away, 'Engine Smoke Cup', 'Tứ kết', { noET: true })
    );
    const reports = matches.map(match => window.FOOTMOTMatchIntegrity.auditMatch(match));
    const primaryCards = match => match.events.filter(event =>
      event.type === 'yellow' || (event.type === 'red' && !event.of)
    ).sort((a, b) => Number(a.minute) - Number(b.minute));
    const cardSpacingValid = matches.every(match => {
      const cards = primaryCards(match);
      return cards.every((event, index) => index === 0 ||
        Number(event.minute) - Number(cards[index - 1].minute) >= 2
      );
    });
    const cardBalanceValid = matches.every(match => {
      const cards = primaryCards(match);
      const home = cards.filter(event => event.team === 'home').length;
      const away = cards.filter(event => event.team === 'away').length;
      return Math.abs(home - away) <= 2;
    });
    const issueCodes = new Set(reports.flatMap(report => report.issues.map(issue => issue.code)));
    const disciplineEvents = [
      { type: 'red', team: 'home', playerId: 'smoke-red', minute: 30 },
      { type: 'goal', team: 'home', playerId: 'smoke-home-scorer', scorerId: 'smoke-home-scorer', scorer: 'Home scorer', minute: 50 }
    ];
    const redCardProfile = window.FOOTMOTMatchEventEngine.applyRedCardTacticalEffects(disciplineEvents, {
      homeTeam: 'home',
      awayTeam: 'away',
      homePlayers: [{ id: 'smoke-red', name: 'Dismissed player', position: 'CB' }, { id: 'smoke-home-scorer', name: 'Home scorer', position: 'ST' }],
      awayPlayers: [{ id: 'smoke-away-scorer', name: 'Away scorer', position: 'ST' }, { id: 'smoke-away-assist', name: 'Away assist', position: 'CAM' }],
      maxMinute: 90,
      random: () => 0,
      pickScorer: pool => pool[0],
      pickAssister: pool => pool[0]
    });
    const generatedAwayGoals = disciplineEvents.filter(event => event.type === 'goal' && event.team === 'away');
    return {
      matches: matches.length,
      redCardEffectsValid: redCardProfile.tacticalShifts.length === 1 &&
        redCardProfile.tacticalShifts[0].to === 'counter' &&
        redCardProfile.effects.home.attackFactor < 1 &&
        redCardProfile.effects.away.pressureFactor > 1 &&
        redCardProfile.effects.away.chanceFactor > 1 &&
        disciplineEvents.some(event => event.type === 'chance' && event.team === 'home') &&
        generatedAwayGoals.length > 0 &&
        generatedAwayGoals.some(event => Boolean(event.assistId)),
      validMatchLogs: reports.every(report => report.valid),
      cardSpacingValid,
      cardBalanceValid,
      disciplineValid: ![
        'EVENT_AFTER_RED_CARD',
        'ASSIST_AFTER_RED_CARD',
        'SECOND_YELLOW_SEQUENCE_INVALID',
        'DUPLICATE_RED_CARD'
      ].some(code => issueCodes.has(code))
    };
  });
  assert.equal(knockoutEngineResult.matches, 12);
  assert.equal(knockoutEngineResult.redCardEffectsValid, true, 'a red card should trigger a low block and create pressure/assist benefits for the opponent');
  assert.equal(knockoutEngineResult.validMatchLogs, true, 'knockout score, event and penalty records should be consistent');
  assert.equal(knockoutEngineResult.cardSpacingValid, true, 'knockout card incidents should have a reasonable time gap');
  assert.equal(knockoutEngineResult.cardBalanceValid, true, 'knockout cards should be distributed between teams');
  assert.equal(knockoutEngineResult.disciplineValid, true, 'knockout dismissals should prevent later player actions');

  await page.locator('[role="dialog"] button[data-v="1"]').click();
  assert.deepEqual(pageErrors, [], 'the real app page should not throw uncaught JavaScript errors');
  await context.close();
});


test('player stat ledgers preserve numeric and prototype-like IDs across league, cup and career totals', {
  skip: chromium ? false : 'Playwright is installed in CI only'
}, async t => {
  const server = createStaticServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));

  const address = server.address();
  const origin = 'http://127.0.0.1:' + address.port;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return route.continue();
  });
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() =>
    Array.isArray(PLAYERS) && PLAYERS.length > 0 &&
    typeof applyDetailToPlayerStats === 'function' &&
    typeof updateCupStats === 'function'
  , undefined, { timeout: 20000 });

  const result = await page.evaluate(() => {
    const previousPlayers = PLAYERS;
    const previousSeason = SEASON;
    try {
      PLAYERS = [
        { id:0, name:'Numeric Zero', club:'North FC', matches:10, goals:4, assists:2 },
        { id:'__proto__', name:'Prototype Player', club:'North FC', matches:5, goals:1, assists:1 }
      ];
      SEASON = {
        playerSeasonStats:Object.create(null),
        cupStats:Object.create(null),
        cupStatLedger:Object.create(null),
        brackets:{},
        matchHistory:[],
        cupCareerDone:true
      };

      const leagueMatch = {
        id:'league-ledger-zero',
        ratings:JSON.parse('{"0":8,"__proto__":7}'),
        events:[
          { type:'goal', playerId:0, team:'home' },
          { type:'goal', scorerId:'__proto__', assistId:0, team:'home' },
          { type:'yellow', playerId:0, team:'home' }
        ]
      };
      const leagueApplied = applyDetailToPlayerStats(leagueMatch);
      const leagueDuplicate = applyDetailToPlayerStats(leagueMatch);
      const leagueZero = getSeasonPlayerStats(0);
      const leaguePrototype = getSeasonPlayerStats('__proto__');

      const cupMatch = {
        id:'__proto__',
        ratings:JSON.parse('{"0":9,"__proto__":8}'),
        events:[
          { type:'goal', scorerId:0, assistId:'__proto__', team:'home' },
          { type:'yellow', playerId:0, team:'home' }
        ]
      };
      const cupApplied = updateCupStats('Smoke Cup', cupMatch, 1);
      const cupDuplicate = updateCupStats('Smoke Cup', cupMatch, 1);
      const cupBeforeReverse = JSON.parse(JSON.stringify(SEASON.cupStats['Smoke Cup']));
      const cupPrototypeRow = Object.entries(cupBeforeReverse).find(([pid]) => pid === '__proto__')?.[1] || null;
      const careerBeforeReverse = PLAYERS.map(player => ({
        id:player.id, matches:player.matches, goals:player.goals, assists:player.assists
      }));
      const cupLedgerHasSpecialId = Object.prototype.hasOwnProperty.call(
        SEASON.cupStatLedger['Smoke Cup'], '__proto__'
      );
      const cupReversed = updateCupStats('Smoke Cup', cupMatch, -1);
      const cupDuplicateReverse = updateCupStats('Smoke Cup', cupMatch, -1);
      const cupAfterReverse = Object.entries(SEASON.cupStats['Smoke Cup']);
      const careerAfterReverse = PLAYERS.map(player => ({
        id:player.id, matches:player.matches, goals:player.goals, assists:player.assists
      }));

      delete SEASON.playerSeasonStats['0'];
      const availabilityJournal = {
        version:1,
        changes:[{
          playerId:0,
          existedBefore:false,
          before:{ injured:0, suspended:0, hasInjured:false, hasSuspended:false },
          after:{ injured:0, suspended:1, hasInjured:false, hasSuspended:true }
        }]
      };
      const availabilityChange = availabilityJournal.changes[0];
      const availabilityCurrent = readAvailability(0);
      const availabilityExpected = {
        exists:Boolean(availabilityChange.existedBefore),
        injured:Number(availabilityChange.before?.injured || 0),
        suspended:Number(availabilityChange.before?.suspended || 0),
        hasInjured:availabilityChange.before?.hasInjured,
        hasSuspended:availabilityChange.before?.hasSuspended,
        journalVersion:availabilityJournal.version,
        changesIsArray:Array.isArray(availabilityJournal.changes),
        playerIdKey:footmotPlayerIdKey(availabilityChange.playerId)
      };
      const availabilityDebug = {
        current:availabilityCurrent,
        expected:availabilityExpected,
        ownRow:footmotHasOwn(SEASON.playerSeasonStats, '0'),
        changeCount:availabilityJournal.changes.length,
        functionSource:applyKnockoutAvailability.toString()
      };
      // The production API accepts a match detail containing its availabilityJournal.
      const availabilityDetail = { availabilityJournal };
      const availabilityApplied = applyKnockoutAvailability(availabilityDetail, 'forward');
      const availabilityAfterApply = getSeasonPlayerStats(0).suspended;
      const availabilityReversed = applyKnockoutAvailability(availabilityDetail, 'reverse');
      const availabilityRowRemoved = !Object.prototype.hasOwnProperty.call(SEASON.playerSeasonStats, '0');

      SEASON = {
        brackets:{},
        cupStats:JSON.parse('{"Legacy Cup":{"0":{"matches":2,"goals":1,"assists":1},"__proto__":{"matches":1,"goals":0,"assists":2}}}'),
        cupCareerDone:false
      };
      const backfillFirst = backfillCupCareer();
      const backfillSecond = backfillCupCareer();
      const careerAfterBackfill = PLAYERS.map(player => ({
        id:player.id, matches:player.matches, goals:player.goals, assists:player.assists
      }));

      return {
        leagueApplied, leagueDuplicate,
        leagueZero:{
          matches:leagueZero.matches, goals:leagueZero.goals,
          assists:leagueZero.assists, yellowCards:leagueZero.yellowCards
        },
        leaguePrototype:{matches:leaguePrototype.matches,goals:leaguePrototype.goals},
        cupApplied,cupDuplicate,cupBeforeReverse,cupPrototypeRow,cupLedgerHasSpecialId,
        cupReversed,cupDuplicateReverse,cupAfterReverse,
        careerBeforeReverse,careerAfterReverse,
        availabilityApplied,availabilityAfterApply,availabilityReversed,availabilityRowRemoved,availabilityDebug,
        backfillFirst,backfillSecond,careerAfterBackfill,cupCareerDone:SEASON.cupCareerDone
      };
    } finally {
      PLAYERS = previousPlayers;
      SEASON = previousSeason;
    }
  });

  assert.equal(result.leagueApplied, true);
  assert.equal(result.leagueDuplicate, false, 'the match ledger must prevent a second application');
  assert.deepEqual(result.leagueZero, { matches:1, goals:1, assists:1, yellowCards:1 });
  assert.deepEqual(result.leaguePrototype, { matches:1, goals:1 });
  assert.equal(result.cupApplied, true);
  assert.equal(result.cupDuplicate, false, 'the cup ledger must prevent duplicate aggregate/career increments');
  assert.equal(result.cupLedgerHasSpecialId, true);
  assert.deepEqual(result.cupBeforeReverse['0'], {
    matches:1, goals:1, assists:0, yellow:1, red:0, ratings:[9]
  });
  assert.deepEqual(result.cupPrototypeRow, {
    matches:1, goals:0, assists:1, yellow:0, red:0, ratings:[8]
  });
  assert.equal(result.cupReversed, true);
  assert.equal(result.cupDuplicateReverse, false, 'a second reversal must not subtract career totals twice');
  assert.deepEqual(result.cupAfterReverse, []);
  assert.deepEqual(result.careerBeforeReverse, [
    { id:0, matches:11, goals:5, assists:2 },
    { id:'__proto__', matches:6, goals:1, assists:2 }
  ]);
  assert.deepEqual(result.careerAfterReverse, [
    { id:0, matches:10, goals:4, assists:2 },
    { id:'__proto__', matches:5, goals:1, assists:1 }
  ]);
  assert.equal(result.availabilityApplied, true, JSON.stringify(result.availabilityDebug));
  assert.equal(result.availabilityAfterApply, 1);
  assert.equal(result.availabilityReversed, true);
  assert.equal(result.availabilityRowRemoved, true);
  assert.equal(result.backfillFirst, true);
  assert.equal(result.backfillSecond, false);
  assert.deepEqual(result.careerAfterBackfill, [
    { id:0, matches:12, goals:5, assists:3 },
    { id:'__proto__', matches:6, goals:1, assists:3 }
  ]);
  assert.equal(result.cupCareerDone, true);
  await context.close();
});


test('PWA manifest and service worker install the shell for offline use', {
  skip: chromium ? false : 'Playwright is installed in CI only'
}, async t => {
  const server = createStaticServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));

  const address = server.address();
  const origin = 'http://127.0.0.1:' + address.port;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return route.continue();
  });

  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() =>
    Boolean(document.querySelector('link[rel="manifest"]')) &&
    'serviceWorker' in navigator
  , undefined, { timeout: 15000 });
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return Boolean(registration?.active);
  }, undefined, { timeout: 20000 });
  // The initial page installs the worker; reload once so this document is
  // served under the newly activated worker before checking offline requests.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 20000 });

  const installed = await page.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const manifestResponse = await fetch(manifestLink.href);
    const manifest = await manifestResponse.json();
    const cache = await caches.open('footmot-v6');
    const cachedPaths = (await cache.keys()).map(request => new URL(request.url).pathname);
    const workerResponse = await fetch('./sw.js');
    const workerText = await workerResponse.text();
    return {
      manifestName: manifest.name,
      manifestStartUrl: manifest.start_url,
      themeColor: document.querySelector('meta[name="theme-color"]')?.content,
      registeredScriptServed: workerResponse.ok && workerText.includes("const C='footmot-v6'"),
      localScriptPaths: [...document.querySelectorAll('script[src]')]
        .map(script => new URL(script.src, location.href))
        .filter(scriptUrl => scriptUrl.origin === location.origin)
        .map(scriptUrl => scriptUrl.pathname),
      cachedPaths
    };
  });
  assert.equal(installed.manifestName, 'FOOTMOT');
  assert.equal(installed.manifestStartUrl, './');
  assert.equal(installed.themeColor, '#070b10');
  assert.equal(installed.registeredScriptServed, true);
  const shellAssets = [
    'index.html', 'manifest.webmanifest', 'footmot-data.json', 'icon-192.png', 'icon-512.png',
    'footmot-sync.js',
    'ai/ai-operations-core.js', 'ai/ai-world-events.js', 'ai/ai-world-intelligence.js', 'ai/ai-world-news.js', 'ai/ai-world-news-storage.js',
    'ai/ai-assistant-context.js', 'ai/ai-analytics-engine.js', 'ai/ai-scout-tactical-analyst.js',
    'ai/ai-match-integrity.js', 'ai/ai-match-event-engine.js', 'ai/ai-operations-tasks.js', 'ai/ai-operations-ui.js'
  ];
  for (const asset of shellAssets) {
    assert.ok(installed.cachedPaths.some(pathname => pathname.endsWith('/' + asset)), asset + ' should be in the app-shell cache');
  }
  for (const scriptPath of installed.localScriptPaths) {
    assert.ok(installed.cachedPaths.includes(scriptPath),
      scriptPath + ' is a local script referenced by index.html and must be precached');
  }

  await context.setOffline(true);
  const offline = await page.evaluate(async () => {
    const [pageResponse, coreResponse, syncResponse, eventEngineResponse, newsStorageResponse, worldIntelligenceResponse] = await Promise.all([
      fetch('./index.html'),
      fetch('./ai/ai-operations-core.js'),
      fetch('./footmot-sync.js'),
      fetch('./ai/ai-match-event-engine.js'),
      fetch('./ai/ai-world-news-storage.js'),
      fetch('./ai/ai-world-intelligence.js')
    ]);
    const [html, core, sync, eventEngine, newsStorage, worldIntelligence] = await Promise.all([
      pageResponse.text(), coreResponse.text(), syncResponse.text(), eventEngineResponse.text(), newsStorageResponse.text(), worldIntelligenceResponse.text()
    ]);
    return {
      pageOk: pageResponse.ok,
      hasFootmotTitle: html.includes('<title>FOOTMOT'),
      coreOk: coreResponse.ok && core.includes('FOOTMOT'),
      syncOk: syncResponse.ok && sync.includes('footmot_save'),
      eventEngineOk: eventEngineResponse.ok && eventEngine.includes('chooseGoalScorer'),
      newsStorageOk: newsStorageResponse.ok && newsStorage.includes('footmot_ai_news_drafts_v1'),
      worldIntelligenceOk: worldIntelligenceResponse.ok && worldIntelligence.includes('FOOTMOTWorldIntelligence')
    };
  });
  assert.deepEqual(offline, {
    pageOk: true, hasFootmotTitle: true, coreOk: true, syncOk: true, eventEngineOk: true, newsStorageOk: true, worldIntelligenceOk: true
  });

  // Verify the entire app can cold-start from its cached shell with the
  // network still disabled, not merely that individual files are cached.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() =>
    typeof PLAYERS !== 'undefined' &&
    Array.isArray(PLAYERS) && PLAYERS.length > 0 &&
    Array.isArray(CLUBS) && CLUBS.length > 0
  , undefined, { timeout: 20000 });
  const offlineBoot = await page.evaluate(() => ({
    title: document.title,
    players: PLAYERS.length,
    clubs: CLUBS.length,
    hasPlayerTab: Boolean(document.querySelector('button.tab[data-view="players"]'))
  }));
  assert.ok(offlineBoot.title.includes('FOOTMOT'));
  assert.ok(offlineBoot.players > 0);
  assert.ok(offlineBoot.clubs > 0);
  assert.equal(offlineBoot.hasPlayerTab, true);

  await context.setOffline(false);
  assert.deepEqual(pageErrors, []);
  await context.close();
});
