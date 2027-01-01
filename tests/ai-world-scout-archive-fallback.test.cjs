'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Scout=require('../ai/ai-scout-tactical-analyst.js');

function baseSnapshot(overrides={}){
 const players=[
  {id:'prospect',name:'Young Prospect',club:'Small FC',position:'ST',age:20,ovr:76},
  ...Array.from({length:8},(_,i)=>({id:'small-'+i,name:'Small '+i,club:'Small FC',position:['GK','CB','LB','RB','CDM','CM','LW','RW'][i],age:25,ovr:72})),
  ...Array.from({length:11},(_,i)=>({id:'elite-'+i,name:'Elite '+i,club:'Elite FC',position:['GK','CB','CB','LB','RB','CDM','CM','CAM','LW','RW','ST'][i],age:25,ovr:87}))
 ];
 return {
  players,
  clubs:[{name:'Small FC'},{name:'Elite FC'}],
  teamRatings:{'Small FC':74,'Elite FC':87},
  season:{
   seasonId:'2040/41',
   playerSeasonStats:{},
   matchHistory:[],
   history:[{
    seasonId:'2039/40',
    playerSeasonStats:{prospect:{matches:8,goals:4,assists:2,ratings:[7.6,7.7,7.8,7.5,7.9,7.8,7.7,7.9]}},
    matchHistory:[{id:'old-match',home:'Small FC',away:'Elite FC',scoreHome:1,scoreAway:0}]
   }]
  },
  ...overrides
 };
}

test('transfer scouting uses the latest completed archive when a new season has no live evidence',()=>{
 const snapshot=baseSnapshot();
 const rows=Scout.create(snapshot).recruitmentTargets();
 const offer=rows.find(row=>row.playerId==='prospect'&&row.targetClub==='Elite FC');
 assert.ok(offer,'a proven young player should remain visible to big clubs during the post-rollover transfer window');
 assert.equal(offer.ratingSampleSize,8);
 assert.equal(offer.ratingAverage,7.74);
 assert.equal(offer.goals,4);
 assert.equal(offer.assists,2);
});

test('live current-season evidence takes precedence over archived performance',()=>{
 const snapshot=baseSnapshot();
 snapshot.season.playerSeasonStats={prospect:{matches:5,goals:0,assists:0,ratings:[6.1,6.2,6.4,6.3,6.2]}};
 snapshot.season.matchHistory=[{id:'current-match',home:'Small FC',away:'Elite FC',scoreHome:0,scoreAway:0}];
 const rows=Scout.create(snapshot).recruitmentTargets();
 assert.equal(rows.some(row=>row.playerId==='prospect'),false,
  'poor current form must not be overwritten by last season\'s stronger rating');
});

test('scouting uses only the newest archived season rather than cherry-picking older form',()=>{
 const snapshot=baseSnapshot();
 snapshot.season.history.push({
  seasonId:'2040/41',
  playerSeasonStats:{prospect:{matches:5,goals:0,assists:0,ratings:[6.0,6.1,6.2,6.1,6.0]}},
  matchHistory:[{id:'latest-match',home:'Small FC',away:'Elite FC',scoreHome:0,scoreAway:1}]
 });
 const rows=Scout.create(snapshot).recruitmentTargets();
 assert.equal(rows.some(row=>row.playerId==='prospect'),false,
  'a poor latest archive must not fall back to a better but older season');
});
