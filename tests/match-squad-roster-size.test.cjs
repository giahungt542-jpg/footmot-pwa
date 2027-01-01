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

test('registered squad depth is applied once during startup and never manufactured during match preparation',()=>{
 const migration=source.indexOf('async function applyRosterDepthMigration(){');
 const firstInline=source.indexOf('<script>');
 const moduleTag=source.indexOf('<script src="ai/ai-roster-depth.js"></script>');
 const loaderStart=source.indexOf('async function loadData(){');
 const loaderEnd=source.indexOf('\nasync function saveData(',loaderStart);
 assert.ok(moduleTag>=0&&firstInline>moduleTag,
  'roster-depth module must load before application startup scripts execute');
 assert.ok(migration>=0&&loaderStart>migration,
  'the idempotent roster-depth migration must be available before data loading');
 assert.ok(loaderEnd>loaderStart);
 const loader=source.slice(loaderStart,loaderEnd);
 assert.equal((loader.match(/await applyRosterDepthMigration\(\)/g)||[]).length,3,
  'desktop, browser-save and fresh-default loading paths must all migrate once');
 assert.match(migration>=0?source.slice(migration,loaderStart):'',/rosterDepthVersion/);
 assert.match(migration>=0?source.slice(migration,loaderStart):'',/saveData\(\{strict:true\}\)/);
 assert.match(migration>=0?source.slice(migration,loaderStart):'',/PLAYERS=snapshot\.players/);
 assert.match(migration>=0?source.slice(migration,loaderStart):'',/CLUBS=snapshot\.clubs/);
 assert.match(migration>=0?source.slice(migration,loaderStart):'',/SEASON=snapshot\.season/);
 assert.doesNotMatch(availableSource,/applyRosterDepthMigration|FOOTMOTRosterDepth/,
  'match preparation must use registered saved players and only its existing temporary fallback');
});


test('registered clubs with 0, 1 or 10 saved profiles get match-only fillers up to eleven',()=>{
 for(const count of [0,1,10]){
  const PLAYERS=Array.from({length:count},(_,i)=>({
   id:'short-'+count+'-'+i,name:'Registered '+i,club:'Short FC',
   position:i===0?'GK':i%2?'CB':'ST',ovr:75
  }));
  const before=JSON.stringify(PLAYERS);
  const stats=Object.create(null);
  const context={
   PLAYERS,CLUBS:[{name:'Short FC'}],
   ensureSeasonPlayerStats:id=>{
    const key=String(id);
    if(!Object.prototype.hasOwnProperty.call(stats,key))stats[key]={injured:0,suspended:0};
    return stats[key];
   }
  };
  vm.runInNewContext(availableSource+'\nthis.getClubAvailablePool=getClubAvailablePool;',context);
  const result=context.getClubAvailablePool('Short FC');
  assert.equal(result.available.length,11,'saved roster size '+count+' should play with eleven match participants');
  assert.equal(result.unavailable.length,0);
  assert.equal(new Set(result.available.map(p=>String(p.id))).size,11,'temporary IDs must be unique');
  assert.equal(result.available.filter(p=>/^GK/i.test(p.position||'')).length,1,'the temporary XI must have one goalkeeper');
  assert.equal(result.available.filter(p=>String(p.id).startsWith('gen-')).length,11-count);
  assert.equal(JSON.stringify(PLAYERS),before,'match fillers must never be written to the saved roster');
  assert.equal(Object.keys(stats).length,count,'generated profiles must never get season-stat rows');
  assert.ok(PLAYERS.every(p=>!String(p.id).startsWith('gen-')));
 }
});

test('registered undersized clubs still stop when injuries would require more than four extra players beyond their saved roster gap',()=>{
 const PLAYERS=Array.from({length:10},(_,i)=>({
  id:'injury-'+i,name:'Player '+i,club:'Short FC',position:i===0?'GK':'CB',ovr:75
 }));
 const context={
  PLAYERS,CLUBS:[{name:'Short FC'}],
  ensureSeasonPlayerStats:id=>({injured:String(id)!=='injury-9'?1:0,suspended:0})
 };
 vm.runInNewContext(availableSource+'\nthis.getClubAvailablePool=getClubAvailablePool;',context);
 assert.throws(()=>context.getClubAvailablePool('Short FC'),/quá ít cầu thủ sẵn sàng/);
});

test('all active clubs in the shipped save can field at least seven eligible match players without persisting emergency fillers',()=>{
 const data=JSON.parse(fs.readFileSync(path.join(__dirname,'..','footmot-data.json'),'utf8'));
 const activeClubs=new Set(Object.values(data.season.standings||{}).flat().map(row=>row.club));
 const stats=Object.assign(Object.create(null),data.season.playerSeasonStats||{});
 const statsKeysBefore=new Set(Object.keys(stats));
 const playersBefore=JSON.stringify(data.players);
 const PLAYERS=data.players;
 const context={
  PLAYERS,CLUBS:data.clubs,
  ensureSeasonPlayerStats:id=>{
   const key=String(id);
   if(!Object.prototype.hasOwnProperty.call(stats,key))stats[key]={injured:0,suspended:0};
   return stats[key];
  }
 };
 vm.runInNewContext(availableSource+'\nthis.getClubAvailablePool=getClubAvailablePool;',context);
 for(const club of activeClubs){
  const result=context.getClubAvailablePool(club);
  const savedCount=PLAYERS.filter(player=>player.club===club).length;
  assert.ok(result.available.length>=7,club+' must meet the seven-player match minimum');
  assert.ok(result.available.some(p=>/^GK/i.test(p.position||'')),club+' must have a goalkeeper');
  assert.equal(new Set(result.available.map(p=>String(p.id))).size,result.available.length,club+' must not contain duplicate IDs');
  if(savedCount<=1)assert.equal(result.available.length,11,club+' with 0/1 saved profiles should receive a full match-only fallback squad');
  if(savedCount===10)assert.ok(result.available.some(p=>String(p.id).startsWith('gen-')),club+' should fill its missing registered roster slot');
 }
 assert.equal(JSON.stringify(PLAYERS),playersBefore,'save data must not acquire temporary match-only players');
 assert.deepEqual(Object.keys(stats).filter(id=>id.startsWith('gen-')&&!statsKeysBefore.has(id)),[],
  'temporary IDs must not acquire new season-stat records, even when legacy generated-ID rows already exist');
});
