/* FOOTMOT Manager Career — parallel annual competition scheduler.
 * This module is deliberately isolated from the ordinary AI World schedule.
 * It builds fixtures only from caller-supplied real-club qualification lists.
 */
(function(root){
 'use strict';
 const VERSION=1;
 const CAREER_LEAGUE_SIZE=20;
 const C1_SIZE=36;
 const C1_MATCHES_PER_TEAM=8;
 const GWC_SIZE=32;
 const C1_WEEKS=[2,6,10,14,18,22,26,30];
 const GWC_WEEKS=[4,12,20];
 const clean=value=>typeof value==='string'?value.trim():'';
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const validScore=value=>Number.isSafeInteger(value)&&value>=0&&value<=99;
 const validDate=value=>Boolean(clean(value)&&Number.isFinite(Date.parse(value)));
 function namesOf(value,min,max){
  if(!Array.isArray(value)||value.length<min||value.length>max)return null;
  const names=value.map(clean);
  if(names.some(name=>!name)||new Set(names).size!==names.length)return null;
  return names;
 }
 function hash(value){
  const input=String(value);let result=2166136261;
  for(let i=0;i<input.length;i++)result=Math.imul(result^input.charCodeAt(i),16777619);
  return result>>>0;
 }
 function shuffle(values,seed){
  const list=values.slice();let state=hash(seed)||1;
  for(let i=list.length-1;i>0;i--){
   state^=state<<13;state^=state>>>17;state^=state<<5;
   const j=(state>>>0)%(i+1);[list[i],list[j]]=[list[j],list[i]];
  }
  return list;
 }
 function selectCareerLeagueTeams(clubs,selectedClub,teamStrength){
  if(!Array.isArray(clubs)||typeof teamStrength!=='function')
   return {ok:false,error:'invalid-club-catalogue'};
  const valid=clubs.filter(club=>isRecord(club)&&clean(club.name));
  const counts=new Map();
  valid.forEach(club=>counts.set(clean(club.name),(counts.get(clean(club.name))||0)+1));
  const catalog=valid.filter(club=>counts.get(clean(club.name))===1);
  const selected=clean(selectedClub);
  if(!selected||!catalog.some(club=>clean(club.name)===selected))
   return {ok:false,error:'selected-club-not-real-or-unique'};
  if(catalog.length<CAREER_LEAGUE_SIZE)
   return {ok:false,error:'not-enough-real-clubs',required:CAREER_LEAGUE_SIZE,available:catalog.length};
  const rated=[];
  for(const club of catalog){
   let rating=Number(teamStrength(club.name,club));
   if(!Number.isFinite(rating))rating=Number(club.powerRating);
   if(!Number.isFinite(rating))rating=0;
   rated.push({name:clean(club.name),rating});
  }
  rated.sort((a,b)=>b.rating-a.rating||a.name.localeCompare(b.name));
  const selectedRow=rated.find(item=>item.name===selected);
  // Preserve Rhinewald FC as a Career League participant, matching the
  // existing Manager Career product rule, while keeping the selected club.
  const protectedNames=[selected];
  if(selected!=='Rhinewald FC'&&rated.some(item=>item.name==='Rhinewald FC'))
   protectedNames.push('Rhinewald FC');
  const chosen=[
   selectedRow,
   ...protectedNames.slice(1).map(name=>rated.find(item=>item.name===name)),
   ...rated.filter(item=>!protectedNames.includes(item.name)).slice(0,CAREER_LEAGUE_SIZE-protectedNames.length)
  ];
  chosen.sort((a,b)=>b.rating-a.rating||a.name.localeCompare(b.name));
  return {ok:true,teams:chosen.map(item=>item.name),teamCount:chosen.length,
   selectedClub:selected,selectedClubIncluded:true,
   selectionRule:'selected-club-plus-19-strongest-remaining-real-clubs',
   excludedCount:catalog.length-chosen.length};
 }
 function selectQualifiedTeams(clubs,rankedCandidates,capacity,options={}){
  if(!Array.isArray(clubs)||!Array.isArray(rankedCandidates)||
     !Number.isSafeInteger(capacity)||capacity<2)
   return {ok:false,error:'invalid-qualification-input'};
  const catalog=clubs.filter(club=>isRecord(club)&&clean(club.name));
  const counts=new Map();
  catalog.forEach(club=>counts.set(clean(club.name),(counts.get(clean(club.name))||0)+1));
  const valid=new Set(catalog.filter(club=>counts.get(clean(club.name))===1).map(club=>clean(club.name)));
  const ranked=[],seen=new Set(),rejected=[];
  rankedCandidates.forEach(raw=>{
   const name=typeof raw==='string'?clean(raw):clean(raw?.club);
   if(!name||seen.has(name))return;
   seen.add(name);
   if(!valid.has(name)){rejected.push(name);return;}
   ranked.push(name);
  });
  const titleholders=Array.isArray(options.titleholders)?options.titleholders.map(clean):[];
  const result=[];
  titleholders.forEach(name=>{if(name&&valid.has(name)&&!result.includes(name))result.push(name);});
  ranked.forEach(name=>{if(result.length<capacity&&!result.includes(name))result.push(name);});
  if(result.length<capacity)return {ok:false,error:'not-enough-qualified-real-clubs',
   required:capacity,qualified:result.length,rejected};
  const selected=clean(options.selectedClub);
  return {ok:true,teams:result.slice(0,capacity),capacity,
   selectedClub:selected||null,
   selectedClubQualified:selected?result.slice(0,capacity).includes(selected):null,
   selectedClubRank:selected?result.indexOf(selected)+1:null,
   usedTitleholderPlaces:titleholders.filter(name=>valid.has(name)).length,
   rejected};
 }
 function roundRobinPairs(teams,roundCount){
  const list=teams.slice(),size=list.length;
  if(size<2||size%2!==0)return [];
  const ring=list.slice(),rounds=[];
  for(let round=0;round<Math.min(roundCount,size-1);round++){
   const pairs=[];
   for(let i=0;i<size/2;i++)pairs.push([ring[i],ring[size-1-i]]);
   rounds.push(pairs);
   const tail=ring.pop();ring.splice(1,0,tail);
  }
  return rounds;
 }
 function balancedOrientation(edges,teams){
  const adjacency=new Map(teams.map(name=>[name,[]]));
  edges.forEach((edge,index)=>{
   adjacency.get(edge.a).push(index);adjacency.get(edge.b).push(index);
  });
  const used=edges.map(()=>false),oriented=new Map();
  for(const start of teams){
   if(adjacency.get(start).every(index=>used[index]))continue;
   const vertices=[start],entering=[],circuitVertices=[],circuitEdges=[];
   while(vertices.length){
    const vertex=vertices[vertices.length-1];
    const edgeIndex=adjacency.get(vertex).find(index=>!used[index]);
    if(edgeIndex==null){
     circuitVertices.push(vertices.pop());
     if(entering.length)circuitEdges.push(entering.pop());
    }else{
     used[edgeIndex]=true;
     const edge=edges[edgeIndex],other=edge.a===vertex?edge.b:edge.a;
     entering.push(edgeIndex);vertices.push(other);
    }
   }
   circuitVertices.reverse();circuitEdges.reverse();
   for(let i=0;i<circuitEdges.length;i++){
    const edgeIndex=circuitEdges[i];
    oriented.set(edgeIndex,{home:circuitVertices[i],away:circuitVertices[i+1]});
   }
  }
  if(used.some(value=>!value)||oriented.size!==edges.length)return null;
  return oriented;
 }
 function fixtureId(prefix,seasonId,round,home,away,leg){
  return [prefix,encodeURIComponent(seasonId),'r'+String(round).padStart(2,'0'),
   encodeURIComponent(home),encodeURIComponent(away),leg?'l'+leg:''].filter(Boolean).join(':');
 }
 function buildC1(seasonId,teams){
  const seeded=shuffle(teams,seasonId+'|'+teams.join('|'));
  const rounds=roundRobinPairs(seeded,35),edges=[];
  for(let round=0;round<C1_MATCHES_PER_TEAM;round++){
   rounds[round].forEach((pair,index)=>edges.push({a:pair[0],b:pair[1],round:round+1,matchIndex:index+1}));
  }
  const orientation=balancedOrientation(edges,teams);
  if(!orientation)return {ok:false,error:'c1-home-away-balancing-failed'};
  const fixtures=edges.map((edge,index)=>{
   const side=orientation.get(index);
   return {id:fixtureId('c1',seasonId,edge.round,side.home,side.away),
    competition:'Champions League',seasonId,phase:'league',round:edge.round,
    matchIndex:edge.matchIndex,week:C1_WEEKS[edge.round-1],slot:'c1-midweek',
    home:side.home,away:side.away,status:'scheduled',result:null};
  });
  return {ok:true,teams:teams.slice(),matchdays:C1_MATCHES_PER_TEAM,
   fixturesPerTeam:C1_MATCHES_PER_TEAM,fixtures,phase:'league',
   directQualification:8,playoffPlaces:16,eliminatedPlaces:12};
 }
 function groupNames(){return 'ABCDEFGH'.split('');}
 function buildGWC(seasonId,teams){
  const groups={};
  const names=groupNames();
  names.forEach((name,index)=>{
   groups[name]=[teams[index],teams[index+8],teams[index+16],teams[index+24]];
  });
  const pairings=[
   [[0,3],[1,2]],
   [[0,2],[3,1]],
   [[0,1],[2,3]]
  ];
  const fixtures=[];
  names.forEach(group=>{
   pairings.forEach((matches,roundIndex)=>{
    matches.forEach((pair,index)=>{
     const home=groups[group][pair[0]],away=groups[group][pair[1]];
     fixtures.push({id:fixtureId('gwc-'+group,seasonId,roundIndex+1,home,away),
      competition:'Global Club WC',seasonId,phase:'groups',group,round:roundIndex+1,
      matchIndex:index+1,week:GWC_WEEKS[roundIndex],slot:'gwc-midweek',
      home,away,status:'scheduled',result:null});
    });
   });
  });
  return {ok:true,teams:teams.slice(),frequency:'annual',groupCount:8,
   teamsPerGroup:4,groups,fixtures,phase:'groups',knockoutPlaces:16};
 }

 function selectAnnualGWCParticipants(realClubNames,careerLeagueTeams,careerRanked,externalRanked,options={}){
  const catalog=namesOf(realClubNames,CAREER_LEAGUE_SIZE,128);
  const career=namesOf(careerLeagueTeams,CAREER_LEAGUE_SIZE,CAREER_LEAGUE_SIZE);
  const rankedCareer=namesOf(careerRanked,CAREER_LEAGUE_SIZE,CAREER_LEAGUE_SIZE);
  const rankedExternal=Array.isArray(externalRanked)?externalRanked.map(clean):null;
  if(!catalog||!career||!rankedCareer||!rankedExternal||
     [...career,...rankedCareer].some(name=>!catalog.includes(name))||
     career.some(name=>!rankedCareer.includes(name))||
     rankedExternal.some(name=>!name||!catalog.includes(name)||career.includes(name))||
     new Set(rankedExternal).size!==rankedExternal.length)
   return {ok:false,error:'invalid-annual-gwc-qualification-input'};
  const outside=catalog.filter(name=>!career.includes(name));
  if(outside.length<GWC_SIZE-16)return {ok:false,error:'not-enough-external-gwc-clubs'};
  if(rankedExternal.length< GWC_SIZE-16)return {ok:false,error:'not-enough-external-gwc-ranked-clubs'};
  const merit=[...rankedCareer.slice(0,16),...rankedExternal.slice(0,GWC_SIZE-16)];
  const qualified=selectQualifiedTeams(
   catalog.map(name=>({name})),merit,GWC_SIZE,
   {titleholders:Array.isArray(options.titleholders)?options.titleholders:[],
    selectedClub:options.selectedClub}
  );
  if(!qualified.ok)return qualified;
  return {...qualified,rule:'top-16-career-league-plus-16-external-real-clubs',
   careerLeaguePlaces:career.slice().sort((a,b)=>rankedCareer.indexOf(a)-rankedCareer.indexOf(b)).slice(0,16),
   externalPlaces:rankedExternal.slice(0,GWC_SIZE-16),
   selectedClubCareerRank:options.selectedClub?rankedCareer.indexOf(clean(options.selectedClub))+1:null};
 }

 function build(input,fixturesApi){
  const seasonId=clean(input?.seasonId);
  const careerTeams=namesOf(input?.careerLeagueTeams,CAREER_LEAGUE_SIZE,CAREER_LEAGUE_SIZE);
  const c1Teams=namesOf(input?.championsLeagueTeams,C1_SIZE,C1_SIZE);
  const gwcTeams=namesOf(input?.globalClubWCTeams,GWC_SIZE,GWC_SIZE);
  if(!seasonId||!careerTeams||!c1Teams||!gwcTeams)
   return {ok:false,error:'invalid-competition-participants'};
  const allCatalog=namesOf(input?.realClubNames,CAREER_LEAGUE_SIZE,128);
  if(!allCatalog||[...careerTeams,...c1Teams,...gwcTeams].some(name=>!allCatalog.includes(name)))
   return {ok:false,error:'competition-participant-not-in-real-catalogue'};
  if(!fixturesApi||typeof fixturesApi.build!=='function'||typeof fixturesApi.validate!=='function')
   return {ok:false,error:'career-fixtures-module-unavailable'};
  const league=fixturesApi.build(seasonId,'Manager Career League',careerTeams);
  if(!league.ok||league.teamCount!==CAREER_LEAGUE_SIZE||league.roundCount!==38||
     league.fixtureCount!==380||league.fixtures.length!==380)
   return {ok:false,error:'career-league-calendar-invalid',detail:league.error||null};
  league.realTeams=careerTeams.slice();
  const c1=buildC1(seasonId,c1Teams),gwc=buildGWC(seasonId,gwcTeams);
  if(!c1.ok)return c1;if(!gwc.ok)return gwc;
  const calendar={version:VERSION,seasonId,frequency:'annual',realClubNames:allCatalog.slice(),
   careerLeague:{name:'Manager Career League',teams:careerTeams.slice(),calendar:league,
    matchdayCount:38,fixtureCount:380,slot:'league-weekend'},
   championsLeague:c1,globalClubWC:gwc,
   schedule:{
    leagueWeeks:Array.from({length:38},(_,index)=>({week:index+1,slot:'league-weekend',competition:'Manager Career League'})),
    championsLeagueWeeks:C1_WEEKS.slice(),globalClubWCWeeks:GWC_WEEKS.slice(),
    c1Slot:'c1-midweek',gwcSlot:'gwc-midweek'
   }};
  const check=validate(calendar,fixturesApi);
  return check.ok?{ok:true,...calendar}:{ok:false,error:check.error,detail:check.detail};
 }
 function validateFixture(fixture,seasonId,competition,teams){
  return isRecord(fixture)&&clean(fixture.id)&&fixture.seasonId===seasonId&&
   fixture.competition===competition&&teams.includes(fixture.home)&&teams.includes(fixture.away)&&
   fixture.home!==fixture.away&&['scheduled','played'].includes(fixture.status)&&
   ((fixture.status==='scheduled'&&fixture.result===null)||
    (fixture.status==='played'&&isRecord(fixture.result)&&
     validScore(fixture.result.homeGoals)&&validScore(fixture.result.awayGoals)&&
     validDate(fixture.result.playedAt)));
 }
 function validate(calendar,fixturesApi){
  if(!isRecord(calendar)||calendar.version!==VERSION||!clean(calendar.seasonId)||
     calendar.frequency!=='annual'||!isRecord(calendar.careerLeague)||
     !isRecord(calendar.championsLeague)||!isRecord(calendar.globalClubWC)||
     !isRecord(calendar.schedule))return {ok:false,error:'invalid-competition-calendar'};
  const league=calendar.careerLeague.calendar;
  const catalog=namesOf(calendar.realClubNames,CAREER_LEAGUE_SIZE,128);
  const c1=calendar.championsLeague,gwc=calendar.globalClubWC;
  const leagueTeams=namesOf(calendar.careerLeague.teams,CAREER_LEAGUE_SIZE,CAREER_LEAGUE_SIZE);
  const c1Teams=namesOf(c1.teams,C1_SIZE,C1_SIZE),gwcTeams=namesOf(gwc.teams,GWC_SIZE,GWC_SIZE);
  if(!catalog||!leagueTeams||!c1Teams||!gwcTeams||
     [...leagueTeams,...c1Teams,...gwcTeams].some(name=>!catalog.includes(name))||
     league.seasonId!==calendar.seasonId||
     league.leagueName!=='Manager Career League'||league.teamCount!==CAREER_LEAGUE_SIZE||
     league.roundCount!==38||league.fixtureCount!==380||league.fixtures.length!==380||
     !Array.isArray(league.realTeams)||league.realTeams.length!==CAREER_LEAGUE_SIZE||
     league.realTeams.some(name=>!leagueTeams.includes(name)))
   return {ok:false,error:'invalid-career-league-calendar'};
  if(fixturesApi){
   const result=fixturesApi.validate(league);
   if(!result.ok)return {ok:false,error:'invalid-career-league-calendar',detail:result.error};
  }
  if(c1.phase!=='league'||c1.fixturesPerTeam!==8||c1.matchdays!==8||
     !Array.isArray(c1.fixtures)||c1.fixtures.length!==144||
     gwc.phase!=='groups'||gwc.frequency!=='annual'||gwc.groupCount!==8||
     gwc.teamsPerGroup!==4||!Array.isArray(gwc.fixtures)||gwc.fixtures.length!==48||
     !isRecord(gwc.groups))return {ok:false,error:'invalid-cup-calendar'};
  const ids=new Set(),c1Counts=new Map(c1Teams.map(name=>[name,{played:0,home:0,away:0,opponents:new Set()}]));
  const c1Rounds=new Map();
  for(const fixture of c1.fixtures){
   if(!validateFixture(fixture,calendar.seasonId,'Champions League',c1Teams)||
      fixture.phase!=='league'||fixture.round<1||fixture.round>8||
      fixture.week!==C1_WEEKS[fixture.round-1]||fixture.slot!=='c1-midweek'||ids.has(fixture.id))
    return {ok:false,error:'invalid-c1-fixture'};
   ids.add(fixture.id);
   if(!c1Rounds.has(fixture.round))c1Rounds.set(fixture.round,new Set());
   const roundTeams=c1Rounds.get(fixture.round);
   if(roundTeams.has(fixture.home)||roundTeams.has(fixture.away))
    return {ok:false,error:'duplicate-team-in-c1-round'};
   roundTeams.add(fixture.home);roundTeams.add(fixture.away);
   const home=c1Counts.get(fixture.home),away=c1Counts.get(fixture.away);
   if(home.played>=8||away.played>=8||home.opponents.has(fixture.away)||away.opponents.has(fixture.home))
    return {ok:false,error:'invalid-c1-opponent-balance'};
   home.played++;home.home++;home.opponents.add(fixture.away);
   away.played++;away.away++;away.opponents.add(fixture.home);
  }
  for(let round=1;round<=8;round++){
   if(c1Rounds.get(round)?.size!==36)
    return {ok:false,error:'invalid-c1-round-balance'};
  }
  for(const counts of c1Counts.values()){
   if(counts.played!==8||counts.home!==4||counts.away!==4)
    return {ok:false,error:'invalid-c1-home-away-balance'};
  }
  const groups=groupNames(),gwcCounts=new Map(gwcTeams.map(name=>[name,{played:0,opponents:new Set()}]));
  for(const group of groups){
   const members=gwc.groups[group];
   if(!Array.isArray(members)||members.length!==4||members.some(name=>!gwcTeams.includes(name))||
      new Set(members).size!==4)return {ok:false,error:'invalid-gwc-groups'};
   const groupFixtures=gwc.fixtures.filter(fixture=>fixture.group===group);
   if(groupFixtures.length!==6)return {ok:false,error:'invalid-gwc-group-fixtures'};
   const rounds=new Map();
   for(const fixture of groupFixtures){
    if(!validateFixture(fixture,calendar.seasonId,'Global Club WC',members)||
       fixture.phase!=='groups'||fixture.round<1||fixture.round>3||
       fixture.week!==GWC_WEEKS[fixture.round-1]||fixture.slot!=='gwc-midweek'||ids.has(fixture.id))
     return {ok:false,error:'invalid-gwc-fixture'};
    ids.add(fixture.id);
    if(!rounds.has(fixture.round))rounds.set(fixture.round,new Set());
    const used=rounds.get(fixture.round);
    if(used.has(fixture.home)||used.has(fixture.away))return {ok:false,error:'duplicate-team-in-gwc-round'};
    used.add(fixture.home);used.add(fixture.away);
    const home=gwcCounts.get(fixture.home),away=gwcCounts.get(fixture.away);
    if(home.opponents.has(fixture.away)||away.opponents.has(fixture.home))
     return {ok:false,error:'duplicate-gwc-opponent'};
    home.played++;away.played++;home.opponents.add(fixture.away);away.opponents.add(fixture.home);
   }
   for(let round=1;round<=3;round++){
    if(rounds.get(round)?.size!==4)return {ok:false,error:'invalid-gwc-round-balance'};
   }
  }
  for(const [name,counts] of gwcCounts){
   if(counts.played!==3)return {ok:false,error:'invalid-gwc-team-fixture-count',team:name};
  }
  const expectedC1=C1_WEEKS.join(','),expectedGwc=GWC_WEEKS.join(',');
  if(calendar.schedule.championsLeagueWeeks?.join(',')!==expectedC1||
     calendar.schedule.globalClubWCWeeks?.join(',')!==expectedGwc||
     calendar.schedule.c1Slot!=='c1-midweek'||calendar.schedule.gwcSlot!=='gwc-midweek'||
     !Array.isArray(calendar.schedule.leagueWeeks)||calendar.schedule.leagueWeeks.length!==38)
   return {ok:false,error:'invalid-shared-calendar'};
  return {ok:true,careerLeagueFixtures:380,championsLeagueFixtures:144,
   globalClubWCFixtures:48,calendarWeeks:38,
   careerLeagueTeams:20,championsLeagueTeams:36,globalClubWCTeams:32};
 }
 function completeFixture(fixtures,id,homeGoals,awayGoals,playedAt,penaltyWinner=null,detail=null){
  if(!Array.isArray(fixtures)||!clean(id))return {ok:false,error:'invalid-fixture-input'};
  const index=fixtures.findIndex(fixture=>fixture?.id===id);
  if(index<0)return {ok:false,error:'fixture-not-found'};
  const fixture=fixtures[index];
  if(fixture.status!=='scheduled')return {ok:false,error:'fixture-already-played'};
  if(!validScore(homeGoals)||!validScore(awayGoals)||!validDate(playedAt))
   return {ok:false,error:'invalid-result'};
  const penalty=clean(penaltyWinner);
  if(penalty&&![fixture.home,fixture.away].includes(penalty))
   return {ok:false,error:'invalid-penalty-winner'};
  const next=fixtures.map((item,i)=>i===index?{...item,status:'played',
   result:{homeGoals,awayGoals,playedAt:clean(playedAt),...(penalty?{penaltyWinner:penalty}:{}),
    ...(isRecord(detail)?{detail}:{})}}:{...item});
  return {ok:true,fixtures:next,fixture:next[index]};
 }
 function standings(fixtures,teams,group){
  if(!Array.isArray(fixtures)||!Array.isArray(teams))return {ok:false,error:'invalid-standings-input'};
  const rows=new Map(teams.map((name,index)=>[name,{
   club:name,seed:index+1,played:0,win:0,draw:0,loss:0,gf:0,ga:0,gd:0,points:0
  }]));
  const selected=fixtures.filter(fixture=>group==null||fixture.group===group);
  for(const fixture of selected){
   if(fixture.status!=='played')continue;
   const home=rows.get(fixture.home),away=rows.get(fixture.away);
   if(!home||!away||!fixture.result)return {ok:false,error:'invalid-standings-fixture'};
   const hg=fixture.result.homeGoals,ag=fixture.result.awayGoals;
   home.played++;away.played++;home.gf+=hg;home.ga+=ag;away.gf+=ag;away.ga+=hg;
   if(hg>ag){home.win++;home.points+=3;away.loss++;}
   else if(hg<ag){away.win++;away.points+=3;home.loss++;}
   else{home.draw++;away.draw++;home.points++;away.points++;}
  }
  const table=[...rows.values()].map(row=>({...row,gd:row.gf-row.ga}));
  table.sort((a,b)=>b.points-a.points||b.gd-a.gd||b.gf-a.gf||
   b.win-a.win||a.seed-b.seed||a.club.localeCompare(b.club));
  return {ok:true,table,completed:selected.every(fixture=>fixture.status==='played')};
 }
 function c1LeagueStandings(c1){
  if(!isRecord(c1))return {ok:false,error:'invalid-c1'};
  return standings(c1.fixtures,c1.teams);
 }
 function resolveC1LeaguePhase(c1){
  const result=c1LeagueStandings(c1);
  if(!result.ok)return result;
  if(!result.completed)return {ok:false,error:'c1-league-phase-not-complete'};
  return {ok:true,table:result.table,direct:result.table.slice(0,8).map(row=>row.club),
   playoff:result.table.slice(8,24).map(row=>row.club),
   eliminated:result.table.slice(24).map(row=>row.club)};
 }
 function buildC1Playoffs(c1,seasonId){
  const result=resolveC1LeaguePhase(c1);
  if(!result.ok)return result;
  const teams=result.playoff,fixtures=[];
  for(let index=0;index<8;index++){
   const high=teams[index],low=teams[15-index];
   fixtures.push({id:fixtureId('c1-po',seasonId,index+1,low,high,1),
    competition:'Champions League',seasonId,phase:'playoff',tie:index+1,round:1,leg:1,
    week:32,slot:'c1-midweek',home:low,away:high,status:'scheduled',result:null});
   fixtures.push({id:fixtureId('c1-po',seasonId,index+1,high,low,2),
    competition:'Champions League',seasonId,phase:'playoff',tie:index+1,round:1,leg:2,
    week:34,slot:'c1-midweek',home:high,away:low,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,direct:result.direct,playoff:teams,eliminated:result.eliminated};
 }
 function gwcGroupStandings(gwc){
  if(!isRecord(gwc)||!isRecord(gwc.groups))return {ok:false,error:'invalid-gwc'};
  const groups={};
  for(const name of groupNames()){
   const result=standings(gwc.fixtures,gwc.groups[name],name);
   if(!result.ok)return result;
   groups[name]=result;
  }
  return {ok:true,groups,completed:Object.values(groups).every(value=>value.completed)};
 }
 function buildGWCFinal16(gwc,seasonId){
  const result=gwcGroupStandings(gwc);
  if(!result.ok)return result;
  if(!result.completed)return {ok:false,error:'gwc-group-stage-not-complete'};
  const fixtures=[];
  for(let index=0;index<8;index++){
   const left=groupNames()[index],right=groupNames()[(index+1)%8];
   const winner=result.groups[left].table[0].club;
   const runnerUp=result.groups[right].table[1].club;
   fixtures.push({id:fixtureId('gwc-r16',seasonId,index+1,winner,runnerUp),
    competition:'Global Club WC',seasonId,phase:'round-of-16',tie:index+1,
    week:24,slot:'gwc-midweek',home:winner,away:runnerUp,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,qualified:fixtures.flatMap(fixture=>[fixture.home,fixture.away])};
 }

 function validPenaltyWinner(fixture){
  const winner=clean(fixture?.result?.penaltyWinner);
  if(!winner)return false;
  return winner===fixture.home||winner===fixture.away;
 }
 function resolveSingleLegTies(fixtures,expectedTies){
  if(!Array.isArray(fixtures)||!Number.isSafeInteger(expectedTies)||expectedTies<1)
   return {ok:false,error:'invalid-single-leg-stage'};
  if(fixtures.length!==expectedTies)return {ok:false,error:'invalid-single-leg-count'};
  const used=new Set(),ties=[];
  for(const fixture of fixtures){
   if(fixture?.status!=='played'||!isRecord(fixture.result)||
      !validScore(fixture.result.homeGoals)||!validScore(fixture.result.awayGoals))
    return {ok:false,error:'knockout-stage-not-complete'};
   if(used.has(fixture.home)||used.has(fixture.away))
    return {ok:false,error:'duplicate-knockout-team'};
   used.add(fixture.home);used.add(fixture.away);
   const hg=fixture.result.homeGoals,ag=fixture.result.awayGoals;
   let winner=hg>ag?fixture.home:ag>hg?fixture.away:null;
   if(!winner){
    if(!validPenaltyWinner(fixture))return {ok:false,error:'penalties-required'};
    winner=fixture.result.penaltyWinner;
   }
   ties.push({tie:Number(fixture.tie||ties.length+1),home:fixture.home,away:fixture.away,
    winner,loser:winner===fixture.home?fixture.away:fixture.home,fixture});
  }
  return {ok:true,ties,winners:ties.map(tie=>tie.winner),losers:ties.map(tie=>tie.loser)};
 }
 function resolveTwoLegTies(fixtures,expectedTies){
  if(!Array.isArray(fixtures)||!Number.isSafeInteger(expectedTies)||expectedTies<1)
   return {ok:false,error:'invalid-two-leg-stage'};
  if(fixtures.length!==expectedTies*2)return {ok:false,error:'invalid-two-leg-count'};
  const byTie=new Map();
  for(const fixture of fixtures){
   const tie=Number(fixture?.tie);
   if(!Number.isSafeInteger(tie)||tie<1||tie>expectedTies||
      ![1,2].includes(Number(fixture.leg)))return {ok:false,error:'invalid-two-leg-fixture'};
   if(!byTie.has(tie))byTie.set(tie,[]);
   byTie.get(tie).push(fixture);
  }
  const ties=[];
  for(let number=1;number<=expectedTies;number++){
   const legs=(byTie.get(number)||[]).slice().sort((a,b)=>a.leg-b.leg);
   if(legs.length!==2||legs[0].leg!==1||legs[1].leg!==2||
      legs.some(fixture=>fixture.status!=='played'||!isRecord(fixture.result)||
       !validScore(fixture.result.homeGoals)||!validScore(fixture.result.awayGoals)))
    return {ok:false,error:'knockout-stage-not-complete'};
   const first=legs[0],second=legs[1];
   if(first.home!==second.away||first.away!==second.home)
    return {ok:false,error:'two-leg-home-away-order-invalid'};
   const firstGoals=new Map([[first.home,first.result.homeGoals],[first.away,first.result.awayGoals]]);
   const secondGoals=new Map([[second.home,second.result.homeGoals],[second.away,second.result.awayGoals]]);
   const home=first.home,away=first.away;
   const homeAggregate=firstGoals.get(home)+secondGoals.get(home);
   const awayAggregate=firstGoals.get(away)+secondGoals.get(away);
   let winner=homeAggregate>awayAggregate?home:awayAggregate>homeAggregate?away:null;
   if(!winner){
    if(!validPenaltyWinner(second))return {ok:false,error:'penalties-required'};
    winner=second.result.penaltyWinner;
   }
   ties.push({tie:number,home,away,winner,loser:winner===home?away:home,
    aggregate:{[home]:homeAggregate,[away]:awayAggregate},legs});
  }
  return {ok:true,ties,winners:ties.map(tie=>tie.winner),losers:ties.map(tie=>tie.loser)};
 }
 function buildSingleLegRound(seasonId,competition,phase,teams,week){
  const list=namesOf(teams,2,64);
  if(!clean(seasonId)||!list||list.length%2!==0||!Number.isSafeInteger(week)||week<1)
   return {ok:false,error:'invalid-single-leg-draw'};
  const fixtures=[];
  for(let index=0;index<list.length/2;index++){
   const home=list[index],away=list[list.length-1-index];
   fixtures.push({id:fixtureId('ko-'+String(competition).toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+phase,seasonId,index+1,home,away),
    competition,seasonId,phase,tie:index+1,round:phase,week,slot:'cup-midweek',
    home,away,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,teams:list};
 }
 function buildTwoLegRound(seasonId,competition,phase,teams,firstWeek,secondWeek){
  const list=namesOf(teams,2,64);
  if(!clean(seasonId)||!list||list.length%2!==0||
     !Number.isSafeInteger(firstWeek)||!Number.isSafeInteger(secondWeek)||firstWeek<1||
     secondWeek<=firstWeek)return {ok:false,error:'invalid-two-leg-draw'};
  const fixtures=[];
  for(let index=0;index<list.length/2;index++){
   const high=list[index],low=list[list.length-1-index],tie=index+1;
   const prefix='ko-'+String(competition).toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+phase;
   fixtures.push({id:fixtureId(prefix,seasonId,tie,low,high,1),
    competition,seasonId,phase,tie,round:phase,leg:1,week:firstWeek,slot:'cup-midweek',
    home:low,away:high,status:'scheduled',result:null});
   fixtures.push({id:fixtureId(prefix,seasonId,tie,high,low,2),
    competition,seasonId,phase,tie,round:phase,leg:2,week:secondWeek,slot:'cup-midweek',
    home:high,away:low,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,teams:list};
 }
 function buildC1RoundOf16(c1,playoffFixtures,seasonId){
  const league=resolveC1LeaguePhase(c1);
  if(!league.ok)return league;
  const playoffs=resolveTwoLegTies(playoffFixtures,8);
  if(!playoffs.ok)return playoffs;
  const teams=[...league.direct,...playoffs.winners];
  return buildTwoLegRound(seasonId,'Champions League','round-of-16',teams,36,37);
 }
 function advanceTwoLegRound(fixtures,roundName,seasonId,competition,firstWeek,secondWeek){
  const stage=String(roundName);
  const sourceTies=stage==='quarter-final'?8:stage==='semi-final'?4:0;
  if(!sourceTies)return {ok:false,error:'invalid-next-round'};
  const resolved=resolveTwoLegTies(fixtures,sourceTies);
  if(!resolved.ok)return resolved;
  return buildTwoLegRound(seasonId,competition,stage,resolved.winners,firstWeek,secondWeek);
 }
 function buildC1QuarterFinals(roundOf16,seasonId){
  return advanceTwoLegRound(roundOf16,'quarter-final',seasonId,'Champions League',39,40);
 }
 function buildC1SemiFinals(quarterFinals,seasonId){
  return advanceTwoLegRound(quarterFinals,'semi-final',seasonId,'Champions League',42,43);
 }
 function buildC1Final(semiFinals,seasonId){
  const resolved=resolveTwoLegTies(semiFinals,2);
  if(!resolved.ok)return resolved;
  return buildSingleLegRound(seasonId,'Champions League','final',
   [resolved.winners[0],resolved.winners[1]],44);
 }
 function buildGWCQuarterFinals(roundOf16,seasonId){
  const resolved=resolveSingleLegTies(roundOf16,8);
  if(!resolved.ok)return resolved;
  return buildSingleLegRound(seasonId,'Global Club WC','quarter-final',resolved.winners,27);
 }
 function buildGWCSemiFinals(quarterFinals,seasonId){
  const resolved=resolveSingleLegTies(quarterFinals,4);
  if(!resolved.ok)return resolved;
  return buildSingleLegRound(seasonId,'Global Club WC','semi-final',resolved.winners,31);
 }
 function buildGWCFinal(semiFinals,seasonId){
  const resolved=resolveSingleLegTies(semiFinals,2);
  if(!resolved.ok)return resolved;
  return buildSingleLegRound(seasonId,'Global Club WC','final',resolved.winners,35);
 }


 function allPlayed(fixtures){
  return Array.isArray(fixtures)&&fixtures.length>0&&fixtures.every(fixture=>fixture?.status==='played');
 }
 function advanceC1Stages(c1,seasonId){
  if(!isRecord(c1)||!Array.isArray(c1.fixtures)||!clean(seasonId))
   return {ok:false,error:'invalid-c1-stage-state'};
  const stages={...(isRecord(c1.stages)?c1.stages:{})};
  let created=null,champion=c1.champion||null;
  if(!Array.isArray(stages.playoff)&&allPlayed(c1.fixtures)){
   const next=buildC1Playoffs(c1,seasonId);
   if(!next.ok)return next;
   stages.playoff=next.fixtures;created='playoff';
  }else if(Array.isArray(stages.playoff)&&!Array.isArray(stages.roundOf16)&&allPlayed(stages.playoff)){
   const next=buildC1RoundOf16(c1,stages.playoff,seasonId);
   if(!next.ok)return next;
   stages.roundOf16=next.fixtures;created='round-of-16';
  }else if(Array.isArray(stages.roundOf16)&&!Array.isArray(stages.quarterFinal)&&allPlayed(stages.roundOf16)){
   const next=buildC1QuarterFinals(stages.roundOf16,seasonId);
   if(!next.ok)return next;
   stages.quarterFinal=next.fixtures;created='quarter-final';
  }else if(Array.isArray(stages.quarterFinal)&&!Array.isArray(stages.semiFinal)&&allPlayed(stages.quarterFinal)){
   const next=buildC1SemiFinals(stages.quarterFinal,seasonId);
   if(!next.ok)return next;
   stages.semiFinal=next.fixtures;created='semi-final';
  }else if(Array.isArray(stages.semiFinal)&&!Array.isArray(stages.final)&&allPlayed(stages.semiFinal)){
   const next=buildC1Final(stages.semiFinal,seasonId);
   if(!next.ok)return next;
   stages.final=next.fixtures;created='final';
  }else if(Array.isArray(stages.final)&&!champion&&allPlayed(stages.final)){
   const resolved=resolveSingleLegTies(stages.final,1);
   if(!resolved.ok)return resolved;
   champion=resolved.winners[0];
  }
  return {ok:true,competition:{...c1,stages,champion},created,
   completed:Boolean(champion),nextWeek:nextDueWeek({championsLeague:{...c1,stages},globalClubWC:{}},1)};
 }
 function advanceGWCStages(gwc,seasonId){
  if(!isRecord(gwc)||!Array.isArray(gwc.fixtures)||!clean(seasonId))
   return {ok:false,error:'invalid-gwc-stage-state'};
  const stages={...(isRecord(gwc.stages)?gwc.stages:{})};
  let created=null,champion=gwc.champion||null;
  if(!Array.isArray(stages.roundOf16)&&allPlayed(gwc.fixtures)){
   const next=buildGWCFinal16(gwc,seasonId);
   if(!next.ok)return next;
   stages.roundOf16=next.fixtures;created='round-of-16';
  }else if(Array.isArray(stages.roundOf16)&&!Array.isArray(stages.quarterFinal)&&allPlayed(stages.roundOf16)){
   const next=buildGWCQuarterFinals(stages.roundOf16,seasonId);
   if(!next.ok)return next;
   stages.quarterFinal=next.fixtures;created='quarter-final';
  }else if(Array.isArray(stages.quarterFinal)&&!Array.isArray(stages.semiFinal)&&allPlayed(stages.quarterFinal)){
   const next=buildGWCSemiFinals(stages.quarterFinal,seasonId);
   if(!next.ok)return next;
   stages.semiFinal=next.fixtures;created='semi-final';
  }else if(Array.isArray(stages.semiFinal)&&!Array.isArray(stages.final)&&allPlayed(stages.semiFinal)){
   const next=buildGWCFinal(stages.semiFinal,seasonId);
   if(!next.ok)return next;
   stages.final=next.fixtures;created='final';
  }else if(Array.isArray(stages.final)&&!champion&&allPlayed(stages.final)){
   const resolved=resolveSingleLegTies(stages.final,1);
   if(!resolved.ok)return resolved;
   champion=resolved.winners[0];
  }
  return {ok:true,competition:{...gwc,stages,champion},created,
   completed:Boolean(champion),nextWeek:nextDueWeek({championsLeague:{},globalClubWC:{...gwc,stages}},1)};
 }
 function fixturesForWeek(competitions,week){
  if(!isRecord(competitions)||!Number.isSafeInteger(week)||week<1)
   return {ok:false,error:'invalid-week-query'};
  const all=[];
  const add=(fixtures)=>{if(Array.isArray(fixtures))fixtures.forEach(fixture=>{
   if(fixture?.week===week&&fixture.status==='scheduled')all.push(fixture);
  });};
  const c1=competitions.championsLeague,gwc=competitions.globalClubWC;
  add(c1?.fixtures);add(gwc?.fixtures);
  Object.values(c1?.stages||{}).forEach(add);
  Object.values(gwc?.stages||{}).forEach(add);
  const ids=new Set();
  for(const fixture of all){
   if(ids.has(fixture.id))return {ok:false,error:'duplicate-week-fixture'};
   ids.add(fixture.id);
  }
  return {ok:true,fixtures:all.sort((a,b)=>String(a.competition).localeCompare(String(b.competition))||
   String(a.phase).localeCompare(String(b.phase))||Number(a.tie||0)-Number(b.tie||0)||
   Number(a.leg||0)-Number(b.leg||0))};
 }
 function nextDueWeek(competitions,minWeek=1){
  if(!isRecord(competitions))return null;
  let result=null;
  const collect=fixtures=>{if(Array.isArray(fixtures))fixtures.forEach(fixture=>{
   const week=Number(fixture?.week);
   if(fixture?.status==='scheduled'&&Number.isSafeInteger(week)&&week>=minWeek&&
      (result===null||week<result))result=week;
  });};
  const c1=competitions.championsLeague,gwc=competitions.globalClubWC;
  collect(c1?.fixtures);collect(gwc?.fixtures);
  Object.values(c1?.stages||{}).forEach(collect);
  Object.values(gwc?.stages||{}).forEach(collect);
  return result;
 }
 function validateCompetitions(competitions,seasonId){
  if(!isRecord(competitions)||competitions.version!==VERSION||
     competitions.seasonId!==seasonId||!isRecord(competitions.championsLeague)||
     !isRecord(competitions.globalClubWC))return {ok:false,error:'invalid-career-competitions'};
  const all=[
   ['Champions League',competitions.championsLeague.fixtures],
   ['Global Club WC',competitions.globalClubWC.fixtures]
  ];
  const c1Stages=competitions.championsLeague.stages||{},gwcStages=competitions.globalClubWC.stages||{};
  Object.values(c1Stages).forEach(fixtures=>all.push(['Champions League',fixtures]));
  Object.values(gwcStages).forEach(fixtures=>all.push(['Global Club WC',fixtures]));
  const seen=new Set(),ids=new Set();
  for(const [competition,fixtures] of all){
   if(!Array.isArray(fixtures))return {ok:false,error:'invalid-competition-fixture-list'};
   for(const fixture of fixtures){
    if(!validateFixture(fixture,seasonId,competition,
       competition==='Champions League'?competitions.championsLeague.teams:competitions.globalClubWC.teams)||
       ids.has(fixture.id))return {ok:false,error:'invalid-career-competition-fixture'};
    ids.add(fixture.id);
    const key=fixture.week+'|'+fixture.slot+'|'+fixture.home;
    const reverse=fixture.week+'|'+fixture.slot+'|'+fixture.away;
    if(seen.has(key)||seen.has(reverse))return {ok:false,error:'career-competition-week-collision'};
    seen.add(key);seen.add(reverse);
   }
  }
  return {ok:true,fixtureCount:ids.size,
   c1Complete:Boolean(competitions.championsLeague.champion),
   gwcComplete:Boolean(competitions.globalClubWC.champion),
   completed:Boolean(competitions.championsLeague.champion&&competitions.globalClubWC.champion)};
 }

 const api=Object.freeze({VERSION,CAREER_LEAGUE_SIZE,C1_SIZE,C1_MATCHES_PER_TEAM,GWC_SIZE,
  selectCareerLeagueTeams,selectQualifiedTeams,selectAnnualGWCParticipants,build,validate,completeFixture,standings,
  c1LeagueStandings,resolveC1LeaguePhase,buildC1Playoffs,gwcGroupStandings,buildGWCFinal16,
  resolveSingleLegTies,resolveTwoLegTies,buildC1RoundOf16,buildC1QuarterFinals,
  buildC1SemiFinals,buildC1Final,buildGWCQuarterFinals,buildGWCSemiFinals,buildGWCFinal,
  advanceC1Stages,advanceGWCStages,fixturesForWeek,nextDueWeek,validateCompetitions});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerCompetitions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
