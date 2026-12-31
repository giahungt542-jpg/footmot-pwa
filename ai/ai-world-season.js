/* FOOTMOT AI World Season Intelligence
 * Deterministic, evidence-backed league and player narratives.
 * Reads standings and player-season ledgers only; never changes football data.
 */
(function(root){
 'use strict';
 const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const array=v=>Array.isArray(v)?v:[];
 const clean=v=>typeof v==='string'?v.trim():'';
 const numeric=v=>{
  if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return null;
  const n=Number(v);return Number.isFinite(n)?n:null;
 };
 const count=v=>{const n=numeric(v);return n!==null&&Number.isInteger(n)&&n>=0?n:null;};
 const average=values=>values.length?values.reduce((sum,n)=>sum+n,0)/values.length:null;
 const round=n=>n===null?null:Number(n.toFixed(2));
 function stableKey(value){
  const source=String(value??'');
  let hash=2166136261;
  for(let i=0;i<source.length;i++){hash^=source.charCodeAt(i);hash=Math.imul(hash,16777619);}
  const slug=source.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,36)||'item';
  return slug+'-'+(hash>>>0).toString(16);
 }
 function standingsRows(raw){
  if(!Array.isArray(raw))return [];
  return raw.filter(record).map(row=>{
   const played=count(row.played),win=count(row.win),draw=count(row.draw),loss=count(row.loss);
   const gf=count(row.gf),ga=count(row.ga);
   const points=count(row.points)??(win!==null&&draw!==null?win*3+draw:null);
   const rank=count(row.rank);
   return {club:clean(row.club),rank,played,win,draw,loss,gf,ga,points,form:array(row.form).filter(x=>['W','D','L'].includes(x))};
  }).filter(row=>row.club&&row.points!==null&&row.played!==null&&row.played>0)
    .sort((a,b)=>(a.rank!==null&&b.rank!==null?a.rank-b.rank:b.points-a.points)||((b.gf??-1)-(a.gf??-1))||a.club.localeCompare(b.club));
 }
 function detect(snapshot){
  const data=record(snapshot)?snapshot:{};
  const season=record(data.season)?data.season:{};
  const standings=record(season.standings)?season.standings:{};
  const players=array(data.players).filter(p=>record(p)&&p.id!==null&&p.id!==undefined);
  const clubs=array(data.clubs).filter(record);
  const stats=record(season.playerSeasonStats)?season.playerSeasonStats:{};
  const statFor=player=>Object.prototype.hasOwnProperty.call(stats,String(player.id))&&record(stats[String(player.id)])?stats[String(player.id)]:null;
  const clubByName=new Map(clubs.filter(c=>clean(c.name)).map(c=>[clean(c.name),c]));
  const seasonId=clean(season.seasonId);
  const out=[];
  const add=(id,type,priority,title,summary,fields={})=>out.push({id:'season:'+id,type,priority,title,summary,competition:fields.competition||'',seasonId,...fields});
  const leagueNames=Object.keys(standings).sort((a,b)=>a.localeCompare(b));
  for(const league of leagueNames){
   const rows=standingsRows(standings[league]);
   if(!rows.length)continue;
   const key=stableKey(league);
   const leader=rows[0],runner=rows[1]||null;
   add(key+':leader','league_leader','normal',leader.club+' đang dẫn đầu '+league,
    leader.club+' đứng đầu bảng '+league+' với '+leader.points+' điểm sau '+leader.played+' trận'+(runner?'; hơn '+runner.club+' '+(leader.points-runner.points)+' điểm.':'.'),
    {competition:league,club:leader.club,points:leader.points,played:leader.played,rank:leader.rank});
   if(runner&&leader.played===runner.played&&leader.points-runner.points<=3){
    add(key+':title-race','title_race','high','Cuộc đua nhóm đầu '+league+' đang rất sít sao',
     leader.club+' có '+leader.points+' điểm, chỉ hơn '+runner.club+' '+(leader.points-runner.points)+' điểm sau cùng số trận ('+leader.played+').',
     {competition:league,leader:leader.club,challenger:runner.club,pointsGap:leader.points-runner.points,played:leader.played});
   }
   const formRows=rows.filter(row=>row.form.length>=5).map(row=>({...row,wins:row.form.slice(-5).filter(x=>x==='W').length,losses:row.form.slice(-5).filter(x=>x==='L').length}));
   for(const row of formRows.filter(x=>x.wins>=4).slice(0,2)){
    add(key+':form:'+stableKey(row.club),'team_form','normal',row.club+' đang có phong độ cao',
     row.club+' giành '+row.wins+'/5 chiến thắng trong 5 kết quả gần nhất ('+row.form.slice(-5).join(' · ')+').',
     {competition:league,club:row.club,winsInLastFive:row.wins,form:row.form.slice(-5)});
   }
   for(const row of formRows.filter(x=>x.losses>=4).slice(0,1)){
    add(key+':poor-form:'+stableKey(row.club),'team_form','high',row.club+' đang sa sút phong độ',
     row.club+' nhận '+row.losses+'/5 thất bại trong 5 kết quả gần nhất ('+row.form.slice(-5).join(' · ')+').',
     {competition:league,club:row.club,lossesInLastFive:row.losses,form:row.form.slice(-5),trend:'poor'});
   }
   const scored=rows.filter(x=>x.gf!==null).sort((a,b)=>b.gf-a.gf);
   if(scored.length>=2&&scored[0].gf>0){
    add(key+':attack','league_attack','normal','Hàng công nổi bật tại '+league,
     scored[0].club+' là đội ghi nhiều bàn nhất trong bảng hiện tại với '+scored[0].gf+' bàn sau '+scored[0].played+' trận.',
     {competition:league,club:scored[0].club,goalsFor:scored[0].gf});
   }
   const conceded=rows.filter(x=>x.ga!==null).sort((a,b)=>a.ga-b.ga);
   if(conceded.length>=2&&conceded[0].played>0){
    add(key+':defence','league_defence','normal','Hàng thủ chắc chắn nhất '+league,
     conceded[0].club+' đang có số bàn thua thấp nhất bảng: '+conceded[0].ga+' bàn sau '+conceded[0].played+' trận.',
     {competition:league,club:conceded[0].club,goalsAgainst:conceded[0].ga});
   }
   const leaguePlayers=players.filter(p=>clean(clubByName.get(clean(p.club))?.domesticLeague)===league);
   const scorers=leaguePlayers.map(p=>{const stat=statFor(p);return {player:p,stat,goals:stat?count(stat.goals):null,assists:stat?count(stat.assists):null};})
    .filter(x=>x.stat&&x.goals!==null).sort((a,b)=>b.goals-a.goals||clean(a.player.name).localeCompare(clean(b.player.name)));
   if(scorers.length&&scorers[0].goals>0){
    const top=scorers[0],tied=scorers.filter(x=>x.goals===top.goals);
    const names=tied.slice(0,3).map(x=>clean(x.player.name)||'Cầu thủ').join(', ');
    add(key+':top-scorer','league_top_scorer','high','Cuộc đua vua phá lưới '+league,
     (tied.length>1?'Nhóm dẫn đầu gồm '+names:' '+clean(top.player.name))+' đang có '+top.goals+' bàn tại '+league+'.',
     {competition:league,playerId:top.player.id,playerName:clean(top.player.name),goals:top.goals,tiedCount:tied.length});
   }
   const assisters=leaguePlayers.map(p=>{const stat=statFor(p);return {player:p,stat,assists:stat?count(stat.assists):null};})
    .filter(x=>x.stat&&x.assists!==null).sort((a,b)=>b.assists-a.assists||clean(a.player.name).localeCompare(clean(b.player.name)));
   if(assisters.length&&assisters[0].assists>0){
    const top=assisters[0],tied=assisters.filter(x=>x.assists===top.assists);
    add(key+':top-assist','league_top_assist','normal','Những chân kiến tạo hàng đầu '+league,
     (tied.length>1?tied.slice(0,3).map(x=>clean(x.player.name)||'Cầu thủ').join(', '):clean(top.player.name))+' đang dẫn đầu thống kê kiến tạo với '+top.assists+' lần.',
     {competition:league,playerId:top.player.id,playerName:clean(top.player.name),assists:top.assists,tiedCount:tied.length});
   }
  }
  // Rating momentum is only reported when both five-match samples exist.
  const formPlayers=players.map(player=>{
   const stat=statFor(player);
   const ratings=stat&&Array.isArray(stat.ratings)?stat.ratings.map(numeric).filter(n=>n!==null&&n>=0&&n<=10):[];
   if(ratings.length<10)return null;
   const previous=average(ratings.slice(-10,-5)),recent=average(ratings.slice(-5));
   if(previous===null||recent===null)return null;
   const delta=round(recent-previous);
   if(Math.abs(delta)<0.65)return null;
   return {player,previous:round(previous),recent:round(recent),delta,sample:ratings.length};
  }).filter(Boolean).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,6);
  for(const item of formPlayers){
   const club=clean(item.player.club),league=clean(clubByName.get(club)?.domesticLeague)||'Chưa rõ giải';
   const improving=item.delta>0;
   add('player-form:'+stableKey(item.player.id), 'player_form',improving?'normal':'high',
    (clean(item.player.name)||'Cầu thủ')+(improving?' đang đạt phong độ tốt':' có dấu hiệu sa sút'),
    (clean(item.player.name)||'Cầu thủ')+' có rating trung bình 5 trận gần nhất là '+item.recent+', so với '+item.previous+' ở 5 trận trước đó ('+(improving?'+':'')+item.delta+').',
    {competition:league,playerId:item.player.id,playerName:clean(item.player.name),club,previousFiveRating:item.previous,recentFiveRating:item.recent,ratingChange:item.delta,ratingSampleSize:item.sample,trend:improving?'improving':'declining'});
  }
  return out;
 }
 const api=Object.freeze({detect,standingsRows});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTWorldSeason=api;
})(typeof globalThis!=='undefined'?globalThis:this);
