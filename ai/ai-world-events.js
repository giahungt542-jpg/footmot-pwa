/* FOOTMOT AI World Events
 * Deterministic event extraction from saved league and knockout match records.
 * Read-only: no match, player, club, or season data is changed.
 */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const isRecord=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const clean=v=>typeof v==='string'?v.trim():'';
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
   const playerKey=(event,idField,nameField)=>{
    const raw=event?.[idField];
    if(typeof raw==='string'&&raw.trim())return raw.trim();
    if(typeof raw==='number'&&Number.isSafeInteger(raw))return String(raw);
    return clean(event?.[nameField]);
   };
   const scorerCounts=new Map(),assistCounts=new Map();
   for(const g of goals){
    const scorerKey=playerKey(g,'scorerId','scorer');
    if(scorerKey){
     const current=scorerCounts.get(scorerKey)||{
      count:0,name:clean(g.scorer)||'Cầu thủ không rõ',
      playerId:(typeof g.scorerId==='number'||typeof g.scorerId==='string')?g.scorerId:scorerKey,
      team:clean(g.team)||'đội bóng'
     };
     current.count++;scorerCounts.set(scorerKey,current);
    }
    const rawAssistId=g.assistId;
    const assistKey=typeof rawAssistId==='string'&&rawAssistId.trim()
     ?rawAssistId.trim():typeof rawAssistId==='number'&&Number.isSafeInteger(rawAssistId)
      ?String(rawAssistId):'';
    if(assistKey){
     const current=assistCounts.get(assistKey)||{
      count:0,name:clean(g.assist)||'Cầu thủ không rõ',
      playerId:rawAssistId
     };
     current.count++;assistCounts.set(assistKey,current);
    }
   }
   for(const [key,v] of scorerCounts){
    if(v.count===2){
     out.push({
      id:'match:'+matchId+':brace:'+key,type:'brace',priority:'normal',
      title:v.name+' lập cú đúp',summary:v.name+' ghi cú đúp ('+v.count+' bàn) cho '+v.team+'.',
      playerId:v.playerId,playerName:v.name,goals:v.count,...base
     });
    }else if(v.count>=3){
     out.push({
      id:'match:'+matchId+':hat-trick:'+key,type:'hat_trick',priority:'high',
      title:'Hat-trick trong trận',summary:v.name+' ghi '+v.count+' bàn cho '+v.team+'.',
      playerId:v.playerId,playerName:v.name,goals:v.count,...base
     });
    }
   }
   for(const [key,v] of assistCounts)if(v.count>=2){
    out.push({
     id:'match:'+matchId+':multi-assist:'+key,type:'multi_assist',
     priority:v.count>=3?'high':'normal',
     title:v.name+' có nhiều pha kiến tạo',
     summary:v.name+' thực hiện '+v.count+' pha kiến tạo trong trận '+home+' – '+away+'.',
     playerId:v.playerId,playerName:v.name,assists:v.count,...base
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
