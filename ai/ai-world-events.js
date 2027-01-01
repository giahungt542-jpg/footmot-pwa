/* FOOTMOT AI World Events
 * Deterministic event extraction from saved league and knockout match records.
 * Read-only: no match, player, club, or season data is changed.
 */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const clean=v=>typeof v==='string'?v.trim():'';
 const stableHash=value=>{
  const input=String(value);let hash=2166136261;
  for(let i=0;i<input.length;i++){hash^=input.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return (hash>>>0).toString(16).padStart(8,'0');
 };
 function playerIdentity(event,preferScorer=false){
  const raw=preferScorer?(event.scorerId??event.playerId):(event.playerId??event.scorerId);
  if(typeof raw==='string'&&raw.trim()){
   // Synthetic match fillers are not real player profiles and must not create
   // individual milestones or trait headlines in AI World.
   if(raw.trim().startsWith('gen-'))return null;
   return {key:'id:'+raw,id:raw};
  }
  if(typeof raw==='number'&&Number.isSafeInteger(raw)){
   return {key:'id:'+String(raw),id:raw};
  }
  const name=preferScorer?(clean(event.scorer)||clean(event.player)||clean(event.playerName)):
   (clean(event.player)||clean(event.scorer)||clean(event.playerName));
  return name?{key:'name:'+name,id:null}:null;
 }
 function hasScore(v){
  if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return false;
  if(typeof v!=='number'&&typeof v!=='string')return false;
  const n=Number(v);return Number.isInteger(n)&&n>=0;
 }
 function collectMatches(season){
  const out=[];
  for(const match of arr(season.matchHistory))out.push({match,competitionFallback:'',roundFallback:''});
  const stages=[['qf','Tứ kết'],['sf','Bán kết'],['final','Chung kết']];
  for(const [competition,bracket] of Object.entries(isRecord(season.brackets)?season.brackets:{})){
   if(!isRecord(bracket))continue;
   for(const [round,stageLabel] of stages){
    const nodes=round==='final'?(bracket.final?[bracket.final]:[]):arr(bracket[round]);
    nodes.forEach((node,index)=>{
     if(!isRecord(node))return;
     const details=Array.isArray(node.legs)&&node.legs.length
      ?node.legs.filter(isRecord)
      :isRecord(node.detail)?[node.detail]:[];
     details.forEach((detail,legIndex)=>{
      const legLabel=details.length>1?stageLabel+' · '+(legIndex===0?'Lượt đi':'Lượt về'):stageLabel;
      out.push({match:detail,competitionFallback:competition,roundFallback:legLabel,bracketIndex:index});
     });
    });
   }
  }
  return out;
 }
 function stablePlayerId(raw){
  if(typeof raw==='string'&&raw.trim()&&!raw.trim().startsWith('gen-')){
   const id=raw.trim();return {key:'id:'+id,id};
  }
  if(typeof raw==='number'&&Number.isSafeInteger(raw))return {key:'id:'+String(raw),id:raw};
  return null;
 }
 function validEventMinute(value){
  if(value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const raw=String(value).trim();
  const stoppage=raw.match(/^(\d{1,3})\s*\+\s*(\d{1,2})$/);
  const minute=stoppage?Number(stoppage[1])+Number(stoppage[2]):Number(raw);
  return Number.isSafeInteger(minute)&&minute>=0&&minute<=130?minute:null;
 }
 function buildSubstituteEvidence(match,base,snapshotPlayers){
  const events=arr(match.events).filter(isRecord);
  const substitutions=events.filter(event=>event.type==='substitution');
  if(!substitutions.length)return {impacts:[],appearances:[]};
  const rosterCounts=new Map();
  const rosterRows=new Map();
  for(const player of arr(snapshotPlayers)){
   if(!isRecord(player))continue;
   const identity=stablePlayerId(player.id);
   if(!identity)continue;
   const count=(rosterCounts.get(identity.key)||0)+1;
   rosterCounts.set(identity.key,count);
   rosterRows.set(identity.key,player);
  }
  const appearances=[];
  const impactGroups=new Map();
  for(const sub of substitutions){
   const identity=stablePlayerId(sub.playerOnId??sub.playerId);
   const entryMinute=validEventMinute(sub.minute);
   if(!identity||entryMinute===null)continue;
   const team=clean(sub.team);
   if(!team||rosterCounts.get(identity.key)>1)continue;
   const profile=rosterCounts.get(identity.key)===1?rosterRows.get(identity.key):null;
   const playerName=clean(sub.playerOn)||clean(sub.player)||clean(profile?.name);
   if(!playerName)continue;
   const groupKey=identity.key+'|'+team;
   const exitMinutes=[];
   for(const event of events){
    if(validEventMinute(event.minute)===null||validEventMinute(event.minute)<entryMinute)continue;
    if(clean(event.team)!==team&&team)continue;
    if(event.type==='substitution'&&String(event.playerOffId??'')===String(identity.id)){
     exitMinutes.push(validEventMinute(event.minute));
    }
    if((event.type==='injury'||event.type==='red')&&
       String(event.playerId??event.scorerId??'')===String(identity.id)){
     exitMinutes.push(validEventMinute(event.minute));
    }
   }
   const exitMinute=exitMinutes.length?Math.min(...exitMinutes):Infinity;
   const appearance={
    identity,groupKey,team,playerName,entryMinute,exitMinute,
    age:Number.isSafeInteger(Number(profile?.age))?Number(profile.age):null,
    profileUnique:rosterCounts.get(identity.key)===1
   };
   appearances.push(appearance);
   const current=impactGroups.get(groupKey)||{
    ...appearance,goals:0,assists:0,contributionMinutes:[],contributionKeys:[],contributionTypes:[]
   };
   // Multiple substitute rows for one ID/team are retained as separate intervals;
   // the earliest entry and each eligible action form one evidence-backed record.
   current.entryMinute=Math.min(current.entryMinute,entryMinute);
   current.exitMinute=Math.min(current.exitMinute,exitMinute);
   if(!current.age&&appearance.age)current.age=appearance.age;
   impactGroups.set(groupKey,current);
  }

  const goalEvents=events.filter(event=>event.type==='goal');
  for(const group of impactGroups.values()){
   const intervals=appearances.filter(item=>item.groupKey===group.groupKey);
   for(const goal of goalEvents){
    const minute=validEventMinute(goal.minute);
    if(minute===null)continue;
    const goalTeam=clean(goal.team);
    if(group.team&&goalTeam&&group.team!==goalTeam)continue;
    const activeAtMinute=intervals.some(item=>
     minute>=item.entryMinute&&minute<item.exitMinute
    );
    if(!activeAtMinute)continue;
    const scorer=stablePlayerId(goal.scorerId??goal.playerId);
    const assister=stablePlayerId(goal.assistId);
    if(scorer&&scorer.key===group.identity.key){
     group.goals++;
     group.contributionMinutes.push(minute);
     group.contributionKeys.push('goal:'+minute+':'+String(goal.team||''));
     group.contributionTypes.push('goal');
    }else if(assister&&assister.key===group.identity.key){
     group.assists++;
     group.contributionMinutes.push(minute);
     group.contributionKeys.push('assist:'+minute+':'+String(goal.team||''));
     group.contributionTypes.push('assist');
    }
   }
  }
  const impacts=[];
  for(const group of impactGroups.values()){
   const goalContributions=group.goals+group.assists;
   if(!goalContributions)continue;
   const young=group.profileUnique&&group.age!==null&&group.age>=16&&group.age<=21;
   const subject=group.playerName;
   const actionLabel=group.goals+' bàn, '+group.assists+' kiến tạo';
   impacts.push({
    id:'match:'+base.matchId+':substitute-impact:'+stableHash(group.groupKey),
    type:young?'young_substitute_impact':'substitute_impact',
    priority:goalContributions>=2?'high':'normal',
    title:young?subject+' tạo dấu ấn khi vào sân từ ghế dự bị':'Cầu thủ dự bị tạo khác biệt',
    summary:subject+' vào sân từ phút '+group.entryMinute+' và đóng góp '+goalContributions+
     ' lần trực tiếp vào bàn thắng ('+actionLabel+')'+(group.team?' cho '+group.team:'')+
     ' trong trận '+base.home+' – '+base.away+'.',
    playerId:group.identity.id,playerName:subject,age:young?group.age:null,
    team:group.team,substitutionMinute:group.entryMinute,
    goals:group.goals,assists:group.assists,goalContributions,
    evidence:{
     source:'match.events',matchId:base.matchId,
     substitutionMinute:group.entryMinute,playerId:group.identity.id,
     age:young?group.age:null,
     goals:group.goals,assists:group.assists,goalContributions,
     contributionMinutes:[...group.contributionMinutes],
     contributionTypes:[...group.contributionTypes]
    },
    ...base
   });
  }
  return {impacts,appearances};
 }
 function detect(snapshot){
  const season=isRecord(snapshot?.season)?snapshot.season:{};
  const records=collectMatches(season);
  const idCounts=new Map();
  for(const row of records){
   const match=row.match;
   if(!isRecord(match)||typeof match.id!=='string'||!match.id.trim())continue;
   const id=match.id.trim();idCounts.set(id,(idCounts.get(id)||0)+1);
  }
  const duplicateIds=new Set([...idCounts].filter(([,count])=>count>1).map(([id])=>id));
  const out=[];
  const seasonSubstitutes=new Map();
  for(const row of records){
   const m=row.match;
   if(!isRecord(m)||typeof m.id!=='string'||!m.id.trim())continue;
   const matchId=m.id.trim();
   // If an ID is ambiguous across league history or bracket records, suppress every copy.
   if(duplicateIds.has(matchId))continue;
   const home=clean(m.home),away=clean(m.away);
   if(!home||!away||home===away||!hasScore(m.scoreHome)||!hasScore(m.scoreAway))continue;
   const scoreHome=Number(m.scoreHome),scoreAway=Number(m.scoreAway);
   const winner=scoreHome===scoreAway?'draw':scoreHome>scoreAway?home:away;
   const competition=clean(m.competition)||clean(row.competitionFallback)||'Chưa rõ giải';
   const round=clean(m.round)||clean(row.roundFallback);
   const base={matchId,competition,round,home,away,scoreHome,scoreAway};
   out.push({id:'match:'+matchId+':result',type:'match_result',priority:'normal',title:scoreHome===scoreAway?'Hai đội chia điểm':winner+' giành chiến thắng',summary:home+' '+scoreHome+'–'+scoreAway+' '+away+' · '+competition+(round?' · '+round:''),...base});
   const substituteEvidence=buildSubstituteEvidence(m,base,snapshot?.players);
   for(const impact of substituteEvidence.impacts)out.push(impact);
   const matchAppearanceKeys=new Set();
   for(const appearance of substituteEvidence.appearances){
    const key=appearance.identity.key;
    if(matchAppearanceKeys.has(key))continue;
    matchAppearanceKeys.add(key);
    const current=seasonSubstitutes.get(key)||{
     playerId:appearance.identity.id,playerName:appearance.playerName,
     substitutionAppearances:0,matchIds:new Set(),contributionMatchIds:new Set(),
     goals:0,assists:0
    };
    current.substitutionAppearances++;
    current.matchIds.add(base.matchId);
    const impact=substituteEvidence.impacts.find(item=>
     String(item.playerId)===String(appearance.identity.id)&&item.team===appearance.team
    );
    if(impact){
     current.contributionMatchIds.add(base.matchId);
     current.goals+=impact.goals;
     current.assists+=impact.assists;
    }
    if(!current.playerName&&appearance.playerName)current.playerName=appearance.playerName;
    seasonSubstitutes.set(key,current);
   }
   const events=arr(m.events).filter(isRecord);
   const reds=events.filter(e=>e.type==='red');
   if(reds.length)out.push({id:'match:'+matchId+':red-cards',type:'red_card',priority:'high',title:'Trận đấu có thẻ đỏ',summary:reds.length+' thẻ đỏ được ghi nhận trong trận '+home+' – '+away+'.',count:reds.length,...base});
   const goals=events.filter(e=>e.type==='goal');
   const scorerCounts=new Map(),assistCounts=new Map();
   for(const g of goals){
    const identity=playerIdentity(g,true);
    if(identity){
     const current=scorerCounts.get(identity.key)||{count:0,name:clean(g.scorer)||clean(g.player)||'Cầu thủ không rõ',playerId:identity.id,team:clean(g.team)||'đội bóng'};
     current.count++;scorerCounts.set(identity.key,current);
    }
    const rawAssistId=g.assistId;
    const assistKey=typeof rawAssistId==='string'&&rawAssistId.trim()&&!rawAssistId.trim().startsWith('gen-')
     ?rawAssistId.trim():typeof rawAssistId==='number'&&Number.isSafeInteger(rawAssistId)?String(rawAssistId):'';
    if(assistKey){
     const current=assistCounts.get(assistKey)||{count:0,name:clean(g.assist)||'Cầu thủ không rõ',playerId:rawAssistId};
     current.count++;assistCounts.set(assistKey,current);
    }
   }
   for(const [key,v] of scorerCounts){
    if(v.count===2){
     out.push({id:'match:'+matchId+':brace:'+stableHash(key),type:'brace',priority:'normal',
      title:v.name+' lập cú đúp',summary:v.name+' ghi cú đúp ('+v.count+' bàn) cho '+v.team+'.',
      playerId:v.playerId,playerName:v.name,goals:v.count,...base});
    }else if(v.count>=3){
     out.push({id:'match:'+matchId+':hat-trick:'+stableHash(key),type:'hat_trick',priority:'high',
      title:'Hat-trick trong trận',summary:v.name+' ghi '+v.count+' bàn cho '+v.team+'.',
      playerId:v.playerId,playerName:v.name,goals:v.count,...base});
    }
   }
   for(const [key,v] of assistCounts)if(v.count>=2){
    out.push({id:'match:'+matchId+':multi-assist:'+stableHash(key),type:'multi_assist',
     priority:v.count>=3?'high':'normal',title:v.name+' có nhiều pha kiến tạo',
     summary:v.name+' thực hiện '+v.count+' pha kiến tạo trong trận '+home+' – '+away+'.',
     playerId:v.playerId,playerName:v.name,assists:v.count,...base});
   }

   // Trait được ghi nhận từ event highlight hoặc bàn thắng có metadata trait.
   const traitGroups=new Map();
   for(const event of events){
    if(event.type!=='trait'&&event.type!=='goal')continue;
    const traitName=clean(event.traitName),description=clean(event.traitDesc);
    if(!traitName||!description)continue;
    const playerName=clean(event.player)||clean(event.scorer)||clean(event.playerName);
    if(!playerName)continue;
    const identity=playerIdentity(event,false);
    if(!identity)continue;
    const groupKey=identity.key+'|'+traitName;
    const current=traitGroups.get(groupKey)||{
     playerId:identity.id,playerName,traitName,actionKeys:new Set(),eventCount:0,descriptions:[],eventTypes:new Set()
    };
    const minute=event.minute!==null&&event.minute!==undefined&&
     (typeof event.minute==='number'||(typeof event.minute==='string'&&event.minute.trim()))&&
     Number.isFinite(Number(event.minute))?Number(event.minute):null;
    const eventId=typeof event.id==='string'&&event.id.trim()?event.id.trim():'';
    // A goal and its paired trait highlight at the same minute are one action;
    // repeated identical descriptions at different minutes remain separate actions.
    const actionKey=eventId
     ?'event:'+eventId
     :minute!==null
      ?['minute',minute,'team',clean(event.team),description].join('|')
      :['type',event.type,'team',clean(event.team),description].join('|');
    if(!current.actionKeys.has(actionKey)){
     current.actionKeys.add(actionKey);
     current.eventCount++;
    }
    if(!current.descriptions.includes(description))current.descriptions.push(description);
    current.eventTypes.add(event.type);
    traitGroups.set(groupKey,current);
   }
   for(const [key,value] of traitGroups){
    const actionCount=value.eventCount;
    if(!actionCount)continue;
    const shownDescriptions=value.descriptions.slice(0,2);
    const actionText=shownDescriptions.join(' · ');
    const extra=actionCount>shownDescriptions.length?' và '+(actionCount-shownDescriptions.length)+' tình huống khác':'';
    const summary=value.playerName+' tạo dấu ấn với trait '+value.traitName+' trong '+actionCount+' tình huống'+(round?' tại '+round:'')+': '+actionText+extra+'.';
    out.push({
     id:'match:'+matchId+':trait:'+stableHash(key),type:'trait_spotlight',priority:'normal',
     title:value.playerName+' nổi bật với trait '+value.traitName,summary,
     playerId:value.playerId,playerName:value.playerName,traitName:value.traitName,
     actionCount,matchId,competition,round,home,away,scoreHome,scoreAway,
     evidence:{source:'match.events',actionCount,eventTypes:[...value.eventTypes],descriptions:value.descriptions.slice(0,5)}
    });
   }
   if(scoreHome+scoreAway>=5)out.push({id:'match:'+matchId+':high-scoring',type:'high_scoring',priority:'normal',title:'Trận đấu nhiều bàn thắng giữa '+home+' và '+away,summary:'Có '+(scoreHome+scoreAway)+' bàn thắng được ghi trong '+home+' – '+away+'.',totalGoals:scoreHome+scoreAway,...base});
  }
  const seasonId=clean(season.seasonId)||'current';
  for(const [key,value] of seasonSubstitutes){
   const goalContributions=value.goals+value.assists;
   if(value.substitutionAppearances<3||value.contributionMatchIds.size<2||goalContributions<3)continue;
   const matchIds=[...value.matchIds];
   const contributionMatchIds=[...value.contributionMatchIds];
   out.push({
    id:'season:'+stableHash(seasonId)+':super-sub:'+stableHash(key),type:'super_sub',priority:'high',
    title:value.playerName+' nổi bật trong vai trò siêu dự bị',
    summary:value.playerName+' đã vào sân từ ghế dự bị '+value.substitutionAppearances+
     ' lần và có đóng góp trực tiếp vào bàn thắng ở '+value.contributionMatchIds.size+
     ' trận khác nhau ('+value.goals+' bàn, '+value.assists+' kiến tạo) theo dữ liệu mùa giải đã lưu.',
    playerId:value.playerId,playerName:value.playerName,seasonId,
    competition:'Mùa giải hiện tại',round:'',matchId:null,
    evidence:{
     source:'match.events',playerId:value.playerId,seasonId,
     substitutionAppearances:value.substitutionAppearances,
     matchesWithContribution:value.contributionMatchIds.size,
     goalContributions,goals:value.goals,assists:value.assists,
     matchIds,contributionMatchIds
    }
   });
  }
  return out.reverse();
 }
 const api=Object.freeze({detect});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldEvents=api;
})(typeof globalThis!=='undefined'?globalThis:this);
