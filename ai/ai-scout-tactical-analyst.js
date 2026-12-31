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
  snapshot=snapshot&&typeof snapshot==='object'?snapshot:{};const players=arr(snapshot.players).filter(p=>p&&typeof p==='object'),clubs=arr(snapshot.clubs).filter(c=>c&&typeof c==='object'),season=snapshot.season&&typeof snapshot.season==='object'?snapshot.season:{},stats=season.playerSeasonStats&&typeof season.playerSeasonStats==='object'?season.playerSeasonStats:{},matches=arr(season.matchHistory).filter(m=>m&&typeof m==='object');
  const rating=p=>{const a=arr((stats[p.id]||{}).ratings).map(n).filter(v=>v!==null);return {average:avg(a),count:a.length};};
  function scout(options={}){
   const maxAge=n(options.maxAge)??23,minRating=n(options.minRating)??7,minMatches=n(options.minMatches)??5,position=String(options.position||'').toUpperCase();
   return players.map(p=>{const q=rating(p),st=stats[p.id]||{};return {id:p.id,name:p.name,club:p.club,position:p.position,age:n(p.age),ovr:n(p.ovr),averageRating:r(q.average),ratingSampleSize:q.count,matches:n(st.matches),goals:n(st.goals),assists:n(st.assists)};})
    .filter(p=>p.age!==null&&p.age<=maxAge&&p.averageRating!==null&&p.ratingSampleSize>=minMatches&&p.averageRating>=minRating&&(!position||String(p.position).split('/').includes(position)))
    .sort((a,b)=>b.averageRating-a.averageRating||b.ovr-a.ovr)
    .map((p,i)=>({rank:i+1,...p,interpretation:'Ứng viên trẻ có rating trung bình tốt trong mẫu trận hiện có; không phải dự báo tiềm năng.'}));
  }
  function clubTactics(name){
   const club=clubs.find(c=>c.name===name);if(!club)return null;
   const rows=matches.filter(m=>m.home===name||m.away===name).map(m=>{const home=m.home===name,side=home?'home':'away',opp=home?'away':'home',gf=n(home?m.scoreHome:m.scoreAway),ga=n(home?m.scoreAway:m.scoreHome),tactic=m.tactics?.[side]||null;return {id:m.id,competition:m.competition,round:m.round,tactic,gf,ga,result:gf===null||ga===null?'unknown':gf>ga?'W':gf<ga?'L':'D'};}).filter(x=>x.tactic);
   const grouped={};for(const x of rows){const g=grouped[x.tactic]||(grouped[x.tactic]={tactic:x.tactic,matches:0,resultMatches:0,scoredMatches:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0});g.matches++;if(x.result!=='unknown'){g.resultMatches++;if(x.result==='W')g.wins++;if(x.result==='D')g.draws++;if(x.result==='L')g.losses++;}if(x.gf!==null&&x.ga!==null){g.scoredMatches++;g.goalsFor+=x.gf;g.goalsAgainst+=x.ga;}}
   const tactics=Object.values(grouped).map(g=>({...g,goalDifference:g.scoredMatches?g.goalsFor-g.goalsAgainst:null,goalsFor:g.scoredMatches?g.goalsFor:null,goalsAgainst:g.scoredMatches?g.goalsAgainst:null,points:g.wins*3+g.draws,pointsPerMatch:g.resultMatches?r((g.wins*3+g.draws)/g.resultMatches):null})).sort((a,b)=>b.matches-a.matches);
   const positions={};for(const p of players.filter(x=>x.club===name)){for(const pos of String(p.position||'').split('/'))positions[pos]=(positions[pos]||0)+1;}
   const firstChoice=POS.map(pos=>({position:pos,count:positions[pos]||0})).filter(x=>x.count).sort((a,b)=>b.count-a.count);
   return {club:name,currentTactic:club.tactic||null,matchSample:rows.length,tactics,positionTags:firstChoice,warning:'Vị trí là các nhãn đa năng trong hồ sơ cầu thủ, không phải đội hình xuất phát. Thống kê chiến thuật chỉ mô tả các trận đã lưu; không chứng minh quan hệ nhân quả.'};
  }
  function compareTactics(name){const x=clubTactics(name);return x?x.tactics:[];}
  return Object.freeze({scout,clubTactics,compareTactics,counts:{players:players.length,clubs:clubs.length,matches:matches.length}});
 }
 const api=Object.freeze({create});if(typeof module!=='undefined'&&module.exports)module.exports=api;root.FOOTMOTScoutTactics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
