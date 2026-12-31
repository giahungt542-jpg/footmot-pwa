/* FOOTMOT Squad Selection & Matchday Substitution Engine
 * Deterministic, formation-aware XI selection and score-aware substitutions.
 * It never promotes generated match fillers into the real substitute bench.
 */
(function(root){
 'use strict';
 const TEMPLATES={
  '4-3-3':['GK','LB','CB','CB','RB','CDM','CM','CAM','LW','ST','RW'],
  '4-2-3-1':['GK','LB','CB','CB','RB','CDM','CM','LW','CAM','RW','ST'],
  '4-4-2':['GK','LB','CB','CB','RB','LM','CM','CM','RM','ST','ST'],
  '3-5-2':['GK','CB','CB','CB','LWB','RWB','CDM','CM','CAM','ST','ST'],
  '3-4-3':['GK','CB','CB','CB','LWB','CM','CM','RWB','LW','ST','RW'],
  '4-1-4-1':['GK','LB','CB','CB','RB','CDM','LM','CM','CM','RM','ST'],
  '4-2-2-2':['GK','LB','CB','CB','RB','CDM','CM','CAM','CAM','ST','ST'],
  '3-4-2-1':['GK','CB','CB','CB','LWB','CM','CM','RWB','CAM','CAM','ST'],
  '5-3-2':['GK','LWB','CB','CB','CB','RWB','CM','CM','CAM','ST','ST'],
  '4-5-1':['GK','LB','CB','CB','RB','LM','CDM','CM','CAM','RM','ST']
 };
 const asArray=value=>Array.isArray(value)?value:[];
 const idKey=id=>id===null||id===undefined||id===''?null:String(id);
 const isGenerated=player=>String(player?.id??'').startsWith('gen-');
 const number=value=>{
  if(value===null||value===undefined||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const parsed=Number(value);return Number.isFinite(parsed)?parsed:null;
 };
 const ovr=player=>number(player?.ovr)??60;
 const positions=player=>String(player?.position||player?.pos||'').split('/').map(value=>value.trim().toUpperCase()).filter(Boolean).map(value=>value==='DM'?'CDM':value);
 const role=position=>{
  if(position==='GK')return 'GK';
  if(['CB','LCB','RCB','LB','RB','LWB','RWB'].includes(position))return 'DEF';
  if(['CDM','CM','CAM','LM','RM'].includes(position))return 'MID';
  if(['LW','RW','ST','CF','SS'].includes(position))return 'FWD';
  return 'MID';
 };
 function genericTemplate(formation){
  const parts=String(formation||'').split('-').map(Number);
  if(parts.length<3||parts.some(value=>!Number.isInteger(value)||value<1)||parts.slice(0,3).reduce((sum,value)=>sum+value,0)!==10)return TEMPLATES['4-3-3'];
  const [defenders,...middleAndAttack]=parts;
  const attackers=middleAndAttack.pop();
  const midfielders=middleAndAttack.reduce((sum,value)=>sum+value,0);
  const back=defenders===3?['CB','CB','CB']:defenders===4?['LB','CB','CB','RB']:defenders===5?['LWB','CB','CB','CB','RWB']:Array(defenders).fill('CB');
  const middle=midfielders===1?['CM']:midfielders===2?['CDM','CM']:midfielders===3?['CDM','CM','CAM']:midfielders===4?['LM','CM','CM','RM']:midfielders===5?['LM','CDM','CM','CAM','RM']:Array(midfielders).fill('CM');
  const front=attackers===1?['ST']:attackers===2?['ST','ST']:attackers===3?['LW','ST','RW']:attackers===4?['LW','SS','CF','RW']:Array(attackers).fill('ST');
  return ['GK',...back,...middle,...front];
 }
 function normalizeFormation(formation){
  const candidate=String(formation||'').trim();
  const parsed=TEMPLATES[candidate]||genericTemplate(candidate);
  return parsed.length===11?candidate:'4-3-3';
 }
 function slotFit(player,slot){
  const list=positions(player),primary=list[0]||'';
  if(slot==='GK')return list.includes('GK')?24:-30;
  if(list.includes(slot))return primary===slot?22:18;
  const group=role(slot);
  if(list.some(pos=>role(pos)===group))return group==='DEF'?10:group==='MID'?9:8;
  const cross={
   LB:['LWB','RB','RWB','CB','LM'],RB:['RWB','LB','LWB','CB','RM'],
   LWB:['LB','LM','RB','RWB'],RWB:['RB','RM','LB','LWB'],
   CB:['LB','RB','CDM'],CDM:['CM','CB','CAM'],CM:['CDM','CAM','LM','RM'],
   CAM:['CM','SS','CF'],LM:['LW','LWB','CM'],RM:['RW','RWB','CM'],
   LW:['LM','ST','CF','CAM'],RW:['RM','ST','CF','CAM'],
   ST:['CF','SS','LW','RW','CAM'],CF:['ST','SS','CAM'],SS:['CF','CAM','ST']
  };
  if((cross[slot]||[]).some(pos=>list.includes(pos)))return 4;
  return -15;
 }
 function statusBonus(player){
  const status=String(player?.status||'').trim();
  return status==='Siêu sao'?2.5:status==='Trụ cột'||status==='Đá chính'?1.2:0;
 }
 function selectSquad(availablePlayers,formation='4-3-3'){
  const pool=asArray(availablePlayers).filter(player=>player&&typeof player==='object'&&idKey(player.id)!==null);
  const unique=[],seen=new Set();
  for(const player of pool){const key=idKey(player.id);if(seen.has(key))continue;seen.add(key);unique.push(player);}
  const normalized=normalizeFormation(formation);
  const slots=TEMPLATES[normalized]||genericTemplate(normalized);
  const ordered=slots.map((slot,index)=>({slot,index,candidates:unique.filter(player=>slotFit(player,slot)>-15).length}))
   .sort((a,b)=>a.candidates-b.candidates||a.index-b.index);
  const chosen=new Map(),used=new Set(),warnings=[];
  for(const entry of ordered){
   const candidates=unique.filter(player=>!used.has(idKey(player.id)));
   candidates.sort((a,b)=>{
    const score=player=>ovr(player)+slotFit(player,entry.slot)+statusBonus(player);
    return score(b)-score(a)||String(a.id).localeCompare(String(b.id));
   });
   const picked=candidates[0];
   if(!picked){warnings.push('SQUAD_BELOW_ELEVEN');continue;}
   if(slotFit(picked,entry.slot)<0)warnings.push('POSITION_COVERAGE_GAP');
   if(entry.slot==='GK'&&!positions(picked).includes('GK'))warnings.push('EMERGENCY_GOALKEEPER');
   used.add(idKey(picked.id));chosen.set(entry.index,{slot:entry.slot,player:picked});
  }
  const slotsWithPlayers=slots.map((slot,index)=>({slot,player:chosen.get(index)?.player||null}));
  const startingXI=slotsWithPlayers.filter(row=>row.player).map(row=>row.player);
  const starterIds=new Set(startingXI.map(player=>idKey(player.id)));
  // Only real, registered players can be substitutes. Synthetic match fillers
  // may cover an undersized XI, but can never become bench options.
  const bench=unique.filter(player=>!starterIds.has(idKey(player.id))&&!isGenerated(player));
  const goalkeeperCount=startingXI.filter(player=>positions(player).includes('GK')).length;
  if(!goalkeeperCount)warnings.push('NO_GOALKEEPER_IN_XI');
  if(startingXI.length<11)warnings.push('SQUAD_BELOW_ELEVEN');
  return Object.freeze({
   formation:normalized,slots:slotsWithPlayers,startingXI,bench,
   warnings:[...new Set(warnings)],
   registeredCount:unique.filter(player=>!isGenerated(player)).length,
   syntheticStarters:startingXI.filter(isGenerated).length
  });
 }
 function sideMatches(event,team,side){
  const value=String(event?.team??'');
  return value===String(team)||value===String(side);
 }
 function scoreAt(events,team,side,minute){
  let own=0,against=0;
  for(const event of events){
   if(event?.type!=='goal'||number(event.minute)===null||Number(event.minute)>minute)continue;
   if(sideMatches(event,team,side))own++;
   else if(event.team!==null&&event.team!==undefined)against++;
  }
  return {own,against};
 }
 function groupPriority(group,intent){
  if(intent==='attack')return group==='FWD'?18:group==='MID'?10:group==='DEF'?0:-100;
  if(intent==='protect-lead')return group==='DEF'?18:group==='MID'?10:group==='FWD'?0:-100;
  return group==='MID'?14:group==='FWD'?9:group==='DEF'?3:-100;
 }
 function chooseOutgoing(active,intent,random){
  const candidates=[...active.values()].filter(row=>role(positions(row.player)[0]||'')!=='GK');
  if(!candidates.length)return null;
  candidates.sort((a,b)=>{
   const ga=role(positions(a.player)[0]||''),gb=role(positions(b.player)[0]||'');
   const outgoingIntent=intent==='attack'?'protect-lead':intent==='protect-lead'?'attack':'fresh-legs';
   const sa=groupPriority(ga,outgoingIntent)*3-ovr(a.player)*0.18-(a.enteredAt||0)*0.02;
   const sb=groupPriority(gb,outgoingIntent)*3-ovr(b.player)*0.18-(b.enteredAt||0)*0.02;
   return sb-sa||String(a.player.id).localeCompare(String(b.player.id));
  });
  return candidates[0]?.player||null;
 }
 function chooseIncoming(bench,outgoing,intent){
  if(!bench.length)return null;
  const outPositions=positions(outgoing),outGroup=role(outPositions[0]||'');
  const desired=bench.map(player=>{
   const list=positions(player),group=role(list[0]||'');
   let fit=outPositions.reduce((best,slot)=>Math.max(best,slotFit(player,slot)), -30);
   let score=ovr(player)+groupPriority(group,intent)*1.5+fit*0.25;
   if(intent==='injury'&&group===outGroup)score+=18;
   if(intent==='injury'&&list.some(pos=>outPositions.includes(pos)))score+=18;
   return {player,score};
  }).sort((a,b)=>b.score-a.score||String(a.player.id).localeCompare(String(b.player.id)));
  return desired[0]?.player||null;
 }
 function planSubstitutions(options={}){
  const team=options.team??options.side??'home';
  const side=options.side??'home';
  const opponent=options.opponent??(side==='home'?'away':'home');
  const startingXI=asArray(options.startingXI).filter(Boolean);
  const bench=asArray(options.bench).filter(player=>player&&!isGenerated(player)&&idKey(player.id)!==null);
  const events=asArray(options.events);
  const random=typeof options.random==='function'?options.random:Math.random;
  const duration=Math.max(90,Math.min(120,Number(options.duration)||90));
  const maxSubs=Math.max(0,Math.min(6,Math.floor(Number(options.maxSubs??5))));
  const active=new Map(startingXI.map(player=>[idKey(player.id),{player,enteredAt:0}]));
  const participants=new Map(startingXI.map(player=>[idKey(player.id),player]));
  const entryAt=new Map(startingXI.map(player=>[idKey(player.id),0]));
  const exitAt=new Map();
  const availableBench=bench.filter(player=>!active.has(idKey(player.id)));
  const additions=[];
  let substitutions=0,tacticalWindows=0,shortHanded=false;
  const milestones=[];
  events.forEach(event=>{
   if(!sideMatches(event,team,side))return;
   const minute=number(event.minute);
   if(minute===null)return;
   if(event.type==='red'||event.type==='injury')milestones.push({kind:event.type,minute,event});
  });
  [60,72,82,...(duration>90?[105]:[])].forEach(minute=>milestones.push({kind:'tactical',minute}));
  milestones.sort((a,b)=>a.minute-b.minute||({red:0,injury:1,tactical:2}[a.kind]-({red:0,injury:1,tactical:2}[b.kind])));
  for(const milestone of milestones){
   if(milestone.minute>duration)continue;
   if(milestone.kind==='red'||milestone.kind==='injury'){
    const id=idKey(milestone.event.playerId??milestone.event.scorerId);
    const row=id===null?null:active.get(id);
    if(!row)continue;
    active.delete(id);exitAt.set(id,milestone.minute);
    if(milestone.kind==='injury'&&substitutions<maxSubs&&availableBench.length){
     const incoming=chooseIncoming(availableBench,row.player,'injury');
     if(incoming){
      availableBench.splice(availableBench.indexOf(incoming),1);
      active.set(idKey(incoming.id),{player:incoming,enteredAt:milestone.minute});
      participants.set(idKey(incoming.id),incoming);entryAt.set(idKey(incoming.id),milestone.minute);
      additions.push({team,side,type:'substitution',reason:'injury',minute:milestone.minute,
       playerOut:row.player.name||'Cầu thủ',playerOutId:row.player.id,
       playerIn:incoming.name||'Cầu thủ',playerInId:incoming.id,
       note:'Thay người do chấn thương'});
      substitutions++;
     }else shortHanded=true;
    }else if(milestone.kind==='injury')shortHanded=true;
    continue;
   }
   if(substitutions>=maxSubs||!availableBench.length||tacticalWindows>=3)continue;
   const probability=milestone.minute===60?0.28:milestone.minute===72?0.36:milestone.minute===82?0.42:0.35;
   const roll=Number(random());
   if(!Number.isFinite(roll)||roll>=probability)continue;
   const score=scoreAt(events,team,side,milestone.minute);
   const intent=score.own<score.against?'attack':score.own>score.against?'protect-lead':'fresh-legs';
   const outgoing=chooseOutgoing(active,intent,random);
   if(!outgoing)continue;
   const incoming=chooseIncoming(availableBench,outgoing,intent);
   if(!incoming)continue;
   active.delete(idKey(outgoing.id));exitAt.set(idKey(outgoing.id),milestone.minute);
   availableBench.splice(availableBench.indexOf(incoming),1);
   active.set(idKey(incoming.id),{player:incoming,enteredAt:milestone.minute});
   participants.set(idKey(incoming.id),incoming);entryAt.set(idKey(incoming.id),milestone.minute);
   additions.push({team,side,type:'substitution',reason:'tactical',intent,minute:milestone.minute,
    playerOut:outgoing.name||'Cầu thủ',playerOutId:outgoing.id,
    playerIn:incoming.name||'Cầu thủ',playerInId:incoming.id,
    note:intent==='attack'?'Tăng sức tấn công':intent==='protect-lead'?'Củng cố khả năng phòng ngự':'Làm mới tuyến giữa và hàng công'});
   substitutions++;tacticalWindows++;
  }
  const minutesPlayed=Object.create(null);
  participants.forEach((player,key)=>{
   const entered=entryAt.get(key)||0;
   const ended=exitAt.has(key)?exitAt.get(key):duration;
   minutesPlayed[key]=Math.max(0,Math.min(duration,ended)-entered);
  });
  const usedSubs=additions.map(event=>event.playerInId);
  const finalOnPitch=[...active.values()].map(row=>row.player);
  const lineup=Object.freeze({
   team,side,formation:options.formation||'4-3-3',
   startingXI:startingXI.map(player=>player.id),
   bench:bench.map(player=>player.id),
   usedSubstitutes:usedSubs,
   finalOnPitch:finalOnPitch.map(player=>player.id),
   substitutionCount:substitutions,
   noBench:bench.length===0,
   shortHanded,
   tacticalWindows
  });
  return {events:additions,participants:[...participants.values()],minutesPlayed,lineup};
 }
 const api=Object.freeze({selectSquad,planSubstitutions,normalizeFormation,formationTemplates:Object.freeze(Object.keys(TEMPLATES))});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTSquadEngine=api;
})(typeof globalThis!=='undefined'?globalThis:this);
