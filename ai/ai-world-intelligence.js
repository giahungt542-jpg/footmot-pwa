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
 function count(value){
  const parsed=number(value);
  return parsed!==null&&Number.isSafeInteger(parsed)&&parsed>=0?parsed:null;
 }
 function positiveCount(value){
  const parsed=count(value);
  return parsed!==null&&parsed>0?parsed:null;
 }
 function pointsFor(row){
  const stored=count(row&&row.points);
  if(stored!==null)return stored;
  const wins=count(row&&row.win),draws=count(row&&row.draw);
  return wins===null||draws===null?null:wins*3+draws;
 }
 function analyze(snapshot){
  const data=record(snapshot)?snapshot:{};
  const season=record(data.season)?data.season:{};
  const players=arr(data.players).filter(record);
  const clubs=arr(data.clubs).filter(record);
  const seenMatchIds=new Set();
  const history=arr(season.matchHistory).map((match,index)=>({match,index})).filter(row=>{
   const m=row.match;
   if(!record(m)||!text(m.id)||!text(m.competition)||!text(m.home)||!text(m.away)||
      m.home===m.away||score(m.scoreHome)===null||score(m.scoreAway)===null)return false;
   const id=text(m.id);
   if(seenMatchIds.has(id))return false;
   seenMatchIds.add(id);
   return true;
  });
  const standings=record(season.standings)?season.standings:{};
  const playerStats=record(season.playerSeasonStats)?season.playerSeasonStats:{};
  const insights=[];
  const coveredCompetitions=new Set(history.map(row=>text(row.match.competition)));

  // League pulse: calculate points from W/D when no explicit points column exists.
  for(const [league,rawRows] of Object.entries(standings)){
   if(!Array.isArray(rawRows))continue;
   const seenTableClubs=new Set();
   const rows=rawRows.filter(row=>record(row)&&text(row.club)).map(row=>({
    club:text(row.club),rank:positiveCount(row.rank),points:pointsFor(row),
    played:count(row.played),wins:count(row.win),draws:count(row.draw),losses:count(row.loss),
    goalsFor:count(row.gf),goalsAgainst:count(row.ga),
    goalDifference:count(row.gf)!==null&&count(row.ga)!==null?count(row.gf)-count(row.ga):null,
    form:arr(row.form).filter(x=>['W','D','L'].includes(x))
   })).filter(row=>row.points!==null&&row.played!==null&&row.played>0).filter(row=>{
    const key=row.club.toLowerCase();
    if(seenTableClubs.has(key))return false;
    seenTableClubs.add(key);
    return true;
   });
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
   const streakStartMatchId=type==='winning_streak'?matches[matches.length-winStreak]?.id:
    type==='unbeaten_run'?matches[matches.length-unbeatenStreak]?.id:
    type==='clean_sheet_run'?matches[matches.length-cleanSheetStreak]?.id:null;
   const identity=streakStartMatchId
    ?group.competition+'|'+group.club+'|'+type+'|'+streakStartMatchId
    :group.competition+'|'+group.club+'|'+type;
   insights.push({
    id:'world:club-form:'+stableHash(identity),type,priority,
    title,summary:detail+' 5 trận gần nhất: '+recentForm.join(' · ')+'.',
    competition:group.competition,club:group.club,
    evidence:{
     competition:group.competition,club:group.club,recentForm,recentPoints,
     previousFivePoints:previousPoints,pointsDelta:delta,winStreak,unbeatenStreak,
     cleanSheetStreak,streakStartMatchId,recentMatches:sample,source:'season.matchHistory'
    }
   });
  }

  // Player momentum: compare two non-overlapping five-rating samples.
  const playerById=new Map(),ambiguousPlayerIds=new Set();
  for(const player of players){
   if(player.id===null||player.id===undefined||!text(player.name))continue;
   const key=String(player.id);
   if(ambiguousPlayerIds.has(key))continue;
   if(playerById.has(key)){
    playerById.delete(key);
    ambiguousPlayerIds.add(key);
    continue;
   }
   playerById.set(key,player);
  }
  // Knockout performance: aggregate only uniquely identified, completed saved bracket details.
  // Duplicate match IDs are excluded; generated/unknown player IDs are not assigned roster identities.
  const bracketCandidates=[];
  const bracketObjects=record(season.brackets)?season.brackets:{};
  const stageDefinitions=[['qf','Tứ kết'],['sf','Bán kết'],['final','Chung kết']];
  for(const [competition,bracket] of Object.entries(bracketObjects).sort(([a],[b])=>a.localeCompare(b))){
   if(!record(bracket))continue;
   for(const [stage,stageLabel] of stageDefinitions){
    const nodes=stage==='final'?(record(bracket.final)?[bracket.final]:[]):arr(bracket[stage]);
    nodes.forEach((node,nodeIndex)=>{
     if(!record(node))return;
     const details=Array.isArray(node.legs)&&node.legs.length
      ?node.legs.filter(record)
      :record(node.detail)?[node.detail]:[];
     details.forEach((detail,legIndex)=>{
      const matchId=text(detail.id);
      const matchCompetition=text(detail.competition)||text(competition);
      const home=text(detail.home),away=text(detail.away);
      if(!matchId||!matchCompetition||!home||!away||home===away||
         score(detail.scoreHome)===null||score(detail.scoreAway)===null)return;
      const legLabel=details.length>1
       ?stageLabel+' · '+(legIndex===0?'Lượt đi':'Lượt về')
       :stageLabel;
      bracketCandidates.push({
       id:matchId,competition:matchCompetition,
       round:text(detail.round)||legLabel,
       home,away,detail,nodeIndex,stage
      });
     });
    });
   }
  }
  const bracketIdCounts=new Map();
  for(const row of bracketCandidates)bracketIdCounts.set(row.id,(bracketIdCounts.get(row.id)||0)+1);
  const matchHistoryIds=new Set(history.map(row=>text(row.match.id)));
  const knockoutMatches=bracketCandidates.filter(row=>
   bracketIdCounts.get(row.id)===1&&!matchHistoryIds.has(row.id)
  );
  const knockoutByCompetition=new Map();
  const playerKeyForEvent=value=>{
   if(typeof value==='string'&&value.trim())return value.trim();
   if(typeof value==='number'&&Number.isSafeInteger(value))return String(value);
   return null;
  };
  const getKnockoutPlayerRow=(competition,player)=>{
   if(!knockoutByCompetition.has(competition))knockoutByCompetition.set(competition,new Map());
   const rows=knockoutByCompetition.get(competition),key=String(player.id);
   if(!rows.has(key))rows.set(key,{
    playerId:player.id,playerName:text(player.name),club:text(player.club),
    ovr:number(player.ovr),status:text(player.status)||null,trait:text(player.trait)||null,
    goals:0,assists:0,traitHighlights:0,traitGoals:0,
    traitEventCounts:{},traitGoalCounts:{},traitEventSamples:[],
    ratings:[],matchIds:new Set(),rounds:new Set()
   });
   return rows.get(key);
  };
  for(const row of knockoutMatches){
   const detail=row.detail;
   const ratings=record(detail.ratings)?detail.ratings:{};
   const hasCompleteLineups=Array.isArray(detail.homePlayers)&&Array.isArray(detail.awayPlayers);
   const homeLineup=hasCompleteLineups?new Set(detail.homePlayers.map(value=>String(value))):null;
   const awayLineup=hasCompleteLineups?new Set(detail.awayPlayers.map(value=>String(value))):null;
   const belongsToSide=(side,playerId)=>!hasCompleteLineups||
    (side==='home'?homeLineup:awayLineup).has(String(playerId));
   for(const [rawId,rawRating] of Object.entries(ratings)){
    const key=playerKeyForEvent(rawId),player=key===null?null:playerById.get(key);
    const rating=number(rawRating);
    if(!player||rating===null||rating<0||rating>10||
       (hasCompleteLineups&&!homeLineup.has(key)&&!awayLineup.has(key)))continue;
    const aggregate=getKnockoutPlayerRow(row.competition,player);
    aggregate.ratings.push(rating);
    aggregate.matchIds.add(row.id);
    aggregate.rounds.add(row.round);
   }
   for(const event of arr(detail.events)){
    if(!record(event))continue;
    const side=event.team==='home'||event.team===row.home
     ?'home':event.team==='away'||event.team===row.away?'away':null;
    if(!side)continue;
    if(event.type==='trait'){
     const actorKey=playerKeyForEvent(event.playerId??event.scorerId);
     const actor=actorKey===null?null:playerById.get(actorKey);
     if(actor&&belongsToSide(side,actor.id)){
      const aggregate=getKnockoutPlayerRow(row.competition,actor);
      aggregate.traitHighlights++;
      // Only the trait name saved on the historical event is evidence.
      // Do not backfill it from the player's current profile.
      const traitName=text(event.traitName);
      if(traitName)aggregate.traitEventCounts[traitName]=(aggregate.traitEventCounts[traitName]||0)+1;
      if(aggregate.traitEventSamples.length<6)aggregate.traitEventSamples.push({
       matchId:row.id,round:row.round,eventType:'trait',traitName:traitName||null,
       description:text(event.traitDesc)||null
      });
      aggregate.matchIds.add(row.id);
      aggregate.rounds.add(row.round);
     }
     continue;
    }
    if(event.type!=='goal')continue;
    const scorerKey=playerKeyForEvent(event.scorerId??event.playerId);
    const scorerCandidate=scorerKey===null?null:playerById.get(scorerKey);
    if(scorerCandidate&&!belongsToSide(side,scorerCandidate.id))continue;
    const scorer=scorerCandidate;
    if(scorer){
     const aggregate=getKnockoutPlayerRow(row.competition,scorer);
     aggregate.goals++;
     const goalTrait=text(event.traitName);
     if(goalTrait){
      aggregate.traitGoals++;
      aggregate.traitGoalCounts[goalTrait]=(aggregate.traitGoalCounts[goalTrait]||0)+1;
     }
     if(goalTrait&&aggregate.traitEventSamples.length<6)aggregate.traitEventSamples.push({
      matchId:row.id,round:row.round,eventType:'goal',traitName:goalTrait,
      description:text(event.traitDesc)||null
     });
     aggregate.matchIds.add(row.id);
     aggregate.rounds.add(row.round);
    }
    const assistKey=playerKeyForEvent(event.assistId);
    const assister=assistKey===null?null:playerById.get(assistKey);
    if(assister&&belongsToSide(side,assister.id)&&(!scorer||String(assister.id)!==String(scorer.id))){
     const aggregate=getKnockoutPlayerRow(row.competition,assister);
     aggregate.assists++;
     aggregate.matchIds.add(row.id);
     aggregate.rounds.add(row.round);
    }
   }
  }
  let knockoutPlayersWithContributions=0;
  for(const [competition,rawRows] of knockoutByCompetition){
   const rows=Array.from(rawRows.values()).map(player=>({
    ...player,matches:player.matchIds.size,rounds:Array.from(player.rounds).sort((a,b)=>a.localeCompare(b)),
    averageRating:player.ratings.length?round(mean(player.ratings),2):null,
    ratingSampleSize:player.ratings.length,
    goalContributions:player.goals+player.assists
   }));
   knockoutPlayersWithContributions+=rows.length;
   const matchesAnalyzed=knockoutMatches.filter(match=>match.competition===competition).length;
   const addKnockoutLeaderboard=(field,type,label,unit)=>{
    const candidates=rows.filter(player=>Number.isSafeInteger(player[field])&&player[field]>0);
    if(!candidates.length)return;
    candidates.sort((a,b)=>b[field]-a[field]||b.matches-a.matches||a.playerName.localeCompare(b.playerName)||String(a.playerId).localeCompare(String(b.playerId)));
    const best=candidates[0][field];
    const leaders=candidates.filter(player=>player[field]===best);
    const names=leaders.slice(0,3).map(player=>player.playerName).join(', ');
    const metric=type==='knockout_player_impact'?'đóng góp bàn thắng':label;
    const summary=names+' dẫn đầu '+metric+' tại '+competition+' với '+best+' '+unit+
     ' trong '+matchesAnalyzed+' trận knock-out được lưu.';
    insights.push({
     id:'world:knockout-player:'+stableHash(competition+'|'+field),
     type,priority:best>=5?'high':'normal',
     title:leaders.length>1
      ?'Nhiều cầu thủ đồng dẫn đầu '+label+' tại '+competition
      :leaders[0].playerName+' dẫn đầu '+label+' tại '+competition,
     summary,competition,
     playerId:leaders[0].playerId,
     playerName:names,
     club:leaders.length===1?leaders[0].club:'',
     evidence:{
      competition,statistic:field,leaderValue:best,
      leaders:leaders.map(player=>({
       playerId:player.playerId,playerName:player.playerName,club:player.club,
       ovr:player.ovr,status:player.status,trait:player.trait,
       goals:player.goals,assists:player.assists,traitHighlights:player.traitHighlights,traitGoals:player.traitGoals,
       traitEventCounts:player.traitEventCounts,traitGoalCounts:player.traitGoalCounts,traitEventSamples:player.traitEventSamples,matches:player.matches,
       averageRating:player.averageRating,ratingSampleSize:player.ratingSampleSize,
       rounds:player.rounds,value:player[field]
      })),
      matchesAnalyzed,trackedPlayers:rows.length,
      source:'season.brackets.matchDetails'
     }
    });
   };
   addKnockoutLeaderboard('goals','knockout_top_scorer','vua phá lưới','bàn thắng');
   addKnockoutLeaderboard('assists','knockout_top_assist','kiến tạo','kiến tạo');
   addKnockoutLeaderboard('goalContributions','knockout_player_impact','đóng góp bàn thắng','bàn thắng + kiến tạo');
   const traitSpots=rows.filter(player=>player.traitHighlights+player.traitGoals>=2)
    .sort((a,b)=>
     (b.traitHighlights+b.traitGoals)-(a.traitHighlights+a.traitGoals)||
     b.traitGoals-a.traitGoals||
     (b.averageRating??-1)-(a.averageRating??-1)||
     a.playerName.localeCompare(b.playerName)
    );
   if(traitSpots.length){
    const leaders=traitSpots.slice(0,3);
    const names=leaders.map(player=>player.playerName).join(', ');
    insights.push({
     id:'world:knockout-trait-spotlight:'+stableHash(competition+'|'+leaders.map(player=>String(player.playerId)).sort().join('|')),
     type:'knockout_trait_spotlight',priority:'normal',
     title:'Những dấu ấn trait được ghi nhận tại '+competition,
     summary:leaders.map(player=>{
      const labels=[...new Set([...Object.keys(player.traitEventCounts),...Object.keys(player.traitGoalCounts)])];
      return player.playerName+' có '+player.traitHighlights+' tình huống highlight trait và '+
       player.traitGoals+' bàn thắng có gắn nhãn trait'+
       (labels.length?' ('+labels.join(', ')+')':'')+' qua '+player.matches+' trận.';
     }).join('; ')+'.',
     competition,playerId:leaders[0].playerId,playerName:names,
     club:leaders.length===1?leaders[0].club:'',
     evidence:{
      competition,minimumRecordedTraitEvents:2,
      leaders:leaders.map(player=>({
       playerId:player.playerId,playerName:player.playerName,club:player.club,
       currentOvr:player.ovr,currentStatus:player.status,currentTrait:player.trait,
       traitHighlights:player.traitHighlights,traitGoals:player.traitGoals,
       traitEventCounts:player.traitEventCounts,traitGoalCounts:player.traitGoalCounts,
       traitEventSamples:player.traitEventSamples,
       matches:player.matches,rounds:player.rounds
      })),
      matchesAnalyzed,source:'season.brackets.matchDetails.traits'
     }
    });
   }

   const rated=rows.filter(player=>player.ratingSampleSize>=2&&player.averageRating!==null)
    .sort((a,b)=>b.averageRating-a.averageRating||b.matches-a.matches||a.playerName.localeCompare(b.playerName));
   if(rated.length&&rated[0].averageRating>=7.5){
    const leaders=rated.filter(player=>player.averageRating===rated[0].averageRating);
    const names=leaders.slice(0,3).map(player=>player.playerName).join(', ');
    insights.push({
     id:'world:knockout-rating:'+stableHash(competition),
     type:'knockout_top_rated',priority:rated[0].averageRating>=8.5?'high':'normal',
     title:leaders.length>1?'Các cầu thủ có rating cao nhất tại '+competition:names+' có rating nổi bật tại '+competition,
     summary:names+' đạt rating trung bình '+rated[0].averageRating+' từ '+rated[0].ratingSampleSize+' lần chấm trong các trận knock-out.',
     competition,playerId:leaders[0].playerId,playerName:names,
     club:leaders.length===1?leaders[0].club:'',
     evidence:{
      competition,averageRating:leaders[0].averageRating,
      leaders:leaders.map(player=>({
       playerId:player.playerId,playerName:player.playerName,club:player.club,
       ovr:player.ovr,status:player.status,trait:player.trait,
       matches:player.matches,ratingSampleSize:player.ratingSampleSize,
       goals:player.goals,assists:player.assists,traitHighlights:player.traitHighlights,
       traitEventCounts:player.traitEventCounts,rounds:player.rounds
      })),
      matchesAnalyzed,source:'season.brackets.matchDetails.ratings'
     }
    });
   }

   // Link a player's existing elite profile to actual knockout output, not reputation alone.
   const eliteCandidates=rows.filter(player=>
    player.matches>=2&&
    (player.ovr>=88||player.status==='Siêu sao'||!!player.trait)&&
    (player.goalContributions>0||(player.averageRating!==null&&player.averageRating>=7.5))
   ).sort((a,b)=>
    b.goalContributions-a.goalContributions||
    (b.averageRating??-1)-(a.averageRating??-1)||
    b.matches-a.matches||
    a.playerName.localeCompare(b.playerName)
   );
   if(eliteCandidates.length){
    const leaders=eliteCandidates.slice(0,3);
    const names=leaders.map(player=>player.playerName).join(', ');
    insights.push({
     id:'world:knockout-elite-profile:'+stableHash(competition+'|'+leaders.map(player=>String(player.playerId)).sort().join('|')),
     type:'knockout_elite_performance',priority:'normal',
     title:'Hồ sơ cầu thủ nổi bật có dấu ấn tại '+competition,
     summary:leaders.map(player=>
      player.playerName+' (OVR '+(player.ovr??'Chưa rõ')+', '+(player.status||'chưa gắn nhãn')+
      (player.trait?', trait '+player.trait:'')+') đóng góp '+player.goalContributions+
      ' bàn thắng/kiến tạo, rating '+(player.averageRating??'chưa đủ mẫu')+
      ' qua '+player.matches+' trận'
     ).join('; ')+'.',
     competition,playerId:leaders[0].playerId,playerName:names,
     club:leaders.length===1?leaders[0].club:'',
     evidence:{
      competition,source:'season.brackets.matchDetails',
      minimumAppearances:2,leaders:leaders.map(player=>({
       playerId:player.playerId,playerName:player.playerName,club:player.club,
       ovr:player.ovr,status:player.status,trait:player.trait,
       goals:player.goals,assists:player.assists,
       goalContributions:player.goalContributions,
       averageRating:player.averageRating,ratingSampleSize:player.ratingSampleSize,
       traitHighlights:player.traitHighlights,traitGoals:player.traitGoals,
       traitEventCounts:player.traitEventCounts,traitGoalCounts:player.traitGoalCounts,
       traitEventSamples:player.traitEventSamples,matches:player.matches,rounds:player.rounds
      }))
     }
    });
   }
  }

  let playersCompared=0;
  for(const [id,player] of playerById){
   const stat=Object.prototype.hasOwnProperty.call(playerStats,id)?playerStats[id]:null;
   if(!record(stat)||!Array.isArray(stat.ratings))continue;
   const rawRatings=stat.ratings;
   if(rawRatings.length<10)continue;
   const ratings=Array.from(rawRatings.slice(-10),number);
   if(ratings.length!==10||ratings.some(value=>value===null||value<0||value>10))continue;
   const matches=count(stat.matches);
   if(stat.matches!==undefined&&stat.matches!==null&&(matches===null||matches<10||rawRatings.length>matches))continue;
   const previous=ratings.slice(0,5),recent=ratings.slice(5);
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

  // Player contribution leaders are derived only from valid season counters
  // and current, unambiguous roster identities for each domestic league.
  const clubRowsByName=new Map();
  for(const club of clubs){
   const name=text(club.name),league=text(club.domesticLeague);
   if(!name)continue;
   const key=name.toLowerCase();
   if(!clubRowsByName.has(key))clubRowsByName.set(key,[]);
   clubRowsByName.get(key).push(league);
  }
  const clubLeagueByName=new Map(),ambiguousClubNames=new Set();
  for(const [key,leagues] of clubRowsByName){
   if(leagues.length!==1||!leagues[0]){
    ambiguousClubNames.add(key);
    continue;
   }
   clubLeagueByName.set(key,leagues[0]);
  }
  let playerLeaderboardSamples=0;
  for(const league of Object.keys(standings).sort((a,b)=>a.localeCompare(b))){
   const leaguePlayers=[];
   for(const [id,player] of playerById){
    const club=text(player.club);
    if(clubLeagueByName.get(club.toLowerCase())!==league)continue;
    const stat=Object.prototype.hasOwnProperty.call(playerStats,id)?playerStats[id]:null;
    if(!record(stat))continue;
    if(stat.matches!==undefined&&stat.matches!==null&&count(stat.matches)===null)continue;
    const goals=count(stat.goals),assists=count(stat.assists);
    leaguePlayers.push({
     id:player.id,name:text(player.name),club,
     ovr:number(player.ovr),status:text(player.status)||null,trait:text(player.trait)||null,
     goals,assists,
     goalContributions:goals!==null&&assists!==null&&Number.isSafeInteger(goals+assists)?goals+assists:null
    });
   }
   playerLeaderboardSamples+=leaguePlayers.length;
   const addLeaderboard=(field,type,label,unit)=>{
    const candidates=leaguePlayers.filter(row=>row[field]!==null);
    if(!candidates.length)return;
    candidates.sort((a,b)=>b[field]-a[field]||a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id)));
    const topValue=candidates[0][field];
    if(topValue<=0)return;
    const leaders=candidates.filter(row=>row[field]===topValue);
    const names=leaders.slice(0,3).map(row=>row.name).join(', ');
    const title=leaders.length>1
     ?'Cuộc đua '+label+' '+league+' đang có nhiều cầu thủ đồng dẫn đầu'
     :'Cầu thủ dẫn đầu '+label+' tại '+league;
    const profileSummary=leaders.slice(0,3).map(row=>{
     const profile=[row.ovr!==null?'OVR '+row.ovr:'',row.status,row.trait?'trait '+row.trait:''].filter(Boolean);
     return row.name+(profile.length?' ('+profile.join(' · ')+')':'');
    }).join(', ');
    const summary='Trong '+candidates.length+' hồ sơ cầu thủ có thống kê hợp lệ, '+
     (profileSummary||names)+' đang dẫn đầu với '+topValue+' '+unit+'.';
    insights.push({
     id:'world:player-leaderboard:'+stableHash(league+'|'+field),
     type,priority:'normal',title,summary,competition:league,
     playerId:leaders[0].id,playerName:names,club:leaders.length===1?leaders[0].club:'',
     evidence:{
      competition:league,statistic:field,leaderValue:topValue,
      leaders:leaders.map(row=>({
       playerId:row.id,playerName:row.name,club:row.club,
       ovr:row.ovr,status:row.status,trait:row.trait,value:row[field]
      })),
      trackedPlayers:candidates.length,source:'season.playerSeasonStats'
     }
    });
   };
   addLeaderboard('goals','player_top_scorer','vua phá lưới','bàn thắng');
   addLeaderboard('assists','player_top_assist','kiến tạo','kiến tạo');
   addLeaderboard('goalContributions','player_top_contributions','đóng góp bàn thắng','bàn thắng + kiến tạo');
  }

  // Elite-profile review: OVR 88 is the existing UI's displayed superstar threshold.
  // This is a review signal only; never rewrite a player's status or assign a trait.
  const elitePlayers=Array.from(playerById.values()).filter(player=>{
   const ovr=number(player.ovr);
   return ovr!==null&&ovr>=88;
  });
  const eliteTaggedSuperstar=elitePlayers.filter(player=>text(player.status)==='Siêu sao').length;
  const eliteWithTrait=elitePlayers.filter(player=>!!text(player.trait)).length;
  const eliteReviewCandidates=elitePlayers.filter(player=>
   text(player.status)!=='Siêu sao'&&!text(player.trait)
  ).map(player=>({
   playerId:player.id,playerName:text(player.name),club:text(player.club),
   ovr:number(player.ovr),status:text(player.status)||null,trait:null
  })).sort((a,b)=>b.ovr-a.ovr||a.playerName.localeCompare(b.playerName));
  if(eliteReviewCandidates.length){
   insights.push({
    id:'world:elite-profile-review:'+stableHash(eliteReviewCandidates.map(player=>String(player.playerId)).join('|')),
    type:'elite_profile_review',priority:'normal',
    title:'Cần rà soát hồ sơ một số cầu thủ OVR cao',
    summary:eliteReviewCandidates.length+' cầu thủ có OVR từ 88 trở lên hiện chưa mang nhãn Siêu sao và cũng chưa có trait: '+eliteReviewCandidates.map(player=>player.playerName+' (OVR '+player.ovr+')').join(', ')+'. Đây là danh sách cần người quản lý xem xét, không phải lỗi tự động hay đề xuất tự gán đặc tính.',
    evidence:{
     thresholdOvr:88,candidates:eliteReviewCandidates,
     elitePlayerCount:elitePlayers.length,
     superstarLabelCount:eliteTaggedSuperstar,
     traitCount:eliteWithTrait,
     source:'players.ovr/status/trait'
    }
   });
  }

  // Active competition roster integrity: distinguish saved player profiles from
  // emergency/generated match fillers. This is a warning only; no roster is edited.
  const activeClubCompetitions=new Map();
  const addActiveClub=(rawClub,rawCompetition)=>{
   const club=text(rawClub),competition=text(rawCompetition);
   if(!club)return;
   if(!activeClubCompetitions.has(club))activeClubCompetitions.set(club,new Set());
   if(competition)activeClubCompetitions.get(club).add(competition);
  };
  for(const [league,rows] of Object.entries(standings)){
   if(!Array.isArray(rows))continue;
   for(const row of rows)if(record(row))addActiveClub(row.club,league);
  }
  const activeBrackets=record(season.brackets)?season.brackets:{};
  const activeStages=['qf','sf','final'];
  for(const [competition,bracket] of Object.entries(activeBrackets)){
   if(!record(bracket))continue;
   for(const stage of activeStages){
    const nodes=stage==='final'?(record(bracket.final)?[bracket.final]:[]):arr(bracket[stage]);
    for(const node of nodes){
     if(!record(node))continue;
     addActiveClub(node.teamA,competition);
     addActiveClub(node.teamB,competition);
     const details=Array.isArray(node.legs)?node.legs.filter(record):
      record(node.detail)?[node.detail]:[];
     for(const detail of details){
      addActiveClub(detail.home,competition);
      addActiveClub(detail.away,competition);
     }
    }
   }
  }
  const rosterByClub=new Map();
  for(const player of playerById.values()){
   const club=text(player.club);
   if(!club)continue;
   if(!rosterByClub.has(club))rosterByClub.set(club,[]);
   rosterByClub.get(club).push(player);
  }
  const activeClubNames=[...activeClubCompetitions.keys()].sort((a,b)=>a.localeCompare(b));
  const rosterGapCandidates=activeClubNames.map(club=>{
   const roster=rosterByClub.get(club)||[];
   return {
    club,playerProfiles:roster.length,missingSlots:Math.max(0,11-roster.length),
    competitions:[...activeClubCompetitions.get(club)].sort((a,b)=>a.localeCompare(b))
   };
  }).filter(row=>row.playerProfiles<11)
   .sort((a,b)=>a.playerProfiles-b.playerProfiles||a.club.localeCompare(b.club));
  const emptyRosterClubs=rosterGapCandidates.filter(row=>row.playerProfiles===0).length;
  if(rosterGapCandidates.length){
   insights.push({
    id:'world:squad-roster-gaps:'+stableHash(rosterGapCandidates.map(row=>row.club+'|'+row.playerProfiles).join('|')),
    type:'squad_roster_gaps',
    priority:emptyRosterClubs>0?'high':'normal',
    title:'Một số CLB đang thiếu hồ sơ cầu thủ trong dữ liệu mùa',
    summary:rosterGapCandidates.length+'/'+activeClubNames.length+
     ' CLB tham gia các giải hoặc nhánh cúp hiện có dưới 11 hồ sơ cầu thủ đã lưu; '+
     emptyRosterClubs+' CLB chưa có hồ sơ cầu thủ nào. Match Engine có thể dùng cầu thủ tạo tự động để bù quân số, vì vậy các sự kiện của nhóm cầu thủ này không thể được quy về hồ sơ roster có tên. Đây là cảnh báo dữ liệu, không phải thay đổi đội hình.',
    evidence:{
     activeClubCount:activeClubNames.length,
     clubsWithRosterGaps:rosterGapCandidates.length,
     clubsWithNoProfiles:emptyRosterClubs,
     minimumRegisteredPlayers:11,
     clubs:rosterGapCandidates,
     generatedFillerPolicy:'Match simulation can create emergency/generated players when saved club profiles are insufficient.',
     source:'players.club/season.standings/season.brackets'
    }
   });
  }


  // Compare the registered club catalogue with the clubs actually listed in
  // each domestic table. A registered club missing from a table is a review
  // item, not automatically an error: it may be a cup-only or inactive club.
  const catalogueByName = new Map();
  const catalogueRows = [];
  for (const club of clubs) {
   const name = text(club.name),league = text(club.domesticLeague);
   if (!name || !league) continue;
   const key = name.toLowerCase();
   if (!catalogueByName.has(key)) catalogueByName.set(key,[]);
   catalogueByName.get(key).push({name,league});
   catalogueRows.push({name,league,key});
  }
  const clubsNotListedInStandings = [];
  const standingsRowsWithoutClubRecord = [];
  const standingsLeagueMismatches = [];
  const duplicateStandingsRows = [];
  const ambiguousStandingsRows = [];
  const leaguesWithoutTables = [];
  const syntheticLeagueFillerRows = [];
  let standingsRowsInspected = 0;
  const activeManagerLeague = record(season.managerCareer?.active)
   ? text(season.managerCareer.active.leagueName) : '';

  for (const [league,rawRows] of Object.entries(standings)) {
   if (!Array.isArray(rawRows)) continue;
   const savedSchedule = record(season.sched?.[league]) ? season.sched[league] : {};
   const scheduledFillNames = new Set(arr(savedSchedule.fill)
    .filter(record).map(row=>text(row.club)).filter(Boolean));
   const tableNames = new Set();
   const seenRows = new Set();
   for (const row of rawRows) {
    if (!record(row)) continue;
    const clubName = text(row.club);
    if (!clubName) continue;
    standingsRowsInspected++;
    const key = clubName.toLowerCase();
    if (seenRows.has(key)) {
     duplicateStandingsRows.push({league,club:clubName});
    } else {
     seenRows.add(key);
     tableNames.add(key);
    }
    const matches = catalogueByName.get(key) || [];
    if (matches.length > 1) {
     ambiguousStandingsRows.push({league,club:clubName,catalogueMatches:matches.length});
    } else if (matches.length === 0) {
     const prefix = league + ' · Đội ';
     const suffix = clubName.startsWith(prefix) ? clubName.slice(prefix.length) : '';
     const isManagerFiller = activeManagerLeague === league && /^\d+$/.test(suffix);
     if (scheduledFillNames.has(clubName) || isManagerFiller) {
      syntheticLeagueFillerRows.push({league,club:clubName});
     } else standingsRowsWithoutClubRecord.push({league,club:clubName});
    } else if (matches[0].league.toLowerCase() !== league.toLowerCase()) {
     standingsLeagueMismatches.push({league,club:clubName,catalogueLeague:matches[0].league});
    }
   }
   for (const club of catalogueRows) {
    if (club.league === league && !tableNames.has(club.key) &&
        (catalogueByName.get(club.key) || []).length === 1) {
     clubsNotListedInStandings.push({league,club:club.name});
    }
   }
  }
  const tableLeagues = new Set(Object.keys(standings).filter(league=>Array.isArray(standings[league])));
  for (const club of catalogueRows) {
   if (!tableLeagues.has(club.league) &&
       (catalogueByName.get(club.key) || []).length === 1) {
    leaguesWithoutTables.push({league:club.league,club:club.name});
   }
  }
  const sortCoverageRows = (a,b)=>
   a.league.localeCompare(b.league)||a.club.localeCompare(b.club);
  clubsNotListedInStandings.sort(sortCoverageRows);
  standingsRowsWithoutClubRecord.sort(sortCoverageRows);
  standingsLeagueMismatches.sort(sortCoverageRows);
  duplicateStandingsRows.sort(sortCoverageRows);
  ambiguousStandingsRows.sort(sortCoverageRows);
  leaguesWithoutTables.sort(sortCoverageRows);
  syntheticLeagueFillerRows.sort(sortCoverageRows);
  const hasCoverageFindings = clubsNotListedInStandings.length||
   standingsRowsWithoutClubRecord.length||standingsLeagueMismatches.length||
   duplicateStandingsRows.length||ambiguousStandingsRows.length||leaguesWithoutTables.length;
  if (hasCoverageFindings) {
   const notes = [];
   if (clubsNotListedInStandings.length) notes.push(
    clubsNotListedInStandings.length+' CLB có khai báo giải quốc nội nhưng chưa xuất hiện trong bảng xếp hạng mùa'
   );
   if (standingsRowsWithoutClubRecord.length) notes.push(
    standingsRowsWithoutClubRecord.length+' dòng bảng xếp hạng chưa khớp danh mục CLB'
   );
   if (standingsLeagueMismatches.length) notes.push(
    standingsLeagueMismatches.length+' CLB đang được liệt kê ở sai giải so với metadata'
   );
   if (duplicateStandingsRows.length) notes.push(
    duplicateStandingsRows.length+' dòng CLB bị lặp trong bảng xếp hạng'
   );
   if (ambiguousStandingsRows.length) notes.push(
    ambiguousStandingsRows.length+' dòng không thể đối chiếu do tên CLB trùng trong danh mục'
   );
   if (leaguesWithoutTables.length) notes.push(
    leaguesWithoutTables.length+' CLB thuộc giải chưa có bảng xếp hạng được tải'
   );
   const signature = [
    ...clubsNotListedInStandings.map(row=>'missing:'+row.league+':'+row.club),
    ...standingsRowsWithoutClubRecord.map(row=>'unknown:'+row.league+':'+row.club),
    ...standingsLeagueMismatches.map(row=>'mismatch:'+row.league+':'+row.club+':'+row.catalogueLeague),
    ...duplicateStandingsRows.map(row=>'duplicate:'+row.league+':'+row.club),
    ...ambiguousStandingsRows.map(row=>'ambiguous:'+row.league+':'+row.club),
    ...leaguesWithoutTables.map(row=>'no-table:'+row.league+':'+row.club)
   ].join('|');
   const highRisk = standingsRowsWithoutClubRecord.length||
    standingsLeagueMismatches.length||duplicateStandingsRows.length||
    ambiguousStandingsRows.length;
   insights.push({
    id:'world:club-competition-coverage:'+stableHash(signature),
    type:'club_competition_coverage',
    priority:highRisk?'high':'normal',
    title:'Độ khớp giữa danh mục CLB và bảng xếp hạng cần rà soát',
    summary:notes.join('; ')+
     '. CLB chưa có dòng BXH không mặc định bị xem là lỗi: có thể họ không tham dự giải ở mùa hiện tại. '+ 
     syntheticLeagueFillerRows.length+' đội bổ sung AI của trong lịch mô phỏng/Manager Career được nhận diện riêng và không tính là CLB thiếu hồ sơ.',
    evidence:{
     source:'clubs.domesticLeague/season.standings',
     clubsWithDomesticLeague:catalogueRows.length,
     leaguesInspected:tableLeagues.size,
     standingsRowsInspected,
     clubsNotListedInStandings,
     standingsRowsWithoutClubRecord,
     standingsLeagueMismatches,
     duplicateStandingsRows,
     ambiguousStandingsRows,
     leaguesWithoutTables,
     syntheticLeagueFillerRows
    }
   });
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
    playerLeaderboardSamples,
    knockoutMatchesInspected:knockoutMatches.length,
    knockoutCompetitionsInspected:knockoutByCompetition.size,
    knockoutPlayersWithContributions,
    elitePlayers:elitePlayers.length,
    eliteTaggedSuperstar,
    eliteWithTrait,
    eliteReviewCandidates:eliteReviewCandidates.length,
    clubsWithDomesticLeague:catalogueRows.length,
    clubsNotListedInStandings:clubsNotListedInStandings.length,
    standingsRowsWithoutClubRecord:standingsRowsWithoutClubRecord.length,
    standingsLeagueMismatches:standingsLeagueMismatches.length,
    duplicateStandingsRows:duplicateStandingsRows.length,
    syntheticLeagueFillerRows:syntheticLeagueFillerRows.length,
    activeClubsInspected:activeClubNames.length,
    clubsWithRosterGaps:rosterGapCandidates.length,
    clubsWithNoPlayerProfiles:emptyRosterClubs,
    ambiguousRosterIds:ambiguousPlayerIds.size,
    ambiguousClubNames:ambiguousClubNames.size,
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
