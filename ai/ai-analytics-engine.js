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
  const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const stats=record(season.playerSeasonStats)?season.playerSeasonStats:{};
  const standings=record(season.standings)?season.standings:{};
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
  function playerReport(id){
   const key=idKey(id);if(key===null||ambiguousPlayerIds.has(key))return null;
   const p=playerById.get(key);if(!p)return null;
   const st=Object.prototype.hasOwnProperty.call(stats,key)&&record(stats[key])?stats[key]:{};
   const rawRatings=arr(st.ratings);
   const ratings=rawRatings.map(num).filter(v=>v!==null&&v>=0&&v<=10);
   const avg=mean(ratings);
   // Keep valid long-term averages, but never backfill a missing value in the
   // latest ten entries when measuring short-term form.
   const trailing=rawRatings.slice(-10).map(num);
   const trailingValid=trailing.length===10&&trailing.every(v=>v!==null&&v>=0&&v<=10);
   const prior=trailingValid?trailing.slice(0,5):[];
   const recent=trailingValid?trailing.slice(5):[];
   const recentAvg=trailingValid?mean(recent):null,priorAvg=trailingValid?mean(prior):null;
   // Season analytics must never substitute the player's cumulative career total.
   // A missing season match count stays unknown rather than becoming a misleading value.
   const matches=num(st.matches),goals=num(st.goals),assists=num(st.assists),minutes=num(st.minutes);
   const goalContributions=goals!==null&&assists!==null&&Number.isSafeInteger(goals)&&goals>=0&&
    Number.isSafeInteger(assists)&&assists>=0&&Number.isSafeInteger(goals+assists)?goals+assists:null;
   const per90=minutes!==null&&minutes>0&&goalContributions!==null?round(goalContributions*90/minutes):null;
   const report={id:p.id,name:p.name,club:p.club,position:p.position,ovr:num(p.ovr),age:num(p.age),matches,minutes,goals,assists,goalContributions,averageRating:round(avg),recentRating:round(recentAvg),previousFiveRating:round(priorAvg),ratingTrend:recentAvg!==null&&priorAvg!==null?round(recentAvg-priorAvg):null,goalContributionsPer90:per90,injuryCount:num(st.injured),suspensionCount:num(st.suspended),yellowCards:num(st.yellowCards),redCards:num(st.redCards),ratingSampleSize:ratings.length};
   const findings=[];
   if(avg!==null)findings.push({kind:'rating',text:'Điểm rating trung bình '+round(avg)+' từ '+ratings.length+' lần chấm.',evidence:{averageRating:round(avg),sampleSize:ratings.length}});
   if(recentAvg!==null&&priorAvg!==null)findings.push({kind:recentAvg-priorAvg>=0.25?'improving':recentAvg-priorAvg<=-0.25?'declining':'stable',text:'5 rating gần nhất '+round(recentAvg)+' so với 5 rating trước đó '+round(priorAvg)+'.',evidence:{recentFive:round(recentAvg),previousFive:round(priorAvg)}});
   if(per90!==null)findings.push({kind:'output',text:'Đóng góp bàn thắng mỗi 90 phút: '+per90+'.',evidence:{goals,assists,minutes,per90}});
   if(!ratings.length)findings.push({kind:'data_gap',text:'Chưa có chuỗi rating để đánh giá phong độ theo trận.',evidence:{ratingSampleSize:0}});
   else if(!trailingValid)findings.push({kind:'data_gap',text:'10 rating gần nhất có mẫu bị thiếu hoặc không hợp lệ; không kết luận xu hướng ngắn hạn.',evidence:{ratingSampleSize:ratings.length,trailingEntryCount:trailing.length}});
   if(matches===null)findings.push({kind:'data_gap',text:'Chưa có số trận hợp lệ trong thống kê mùa; không thay bằng tổng số trận sự nghiệp.',evidence:{matches:null}});
   if(!minutes)findings.push({kind:'data_gap',text:'Thiếu số phút thi đấu hợp lệ; không tính đóng góp mỗi 90 phút.',evidence:{minutes}});
   return {...report,findings};
  }
  function playerRanking(metric='ovr',limit=10){
   const allowed=['ovr','averageRating','goals','assists','goalContributions','goalContributionsPer90'];
   if(!allowed.includes(metric))metric='ovr';
   const rows=Array.from(playerById.keys(),playerReport).filter(Boolean).filter(p=>p[metric]!==null&&p[metric]!==undefined);
   rows.sort((a,b)=>b[metric]-a[metric]||String(a.name||'').localeCompare(String(b.name||''))||String(a.id).localeCompare(String(b.id)));
   return rows.slice(0,Math.max(1,Math.min(50,limit))).map((p,i)=>({rank:i+1,...p}));
  }
  const clubNameCounts=new Map();
  for(const club of clubs){
   const key=String(club.name??'').trim().toLowerCase();
   if(key)clubNameCounts.set(key,(clubNameCounts.get(key)||0)+1);
  }
  const ambiguousClubNames=[...clubNameCounts.values()].filter(count=>count>1).length;
  function clubReport(name){
   const key=String(name??'').trim().toLowerCase();
   if(!key||clubNameCounts.get(key)!==1)return null;
   const club=clubs.find(c=>String(c.name??'').trim().toLowerCase()===key);if(!club)return null;
   const roster=players.filter(p=>String(p.club??'').trim().toLowerCase()===key&&idKey(p.id)!==null&&!ambiguousPlayerIds.has(idKey(p.id)));
   const league=String(club.domesticLeague||'');
   const table=arr(standings[league]);
   const standing=table.find(x=>record(x)&&String(x.club??'').trim().toLowerCase()===key)||null;
   const squadOvr=roster.map(p=>num(p.ovr)).filter(v=>v!==null);
   const avgOvr=mean(squadOvr);
   const rosterStats=roster.map(p=>playerReport(p.id)).filter(Boolean);
   const topRated=rosterStats.filter(p=>p.averageRating!==null).sort((a,b)=>b.averageRating-a.averageRating).slice(0,3);
   const topScorers=rosterStats.filter(p=>p.goals!==null).sort((a,b)=>b.goals-a.goals||String(a.name).localeCompare(String(b.name))||String(a.id).localeCompare(String(b.id))).slice(0,3);
   const topContributors=rosterStats.filter(p=>p.goalContributions!==null).sort((a,b)=>b.goalContributions-a.goalContributions||String(a.name).localeCompare(String(b.name))||String(a.id).localeCompare(String(b.id))).slice(0,3);
   const gf=standing?num(standing.gf):null,ga=standing?num(standing.ga):null;
   const gd=standing&&gf!==null&&ga!==null?gf-ga:null;
   const findings=[];
   if(standing)findings.push({kind:'standing',text:league+' · hạng '+standing.rank+' · '+standing.played+' trận · '+standing.win+' thắng, '+standing.draw+' hòa, '+standing.loss+' thua.',evidence:{rank:standing.rank,played:standing.played,win:standing.win,draw:standing.draw,loss:standing.loss}});
   else findings.push({kind:'data_gap',text:'Không tìm thấy vị trí trên bảng xếp hạng của giải '+(league||'chưa xác định')+'.',evidence:{league}});
   if(standing&&gd!==null)findings.push({kind:gd>=0?'positive_goal_difference':'negative_goal_difference',text:'Hiệu số bàn thắng bại: '+(gd>0?'+':'')+gd+' ('+gf+' ghi, '+ga+' thủng lưới).',evidence:{goalsFor:gf,goalsAgainst:ga,goalDifference:gd}});
   else if(standing)findings.push({kind:'data_gap',text:'Thiếu số bàn thắng hoặc bàn thua hợp lệ; không tính hiệu số.',evidence:{goalsFor:gf,goalsAgainst:ga}});
   if(avgOvr!==null)findings.push({kind:'squad',text:'OVR trung bình của '+squadOvr.length+' cầu thủ thuộc CLB: '+round(avgOvr)+'.',evidence:{sampleSize:squadOvr.length,averageOvr:round(avgOvr)}});
   const recentForm=Array.isArray(standing?.form)?standing.form.filter(x=>['W','D','L'].includes(x)):[];
   if(recentForm.length)findings.push({kind:'form',text:'Kết quả gần nhất theo bảng: '+recentForm.join(' · ')+'.',evidence:{form:recentForm}});
   return {name:club.name,league,size:club.size,listedPlayers:roster.length,averageOvr:round(avgOvr),powerRating:num(club.powerRating),tactic:club.tactic||null,standing:standing?{...standing,goalDifference:gd}:null,topRated,topScorers,topContributors,findings};
  }
  function comparePlayers(ids){
   const seen=new Set();
   return (Array.isArray(ids)?ids:[]).map(id=>{
    const key=idKey(id);if(key===null||seen.has(key))return null;seen.add(key);return playerReport(id);
   }).filter(Boolean);
  }
  function compareClubs(names){return (Array.isArray(names)?names:[]).map(clubReport).filter(Boolean);}
  return Object.freeze({playerReport,playerRanking,clubReport,comparePlayers,compareClubs,counts:{players:players.length,clubs:clubs.length,competitions:Object.keys(standings).length,playerStatRecords:Object.keys(stats).length,ambiguousPlayerIds:ambiguousPlayerIds.size,ambiguousClubNames}});
 }
 const api=Object.freeze({create});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTAnalytics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
