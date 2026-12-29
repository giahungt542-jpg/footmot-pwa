/* FOOTMOT Operations Center — local, read-only audit UI. */
(function(){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const css=`
 #view-aiops{padding-bottom:50px}
 .ao-head{padding:25px 0 10px}.ao-head h1{font-size:28px;font-weight:900}.ao-head em{color:var(--accent);font-style:normal}
 .ao-head p{color:var(--muted);font-size:13px;margin-top:7px;max-width:780px;line-height:1.6}
 .ao-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0}
 .ao-stat{background:var(--card);border:1px solid var(--line);border-radius:13px;padding:14px}
 .ao-stat b{display:block;font-size:22px}.ao-stat span{font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.5px}
 .ao-panel{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:12px 0}
 .ao-panel h2{font-size:15px;margin-bottom:8px}.ao-muted{font-size:12px;color:var(--muted);line-height:1.6}
 .ao-issue{display:flex;gap:10px;align-items:flex-start;padding:11px 0;border-top:1px solid var(--line)}
 .ao-issue:first-of-type{border-top:0}.ao-pill{font-size:10px;font-weight:800;border-radius:6px;padding:4px 7px;white-space:nowrap;background:#243244;color:#cbd8e8}
 .ao-pill.critical,.ao-pill.high{background:rgba(255,92,92,.13);color:#ff9292}.ao-pill.medium{background:rgba(255,210,74,.12);color:var(--gold)}
 .ao-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
 .ao-empty{padding:18px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);font-size:12px;line-height:1.6}
 @media(max-width:760px){.ao-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ao-head h1{font-size:23px}}
 `;
 const style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
 function render(){
  const host=document.getElementById('ao-content');if(!host)return;
  if(!window.FOOTMOTOperationsCore){host.innerHTML='<div class="ao-empty">Operations Core chưa được tải.</div>';return;}
  const report=window.FOOTMOTOperationsCore.audit({players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[],season:typeof SEASON!=='undefined'?SEASON:{}});
  const s=report.summary;
  const issues=report.issues.length?report.issues.map(x=>`<div class="ao-issue"><span class="ao-pill ${esc(x.severity)}">${esc(x.severity.toUpperCase())}</span><div><b>${esc(x.code)}</b><div class="ao-muted">Số trường hợp: ${x.count}${x.samples?.length?' · Mẫu: '+x.samples.map(esc).join(', '):''}</div></div></div>`).join(''):'<div class="ao-empty">Chưa phát hiện lỗi thuộc các quy tắc kiểm tra hiện tại. Điều này không đồng nghĩa toàn bộ dữ liệu đã được xác minh.</div>';
  const worldEvents=window.FOOTMOTWorldEvents?window.FOOTMOTWorldEvents.detect({season:typeof SEASON!=='undefined'?SEASON:{}}):[];
  const eventFeed=worldEvents.length?worldEvents.slice(0,12).map(e=>`<div class="ao-issue"><span class="ao-pill ${e.priority==='high'?'high':''}">${esc(e.type.replaceAll('_',' ').toUpperCase())}</span><div><b>${esc(e.title)}</b><div class="ao-muted">${esc(e.summary)}</div></div></div>`).join(''):'<div class="ao-empty">Chưa có sự kiện phù hợp trong lịch sử trận đấu.</div>';
  const taskResult=window.FOOTMOTTasks?window.FOOTMOTTasks.sync(worldEvents):{ok:false,tasks:[]};
  const taskList=(taskResult.tasks||[]).sort((a,b)=>({NEW:0,APPROVED:1,COMPLETED:2,REJECTED:3,IGNORED:4}[a.status]??5)-({NEW:0,APPROVED:1,COMPLETED:2,REJECTED:3,IGNORED:4}[b.status]??5));
  const statusText={NEW:'Mới',APPROVED:'Đã duyệt đề xuất',REJECTED:'Từ chối',COMPLETED:'Hoàn tất',IGNORED:'Bỏ qua'};
  const taskFeed=taskList.length?taskList.slice(0,30).map(t=>`<div class="ao-issue"><span class="ao-pill ${t.priority==='high'?'high':''}">${esc(statusText[t.status]||t.status)}</span><div style="flex:1;min-width:0"><b>${esc(t.title)}</b><div class="ao-muted">${esc(t.detail)}</div><div class="ao-actions"><button class="btn sm" data-task-id="${esc(t.id)}" data-task-status="APPROVED" ${t.status==='APPROVED'?'disabled':''}>Duyệt đề xuất</button><button class="btn sm" data-task-id="${esc(t.id)}" data-task-status="REJECTED" ${t.status==='REJECTED'?'disabled':''}>Từ chối</button><button class="btn sm" data-task-id="${esc(t.id)}" data-task-status="IGNORED" ${t.status==='IGNORED'?'disabled':''}>Bỏ qua</button></div></div></div>`).join(''):'<div class="ao-empty">Chưa có tác vụ nào được tạo từ dữ liệu hiện tại.</div>';
  host.innerHTML=`
   <div class="ao-grid">
    <div class="ao-stat"><b>${s.clubs}</b><span>CLB đang theo dõi</span></div>
    <div class="ao-stat"><b>${s.players}</b><span>Cầu thủ trong dữ liệu</span></div>
    <div class="ao-stat"><b>${s.matchHistory}</b><span>Trận trong lịch sử</span></div>
    <div class="ao-stat"><b>${s.issueCount}</b><span>Vấn đề phát hiện</span></div>
   </div>
   <div class="ao-panel"><h2>🛡️ Data Audit</h2><div class="ao-muted">Trạng thái: <b>${esc(s.status)}</b> · Mùa: ${esc(s.seasonId||'Chưa xác định')} · Kiểm tra chỉ đọc</div>${issues}
    <div class="ao-actions"><button class="btn primary sm" id="ao-refresh">↻ Kiểm tra lại</button><button class="btn sm" id="ao-export">⬇ Xuất báo cáo JSON</button></div>
   </div>
   <div class="ao-panel"><h2>🌍 AI World · Sự kiện từ dữ liệu thật</h2><div class="ao-muted">${worldEvents.length} sự kiện được trích xuất xác định từ lịch sử trận đấu đã lưu. Không tự tạo kết quả hoặc sửa dữ liệu gốc.</div>${eventFeed}</div>
   <div class="ao-panel"><h2>📋 Task Center · ${taskList.filter(t=>t.status==='NEW').length} tác vụ mới</h2><div class="ao-muted">Tác vụ được tạo từ sự kiện có thật trong lịch sử. Duyệt chỉ ghi nhận quyết định của m; không tự thực hiện chuyển nhượng, chỉnh sửa cầu thủ hay thay đổi dữ liệu mùa giải.</div>${taskResult.ok?'': '<div class="ao-empty">Không thể lưu trạng thái tác vụ trên thiết bị này. '+esc(taskResult.error||'')+'</div>'}${taskFeed}</div>
   <div class="ao-panel"><h2>📰 AI World · Newsroom</h2><div class="ao-muted">Bản tin nháp được tạo từ sự kiện đã lưu. Nội dung chỉ phản ánh dữ liệu hiện có; chưa được xuất bản ra bên ngoài.</div>${(window.FOOTMOTNewsroom?window.FOOTMOTNewsroom.generate(worldEvents):[]).slice(0,24).map(n=>'<div class="ao-issue"><span class="ao-pill '+esc(n.priority)+'">NHÁP</span><div><b>'+esc(n.headline)+'</b><div class="ao-muted">'+esc(n.body)+'</div><div class="ao-muted">Nguồn: '+esc(n.matchId||'Không rõ')+' · '+esc(n.competition)+'</div></div></div>').join('')||'<div class="ao-empty">Chưa có bản tin phù hợp.</div>'}</div>
   <div class="ao-panel"><h2>🧠 AI Assistant · Tra cứu dữ liệu</h2><div class="ao-muted">Tra cứu cầu thủ hoặc CLB trực tiếp từ snapshot đang nạp. Kết quả chỉ hiển thị trường dữ liệu có thật; chưa có mô hình hội thoại/LLM.</div><div class="ao-actions"><input id="ao-assistant-query" class="btn" style="flex:1;min-width:220px;text-align:left" placeholder="Nhập tên cầu thủ hoặc CLB…"><button class="btn primary sm" id="ao-assistant-search">Tra cứu</button></div><div id="ao-assistant-results" class="ao-muted" style="margin-top:12px">Nhập tên để bắt đầu tra cứu.</div></div>
   <div class="ao-panel"><h2>🧠 AI Operations Center</h2><div class="ao-empty"><b>Chưa kết nối AI phân tích.</b><br>Giai đoạn này mới cung cấp bộ kiểm tra dữ liệu xác định. Chưa có mô hình AI, lịch chạy nền hay hệ thống tin tức tự động. Các tác vụ quan trọng vẫn cần người dùng phê duyệt.</div></div>
   <div class="ao-panel"><h2>🔒 Quyền kiểm soát</h2><div class="ao-muted">Module hiện tại không sửa cầu thủ, CLB, kết quả trận đấu, bảng xếp hạng hoặc dữ liệu mùa giải. Báo cáo được tạo từ snapshot đang nạp trong ứng dụng.</div></div>`;
  document.getElementById('ao-refresh').onclick=render;
  host.querySelectorAll('[data-task-id][data-task-status]').forEach(button=>button.onclick=()=>{
   if(!window.FOOTMOTTasks)return;
   const result=window.FOOTMOTTasks.setStatus(button.dataset.taskId,button.dataset.taskStatus);
   if(!result.ok) window.alert('Không cập nhật được tác vụ: '+(result.error||'Lỗi không xác định'));
   render();
  });
  const ask=()=>{
   const input=document.getElementById('ao-assistant-query'),out=document.getElementById('ao-assistant-results'),q=input.value.trim();
   if(!q){out.textContent='Nhập tên cầu thủ hoặc CLB để tra cứu.';return;}
   if(!window.FOOTMOTAssistantContext){out.textContent='Assistant Context chưa được tải.';return;}
   const ctx=window.FOOTMOTAssistantContext.create({players:typeof PLAYERS!=='undefined'?PLAYERS:[],clubs:typeof CLUBS!=='undefined'?CLUBS:[]});
   const ps=ctx.findPlayer(q),cs=ctx.findClub(q);
   const ph=ps.map(p=>'<div class="ao-issue"><div><b>'+esc(p.name)+'</b><div class="ao-muted">'+esc(p.club)+' · '+esc(p.position)+' · OVR '+esc(p.ovr)+' · '+esc(p.age)+' tuổi · '+esc(p.matches)+' trận · '+esc(p.goals)+' bàn · '+esc(p.assists)+' kiến tạo · Giá trị '+esc(p.valueLabel||'Chưa có')+'</div></div></div>').join('');
   const ch=cs.map(x=>'<div class="ao-issue"><div><b>'+esc(x.name)+'</b><div class="ao-muted">'+esc(x.league||'Chưa rõ giải')+' · '+esc(x.size)+' cầu thủ · Sức mạnh '+esc(x.powerRating??'Chưa có')+' · Chiến thuật '+esc(x.tactic||'Chưa có')+'</div><div class="ao-muted">'+esc(x.summary||'Không có mô tả.')+'</div></div></div>').join('');
   out.innerHTML=ph+ch||'<div class="ao-empty">Không tìm thấy cầu thủ hoặc CLB khớp với từ khóa này.</div>';
  };
  document.getElementById('ao-assistant-search').onclick=ask;
  document.getElementById('ao-assistant-query').addEventListener('keydown',e=>{if(e.key==='Enter')ask();});
  document.getElementById('ao-export').onclick=()=>{
   const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='footmot-data-audit.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
 }
 window.FOOTMOTRenderOperations=render;
})();
