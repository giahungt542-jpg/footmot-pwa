/* FOOTMOT Assistant Context
 * Read-only retrieval and comparison over the currently loaded FOOTMOT snapshot.
 * This is a grounded context layer, not a language model.
 */
(function(root){
 'use strict';
 const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 function create(snapshot){
  const players=Array.isArray(snapshot&&snapshot.players)?snapshot.players.filter(p=>p&&typeof p==='object'):[];
  const clubs=Array.isArray(snapshot&&snapshot.clubs)?snapshot.clubs.filter(c=>c&&typeof c==='object'):[];
  function findPlayer(query){
   const q=norm(query);if(!q)return [];
   return players.filter(p=>p&&typeof p==='object'&&(norm(p.name).includes(q)||norm(p.club).includes(q)||norm(p.position).includes(q)))
    .slice(0,20).map(p=>({id:p.id,name:p.name,club:p.club,position:p.position,age:p.age,ovr:p.ovr,matches:p.matches,goals:p.goals,assists:p.assists,valueLabel:p.valueLabel,status:p.status}));
  }
  function findClub(query){
   const q=norm(query);if(!q)return [];
   return clubs.filter(c=>c&&typeof c==='object'&&(norm(c.name).includes(q)||norm(c.domesticLeague).includes(q)))
    .slice(0,20).map(c=>({name:c.name,league:c.domesticLeague,size:c.size,powerRating:c.powerRating,tactic:c.tactic,value:c.value,summary:c.summary}));
  }
  function comparePlayers(ids){
   const wanted=new Set((Array.isArray(ids)?ids:[]).map(String));
   return players.filter(p=>wanted.has(String(p.id))).map(p=>({id:p.id,name:p.name,club:p.club,position:p.position,age:p.age,ovr:p.ovr,matches:p.matches,goals:p.goals,assists:p.assists,valueLabel:p.valueLabel}));
  }
  return Object.freeze({findPlayer,findClub,comparePlayers,counts:{players:players.length,clubs:clubs.length}});
 }
 const api=Object.freeze({create});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.FOOTMOTAssistantContext=api;
})(typeof globalThis!=='undefined'?globalThis:this);
