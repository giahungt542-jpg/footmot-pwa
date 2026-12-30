/* FOOTMOT Analytics Engine
 * Evidence-based, deterministic and read-only player/club analysis.
 * All claims are tied to fields in the supplied snapshot; missing data is disclosed.
 */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const num=v=>{if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return null;const x=Number(v);return Number.isFinite(x)?x:null;};
 const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const round=(v,n=2)=>v===null?null:Number(v.toFixed(n));
 function create(snapshot){
  snapshot=snapshot&&typeof snapshot==='object'?snapshot:{};
  const players=arr(snapshot.players).filter(p=>p&&typeof p==='object'),clubs=arr(snapshot.clubs).filter(c=>c&&typeof c==='object'),season=snapshot.season&&typeof snapshot.season==='object'?snapshot.season:{};
  const stats=season.playerSeasonStats&&typeof season.playerSeasonStats==='object'?season.playerSeasonStats:{};
  const standings=season.standings&&typeof season.standings==='object'?season.standings:{};
  const playerById=new Map(players.map(p=>[String(p.id),p]));
  function playerReport(id){
   const p=playerById.get(String(id));if(!p)return null;
   const st=stats[p.id]||{};
   const ratings=arr(st.ratings).map(num).filter(v=>v!==null);
   const avg=mean(ratings),recent=ratings.slice(-5),prior=ratings.slice(-10,-5);
   const recentAvg=mean(recent),priorAvg=mean(prior);
   const matches=num(st.matches)??num(p.matches),goals=num(st.goals),assists=num(st.assists),minutes=num(st.minutes);
   const per90=minutes!==null&&minutes>0&&goals!==null&&assists!==null?round((goals+assists)*90/minutes):null;
   const report={id:p.id,name:p.name,club:p.club,position:p.position,ovr:num(p.ovr),age:num(p.age),matches,minutes,goals,assists,averageRating:round(avg),recentRating:round(recentAvg),previousFiveRating:round(priorAvg),ratingTrend:recentAvg!==null&&priorAvg!==null?round(recentAvg-priorAvg):null,goalContributionsPer90:per90,injuryCount:num(st.injured),suspensionCount:num(st.suspended),yellowCards:num(st.yellowCards),redCards:num(st.redCards),ratingSampleSize:ratings.length};
   const findings=[];
   if(avg!==null)findings.push({kind:'rating',text:'Điểm rating trung bình '+round(avg)+' từ '+ratings.length+' lần chấm.',evidence:{averageRating:round(avg),sampleSize:ratings.length}});
   if(recentAvg!==null&&priorAvg!==null)findings.push({kind:recentAvg-priorAvg>=0.25?'improving':recentAvg-priorAvg<=-0.25?'declining':'stable',text:'5 rating gần nhất '+round(recentAvg)+' so với 5 rating trước đó '+round(priorAvg)+'.',evidence:{recentFive:round(recentAvg),previousFive:round(priorAvg)}});
   if(per90!==null)findings.push({kind:'output',text:'Đóng góp bàn thắng mỗi 90 phút: '+per90+'.',evidence:{goals,assists,minutes,per90}});
   if(!ratings.length)findings.push({kind:'data_gap',text:'Chưa có chuỗi rating để đánh giá phong độ theo trận.',evidence:{ratingSampleSize:0}});
   if(!minutes)findings.push({kind:'data_gap',text:'Thiếu số phút thi đấu hợp lệ; không tính đóng góp mỗi 90 phút.',evidence:{minutes}});
   return {...report,findings};
  }
  function playerRanking(metric='ovr',limit=10){
   const allowed=['ovr','averageRating','goals','assists','goalContributionsPer90'];
   if(!allowed.includes(metric))metric='ovr';
   const rows=players.map(p=>playerReport(p.id)).filter(Boolean).filter(p=>p[metric]!==null&&p[metric]!==undefined);
   rows.sort((a,b)=>b[metric]-a[metric]);
   return rows.slice(0,Math.max(1,Math.min(50,limit))).map((p,i)=>({rank:i+1,...p}));
  }
  function clubReport(name){
   const club=clubs.find(c=>String(c.name)===String(name));if(!club)return null;
   const roster=players.filter(p=>p.club===club.name);
   const league=String(club.domesticLeague||'');
   const table=arr(standings[league]);
   const standing=table.find(x=>x.club===club.name)||null;
   const squadOvr=roster.map(p=>num(p.ovr)).filter(v=>v!==null);
   const avgOvr=mean(squadOvr);
   const rosterStats=roster.map(p=>playerReport(p.id));
   const topRated=rosterStats.filter(p=>p.averageRating!==null).sort((a,b)=>b.averageRating-a.averageRating).slice(0,3);
   const topScorers=rosterStats.filter(p=>p.goals!==null).sort((a,b)=>b.goals-a.goals).slice(0,3);
   const gf=standing?num(standing.gf):null,ga=standing?num(standing.ga):null;\n   const gd=standing&&gf!==null&&ga!==null?gf-ga:null;
   const findings=[];
   if(standing)findings.push({kind:'standing',text:league+' · hạng '+standing.rank+' · '+standing.played+' trận · '+standing.win+' thắng, '+standing.draw+' hòa, '+standing.loss+' thua.',evidence:{rank:standing.rank,played:standing.played,win:standing.win,draw:standing.draw,loss:standing.loss}});
   else findings.push({kind:'data_gap',text:'Không tìm thấy vị trí trên bảng xếp hạng của giải '+(league||'chưa xác định')+'.',evidence:{league}});
   if(standing&&gd!==null)findings.push({kind:gd>=0?'positive_goal_difference':'negative_goal_difference',text:'Hiệu số bàn thắng bại: '+(gd>0?'+':'')+gd+' ('+gf+' ghi, '+ga+' thủng lưới).',evidence:{goalsFor:gf,goalsAgainst:ga,goalDifference:gd}});\n   else if(standing)findings.push({kind:'data_gap',text:'Thiếu số bàn thắng hoặc bàn thua hợp lệ; không tính hiệu số.',evidence:{goalsFor:gf,goalsAgainst:ga}});
   if(avgOvr!==null)findings.push({kind:'squad',text:'OVR trung bình của '+squadOvr.length+' cầu thủ thuộc CLB: '+round(avgOvr)+'.',evidence:{sampleSize:squadOvr.length,averageOvr:round(avgOvr)}});
   if(standing&&arr(standing.form).length)findings.push({kind:'form',text:'5 kết quả gần nhất theo bảng: '+standing.form.join(' · ')+'.',evidence:{form:standing.form}});
   return {name:club.name,league,size:club.size,listedPlayers:roster.length,averageOvr:round(avgOvr),powerRating:num(club.powerRating),tactic:club.tactic||null,standing:standing?{...standing,goalDifference:gd}:null,topRated,topScorers,findings};
  }
  function comparePlayers(ids){return (Array.isArray(ids)?ids:[]).map(playerReport).filter(Boolean);}
  function compareClubs(names){return (Array.isArray(names)?names:[]).map(clubReport).filter(Boolean);}
  return Object.freeze({playerReport,playerRanking,clubReport,comparePlayers,compareClubs,counts:{players:players.length,clubs:clubs.length,competitions:Object.keys(standings).length,playerStatRecords:Object.keys(stats).length}});
 }
 const api=Object.freeze({create});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTAnalytics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
