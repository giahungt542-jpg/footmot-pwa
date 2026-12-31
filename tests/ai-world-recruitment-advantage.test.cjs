'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Scout=require('../ai/ai-scout-tactical-analyst.js');

test('AI World gives OVR 80+ clubs a recruitment edge and extra weight to clubs at OVR 84+',()=>{
 const players=[
  {id:'talent',name:'Young Forward',club:'Small FC',position:'ST',age:20,ovr:76},
  {id:'old',name:'Older Player',club:'Small FC',position:'CM',age:28,ovr:82},
  {id:'unproven',name:'Unproven Prospect',club:'Small FC',position:'LW',age:19,ovr:72},
  ...Array.from({length:2},(_,i)=>({id:'s80-'+i,name:'80 club '+i,club:'Big 80 FC',position:i?'CM':'ST',age:25,ovr:82})),
  ...Array.from({length:4},(_,i)=>({id:'s85-'+i,name:'84+ club '+i,club:'Elite 85 FC',position:['ST','LW','CM','CB'][i],age:25,ovr:85}))
 ];
 const ratings=[7.4,7.5,7.3,7.8,7.6];
 const snapshot={
  players,clubs:[{name:'Small FC'},{name:'Big 80 FC'},{name:'Elite 85 FC'},{name:'Mid 79 FC'}],
  teamRatings:{'Small FC':74,'Big 80 FC':81.5,'Elite 85 FC':85,'Mid 79 FC':79.5},
  season:{playerSeasonStats:{
   talent:{matches:5,goals:3,assists:1,ratings},
   old:{matches:5,ratings:[7.5,7.6,7.4,7.7,7.5]},
   unproven:{matches:2,ratings:[8.2,8.4]}
  }}
 };
 const result=Scout.create(snapshot).recruitmentTargets();
 const candidate=result.filter(row=>row.playerId==='talent');
 assert.ok(candidate.some(row=>row.targetClub==='Big 80 FC'));
 assert.ok(candidate.some(row=>row.targetClub==='Elite 85 FC'));
 const big=candidate.find(row=>row.targetClub==='Big 80 FC');
 const elite=candidate.find(row=>row.targetClub==='Elite 85 FC');
 assert.ok(elite.recruitmentPriority>big.recruitmentPriority);
 assert.equal(elite.clubTier,'ELITE_84_PLUS');
 assert.equal(result.some(row=>row.playerId==='old'),false,'older players should not enter the young-talent shortlist');
 assert.equal(result.some(row=>row.playerId==='unproven'),false,'insufficient match evidence must not be described as proven form');
 assert.equal(result.some(row=>row.targetClub==='Mid 79 FC'),false,'clubs below OVR 80 do not receive the large-club advantage');
});

test('recruitment targeting needs a genuinely stronger destination and evidence from a small club',()=>{
 const snapshot={
  players:[{id:'p',name:'Prospect',club:'Source',position:'RW',age:21,ovr:74}],
  clubs:[{name:'Source'},{name:'Near 80'},{name:'Strong 84'}],
  teamRatings:{Source:78,'Near 80':80,'Strong 84':84.5},
  season:{playerSeasonStats:{p:{matches:5,ratings:[7,7.1,7.2,7.3,7.4]}}}
 };
 const rows=Scout.create(snapshot).recruitmentTargets();
 assert.equal(rows.some(row=>row.targetClub==='Near 80'),false,'the club must clear a meaningful strength gap');
 assert.equal(rows.some(row=>row.targetClub==='Strong 84'),true);
});
