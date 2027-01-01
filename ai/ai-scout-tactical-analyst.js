/* FOOTMOT Scout & Tactical Analyst
 * Deterministic, evidence-led filters over stored roster, season stats and match records.
 * No player potential is invented; no tactical outcome is predicted.
 */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const n=v=>{if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return null;const x=Number(v);return Number.isFinite(x)?x:null;};
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const r=(v,d=2)=>v===null?null:Number(v.toFixed(d));
 const text=value=>typeof value==='string'?value.trim():'';
 const POS=['GK','CB','LB','RB','LWB','RWB','CDM','CM','CAM','LM','RM','LW','RW','ST','CF','SS'];
 function create(snapshot){
  snapshot=snapshot&&typeof snapshot==='object'?snapshot:{};
  const players=arr(snapshot.players).filter(p=>p&&typeof p==='object'&&!Array.isArray(p));
  const clubs=arr(snapshot.clubs).filter(c=>c&&typeof c==='object'&&!Array.isArray(c));
  const season=snapshot.season&&typeof snapshot.season==='object'&&!Array.isArray(snapshot.season)?snapshot.season:{};
  const currentStats=season.playerSeasonStats&&typeof season.playerSeasonStats==='object'&&!Array.isArray(season.playerSeasonStats)?season.playerSeasonStats:{};
  const currentMatches=arr(season.matchHistory).filter(m=>m&&typeof m==='object'&&!Array.isArray(m));
  const hasEvidence=(stats,matches)=>matches.length>0||Object.values(stats).some(row=>
   row&&typeof row==='object'&&!Array.isArray(row)&&(
    (Array.isArray(row.ratings)&&row.ratings.length>0)||
    (n(row.matches)??0)>0||(n(row.goals)??0)>0||(n(row.assists)??0)>0
   )
  );
  // The transfer window opens immediately after season rollover, when live
  // season stats have deliberately been reset. In that case use the latest
  // completed archive as the evidence base; never blend it with older seasons.
  let stats=currentStats,matches=currentMatches;
  if(!hasEvidence(currentStats,currentMatches)&&Array.isArray(season.history)){
   const latest=season.history.slice().reverse().find(archive=>{
    if(!archive||typeof archive!=='object'||Array.isArray(archive))return false;
    const archivedStats=archive.playerSeasonStats&&typeof archive.playerSeasonStats==='object'&&!Array.isArray(archive.playerSeasonStats)?archive.playerSeasonStats:{};
    const archivedMatches=arr(archive.matchHistory).filter(match=>match&&typeof match==='object'&&!Array.isArray(match));
    return hasEvidence(archivedStats,archivedMatches);
   });
   if(latest){
    stats=latest.playerSeasonStats&&typeof latest.playerSeasonStats==='object'&&!Array.isArray(latest.playerSeasonStats)?latest.playerSeasonStats:{};
    matches=arr(latest.matchHistory).filter(match=>match&&typeof match==='object'&&!Array.isArray(match));
   }
  }
  const idKey=id=>{
   if(typeof id==='string'&&id.trim())return id.trim();
   if(typeof id==='number'&&Number.isSafeInteger(id))return String(id);
   return null;
  };
  const playerById=new Map(),ambiguousPlayerIds=new Set();
  for(const player of players){
   const key=idKey(player.id);if(key===null||ambiguousPlayerIds.has(key))continue;
   if(playerById.has(key)){playerById.delete(key);ambiguousPlayerIds.add(key);continue;}
   playerById.set(key,player);
  }
  const statFor=key=>Object.prototype.hasOwnProperty.call(stats,key)&&stats[key]&&typeof stats[key]==='object'&&!Array.isArray(stats[key])?stats[key]:{};
  const rating=p=>{
   const key=idKey(p.id),st=key===null?{}:statFor(key);
   const a=arr(st.ratings).map(n).filter(v=>v!==null&&v>=0&&v<=10);
   return {average:avg(a),count:a.length};
  };
  function scout(options={}){
   const maxAge=n(options.maxAge)??23,minAge=n(options.minAge)??0;
   const minRating=n(options.minRating)??7,minMatches=n(options.minMatches)??5;
   const position=String(options.position||'').trim().toUpperCase();
   return Array.from(playerById.entries()).map(([key,p])=>{
    const q=rating(p),st=statFor(key);
    return {id:p.id,name:p.name,club:p.club,position:p.position,age:n(p.age),ovr:n(p.ovr),
     averageRating:r(q.average),ratingSampleSize:q.count,matches:n(st.matches),goals:n(st.goals),assists:n(st.assists)};
   })
    .filter(p=>p.age!==null&&p.age>=minAge&&p.age<=maxAge&&
     p.averageRating!==null&&p.ratingSampleSize>=minMatches&&p.averageRating>=minRating&&
     (!position||String(p.position||'').split('/').map(value=>value.trim().toUpperCase()).includes(position)))
    .sort((a,b)=>b.averageRating-a.averageRating||(b.ovr??-Infinity)-(a.ovr??-Infinity))
    .map((p,i)=>({rank:i+1,...p,interpretation:'Ứng viên trẻ có rating trung bình tốt trong mẫu trận hiện có; không phải dự báo tiềm năng.'}));
  }
  const teamRatings=snapshot.teamRatings&&typeof snapshot.teamRatings==='object'&&!Array.isArray(snapshot.teamRatings)?snapshot.teamRatings:{};
  const clubPower=name=>{
   const supplied=n(teamRatings[name]);
   if(supplied!==null)return supplied;
   const club=clubs.find(row=>row.name===name);
   const saved=n(club?.powerRating);
   if(saved!==null)return saved;
   const roster=players.filter(player=>player.club===name);
   const keeper=roster.filter(player=>String(player.position||'').split('/').map(x=>x.trim().toUpperCase()).includes('GK')).sort((a,b)=>(n(b.ovr)??0)-(n(a.ovr)??0))[0];
   const outfield=roster.filter(player=>player!==keeper).sort((a,b)=>(n(b.ovr)??0)-(n(a.ovr)??0)).slice(0,keeper?10:11);
   const xi=[...(keeper?[keeper]:[]),...outfield];
   return xi.length?xi.reduce((sum,player)=>sum+(n(player.ovr)??60),0)/xi.length:null;
  };
  const playerGroup=player=>{
   const p=String(player?.position||'').split('/')[0].trim().toUpperCase();
   if(p==='GK')return 'GK';
   if(['CB','LCB','RCB','LB','RB','LWB','RWB'].includes(p))return 'DEF';
   if(['CDM','CM','CAM','LM','RM'].includes(p))return 'MID';
   return 'FWD';
  };
  function recruitmentTargets(options={}){
   const maxAge=n(options.maxAge)??24,minAge=n(options.minAge)??16;
   const minRating=n(options.minRating)??7,minMatches=n(options.minMatches)??5;
   const minBigClubOvr=n(options.minBigClubOvr)??80;
   const eliteClubOvr=n(options.eliteClubOvr)??84;
   const maxPerPlayer=Math.max(1,Math.min(5,Math.floor(n(options.maxPerPlayer)??3)));
   const rosterByClub=new Map();
   for(const player of players){
    if(!player||typeof player!=='object'||!text(player.club))continue;
    if(!rosterByClub.has(player.club))rosterByClub.set(player.club,[]);
    rosterByClub.get(player.club).push(player);
   }
   const targets=[];
   for(const [key,player] of playerById){
    const age=n(player.age),ovr=n(player.ovr),sourceClub=text(player.club);
    if(age===null||age<minAge||age>maxAge||ovr===null||!sourceClub)continue;
    const sourceOvr=clubPower(sourceClub);
    if(sourceOvr===null||sourceOvr>=minBigClubOvr)continue;
    const stat=statFor(key),ratings=arr(stat.ratings).map(n).filter(value=>value!==null&&value>=0&&value<=10);
    if(ratings.length<minMatches)continue;
    const average=avg(ratings);
    if(average===null||average<minRating)continue;
    const appearances=n(stat.matches)??ratings.length;
    const contributions=(n(stat.goals)??0)+(n(stat.assists)??0);
    const performance=Math.min(12,Math.max(0,(average-6.7)*12));
    const ageBonus=Math.max(0,(25-age)*0.8);
    const contributionBonus=Math.min(6,contributions/Math.max(1,appearances)*12);
    const group=playerGroup(player);
    const suitors=clubs.filter(club=>club&&text(club.name)&&club.name!==sourceClub).map(club=>{
     const clubOvr=clubPower(club.name);
     if(clubOvr===null||clubOvr<=minBigClubOvr||clubOvr<sourceOvr+3)return null;
     const roster=rosterByClub.get(club.name)||[];
     const depth=roster.filter(row=>playerGroup(row)===group).length;
     const depthBonus=depth<=1?9:depth===2?6:depth===3?2:-3;
     const sizeAdvantage=clubOvr>eliteClubOvr?18+(clubOvr-eliteClubOvr)*1.3:8+(clubOvr-minBigClubOvr)*1.2;
     const gapBonus=Math.min(10,Math.max(0,clubOvr-sourceOvr)*1.15);
     const priority=Math.max(0,Math.min(99,Math.round(42+performance+ageBonus+contributionBonus+depthBonus+sizeAdvantage+gapBonus)));
     return {
      playerId:player.id,playerName:player.name,age,ovr,position:player.position,
      currentClub:sourceClub,sourceClubOverall:Number(sourceOvr.toFixed(1)),
      targetClub:club.name,targetClubOverall:Number(clubOvr.toFixed(1)),
      ratingAverage:r(average),ratingSampleSize:ratings.length,
      appearances,goals:n(stat.goals)??0,assists:n(stat.assists)??0,
      positionGroup:group,targetPositionDepth:depth,
      clubTier:clubOvr>eliteClubOvr?'ELITE_85_PLUS':'BIG_80_PLUS',
      advantage:clubOvr>eliteClubOvr?'Lợi thế tuyển mộ rất mạnh':'Lợi thế tuyển mộ của CLB lớn',
      recruitmentPriority:priority,
      explanation:clubOvr>eliteClubOvr
       ?'CLB có OVR trên 84, phong độ ứng viên tốt và có lợi thế rõ rệt về sức hút tuyển mộ.'
       :'CLB có OVR trên 80, có lợi thế tiếp cận ứng viên trẻ đang nổi bật ở đội yếu hơn.'
     };
    }).filter(Boolean).sort((a,b)=>b.recruitmentPriority-a.recruitmentPriority||b.targetClubOverall-a.targetClubOverall).slice(0,maxPerPlayer);
    targets.push(...suitors);
   }
   return targets.sort((a,b)=>b.recruitmentPriority-a.recruitmentPriority||
    b.ratingAverage-a.ratingAverage||a.age-b.age||a.playerName.localeCompare(b.playerName)).slice(0,Number(options.limit)||20);
  }
  function clubTactics(name){
   const club=clubs.find(c=>c.name===name);if(!club)return null;
   const seenMatchIds=new Set();
   const rows=matches.filter(m=>m.home===name||m.away===name).filter(m=>{
    const rawId=m.id??m.matchId;
    const id=typeof rawId==='string'?rawId.trim():rawId;
    if(id===null||id===undefined||id==='')return true;
    const key=String(id);if(seenMatchIds.has(key))return false;seenMatchIds.add(key);return true;
   }).map(m=>{
    const home=m.home===name,side=home?'home':'away';
    const rawFor=n(home?m.scoreHome:m.scoreAway),rawAgainst=n(home?m.scoreAway:m.scoreHome);
    const gf=rawFor!==null&&Number.isSafeInteger(rawFor)&&rawFor>=0?rawFor:null;
    const ga=rawAgainst!==null&&Number.isSafeInteger(rawAgainst)&&rawAgainst>=0?rawAgainst:null;
    const rawTactic=m.tactics?.[side],tactic=typeof rawTactic==='string'&&rawTactic.trim()?rawTactic.trim():null;
    return {id:m.id??m.matchId,competition:m.competition,round:m.round,tactic,gf,ga,result:gf===null||ga===null?'unknown':gf>ga?'W':gf<ga?'L':'D'};
   }).filter(x=>x.tactic);
   const grouped=Object.create(null);for(const x of rows){const g=grouped[x.tactic]||(grouped[x.tactic]={tactic:x.tactic,matches:0,resultMatches:0,scoredMatches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0});g.matches++;if(x.result!=='unknown'){g.resultMatches++;if(x.result==='W')g.wins++;if(x.result==='D')g.draws++;if(x.result==='L')g.losses++;}if(x.gf!==null&&x.ga!==null){g.scoredMatches++;g.goalsFor+=x.gf;g.goalsAgainst+=x.ga;}}
   const tactics=Object.values(grouped).map(g=>({...g,goalDifference:g.scoredMatches?g.goalsFor-g.goalsAgainst:null,goalsFor:g.scoredMatches?g.goalsFor:null,goalsAgainst:g.scoredMatches?g.goalsAgainst:null,points:g.wins*3+g.draws,pointsPerMatch:g.resultMatches?r((g.wins*3+g.draws)/g.resultMatches):null})).sort((a,b)=>b.matches-a.matches);
   const positions=Object.create(null);for(const p of players.filter(x=>x.club===name&&idKey(x.id)!==null&&!ambiguousPlayerIds.has(idKey(x.id)))){for(const pos of String(p.position||'').split('/').map(value=>value.trim().toUpperCase()))if(POS.includes(pos))positions[pos]=(positions[pos]||0)+1;}
   const firstChoice=POS.map(pos=>({position:pos,count:positions[pos]||0})).filter(x=>x.count).sort((a,b)=>b.count-a.count);
   return {club:name,currentTactic:club.tactic||null,matchSample:rows.length,tactics,positionTags:firstChoice,warning:'Vị trí là các nhãn đa năng trong hồ sơ cầu thủ, không phải đội hình xuất phát. Thống kê chiến thuật chỉ mô tả các trận đã lưu; không chứng minh quan hệ nhân quả.'};
  }
  function compareTactics(name){const x=clubTactics(name);return x?x.tactics:[];}
  return Object.freeze({scout,recruitmentTargets,clubTactics,compareTactics,counts:{players:players.length,clubs:clubs.length,matches:matches.length,ambiguousPlayerIds:ambiguousPlayerIds.size}});
 }
 const api=Object.freeze({create});if(typeof module!=='undefined'&&module.exports)module.exports=api;root.FOOTMOTScoutTactics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
