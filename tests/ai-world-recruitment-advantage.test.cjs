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
  players,clubs:[{name:'Small FC'},{name:'Big 80 FC'},{name:'Elite 85 FC'},{name:'Mid 79 FC'},{name:'Exactly 80 FC'},{name:'Exactly 84 FC'}],
  teamRatings:{'Small FC':74,'Big 80 FC':81.5,'Elite 85 FC':85,'Mid 79 FC':79.5,'Exactly 80 FC':80,'Exactly 84 FC':84},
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
 assert.equal(elite.clubTier,'ELITE_85_PLUS');
 assert.equal(result.some(row=>row.playerId==='old'),false,'older players should not enter the young-talent shortlist');
 assert.equal(result.some(row=>row.playerId==='unproven'),false,'insufficient match evidence must not be described as proven form');
 assert.equal(result.some(row=>row.targetClub==='Mid 79 FC'),false,'clubs below OVR 80 do not receive the large-club advantage');
 assert.equal(result.some(row=>row.targetClub==='Exactly 80 FC'),false,'the large-club advantage starts strictly above OVR 80');
 const exactly84=candidate.find(row=>row.targetClub==='Exactly 84 FC');
 assert.ok(exactly84,'OVR 84 is still in the over-80 large-club tier');
 assert.equal(exactly84.clubTier,'BIG_80_PLUS','the elite tier starts strictly above OVR 84');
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


test('off-season recruitment reuses the latest archived season when the live ledger was reset',()=>{
 const players=[
  {id:'archive-talent',name:'Archived Young Forward',club:'Small FC',position:'ST',age:20,ovr:76},
  ...Array.from({length:2},(_,i)=>({id:'big-'+i,name:'Big '+i,club:'Big 80 FC',position:i?'CM':'ST',age:25,ovr:82})),
  ...Array.from({length:4},(_,i)=>({id:'elite-'+i,name:'Elite '+i,club:'Elite 85 FC',position:['ST','LW','CM','CB'][i],age:25,ovr:85}))
 ];
 const archiveStats={
  'archive-talent':{matches:8,goals:4,assists:2,ratings:[7.4,7.5,7.3,7.8,7.6,7.4,7.7,7.5]}
 };
 const snapshot={
  players,
  clubs:[{name:'Small FC'},{name:'Big 80 FC'},{name:'Elite 85 FC'}],
  teamRatings:{'Small FC':74,'Big 80 FC':81.5,'Elite 85 FC':85},
  season:{
   seasonId:'2037/38',
   playerSeasonStats:{},
   history:[
    {seasonId:'2035/36',playerSeasonStats:{'archive-talent':{matches:5,ratings:[6.8,6.9,7,7.1,7]}}},
    {seasonId:'2036/37',playerSeasonStats:archiveStats}
   ]
  }
 };
 const result=Scout.create(snapshot).recruitmentTargets({limit:20});
 const candidate=result.filter(row=>row.playerId==='archive-talent');
 assert.ok(candidate.some(row=>row.targetClub==='Big 80 FC'),
  'a just-completed season prospect should remain discoverable after rollover');
 assert.ok(candidate.some(row=>row.targetClub==='Elite 85 FC'),
  'OVR 84+ clubs should retain their stronger recruitment edge in the off-season');
 const elite=candidate.find(row=>row.targetClub==='Elite 85 FC');
 assert.equal(elite.ratingSampleSize,8);
 assert.equal(elite.appearances,8);
 assert.equal(elite.goals,4);
 assert.equal(elite.assists,2);
 assert.equal(elite.clubTier,'ELITE_85_PLUS');
});

test('live current-season evidence takes precedence over older archived scouting data',()=>{
 const snapshot={
  players:[{id:'p',name:'Prospect',club:'Source',position:'RW',age:21,ovr:74}],
  clubs:[{name:'Source'},{name:'Strong 84'}],
  teamRatings:{Source:74,'Strong 84':84.5},
  season:{
   playerSeasonStats:{p:{matches:5,goals:1,ratings:[7.1,7.2,7.3,7.2,7.4]}},
   history:[{seasonId:'2035/36',playerSeasonStats:{p:{matches:8,goals:8,ratings:[9,9,9,9,9,9,9,9]}}}]
  }
 };
 const candidate=Scout.create(snapshot).recruitmentTargets().find(row=>row.playerId==='p');
 assert.ok(candidate);
 assert.equal(candidate.ratingSampleSize,5);
 assert.equal(candidate.appearances,5);
 assert.equal(candidate.goals,1);
 assert.equal(candidate.ratingAverage,7.24);
});
