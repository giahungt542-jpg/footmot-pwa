'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const RosterDepth=require('../ai/ai-roster-depth.js');

const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function readDefaultArray(marker){
 const start=html.indexOf(marker);
 assert.ok(start>=0,'default data marker must exist: '+marker);
 const arrayStart=start+marker.length;
 const arrayEnd=html.indexOf('];',arrayStart);
 assert.ok(arrayEnd>arrayStart,'default array must be closed: '+marker);
 return JSON.parse(html.slice(arrayStart,arrayEnd+1));
}
function defaultSnapshot(){
 return {
  players:readDefaultArray('const DEFAULT_PLAYERS = '),
  clubs:readDefaultArray('const DEFAULT_CLUBS = '),
  season:{seasonId:'2033/34',standings:{},teamPowerMods:{}}
 };
}
const normalize=RosterDepth.normalizeName;

test('roster-depth migration expands every shipped club with real and generated depth, without changing existing players',()=>{
 const snapshot=defaultSnapshot();
 const beforePlayers=JSON.parse(JSON.stringify(snapshot.players));
 const originalIds=new Set(snapshot.players.map(player=>String(player.id)));
 const originalNames=new Set(snapshot.players.map(player=>normalize(player.name)));
 const result=RosterDepth.apply(snapshot);

 assert.equal(result.changed,true);
 assert.equal(snapshot.season.rosterDepthVersion,RosterDepth.version);
 assert.ok(result.playersAdded>0);
 assert.ok(result.curatedAdded>0);
 assert.ok(result.generatedAdded>0);
 assert.equal(snapshot.clubs.filter(club=>Object.hasOwn(RosterDepth.TARGET_SIZE,club.name)).length,
  Object.keys(RosterDepth.TARGET_SIZE).length-1,'the default catalog omits only the save-specific Rhinewald FC record');

 for(const [clubName,target] of Object.entries(RosterDepth.TARGET_SIZE)){
  const clubRecord=snapshot.clubs.find(club=>club.name===clubName);
  if(!clubRecord) continue;
  const roster=snapshot.players.filter(player=>player.club===clubName);
  assert.ok(roster.length>=target,clubName+' should reach its target registered squad size');
  assert.equal(result.rosterAfter[clubName],roster.length);
  assert.equal(clubRecord.size,roster.length,
   clubName+' saved squad size should match its actual registered player count');
  assert.ok(roster.every(player=>Number(player.ovr)>=55&&Number(player.ovr)<=92),
   clubName+' player OVR values must stay in the configured bounds');
  assert.ok(roster.every(player=>String(player.id||'').length>0),clubName+' profiles need stable IDs');
 }
 const ids=snapshot.players.map(player=>String(player.id));
 assert.equal(new Set(ids).size,ids.length,'migration must not create duplicate player IDs');
 const newPlayers=snapshot.players.filter(player=>!originalIds.has(String(player.id)));
 const newNames=newPlayers.map(player=>normalize(player.name));
 assert.equal(new Set(newNames).size,newNames.length,'new player names must be unique');
 assert.ok(newNames.every(name=>name&&!originalNames.has(name)),
  'new profiles must not duplicate existing real/stylised player names');
 assert.ok(newPlayers.every(player=>player.rosterSource&&player.rosterSeason),
  'new profiles must identify their source and roster season');
 assert.deepEqual(snapshot.players.slice(0,beforePlayers.length),beforePlayers,
  'existing player IDs, OVR, traits, transfers and career records must remain unchanged');
});

test('historical and contemporary club identities are explicit and tied to the requested clubs',()=>{
 const snapshot=defaultSnapshot();
 RosterDepth.apply(snapshot);
 const identity=clubName=>snapshot.clubs.find(club=>club.name===clubName);
 const expected={
  'Blueburns':'Chelsea',
  'Red Mortar':'Arsenal',
  'Devilguy FC':'Manchester United',
  'Asva Mikza':'AC Milan',
  'Turino':'Juventus',
  'Re_Al Madrino':'Real Madrid',
  'Varcerona FC':'Barcelona',
  'WSG':'Paris Saint-Germain',
  'Baron Zurich':'Bayern Munich',
  'Baron Zaventer':'Bayer Leverkusen',
  'Tottem - Praham':'Tottenham Hotspur',
  'Loverpool':'Liverpool',
  'Mansight City':'Manchester City',
  'Ahove & Sabaori':'Brighton & Hove Albion',
  'Bournmeth':'AFC Bournemouth',
  'A.T Marcia FC':'Atlético de Madrid',
  'Brock & Saga':'Borussia Dortmund',
  'Sevilla Azul':'Sevilla FC',
  'Sanpoli':'Napoli',
  'Lazio':'Lazio',
  'Irlo Mikza':'Inter Milan',
  'AS Roma':'AS Roma',
  'Atalanta':'Atalanta',
  'RB Leipzig':'RB Leipzig',
  'Eintracht Frankfurt':'Eintracht Frankfurt'
 };
 for(const [club,realTeam] of Object.entries(expected)){
  const saved=identity(club);
  assert.ok(saved,club+' should exist');
  assert.equal(saved.realWorldIdentity,realTeam,club+' should map to '+realTeam);
  assert.ok(saved.rosterEra,club+' should carry a declared roster era');
  assert.ok(saved.rosterSource,club+' should carry its roster provenance');
 }
 for(const club of ['Blueburns','Red Mortar','Devilguy FC','Asva Mikza','Turino']){
  const info=RosterDepth.IDENTITY[club];
  assert.equal(info.kind,'historical');
 }
 for(const club of ['RB Leipzig','Atalanta','Eintracht Frankfurt','Brock & Saga','A.T Marcia FC']){
  const info=RosterDepth.IDENTITY[club];
  assert.equal(info.kind,'modern');
 }
});

test('selected historical and contemporary player profiles are available after migration',()=>{
 const snapshot=defaultSnapshot();
 RosterDepth.apply(snapshot);
 const contains=(club,name)=>snapshot.players.some(player=>
  player.club===club&&normalize(player.name)===normalize(name));
 for(const [club,name] of [
  ['Blueburns','Hernán Crespo'],
  ['Red Mortar','José Antonio Reyes'],
  ['Devilguy FC','Ole Gunnar Solskjær'],
  ['Asva Mikza','Rui Costa'],
  ['Turino','Claudio Marchisio'],
  ['A.T Marcia FC','Jan Oblak'],
  ['Brock & Saga','Gregor Kobel'],
  ['Sanpoli','Kevin De Bruyne'],
  ['Ahove & Sabaori','Bart Verbruggen'],
  ['Bournmeth','António Silva'],
  ['RB Leipzig','Johan Bakayoko'],
  ['Atalanta','Odilon Kossounou'],
  ['Eintracht Frankfurt','Can Uzun']
 ]){
  assert.ok(contains(club,name),club+' should include '+name);
 }
});

test('club team power is rebalanced from the selected XI while the three named modern teams sit below the league-leading tier',()=>{
 const snapshot=defaultSnapshot();
 RosterDepth.apply(snapshot);
 for(const [clubName,target] of Object.entries(RosterDepth.TARGET_POWER)){
  const club=snapshot.clubs.find(row=>row.name===clubName);
  if(!club) continue;
  const actual=RosterDepth.calculateBaseline(snapshot.players,clubName)+
    Number(club.tprOffset||0)+
    Number(club.strengthMod||0)+
    Number(snapshot.season.teamPowerMods?.[clubName]||0);
  assert.ok(Math.abs(actual-target)<=0.11,
   clubName+' should be calibrated to '+target+'; received '+actual);
 }
 assert.equal(RosterDepth.TARGET_POWER['RB Leipzig'],80);
 assert.equal(RosterDepth.TARGET_POWER.Atalanta,79.8);
 assert.equal(RosterDepth.TARGET_POWER['Eintracht Frankfurt'],79);
 assert.ok(RosterDepth.TARGET_POWER['RB Leipzig']<RosterDepth.TARGET_POWER['Re_Al Madrino']);
 assert.ok(RosterDepth.TARGET_POWER.Atalanta<RosterDepth.TARGET_POWER['Baron Zurich']);
 assert.ok(RosterDepth.TARGET_POWER['Eintracht Frankfurt']<RosterDepth.TARGET_POWER.WSG);
});

test('roster-depth migration is idempotent and never overwrites existing team-power modifiers',()=>{
 const snapshot=defaultSnapshot();
 snapshot.season.teamPowerMods={'RB Leipzig':0.4,'Atalanta':-0.2};
 const first=RosterDepth.apply(snapshot);
 const playersAfterFirst=snapshot.players.length;
 const serialAfterFirst=JSON.stringify(snapshot.players);
 const offsetsAfterFirst=Object.fromEntries(snapshot.clubs.map(club=>[club.name,club.tprOffset]));
 const second=RosterDepth.apply(snapshot);
 assert.equal(first.changed,true);
 assert.equal(second.changed,false);
 assert.equal(snapshot.players.length,playersAfterFirst);
 assert.equal(JSON.stringify(snapshot.players),serialAfterFirst);
 assert.deepEqual(snapshot.season.teamPowerMods,{'RB Leipzig':0.4,'Atalanta':-0.2});
 assert.deepEqual(Object.fromEntries(snapshot.clubs.map(club=>[club.name,club.tprOffset])),offsetsAfterFirst);
 assert.ok(snapshot.season.rosterDepthMigration.playersAdded>0);
});

test('invalid snapshots fail closed before mutating any data',()=>{
 for(const invalid of [
  null,
  {},
  {players:[],clubs:[],season:null},
  {players:'bad',clubs:[],season:{}},
  {players:[],clubs:{},season:{}},
  {players:[],clubs:[],season:[]}
 ]){
  assert.throws(()=>RosterDepth.apply(invalid),/valid players, clubs and season data/);
 }
});

test('the retained one-player Rhinewald FC save is expanded safely without requiring it in the default club catalog',()=>{
 const snapshot=defaultSnapshot();
 snapshot.clubs.push({name:'Rhinewald FC',size:1,domesticLeague:'Bundesliga',h2h:[]});
 snapshot.players.push({id:'rhinewald-existing',name:'Existing Rhinewald Player',club:'Rhinewald FC',position:'CB',ovr:81});
 const result=RosterDepth.apply(snapshot);
 const squad=snapshot.players.filter(player=>player.club==='Rhinewald FC');
 assert.equal(squad.length,18);
 assert.equal(snapshot.clubs.find(club=>club.name==='Rhinewald FC').size,18);
 assert.equal(RosterDepth.TARGET_POWER['Rhinewald FC'],75);
 assert.ok(result.rosterAfter['Rhinewald FC']===18);
 assert.equal(squad[0].id,'rhinewald-existing','existing player identity must be retained');
});

test('modern roster aliases avoid duplicating stylised players already present in club saves',()=>{
 const snapshot=defaultSnapshot();
 const before=new Map(snapshot.players.map(player=>[player.club+'|'+RosterDepth.normalizeName(player.name),player.id]));
 RosterDepth.apply(snapshot);
 const after=snapshot.players;
 for(const [club,name] of [
  ['Lazio','Christo Mandaro'],
  ['Lazio','Danilo Doekho'],
  ['Lazio','Oliver Provost'],
  ['Lazio','Kenneth Tayloro'],
  ['AS Roma','Mile Svilano'],
  ['AS Roma','Gianluca Mancino'],
  ['Atalanta','Marco Carnescho'],
  ['Atalanta','Raoul Bellanovo'],
  ['RB Leipzig','Willi Orbano'],
  ['RB Leipzig','David Raumo'],
  ['Eintracht Frankfurt','Kaua Santoro'],
  ['Eintracht Frankfurt','Robin Kocho']
 ]){
  const normalized=RosterDepth.normalizeName(name);
  const matches=after.filter(player=>player.club===club&&RosterDepth.normalizeName(player.name)===normalized);
  assert.equal(matches.length,1,club+' '+name+' must remain represented exactly once');
  if(before.has(club+'|'+normalized))assert.equal(matches[0].id,before.get(club+'|'+normalized));
 }
});

test('the saved-only legacy club remains explicitly covered by the roster target map',()=>{
 assert.equal(RosterDepth.TARGET_SIZE['Rhinewald FC'],18);
 assert.equal(RosterDepth.TARGET_POWER['Rhinewald FC'],75);
});

test('the checked-in 2035/36 bundle keeps complete club records, roster sizes and league references',()=>{
 const snapshot=JSON.parse(fs.readFileSync(path.join(__dirname,'..','footmot-data.json'),'utf8'));
 assert.equal(snapshot.season.seasonId,'2035/36');
 assert.equal(snapshot.season.rosterDepthVersion,RosterDepth.version);
 assert.equal(snapshot.clubs.length,36);
 const clubNames=new Set(snapshot.clubs.map(club=>club.name));
 for(const [clubName,target] of Object.entries(RosterDepth.TARGET_SIZE)){
  if(!clubNames.has(clubName))continue;
  assert.equal(snapshot.players.filter(player=>player.club===clubName).length,target,
   clubName+' should match its registered roster target in the checked-in bundle');
 }
 for(const rows of Object.values(snapshot.season.standings||{})){
  for(const row of rows){
   assert.ok(clubNames.has(row.club),'standings club must have a corresponding club record: '+row.club);
  }
 }
 const ids=snapshot.players.map(player=>String(player.id));
 assert.equal(new Set(ids).size,ids.length,'checked-in bundle player IDs must remain unique');
 for(const clubName of ['RB Leipzig','Atalanta','Eintracht Frankfurt']){
  const club=snapshot.clubs.find(row=>row.name===clubName);
  assert.ok(club,'the mapped modern club must be present: '+clubName);
  const actual=RosterDepth.calculateBaseline(snapshot.players,clubName)+
   Number(club.tprOffset||0)+Number(club.strengthMod||0)+
   Number(snapshot.season.teamPowerMods?.[clubName]||0);
  assert.ok(Math.abs(actual-RosterDepth.TARGET_POWER[clubName])<=0.11,
   clubName+' should remain calibrated below the elite tier');
 }
});

test('Dortmund is replaced by Hoffenheim and legacy saves migrate without losing club history',()=>{
 const snapshot=defaultSnapshot();
 snapshot.clubs.push({name:'Dortmund',size:1,domesticLeague:'Bundesliga',h2h:[{opponent:'Dortmund',scoreFor:1,scoreAgainst:2}]});
 snapshot.players.push({id:'legacy-dortmund-player',name:'Legacy Dortmund Player',club:'Dortmund',position:'CM',ovr:80});
 snapshot.season.rosterDepthVersion=1;
 snapshot.season.teamPowerMods={Dortmund:1.5};
 snapshot.season.standings={Bundesliga:[{club:'Dortmund'}]};
 snapshot.clubs[0].h2h=[{opponent:'Dortmund',scoreFor:2,scoreAgainst:0}];
 const result=RosterDepth.apply(snapshot);
 assert.equal(result.changed,true);
 assert.equal(snapshot.clubs.some(club=>club.name==='Dortmund'),false);
 const replacement=snapshot.clubs.find(club=>club.name==='Hoffenheim');
 assert.ok(replacement);
 assert.equal(replacement.realWorldIdentity,'TSG Hoffenheim');
 assert.equal(snapshot.players.find(player=>player.id==='legacy-dortmund-player').club,'Hoffenheim');
 assert.equal(snapshot.players.filter(player=>player.club==='Hoffenheim').length,18);
 assert.ok(replacement.h2h.some(match=>match.opponent==='Hoffenheim'));
 assert.equal(snapshot.season.standings.Bundesliga[0].club,'Hoffenheim');
 assert.equal(snapshot.season.teamPowerMods.Dortmund,undefined);
 assert.equal(snapshot.season.teamPowerMods.Hoffenheim,1.5);
});
