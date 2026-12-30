/* FOOTMOT AI World Events
 * Deterministic event extraction from completed match records.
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
 function detect(snapshot){
  const season=isRecord(snapshot?.season)?snapshot.season:{};
  const matches=arr(season.matchHistory);
  const idCounts=new Map();
  for(const match of matches){
   if(!isRecord(match)||typeof match.id!=='string'||!match.id.trim())continue;
   const id=match.id.trim();idCounts.set(id,(idCounts.get(id)||0)+1);
  }
  const duplicateIds=new Set([...idCounts].filter(([,count])=>count>1).map(([id])=>id));
  const out=[];
  for(const m of matches){
   if(!isRecord(m)||typeof m.id!=='string'||!m.id.trim())continue;
   const matchId=m.id.trim();
   // If an ID is ambiguous, suppress every copy instead of attaching facts to an arbitrary row.
   if(duplicateIds.has(matchId))continue;
   const home=clean(m.home),away=clean(m.away);
   if(!home||!away||home===away||!hasScore(m.scoreHome)||!hasScore(m.scoreAway))continue;
   const scoreHome=Number(m.scoreHome),scoreAway=Number(m.scoreAway);
   const winner=scoreHome===scoreAway?'draw':scoreHome>scoreAway?home:away;
   const competition=clean(m.competition)||'Chưa rõ giải',round=clean(m.round);
   const base={matchId,competition,round,home,away,scoreHome,scoreAway};
   out.push({id:'match:'+matchId+':result',type:'match_result',priority:'normal',title:scoreHome===scoreAway?'Hai đội chia điểm':winner+' giành chiến thắng',summary:home+' '+scoreHome+'–'+scoreAway+' '+away+' · '+competition+(round?' · '+round:''),...base});
   const events=arr(m.events).filter(isRecord);
   const reds=events.filter(e=>e.type==='red');
   if(reds.length)out.push({id:'match:'+matchId+':red-cards',type:'red_card',priority:'high',title:'Trận đấu có thẻ đỏ',summary:reds.length+' thẻ đỏ được ghi nhận trong trận '+home+' – '+away+'.',count:reds.length,...base});
   const goals=events.filter(e=>e.type==='goal');
   const scorerCounts=new Map();
   for(const g of goals){
    const rawKey=typeof g.scorerId==='string'&&g.scorerId.trim()?g.scorerId.trim():clean(g.scorer);
    if(rawKey){
     const current=scorerCounts.get(rawKey)||{count:0,name:clean(g.scorer)||'Cầu thủ không rõ'};
     current.count++;scorerCounts.set(rawKey,current);
    }
   }
   for(const [key,v] of scorerCounts)if(v.count>=3){
    const firstGoal=goals.find(g=>(typeof g.scorerId==='string'&&g.scorerId.trim()?g.scorerId.trim():clean(g.scorer))===key);
    const team=clean(firstGoal?.team)||'đội bóng';
    out.push({id:'match:'+matchId+':hat-trick:'+key,type:'hat_trick',priority:'high',title:'Hat-trick trong trận',summary:v.name+' ghi '+v.count+' bàn cho '+team+'.',playerId:key,goals:v.count,...base});
   }
   if(scoreHome+scoreAway>=5)out.push({id:'match:'+matchId+':high-scoring',type:'high_scoring',priority:'normal',title:'Trận đấu nhiều bàn thắng giữa '+home+' và '+away,summary:'Có '+(scoreHome+scoreAway)+' bàn thắng được ghi trong '+home+' – '+away+'.',totalGoals:scoreHome+scoreAway,...base});
  }
  return out.reverse();
 }
 const api=Object.freeze({detect});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldEvents=api;
})(typeof globalThis!=='undefined'?globalThis:this);
