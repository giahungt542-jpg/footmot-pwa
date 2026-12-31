'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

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

function marketContext(){
 const PLAYERS=[
  ...playersFor('Small FC',8,'small'),
  ...playersFor('Big FC',11,'big'),
  ...playersFor('Elite FC',11,'elite')
 ];
 PLAYERS[0]={id:'prospect-1',name:'Young Prospect',club:'Small FC',position:'ST',age:20,ovr:76,valueNum:5,transfers:[]};
 PLAYERS[1]={id:'prospect-2',name:'Another Prospect',club:'Small FC',position:'LW',age:21,ovr:77,valueNum:6,transfers:[]};
 const teamOVR={'Small FC':75,'Big FC':82,'Elite FC':86};
 const targets=[
  {playerId:'prospect-1',playerName:'Young Prospect',currentClub:'Small FC',targetClub:'Elite FC',ratingAverage:7.8,ratingSampleSize:8,goals:4,assists:2,targetPositionDepth:2,recruitmentPriority:94,clubTier:'ELITE_85_PLUS'},
  {playerId:'prospect-1',playerName:'Young Prospect',currentClub:'Small FC',targetClub:'Big FC',ratingAverage:7.8,ratingSampleSize:8,goals:4,assists:2,targetPositionDepth:1,recruitmentPriority:82,clubTier:'BIG_80_PLUS'},
  {playerId:'prospect-2',playerName:'Another Prospect',currentClub:'Small FC',targetClub:'Big FC',ratingAverage:7.5,ratingSampleSize:6,goals:3,assists:1,targetPositionDepth:1,recruitmentPriority:83,clubTier:'BIG_80_PLUS'}
 ];
 const SEASON={
  seasonId:'2036/37',
  market:{season:'2036/37',deals:[],proposals:[],completedCount:0,manualOnlyCleanupV1:true},
  budgets:{'Small FC':100,'Big FC':100,'Elite FC':100},
  standings:{League:[{played:0}]}
 };
 const context={
  PLAYERS,CLUBS:[{name:'Small FC'},{name:'Big FC'},{name:'Elite FC'}],SEASON,
  MK_MAX_DEALS:5,
  getTeamPowerRating:name=>{
   const club=context.CLUBS.find(row=>row.name===name);
   if(club&&!Object.prototype.hasOwnProperty.call(club,'tactic'))club.tactic='press';
   return teamOVR[name];
  },
  window:{FOOTMOTScoutTactics:{create:()=>({recruitmentTargets:()=>targets})}},
  cloneFootmotValue:value=>value==null?value:JSON.parse(JSON.stringify(value)),
  persistMutationOrRollback:async()=>true,
  uvOpen:()=>{},
  alert:()=>{},
  parseSeasonStartYear:()=>2036,
  Date
 };
 vm.runInNewContext(marketSource+'\nthis.mkGenerateProposals=mkGenerateProposals;this.mkValidateDeal=mkValidateDeal;',context);
 return context;
}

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
