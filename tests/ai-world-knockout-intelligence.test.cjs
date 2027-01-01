'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WorldIntelligence = require('../ai/ai-world-intelligence.js');

test('World Intelligence flags only high-OVR profiles missing both superstar status and a trait', () => {
 const snapshot={players:[
  {id:'review',name:'Review Candidate',club:'North FC',ovr:89,status:'Trụ cột',trait:''},
  {id:'trait',name:'Trait Profile',club:'North FC',ovr:88,status:'Trụ cột',trait:'Vua sút phạt'},
  {id:'star',name:'Star Profile',club:'South FC',ovr:90,status:'Siêu sao',trait:''},
  {id:'below',name:'Below Threshold',club:'South FC',ovr:87,status:'Trụ cột',trait:''},
  {id:'duplicate',name:'Duplicate A',club:'South FC',ovr:95,status:'Trụ cột',trait:''},
  {id:'duplicate',name:'Duplicate B',club:'South FC',ovr:94,status:'Trụ cột',trait:''}
 ]};
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const report=result.insights.find(item=>item.type==='elite_profile_review');
 assert.ok(report);
 assert.deepEqual(report.evidence.candidates.map(player=>player.playerId),['review']);
 assert.equal(report.evidence.elitePlayerCount,3);
 assert.equal(report.evidence.superstarLabelCount,1);
 assert.equal(report.evidence.traitCount,1);
 assert.equal(result.summary.eliteReviewCandidates,1);
 assert.equal(JSON.stringify(snapshot),before);
});

test('World Intelligence ranks knockout player impact from unique bracket legs and saved ratings', () => {
 const snapshot={
  players:[
   {id:0,name:'Star Forward',club:'North FC',ovr:90,status:'Siêu sao',trait:'Sát thủ vòng cấm'},
   {id:'p2',name:'Support Midfielder',club:'North FC',ovr:84,status:'Trụ cột',trait:'Nhạc trưởng'},
   {id:'opp',name:'Opposition Player',club:'South FC',ovr:82,status:'Trụ cột',trait:''}
  ],
  season:{
   matchHistory:[{id:'league-duplicate',competition:'Premier League',home:'North FC',away:'South FC',scoreHome:1,scoreAway:0}],
   brackets:{'Champions League':{
    qf:[{legs:[
     {id:'qf-leg-1',home:'North FC',away:'South FC',scoreHome:2,scoreAway:1,homePlayers:[0,'p2'],awayPlayers:['opp'],
      events:[
       {type:'goal',team:'home',scorerId:0,player:'Star Forward',assistId:'opp',traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm sở trường'},
       {type:'goal',team:'home',scorerId:'p2',player:'Support Midfielder',assistId:0,assist:'Star Forward'},
       {type:'trait',team:'home',playerId:0,traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm sở trường'},
       {type:'goal',team:'away',scorerId:'p2',player:'Support Midfielder'}
      ],ratings:{'0':8.8,p2:8.2,'gen-temporary':9.9}},
     {id:'qf-leg-2',home:'South FC',away:'North FC',scoreHome:0,scoreAway:1,homePlayers:['opp'],awayPlayers:[0,'p2'],
      events:[{type:'goal',team:'away',scorerId:0,player:'Star Forward',traitName:'Sát thủ vòng cấm',traitDesc:'Dứt điểm chính xác'}],
      ratings:{'0':9.0,p2:7.9}}
    ]},
    {detail:{id:'duplicate-bracket-id',home:'North FC',away:'West FC',scoreHome:5,scoreAway:0,events:[{type:'goal',team:'home',scorerId:0}],ratings:{'0':10}}}],
    sf:[
     {detail:{id:'duplicate-bracket-id',home:'East FC',away:'North FC',scoreHome:0,scoreAway:4,events:[{type:'goal',team:'away',scorerId:0}],ratings:{'0':10}}},
     {detail:{id:'league-duplicate',home:'North FC',away:'South FC',scoreHome:7,scoreAway:0,events:[{type:'goal',team:'home',scorerId:0}],ratings:{'0':10}}}
    ],
    final:{detail:{id:'final-match',home:'North FC',away:'East FC',scoreHome:1,scoreAway:0,homePlayers:[0,'p2'],awayPlayers:['opp'],
     events:[{type:'goal',team:'home',scorerId:0,player:'Star Forward'}],ratings:{'0':8.5,p2:8.0}}}
   }}
  }
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const impact=result.insights.find(item=>item.type==='knockout_player_impact');
 const scorer=result.insights.find(item=>item.type==='knockout_top_scorer');
 const assister=result.insights.find(item=>item.type==='knockout_top_assist');
 const rated=result.insights.find(item=>item.type==='knockout_top_rated');
 const elite=result.insights.find(item=>item.type==='knockout_elite_performance');
 const traitSpotlight=result.insights.find(item=>item.type==='knockout_trait_spotlight');
 assert.ok(impact&&scorer&&assister&&rated&&elite&&traitSpotlight);
 assert.equal(result.summary.knockoutMatchesInspected,3);
 assert.equal(result.summary.knockoutCompetitionsInspected,1);
 assert.equal(result.summary.knockoutPlayersWithContributions,2);
 assert.equal(impact.playerId,0);
 assert.equal(impact.evidence.leaderValue,4);
 assert.equal(impact.evidence.leaders[0].goals,3);
 assert.equal(impact.evidence.leaders[0].assists,1);
 assert.equal(impact.evidence.leaders[0].matches,3);
 assert.equal(scorer.evidence.leaderValue,3);
 assert.equal(assister.playerId,0);
 assert.equal(rated.playerId,0);
 assert.equal(rated.evidence.leaders[0].ratingSampleSize,3);
 assert.equal(elite.playerId,0);
 assert.equal(elite.evidence.leaders[0].ovr,90);
 assert.equal(elite.evidence.leaders[0].traitHighlights,1);
 assert.equal(elite.evidence.leaders[0].traitGoals,2);
 assert.equal(traitSpotlight.playerId,0);
 assert.equal(traitSpotlight.evidence.leaders[0].traitHighlights,1);
 assert.equal(traitSpotlight.evidence.leaders[0].traitGoals,2);
 assert.equal(impact.evidence.source,'season.brackets.matchDetails');
 assert.equal(JSON.stringify(snapshot),before);
});

test('World Intelligence warns about active clubs with fewer than eleven saved player profiles', () => {
 const players=[];
 for(let i=0;i<10;i++)players.push({id:'north-'+i,name:'North Player '+i,club:'North FC'});
 for(let i=0;i<11;i++)players.push({id:'east-'+i,name:'East Player '+i,club:'East FC'});
 players.push({id:'cup-one',name:'Cup Only Player',club:'Cup Only FC'});
 players.push({id:'duplicate',name:'Duplicate Identity A',club:'Duplicate FC'});
 players.push({id:'duplicate',name:'Duplicate Identity B',club:'Duplicate FC'});
 const snapshot={players,clubs:[{name:'North FC'},{name:'East FC'},{name:'South FC'},{name:'Cup Only FC'}],
  season:{standings:{'League One':[
   {rank:1,club:'East FC',played:1,win:1,draw:0,loss:0,points:3},
   {rank:2,club:'North FC',played:1,win:0,draw:1,loss:0,points:1},
   {rank:3,club:'South FC',played:1,win:0,draw:0,loss:1,points:0}
  ]},brackets:{'Global Club WC':{qf:[{teamA:'North FC',teamB:'Cup Only FC',detail:null}],sf:[],final:{teamA:'South FC',teamB:'East FC'}}}}
 };
 const before=JSON.stringify(snapshot);
 const result=WorldIntelligence.analyze(snapshot);
 const report=result.insights.find(item=>item.type==='squad_roster_gaps');
 assert.ok(report);
 assert.equal(report.priority,'high');
 assert.equal(report.evidence.activeClubCount,4);
 assert.equal(report.evidence.clubsWithRosterGaps,3);
 assert.equal(report.evidence.clubsWithNoProfiles,1);
 const byClub=new Map(report.evidence.clubs.map(row=>[row.club,row]));
 assert.equal(byClub.get('North FC').playerProfiles,10);
 assert.equal(byClub.get('North FC').missingSlots,1);
 assert.equal(byClub.get('South FC').playerProfiles,0);
 assert.equal(byClub.get('Cup Only FC').playerProfiles,1);
 assert.equal(byClub.has('East FC'),false);
 assert.equal(byClub.has('Duplicate FC'),false);
 assert.equal(result.summary.activeClubsInspected,4);
 assert.equal(result.summary.clubsWithRosterGaps,3);
 assert.equal(JSON.stringify(snapshot),before);
});
