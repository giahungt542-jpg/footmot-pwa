/* FOOTMOT Manager Career — deterministic appointment and permission rules. */
(function(root){
 'use strict';
 const VERSION=1;
 const ALLOWED=Object.freeze(['manage-lineup','manage-tactics','manage-substitutions','direct-managed-club-matches']);
 const DENIED=Object.freeze(['edit-player-profile','edit-player-ovr','edit-player-traits','edit-club-data','edit-match-results','manage-other-clubs','change-global-season']);
 const isRecord=x=>Boolean(x&&typeof x==='object'&&!Array.isArray(x));
 const clean=x=>typeof x==='string'?x.trim():'';
 const empty=()=>({version:VERSION,active:null,history:[]});
 const validDate=x=>Boolean(clean(x)&&Number.isFinite(Date.parse(x)));
 function read(season){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const raw=season.managerCareer;
  if(raw==null){const career=empty();return {ok:true,career,active:null,history:[]};}
  if(!isRecord(raw)||!Number.isInteger(raw.version)||!Array.isArray(raw.history)||!(raw.active==null||isRecord(raw.active)))
   return {ok:false,error:'invalid-career-state'};
  if(raw.version!==VERSION)return {ok:false,error:'unsupported-version'};
  if(raw.active&&(!clean(raw.active.clubName)||!clean(raw.active.appointedSeasonId)||
     !validDate(raw.active.appointedAt)||raw.active.status!=='active'||
     (raw.active.leagueName!=null&&!clean(raw.active.leagueName))))
   return {ok:false,error:'invalid-career-state'};
  if(raw.history.some(x=>!isRecord(x)||!clean(x.clubName)||!clean(x.appointedSeasonId)||
     !clean(x.leftSeasonId)||!validDate(x.appointedAt)||!validDate(x.leftAt)||
     !Number.isSafeInteger(Number(x.seasonsManaged))||Number(x.seasonsManaged)<1))
   return {ok:false,error:'invalid-career-state'};
  const career={version:VERSION,active:raw.active?{...raw.active}:null,history:raw.history.map(x=>({...x}))};
  return {ok:true,career,active:career.active,history:career.history};
 }
 function eligibility(season,clubs,clubName){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName);
  const matching=Array.isArray(clubs)?clubs.filter(c=>isRecord(c)&&clean(c.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const club=matching[0],league=clean(club.domesticLeague);
  if(!league)return {ok:false,error:'missing-league'};
  const rows=season.standings&&season.standings[league];
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'club-not-in-league'};
  const seen=new Set();
  let clubRows=0;
  for(const row of rows){
   if(!isRecord(row)||!clean(row.club))return {ok:false,error:'invalid-season'};
   const rowName=clean(row.club);
   if(seen.has(rowName))return {ok:false,error:'invalid-season'};
   seen.add(rowName);
   if(rowName===name)clubRows++;
   const rawPlayed=row.played==null?0:Number(row.played);
   if(!Number.isSafeInteger(rawPlayed)||rawPlayed<0)return {ok:false,error:'invalid-season'};
   if(rawPlayed>0)return {ok:false,error:'league-already-started'};
  }
  if(clubRows!==1)return {ok:false,error:'club-not-in-league'};
  const rawPhase=season.phaseByLeague&&season.phaseByLeague[league];
  const phase=rawPhase==null?1:Number(rawPhase);
  if(!Number.isSafeInteger(phase)||phase<1||phase>4)return {ok:false,error:'invalid-season'};
  if(phase!==1)return {ok:false,error:'league-already-started'};
  return {ok:true,clubName:name,leagueName:league,seasonId:clean(season.seasonId)};
 }
 function takeOffice(season,clubs,clubName,timestamp){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const name=clean(clubName);
  if(current.active)return {ok:false,error:current.active.clubName===name?'same-club':'already-employed'};
  const check=eligibility(season,clubs,name);
  if(!check.ok)return check;
  const appointedAt=clean(timestamp);
  if(!validDate(appointedAt))return {ok:false,error:'invalid-season'};
  return {ok:true,career:{
   version:VERSION,
   active:{
    clubName:check.clubName,leagueName:check.leagueName,
    appointedSeasonId:check.seasonId,appointedAt,status:'active'
   },
   history:current.history.map(x=>({...x}))
  }};
 }
 function seasonCount(startId,endId){
  const a=clean(startId).match(/^(\d{4})\/\d{2}$/),b=clean(endId).match(/^(\d{4})\/\d{2}$/);
  if(!a||!b)return 1;
  return Math.max(1,Number(b[1])-Number(a[1])+1);
 }
 function resign(season,timestamp){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  if(!current.active)return {ok:false,error:'not-employed'};
  const leftAt=clean(timestamp);
  if(!validDate(leftAt))return {ok:false,error:'invalid-season'};
  const history=current.history.map(x=>({...x}));
  history.push({
   clubName:current.active.clubName,leagueName:current.active.leagueName||'',
   appointedSeasonId:current.active.appointedSeasonId,appointedAt:current.active.appointedAt,
   leftSeasonId:clean(season.seasonId)||current.active.appointedSeasonId,leftAt,
   seasonsManaged:seasonCount(current.active.appointedSeasonId,season.seasonId)
  });
  return {ok:true,active:{...current.active},career:{version:VERSION,active:null,history:history.slice(-50)}};
 }
 function validateSubstitutionPlan(value){
  if(value==null)return {ok:true,plan:{version:1,orders:[]}};
  if(!isRecord(value)||value.version!==1||!Array.isArray(value.orders)||value.orders.length>5)
   return {ok:false,error:'invalid-substitution-plan'};
  const allowedMinutes=new Set([46,57,73,83]);
  const allowedIntents=new Set(['attack','defend','fresh']);
  const outgoing=new Set(),incoming=new Set(),windows=new Set(),minuteCounts=new Map();
  const orders=[];
  for(const raw of value.orders){
   if(!isRecord(raw))return {ok:false,error:'invalid-substitution-order'};
   const minute=Number(raw.minute);
   const playerOffId=clean(raw.playerOffId),playerOnId=clean(raw.playerOnId);
   const intent=clean(raw.intent)||'fresh';
   if(!allowedMinutes.has(minute)||!playerOffId||!playerOnId||
      playerOffId.length>128||playerOnId.length>128||playerOffId===playerOnId||
      !allowedIntents.has(intent))
    return {ok:false,error:'invalid-substitution-order'};
   if(outgoing.has(playerOffId)||incoming.has(playerOnId)||
      outgoing.has(playerOnId)||incoming.has(playerOffId))
    return {ok:false,error:'duplicate-substitution-player'};
   outgoing.add(playerOffId);incoming.add(playerOnId);
   minuteCounts.set(minute,(minuteCounts.get(minute)||0)+1);
   if(minuteCounts.get(minute)>2)return {ok:false,error:'too-many-subs-in-window'};
   if(minute!==46)windows.add(minute);
   orders.push({minute,playerOffId,playerOnId,intent});
  }
  if(windows.size>3)return {ok:false,error:'too-many-substitution-windows'};
  orders.sort((a,b)=>a.minute-b.minute);
  return {ok:true,plan:{version:1,orders}};
 }
 function authorize(season,capability,clubName){
  const current=read(season);
  if(!current.ok)return {ok:false,allowed:false,reason:'invalid-state',error:current.error};
  if(!current.active)return {ok:true,allowed:true,reason:'no-active-manager'};
  const action=clean(capability);
  if(!action)return {ok:false,allowed:false,reason:'invalid-capability',error:'invalid-capability'};
  const target=clubName==null?current.active.clubName:clean(clubName);
  const permission=permissionsFor(season,target);
  if(!permission.canManage)return {ok:true,allowed:false,reason:'other-club'};
  const allowed=permission.allowed.includes(action);
  return {ok:true,allowed,reason:allowed?'allowed':'capability-not-allowed'};
 }
 function permissionsFor(season,clubName){
  const current=read(season);
  const canManage=current.ok&&Boolean(current.active)&&current.active.clubName===clean(clubName);
  return {
   canManage,clubName:canManage?current.active.clubName:null,
   allowed:canManage?ALLOWED.slice():[],denied:DENIED.slice(),
   error:current.ok?null:current.error
  };
 }
 const api=Object.freeze({
  version:VERSION,read,eligibility,takeOffice,resign,authorize,permissionsFor,validateSubstitutionPlan,
  allowedCapabilities:ALLOWED,deniedCapabilities:DENIED
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareer=api;
})(typeof globalThis!=='undefined'?globalThis:this);
