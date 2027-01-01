'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');

const teams=Array.from({length:20},(_,index)=>'Club '+String(index+1).padStart(2,'0'));

test('builds exactly 38 rounds with 10 unique fixtures per round',()=>{
 const result=Fixtures.build('2037/38','Premier League',teams);
 assert.equal(result.ok,true);
 assert.equal(result.fixtures.length,380);
 assert.equal(result.roundCount,38);
 for(let round=1;round<=38;round++){
  const matches=result.fixtures.filter(fixture=>fixture.round===round);
  assert.equal(matches.length,10);
  const participants=matches.flatMap(fixture=>[fixture.home,fixture.away]);
  assert.equal(new Set(participants).size,20);
 }
 assert.equal(Fixtures.validate(result).ok,true);
});

test('every pair meets twice with home and away reversed across the two legs',()=>{
 const result=Fixtures.build('2037/38','Premier League',teams);
 const pairs=new Map();
 for(const fixture of result.fixtures){
  const key=[fixture.home,fixture.away].sort().join('|');
  if(!pairs.has(key))pairs.set(key,[]);
  pairs.get(key).push(fixture);
 }
 assert.equal(pairs.size,190);
 for(const meetings of pairs.values()){
  assert.equal(meetings.length,2);
  assert.equal(meetings[0].home,meetings[1].away);
  assert.equal(meetings[0].away,meetings[1].home);
  assert.notEqual(meetings[0].round,meetings[1].round);
 }
});

test('fixture IDs and order are deterministic and input teams are not mutated',()=>{
 const input=teams.slice(),before=input.slice();
 const first=Fixtures.build('2037/38','Premier League',input);
 const second=Fixtures.build('2037/38','Premier League',input);
 assert.deepEqual(first.fixtures,second.fixtures);
 assert.deepEqual(input,before);
 assert.notEqual(first.fixtures[0].id,Fixtures.build('2038/39','Premier League',input).fixtures[0].id);
 assert.notEqual(first.fixtures[0].id,Fixtures.build('2037/38','Serie A',input).fixtures[0].id);
});

test('rejects missing, duplicate and malformed team lists',()=>{
 assert.equal(Fixtures.build('2037/38','Premier League',teams.slice(0,19)).error,'requires-20-unique-teams');
 assert.equal(Fixtures.build('2037/38','Premier League',[...teams.slice(0,19),teams[0]]).error,'requires-20-unique-teams');
 assert.equal(Fixtures.build('','Premier League',teams).error,'invalid-input');
});

test('validator rejects duplicate IDs and a club scheduled twice in one round',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 const duplicateId=structuredClone(calendar);
 duplicateId.fixtures[1].id=duplicateId.fixtures[0].id;
 assert.equal(Fixtures.validate(duplicateId).ok,false);
 const duplicateTeam=structuredClone(calendar);
 duplicateTeam.fixtures[1].home=duplicateTeam.fixtures[0].home;
 assert.equal(Fixtures.validate(duplicateTeam).ok,false);
});
