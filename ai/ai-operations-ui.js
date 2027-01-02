/* FOOTMOT Operations Center — local, read-only audit UI. */
(function(){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const css=`
 #view-aiops{padding-bottom:50px;width:100%;max-width:100%;min-width:0;overflow-x:clip}
 #ao-content{width:100%;max-width:100%;min-width:0}
 .ao-head{padding:25px 0 10px}.ao-head h1{font-size:28px;font-weight:900}.ao-head em{color:var(--accent);font-style:normal}
 .ao-head p{color:var(--muted);font-size:13px;margin-top:7px;max-width:780px;line-height:1.6}
 .ao-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0}
 .ao-stat{background:var(--card);border:1px solid var(--line);border-radius:13px;padding:14px}
 .ao-stat b{display:block;font-size:22px}.ao-stat span{font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.5px}
 .ao-panel{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:12px 0;width:100%;max-width:100%;min-width:0;overflow-wrap:anywhere}
 .ao-panel h2{font-size:15px;margin-bottom:8px}.ao-muted{font-size:12px;color:var(--muted);line-height:1.6}
 .ao-issue{display:flex;gap:10px;align-items:flex-start;padding:11px 0;border-top:1px solid var(--line);width:100%;max-width:100%;min-width:0}
 .ao-issue>div{flex:1 1 0;min-width:0;overflow-wrap:anywhere;word-break:break-word}
 .ao-issue b,.ao-muted{overflow-wrap:anywhere;word-break:break-word}
 .ao-issue:first-of-type{border-top:0}.ao-pill{font-size:10px;font-weight:800;border-radius:6px;padding:4px 7px;white-space:normal;overflow-wrap:anywhere;flex:0 0 auto;max-width:100%;background:#243244;color:#cbd8e8}
 .ao-pill.critical,.ao-pill.high{background:rgba(255,92,92,.13);color:#ff9292}.ao-pill.medium{background:rgba(255,210,74,.12);color:var(--gold)}
 .ao-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;min-width:0;max-width:100%}
 .ao-actions input{flex:1 1 220px;min-width:0!important;max-width:100%}
 .ao-actions .btn{max-width:100%}
 .ao-empty{padding:18px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);font-size:12px;line-height:1.6}
 .ao-news-field{display:block;width:100%;max-width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--text);font:inherit;font-size:14px;line-height:1.5}
 .ao-news-field:focus{outline:2px solid var(--accent);outline-offset:1px}
 .ao-news-body{min-height:110px;resize:vertical;white-space:pre-wrap}
 @media(max-width:760px){#view-aiops.wrap{padding-left:12px;padding-right:12px}.ao-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ao-stat{min-width:0;padding:11px}.ao-stat b{font-size:20px;overflow-wrap:anywhere}.ao-panel{padding:13px}.ao-issue{gap:8px}.ao-head h1{font-size:23px}}
 `;
 const style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
 function render(){
  const scanTime=new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const host=document.getElementById('ao-content');if(!host)return;
  if(!window.FOOTMOTOperationsCore){host.innerHTML='<div class="ao-empty">Operations Core chưa được tải.</div>';return;}
  const report=window.FOOTMOTOperationsCore.audit({players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}});
  const s=report.summary;
  const issues=report.issues.length?report.issues.map(x=>`<div class="ao-issue"><span class="ao-pill ${esc(x.severity)}">${esc(x.severity.toUpperCase())}</span><div><b>${esc(x.code)}</b><div class="ao-muted">Số trường hợp: ${x.count}${x.samples?.length?' · Mẫu: '+x.samples.map(esc).join(', '):''}</div></div></div>`).join(''):'<div class="ao-empty">Chưa phát hiện lỗi thuộc các quy tắc kiểm tra hiện tại. Điều này không đồng nghĩa toàn bộ dữ liệu đã được xác minh.</div>';
  const savedMatches=typeof SEASON!=='undefined'&&Array.isArray(SEASON.matchHistory)?SEASON.matchHistory:[];
  const bracketDetails=[];
  const brackets=typeof SEASON!=='undefined'&&SEASON.brackets&&typeof SEASON.brackets==='object'?SEASON.brackets:{};
  Object.entries(brackets).forEach(([competition,br])=>{
   ['qf','sf','final'].forEach(round=>{
    const nodes=round==='final'?(br?.final?[br.final]:[]):Array.isArray(br?.[round])?br[round]:[];
    nodes.forEach((node,index)=>{
     const legs=Array.isArray(node?.legs)&&node.legs.length?node.legs.filter(Boolean):node?.detail?[node.detail]:[];
     legs.forEach((detail,legIndex)=>bracketDetails.push({detail,competition,round,index,leg:legs.length>1?legIndex+1:null,id:detail?.id||[competition,round,index,legIndex].join('-')}));
    });
   });
  });
  const matchAudit=window.FOOTMOTMatchIntegrity?window.FOOTMOTMatchIntegrity.auditMany(savedMatches):null;
  const bracketAudit=window.FOOTMOTMatchIntegrity?bracketDetails.map((x,index)=>({index,...window.FOOTMOTMatchIntegrity.auditMatch(x.detail)})):null;
  const issueRows=[];
  if(matchAudit)matchAudit.rows.filter(x=>!x.valid).forEach(row=>issueRows.push('<div class="ao-issue"><span class="ao-pill high">LỊCH SỬ</span><div><b>'+esc(row.summary?.home||'Đội nhà')+' '+esc(row.summary?.scoreHome??'?')+'–'+esc(row.summary?.scoreAway??'?')+' '+esc(row.summary?.away||'Đội khách')+'</b><div class="ao-muted">ID: '+esc(savedMatches[row.index]?.id||row.index)+' · '+row.issues.map(x=>esc(x.code)+': '+esc(x.message)).join(' · ')+'</div></div></div>'));
  if(bracketAudit)bracketAudit.filter(x=>!x.valid).forEach(row=>{const meta=bracketDetails[row.index];issueRows.push('<div class="ao-issue"><span class="ao-pill high">CÚP</span><div><b>'+esc(meta?.competition)+' · '+esc(meta?.round.toUpperCase())+(meta?.leg?' · Lượt '+meta.leg:'')+'</b><div class="ao-muted">'+esc(row.summary?.home||'Đội nhà')+' '+esc(row.summary?.scoreHome??'?')+'–'+esc(row.summary?.scoreAway??'?')+' '+esc(row.summary?.away||'Đội khách')+' · '+row.issues.map(x=>esc(x.code)+': '+esc(x.message)).join(' · ')+'</div></div></div>');});
  const matchIssueRows=window.FOOTMOTMatchIntegrity?issueRows.slice(0,12).join(''):'<div class="ao-empty">Match Integrity Auditor chưa được tải.</div>';
  const totalAudited=(matchAudit?.total||0)+(bracketAudit?.length||0);
  const totalValid=(matchAudit?.valid||0)+(bracketAudit||[]).filter(x=>x.valid).length;
  const totalInvalid=(matchAudit?.invalid||0)+(bracketAudit||[]).filter(x=>!x.valid).length;
  const worldEvents=window.FOOTMOTWorldEvents?window.FOOTMOTWorldEvents.detect({players:typeof PLAYERS!=='undefined'?PLAYERS:[],season:typeof SEASON!=='undefined'?SEASON:{}}):[];
  const eventContext=e=>[e.competition,e.round].filter(value=>typeof value==='string'&&value.trim()).join(' · ');
  const eventFeed=worldEvents.length?worldEvents.slice(0,12).map(e=>`<div class="ao-issue"><span class="ao-pill ${e.priority==='high'?'high':''}">${esc(e.type.replaceAll('_',' ').toUpperCase())}</span><div><b>${esc(e.title)}</b><div class="ao-muted">${esc(e.summary)}</div><div class="ao-muted">${esc(eventContext(e)||'Trận đã lưu')}</div></div></div>`).join(''):'<div class="ao-empty">Chưa có sự kiện phù hợp trong lịch sử trận đấu.</div>';
    const worldSnapshot={players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}};
  const intelligenceResult=window.FOOTMOTWorldIntelligence
   ?window.FOOTMOTWorldIntelligence.analyze(worldSnapshot)
   :null;
  const intelligenceInsights=intelligenceResult?.insights||[];
  const formAnalysis=window.FOOTMOTWorldFormAnalysis
   ?window.FOOTMOTWorldFormAnalysis.analyze(worldSnapshot.season)
   :null;
  const formStorylines=formAnalysis?.storylines||[];
  const formStorylineFeed=formStorylines.length?formStorylines.slice(0,12).map(story=>
   '<div class="ao-issue"><span class="ao-pill '+(story.priority==='high'?'high':'')+'">'+
    esc(story.trendType.replaceAll('_',' ').toUpperCase())+'</span><div style="min-width:0;flex:1"><b>'+
    esc(story.title)+'</b><div class="ao-muted">'+esc(story.summary)+'</div><div class="ao-muted">'+
    esc([story.competition,story.round].filter(Boolean).join(' · '))+' · '+esc(story.runLength)+' trận được kiểm chứng</div></div></div>'
  ).join(''):'<div class="ao-empty">Chưa có chuỗi phong độ đủ bằng chứng. Cần tối thiểu 3 trận liên tiếp cùng giải.</div>';
  const intelligenceTypeLabels={
   league_pulse:'ĐUA VÔ ĐỊCH',winning_streak:'CHUỖI THẮNG',unbeaten_run:'BẤT BẠI',
   clean_sheet_run:'GIỮ SẠCH LƯỚI',form_rise:'PHONG ĐỘ TĂNG',form_drop:'PHONG ĐỘ GIẢM',
   player_rising:'CẦU THỦ TIẾN BỘ',player_falling:'RATING GIẢM',
   player_top_scorer:'VUA PHÁ LƯỚI',player_top_assist:'KIẾN TẠO',player_top_contributions:'ĐÓNG GÓP BÀN THẮNG',elite_profile_review:'HỒ SƠ CẦU THỦ OVR CAO',squad_roster_gaps:'CẢNH BÁO THIẾU HỒ SƠ ĐỘI HÌNH',knockout_top_scorer:'VUA PHÁ LƯỚI KNOCKOUT',knockout_top_assist:'KIẾN TẠO KNOCKOUT',knockout_player_impact:'DẤU ẤN CẦU THỦ Ở CÚP',knockout_top_rated:'RATING KNOCKOUT NỔI BẬT',knockout_elite_performance:'HỒ SƠ NGÔI SAO Ở KNOCKOUT',knockout_trait_spotlight:'DẤU ẤN TRAIT Ở CÚP',club_competition_coverage:'ĐỘ KHỚP CLB VÀ BẢNG XẾP HẠNG'
  };
  const evidenceSource=e=>{
   const source=e.evidence?.source;
   if(source==='season.standings')return 'Nguồn: Bảng xếp hạng';
   if(source==='season.matchHistory')return 'Nguồn: Lịch sử trận đấu';
   if(source==='season.playerSeasonStats.ratings')return 'Nguồn: Chuỗi rating cầu thủ';
   if(source==='season.playerSeasonStats')return 'Nguồn: Thống kê bàn thắng/kiến tạo mùa';
   if(source==='season.brackets.matchDetails')return 'Nguồn: Chi tiết trận knockout đã lưu';
   if(source==='season.brackets.matchDetails.ratings')return 'Nguồn: Rating trận knockout đã lưu';
   if(source==='players.ovr/status/trait')return 'Nguồn: OVR, nhãn và trait cầu thủ';
   if(source==='players.club/season.standings/season.brackets')return 'Nguồn: Roster và CLB đang thi đấu trong mùa';
   if(source==='season.brackets.matchDetails.traits')return 'Nguồn: Sự kiện trait được lưu trong trận cúp';
   if(source==='clubs.domesticLeague/season.standings')return 'Nguồn: Danh mục CLB và bảng xếp hạng mùa';
   return 'Nguồn: Dữ liệu mùa giải';
  };
  function intelligenceEvidenceDetails(e){
   const evidence=e?.evidence||{};
   if(e.type==='squad_roster_gaps'&&Array.isArray(evidence.clubs)){
    return evidence.clubs.slice(0,12).map(row=>
     esc(row.club)+' · '+Number(row.playerProfiles||0)+' hồ sơ · thiếu '+Number(row.missingSlots||0)+
     ' · '+esc((Array.isArray(row.competitions)?row.competitions:[]).join(' / '))
    ).join('<br>');
   }
   if(e.type==='club_competition_coverage'){
    const groups=[
     ['Chưa có trong BXH',evidence.clubsNotListedInStandings],
     ['Dòng BXH chưa khớp CLB',evidence.standingsRowsWithoutClubRecord],
     ['Sai giải',evidence.standingsLeagueMismatches],
     ['Dòng trùng',evidence.duplicateStandingsRows],
     ['Tên CLB mơ hồ',evidence.ambiguousStandingsRows],
     ['Giải chưa có bảng',evidence.leaguesWithoutTables]
    ];
    return groups.flatMap(([label,rows])=>Array.isArray(rows)?rows.map(row=>
     esc(label)+' · '+esc(row.club)+' · '+esc(row.league)+(row.catalogueLeague?' · metadata: '+esc(row.catalogueLeague):'')
    ):[]).slice(0,12).join('<br>');
   }
   return '';
  }
  const intelligenceFeed=intelligenceInsights.length?intelligenceInsights.slice(0,20).map(e=>
   '<div class="ao-issue"><span class="ao-pill '+(e.priority==='high'?'high':'')+'">'+esc(intelligenceTypeLabels[e.type]||e.type)+'</span><div style="min-width:0;flex:1"><b>'+esc(e.title)+'</b><div class="ao-muted">'+esc(e.summary)+'</div><div class="ao-muted">'+esc([e.competition,e.club,e.playerName].filter(Boolean).join(' · '))+' · '+esc(evidenceSource(e))+'</div>'+(intelligenceEvidenceDetails(e)?'<div class="ao-muted">'+intelligenceEvidenceDetails(e)+'</div>':'')+'</div></div>'
  ).join(''):'<div class="ao-empty">Chưa đủ dữ liệu để phát hiện biến động đáng tin cậy. Cần có lịch sử trận, bảng xếp hạng hoặc tối thiểu 10 lần chấm rating liên tiếp.</div>';
const taskResult=window.FOOTMOTTasks?window.FOOTMOTTasks.sync(worldEvents):{ok:false,tasks:[]};
  const taskList=(taskResult.tasks||[]).sort((a,b)=>({NEW:0,APPROVED:1,COMPLETED:2,REJECTED:3,IGNORED:4}[a.status]??5)-({NEW:0,APPROVED:1,COMPLETED:2,REJECTED:3,IGNORED:4}[b.status]??5));
  const statusText={NEW:'Mới',APPROVED:'Đã duyệt đề xuất',REJECTED:'Từ chối',COMPLETED:'Hoàn tất',IGNORED:'Bỏ qua'};
  const taskFeed=!taskResult.ok?'<div class="ao-empty">'+esc(taskResult.error||'Không thể đọc hoặc lưu dữ liệu tác vụ.')+'</div>':taskList.length?taskList.slice(0,30).map(t=>{
   const availableActions=t.sourceUnavailable
    ?[['REJECTED','Từ chối'],['IGNORED','Bỏ qua']]
    :[['APPROVED','Duyệt đề xuất'],['COMPLETED','Đánh dấu hoàn tất'],['REJECTED','Từ chối'],['IGNORED','Bỏ qua']];
   const actions=availableActions
    .filter(([next])=>next!==t.status&&window.FOOTMOTTasks?.canTransition(t.status,next))
    .map(([next,label])=>'<button class="btn sm" data-task-id="'+esc(t.id)+'" data-task-status="'+next+'">'+label+'</button>').join('');
   const sourceNote=t.sourceUnavailable
    ?'<div class="ao-muted">⚠ Không còn tìm thấy sự kiện nguồn trong dữ liệu trận hiện tại. Tác vụ cũ được giữ nguyên.</div>'
    :t.sourceChanged
     ?'<div class="ao-muted">⚠ Dữ liệu trận đã thay đổi sau khi tác vụ được duyệt/đóng. Quyết định và nội dung cũ được giữ nguyên.</div>'
     :'';
   const taskContext=[t.competition,t.round].filter(value=>typeof value==='string'&&value.trim()).join(' · ');
   return '<div class="ao-issue"><span class="ao-pill '+(t.priority==='high'?'high':'')+'">'+esc(statusText[t.status]||t.status)+'</span><div style="flex:1;min-width:0"><b>'+esc(t.title)+'</b><div class="ao-muted">'+esc(t.detail)+'</div>'+sourceNote+((t.matchId||taskContext)?'<div class="ao-muted">'+esc(taskContext||'Trận đã lưu')+'</div>':'')+'<div class="ao-actions">'+(actions||(t.sourceUnavailable?'<span class="ao-muted">Nguồn đã mất; không thể duyệt tác vụ này.</span>':'<span class="ao-muted">Tác vụ đã kết thúc.</span>'))+'</div></div></div>';
  }).join(''):'<div class="ao-empty">Chưa có tác vụ nào được tạo từ dữ liệu hiện tại.</div>';
  const newsStorage=window.FOOTMOTNewsStorage?window.FOOTMOTNewsStorage.create():null;
  const newsroomEvents=[...worldEvents,...intelligenceInsights,...formStorylines];
  const newsResult=newsStorage?newsStorage.syncGenerated(window.FOOTMOTNewsroom?window.FOOTMOTNewsroom.generate(newsroomEvents):null):{ok:false,error:'Newsroom Storage chưa được tải.',drafts:[]};
  const newsDrafts=newsResult.drafts||[];
  const newsHtml=newsDrafts.slice(0,24).map(n=>{
   const sourceNote=n.sourceUnavailable
    ?'<div class="ao-muted">⚠ Không còn tìm thấy sự kiện nguồn trong dữ liệu trận hiện tại. Bản nháp được giữ nguyên.</div>'
    :n.sourceChanged
     ?'<div class="ao-muted">⚠ Dữ liệu trận đã thay đổi sau khi tạo bản nháp. Nội dung biên tập được giữ nguyên.</div>'
     :'';
   return '<div class="ao-issue" style="display:block"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="ao-pill '+esc(n.priority)+'">'+(n.status==='EDITED'?'ĐÃ SỬA':'NHÁP')+'</span><span class="ao-muted">'+(n.matchId?'Trận đã lưu':'Phân tích mùa giải')+' · '+esc(n.competition)+(n.round?' · '+esc(n.round):'')+'</span></div>'+sourceNote+'<label class="ao-muted" for="news-title-'+esc(n.id)+'">Tiêu đề</label><input class="ao-news-field" style="margin:5px 0" id="news-title-'+esc(n.id)+'" data-news-title="'+esc(n.id)+'" maxlength="12000" value="'+esc(n.headline)+'"><label class="ao-muted" for="news-body-'+esc(n.id)+'">Nội dung</label><textarea class="ao-news-field ao-news-body" style="margin:5px 0" id="news-body-'+esc(n.id)+'" data-news-body="'+esc(n.id)+'" maxlength="12000">'+esc(n.body)+'</textarea><div class="ao-actions"><button class="btn primary sm" data-news-save="'+esc(n.id)+'">Lưu bản sửa</button><button class="btn sm" data-news-delete="'+esc(n.id)+'">Xoá bản nháp</button></div></div>';
  }).join('')||'<div class="ao-empty">Chưa có bản nháp phù hợp.</div>';
  const scoutingSnapshot={players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}};
  // getTeamPowerRating can initialize a missing tactic as a side effect.
  // Preserve the exact source club state while computing read-only OVR data.
  const tacticState=scoutingSnapshot.clubs.map(club=>({
   club,had:Object.prototype.hasOwnProperty.call(club,'tactic'),value:club.tactic
  }));
  scoutingSnapshot.teamRatings=Object.fromEntries(scoutingSnapshot.clubs.map(club=>{
   let rating=Number(club.powerRating);
   try{if(typeof getTeamPowerRating==='function')rating=Number(getTeamPowerRating(club.name));}catch(error){}
   return [club.name,Number.isFinite(rating)?rating:null];
  }));
  tacticState.forEach(item=>{
   if(item.had)item.club.tactic=item.value;
   else delete item.club.tactic;
  });
  const scoutEngine=window.FOOTMOTScoutTactics?window.FOOTMOTScoutTactics.create(scoutingSnapshot):null;
  const recruitmentTargets=scoutEngine?.recruitmentTargets({limit:10})||[];
  const recruitmentHtml=recruitmentTargets.length?recruitmentTargets.map(target=>
   '<div class="ao-issue"><span class="ao-pill '+(target.clubTier==='ELITE_85_PLUS'?'high':'medium')+'">'+
    (target.clubTier==='ELITE_85_PLUS'?'OVR >84':'OVR >80')+'</span><div style="min-width:0;flex:1"><b>'+esc(target.targetClub)+' theo sát '+esc(target.playerName)+'</b>'+
    '<div class="ao-muted">'+esc(target.currentClub)+' · '+esc(target.position)+' · '+esc(target.age)+' tuổi · OVR cầu thủ '+esc(target.ovr)+
    ' · Rating '+esc(target.ratingAverage)+' ('+esc(target.ratingSampleSize)+' trận) · '+esc(target.goals)+' bàn / '+esc(target.assists)+' kiến tạo</div>'+
    '<div class="ao-muted">OVR đội mua '+esc(target.targetClubOverall)+' · OVR đội hiện tại '+esc(target.sourceClubOverall)+
    ' · Chiều sâu vị trí '+esc(target.targetPositionDepth)+' người · Ưu tiên tuyển mộ '+esc(target.recruitmentPriority)+'</div>'+
    '<div class="ao-muted">'+esc(target.explanation)+'</div></div></div>'
  ).join(''):'<div class="ao-empty">Chưa có ứng viên đủ bằng chứng phong độ và điều kiện OVR. Radar chỉ đưa cầu thủ trẻ có tối thiểu 5 lần chấm rating và rating trung bình từ 7.0 lên danh sách.</div>';
  host.innerHTML=`
   <div class="ao-grid">
    <div class="ao-stat"><b>${s.clubs}</b><span>CLB đang theo dõi</span></div>
    <div class="ao-stat"><b>${s.players}</b><span>Cầu thủ trong dữ liệu</span></div>
    <div class="ao-stat"><b>${s.matchHistory}</b><span>Trận trong lịch sử</span></div>
    <div class="ao-stat"><b>${s.issueCount}</b><span>Vấn đề phát hiện</span></div>
   </div>
   <div class="ao-panel"><h2>🛡️ Data Audit</h2><div class="ao-muted" role="status" aria-live="polite">Lần kiểm tra gần nhất: <b>${esc(scanTime)}</b> · Trạng thái: <b>${esc(s.status)}</b> · Mùa: ${esc(s.seasonId||'Chưa xác định')} · Quét chỉ đọc, không tự sửa dữ liệu.</div>${issues}
    <div class="ao-actions"><button class="btn primary sm" id="ao-refresh">↻ Chạy lại rà soát</button><button class="btn sm" id="ao-export">⬇ Xuất báo cáo JSON</button></div>
   </div>
   <div class="ao-panel"><h2>⚖️ Match Integrity · Kiểm tra lịch sử & trận cúp</h2><div class="ao-muted">Đã kiểm tra ${totalAudited} chi tiết trận · Lịch sử thường: ${matchAudit?.total??0} · Trận cúp: ${bracketAudit?.length??0} · Hợp lệ: ${totalValid} · Cần xem lại: ${totalInvalid}. Các lượt đã lưu trong legs được ưu tiên để tránh đếm trùng với detail. Chỉ kiểm tra, không tự sửa kết quả.</div>${totalInvalid?matchIssueRows:totalAudited?'<div class="ao-empty">Không phát hiện lỗi thuộc các quy tắc hiện tại. Đây chưa phải kiểm thử toàn bộ logic mô phỏng trận.</div>':'<div class="ao-empty">Chưa có chi tiết trận cúp được lưu. Auditor sẽ tự kiểm tra khi có trận đã mô phỏng.</div>'}</div>
   <div class="ao-panel"><h2>🌍 AI World · Sự kiện từ dữ liệu thật</h2><div class="ao-muted">${worldEvents.length} sự kiện được trích xuất xác định từ lịch sử trận đấu đã lưu. Không tự tạo kết quả hoặc sửa dữ liệu gốc.</div>${eventFeed}</div>
   <div class="ao-panel"><h2>🌍 AI World · World Intelligence</h2><div class="ao-muted">${intelligenceResult?'Đã phân tích '+intelligenceResult.summary.trackedMatches+' trận lưu, '+intelligenceResult.summary.leaguesInspected+' bảng xếp hạng và '+intelligenceResult.summary.playersCompared+' hồ sơ cầu thủ có đủ rating; '+intelligenceResult.summary.knockoutMatchesInspected+' trận knockout ở '+intelligenceResult.summary.knockoutCompetitionsInspected+' giải.':'World Intelligence module chưa được tải.'} Mọi nhận định đều có dữ liệu nguồn; không dự đoán tỷ số, không tự thay đổi dữ liệu mùa giải.</div>${intelligenceResult?intelligenceFeed:'<div class="ao-empty">Không thể chạy World Intelligence.</div>'}</div>
   <div class="ao-panel"><h2>📈 AI World · Chuỗi phong độ các CLB</h2><div class="ao-muted">${formAnalysis?'Đã quét '+formAnalysis.coverage.validMatches+' trận hợp lệ từ lịch sử.':'Module phân tích phong độ chưa được tải.'} Không cộng gộp các giải khác nhau và không dự đoán kết quả tương lai.</div>${formStorylineFeed}</div>

   <div class="ao-panel"><h2>📋 Task Center · ${taskList.filter(t=>t.status==='NEW').length} tác vụ mới</h2><div class="ao-muted">Tác vụ được tạo từ sự kiện có thật trong lịch sử. Duyệt chỉ ghi nhận quyết định của m; không tự thực hiện chuyển nhượng, chỉnh sửa cầu thủ hay thay đổi dữ liệu mùa giải.</div>${taskResult.ok?'': '<div class="ao-empty">Không thể lưu trạng thái tác vụ trên thiết bị này. '+esc(taskResult.error||'')+'</div>'}${taskFeed}</div>
   <div class="ao-panel"><h2>📰 AI World · Newsroom</h2><div class="ao-muted">Bản nháp được lưu trên thiết bị này và có thể mở lại, chỉnh sửa sau khi khởi động lại ứng dụng. Nội dung chưa được xuất bản ra bên ngoài.</div>${newsResult.ok?'':'<div class="ao-empty">'+esc(newsResult.error||'Không thể đọc bản nháp.')+' Dữ liệu hiện có không bị ghi đè.</div>'}${newsHtml}</div>
   <div class="ao-panel"><h2>📊 AI Analyst · Phong độ & sức mạnh</h2><div class="ao-muted">Phân tích định lượng dựa trên rating theo trận, thống kê mùa, OVR và bảng xếp hạng. Mọi nhận định đều kèm dữ liệu chứng minh; đây là phân tích quy tắc, chưa phải LLM.</div><div class="ao-actions"><input id="ao-assistant-query" class="btn" style="flex:1;min-width:220px;text-align:left" placeholder="Nhập tên cầu thủ hoặc CLB…"><button class="btn primary sm" id="ao-assistant-search">Tra cứu</button></div><div id="ao-assistant-results" class="ao-muted" style="margin-top:12px">Nhập tên để bắt đầu tra cứu.</div></div>
   <div class="ao-panel"><h2>🧭 AI World · Recruitment Radar</h2><div class="ao-muted">CLB có OVR trên 80 được tăng sức hút khi tiếp cận cầu thủ trẻ chơi nổi bật ở đội yếu hơn; nhóm OVR trên 84 có lợi thế mạnh hơn. Ưu tiên dựa trên rating đã lưu, tuổi, đóng góp và chiều sâu vị trí hiện tại. Đây là danh sách mục tiêu tuyển mộ, chưa tự động chuyển nhượng hoặc thay đổi CLB cầu thủ.</div>${recruitmentHtml}</div>
   <div class="ao-panel"><h2>🔎 Scout Analyst & Tactical Analyst</h2><div class="ao-muted">Scout lọc cầu thủ trẻ theo tuổi, rating trung bình và số trận có dữ liệu; Recruitment Radar xếp ưu tiên tiếp cận của CLB lớn theo OVR và nhu cầu chiều sâu. Tactical Analyst tổng hợp kết quả theo chiến thuật được lưu trong lịch sử và nhãn vị trí trong hồ sơ đội hình. Không dự báo tiềm năng hoặc khẳng định chiến thuật gây ra kết quả.</div><div class="ao-actions"><input id="ao-scout-club" class="btn" style="flex:1;min-width:190px;text-align:left" placeholder="Tên CLB để phân tích chiến thuật…"><button class="btn primary sm" id="ao-scout-run">Phân tích</button></div><div id="ao-scout-results" class="ao-muted" style="margin-top:12px">Nhập tên CLB để xem mẫu chiến thuật đã lưu và danh sách cầu thủ trẻ có rating nổi bật.</div></div>
   <div class="ao-panel"><h2>🧠 AI Operations Center</h2><div class="ao-empty"><b>Chưa kết nối AI phân tích.</b><br>Giai đoạn này mới cung cấp bộ kiểm tra dữ liệu xác định. Chưa có mô hình AI, lịch chạy nền hay hệ thống tin tức tự động. Các tác vụ quan trọng vẫn cần người dùng phê duyệt.</div></div>
   <div class="ao-panel"><h2>🔒 Quyền kiểm soát</h2><div class="ao-muted">Module hiện tại không sửa cầu thủ, CLB, kết quả trận đấu, bảng xếp hạng hoặc dữ liệu mùa giải. Báo cáo được tạo từ snapshot đang nạp trong ứng dụng.</div></div>`;
  host.querySelectorAll('[data-news-save]').forEach(button=>button.onclick=()=>{
   if(!newsStorage)return;
   const id=button.dataset.newsSave,title=Array.from(host.querySelectorAll('[data-news-title]')).find(field=>field.dataset.newsTitle===id),body=Array.from(host.querySelectorAll('[data-news-body]')).find(field=>field.dataset.newsBody===id);
   const result=newsStorage.save(id,title?.value,body?.value);
   if(!result.ok){window.alert('Không lưu được bản nháp: '+(result.error||'Lỗi không xác định'));return;}
   render();
  });
  host.querySelectorAll('[data-news-delete]').forEach(button=>button.onclick=()=>{
   if(!newsStorage||!window.confirm('Xoá bản nháp này khỏi thiết bị?'))return;
   const result=newsStorage.remove(button.dataset.newsDelete);
   if(!result.ok){window.alert('Không xoá được bản nháp: '+(result.error||'Lỗi không xác định'));return;}
   render();
  });
  const refreshButton=document.getElementById('ao-refresh');
  refreshButton.onclick=()=>{
   refreshButton.disabled=true;
   refreshButton.textContent='Đang rà soát…';
   refreshButton.setAttribute('aria-busy','true');
   const redraw=()=>render();
   if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(redraw);
   else setTimeout(redraw,0);
  };
  host.querySelectorAll('[data-task-id][data-task-status]').forEach(button=>button.onclick=()=>{
   if(!window.FOOTMOTTasks)return;
   const result=window.FOOTMOTTasks.setStatus(button.dataset.taskId,button.dataset.taskStatus);
   if(!result.ok) window.alert('Không cập nhật được tác vụ: '+(result.error||'Lỗi không xác định'));
   render();
  });
  const ask=()=>{
   const input=document.getElementById('ao-assistant-query'),out=document.getElementById('ao-assistant-results'),q=input.value.trim();
   if(!q){out.textContent='Nhập tên cầu thủ hoặc CLB để phân tích.';return;}
   if(!window.FOOTMOTAnalytics){out.textContent='Analytics Engine chưa được tải.';return;}
   const snapshot={players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}};
   const engine=window.FOOTMOTAnalytics.create(snapshot);
   const norm=s=>String(s??'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();
   const key=norm(q);
   const roster=Array.isArray(snapshot.players)?snapshot.players:[];
   const clubRows=Array.isArray(snapshot.clubs)?snapshot.clubs:[];
   const ps=roster.filter(p=>p&&typeof p==='object'&&!Array.isArray(p)&&norm(p.name).includes(key)).map(p=>engine.playerReport(p.id)).filter(Boolean).slice(0,8);
   const cs=clubRows.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)&&norm(x.name).includes(key)).map(x=>engine.clubReport(x.name)).filter(Boolean).slice(0,5);
   const playerHtml=ps.map(p=>'<div class="ao-issue"><div><b>'+esc(p.name)+'</b> · '+esc(p.club)+' · '+esc(p.position)+'</div><div class="ao-muted">OVR '+esc(p.ovr??'N/A')+' · '+esc(p.matches??'Chưa có')+' trận · '+esc(p.goals??'Chưa có')+' bàn · '+esc(p.assists??'Chưa có')+' kiến tạo · Tổng đóng góp '+esc(p.goalContributions??'Chưa đủ dữ liệu')+' · Rating TB '+esc(p.averageRating??'Chưa có')+' · 5 trận gần nhất '+esc(p.recentRating??'Chưa có')+' · Đóng góp/90 phút '+esc(p.goalContributionsPer90??'Chưa đủ dữ liệu')+'</div><div class="ao-muted">'+p.findings.map(f=>esc(f.text)).join(' ')+'</div></div>').join('');
   const clubHtml=cs.map(x=>'<div class="ao-issue"><div><b>'+esc(x.name)+'</b> · '+esc(x.league||'Chưa rõ giải')+'</div><div class="ao-muted">'+(x.standing?'Hạng '+esc(x.standing.rank)+' · '+esc(x.standing.played)+' trận · '+esc(x.standing.win)+'T '+esc(x.standing.draw)+'H '+esc(x.standing.loss)+'B · Hiệu số '+esc(x.standing.goalDifference):'Chưa có dữ liệu bảng xếp hạng')+' · OVR TB đội hình '+esc(x.averageOvr??'Chưa có')+' · Power '+esc(x.powerRating??'Chưa có')+'</div><div class="ao-muted">'+x.findings.map(f=>esc(f.text)).join(' ')+'</div><div class="ao-muted"><b>Rating TB cao nhất:</b> '+x.topRated.map(p=>esc(p.name)+' ('+esc(p.averageRating)+')').join(', ')+'</div><div class="ao-muted"><b>Đóng góp bàn thắng nhiều nhất:</b> '+x.topContributors.map(p=>esc(p.name)+' ('+esc(p.goalContributions)+')').join(', ')+'</div><div class="ao-muted"><b>Đóng góp bàn thắng nhiều nhất:</b> '+x.topContributors.map(p=>esc(p.name)+' ('+esc(p.goalContributions)+')').join(', ')+'</div><div class="ao-muted"><b>Ghi bàn nhiều nhất:</b> '+x.topScorers.map(p=>esc(p.name)+' ('+esc(p.goals)+')').join(', ')+'</div></div>').join('');
   const leaders=engine.playerRanking('averageRating',5).map(p=>esc(p.name)+' ('+esc(p.averageRating)+', '+esc(p.ratingSampleSize)+' trận chấm)').join(' · ');
   out.innerHTML=(playerHtml+clubHtml)||'<div class="ao-empty">Không tìm thấy tên cầu thủ hoặc CLB. Hãy thử từ khóa chính xác hơn.</div>';
   if(!ps.length&&!cs.length)out.innerHTML+='<div class="ao-muted">Top rating trung bình toàn dữ liệu: '+leaders+'</div>';
  };
  document.getElementById('ao-assistant-search').onclick=ask;
  document.getElementById('ao-assistant-query').addEventListener('keydown',e=>{if(e.key==='Enter')ask();});
  document.getElementById('ao-scout-run').onclick=()=>{
   const out=document.getElementById('ao-scout-results'),q=document.getElementById('ao-scout-club').value.trim();
   if(!scoutEngine){out.textContent='Scout/Tactical Engine chưa được tải.';return;}
   if(!q){out.textContent='Nhập tên CLB trước.';return;}
   const snapshot={players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}};
   const club=snapshot.clubs.find(x=>String(x.name).toLowerCase().includes(q.toLowerCase()));
   const candidates=scoutEngine.scout({maxAge:23,minRating:7,minMatches:5}).slice(0,10);
   const candidateHtml=candidates.length?candidates.map(p=>'<div class="ao-issue"><div><b>'+esc(p.name)+'</b> · '+esc(p.club)+' · '+esc(p.position)+'</div><div class="ao-muted">Tuổi '+esc(p.age)+' · OVR '+esc(p.ovr??'N/A')+' · Rating TB '+esc(p.averageRating)+' ('+esc(p.ratingSampleSize)+' lần chấm) · '+esc(p.goals)+' bàn / '+esc(p.assists)+' kiến tạo</div></div>').join(''):'<div class="ao-empty">Không có cầu thủ đạt bộ lọc mặc định: tuổi ≤23, rating TB ≥7.0 và ít nhất 5 lần chấm.</div>';
   if(!club){out.innerHTML='<div class="ao-empty">Không tìm thấy CLB. Danh sách Scout bên dưới vẫn được hiển thị theo bộ lọc mặc định.</div>'+candidateHtml;return;}
   const t=scoutEngine.clubTactics(club.name);
   const tacticHtml=t.tactics.length?t.tactics.map(x=>'<div class="ao-issue"><div><b>'+esc(x.tactic)+'</b></div><div class="ao-muted">'+esc(x.matches)+' trận · '+esc(x.wins)+' thắng / '+esc(x.draws)+' hòa / '+esc(x.losses)+' thua · Bàn '+esc(x.goalsFor)+'-'+esc(x.goalsAgainst)+' · Điểm/trận '+esc(x.pointsPerMatch)+'</div></div>').join(''):'<div class="ao-empty">Chưa có trận lưu đủ dữ liệu chiến thuật cho CLB này.</div>';
   const posHtml=t.positionTags.map(x=>esc(x.position)+': '+esc(x.count)).join(' · ')||'Chưa có nhãn vị trí.';
   out.innerHTML='<div><b>'+esc(club.name)+'</b> · Chiến thuật CLB hiện lưu: '+esc(t.currentTactic||'Chưa đặt')+' · Trận có chiến thuật: '+esc(t.matchSample)+'</div><div class="ao-muted">Kết quả theo chiến thuật đã lưu:</div>'+tacticHtml+'<div class="ao-muted">Nhãn vị trí trong hồ sơ cầu thủ: '+posHtml+'</div><div class="ao-muted">'+esc(t.warning)+'</div><h3 style="font-size:13px;margin-top:16px">Scout shortlist · bộ lọc mặc định</h3>'+candidateHtml;
  };
  document.getElementById('ao-export').onclick=()=>{
   const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='footmot-data-audit.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
 }
 window.FOOTMOTRenderOperations=render;
})();
