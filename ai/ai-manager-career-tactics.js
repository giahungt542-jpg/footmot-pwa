/* FOOTMOT Manager Career — isolated tactical configuration and match modifiers. */
(function(root){
 'use strict';
 const VERSION=1;
 const FORMATIONS=Object.freeze({
  '4-3-3':['GK','LB','CB','CB','RB','CM','CDM','CM','LW','ST','RW'],
  '4-4-2':['GK','LB','CB','CB','RB','LM','CM','CM','RM','ST','ST'],
  '4-2-3-1':['GK','LB','CB','CB','RB','CDM','CDM','LW','CAM','RW','ST'],
  '3-5-2':['GK','CB','CB','CB','LWB','CM','CDM','CM','RWB','ST','ST']
 });
 const MENTALITIES=Object.freeze(['attacking','balanced','defensive']);
 const PRESSING=Object.freeze(['high','medium','low']);
 const CHANNELS=Object.freeze(['wide','central']);
 const DEFAULTS=Object.freeze({
  version:VERSION,formation:'4-3-3',mentality:'balanced',
  pressing:'medium',attackChannel:'wide',counterAttack:true
 });
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number(value)||0));
 const primary=player=>clean(player?.position).split('/')[0].trim().toUpperCase();
 function positionGroup(position){
  const pos=clean(position).split('/')[0].trim().toUpperCase();
  if(pos==='GK')return 'gk';
  if(/^(CB|LCB|RCB|LB|RB|LWB|RWB)$/.test(pos))return 'def';
  if(/^(CDM|CM|CAM|LM|RM)$/.test(pos))return 'mid';
  if(/^(ST|CF|SS|LW|RW)$/.test(pos))return 'fwd';
  return 'other';
 }
 function positionFit(player,role){
  const expected=clean(role).toUpperCase();
  const roles=clean(player?.position).split('/').map(item=>item.trim().toUpperCase()).filter(Boolean);
  if(roles.includes(expected))return 1;
  if(roles.some(item=>positionGroup(item)===positionGroup(expected)))return 0.72;
  if(positionGroup(expected)==='gk'||positionGroup(player?.position)==='gk')return 0.05;
  return 0.22;
 }
 function normalize(raw){
  const value=isRecord(raw)?raw:{};
  return {version:VERSION,
   formation:Object.prototype.hasOwnProperty.call(FORMATIONS,value.formation)?value.formation:DEFAULTS.formation,
   mentality:MENTALITIES.includes(value.mentality)?value.mentality:DEFAULTS.mentality,
   pressing:PRESSING.includes(value.pressing)?value.pressing:DEFAULTS.pressing,
   attackChannel:CHANNELS.includes(value.attackChannel)?value.attackChannel:DEFAULTS.attackChannel,
   counterAttack:typeof value.counterAttack==='boolean'?value.counterAttack:DEFAULTS.counterAttack
  };
 }
 function validate(raw){
  if(!isRecord(raw)||raw.version!==VERSION||
   !Object.prototype.hasOwnProperty.call(FORMATIONS,raw.formation)||
   !MENTALITIES.includes(raw.mentality)||!PRESSING.includes(raw.pressing)||
   !CHANNELS.includes(raw.attackChannel)||typeof raw.counterAttack!=='boolean')
   return {ok:false,error:'invalid-career-tactics'};
  return {ok:true,tactics:normalize(raw)};
 }
 function effectiveLineup(lineup){
  const starters=Array.isArray(lineup?.starters)?lineup.starters:[];
  const slots=Array.isArray(lineup?.slots)?lineup.slots:[];
  const ratings=starters.map((player,index)=>{
   const role=slots[index]||primary(player);
   const fit=positionFit(player,role);
   const originalOvr=clamp(player?.ovr,1,99);
   const effectiveOvr=Math.round(originalOvr*fit*10)/10;
   return {...player,ovr:effectiveOvr,effectiveOvr,originalOvr,
    assignedRole:role,positionFit:fit,positionPenalty:Math.round((originalOvr-effectiveOvr)*10)/10};
  });
  return {players:ratings,summary:ratings.map(player=>({
   playerId:String(player.id),name:clean(player.name),role:player.assignedRole,
   originalOvr:player.originalOvr,effectiveOvr:player.effectiveOvr,
   penalty:player.positionPenalty,fit:player.positionFit
  }))};
 }
 function average(players,positions){
  const values=(Array.isArray(players)?players:[]).filter(player=>
   positions.includes(primary(player))).map(player=>clamp(player.ovr,1,99));
  return values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;
 }
 function deriveImpact(raw,ownPlayers=[],opponentTactics=null){
  const tactics=normalize(raw);
  const mentality={
   attacking:{attack:1.055,conceding:1.045},
   balanced:{attack:1,conceding:1},
   defensive:{attack:0.955,conceding:0.94}
  }[tactics.mentality];
  const pressing={
   high:{attack:1.025,conceding:1.04,staminaCost:1.18},
   medium:{attack:1,conceding:1,staminaCost:1},
   low:{attack:0.98,conceding:0.955,staminaCost:0.90}
  }[tactics.pressing];
  const targets=tactics.attackChannel==='wide'
   ? ['LW','RW','LM','RM','LB','RB','LWB','RWB']
   : ['CM','CDM','CAM','ST','CF','SS'];
  const channelAverage=average(ownPlayers,targets);
  const channelMultiplier=channelAverage==null?0.99:
   clamp(1+(channelAverage-72)*0.0015,0.965,1.035);
  const opponent=normalize(opponentTactics||DEFAULTS);
  const counterBonus=tactics.counterAttack
   ? (opponent.mentality==='attacking'||opponent.pressing==='high'?1.03:1.012)
   : 1;
  const attackMultiplier=clamp(mentality.attack*pressing.attack*channelMultiplier*counterBonus,0.88,1.14);
  const concedingMultiplier=clamp(mentality.conceding*pressing.conceding*
   (tactics.counterAttack?1.006:1),0.86,1.15);
  const enginePreset=tactics.mentality==='attacking'?'total':
   tactics.pressing==='high'?'press':
   tactics.pressing==='low'||tactics.mentality==='defensive'?'counter':
   tactics.counterAttack?'counter':'possession';
  return {tactics,attackMultiplier,concedingMultiplier,staminaCost:pressing.staminaCost,
   channelAverage,channelMultiplier,counterBonus,enginePreset,
   effects:{
    attacking:attackMultiplier>1? 'Tăng sức ép và khả năng tạo cơ hội':
     attackMultiplier<1?'Giảm khả năng tạo cơ hội':'Tấn công ở mức cân bằng',
    defending:concedingMultiplier<1?'Giảm nguy cơ bị ghi bàn':
     concedingMultiplier>1?'Để lộ thêm cơ hội cho đối thủ':'Giữ cấu trúc phòng ngự cân bằng',
    stamina:pressing.staminaCost>1?'Tiêu hao thể lực cao':
     pressing.staminaCost<1?'Tiêu hao thể lực thấp':'Tiêu hao thể lực vừa'
   }
  };
 }
 function applyToDefinition(base,impact){
  const source=isRecord(base)?base:{atk:1,con:1};
  const effects=isRecord(impact)?impact:{};
  return {...source,
   atk:clamp(Number(source.atk||1)*Number(effects.attackMultiplier||1),0.5,1.6),
   con:clamp(Number(source.con||1)*Number(effects.concedingMultiplier||1),0.5,1.6)
  };
 }
 const api=Object.freeze({VERSION,FORMATIONS,MENTALITIES,PRESSING,CHANNELS,DEFAULTS,
  normalize,validate,positionGroup,positionFit,effectiveLineup,deriveImpact,applyToDefinition});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerTactics=api;
})(typeof globalThis!=='undefined'?globalThis:this);
