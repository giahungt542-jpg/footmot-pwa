/* FOOTMOT Manager Career — guarded, isolated season rollover. */
(function(root){
 'use strict';
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const clone=value=>JSON.parse(JSON.stringify(value));
 function nextSeasonId(value){
  const match=clean(value).match(/^(\d{4})\/(\d{2})$/);
  if(!match)return null;
  const year=Number(match[1])+1;
  return String(year)+'/'+String((year+1)%100).padStart(2,'0');
 }
 function validate(input){
  const season=input?.season,active=input?.active;
  const fixtures=input?.fixturesApi,manager=input?.managerApi;
  if(!isRecord(season)||!clean(season.seasonId)||!isRecord(active))
   return {ok:false,error:'invalid-season'};
  if(!isRecord(season.managerCareer)||!isRecord(season.managerCareer.world)||
     season.managerCareer.world.status!=='initialized'||
     !clean(season.managerCareer.world.careerId))
   return {ok:false,error:'career-world-not-initialized'};
  const currentWorldSeason=clean(season.managerCareer.world.currentSeasonId||
   season.managerCareer.world.seasonId);
  if(currentWorldSeason!==clean(season.seasonId))
   return {ok:false,error:'career-world-season-mismatch'};
  if(!fixtures||typeof fixtures.validate!=='function'||
     typeof fixtures.inferCompletedRounds!=='function'||
     typeof fixtures.nextRound!=='function')
   return {ok:false,error:'fixture-module-unavailable'};
  if(!manager||typeof manager.validateBoardPlan!=='function')
   return {ok:false,error:'manager-module-unavailable'};
  const domesticLeague=clean(active.leagueName),league=clean(active.careerLeagueName||active.leagueName);
  const club=clean(active.clubName),calendar=active.calendar;
  if(!domesticLeague||!league||!club||!isRecord(calendar)||calendar.seasonId!==season.seasonId||
     calendar.leagueName!==league)
   return {ok:false,error:'career-calendar-missing'};
  const calendarCheck=fixtures.validate(calendar);
  if(!calendarCheck.ok)return {ok:false,error:'career-calendar-invalid',detail:calendarCheck.error};
  const rows=season.standings?.[league],schedule=season.managerCareerSchedules?.[league];
  if(!Array.isArray(rows)||rows.length!==calendar.teamCount||
     !schedule||schedule.season!==season.seasonId||
     !Array.isArray(schedule.teams)||!Array.isArray(schedule.realTeams)||
     !Array.isArray(schedule.fill)||schedule.fill.length!==0||
     schedule.teams.length!==calendar.teamCount||
     schedule.realTeams.length!==calendar.teamCount||
     !Array.isArray(calendar.realTeams)||calendar.realTeams.length!==calendar.teamCount)
   return {ok:false,error:'career-league-roster-mismatch'};
  const names=rows.map(row=>clean(row?.club));
  const hasDedicatedCompetition=Boolean(active.careerLeagueName||season.managerCareerCompetition);
  if((hasDedicatedCompetition&&(
     !Array.isArray(active.careerTeams)||active.careerTeams.length!==20||
     active.careerTeams.some((name,index)=>name!==calendar.teams[index])||
     !isRecord(season.managerCareerCompetition)||
     season.managerCareerCompetition.leagueName!==league||
     !Array.isArray(season.managerCareerCompetition.teams)||
     season.managerCareerCompetition.teams.length!==20||
     active.careerTeams.some((name,index)=>name!==season.managerCareerCompetition.teams[index])
    ))||names.some(name=>!name)||new Set(names).size!==names.length||
     names.some(name=>!schedule.teams.includes(name)||!schedule.realTeams.includes(name)||
       !calendar.teams.includes(name)||!calendar.realTeams.includes(name))||
     schedule.teams.some((name,index)=>name!==calendar.teams[index])||
     schedule.realTeams.some(name=>!names.includes(name))||
     calendar.realTeams.some(name=>!names.includes(name)))
   return {ok:false,error:'career-league-roster-mismatch'};
  const progress=fixtures.inferCompletedRounds(calendar,rows);
  if(!progress.ok)return {ok:false,error:'career-league-progress-invalid',detail:progress.error};
  if(progress.completedRounds!==calendar.roundCount||
     calendar.fixtures.some(fixture=>fixture.status!=='played'))
   return {ok:false,error:'career-league-not-complete',
    completedRounds:progress.completedRounds,totalRounds:calendar.roundCount};
  const pending=fixtures.nextRound(calendar);
  if(!pending.ok||pending.round!==null)
   return {ok:false,error:'career-league-not-complete'};
  const board=active.board,boardCheck=manager.validateBoardPlan(board);
  const startMatchesPlayed=Number(active.startMatchesPlayed??0);
  if(!boardCheck.ok||board.seasonId!==season.seasonId||
     board.clubName!==club||board.leagueName!==domesticLeague||
     Number(board.teamCount)!==calendar.teamCount||
     Number(board.totalMatches)!==calendar.fixturesPerClub||
     !Number.isSafeInteger(startMatchesPlayed)||startMatchesPlayed<0||
     startMatchesPlayed>calendar.fixturesPerClub||
     Number(board.completedMatches)!==calendar.fixturesPerClub||
     Number(board.matchesManaged)!==calendar.fixturesPerClub-startMatchesPlayed||
     !Array.isArray(board.history)||board.history.length!==Number(board.matchesManaged))
   return {ok:false,error:'career-board-progress-invalid'};
  if(active.competitions){
   const competitionApi=input.competitionsApi;
   if(!competitionApi||typeof competitionApi.validateCompetitions!=='function')
    return {ok:false,error:'career-competitions-module-unavailable'};
   const competitionsCheck=competitionApi.validateCompetitions(active.competitions,season.seasonId);
   if(!competitionsCheck.ok)
    return {ok:false,error:'career-competitions-invalid',detail:competitionsCheck.error};
   if(!competitionsCheck.completed)
    return {ok:false,error:'career-competitions-not-complete',
     championsLeagueComplete:competitionsCheck.c1Complete,
     globalClubWCComplete:competitionsCheck.gwcComplete};
  }
  // The dedicated 20-club Career League is a separate season format.
  // Other domestic tables remain outside this Career competition and are not
  // independently advanced by managerCareerPlayRound, so they must not block
  // a valid Career season rollover.
  if(!active.careerLeagueName&&!season.managerCareerCompetition){
   const otherLeagues=Object.entries(season.standings||{}).filter(([name])=>name!==league);
   const unfinished=otherLeagues.filter(([name,leagueRows])=>
    !Array.isArray(leagueRows)||!leagueRows.length||
    Number(season.phaseByLeague?.[name]||1)<4||
    leagueRows.some(row=>!Number.isSafeInteger(Number(row?.played))||Number(row.played)<38)
   ).map(([name])=>name);
   if(unfinished.length)
    return {ok:false,error:'other-leagues-not-complete',leagues:unfinished};
  }
  const nextId=nextSeasonId(season.seasonId);
  if(!nextId||nextId===season.seasonId)
   return {ok:false,error:'invalid-next-season'};
  const teams=calendar.teams.slice();
  const hasArchive=(Array.isArray(season.history)?season.history:[])
   .some(item=>clean(item?.seasonId)===season.seasonId);
  if(hasArchive)return {ok:false,error:'season-already-archived'};
  return {ok:true,league,club,calendar,rows,progress,board,nextSeasonId:nextId};
 }
 function rollover(input){
  const check=validate(input);
  if(!check.ok)return check;
  const {season,active,players,clubs,fixturesApi,managerApi,financeApi}=input;
  if(!Array.isArray(players)||!players.length||!Array.isArray(clubs)||!clubs.length||
     !isRecord(input.archive)||!isRecord(input.nextBrackets)||
     !input.nextBrackets.brackets||!financeApi||
     typeof financeApi.rolloverWorld!=='function')
   return {ok:false,error:'invalid-rollover-input'};
  if(active.competitions){
   const competitionApi=input.competitionsApi;
   if(!competitionApi||typeof competitionApi.validateCompetitions!=='function'||
      !isRecord(input.nextCompetitions)||
      input.nextCompetitions.seasonId!==nextSeasonId(season.seasonId))
    return {ok:false,error:'career-next-competitions-failed',detail:'missing-or-wrong-season'};
   const nextCompetitionCheck=competitionApi.validateCompetitions(
    input.nextCompetitions,nextSeasonId(season.seasonId)
   );
   if(!nextCompetitionCheck.ok)
    return {ok:false,error:'career-next-competitions-failed',detail:nextCompetitionCheck.error};
  }
  const {league,club,calendar,rows,board,nextSeasonId:newId}=check;
  const domesticLeague=clean(active.leagueName);
  const careerTeams=Array.isArray(active.careerTeams)?active.careerTeams:calendar.teams;
  if(active.careerLeagueName){
   const clubCounts=new Map();
   (Array.isArray(clubs)?clubs:[]).forEach(item=>{
    const name=clean(item?.name);if(name)clubCounts.set(name,(clubCounts.get(name)||0)+1);
   });
   const invalidTeams=careerTeams.filter(name=>clubCounts.get(name)!==1||
    players.filter(player=>clean(player?.club)===name).length<11);
   if(invalidTeams.length)return {ok:false,error:'career-league-roster-mismatch',teams:invalidTeams};
  }
  const agedPlayers=players.map(player=>({...player,age:Number(player.age||0)+1}));
  const finance=financeApi.rolloverWorld(agedPlayers,clubs,newId);
  if(!finance?.ok)return {ok:false,error:'career-finance-rollover-failed',detail:finance?.error};
  if(!Array.isArray(finance.players)||!Array.isArray(finance.clubs)||
     finance.players.length!==players.length||finance.clubs.length!==clubs.length||
     !isRecord(finance.budgets))
   return {ok:false,error:'career-finance-rollover-invalid'};
  const nextCalendar=fixturesApi.build(newId,league,calendar.teams);
  if(!nextCalendar.ok||nextCalendar.teamCount!==calendar.teamCount||
     nextCalendar.fixturesPerClub!==calendar.fixturesPerClub||
     nextCalendar.fixtures.length!==calendar.fixtureCount)
   return {ok:false,error:'career-next-calendar-failed',detail:nextCalendar?.error};
  nextCalendar.realTeams=calendar.teams.slice();
  const strength=Number(input.nextClubStrength);
  if(!Number.isFinite(strength)||strength<1||strength>100)
   return {ok:false,error:'career-next-board-strength-invalid'};
  const nextBoard=managerApi.createBoardPlan(newId,club,domesticLeague,strength,
   nextCalendar.teamCount,nextCalendar.fixturesPerClub);
  if(!nextBoard?.ok)return {ok:false,error:'career-next-board-failed',detail:nextBoard?.error};
  const currentRow=rows.find(row=>row.club===club);
  const summary={
   seasonId:season.seasonId,leagueName:domesticLeague,competitionName:league,clubName:club,
   finalRank:Number(currentRow?.rank||0),
   points:Number(currentRow?.points??(Number(currentRow?.win||0)*3+Number(currentRow?.draw||0))),
   wins:Number(currentRow?.win||0),draws:Number(currentRow?.draw||0),
   losses:Number(currentRow?.loss||0),goalsFor:Number(currentRow?.gf||0),
   goalsAgainst:Number(currentRow?.ga||0),matchesManaged:Number(board.matchesManaged),
   boardConfidence:Number(board.confidence),
   objective:{title:board.seasonObjective.title,targetRank:Number(board.seasonObjective.targetRank),
    status:board.seasonObjective.status,finalRank:board.seasonObjective.finalRank}
  };
  const seasonRecords=[...(Array.isArray(active.seasonRecords)?active.seasonRecords:[]),summary];
  const nextActive={
   ...active,currentSeasonId:newId,
   ...(active.competitions?{competitions:clone(input.nextCompetitions)}:{}),
   calendar:nextCalendar,board:nextBoard.board,
   startRound:1,startMatchesPlayed:0,
   substitutionPlan:{version:1,orders:[]},
   lastMatch:null,seasonRecords
  };
  const nextSeason=clone(season);
  nextSeason.seasonId=newId;
  nextSeason.history=[...(Array.isArray(nextSeason.history)?nextSeason.history:[]),clone(input.archive)];
  nextSeason.matchHistory=[];
  nextSeason.appliedMatchStatIds={};
  nextSeason.ghostHistory=[];
  nextSeason.phaseSnap={};
  nextSeason.playerSeasonStats={};
  nextSeason.cupStats={};
  nextSeason.cupStatLedger={};
  nextSeason.gwcWinner='';
  nextSeason.phaseByLeague=Object.fromEntries(
   Object.keys(nextSeason.standings||{}).map(name=>[name,1])
  );
  nextSeason.standings=Object.fromEntries(
   Object.entries(nextSeason.standings||{}).map(([name,leagueRows])=>[
    name,leagueRows.map((row,index)=>({
     rank:index+1,club:row.club,played:0,win:0,draw:0,loss:0,
     gf:0,ga:0,form:[]
    }))
   ])
  );
  nextSeason.brackets=clone(input.nextBrackets.brackets);
  nextSeason.koSeason=season.seasonId;
  nextSeason.c1Season=season.seasonId;
  nextSeason.budgets=clone(finance.budgets);
  nextSeason.financeBudgetSeasonId=newId;
  nextSeason.financeBudgetModelV1=true;
  nextSeason.managerCareerSchedules={
   [league]:{
    season:newId,teams:careerTeams.slice(),realTeams:careerTeams.slice(),
    fill:[],swing:{},managerPhaseForm:{}
   }
  };
  delete nextSeason.managerCareerMarket;
  nextSeason.managerCareer={
   ...season.managerCareer,
   active:nextActive
  };
  return {ok:true,players:finance.players,clubs:finance.clubs,season:nextSeason,
   summary:{...summary,nextSeasonId:newId,teamCount:calendar.teamCount,
    roundCount:nextCalendar.roundCount,fixturesPerClub:nextCalendar.fixturesPerClub,
    finance:finance.summary}};
 }
 const api=Object.freeze({nextSeasonId,validate,rollover});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerSeason=api;
})(typeof globalThis!=='undefined'?globalThis: this);
