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

test('expired player contracts remain expired and stop contributing to the annual wage bill',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const star=initial.players.find(player=>player.id==='star-1');
 const signed=Number(star.contract.signedSeasonId.slice(0,4));
 const expires=Number(star.contract.expiresSeasonId.slice(0,4));
 const afterExpiry=String(expires+1)+'/'+String((expires+2)%100).padStart(2,'0');
 const nextSeason=Finance.initializeWorld(initial.players,initial.clubs,afterExpiry);
 const renewed=nextSeason.players.find(player=>player.id==='star-1').contract;
 assert.equal(renewed.status,'expired');
 assert.equal(renewed.signedSeasonId,star.contract.signedSeasonId,
  'migration must not silently offer a new contract');
 assert.equal(renewed.expiresSeasonId,star.contract.expiresSeasonId);
 const alpha=nextSeason.clubs.find(club=>club.name==='Alpha FC');
 const activeWages=nextSeason.players.filter(player=>
  player.club==='Alpha FC'&&player.contract.status==='active'
 ).reduce((sum,player)=>sum+player.contract.annualWageM,0);
 assert.equal(alpha.finance.annualWageBillM,Math.round(activeWages*1000)/1000);
 assert.ok(alpha.finance.annualWageBillM<initial.clubs.find(club=>club.name==='Alpha FC').finance.annualWageBillM);
});

test('new season revenue follows roster strength but remains fixed within the same season',()=>{
 const strong=Finance.initializeWorld(players,clubs,season);
 const changedRoster=strong.players.map(player=>player.club==='Alpha FC'?{...player,ovr:60}:player);
 const sameSeason=Finance.initializeWorld(changedRoster,strong.clubs,season);
 assert.equal(sameSeason.clubs.find(club=>club.name==='Alpha FC').finance.annualRevenueM,
  strong.clubs.find(club=>club.name==='Alpha FC').finance.annualRevenueM,
  'editing a player must not silently rewrite board revenue in the current season');
 const nextSeason=Finance.initializeWorld(changedRoster,strong.clubs,'2038/39');
 assert.ok(nextSeason.clubs.find(club=>club.name==='Alpha FC').finance.annualRevenueM<=
  sameSeason.clubs.find(club=>club.name==='Alpha FC').finance.annualRevenueM);
});

test('duplicate transfer ledger IDs are ignored when club finance is reconstructed',()=>{
 const finance={
  annualRevenueM:100,transferLedger:[
   {id:'same',signedSeasonId:season,contractYears:3,annualAmortizationM:4,annualAgentFeesM:0.4},
   {id:'same',signedSeasonId:season,contractYears:3,annualAmortizationM:40,annualAgentFeesM:4}
  ]
 };
 const reconstructed=Finance.createClubFinance(clubs[0],season,finance);
 assert.equal(reconstructed.annualTransferAmortizationM,4);
 assert.equal(reconstructed.annualAgentFeesM,0.4);
 assert.equal(reconstructed.transferLedger.length,1);
});

test('FFP calculation fails closed when club revenue is missing or invalid',()=>{
 const result=Finance.calculateFFP({annualRevenueM:0,annualWageBillM:1});
 assert.equal(result.ok,false);
 assert.equal(result.status,'invalid-revenue');
 assert.equal(result.ratio,null);
});


test('ordinary saves stay untouched while Career World exposes contract and finance summaries',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.doesNotMatch(source,/api\.initializeWorld\(PLAYERS,CLUBS,SEASON\.seasonId\)/,
  'ordinary app startup must not initialize or mutate global contracts and club finance');
 assert.match(source,/function syncManagerCareerFinanceBudgetSeason\(\)[\s\S]*?Career budgets are stored in the Career World and are never copied back[\s\S]*?return \{ok:true,skipped:true/,
  'ordinary season budgets are not rewritten by Career World finance initialization');
 assert.match(source,/window\.fmYouth=async function\(\)[\s\S]*?mkManagerCareerBlocksWorldMarket/,
  'youth creation is blocked while the user is appointed as a manager');
 assert.match(source,/playerContractHtml\(p\)/,
  'player profiles expose annual/weekly wages and contract expiry');
 assert.match(source,/clubFinanceHtml\(c\)/,
  'club profiles expose transfer budget, wage budget and FFP status');
 assert.match(source,/clubFinanceHtml\(club,true\)/,
  'the managed club dashboard shows the current financial position');
 assert.match(source,/const financeState=refreshManagerCareerFinanceWorld\(\)/,
  'roster edits refresh the isolated Career World contract and wage ledger transactionally');
});


test('season rollover carries cash and ledgers forward while expiring contracts correctly',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const nextPlayers=initial.players.map(player=>player.id==='young-1'?{
  ...player,contract:{...player.contract,expiresSeasonId:season,status:'active',contractYears:1}
 }:player);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC');
 const transfer=Finance.recordTransfer(alpha.finance,{
  id:'rollover-transfer',playerId:'incoming-player',feeM:12,
  annualWageM:2,contractYears:4,agentFeeRate:0.04,signedSeasonId:season
 });
 assert.equal(transfer.ok,true);
 const sale=Finance.recordTransferSale(transfer.finance,{
  id:'rollover-sale',playerId:'star-1',feeM:7,annualWageM:1.5,
  seasonId:season,buyerClubName:'Beta FC'
 });
 assert.equal(sale.ok,true);
 const priorCash=sale.finance.cashM,priorBudget=sale.finance.transferBudgetM;
 const rolloverClubs=initial.clubs.map(club=>club.name==='Alpha FC'
  ? {...club,finance:{...sale.finance}}:club);
 const result=Finance.rolloverWorld(nextPlayers,rolloverClubs,'2038/39');
 assert.equal(result.ok,true);
 const expired=result.players.find(player=>player.id==='young-1');
 assert.equal(expired.contract.status,'expired');
 const active=result.players.find(player=>player.id==='star-1');
 assert.equal(active.contract.status,'active');
 const nextAlpha=result.clubs.find(club=>club.name==='Alpha FC').finance;
 assert.equal(nextAlpha.seasonId,'2038/39');
 assert.equal(nextAlpha.transferLedger.length,1);
 assert.equal(nextAlpha.transferLedger[0].id,'rollover-transfer');
 assert.equal(nextAlpha.saleLedger.length,1);
 assert.equal(nextAlpha.saleLedger[0].id,'rollover-sale');
 assert.ok(nextAlpha.annualTransferAmortizationM>0);
 assert.ok(nextAlpha.cashM>=0);
 assert.ok(nextAlpha.transferBudgetM>=0);
 assert.equal(result.budgets['Alpha FC'],nextAlpha.transferBudgetM);
 const expectedCash=Math.round(Math.max(0,priorCash+nextAlpha.annualRevenueM-
  nextAlpha.annualWageBillM-nextAlpha.annualTransferAmortizationM-
  nextAlpha.annualAgentFeesM)*1000)/1000;
 assert.equal(nextAlpha.cashM,expectedCash);
 assert.ok(nextAlpha.transferBudgetM<=priorBudget+nextAlpha.annualRevenueM*0.2+0.11,
  'budget carry-forward includes the rounded new-season transfer allocation');
 assert.equal(nextAlpha.ffp.status,Finance.calculateFFP(nextAlpha).status);
 assert.equal(result.summary.expiredContracts,1);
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

test('recordTransferSale credits cash and transfer budget, relieves wage bill and records an auditable sale',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const result=Finance.recordTransferSale(alpha,{
  id:'sale-alpha-1',playerId:'star-1',feeM:25,annualWageM:3.5,
  seasonId:season,buyerClubName:'Gamma FC',recordedAt:'2027-01-02T10:00:00.000Z'
 });
 assert.equal(result.ok,true);
 const round3=value=>Math.round(Number(value)*1000)/1000;
 assert.equal(result.finance.transferBudgetM,round3(alpha.transferBudgetM+25));
 assert.equal(result.finance.cashM,round3(alpha.cashM+25));
 assert.equal(result.finance.annualWageBillM,round3(alpha.annualWageBillM-3.5));
 assert.equal(result.finance.saleLedger.length,1);
 assert.equal(result.ledgerEntry.id,'sale-alpha-1');
 assert.equal(result.finance.ffp.status,'compliant');
});

test('sale ledger prevents the same incoming fee from being credited twice',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const deal={id:'sale-idempotent',playerId:'core-1',feeM:12,annualWageM:1,seasonId:season};
 const first=Finance.recordTransferSale(alpha,deal);
 assert.equal(first.ok,true);
 const duplicate=Finance.recordTransferSale(first.finance,deal);
 assert.equal(duplicate.ok,false);
 assert.equal(duplicate.error,'duplicate-sale');
 assert.equal(first.finance.saleLedger.length,1);
});

test('sale ledger remains auditable when same-season finance is reconstructed',()=>{
 const initial=Finance.initializeWorld(players,clubs,season);
 const alpha=initial.clubs.find(club=>club.name==='Alpha FC').finance;
 const sale=Finance.recordTransferSale(alpha,{
  id:'sale-preserve',playerId:'star-1',feeM:10,annualWageM:2,seasonId:season
 });
 const club={...clubs[0],finance:sale.finance};
 const reconstructed=Finance.createClubFinance(club,season,club.finance);
 assert.equal(reconstructed.saleLedger.length,1);
 assert.equal(reconstructed.saleLedger[0].id,'sale-preserve');
 assert.equal(reconstructed.transferBudgetM,sale.finance.transferBudgetM);
});

