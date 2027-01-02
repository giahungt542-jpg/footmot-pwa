'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Manager=require('../ai/ai-manager-career.js');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');
const CareerStats=require('../ai/ai-manager-career-stats.js');
const CareerYouth=require('../ai/ai-manager-career-youth.js');
globalThis.FOOTMOTManagerCareerFixtures=Fixtures;

function fixture(){
 return {
  seasonId:'2037/38',
  standings:{
   'Premier League':[{club:'North FC',played:0},{club:'South FC',played:0}],
   'Serie A':[{club:'Roma Blue',played:0}]
  }
 };
}
const clubs=[
 {name:'North FC',domesticLeague:'Premier League'},
 {name:'South FC',domesticLeague:'Premier League'},
 {name:'Roma Blue',domesticLeague:'Serie A'}
];
const timestamp='2027-01-01T10:00:00.000Z';

function buildManagerRoundHarness(options={}){
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const begin=source.indexOf('async function managerCareerPlayRound(){');
 const end=source.indexOf('async function initializeManagerCareerCalendar(){',begin);
 assert.ok(begin>=0&&end>begin,'the round controller must be extractable for an integration test');
 const realCount=Math.min(64,Math.max(2,Number(options.realCount??10)));
 const realTeams=Array.from({length:realCount},(_,index)=>'Round Club '+String(index+1).padStart(2,'0'));
 const teams=realTeams.slice(),league='Premier League';
 const calendar=Fixtures.build('2037/38',league,teams);
 assert.equal(calendar.ok,true);
 calendar.realTeams=realTeams.slice();
 const rows=realTeams.map(club=>({club,played:0,win:0,draw:0,loss:0,gf:0,ga:0,points:0}));
 const fill=[];
 const clubRoster=realTeams.map(name=>({name,h2h:[]}));
 const sharedSchedule={season:'2037/38',teams:realTeams.slice(),fill:[],marker:'ordinary-world-untouched'};
 const season={
  seasonId:'2037/38',
  standings:{[league]:rows},
  managerCareerSchedules:{[league]:{season:'2037/38',teams:teams.slice(),realTeams:realTeams.slice(),fill,swing:{}}},
  sched:{[league]:structuredClone(sharedSchedule)},
  managerCareer:{world:{careerId:'manager-round-test-world'},active:{
   clubName:realTeams[0],leagueName:league,appointedSeasonId:'2037/38',calendar
  }},
  phaseByLeague:{},phaseSnap:{},matchHistory:[]
 };
 const playerState=[{id:'career-test-player',matches:0}];
 const initialPlayers=structuredClone(playerState);
 const initialSeason=structuredClone(season),initialClubs=structuredClone(clubRoster);
 let detailCalls=0,rollbackCalls=0,liveReplay=null,liveReplayCalls=0,lastError=null;
 let roundPreview=null,byePreviewCalls=0;
 const alerts=[];
 const context={
  window:{FOOTMOTManagerCareerFixtures:Fixtures,FOOTMOTManagerCareerStats:CareerStats},
  managerCareerYouthApi:()=>CareerYouth,
  MANAGER_CAREER_MAX_TEAMS:64,
  managerCareerRoundMilestones(roundCount){
   const total=Number(roundCount);
   if(!Number.isSafeInteger(total)||total<1)return null;
   if(total===1)return {first:1,second:1,final:1};
   const first=Math.min(total-1,Math.max(1,Math.round(total*7/38)));
   const second=Math.min(total,Math.max(first+1,Math.round(total*24/38)));
   return {first,second,final:total};
  },
  managerCareerRoundPhase(round,roundCount){
   const total=Number(roundCount);
   const first=total===1?1:Math.min(total-1,Math.max(1,Math.round(total*7/38)));
   const second=total===1?1:Math.min(total,Math.max(first+1,Math.round(total*24/38)));
   return Number(round)<=first?1:Number(round)<=second?2:3;
  },
  SEASON:season,CLUBS:clubRoster,PLAYERS:playerState,
  managerCareerApi:()=>({
   read:current=>({ok:true,active:current.managerCareer.active}),
   validateSubstitutionPlan:plan=>Manager.validateSubstitutionPlan(plan),
   createBoardPlan:(seasonId,clubName,leagueName,strength,teamCount,totalMatches)=>
    Manager.createBoardPlan(seasonId,clubName,leagueName,strength,teamCount,totalMatches),
   recordBoardMatch:(board,match)=>Manager.recordBoardMatch(board,match),
   authorize:(current,capability,clubName)=>({ok:true,allowed:options.denyMatchPermission!==true&&capability==='direct-managed-club-matches'&&clubName===current.managerCareer.active.clubName})
  }),
  getClubAvailablePool:()=>({available:[],unavailable:[]}),
  getClubMatchLineup:()=>({starters:[],bench:[]}),
  beginSeasonMutation:async()=>true,
  endSeasonMutation:()=>{},
  alert:message=>alerts.push(String(message)),
  showManagerRoundPreview:async(home,away)=>{roundPreview={home,away};return true;},
  showManagerByePreview:async()=>{byePreviewCalls++;return true;},
  cloneFootmotValue:value=>structuredClone(value),
  teamStrength:()=>76,
  simulateMatchDetail(home,away,comp,phase,round){
   detailCalls++;
   if(options.failOnMatch===detailCalls)throw new Error('simulated match failure '+detailCalls);
   return {
    id:'manager-round-match-'+detailCalls,
    home,away,competition:comp,phase,round,
    scoreHome:detailCalls%3,scoreAway:(detailCalls+1)%2,
    ratings:{},positions:{},events:[]
   };
  },
  applyDetailToStandings(homeRow,awayRow,detail){
   homeRow.played++;awayRow.played++;
   homeRow.gf+=detail.scoreHome;homeRow.ga+=detail.scoreAway;
   awayRow.gf+=detail.scoreAway;awayRow.ga+=detail.scoreHome;
   if(detail.scoreHome>detail.scoreAway){homeRow.win++;homeRow.points+=3;awayRow.loss++;}
   else if(detail.scoreHome<detail.scoreAway){awayRow.win++;awayRow.points+=3;homeRow.loss++;}
   else{homeRow.draw++;awayRow.draw++;homeRow.points++;awayRow.points++;}
  },
  applyDetailToPlayerStats:()=>{context.PLAYERS[0].matches++;return true;},
  recordH2H(detail){
   context.CLUBS.find(club=>club.name===detail.home).h2h.push({opponent:detail.away});
   context.CLUBS.find(club=>club.name===detail.away).h2h.push({opponent:detail.home});
  },
  autoRankCurrentLeague:leagueName=>{
   assert.equal(leagueName,league);
   const realSet=new Set(context.SEASON.standings[league].map(row=>row.club));
   const all=[...context.SEASON.standings[league],...(context.SEASON.managerCareerSchedules?.[league]?.fill||[])];
   const points=row=>Number(row.win||0)*3+Number(row.draw||0);
   const gd=row=>Number(row.gf||0)-Number(row.ga||0);
   all.sort((a,b)=>points(b)-points(a)||gd(b)-gd(a)||Number(b.gf||0)-Number(a.gf||0));
   all.forEach((row,index)=>{row.rank=index+1;});
   context.SEASON.standings[league]=all.filter(row=>realSet.has(row.club));
  },
  persistMutationOrRollback:async(snapshot,restore)=>{
   if(options.persistSuccess===false)return context.rollbackMutationSnapshot(snapshot,restore);
   return true;
  },
  rollbackMutationSnapshot:async(snapshot,restore,message,error)=>{
   rollbackCalls++;lastError=String(error?.stack||error?.message||error||message||'unknown');restore(snapshot);return false;
  },
  renderSeason:()=>{},
  renderManagerCareer:()=>{},
  playLive:(detail,done)=>{liveReplay=detail;liveReplayCalls++;if(done)done();},
  askConfirm:async()=>true
 };
 context.window.managerCareerRoundMilestones=context.managerCareerRoundMilestones;
 context.window.managerCareerRoundPhase=context.managerCareerRoundPhase;
 vm.runInNewContext(source.slice(begin,end)+
  '\nthis.__runManagerCareerRound=managerCareerPlayRound;',context);
 return {
  context,initialSeason,initialClubs,initialPlayers,alerts,realTeams,teams,sharedSchedule,
  get season(){return context.SEASON;},
  get clubs(){return context.CLUBS;},
  get detailCalls(){return detailCalls;},
  get rollbackCalls(){return rollbackCalls;},
  get lastError(){return lastError;},
  get liveReplay(){return liveReplay;},
  get liveReplayCalls(){return liveReplayCalls;},
  get roundPreview(){return roundPreview;},
  get byePreviewCalls(){return byePreviewCalls;}
 };
}
test('empty profile reads without mutating the season',()=>{
 const season=fixture(),before=structuredClone(season),r=Manager.read(season);
 assert.equal(r.ok,true);
 assert.equal(r.active,null);
 assert.deepEqual(r.history,[]);
 assert.deepEqual(season,before);
});

test('eligibility requires a registered domestic-league club and the first league phase',()=>{
 const season=fixture();
 assert.deepEqual(Manager.eligibility(season,clubs,'North FC'),{
  ok:true,clubName:'North FC',leagueName:'Premier League',seasonId:'2037/38',teamCount:2
 });
 assert.equal(Manager.eligibility(season,clubs,'Missing FC').error,'unknown-club');
 assert.equal(Manager.eligibility(season,[{name:'Other FC'}],'Other FC').error,'missing-league');
 season.phaseByLeague={'Premier League':2};
 assert.equal(Manager.eligibility(season,clubs,'North FC').error,'league-already-started');
});

test('current season participants may be a valid subset of the wider club catalogue',()=>{
 const data=JSON.parse(fs.readFileSync(path.join(__dirname,'..','footmot-data.json'),'utf8'));
 let hasLeagueWithNonParticipants=false;
 for(const [league,rows] of Object.entries(data.season?.standings||{})){
  const registered=data.clubs.filter(club=>String(club.domesticLeague||'').trim()===league);
  assert.ok(Array.isArray(rows)&&rows.length>=2,league+' must have a real participant list');
  if(registered.length>rows.length)hasLeagueWithNonParticipants=true;
  const season={
   ...data.season,
   phaseByLeague:{...(data.season.phaseByLeague||{}),[league]:1},
   standings:{...(data.season.standings||{}),[league]:rows.map(row=>({...row,played:0}))}
  };
  const result=Manager.eligibility(season,data.clubs,rows[0].club);
  assert.equal(result.ok,true,league+' must accept its actual participant subset');
  assert.equal(result.teamCount,rows.length);
 }
 assert.equal(hasLeagueWithNonParticipants,true,
  'the current catalogue includes clubs that are not participants in every league season');
});

test('appointment succeeds only before the domestic league begins and remains read-only',()=>{
 const season=fixture(),before=structuredClone(season);
 const r=Manager.takeOffice(season,clubs,'North FC',timestamp);
 assert.equal(r.ok,true);
 assert.equal(r.career.active.clubName,'North FC');
 assert.equal(r.career.active.leagueName,'Premier League');
 assert.equal(r.career.active.appointedSeasonId,'2037/38');
 assert.equal(r.career.active.status,'active');
 assert.match(r.career.active.appointmentId,/^mca-[a-z0-9]+$/);
 assert.equal(r.career.active.appointmentId,
  Manager.appointmentId('2037/38','North FC',timestamp,0));
 const legacy=structuredClone(r.career);
 delete legacy.active.appointmentId;
 const normalized=Manager.read({...season,managerCareer:legacy});
 assert.equal(normalized.ok,true);
 assert.equal(normalized.active.appointmentId,r.career.active.appointmentId,
  'legacy appointments receive a stable deterministic ID when read');
 assert.equal(season.managerCareer,undefined,'domain decision must not mutate the save');
 assert.deepEqual(season,before);
});

test('appointment is rejected after any club in the selected domestic league has played',()=>{
 const season=fixture();
 season.standings['Premier League'][1].played=1;
 const r=Manager.takeOffice(season,clubs,'North FC',timestamp);
 assert.equal(r.ok,false);
 assert.equal(r.error,'league-already-started');
});

test('malformed or duplicated league rows fail closed',()=>{
 const malformed=fixture();
 malformed.standings['Premier League'][1].played=-1;
 assert.equal(Manager.eligibility(malformed,clubs,'North FC').error,'invalid-season');

 const fractional=fixture();
 fractional.standings['Premier League'][1].played=0.5;
 assert.equal(Manager.eligibility(fractional,clubs,'North FC').error,'invalid-season');

 const duplicate=fixture();
 duplicate.standings['Premier League'].push({club:'North FC',played:0});
 assert.equal(Manager.eligibility(duplicate,clubs,'North FC').error,'invalid-season');
});

test('appointment fails closed when any league participant is not registered uniquely in that league',()=>{
 const unregisteredOpponent=fixture();
 unregisteredOpponent.standings['Premier League'][1]={club:'Placeholder FC',played:0};
 assert.equal(Manager.eligibility(unregisteredOpponent,clubs,'North FC').error,'real-club-list-mismatch');
 assert.equal(Manager.takeOffice(unregisteredOpponent,clubs,'North FC',timestamp).error,'real-club-list-mismatch');

 const duplicateCatalogue=[...clubs,{name:'South FC',domesticLeague:'Premier League'}];
 assert.equal(Manager.eligibility(fixture(),duplicateCatalogue,'North FC').error,'real-club-list-mismatch');
});

test('progress in another domestic league does not block a fresh appointment',()=>{
 const season=fixture();
 season.phaseByLeague={'Serie A':3};
 season.standings['Serie A'][0].played=24;
 season.standings['Serie A'].push({club:'Juventus Blue',played:24});
 const expandedClubs=[...clubs,{name:'Juventus Blue',domesticLeague:'Serie A'}];
 assert.equal(Manager.eligibility(season,clubs,'North FC').ok,true);
 assert.equal(Manager.eligibility(season,expandedClubs,'Roma Blue').error,'league-already-started');
});

test('unknown, duplicate and unregistered clubs are rejected',()=>{
 const season=fixture();
 assert.equal(Manager.takeOffice(season,clubs,'Missing FC',timestamp).error,'unknown-club');
 assert.equal(Manager.takeOffice(season,[...clubs,{...clubs[0]}],'North FC',timestamp).error,'duplicate-club');
 assert.equal(Manager.takeOffice(season,[{name:'Other FC'}],'Other FC',timestamp).error,'missing-league');
});

test('only one manager appointment may be active per save',()=>{
 const season=fixture();
 season.managerCareer=Manager.takeOffice(season,clubs,'North FC',timestamp).career;
 const r=Manager.takeOffice(season,clubs,'South FC','2027-01-02T10:00:00.000Z');
 assert.equal(r.ok,false);
 assert.equal(r.error,'already-employed');
});

test('resignation archives the job and requires an invitation before reappointment',()=>{
 const season=fixture();
 season.managerCareer=Manager.takeOffice(season,clubs,'North FC',timestamp).career;
 season.seasonId='2038/39';
 const left=Manager.resign(season,'2028-01-01T10:00:00.000Z');
 assert.equal(left.ok,true);
 assert.equal(left.career.active,null);
 assert.equal(left.career.history.length,1);
 assert.equal(left.career.history[0].clubName,'North FC');
 assert.equal(left.career.history[0].leagueName,'Premier League');
 assert.equal(left.career.history[0].leftSeasonId,'2038/39');
 assert.equal(left.career.history[0].seasonsManaged,2);
 season.managerCareer=left.career;
 assert.equal(Manager.takeOffice(season,clubs,'South FC','2028-01-02T10:00:00.000Z').error,'offer-required');
});

test('permissions are restricted to the appointed club and coaching actions',()=>{
 const season=fixture();
 season.managerCareer=Manager.takeOffice(season,clubs,'North FC',timestamp).career;
 const own=Manager.permissionsFor(season,'North FC');
 const other=Manager.permissionsFor(season,'South FC');
 assert.equal(own.canManage,true);
 assert.ok(own.allowed.includes('manage-lineup'));
 assert.ok(own.allowed.includes('direct-managed-club-matches'));
 assert.ok(own.denied.includes('edit-player-ovr'));
 assert.ok(own.denied.includes('edit-match-results'));
 assert.equal(other.canManage,false);
 assert.deepEqual(other.allowed,[]);
});

test('authorization defaults to existing behavior without a manager and is least-privilege with an active manager',()=>{
 const season=fixture();
 assert.equal(Manager.authorize(season,'edit-player-profile').allowed,true,
  'existing non-career editor behavior remains unchanged');
 season.managerCareer=Manager.takeOffice(season,clubs,'North FC',timestamp).career;
 for(const capability of ['manage-lineup','manage-tactics','manage-substitutions','direct-managed-club-matches']){
  assert.equal(Manager.authorize(season,capability).allowed,true,capability+' is allowed for the appointed club');
 }
 for(const capability of ['edit-player-profile','edit-player-ovr','edit-player-traits','edit-club-data','edit-match-results','manage-other-clubs','change-global-season']){
  assert.equal(Manager.authorize(season,capability).allowed,false,capability+' is denied to a manager');
 }
 assert.deepEqual(Manager.authorize(season,'manage-tactics','South FC'),{
  ok:true,allowed:false,reason:'other-club'
 });
 assert.equal(Manager.authorize(season,'invented-admin-action').allowed,false,
  'unknown capabilities are denied by default');
 assert.deepEqual(Manager.validateSubstitutionPlan(null),{
  ok:true,plan:{version:1,orders:[]}
 });
 const plan=Manager.validateSubstitutionPlan({version:1,orders:[
  {minute:73,playerOffId:'starter-a',playerOnId:'bench-a',intent:'attack'},
  {minute:46,playerOffId:'starter-b',playerOnId:'bench-b',intent:'defend'}
 ]});
 assert.equal(plan.ok,true);
 assert.deepEqual(plan.plan.orders.map(order=>order.minute),[46,73],
  'valid manager substitution orders are normalized into match chronology');
 assert.equal(Manager.validateSubstitutionPlan({version:1,orders:[
  {minute:57,playerOffId:'starter-a',playerOnId:'bench-a'},
  {minute:73,playerOffId:'starter-a',playerOnId:'bench-b'}
 ]}).error,'duplicate-substitution-player');
 assert.equal(Manager.validateSubstitutionPlan({version:1,orders:[
  {minute:57,playerOffId:'starter-a',playerOnId:'bench-a'},
  {minute:57,playerOffId:'starter-b',playerOnId:'bench-b'},
  {minute:57,playerOffId:'starter-c',playerOnId:'bench-c'}
 ]}).error,'too-many-subs-in-window');
 assert.equal(Manager.validateSubstitutionPlan({version:1,orders:[
  {minute:57,playerOffId:'starter-a',playerOnId:'bench-a'},
  {minute:57,playerOffId:'starter-b',playerOnId:'bench-b'},
  {minute:73,playerOffId:'starter-c',playerOnId:'bench-c'},
  {minute:83,playerOffId:'starter-d',playerOnId:'bench-d'},
  {minute:90,playerOffId:'starter-e',playerOnId:'bench-e'}
 ]}).ok,false);
 const corrupt=structuredClone(season);
 corrupt.managerCareer.active.appointedAt='not-a-date';
 assert.equal(Manager.authorize(corrupt,'manage-lineup').ok,false,
  'corrupt career state fails closed instead of granting manager permissions');
});

test('Manager Career UI protects legacy global editors and preserves managed-club coaching controls',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const entryGuards=[
  /function openPlayerModal\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-player-profile'/,
  /function savePlayer\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-player-profile'/,
  /function deletePlayer\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-player-profile'/,
  /function uvPickBallon\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-player-profile'/,
  /function openClubModal\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-club-data'/,
  /function saveClub\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-club-data'/,
  /function deleteClub\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-club-data'/,
  /function openEditStandingsModal\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-match-results'/,
  /function saveStandings\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('edit-match-results'/,
  /function openChangeSeasonModal\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('change-global-season'/,
  /function applyChangeSeason\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('change-global-season'/,
  /function confirmCloseSeason\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('change-global-season'/
 ];
 assert.match(html,/confirmCloseSeason\s*=\s*async function\s*\(\)\s*\{\s*if\s*\(managerCareerBlockAction\('change-global-season'/,
  'the season-summary wrapper cannot apply OVR development before the manager permission check');
 entryGuards.forEach((re,index)=>assert.match(html,re,'protected editor entry point '+(index+1)));
 assert.match(html,/function setTactic\([^)]*\)\s*\{\s*if\(managerCareerBlockAction\('manage-tactics'/
  ,'tactics remain available only through the manager capability check');
 assert.match(html,/function swapPlayers\([^)]*\)\s*\{\s*const dragged=[\s\S]*?managerCareerBlockAction\('manage-lineup'/
  ,'lineup ordering is scoped to the appointed club');
 assert.match(html,/function advancePhase\([^)]*\)\s*\{\s*if\(managerCareerBlockManagedLeagueSimulation\(\)\)return;/
  ,'managed domestic league cannot be fast-forwarded over the manager matches');
 assert.match(html,/function simulateBracketMatch\([^)]*\)\s*\{\s*if\(managerCareerBlockManagedKnockoutMatch\(round,idx\)\)return;/
  ,'a managed knockout fixture cannot be auto-simulated in place of the manager');
 assert.match(html,/function syncManagerCareerUiControls\(\)[\s\S]*?season-edit-standings[\s\S]*?season-advance-phase/
  ,'global administrative controls visibly reflect the manager permission state');
 assert.match(html,/function resignManagerCareer\([^)]*\)[\s\S]*?renderManagerCareer\(\);\s*syncManagerCareerUiControls\(\);/,
  'resignation restores global controls immediately without requiring a page reload');
 assert.match(html,/if\(SEASON\?\.managerCareer!=null&&!result\?\.ok\)return managerButton;/,
  'a corrupted Manager Career record does not expose club edit/delete affordances');

 assert.match(html,/if\(result\?\.ok&&result\.active\)return managerButton;/,
  'other club cards do not expose edit/delete actions during a manager appointment');
 assert.match(html,/function managerCareerReadOnly\(\)[\s\S]*?function managerCareerAllows\(/,
  'player views use one shared read-only decision for an active career');
 assert.match(html,/const readOnlyManager=managerCareerReadOnly\(\)[\s\S]*?Chế độ HLV · Hồ sơ cầu thủ chỉ xem/,
  'player profile actions are replaced by a clear read-only label');
 assert.match(html,/function seasonPlayerBoxHtml\(p, readOnly = managerCareerReadOnly\(\)\)[\s\S]*?Số liệu này được ghi nhận từ các trận đã đấu/,
  'season statistics no longer display manual edit controls to managers');
 assert.match(html,/const canEditRatings=!managerCareerReadOnly\(\)[\s\S]*?canEditRatings/,
  'rating history remains viewable but cannot be manually edited in a manager career');
 assert.match(html,/const canManageLineup=managerCareerAllows\('manage-lineup',name\)[\s\S]*?const canManageTactics=managerCareerAllows\('manage-tactics',name\)/,
  'club controls are scoped to the appointed club capabilities');
 assert.match(html,/\$\{canManageTactics \?/,
  'opponent tactic configuration is read-only');
 assert.match(html,/const managerTactic=getTactic\(active\.clubName\)[\s\S]*?Chiến thuật đội bóng[\s\S]*?setTactic\([^)]*active\.clubName[^)]*\)[\s\S]*?tacticDesc\(managerTactic\)/,
  'the manager dashboard exposes the appointed club tactic directly and refreshes its description after changes');
 assert.match(html,/function posChips\(p\)[\s\S]*?if\(managerCareerReadOnly\(\)\)return/,
  'player profile positions cannot be edited from a manager player view');
 assert.match(html,/const roleHtml = traitName === 'Vua tốc độ'[\s\S]*?managerCareerReadOnly\(\)[\s\S]*?Vai trò trait được quản trị ở cấp dữ liệu cầu thủ/,
  'player trait-role settings are visibly read-only to the appointed manager');
 assert.match(html,/Không thể lưu chiến thuật CLB'[\s\S]*?el\.value = getTactic\(name\)[\s\S]*?el\.nextElementSibling\.innerHTML = tacticDesc\(el\.value\)/,
  'a failed tactic save restores the visible selector to the committed club tactic');
 assert.ok(html.includes('<script src="ai/ai-manager-career-fixtures.js"></script>'),
  'the dedicated deterministic fixture module is loaded by the app');
 assert.match(html,/async function startManagerCareer\([^)]*\)[\s\S]*?managerCareerBuildCompetitionTeams\(name\)[\s\S]*?fixturesApi\.build\(careerSeason\.seasonId,careerLeagueName,schedule\.teams\)[\s\S]*?calendar\.teamCount!==20[\s\S]*?calendar\.roundCount!==38[\s\S]*?decision\.career\.active\.careerLeagueName=careerLeagueName[\s\S]*?persistManagerCareerBundle\(backupBundle\)/,
  'appointment creates and persists the complete calendar atomically with the career profile');
 assert.match(html,/function managerCareerCalendarHtml\(active\)[\s\S]*?calendar\.seasonId!==SEASON\?\.seasonId\|\|calendar\.leagueName!==league[\s\S]*?api\.validate\(calendar\)[\s\S]*?api\.nextFixture\(calendar,active\.clubName\)/,
  'the dashboard validates the correct season, league, full calendar and next fixture');
 assert.match(html,/async function initializeManagerCareerCalendar\(\)[\s\S]*?rows\.some\(row=>Number\(row\.played\|\|0\)>0\)[\s\S]*?persistMutationOrRollback/,
  'legacy career calendars can only be added without replacing existing league results');
 assert.match(html,/realTeams\.length\+' CLB thật · '\+roundTotal\+' vòng · '\+checked\.fixtureCount\+' trận toàn giải/);
 assert.match(html,/lượt nghỉ của giải lẻ/);
 assert.doesNotMatch(html,/20 suất thi đấu|suất mô phỏng nội bộ/);
 const sw=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
 assert.ok(sw.includes("'ai/ai-manager-career-fixtures.js'"),
  'the dedicated calendar module is part of the PWA offline shell');
 assert.match(html,/function getClubMatchLineup\([^)]*\)[\s\S]*?careerState\.active\.lineup[\s\S]*?if\s*\(!plan\)[\s\S]*?localStorage\.getItem\('footmot-squads-v1'\)/,
  'the Match Engine prioritizes the save-backed manager XI over device-local squad plans');
 assert.match(html,/const saved=\(\)=>\{[\s\S]*?careerState\.active\.lineup[\s\S]*?return \{\.\.\.local,\[club\]:careerState\.active\.lineup\};/,
  'the manager squad editor reloads its XI from the career save');
 assert.match(html,/view\.onclick=async e=>[\s\S]*?active:\{\.\.\.careerState\.active,lineup:\{form,xi:xi\.slice\(\)\}\}[\s\S]*?persistMutationOrRollback[\s\S]*?Đã lưu đội hình vào hồ sơ sự nghiệp HLV/,
  'saving a manager XI persists it with rollback protection in the career save');
 assert.match(html,/async function showManagerRoundPreview\([^)]*\)[\s\S]*?renderPreMatchLineupHtml\(home,away\)[\s\S]*?data-v="cancel"[\s\S]*?data-v="start"/,
  'the manager sees both starting lineups and can cancel before the round starts');
 assert.match(html,/function managerSubstitutionPlanHtml\(active\)[\s\S]*?id="mgr-sub-minute-'\+index\+'"[\s\S]*?id="mgr-sub-out-'\+index\+'"[\s\S]*?id="mgr-sub-in-'\+index\+'"/,
  'the manager can prepare substitution orders using current starters and bench players');
 assert.match(html,/async function saveManagerSubstitutionPlan\(\)[\s\S]*?authorize\(SEASON,'manage-substitutions'/,
  'saving substitution orders requires the appointed club substitution capability');
 assert.match(html,/function simulateMatchDetail\([^)]*opts = \{\}[\s\S]*?managerPlannedSubs = \{home:\[\],away:\[\]\}[\s\S]*?plannedSubstitutions: managerPlannedSubs/,
  'the saved substitution plan is passed into the existing Match Engine rather than only displayed');
 assert.ok(html.includes("const isManagerFixture=Boolean(managerFixture&&fixture.id===managerFixture.id)"),
  'only the appointed club fixture is manager-controlled; a bye has no managed fixture');
 assert.ok(html.includes("managerSubstitutionResults:")||html.includes("plannedSubstitutionResults"),
  'the Match Engine exposes whether each planned order was applied or skipped');
 assert.ok(html.includes("calendar.roundCount,roundFixtures.length-1,substitutionPlan"),
  'the match preview uses the actual number of league rounds');
 assert.ok(html.includes("schedule.teams.length!==calendar.teamCount"),
  'the calendar is checked against the real-club schedule size');
 assert.ok(html.includes("roundFixtures.length!==calendar.matchesPerRound"),
  'the simulator validates the dynamic number of matches per round');
 assert.ok(html.includes("if(!isBye&&managerFixtures.length!==1)"),
  'a valid bye is supported while an ordinary round requires one managed fixture');
 assert.ok(html.includes("expectedPlayedCounts(calendar,roundState.round-1)"),
  'played counts are checked per club and account for bye rounds');
 assert.ok(html.includes("showManagerByePreview(club,roundState.round,calendar.roundCount,roundFixtures.length)"),
  'a manager can proceed through a round where their real club has a bye');
 assert.ok(html.includes("existingHistory.some(detail=>detail?.fixtureId===fixture.id)"),
  'fixture IDs already in match history cannot be simulated a second time');
 assert.ok(html.includes("detail.fixtureId=fixture.id;"),
  'each match result is linked to its real fixture');
 assert.ok(html.includes("rollbackSnapshot={players:cloneFootmotValue(PLAYERS),season:cloneFootmotValue(SEASON),clubs:cloneFootmotValue(CLUBS)}"),
  'the full league round has a rollback snapshot');
 assert.ok(html.includes("for(const fixture of roundFixtures)"),
  'the whole dynamic round is processed fixture by fixture');
 assert.ok(html.includes("if(managedResult){"),
  'board confidence changes only if the managed club actually plays');
 assert.ok(html.includes("SEASON.matchHistory.push(...newHistory)"),
  'real-club match history is persisted as one round transaction');
 assert.ok(html.includes("if(managedDetail)playLive(managedDetail,()=>{if(managedCupDetail)playLive(managedCupDetail"),
  'only a saved manager-controlled match is replayed; bye rounds have no replay');
});
 
test('10 real clubs use an 18-round double round-robin without generated filler clubs',async()=>{
 const harness=buildManagerRoundHarness({realCount:10});
 await harness.context.__runManagerCareerRound();
 assert.equal(harness.alerts.length,1,'the round should complete with one success notice: '+harness.alerts.join(' | '));
 assert.ok(harness.alerts[0].includes('Đã hoàn tất Vòng 1/18'));
 assert.equal(harness.season.standings['Premier League'].length,10);
 assert.equal(harness.clubs.length,10);
 assert.equal(harness.season.managerCareerSchedules['Premier League'].fill.length,0);
 assert.equal(harness.season.managerCareer.active.calendar.teamCount,10);
 assert.equal(harness.season.managerCareer.active.calendar.roundCount,18);
 assert.equal(harness.season.managerCareer.active.calendar.fixtures.length,90);
 assert.equal(harness.season.managerCareer.active.calendar.fixturesPerClub,18);
 assert.ok(harness.season.standings['Premier League'].every(row=>row.played===1));
 assert.deepEqual(harness.season.sched['Premier League'],harness.sharedSchedule,
  'Manager Career must not write its private schedule or results to the ordinary AI World schedule');
 assert.equal(harness.detailCalls,5,'a 10-club round contains five real fixtures');
 assert.equal(harness.season.matchHistory.length,5);
 assert.equal(harness.season.managerCareer.active.board.completedMatches,1);
 assert.equal(harness.season.managerCareer.active.board.teamCount,10);
 assert.equal(harness.season.managerCareer.active.board.totalMatches,18);
});

test('a seven-club league processes a bye without inventing a manager match',async()=>{
 const harness=buildManagerRoundHarness({realCount:7});
 assert.equal(harness.season.managerCareer.active.calendar.roundCount,14);
 assert.equal(harness.season.managerCareer.active.calendar.fixtureCount,42);
 assert.equal(Fixtures.roundPairs(harness.teams,0).length,3);
 await harness.context.__runManagerCareerRound();
 assert.equal(harness.alerts.length,1,'the bye round should complete: '+harness.alerts.join(' | '));
 assert.ok(harness.alerts[0].includes('nghỉ lượt ở Vòng 1'));
 assert.equal(harness.byePreviewCalls,1);
 assert.equal(harness.roundPreview,null);
 assert.equal(harness.detailCalls,3,'only the three real fixtures in the round are simulated');
 assert.equal(harness.season.standings['Premier League'].find(row=>row.club===harness.realTeams[0]).played,0,
  'the club with a bye does not gain a played match');
 assert.ok(harness.season.standings['Premier League'].filter(row=>row.club!==harness.realTeams[0]).every(row=>row.played===1));
 assert.equal(harness.season.matchHistory.length,3);
 assert.equal(harness.season.managerCareer.active.board,undefined,
  'a bye does not count as a manager-controlled match or update board confidence');
 assert.equal(harness.liveReplayCalls,0,'there is no match replay on a bye');
 assert.deepEqual(harness.season.sched['Premier League'],harness.sharedSchedule,
  'the ordinary AI World schedule remains unchanged');
 assert.equal(Fixtures.nextRound(harness.season.managerCareer.active.calendar).round,2);
});

test('Manager Career round controller applies all real fixtures and replays the saved manager match',async()=>{
 const h=buildManagerRoundHarness({realCount:10});
 await h.context.__runManagerCareerRound();
 assert.equal(h.alerts.length,1,'the round should complete with one success notice: '+h.alerts.join(' | ')+' rollback='+h.lastError);
 assert.ok(h.alerts[0].includes('Đã hoàn tất Vòng 1/18'));
 assert.equal(h.detailCalls,5,'all five fixtures are simulated exactly once through the Match Engine');
 assert.equal(h.season.managerCareer.active.clubName,'Round Club 01');
 assert.equal(h.season.managerCareer.active.board.completedMatches,1);
 assert.equal(h.season.managerCareer.active.board.totalMatches,18);
 assert.equal(h.season.managerCareer.active.board.teamCount,10);
 assert.equal(h.season.managerCareer.active.board.shortTerm.results.length,1);
 assert.equal(h.season.managerCareer.active.board.confidence,73);
 assert.equal(h.season.matchHistory.length,5);
 assert.ok(h.season.matchHistory.every(detail=>detail.fixtureId&&detail.id));
 assert.equal(h.season.matchHistory.filter(detail=>detail.managerControlled).length,1);
 assert.equal(h.season.standings['Premier League'].every(row=>row.played===1),true);
 assert.equal(h.season.managerCareer.active.calendar.fixtures.filter(f=>f.status==='played').length,5);
 assert.equal(Fixtures.validate(h.season.managerCareer.active.calendar).ok,true);
 assert.equal(Fixtures.nextRound(h.season.managerCareer.active.calendar).round,2);
 assert.equal(h.season.managerCareer.active.lastMatch.round,1);
 assert.equal(h.liveReplayCalls,1);
 assert.equal(h.liveReplay.managerControlled,true);
 assert.equal(h.roundPreview.home,'Round Club 01','the managed club is shown in its actual home/away position for the first fixture');
 assert.equal(h.roundPreview.away,'Round Club 10');
 assert.equal(h.rollbackCalls,0);
});

test('Manager Career controls its knockout fixture with saved XI and substitution orders',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(html,/const isManagedFixture = Boolean\(managerActive[\s\S]*?\[node\.teamA,node\.teamB\]\.includes\(managerActive\.clubName\)\)/,
  'only a knockout fixture containing the appointed club is treated as manager-controlled');
 assert.match(html,/if \(old\)[\s\S]*?kết quả[\s\S]*?không thể mô phỏng lại/,
  'a manager cannot silently reroll an already confirmed knockout result');
 assert.match(html,/if \(leg === 0 && !isManagedFixture\)[\s\S]*?askPrediction/,
  'a manager is not asked to predict the result of their own controlled match');
 assert.match(html,/if \(!await showPreMatchLineup\(h,a,note,managerSubstitutionPlan\)\) return/,
  'the manager must confirm the actual home/away XI and saved substitution plan before a knockout fixture starts');
 assert.match(html,/managerSubstitutionPreviewHtml\(substitutionPlan\)/,
  'the knockout pre-match preview displays the saved substitution orders');
 assert.match(html,/opts\.managerClubName = managerActive\.clubName[\s\S]*?opts\.managerSubstitutionPlan = managerSubstitutionPlan/,
  'the saved manager substitution plan is passed only into the managed knockout fixture');
 assert.match(html,/plannedSubstitutions,/,
  'the knockout Match Engine forwards manager instructions to the shared substitution engine');
 assert.match(html,/managerSubstitutionResults: managerSide[\s\S]*?plannedSubstitutionResults/,
  'the Match Engine returns applied/skipped substitution outcomes for the managed side');
 assert.match(html,/managerControlsMatch\?['"]⚽ Chỉ đạo trận['"]:['"]⚡ Mô phỏng['"]/,
  'knockout fixture controls visibly distinguish the appointed club match');
});

test('Manager Career cannot simulate any fixture without explicit matchday authorization',async()=>{
 const h=buildManagerRoundHarness({denyMatchPermission:true});
 await h.context.__runManagerCareerRound();
 assert.equal(h.detailCalls,0);
 assert.equal(h.rollbackCalls,0);
 assert.deepEqual(h.season,h.initialSeason,
  'missing matchday permission must leave the entire season unchanged');
 assert.deepEqual(h.clubs,h.initialClubs);
 assert.equal(h.liveReplayCalls,0);
 assert.ok(h.alerts.some(message=>message.includes('không có quyền chỉ đạo')));
});

test('Manager Career rolls the entire round and club H2H back when a match fails mid-round',async()=>{
 const h=buildManagerRoundHarness({failOnMatch:4});
 await h.context.__runManagerCareerRound();
 assert.equal(h.detailCalls,4);
 assert.equal(h.rollbackCalls,1);
 assert.deepEqual(h.season,h.initialSeason,
  'partial table/fixture/history mutations must not remain after a mid-round error');
 assert.deepEqual(h.clubs,h.initialClubs,
  'club H2H records must be restored together with the league save');
 assert.deepEqual(h.context.PLAYERS,h.initialPlayers,
  'player statistics changed by earlier fixtures must also roll back when a later fixture fails');
 assert.equal(h.liveReplayCalls,0,
  'a failed round must never show a replay for an uncommitted result');
});

test('Manager Career does not show the match replay or retain results when durable save fails',async()=>{
 const h=buildManagerRoundHarness({persistSuccess:false});
 await h.context.__runManagerCareerRound();
 assert.equal(h.detailCalls,5);
 assert.equal(h.rollbackCalls,1);
 assert.deepEqual(h.season,h.initialSeason,
  'a failed persistence acknowledgement must restore the entire season snapshot');
 assert.deepEqual(h.clubs,h.initialClubs,
  'club H2H must roll back if the save cannot be committed');
 assert.deepEqual(h.context.PLAYERS,h.initialPlayers,
  'player statistics must roll back if durable save fails');
 assert.equal(h.liveReplayCalls,0,
  'the manager must not be shown a result that the save did not commit');
});

test('board objectives scale with club strength and validate rival selections',()=>{
 const cases=[[90,2],[86,4],[82,6],[78,10],[74,14],[68,17]];
 for(const [strength,targetRank] of cases){
  const built=Manager.createBoardPlan('2037/38','North FC','Premier League',strength);
  assert.equal(built.ok,true);
  assert.equal(built.board.seasonObjective.targetRank,targetRank);
  assert.equal(built.board.confidence,70);
  assert.equal(Manager.validateBoardPlan(built.board).ok,true);
 }
 assert.equal(Manager.createBoardPlan('2037/38','North FC','Premier League',0).error,'invalid-board-input');
 const board=Manager.createBoardPlan('2037/38','North FC','Premier League',85).board;
 assert.equal(Manager.setPrestigeRival(board,'South FC',['North FC','South FC']).ok,true);
 assert.equal(Manager.setPrestigeRival(board,'North FC',['North FC','South FC']).error,'invalid-prestige-rival');
 assert.equal(Manager.setPrestigeRival(board,'Unknown FC',['North FC','South FC']).error,'invalid-prestige-rival');
});

test('board confidence tracks wins, five-match objectives, prestige results and final position',()=>{
 let board=Manager.createBoardPlan('2037/38','North FC','Premier League',85).board;
 board=Manager.setPrestigeRival(board,'South FC',['North FC','South FC','Roma Blue']).board;
 const first=Manager.recordBoardMatch(board,{
  home:'North FC',away:'South FC',scoreHome:2,scoreAway:1,
  round:1,rank:3,playedAt:'2037-08-01T15:00:00.000Z'
 });
 assert.equal(first.ok,true);
 assert.equal(first.delta,7,'win, target-rank progress and prestige win improve confidence');
 board=first.board;
 assert.equal(board.confidence,77);
 assert.deepEqual(board.prestige,{rivalClub:'South FC',played:1,wins:1,draws:0,losses:0,lastResult:{round:1,outcome:'W',goalsFor:2,goalsAgainst:1}});
 const results=[
  ['D',0,0,4],['L',0,1,5],['W',2,0,3],['D',1,1,4]
 ];
 results.forEach(([outcome,homeGoals,awayGoals,rank],index)=>{
  const updated=Manager.recordBoardMatch(board,{
   home:'North FC',away:'Roma Blue',scoreHome:homeGoals,scoreAway:awayGoals,
   round:index+2,rank,playedAt:'2037-08-'+String(index+2).padStart(2,'0')+'T15:00:00.000Z'
  });
  assert.equal(updated.ok,true);
  board=updated.board;
 });
 assert.equal(board.shortTerm.windowsCompleted,1);
 assert.equal(board.shortTerm.lastWindow.met,true,
  'one win in the first five matches satisfies the short-term board target');
 assert.equal(board.shortTerm.results.length,0);
 assert.equal(board.completedMatches,5);
 const duplicate=Manager.recordBoardMatch(board,{
  home:'North FC',away:'Roma Blue',scoreHome:1,scoreAway:0,
  round:5,rank:4,playedAt:'2037-08-06T15:00:00.000Z'
 });
 assert.equal(duplicate.error,'invalid-board-match',
  'the same round cannot be recorded twice');
});

test('board warns of dismissal risk only after repeated failed five-match windows',()=>{
 let board=Manager.createBoardPlan('2037/38','North FC','Premier League',70).board;
 for(let round=1;round<=10;round++){
  const updated=Manager.recordBoardMatch(board,{
   home:'North FC',away:'South FC',scoreHome:0,scoreAway:1,
   round,rank:20,
   playedAt:'2037-08-'+String(round).padStart(2,'0')+'T15:00:00.000Z'
  });
  assert.equal(updated.ok,true);
  board=updated.board;
  if(round===5)assert.equal(board.dismissalEligible,false,
   'one poor five-match window alone is not enough for dismissal risk');
 }
 assert.equal(board.shortTerm.failedWindows,2);
 assert.equal(board.dismissalEligible,true);
 assert.ok(board.confidence<=15);
});

test('the board can dismiss a manager only after three failed windows and confidence at five or lower',()=>{
 const season=fixture();
 const appointment=Manager.takeOffice(season,clubs,'North FC','2037-07-01T00:00:00.000Z');
 assert.equal(appointment.ok,true);
 season.managerCareer=appointment.career;
 let board=Manager.createBoardPlan('2037/38','North FC','Premier League',70).board;
 for(let round=1;round<=15;round++){
  const updated=Manager.recordBoardMatch(board,{
   home:'North FC',away:'South FC',scoreHome:0,scoreAway:1,
   round,rank:20,
   playedAt:'2037-08-'+String(Math.min(28,round)).padStart(2,'0')+'T15:00:00.000Z'
  });
  assert.equal(updated.ok,true);
  board=updated.board;
 }
 assert.equal(board.shortTerm.failedWindows,3);
 assert.ok(board.confidence<=5);
 const dismissed=Manager.dismiss(season,'2037-12-01T00:00:00.000Z',board);
 assert.equal(dismissed.ok,true);
 assert.equal(dismissed.career.active,null);
 assert.equal(dismissed.career.history.at(-1).departureReason,'board-dismissal');
 assert.equal(dismissed.career.history.at(-1).boardConfidence,board.confidence);
});
test('the board cannot dismiss a manager before the final dismissal threshold',()=>{
 const season=fixture();
 const appointment=Manager.takeOffice(season,clubs,'North FC','2037-07-01T00:00:00.000Z');
 assert.equal(appointment.ok,true);
 season.managerCareer=appointment.career;
 const board=Manager.createBoardPlan('2037/38','North FC','Premier League',70).board;
 const result=Manager.dismiss(season,'2037-12-01T00:00:00.000Z',board);
 assert.equal(result.ok,false);
 assert.equal(result.error,'dismissal-not-ready');
});
test('the round controller records board dismissal and explains the threshold in the UI',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(html,/Number\(boardUpdate\.board\.confidence\)<=5[\s\S]*?shortTerm\.failedWindows\)>=3/,
  'dismissal requires both very low confidence and three failed five-match windows');
 assert.match(html,/careerModule\?\.dismiss\(SEASON,managedResult\.playedAt,boardUpdate\.board\)/,
  'a board dismissal is committed in the same durable round transaction');
 assert.match(html,/Ban lãnh đạo đã chấm dứt hợp đồng HLV/,
  'the manager receives a clear dismissal notice after the saved match');
 assert.match(html,/Bị sa thải bởi ban lãnh đạo/,
  'career history distinguishes dismissal from voluntary resignation');
});
test('board final objective is assessed at the end of the 38-match season',()=>{
 let board=Manager.createBoardPlan('2037/38','North FC','Premier League',85).board;
 for(let round=1;round<=38;round++){
  const updated=Manager.recordBoardMatch(board,{
   home:'North FC',away:'South FC',scoreHome:1,scoreAway:1,
   round,rank:round===38?3:6,
   playedAt:'2037-08-'+String(Math.min(28,round)).padStart(2,'0')+'T15:00:00.000Z'
  });
  assert.equal(updated.ok,true);
  board=updated.board;
 }
 assert.equal(board.seasonObjective.status,'achieved');
 assert.equal(board.seasonObjective.finalRank,3);
 assert.equal(board.completedMatches,38);
});

test('malformed and future manager states fail closed',()=>{
 const bad=fixture();
 bad.managerCareer={version:1,active:{clubName:'North FC'},history:[]};
 assert.equal(Manager.read(bad).error,'invalid-career-state');
 const future=fixture();
 future.managerCareer={version:9,active:null,history:[]};
 assert.equal(Manager.read(future).error,'unsupported-version');
});


test('Manager Career and legacy squad manager use separate navigation and view IDs',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.equal((html.match(/data-view="manager-career"/g)||[]).length,1,
  'the HLV career tab has one unique navigation key');
 assert.equal((html.match(/id="view-manager-career"/g)||[]).length,1,
  'the HLV career dashboard has one unique view element');
 assert.match(html,/const managerCareerView = \$\('#view-manager-career'\)/,
  'the main router targets the HLV career view');
 assert.match(html,/else if\(state\.view==='manager-career'\)\{\s*renderManagerCareer\(\);/,
  'the HLV career view has its own render dispatch');
 assert.match(html,/view\.id='view-mgr'/,
  'the pre-existing squad builder keeps its legacy view ID');
 assert.match(html,/tab\.dataset\.view='mgr'/,
  'the pre-existing squad builder keeps its legacy navigation key');
 assert.match(html,/window\.switchView=function\(v\).*view\.style\.display=v==='mgr'/s,
  'the existing squad builder wrapper remains intact');
 assert.ok(html.includes("tab.textContent='Xếp đội hình'"),
  'the old squad builder has a distinct label');
 assert.ok(html.includes("const managedClub=careerState.active?.clubName||null"),
  'an active career restricts the squad builder to the appointed club');
 assert.ok(html.includes("const clubs=(managedClub?CLUBS.filter(c=>c.name===managedClub):CLUBS)"),
  'the legacy squad builder only lists the appointed club when a career is active');
 assert.ok(html.includes("${managedClub?'disabled':''}"),
  'the appointed club selector is disabled while a manager career is active');
 assert.ok(html.includes("Xếp đội hình & chiến thuật"),
  'the HLV dashboard links to its own club lineup editor');

 assert.ok(html.includes("function mkManagerCareerBlocksWorldMarket(action)"),
  'transfer mutation handlers use a guard present in the isolated market engine');
 assert.ok(html.includes("if(mkManagerCareerBlocksWorldMarket('tạo đề xuất hoặc thay đổi'))return;"),
  'proposal generation respects the Manager Career transfer boundary');
 assert.ok(html.includes("function managerCareerBlocksWorldMarket(action)"),
  'the common transfer market has a career-aware permission gate');
 assert.ok(html.includes("if(tab==='window'&&managerCareerBlocksWorldMarket('mở'))return;"),
  'the common transfer overlay cannot be opened during a Manager Career');
 assert.ok(html.includes("if(mkManagerCareerBlocksWorldMarket('thực hiện giao dịch'))return;"),
  'manual global transfers cannot move players while a Manager Career is active');
 assert.ok(html.includes("Thị trường chuyển nhượng riêng của HLV sẽ được mở ở giai đoạn tiếp theo."),
  'the squad builder explains that manager-specific transfers are a later stage');

 assert.match(html,/function managerCareerRealLeagueSchedule\(league,rows,targetSeason=SEASON\)/,
  'Manager Career creates a private Match Engine calendar for the target career world');
 assert.match(html,/const MANAGER_CAREER_MAX_TEAMS=64/);
 assert.match(html,/sourceFill\.length===0/);
 assert.match(html,/schedule=\{season:targetSeason\.seasonId,teams:realTeams\.slice\(\),fill:\[\],[\s\S]*?realTeams:realTeams\.slice\(\)\}/);
 assert.doesNotMatch(html,/targetSeason\.sched\[name\]=schedule/);
 assert.match(html,/function managerCareerOfferCandidates\(reason,active=null,historyRecord=null\)/,
  'career invitations are generated from club strength and the manager history');
 assert.match(html,/function managerCareerOffersPanelHtml\(offers,active\)/,
  'the manager dashboard shows invitations instead of an unrestricted club picker');
 assert.match(html,/async function acceptManagerCareerOffer\(offerId\)[\s\S]*?api\.switchClub\(SEASON,CLUBS,offer\.id/,
  'changing clubs requires accepting a specific invitation');
 assert.match(html,/async function declineManagerCareerOffer\(offerId\)/,
  'the manager can decline an invitation');
 assert.match(html,/issueOffers\([^;]*'dismissal'\)/,
  'dismissal can trigger invitations from lower-strength clubs');
 assert.match(html,/issueOffers\([^;]*'poaching'\)/,
  'a strong career can attract approaches from stronger clubs');
 assert.match(html,/roundFixtures\.length!==calendar\.matchesPerRound/,
  'Manager Career follows the actual number of real-club fixtures per round');
 assert.match(html,/expectedPlayedCounts\(calendar,roundState\.round-1\)/,
  'played match counts are validated per real club, including bye rounds');
 const managerRoundSource=html.slice(
  html.indexOf('async function managerCareerPlayRound(){'),
  html.indexOf('async function initializeManagerCareerCalendar(){')
 );
 assert.match(managerRoundSource,/if\(!isBye&&managerFixtures\.length!==1\)/);
 assert.match(managerRoundSource,/showManagerByePreview\(club,roundState\.round,calendar\.roundCount,roundFixtures\.length\)/);
 assert.match(managerRoundSource,/schedule\.fill\.length!==0/);
 assert.doesNotMatch(managerRoundSource,/MANAGER_CAREER_ENGINE_(SLOTS|MATCHES)|simulateScore\(/);
 assert.match(html,/calendar\.roundCount/,
  'manager career labels use the calendar dynamic round count');
 assert.match(html,/f\.status==='historical'\?'Trước khi nhận chức'/,
  'pre-appointment rounds are distinguished from manager-controlled results');
 assert.match(html,/const managedMatches=Number\(item\.matchesManaged\)[\s\S]*?trận được chỉ đạo/,
  'career history shows how many matches the manager actually directed');
 const managerApiSource=fs.readFileSync(path.join(__dirname,'..','ai','ai-manager-career.js'),'utf8');
  assert.match(managerApiSource,/if\(current\.history\.length\)return \{ok:false,error:'offer-required'\}/,
  'a manager with a previous appointment cannot freely choose another club');
 const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .filter(match=>!/\bsrc\s*=/.test(match[1]));
 assert.ok(scripts.length>=8,'the app should have its expected inline scripts');
 scripts.forEach((match,index)=>{
  assert.doesNotThrow(()=>new Function(match[2]),'inline app script '+(index+1)+' must parse');
 });

});


test('manager cannot switch clubs without an offer and an accepted offer archives the old job',()=>{
 const seasonId='2037/38';
 const sourceTeams=Array.from({length:20},(_,index)=>'Team '+String(index+1).padStart(2,'0'));
 const targetTeams=Array.from({length:20},(_,index)=>'Target '+String(index+1).padStart(2,'0'));
 const sourceRows=sourceTeams.map(club=>({club,played:7,points:10,gf:8,ga:6}));
 const targetRows=targetTeams.map(club=>({club,played:12,points:18,gf:16,ga:12}));
 const allClubs=[
  ...sourceTeams.map(name=>({name,domesticLeague:'League One'})),
  ...targetTeams.map(name=>({name,domesticLeague:'League Two'}))
 ];
 const season={seasonId,standings:{'League One':sourceRows,'League Two':targetRows},
  managerCareerSchedules:{
   'League One':{season:seasonId,teams:sourceTeams.slice(),fill:[]},
   'League Two':{season:seasonId,teams:targetTeams.slice(),fill:[]}
  }};
 const fresh={...season,standings:{'League One':sourceRows.map(row=>({...row,played:0}))}};
 const appointment=Manager.takeOffice(fresh,allClubs,sourceTeams[0],timestamp);
 assert.equal(appointment.ok,true);
 const board=Manager.createBoardPlan(seasonId,sourceTeams[0],'League One',80,20).board;
 board.completedMatches=7;board.matchesManaged=7;
 season.managerCareer={...appointment.career,active:{...appointment.career.active,
  startRound:1,board,calendar:Fixtures.build(seasonId,'League One',sourceTeams)}};
 assert.equal(Manager.switchClub(season,allClubs,targetTeams[2],'2027-01-02T10:00:00.000Z').error,'offer-required',
  'a club name alone is not authority to change jobs');
 const tooWeak=Manager.issueOffers(season,allClubs,[{
  clubName:targetTeams[2],leagueName:'League Two',teamStrength:81
 }],'2027-01-02T00:00:00.000Z','poaching');
 assert.equal(tooWeak.ok,true);assert.equal(tooWeak.created,0,
  'poaching invitations require a club at least two strength points stronger');
 const issued=Manager.issueOffers(season,allClubs,[{
  clubName:targetTeams[2],leagueName:'League Two',teamStrength:84
 }],'2027-01-02T00:00:00.000Z','poaching');
 assert.equal(issued.ok,true);assert.equal(issued.created,1);
 const invited={...season,managerCareer:issued.career};
 const offer=issued.career.offers[0];
 const switched=Manager.switchClub(invited,allClubs,offer.id,'2027-01-02T10:00:00.000Z');
 assert.equal(switched.ok,true);
 assert.equal(switched.completedRounds,12);
 assert.equal(switched.career.active.clubName,targetTeams[2]);
 assert.equal(switched.career.active.startRound,13);
 assert.equal(switched.career.active.startMatchesPlayed,12);
 assert.equal(switched.career.history.length,1);
 assert.equal(switched.career.history[0].clubName,sourceTeams[0]);
 assert.equal(switched.career.history[0].departureReason,'club-change');
 assert.equal(switched.career.history[0].newClubName,targetTeams[2]);
 assert.equal(switched.career.history[0].matchesManaged,7);
 assert.equal(switched.career.offers.length,0,
  'accepting one job withdraws the other pending offers from the previous invitation round');
 assert.equal(invited.managerCareer.active.clubName,sourceTeams[0],
  'offer acceptance must not mutate the source save');
 assert.equal(Manager.takeOffice({...invited,managerCareer:switched.career},allClubs,sourceTeams[1],
  '2027-01-02T10:00:00.000Z').error,'already-employed');
});

test('manager job offers expire and cannot be accepted after the expiry time',()=>{
 const sourceTeams=Array.from({length:20},(_,index)=>index===0?'North FC':index===1?'South FC':'North League '+(index+1));
 const allClubs=sourceTeams.map(name=>({name,domesticLeague:'Premier League'}));
 const season={seasonId:'2037/38',
  standings:{'Premier League':sourceTeams.map(club=>({club,played:0}))},
  managerCareerSchedules:{'Premier League':{season:'2037/38',teams:sourceTeams.slice(),fill:[]}}};
 const appointment=Manager.takeOffice(season,allClubs,'North FC',timestamp);
 const board=Manager.createBoardPlan(season.seasonId,'North FC','Premier League',80,20).board;
 season.managerCareer={...appointment.career,active:{
  ...appointment.career.active,calendar:Fixtures.build(season.seasonId,'Premier League',sourceTeams),board
 }};
 const issued=Manager.issueOffers(season,allClubs,[
  {clubName:'South FC',leagueName:'Premier League',teamStrength:82}
 ],timestamp,'poaching');
 assert.equal(issued.ok,true);
 assert.equal(issued.created,1);
 const invited={...season,managerCareer:issued.career};
 const expiry=issued.career.offers[0].expiresAt;
 assert.equal(Manager.switchClub(invited,allClubs,issued.career.offers[0].id,expiry).error,'offer-expired');
});
test('dismissal invites are available only after a board dismissal and target weaker real clubs',()=>{
 const teams=Array.from({length:20},(_,index)=>index===0?'Elite FC':index===1?'Mid FC':index===2?'Small FC':index===3?'Tiny FC':'League Club '+(index+1));
 const allClubs=teams.map(name=>({name,domesticLeague:'Premier League'}));
 const season={seasonId:'2037/38',standings:{'Premier League':teams.map(club=>({club,played:0}))},
  managerCareerSchedules:{'Premier League':{season:'2037/38',teams,fill:[]}}};
 const appointed=Manager.takeOffice(season,allClubs,'Elite FC',timestamp);
 const board=Manager.createBoardPlan('2037/38','Elite FC','Premier League',90,20).board;
 const career={...appointed.career,active:{...appointed.career.active,board,
  calendar:Fixtures.build('2037/38','Premier League',teams)}};
 const before={...season,managerCareer:career};
 assert.equal(Manager.issueOffers(before,allClubs,[
  {clubName:'Small FC',leagueName:'Premier League',teamStrength:70}
 ],'2027-01-02T00:00:00.000Z','dismissal').error,'not-dismissed');
 const dismissed=Manager.dismiss(before,'2027-01-02T00:00:00.000Z',{
  ...board,confidence:0,shortTerm:{...board.shortTerm,failedWindows:3}
 });
 assert.equal(dismissed.ok,true);
 const unemployed={...before,managerCareer:dismissed.career};
 const offers=Manager.issueOffers(unemployed,allClubs,[
  {clubName:'Small FC',leagueName:'Premier League',teamStrength:70},
  {clubName:'Tiny FC',leagueName:'Premier League',teamStrength:65}
 ],'2027-01-02T00:00:00.000Z','dismissal');
 assert.equal(offers.ok,true);
 assert.equal(offers.created,2);
 assert.deepEqual(offers.career.offers.map(offer=>offer.clubName),['Small FC','Tiny FC']);
 const disallowed=Manager.issueOffers(unemployed,allClubs,[
  {clubName:'Mid FC',leagueName:'Premier League',teamStrength:88},
  {clubName:'Small FC',leagueName:'Premier League',teamStrength:95}
 ],'2027-01-02T00:00:00.000Z','dismissal');
 assert.equal(disallowed.created,0,
  'dismissal invitations must come only from materially weaker clubs');
 assert.equal(Manager.takeOffice({...unemployed,managerCareer:offers.career},allClubs,'Small FC',
  '2027-01-02T00:00:00.000Z').error,'offer-required');
});
test('odd-team progress is inferred with one real-club bye each round',()=>{
 const teams=Array.from({length:7},(_,index)=>'Odd Club '+(index+1));
 const built=Fixtures.build('2037/38','League Odd',teams);
 assert.equal(built.ok,true);
 assert.equal(built.teamCount,7);
 assert.equal(built.roundCount,14);
 assert.equal(built.matchesPerRound,3);
 assert.equal(built.fixtureCount,42);
 assert.equal(built.fixturesPerClub,12);
 assert.ok(built.fixtures.every(row=>teams.includes(row.home)&&teams.includes(row.away)));
 for(let round=1;round<=built.roundCount;round++){
  const fixtures=built.fixtures.filter(row=>row.round===round);
  assert.equal(fixtures.length,3);
  const participants=new Set(fixtures.flatMap(row=>[row.home,row.away]));
  assert.equal(participants.size,6);
 }
 for(let completed=0;completed<=built.roundCount;completed++){
  const expected=Fixtures.expectedPlayedCounts(built,completed);
  const rows=teams.map(club=>({club,played:expected.counts[club]}));
  const inferred=Fixtures.inferCompletedRounds(built,rows);
  assert.equal(inferred.ok,true);
  assert.equal(inferred.completedRounds,completed);
 }
 assert.equal(Fixtures.validate(built).ok,true);
});

test('same-league offers preserve the existing active calendar and mid-season switch history',()=>{
 const teams=Array.from({length:20},(_,index)=>'Real Club '+(index+1));
 const built=Fixtures.build('2037/38','League Odd',teams);
 const current=Fixtures.markPriorRounds(built,3);
 const progress=Fixtures.expectedPlayedCounts(built,3);
 const rows=teams.map(club=>({club,played:progress.counts[club]}));
 const allClubs=teams.map(name=>({name,domesticLeague:'League Odd'}));
 const season={seasonId:'2037/38',standings:{'League Odd':rows},
  managerCareerSchedules:{'League Odd':{season:'2037/38',teams,fill:[]}}};
 const appointment=Manager.takeOffice({...season,standings:{'League Odd':teams.map(club=>({club,played:0}))}},
  allClubs,teams[0],timestamp);
 const board=Manager.createBoardPlan('2037/38',teams[0],'League Odd',80,teams.length).board;
 board.completedMatches=progress.counts[teams[0]];board.matchesManaged=1;
 season.managerCareer={...appointment.career,active:{...appointment.career.active,
  board,calendar:current.calendar}};
 const issued=Manager.issueOffers(season,allClubs,[{
  clubName:teams[1],leagueName:'League Odd',teamStrength:84
 }],'2027-01-02T00:00:00.000Z','poaching');
 assert.equal(issued.ok,true);
 const switched=Manager.switchClub({...season,managerCareer:issued.career},allClubs,
  issued.career.offers[0].id,'2027-01-02T01:00:00.000Z');
 assert.equal(switched.ok,true);
 assert.equal(switched.completedRounds,3);
 assert.equal(switched.career.active.startRound,4);
 assert.match(switched.career.active.appointmentId,/^mca-[a-z0-9]+$/);
 assert.notEqual(switched.career.active.appointmentId,appointment.career.active.appointmentId,
  'every accepted invitation creates a distinct appointment scope');
});


test('Manager Career supports real league sizes and rejects mismatched real-club standings',()=>{
 const shortTeams=Array.from({length:7},(_,index)=>'Short Club '+(index+1));
 const shortClubs=shortTeams.map(name=>({name,domesticLeague:'Short League'}));
 const shortSeason={seasonId:'2037/38',
  standings:{'Short League':shortTeams.map(club=>({club,played:0}))},
  sched:{'Short League':{season:'2036/37',teams:['old season'],fill:[{club:'old filler',played:38,str:72}]}}};
 const short=Manager.switchEligibility(shortSeason,shortClubs,shortTeams[0],{allowUninitializedSchedule:true});
 assert.equal(short.ok,true);
 assert.equal(short.teamCount,7);
 assert.equal(short.realTeamCount,7);
 assert.equal(short.scheduleTeamCount,7);
 assert.equal(short.roundCount,14);
 assert.equal(short.fixturesPerClub,12);
 assert.equal(short.needsSchedule,true);

 const realTeams=Array.from({length:20},(_,index)=>'Real Club '+(index+1));
 const realClubs=realTeams.map(name=>({name,domesticLeague:'Real League'}));
 const mismatched=realTeams.map(club=>({club,played:0}));
 mismatched[19]={club:'Synthetic FC',played:0};
 const badSeason={seasonId:'2037/38',standings:{'Real League':mismatched}};
 const mismatch=Manager.switchEligibility(badSeason,realClubs,realTeams[0],{allowUninitializedSchedule:true});
 assert.equal(mismatch.ok,false);
 assert.equal(mismatch.error,'real-club-list-mismatch');
});

test('Manager Career offer acceptance creates a complete 20-club schedule and rolls back safely',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const helperStart=html.indexOf('const MANAGER_CAREER_MAX_TEAMS=64;');
 const helperEnd=html.indexOf('function managerCareerErrorMessage(code){',helperStart);
 const offersStart=html.indexOf('function managerCareerOfferCandidates(reason,active=null,historyRecord=null){');
 const offersEnd=html.indexOf('function renderManagerCareer(){',offersStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart);
 assert.ok(offersStart>=0&&offersEnd>offersStart);
 const alpha=Array.from({length:20},(_,index)=>'Alpha '+(index+1));
 const beta=Array.from({length:20},(_,index)=>'Beta '+(index+1));
 const clubs=[
  ...alpha.map(name=>({name,domesticLeague:'League One'})),
  ...beta.map(name=>({name,domesticLeague:'League Two'}))
 ];
 async function runCase({confirm=true,persistSuccess=true,withWorldSchedule=true}={}){
  const season={
   seasonId:'2037/38',
   standings:{
    'League One':alpha.map(club=>({club,played:0,points:0,gf:0,ga:0})),
    'League Two':beta.map(club=>({club,played:0,points:0,gf:0,ga:0}))
   },
   managerCareerSchedules:{'League One':{season:'2037/38',teams:alpha.slice(),fill:[]}},
   sched:withWorldSchedule?{'League Two':{season:'2037/38',teams:beta.slice(),fill:[]}}:{}
  };
  const appointment=Manager.takeOffice(season,clubs,alpha[0],'2000-01-01T00:00:00.000Z');
  assert.equal(appointment.ok,true);
  const board=Manager.createBoardPlan('2037/38',alpha[0],'League One',80,alpha.length).board;
  season.managerCareer={...appointment.career,active:{
   ...appointment.career.active,calendar:Fixtures.build('2037/38','League One',alpha),
   board,substitutionPlan:{version:1,orders:[]}
  }};
  const issued=Manager.issueOffers(season,clubs,[{
   clubName:beta[0],leagueName:'League Two',teamStrength:84
  }],'2027-01-02T00:00:00.000Z','poaching');
  assert.equal(issued.ok,true);
  season.managerCareer=issued.career;
  const alerts=[];
  const context={
   SEASON:season,CLUBS:clubs,window:{FOOTMOTManagerCareerFixtures:Fixtures},
   MANAGER_CAREER_MAX_TEAMS:64,
   MANAGER_CAREER_LEAGUE_NAME:'Manager Career League',
   managerCareerApi:()=>Manager,
   beginSeasonMutation:async()=>true,endSeasonMutation:()=>{},
   alert:message=>alerts.push(String(message)),
   askConfirm:async()=>confirm,
   cloneFootmotValue:value=>structuredClone(value),
   persistMutationOrRollback:async(snapshot,restore)=>{
    if(!persistSuccess){restore(snapshot);return false;}
    return true;
   },
   renderManagerCareer:()=>{},syncManagerCareerUiControls:()=>{},
   managerCareerErrorMessage:code=>'Manager Career error: '+code,
   teamStrength:name=>name===beta[0]?84:80
  };
  const source=html.slice(helperStart,helperEnd)+'\n'+
   html.slice(offersStart,offersEnd)+'\nthis.__acceptOffer=acceptManagerCareerOffer;';
  vm.runInNewContext(source,context);
  await context.__acceptOffer(issued.career.offers[0].id);
  return {season:context.SEASON,alerts};
 }
 const success=await runCase();
 assert.equal(success.season.managerCareer.active.clubName,beta[0]);
 assert.equal(success.season.managerCareer.active.calendar.teamCount,20);
 assert.equal(success.season.managerCareer.active.calendar.roundCount,38);
 assert.equal(success.season.managerCareer.active.calendar.fixtureCount,380);
 assert.equal(success.season.managerCareer.active.calendar.fixtures.length,380);
 assert.equal(success.season.managerCareer.active.calendar.fixtures.every(row=>
  beta.includes(row.home)&&beta.includes(row.away)),true);
 assert.equal(success.season.managerCareerSchedules['League Two'].teams.length,20);
 assert.equal(success.season.managerCareerSchedules['League Two'].fill.length,0,
  'the copied Manager Career schedule has no synthetic filler teams');
 assert.deepEqual(success.season.sched['League Two'].teams,beta,
  'copying a genuine real-team AI World schedule must not mutate the shared schedule');
 assert.deepEqual(success.season.sched['League Two'].fill,[],
  'the existing ordinary schedule remains real-team-only and untouched');
 assert.equal(success.season.managerCareer.active.calendar.fixtures.filter(row=>row.status==='historical').length,0);
 assert.equal(success.season.managerCareer.history.length,1);

 const failed=await runCase({persistSuccess:false});
 assert.equal(failed.season.managerCareer.active.clubName,alpha[0],
  'a failed save restores the original manager appointment');
 assert.equal(failed.season.managerCareerSchedules['League Two'],undefined,
  'a failed save removes the newly copied Manager Career schedule');
 assert.deepEqual(failed.season.sched['League Two'].teams,beta,
  'a failed save leaves the global AI World schedule untouched');

 const cancelled=await runCase({confirm:false});
 assert.equal(cancelled.season.managerCareer.active.clubName,alpha[0]);
 assert.equal(cancelled.season.managerCareerSchedules['League Two'],undefined,
  'canceling the invitation acceptance must not create or persist the destination schedule');

 const noWorldSchedule=await runCase({withWorldSchedule:false});
 assert.equal(noWorldSchedule.season.managerCareer.active.clubName,beta[0]);
 assert.deepEqual(Array.from(noWorldSchedule.season.managerCareerSchedules['League Two'].teams),beta,
  'an untouched league without a shared calendar gets a real-only Manager Career schedule');
});


test('Career World backup metadata survives appointment and resignation transitions',()=>{
 const source=fixture();
 const marker={version:1,status:'backup-created',careerId:'mc-test'};
 source.managerCareer={version:1,active:null,history:[],offers:[],world:marker};
 const appointed=Manager.takeOffice(source,clubs,'North FC',timestamp);
 assert.equal(appointed.ok,true);
 assert.deepEqual(appointed.career.world,marker);
 const next={...source,managerCareer:appointed.career};
 const resigned=Manager.resign(next,'2038-06-01T00:00:00.000Z');
 assert.equal(resigned.ok,true);
 assert.deepEqual(resigned.career.world,marker);
 assert.deepEqual(Manager.read({...source,managerCareer:resigned.career}).career.world,marker);
});


test('Career appointment can select a real catalogue club outside its current domestic standings',()=>{
 const season=fixture();
 const expanded=[...clubs,{name:'RB Leipzig',domesticLeague:'Bundesliga'}];
 const before=structuredClone(season);
 const legacy=Manager.takeOffice(season,expanded,'RB Leipzig',timestamp);
 assert.equal(legacy.ok,false,'the original domestic-league appointment rule remains available to legacy callers');
 assert.equal(legacy.error,'club-not-in-league');
 const career=Manager.takeCareerOffice(season,expanded,'RB Leipzig',timestamp);
 assert.equal(career.ok,true);
 assert.equal(career.career.active.clubName,'RB Leipzig');
 assert.equal(career.career.active.leagueName,'Bundesliga');
 assert.equal(career.career.active.appointedSeasonId,'2037/38');
 assert.deepEqual(season,before,'career eligibility does not change domestic standings');
});

test('Career League eligibility and job offers stay inside the same 20 real-club competition',()=>{
 const teams=Array.from({length:20},(_,index)=>'Career Club '+String(index+1).padStart(2,'0'));
 const allClubs=teams.map((name,index)=>({name,domesticLeague:index%2?'Bundesliga':'Serie A'}));
 const seasonId='2037/38',competition='Manager Career League';
 const rows=teams.map((club,index)=>({club,rank:index+1,played:0,win:0,draw:0,loss:0,gf:0,ga:0,points:0}));
 const calendar=Fixtures.build(seasonId,competition,teams);
 assert.equal(calendar.ok,true);
 calendar.realTeams=teams.slice();
 const managerSchedule={season:seasonId,teams:teams.slice(),realTeams:teams.slice(),fill:[],swing:{}};
 const season={
  seasonId,standings:{[competition]:rows},phaseByLeague:{[competition]:1},
  managerCareerCompetition:{version:1,leagueName:competition,teams:teams.slice()},
  managerCareerSchedules:{[competition]:managerSchedule},history:[],matchHistory:[],
  playerSeasonStats:{},cupStats:{},brackets:{}
 };
 const board=Manager.createBoardPlan(seasonId,teams[0],allClubs[0].domesticLeague,80,20,38).board;
 const appointment=Manager.takeCareerOffice({...season,managerCareerCompetition:undefined},allClubs,teams[0],timestamp);
 assert.equal(appointment.ok,true);
 appointment.career.active.careerLeagueName=competition;
 appointment.career.active.careerTeams=teams.slice();
 appointment.career.active.calendar=calendar;
 appointment.career.active.board=board;
 season.managerCareer=appointment.career;
 const eligible=Manager.careerCompetitionEligibility(season,allClubs,teams[1]);
 assert.equal(eligible.ok,true);
 assert.equal(eligible.teamCount,20);
 assert.equal(eligible.roundCount,38);
 assert.equal(eligible.fixturesPerClub,38);
 const issued=Manager.issueOffers(season,allClubs,[{
  clubName:teams[1],leagueName:allClubs[1].domesticLeague,teamStrength:83
 }],timestamp,'poaching');
 assert.equal(issued.ok,true);
 assert.equal(issued.created,1);
 const switched=Manager.switchClub({...season,managerCareer:issued.career},allClubs,
  issued.career.offers[0].id,'2027-01-03T10:00:00.000Z');
 assert.equal(switched.ok,true);
 assert.equal(switched.career.active.clubName,teams[1]);
 assert.equal(switched.career.active.careerLeagueName,competition);
 assert.deepEqual(switched.career.active.careerTeams,teams);
 assert.equal(switched.career.active.startMatchesPlayed,0);
 assert.equal(switched.career.history[0].clubName,teams[0]);
});
