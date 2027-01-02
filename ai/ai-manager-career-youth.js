/* FOOTMOT Manager Career — youth scouting, prospect signing and one-season loans. */
(function(root){
 'use strict';
 const VERSION=1,SCOUTING_WEEKS=3,MAX_PROSPECTS=30,MAX_ACTIVE_LOANS=12;
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 const clone=value=>JSON.parse(JSON.stringify(value));
 const number=(value,fallback=0)=>{
  if(value===null||value===undefined||value==='')return fallback;
  const result=Number(value);return Number.isFinite(result)?result:fallback;
 };
 function hash(value){
  let result=2166136261;
  for(const char of String(value??'')){result^=char.charCodeAt(0);result=Math.imul(result,16777619);}
  return result>>>0;
 }
 function createState(seasonId,careerId){
  const season=clean(seasonId),career=clean(careerId);
  if(!season||!career)return {ok:false,error:'invalid-youth-owner'};
  return {ok:true,state:{version:VERSION,seasonId:season,careerId:career,
   assignments:[],prospects:[],loans:[],completedReports:0}};
 }
 function validProspect(item){
  return isRecord(item)&&clean(item.id)&&clean(item.name)&&clean(item.country)&&
   clean(item.position)&&Number.isInteger(Number(item.age))&&Number(item.age)>=15&&Number(item.age)<=19&&
   Number.isInteger(Number(item.ovr))&&Number(item.ovr)>=60&&Number(item.ovr)<=75&&
   Number.isInteger(Number(item.potentialOvr))&&Number(item.potentialOvr)>=Number(item.ovr)+5&&
   Number(item.potentialOvr)<=92&&['discovered','signed'].includes(item.status);
 }
 function readState(raw,seasonId,careerId){
  if(raw==null)return createState(seasonId,careerId);
  if(!isRecord(raw)||raw.version!==VERSION||raw.seasonId!==clean(seasonId)||
   raw.careerId!==clean(careerId)||!Array.isArray(raw.assignments)||
   !Array.isArray(raw.prospects)||!Array.isArray(raw.loans)||
   !Number.isSafeInteger(Number(raw.completedReports))||Number(raw.completedReports)<0)
   return {ok:false,error:'invalid-youth-state'};
  const ids=new Set();
  for(const prospect of raw.prospects){
   if(!validProspect(prospect)||ids.has(prospect.id))return {ok:false,error:'invalid-youth-prospect'};
   ids.add(prospect.id);
  }
  const assignmentIds=new Set();
  for(const item of raw.assignments){
   if(!isRecord(item)||!clean(item.id)||!clean(item.country)||
    !Number.isSafeInteger(Number(item.startedRound))||!Number.isSafeInteger(Number(item.dueRound))||
    Number(item.dueRound)<=Number(item.startedRound)||!['scouting','completed'].includes(item.status)||
    !Array.isArray(item.prospects)||assignmentIds.has(item.id)||
    item.prospects.some(prospect=>!validProspect(prospect)))return {ok:false,error:'invalid-youth-assignment'};
   assignmentIds.add(item.id);
  }
  const loanIds=new Set(),activeLoanPlayers=new Set();
  for(const loan of raw.loans){
   const id=String(loan?.id||'');
   if(!isRecord(loan)||!id||loanIds.has(id)||!clean(loan.playerId)||!clean(loan.parentClub)||!clean(loan.loanClub)||
    loan.parentClub===loan.loanClub||!clean(loan.startSeasonId)||
    !['active','completed','cancelled'].includes(loan.status)||
    (loan.status==='active'&&activeLoanPlayers.has(loan.playerId)))
    return {ok:false,error:'invalid-youth-loan'};
   loanIds.add(id);
   if(loan.status==='active')activeLoanPlayers.add(loan.playerId);
  }
  return {ok:true,state:{version:VERSION,seasonId:raw.seasonId,careerId:raw.careerId,
   assignments:clone(raw.assignments),prospects:clone(raw.prospects),loans:clone(raw.loans),
   completedReports:Number(raw.completedReports)}};
 }
 const firstNames=['Alex','Mateo','Noah','Luca','Ethan','Milan','Thiago','Hugo','Kai','Adam','Leo','Dario','Rafael','Amir','Kenji','Santiago','Jonas','Nico','Ibrahim','Minh'];
 const lastNames=['Silva','Costa','Moreira','Fernandez','Sato','Kim','Nguyen','Diallo','Mensah','Rossi','Schmidt','Andersson','Petrov','Kovac','Garcia','Okafor','Tanaka','Martin','Berg','Santos'];
 const positions=['GK','CB','LB','RB','CDM','CM','CAM','LM','RM','LW','RW','ST'];
 function makeProspect(careerId,country,assignmentId,index){
  const seed=hash(careerId+'|'+country+'|'+assignmentId+'|'+index);
  const ovr=60+(seed%11);
  const potential=85+((seed>>>5)%8);
  const age=15+((seed>>>9)%5);
  return {
   id:'youth-'+seed.toString(36),name:firstNames[(seed>>>13)%firstNames.length]+' '+lastNames[(seed>>>17)%lastNames.length],
   country,position:positions[(seed>>>21)%positions.length],age,ovr,potentialOvr:potential,
   status:'discovered',scoutedAt:assignmentId,scoutingGrade:Math.min(5,3+((seed>>>25)%3)),
   report:'Tài năng trẻ được phát hiện qua mạng lưới tuyển trạch quốc tế.'
  };
 }
 function sendScout(raw,seasonId,careerId,input){
  const checked=readState(raw,seasonId,careerId);if(!checked.ok)return checked;
  const country=clean(input?.country),club=clean(input?.managedClub);
  const round=Number(input?.currentRound);
  if(!country||!club||!Number.isSafeInteger(round)||round<0)return {ok:false,error:'invalid-scout-assignment'};
  if(checked.state.assignments.some(item=>item.status==='scouting'))return {ok:false,error:'scout-already-assigned'};
  const assignmentId='scout:'+hash(careerId+'|'+seasonId+'|'+country+'|'+round).toString(36);
  if(checked.state.assignments.some(item=>item.id===assignmentId))return {ok:false,error:'duplicate-scout-assignment'};
  const prospects=Array.from({length:4},(_,index)=>makeProspect(careerId,country,assignmentId,index));
  const assignment={id:assignmentId,country,managedClub:club,startedRound:round,
   dueRound:round+SCOUTING_WEEKS,status:'scouting',prospects};
  checked.state.assignments.push(assignment);
  return {ok:true,state:checked.state,assignment,remainingRounds:SCOUTING_WEEKS};
 }
 function advanceRound(raw,seasonId,careerId,currentRound){
  const checked=readState(raw,seasonId,careerId);if(!checked.ok)return checked;
  const round=Number(currentRound);
  if(!Number.isSafeInteger(round)||round<0)return {ok:false,error:'invalid-youth-round'};
  let completed=0;
  checked.state.assignments=checked.state.assignments.map(item=>{
   if(item.status!=='scouting'||round<item.dueRound)return item;
   completed++;
   item.prospects.forEach(prospect=>{
    if(!checked.state.prospects.some(existing=>existing.id===prospect.id)&&
       checked.state.prospects.length<MAX_PROSPECTS)checked.state.prospects.push({...prospect});
   });
   return {...item,status:'completed',returnedAtRound:round,prospects:item.prospects.map(prospect=>({...prospect}))};
  });
  checked.state.completedReports+=completed;
  return {ok:true,state:checked.state,completed};
 }
 function signProspect(raw,seasonId,careerId,prospectId){
  const checked=readState(raw,seasonId,careerId);if(!checked.ok)return checked;
  const prospect=checked.state.prospects.find(item=>item.id===String(prospectId));
  if(!prospect)return {ok:false,error:'prospect-not-found'};
  if(prospect.status!=='discovered')return {ok:false,error:'prospect-already-signed'};
  prospect.status='signed';
  prospect.signedByCareerId=clean(careerId);
  return {ok:true,state:checked.state,prospect:{...prospect}};
 }
 function createLoan(raw,seasonId,careerId,input){
  const checked=readState(raw,seasonId,careerId);if(!checked.ok)return checked;
  const playerId=clean(input?.playerId),parentClub=clean(input?.parentClub),loanClub=clean(input?.loanClub);
  if(!playerId||!parentClub||!loanClub||parentClub===loanClub)return {ok:false,error:'invalid-youth-loan'};
  if(checked.state.loans.some(item=>item.playerId===playerId&&item.status==='active'))
   return {ok:false,error:'player-already-on-loan'};
  if(checked.state.loans.filter(item=>item.status==='active').length>=MAX_ACTIVE_LOANS)
   return {ok:false,error:'loan-limit'};
  const loan={id:'loan:'+hash(careerId+'|'+seasonId+'|'+playerId+'|'+loanClub).toString(36),
   playerId,parentClub,loanClub,startSeasonId:clean(seasonId),status:'active',
   purpose:'development',endsAtSeasonClose:true};
  checked.state.loans.push(loan);
  return {ok:true,state:checked.state,loan};
 }
 function rollover(raw,players,nextSeasonId,statsApi,completedRounds=0){
  const checked=readState(raw,raw?.seasonId,raw?.careerId);if(!checked.ok)return checked;
  const nextId=clean(nextSeasonId);
  if(!nextId||nextId===checked.state.seasonId||!Array.isArray(players))
   return {ok:false,error:'invalid-youth-rollover'};
  const nextPlayers=players.map(player=>({...player}));
  const summary=[];
  checked.state.loans=checked.state.loans.map(loan=>{
   if(loan.status!=='active')return loan;
   const player=nextPlayers.find(item=>String(item.id)===loan.playerId);
   if(!player||player.club!==loan.loanClub||player.youthLoan?.id!==loan.id)
    return {...loan,status:'cancelled',endedAtSeasonId:checked.state.seasonId,reason:'loan-player-mismatch'};
   const stats=statsApi?.playerStats
    ? statsApi.playerStats(loan.playerId,loan.loanClub):{matches:0,goals:0,assists:0,averageRating:0};
   const appearances=Math.max(0,number(stats?.matches));
   const rating=number(stats?.averageRating);
   const potential=Math.max(number(player.ovr,60),Math.min(92,number(player.potentialOvr,player.ovr)));
   let gain=appearances>=20?2:appearances>=10?1:0;
   if(appearances>=8&&rating>=7.4)gain++;
   if(appearances===0&&Number(player.age||0)<=19)gain=0;
   const before=number(player.ovr,60);
   player.ovr=Math.min(potential,before+gain);
   player.club=loan.parentClub;
   player.youthLoan={...player.youthLoan,status:'completed',returnedSeasonId:nextId,
    appearances,averageRating:rating,developmentGain:player.ovr-before};
   summary.push({playerId:loan.playerId,loanClub:loan.loanClub,appearances,
    developmentGain:player.ovr-before,potentialOvr:potential});
   return {...loan,status:'completed',endedAtSeasonId:checked.state.seasonId,
    appearances,developmentGain:player.ovr-before};
  });
  const playedRounds=Math.max(0,Math.floor(number(completedRounds,0)));
  const assignments=checked.state.assignments.map(item=>{
   if(item.status==='completed')return item;
   const remaining=Math.max(1,Number(item.dueRound)-playedRounds);
   return {...item,startedRound:0,dueRound:remaining,
    continuedIntoSeasonId:nextId};
  }).slice(-12);
  const state={...checked.state,seasonId:nextId,assignments,
   loans:checked.state.loans.slice(-40)};
  return {ok:true,players:nextPlayers,state,summary};
 }
 const api=Object.freeze({VERSION,SCOUTING_WEEKS,MAX_PROSPECTS,MAX_ACTIVE_LOANS,
  createState,readState,sendScout,advanceRound,signProspect,createLoan,rollover});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerYouth=api;
})(typeof globalThis!=='undefined'?globalThis:this);
