'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const WorldSeason=require('../ai/ai-world-season.js');
const Newsroom=require('../ai/ai-world-news.js');
const defaultData=require('../footmot-data.json');

test('season intelligence detects league leaders, close races, form and individual awards from valid data',()=>{
 const snapshot={
  players:[
   {id:'p1',name:'Top Scorer',club:'North FC'},
   {id:'p2',name:'Creator',club:'North FC'},
   {id:'p3',name:'Rival',club:'South FC'}
  ],
  clubs:[
   {name:'North FC',domesticLeague:'League One'},
   {name:'South FC',domesticLeague:'League One'}
  ],
  season:{
   seasonId:'2036/37',
   standings:{'League One':[
    {rank:1,club:'North FC',played:10,win:7,draw:2,loss:1,gf:24,ga:8,form:['W','W','D','W','W']},
    {rank:2,club:'South FC',played:10,win:7,draw:1,loss:2,gf:20,ga:9,form:['L','W','W','W','L']}
   ]},
   playerSeasonStats:{
    p1:{matches:10,goals:12,assists:2,ratings:[7,7,7,7,7,8,8,8,8,9]},
    p2:{matches:10,goals:2,assists:9,ratings:[8,8,8,8,8,7,7,7,7,7]},
    p3:{matches:10,goals:8,assists:3,ratings:[7,7,7,7,7,7,7,7,7,7]}
   }
  }
 };
 const before=JSON.stringify(snapshot);
 const events=WorldSeason.detect(snapshot);
 const types=new Set(events.map(e=>e.type));
 for(const type of ['league_leader','title_race','team_form','league_attack','league_defence','league_top_scorer','league_top_assist','player_form'])assert.ok(types.has(type),type);
 assert.ok(events.some(e=>e.type==='league_top_scorer'&&e.playerId==='p1'&&e.goals===12));
 assert.ok(events.some(e=>e.type==='league_top_assist'&&e.playerId==='p2'&&e.assists===9));
 assert.ok(events.some(e=>e.type==='player_form'&&e.playerId==='p1'&&e.trend==='improving'));
 assert.equal(new Set(events.map(e=>e.id)).size,events.length);
 assert.equal(JSON.stringify(snapshot),before,'season intelligence must not mutate the snapshot');
 assert.deepEqual(WorldSeason.detect(snapshot).map(e=>e.id),events.map(e=>e.id),'event IDs and ordering must be deterministic');
});

test('season intelligence creates factual Newsroom drafts for every supported season event',()=>{
 const events=WorldSeason.detect({
  players:[{id:'p1',name:'Scorer',club:'North FC'}],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{standings:{'League One':[{rank:1,club:'North FC',played:4,win:4,draw:0,loss:0,gf:12,ga:1,form:['W','W','W','W','W']}]},playerSeasonStats:{p1:{goals:8,assists:2,ratings:[7,7,7,7,7,8,8,8,8,9]}}}
 });
 const drafts=Newsroom.generate(events);
 assert.equal(drafts.length,events.length);
 assert.ok(drafts.every(d=>d.status==='DRAFT'&&d.headline&&d.body&&d.sourceEventId));
 assert.ok(drafts.some(d=>d.headline.includes('Scorer')));
});

test('season intelligence preserves missing values and ignores malformed table/player data',()=>{
 const events=WorldSeason.detect({
  players:[null,{id:'__proto__',name:'Prototype',club:'Unknown'}],
  clubs:[null,{name:'Unknown',domesticLeague:'League One'}],
  season:{
   standings:{
    'League One':[
     null,{rank:1,club:'Unknown',played:0,win:0,draw:0,loss:0,gf:null,ga:null,form:'bad'},
     {rank:2,club:'Unknown',played:8,win:null,draw:null,loss:0,gf:-1,ga:'bad'}
    ]
   },
   playerSeasonStats:{}
  }
 });
 assert.deepEqual(events,[]);
 assert.deepEqual(WorldSeason.detect(null),[]);
 assert.deepEqual(WorldSeason.detect({season:{standings:[]}}),[]);
});

test('season intelligence uses a valid rating sample and excludes non-finite or out-of-range ratings',()=>{
 const events=WorldSeason.detect({
  players:[{id:'p1',name:'Player One',club:'North FC'}],
  clubs:[{name:'North FC',domesticLeague:'League One'}],
  season:{
   standings:{'League One':[{rank:1,club:'North FC',played:5,win:3,draw:1,loss:1,gf:9,ga:4}]},
   playerSeasonStats:{p1:{goals:1,assists:0,ratings:[null,'',Infinity,11,8,8,8,8,8,8,8,8]}}
  }
 });
 assert.equal(events.filter(e=>e.type==='player_form').length,0);
});

test('AI World season intelligence is loaded and cached by the offline application shell',()=>{
 const root=path.join(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 assert.match(html,/<script src="ai\/ai-world-season\.js"><\/script>/);
 assert.match(sw,/const C='footmot-v6'/);
 assert.match(sw,/'ai\/ai-world-season\.js'/);
});


test('real FOOTMOT season data produces grounded intelligence for its five leagues',()=>{
 const events=WorldSeason.detect(defaultData);
 const leaders=events.filter(e=>e.type==='league_leader');
 const scorers=events.filter(e=>e.type==='league_top_scorer');
 assert.equal(leaders.length,5);
 assert.equal(scorers.length,5);
 assert.ok(leaders.every(e=>e.points>0&&e.played>0&&e.competition));
 assert.ok(scorers.every(e=>e.goals>0&&e.playerName&&e.competition));
 assert.ok(events.some(e=>e.type==='player_form'));
 const drafts=Newsroom.generate(events);
 assert.equal(drafts.length,events.length);
});
