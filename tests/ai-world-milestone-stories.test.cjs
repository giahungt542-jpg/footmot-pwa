'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const WorldEvents=require('../ai/ai-world-events.js');
const Newsroom=require('../ai/ai-world-news.js');

test('AI World and Newsroom create evidence-backed brace and multi-assist drafts from league and knockout events',()=>{
 const snapshot={season:{
  matchHistory:[{
   id:'milestone-league',competition:'League One',round:'Vòng 12',
   home:'North FC',away:'South FC',scoreHome:2,scoreAway:0,
   events:[
    {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward',assistId:55,assist:'Creative Midfielder'},
    {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward',assistId:55,assist:'Creative Midfielder'}
   ]
  }],
  brackets:{'Champions League':{
   qf:[{legs:[{
    id:'milestone-knockout',round:'Tứ kết · Lượt đi',home:'North FC',away:'East FC',scoreHome:2,scoreAway:1,
    events:[
     {type:'goal',team:'home',scorerId:'p3',scorer:'Cup Striker',assistId:77,assist:'Cup Creator'},
     {type:'goal',team:'home',scorerId:'p4',scorer:'Second Striker',assistId:77,assist:'Cup Creator'}
    ]
   }]}],sf:[],final:null
  }}
 }};
 const before=JSON.stringify(snapshot);
 const events=WorldEvents.detect(snapshot);
 const brace=events.find(e=>e.type==='brace'&&e.matchId==='milestone-league');
 const leagueAssists=events.find(e=>e.type==='multi_assist'&&e.matchId==='milestone-league');
 const cupAssists=events.find(e=>e.type==='multi_assist'&&e.matchId==='milestone-knockout');
 assert.ok(brace&&leagueAssists&&cupAssists);
 assert.equal(brace.playerId,0);
 assert.equal(brace.goals,2);
 assert.equal(leagueAssists.playerId,55);
 assert.equal(cupAssists.playerId,77);
 assert.equal(brace.competition,'League One');
 assert.equal(cupAssists.competition,'Champions League');
 assert.equal(events.some(e=>e.type==='hat_trick'&&e.matchId==='milestone-league'),false);
 const drafts=Newsroom.generate(events);
 const braceDraft=drafts.find(d=>d.sourceEventId===brace.id);
 const assistDraft=drafts.find(d=>d.sourceEventId===leagueAssists.id);
 const cupDraft=drafts.find(d=>d.sourceEventId===cupAssists.id);
 assert.ok(braceDraft&&braceDraft.status==='DRAFT');
 assert.match(braceDraft.headline,/Star Forward.*cú đúp/);
 assert.ok(assistDraft&&assistDraft.status==='DRAFT');
 assert.match(assistDraft.headline,/Creative Midfielder.*kiến tạo/);
 assert.ok(cupDraft&&cupDraft.status==='DRAFT');
 assert.equal(cupDraft.competition,'Champions League');
 assert.equal(cupDraft.round,'Tứ kết · Lượt đi');
 assert.equal(JSON.stringify(snapshot),before);
});

test('AI World does not aggregate name-only assists into a multi-assist story',()=>{
 const events=WorldEvents.detect({season:{matchHistory:[{
  id:'invalid-assist-match',competition:'League One',home:'North FC',away:'South FC',scoreHome:2,scoreAway:0,
  events:[
   {type:'goal',team:'North FC',scorerId:'p1',scorer:'Scorer',assist:'Same Name'},
   {type:'goal',team:'North FC',scorerId:'p2',scorer:'Second Scorer',assistId:null,assist:'Same Name'}
  ]
 }]}});
 assert.equal(events.some(e=>e.type==='multi_assist'),false);
});

test('AI World keeps hat-tricks distinct from braces',()=>{
 const events=WorldEvents.detect({season:{matchHistory:[{
  id:'hat-trick-match',competition:'League One',home:'North FC',away:'South FC',scoreHome:3,scoreAway:0,
  events:[
   {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward'},
   {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward'},
   {type:'goal',team:'North FC',scorerId:0,scorer:'Star Forward'}
  ]
 }]}});
 assert.equal(events.some(e=>e.type==='hat_trick'&&e.playerId===0),true);
 assert.equal(events.some(e=>e.type==='brace'&&e.playerId===0),false);
});
