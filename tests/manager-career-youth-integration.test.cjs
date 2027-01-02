'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('Manager Career exposes competition stats and the international youth development workflow',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 assert.ok(html.includes('<script src="ai/ai-manager-career-stats.js"></script>'));
 assert.ok(html.includes('<script src="ai/ai-manager-career-tactics.js"></script>'));
 assert.ok(html.includes('<script src="ai/ai-manager-career-youth.js"></script>'));
 assert.ok(html.includes('managerCareerStatsHtml(active)'));
 assert.ok(html.includes('managerCareerYouthHtml(active)'));
 assert.ok(html.includes('managerCareerTacticsHtml(active)'));
 assert.ok(html.includes('managerCareerSaveTactics'));
 assert.ok(html.includes('managerCareerTacticContext'));
 assert.ok(html.includes('showManagerCareerPlaybackChoice'));
 assert.ok(html.includes('Mô phỏng nhanh'));
 assert.ok(html.includes('Xem trận trực tiếp'));
 assert.ok(html.includes('tacticDefinitionA'));
 assert.ok(html.includes('positionPenalty'));

 assert.ok(html.includes('careerStatsApi.recordMatch'));
 assert.ok(html.includes('managerCareerSignYouthProspect'));
 assert.ok(html.includes('managerCareerLoanYouth'));
 assert.ok(html.includes('youthApi.rollover'));
 assert.ok(html.includes('Giá CLB yêu cầu:'));
 assert.ok(html.includes('traitChipHtml(target.trait,target.currentClub,player)'));
 assert.ok(html.includes('Trong ngân sách hiện có'));
 assert.ok(html.includes("api.transferWindow(SEASON,active)"));
 assert.ok(html.includes("escapeAttr(info.description)"));
 assert.ok(sw.includes("footmot-v35"));
 assert.ok(sw.includes("'ai/ai-manager-career-tactics.js'"));
 assert.ok(sw.includes("'ai/ai-manager-career-stats.js'"));
 assert.ok(sw.includes("'ai/ai-manager-career-youth.js'"));
});

test('Career competition stats are cleared when the next Career season begins',()=>{
 const source=fs.readFileSync(path.join(root,'ai/ai-manager-career-season.js'),'utf8');
 assert.ok(source.includes('delete nextSeason.managerCareerStats;'));
});
