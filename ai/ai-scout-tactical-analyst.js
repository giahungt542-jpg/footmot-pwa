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
 const POS=['GK','CB','LB','RB','LWB','RWB','CDM','CM','CAM','LM','RM','LW','RW','ST','CF','SS'];
 function create(snapshot){
  snapshot=snapshot&&typeof snapshot==='object'?snapshot:{};
  const players=arr(snapshot.players).filter(p=>p&&typeof p==='object'&&!Array.isArray(p));
  const clubs=arr(snapshot.clubs).filter(c=>c&&typeof c==='object'&&!Array.isArray(c));
  const season=snapshot.season&&typeof snapshot.season==='object'&&!Array.isArray(snapshot.season)?snapshot.season:{};
  const stats=season.playerSeasonStats&&typeof season.playerSeasonStats==='object'&&!Array.isArray(season.playerSeasonStats)?season.playerSeasonStats:{};
  const matches=arr(season.matchHistory).filter(m=>m&&typeof m==='object'&&!Array.isArray(m));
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
  return Object.freeze({scout,clubTactics,compareTactics,counts:{players:players.length,clubs:clubs.length,matches:matches.length,ambiguousPlayerIds:ambiguousPlayerIds.size}});
 }
 const api=Object.freeze({create});if(typeof module!=='undefined'&&module.exports)module.exports=api;root.FOOTMOTScoutTactics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
