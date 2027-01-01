/* FOOTMOT Manager Career — deterministic appointment and permission rules. */
(function(root){
 'use strict';
 const VERSION=1;
 const ALLOWED=Object.freeze(['manage-lineup','manage-tactics','manage-substitutions','direct-managed-club-matches']);
 const DENIED=Object.freeze(['edit-player-profile','edit-player-ovr','edit-player-traits','edit-club-data','edit-match-results','manage-other-clubs','change-global-season']);
 const isRecord=x=>Boolean(x&&typeof x==='object'&&!Array.isArray(x));
 const clean=x=>typeof x==='string'?x.trim():'';
 const empty=()=>({version:VERSION,active:null,history:[]});
 function read(season){
  if(!isRecord(season))return {ok:false,error:'invalid-season'};
  const raw=season.managerCareer;
  if(raw==null){const career=empty();return {ok:true,career,active:null,history:[]};}
  if(!isRecord(raw)||!Number.isInteger(raw.version)||!Array.isArray(raw.history)||!(raw.active==null||isRecord(raw.active)))
   return {ok:false,error:'invalid-career-state'};
  if(raw.version!==VERSION)return {ok:false,error:'unsupported-version'};
  if(raw.active&&(!clean(raw.active.clubName)||!clean(raw.active.appointedSeasonId)||!clean(raw.active.appointedAt)||raw.active.status!=='active'))
   return {ok:false,error:'invalid-career-state'};
  if(raw.history.some(x=>!isRecord(x)||!clean(x.clubName)||!clean(x.appointedSeasonId)||!clean(x.leftSeasonId)))
   return {ok:false,error:'invalid-career-state'};
  const career={version:VERSION,active:raw.active?{...raw.active}:null,history:raw.history.map(x=>({...x}))};
  return {ok:true,career,active:career.active,history:career.history};
 }
 function validateStart(season,club){
  const league=clean(club.domesticLeague);
  if(!league)return 'missing-league';
  const rows=season.standings&&season.standings[league];
  if(!Array.isArray(rows)||!rows.some(row=>row&&row.club===club.name))return 'club-not-in-league';
  if(rows.some(row=>Number(row&&row.played||0)>0))return 'league-already-started';
  return '';
 }
 function takeOffice(season,clubs,clubName,timestamp){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const name=clean(clubName);
  if(current.active)return {ok:false,error:current.active.clubName===name?'same-club':'already-employed'};
  const matching=Array.isArray(clubs)?clubs.filter(c=>isRecord(c)&&clean(c.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const seasonId=clean(season.seasonId);
  if(!seasonId)return {ok:false,error:'invalid-season'};
  const eligibility=validateStart(season,matching[0]);
  if(eligibility)return {ok:false,error:eligibility};
  const appointedAt=clean(timestamp);
  if(!appointedAt||!Number.isFinite(Date.parse(appointedAt)))return {ok:false,error:'invalid-season'};
  return {ok:true,career:{version:VERSION,active:{clubName:name,appointedSeasonId:seasonId,appointedAt,status:'active'},history:current.history.map(x=>({...x}))}};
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
  if(!leftAt||!Number.isFinite(Date.parse(leftAt)))return {ok:false,error:'invalid-season'};
  const history=current.history.map(x=>({...x}));
  history.push({clubName:current.active.clubName,appointedSeasonId:current.active.appointedSeasonId,appointedAt:current.active.appointedAt,
   leftSeasonId:clean(season.seasonId)||current.active.appointedSeasonId,leftAt,
   seasonsManaged:seasonCount(current.active.appointedSeasonId,season.seasonId)});
  return {ok:true,active:{...current.active},career:{version:VERSION,active:null,history:history.slice(-50)}};
 }
 function permissionsFor(season,clubName){
  const current=read(season),canManage=current.ok&&Boolean(current.active)&&current.active.clubName===clean(clubName);
  return {canManage,clubName:canManage?current.active.clubName:null,allowed:canManage?ALLOWED.slice():[],denied:DENIED.slice()};
 }
 const api=Object.freeze({version:VERSION,read,takeOffice,resign,permissionsFor,allowedCapabilities:ALLOWED,deniedCapabilities:DENIED});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareer=api;
})(typeof globalThis!=='undefined'?globalThis:this);
