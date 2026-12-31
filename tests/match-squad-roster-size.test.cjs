'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const start=source.indexOf('function getClubAvailablePool(');
const end=source.indexOf('\nfunction tickUnavailableForMatch',start);
assert.ok(start>=0&&end>start,'registered roster availability source should exist');
const availableSource=source.slice(start,end);

function roster(){
 return [
  {id:'gk',name:'GK',club:'Eleven FC',position:'GK',ovr:80},
  ...Array.from({length:4},(_,i)=>({id:'def-'+i,name:'Def '+i,club:'Eleven FC',position:i<2?'CB':i===2?'LB':'RB',ovr:78})),
  ...Array.from({length:3},(_,i)=>({id:'mid-'+i,name:'Mid '+i,club:'Eleven FC',position:'CM',ovr:78})),
  ...Array.from({length:3},(_,i)=>({id:'fwd-'+i,name:'Fwd '+i,club:'Eleven FC',position:i===1?'LW':'ST',ovr:78}))
 ];
}

test('a registered eleven-player club remains eleven players with no generated substitute',()=>{
 const PLAYERS=roster();
 const context={
  PLAYERS,CLUBS:[{name:'Eleven FC'}],
  ensureSeasonPlayerStats:()=>({injured:0,suspended:0})
 };
 vm.runInNewContext(availableSource+'\nthis.getClubAvailablePool=getClubAvailablePool;',context);
 const result=context.getClubAvailablePool('Eleven FC');
 assert.equal(result.available.length,11);
 assert.equal(result.unavailable.length,0);
 assert.equal(result.available.some(p=>String(p.id).startsWith('gen-')),false);
 assert.equal(PLAYERS.length,11);
});

test('when one starter is unavailable the eleven-player squad has only ten eligible players, not a fake bench',()=>{
 const PLAYERS=roster();
 const context={
  PLAYERS,CLUBS:[{name:'Eleven FC'}],
  ensureSeasonPlayerStats:id=>({injured:String(id)==='def-0'?2:0,suspended:0})
 };
 vm.runInNewContext(availableSource+'\nthis.getClubAvailablePool=getClubAvailablePool;',context);
 const result=context.getClubAvailablePool('Eleven FC');
 assert.equal(result.available.length,10);
 assert.equal(result.unavailable.length,1);
 assert.equal(result.unavailable[0].id,'def-0');
 assert.equal(result.available.some(p=>String(p.id).startsWith('gen-')),false);
});

test('automatic squad expansion is not invoked during load or match preparation',()=>{
 assert.doesNotMatch(source,/ensureAllClubSquadDepth|ensureClubSquadDepth/,
  'squad depth must come from registered players and confirmed transfers, not silent NPC generation');
});
