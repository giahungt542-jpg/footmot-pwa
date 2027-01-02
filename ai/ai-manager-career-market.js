/* FOOTMOT Manager Career — club-scoped transfer window and offers.
 * Pure deterministic rules. The app owns confirmation, persistence and finance writes.
 */
(function(root){
 'use strict';
 const VERSION=1,MAX_DEALS=5,OFFER_DAYS=14;
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const text=value=>typeof value==='string'?value.trim():'';
 const round=(value,digits=2)=>Math.round((Number(value)||0)*10**digits)/10**digits;
 const number=(value,fallback=0)=>{
  if(value===null||value===undefined||value==='')return fallback;
  const n=Number(value);return Number.isFinite(n)?n:fallback;
 };
 const dateValid=value=>Boolean(text(value)&&Number.isFinite(Date.parse(value)));
 function stableHash(value){
  let hash=2166136261;
  for(const char of String(value??'')){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}
  return hash>>>0;
 }
 function createState(seasonId,clubName,careerId,appointmentId){
  const season=text(seasonId),club=text(clubName);
  const career=text(careerId),appointment=text(appointmentId);
  if(!season||!club||!career||!appointment)return {ok:false,error:'invalid-market-owner'};
  return {ok:true,state:{
   version:VERSION,careerId:career,appointmentId:appointment,
   seasonId:season,clubName:club,
   incomingOffers:[],outgoingOffers:[],deals:[],
   incomingGeneratedAt:null,targetsScoutedAt:null
  }};
 }
 function validOffer(offer,kind){
  const statuses=kind==='incoming'
   ? ['pending','accepted','rejected','stale','expired']
   : ['accepted','countered','rejected','completed','stale','expired'];
  return isRecord(offer)&&text(offer.id)&&text(offer.playerId)&&text(offer.playerName)&&
   text(offer.fromClub)&&text(offer.toClub)&&
   Number.isFinite(Number(offer.feeM))&&Number(offer.feeM)>=0&&
   Number.isFinite(Number(offer.annualWageM))&&Number(offer.annualWageM)>=0&&
   Number.isInteger(Number(offer.contractYears))&&Number(offer.contractYears)>=1&&Number(offer.contractYears)<=5&&
   Number.isFinite(Number(offer.agentFeeRate))&&Number(offer.agentFeeRate)>=0&&Number(offer.agentFeeRate)<=0.20&&
   dateValid(offer.offeredAt)&&dateValid(offer.expiresAt)&&Date.parse(offer.expiresAt)>Date.parse(offer.offeredAt)&&
   statuses.includes(offer.status);
 }
 function readState(raw,seasonId,clubName,careerId,appointmentId){
  if(raw==null)return createState(seasonId,clubName,careerId,appointmentId);
  if(!isRecord(raw)||raw.version!==VERSION||
     raw.careerId!==text(careerId)||raw.appointmentId!==text(appointmentId)||
     raw.seasonId!==text(seasonId)||raw.clubName!==text(clubName)||!Array.isArray(raw.incomingOffers)||
     !Array.isArray(raw.outgoingOffers)||!Array.isArray(raw.deals))
   return {ok:false,error:'invalid-market-state'};
  if(raw.incomingOffers.some(offer=>!validOffer(offer,'incoming')||
      offer.fromClub!==text(clubName)||offer.toClub===text(clubName))||
     raw.outgoingOffers.some(offer=>!validOffer(offer,'outgoing')||
      offer.toClub!==text(clubName)||offer.fromClub===text(clubName))||
     raw.deals.some(deal=>!isRecord(deal)||!text(deal.id)||!text(deal.playerId)||
      !text(deal.playerName)||!text(deal.fromClub)||!text(deal.toClub)||
      deal.fromClub===deal.toClub||
      (deal.fromClub!==text(clubName)&&deal.toClub!==text(clubName))||
      !Number.isFinite(Number(deal.feeM))||Number(deal.feeM)<0||
      !dateValid(deal.completedAt)||deal.status!=='completed'))
   return {ok:false,error:'invalid-market-state'};
  const ids=[
   ...raw.incomingOffers.map(item=>item.id),
   ...raw.outgoingOffers.map(item=>item.id),
   ...raw.deals.map(item=>item.id)
  ];
  if(new Set(ids).size!==ids.length)return {ok:false,error:'duplicate-market-id'};
  return {ok:true,state:{
   version:VERSION,careerId:raw.careerId,appointmentId:raw.appointmentId,
   seasonId:raw.seasonId,clubName:raw.clubName,
   incomingOffers:raw.incomingOffers.map(item=>({...item})),
   outgoingOffers:raw.outgoingOffers.map(item=>({...item})),
   deals:raw.deals.map(item=>({...item})),
   incomingGeneratedAt:raw.incomingGeneratedAt||null,
   targetsScoutedAt:raw.targetsScoutedAt||null
  }};
 }
 function transferWindow(season,active=null){
  if(!isRecord(season)||!isRecord(season.standings))return {
   open:false,id:null,kind:'closed',label:'Ngoài kỳ chuyển nhượng',
   description:'Chưa có lịch mùa giải Career hợp lệ.'
  };
  const manager=active||season.managerCareer?.active;
  if(!isRecord(manager)||!text(manager.clubName))return {
   open:false,id:null,kind:'closed',label:'Ngoài kỳ chuyển nhượng',
   description:'Chưa có HLV và lịch Career hợp lệ.'
  };
  const calendar=manager.calendar;
  const league=text(calendar?.leagueName||manager.careerLeagueName||manager.leagueName);
  const rows=season.standings[league];
  const row=Array.isArray(rows)?rows.find(item=>item?.club===manager.clubName):null;
  if(!row||!Number.isSafeInteger(Number(row.played??0))||Number(row.played??0)<0)return {
   open:false,id:null,kind:'closed',label:'Ngoài kỳ chuyển nhượng',
   description:'Không xác định được tiến độ giải Career của CLB đang dẫn dắt.'
  };
  const fixtures=Array.isArray(calendar?.fixtures)?calendar.fixtures:[];
  const rounds=[...new Set(fixtures.map(item=>Number(item?.round)).filter(value=>
   Number.isSafeInteger(value)&&value>0))].sort((a,b)=>a-b);
  let completedRounds=0;
  for(const round of rounds){
   const roundFixtures=fixtures.filter(item=>Number(item?.round)===round);
   if(!roundFixtures.length||roundFixtures.some(item=>item?.status!=='played'))break;
   if(round!==completedRounds+1)break;
   completedRounds=round;
  }
  // The first Career season has no preceding season to trigger the main window.
  // Main/summer opens only after a completed Career season has been rolled over.
  const seasonRecords=Array.isArray(manager.seasonRecords)?manager.seasonRecords:[];
  const hasCompletedPriorSeason=seasonRecords.some(record=>
   isRecord(record)&&text(record.seasonId)&&text(record.seasonId)!==text(season.seasonId));
  if(hasCompletedPriorSeason&&completedRounds===0&&Number(row.played)===0){
   return {open:true,id:'summer:'+text(season.seasonId),kind:'summer',
    label:'Kỳ chuyển nhượng chính',
    description:'Mở sau khi hoàn tất mùa giải trước và đóng khi vòng VĐQG đầu tiên của mùa mới hoàn tất.',
    completedRounds};
  }
  // There are no calendar dates in the Career fixture model yet. Use a clear,
  // deterministic three-round window after the first three league rounds.
  if(completedRounds>=3&&completedRounds<=5){
   return {open:true,id:'january:'+text(season.seasonId),kind:'january',
    label:'Kỳ chuyển nhượng tháng 1',
    description:'Lịch Career chưa có ngày tháng thực tế: cửa sổ giữa mùa được mô phỏng sau 3 vòng đầu, trong các vòng 4–6.',
    completedRounds};
  }
  const next=completedRounds<3
   ? 'Kỳ giữa mùa dự kiến sau khi hoàn tất 3 vòng đầu (vòng 4–6).'
   : 'Kỳ chính tiếp theo sẽ mở sau khi hoàn tất mùa giải hiện tại và chuyển sang mùa mới.';
  return {open:false,id:null,kind:'closed',label:'Ngoài kỳ chuyển nhượng',
   description:next,completedRounds};
 }
 function isWindowOpen(season,active=null){
  return transferWindow(season,active).open;
 }
 function dealCount(state){
  return Array.isArray(state?.deals)?state.deals.filter(deal=>deal?.status==='completed').length:0;
 }
 function canCompleteDeal(state){
  const count=dealCount(state);
  return {ok:count<MAX_DEALS,count,limit:MAX_DEALS,remaining:Math.max(0,MAX_DEALS-count),
   error:count>=MAX_DEALS?'window-deal-limit':null};
 }
 function askingFeeM(player){
  if(!isRecord(player))return 0;
  if(player.contract?.status==='expired')return 0;
  const value=Math.max(0,number(player.valueNum));
  const ovr=Math.max(40,Math.min(99,number(player.ovr,60)));
  const status=text(player.status).toLowerCase();
  const markup=status.includes('siêu sao')||ovr>=88?1.30:
   status.includes('trụ cột')||ovr>=82?1.16:1.05;
  const base=value>0?value:Math.max(0.5,(ovr-50)*0.25);
  return round(base*markup,1);
 }
 function evaluateBid(player,bidM,askingM=null){
  const bid=Number(bidM),ask=askingM==null?askingFeeM(player):Number(askingM);
  if(!Number.isFinite(bid)||bid<0||!Number.isFinite(ask)||ask<0)
   return {ok:false,error:'invalid-bid'};
  if(bid>=ask)return {ok:true,status:'accepted',bidM:round(bid,2),askingFeeM:round(ask,2),counterFeeM:null};
  if(ask>0&&bid>=ask*0.85)
   return {ok:true,status:'countered',bidM:round(bid,2),askingFeeM:round(ask,2),counterFeeM:round(ask,2)};
  return {ok:true,status:'rejected',bidM:round(bid,2),askingFeeM:round(ask,2),counterFeeM:null};
 }
 function rankTargets(input){
  if(!isRecord(input)||!Array.isArray(input.players)||!Array.isArray(input.clubs))
   return {ok:false,error:'invalid-target-input',targets:[]};
  const managedClub=text(input.managedClub);
  const managerStrength=number(input.managerClubStrength,70);
  const clubNames=new Set(input.clubs.filter(isRecord).map(club=>text(club.name)).filter(Boolean));
  const roster=input.players.filter(player=>isRecord(player)&&text(player.club));
  const ownRoster=roster.filter(player=>player.club===managedClub);
  if(!managedClub||!clubNames.has(managedClub))return {ok:false,error:'unknown-managed-club',targets:[]};
  if(ownRoster.length>=24)return {ok:true,error:null,targets:[]};
  const rosterByClub=new Map();
  for(const player of roster){
   if(!rosterByClub.has(player.club))rosterByClub.set(player.club,[]);
   rosterByClub.get(player.club).push(player);
  }
  const scoutByPlayer=new Map();
  for(const scout of Array.isArray(input.scoutTargets)?input.scoutTargets:[]){
   if(isRecord(scout)&&scout.targetClub===managedClub&&scout.playerId!=null)
    scoutByPlayer.set(String(scout.playerId),scout);
  }
  const depthByPosition=new Map();
  for(const player of ownRoster){
   const position=text(player.position).toUpperCase();
   if(position)depthByPosition.set(position,(depthByPosition.get(position)||0)+1);
  }
  const seen=new Set(),targets=[];
  for(const player of roster){
   const id=String(player.id??'').trim(),seller=text(player.club);
   const age=number(player.age,NaN),ovr=number(player.ovr,NaN);
   if(!id||seen.has(id)||seller===managedClub||!clubNames.has(seller)||
      player.youthLoan?.status==='active'||!text(player.trait)||
      !Number.isFinite(age)||age<16||age>36||!Number.isFinite(ovr)||ovr<60||
      (rosterByClub.get(seller)||[]).length<=8)continue;
   seen.add(id);
   const position=text(player.position).toUpperCase();
   const depth=depthByPosition.get(position)||0;
   const scout=scoutByPlayer.get(id)||null;
   const value=Math.max(0,number(player.valueNum));
   const ask=askingFeeM(player);
   const quality=Math.max(0,Math.min(100,(ovr-55)*2.1));
   const ageScore=Math.max(0,25-age)*0.55;
   const depthNeed=Math.max(-8,Math.min(14,(3-depth)*3.5));
   const scoutScore=scout?Math.max(0,number(scout.recruitmentPriority))*0.22:0;
   const bigClubAdvantage=managerStrength>84?12:managerStrength>80?7:0;
   const priority=Math.round(quality+ageScore+depthNeed+scoutScore+bigClubAdvantage);
   targets.push({
    playerId:id,playerName:text(player.name)||id,age,ovr,position,
    currentClub:seller,marketValueM:round(value,2),askingFeeM:ask,
    trait:text(player.trait),hasTrait:Boolean(text(player.trait)),
    nationality:text(player.nationality),
    contractStatus:text(player.contract?.status)||'unknown',
    status:text(player.status)||'',
    contract:player.contract&&isRecord(player.contract)?{...player.contract}:null,
    annualWageM:null,contractYears:null,
    sourceClubStrength:number(input.teamStrengths?.[seller],70),
    managedClubStrength:managerStrength,
    targetPositionDepth:depth,
    recruitmentPriority:priority,
    recruitmentTier:managerStrength>84?'ELITE_85_PLUS':managerStrength>80?'BIG_80_PLUS':'STANDARD',
    advantage:managerStrength>84?'Lợi thế tuyển mộ rất mạnh (CLB OVR trên 84)':
     managerStrength>80?'Lợi thế tuyển mộ của CLB OVR trên 80':'Không có lợi thế tuyển mộ cấp CLB lớn',
    scoutEvidence:scout?{
     ratingAverage:number(scout.ratingAverage),ratingSampleSize:number(scout.ratingSampleSize),
     goals:number(scout.goals),assists:number(scout.assists),
     explanation:text(scout.explanation)
    }:null
   });
  }
  targets.sort((a,b)=>b.recruitmentPriority-a.recruitmentPriority||
   b.ovr-a.ovr||a.age-b.age||a.playerName.localeCompare(b.playerName));
  return {ok:true,error:null,targets:targets.slice(0,Math.max(1,Math.min(30,number(input.limit,12))))};
 }
 function generateIncomingOffers(input){
  if(!isRecord(input)||!text(input.seasonId)||!text(input.managedClub)||
     !Array.isArray(input.players)||!Array.isArray(input.clubs)||
     !isRecord(input.financeApi)||typeof input.financeApi.createContract!=='function'||
     typeof input.financeApi.canRegisterTransfer!=='function')
   return {ok:false,error:'invalid-offer-input',offers:[]};
  const managedClub=text(input.managedClub),seasonId=text(input.seasonId);
  const players=input.players.filter(player=>isRecord(player)&&text(player.club)===managedClub);
  const clubs=input.clubs.filter(club=>isRecord(club)&&text(club.name)&&text(club.name)!==managedClub);
  const squads=new Map();
  for(const player of input.players.filter(isRecord)){
   const name=text(player.club);if(!squads.has(name))squads.set(name,[]);
   squads.get(name).push(player);
  }
  if((squads.get(managedClub)||[]).length<=8)return {ok:true,offers:[]};
  const managedStrength=number(input.teamStrengths?.[managedClub],70);
  const now=Date.parse(input.now||new Date().toISOString());
  if(!Number.isFinite(now))return {ok:false,error:'invalid-offer-date',offers:[]};
  const priorOffers=Array.isArray(input.existingOffers)?input.existingOffers:[];
  const existingIds=new Set(priorOffers.map(offer=>String(offer?.id||'')));
  const existingPendingPlayers=new Set(priorOffers
   .filter(offer=>offer?.status==='pending'&&Date.parse(offer.expiresAt)>now)
   .map(offer=>String(offer.playerId)));
  const offers=[];
  const candidates=players.slice().sort((a,b)=>number(b.ovr)-number(a.ovr)||
   number(b.valueNum)-number(a.valueNum)||String(a.name).localeCompare(String(b.name)));
  const buyers=clubs.map(club=>({
   club,strength:number(input.teamStrengths?.[club.name],70),
   roster:squads.get(text(club.name))||[]
  })).filter(item=>item.roster.length<24&&item.strength>=managedStrength-6)
   .sort((a,b)=>b.strength-a.strength||a.club.name.localeCompare(b.club.name));
  for(const player of candidates){
   if(offers.length>=Math.max(0,Math.min(5,number(input.limit,5))))break;
   if(existingPendingPlayers.has(String(player.id)))continue;
   const position=text(player.position).toUpperCase();
   const playerOvr=number(player.ovr,0);
   if(playerOvr<70&&number(player.valueNum)<10)continue;
   for(const buyer of buyers){
    if(offers.length>=Math.max(0,Math.min(5,number(input.limit,5))))break;
    if(buyer.roster.length>=24||buyer.roster.filter(item=>text(item.position).toUpperCase()===position).length>=5)continue;
    const id='mcm-sell:'+encodeURIComponent(seasonId)+':'+String(now)+':'+encodeURIComponent(String(player.id))+':'+encodeURIComponent(String(buyer.club.name));
    if(existingIds.has(id))continue;
    const contract=input.financeApi.createContract(player,seasonId);
    if(!contract?.ok)continue;
    const fee=player.contract?.status==='expired'?0:
     round(Math.max(0.5,number(player.valueNum,1))*(0.92+(stableHash(id)%25)/100),2);
    const finance=buyer.club.finance;
    if(!isRecord(finance)||finance.seasonId!==seasonId)continue;
    const budget=number(input.budgets?.[buyer.club.name],number(finance.transferBudgetM));
    const availableFinance={...finance,transferBudgetM:budget};
    const terms={
     id:'offer-check:'+stableHash(id),playerId:player.id,feeM:fee,
     annualWageM:contract.contract.annualWageM,
     contractYears:contract.contract.contractYears,
     agentFeeRate:0.05,signedSeasonId:seasonId
    };
    const affordability=input.financeApi.canRegisterTransfer(availableFinance,terms);
    if(!affordability.ok)continue;
    const offeredAt=new Date(now).toISOString();
    const expiresAt=new Date(now+OFFER_DAYS*86400000).toISOString();
    offers.push({
     id,playerId:String(player.id),playerName:text(player.name)||String(player.id),
     fromClub:managedClub,toClub:text(buyer.club.name),feeM:fee,
     annualWageM:contract.contract.annualWageM,
     contractYears:contract.contract.contractYears,agentFeeRate:0.05,
     offeredAt,expiresAt,status:'pending',source:'ai-interest',
     buyerClubStrength:buyer.strength,reason:buyer.strength>84?
      'CLB mạnh có nhu cầu tăng chiều sâu và đủ khả năng tài chính.':
      'CLB đang quan tâm tới vị trí và chất lượng cầu thủ.'
    });
    existingIds.add(id);
    existingPendingPlayers.add(String(player.id));
    break;
   }
  }
  return {ok:true,offers};
 }
 function createOutgoingOffer(state,target,bidM,now){
  const checked=readState(state,state?.seasonId,state?.clubName,state?.careerId,state?.appointmentId);
  if(!checked.ok)return checked;
  const limit=canCompleteDeal(checked.state);
  if(!limit.ok)return {ok:false,error:limit.error};
  if(!isRecord(target)||!text(target.playerId)||!text(target.currentClub)||
     target.currentClub===checked.state.clubName)return {ok:false,error:'invalid-target'};
  const bid=Number(bidM),ask=askingFeeM({valueNum:target.marketValueM,ovr:target.ovr,status:target.status,contract:target.contract});
  if(!Number.isFinite(bid)||bid<0)return {ok:false,error:'invalid-bid'};
  const offeredAt=text(now)||new Date().toISOString();
  if(!dateValid(offeredAt))return {ok:false,error:'invalid-offer-date'};
  if(checked.state.outgoingOffers.some(item=>item.playerId===String(target.playerId)&&
     (item.status==='accepted'||item.status==='completed'||
      (item.status==='countered'&&Date.parse(item.expiresAt)>Date.parse(offeredAt)))))
   return {ok:false,error:'player-already-negotiated'};
  const id='mcm-buy:'+encodeURIComponent(checked.state.seasonId)+':'+encodeURIComponent(checked.state.clubName)+':'+
   encodeURIComponent(target.playerId)+':'+String(checked.state.outgoingOffers.length+1);
  if([...checked.state.incomingOffers,...checked.state.outgoingOffers,...checked.state.deals].some(item=>item.id===id))
   return {ok:false,error:'duplicate-market-id'};
  const response=evaluateBid({
   valueNum:target.marketValueM,ovr:target.ovr,status:target.status,
   contract:target.contract
  },bid,ask);
  if(!response.ok)return response;
  const offer={
   id,playerId:String(target.playerId),playerName:text(target.playerName)||String(target.playerId),
   fromClub:text(target.currentClub),toClub:checked.state.clubName,
   feeM:response.bidM,counterFeeM:response.counterFeeM,
   askingFeeM:response.askingFeeM,
   annualWageM:number(target.annualWageM),contractYears:Math.max(1,Math.min(5,Math.floor(number(target.contractYears,3)))),
   agentFeeRate:0.05,offeredAt,
   expiresAt:new Date(Date.parse(offeredAt)+OFFER_DAYS*86400000).toISOString(),
   status:response.status,source:'manager-bid',
   response:response.status==='accepted'?'accepted':response.status==='countered'?'counter-offer':'below-asking-price'
  };
  const next={...checked.state,outgoingOffers:[...checked.state.outgoingOffers,offer]};
  return {ok:true,state:next,offer};
 }
 function updateOffer(state,kind,offerId,status,patch={}){
  const checked=readState(state,state?.seasonId,state?.clubName,state?.careerId,state?.appointmentId);
  if(!checked.ok)return checked;
  const key=kind==='incoming'?'incomingOffers':kind==='outgoing'?'outgoingOffers':null;
  if(!key||!['accepted','rejected','stale','expired','completed'].includes(status))
   return {ok:false,error:'invalid-offer-update'};
  const offer=checked.state[key].find(item=>item.id===String(offerId));
  if(!offer)return {ok:false,error:'offer-not-found'};
  const canUpdate=kind==='incoming'
   ? offer.status==='pending'
   : ['accepted','countered'].includes(offer.status);
  if(!canUpdate)return {ok:false,error:'offer-already-processed'};
  const nextOffer={...offer,...(isRecord(patch)?patch:{}),status};
  const next={...checked.state,[key]:checked.state[key].map(item=>item.id===offer.id?nextOffer:item)};
  const verified=readState(next,next.seasonId,next.clubName,next.careerId,next.appointmentId);
  return verified.ok?{ok:true,state:verified.state,offer:nextOffer}:verified;
 }
 function recordDeal(state,deal){
  const checked=readState(state,state?.seasonId,state?.clubName,state?.careerId,state?.appointmentId);
  if(!checked.ok)return checked;
  const limit=canCompleteDeal(checked.state);
  if(!limit.ok)return {ok:false,error:limit.error};
  if(!isRecord(deal)||!text(deal.id)||!text(deal.playerId)||!text(deal.playerName)||
     !text(deal.fromClub)||!text(deal.toClub)||deal.fromClub===deal.toClub||
     (deal.fromClub!==checked.state.clubName&&deal.toClub!==checked.state.clubName)||
     !Number.isFinite(Number(deal.feeM))||Number(deal.feeM)<0||
     !dateValid(deal.completedAt))return {ok:false,error:'invalid-deal'};
  if([...checked.state.incomingOffers,...checked.state.outgoingOffers,...checked.state.deals].some(item=>item.id===deal.id))
   return {ok:false,error:'duplicate-market-id'};
  const entry={...deal,status:'completed'};
  const next={...checked.state,deals:[...checked.state.deals,entry]};
  const verified=readState(next,next.seasonId,next.clubName,next.careerId,next.appointmentId);
  return verified.ok?{ok:true,state:verified.state,deal:entry}:verified;
 }
 const api=Object.freeze({
  VERSION,MAX_DEALS,OFFER_DAYS,createState,readState,transferWindow,isWindowOpen,dealCount,
  canCompleteDeal,askingFeeM,evaluateBid,rankTargets,generateIncomingOffers,
  createOutgoingOffer,updateOffer,recordDeal
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerMarket=api;
})(typeof globalThis!=='undefined'?globalThis:this);
