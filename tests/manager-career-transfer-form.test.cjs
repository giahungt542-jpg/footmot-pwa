'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function section(start,end){
 const from=html.indexOf(start);
 const to=html.indexOf(end,from);
 assert.notEqual(from,-1,'missing section start: '+start);
 assert.notEqual(to,-1,'missing section end: '+end);
 return html.slice(from,to);
}

test('Career season close archives player form before the new season ledger resets',()=>{
 const close=section('async function managerCareerCloseSeason(){','function startManagerCareerFromSelect');
 assert.match(close,/developmentStatsApi\?\.aggregate\(SEASON\.managerCareerStats,'all'\)/);
 assert.match(close,/uvDevelop\(developmentSnapshot\)/);
 assert.match(close,/archive\.managerCareerPerformance=\{/);
 assert.match(close,/ratingCount:Number\(row\.ratingCount\|\|0\)/);
 assert.match(close,/averageRating:Number\(row\.averageRating\|\|0\)/);
 assert.ok(close.indexOf('archive.managerCareerPerformance=')<
  close.indexOf('seasonApi.rollover('),
  'the archive snapshot must be prepared before the next-season rollover');
});

test('Career market keeps archived form for summer targets until current-season form is meaningful',()=>{
 const targets=section('function managerCareerMarketTargets(active){','\nfunction managerCareerMarketMessage');
 assert.match(targets,/SEASON\.history\.slice\(\)\.reverse\(\)/);
 assert.match(targets,/managerCareerPerformance\?\.players/);
 assert.match(targets,/performanceById\.set\(String\(row\.playerId\)/);
 assert.match(targets,/if\(row\.matches>=5\)performanceById\.set/);
 assert.match(targets,/playerStats,limit:30/);
});

test('Career World receives position-aware elite traits at appointment and each season close',()=>{
 const startAt=html.indexOf('async function startManagerCareer(name)');
 const closeAt=html.indexOf('async function managerCareerCloseSeason()');
 assert.notEqual(startAt,-1);
 assert.notEqual(closeAt,-1);
 const start=html.slice(startAt,closeAt);
 const close=section('async function managerCareerCloseSeason(){','function startManagerCareerFromSelect');
 assert.match(start,/assignEliteTraits\(initialized\.players,careerSeason\.seasonId\)/);
 assert.ok(start.indexOf('assignEliteTraits(')<start.indexOf('worldApi\.captureCurrent('),
  'initial traits must be captured in the Career World before it is committed');
 assert.match(close,/assignEliteTraits\(PLAYERS,oldId\)/);
 assert.match(close,/youthLoanedIds=new Set\(PLAYERS\.filter/);
 assert.match(close,/developmentSnapshot\.players=developmentSnapshot\.players\.filter/);
 assert.match(close,/postLoanTraits=managerCareerMarketApi\(\)\?\.assignEliteTraits\(transition\.players,oldId\)/);
 assert.match(close,/Math\.pow\(1\.045,delta\)/,
  'seasonal OVR rises and drops must directly alter player market value');
 assert.ok(close.indexOf('postLoanTraits=')>close.indexOf('youthApi.rollover('),
  'loanee OVR changes and traits must be processed after loan development returns');
});

test('the market card labels prime-form and experienced targets separately',()=>{
 const market=section('function managerCareerTransferMarketHtml(active){','function managerCareerApplyTransfer(input){');
 assert.match(market,/target\.marketProfile\|\|'Cầu thủ chất lượng'/);
 assert.match(market,/target\.scoutEvidence/);
});
