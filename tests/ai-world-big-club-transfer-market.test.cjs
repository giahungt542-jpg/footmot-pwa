'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Finance=require('../ai/ai-manager-career-finance.js');

const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function section(startMarker,endMarker){
 const a=source.indexOf(startMarker),b=source.indexOf(endMarker,a);
 assert.ok(a>=0&&b>a,'transfer market source section should exist: '+startMarker);
 return source.slice(a,b);
}
const marketSource=section('const mkSquad = c =>','async function mkConfirmProposal(id)');

function playersFor(club,count,prefix){
 return Array.from({length:count},(_,i)=>({
  id:prefix+'-'+i,name:prefix+' '+i,club,position:i%3===0?'ST':i%3===1?'CM':'CB',
  age:24,ovr:75,valueNum:4,transfers:[]
 }));
}

function marketContext(financeApi=null){
 let PLAYERS=[
  ...playersFor('Small FC',8,'small'),
  ...playersFor('Big FC',11,'big'),
  ...playersFor('Elite FC',11,'elite')
 ];
 PLAYERS[0]={id:'prospect-1',name:'Young Prospect',club:'Small FC',position:'ST',age:20,ovr:76,valueNum:5,transfers:[]};
 PLAYERS[1]={id:'prospect-2',name:'Another Prospect',club:'Small FC',position:'LW',age:21,ovr:77,valueNum:6,transfers:[]};
 let CLUBS=[{name:'Small FC'},{name:'Big FC'},{name:'Elite FC'}];
 const SEASON={
  seasonId:'2036/37',
  market:{season:'2036/37',deals:[],proposals:[],completedCount:0,manualOnlyCleanupV1:true},
  budgets:{'Small FC':100,'Big FC':100,'Elite FC':100},
  standings:{League:[{played:0}]}
 };
 if(financeApi){
  const initialized=financeApi.initializeWorld(PLAYERS,CLUBS,SEASON.seasonId);
  PLAYERS=initialized.players;CLUBS=initialized.clubs;
  SEASON.budgets=Object.fromEntries(CLUBS.map(club=>[club.name,club.finance.transferBudgetM]));
 }
 const teamOVR={'Small FC':75,'Big FC':82,'Elite FC':86};
 const targets=[
  {playerId:'prospect-1',playerName:'Young Prospect',currentClub:'Small FC',targetClub:'Elite FC',ratingAverage:7.8,ratingSampleSize:8,goals:4,assists:2,targetPositionDepth:2,recruitmentPriority:94,clubTier:'ELITE_85_PLUS'},
  {playerId:'prospect-1',playerName:'Young Prospect',currentClub:'Small FC',targetClub:'Big FC',ratingAverage:7.8,ratingSampleSize:8,goals:4,assists:2,targetPositionDepth:1,recruitmentPriority:82,clubTier:'BIG_80_PLUS'},
  {playerId:'prospect-2',playerName:'Another Prospect',currentClub:'Small FC',targetClub:'Big FC',ratingAverage:7.5,ratingSampleSize:6,goals:3,assists:1,targetPositionDepth:1,recruitmentPriority:83,clubTier:'BIG_80_PLUS'}
 ];
 const context={
  PLAYERS,CLUBS,SEASON,MK_MAX_DEALS:5,
  getTeamPowerRating:name=>{
   const club=context.CLUBS.find(row=>row.name===name);
   if(club&&!Object.prototype.hasOwnProperty.call(club,'tactic'))club.tactic='press';
   return teamOVR[name];
  },
  window:{FOOTMOTScoutTactics:{create:()=>({recruitmentTargets:()=>targets})}},
  cloneFootmotValue:value=>value==null?value:JSON.parse(JSON.stringify(value)),
  persistMutationOrRollback:async()=>true,uvOpen:()=>{},alert:()=>{},
  parseSeasonStartYear:()=>2036,managerCareerFinanceApi:()=>financeApi,
  syncManagerCareerFinanceBudgetSeason:()=>({ok:true}),Date
 };
 if(financeApi)context.refreshManagerCareerFinanceWorld=()=>{
  const next=financeApi.initializeWorld(context.PLAYERS,context.CLUBS,context.SEASON.seasonId);
  if(next.ok){context.PLAYERS=next.players;context.CLUBS=next.clubs;}
  return next;
 };
 vm.runInNewContext(marketSource+String.fromCharCode(10)+'this.mkGenerateProposals=mkGenerateProposals;this.mkValidateDeal=mkValidateDeal;this.mkMove=mkMove;',context);
 return context;
}
function financeMarketContext(){return marketContext(Finance);}

test('AI transfer proposals prioritize young proven players for OVR-above-84 clubs first',async()=>{
 const context=marketContext();
 await context.mkGenerateProposals();
 const proposals=context.SEASON.market.proposals;
 assert.ok(proposals.length>=2);
 assert.equal(proposals[0].playerId,'prospect-1');
 assert.equal(proposals[0].to,'Elite FC');
 assert.equal(proposals[0].recruitmentTier,'ELITE_85_PLUS');
 assert.match(proposals[0].reason,/rating 7.8\/10 qua 8 trận/);
 assert.equal(proposals[1].playerId,'prospect-2');
 assert.equal(proposals[1].to,'Big FC');
 assert.ok(context.CLUBS.every(club=>!Object.prototype.hasOwnProperty.call(club,'tactic')),
  'calculating OVR for recruitment ranking must not persist default tactics');
 assert.equal(context.PLAYERS.find(p=>p.id==='prospect-1').club,'Small FC',
  'AI suggestions must not move a player before explicit confirmation');
});

test('the transfer system can build squads to 24 players, but not exceed the configured cap',()=>{
 const context=marketContext();
 const player=context.PLAYERS.find(p=>p.id==='prospect-1');
 const valid=context.mkValidateDeal(player,'Big FC',5);
 assert.equal(valid,'');
 context.PLAYERS.push(...playersFor('Big FC',13,'extra'));
 assert.equal(context.mkValidateDeal(player,'Big FC',5),'Big FC đã đủ 24 cầu thủ.');
});


function financeMarketContext(){
 const context=marketContext();
 context.window.FOOTMOTCareerScopeActive=true;
 const initialized=Finance.initializeWorld(context.PLAYERS,context.CLUBS,context.SEASON.seasonId);
 context.PLAYERS=initialized.players;
 context.CLUBS=initialized.clubs;
 context.SEASON.budgets=Object.fromEntries(context.CLUBS.map(club=>[club.name,club.finance.transferBudgetM]));
 context.managerCareerFinanceApi=()=>Finance;
 context.refreshManagerCareerFinanceWorld=()=>{
  const next=Finance.initializeWorld(context.PLAYERS,context.CLUBS,context.SEASON.seasonId);
  if(next.ok){context.PLAYERS=next.players;context.CLUBS=next.clubs;}
  return next;
 };
 return context;
}

test('confirmed AI transfer updates the player contract, buyer amortization and both club budgets',()=>{
 const context=financeMarketContext();
 const player=context.PLAYERS.find(p=>p.id==='prospect-1');
 const oldClub=context.CLUBS.find(club=>club.name==='Small FC');
 const newClub=context.CLUBS.find(club=>club.name==='Big FC');
 const sellerBudget=oldClub.finance.transferBudgetM;
 const buyerBudget=newClub.finance.transferBudgetM;
 const deal=context.mkMove(player,'Big FC',5,'ai-approved');
 const moved=context.PLAYERS.find(p=>p.id==='prospect-1');
 const seller=context.CLUBS.find(club=>club.name==='Small FC');
 const buyer=context.CLUBS.find(club=>club.name==='Big FC');
 assert.equal(moved.club,'Big FC');
 assert.equal(moved.contract.clubName,'Big FC');
 assert.equal(moved.contract.status,'active');
 assert.equal(deal.annualWageM,moved.contract.annualWageM);
 assert.equal(seller.finance.transferBudgetM,sellerBudget+5);
 assert.equal(buyer.finance.transferBudgetM,buyerBudget-5);
 assert.equal(context.SEASON.budgets['Small FC'],seller.finance.transferBudgetM);
 assert.equal(context.SEASON.budgets['Big FC'],buyer.finance.transferBudgetM);
 assert.equal(buyer.finance.transferLedger.length,1);
 assert.ok(buyer.finance.annualTransferAmortizationM>0);
 assert.ok(buyer.finance.annualAgentFeesM>0);
 assert.equal(buyer.finance.annualWageBillM,
  Math.round(context.PLAYERS.filter(p=>p.club==='Big FC').reduce((sum,p)=>sum+p.contract.annualWageM,0)*1000)/1000);
});

test('transfer validation rejects a deal that breaches the 70 percent FFP threshold',()=>{
 const context=financeMarketContext();
 const buyer=context.CLUBS.find(club=>club.name==='Big FC');
 buyer.finance.annualWageBillM=buyer.finance.annualRevenueM*0.699;
 buyer.finance.wageBudgetM=buyer.finance.annualRevenueM;
 context.SEASON.budgets['Big FC']=100;
 const player=context.PLAYERS.find(p=>p.id==='prospect-1');
 assert.match(context.mkValidateDeal(player,'Big FC',5),/vượt ngưỡng FFP 70%/);
});


test('expired contracts can move as free agents without charging a transfer fee',()=>{
 const context=financeMarketContext();
 const player=context.PLAYERS.find(p=>p.id==='prospect-1');
 player.contract.status='expired';
 assert.match(context.mkValidateDeal(player,'Big FC',5),/không được thu phí chuyển nhượng/);
 const sellerBefore=context.CLUBS.find(club=>club.name==='Small FC').finance.transferBudgetM;
 const buyerBefore=context.CLUBS.find(club=>club.name==='Big FC').finance.transferBudgetM;
 const deal=context.mkMove(player,'Big FC',0,'ai-approved');
 const moved=context.PLAYERS.find(p=>p.id==='prospect-1');
 assert.equal(deal.fee,0);
 assert.equal(moved.club,'Big FC');
 assert.equal(moved.contract.status,'active');
 assert.equal(context.CLUBS.find(club=>club.name==='Small FC').finance.transferBudgetM,sellerBefore);
 assert.equal(context.CLUBS.find(club=>club.name==='Big FC').finance.transferBudgetM,buyerBefore);
});
