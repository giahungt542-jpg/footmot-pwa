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
 function switchEligibility(season,clubs,clubName,options={}){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName);
  const matching=Array.isArray(clubs)?clubs.filter(c=>isRecord(c)&&clean(c.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const league=clean(matching[0].domesticLeague);
  if(!league)return {ok:false,error:'missing-league'};
  const rows=season.standings&&season.standings[league];
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'club-not-in-league'};
  const seen=new Set();let clubRows=0;const progress=[];
  for(const row of rows){
   if(!isRecord(row)||!clean(row.club))return {ok:false,error:'invalid-season'};
   const rowName=clean(row.club);
   if(seen.has(rowName))return {ok:false,error:'invalid-season'};
   seen.add(rowName);
   if(rowName===name)clubRows++;
   const played=row.played==null?0:Number(row.played);
   if(!Number.isSafeInteger(played)||played<0||played>38)return {ok:false,error:'invalid-season'};
   progress.push(played);
  }
  if(clubRows!==1)return {ok:false,error:'club-not-in-league'};
  if(new Set(progress).size!==1)return {ok:false,error:'inconsistent-league-progress'};
  const completedRounds=progress[0]||0;
  const schedule=season.sched&&season.sched[league];
  if(schedule==null){
   if(options?.allowUninitializedSchedule===true&&completedRounds===0&&rows.length<=20)
    return {ok:true,clubName:name,leagueName:league,seasonId:clean(season.seasonId),
     completedRounds,needsSchedule:true};
   return {ok:false,error:'inconsistent-league-schedule'};
  }
  if(!isRecord(schedule)||schedule.season!==clean(season.seasonId)||
     !Array.isArray(schedule.teams)||schedule.teams.length!==20||
     !Array.isArray(schedule.fill))
   return {ok:false,error:'inconsistent-league-schedule'};
  const allRows=[...rows,...schedule.fill];
  const allNames=allRows.map(row=>isRecord(row)?clean(row.club):'');
  const scheduledNames=schedule.teams.map(clean);
  if(allRows.length!==20||allNames.some(item=>!item)||
     new Set(allNames).size!==20||
     scheduledNames.some(item=>!item)||new Set(scheduledNames).size!==20||
     allNames.some(item=>!scheduledNames.includes(item))||
     scheduledNames.some(item=>!allNames.includes(item))||
     allRows.some(row=>!Number.isSafeInteger(Number(row.played??0))||
      Number(row.played??0)!==completedRounds))
   return {ok:false,error:'inconsistent-league-schedule'};
  const rawPhase=season.phaseByLeague&&season.phaseByLeague[league];
  const phase=rawPhase==null?1:Number(rawPhase);
  if(!Number.isSafeInteger(phase)||phase<1||phase>4)return {ok:false,error:'invalid-season'};
  return {ok:true,clubName:name,leagueName:league,seasonId:clean(season.seasonId),completedRounds};
 }
 function switchClub(season,clubs,clubName,timestamp){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  if(!current.active)return {ok:false,error:'not-employed'};
  const name=clean(clubName);
  if(name===current.active.clubName)return {ok:false,error:'same-club'};
  const previous=current.active;
  const previousCheck=switchEligibility(season,clubs,previous.clubName);
  if(!previousCheck.ok)return previousCheck;
  if(previous.leagueName&&previous.leagueName!==previousCheck.leagueName)
   return {ok:false,error:'inconsistent-league-schedule'};
  const check=switchEligibility(season,clubs,name);
  if(!check.ok)return check;
  const leftAt=clean(timestamp);
  if(!validDate(leftAt)||Date.parse(leftAt)<Date.parse(previous.appointedAt))
   return {ok:false,error:'invalid-season'};
  const history=current.history.map(x=>({...x}));
  const board=previous.board;
  const startRound=previous.startRound==null?1:Number(previous.startRound);
  if(!Number.isSafeInteger(startRound)||startRound<1||startRound>previousCheck.completedRounds+1)
   return {ok:false,error:'manager-progress-mismatch'};
  if(board!=null){
   const boardCheck=validateBoardPlan(board);
   if(!boardCheck.ok||board.clubName!==previous.clubName||
      board.leagueName!==previousCheck.leagueName||
      board.seasonId!==clean(season.seasonId)||
      Number(board.completedMatches)!==previousCheck.completedRounds)
    return {ok:false,error:'manager-progress-mismatch'};
  }
  const completedMatches=previousCheck.completedRounds;
  history.push({
   clubName:previous.clubName,leagueName:previous.leagueName||'',
   appointedSeasonId:previous.appointedSeasonId,appointedAt:previous.appointedAt,
   leftSeasonId:clean(season.seasonId),leftAt,
   seasonsManaged:seasonCount(previous.appointedSeasonId,season.seasonId),
   departureReason:'club-change',newClubName:check.clubName,
   matchesManaged:Math.max(0,Math.min(38,completedMatches-(startRound-1))),
   boardConfidence:Number.isFinite(Number(board?.confidence))?Number(board.confidence):null
  });
  const active={
   clubName:check.clubName,leagueName:check.leagueName,
   appointedSeasonId:check.seasonId,appointedAt:leftAt,
   status:'active',startRound:check.completedRounds+1
  };
  return {ok:true,previousActive:{...previous},completedRounds:check.completedRounds,
   career:{version:VERSION,active,history:history.slice(-50)}};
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
   seasonsManaged:seasonCount(current.active.appointedSeasonId,season.seasonId),
   departureReason:'resignation'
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
 function createBoardPlan(seasonId,clubName,leagueName,strength){
  const season=clean(seasonId),club=clean(clubName),league=clean(leagueName);
  const value=Number(strength);
  if(!season||!club||!league||!Number.isFinite(value)||value<1||value>100)
   return {ok:false,error:'invalid-board-input'};
  let targetRank,title,priority;
  if(value>=88){targetRank=2;title='Đua vô địch · Top 2';priority='critical';}
  else if(value>=84){targetRank=4;title='Giành vé dự Champions League · Top 4';priority='high';}
  else if(value>=80){targetRank=6;title='Cạnh tranh nhóm đầu · Top 6';priority='high';}
  else if(value>=76){targetRank=10;title='Kết thúc trong nửa trên · Top 10';priority='normal';}
  else if(value>=72){targetRank=14;title='Kết thúc an toàn · Top 14';priority='normal';}
  else{targetRank=17;title='Trụ hạng · Top 17';priority='survival';}
  return {ok:true,board:{
   version:1,seasonId:season,clubName:club,leagueName:league,
   assessedStrength:Math.round(value*10)/10,confidence:70,
   seasonObjective:{id:'domestic-rank',title,targetRank,priority,status:'active',finalRank:null},
   shortTerm:{windowSize:5,minimumWins:1,results:[],windowsCompleted:0,failedWindows:0,lastWindow:null},
   prestige:{rivalClub:null,played:0,wins:0,draws:0,losses:0,lastResult:null},
   completedMatches:0,dismissalEligible:false,history:[]
  }};
 }
 function validateBoardPlan(board){
  if(!isRecord(board)||board.version!==1||!clean(board.seasonId)||
     !clean(board.clubName)||!clean(board.leagueName)||
     typeof board.confidence!=='number'||!Number.isFinite(board.confidence)||board.confidence<0||board.confidence>100||
     !isRecord(board.seasonObjective)||!clean(board.seasonObjective.title)||
     !Number.isSafeInteger(Number(board.seasonObjective.targetRank))||
     Number(board.seasonObjective.targetRank)<1||Number(board.seasonObjective.targetRank)>20||
     !['active','achieved','missed'].includes(board.seasonObjective.status)||
     !(board.seasonObjective.finalRank==null||
       (Number.isSafeInteger(Number(board.seasonObjective.finalRank))&&Number(board.seasonObjective.finalRank)>=1&&Number(board.seasonObjective.finalRank)<=20))||
     !isRecord(board.shortTerm)||board.shortTerm.windowSize!==5||board.shortTerm.minimumWins!==1||
     !Array.isArray(board.shortTerm.results)||board.shortTerm.results.length>=5||
     board.shortTerm.results.some(result=>!['W','D','L'].includes(result))||
     !Number.isSafeInteger(Number(board.shortTerm.windowsCompleted))||Number(board.shortTerm.windowsCompleted)<0||
     !Number.isSafeInteger(Number(board.shortTerm.failedWindows))||Number(board.shortTerm.failedWindows)<0||
     !isRecord(board.prestige)||!(board.prestige.rivalClub==null||clean(board.prestige.rivalClub))||
     board.prestige.rivalClub===board.clubName||
     !['played','wins','draws','losses'].every(key=>Number.isSafeInteger(Number(board.prestige[key]))&&Number(board.prestige[key])>=0)||
     !Number.isSafeInteger(Number(board.completedMatches))||Number(board.completedMatches)<0||Number(board.completedMatches)>38||
     typeof board.dismissalEligible!=='boolean'||!Array.isArray(board.history)||board.history.length>38)
   return {ok:false,error:'invalid-board-plan'};
  return {ok:true};
 }
 function setPrestigeRival(board,rivalClub,leagueTeams){
  const check=validateBoardPlan(board);
  if(!check.ok)return check;
  const rival=clean(rivalClub);
  const teams=Array.isArray(leagueTeams)?leagueTeams.map(clean):[];
  if(rival&&(!teams.includes(rival)||rival===board.clubName))
   return {ok:false,error:'invalid-prestige-rival'};
  return {ok:true,board:{
   ...board,
   prestige:{...board.prestige,rivalClub:rival||null}
  }};
 }
 function recordBoardMatch(board,match){
  const check=validateBoardPlan(board);
  if(!check.ok)return check;
  if(!isRecord(match)||!clean(match.home)||!clean(match.away)||
     !Number.isSafeInteger(Number(match.round))||Number(match.round)!==Number(board.completedMatches)+1||
     Number(match.round)<1||Number(match.round)>38||
     !Number.isSafeInteger(Number(match.scoreHome))||Number(match.scoreHome)<0||
     !Number.isSafeInteger(Number(match.scoreAway))||Number(match.scoreAway)<0||
     !Number.isSafeInteger(Number(match.rank))||Number(match.rank)<1||Number(match.rank)>20||
     !validDate(match.playedAt)||
     ![match.home,match.away].includes(board.clubName)||match.home===match.away)
   return {ok:false,error:'invalid-board-match'};
  const isHome=match.home===board.clubName;
  const goalsFor=Number(isHome?match.scoreHome:match.scoreAway);
  const goalsAgainst=Number(isHome?match.scoreAway:match.scoreHome);
  const opponent=isHome?match.away:match.home;
  const outcome=goalsFor>goalsAgainst?'W':goalsFor<goalsAgainst?'L':'D';
  let delta=outcome==='W'?2:outcome==='L'?-3:0;
  const rank=Number(match.rank),target=Number(board.seasonObjective.targetRank);
  delta+=rank<=target?1:-1;
  const results=[...board.shortTerm.results,outcome];
  let shortTerm={...board.shortTerm,results,lastWindow:board.shortTerm.lastWindow?{...board.shortTerm.lastWindow}:null};
  if(results.length===5){
   const wins=results.filter(result=>result==='W').length;
   const met=wins>=board.shortTerm.minimumWins;
   const windowNumber=Number(board.shortTerm.windowsCompleted)+1;
   delta+=met?5:-8;
   shortTerm={
    ...shortTerm,results:[],windowsCompleted:windowNumber,
    failedWindows:Number(board.shortTerm.failedWindows)+(met?0:1),
    lastWindow:{number:windowNumber,wins,met,fromMatch:Number(match.round)-4,toMatch:Number(match.round)}
   };
  }
  const prestige={...board.prestige};
  let prestigeMatch=false;
  if(prestige.rivalClub===opponent){
   prestigeMatch=true;
   prestige.played++;
   if(outcome==='W'){prestige.wins++;delta+=4;}
   else if(outcome==='D'){prestige.draws++;delta+=1;}
   else{prestige.losses++;delta-=3;}
   prestige.lastResult={round:Number(match.round),outcome,goalsFor,goalsAgainst};
  }
  let seasonObjective={...board.seasonObjective};
  let finalRank=seasonObjective.finalRank;
  if(Number(match.round)===38){
   finalRank=rank;
   seasonObjective={...seasonObjective,finalRank,status:rank<=target?'achieved':'missed'};
   delta+=rank<=target?10:-14;
  }
  const confidence=Math.max(0,Math.min(100,Number(board.confidence)+delta));
  const completedMatches=Number(match.round);
  const dismissalEligible=confidence<=15&&shortTerm.failedWindows>=2;
  const history=[...board.history,{
   round:completedMatches,opponent,outcome,goalsFor,goalsAgainst,
   rank,confidenceDelta:delta,confidence,prestigeMatch,
   windowCompleted:shortTerm.results.length===0
  }].slice(-38);
  const next={
   ...board,confidence,seasonObjective,shortTerm,prestige,
   completedMatches,dismissalEligible,history
  };
  const validated=validateBoardPlan(next);
  return validated.ok?{ok:true,board:next,delta}:{ok:false,error:validated.error};
 }
 function dismiss(season,timestamp,boardOverride=null){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  if(!current.active)return {ok:false,error:'not-employed'};
  const board=boardOverride||current.active.board;
  const boardCheck=validateBoardPlan(board);
  if(!boardCheck.ok)return {ok:false,error:boardCheck.error};
  if(Number(board.confidence)>5||Number(board.shortTerm.failedWindows)<3)
   return {ok:false,error:'dismissal-not-ready'};
  const result=resign(season,timestamp);
  if(!result.ok)return result;
  const history=result.career.history.map((item,index)=>index===result.career.history.length-1
   ? {...item,departureReason:'board-dismissal',boardConfidence:Number(board.confidence),
      failedWindows:Number(board.shortTerm.failedWindows)}
   : item);
  return {ok:true,active:{...result.active},career:{...result.career,history}};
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
  version:VERSION,read,eligibility,switchEligibility,switchClub,takeOffice,resign,authorize,permissionsFor,validateSubstitutionPlan,
  createBoardPlan,validateBoardPlan,setPrestigeRival,recordBoardMatch,dismiss,
  allowedCapabilities:ALLOWED,deniedCapabilities:DENIED
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareer=api;
})(typeof globalThis!=='undefined'?globalThis:this);
