'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Finance=require('../ai/ai-manager-career-finance.js');

const season='2037/38';
const players=[
 {id:'star-1',name:'Star',club:'Alpha FC',ovr:91,valueNum:105,status:'Siêu sao',age:25},
 {id:'core-1',name:'Core',club:'Alpha FC',ovr:82,valueNum:42,status:'Trụ cột',age:28},
 {id:'young-1',name:'Young',club:'Beta FC',ovr:72,valueNum:8,status:'Tiềm năng',age:19}
];
const clubs=[
 {name:'Alpha FC',value:4.2,powerRating:88,domesticLeague:'Premier League'},
 {name:'Beta FC',value:1.1,powerRating:71,domesticLeague:'Ligue 1'}
];

test('initializes a contract for every identified player and finance for every club',()=>{
 const result=Finance.initializeWorld(players,clubs,season);
 assert.equal(result.ok,true);
 assert.equal(result.summary.contractedPlayers,3);
 assert.equal(result.summary.clubsWithFinance,2);
 assert.ok(result.players.every(player=>Finance.isValidContract(player.contract,player)));
 assert.ok(result.clubs.every(club=>club.finance.annualRevenueM>0));
 assert.ok(result.clubs.every(club=>club.finance.wageBudgetM>0));
});

test('initial contracts are deterministic and age-sensitive without random state',()=>{
 const first=Finance.createContract(players[0],season);
 const second=Finance.createContract(players[0],season);
 const young=Finance.createContract(players[2],season);
 assert.deepEqual(first,second);
 assert.ok(first.contract.annualWageM>young.contract.annualWageM);
 assert.ok(young.contract.contractYears>=4);
 assert.equal(first.contract.currency,'EUR');
 assert.equal(first.contract.expiresSeasonId,
  Finance.createContract(players[0],season).contract.expiresSeasonId);
});

test('existing valid contracts and same-season board budgets are preserved on reload',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const savedPlayers=initial.players.map(player=>({...player,contract:{...player.contract,annualWageM:player.contract.annualWageM+0.1}}));
 const savedClubs=initial.clubs.map(club=>({...club,finance:{...club.finance,transferBudgetM:12.3,cashM:45.6}}));
 const reloaded=Finance.initializeWorld(savedPlayers,savedClubs,season);
 assert.equal(reloaded.players[0].contract.annualWageM,savedPlayers[0].contract.annualWageM);
 assert.equal(reloaded.clubs[0].finance.transferBudgetM,12.3);
 assert.equal(reloaded.clubs[0].finance.cashM,45.6);
});

test('contract ownership follows the current player club without changing agreed wage or expiry',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const moved=initial.players.map(player=>player.id==='core-1'?{...player,club:'Beta FC'}:player);
 const result=Finance.initializeWorld(moved,initial.clubs,season);
 const contract=result.players.find(player=>player.id==='core-1').contract;
 assert.equal(contract.clubName,'Beta FC');
 assert.equal(contract.annualWageM,initial.players.find(player=>player.id==='core-1').contract.annualWageM);
 assert.equal(contract.expiresSeasonId,initial.players.find(player=>player.id==='core-1').contract.expiresSeasonId);
});

test('club wage bill is derived from every player contract, not a manually typed total',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC');
 const expected=initial.players.filter(player=>player.club==='Alpha FC')
  .reduce((sum,player)=>sum+player.contract.annualWageM,0);
 assert.equal(alpha.finance.annualWageBillM,Math.round(expected*1000)/1000);
});

test('FFP uses annual wages plus amortized transfer fees and agent fees against 70 percent revenue',()=>{
 const finance={
  annualRevenueM:100,annualWageBillM:55,
  annualTransferAmortizationM:10,annualAgentFeesM:5
 };
 const ffp=Finance.calculateFFP(finance);
 assert.equal(ffp.totalCostsM,70);
 assert.equal(ffp.ratio,0.7);
 assert.equal(ffp.status,'compliant');
 assert.equal(ffp.headroomM,0);
 const breach=Finance.calculateFFP({...finance,annualAgentFeesM:5.1});
 assert.equal(breach.status,'breach');
 assert.ok(breach.ratio>0.7);
});

test('transfer registration checks cash, transfer budget, wage budget and FFP before charging',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const affordable=Finance.canRegisterTransfer(alpha,{
  feeM:12,annualWageM:3,contractYears:4,agentFeeRate:0.05
 });
 assert.equal(affordable.ok,true);
 const noTransferBudget=Finance.canRegisterTransfer({...alpha,transferBudgetM:1},{
  feeM:12,annualWageM:1,contractYears:4
 });
 assert.equal(noTransferBudget.error,'transfer-budget');
 const noWageBudget=Finance.canRegisterTransfer({...alpha,wageBudgetM:alpha.annualWageBillM+0.5},{
  feeM:1,annualWageM:1,contractYears:4
 });
 assert.equal(noWageBudget.error,'wage-budget');
 const noFfp=Finance.canRegisterTransfer({
  ...alpha,annualWageBillM:alpha.annualRevenueM*0.69,
  wageBudgetM:alpha.annualRevenueM,transferBudgetM:100,cashM:100
 },{feeM:20,annualWageM:1,contractYears:1});
 assert.equal(noFfp.error,'ffp-limit');
});

test('transfer costs are amortized over the contract and agent fee is amortized separately',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const result=Finance.recordTransfer(alpha,{
  id:'deal-1',playerId:'incoming-1',feeM:20,annualWageM:2,
  contractYears:4,agentFeeRate:0.08,signedSeasonId:season
 });
 assert.equal(result.ok,true);
 assert.equal(result.ledgerEntry.annualAmortizationM,5);
 assert.equal(result.ledgerEntry.annualAgentFeesM,0.4);
 assert.equal(result.finance.transferBudgetM,Math.round((alpha.transferBudgetM-20)*1000)/1000);
 assert.equal(result.finance.annualWageBillM,alpha.annualWageBillM+2);
 assert.equal(result.finance.ffp.annualTransferAmortizationM,5);
 assert.equal(result.finance.ffp.annualAgentFeesM,0.4);
});

test('transfer amortization continues only for the agreed contract seasons',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const result=Finance.recordTransfer(alpha,{
  id:'deal-2',playerId:'incoming-2',feeM:24,annualWageM:1,
  contractYears:2,agentFeeRate:0.1,signedSeasonId:season
 });
 const nextSeason=Finance.createClubFinance(clubs[0],'2038/39',result.finance);
 assert.equal(nextSeason.annualTransferAmortizationM,12);
 assert.equal(nextSeason.annualAgentFeesM,1.2);
 const expired=Finance.createClubFinance(clubs[0],'2039/40',nextSeason);
 assert.equal(expired.annualTransferAmortizationM,0);
 assert.equal(expired.annualAgentFeesM,0);
});

test('world initialization is side-effect free and rejects malformed top-level inputs',()=>{
 const beforePlayers=JSON.stringify(players),beforeClubs=JSON.stringify(clubs);
 const result=Finance.initializeWorld(players,clubs,season);
 assert.equal(result.ok,true);
 assert.equal(JSON.stringify(players),beforePlayers);
 assert.equal(JSON.stringify(clubs),beforeClubs);
 assert.equal(Finance.initializeWorld({},clubs,season).ok,false);
 assert.equal(Finance.initializeWorld(players,clubs,'bad-season').ok,false);
});

test('FFP calculation fails closed when club revenue is missing or invalid',()=>{
 const result=Finance.calculateFFP({annualRevenueM:0,annualWageBillM:1});
 assert.equal(result.ok,false);
 assert.equal(result.status,'invalid-revenue');
 assert.equal(result.ratio,null);
});


test('the app migrates all existing players and clubs and exposes their contract/finance summaries',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(source,/initializeWorld\(PLAYERS,CLUBS,SEASON\?\.seasonId\)/,
  'legacy saves receive global contracts and club finance during migration');
 assert.match(source,/SEASON\.financeBudgetModelV1/,
  'legacy transfer budgets are seeded once without resetting completed deals');
 assert.match(source,/playerContractHtml\(p\)/,
  'player profiles expose annual/weekly wages and contract expiry');
 assert.match(source,/clubFinanceHtml\(c\)/,
  'club profiles expose transfer budget, wage budget and FFP status');
 assert.match(source,/clubFinanceHtml\(club,true\)/,
  'the managed club dashboard shows the current financial position');
 assert.match(source,/const financeState=refreshManagerCareerFinanceWorld\(\)/,
  'roster edits refresh the global contract and wage ledger transactionally');
});


test('the same transfer ledger ID cannot be charged twice',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const deal={id:'idempotent-deal',playerId:'incoming-3',feeM:8,annualWageM:1,contractYears:4};
 const first=Finance.recordTransfer(alpha,deal);
 assert.equal(first.ok,true);
 const duplicate=Finance.recordTransfer(first.finance,deal);
 assert.equal(duplicate.ok,false);
 assert.equal(duplicate.error,'duplicate-transfer');
 assert.equal(first.finance.transferLedger.length,1);
});
