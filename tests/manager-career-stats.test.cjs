'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Stats=require('../ai/ai-manager-career-stats.js');
const season='2041/42',career='career-stats-fixture';
const players=[
 {id:'p1',name:'A Striker',club:'Alpha FC'},
 {id:'p2',name:'B Creator',club:'Alpha FC'},
 {id:'p3',name:'C Defender',club:'Beta FC'}
];
function match(id,home='Alpha FC',away='Beta FC'){
 return {
  id,ratings:{p1:8.4,p2:7.6,p3:7.1},minutes:{p1:90,p2:76,p3:90},
  events:[{type:'goal',scorerId:'p1',assistId:'p2'},{type:'yellow',playerId:'p3'}],
  scoreHome:1,scoreAway:0,home,away
 };
}
test('Career stats aggregate the whole season and preserve separate competition views',()=>{
 const initial=Stats.createState(season,career);
 assert.equal(initial.ok,true);
 const league=Stats.recordMatch(initial.state,season,career,'Career League','fixture-1',match('fixture-1'),players);
 assert.equal(league.ok,true);
 const cup=Stats.recordMatch(league.state,season,career,'Champions League','c1-1',match('c1-1'),players);
 assert.equal(cup.ok,true);
 const all=Stats.aggregate(cup.state,'all');
 assert.equal(all.ok,true);
 assert.equal(all.totals.matches,6);
 assert.equal(all.totals.goals,2);
 assert.equal(all.totals.assists,2);
 const c1=Stats.aggregate(cup.state,'Champions League');
 assert.equal(c1.totals.matches,3);
 assert.equal(c1.players[0].playerId,'p1');
 assert.equal(c1.players[0].goals,1);
 assert.equal(c1.players[0].averageRating,8.4);
 const parentClub=Stats.aggregate(cup.state,'all','Alpha FC');
 assert.equal(parentClub.players.length,2);
 assert.equal(parentClub.totals.matches,4);
});
test('Career stats reject duplicate fixtures and malformed ledgers without mutation',()=>{
 const initial=Stats.createState(season,career).state;
 const first=Stats.recordMatch(initial,season,career,'Career League','same-id',match('same-id'),players);
 assert.equal(first.ok,true);
 const duplicate=Stats.recordMatch(first.state,season,career,'Career League','same-id',match('same-id'),players);
 assert.equal(duplicate.ok,false);
 assert.equal(duplicate.error,'duplicate-career-stats-match');
 const malformed=Stats.readState({...first.state,ledger:{'Career League':{'broken':{p1:{goals:-1}}}}},season,career);
 assert.equal(malformed.ok,false);
});
test('career stats keep zero-valued and numeric player IDs while excluding generated fillers',()=>{
 const state=Stats.createState(season,career).state;
 const detail={ratings:{'0':8.1,'12':7.2,'gen-filler-1':9},minutes:{'0':90,'12':45},
  events:[{type:'goal',scorerId:'0',assistId:'12'}]};
 const result=Stats.recordMatch(state,season,career,'Career League','zero-id',detail,
  [{id:0,name:'Zero ID',club:'A'},{id:12,name:'Numeric ID',club:'B'}]);
 assert.equal(result.ok,true);
 const rows=Stats.aggregate(result.state).players;
 assert.deepEqual(rows.map(row=>row.playerId).sort(),['0','12']);
 assert.equal(rows.find(row=>row.playerId==='0').goals,1);
});
