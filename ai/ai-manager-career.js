/* FOOTMOT Manager Career — deterministic appointment and permission rules. */
(function(root){
 'use strict';
 const VERSION=1;
 const ALLOWED=Object.freeze(['manage-lineup','manage-tactics','manage-substitutions','direct-managed-club-matches']);
 const DENIED=Object.freeze(['edit-player-profile','edit-player-ovr','edit-player-traits','edit-club-data','edit-match-results','manage-other-clubs','change-global-season']);
 const isRecord=x=>Boolean(x&&typeof x==='object'&&!Array.isArray(x));
 const clean=x=>typeof x==='string'?x.trim():'';
 const empty=()=>({version:VERSION,active:null,history:[],offers:[]});
 const validDate=x=>Boolean(clean(x)&&Number.isFinite(Date.parse(x)));
 function appointmentId(seasonId,clubName,appointedAt,sequence=0){
  const source=[clean(seasonId),clean(clubName),clean(appointedAt),String(Number(sequence)||0)].join('|');
  let hash=2166136261;
  for(let index=0;index<source.length;index++)
   hash=Math.imul(hash^source.charCodeAt(index),16777619);
  return 'mca-'+(hash>>>0).toString(36);
 }
 function read(season){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const raw=season.managerCareer;
  if(raw==null){const career=empty();return {ok:true,career,active:null,history:[],offers:[]};}
  if(!isRecord(raw)||!Number.isInteger(raw.version)||!Array.isArray(raw.history)||
     !(raw.active==null||isRecord(raw.active))||
     !(raw.offers==null||Array.isArray(raw.offers)))
   return {ok:false,error:'invalid-career-state'};
  if(raw.version!==VERSION)return {ok:false,error:'unsupported-version'};
  if(raw.active&&(!clean(raw.active.clubName)||!clean(raw.active.appointedSeasonId)||
     !validDate(raw.active.appointedAt)||raw.active.status!=='active'||
     (raw.active.leagueName!=null&&!clean(raw.active.leagueName))))
   return {ok:false,error:'invalid-career-state'};
  if(raw.history.some(x=>!isRecord(x)||!clean(x.clubName)||!clean(x.appointedSeasonId)||
     !clean(x.leftSeasonId)||!validDate(x.appointedAt)||!validDate(x.leftAt)||
     !Number.isSafeInteger(Number(x.seasonsManaged))||Number(x.seasonsManaged)<1||
     (x.matchesManaged!=null&&(!Number.isSafeInteger(Number(x.matchesManaged))||Number(x.matchesManaged)<0))))
   return {ok:false,error:'invalid-career-state'};
  const offers=(raw.offers||[]).map(x=>isRecord(x)?{...x}:null);
  if(offers.some(x=>!x||!clean(x.id)||!clean(x.clubName)||!clean(x.leagueName)||
     !validDate(x.offeredAt)||!validDate(x.expiresAt)||Date.parse(x.expiresAt)<=Date.parse(x.offeredAt)||
     !['poaching','dismissal'].includes(x.reason)||x.status!=='pending'||
     (x.teamStrength!=null&&(!Number.isFinite(Number(x.teamStrength))||Number(x.teamStrength)<1||Number(x.teamStrength)>100))))
   return {ok:false,error:'invalid-career-state'};
  if(new Set(offers.map(x=>x.id)).size!==offers.length||
     new Set(offers.map(x=>x.clubName)).size!==offers.length)
   return {ok:false,error:'invalid-career-state'};
  if(raw.world!=null&&(!isRecord(raw.world)||raw.world.version!==1||
     !['backup-created','initialized'].includes(raw.world.status)))
   return {ok:false,error:'invalid-career-state'};
  const active=raw.active?{...raw.active}:null;
  if(active&&!clean(active.appointmentId))
   active.appointmentId=appointmentId(active.appointedSeasonId,active.clubName,active.appointedAt,raw.history.length);
  if(active&&(typeof active.appointmentId!=='string'||active.appointmentId.length>128))
   return {ok:false,error:'invalid-career-state'};
  const career={version:VERSION,active,
   history:raw.history.map(x=>({...x})),offers,
   ...(raw.world?{world:raw.world}:{})};
  return {ok:true,career,active:career.active,history:career.history,offers:career.offers};
 }
 function eligibility(season,clubs,clubName){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName);
  const matching=Array.isArray(clubs)?clubs.filter(c=>isRecord(c)&&clean(c.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const club=matching[0],league=clean(club.domesticLeague);
  if(!league)return {ok:false,error:'missing-league'};
  const rows=season.standings&&season.standings[league];
  if(!Array.isArray(rows)||rows.length<2)return {ok:false,error:'club-not-in-league'};
  const seen=new Set();let clubRows=0;
  for(const row of rows){
   if(!isRecord(row)||!clean(row.club))return {ok:false,error:'invalid-season'};
   const rowName=clean(row.club);
   if(seen.has(rowName))return {ok:false,error:'invalid-season'};
   seen.add(rowName);
   if(rowName===name)clubRows++;
   const played=row.played==null?0:Number(row.played);
   if(!Number.isSafeInteger(played)||played<0)return {ok:false,error:'invalid-season'};
   if(played>0)return {ok:false,error:'league-already-started'};
  }
  // Every club shown in the participant table must resolve to exactly one
  // registered club in this league. Other registered clubs may be outside
  // this season's participant list (for example, promotion/relegation pools).
  const registeredCounts=new Map();
  clubs.forEach(candidate=>{
   if(!isRecord(candidate)||clean(candidate.domesticLeague)!==league)return;
   const registeredName=clean(candidate.name);
   if(registeredName)registeredCounts.set(registeredName,(registeredCounts.get(registeredName)||0)+1);
  });
  if([...seen].some(team=>registeredCounts.get(team)!==1))
   return {ok:false,error:'real-club-list-mismatch'};
  if(clubRows!==1)return {ok:false,error:'club-not-in-league'};
  const rawPhase=season.phaseByLeague&&season.phaseByLeague[league];
  const phase=rawPhase==null?1:Number(rawPhase);
  if(!Number.isSafeInteger(phase)||phase<1||phase>4)return {ok:false,error:'invalid-season'};
  if(phase!==1)return {ok:false,error:'league-already-started'};
  return {ok:true,clubName:name,leagueName:league,seasonId:clean(season.seasonId),teamCount:rows.length};
 }
 function careerEligibility(season,clubs,clubName){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName);
  const matching=Array.isArray(clubs)?clubs.filter(club=>isRecord(club)&&clean(club.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const league=clean(matching[0].domesticLeague);
  if(!league)return {ok:false,error:'missing-league'};
  return {ok:true,clubName:name,leagueName:league,seasonId:clean(season.seasonId),teamCount:20};
 }
 function switchEligibility(season,clubs,clubName,options={}){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName);
  const matching=Array.isArray(clubs)?clubs.filter(c=>isRecord(c)&&clean(c.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const league=clean(matching[0].domesticLeague);
  if(!league)return {ok:false,error:'missing-league'};
  const rows=season.standings&&season.standings[league];
  if(!Array.isArray(rows)||rows.length<2||rows.length>64)
   return {ok:false,error:'club-not-in-league'};
  const rowNames=rows.map(row=>isRecord(row)?clean(row.club):'');
  if(rowNames.some(item=>!item)||new Set(rowNames).size!==rowNames.length)
   return {ok:false,error:'invalid-season'};
  const registeredCounts=new Map();
  (Array.isArray(clubs)?clubs:[]).forEach(club=>{
   if(!isRecord(club)||clean(club.domesticLeague)!==league)return;
   const clubName=clean(club.name);
   if(clubName)registeredCounts.set(clubName,(registeredCounts.get(clubName)||0)+1);
  });
  if(rowNames.some(item=>registeredCounts.get(item)!==1))
   return {ok:false,error:'real-club-list-mismatch'};
  if(!rowNames.includes(name))return {ok:false,error:'club-not-in-league'};
  const played=rows.map(row=>isRecord(row)?Number(row.played??0):NaN);
  if(played.some(value=>!Number.isSafeInteger(value)||value<0))
   return {ok:false,error:'invalid-season'};
  const fixtures=root.FOOTMOTManagerCareerFixtures;
  if(!fixtures||typeof fixtures.build!=='function'||typeof fixtures.inferCompletedRounds!=='function'||
     typeof fixtures.markPriorRounds!=='function')
   return {ok:false,error:'fixture-module-unavailable'};

  const targetSeason=clean(season.seasonId);
  const managerSchedule=season.managerCareerSchedules&&season.managerCareerSchedules[league];
  const worldSchedule=season.sched&&season.sched[league];
  const activeCalendar=season.managerCareer?.active?.leagueName===league
   ? season.managerCareer.active.calendar:null;
  const source=managerSchedule?.season===targetSeason?managerSchedule:
   (activeCalendar&&activeCalendar.seasonId===targetSeason&&
    Array.isArray(activeCalendar.teams)&&Array.isArray(activeCalendar.fixtures)
     ? {season:activeCalendar.seasonId,teams:activeCalendar.teams,fill:[]}
     : worldSchedule);
  const sourceTeams=Array.isArray(source?.teams)?source.teams.map(clean):[];
  const sourceFill=Array.isArray(source?.fill)?source.fill:[];
  const allUnplayed=played.every(value=>value===0);
  const scheduleMatches=Boolean(source&&isRecord(source)&&source.season===targetSeason&&
   sourceTeams.length===rowNames.length&&new Set(sourceTeams).size===rowNames.length&&
   sourceFill.length===0&&rowNames.every(item=>sourceTeams.includes(item))&&
   sourceTeams.every(item=>rowNames.includes(item))&&
   (!Array.isArray(source.realTeams)||(
    source.realTeams.length===rowNames.length&&
    source.realTeams.every(item=>rowNames.includes(item))
   )));
  let teams=[],needsSchedule=false;
  if(scheduleMatches){
   teams=sourceTeams;
  }else{
   const safeToReplace=source==null||source.season!==targetSeason||
    (allUnplayed&&sourceFill.every(row=>isRecord(row)&&Number(row.played||0)===0));
   if(options?.allowUninitializedSchedule===true&&allUnplayed&&safeToReplace){
    teams=rowNames.slice();
    needsSchedule=true;
   }else return {ok:false,error:'inconsistent-league-schedule'};
  }
  const calendar=fixtures.build(targetSeason,league,teams);
  if(!calendar.ok)return {ok:false,error:'inconsistent-league-schedule',detail:calendar.error};
  if(played.some(value=>value>calendar.fixturesPerClub))
   return {ok:false,error:'invalid-season'};
  calendar.realTeams=rowNames.slice();
  const progress=fixtures.inferCompletedRounds(calendar,rows);
  if(!progress.ok)return {ok:false,error:'inconsistent-league-progress',detail:progress.error};
  const archived=fixtures.markPriorRounds(calendar,progress.completedRounds);
  if(!archived.ok)return {ok:false,error:'inconsistent-league-schedule',detail:archived.error};
  const next=fixtures.nextFixture(archived.calendar,name);
  if(!next.ok)return {ok:false,error:'inconsistent-league-progress',detail:next.error};
  return {ok:true,clubName:name,leagueName:league,seasonId:targetSeason,
   completedRounds:progress.completedRounds,clubMatchesPlayed:progress.playedByClub[name],
   teamCount:rowNames.length,realTeamCount:rowNames.length,
   scheduleTeamCount:progress.teamCount,roundCount:progress.roundCount,
   fixturesPerClub:progress.fixturesPerClub,remainingMatches:next.remaining,
   needsSchedule};
 }
 function careerCompetitionEligibility(season,clubs,clubName){
  if(!isRecord(season)||!clean(season.seasonId))return {ok:false,error:'invalid-season'};
  const name=clean(clubName),matching=Array.isArray(clubs)?clubs.filter(club=>isRecord(club)&&clean(club.name)===name):[];
  if(!name||matching.length!==1)return {ok:false,error:matching.length>1?'duplicate-club':'unknown-club'};
  const domesticLeague=clean(matching[0].domesticLeague);
  if(!domesticLeague)return {ok:false,error:'missing-league'};
  const active=season.managerCareer?.active;
  const competition=clean(active?.careerLeagueName||season.managerCareerCompetition?.leagueName);
  const rows=season.standings?.[competition],schedule=season.managerCareerSchedules?.[competition];
  const teams=Array.isArray(active?.careerTeams)?active.careerTeams:
   (Array.isArray(season.managerCareerCompetition?.teams)?season.managerCareerCompetition.teams:schedule?.realTeams);
  if(!competition||!Array.isArray(rows)||rows.length!==20||!Array.isArray(teams)||
     teams.length!==20||new Set(teams).size!==20||!teams.includes(name)||
     !schedule||schedule.season!==clean(season.seasonId)||
     !Array.isArray(schedule.teams)||!Array.isArray(schedule.realTeams)||
     !Array.isArray(schedule.fill)||schedule.fill.length!==0||
     schedule.teams.length!==20||schedule.realTeams.length!==20||
     teams.some((team,index)=>team!==schedule.teams[index]||!schedule.realTeams.includes(team)))
   return {ok:false,error:'career-competition-unavailable'};
  const rowNames=rows.map(row=>isRecord(row)?clean(row.club):'');
  if(rowNames.some(team=>!team)||new Set(rowNames).size!==20||
     rowNames.some(team=>!teams.includes(team))||teams.some(team=>!rowNames.includes(team)))
   return {ok:false,error:'career-competition-roster-mismatch'};
  const registry=new Map();
  (Array.isArray(clubs)?clubs:[]).forEach(club=>{
   const clubName=clean(club?.name);if(clubName)registry.set(clubName,(registry.get(clubName)||0)+1);
  });
  if(teams.some(team=>registry.get(team)!==1))
   return {ok:false,error:'career-competition-roster-mismatch'};
  const fixtures=root.FOOTMOTManagerCareerFixtures;
  if(!fixtures||typeof fixtures.build!=='function'||typeof fixtures.inferCompletedRounds!=='function'||
     typeof fixtures.nextFixture!=='function'||typeof fixtures.markPriorRounds!=='function')
   return {ok:false,error:'fixture-module-unavailable'};
  const activeCalendar=active?.careerLeagueName===competition?active.calendar:null;
  let calendar;
  if(activeCalendar){
   const validActiveCalendar=fixtures.validate(activeCalendar);
   if(!validActiveCalendar.ok||activeCalendar.seasonId!==clean(season.seasonId)||
      activeCalendar.leagueName!==competition||!Array.isArray(activeCalendar.teams)||
      activeCalendar.teams.length!==20||
      activeCalendar.teams.some((team,index)=>team!==teams[index]))
    return {ok:false,error:'inconsistent-league-schedule'};
   calendar={...activeCalendar,teams:activeCalendar.teams.slice(),realTeams:teams.slice()};
  }else{
   calendar=fixtures.build(clean(season.seasonId),competition,teams);
  }
  if(!calendar||!fixtures.validate(calendar).ok)
   return {ok:false,error:'inconsistent-league-schedule'};
  calendar.realTeams=teams.slice();
  const progress=fixtures.inferCompletedRounds(calendar,rows);
  if(!progress.ok)return {ok:false,error:'inconsistent-league-progress',detail:progress.error};
  if(!activeCalendar){
   const archived=fixtures.markPriorRounds(calendar,progress.completedRounds);
   if(!archived.ok)return {ok:false,error:'inconsistent-league-schedule',detail:archived.error};
   calendar=archived.calendar;
  }
  const next=fixtures.nextFixture(calendar,name);
  if(!next.ok)return {ok:false,error:'inconsistent-league-progress',detail:next.error};
  return {ok:true,clubName:name,leagueName:domesticLeague,careerLeagueName:competition,
   seasonId:clean(season.seasonId),completedRounds:progress.completedRounds,
   clubMatchesPlayed:progress.playedByClub[name],teamCount:20,realTeamCount:20,
   scheduleTeamCount:20,roundCount:progress.roundCount,fixturesPerClub:progress.fixturesPerClub,
   remainingMatches:next.remaining,needsSchedule:false,calendar,teams:teams.slice()};
 }
 function managerMatchesManaged(active){
  const board=active?.board;
  if(Number.isSafeInteger(Number(board?.matchesManaged))&&Number(board.matchesManaged)>=0)
   return Number(board.matchesManaged);
  if(Array.isArray(board?.history))return board.history.length;
  return 0;
 }
 function switchClub(season,clubs,offerId,timestamp){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const offer=current.offers.find(item=>item.id===clean(offerId)&&item.status==='pending');
  if(!offer)return {ok:false,error:'offer-required'};
  const at=clean(timestamp);
  if(!validDate(at))return {ok:false,error:'invalid-season'};
  if(Date.parse(offer.expiresAt)<=Date.parse(at))return {ok:false,error:'offer-expired'};
  const careerCompetition=clean(current.active?.careerLeagueName||season.managerCareerCompetition?.leagueName);
  const useCareerCompetition=Boolean(careerCompetition);
  const eligibilityFor=useCareerCompetition?careerCompetitionEligibility:switchEligibility;
  const target=eligibilityFor(season,clubs,offer.clubName);
  if(!target.ok||target.leagueName!==offer.leagueName)
   return {ok:false,error:target.error||'offer-no-longer-valid'};
  let history=current.history.map(item=>({...item})),previousActive=null;
  if(current.active){
   previousActive=current.active;
   if(previousActive.clubName===target.clubName)return {ok:false,error:'same-club'};
   const source=eligibilityFor(season,clubs,previousActive.clubName);
   if(!source.ok||source.leagueName!==previousActive.leagueName)
    return {ok:false,error:source.error||'inconsistent-league-schedule'};
   const startRound=previousActive.startRound==null?1:Number(previousActive.startRound);
   if(!Number.isSafeInteger(startRound)||startRound<1||startRound>source.roundCount+1)
    return {ok:false,error:'manager-progress-mismatch'};
   const board=previousActive.board;
   if(board!=null){
    const boardCheck=validateBoardPlan(board);
    if(!boardCheck.ok||board.clubName!==previousActive.clubName||
       board.leagueName!==previousActive.leagueName||
       board.seasonId!==clean(season.seasonId)||
       Number(board.completedMatches)!==source.clubMatchesPlayed||
       Number(board.teamCount??20)!==source.scheduleTeamCount)
     return {ok:false,error:'manager-progress-mismatch'};
   }
   history.push({
    clubName:previousActive.clubName,leagueName:previousActive.leagueName||'',
    appointedSeasonId:previousActive.appointedSeasonId,appointedAt:previousActive.appointedAt,
    leftSeasonId:clean(season.seasonId),leftAt:at,
    seasonsManaged:seasonCount(previousActive.appointedSeasonId,season.seasonId),
    departureReason:'club-change',newClubName:target.clubName,
    matchesManaged:managerMatchesManaged(previousActive),
    boardConfidence:Number.isFinite(Number(board?.confidence))?Number(board.confidence):null,
    clubStrength:Number.isFinite(Number(board?.assessedStrength))?Number(board.assessedStrength):null
   });
  }else if(!history.length){
   return {ok:false,error:'offer-required'};
  }
  const active={
   clubName:target.clubName,leagueName:target.leagueName,
   ...(useCareerCompetition?{careerLeagueName:careerCompetition,careerTeams:target.teams.slice()}:{ }),
   appointedSeasonId:target.seasonId,appointedAt:at,
   appointmentId:appointmentId(target.seasonId,target.clubName,at,history.length),
   status:'active',startRound:target.completedRounds+1,startMatchesPlayed:target.clubMatchesPlayed
  };
  const offers=[];
  return {ok:true,previousActive:previousActive?{...previousActive}:null,
   completedRounds:target.completedRounds,clubMatchesPlayed:target.clubMatchesPlayed,
   remainingMatches:target.remainingMatches,teamCount:target.teamCount,
   roundCount:target.roundCount,needsSchedule:target.needsSchedule,
   acceptedOffer:{...offer,status:'accepted'},
   career:{version:VERSION,active,history:history.slice(-50),offers,
    ...(current.career.world?{world:current.career.world}:{})}};
 }
 function issueOffers(season,clubs,candidates,timestamp,reason){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const kind=clean(reason),at=clean(timestamp);
  if(!['poaching','dismissal'].includes(kind)||!validDate(at)||!Array.isArray(candidates))
   return {ok:false,error:'invalid-offer-input'};
  let sourceStrength=NaN;
  if(kind==='poaching'){
   if(!current.active)return {ok:false,error:'not-employed'};
   sourceStrength=Number(current.active.board?.assessedStrength);
  }
  if(kind==='dismissal'){
   if(current.active)return {ok:false,error:'not-dismissed'};
   const last=current.history[current.history.length-1];
   if(!last||last.departureReason!=='board-dismissal')return {ok:false,error:'not-dismissed'};
   sourceStrength=Number(last.clubStrength);
  }
  if(!Number.isFinite(sourceStrength)||sourceStrength<1||sourceStrength>100)
   return {ok:false,error:'source-strength-unavailable'};
  const existing=current.offers.filter(item=>item.status==='pending'&&Date.parse(item.expiresAt)>Date.parse(at));
  const existingNames=new Set(existing.map(item=>item.clubName));
  const next=existing.slice(),used=new Set(existing.map(item=>item.id));
  for(const raw of candidates){
   if(next.length>=6)break;
   if(!isRecord(raw))continue;
   const name=clean(raw.clubName),league=clean(raw.leagueName);
   if(!name||!league||existingNames.has(name))continue;
   if(current.active&&name===current.active.clubName)continue;
   const matching=Array.isArray(clubs)?clubs.filter(club=>isRecord(club)&&clean(club.name)===name):[];
   if(matching.length!==1||clean(matching[0].domesticLeague)!==league)continue;
   const competition=clean(current.active?.careerLeagueName||season.managerCareerCompetition?.leagueName);
   const check=competition?careerCompetitionEligibility(season,clubs,name):
    switchEligibility(season,clubs,name,{allowUninitializedSchedule:true});
   if(!check.ok||check.leagueName!==league||check.remainingMatches===0)continue;
   const strength=Number(raw.teamStrength);
   if(!Number.isFinite(strength)||strength<1||strength>100)continue;
   if(kind==='dismissal'&&strength>sourceStrength-5)continue;
   if(kind==='poaching'&&strength<sourceStrength+2)continue;
   const id='job:'+encodeURIComponent(clean(season.seasonId))+':'+Date.parse(at)+':'+kind+':'+encodeURIComponent(name);
   if(used.has(id))continue;
   const expiresAt=new Date(Date.parse(at)+30*24*60*60*1000).toISOString();
   next.push({id,clubName:name,leagueName:league,teamStrength:Math.round(strength*10)/10,
    offeredAt:at,expiresAt,reason:kind,status:'pending',
    sourceClubName:current.active?.clubName||current.history[current.history.length-1]?.clubName||''});
   existingNames.add(name);used.add(id);
  }
  return {ok:true,created:next.length-existing.length,
   career:{version:VERSION,active:current.active?{...current.active}:null,
    history:current.history.map(item=>({...item})),offers:next,
    ...(current.career.world?{world:current.career.world}:{})}};
 }
 function declineOffer(season,offerId){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const id=clean(offerId);
  if(!current.offers.some(item=>item.id===id))return {ok:false,error:'offer-not-found'};
  return {ok:true,career:{...current.career,offers:current.offers.filter(item=>item.id!==id)}};
 }
 function takeOffice(season,clubs,clubName,timestamp){
  return takeOfficeWithEligibility(season,clubs,clubName,timestamp,eligibility);
 }
 function takeCareerOffice(season,clubs,clubName,timestamp){
  return takeOfficeWithEligibility(season,clubs,clubName,timestamp,careerEligibility);
 }
 function takeOfficeWithEligibility(season,clubs,clubName,timestamp,eligibilityApi){
  const current=read(season);
  if(!current.ok)return {ok:false,error:current.error};
  const name=clean(clubName);
  if(current.active)return {ok:false,error:current.active.clubName===name?'same-club':'already-employed'};
  if(current.history.length)return {ok:false,error:'offer-required'};
  const check=eligibilityApi(season,clubs,name);
  if(!check.ok)return check;
  const appointedAt=clean(timestamp);
  if(!validDate(appointedAt))return {ok:false,error:'invalid-season'};
  return {ok:true,career:{
   version:VERSION,
   active:{
    clubName:check.clubName,leagueName:check.leagueName,
    appointedSeasonId:check.seasonId,appointedAt,
    appointmentId:appointmentId(check.seasonId,check.clubName,appointedAt,current.history.length),
    status:'active',startRound:1,startMatchesPlayed:0
   },
   history:current.history.map(x=>({...x})),offers:current.offers.map(x=>({...x})),
   ...(current.career.world?{world:current.career.world}:{})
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
  const board=current.active.board;
  const history=current.history.map(x=>({...x}));
  history.push({
   clubName:current.active.clubName,leagueName:current.active.leagueName||'',
   appointedSeasonId:current.active.appointedSeasonId,appointedAt:current.active.appointedAt,
   leftSeasonId:clean(season.seasonId)||current.active.appointedSeasonId,leftAt,
   seasonsManaged:seasonCount(current.active.appointedSeasonId,season.seasonId),
   departureReason:'resignation',matchesManaged:managerMatchesManaged(current.active),
   boardConfidence:Number.isFinite(Number(board?.confidence))?Number(board.confidence):null,
   clubStrength:Number.isFinite(Number(board?.assessedStrength))?Number(board.assessedStrength):null
  });
  return {ok:true,active:{...current.active},career:{
   version:VERSION,active:null,history:history.slice(-50),
   offers:current.offers.map(x=>({...x})),
   ...(current.career.world?{world:current.career.world}:{})
  }};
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
 function createBoardPlan(seasonId,clubName,leagueName,strength,teamCount=20,totalMatches=38){
  const season=clean(seasonId),club=clean(clubName),league=clean(leagueName);
  const value=Number(strength),teams=Number(teamCount),matches=Number(totalMatches);
  if(!season||!club||!league||!Number.isFinite(value)||value<1||value>100||
     !Number.isSafeInteger(teams)||teams<2||teams>64||
     !Number.isSafeInteger(matches)||matches<1||matches>126)
   return {ok:false,error:'invalid-board-input'};
  let targetRank,title,priority;
  if(value>=88){targetRank=2;title='Đua vô địch · Top 2';priority='critical';}
  else if(value>=84){targetRank=4;title='Giành vé dự Champions League · Top 4';priority='high';}
  else if(value>=80){targetRank=6;title='Cạnh tranh nhóm đầu · Top 6';priority='high';}
  else if(value>=76){targetRank=10;title='Kết thúc trong nửa trên · Top 10';priority='normal';}
  else if(value>=72){targetRank=14;title='Kết thúc an toàn · Top 14';priority='normal';}
  else{targetRank=17;title='Trụ hạng · Top 17';priority='survival';}
  targetRank=Math.min(teams,targetRank);
  if(targetRank===teams&&teams<17)title='Mục tiêu: trụ hạng an toàn · Top '+teams;
  return {ok:true,board:{
   version:1,seasonId:season,clubName:club,leagueName:league,
   assessedStrength:Math.round(value*10)/10,confidence:70,
   teamCount:teams,totalMatches:matches,matchesManaged:0,
   seasonObjective:{id:'domestic-rank',title,targetRank,priority,status:'active',finalRank:null},
   shortTerm:{windowSize:5,minimumWins:1,results:[],windowsCompleted:0,failedWindows:0,lastWindow:null},
   prestige:{rivalClub:null,played:0,wins:0,draws:0,losses:0,lastResult:null},
   completedMatches:0,dismissalEligible:false,history:[]
  }};
 }
 function validateBoardPlan(board){
  const teamCount=Number(board?.teamCount??20);
  const totalMatches=Number(board?.totalMatches??38);
  const matchesManaged=Number(board?.matchesManaged??(Array.isArray(board?.history)?board.history.length:0));
  if(!isRecord(board)||board.version!==1||!clean(board.seasonId)||
     !clean(board.clubName)||!clean(board.leagueName)||
     !Number.isSafeInteger(teamCount)||teamCount<2||teamCount>64||
     !Number.isSafeInteger(totalMatches)||totalMatches<1||totalMatches>126||
     typeof board.confidence!=='number'||!Number.isFinite(board.confidence)||board.confidence<0||board.confidence>100||
     !isRecord(board.seasonObjective)||!clean(board.seasonObjective.title)||
     !Number.isSafeInteger(Number(board.seasonObjective.targetRank))||
     Number(board.seasonObjective.targetRank)<1||Number(board.seasonObjective.targetRank)>teamCount||
     !['active','achieved','missed'].includes(board.seasonObjective.status)||
     !(board.seasonObjective.finalRank==null||
       (Number.isSafeInteger(Number(board.seasonObjective.finalRank))&&Number(board.seasonObjective.finalRank)>=1&&Number(board.seasonObjective.finalRank)<=teamCount))||
     !isRecord(board.shortTerm)||board.shortTerm.windowSize!==5||board.shortTerm.minimumWins!==1||
     !Array.isArray(board.shortTerm.results)||board.shortTerm.results.length>=5||
     board.shortTerm.results.some(result=>!['W','D','L'].includes(result))||
     !Number.isSafeInteger(Number(board.shortTerm.windowsCompleted))||Number(board.shortTerm.windowsCompleted)<0||
     !Number.isSafeInteger(Number(board.shortTerm.failedWindows))||Number(board.shortTerm.failedWindows)<0||
     !isRecord(board.prestige)||!(board.prestige.rivalClub==null||clean(board.prestige.rivalClub))||
     board.prestige.rivalClub===board.clubName||
     !['played','wins','draws','losses'].every(key=>Number.isSafeInteger(Number(board.prestige[key]))&&Number(board.prestige[key])>=0)||
     !Number.isSafeInteger(Number(board.completedMatches))||Number(board.completedMatches)<0||Number(board.completedMatches)>totalMatches||
     !Number.isSafeInteger(matchesManaged)||matchesManaged<0||matchesManaged>totalMatches||
     matchesManaged>Number(board.completedMatches)||
     typeof board.dismissalEligible!=='boolean'||!Array.isArray(board.history)||board.history.length>totalMatches)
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
  const teamCount=Number(board.teamCount??20),totalMatches=Number(board.totalMatches??38);
  const played=Number(match?.round);
  if(!isRecord(match)||!clean(match.home)||!clean(match.away)||
     !Number.isSafeInteger(played)||played!==Number(board.completedMatches)+1||
     played<1||played>totalMatches||
     !Number.isSafeInteger(Number(match.scoreHome))||Number(match.scoreHome)<0||
     !Number.isSafeInteger(Number(match.scoreAway))||Number(match.scoreAway)<0||
     !Number.isSafeInteger(Number(match.rank))||Number(match.rank)<1||Number(match.rank)>teamCount||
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
    lastWindow:{number:windowNumber,wins,met,fromMatch:played-4,toMatch:played}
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
   prestige.lastResult={round:played,outcome,goalsFor,goalsAgainst};
  }
  let seasonObjective={...board.seasonObjective},finalRank=seasonObjective.finalRank;
  if(played===totalMatches){
   finalRank=rank;
   seasonObjective={...seasonObjective,finalRank,status:rank<=target?'achieved':'missed'};
   delta+=rank<=target?10:-14;
  }
  const confidence=Math.max(0,Math.min(100,Number(board.confidence)+delta));
  const completedMatches=played,matchesManaged=Number(board.matchesManaged??board.history.length)+1;
  const dismissalEligible=confidence<=15&&shortTerm.failedWindows>=2;
  const history=[...board.history,{
   round:completedMatches,opponent,outcome,goalsFor,goalsAgainst,
   rank,confidenceDelta:delta,confidence,prestigeMatch,
   windowCompleted:shortTerm.results.length===0
  }].slice(-totalMatches);
  const next={...board,confidence,seasonObjective,shortTerm,prestige,
   completedMatches,matchesManaged,dismissalEligible,history};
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
      failedWindows:Number(board.shortTerm.failedWindows),
      matchesManaged:managerMatchesManaged(current.active),
      clubStrength:Number.isFinite(Number(board.assessedStrength))?Number(board.assessedStrength):null}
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
  version:VERSION,appointmentId,read,eligibility,careerEligibility,switchEligibility,careerCompetitionEligibility,switchClub,issueOffers,declineOffer,takeCareerOffice,takeOffice,resign,authorize,permissionsFor,validateSubstitutionPlan,
  createBoardPlan,validateBoardPlan,setPrestigeRival,recordBoardMatch,dismiss,
  allowedCapabilities:ALLOWED,deniedCapabilities:DENIED
 });
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareer=api;
})(typeof globalThis!=='undefined'?globalThis:this);
