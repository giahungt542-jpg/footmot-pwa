/* FOOTMOT Manager Career — isolated finance migration and reversible world backup. */
(function(root){
 'use strict';
 const VERSION=1,MIGRATION_VERSION=1;
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clone=value=>JSON.parse(JSON.stringify(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 function canonical(value){
  if(Array.isArray(value))return '['+value.map(item=>canonical(item)??'null').join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort()
   .filter(key=>value[key]!==undefined)
   .map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  return JSON.stringify(value);
 }
 function hash(value){
  const input=canonical(value);
  let result=2166136261;
  for(let index=0;index<input.length;index++)result=Math.imul(result^input.charCodeAt(index),16777619);
  return input.length+':'+(result>>>0);
 }
 function validSnapshot(snapshot){
  return isRecord(snapshot)&&Array.isArray(snapshot.players)&&snapshot.players.every(isRecord)&&
   Array.isArray(snapshot.clubs)&&snapshot.clubs.every(isRecord)&&
   isRecord(snapshot.season)&&clean(snapshot.season.seasonId);
 }
 function playerIdKey(player){
  const id=player?.id;
  if(typeof id==='string'&&id.trim())return id;
  if(typeof id==='number'&&Number.isFinite(id))return String(id);
  return null;
 }
 function additionalCareerPlayers(baselinePlayers,currentPlayers){
  const remaining=new Map();
  baselinePlayers.forEach(player=>{
   const key=playerIdKey(player);
   if(key!==null)remaining.set(key,(remaining.get(key)||0)+1);
  });
  const additions=[];
  for(const player of currentPlayers){
   const key=playerIdKey(player);
   if(key===null)return null;
   const count=remaining.get(key)||0;
   if(count>0)remaining.set(key,count-1);
   else additions.push(player);
  }
  if([...remaining.values()].some(count=>count>0))return null;
  return additions;
 }
 function isAuthorizedYouthPlayer(player,careerId){
  if(!isRecord(player)||!clean(player.name)||!clean(player.club)||
     !clean(player.position)||!isRecord(player.youthScouting))return false;
  const source=player.youthScouting;
  const ovr=Number(player.ovr),potential=Number(player.potentialOvr??source.potentialOvr);
  const age=Number(player.age);
  return source.careerId===careerId&&String(source.prospectId||'')===String(player.id)&&
   Number.isInteger(age)&&age>=15&&Number.isInteger(ovr)&&ovr>=60&&
   Number.isInteger(potential)&&potential>=85&&potential<=92&&ovr<=potential;
 }
 function validCareerPlayerSet(world,players){
  if(players.length<world.baselineCounts.players)return false;
  const additions=additionalCareerPlayers(world.baseline.players,players);
  return additions!==null&&additions.every(player=>isAuthorizedYouthPlayer(player,world.careerId));
 }
 function validate(world){
  if(!isRecord(world)||world.version!==VERSION||
     !['backup-created','initialized'].includes(world.status)||
     !clean(world.careerId)||!clean(world.seasonId)||
     !clean(world.createdAt)||!Number.isFinite(Date.parse(world.createdAt))||
     !validSnapshot(world.baseline)||world.baseline.season.seasonId!==world.seasonId||
     !isRecord(world.baselineCounts)||
     world.baselineCounts.players!==world.baseline.players.length||
     world.baselineCounts.clubs!==world.baseline.clubs.length||
     world.baselineHash!==hash(world.baseline))
   return {ok:false,error:'invalid-career-world-backup'};
  if(world.status==='initialized'){
   if(world.migrationVersion!==MIGRATION_VERSION||
      !clean(world.initializedAt)||!Number.isFinite(Date.parse(world.initializedAt))||
      !isRecord(world.data)||!Array.isArray(world.data.players)||
      !Array.isArray(world.data.clubs)||!isRecord(world.data.season)||
      !/^\d{4}\/\d{2}$/.test(clean(world.currentSeasonId||world.seasonId))||
      world.data.season.seasonId!==clean(world.currentSeasonId||world.seasonId)||
      !isRecord(world.data.budgets)||
      !isRecord(world.financeSummary)||
      !validCareerPlayerSet(world,world.data.players)||
      world.data.clubs.length!==world.baselineCounts.clubs||
      world.data.clubs.some((club,index)=>clean(club?.name)!==clean(world.baseline.clubs[index]?.name))||
      world.data.season.managerCareer!==undefined)
    return {ok:false,error:'invalid-initialized-career-world'};
  }
  return {ok:true,status:world.status,careerId:world.careerId,
   currentSeasonId:clean(world.currentSeasonId||world.seasonId),
   players:world.status==='initialized'?world.data.players.length:world.baselineCounts.players,
   clubs:world.baselineCounts.clubs};
 }
 function createBackup(players,clubs,season,createdAt){
  if(!Array.isArray(players)||!Array.isArray(clubs)||!isRecord(season)||
     !clean(season.seasonId)||!clean(createdAt)||!Number.isFinite(Date.parse(createdAt))||
     players.some(player=>!isRecord(player))||clubs.some(club=>!isRecord(club)))
   return {ok:false,error:'invalid-backup-input'};
  const baseline=clone({players,clubs,season}),baselineHash=hash(baseline);
  const careerId='mc-'+hash({seasonId:season.seasonId,createdAt,baselineHash}).split(':').pop();
  const world={version:VERSION,status:'backup-created',careerId,
   seasonId:clean(season.seasonId),createdAt,baseline,baselineHash,
   baselineCounts:{players:players.length,clubs:clubs.length}};
  const check=validate(world);
  return check.ok?{ok:true,world}:{ok:false,error:check.error};
 }
 function initialize(world,financeApi,initializedAt){
  const check=validate(world);
  if(!check.ok)return check;
  if(world.status==='initialized')return {ok:false,error:'career-world-already-initialized'};
  if(!isRecord(financeApi)||typeof financeApi.initializeWorld!=='function')
   return {ok:false,error:'finance-module-unavailable'};
  const result=financeApi.initializeWorld(clone(world.baseline.players),
   clone(world.baseline.clubs),world.seasonId);
  if(!result?.ok||!Array.isArray(result.players)||!Array.isArray(result.clubs)||
     result.players.length!==world.baselineCounts.players||
     result.clubs.length!==world.baselineCounts.clubs)
   return {ok:false,error:result?.error||'career-world-finance-initialization-failed'};
  const missingContracts=result.players.filter(player=>isRecord(player)&&!isRecord(player.contract)).length;
  const missingFinance=result.clubs.filter(club=>!isRecord(club.finance)||
   club.finance.seasonId!==world.seasonId).length;
  if(missingContracts||missingFinance)
   return {ok:false,error:'career-world-finance-incomplete',missingContracts,missingFinance};
  const budgets={};
  for(const club of result.clubs){
   const budget=Number(club.finance.transferBudgetM);
   if(!Number.isFinite(budget)||budget<0)return {ok:false,error:'career-world-invalid-club-budget'};
   budgets[club.name]=budget;
  }
  const dataSeason=clone(world.baseline.season);
  delete dataSeason.managerCareer;
  const next={...world,status:'initialized',migrationVersion:MIGRATION_VERSION,
   currentSeasonId:world.seasonId,initializedAt,data:{players:clone(result.players),clubs:clone(result.clubs),
    season:dataSeason,budgets},
   financeSummary:{players:result.players.length,
    contractedPlayers:result.players.filter(player=>isRecord(player)&&isRecord(player.contract)).length,
    clubs:result.clubs.length,clubsWithFinance:result.clubs.filter(club=>isRecord(club.finance)).length}};
  const finalCheck=validate(next);
  return finalCheck.ok?{ok:true,world:next,players:result.players,clubs:result.clubs,
   budgets:clone(budgets),summary:clone(next.financeSummary)}
   :{ok:false,error:finalCheck.error};
 }
 function captureCurrent(world,players,clubs,season){
  const check=validate(world);
  if(!check.ok||world.status!=='initialized')return {ok:false,error:check.error||'career-world-not-initialized'};
  if(!Array.isArray(players)||!Array.isArray(clubs)||!isRecord(season))
   return {ok:false,error:'invalid-career-world-current-data'};
  const currentSeasonId=clean(season.seasonId);
  if(!/^\d{4}\/\d{2}$/.test(currentSeasonId))
   return {ok:false,error:'invalid-career-world-current-season'};
  const dataSeason=clone(season);delete dataSeason.managerCareer;
  const next={...world,currentSeasonId,data:{players:clone(players),clubs:clone(clubs),
   season:dataSeason,budgets:clone(isRecord(season.budgets)?season.budgets:{})}};
  const finalCheck=validate(next);
  return finalCheck.ok?{ok:true,world:next}:{ok:false,error:finalCheck.error};
 }
 function matchesCurrent(world,players,clubs,season){
  const captured=captureCurrent(world,players,clubs,season);
  if(!captured.ok)return captured;
  return {ok:true,matches:hash(captured.world.data)===hash(world.data)};
 }
 function restore(world){
  const check=validate(world);
  if(!check.ok)return check;
  return {ok:true,players:clone(world.baseline.players),clubs:clone(world.baseline.clubs),
   season:clone(world.baseline.season),baselineHash:world.baselineHash};
 }
 const api=Object.freeze({VERSION,MIGRATION_VERSION,hash,clone,createBackup,
  validate,initialize,captureCurrent,matchesCurrent,restore});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerWorld=api;
})(typeof window!=='undefined'?window:globalThis);
