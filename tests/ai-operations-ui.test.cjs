'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function bootOperationsUi() {
  const source = fs.readFileSync(path.join(__dirname, '../ai/ai-operations-ui.js'), 'utf8');
  const elements = new Map();
  const appendedStyles = [];
  let auditCalls = 0;
  const matchId = 'ko-1798549264410-6797';
  const host = { innerHTML: '', querySelectorAll: () => [] };
  const element = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        value: '',
        disabled: false,
        textContent: '',
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener() {}
      });
    }
    return elements.get(id);
  };
  const document = {
    head: { appendChild(node) { appendedStyles.push(node); } },
    createElement: tag => ({ tagName: tag.toUpperCase(), textContent: '' }),
    getElementById(id) { return id === 'ao-content' ? host : element(id); }
  };
  const event = {
    type: 'trait_spotlight',
    priority: 'normal',
    title: 'Andrea Pirlozzo nổi bật với trait Nhạc trưởng',
    summary: 'Một tình huống tại Chung kết.',
    matchId,
    competition: 'Champions League',
    round: 'Chung kết'
  };
  const task = {
    id: 'task-1',
    status: 'NEW',
    priority: 'normal',
    title: 'Rà soát sự kiện trận đấu',
    detail: 'Có dữ liệu bằng chứng.',
    matchId,
    competition: 'Champions League',
    round: 'Chung kết'
  };
  const draft = {
    id: 'draft-1',
    priority: 'normal',
    status: 'DRAFT',
    matchId,
    competition: 'Champions League',
    round: 'Chung kết',
    headline: 'Bản tin kiểm thử',
    body: 'Nội dung kiểm thử.'
  };
  const window = {
    requestAnimationFrame(callback) { callback(); },
    FOOTMOTOperationsCore: {
      audit() {
        auditCalls += 1;
        return {
          summary: { clubs: 2, players: 18, matchHistory: 26, issueCount: 1, status: 'warning', seasonId: '2038/39' },
          issues: [{
            severity: 'medium',
            code: 'PLAYER_SUPERSTAR_STATUS_REVIEW',
            count: 9,
            samples: ['Joao Nevz (OVR 89)']
          }]
        };
      }
    },
    FOOTMOTMatchIntegrity: { auditMany: () => ({ total: 0, valid: 0, invalid: 0, rows: [] }) },
    FOOTMOTWorldEvents: { detect: () => [event] },
    FOOTMOTWorldIntelligence: {
      analyze: () => ({ insights: [], summary: { trackedMatches: 1, leaguesInspected: 1, playersCompared: 1 } })
    },
    FOOTMOTTasks: {
      sync: () => ({ ok: true, tasks: [task] }),
      canTransition: () => false,
      setStatus: () => ({ ok: true })
    },
    FOOTMOTNewsStorage: {
      create: () => ({
        syncGenerated: () => ({ ok: true, drafts: [draft] }),
        save: () => ({ ok: true }),
        remove: () => ({ ok: true })
      })
    },
    FOOTMOTNewsroom: { generate: () => [event] },
    FOOTMOTScoutTactics: { create: () => ({ recruitmentTargets: () => [] }) }
  };
  const sandbox = {
    window,
    document,
    PLAYERS: [],
    CLUBS: [],
    SEASON: { matchHistory: [], brackets: {} },
    setTimeout(callback) { callback(); },
    console
  };
  vm.runInNewContext(source, sandbox, { filename: 'ai-operations-ui.js' });
  window.FOOTMOTRenderOperations();
  return { host, elements, appendedStyles, getAuditCalls: () => auditCalls, matchId };
}

test('Operations Center constrains long audit labels and flex content on narrow screens', () => {
  const { appendedStyles, host } = bootOperationsUi();
  const css = appendedStyles[0].textContent;
  assert.match(css, /#ao-content\{[^}]*min-width:0/);
  assert.match(css, /\.ao-issue>div\{[^}]*min-width:0/);
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(host.innerHTML, /PLAYER_SUPERSTAR_STATUS_REVIEW/);
});

test('Data Audit refresh reruns the audit and exposes its latest-run feedback', () => {
  const app = bootOperationsUi();
  assert.equal(app.getAuditCalls(), 1);
  assert.match(app.host.innerHTML, /Lần kiểm tra gần nhất/);
  const refresh = app.elements.get('ao-refresh');
  assert.equal(typeof refresh.onclick, 'function');
  refresh.onclick();
  assert.equal(app.getAuditCalls(), 2);
  assert.match(app.host.innerHTML, /Chạy lại rà soát/);
});

test('Newsroom, event feed and Task Center show match context instead of internal knockout IDs', () => {
  const { host, matchId } = bootOperationsUi();
  assert.ok(host.innerHTML.includes('Champions League'));
  assert.ok(host.innerHTML.includes('Chung kết'));
  assert.ok(host.innerHTML.includes('Trận đã lưu'));
  assert.ok(!host.innerHTML.includes(matchId));
});
