/* FOOTMOT AI World Intelligence
 * Deterministic, read-only season intelligence built only from saved FOOTMOT data.
 * No LLM, prediction, external network call, or core-data mutation.
 */
(function(root){
 'use strict';
 const arr=value=>Array.isArray(value)?value:[];
 const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
 const text=value=>typeof value==='string'?value.trim():'';
 const number=value=>{
  if(value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const result=Number(value);
  return Number.isFinite(result)?result:null;
 };
 const round=(value,places=2)=>value===null?null:Number(value.toFixed(places));
 const mean=values=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;
 function stableHash(value){
  const input=String(value);
  let hash=2166136261;
  for(let i=0;i<input.length;i++){hash^=input.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return (hash>>>0).toString(16).padStart(8,'0');
 }
 function score(value){
  const parsed=number(value);
  return parsed!==null&&Number.isInteger(parsed)&&parsed>=0?parsed:null;
 }
 function pointsFor(row){
  const stored=number(row&&row.points);
  if(stored!==null)return stored;
  const wins=number(row&&row.win),draws=number(row&&row.draw);
  return wins===null||draws===null?null:wins*3+draws;
 }
 function analyze(snapshot){
  const data=record(snapshot)?snapshot:{};
  const season=record(data.season)?data.season:{};
  const players=arr(data.players).filter(record);
  const clubs=arr(data.clubs).filter(record);
  const history=arr(season.matchHistory).map((match,index)=>({match,index})).filter(row=>{
   const m=row.match;
   return record(m)&&!!text(m.id)&&!!text(m.competition)&&!!text(m.home)&&!!text(m.away)&&
    m.home!==m.away&&score(m.scoreHome)!==null&&score(m.scoreAway)!==null;
  });
  const standings=record(season.standings)?season.standings:{};
  const playerStats=record(season.playerSeasonStats)?season.playerSeasonStats:{};
  const insights=[];
  const coveredCompetitions=new Set(history.map(row=>text(row.match.competition)));

  // League pulse: calculate points from W/D when no explicit points column exists.
  for(const [league,rawRows] of Object.entries(standings)){
   if(!Array.isArray(rawRows))continue;
   const rows=rawRows.filter(row=>record(row)&&text(row.club)).map(row=>({
    club:text(row.club),rank:number(row.rank),points:pointsFor(row),
    played:number(row.played),wins:number(row.win),draws:number(row.draw),losses:number(row.loss),
    goalsFor:number(row.gf),goalsAgainst:number(row.ga),
    goalDifference:number(row.gf)!==null&&number(row.ga)!==null?number(row.gf)-number(row.ga):null,
    form:arr(row.form).filter(x=>['W','D','L'].includes(x))
   }));
   if(!rows.length)continue;
   rows.sort((a,b)=>{
    if(a.rank!==null&&b.rank!==null&&a.rank!==b.rank)return a.rank-b.rank;
    if(a.points!==null&&b.points!==null&&a.points!==b.points)return b.points-a.points;
    if(a.goalDifference!==null&&b.goalDifference!==null&&a.goalDifference!==b.goalDifference)return b.goalDifference-a.goalDifference;
    return a.club.localeCompare(b.club);
   });
   const leader=rows[0],runnerUp=rows[1]||null;
   const gap=leader.points!==null&&runnerUp&&runnerUp.points!==null?leader.points-runnerUp.points:null;
   const trackedMatches=history.filter(row=>row.match.competition===league).length;
   const gapText=gap===null?'':gap===0?'đang bằng điểm với đội xếp thứ hai':'đang hơn đội xếp thứ hai '+gap+' điểm';
   const summary=leader.club+' đang đứng đầu '+league+
    (leader.points!==null?' với '+leader.points+' điểm':'')+
    (gapText?'; '+gapText:'')+'.'+
    (leader.form.length?' Phong độ trên bảng: '+leader.form.join(' · ')+'.':'');
   insights.push({
    id:'world:league-pulse:'+stableHash(league),type:'league_pulse',priority:gap!==null&&gap<=3?'high':'normal',
    title:gap!==null&&gap<=3?'Cuộc đua đầu bảng '+league+' đang sít sao':leader.club+' đang dẫn đầu '+league,
    summary,competition:league,club:leader.club,
    evidence:{league,leader,runnerUp,pointsGap:gap,trackedMatchRecords:trackedMatches,tableRows:rows.length,source:'season.standings'}
   });
  }

  // Club form: preserve the saved matchHistory order and compare real results only.
  const byCompetitionAndClub=new Map();
  for(const row of history){
   const m=row.match,competition=text(m.competition);
   for(const side of ['home','away']){
    const club=text(m[side]);
    const scored=score(m[side==='home'?'scoreHome':'scoreAway']);
    const conceded=score(m[side==='home'?'scoreAway':'scoreHome']);
    const result=scored>conceded?'W':scored<conceded?'L':'D';
    const key=competition+'\u0000'+club;
    if(!byCompetitionAndClub.has(key))byCompetitionAndClub.set(key,{competition,club,matches:[]});
    byCompetitionAndClub.get(key).matches.push({
     id:text(m.id),index:row.index,result,points:result==='W'?3:result==='D'?1:0,
     goalsFor:scored,goalsAgainst:conceded,cleanSheet:conceded===0
    });
   }
  }
  let clubSamples=0;
  for(const group of byCompetitionAndClub.values()){
   const matches=group.matches.sort((a,b)=>a.index-b.index);
   if(matches.length<3)continue;
   clubSamples++;
   const lastFive=matches.slice(-5);
   const recentForm=lastFive.map(match=>match.result);
   const recentPoints=lastFive.reduce((sum,match)=>sum+match.points,0);
   const previousFive=matches.slice(-10,-5);
   const previousPoints=previousFive.length===5?previousFive.reduce((sum,match)=>sum+match.points,0):null;
   const delta=previousPoints===null?null:recentPoints-previousPoints;
   const streakCount=predicate=>{
    let count=0;
    for(let i=matches.length-1;i>=0&&predicate(matches[i]);i--)count++;
    return count;
   };
   const winStreak=streakCount(match=>match.result==='W');
   const unbeatenStreak=streakCount(match=>match.result!=='L');
   const cleanSheetStreak=streakCount(match=>match.cleanSheet);
   let type=null,title='',priority='normal',detail='';
   if(winStreak>=3){
    type='winning_streak';title=group.club+' thắng '+winStreak+' trận liên tiếp';
    priority=winStreak>=4?'high':'normal';
    detail=group.club+' đã thắng '+winStreak+' trận liên tiếp tại '+group.competition+'.';
   }else if(unbeatenStreak>=5){
    type='unbeaten_run';title=group.club+' bất bại '+unbeatenStreak+' trận';
    detail=group.club+' không thua trong '+unbeatenStreak+' trận gần nhất tại '+group.competition+'.';
   }else if(cleanSheetStreak>=3){
    type='clean_sheet_run';title=group.club+' giữ sạch lưới '+cleanSheetStreak+' trận liên tiếp';
    detail=group.club+' không để thủng lưới trong '+cleanSheetStreak+' trận gần nhất được lưu tại '+group.competition+'.';
   }else if(delta!==null&&delta>=5){
    type='form_rise';title='Phong độ '+group.club+' đang đi lên';
    detail=group.club+' giành '+recentPoints+' điểm trong 5 trận gần nhất, nhiều hơn '+delta+' điểm so với 5 trận trước đó tại '+group.competition+'.';
   }else if(delta!==null&&delta<=-5){
    type='form_drop';title='Phong độ '+group.club+' đang giảm';
    priority='high';
    detail=group.club+' giành '+recentPoints+' điểm trong 5 trận gần nhất, ít hơn '+Math.abs(delta)+' điểm so với 5 trận trước đó tại '+group.competition+'.';
   }
   if(!type)continue;
   const sample=lastFive.map(match=>({id:match.id,result:match.result,goalsFor:match.goalsFor,goalsAgainst:match.goalsAgainst}));
   insights.push({
    id:'world:club-form:'+stableHash(group.competition+'|'+group.club),type,priority,
    title,summary:detail+' 5 trận gần nhất: '+recentForm.join(' · ')+'.',
    competition:group.competition,club:group.club,
    evidence:{
     competition:group.competition,club:group.club,recentForm,recentPoints,
     previousFivePoints:previousPoints,pointsDelta:delta,winStreak,unbeatenStreak,
     cleanSheetStreak,recentMatches:sample,source:'season.matchHistory'
    }
   });
  }

  // Player momentum: compare two non-overlapping five-rating samples.
  const playerById=new Map();
  for(const player of players){
   if(player.id===null||player.id===undefined||!text(player.name))continue;
   const key=String(player.id);
   if(playerById.has(key))continue;
   playerById.set(key,player);
  }
  let playersCompared=0;
  for(const [id,player] of playerById){
   const stat=playerStats[id]??playerStats[player.id];
   if(!record(stat)||!Array.isArray(stat.ratings))continue;
   const ratings=stat.ratings.map(number).filter(value=>value!==null&&value>=0&&value<=10);
   if(ratings.length<10)continue;
   const previous=ratings.slice(-10,-5),recent=ratings.slice(-5);
   if(previous.length!==5||recent.length!==5)continue;
   playersCompared++;
   const previousAverage=mean(previous),recentAverage=mean(recent);
   const change=round(recentAverage-previousAverage,2);
   if(change>=0.6||change<=-0.6){
    const improving=change>0;
    insights.push({
     id:'world:player-momentum:'+stableHash(id),type:improving?'player_rising':'player_falling',
     priority:Math.abs(change)>=1.2?'high':'normal',
     title:improving?player.name+' đang có đà rating tích cực':'Rating của '+player.name+' đang giảm',
     summary:'Rating trung bình 5 trận gần nhất là '+round(recentAverage,2)+', so với '+round(previousAverage,2)+' ở 5 trận trước đó ('+(change>0?'+':'')+change+').',
     playerId:player.id,playerName:player.name,club:text(player.club),
     evidence:{
      playerId:player.id,playerName:player.name,club:text(player.club),
      previousFiveRatings:previous,recentFiveRatings:recent,
      previousAverage:round(previousAverage,2),recentAverage:round(recentAverage,2),
      ratingChange:change,sampleSize:10,source:'season.playerSeasonStats.ratings'
     }
    });
   }
  }

  const priorityOrder={high:0,normal:1};
  insights.sort((a,b)=>(priorityOrder[a.priority]??2)-(priorityOrder[b.priority]??2)||
   a.type.localeCompare(b.type)||a.id.localeCompare(b.id));
  return {
   generatedAt:new Date().toISOString(),
   mode:'deterministic-read-only',
   summary:{
    trackedMatches:history.length,
    competitionsWithHistory:coveredCompetitions.size,
    leaguesInspected:Object.keys(standings).filter(key=>Array.isArray(standings[key])).length,
    clubCompetitionSamples:clubSamples,
    playersCompared,
    insightCount:insights.length,
    playersInRoster:players.length,
    clubsInRoster:clubs.length
   },
   insights
  };
 }
 const api=Object.freeze({analyze});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldIntelligence=api;
})(typeof globalThis!=='undefined'?globalThis:this);
