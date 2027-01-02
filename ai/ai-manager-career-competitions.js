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
   fixturesPerTeam:C1_MATCHES_PER_TEAM,fixtures,leagueFixtures:fixtures,phase:'league',completedStages:[],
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
   teamsPerGroup:4,groups,fixtures,groupFixtures:fixtures,phase:'groups',completedStages:[],knockoutPlaces:16};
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
  const c1GroupFixtures=Array.isArray(c1.leagueFixtures)?c1.leagueFixtures:c1.fixtures;
  const gwcGroupFixtures=Array.isArray(gwc.groupFixtures)?gwc.groupFixtures:gwc.fixtures;
  if(!['league','playoff','round-of-16','quarter-finals','semi-finals','final','complete'].includes(c1.phase)||
     c1.fixturesPerTeam!==8||c1.matchdays!==8||
     !Array.isArray(c1GroupFixtures)||c1GroupFixtures.length!==144||
     !['groups','round-of-16','quarter-finals','semi-finals','final','complete'].includes(gwc.phase)||
     gwc.frequency!=='annual'||gwc.groupCount!==8||gwc.teamsPerGroup!==4||
     !Array.isArray(gwcGroupFixtures)||gwcGroupFixtures.length!==48||
     !Array.isArray(c1.fixtures)||!Array.isArray(gwc.fixtures)||
     !Array.isArray(c1.completedStages)||!Array.isArray(gwc.completedStages)||
     !isRecord(gwc.groups))return {ok:false,error:'invalid-cup-calendar'};
  const ids=new Set(),c1Counts=new Map(c1Teams.map(name=>[name,{played:0,home:0,away:0,opponents:new Set()}]));
  const c1Rounds=new Map();
  for(const fixture of c1GroupFixtures){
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
   const groupFixtures=(gwc.groupFixtures||gwc.fixtures).filter(fixture=>fixture.group===group);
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
 function completeFixture(fixtures,id,homeGoals,awayGoals,playedAt,metadata={}){
  if(!Array.isArray(fixtures)||!clean(id))return {ok:false,error:'invalid-fixture-input'};
  const index=fixtures.findIndex(fixture=>fixture?.id===id);
  if(index<0)return {ok:false,error:'fixture-not-found'};
  const fixture=fixtures[index];
  if(fixture.status!=='scheduled')return {ok:false,error:'fixture-already-played'};
  if(!validScore(homeGoals)||!validScore(awayGoals)||!validDate(playedAt)||!isRecord(metadata))
   return {ok:false,error:'invalid-result'};
  const winner=clean(metadata.winner);
  if(winner&&winner!==fixture.home&&winner!==fixture.away)return {ok:false,error:'invalid-result-winner'};
  const result={homeGoals,awayGoals,playedAt:clean(playedAt)};
  if(winner)result.winner=winner;
  const next=fixtures.map((item,i)=>i===index?{...item,status:'played',result}:{...item});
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
  return standings(c1.leagueFixtures||c1.fixtures,c1.teams);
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
 function resolveTwoLegWinners(fixtures){
  if(!Array.isArray(fixtures)||fixtures.length%2!==0)return {ok:false,error:'invalid-two-leg-fixtures'};
  const ties=new Map();
  for(const fixture of fixtures){
   if(!isRecord(fixture)||fixture.status!=='played'||!isRecord(fixture.result)||
      !Number.isInteger(fixture.tie)||!Number.isInteger(fixture.leg)||
      ![1,2].includes(fixture.leg))return {ok:false,error:'two-leg-round-not-complete'};
   if(!ties.has(fixture.tie))ties.set(fixture.tie,{});
   const tie=ties.get(fixture.tie);
   if(tie[fixture.leg])return {ok:false,error:'duplicate-two-leg-fixture'};
   tie[fixture.leg]=fixture;
  }
  const winners=[];
  for(const [tieId,tie] of [...ties.entries()].sort((a,b)=>a[0]-b[0])){
   const first=tie[1],second=tie[2];
   if(!first||!second||first.home!==second.away||first.away!==second.home)
    return {ok:false,error:'invalid-two-leg-pairing'};
   const a=first.home,b=first.away;
   const totalA=first.result.homeGoals+second.result.awayGoals;
   const totalB=first.result.awayGoals+second.result.homeGoals;
   let winner=totalA>totalB?a:totalB>totalA?b:clean(second.result.winner);
   if(!winner||![a,b].includes(winner))
    return {ok:false,error:'aggregate-tie-needs-decider'};
   winners.push({tie:tieId,teamA:a,teamB:b,winner,totalA,totalB});
  }
  return {ok:true,winners};
 }
 function resolveSingleWinners(fixtures){
  if(!Array.isArray(fixtures)||!fixtures.length)return {ok:false,error:'invalid-single-leg-fixtures'};
  const winners=[];
  for(const fixture of fixtures.slice().sort((a,b)=>Number(a.tie||a.matchIndex)-Number(b.tie||b.matchIndex))){
   if(!isRecord(fixture)||fixture.status!=='played'||!isRecord(fixture.result))
    return {ok:false,error:'knockout-round-not-complete'};
   const {homeGoals,awayGoals}=fixture.result;
   const winner=homeGoals>awayGoals?fixture.home:awayGoals>homeGoals?fixture.away:clean(fixture.result.winner);
   if(!winner||![fixture.home,fixture.away].includes(winner))
    return {ok:false,error:'single-match-tie-needs-decider'};
   winners.push({tie:Number(fixture.tie||fixture.matchIndex||winners.length+1),winner});
  }
  return {ok:true,winners};
 }
 function buildTwoLegRound(teams,seasonId,competition,phase,prefix,week1,week2){
  if(!Array.isArray(teams)||teams.length<4||teams.length%2!==0||
     new Set(teams).size!==teams.length)return {ok:false,error:'invalid-knockout-entrants'};
  const fixtures=[];
  for(let index=0;index<teams.length/2;index++){
   const first=teams[index],second=teams[teams.length-1-index],tie=index+1;
   fixtures.push({id:fixtureId(prefix,seasonId,tie,second,first,1),
    competition,seasonId,phase,tie,round:1,leg:1,week:week1,slot:'c1-midweek',
    home:second,away:first,status:'scheduled',result:null});
   fixtures.push({id:fixtureId(prefix,seasonId,tie,first,second,2),
    competition,seasonId,phase,tie,round:1,leg:2,week:week2,slot:'c1-midweek',
    home:first,away:second,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,teams:teams.slice(),phase};
 }
 function buildSingleRound(teams,seasonId,competition,phase,prefix,week,slot){
  if(!Array.isArray(teams)||teams.length<2||teams.length%2!==0||
     new Set(teams).size!==teams.length)return {ok:false,error:'invalid-knockout-entrants'};
  const fixtures=[];
  for(let index=0;index<teams.length/2;index++){
   const home=teams[index*2],away=teams[index*2+1],tie=index+1;
   fixtures.push({id:fixtureId(prefix,seasonId,tie,home,away),
    competition,seasonId,phase,tie,round:1,week,slot:slot||'gwc-midweek',
    home,away,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,teams:teams.slice(),phase};
 }
 function buildC1RoundOf16(c1,playoffFixtures,seasonId){
  const league=resolveC1LeaguePhase(c1);
  if(!league.ok)return league;
  const playoffs=resolveTwoLegWinners(playoffFixtures);
  if(!playoffs.ok)return playoffs;
  if(playoffs.winners.length!==8)return {ok:false,error:'invalid-c1-playoff-winners'};
  const fixtures=[];
  for(let index=0;index<8;index++){
   const direct=league.direct[index],playoff=playoffs.winners[7-index].winner,tie=index+1;
   fixtures.push({id:fixtureId('c1-r16',seasonId,tie,playoff,direct,1),
    competition:'Champions League',seasonId,phase:'round-of-16',tie,round:1,leg:1,
    week:36,slot:'c1-midweek',home:playoff,away:direct,status:'scheduled',result:null});
   fixtures.push({id:fixtureId('c1-r16',seasonId,tie,direct,playoff,2),
    competition:'Champions League',seasonId,phase:'round-of-16',tie,round:1,leg:2,
    week:38,slot:'c1-midweek',home:direct,away:playoff,status:'scheduled',result:null});
  }
  return {ok:true,fixtures,direct:league.direct,playoffWinners:playoffs.winners};
 }
 function advanceC1(c1,seasonId){
  if(!isRecord(c1)||!Array.isArray(c1.fixtures))return {ok:false,error:'invalid-c1'};
  const phase=c1.phase;
  if(c1.fixtures.some(fixture=>fixture.status!=='played'))
   return {ok:false,error:'c1-current-stage-not-complete',phase};
  const history=Array.isArray(c1.completedStages)?c1.completedStages.slice():[];
  if(phase==='league'){
   const result=resolveC1LeaguePhase(c1);
   if(!result.ok)return result;
   const next=buildC1Playoffs(c1,seasonId);
   if(!next.ok)return next;
   history.push({phase,table:result.table,direct:result.direct,playoff:result.playoff,
    eliminated:result.eliminated});
   return {ok:true,competition:{...c1,phase:'playoff',fixtures:next.fixtures,
    direct:result.direct,playoff:result.playoff,eliminated:result.eliminated,completedStages:history}};
  }
  if(phase==='playoff'){
   const next=buildC1RoundOf16({...c1,phase:'league'},c1.fixtures,seasonId);
   if(!next.ok)return next;
   const nextRound=buildTwoLegRound(next.fixtures.filter(f=>f.leg===1).map(f=>f.away),
    seasonId,'Champions League','round-of-16','c1-r16',36,38);
   if(!nextRound.ok)return nextRound;
   const r16=next.fixtures;
   history.push({phase,fixtures:c1.fixtures.slice()});
   return {ok:true,competition:{...c1,phase:'round-of-16',fixtures:r16,
    playoffWinners:resolveTwoLegWinners(c1.fixtures).winners,completedStages:history}};
  }
  if(phase==='round-of-16'||phase==='quarter-finals'||phase==='semi-finals'){
   const resolved=resolveTwoLegWinners(c1.fixtures);
   if(!resolved.ok)return resolved;
   const winners=resolved.winners.map(item=>item.winner);
   history.push({phase,fixtures:c1.fixtures.slice(),winners});
   if(phase==='semi-finals'){
    const final=buildSingleRound(winners,seasonId,'Champions League','final','c1-final',48,'c1-final');
    if(!final.ok)return final;
    return {ok:true,competition:{...c1,phase:'final',fixtures:final.fixtures,completedStages:history}};
   }
   const nextPhase=phase==='round-of-16'?'quarter-finals':'semi-finals';
   const week1=phase==='round-of-16'?40:44,week2=phase==='round-of-16'?42:46;
   const prefix=phase==='round-of-16'?'c1-qf':'c1-sf';
   const next=buildTwoLegRound(winners,seasonId,'Champions League',nextPhase,prefix,week1,week2);
   if(!next.ok)return next;
   return {ok:true,competition:{...c1,phase:nextPhase,fixtures:next.fixtures,completedStages:history}};
  }
  if(phase==='final'){
   const winner=resolveSingleWinners(c1.fixtures);
   if(!winner.ok)return winner;
   history.push({phase,fixtures:c1.fixtures.slice(),winner:winner.winners[0].winner});
   return {ok:true,competition:{...c1,phase:'complete',fixtures:c1.fixtures.slice(),
    winner:winner.winners[0].winner,completedStages:history}};
  }
  return {ok:false,error:'c1-already-complete'};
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
 function advanceGWC(gwc,seasonId){
  if(!isRecord(gwc)||!Array.isArray(gwc.fixtures))return {ok:false,error:'invalid-gwc'};
  const phase=gwc.phase;
  if(gwc.fixtures.some(fixture=>fixture.status!=='played'))
   return {ok:false,error:'gwc-current-stage-not-complete',phase};
  const history=Array.isArray(gwc.completedStages)?gwc.completedStages.slice():[];
  if(phase==='groups'){
   const next=buildGWCFinal16(gwc,seasonId);
   if(!next.ok)return next;
   const standingsByGroup=gwcGroupStandings(gwc);
   history.push({phase,groups:standingsByGroup.groups,fixtures:gwc.fixtures.slice()});
   return {ok:true,competition:{...gwc,phase:'round-of-16',fixtures:next.fixtures,
    completedStages:history}};
  }
  const resolved=resolveSingleWinners(gwc.fixtures);
  if(!resolved.ok)return resolved;
  const winners=resolved.winners.map(item=>item.winner);
  history.push({phase,fixtures:gwc.fixtures.slice(),winners});
  if(phase==='final'){
   return {ok:true,competition:{...gwc,phase:'complete',fixtures:gwc.fixtures.slice(),
    winner:winners[0],completedStages:history}};
  }
  const config={
   'round-of-16':{next:'quarter-finals',week:26,prefix:'gwc-qf'},
   'quarter-finals':{next:'semi-finals',week:28,prefix:'gwc-sf'},
   'semi-finals':{next:'final',week:30,prefix:'gwc-final'}
  }[phase];
  if(!config)return {ok:false,error:'gwc-already-complete'};
  const next=buildSingleRound(winners,seasonId,'Global Club WC',config.next,
   config.prefix,config.week,'gwc-midweek');
  if(!next.ok)return next;
  return {ok:true,competition:{...gwc,phase:config.next,fixtures:next.fixtures,
   completedStages:history}};
 }
 const api=Object.freeze({VERSION,CAREER_LEAGUE_SIZE,C1_SIZE,C1_MATCHES_PER_TEAM,GWC_SIZE,
  selectCareerLeagueTeams,selectQualifiedTeams,build,validate,completeFixture,standings,
  c1LeagueStandings,resolveC1LeaguePhase,buildC1Playoffs,buildC1RoundOf16,
  resolveTwoLegWinners,resolveSingleWinners,advanceC1,gwcGroupStandings,buildGWCFinal16,advanceGWC});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerCompetitions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
