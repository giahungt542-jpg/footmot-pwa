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
  hat_trick:e=>{
   const scorer=typeof e.playerName==='string'&&e.playerName.trim()?e.playerName.trim():
    (typeof e.summary==='string'&&e.summary.includes(' ghi ')?e.summary.split(' ghi ')[0]:'Cầu thủ');
   const summary=typeof e.summary==='string'?e.summary.trim():'';
   return {headline:scorer+' lập hat-trick',body:(summary||scorer+' ghi ít nhất ba bàn trong trận đấu.')+' Tình huống được ghi nhận trong dữ liệu trận đấu.'};
  },
  brace:e=>{
   const scorer=text(e.playerName)||'Cầu thủ';
   return {headline:scorer+' lập cú đúp',body:text(e.summary)+' Thành tích được ghi nhận trong dữ liệu trận đấu.'};
  },
  multi_assist:e=>{
   const creator=text(e.playerName)||'Cầu thủ';
   return {headline:creator+' tỏa sáng với nhiều pha kiến tạo',body:text(e.summary)+' Thống kê được trích từ sự kiện trận đấu đã lưu.'};
  },
  high_scoring:e=>({headline:'Trận đấu nhiều bàn thắng giữa '+e.home+' và '+e.away,body:e.summary}),
  league_pulse:e=>({headline:e.title,body:e.summary}),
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
  knockout_trait_spotlight:e=>({headline:e.title,body:e.summary}),
  knockout_elite_performance:e=>({headline:e.title,body:e.summary})
 });
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const text=v=>typeof v==='string'?v.trim():'';
 const score=v=>Number.isInteger(v)&&v>=0;
 function validEvent(e){
  if(!isRecord(e)||typeof e.id!=='string'||!e.id.trim()||
     !Object.prototype.hasOwnProperty.call(templates,e.type)) return false;
  if(e.type==='match_result') return !!text(e.home)&&!!text(e.away)&&score(e.scoreHome)&&score(e.scoreAway);
  if(e.type==='red_card'||e.type==='high_scoring') return !!text(e.home)&&!!text(e.away)&&!!text(e.summary);
  if(e.type==='hat_trick') return !!text(e.summary)||!!text(e.playerName);
  if(e.type==='brace'||e.type==='multi_assist'){
   return !!text(e.playerName)&&!!text(e.summary)&&Number.isSafeInteger(e.type==='brace'?e.goals:e.assists)&&
    (e.type==='brace'?e.goals:e.assists)>=2&&!!text(e.matchId)&&!!text(e.competition);
  }
  if(['league_pulse','winning_streak','unbeaten_run','clean_sheet_run','form_rise','form_drop','player_rising','player_falling'].includes(e.type)){
   return !!text(e.title)&&!!text(e.summary)&&isRecord(e.evidence)&&
    ['season.standings','season.matchHistory','season.playerSeasonStats.ratings'].includes(e.evidence.source);
  }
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
  const knockoutLeaderboardFields={
   knockout_top_scorer:'goals',
   knockout_top_assist:'assists',
   knockout_player_impact:'goalContributions'
  };
  if(Object.prototype.hasOwnProperty.call(knockoutLeaderboardFields,e.type)){
   const evidence=e.evidence,field=knockoutLeaderboardFields[e.type];
   if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
      evidence.source!=='season.brackets.matchDetails'||evidence.competition!==e.competition||
      evidence.statistic!==field||!Number.isSafeInteger(evidence.leaderValue)||evidence.leaderValue<=0||
      !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
      !Number.isSafeInteger(evidence.trackedPlayers)||evidence.trackedPlayers<=0||
      !Array.isArray(evidence.leaders)||!evidence.leaders.length||
      evidence.leaders.length>evidence.trackedPlayers) return false;
   const seen=new Set();
   for(const leader of evidence.leaders){
    if(!isRecord(leader)||
       !((typeof leader.playerId==='string'&&!!leader.playerId.trim())||
         (typeof leader.playerId==='number'&&Number.isSafeInteger(leader.playerId)))||
       !text(leader.playerName)||!text(leader.club)||
       leader.value!==evidence.leaderValue||
       !Number.isSafeInteger(leader.matches)||leader.matches<=0) return false;
    const key=String(leader.playerId);
    if(seen.has(key))return false;
    seen.add(key);
   }
   return true;
  }
  if(e.type==='knockout_top_rated'){
   const evidence=e.evidence;
   if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
      evidence.source!=='season.brackets.matchDetails.ratings'||evidence.competition!==e.competition||
      typeof evidence.averageRating!=='number'||!Number.isFinite(evidence.averageRating)||
      evidence.averageRating<0||evidence.averageRating>10||
      !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
      !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3) return false;
   const seen=new Set();
   for(const leader of evidence.leaders){
    if(!isRecord(leader)||
       !((typeof leader.playerId==='string'&&!!leader.playerId.trim())||
         (typeof leader.playerId==='number'&&Number.isSafeInteger(leader.playerId)))||
       !text(leader.playerName)||!text(leader.club)||
       leader.averageRating!==undefined&&
        (typeof leader.averageRating!=='number'||!Number.isFinite(leader.averageRating)||leader.averageRating<0||leader.averageRating>10)||
       !Number.isSafeInteger(leader.matches)||leader.matches<=0||
       !Number.isSafeInteger(leader.ratingSampleSize)||leader.ratingSampleSize<2) return false;
    const key=String(leader.playerId);
    if(seen.has(key))return false;
    seen.add(key);
   }
   return true;
  }
  if(e.type==='knockout_trait_spotlight'){
   const evidence=e.evidence;
   if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
      evidence.source!=='season.brackets.matchDetails.traits'||evidence.competition!==e.competition||
      !Number.isSafeInteger(evidence.minimumRecordedTraitEvents)||evidence.minimumRecordedTraitEvents<2||
      !Number.isSafeInteger(evidence.matchesAnalyzed)||evidence.matchesAnalyzed<=0||
      !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3) return false;
   const seen=new Set();
   for(const leader of evidence.leaders){
    if(!isRecord(leader)||
       !((typeof leader.playerId==='string'&&!!leader.playerId.trim())||
         (typeof leader.playerId==='number'&&Number.isSafeInteger(leader.playerId)))||
       !text(leader.playerName)||!text(leader.club)||
       !Number.isSafeInteger(leader.traitHighlights)||leader.traitHighlights<0||
       !Number.isSafeInteger(leader.traitGoals)||leader.traitGoals<0||
       leader.traitHighlights+leader.traitGoals<evidence.minimumRecordedTraitEvents||
       !Number.isSafeInteger(leader.matches)||leader.matches<=0||
       !Array.isArray(leader.rounds)) return false;
    const key=String(leader.playerId);
    if(seen.has(key))return false;
    seen.add(key);
   }
   return true;
  }
  if(e.type==='knockout_elite_performance'){
   const evidence=e.evidence;
   if(!text(e.title)||!text(e.summary)||!text(e.competition)||!isRecord(evidence)||
      evidence.source!=='season.brackets.matchDetails'||evidence.competition!==e.competition||
      !Number.isSafeInteger(evidence.minimumAppearances)||evidence.minimumAppearances<2||
      !Array.isArray(evidence.leaders)||!evidence.leaders.length||evidence.leaders.length>3) return false;
   const seen=new Set();
   for(const leader of evidence.leaders){
    if(!isRecord(leader)||
       !((typeof leader.playerId==='string'&&!!leader.playerId.trim())||
         (typeof leader.playerId==='number'&&Number.isSafeInteger(leader.playerId)))||
       !text(leader.playerName)||
       !Number.isSafeInteger(leader.matches)||leader.matches<evidence.minimumAppearances||
       !Number.isSafeInteger(leader.goals)||leader.goals<0||
       !Number.isSafeInteger(leader.assists)||leader.assists<0||
       leader.goalContributions!==undefined&&leader.goalContributions!==leader.goals+leader.assists||
       leader.averageRating!==null&&leader.averageRating!==undefined&&
        (typeof leader.averageRating!=='number'||!Number.isFinite(leader.averageRating)||leader.averageRating<0||leader.averageRating>10)||
       !(leader.goals+leader.assists>0||(typeof leader.averageRating==='number'&&leader.averageRating>=7.5))||
       !Array.isArray(leader.rounds)) return false;
    const key=String(leader.playerId);
    if(seen.has(key))return false;
    seen.add(key);
   }
   return true;
  }
  return false;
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
