/* FOOTMOT Match Integrity Auditor
 * Read-only validator for completed knockout-match detail objects.
 * It never changes results, events, ratings or season data.
 */
(function(root){
 'use strict';
 const arr=x=>Array.isArray(x)?x:[];
 const num=x=>{if(x===null||x===undefined||typeof x==='boolean'||(typeof x==='string'&&!x.trim()))return null;const n=Number(x);return Number.isFinite(n)?n:null;};
 const playerKey=e=>{
  const raw=e?.playerId!==null&&e?.playerId!==undefined&&e.playerId!==''?e.playerId:e?.scorerId;
  return raw===null||raw===undefined||(typeof raw==='string'&&!raw.trim())?null:String(raw);
 };
 function auditMatch(m){
  const issues=[],add=(code,message)=>issues.push({code,message});
  if(!m||typeof m!=='object'){return {valid:false,issueCount:1,issues:[{code:'MATCH_MISSING',message:'Match detail is missing or not an object.'}]};}
  const home=m.home,away=m.away,sh=num(m.scoreHome),sa=num(m.scoreAway);
  if(!home||!away||home===away)add('TEAMS_INVALID','Home and away teams must be present and different.');
  if(sh===null||sa===null||sh<0||sa<0||!Number.isInteger(sh)||!Number.isInteger(sa))add('SCORE_INVALID','Scores must be non-negative integers.');
  const events=arr(m.events),goals=events.filter(e=>e&&e.type==='goal');
  const side=e=>e?(e.team==='home'||e.team===home?'home':e.team==='away'||e.team===away?'away':null):null;
  const gh=goals.filter(e=>side(e)==='home').length,ga=goals.filter(e=>side(e)==='away').length;
  if(goals.some(e=>!side(e)))add('GOAL_TEAM_INVALID','A goal event does not identify either participating team.');
  if(sh!==null&&gh!==sh)add('HOME_GOAL_MISMATCH',`Home score ${sh} does not match ${gh} goal events.`);
  if(sa!==null&&ga!==sa)add('AWAY_GOAL_MISMATCH',`Away score ${sa} does not match ${ga} goal events.`);
  const redAt=new Map();
  events.forEach((e,i)=>{
   const minute=num(e?.minute);
   if(minute===null||minute<1||minute>120)add('EVENT_MINUTE_INVALID',`Event ${i+1} has an invalid minute.`);
   if(side(e)===null)add('EVENT_TEAM_INVALID',`Event ${i+1} has an invalid team side.`);
   const pid=playerKey(e);
   if(e?.type==='red'&&pid!==null){if(redAt.has(pid))add('DUPLICATE_RED_CARD',`Player ${pid} has more than one red-card event.`);else redAt.set(pid,minute??0);}
  });
  events.forEach((e,i)=>{
   const pid=playerKey(e);
   if(e?.type==='red'&&e.of){
    const linked=e.of,minute=num(e.minute);
    const linkedValid=linked?.type==='yellow'&&playerKey(linked)===pid&&linked.team===e.team&&num(linked.minute)===minute;
    const priorYellow=events.some(y=>y?.type==='yellow'&&playerKey(y)===pid&&y.team===e.team&&num(y.minute)!==null&&minute!==null&&num(y.minute)<minute);
    if(!linkedValid||!priorYellow)add('SECOND_YELLOW_SEQUENCE_INVALID','A second-yellow dismissal must link to the player\'s second yellow card and follow an earlier caution.');
   }
   if(pid===null)return;
   const minute=num(e.minute),sentOff=redAt.get(pid);
   const isSecondYellow= e.type==='yellow' && events.some(r=>
    r?.type==='red' && playerKey(r)===pid && r.team===e.team &&
    Number(r.minute)===Number(e.minute) && r.of?.type==='yellow' &&
    playerKey(r.of)===pid && Number(r.of.minute)===Number(e.minute)
   );
   if(sentOff!==undefined&&e.type!=='red'&&!isSecondYellow&&minute!==null&&minute>=sentOff)add('EVENT_AFTER_RED_CARD',`Player ${pid} has an event at/after their dismissal (event ${i+1}).`);
   const assistId=e?.assistId;
   if(e.type==='goal'&&assistId!==null&&assistId!==undefined&&assistId!==''){const assistOff=redAt.get(String(assistId));if(assistOff!==undefined&&minute!==null&&minute>=assistOff)add('ASSIST_AFTER_RED_CARD',`Dismissed player ${assistId} is credited with an assist after dismissal.`);}
  });
  const pens=m.pens;
  if(pens!==null&&pens!==undefined){
   const ph=num(pens.home),pa=num(pens.away);
   if(ph===null||pa===null||ph<0||pa<0||!Number.isInteger(ph)||!Number.isInteger(pa)||ph===pa)add('PENALTY_SCORE_INVALID','Penalty shootout score must be non-negative integers with a winner.');
   if(!m.aet)add('PENALTIES_WITHOUT_EXTRA_TIME','A penalty shootout is recorded without extra time.');
   // Older saved knockout matches contain the shootout score but no kick log.
   // Validate the log when present; absence alone is not evidence of corruption.
   if(Object.prototype.hasOwnProperty.call(m,'kicks')){
    if(!Array.isArray(m.kicks)||!m.kicks.length)add('PENALTY_KICKS_MISSING','Penalty kick log is present but empty or malformed.');
    else {
     const invalidKick=m.kicks.some(k=>(k?.side!==0&&k?.side!==1)||typeof k?.goal!=='boolean');
     if(invalidKick)add('PENALTY_KICK_INVALID','A penalty kick has an invalid side or outcome.');
     const logHome=m.kicks.filter(k=>k?.side===0&&k?.goal===true).length;
     const logAway=m.kicks.filter(k=>k?.side===1&&k?.goal===true).length;
     if(ph!==null&&pa!==null&&(logHome!==ph||logAway!==pa))add('PENALTY_KICK_LOG_MISMATCH',`Penalty score ${ph}-${pa} does not match kick log ${logHome}-${logAway}.`);
     if(m.kicks.some((k,i)=>i>0&&k?.side===m.kicks[i-1]?.side))add('PENALTY_TURN_ORDER_INVALID','Penalty kicks do not alternate between teams.');
    }
   }
  }
  if(m.aet&&sh===null)add('EXTRA_TIME_SCORE_INVALID','Extra-time flag is set but score is invalid.');
  if(m.winner!==null&&m.winner!==undefined){
   if(m.winner!==home&&m.winner!==away)add('WINNER_INVALID','Winner does not match either participating team.');
   const agg=Array.isArray(m.agg)?m.agg:[0,0],ah=num(agg[0])??0,aa=num(agg[1])??0;
   const totalH=(sh??0)+ah,totalA=(sa??0)+aa;
   if(totalH===totalA&&pens&&num(pens.home)!==num(pens.away)) {
    const expected=num(pens.home)>num(pens.away)?home:away;
    if(m.winner!==expected)add('WINNER_PENALTY_MISMATCH','Winner does not match the penalty shootout result.');
   } else if(totalH!==totalA){
    const expected=totalH>totalA?home:away;
    if(m.winner!==expected)add('WINNER_SCORE_MISMATCH','Winner does not match the aggregate score.');
   } else if(!pens)add('DRAW_WITHOUT_DECIDER','Knockout match is tied without a penalty shootout or aggregate winner.');
  }
  const ids=events.filter(e=>e?.id).map(e=>e.id);
  if(new Set(ids).size!==ids.length)add('DUPLICATE_EVENT_ID','Event IDs are not unique.');
  return {valid:issues.length===0,issueCount:issues.length,issues,summary:{home,away,scoreHome:sh,scoreAway:sa,goalEventsHome:gh,goalEventsAway:ga,eventCount:events.length,redCards:redAt.size,extraTime:Boolean(m.aet),penalties:Boolean(pens),winner:m.winner??null}};
 }
 function auditMany(matches){const rows=arr(matches).map((m,i)=>({index:i,...auditMatch(m)}));return {total:rows.length,valid:rows.filter(x=>x.valid).length,invalid:rows.filter(x=>!x.valid).length,rows};}
 root.FOOTMOTMatchIntegrity=Object.freeze({auditMatch,auditMany});
 if(typeof module!=='undefined'&&module.exports)module.exports=root.FOOTMOTMatchIntegrity;
})(typeof globalThis!=='undefined'?globalThis:this);
