/* FOOTMOT Manager Career — season development links OVR, market value and elite traits. */
(function(root){
 'use strict';
 const VERSION=1;
 const isRecord=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
 const clean=value=>typeof value==='string'?value.trim():'';
 const number=(value,fallback=0)=>{
  if(value===null||value===undefined||value==='')return fallback;
  const n=Number(value);return Number.isFinite(n)?n:fallback;
 };
 function stableHash(value){
  let hash=2166136261;
  for(const char of String(value??'')){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}
  return hash>>>0;
 }
 function positionOf(player){
  return clean(player?.position).split(/[\/,;]/)[0].trim().toUpperCase();
 }
 const TRAITS_BY_POSITION=Object.freeze({
  GK:['Nhãn quang','Kẻ gác đền','Siêu phản xạ'],
  CB:['Cao thủ tắc bóng','Áp đảo','Bậc thầy không chiến','Thánh thoát pressing','Nỗ lực đến cùng'],
  LB:['Cao thủ tắc bóng','Áp đảo','Vua tốc độ','Nỗ lực đến cùng','Thánh thoát pressing'],
  RB:['Cao thủ tắc bóng','Áp đảo','Vua tốc độ','Nỗ lực đến cùng','Thánh thoát pressing'],
  LWB:['Cao thủ tắc bóng','Áp đảo','Vua tốc độ','Nỗ lực đến cùng','Bậc thầy chạy chỗ'],
  RWB:['Cao thủ tắc bóng','Áp đảo','Vua tốc độ','Nỗ lực đến cùng','Bậc thầy chạy chỗ'],
  CDM:['Cao thủ tắc bóng','Áp đảo','Nhạc trưởng','Thánh thoát pressing','Nỗ lực đến cùng','Bậc thầy không chiến'],
  CM:['Nhạc trưởng','Thánh thoát pressing','Ảo thuật gia','Nỗ lực đến cùng','Sút 1 chạm','Vua sút phạt'],
  CAM:['Nhạc trưởng','Ảo thuật gia','Sút 1 chạm','Vua sút phạt','Bậc thầy chạy chỗ'],
  LM:['Vua tốc độ','Ảo thuật gia','Bậc thầy chạy chỗ','Nhạc trưởng','Nỗ lực đến cùng'],
  RM:['Vua tốc độ','Ảo thuật gia','Bậc thầy chạy chỗ','Nhạc trưởng','Nỗ lực đến cùng'],
  LW:['Vua tốc độ','Ảo thuật gia','Bậc thầy chạy chỗ','Sút 1 chạm','Nỗ lực đến cùng'],
  RW:['Vua tốc độ','Ảo thuật gia','Bậc thầy chạy chỗ','Sút 1 chạm','Nỗ lực đến cùng'],
  ST:['Sát thủ vòng cấm','Bậc thầy chạy chỗ','Sút 1 chạm','Vua tốc độ','Bậc thầy không chiến'],
  CF:['Sát thủ vòng cấm','Bậc thầy chạy chỗ','Sút 1 chạm','Nhạc trưởng','Bậc thầy không chiến'],
  SS:['Sát thủ vòng cấm','Bậc thầy chạy chỗ','Sút 1 chạm','Ảo thuật gia','Vua tốc độ']
 });
 function traitChancePct(ovr){
  const rating=number(ovr);
  if(rating<86)return 0;
  return Math.min(55,40+(rating-86)*3.75);
 }
 function assignEliteTraits(players,careerId,seasonId){
  if(!Array.isArray(players)||!clean(careerId)||!clean(seasonId))
   return {ok:false,error:'invalid-development-input',players:Array.isArray(players)?players:[],checked:0,assigned:[]};
  const assigned=[],checked=[];
  const nextPlayers=players.map(player=>{
   if(!isRecord(player))return player;
   const ovr=number(player.ovr,0),position=positionOf(player);
   const compatible=TRAITS_BY_POSITION[position]||[];
   const existingTrait=clean(player.trait);
   if(ovr<86||existingTrait||player.careerTraitRoll?.rolled===true||!compatible.length)
    return {...player};
   const id=String(player.id??'').trim();
   if(!id)return {...player};
   const rollKey=clean(careerId)+':'+id+':elite-trait-86-v1';
   const roll=stableHash(rollKey)/4294967296*100;
   const chancePct=traitChancePct(ovr);
   const success=roll<chancePct;
   const picked=success
    ? compatible[stableHash(rollKey+':trait')%compatible.length]
    : '';
   const result={
    ...player,
    ...(picked?{trait:picked}:{}),
    careerTraitRoll:{
     version:VERSION,careerId:clean(careerId),seasonId:clean(seasonId),
     rolled:true,assigned:Boolean(picked),chancePct,
     ovrAtRoll:ovr,position
    }
   };
   checked.push({playerId:id,ovr,position,chancePct,assigned:Boolean(picked),trait:picked||null});
   if(picked)assigned.push({playerId:id,name:clean(player.name),position,ovr,trait:picked,chancePct});
   return result;
  });
  return {ok:true,players:nextPlayers,checked:checked.length,assigned,checks:checked};
 }
 function applyOvrMarketValue(players,beforeRatings,seasonId){
  if(!Array.isArray(players)||!isRecord(beforeRatings)||!clean(seasonId))
   return {ok:false,error:'invalid-market-value-input',players:Array.isArray(players)?players:[],changed:[]};
  const match=clean(seasonId).match(/^(\d{4})\/(\d{2})$/);
  if(!match)return {ok:false,error:'invalid-season-id',players,changed:[]};
  const endYear=Number(match[1])+1,changed=[];
  const nextPlayers=players.map(player=>{
   if(!isRecord(player))return player;
   const id=String(player.id??'');
   const before=number(beforeRatings[id],number(player.ovr));
   const after=number(player.ovr,before),delta=after-before;
   if(!Number.isFinite(delta)||delta===0)return {...player};
   const value=number(player.valueNum,0);
   if(value<=0)return {...player};
   const factor=delta>0?Math.pow(1.085,delta):Math.pow(0.925,Math.abs(delta));
   const nextValue=Math.round(Math.max(0.1,Math.min(300,value*factor))*10)/10;
   const transfers=Array.isArray(player.transfers)?player.transfers.map(item=>({...item})):[];
   const last=transfers[transfers.length-1];
   if(last&&Number(last.y)===endYear&&Number(last.m)===6&&last.club===player.club){
    last.value=nextValue;
   }else{
    transfers.push({m:6,y:endYear,club:player.club,value:nextValue});
   }
   changed.push({playerId:id,fromOvr:before,toOvr:after,delta,fromValue:value,toValue:nextValue});
   return {...player,valueNum:nextValue,valueLabel:String(nextValue)+'M',transfers};
  });
  return {ok:true,players:nextPlayers,changed};
 }
 const api=Object.freeze({VERSION,TRAITS_BY_POSITION,traitChancePct,assignEliteTraits,applyOvrMarketValue});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTManagerCareerDevelopment=api;
})(typeof globalThis!=='undefined'?globalThis:this);
