'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Market=require('../ai/ai-manager-career-market.js');
const Finance=require('../ai/ai-manager-career-finance.js');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const seasonId='2037/38';
const careerId='career-test-001',appointmentId='appointment-test-001';
const managerScope=[seasonId,'Manager FC',careerId,appointmentId];
const round3=value=>Math.round(Number(value)*1000)/1000;
function squads(){
 const players=[];
 for(let i=0;i<9;i++)players.push({
  id:'manager-'+i,name:'Manager Player '+i,club:'Manager FC',
  ovr:i===0?83:68,valueNum:i===0?12:1,status:i===0?'Trụ cột':'Dự bị',
  age:i===0?23:27,position:['ST','CB','LB','RB','GK','CM','CAM','LW','RW'][i]
 });
 for(let i=0;i<12;i++)players.push({
  id:'buyer-'+i,name:'Buyer Player '+i,club:'Buyer FC',
  ovr:70,valueNum:3,status:'Dự bị',age:25,
  position:['GK','CB','LB','RB','CDM','CM','CAM','LW','RW','ST','CF','CB'][i]
 });
 for(let i=0;i<10;i++)players.push({
  id:'seller-'+i,name:'Seller Player '+i,club:'Seller FC',
  ovr:i===0?82:67,valueNum:i===0?10:1,status:i===0?'Trụ cột':'Dự bị',
  age:i===0?20:27,position:['ST','CB','LB','RB','GK','CM','CAM','LW','RW','CDM'][i],
  trait:i===0?'Sát thủ vòng cấm':''
 });
 return players;
}
function world(){
 const players=squads();
 const clubs=[
  {name:'Manager FC',value:3.5,powerRating:86,domesticLeague:'Premier League'},
  {name:'Buyer FC',value:4.5,powerRating:89,domesticLeague:'La Liga'},
  {name:'Seller FC',value:1.5,powerRating:72,domesticLeague:'Ligue 1'}
 ];
 const initialized=Finance.initializeWorld(players,clubs,seasonId);
 assert.equal(initialized.ok,true);
 return {players:initialized.players,clubs:initialized.clubs};
}
const teamStrengths={'Manager FC':86,'Buyer FC':89,'Seller FC':72};
function market(){
 return Market.createState(seasonId,'Manager FC',careerId,appointmentId).state;
}

test('market state is save-scoped and rejects malformed or mismatched state',()=>{
 const created=Market.createState(seasonId,'Manager FC',careerId,appointmentId);
 assert.equal(created.ok,true);
 assert.equal(created.state.seasonId,seasonId);
 assert.equal(created.state.clubName,'Manager FC');
 assert.equal(Market.readState(created.state,...managerScope).ok,true);
 assert.equal(Market.readState(created.state,seasonId,'Buyer FC',careerId,appointmentId).error,'invalid-market-state');
 assert.equal(Market.readState(created.state,seasonId,'Manager FC','another-career',appointmentId).error,'invalid-market-state',
  'offers from another Career World cannot be loaded');
 assert.equal(Market.readState(created.state,seasonId,'Manager FC',careerId,'another-appointment').error,'invalid-market-state',
  'offers from a previous appointment cannot be loaded even for the same club and season');
 assert.equal(Market.readState(created.state,'2038/39','Manager FC',careerId,appointmentId).error,'invalid-market-state',
  'offers cannot cross into another season');
 assert.equal(Market.readState({...created.state,version:99},...managerScope).error,'invalid-market-state');
});

function windowFixture(completedRounds,priorSeason=false){
 const rounds=Array.from({length:8},(_,index)=>({
  id:'career-round-'+(index+1),round:index+1,
  status:index<completedRounds?'played':'scheduled'
 }));
 const active={
  clubName:'Manager FC',careerLeagueName:'Manager Career League',
  calendar:{leagueName:'Manager Career League',seasonId,fixtures:rounds},
  seasonRecords:priorSeason?[{seasonId:'2036/37',clubName:'Manager FC'}]:[]
 };
 const season={seasonId,standings:{
  'Manager Career League':[{club:'Manager FC',played:completedRounds}]
 }};
 return {season,active};
}
test('the main transfer window opens only after a previous Career season has been completed',()=>{
 const initial=windowFixture(0,false);
 assert.equal(Market.transferWindow(initial.season,initial.active).open,false,
  'the first Career season must not begin with a free transfer window');
 const summer=windowFixture(0,true);
 const window=Market.transferWindow(summer.season,summer.active);
 assert.equal(window.open,true);
 assert.equal(window.kind,'summer');
 assert.equal(window.label,'Kỳ chuyển nhượng chính');
 assert.equal(Market.isWindowOpen(summer.season,summer.active),true);
 const afterOpeningRound=windowFixture(1,true);
 assert.equal(Market.transferWindow(afterOpeningRound.season,afterOpeningRound.active).open,false,
  'the main window closes once the new domestic season has started');
});
test('the fallback January window opens after three rounds and stays open for rounds 4–6 only',()=>{
 const afterThree=windowFixture(3,false);
 const january=Market.transferWindow(afterThree.season,afterThree.active);
 assert.equal(january.open,true);
 assert.equal(january.kind,'january');
 assert.match(january.description,/vòng 4–6/);
 assert.equal(Market.isWindowOpen(afterThree.season,afterThree.active),true);
 assert.equal(Market.transferWindow(windowFixture(5,false).season,windowFixture(5,false).active).open,true);
 assert.equal(Market.transferWindow(windowFixture(6,false).season,windowFixture(6,false).active).open,false);
});
test('transfer windows fail closed when the Career club or calendar is unavailable',()=>{
 assert.equal(Market.isWindowOpen({seasonId,standings:{}}),false);
 assert.equal(Market.isWindowOpen(null),false);
 const incomplete={seasonId,standings:{'Manager Career League':[{club:'Manager FC',played:0}]}};
 assert.equal(Market.isWindowOpen(incomplete),false);
});

test('transfer prices distinguish free agents and premium players',()=>{
 assert.equal(Market.askingFeeM({valueNum:40,ovr:90,status:'Siêu sao',contract:{status:'active'}}),56.2);
 assert.equal(Market.askingFeeM({valueNum:40,ovr:82,status:'Trụ cột',contract:{status:'active'}}),46.4);
 assert.equal(Market.askingFeeM({valueNum:40,ovr:82,contract:{status:'expired'}}),0);
});

test('AI incoming bids only target roster-safe transfers affordable under buyer FFP',()=>{
 const {players,clubs}=world();
 const result=Market.generateIncomingOffers({
  seasonId,managedClub:'Manager FC',players,clubs,teamStrengths,
  financeApi:Finance,now:'2027-01-02T10:00:00.000Z',limit:5
 });
 assert.equal(result.ok,true);
 assert.ok(result.offers.length>0);
 assert.ok(result.offers.length<=5);
 for(const offer of result.offers){
  assert.equal(offer.fromClub,'Manager FC');
  assert.notEqual(offer.toClub,'Manager FC');
  assert.equal(offer.status,'pending');
  assert.ok(offer.expiresAt>offer.offeredAt);
  const buyer=clubs.find(club=>club.name===offer.toClub);
  const checked=Finance.canRegisterTransfer(buyer.finance,{
   id:'test-'+offer.id,playerId:offer.playerId,feeM:offer.feeM,
   annualWageM:offer.annualWageM,contractYears:offer.contractYears,
   agentFeeRate:offer.agentFeeRate,signedSeasonId:seasonId
  });
  assert.equal(checked.ok,true);
 }
});

test('incoming bids cannot be generated when the seller would fall below eight players',()=>{
 const {players,clubs}=world();
 const result=Market.generateIncomingOffers({
  seasonId,managedClub:'Manager FC',players:players.filter(player=>player.id!=='manager-8'),
  clubs,teamStrengths,financeApi:Finance,now:'2027-01-02T10:00:00.000Z'
 });
 assert.equal(result.ok,true);
 assert.deepEqual(result.offers,[]);
});

test('a powerful manager club receives a stronger target ranking advantage',()=>{
 const {players,clubs}=world();
 const scout=[{
  playerId:'seller-0',targetClub:'Manager FC',recruitmentPriority:90,
  ratingAverage:8.1,ratingSampleSize:8,goals:5,assists:3
 }];
 const result=Market.rankTargets({
  players,clubs,managedClub:'Manager FC',managerClubStrength:86,
  teamStrengths,scoutTargets:scout,limit:20
 });
 assert.equal(result.ok,true);
 const target=result.targets.find(item=>item.playerId==='seller-0');
 assert.ok(target);
 assert.equal(target.recruitmentTier,'ELITE_85_PLUS');
 assert.equal(target.advantage,'Lợi thế tuyển mộ rất mạnh (CLB OVR trên 84)');
 assert.equal(target.scoutEvidence.ratingSampleSize,8);
 assert.ok(target.recruitmentPriority>0);
});

test('a target list excludes the manager club and sellers left with fewer than eight players',()=>{
 const {players,clubs}=world();
 const result=Market.rankTargets({
  players,clubs,managedClub:'Manager FC',managerClubStrength:76,
  teamStrengths,limit:30
 });
 assert.equal(result.ok,true);
 assert.ok(result.targets.every(target=>target.currentClub!=='Manager FC'));
 assert.ok(result.targets.every(target=>players.filter(player=>player.club===target.currentClub).length>8));
});

test('the shortlist includes suitable players with and without traits',()=>{
 const {players,clubs}=world();
 const result=Market.rankTargets({
  players,clubs,managedClub:'Manager FC',managerClubStrength:86,
  teamStrengths,limit:30
 });
 assert.equal(result.ok,true);
 assert.ok(result.targets.length>0);
 assert.ok(result.targets.some(target=>target.hasTrait&&target.trait));
 assert.ok(result.targets.some(target=>!target.hasTrait&&!target.trait));
});
test('recommended targets expose their real player trait, market value and club asking price',()=>{
 const {players,clubs}=world();
 const result=Market.rankTargets({
  players,clubs,managedClub:'Manager FC',managerClubStrength:86,
  teamStrengths,limit:30
 });
 assert.equal(result.ok,true);
 const target=result.targets.find(item=>item.playerId==='seller-0');
 assert.ok(target);
 assert.equal(target.trait,'Sát thủ vòng cấm');
 assert.equal(target.hasTrait,true);
 assert.equal(target.marketValueM,10);
 assert.equal(target.askingFeeM,13.5);
 assert.equal(target.position,'ST');
});
test('OVR progression changes the asking price and a trait adds a clear premium',()=>{
 const base={valueNum:50,status:'Trụ cột',age:26,contract:{status:'active'}};
 const before=Market.askingFeeM({...base,ovr:82});
 const afterValue=base.valueNum*Math.pow(1.045,5);
 const after=Market.askingFeeM({...base,valueNum:afterValue,ovr:87});
 const traited=Market.askingFeeM({...base,valueNum:afterValue,ovr:87,trait:'Sát thủ vòng cấm'});
 assert.ok(after>before,'a five-point OVR rise must lift the saved market value before pricing');
 assert.ok(traited>after,'a player with a defined trait must cost more than an equivalent player without one');
 assert.ok(traited>=after*1.15&&traited<=after*1.17,'trait premium should be approximately 16%');
});

test('elite trait assignment targets 40–55% of OVR 86+ players and respects positions',()=>{
 const positions=['GK','CB','LB','RB','CDM','CM','CAM','LM','RM','LW','RW','ST','CF','SS','LWB','RWB'];
 const players=Array.from({length:40},(_,index)=>({
  id:'elite-'+index,name:'Elite '+index,club:'Elite FC',
  ovr:86+(index%8),position:positions[index%positions.length],trait:''
 }));
 const result=Market.assignEliteTraits(players,'2037/38');
 assert.equal(result.ok,true);
 assert.ok(result.targetShare>=0.40&&result.targetShare<=0.55);
 const traited=result.players.filter(player=>player.ovr>=86&&player.trait);
 const share=traited.length/40;
 assert.ok(share>=0.40&&share<=0.55,'actual high-OVR trait share should stay within the requested band');
 for(const player of traited){
  const positions=String(player.position).split(/[\\/;,]/).map(value=>value.trim().toUpperCase());
  assert.ok(positions.some(position=>Market.TRAIT_POOLS[position]?.includes(player.trait)),
   player.position+' must receive a trait compatible with at least one listed position');
 }
 const again=Market.assignEliteTraits(players,'2037/38');
 assert.deepEqual(result.assigned,again.assigned,'trait assignment must be deterministic for a season');
});

test('existing elite traits are preserved when at least one listed position supports them',()=>{
 const players=[
  {id:'beckham',ovr:88,position:'RM/CM/RW',trait:'Vua sút phạt'},
  {id:'szobo',ovr:87,position:'CDM/CM',trait:'Vua sút phạt'},
  {id:'valverde',ovr:87,position:'CDM/RB/RM/RW',trait:'Sút 1 chạm'},
  {id:'bergkamp',ovr:87,position:'SS/CF',trait:'Nhạc trưởng'},
  {id:'lampard',ovr:88,position:'CM/CDM/CAM',trait:'Sút 1 chạm'}
 ];
 const result=Market.assignEliteTraits(players,'2037/38');
 assert.equal(result.ok,true);
 assert.equal(result.assigned.length,0,'compatible traits should not be replaced');
 assert.deepEqual(result.players.map(player=>player.trait),players.map(player=>player.trait));
});

test('existing elite traits are corrected when none of a player\'s listed positions supports them',()=>{
 const players=[
  {id:'wrong-gk-trait',ovr:88,position:'CB',trait:'Siêu phản xạ'},
  {id:'wrong-vision-trait',ovr:87,position:'ST',trait:'Nhãn quang'},
  {id:'wrong-defender-trait',ovr:87,position:'LW/RW',trait:'Cao thủ tắc bóng'},
  {id:'wrong-penalty-trait',ovr:87,position:'CDM',trait:'Thánh penalty'},
  {id:'wrong-striker-trait',ovr:88,position:'RB',trait:'Sát thủ vòng cấm'}
 ];
 const result=Market.assignEliteTraits(players,'2037/38');
 assert.equal(result.ok,true);
 assert.equal(result.assigned.length,5,'all incompatible traits must be corrected');
 for(const player of result.players){
  const positions=String(player.position).split(/[\\/;,]/).map(value=>value.trim().toUpperCase());
  assert.ok(positions.some(position=>Market.TRAIT_POOLS[position]?.includes(player.trait)),
   player.id+' must receive a compatible trait');
 }
});

test('prime-form and experienced players receive explicit market profiles',()=>{
 const {players,clubs}=world();
 players.push(
  {id:'prime-form',name:'Prime Form',club:'Seller FC',ovr:84,valueNum:28,
   age:26,position:'CM',status:'Trụ cột',trait:'Nhạc trưởng'},
  {id:'experienced',name:'Experienced',club:'Seller FC',ovr:81,valueNum:18,
   age:38,position:'CB',status:'Trụ cột',trait:'Cao thủ tắc bóng'}
 );
 const playerStats=[
  {playerId:'prime-form',matches:20,averageRating:7.8,goals:8,assists:9},
  {playerId:'experienced',matches:18,averageRating:7.1,goals:1,assists:2}
 ];
 const result=Market.rankTargets({
  players,clubs,managedClub:'Manager FC',managerClubStrength:86,
  teamStrengths,playerStats,limit:30
 });
 assert.equal(result.ok,true);
 const prime=result.targets.find(item=>item.playerId==='prime-form');
 const veteran=result.targets.find(item=>item.playerId==='experienced');
 assert.equal(prime.marketProfile,'Phong độ cao');
 assert.equal(prime.scoutEvidence.ratingAverage,7.8);
 assert.equal(veteran.marketProfile,'Cầu thủ giàu kinh nghiệm');
});

test('blockbuster offers have a deterministic 20% window roll and exceed EUR 90M',()=>{
 const players=Array.from({length:9},(_,index)=>({
  id:'manager-'+index,name:'Manager '+index,club:'Manager FC',
  ovr:index===0?91:68,valueNum:index===0?70:1,age:index===0?25:27,
  position:index===0?'ST':['GK','CB','LB','RB','CDM','CM','CAM','RW'][index-1],
  status:index===0?'Siêu sao':'Dự bị',
  trait:index===0?'Sát thủ vòng cấm':'',
  contract:{status:'active'}
 }));
 const buyers=Array.from({length:10},(_,index)=>({
  id:'buyer-'+index,name:'Buyer '+index,club:'Buyer FC',ovr:70,
  age:26,position:['GK','CB','LB','RB','CDM','CM','CAM','RW','LW','ST'][index],
  valueNum:2,contract:{status:'active'}
 }));
 const clubs=[
  {name:'Manager FC',finance:{seasonId,transferBudgetM:40}},
  {name:'Buyer FC',finance:{seasonId,transferBudgetM:150}}
 ];
 const financeApi={
  createContract:()=>({ok:true,contract:{annualWageM:2,contractYears:3}}),
  canRegisterTransfer:()=>({ok:true})
 };
 const input={
  seasonId,windowId:'blockbuster-test-1',managedClub:'Manager FC',
  players:[...players,...buyers],clubs,
  teamStrengths:{'Manager FC':80,'Buyer FC':82},
  budgets:{'Manager FC':40,'Buyer FC':150},financeApi,
  now:'2027-01-02T10:00:00.000Z',limit:5
 };
 const result=Market.generateIncomingOffers(input);
 assert.equal(result.ok,true);
 assert.equal(result.blockbusterRoll,2);
 assert.equal(result.blockbusterTriggered,true);
 const offer=result.offers.find(item=>item.isBlockbuster);
 assert.ok(offer);
 assert.ok(offer.feeM>90);
 assert.equal(offer.fromClub,'Manager FC');
 assert.equal(offer.toClub,'Buyer FC');
});
 
test('seller responses accept fair bids, counter near-ask bids and reject low bids',()=>{
 const player={valueNum:10,ovr:82,status:'Trụ cột',contract:{status:'active'}};
 assert.equal(Market.evaluateBid(player,11.6).status,'accepted');
 assert.equal(Market.evaluateBid(player,10.2).status,'countered');
 assert.equal(Market.evaluateBid(player,5).status,'rejected');
 assert.equal(Market.evaluateBid({valueNum:20,contract:{status:'expired'}},0).status,'accepted');
});

test('sending an offer records the seller response without moving any player',()=>{
 const state=market();
 const target={
  playerId:'seller-0',playerName:'Seller Player 0',currentClub:'Seller FC',
  marketValueM:10,ovr:82,status:'Trụ cột',
  contract:{status:'active'},annualWageM:1.2,contractYears:3
 };
 const counter=Market.createOutgoingOffer(state,target,10.2,'2027-01-02T10:00:00.000Z');
 assert.equal(counter.ok,true);
 assert.equal(counter.offer.status,'countered');
 assert.equal(counter.offer.counterFeeM,11.6);
 assert.equal(counter.state.outgoingOffers.length,1);
 const full=Market.createOutgoingOffer(state,target,11.6,'2027-01-02T10:00:00.000Z');
 assert.equal(full.offer.status,'accepted');
 assert.equal(state.outgoingOffers.length,0,'pure market decisions never mutate the source save');
});

test('one player cannot have repeated live buying negotiations in the same window',()=>{
 const state=market();
 const target={playerId:'seller-0',playerName:'Seller Player 0',currentClub:'Seller FC',
  marketValueM:10,ovr:82,status:'Trụ cột',contract:{status:'active'},annualWageM:1,contractYears:3};
 const first=Market.createOutgoingOffer(state,target,10.2,'2027-01-02T10:00:00.000Z');
 assert.equal(first.ok,true);
 assert.equal(Market.createOutgoingOffer(first.state,target,11.6,'2027-01-02T11:00:00.000Z').error,'player-already-negotiated');
});

test('incoming offers can be accepted or rejected, and offer IDs cannot be replayed',()=>{
 const state=market();
 const offer={
  id:'incoming-1',playerId:'manager-0',playerName:'Manager Player 0',
  fromClub:'Manager FC',toClub:'Buyer FC',feeM:12,annualWageM:2,
  contractYears:3,agentFeeRate:0.05,offeredAt:'2027-01-02T00:00:00.000Z',
  expiresAt:'2027-01-16T00:00:00.000Z',status:'pending'
 };
 const withOffer={...state,incomingOffers:[offer]};
 const accepted=Market.updateOffer(withOffer,'incoming',offer.id,'accepted');
 assert.equal(accepted.ok,true);
 assert.equal(accepted.state.incomingOffers[0].status,'accepted');
 assert.equal(Market.updateOffer(accepted.state,'incoming',offer.id,'rejected').error,'offer-already-processed');
 const duplicateSide={...offer,fromClub:'Buyer FC',toClub:'Manager FC',status:'countered'};
 assert.equal(Market.readState({...withOffer,outgoingOffers:[duplicateSide]},...managerScope).error,'duplicate-market-id');
});

test('transfer window has five completed deals and does not count unaccepted offers',()=>{
 let state=market();
 const offerCount=Market.canCompleteDeal({
  deals:[],incomingOffers:[{status:'pending'}],outgoingOffers:[{status:'countered'}]
 });
 assert.equal(offerCount.ok,true);
 for(let i=0;i<5;i++){
  const recorded=Market.recordDeal(state,{
   id:'deal-'+i,playerId:'p-'+i,playerName:'Player '+i,
   fromClub:'Seller FC',toClub:'Manager FC',feeM:i,
   completedAt:'2027-01-02T10:00:00.000Z'
  });
  assert.equal(recorded.ok,true);state=recorded.state;
 }
 assert.equal(Market.canCompleteDeal(state).ok,false);
 assert.equal(Market.recordDeal(state,{
  id:'deal-6',playerId:'p-6',playerName:'Player 6',fromClub:'Seller FC',
  toClub:'Manager FC',feeM:2,completedAt:'2027-01-02T10:00:00.000Z'
 }).error,'window-deal-limit');
});

function buildManagerMarketScopeHarness(initialMarket){
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const start=html.indexOf('function managerCareerMarketApi(){');
 const end=html.indexOf('function managerCareerMarketTargets(active){',start);
 assert.ok(start>=0&&end>start,'market scope read/store helpers are extractable');
 const season={
  seasonId,managerCareer:{world:{careerId},active:{
   clubName:'Manager FC',appointmentId,status:'active'
  }},
  managerCareerMarket:structuredClone(initialMarket)
 };
 const context={window:{FOOTMOTManagerCareerMarket:Market},SEASON:season};
 vm.runInNewContext(html.slice(start,end)+
  '\nthis.__readMarket=managerCareerMarketRead;this.__storeMarket=managerCareerMarketStore;',context);
 return {context,season,active:season.managerCareer.active};
}

test('reading a new appointment market is side-effect free; old scope is archived only on write',()=>{
 const previous=Market.createState(seasonId,'Manager FC','career-old','appointment-old').state;
 previous.incomingOffers.push({
  id:'old-scope-offer',playerId:'old-player',playerName:'Old Player',
  fromClub:'Manager FC',toClub:'Buyer FC',feeM:2,annualWageM:1,
  contractYears:2,agentFeeRate:0.05,offeredAt:'2027-01-02T00:00:00.000Z',
  expiresAt:'2027-01-09T00:00:00.000Z',status:'pending'
 });
 const harness=buildManagerMarketScopeHarness(previous);
 const beforeRead=structuredClone(harness.season);
 const read=harness.context.__readMarket(harness.active);
 assert.equal(read.ok,true);
 assert.equal(read.state.careerId,careerId);
 assert.equal(read.state.appointmentId,appointmentId);
 assert.deepEqual(harness.season,beforeRead,
  'rendering a new appointment market must not mutate the active save or archive history');

 const stored=harness.context.__storeMarket(harness.active,read.state);
 assert.equal(stored.ok,true);
 assert.equal(harness.season.managerCareerMarket.careerId,careerId);
 assert.equal(harness.season.managerCareerMarket.appointmentId,appointmentId);
 assert.equal(harness.season.managerCareerMarketHistory.length,1);
 assert.equal(harness.season.managerCareerMarketHistory[0].careerId,'career-old');
 assert.equal(harness.season.managerCareerMarketHistory[0].appointmentId,'appointment-old');

 const beforeSecondRead=structuredClone(harness.season);
 const second=harness.context.__readMarket(harness.active);
 assert.equal(second.ok,true);
 assert.equal(JSON.stringify(harness.season),JSON.stringify(beforeSecondRead),
  'reading an already scoped market also stays side-effect free');
 assert.equal(harness.season.managerCareerMarketHistory.length,1,
  'the same previous appointment is archived exactly once');
});

function managerTransferHarness({careerScopeActive=true}={}){
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const start=source.indexOf('function managerCareerApplyTransfer(input){');
 const end=source.indexOf('function managerCareerMarketSnapshot(){',start);
 assert.ok(start>=0&&end>start,'the app should expose the single guarded transfer transaction');
 const fn=source.slice(start,end);
 const basePlayers=[];
 for(const club of ['Manager FC','Buyer FC','Seller FC']){
  for(let i=0;i<9;i++)basePlayers.push({
   id:club.toLowerCase().replaceAll(' ','-')+'-'+i,
   name:club+' Player '+i,club,ovr:i===0?78:67,
   valueNum:i===0?8:1,status:i===0?'Trụ cột':'Dự bị',
   age:i===0?23:27,position:['ST','CB','LB','RB','GK','CM','CAM','LW','RW'][i]
  });
 }
 const baseClubs=[
  {name:'Manager FC',value:4,powerRating:80,domesticLeague:'Premier League'},
  {name:'Buyer FC',value:4,powerRating:79,domesticLeague:'La Liga'},
  {name:'Seller FC',value:3,powerRating:75,domesticLeague:'Ligue 1'}
 ];
 const initialized=Finance.initializeWorld(basePlayers,baseClubs,seasonId);
 assert.equal(initialized.ok,true);
 const initialPlayers=initialized.players,initialClubs=initialized.clubs;
 const season={
  seasonId,standings:{
   'Premier League':[{club:'Manager FC',played:0},{club:'Manager Rival',played:0}],
   'La Liga':[{club:'Buyer FC',played:0},{club:'Buyer Rival',played:0}],
   'Ligue 1':[{club:'Seller FC',played:0},{club:'Seller Rival',played:0}]
  },
  budgets:Object.fromEntries(initialClubs.map(club=>[club.name,club.finance.transferBudgetM])),
  managerCareer:{version:1,world:{careerId},active:{clubName:'Manager FC',appointmentId,status:'active',calendar:{
    version:1,seasonId,leagueName:'Premier League',
    fixtures:Array.from({length:38},(_,index)=>({
     id:'manager-test-round-'+(index+1),round:index+1,
     status:index<3?'played':'scheduled',home:'Manager FC',away:'Manager Rival'
    }))
   },careerLeagueName:'Premier League',seasonRecords:[]}},
  managerCareerMarket:Market.createState(seasonId,'Manager FC',careerId,appointmentId).state
 };
 const context={
  Finance,Market,SEASON:season,PLAYERS:initialPlayers,CLUBS:initialClubs,
  window:{FOOTMOTCareerScopeActive:careerScopeActive},
  managerCareerFinanceApi:()=>Finance,
  managerCareerMarketApi:()=>Market,
  managerCareerApi:()=>({read:current=>({ok:true,active:current.managerCareer.active})}),
  managerCareerMarketRead:active=>Market.readState(
   context.SEASON.managerCareerMarket,context.SEASON.seasonId,active.clubName,
   context.SEASON.managerCareer.world.careerId,active.appointmentId
  ),
  mkStartYear:()=>2037,
  roundFinanceValue:value=>Math.round(Number(value)*1000)/1000
 };
 vm.createContext(context);
 vm.runInContext(fn+'\nthis.__applyTransfer=managerCareerApplyTransfer;',context);
 return {context,players:initialPlayers,clubs:initialClubs,season};
}
function installIncomingOffer(h,playerId,feeM,id){
 const player=h.context.PLAYERS.find(item=>item.id===playerId);
 const contract=Finance.createContract(player,seasonId).contract;
 const offer={
  id,playerId,playerName:player.name,fromClub:'Manager FC',toClub:'Buyer FC',
  feeM,annualWageM:contract.annualWageM,contractYears:contract.contractYears,
  agentFeeRate:0.05,offeredAt:'2027-01-02T10:00:00.000Z',
  expiresAt:'2027-01-16T10:00:00.000Z',status:'pending'
 };
 const state=h.context.SEASON.managerCareerMarket;
 h.context.SEASON.managerCareerMarket={...state,incomingOffers:[...state.incomingOffers,offer]};
 return offer;
}
function installAcceptedOutgoingOffer(h,playerId,feeM){
 const player=h.context.PLAYERS.find(item=>item.id===playerId);
 const contract=Finance.createContract(player,seasonId).contract;
 const state=h.context.SEASON.managerCareerMarket;
 const created=Market.createOutgoingOffer(state,{
  playerId:player.id,playerName:player.name,currentClub:player.club,
  // Keep this transaction fixture's accepted bid deterministic; separate
  // negotiation tests exercise realistic asking-price/counteroffer behavior.
  marketValueM:1,ovr:60,status:'Dự bị',
  contract:null,annualWageM:contract.annualWageM,
  contractYears:contract.contractYears
 },feeM,'2027-01-02T10:00:00.000Z');
 assert.equal(created.ok,true);
 const accepted=Market.updateOffer(created.state,'outgoing',created.offer.id,'accepted');
 assert.equal(accepted.ok,true);
 h.context.SEASON.managerCareerMarket=accepted.state;
 return accepted.offer;
}

test('career transfer transaction refuses to run in the ordinary AI World scope',()=>{
 const h=managerTransferHarness({careerScopeActive:false});
 const before={players:structuredClone(h.context.PLAYERS),clubs:structuredClone(h.context.CLUBS),
  season:structuredClone(h.context.SEASON)};
 const result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',
  feeM:2.5,dealId:'ordinary-world-forbidden'
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'career-scope-required');
 assert.deepEqual(h.context.PLAYERS,before.players);
 assert.deepEqual(h.context.CLUBS,before.clubs);
 assert.deepEqual(h.context.SEASON,before.season);
});

test('manager sale credits seller and charges buyer with synchronized contracts, ledgers and FFP',()=>{
 const h=managerTransferHarness();
 const playerId='manager-fc-0';
 const player=h.context.PLAYERS.find(row=>row.id===playerId);
 const beforeSeller=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 const beforeBuyer=h.context.CLUBS.find(club=>club.name==='Buyer FC').finance;
 const fee=2.5,offer=installIncomingOffer(h,playerId,fee,'manager-sale-offer');
 const dealId='mcm-deal:'+offer.id;
 const result=h.context.__applyTransfer({
  playerId,fromClub:'Manager FC',toClub:'Buyer FC',feeM:fee,dealId,
  annualWageM:offer.annualWageM,contractYears:offer.contractYears,
  agentFeeRate:offer.agentFeeRate,completedAt:'2027-01-02T10:00:00.000Z'
 });
 assert.equal(result.ok,true);
 const moved=h.context.PLAYERS.find(row=>row.id===playerId);
 const seller=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 const buyer=h.context.CLUBS.find(club=>club.name==='Buyer FC').finance;
 assert.equal(moved.club,'Buyer FC');
 assert.equal(moved.contract.clubName,'Buyer FC');
 assert.equal(moved.contract.status,'active');
 assert.equal(seller.transferBudgetM,round3(beforeSeller.transferBudgetM+fee));
 assert.equal(seller.cashM,round3(beforeSeller.cashM+fee));
 assert.equal(seller.saleLedger.some(entry=>entry.id===dealId),true);
 assert.equal(buyer.transferBudgetM,round3(beforeBuyer.transferBudgetM-fee));
 assert.equal(buyer.cashM,round3(beforeBuyer.cashM-fee));
 assert.equal(buyer.transferLedger.some(entry=>entry.id===dealId),true);
 assert.ok(seller.annualWageBillM<beforeSeller.annualWageBillM);
 assert.ok(buyer.annualWageBillM>beforeBuyer.annualWageBillM);
 assert.equal(seller.ffp.status,'compliant');
 assert.equal(buyer.ffp.status,'compliant');
 assert.equal(h.context.SEASON.budgets['Manager FC'],seller.transferBudgetM);
 assert.equal(h.context.SEASON.budgets['Buyer FC'],buyer.transferBudgetM);
 assert.equal(result.deal.fromClub,'Manager FC');
 assert.equal(result.deal.toClub,'Buyer FC');
});

test('failed buyer FFP check leaves both clubs, player ownership, contracts and budgets untouched',()=>{
 const h=managerTransferHarness();
 const buyer=h.context.CLUBS.find(club=>club.name==='Buyer FC');
 buyer.finance={
  ...buyer.finance,
  annualWageBillM:buyer.finance.annualRevenueM*0.69,
  wageBudgetM:buyer.finance.annualRevenueM,
  transferBudgetM:100,cashM:100
 };
 h.context.SEASON.budgets['Buyer FC']=100;
 const playersBefore=JSON.stringify(h.context.PLAYERS);
 const clubsBefore=JSON.stringify(h.context.CLUBS);
 const budgetsBefore=JSON.stringify(h.context.SEASON.budgets);
 const offer=installIncomingOffer(h,'manager-fc-0',20,'manager-market-ffp-offer');
 const result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',
  feeM:20,dealId:'mcm-deal:'+offer.id,annualWageM:offer.annualWageM,
  contractYears:offer.contractYears,agentFeeRate:offer.agentFeeRate
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'ffp-limit');
 assert.equal(JSON.stringify(h.context.PLAYERS),playersBefore);
 assert.equal(JSON.stringify(h.context.CLUBS),clubsBefore);
 assert.equal(JSON.stringify(h.context.SEASON.budgets),budgetsBefore);
});

test('transaction enforces seller and buyer roster bounds and checks the managed-club permission',()=>{
 const h=managerTransferHarness();
 h.context.PLAYERS=h.context.PLAYERS.filter(player=>player.club!=='Manager FC'||player.id!=='manager-fc-8');
 let result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',feeM:1,dealId:'min-seller'
 });
 assert.equal(result.error,'seller-squad-limit');
 h.context.PLAYERS.push({...h.players.find(player=>player.id==='manager-fc-8')});
 for(let i=0;i<15;i++)h.context.PLAYERS.push({
  id:'buyer-extra-'+i,name:'Buyer Extra '+i,club:'Buyer FC',
  ovr:65,valueNum:1,status:'Dự bị',age:25,position:'CM'
 });
 result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',feeM:1,dealId:'max-buyer'
 });
 assert.equal(result.error,'buyer-squad-limit');
});

test('the transaction refuses to operate after the transfer window closes',()=>{
 const h=managerTransferHarness();
 h.context.SEASON.standings['Premier League'][0].played=1;
 h.context.SEASON.managerCareer.active.calendar.fixtures.forEach(fixture=>{
  if(fixture.round>1)fixture.status='scheduled';
 });
 const before=JSON.stringify(h.context.PLAYERS);
 const result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',feeM:1,dealId:'closed-window'
 });
 assert.equal(result.error,'transfer-window-closed');
 assert.equal(JSON.stringify(h.context.PLAYERS),before);
});

test('expired inbound offers can be regenerated with a fresh offer identity',()=>{
 const {players,clubs}=world();
 const first=Market.generateIncomingOffers({
  seasonId,managedClub:'Manager FC',players,clubs,teamStrengths,
  financeApi:Finance,now:'2027-01-02T10:00:00.000Z',limit:5
 });
 assert.ok(first.offers.length>0);
 const renewed=Market.generateIncomingOffers({
  seasonId,managedClub:'Manager FC',players,clubs,teamStrengths,
  financeApi:Finance,now:'2027-01-17T10:00:00.000Z',
  existingOffers:first.offers,limit:5
 });
 assert.ok(renewed.offers.length>0);
 assert.notEqual(renewed.offers[0].id,first.offers[0].id);
});

test('expired counteroffers no longer block a new negotiation for the same player',()=>{
 const state=market();
 const target={playerId:'seller-0',playerName:'Seller Player 0',currentClub:'Seller FC',
  marketValueM:10,ovr:82,status:'Trụ cột',contract:{status:'active'},annualWageM:1,contractYears:3};
 const first=Market.createOutgoingOffer(state,target,10.2,'2027-01-02T10:00:00.000Z');
 assert.equal(first.offer.status,'countered');
 assert.equal(Market.createOutgoingOffer(first.state,target,11.6,'2027-01-17T10:00:00.000Z').ok,true);
});

test('manager purchase moves a real player in and credits the selling club',()=>{
 const h=managerTransferHarness();
 const sellerBefore=h.context.CLUBS.find(club=>club.name==='Seller FC').finance;
 const managerBefore=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 const offer=installAcceptedOutgoingOffer(h,'seller-fc-0',3.25);
 const dealId='mcm-deal:'+offer.id;
 const result=h.context.__applyTransfer({
  playerId:'seller-fc-0',fromClub:'Seller FC',toClub:'Manager FC',
  feeM:3.25,dealId,annualWageM:offer.annualWageM,
  contractYears:offer.contractYears,agentFeeRate:offer.agentFeeRate
 });
 assert.equal(result.ok,true,'purchase transaction rejected: '+result.error);
 assert.equal(h.context.PLAYERS.find(player=>player.id==='seller-fc-0').club,'Manager FC');
 const seller=h.context.CLUBS.find(club=>club.name==='Seller FC').finance;
 const manager=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 assert.equal(seller.transferBudgetM,round3(sellerBefore.transferBudgetM+3.25));
 assert.equal(seller.saleLedger.some(entry=>entry.id===dealId),true);
 assert.equal(manager.transferBudgetM,round3(managerBefore.transferBudgetM-3.25));
 assert.equal(manager.transferLedger.some(entry=>entry.id===dealId),true);
 assert.equal(manager.ffp.status,'compliant');
});

test('accepted offer terms cannot be altered by the transfer caller',()=>{
 const h=managerTransferHarness();
 const offer=installIncomingOffer(h,'manager-fc-0',2.5,'manager-sale-terms-offer');
 const before={players:JSON.stringify(h.context.PLAYERS),clubs:JSON.stringify(h.context.CLUBS),
  season:JSON.stringify(h.context.SEASON)};
 const result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',
  feeM:2.5,dealId:'mcm-deal:'+offer.id,
  annualWageM:offer.annualWageM+1,contractYears:offer.contractYears,
  agentFeeRate:offer.agentFeeRate
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'offer-required');
 assert.equal(JSON.stringify(h.context.PLAYERS),before.players);
 assert.equal(JSON.stringify(h.context.CLUBS),before.clubs);
 assert.equal(JSON.stringify(h.context.SEASON),before.season);
});

test('a manager cannot bypass the offer process with a direct transfer call',()=>{
 const h=managerTransferHarness();
 const before={players:JSON.stringify(h.context.PLAYERS),clubs:JSON.stringify(h.context.CLUBS),
  season:JSON.stringify(h.context.SEASON)};
 const result=h.context.__applyTransfer({
  playerId:'manager-fc-0',fromClub:'Manager FC',toClub:'Buyer FC',
  feeM:1,dealId:'mcm-deal:unapproved-direct-transfer'
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'offer-required');
 assert.equal(JSON.stringify(h.context.PLAYERS),before.players);
 assert.equal(JSON.stringify(h.context.CLUBS),before.clubs);
 assert.equal(JSON.stringify(h.context.SEASON),before.season);
});

test('a manager cannot move players between two unrelated clubs',()=>{
 const h=managerTransferHarness();
 const playersBefore=JSON.stringify(h.context.PLAYERS);
 const result=h.context.__applyTransfer({
  playerId:'seller-fc-0',fromClub:'Seller FC',toClub:'Buyer FC',
  feeM:1,dealId:'unauthorized-third-party-deal'
 });
 assert.equal(result.ok,false);
 assert.equal(result.error,'invalid-deal');
 assert.equal(JSON.stringify(h.context.PLAYERS),playersBefore);
});

test('Manager Career market is scoped to the managed club while the global market remains locked',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const sw=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
 assert.match(html,/function managerCareerTransferMarketHtml\(active\)/,
  'the managed club has its own transfer market dashboard');
 assert.match(html,/managerCareerTransferMarketHtml\(active\)/,
  'the dashboard actually renders the managed club market');
 assert.match(html,/function managerCareerApplyTransfer\(input\)/,
  'all manager transfers use the central guarded transaction');
 assert.match(html,/function managerCareerBlocksWorldMarket\(action\)[\s\S]*?Thị trường chuyển nhượng HLV/,
  'the global world market remains blocked while the manager career is active');
 assert.match(html,/function mkManagerCareerBlocksWorldMarket\(action\)[\s\S]*?Thị trường chuyển nhượng HLV/,
  'legacy transfer mutation handlers cannot bypass the manager-scoped market');
 assert.ok(html.includes('<script src="ai/ai-manager-career-market.js"></script>'));
 assert.ok(sw.includes("'ai/ai-manager-career-market.js'"),
  'the new market module is cached for offline use');
});

test('market records cannot contain offers or completed deals for two unrelated clubs',()=>{
 const state=market();
 const badIncoming={
  id:'bad-incoming',playerId:'p1',playerName:'P1',fromClub:'Other A',toClub:'Other B',
  feeM:2,annualWageM:1,contractYears:3,agentFeeRate:0.05,
  offeredAt:'2027-01-02T00:00:00.000Z',expiresAt:'2027-01-16T00:00:00.000Z',status:'pending'
 };
 assert.equal(Market.readState({...state,incomingOffers:[badIncoming]},...managerScope).error,'invalid-market-state');
 const externalDeal={
  id:'bad-deal',playerId:'p2',playerName:'P2',fromClub:'Other A',toClub:'Other B',
  feeM:2,completedAt:'2027-01-02T10:00:00.000Z',status:'completed'
 };
 assert.equal(Market.recordDeal(state,externalDeal).error,'invalid-deal');
});

function buildIncomingOfferHandlerHarness({confirm=true,persistSuccess=true}={}){
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const extract=(start,end)=>{
  const a=html.indexOf(start),b=html.indexOf(end,a);
  assert.ok(a>=0&&b>a,'handler block should be extractable: '+start);
  return html.slice(a,b);
 };
 const readStore=extract('function managerCareerMarketScope(active){','function managerCareerMarketTargets(active){');
 const snapshots=extract('function managerCareerMarketSnapshot(){','async function managerCareerGenerateIncomingBids(){');
 const transfer=extract('function managerCareerApplyTransfer(input){','function managerCareerMarketSnapshot(){');
 const handler=extract('async function managerCareerAcceptIncomingOffer(offerId){','async function managerCareerSendTransferBid(playerId){');
 const basePlayers=[],baseClubs=[
  {name:'Manager FC',value:4,powerRating:80,domesticLeague:'Premier League'},
  {name:'Buyer FC',value:4,powerRating:79,domesticLeague:'La Liga'},
  {name:'Seller FC',value:3,powerRating:75,domesticLeague:'Ligue 1'}
 ];
 for(const club of baseClubs)for(let i=0;i<9;i++)basePlayers.push({
  id:club.name.toLowerCase().replaceAll(' ','-')+'-'+i,
  name:club.name+' Player '+i,club:club.name,ovr:i===0?78:67,
  valueNum:i===0?8:1,status:i===0?'Trụ cột':'Dự bị',
  age:i===0?23:27,position:['ST','CB','LB','RB','GK','CM','CAM','LW','RW'][i]
 });
 const initialized=Finance.initializeWorld(basePlayers,baseClubs,seasonId);
 assert.equal(initialized.ok,true);
 const player=initialized.players.find(item=>item.id==='manager-fc-0');
 const contract=Finance.createContract(player,seasonId).contract;
 const offer={
  id:'incoming-integration-1',playerId:player.id,playerName:player.name,
  fromClub:'Manager FC',toClub:'Buyer FC',feeM:2.5,
  annualWageM:contract.annualWageM,contractYears:contract.contractYears,
  agentFeeRate:0.05,offeredAt:'2027-01-02T00:00:00.000Z',
  expiresAt:'2027-01-16T00:00:00.000Z',status:'pending'
 };
 const createdState=Market.createState(seasonId,'Manager FC',careerId,appointmentId).state;
 const initialMarket={...createdState,incomingOffers:[offer]};
 const season={
  seasonId,standings:{
   'Premier League':[{club:'Manager FC',played:0},{club:'Manager Rival',played:0}],
   'La Liga':[{club:'Buyer FC',played:0},{club:'Buyer Rival',played:0}],
   'Ligue 1':[{club:'Seller FC',played:0},{club:'Seller Rival',played:0}]
  },
  budgets:Object.fromEntries(initialized.clubs.map(club=>[club.name,club.finance.transferBudgetM])),
  managerCareer:{world:{careerId},active:{clubName:'Manager FC',appointmentId,status:'active',calendar:{
    version:1,seasonId,leagueName:'Premier League',
    fixtures:Array.from({length:38},(_,index)=>({
     id:'manager-test-round-'+(index+1),round:index+1,
     status:index<3?'played':'scheduled',home:'Manager FC',away:'Manager Rival'
    }))
   },careerLeagueName:'Premier League',seasonRecords:[]}},
  managerCareerMarket:initialMarket
 };
 const alerts=[];
 const context={
  Finance,Market,SEASON:season,PLAYERS:initialized.players,CLUBS:initialized.clubs,
  window:{FOOTMOTCareerScopeActive:true,FOOTMOTDataContext:{kind:'career',careerId,appointmentId}},
  managerCareerFinanceApi:()=>Finance,managerCareerMarketApi:()=>Market,
  managerCareerApi:()=>({read:current=>({ok:true,active:current.managerCareer.active})}),
  managerCareerMarketMessage:code=>'market-error:'+code,
  financeMoneyM:value=>Number(value).toFixed(2)+'M €',
  cloneFootmotValue:value=>JSON.parse(JSON.stringify(value)),
  managerCareerMarketSnapshot:undefined,
  managerCareerMarketRestore:undefined,
  managerCareerTransferMarketWindowOpen:()=>true,
  beginSeasonMutation:async()=>true,endSeasonMutation:()=>{},
  askConfirm:async()=>confirm,alert:message=>alerts.push(String(message)),
  persistMutationOrRollback:async(snapshot,restore)=>{
   if(!persistSuccess){restore(snapshot);return false;}
   return true;
  },
  rollbackMutationSnapshot:async(snapshot,restore,message,error)=>{alerts.push(String(message||'rollback')+': '+String(error?.stack||error?.message||error||'unknown'));restore(snapshot);return false;},
  renderManagerCareer:()=>{},renderSeason:()=>{},
  managerCareerMarketErrorMessage:code=>'market-error:'+code,
  mkStartYear:()=>2037,roundFinanceValue:value=>Math.round(Number(value)*1000)/1000
 };
 vm.createContext(context);
 vm.runInNewContext(readStore+'\n'+snapshots+'\n'+transfer+'\n'+handler+
  '\nthis.__acceptOffer=managerCareerAcceptIncomingOffer;',context);
 return {context,alerts,offer};
}

test('accepting an incoming club bid persists player, contract, finance and market deal together',async()=>{
 const h=buildIncomingOfferHandlerHarness();
 const beforeSeller=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 await h.context.__acceptOffer(h.offer.id);
 const player=h.context.PLAYERS.find(item=>item.id===h.offer.playerId);
 const seller=h.context.CLUBS.find(club=>club.name==='Manager FC').finance;
 const buyer=h.context.CLUBS.find(club=>club.name==='Buyer FC').finance;
 assert.equal(player.club,'Buyer FC','incoming offer transaction failed: '+h.alerts.join(' | '));
 assert.equal(player.contract.clubName,'Buyer FC');
 assert.equal(h.context.SEASON.managerCareerMarket.incomingOffers[0].status,'accepted');
 assert.equal(h.context.SEASON.managerCareerMarket.deals.length,1);
 assert.equal(seller.saleLedger.length,1);
 assert.equal(buyer.transferLedger.length,1);
 assert.ok(seller.transferBudgetM>beforeSeller.transferBudgetM);
 assert.ok(h.alerts.some(message=>message.includes('Đã bán')));
});

test('failed persistence rolls back accepted offer, player, contracts and both club ledgers',async()=>{
 const h=buildIncomingOfferHandlerHarness({persistSuccess:false});
 const playersBefore=JSON.stringify(h.context.PLAYERS);
 const clubsBefore=JSON.stringify(h.context.CLUBS);
 const marketBefore=JSON.stringify(h.context.SEASON.managerCareerMarket);
 const budgetsBefore=JSON.stringify(h.context.SEASON.budgets);
 await h.context.__acceptOffer(h.offer.id);
 assert.equal(JSON.stringify(h.context.PLAYERS),playersBefore);
 assert.equal(JSON.stringify(h.context.CLUBS),clubsBefore);
 assert.equal(JSON.stringify(h.context.SEASON.managerCareerMarket),marketBefore);
 assert.equal(JSON.stringify(h.context.SEASON.budgets),budgetsBefore);
});

test('canceling an incoming bid confirmation makes no player or finance changes',async()=>{
 const h=buildIncomingOfferHandlerHarness({confirm:false});
 const playersBefore=JSON.stringify(h.context.PLAYERS);
 const clubsBefore=JSON.stringify(h.context.CLUBS);
 const marketBefore=JSON.stringify(h.context.SEASON.managerCareerMarket);
 await h.context.__acceptOffer(h.offer.id);
 assert.equal(JSON.stringify(h.context.PLAYERS),playersBefore);
 assert.equal(JSON.stringify(h.context.CLUBS),clubsBefore);
 assert.equal(JSON.stringify(h.context.SEASON.managerCareerMarket),marketBefore);
});
