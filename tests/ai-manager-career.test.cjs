'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Manager=require('../ai/ai-manager-career.js');
function fixture(){return {seasonId:'2037/38',standings:{'Premier League':[{club:'North FC',played:0},{club:'South FC',played:0}],'Serie A':[{club:'Roma Blue',played:0}]}};}
const clubs=[{name:'North FC',domesticLeague:'Premier League'},{name:'South FC',domesticLeague:'Premier League'},{name:'Roma Blue',domesticLeague:'Serie A'}];

test('empty profile reads without mutating the season',()=>{
 const season=fixture(),before=structuredClone(season),r=Manager.read(season);
 assert.equal(r.ok,true);assert.equal(r.active,null);assert.deepEqual(r.history,[]);assert.deepEqual(season,before);
});
test('appointment succeeds only before the domestic league begins',()=>{
 const season=fixture(),r=Manager.takeOffice(season,clubs,'North FC','2027-01-01T10:00:00.000Z');
 assert.equal(r.ok,true);assert.equal(r.career.active.clubName,'North FC');assert.equal(r.career.active.appointedSeasonId,'2037/38');
 assert.equal(season.managerCareer,undefined);
});
test('appointment is rejected after any match in that league has been played',()=>{
 const season=fixture();season.standings['Premier League'][1].played=1;
 const r=Manager.takeOffice(season,clubs,'North FC','2027-01-01T10:00:00.000Z');
 assert.equal(r.ok,false);assert.equal(r.error,'league-already-started');
});
test('unknown, duplicate and unregistered clubs are rejected',()=>{
 const season=fixture();
 assert.equal(Manager.takeOffice(season,clubs,'Missing FC','2027-01-01T10:00:00.000Z').error,'unknown-club');
 assert.equal(Manager.takeOffice(season,[...clubs,{...clubs[0]}],'North FC','2027-01-01T10:00:00.000Z').error,'duplicate-club');
 assert.equal(Manager.takeOffice(season,[{name:'Other FC'}],'Other FC','2027-01-01T10:00:00.000Z').error,'missing-league');
});
test('only one manager appointment may be active per save',()=>{
 const season=fixture();season.managerCareer=Manager.takeOffice(season,clubs,'North FC','2027-01-01T10:00:00.000Z').career;
 const r=Manager.takeOffice(season,clubs,'South FC','2027-01-02T10:00:00.000Z');
 assert.equal(r.ok,false);assert.equal(r.error,'already-employed');
});
test('resignation archives the job and permits a later appointment',()=>{
 const season=fixture();season.managerCareer=Manager.takeOffice(season,clubs,'North FC','2027-01-01T10:00:00.000Z').career;
 season.seasonId='2038/39';
 const left=Manager.resign(season,'2028-01-01T10:00:00.000Z');
 assert.equal(left.ok,true);assert.equal(left.career.active,null);assert.equal(left.career.history.length,1);
 assert.equal(left.career.history[0].clubName,'North FC');assert.equal(left.career.history[0].leftSeasonId,'2038/39');
 assert.equal(left.career.history[0].seasonsManaged,2);
 season.managerCareer=left.career;
 assert.equal(Manager.takeOffice(season,clubs,'South FC','2028-01-02T10:00:00.000Z').ok,true);
});
test('permissions are restricted to the appointed club and coaching actions',()=>{
 const season=fixture();season.managerCareer=Manager.takeOffice(season,clubs,'North FC','2027-01-01T10:00:00.000Z').career;
 const own=Manager.permissionsFor(season,'North FC'),other=Manager.permissionsFor(season,'South FC');
 assert.equal(own.canManage,true);assert.ok(own.allowed.includes('manage-lineup'));assert.ok(own.allowed.includes('direct-managed-club-matches'));
 assert.ok(own.denied.includes('edit-player-ovr'));assert.ok(own.denied.includes('edit-match-results'));
 assert.equal(other.canManage,false);assert.deepEqual(other.allowed,[]);
});
test('malformed and future manager states fail closed',()=>{
 const bad=fixture();bad.managerCareer={version:1,active:{clubName:'North FC'},history:[]};
 assert.equal(Manager.read(bad).error,'invalid-career-state');
 const future=fixture();future.managerCareer={version:9,active:null,history:[]};
 assert.equal(Manager.read(future).error,'unsupported-version');
});
