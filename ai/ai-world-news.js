/* FOOTMOT AI World Newsroom
 * Produces factual Vietnamese news drafts from validated deterministic event records.
 * No external model, publication, or core-data mutation.
 */
(function(root){
 'use strict';
 const templates=Object.freeze({
  match_result:e=>({
   headline:e.scoreHome===e.scoreAway
    ? e.home+' và '+e.away+' bất phân thắng bại'
    : (e.scoreHome>e.scoreAway?e.home:e.away)+' giành trọn chiến thắng',
   body:e.home+' '+e.scoreHome+'–'+e.scoreAway+' '+e.away+'. '+e.competition+(e.round?' · '+e.round:'')+'.'
  }),
  red_card:e=>({headline:'Thẻ đỏ trở thành điểm nhấn ở trận '+e.home+' – '+e.away,body:e.summary}),
  brace:e=>({headline:(text(e.playerName)||'Cầu thủ')+' lập cú đúp',body:text(e.summary)+' Thành tích được ghi nhận trong dữ liệu trận đấu.'}),
  multi_assist:e=>({headline:(text(e.playerName)||'Cầu thủ')+' tỏa sáng với nhiều pha kiến tạo',body:text(e.summary)+' Thống kê được trích từ sự kiện trận đấu đã lưu.'}),
  hat_trick:e=>{
   const scorer=typeof e.playerName==='string'&&e.playerName.trim()?e.playerName.trim():
    (typeof e.summary==='string'&&e.summary.includes(' ghi ')?e.summary.split(' ghi ')[0]:'Cầu thủ');
   const summary=typeof e.summary==='string'?e.summary.trim():'';
   return {headline:scorer+' lập hat-trick',body:(summary||scorer+' ghi ít nhất ba bàn trong trận đấu.')+' Tình huống được ghi nhận trong dữ liệu trận đấu.'};
  },
  trait_spotlight:e=>({headline:e.playerName+' tạo dấu ấn với trait '+e.traitName,body:e.summary+' Dữ liệu được trích từ sự kiện đã lưu trong '+e.competition+(e.round?' · '+e.round:'')+'.'}),
  substitute_impact:e=>({
   headline:e.playerName+' tạo dấu ấn sau khi vào sân từ ghế dự bị',
   body:e.summary+' Tác động được xác nhận từ log bàn thắng và thay người đã lưu.'
  }),
  young_substitute_impact:e=>({
   headline:'Cầu thủ trẻ '+e.playerName+' tạo dấu ấn khi vào sân',
   body:e.summary+' Độ tuổi được đối chiếu từ hồ sơ cầu thủ; đóng góp được xác nhận từ log trận đấu.'
  }),
  super_sub:e=>({
   headline:'Siêu dự bị: '+e.playerName+' thường xuyên tạo khác biệt',
   body:e.summary+' Đây là thống kê tổng hợp từ các lần vào sân thay người trong mùa giải đã lưu.'
  }),
  high_scoring:e=>({headline:'Trận đấu nhiều bàn thắng giữa '+e.home+' và '+e.away,body:e.summary}),
  league_pulse:e=>({headline:e.title,body:e.summary}),
  team_trend:e=>({headline:e.title,body:e.summary+' Đây là mô tả dữ liệu đã diễn ra, không phải dự đoán kết quả tương lai.'}),
  winning_streak:e=>({headline:e.title,body:e.summary}),
  unbeaten_run:e=>({headline:e.title,body:e.summary}),
  clean_sheet_run:e=>({headline:e.title,body:e.summary}),
  form_rise:e=>({headline:e.title,body:e.summary}),
  form_drop:e=>({headline:e.title,body:e.summary}),
  player_rising:e=>({headline:e.title,body:e.summary}),
  player_falling:e=>({headline:e.title,body:e.summary}),
  player_top_scorer:e=>({headline:e.title,body:e.summary}),
  player_top_assist:e=>({headline:e.title,body:e.summary}),
  player_top_contributions:e=>({headline:e.title,body:e.summary}),
  knockout_top_scorer:e=>({headline:e.title,body:e.summary}),
  knockout_top_assist:e=>({headline:e.title,body:e.summary}),
  knockout_player_impact:e=>({headline:e.title,body:e.summary}),
  knockout_top_rated:e=>({headline:e.title,body:e.summary}),
  knockout_elite_performance:e=>({headline:e.title,body:e.summary}),
  knockout_trait_spotlight:e=>({headline:e.title,body:e.summary})
 });
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const text=v=>typeof v==='string'?v.trim():'';
 const score=v=>Number.isInteger(v)&&v>=0;
 const validPlayerId=id=>(typeof id==='string'&&!!id.trim()&&!id.trim().startsWith('gen-'))||
  (typeof id==='number'&&Number.isSafeInteger(id));
 const uniqueStrings=values=>Array.isArray(values)&&values.every(value=>typeof value==='string'&&!!value.trim())&&
  new Set(values).size===values.length;

 function validEvent(e){
  if(!isRecord(e)||typeof e.id!=='string'||!e.id.trim()||
     !Object.prototype.hasOwnProperty.call(templates,e.type)) return false;
  if(e.type==='team_trend'){
   const kinds=['winning_streak','unbeaten_run','winless_run','losing_streak','clean_sheet_run','scoreless_run'];
   const ids=e.sampleMatchIds,evidence=e.evidence;
   return !!text(e.title)&&!!text(e.summary)&&!!text(e.team)&&!!text(e.competition)&&
    !!text(e.matchId)&&kinds.includes(e.trendType)&&
    (e.priority==='normal'||e.priority==='high')&&
    Number.isSafeInteger(e.runLength)&&e.runLength>=3&&
    uniqueStrings(ids)&&ids.length===e.runLength&&ids[ids.length-1]===e.matchId&&
    isRecord(evidence)&&evidence.source==='season.matchHistory'&&
    evidence.runLength===e.runLength&&
    Number.isSafeInteger(evidence.goalsFor)&&evidence.goalsFor>=0&&
    Number.isSafeInteger(evidence.goalsAgainst)&&evidence.goalsAgainst>=0;
  }
  if(e.type==='match_result') return !!text(e.home)&&!!text(e.away)&&score(e.scoreHome)&&score(e.scoreAway);
  if(e.type==='red_card'||e.type==='high_scoring') return !!text(e.home)&&!!text(e.away)&&!!text(e.summary);
  if(e.type==='hat_trick') return !!text(e.summary)||!!text(e.playerName);
  if(e.type==='brace'||e.type==='multi_assist'){
   const count=e.type==='brace'?e.goals:e.assists;
   return validPlayerId(e.playerId)&&!!text(e.playerName)&&!!text(e.summary)&&!!text(e.matchId)&&!!text(e.competition)&&
    Number.isSafeInteger(count)&&count>=2&&(e.type!=='brace'||count===2);
  }
  if(e.type==='trait_spotlight'){
   const validPlayerId=e.playerId===null||
    (typeof e.playerId==='string'&&!!e.playerId.trim())||
    (typeof e.playerId==='number'&&Number.isSafeInteger(e.playerId));
   return !!text(e.playerName)&&!!text(e.traitName)&&!!text(e.summary)&&
    !!text(e.matchId)&&!!text(e.competition)&&validPlayerId&&
    Number.isSafeInteger(e.actionCount)&&e.actionCount>0&&
    isRecord(e.evidence)&&e.evidence.source==='match.events'&&
    e.evidence.actionCount===e.actionCount&&Array.isArray(e.evidence.eventTypes)&&
    e.evidence.eventTypes.length>0&&e.evidence.eventTypes.every(type=>type==='trait'||type==='goal');
  }
  if(e.type==='substitute_impact'||e.type==='young_substitute_impact'){
   const evidence=e.evidence;
   const goals=e.goals,assists=e.assists;
   const validCounts=Number.isSafeInteger(goals)&&goals>=0&&
    Number.isSafeInteger(assists)&&assists>=0&&
    Number.isSafeInteger(e.goalContributions)&&e.goalContributions>0&&
    e.goalContributions===goals+assists;
   if(!validPlayerId(e.playerId)||!text(e.playerName)||!text(e.matchId)||
      !text(e.competition)||!text(e.home)||!text(e.away)||
      !Number.isSafeInteger(e.substitutionMinute)||e.substitutionMinute<0||e.substitutionMinute>130||
      !validCounts||!isRecord(evidence)||evidence.source!=='match.events'||
      evidence.matchId!==e.matchId||evidence.playerId!==e.playerId||
      evidence.substitutionMinute!==e.substitutionMinute||
      evidence.goals!==goals||evidence.assists!==assists||
      evidence.goalContributions!==e.goalContributions||
      !Array.isArray(evidence.contributionMinutes)||
      evidence.contributionMinutes.length!==e.goalContributions||
      !evidence.contributionMinutes.every(minute=>Number.isSafeInteger(minute)&&
       minute>=e.substitutionMinute&&minute<=130)||
      !Array.isArray(evidence.contributionTypes)||
      evidence.contributionTypes.length!==e.goalContributions||
      !evidence.contributionTypes.every(type=>type==='goal'||type==='assist')||
      evidence.contributionTypes.filter(type=>type==='goal').length!==goals||
      evidence.contributionTypes.filter(type=>type==='assist').length!==assists) return false;
   if(e.type==='young_substitute_impact'){
    return Number.isSafeInteger(e.age)&&e.age>=16&&e.age<=21&&evidence.age===e.age;
   }
   return (e.age===null||e.age===undefined)&&(evidence.age===null||evidence.age===undefined);
  }
  if(e.type==='super_sub'){
   const evidence=e.evidence;
   if(!validPlayerId(e.playerId)||!text(e.playerName)||e.matchId!==null||
      !text(e.seasonId)||e.competition!=='Mùa giải hiện tại'||!isRecord(evidence)||
      evidence.source!=='match.events'||evidence.playerId!==e.playerId||evidence.seasonId!==e.seasonId||
      !Number.isSafeInteger(evidence.substitutionAppearances)||evidence.substitutionAppearances<3||
      !Number.isSafeInteger(evidence.matchesWithContribution)||evidence.matchesWithContribution<2||
      evidence.matchesWithContribution>evidence.substitutionAppearances||
      !Number.isSafeInteger(evidence.goals)||evidence.goals<0||
      !Number.isSafeInteger(evidence.assists)||evidence.assists<0||
      !Number.isSafeInteger(evidence.goalContributions)||
      evidence.goalContributions!==evidence.goals+evidence.assists||
      evidence.goalContributions<3||
      !uniqueStrings(evidence.matchIds)||evidence.matchIds.length!==evidence.substitutionAppearances||
      !uniqueStrings(evidence.contributionMatchIds)||
      evidence.contributionMatchIds.length!==evidence.matchesWithContribution||
      !evidence.contributionMatchIds.every(id=>evidence.matchIds.includes(id))) return false;
   return !!text(e.summary);
  }
  if(['league_pulse','winning_streak','unbeaten_run','clean_sheet_run','form_rise','form_drop','player_rising','player_falling'].includes(e.type)){
   return !!text(e.title)&&!!text(e.summary)&&isRecord(e.evidence)&&
    ['season.standings','season.matchHistory','season.playerSeasonStats.ratings'].includes(e.evidence.source);
  }
  if(e.type==='knockout_top_scorer')return validKnockoutLeaderboard(e,'goals');
  if(e.type==='knockout_top_assist')return validKnockoutLeaderboard(e,'assists');
  if(e.type==='knockout_player_impact')return validKnockoutLeaderboard(e,'goalContributions');
  if(e.type==='knockout_top_rated')return validKnockoutRating(e);
  if(e.type==='knockout_elite_performance')return validKnockoutElite(e);
  if(e.type==='knockout_trait_spotlight')return validKnockoutTraitSpotlight(e);
  if(e.type==='player_top_scorer'||e.type==='player_top_assist'||e.type==='player_top_contributions'){
   const evidence=e.evidence;
   if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
      evidence.source!=='season.playerSeasonStats'||
      (e.type==='player_top_scorer'?evidence.statistic!=='goals':
       e.type==='player_top_assist'?evidence.statistic!=='assists':evidence.statistic!=='goalContributions')||
      !Number.isSafeInteger(evidence.leaderValue)||evidence.leaderValue<=0||
      !Number.isSafeInteger(evidence.trackedPlayers)||evidence.trackedPlayers<=0||
      !Array.isArray(evidence.leaders)||!evidence.leaders.length||
      evidence.leaders.length>evidence.trackedPlayers) return false;
   const seenPlayerIds=new Set();
   for(const leader of evidence.leaders){
    if(!isRecord(leader)||
       !((typeof leader.playerId==='string'&&!!leader.playerId.trim())||
         (typeof leader.playerId==='number'&&Number.isSafeInteger(leader.playerId)))||
       !text(leader.playerName)||!text(leader.club)||leader.value!==evidence.leaderValue) return false;
    const playerKey=String(leader.playerId);
    if(seenPlayerIds.has(playerKey)) return false;
    seenPlayerIds.add(playerKey);
   }
   return true;
  }
  return false;
 }
 function validKnockoutLeaderboard(e,expectedStatistic){
  const evidence=e.evidence;
  if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
     evidence.source!=='season.brackets.matchDetails'||
     evidence.statistic!==expectedStatistic||
     !Number.isSafeInteger(evidence.leaderValue)||evidence.leaderValue<=0||
     !Number.isSafeInteger(evidence.trackedPlayers)||evidence.trackedPlayers<=0||
     !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
     !Array.isArray(evidence.leaders)||!evidence.leaders.length||
     evidence.leaders.length>evidence.trackedPlayers||evidence.leaders.length>3)return false;
  const seen=new Set();
  for(const leader of evidence.leaders){
   if(!isRecord(leader)||!validPlayerId(leader.playerId)||!text(leader.playerName)||
      !text(leader.club)||leader.value!==evidence.leaderValue||
      !Number.isSafeInteger(leader.matches)||leader.matches<1||
      leader.matches>evidence.matchesAnalyzed)return false;
   const key=String(leader.playerId);
   if(seen.has(key))return false;
   seen.add(key);
  }
  return true;
 }
 function validKnockoutRating(e){
  const evidence=e.evidence;
  if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
     evidence.source!=='season.brackets.matchDetails.ratings'||
     !Number.isFinite(evidence.averageRating)||evidence.averageRating<0||evidence.averageRating>10||
     !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
     !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3)return false;
  const seen=new Set();
  for(const leader of evidence.leaders){
   if(!isRecord(leader)||!validPlayerId(leader.playerId)||!text(leader.playerName)||
      !text(leader.club)||leader.averageRating!==evidence.averageRating||
      !Number.isSafeInteger(leader.ratingSampleSize)||leader.ratingSampleSize<2||
      !Number.isSafeInteger(leader.matches)||leader.matches<1||
      leader.matches>evidence.matchesAnalyzed)return false;
   const key=String(leader.playerId);
   if(seen.has(key))return false;
   seen.add(key);
  }
  return true;
 }
 function validKnockoutElite(e){
  const evidence=e.evidence;
  if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
     evidence.source!=='season.brackets.matchDetails'||
     evidence.minimumAppearances!==2||
     !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3)return false;
  const seen=new Set();
  for(const leader of evidence.leaders){
   if(!isRecord(leader)||!validPlayerId(leader.playerId)||!text(leader.playerName)||
      !text(leader.club)||!Number.isSafeInteger(leader.matches)||leader.matches<evidence.minimumAppearances||
      !Number.isSafeInteger(leader.goalContributions)||leader.goalContributions<0||
      !((leader.goalContributions>0)||(Number.isFinite(leader.averageRating)&&leader.averageRating>=7.5&&leader.averageRating<=10)))return false;
   const key=String(leader.playerId);
   if(seen.has(key))return false;
   seen.add(key);
  }
  return true;
 }
 function validKnockoutTraitSpotlight(e){
  const evidence=e.evidence;
  if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
     evidence.source!=='season.brackets.matchDetails'||
     evidence.minimumRecordedTraitEvents!==2||
     !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
     !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3)return false;
  const seen=new Set();
  for(const leader of evidence.leaders){
   if(!isRecord(leader)||!validPlayerId(leader.playerId)||!text(leader.playerName)||
      !text(leader.club)||!Number.isSafeInteger(leader.traitHighlights)||leader.traitHighlights<0||
      !Number.isSafeInteger(leader.traitGoals)||leader.traitGoals<0||
      leader.traitHighlights+leader.traitGoals<evidence.minimumRecordedTraitEvents||
      !isRecord(leader.traitEventCounts)||!isRecord(leader.traitGoalCounts)||
      !Array.isArray(leader.traitEventSamples)||leader.traitEventSamples.length>6)return false;
   const key=String(leader.playerId);
   if(seen.has(key))return false;
   seen.add(key);
   for(const sample of leader.traitEventSamples){
    if(!isRecord(sample)||!text(sample.matchId)||!text(sample.round)||
       !['trait','goal'].includes(sample.eventType)||
       (sample.traitName!==null&&sample.traitName!==undefined&&!text(sample.traitName)))return false;
   }
  }
  return true;
 }
 function generate(events){
  const out=[];
  for(const e of Array.isArray(events)?events:[]){
   if(!validEvent(e)) continue;
   const copy=templates[e.type](e);
   if(!copy||!text(copy.headline)||!text(copy.body)) continue;
   out.push({
    id:'news:'+e.id,sourceEventId:e.id,type:e.type,
    priority:e.priority==='high'?'high':'normal',
    headline:text(copy.headline),body:text(copy.body),
    competition:text(e.competition)||'Chưa rõ giải',
    round:text(e.round),
    matchId:typeof e.matchId==='string'&&e.matchId.trim()?e.matchId:null,
    status:'DRAFT'
   });
  }
  return out;
 }
 const api=Object.freeze({generate,validEvent});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTNewsroom=api;
})(typeof globalThis!=='undefined'?globalThis:this);
