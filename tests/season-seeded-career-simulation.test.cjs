'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');

let chromium=null;
try { ({chromium}=require('playwright')); } catch (_) {}

const ROOT=path.resolve(__dirname,'..');
const MIME={
 '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8',
 '.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml',
 '.ico':'image/x-icon'
};
function createStaticServer(){
 return http.createServer((req,res)=>{
  let pathname;
  try { pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname); }
  catch(_){res.writeHead(400).end('Bad request');return;}
  const relative=pathname==='/'?'index.html':pathname.replace(/^\/+/, '');
  const file=path.resolve(ROOT,relative),rel=path.relative(ROOT,file);
  if(rel.startsWith('..')||path.isAbsolute(rel)){res.writeHead(403).end('Forbidden');return;}
  fs.stat(file,(error,stat)=>{
   if(error||!stat.isFile()){res.writeHead(404).end('Not found');return;}
   res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store'});
   fs.createReadStream(file).pipe(res);
  });
 });
}
function seededRandomInit({seed}){
 let state=seed>>>0;
 if(!state)state=0x6d2b79f5;
 Math.random=()=>{
  state^=state<<13;state^=state>>>17;state^=state<<5;
  return (state>>>0)/4294967296;
 };
}

test('seeded multi-season career simulation exercises real league, cup, transfer and archive workflows',{
 timeout:900000
},async(t)=> {
 if(!chromium){t.skip('Playwright is installed in CI only');return;}
 const server=createStaticServer();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const reports=[];
  for(const seed of [0x20270101,0x5eedc0de]){
   const context=await browser.newContext({serviceWorkers:'block'});
   await context.addInitScript(seededRandomInit,{seed});
   const page=await context.newPage();
   const pageErrors=[];
   page.on('pageerror',error=>pageErrors.push(error.message));
   page.on('console',message=>{
    const value=message.text();
    if(value.startsWith('[seed-progress]'))console.log(value);
   });
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===origin?route.continue():route.abort();
   });
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   try {
    await page.waitForFunction(()=>typeof PLAYERS!=='undefined'&&PLAYERS.length>0&&
     typeof CLUBS!=='undefined'&&CLUBS.length>0&&SEASON&&
     SEASON.standings&&Object.keys(SEASON.standings).length===5,{timeout:30000});
   } catch(error) {
    throw new Error(error.message+'; renderer page errors: '+(pageErrors.join(' | ')||'none captured'));
   }

   const report=await page.evaluate(async()=>{
    // All persistence/UI effects stay inside this disposable browser context.
    window.saveData=async()=>true;
    window.beginSeasonMutation=async()=>true;
    window.endSeasonMutation=()=>true;
    window.showDialog=async()=>true;
    const capturedAlerts=[];
    window.alert=message=>capturedAlerts.push(String(message));
    window.askPrediction=async()=>null;
    // Automated season runs accept the new return-leg XI preview instead of waiting for a human click.
    window.showPreMatchLineup=async()=>true;
    window.playLive=()=>{};
    window.render=()=>{};
    window.renderSeason=()=>{};
    window.renderBracket=()=>{};
    window.initFilters=()=>{};
    window.closeModal=()=>{};
    window.uvOpen=()=>{};

    const leagueNames=['Premier League','Bundesliga','Serie A','Ligue 1','La Liga'];
    const clubRoster=CLUBS.map(club=>{
     const name=String(club?.name??club??'');
     return {club:name,registeredPlayers:PLAYERS.filter(player=>String(player.club||'')===name).length};
    });
    const clubNames=new Set(clubRoster.map(row=>row.club));
    const initial={
     players:PLAYERS.length,clubs:CLUBS.length,archiveCount:(SEASON.history||[]).length,
     seasonId:SEASON.seasonId,clubRoster,
     playersWithoutClub:PLAYERS.filter(player=>!clubNames.has(String(player.club||''))).length,
     playerIds:PLAYERS.map(player=>String(player.id)),
     ages:Object.fromEntries(PLAYERS.map(player=>[String(player.id),Number(player.age||0)])),
     ovr:Object.fromEntries(PLAYERS.map(player=>[String(player.id),Number(player.ovr||0)]))
    };
    const seasons=[];

    async function generateAndAuditMarket(){
     await mkGenerateProposals();
     const market=SEASON.market;
     const pending=(market?.proposals||[]).filter(proposal=>proposal.status==='pending');
     const evidence=pending.filter(proposal=>proposal.recruitmentTier==='BIG_80_PLUS'||proposal.recruitmentTier==='ELITE_85_PLUS');
     let accepted=null;
     if(evidence.length){
      accepted=evidence[0];
      await mkConfirmProposal(accepted.id);
      const saved=(SEASON.market?.deals||[]).find(deal=>String(deal.id)===String(accepted.playerId)&&deal.status==='completed');
      if(!saved)throw new Error('A performance-backed recruitment proposal did not complete through the confirmation workflow.');
     }
     return {
      generated:pending.length,evidenceBacked:evidence.length,
      accepted:accepted?{playerId:accepted.playerId,from:accepted.from,to:accepted.to,tier:accepted.recruitmentTier}:null,
      dealCount:(SEASON.market?.deals||[]).filter(deal=>deal.status==='completed').length
     };
    }

    async function playCup(competition){
     console.log('[seed-progress] '+SEASON.seasonId+' '+competition+' start');
     state.bracket=competition;
     const bracket=SEASON.brackets[competition];
     if(!bracket||bracket.qf?.length!==4||bracket.sf?.length!==2||!bracket.final)
      throw new Error(competition+' bracket did not have a complete 8-team knockout structure.');
     let matchCount=0;
     for(const round of ['qf','sf']){
      const nodes=bracket[round];
      for(let index=0;index<nodes.length;index++){
       const node=nodes[index];
       if(!node.teamA||!node.teamB)throw new Error(competition+' '+round+' has an unseeded tie.');
       node.view=0;
       await simulateBracketMatch(round,index);
       if(!node.legs||node.legs.length!==1)throw new Error(competition+' first leg was not saved.');
       node.view=1;
       await simulateBracketMatch(round,index);
       if(!node.winner||!node.legs||node.legs.length!==2)throw new Error(competition+' two-leg tie did not resolve.');
       matchCount+=2;
      }
     }
     if(!bracket.final.teamA||!bracket.final.teamB)throw new Error(competition+' finalists were not propagated.');
     await simulateBracketMatch('final',0);
     if(!bracket.final.winner||!bracket.final.detail)throw new Error(competition+' final did not produce a champion.');
     matchCount++;
     const nodes=[...bracket.qf,...bracket.sf,bracket.final];
     const details=nodes.flatMap(node=>Array.isArray(node.legs)?node.legs:node.detail?[node.detail]:[]);
     if(details.length!==13||matchCount!==13)throw new Error(competition+' expected 13 saved matches, received '+details.length+'.');
     for(const match of details){
      const homeGoals=(match.events||[]).filter(event=>event.type==='goal'&&event.team==='home').length;
      const awayGoals=(match.events||[]).filter(event=>event.type==='goal'&&event.team==='away').length;
      if(homeGoals!==match.scoreHome||awayGoals!==match.scoreAway)
       throw new Error(competition+' cup score does not reconcile with its goal events.');
     }
     return {
      champion:bracket.final.winner,matches:details.length,
      goals:details.reduce((sum,match)=>sum+Number(match.scoreHome||0)+Number(match.scoreAway||0),0),
      yellows:details.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='yellow').length,0),
      reds:details.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='red').length,0),
      substitutions:details.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='substitution').length,0),
      extraTime:details.filter(match=>match.aet).length,
      penalties:details.filter(match=>match.pens).length
     };
    }

    // Transition the shipped, completed season via the real close-season
    // workflow. This creates the first archived evidence set and opens the
    // following season's genuine transfer window.
    await confirmCloseSeason();
    if(!Object.values(SEASON.standings).flat().every(row=>Number(row.played||0)===0))
     throw new Error('Close-season flow did not reset all league tables.');
    // The first post-awards action opens the off-season and initializes
    // the transfer window; the wrapped advancePhase would otherwise consume
    // one click without simulating a league phase.
    mkOffseason();
    if(!mkWindowOpen())throw new Error('Transfer window did not open after season rollover.');

    for(let seasonIndex=0;seasonIndex<2;seasonIndex++){
     if(seasonIndex>0){
      if(!SEASON.offseasonDue)throw new Error('Season rollover did not mark the next transfer window as due.');
      mkOffseason();
      if(!mkWindowOpen())throw new Error('Transfer window did not reopen after the previous season archive.');
     }
     const seasonId=SEASON.seasonId;
     const market=await generateAndAuditMarket();
     const beforeAge=Object.fromEntries(PLAYERS.map(player=>[String(player.id),Number(player.age||0)]));
     const beforeOvr=Object.fromEntries(PLAYERS.map(player=>[String(player.id),Number(player.ovr||0)]));
     const beforePlayerIdentity=Object.fromEntries(PLAYERS.map(player=>[String(player.id),{
      name:String(player.name||''),club:String(player.club||''),ovr:Number(player.ovr||0)
     }]));
     const beforeValue=Object.fromEntries(PLAYERS.map(player=>[String(player.id),Number(player.valueNum||0)]));
     const matchesBefore=SEASON.matchHistory.length;

     for(const league of leagueNames){
      state.league=league;
      const phaseTargets=[7,24,38];
      for(let phase=0;phase<3;phase++){
       const alertStart=capturedAlerts.length;
       console.log('[seed-progress] '+seasonId+' '+league+' phase '+(phase+1)+' start');
       await advancePhase();
       console.log('[seed-progress] '+seasonId+' '+league+' phase '+(phase+1)+' complete');
       const rows=SEASON.standings[league]||[];
       const phaseAlerts=capturedAlerts.slice(alertStart);
       const failure=phaseAlerts.find(message=>
        /Mô phỏng giai đoạn bị hủy|Không thể bắt đầu mô phỏng|Không thể lưu mốc chuyển giai đoạn|Một thao tác chỉnh sửa khác chưa hoàn tất|Không thể xác nhận các thao tác chỉnh sửa/i.test(message));
       const incomplete=rows.filter(row=>Number(row.played||0)<phaseTargets[phase]);
       if(failure||incomplete.length){
        const progress=rows.map(row=>row.club+':'+Number(row.played||0)).join(', ');
        throw new Error(seasonId+' '+league+' phase '+(phase+1)+
         ' did not reach '+phaseTargets[phase]+' matches per club. '+
         (failure?'Application alert: '+failure+' ':'')+
         'Progress: '+progress+'; phase state: '+String(SEASON.phaseByLeague?.[league]));
       }
      }
      const rows=SEASON.standings[league]||[];
      if(!rows.length||rows.some(row=>Number(row.played||0)!==38))
       throw new Error(seasonId+' '+league+' failed to complete 38 matches per club.');
      if(Number(SEASON.phaseByLeague?.[league])!==4)
       throw new Error(seasonId+' '+league+' phase state did not reach completed.');
     }

     const leagueDetails=SEASON.matchHistory.slice(matchesBefore);
     if(!leagueDetails.length)throw new Error(seasonId+' produced no saved league match details.');
     const duplicateIds=leagueDetails.map(match=>match.id).filter((id,index,all)=>!id||all.indexOf(id)!==index);
     if(duplicateIds.length)throw new Error('Duplicate or missing league match IDs found.');
     const leagueGoals=leagueDetails.reduce((sum,match)=>{
      const home=(match.events||[]).filter(event=>event.type==='goal'&&event.team===match.home).length;
      const away=(match.events||[]).filter(event=>event.type==='goal'&&event.team===match.away).length;
      if(home!==match.scoreHome||away!==match.scoreAway)
       throw new Error('League match score/event mismatch: '+match.id);
      return sum+home+away;
     },0);
     const leagueYellows=leagueDetails.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='yellow').length,0);
     const leagueReds=leagueDetails.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='red').length,0);
     const leagueSubs=leagueDetails.reduce((sum,match)=>sum+(match.events||[]).filter(event=>event.type==='substitution').length,0);
     if(leagueReds>leagueYellows)throw new Error('Red cards exceeded yellow cards across the simulated league season.');
     const genStatIds=Object.keys(SEASON.playerSeasonStats||{}).filter(id=>String(id).startsWith('gen-'));
     if(genStatIds.length)throw new Error('Generated match-only players leaked into persistent player statistics.');
     const appliedIds=Object.keys(SEASON.appliedMatchStatIds||{}).length;
     if(appliedIds!==leagueDetails.length)
      throw new Error('League player-stat ledger count does not match saved league match history.');

     console.log('[seed-progress] '+seasonId+' league audit complete; entering cups');
     const cupC1=await playCup('Champions League');
     console.log('[seed-progress] '+seasonId+' Champions League complete');
     const cupGwc=await playCup('Global Club WC');
     console.log('[seed-progress] '+seasonId+' Global Club WC complete');
     const totalCardsY=leagueYellows+cupC1.yellows+cupGwc.yellows;
     const totalCardsR=leagueReds+cupC1.reds+cupGwc.reds;
     if(totalCardsR>totalCardsY)throw new Error('Red cards exceeded yellow cards across league and knockout competitions.');
     const totalMatches=leagueDetails.length+cupC1.matches+cupGwc.matches;
     const totalGoals=leagueGoals+cupC1.goals+cupGwc.goals;
     const totalSubs=leagueSubs+cupC1.substitutions+cupGwc.substitutions;
     const maxSquad=Math.max(...CLUBS.map(club=>PLAYERS.filter(player=>player.club===club.name).length));
     if(maxSquad>24)throw new Error('A club exceeded the 24-player squad cap.');

     const championByLeague=Object.fromEntries(leagueNames.map(league=>[
      league,(SEASON.standings[league]||[]).slice().sort((a,b)=>Number(a.rank||99)-Number(b.rank||99))[0]?.club||null
     ]));
     const topScorer=Object.entries(SEASON.playerSeasonStats||{}).map(([id,stats])=>({
      id,goals:Number(stats.goals||0),assists:Number(stats.assists||0),
      ratingCount:Array.isArray(stats.ratings)?stats.ratings.length:0
     })).sort((a,b)=>b.goals-a.goals)[0]||null;
     const injuryRows=Object.values(SEASON.playerSeasonStats||{}).filter(stats=>Number(stats.injured||0)>0).length;
     const suspensionRows=Object.values(SEASON.playerSeasonStats||{}).filter(stats=>Number(stats.suspended||0)>0).length;
     const ratePerMatch=totalGoals/Math.max(1,totalMatches);
     if(ratePerMatch<0.5||ratePerMatch>7)throw new Error('Goal distribution is outside broad sanity bounds: '+ratePerMatch);

     const archiveBefore=(SEASON.history||[]).length;
     await confirmCloseSeason();
     const archive=SEASON.history?.[SEASON.history.length-1];
     if((SEASON.history||[]).length!==archiveBefore+1)throw new Error('Season close did not append exactly one archive.');
     if(!archive||archive.seasonId!==seasonId)throw new Error('Archived season ID mismatch.');
     if(!Array.isArray(archive.matchHistory)||archive.matchHistory.length!==leagueDetails.length)
      throw new Error('Season archive did not retain the full league match history.');
     if(!archive.playerSeasonStats||Object.keys(archive.playerSeasonStats).length===0)
      throw new Error('Season archive did not preserve player season statistics.');
     if(!archive.cupStats||!archive.cupStatLedger)throw new Error('Season archive did not preserve cup statistics/ledger.');
     if(!archive.brackets?.['Champions League']?.final?.winner||
        !archive.brackets?.['Global Club WC']?.final?.winner)
      throw new Error('Season archive did not preserve both knockout champions.');

     const ageChanges=PLAYERS.filter(player=>Number(player.age||0)===beforeAge[String(player.id)]+1).length;
     const unexpectedAges=PLAYERS.filter(player=>Number(player.age||0)!==beforeAge[String(player.id)]+1).length;
     if(unexpectedAges)throw new Error('Not every saved player aged exactly one year at season close.');
     const changedValues=PLAYERS.filter(player=>Number(player.valueNum||0)!==beforeValue[String(player.id)]).length;
     const developments=Array.isArray(SEASON.hall?.develop)?SEASON.hall.develop:[];
     const developedIds=new Set();
     for(const change of developments){
      const candidates=Object.entries(beforePlayerIdentity).filter(([,profile])=>
       profile.name===String(change.n||'')&&profile.club===String(change.club||''));
      if(candidates.length!==1)
       throw new Error('Season development entry does not identify exactly one saved player: '+String(change.n)+' ('+String(change.club)+').');
      const playerId=candidates[0][0];
      if(developedIds.has(playerId))throw new Error('A player received duplicate OVR development entries: '+playerId);
      developedIds.add(playerId);
      const current=PLAYERS.find(player=>String(player.id)===playerId);
      if(!current||Number(change.from)!==beforeOvr[playerId]||
         Number(change.to)!==Number(current.ovr||0)||Number(change.from)===Number(change.to))
       throw new Error('Season OVR development record does not reconcile with the saved before/after ratings: '+playerId);
      if(Number(change.to)<55||Number(change.to)>95)
       throw new Error('Season OVR development exceeded the configured 55–95 rating bounds: '+playerId);
     }
     const changedOvrPlayers=PLAYERS.filter(player=>
      Number(player.ovr||0)!==beforeOvr[String(player.id)]);
     if(changedOvrPlayers.some(player=>!developedIds.has(String(player.id))))
      throw new Error('A player OVR changed without a matching season-development record.');
     if(developments.length!==changedOvrPlayers.length)
      throw new Error('Season-development records include unchanged or missing player OVR changes.');
     if(PLAYERS.filter(player=>Number(player.ovr||0)>=90).length>5)
      throw new Error('More than five players reached OVR 90+ after season development.');
     if(!Object.values(SEASON.standings).flat().every(row=>Number(row.played||0)===0))
      throw new Error('Season rollover left nonzero league fixtures in the next season.');
     seasons.push({
      seasonId,leagueMatches:leagueDetails.length,totalMatches,totalGoals,
      goalsPerMatch:Number(ratePerMatch.toFixed(3)),
      yellowCards:totalCardsY,redCards:totalCardsR,substitutions:totalSubs,
      injuredPlayersAtSeasonEnd:injuryRows,suspendedPlayersAtSeasonEnd:suspensionRows,
      champions:championByLeague,c1:cupC1,gwc:cupGwc,
      topScorer,market,agedPlayers:ageChanges,playersWithChangedMarketValue:changedValues,
      archiveStatsRows:Object.keys(archive.playerSeasonStats).length
     });
    }
    return {
     seed:initial.seasonId+' / seeded run',
     roster:{
      players:initial.players,clubs:initial.clubs,playersWithoutClub:initial.playersWithoutClub,
      clubRoster:initial.clubRoster,
      clubRosterDistribution:Object.fromEntries([...new Set(initial.clubRoster.map(row=>row.registeredPlayers))]
       .sort((a,b)=>a-b).map(size=>[String(size),initial.clubRoster.filter(row=>row.registeredPlayers===size).length])),
      clubsWithElevenOrFewer:initial.clubRoster.filter(row=>row.registeredPlayers<=11).length,
      clubsWithRegisteredBench:initial.clubRoster.filter(row=>row.registeredPlayers>11).length
     },
     initialArchiveCount:initial.archiveCount,
     finalArchiveCount:(SEASON.history||[]).length,
     completedSeasons:seasons.length,
     seasons,
     finalSeasonId:SEASON.seasonId,
     playersWithoutIdentity:PLAYERS.filter(player=>player.id===null||player.id===undefined).length,
     playerCountStable:PLAYERS.length===initial.players&&PLAYERS.every(player=>initial.playerIds.includes(String(player.id))),
    };
   });
   report.pageErrors=pageErrors;
   reports.push({...report,seed:seed.toString(16)});
   await context.close();
  }
  if(reports.some(report=>report.pageErrors.length))throw new Error('Browser runtime errors: '+JSON.stringify(reports.map(r=>r.pageErrors)));
  if(reports.some(report=>!report.playerCountStable))throw new Error('Roster identity/count changed during isolated multi-season simulation.');
  if(reports.some(report=>report.completedSeasons!==2))throw new Error('Not all seeded runs completed two seasons.');
  console.log('[seeded-career-simulation] '+JSON.stringify(reports));
 }finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
