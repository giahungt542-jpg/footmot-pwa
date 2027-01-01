'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');

test('player ID helpers preserve numeric zero and refuse ambiguous numeric/string aliases',()=>{
 const start=source.indexOf('function footmotPlayerIdKey(id) {');
 const end=source.indexOf('\nfunction getSeasonPlayerStats(pid)',start);
 assert.ok(start>=0&&end>start,'player identity helper source must exist');
 const context={PLAYERS:[{id:0,name:'Numeric Zero'},{id:'p1',name:'Normal Player'}]};
 vm.runInNewContext(source.slice(start,end),context);
 assert.equal(context.footmotPlayerIdKey(0),'0');
 assert.equal(context.sameFootmotPlayerId(0,'0'),true);
 assert.equal(context.findFootmotPlayerById(0).name,'Numeric Zero');
 context.PLAYERS.push({id:'0',name:'Ambiguous Alias'});
 assert.equal(context.findFootmotPlayerById(0),null,'ambiguous normalized identities must not credit the wrong profile');
});

test('career accounting resolves numeric player ID zero from object-keyed cup ledgers',()=>{
 const helperStart=source.indexOf('function footmotPlayerIdKey(id) {');
 const helperEnd=source.indexOf('\nfunction getSeasonPlayerStats(pid)',helperStart);
 const careerStart=source.indexOf('function addCareer(pid, field, n) {');
 const careerEnd=source.indexOf('\n// Cộng bù 1 lần',careerStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart&&careerStart>=0&&careerEnd>careerStart);
 const context={PLAYERS:[{id:0,matches:2,goals:1,assists:0}],inSandbox:()=>false};
 vm.runInNewContext(source.slice(helperStart,helperEnd)+'\n'+source.slice(careerStart,careerEnd),context);
 context.addCareer('0','assists',1);
 context.addCareer(0,'goals',2);
 assert.equal(context.PLAYERS[0].assists,1);
 assert.equal(context.PLAYERS[0].goals,3);
});

test('cup reversal and match-rating rendering use normalized player ID lookup',()=>{
 const applyStart=source.indexOf('function applyCupContribution(');
 const applyEnd=source.indexOf('\nfunction updateCupStats',applyStart);
 assert.ok(applyStart>=0&&applyEnd>applyStart);
 const ratingsStart=source.indexOf('function renderRatingsHtml(');
 const ratingsEnd=source.indexOf('\nfunction ',ratingsStart+10);
 assert.ok(ratingsStart>=0&&ratingsEnd>ratingsStart);
 assert.match(source.slice(applyStart,applyEnd),/findFootmotPlayerById\(pid\)/);
 assert.match(source.slice(ratingsStart,ratingsEnd),/findFootmotPlayerById\(pid\)/);
});
