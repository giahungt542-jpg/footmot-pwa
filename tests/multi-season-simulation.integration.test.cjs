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
  // CI installs Playwright and Chromium; local unit-only runs may omit them.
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
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) {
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

async function acceptConfirmation(page, expectedText) {
  const dialog = page.locator('[role="dialog"]').last();
  try {
    await dialog.waitFor({ state: 'visible', timeout: 20000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      seasonId: SEASON?.seasonId,
      league: state?.league,
      phase: SEASON?.phaseByLeague?.[state?.league],
      rows: (SEASON?.standings?.[state?.league] || []).slice(0, 3).map(row => ({
        club: row.club, played: row.played, win: row.win, draw: row.draw, loss: row.loss
      })),
      phaseAdvanceBusy,
      closeSeasonBusy,
      activeMutationOwner: activeSeasonMutation?.owner || null,
      mutationOverlay: Boolean(document.getElementById('seasonMutationLock')),
      sandbox: inSandbox(),
      sandboxReal: Boolean(SEASON?.sandboxReal),
      lastMutationDrain: window.__lastMutationDrain || null,
      testAlerts: window.__testAlerts || [],
      dialogs: [...document.querySelectorAll('[role="dialog"]')].map(node => node.innerText),
      pageTail: document.body.innerText.slice(-700)
    }));
    throw new Error('Expected confirmation dialog did not appear: ' + JSON.stringify(diagnostics) +
      ' / ' + (error?.message || 'timeout'));
  }
  const body = await dialog.innerText();
  if (expectedText) assert.match(body, expectedText);
  await dialog.locator('button[data-v="1"]').click();
}

async function simulateLeagueSeason(page, seasonLabel) {
  const leagues = await page.evaluate(() => Object.keys(SEASON.standings || {}));
  assert.equal(leagues.length, 5, 'the full five-league universe must be present');
  const results = [];
  for (const league of leagues) {
    for (const phase of [1, 2, 3]) {
      await page.evaluate(({ league, phase }) => {
        state.league = league;
        window.__multiSeasonPhasePromise = advancePhase();
      }, { league, phase });
      await acceptConfirmation(page, /Mô phỏng Giai đoạn/);
      await page.evaluate(() => window.__multiSeasonPhasePromise);
      await page.waitForFunction(() => !document.getElementById('seasonMutationLock'), undefined, { timeout: 15000 });
    }
    const result = await page.evaluate(league => {
      const rows = SEASON.standings[league] || [];
      return {
        league,
        teams: rows.length,
        played: rows.map(row => Number(row.played || 0)),
        complete: rows.length > 0 && rows.every(row =>
          Number(row.played || 0) === 38 &&
          Number(row.win || 0) + Number(row.draw || 0) + Number(row.loss || 0) === 38
        ),
        matches: SEASON.matchHistory.filter(match => match.competition === league).length,
        phase: SEASON.phaseByLeague[league]
      };
    }, league);
    assert.equal(result.complete, true,
      seasonLabel + ' ' + league + ' did not complete all 38 fixtures for every active club: ' + JSON.stringify(result));
    assert.equal(result.phase, 4);
    results.push(result);
  }
  return results;
}

async function closeSeason(page, expectedSeason) {
  await page.evaluate(() => {
    window.__multiSeasonClosePromise = confirmCloseSeason();
  });
  await acceptConfirmation(page, new RegExp('Chốt mùa ' + expectedSeason.replace('/', '\\/')));
  await page.evaluate(() => window.__multiSeasonClosePromise);
  await page.waitForFunction(() => !document.getElementById('seasonMutationLock'), undefined, { timeout: 15000 });
}

async function playCupCompetition(page, competition) {
  return page.evaluate(competition => {
    const bracket = SEASON.brackets?.[competition];
    if (!bracket || !Array.isArray(bracket.qf) || bracket.qf.length !== 4 ||
        !Array.isArray(bracket.sf) || bracket.sf.length !== 2 || !bracket.final) {
      throw new Error('Missing complete cup bracket: ' + competition);
    }
    const commit = detail => {
      if (!applyKnockoutAvailability(detail, 'forward')) {
        throw new Error('Could not commit staged availability for ' + competition + ' / ' + detail.id);
      }
      if (!updateCupStats(competition, detail, 1)) {
        throw new Error('Cup stat ledger rejected a new match: ' + competition + ' / ' + detail.id);
      }
    };
    const twoLeg = (node, roundLabel) => {
      if (!node.teamA || !node.teamB || node.teamA === node.teamB) {
        throw new Error('Invalid cup pairing in ' + competition + ' / ' + roundLabel);
      }
      const first = simulateKnockoutMatchStaged(
        node.teamA, node.teamB, competition, roundLabel, { noET: true }
      );
      commit(first);
      const second = simulateKnockoutMatchStaged(
        node.teamB, node.teamA, competition, roundLabel,
        { agg: [first.scoreAway, first.scoreHome] }
      );
      commit(second);
      if (second.winner !== node.teamA && second.winner !== node.teamB) {
        throw new Error('Two-leg tie did not produce a winner: ' + competition + ' / ' + roundLabel);
      }
      node.legs = [first, second];
      node.detail = second;
      node.winner = second.winner;
      return second.winner;
    };

    bracket.qf.forEach(node => twoLeg(node, 'Tứ kết'));
    bracket.sf.forEach((node, index) => {
      node.teamA = bracket.qf[index * 2].winner;
      node.teamB = bracket.qf[index * 2 + 1].winner;
      twoLeg(node, 'Bán kết');
    });
    bracket.final.teamA = bracket.sf[0].winner;
    bracket.final.teamB = bracket.sf[1].winner;
    if (!bracket.final.teamA || !bracket.final.teamB || bracket.final.teamA === bracket.final.teamB) {
      throw new Error('Invalid finalists in ' + competition);
    }
    const final = simulateKnockoutMatchStaged(
      bracket.final.teamA, bracket.final.teamB, competition, 'Chung kết', {}
    );
    commit(final);
    if (final.winner !== bracket.final.teamA && final.winner !== bracket.final.teamB) {
      throw new Error('Cup final did not produce a winner: ' + competition);
    }
    bracket.final.detail = final;
    bracket.final.winner = final.winner;

    const nodes = [...bracket.qf, ...bracket.sf, bracket.final];
    const matches = nodes.flatMap(node =>
      Array.isArray(node.legs) ? node.legs : node.detail ? [node.detail] : []
    );
    const ledger = SEASON.cupStatLedger?.[competition] || {};
    const audits = window.FOOTMOTMatchIntegrity.auditMany(matches);
    return {
      competition,
      winner: bracket.final.winner,
      matchCount: matches.length,
      ledgerCount: Object.keys(ledger).length,
      extraTimeMatches: matches.filter(match => match.aet).length,
      penaltyMatches: matches.filter(match => match.pens).length,
      integrity: { total: audits.total, invalid: audits.invalid },
      integrityIssues: audits.rows.filter(row => !row.valid).slice(0, 5),
      validShape: matches.length === 13 && Object.keys(ledger).length === 13
    };
  }, competition);
}

test('seeded multi-season simulation exercises all five leagues, both cups, rollover and off-season recruitment', {
  timeout: 14 * 60 * 1000,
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

  const runs = [];
  const seedPlans = [
    { seed: 0x20270101, seasons: 2 },
    { seed: 0x51a7e001, seasons: 1 }
  ];

  for (const plan of seedPlans) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const pageErrors = [];
    const browserConsole = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => browserConsole.push({ type: message.type(), text: message.text() }));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() =>
      typeof PLAYERS !== 'undefined' && PLAYERS.length > 0 &&
      Array.isArray(CLUBS) && CLUBS.length > 0 &&
      SEASON && Object.keys(SEASON.standings || {}).length === 5 &&
      localStorage.getItem('footmot_v5_bundle') !== null
    , undefined, { timeout: 20000 });

    const baseline = await page.evaluate(seed => {
      let stateValue = seed >>> 0;
      Math.random = () => {
        stateValue = (Math.imul(stateValue, 1664525) + 1013904223) >>> 0;
        return stateValue / 4294967296;
      };
      window.__testAlerts = [];
      window.alert = message => { window.__testAlerts.push(String(message)); };
      const originalDrain = window.__footmotWaitForMutationWorkflows;
      if (typeof originalDrain === 'function') {
        window.__footmotWaitForMutationWorkflows = async ownCount => {
          const result = await originalDrain(ownCount);
          window.__lastMutationDrain = { ownCount, result, at: Date.now() };
          return result;
        };
      }
      const playersBefore = PLAYERS.map(player => ({
        id: player.id, age: Number(player.age || 0),
        matches: Number(player.matches || 0),
        goals: Number(player.goals || 0),
        assists: Number(player.assists || 0),
        club: player.club
      }));
      const makeBracket = title => ({
        title,
        qf: Array.from({ length: 4 }, () => ({ teamA: null, teamB: null, winner: null })),
        sf: Array.from({ length: 2 }, () => ({ teamA: null, teamB: null, winner: null })),
        final: { teamA: null, teamB: null, winner: null }
      });
      SEASON.seasonId = '2033/34';
      SEASON.phaseByLeague = {};
      SEASON.phaseSnap = {};
      SEASON.sched = {};
      SEASON.matchHistory = [];
      SEASON.ghostHistory = [];
      SEASON.appliedMatchStatIds = {};
      SEASON.playerSeasonStats = {};
      SEASON.cupStats = {};
      SEASON.cupStatLedger = {};
      SEASON.history = [];
      SEASON.hall = { seasons: [], records: {} };
      SEASON.brackets = {
        'Champions League': makeBracket('Champions League'),
        'Global Club WC': makeBracket('Global Club WC'),
        'World Cup': makeBracket('World Cup')
      };
      delete SEASON.koSeason;
      delete SEASON.c1Season;
      delete SEASON.offseasonDue;
      delete SEASON.sandboxReal;
      for (const rows of Object.values(SEASON.standings)) {
        for (const row of rows) {
          row.played = row.win = row.draw = row.loss = row.gf = row.ga = 0;
          row.form = [];
        }
      }
      return {
        seed,
        seasonId: SEASON.seasonId,
        playerCount: PLAYERS.length,
        clubCount: CLUBS.length,
        leagues: Object.fromEntries(Object.entries(SEASON.standings).map(([league, rows]) => [league, rows.length])),
        playersBefore
      };
    }, plan.seed);

    const firstSeason = await simulateLeagueSeason(page, 'season 1');
    const seasonOneState = await page.evaluate(() => ({
      id: SEASON.seasonId,
      matchCount: SEASON.matchHistory.length,
      statRows: Object.keys(SEASON.playerSeasonStats || {}).length,
      generatedStatIds: Object.keys(SEASON.playerSeasonStats || {}).filter(id => String(id).startsWith('gen-')),
      generatedPlayers: PLAYERS.filter(player => String(player.id).startsWith('gen-')).length,
      matchIds: SEASON.matchHistory.map(match => match.id),
      allIdsUnique: new Set(SEASON.matchHistory.map(match => match.id)).size === SEASON.matchHistory.length,
      audits: window.FOOTMOTMatchIntegrity.auditMany(SEASON.matchHistory),
      cardCounts: SEASON.matchHistory.reduce((out, match) => {
        for (const event of match.events || []) {
          if (event.type === 'yellow') out.yellow++;
          if (event.type === 'red') out.red++;
          if (event.type === 'substitution') out.substitutions++;
          if (event.type === 'injury') out.injuries++;
        }
        return out;
      }, { yellow: 0, red: 0, substitutions: 0, injuries: 0 }),
      standingsValid: Object.values(SEASON.standings).every(rows => rows.every(row =>
        Number(row.played) === 38 &&
        Number(row.win) + Number(row.draw) + Number(row.loss) === 38 &&
        Number(row.gf) >= 0 && Number(row.ga) >= 0
      ))
    }));
    assert.equal(seasonOneState.id, '2033/34');
    assert.equal(seasonOneState.allIdsUnique, true);
    assert.equal(seasonOneState.generatedPlayers, 0);
    assert.deepEqual(seasonOneState.generatedStatIds, []);
    assert.equal(seasonOneState.standingsValid, true);
    assert.equal(seasonOneState.audits.invalid, 0,
      'league match audit found invalid records: ' + JSON.stringify(seasonOneState.audits.rows.filter(row => !row.valid).slice(0, 8)));
    assert.ok(seasonOneState.cardCounts.yellow > seasonOneState.cardCounts.red,
      'red cards should remain rarer than yellow cards: ' + JSON.stringify(seasonOneState.cardCounts));
    assert.ok(seasonOneState.cardCounts.substitutions >= 0);
    assert.ok(seasonOneState.cardCounts.injuries >= 0);

    await closeSeason(page, '2033/34');
    assert.equal(await page.evaluate(() => SEASON.seasonId), '2034/35');

    const cupResults = [];
    for (const competition of ['Champions League', 'Global Club WC']) {
      const result = await playCupCompetition(page, competition);
      assert.equal(result.validShape, true, 'cup ledger or bracket incomplete: ' + JSON.stringify(result));
      assert.equal(result.integrity.invalid, 0,
        'cup match audit found invalid records: ' + JSON.stringify(result.integrityIssues));
      cupResults.push(result);
    }
    const cupStatAudit = await page.evaluate(() => ({
      generatedSeasonStatIds: Object.keys(SEASON.playerSeasonStats || {}).filter(id => String(id).startsWith('gen-')),
      generatedCupStatIds: Object.values(SEASON.cupStats || {}).flatMap(stats =>
        Object.keys(stats || {}).filter(id => String(id).startsWith('gen-'))
      ),
      generatedPlayers: PLAYERS.filter(player => String(player.id).startsWith('gen-')).length
    }));
    assert.deepEqual(cupStatAudit, {
      generatedSeasonStatIds: [], generatedCupStatIds: [], generatedPlayers: 0
    }, 'match-only generated fillers must not leak into persisted career or cup ledgers');

    let secondSeason = null;
    let worldSnapshot = null;
    let archiveState = null;
    let transferState = null;
    if (plan.seasons === 2) {
      secondSeason = await simulateLeagueSeason(page, 'season 2');
      const secondSeasonAudit = await page.evaluate(() => {
        const matches = SEASON.matchHistory;
        const audits = window.FOOTMOTMatchIntegrity.auditMany(matches);
        return {
          matchCount: matches.length,
          invalid: audits.invalid,
          issues: audits.rows.filter(row => !row.valid).slice(0, 8),
          generatedStatIds: Object.keys(SEASON.playerSeasonStats || {}).filter(id => String(id).startsWith('gen-')),
          uniqueMatchIds: new Set(matches.map(match => match.id)).size === matches.length
        };
      });
      assert.equal(secondSeasonAudit.invalid, 0,
        'season-two match audit found invalid records: ' + JSON.stringify(secondSeasonAudit.issues));
      assert.deepEqual(secondSeasonAudit.generatedStatIds, []);
      assert.equal(secondSeasonAudit.uniqueMatchIds, true);
      worldSnapshot = await page.evaluate(() => {
        const snapshot = { players: PLAYERS, clubs: CLUBS, season: SEASON };
        const before = JSON.stringify(snapshot);
        const events = window.FOOTMOTWorldEvents.detect(snapshot);
        const drafts = window.FOOTMOTNewsroom.generate(events);
        const intelligence = window.FOOTMOTWorldIntelligence.analyze(snapshot);
        return {
          eventCount: events.length,
          draftCount: drafts.length,
          allDraftsUnpublished: drafts.every(draft => draft.status === 'DRAFT'),
          draftsHaveSources: drafts.every(draft => Boolean(draft.sourceEventId)),
          noGeneratedPlayerClaims: events.every(event =>
            event.playerId == null || !String(event.playerId).startsWith('gen-')
          ),
          intelligenceReadOnly: JSON.stringify(snapshot) === before,
          intelligenceMode: intelligence.mode,
          insightCount: intelligence.insights.length
        };
      });
      assert.equal(worldSnapshot.allDraftsUnpublished, true);
      assert.equal(worldSnapshot.draftsHaveSources, true);
      assert.equal(worldSnapshot.noGeneratedPlayerClaims, true);
      assert.equal(worldSnapshot.intelligenceReadOnly, true);
      assert.equal(worldSnapshot.intelligenceMode, 'deterministic-read-only');

      await closeSeason(page, '2034/35');
      archiveState = await page.evaluate(({ baselinePlayers }) => {
        const archived = SEASON.history || [];
        const latest = archived[archived.length - 1] || {};
        const first = archived[0] || {};
        const careerErrors = [];
        const baselineById = new Map(baselinePlayers.map(player => [String(player.id), player]));
        for (const player of PLAYERS) {
          const base = baselineById.get(String(player.id));
          if (!base) continue;
          const id = String(player.id);
          const leagueMatches = Number(first.playerSeasonStats?.[id]?.matches || 0) +
            Number(latest.playerSeasonStats?.[id]?.matches || 0);
          const cupMatches = ['Champions League', 'Global Club WC'].reduce((sum, competition) =>
            sum + Number(latest.cupStats?.[competition]?.[id]?.matches || 0), 0);
          const expectedMatches = Number(base.matches || 0) + leagueMatches + cupMatches;
          if (Number(player.matches || 0) !== expectedMatches) {
            careerErrors.push({ id, actual: player.matches, expected: expectedMatches, leagueMatches, cupMatches });
          }
          const expectedAge = Number(base.age || 0) + 2;
          if (Number(player.age || 0) !== expectedAge) {
            careerErrors.push({ id, actualAge: player.age, expectedAge });
          }
        }
        return {
          seasonId: SEASON.seasonId,
          archiveCount: archived.length,
          archiveIds: archived.map(item => item.seasonId),
          latestLeagueCount: Object.keys(latest.leagues || {}).length,
          latestCupNames: Object.keys(latest.cupStats || {}),
          latestCupMatchCount: ['Champions League', 'Global Club WC'].reduce((sum, competition) =>
            sum + Object.keys(latest.cupStatLedger?.[competition] || {}).length, 0),
          currentLedgerEmpty: Object.keys(SEASON.playerSeasonStats || {}).length === 0,
          currentMatchHistoryEmpty: SEASON.matchHistory.length === 0,
          ageAndCareerErrors: careerErrors,
          playerCount: PLAYERS.length,
          baselinePlayerCount: baselinePlayers.length
        };
      }, { baselinePlayers: baseline.playersBefore });
      assert.equal(archiveState.archiveCount, 2);
      assert.deepEqual(archiveState.archiveIds, ['2033/34', '2034/35']);
      assert.equal(archiveState.latestLeagueCount, 5);
      assert.equal(archiveState.latestCupMatchCount, 26);
      assert.equal(archiveState.currentLedgerEmpty, true);
      assert.equal(archiveState.currentMatchHistoryEmpty, true);
      assert.deepEqual(archiveState.ageAndCareerErrors, [],
        'season rollover lost or double-counted player career matches/age: ' + JSON.stringify(archiveState.ageAndCareerErrors));
      assert.equal(archiveState.playerCount, archiveState.baselinePlayerCount);

      const proposalStart = await page.evaluate(() => ({
        clubs: Object.fromEntries(PLAYERS.map(player => [String(player.id), player.club])),
        career: Object.fromEntries(PLAYERS.map(player => [String(player.id), {
          matches: Number(player.matches || 0), goals: Number(player.goals || 0), assists: Number(player.assists || 0)
        }]))
      }));
      await page.evaluate(() => {
        window.__multiSeasonProposalPromise = mkGenerateProposals();
      });
      await page.evaluate(() => window.__multiSeasonProposalPromise);
      const proposalState = await page.evaluate(() => ({
        proposals: SEASON.market?.proposals?.filter(row => row.status === 'pending') || []
      }));
      // Keep the audit focused on the actual proposal evidence; the market
      // generator must never make a transfer before explicit confirmation.
      const clubsAfterProposal = await page.evaluate(() =>
        Object.fromEntries(PLAYERS.map(player => [String(player.id), player.club]))
      );
      const changedBeforeConfirmation = Object.keys(proposalStart.clubs).filter(id =>
        proposalStart.clubs[id] !== clubsAfterProposal[id]
      );
      assert.deepEqual(changedBeforeConfirmation, []);
      assert.ok(proposalState.proposals.length > 0, 'the off-season market should produce at least one proposal');
      assert.ok(proposalState.proposals.length <= 5);
      const evidenceProposals = proposalState.proposals.filter(row => row.recruitmentTier);
      if (evidenceProposals.length) {
        assert.ok(evidenceProposals.every(row => /Phong độ nổi bật/.test(row.reason)));
      }

      const selectedProposal = proposalState.proposals[0];
      const transferBefore = await page.evaluate(playerId => {
        const player = PLAYERS.find(row => String(row.id) === String(playerId));
        return player && {
          id: player.id, club: player.club,
          matches: Number(player.matches || 0), goals: Number(player.goals || 0), assists: Number(player.assists || 0),
          transferCount: (player.transfers || []).length
        };
      }, selectedProposal.playerId);
      assert.ok(transferBefore);
      await page.evaluate(id => {
        window.__multiSeasonTransferPromise = mkConfirmProposal(id);
      }, selectedProposal.id);
      await acceptConfirmation(page, /Xác nhận/);
      await page.evaluate(() => window.__multiSeasonTransferPromise);
      transferState = await page.evaluate(playerId => {
        const player = PLAYERS.find(row => String(row.id) === String(playerId));
        return {
          club: player?.club,
          matches: Number(player?.matches || 0),
          goals: Number(player?.goals || 0),
          assists: Number(player?.assists || 0),
          transferCount: (player?.transfers || []).length,
          completedDeals: (SEASON.market?.deals || []).filter(deal => !deal.cancelled).length,
          proposalStatus: SEASON.market?.proposals?.find(row => row.playerId === playerId)?.status
        };
      }, selectedProposal.playerId);
      assert.notEqual(transferState.club, transferBefore.club);
      assert.equal(transferState.matches, transferBefore.matches);
      assert.equal(transferState.goals, transferBefore.goals);
      assert.equal(transferState.assists, transferBefore.assists);
      assert.equal(transferState.transferCount, transferBefore.transferCount + 1);
      assert.equal(transferState.completedDeals, 1);
      assert.equal(transferState.proposalStatus, 'accepted');
    } else {
      archiveState = await page.evaluate(() => ({
        seasonId: SEASON.seasonId,
        archiveCount: (SEASON.history || []).length,
        archiveIds: (SEASON.history || []).map(item => item.seasonId),
        currentLedgerEmpty: false,
        currentMatchHistoryEmpty: false
      }));
      assert.equal(archiveState.archiveCount, 1);
      assert.deepEqual(archiveState.archiveIds, ['2033/34']);
    }

    assert.deepEqual(pageErrors, [], 'browser runtime threw uncaught errors: ' + JSON.stringify(pageErrors));
    runs.push({
      browserWarnings: browserConsole.filter(entry => entry.type === 'warning' || entry.type === 'error').slice(0, 10),
      seed: plan.seed,
      fullSeasons: plan.seasons,
      firstSeason,
      secondSeason,
      secondSeasonAudit: plan.seasons === 2 ? await page.evaluate(() => ({
        matchCount: (SEASON.history?.[1]?.matchHistory || []).length
      })) : null,
      seasonOne: {
        activeMatches: seasonOneState.matchCount,
        statRows: seasonOneState.statRows,
        cards: seasonOneState.cardCounts,
        audit: { total: seasonOneState.audits.total, invalid: seasonOneState.audits.invalid }
      },
      cups: cupResults,
      worldSnapshot,
      archives: archiveState,
      transfer: transferState
    });
    await context.close();
  }

  assert.equal(runs.length, 2);
  assert.ok(runs.every(run => run.firstSeason.length === 5));
  assert.ok(runs.every(run => run.cups.length === 2));
  assert.ok(runs.every(run => run.cups.every(cup => cup.validShape)));
  console.log('FOOTMOT_MULTI_SEASON_AUDIT=' + JSON.stringify(runs));
});
