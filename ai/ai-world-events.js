/* FOOTMOT AI World Events
 * Deterministic event extraction from completed match records.
 * Read-only: no match, player, club, or season data is changed.
 */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 function hasScore(v){return v!==null&&v!==undefined&&!(typeof v==='string'&&!v.trim())&&Number.isInteger(Number(v))&&Number(v)>=0;}
 function detect(snapshot){
  const season=snapshot&&snapshot.season&&typeof snapshot.season==='object'?snapshot.season:{};
  const matches=arr(season.matchHistory);
  const out=[];
  for(const m of matches){
   if(!m||typeof m!=='object'||!m.id||!m.home||!m.away||!hasScore(m.scoreHome)||!hasScore(m.scoreAway)) continue;
   const home=Number(m.scoreHome),away=Number(m.scoreAway);
   const winner=home===away?'draw':home>away?m.home:m.away;
   const base={matchId:String(m.id),competition:String(m.competition||'Chưa rõ giải'),round:String(m.round||''),home:String(m.home),away:String(m.away),scoreHome:home,scoreAway:away};
   out.push({id:'match:'+m.id+':result',type:'match_result',priority:'normal',title:home===away?'Hai đội chia điểm':winner+' giành chiến thắng',summary:m.home+' '+home+'–'+away+' '+m.away+' · '+base.competition+(base.round?' · '+base.round:''),...base});
   const events=arr(m.events);
   const reds=events.filter(e=>e&&e.type==='red');
   if(reds.length) out.push({id:'match:'+m.id+':red-cards',type:'red_card',priority:'high',title:'Trận đấu có thẻ đỏ',summary:reds.length+' thẻ đỏ được ghi nhận trong trận '+m.home+' – '+m.away+'.',count:reds.length,...base});
   const goals=events.filter(e=>e&&e.type==='goal');
   const scorerCounts=new Map();
   for(const g of goals){const rawKey=g?.scorerId||g?.scorer;if(rawKey){const key=String(rawKey),current=scorerCounts.get(key)||{count:0,name:g.scorer||'Cầu thủ không rõ'};current.count++;scorerCounts.set(key,current);}}
   for(const [key,v] of scorerCounts) if(v.count>=3) out.push({id:'match:'+m.id+':hat-trick:'+key,type:'hat_trick',priority:'high',title:'Hat-trick trong trận',summary:v.name+' ghi '+v.count+' bàn cho '+(goals.find(g=>String(g?.scorerId||g?.scorer||'')===key)?.team||'đội bóng')+'.',playerId:String(key),goals:v.count,...base});
   if(home+away>=5) out.push({id:'match:'+m.id+':high-scoring',type:'high_scoring',priority:'normal',title:'Trận đấu nhiều bàn thắng',summary:'Có '+(home+away)+' bàn thắng được ghi trong '+m.home+' – '+m.away+'.',totalGoals:home+away,...base});
  }
  return out.reverse();
 }
 const api=Object.freeze({detect});
 if(typeof module!=='undefined'&&module.exports) module.exports=api;
 root.FOOTMOTWorldEvents=api;
})(typeof globalThis!=='undefined'?globalThis:this);
