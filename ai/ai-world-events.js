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
   const events=arr(m.events).filter(isRecord);
   const reds=events.filter(e=>e.type==='red');
   if(reds.length)out.push({id:'match:'+matchId+':red-cards',type:'red_card',priority:'high',title:'Trận đấu có thẻ đỏ',summary:reds.length+' thẻ đỏ được ghi nhận trong trận '+home+' – '+away+'.',count:reds.length,...base});
   const goals=events.filter(e=>e.type==='goal');
   const scorerCounts=new Map();
   for(const g of goals){
    const identity=playerIdentity(g,true);
    if(identity){
     const current=scorerCounts.get(identity.key)||{count:0,name:clean(g.scorer)||clean(g.player)||'Cầu thủ không rõ',playerId:identity.id};
     current.count++;scorerCounts.set(identity.key,current);
    }
   }
   for(const [key,v] of scorerCounts)if(v.count>=3){
    const firstGoal=goals.find(g=>playerIdentity(g,true)?.key===key);
    const team=clean(firstGoal?.team)||'đội bóng';
    out.push({id:'match:'+matchId+':hat-trick:'+stableHash(key),type:'hat_trick',priority:'high',title:'Hat-trick trong trận',summary:v.name+' ghi '+v.count+' bàn cho '+team+'.',playerId:v.playerId,playerName:v.name,goals:v.count,...base});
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
  return out.reverse();
 }
 const api=Object.freeze({detect});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldEvents=api;
})(typeof globalThis!=='undefined'?globalThis:this);
