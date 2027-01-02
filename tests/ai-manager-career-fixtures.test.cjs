'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Fixtures=require('../ai/ai-manager-career-fixtures.js');

const teams=Array.from({length:20},(_,index)=>'Club '+String(index+1).padStart(2,'0'));

function legacyRoundPairs(input,round){
 const size=input.length,m=size-1,r=round%m,rest=input.slice(1);
 const order=[input[0],...rest.slice(r),...rest.slice(0,r)];
 return Array.from({length:size/2},(_,index)=>{
  let pair=[order[index],order[size-1-index]];
  if(index===0&&r%2)pair.reverse();
  return round>=m?pair.reverse():pair;
 });
}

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

test('rejects missing, duplicate and malformed real-club lists',()=>{
 assert.equal(Fixtures.build('2037/38','Premier League',teams.slice(0,1)).error,'requires-2-or-more-unique-real-teams');
 assert.equal(Fixtures.build('2037/38','Premier League',[...teams.slice(0,19),teams[0]]).error,'requires-2-or-more-unique-real-teams');
 assert.equal(Fixtures.build('2037/38','Premier League',['Club 1','  ']).error,'requires-2-or-more-unique-real-teams');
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

test('calendar validator confirms one immutable 20-club participant set across every round',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 const altered=structuredClone(calendar);
 altered.teams[19]='Unexpected Club';
 assert.equal(Fixtures.validate(altered).ok,false,
  'a calendar cannot silently replace a club while retaining old fixtures');
 const alteredVenue=structuredClone(calendar);
 const first=alteredVenue.fixtures[0],second=alteredVenue.fixtures.find(item=>
  item.round!==first.round&&item.home===first.away&&item.away===first.home);
 assert.ok(second);
 second.home=first.home;
 second.away=first.away;
 second.id=Fixtures.fixtureId(second.seasonId,second.leagueName,second.round,second.home,second.away);
 assert.equal(Fixtures.validate(alteredVenue).ok,false,
  'both meetings between a pair must be at opposite venues');
});
 
test('next fixture resolves the earliest unplayed fixture for a club',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 const next=Fixtures.nextFixture(calendar,teams[0]);
 assert.equal(next.ok,true);
 assert.equal(next.fixture.round,1);
 assert.ok([next.fixture.home,next.fixture.away].includes(teams[0]));
 assert.equal(next.remaining,38);
 assert.equal(Fixtures.nextFixture(calendar,'Unknown FC').error,'unknown-club');
});
 
test('fixture completion is immutable, validates scores and rejects duplicate result writes',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 const scheduled=calendar.fixtures[0];
 const done=Fixtures.complete(calendar,scheduled.id,2,1,'2037-08-01T15:00:00.000Z');
 assert.equal(done.ok,true);
 assert.equal(done.fixture.status,'played');
 assert.deepEqual(done.fixture.result,{homeGoals:2,awayGoals:1,playedAt:'2037-08-01T15:00:00.000Z'});
 assert.equal(calendar.fixtures[0].status,'scheduled',
  'the source calendar remains unchanged until its caller commits the returned copy');
 assert.equal(Fixtures.nextFixture(done.calendar,scheduled.home).remaining,37);
 assert.equal(Fixtures.complete(done.calendar,scheduled.id,2,1,'2037-08-01T15:00:00.000Z').error,'fixture-already-played');
 assert.equal(Fixtures.complete(calendar,scheduled.id,-1,1,'2037-08-01T15:00:00.000Z').error,'invalid-result');
 assert.equal(Fixtures.complete(calendar,scheduled.id,1,1,'not-a-date').error,'invalid-result');
});
 
test('calendar validator rejects invalid played-result payloads',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 const fixture=calendar.fixtures[0];
 fixture.status='played';
 fixture.result={homeGoals:1,awayGoals:-1,playedAt:'2037-08-01T15:00:00.000Z'};
 assert.equal(Fixtures.validate(calendar).ok,false);
});


test('calendar fixtures exactly match the existing Match Engine roundPairs rotation',()=>{
 const calendar=Fixtures.build('2037/38','Premier League',teams);
 for(let round=0;round<38;round++){
  const actual=calendar.fixtures.filter(fixture=>fixture.round===round+1)
   .sort((a,b)=>a.matchIndex-b.matchIndex)
   .map(fixture=>[fixture.home,fixture.away]);
  assert.deepEqual(actual,legacyRoundPairs(teams,round),'round '+(round+1)+' must match Match Engine');
 }
});


test('fixture results must advance in order and cannot skip earlier rounds',()=>{
 let calendar=Fixtures.build('2037/38','Premier League',teams);
 const next=Fixtures.nextFixture(calendar,teams[0]);
 assert.equal(next.fixture.round,1);
 const roundState=Fixtures.nextRound(calendar);
 assert.equal(roundState.round,1);
 assert.equal(roundState.fixtures.length,10);
 const roundTwo=calendar.fixtures.find(fixture=>fixture.round===2&&
  (fixture.home===teams[0]||fixture.away===teams[0]));
 assert.ok(roundTwo);
 assert.equal(Fixtures.complete(calendar,roundTwo.id,1,0,'2037-08-08T15:00:00.000Z').error,
  'fixture-out-of-order');
 const firstDone=Fixtures.complete(calendar,next.fixture.id,1,0,'2037-08-01T15:00:00.000Z');
 assert.equal(firstDone.ok,true);
 assert.equal(Fixtures.nextRound(firstDone.calendar).round,1,
  'the league remains in round one while any other match in the round is pending');
 assert.equal(Fixtures.nextRound(firstDone.calendar).fixtures.length,9);
 assert.equal(Fixtures.complete(firstDone.calendar,roundTwo.id,1,0,'2037-08-08T15:00:00.000Z').error,
  'fixture-out-of-order');
 const corrupted=structuredClone(calendar);
 const future=corrupted.fixtures.find(fixture=>fixture.id===roundTwo.id);
 future.status='played';
 future.result={homeGoals:1,awayGoals:0,playedAt:'2037-08-08T15:00:00.000Z'};
 assert.equal(Fixtures.validate(corrupted).error,'fixture-out-of-order');
 for(const fixture of calendar.fixtures.filter(item=>item.round===1)){
  const done=Fixtures.complete(calendar,fixture.id,1,1,'2037-08-01T15:00:00.000Z');
  assert.equal(done.ok,true);
  calendar=done.calendar;
 }
 assert.equal(Fixtures.nextRound(calendar).round,2,
  'the league advances only when all ten matches from the prior round are complete');
 const completed=Fixtures.complete(calendar,roundTwo.id,2,1,'2037-08-08T15:00:00.000Z');
 assert.equal(completed.ok,true,
  'round two becomes available only after all participating clubs finish round one');
});


test('manager calendar can archive completed pre-appointment rounds without inventing scores',()=>{
 const teams=Array.from({length:20},(_,index)=>'Historical FC '+String(index+1).padStart(2,'0'));
 const built=Fixtures.build('2037/38','Premier League',teams);
 assert.equal(built.ok,true);
 const archived=Fixtures.markPriorRounds(built,7);
 assert.equal(archived.ok,true);
 assert.equal(archived.calendar.fixtures.filter(row=>row.status==='historical').length,70);
 assert.ok(archived.calendar.fixtures.filter(row=>row.status==='historical').every(row=>row.result===null));
 assert.equal(Fixtures.validate(archived.calendar).ok,true);
 assert.equal(Fixtures.nextRound(archived.calendar).round,8);
 const full=Fixtures.markPriorRounds(built,38);
 assert.equal(full.ok,true);
 assert.equal(Fixtures.nextRound(full.calendar).round,null);
 assert.equal(Fixtures.markPriorRounds(built,39).error,'invalid-completed-rounds');
});

test('odd real-club leagues create byes without synthetic teams and infer unequal played counts',()=>{
 const teams=Array.from({length:7},(_,index)=>'Real Club '+(index+1));
 const calendar=Fixtures.build('2037/38','League Odd',teams);
 assert.equal(calendar.ok,true);
 assert.equal(calendar.teamCount,7);
 assert.equal(calendar.roundsPerLeg,7);
 assert.equal(calendar.roundCount,14);
 assert.equal(calendar.matchesPerRound,3);
 assert.equal(calendar.fixtures.length,42);
 assert.deepEqual(calendar.teams,teams);
 for(let round=1;round<=calendar.roundCount;round++){
  const current=Fixtures.nextRound(round===1?calendar:Fixtures.markPriorRounds(calendar,round-1).calendar);
  assert.equal(current.round,round);
  assert.equal(current.fixtures.length,3);
  assert.equal(current.byeTeams.length,1);
 }
 const first=Fixtures.nextRound(calendar);
 const firstBye=first.byeTeams[0];
 let progressed=calendar;
 for(const fixture of first.fixtures){
  const done=Fixtures.complete(progressed,fixture.id,1,0,
   '2037-08-01T15:00:00.000Z');
  assert.equal(done.ok,true);
  progressed=done.calendar;
 }
 const counts=Fixtures.expectedPlayedCounts(calendar,1);
 assert.equal(counts.ok,true);
 assert.equal(counts.counts[firstBye],0);
 assert.equal(Object.values(counts.counts).filter(value=>value===1).length,6);
 const rows=teams.map(club=>({club,played:counts.counts[club]}));
 const inferred=Fixtures.inferCompletedRounds(calendar,rows);
 assert.equal(inferred.ok,true);
 assert.equal(inferred.completedRounds,1);
 assert.equal(Fixtures.nextRound(progressed).round,2);
 const archived=Fixtures.markPriorRounds(calendar,3);
 assert.equal(archived.ok,true);
 assert.equal(archived.calendar.fixtures.filter(row=>row.status==='historical').length,9);
 assert.equal(archived.calendar.fixtures.every(row=>row.result===null),true);
});

test('double round-robin calendars adapt across every supported league size',()=>{
 for(let count=2;count<=64;count++){
  const participants=Array.from({length:count},(_,index)=>'League '+count+' Club '+(index+1));
  const calendar=Fixtures.build('2037/38','League '+count,participants);
  const expectedRounds=count%2===0?(count-1)*2:count*2;
  const expectedFixtures=count*(count-1);
  assert.equal(calendar.ok,true,'league size '+count);
  assert.equal(calendar.teamCount,count);
  assert.equal(calendar.roundCount,expectedRounds);
  assert.equal(calendar.fixtures.length,expectedFixtures);
  assert.equal(Fixtures.validate(calendar).ok,true,'calendar size '+count);
  const matchesByPair=new Map();
  const appearances=new Map(participants.map(name=>[name,0]));
  for(const fixture of calendar.fixtures){
   const key=[fixture.home,fixture.away].sort().join('|');
   matchesByPair.set(key,(matchesByPair.get(key)||[]).concat(fixture));
   appearances.set(fixture.home,appearances.get(fixture.home)+1);
   appearances.set(fixture.away,appearances.get(fixture.away)+1);
  }
  assert.equal(matchesByPair.size,count*(count-1)/2);
  for(const [pair,meetings] of matchesByPair){
   assert.equal(meetings.length,2,'two legs for '+pair+' in '+count+'-team league');
   assert.equal(meetings[0].home,meetings[1].away);
   assert.equal(meetings[0].away,meetings[1].home);
  }
  assert.ok([...appearances.values()].every(value=>value===2*(count-1)));
  for(let round=1;round<=expectedRounds;round++){
   const roundFixtures=calendar.fixtures.filter(item=>item.round===round);
   assert.equal(roundFixtures.length,Math.floor(count/2));
   const roundTeams=roundFixtures.flatMap(item=>[item.home,item.away]);
   assert.equal(new Set(roundTeams).size,roundTeams.length);
   assert.equal(roundTeams.length,count-(count%2));
  }
 }
});
