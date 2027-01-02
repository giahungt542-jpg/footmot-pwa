/* FOOTMOT global contracts and club finance model.
 * All monetary values are EUR millions (M). Wages are annual unless noted.
 * The module is deterministic and side-effect free; callers persist returned state.
 */
(function(root){
 'use strict';
 const VERSION=1,FFP_LIMIT=0.70;
 const LEAGUE_REVENUE_FACTOR=Object.freeze({
  'Premier League':1.20,'La Liga':1.16,'Bundesliga':1.10,
  'Serie A':1.06,'Ligue 1':1.02,'Eredivisie':0.94,
  'Primeira Liga':0.90
 });
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const round=(value,digits=3)=>Math.round((Number(value)||0)*10**digits)/10**digits;
 const positive=(value,fallback=0)=>{
  if(value===null||value===undefined||value==='')return fallback;
  const number=Number(value);
  return Number.isFinite(number)&&number>=0?number:fallback;
 };
 function seasonStart(seasonId){
  const match=String(seasonId||'').match(/^(\d{4})\/(\d{2}|\d{4})$/);
  if(!match)return null;
  const start=Number(match[1]),end=Number(match[2]);
  if(!Number.isInteger(start)||start<1900||start>2200)return null;
  return start;
 }
 function seasonIdFromStart(start){
  const year=Number(start);
  return String(year)+'/'+String((year+1)%100).padStart(2,'0');
 }
 function stableHash(value){
  let hash=2166136261;
  for(const char of String(value??'')){
   hash^=char.charCodeAt(0);
   hash=Math.imul(hash,16777619);
  }
  return hash>>>0;
 }
 function estimateAnnualWageM(player){
  const ovr=Math.max(40,Math.min(99,Number(player?.ovr)||60));
  const value=Math.max(0,Number(player?.valueNum)||0);
  const status=String(player?.status||'').toLowerCase();
  const statusFactor=status.includes('siêu sao')?1.22:
   status.includes('trụ cột')?1.10:
   status.includes('dự bị')?0.86:
   status.includes('trẻ')||status.includes('tiềm năng')?0.82:1;
  const wage=value*0.03+Math.pow(Math.max(0,ovr-60),2)*0.002;
  return round(Math.max(0.06,wage)*statusFactor,3);
 }
 function createContract(player,seasonId){
  const start=seasonStart(seasonId);
  const playerId=player?.id;
  if(start===null||playerId===null||playerId===undefined||String(playerId)==='')
   return {ok:false,error:'invalid-contract-input'};
  const age=Math.max(16,Math.min(45,Number(player.age)||24));
  const seed=stableHash(String(playerId)+':contract:'+seasonId);
  const years=age<=21?4+(seed%2):age<=28?3+(seed%2):age<=32?2+(seed%2):1+(seed%2);
  const annualWageM=estimateAnnualWageM(player);
  return {ok:true,contract:{
   version:VERSION,playerId:String(playerId),clubName:String(player.club||''),
   currency:'EUR',annualWageM,weeklyWageM:round(annualWageM/52,5),
   signedSeasonId:String(seasonId),expiresSeasonId:seasonIdFromStart(start+years-1),
   contractYears:years,status:'active',source:'FOOTMOT-initial-contract-model'
  }};
 }
 function isValidContract(contract,player){
  const signed=seasonStart(contract?.signedSeasonId);
  const expires=seasonStart(contract?.expiresSeasonId);
  return isRecord(contract)&&contract.version===VERSION&&
   String(contract.playerId)===String(player?.id)&&
   typeof contract.clubName==='string'&&
   Number.isFinite(Number(contract.annualWageM))&&Number(contract.annualWageM)>=0&&
   Number.isFinite(Number(contract.weeklyWageM))&&Number(contract.weeklyWageM)>=0&&
   signed!==null&&expires!==null&&expires>=signed&&
   Number.isInteger(Number(contract.contractYears))&&Number(contract.contractYears)>=1&&
   Number(contract.contractYears)<=5&&['active','expired'].includes(contract.status);
 }
 function contractStatusForSeason(contract,seasonId){
  const current=seasonStart(seasonId),expires=seasonStart(contract?.expiresSeasonId);
  if(current===null||expires===null)return 'expired';
  return current<=expires?'active':'expired';
 }
 function estimateAnnualRevenueM(club,rosterStrength=null){
  const supplied=Number(rosterStrength??club?.powerRating);
  const power=Math.max(45,Math.min(99,Number.isFinite(supplied)&&supplied>0?supplied:70));
  const value=Math.max(0.1,Number(club?.value)||1);
  const leagueFactor=LEAGUE_REVENUE_FACTOR[String(club?.domesticLeague||'')]||0.96;
  return round(Math.max(45,(42+power*1.8+value*30)*leagueFactor),1);
 }
 function createClubFinance(club,seasonId,existing=null,rosterStrength=null){
  const revenueM=estimateAnnualRevenueM(club,rosterStrength);
  const base={
   version:VERSION,seasonId:String(seasonId),currency:'EUR',
   annualRevenueM:revenueM,
   wageBudgetM:round(revenueM*0.55,1),
   transferBudgetM:round(revenueM*0.20,1),
   cashM:round(revenueM*0.28,1),
   annualWageBillM:0,
   annualTransferAmortizationM:0,
   annualAgentFeesM:0,
   ffpLimit:FFP_LIMIT,
   transferLedger:[],saleLedger:[]
  };
  if(!isRecord(existing))return base;
  const sameSeason=existing.seasonId===String(seasonId);
  const seenSaleIds=new Set();
  const saleLedger=Array.isArray(existing.saleLedger)
   ? existing.saleLedger.filter(entry=>{
     const id=String(entry?.id||'').trim();
     if(!id||seenSaleIds.has(id)||!isRecord(entry)||
        !Number.isFinite(Number(entry.feeM))||Number(entry.feeM)<0||
        !Number.isFinite(Number(entry.wageReliefM))||Number(entry.wageReliefM)<0||
        seasonStart(entry.seasonId)===null)return false;
     seenSaleIds.add(id);
     return true;
    })
   : [];
  const seenLedgerIds=new Set();
  const ledger=Array.isArray(existing.transferLedger)
   ? existing.transferLedger.filter(entry=>{
     const id=String(entry?.id||'').trim();
     if(!id||seenLedgerIds.has(id)||!isRecord(entry)||
        !Number.isFinite(Number(entry.annualAmortizationM))||Number(entry.annualAmortizationM)<0||
        !Number.isFinite(Number(entry.annualAgentFeesM))||Number(entry.annualAgentFeesM)<0||
        seasonStart(entry.signedSeasonId)===null||
        !Number.isInteger(Number(entry.contractYears))||
        Number(entry.contractYears)<1||Number(entry.contractYears)>5)return false;
     seenLedgerIds.add(id);
     return true;
    })
   : [];
  const start=seasonStart(seasonId);
  const activeLedger=ledger.filter(entry=>{
   const signed=seasonStart(entry.signedSeasonId);
   return signed!==null&&start!==null&&start>=signed&&start<signed+Number(entry.contractYears);
  });
  return {
   ...base,
   ...(sameSeason?{
    annualRevenueM:positive(existing.annualRevenueM,base.annualRevenueM),
    wageBudgetM:positive(existing.wageBudgetM,base.wageBudgetM),
    transferBudgetM:positive(existing.transferBudgetM,base.transferBudgetM),
    cashM:positive(existing.cashM,base.cashM)
   }:{}),
   annualTransferAmortizationM:round(activeLedger.reduce((sum,item)=>sum+positive(item.annualAmortizationM),0),3),
   annualAgentFeesM:round(activeLedger.reduce((sum,item)=>sum+positive(item.annualAgentFeesM),0),3),
   transferLedger:ledger,
   saleLedger
  };
 }
 function calculateFFP(finance,annualWageBillM){
  const revenueM=positive(finance?.annualRevenueM);
  const wages=positive(annualWageBillM??finance?.annualWageBillM);
  const amortization=positive(finance?.annualTransferAmortizationM);
  const agentFees=positive(finance?.annualAgentFeesM);
  const totalCostsM=round(wages+amortization+agentFees,3);
  const ratio=revenueM>0?totalCostsM/revenueM:Infinity;
  return {
   ok:revenueM>0,revenueM,annualWageBillM:round(wages,3),
   annualTransferAmortizationM:round(amortization,3),
   annualAgentFeesM:round(agentFees,3),totalCostsM,
   limit:FFP_LIMIT,ratio:Number.isFinite(ratio)?round(ratio,4):null,
   headroomM:round(revenueM*FFP_LIMIT-totalCostsM,3),
   status:revenueM<=0?'invalid-revenue':ratio<=FFP_LIMIT?'compliant':'breach'
  };
 }
 function initializeWorld(players,clubs,seasonId){
  if(!Array.isArray(players)||!Array.isArray(clubs)||seasonStart(seasonId)===null)
   return {ok:false,error:'invalid-world-input'};
  const nextPlayers=players.map(player=>{
   if(!isRecord(player))return player;
   const current=player.contract;
   if(isValidContract(current,player)){
    return {...player,contract:{
     ...current,
     clubName:String(player.club||current.clubName),
     status:contractStatusForSeason(current,seasonId)
    }};
   }
   const created=createContract(player,seasonId);
   return created.ok?{...player,contract:created.contract}:{...player};
  });
  const nextClubs=clubs.map(club=>{
   if(!isRecord(club))return club;
   const roster=nextPlayers.filter(player=>isRecord(player)&&String(player.club||'')===String(club.name||''));
   const rosterRatings=roster.map(player=>Number(player.ovr)).filter(value=>Number.isFinite(value)&&value>0)
    .sort((a,b)=>b-a).slice(0,18);
   const rosterStrength=rosterRatings.length
    ? rosterRatings.reduce((sum,value)=>sum+value,0)/rosterRatings.length
    : null;
   const finance=createClubFinance(club,seasonId,club.finance,rosterStrength);
   const annualWageBillM=round(nextPlayers.reduce((sum,player)=>{
    if(!isRecord(player)||String(player.club||'')!==String(club.name||''))return sum;
    if(player.contract?.status!=='active')return sum;
    return sum+positive(player.contract?.annualWageM);
   },0),3);
   finance.annualWageBillM=annualWageBillM;
   finance.ffp=calculateFFP(finance,annualWageBillM);
   return {...club,finance};
  });
  const missingContracts=nextPlayers.filter(player=>isRecord(player)&&!isValidContract(player.contract,player)).length;
  return {
   ok:true,players:nextPlayers,clubs:nextClubs,
   summary:{
    players:nextPlayers.filter(isRecord).length,
    contractedPlayers:nextPlayers.filter(player=>isRecord(player)&&isValidContract(player.contract,player)).length,
    clubs:nextClubs.filter(isRecord).length,
    clubsWithFinance:nextClubs.filter(club=>isRecord(club)&&isRecord(club.finance)).length,
    missingContracts
   }
  };
 }
 function rolloverWorld(players,clubs,seasonId){
  if(!Array.isArray(players)||!Array.isArray(clubs)||seasonStart(seasonId)===null||
     players.some(player=>!isRecord(player)||player.id===null||player.id===undefined||
      String(player.id)==='')||
     clubs.some(club=>!isRecord(club)||!clean(club.name))||
     new Set(clubs.map(club=>clean(club.name))).size!==clubs.length)
   return {ok:false,error:'invalid-world-input'};
  const currentByClub=new Map(clubs.map(club=>[clean(club.name),club]));
  const initialized=initializeWorld(players,clubs,seasonId);
  if(!initialized.ok)return initialized;
  const nextClubs=initialized.clubs.map(club=>{
   const previous=currentByClub.get(clean(club.name));
   const oldFinance=previous?.finance;
   const finance={...club.finance};
   if(isRecord(oldFinance)){
    // Carry last season's remaining cash and unspent transfer allowance forward.
    // New-season revenue is reduced by the new wage bill and active amortization.
    const cash=round(Math.max(0,
     positive(oldFinance.cashM)+positive(finance.annualRevenueM)-
     positive(finance.annualWageBillM)-positive(finance.annualTransferAmortizationM)-
     positive(finance.annualAgentFeesM)),3);
    finance.cashM=cash;
    finance.transferBudgetM=round(Math.min(cash,
     positive(finance.transferBudgetM)+positive(oldFinance.transferBudgetM)),3);
   }
   finance.ffp=calculateFFP(finance);
   return {...club,finance};
  });
  const budgets={};
  for(const club of nextClubs){
   const budget=Number(club.finance?.transferBudgetM);
   if(!Number.isFinite(budget)||budget<0)return {ok:false,error:'invalid-rollover-budget'};
   budgets[club.name]=budget;
  }
  const nextPlayers=initialized.players;
  return {
   ok:true,players:nextPlayers,clubs:nextClubs,budgets,
   summary:{
    seasonId:String(seasonId),
    players:nextPlayers.length,
    contractedPlayers:nextPlayers.filter(player=>isValidContract(player.contract,player)).length,
    clubs:nextClubs.length,
    clubsWithFinance:nextClubs.filter(club=>isRecord(club.finance)&&club.finance.seasonId===String(seasonId)).length,
    expiredContracts:nextPlayers.filter(player=>player.contract?.status==='expired').length,
    activeContracts:nextPlayers.filter(player=>player.contract?.status==='active').length
   }
  };
 }
 function canRegisterTransfer(finance,deal){
  if(!isRecord(finance)||!isRecord(deal))return {ok:false,error:'invalid-deal'};
  const feeM=positive(deal.feeM,-1),wageM=positive(deal.annualWageM,-1);
  const years=Number(deal.contractYears);
  const agentRate=deal.agentFeeRate===undefined?0.05:Number(deal.agentFeeRate);
  const proposedId=String(deal.id||('transfer-'+stableHash(String(deal.playerId||'')+':'+String(deal.signedSeasonId||finance.seasonId)+':'+feeM)));
  if(Array.isArray(finance.transferLedger)&&finance.transferLedger.some(entry=>String(entry?.id||'')===proposedId))
   return {ok:false,error:'duplicate-transfer'};
  if(feeM<0||wageM<0||!Number.isInteger(years)||years<1||years>5||
     !Number.isFinite(agentRate)||agentRate<0||agentRate>0.20)
   return {ok:false,error:'invalid-deal'};
  if(feeM>positive(finance.transferBudgetM)||feeM>positive(finance.cashM))
   return {ok:false,error:'transfer-budget'};
  if(positive(finance.annualWageBillM)+wageM>positive(finance.wageBudgetM))
   return {ok:false,error:'wage-budget'};
  const projected={
   ...finance,
   annualWageBillM:positive(finance.annualWageBillM)+wageM,
   annualTransferAmortizationM:positive(finance.annualTransferAmortizationM)+feeM/years,
   annualAgentFeesM:positive(finance.annualAgentFeesM)+(feeM*agentRate)/years
  };
  const ffp=calculateFFP(projected);
  if(ffp.status!=='compliant')return {ok:false,error:'ffp-limit',ffp};
  return {ok:true,ffp,feeM,annualWageM:wageM,contractYears:years,agentFeeRate:agentRate};
 }
 function recordTransfer(finance,deal){
  const check=canRegisterTransfer(finance,deal);
  if(!check.ok)return check;
  const feeM=check.feeM,years=check.contractYears;
  const annualAmortizationM=round(feeM/years,3);
  const annualAgentFeesM=round(feeM*check.agentFeeRate/years,3);
  const ledgerEntry={
   id:String(deal.id||('transfer-'+stableHash(String(deal.playerId||'')+':'+String(deal.signedSeasonId||finance.seasonId)+':'+feeM))),
   playerId:String(deal.playerId||''),signedSeasonId:String(deal.signedSeasonId||finance.seasonId),
   feeM,contractYears:years,agentFeeRate:check.agentFeeRate,
   annualAmortizationM,annualAgentFeesM
  };
  const next={
   ...finance,
   transferBudgetM:round(positive(finance.transferBudgetM)-feeM,3),
   cashM:round(positive(finance.cashM)-feeM,3),
   annualWageBillM:round(positive(finance.annualWageBillM)+check.annualWageM,3),
   annualTransferAmortizationM:round(positive(finance.annualTransferAmortizationM)+annualAmortizationM,3),
   annualAgentFeesM:round(positive(finance.annualAgentFeesM)+annualAgentFeesM,3),
   transferLedger:[...(Array.isArray(finance.transferLedger)?finance.transferLedger:[]),ledgerEntry]
  };
  next.ffp=calculateFFP(next);
  return {ok:true,finance:next,ledgerEntry};
 }
 function recordTransferSale(finance,deal){
  if(!isRecord(finance)||!isRecord(deal))return {ok:false,error:'invalid-sale'};
  const id=String(deal.id||'').trim(),playerId=String(deal.playerId||'').trim();
  const feeM=positive(deal.feeM,-1),wageReliefM=positive(deal.annualWageM,-1);
  const seasonId=String(deal.seasonId||finance.seasonId||'');
  if(!id||!playerId||feeM<0||wageReliefM<0||seasonStart(seasonId)===null)
   return {ok:false,error:'invalid-sale'};
  const sales=Array.isArray(finance.saleLedger)?finance.saleLedger:[];
  if(sales.some(entry=>String(entry?.id||'')===id))
   return {ok:false,error:'duplicate-sale'};
  const ledgerEntry={
   id,playerId,seasonId,feeM,wageReliefM,
   buyerClubName:String(deal.buyerClubName||''),
   recordedAt:String(deal.recordedAt||new Date().toISOString())
  };
  const next={
   ...finance,
   transferBudgetM:round(positive(finance.transferBudgetM)+feeM,3),
   cashM:round(positive(finance.cashM)+feeM,3),
   annualWageBillM:round(Math.max(0,positive(finance.annualWageBillM)-wageReliefM),3),
   saleLedger:[...sales,ledgerEntry]
  };
  next.ffp=calculateFFP(next);
  return {ok:true,finance:next,ledgerEntry};
 }
 const api={
  VERSION,FFP_LIMIT,estimateAnnualWageM,createContract,isValidContract,contractStatusForSeason,
  estimateAnnualRevenueM,createClubFinance,calculateFFP,initializeWorld,rolloverWorld,
  canRegisterTransfer,recordTransfer,recordTransferSale
 };
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerFinance=api;
})(typeof globalThis!=='undefined'?globalThis:this);
