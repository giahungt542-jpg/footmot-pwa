/* FOOTMOT đồng bộ Supabase: dùng chung cho Electron (máy tính) và web (điện thoại) */
(async () => {
  if (window.__footmotSync) return; window.__footmotSync = true;
  const URL_ = 'https://scqyszutvugmdxaphrlc.supabase.co';
  const KEY = 'sb_publishable_dSKV76Avsb22ALlbImoD2A_2LwKLpMp';
  const isPC = !!window.footmot, META = 'footmot_sync_meta', TABLE = 'footmot_data';

  const pill = document.createElement('button');
  pill.style.cssText = 'position:fixed;right:10px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:400;padding:8px 12px;border-radius:999px;border:1px solid #2a3a4f;background:#0e151f;color:#e8eef7;font-size:12px;cursor:pointer';
  document.body.appendChild(pill);
  const status = t => pill.textContent = t;
  status('☁️ Đang tải…');

  // ---- application-wide edit barrier for remote apply/restore ----
  let activeMutationWorkflows = 0;
  let remoteApplyLocked = false;
  const REMOTE_APPLY_BLOCKED_EVENTS = [
    'click', 'dblclick', 'auxclick', 'pointerdown', 'pointerup', 'pointercancel',
    'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchmove',
    'keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'change',
    'submit', 'reset', 'dragstart', 'drag', 'dragover', 'drop', 'contextmenu'
  ];

  function trackMutationWorkflow(target, key) {
    if (!target || typeof target[key] !== 'function' || target[key].__footmotSyncTracked) return;
    const original = target[key];
    const tracked = function (...args) {
      if (remoteApplyLocked) {
        status('🔒 Đang bảo vệ dữ liệu đồng bộ. Thao tác chỉnh sửa tạm khóa.');
        return Promise.resolve(false);
      }
      activeMutationWorkflows += 1;
      let result;
      try {
        result = original.apply(this, args);
      } catch (error) {
        activeMutationWorkflows = Math.max(0, activeMutationWorkflows - 1);
        throw error;
      }
      return Promise.resolve(result).finally(() => {
        activeMutationWorkflows = Math.max(0, activeMutationWorkflows - 1);
      });
    };
    Object.defineProperty(tracked, '__footmotSyncTracked', { value: true });
    target[key] = tracked;
  }

  // Synchronous mutation handlers retain their original return behavior but
  // are still denied when a remote commit owns the UI barrier.
  function trackSynchronousMutation(target, key) {
    if (!target || typeof target[key] !== 'function' || target[key].__footmotSyncTracked) return;
    const original = target[key];
    const tracked = function (...args) {
      if (remoteApplyLocked) {
        status('🔒 Đang bảo vệ dữ liệu đồng bộ. Thao tác chỉnh sửa tạm khóa.');
        return false;
      }
      activeMutationWorkflows += 1;
      try {
        return original.apply(this, args);
      } finally {
        activeMutationWorkflows = Math.max(0, activeMutationWorkflows - 1);
      }
    };
    Object.defineProperty(tracked, '__footmotSyncTracked', { value: true });
    target[key] = tracked;
  }

  // Global async entry points that can mutate PLAYERS, CLUBS, or SEASON.
  [
    'resetDefaultData', 'savePlayer', 'deletePlayer', 'deleteClub', 'saveClub', 'saveStandings',
    'advancePhase', 'resetStandingsZero', 'confirmCloseSeason', 'startManagerCareer', 'resignManagerCareer',
    'closeSandbox', 'openSandbox', 'simulateBracketMatch', 'uvPickBallon',
    'mkConfirmProposal', 'mkRejectProposal', 'mkManual',
    'applyChangeSeason', 'confirmDeleteAndChangeSeason', 'mkGenerateProposals',
    'saveBracketTeam', 'clearBracketTeam', 'pickBracketWinner', 'setTactic',
    'updateSeasonField', 'addMatchRating', 'removeMatchRating', 'setLeg',
    'setMainPos', 'dropPlayer', 'swapPlayers', 'setTraitRole', 'autoRankAndSave'
  ].forEach(name => trackMutationWorkflow(window, name));
  ['fmReveal', 'fmRejudge', 'fmYouth'].forEach(name => trackMutationWorkflow(window, name));

  // Current synchronous user mutation entry points. The document-level
  // capture barrier remains the primary guard for their normal UI events;
  // wrapping also rejects direct programmatic calls during remote commit.
  [
    'refreshClub',
    'autoRankCurrentLeague'
  ].forEach(name => trackSynchronousMutation(window, name));

  // This private async delegated handler is declared inside an IIFE and is
  // not reachable by name, so wrap its DOM property handler explicitly.
  const historyView = document.getElementById('view-his');
  if (historyView?.onclick) trackMutationWorkflow(historyView, 'onclick');

  // A high-impact season workflow may start while another asynchronous edit
  // is already saving. Let the caller (which is itself counted once) wait for
  // all other tracked workflows to settle before it mutates the shared data.
  window.__footmotWaitForMutationWorkflows = async function (ownWorkflowCount = 1) {
    const ownCount = Number.isSafeInteger(ownWorkflowCount) && ownWorkflowCount >= 0
      ? ownWorkflowCount
      : 1;
    const deadline = Date.now() + 30000;
    while (activeMutationWorkflows > ownCount && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return activeMutationWorkflows <= ownCount;
  };

  try {
    await new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
      s.onload = ok; s.onerror = fail; document.head.appendChild(s);
    });
  } catch (e) { status('⚠️ Không có mạng, mở lại app để đồng bộ'); window.__footmotSync = false; return; }
  // Wait for the application loader, not for a non-empty player array:
  // a valid local save may intentionally contain zero players. Never wait forever
  // when initialization fails or the renderer cannot finish loading.
  const readyDeadline = Date.now() + 30000;
  while (!window.__footmotDataReady && !window.__footmotDataError && Date.now() < readyDeadline) {
    await new Promise(r => setTimeout(r, 200));
  }
  if (!window.__footmotDataReady) {
    status('⚠️ App chưa nạp xong dữ liệu; đồng bộ đã tạm dừng');
    pill.title = window.__footmotDataError || 'Hết thời gian chờ khởi tạo dữ liệu';
    window.__footmotSync = false;
    return;
  }
  if (!PLAYERS.length) {
    status('⚠️ Chưa có cầu thủ; đồng bộ tạm dừng để bảo vệ dữ liệu cloud');
    pill.title = 'Bản dữ liệu trên máy không có cầu thủ. Hãy kiểm tra dữ liệu trước khi đồng bộ.';
    window.__footmotSync = false;
    return;
  }
  await new Promise(r => setTimeout(r, 1500));

  const db = window.supabase.createClient(URL_, KEY, { auth: { flowType: 'pkce', detectSessionInUrl: !isPC } });
  let user = null, busy = false, again = false, channel = null;

  const payload = () => ({ players: PLAYERS, clubs: CLUBS, season: SEASON });
  // so sánh nội dung, không phụ thuộc thứ tự khoá (database có thể đổi thứ tự)
  const canon = v => Array.isArray(v) ? '[' + v.map(x => canon(x) ?? 'null').join() + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}'
    : JSON.stringify(v);
  const hash = () => { const s = canon(JSON.parse(JSON.stringify(payload()))); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${s.length}:${h >>> 0}`; };
  const meta = () => { const m = JSON.parse(localStorage.getItem(META) || 'null'); return m && m.uid === user.id ? m : null; };
  const setMeta = (rev, h) => localStorage.setItem(META, JSON.stringify({ uid: user.id, rev, hash: h }));
  const backup = (data, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `footmot-${name}-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const localSave = saveData; // ghi vào máy, không đụng cloud

  // Serialize every local persistence operation. In particular, an applyLocal
  // commit must not race a normal saveData() write to the same desktop bundle.
  let localWriteQueue = Promise.resolve();
  const queueLocalWrite = task => {
    const next = localWriteQueue.then(task, task);
    localWriteQueue = next.catch(() => {});
    return next;
  };

  const DEV = isPC ? 'may-tinh' : 'dien-thoai';
  const WHY = { 'tu-dong': 'trước khi lưu thay đổi', 'truoc-khi-tai-ve': 'trước khi nhận bản cloud', 'xung-dot': 'bản không được chọn', 'truoc-khoi-phuc': 'trước khi khôi phục', 'khoi-phuc': 'trước khi ghi bản khôi phục' };
  let paused = false, asking = false;
  const snap = () => JSON.parse(JSON.stringify(payload()));
  const valid = d => Array.isArray(d?.players) && d.players.length > 0 &&
    Array.from(d.players).every(player => !!player && typeof player === 'object' && !Array.isArray(player)) &&
    Array.isArray(d?.clubs) &&
    Array.from(d.clubs).every(club => !!club && typeof club === 'object' && !Array.isArray(club)) &&
    !!d.season && typeof d.season === 'object' && !Array.isArray(d.season);
  const hashOf = d => { const c = canon(JSON.parse(JSON.stringify(d))); let h = 2166136261; for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 16777619); return `${c.length}:${h >>> 0}`; };

  // ---- hộp thoại: Huỷ, Esc, bấm ra ngoài đều trả về null và không làm gì ----
  function ask(text, choices) {
    // Only one user decision dialog may own the sync UI at a time.
    if (asking) return Promise.resolve(null);
    return new Promise(done => {
      asking = true;
      const box = document.createElement('div'); box.id = 'syncAsk';
      box.style.cssText = 'position:fixed;inset:0;z-index:500;background:rgba(3,6,10,.85);display:flex;align-items:center;justify-content:center;padding:16px';
      const card = document.createElement('div');
      card.style.cssText = 'background:#0e151f;color:#e8eef7;border:1px solid #2a3a4f;border-radius:14px;padding:16px;max-width:460px;width:100%;max-height:85vh;overflow:auto;white-space:pre-line;font-size:14px';
      card.textContent = text;
      const close = v => { box.remove(); removeEventListener('keydown', esc, true); asking = false; done(v); };
      const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); } };
      [...choices, ['Huỷ', null]].forEach(([label, value]) => {
        const b = document.createElement('button'); b.textContent = label;
        b.style.cssText = 'display:block;width:100%;margin-top:8px;padding:11px;border-radius:9px;border:1px solid #2a3a4f;background:#131c27;color:inherit;cursor:pointer;text-align:left';
        b.onclick = () => close(value); card.appendChild(b);
      });
      box.onclick = e => { if (e.target === box) close(null); };
      addEventListener('keydown', esc, true); box.appendChild(card); document.body.appendChild(box);
    });
  }

  // ---- bản sao trên thiết bị (IndexedDB) ----
  const idb = new Promise((ok, fail) => {
    const r = indexedDB.open('footmot_backups', 1);
    let settled = false;
    r.onupgradeneeded = () => r.result.createObjectStore('b', { keyPath: 'id' });
    r.onsuccess = () => {
      // A request can succeed after onblocked has already rejected the open.
      // Close that late connection so it cannot keep another tab's upgrade blocked.
      if (settled) { r.result.close(); return; }
      settled = true;
      // Release the connection when another tab needs to upgrade the database.
      r.result.onversionchange = () => r.result.close();
      ok(r.result);
    };
    r.onerror = () => {
      if (settled) return;
      settled = true;
      fail(r.error || new Error('Không mở được kho bản sao trên thiết bị'));
    };
    r.onblocked = () => {
      if (settled) return;
      settled = true;
      fail(new Error('Kho bản sao đang bị khóa bởi cửa sổ FOOTMOT khác. Hãy đóng cửa sổ cũ rồi thử lại.'));
    };
  });
  const tx = async (mode, fn) => { const d = await idb; return new Promise((ok, fail) => { const t = d.transaction('b', mode), r = fn(t.objectStore('b')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => fail(t.error || new Error('Không ghi được bản sao trên thiết bị')); }); };
  async function saveOnDevice(data, reason, id) {
    const row = { id: id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, uid: user.id, created_at: new Date().toISOString(), device: DEV, reason, players: data.players.length, payload: data };
    await tx('readwrite', s => s.put(row));
    const saved = await tx('readonly', s => s.get(row.id));
    if (!saved || saved.id !== row.id || saved.uid !== user.id || saved.device !== DEV || saved.reason !== reason || saved.players !== data.players.length || hashOf(saved.payload) !== hashOf(data)) {
      throw new Error('Bản sao trên thiết bị không khớp dữ liệu cần lưu; hãy kiểm tra bộ nhớ trước khi tiếp tục.');
    }
  }
  async function saveOnCloud(data, reason) {
    const { data: inserted, error } = await db.from('footmot_backups')
      .insert({ owner_id: user.id, device: DEV, reason, players: data.players.length, payload: data })
      .select('id');
    const backupId = Array.isArray(inserted) ? inserted[0]?.id : null;
    if (error || !backupId) {
      throw new Error('Không sao lưu được lên cloud: ' + (error?.message || 'không có mã bản sao lưu'));
    }

    // An insert acknowledgement proves a row was accepted, not that the
    // exact owner-scoped snapshot can be read back. Do not continue a pull,
    // push, or restore until the stored metadata and payload are confirmed.
    const { data: confirmed, error: readError } = await db.from('footmot_backups')
      .select('id,owner_id,device,reason,players,payload')
      .eq('id', backupId)
      .eq('owner_id', user.id)
      .single();
    if (
      readError || !confirmed ||
      confirmed.id !== backupId ||
      confirmed.owner_id !== user.id ||
      confirmed.device !== DEV ||
      confirmed.reason !== reason ||
      confirmed.players !== data.players.length ||
      hashOf(confirmed.payload) !== hashOf(data)
    ) {
      throw new Error(
        'Bản sao lưu cloud đã được tạo nhưng không xác nhận được chủ sở hữu, thông tin hoặc nội dung. ' +
        'Đồng bộ/khôi phục đã dừng để bảo vệ dữ liệu.' +
        (readError?.message ? ' Chi tiết: ' + readError.message : '')
      );
    }
  }

  async function fetchCloud() {
    const { data, error } = await db.from(TABLE).select('payload,updated_at').eq('owner_id', user.id).maybeSingle();
    if (error) throw error;
    if (data && !valid(data.payload)) throw new Error('Dữ liệu trên cloud không hợp lệ, không dùng');
    return data;
  }
  // Commit a cloud/backup snapshot without racing ordinary local saves.
  // If the live in-memory payload changes while the durable write is pending,
  // restore that newer local payload to storage and abort the remote apply.
  // Wait for already-started mutating workflows to finish before taking
  // the UI lock. Waiting while holding localWriteQueue would deadlock when a
  // workflow awaits saveData(), so this gate is acquired before queueing.
  async function applyLocal(d, expectedLocalHash = null) {
    const releaseGate = await beginRemoteApplyGate(expectedLocalHash);
    try {
      return await queueLocalWrite(async () => {
        const old = snap(), oldHash = hashOf(old);
        // Revalidate after all earlier local writes in the queue have settled.
        if (expectedLocalHash && oldHash !== expectedLocalHash) {
          throw new Error('Dữ liệu trên máy đã thay đổi trong lúc chờ đồng bộ. Đã hủy nhận bản cloud để bảo vệ thay đổi mới.');
        }
        const write = async data => {
          if (isPC) {
            const r = await window.footmot.saveData(data);
            if (!r?.ok) throw new Error('Không ghi được vào thư mục data');
            try { localStorage.setItem(LS_BUNDLE, JSON.stringify(data)); } catch (e) {}
          } else {
            localStorage.setItem(LS_BUNDLE, JSON.stringify(data));
          }
        };

        try {
          await write(d);

          // Keep a final integrity check for non-UI/programmatic mutations.
          // Normal user input is blocked by the gate for the entire IPC wait.
          if (hashOf(snap()) !== oldHash || hasActiveEditor()) {
            const latestLocal = snap();
            try {
              await write(latestLocal);
            } catch (preserveError) {
              // The incoming cloud bundle has already reached durable storage.
              // If writing the newer in-memory edit fails, roll the durable
              // bundle back to the exact pre-apply snapshot rather than leaving
              // the cloud copy in place and silently losing the local version.
              try {
                await write(old);
              } catch (restoreError) {
                console.error('applyLocal preservation and rollback both failed:', { preserveError, restoreError });
                throw new Error(
                  'Dữ liệu máy đã thay đổi trong lúc đồng bộ nhưng không thể ghi bản mới nhất hoặc xác nhận lại bản cũ. ' +
                  'Ứng dụng chưa được tải lại; hãy giữ nguyên cửa sổ và xuất/chép lại dữ liệu đang hiển thị trước khi thử thao tác khác. ' +
                  'Lỗi ghi bản mới: ' + (preserveError?.message || preserveError) +
                  '. Lỗi khôi phục: ' + (restoreError?.message || restoreError)
                );
              }
              throw new Error(
                'Đã phát hiện chỉnh sửa trong lúc đồng bộ nhưng không lưu được bản mới nhất. Bản lưu bền vững trước đó đã được khôi phục; ' +
                'thay đổi mới vẫn còn trong ứng dụng nhưng cần được lưu lại. Chi tiết: ' + (preserveError?.message || preserveError)
              );
            }
            throw new Error('Dữ liệu trên máy thay đổi trong lúc ghi bản đồng bộ. Đã giữ lại bản trên máy và hủy việc thay thế.');
          }

          // No await between the final validation and this synchronous swap.
          PLAYERS = d.players;
          CLUBS = d.clubs;
          if (d.season) SEASON = d.season;
        } catch (e) {
          try {
            if (hashOf(snap()) === oldHash) await write(old);
          } catch (restoreError) {
            console.error('applyLocal storage rollback failed:', restoreError);
            throw new Error((e?.message || e) + ' Đồng thời không xác nhận được bản lưu khôi phục.');
          }
          throw e;
        }
      });
    } finally {
      releaseGate();
    }
  }
  const hasActiveEditor = () =>
    document.activeElement?.matches('input,textarea,select') ||
    (typeof overlayStack !== 'undefined' && overlayStack.length > 0);

  function lockRemoteApplyUi() {
    if (remoteApplyLocked) throw new Error('Một thao tác đồng bộ khác đang khóa giao diện.');
    const body = document.body;
    if (!body) throw new Error('Không thể khóa giao diện để bảo vệ dữ liệu.');
    const oldOverflow = body.style.overflow;
    const oldAriaBusy = body.getAttribute('aria-busy');
    const hadAriaBusy = body.hasAttribute('aria-busy');
    const inertStates = [...body.children].map(node => [node, Boolean(node.inert)]);
    const overlay = document.createElement('div');
    overlay.id = 'footmot-remote-apply-lock';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(3,7,12,.88);color:#eef3f8;text-align:center;cursor:wait;';
    overlay.innerHTML = '<div style="max-width:420px;padding:22px 24px;border:1px solid #40516a;border-radius:16px;background:#101a27;box-shadow:0 18px 60px rgba(0,0,0,.4)"><div style="font-size:28px;margin-bottom:10px">🔒</div><strong style="font-size:16px">Đang bảo vệ dữ liệu FOOTMOT</strong><p style="margin:9px 0 0;line-height:1.55;color:#c7d2e1">Ứng dụng đang ghi bản dữ liệu đã đồng bộ. Các thao tác chỉnh sửa tạm khóa để tránh ghi đè dữ liệu mới.</p></div>';

    const blockEvent = event => {
      if (!remoteApplyLocked) return;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    };
    remoteApplyLocked = true;
    try {
      REMOTE_APPLY_BLOCKED_EVENTS.forEach(type => document.addEventListener(type, blockEvent, true));
      inertStates.forEach(([node]) => { node.inert = true; });
      body.style.overflow = 'hidden';
      body.setAttribute('aria-busy', 'true');
      body.appendChild(overlay);
    } catch (error) {
      remoteApplyLocked = false;
      REMOTE_APPLY_BLOCKED_EVENTS.forEach(type => document.removeEventListener(type, blockEvent, true));
      inertStates.forEach(([node, wasInert]) => { node.inert = wasInert; });
      body.style.overflow = oldOverflow;
      if (hadAriaBusy) body.setAttribute('aria-busy', oldAriaBusy);
      else body.removeAttribute('aria-busy');
      overlay.remove();
      throw error;
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      remoteApplyLocked = false;
      REMOTE_APPLY_BLOCKED_EVENTS.forEach(type => document.removeEventListener(type, blockEvent, true));
      inertStates.forEach(([node, wasInert]) => { node.inert = wasInert; });
      body.style.overflow = oldOverflow;
      if (hadAriaBusy) body.setAttribute('aria-busy', oldAriaBusy);
      else body.removeAttribute('aria-busy');
      overlay.remove();
    };
  }

  async function beginRemoteApplyGate(expectedLocalHash) {
    // Allow in-flight user operations to finish naturally, including their
    // confirmation dialogs and queued local saves. Never wait while owning
    // localWriteQueue, otherwise an operation awaiting saveData could deadlock.
    const deadline = Date.now() + 30000;
    while (activeMutationWorkflows > 0) {
      status('⏳ Đang chờ thao tác chỉnh sửa hiện tại hoàn tất…');
      if (Date.now() >= deadline) {
        throw new Error('Vẫn còn thao tác chỉnh sửa đang chạy. Đồng bộ đã dừng để bảo vệ dữ liệu; hãy thử lại sau.');
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    // No event can interleave between these checks and installing the lock.
    if (expectedLocalHash && hashOf(snap()) !== expectedLocalHash) {
      throw new Error('Dữ liệu trên máy đã thay đổi trong lúc chờ thao tác hiện tại. Đã hủy nhận bản cloud.');
    }
    if (hasActiveEditor()) {
      throw new Error('Đang mở trình chỉnh sửa hoặc cửa sổ dữ liệu. Hãy đóng cửa sổ rồi đồng bộ lại.');
    }
    return lockRemoteApplyUi();
  }

  async function pull(remote) {
    if ((typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) throw new Error('Không thể áp dụng dữ liệu cloud khi Career World riêng đang hoạt động.');
    const mine = snap(), mineHash = hashOf(mine), m = meta();
    if (mineHash !== hashOf(remote.payload)) {
      await saveOnDevice(mine, 'truoc-khi-tai-ve');
      // máy chưa đổi gì từ lần đồng bộ trước thì bản này đã nằm trong lịch sử cloud
      if (!m || mineHash !== m.hash) await saveOnCloud(mine, 'truoc-khi-tai-ve');

      // Backups are asynchronous. Do not apply a cloud snapshot if the user
      // started editing (or an editor/overlay opened) while they were running.
      // Keep the local state intact and let the next sync resolve the new
      // revision as a conflict instead of silently replacing those edits.
      if (hashOf(snap()) !== mineHash || hasActiveEditor()) {
        again = true;
        status('✏️ Có thay đổi mới trên máy, đang kiểm tra lại…');
        return;
      }

      await applyLocal(JSON.parse(JSON.stringify(remote.payload)), mineHash);
      setMeta(remote.updated_at, hash());
      location.reload();
    } else setMeta(remote.updated_at, hash());
  }
  async function push(remote, reason) {
    if ((typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) throw new Error('Không thể tải Career World lên vùng cloud của AI World thường.');
    const data = snap(), h = hashOf(data);
    if (!valid(data)) throw new Error('Dữ liệu máy này trống, không ghi lên cloud');
    if (hasActiveEditor()) throw new Error('Đang mở trình chỉnh sửa. Hãy lưu hoặc đóng cửa sổ trước khi đồng bộ.');

    if (remote) await saveOnDevice(remote.payload, reason);

    // The local snapshot may have changed while the remote backup was being
    // written. Never send an obsolete snapshot to the CAS RPC in that case.
    if (hashOf(snap()) !== h || hasActiveEditor()) {
      throw new Error('Dữ liệu trên máy vừa thay đổi trong lúc chuẩn bị đồng bộ. Hãy lưu xong rồi đồng bộ lại.');
    }

    // The RPC must perform an atomic compare-and-swap against p_expected.
    // A null revision means another device won; never treat that as success.
    const { data: rev, error } = await db.rpc('footmot_save', {
      p_payload: data,
      p_expected: remote?.updated_at ?? null,
      p_device: DEV,
      p_reason: reason
    });
    if (error) throw error;
    if (!rev) { again = true; return; }

    // Confirm the committed revision and payload. This also makes a lost
    // response recoverable: the next sync can recognize an already-committed
    // identical payload instead of blindly writing it again.
    const confirmed = await fetchCloud();
    if (!confirmed || confirmed.updated_at !== rev || hashOf(confirmed.payload) !== h) {
      again = true;
      return;
    }
    setMeta(rev, h);
  }
  function differ(a, b) {
    // IDs may be numeric (including 0) on one device and strings on another.
    // Preserve duplicate entries with an occurrence suffix instead of
    // silently overwriting them in a Map.
    const by = list => {
      const seen = new Map();
      return new Map(list.map(item => {
        const hasId = item?.id !== null && item?.id !== undefined && item.id !== '';
        const identity = hasId ? 'id:' + String(item.id) : 'name:' + String(item?.name ?? '');
        const occurrence = seen.get(identity) || 0;
        seen.set(identity, occurrence + 1);
        return [identity + '#' + occurrence, item];
      }));
    };
    const comparable = item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) ||
          item.id === null || item.id === undefined || item.id === '') return item;
      return { ...item, id: String(item.id) };
    };
    const part = (x, y) => {
      const A = by(x), B = by(y), out = [];
      new Set([...A.keys(), ...B.keys()]).forEach(k => {
        const left = A.get(k) ?? null, right = B.get(k) ?? null;
        if (canon(comparable(left)) !== canon(comparable(right))) out.push((left ?? right)?.name || 'không rõ');
      });
      return out;
    };
    const p = part(a.players, b.players), c = part(a.clubs, b.clubs);
    const s = Object.keys({ ...a.season, ...b.season }).filter(k => canon(a.season?.[k] ?? null) !== canon(b.season?.[k] ?? null));
    return `Khác nhau: ${p.length} cầu thủ${p.length ? ' (' + p.slice(0, 5).join(', ') + (p.length > 5 ? '…' : '') + ')' : ''}, ${c.length} CLB, ${s.length ? 'dữ liệu mùa giải: ' + s.slice(0, 6).join(', ') : 'mùa giải giống nhau'}.`;
  }

  async function sync(manual) {
    if (typeof window !== 'undefined' && window.FOOTMOTDataReady === false)
      return status('⏳ Đang nạp dữ liệu FOOTMOT…');
    // Career World is a separate local save scope. Never upload it to the
    // ordinary AI World cloud row or apply ordinary cloud data over it.
    if ((typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) return status('Career World riêng · đồng bộ cloud đang tạm khóa');
    // A pending dialog already owns the user's attention. Check this before
    // the busy/retry branch so timer ticks cannot queue a stale second sync.
    if (asking) return;
    if (!user || busy) { again = again || busy; return; }
    if (manual === true) paused = false;
    if (paused) return status('⏸️ Chưa đồng bộ, bấm để chọn');
    if (!navigator.onLine) return status('📴 Ngoại tuyến, sẽ đồng bộ sau');
    busy = true; status('🔄 Đang đồng bộ…');
    const stop = () => { paused = true; status('⏸️ Chưa đồng bộ, bấm để chọn'); };
    try {
      const { data: head, error } = await db.from(TABLE).select('updated_at').eq('owner_id', user.id).maybeSingle();
      if (error) throw error;
      const m = meta(), changed = !m || hash() !== m.hash;
      if (head && m && head.updated_at === m.rev && !changed) return status('✅ Đã đồng bộ');
      const remote = head ? await fetchCloud() : null;
      if (!remote) {
        if (!isPC) return status('⏳ Hãy đăng nhập trên máy tính trước');
        if (!await ask('Cloud chưa có dữ liệu.\nĐưa dữ liệu trên máy tính này lên làm bản chuẩn?', [['Đưa lên cloud', 1]])) return stop();
        await saveOnDevice(snap(), 'truoc-khi-tai-ve'); await push(null, 'tu-dong');
      } else if (hashOf(remote.payload) === hash()) setMeta(remote.updated_at, hash());
      else if (m && remote.updated_at === m.rev) { // chỉ máy này sửa
        if (snap().players.length < remote.payload.players.length * 0.8 && !await ask(`Máy này chỉ còn ${PLAYERS.length} cầu thủ, cloud có ${remote.payload.players.length}.\nVẫn ghi lên cloud?`, [['Vẫn ghi (bản cũ được sao lưu)', 1]])) return stop();
        await push(remote, 'tu-dong');
      } else if (m && !changed) { // chỉ máy khác sửa
        if (document.activeElement?.matches('input,textarea,select') || (typeof overlayStack !== 'undefined' && overlayStack.length)) return status('⬇️ Có dữ liệu mới, đóng cửa sổ rồi bấm đây');
        await pull(remote);
      } else {
        const pick = await ask(`${m ? 'Cả hai bên đều đã sửa.' : 'Lần đầu đồng bộ: máy này và cloud đang khác nhau.'}\n${differ(snap(), remote.payload)}\n\nBản không được chọn sẽ được giữ trong Bản sao lưu.`,
          [['Dùng bản trên cloud', 'cloud'], ['Dùng bản của máy này', 'mine']]);
        if (!pick) return stop();
        if (pick === 'cloud') await pull(remote);
        else await push(remote, 'xung-dot');
      }
      if (!again) status('✅ Đã đồng bộ');
    } catch (e) { console.error('sync:', e); status('⚠️ Lỗi đồng bộ. Hãy kiểm tra trạng thái cloud trước khi thử lại'); pill.title = e.message; }
    finally { busy = false; if (again) { again = false; setTimeout(sync, 500); } }
  }

  const validBackupEntry = x => !!x && typeof x.id === 'string' && x.id.length > 0 &&
    typeof x.created_at === 'string' && Number.isFinite(Date.parse(x.created_at)) &&
    typeof x.device === 'string' && typeof x.reason === 'string' &&
    Number.isInteger(x.players) && x.players >= 0;

  // A damaged IndexedDB row can be null or belong to another account.
  // Guard the row before reading uid so malformed local metadata is ignored safely.
  const validOwnedBackupEntry = x => !!x && x.uid === user.id && validBackupEntry(x);

  async function history() {
    if ((typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) return alert('Bản sao lưu cloud thuộc vũ trụ FOOTMOT thường. Hãy xóa hoặc thoát Career World trước khi khôi phục cloud.');
    let cloud = [], note = '';
    const { data, error } = await db.from('footmot_backups').select('id,created_at,device,reason,players').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(20);
    if (error) note = '\n(Không tải được danh sách trên cloud)';
    else {
      cloud = Array.isArray(data) ? data.filter(validBackupEntry) : [];
      if (!Array.isArray(data) || cloud.length !== data.length) note = '\n(Một số bản sao có thông tin không hợp lệ đã được ẩn)';
    }
    const rows = await tx('readonly', s => s.getAll());
    const local = (Array.isArray(rows) ? rows : []).filter(validOwnedBackupEntry).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 20);
    const label = (x, where) => [`${where} · ${new Date(x.created_at).toLocaleString('vi-VN')} · ${x.players} cầu thủ · ${x.device} · ${WHY[x.reason] || x.reason}`, { x, where }];
    const pick = await ask('Bản sao lưu (mới nhất trước)' + note, [...cloud.map(x => label(x, '☁️')), ...local.map(x => label(x, '💾'))]);
    if (pick) await restore(pick);
  }
  async function restore({ x, where }) {
    if ((typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) return alert('Không thể khôi phục bản cloud vào Career World riêng.');
    if (!await ask('Khôi phục bản này?\\nDữ liệu hiện tại sẽ được sao lưu trước.', [['Khôi phục', 1]])) return;
    if (busy) return alert('Đang đồng bộ, thử lại sau vài giây.');
    busy = true;
    try {
      let data;
      if (where === '☁️') {
        const r = await db.from('footmot_backups')
          .select('id,owner_id,created_at,device,reason,players,payload')
          .eq('id', x.id)
          .eq('owner_id', user.id)
          .single();
        if (r.error) throw r.error;
        const row = r.data;
        if (
          !row ||
          row.id !== x.id ||
          row.owner_id !== user.id ||
          row.created_at !== x.created_at ||
          row.device !== x.device ||
          row.reason !== x.reason ||
          row.players !== x.players
        ) {
          throw new Error('Bản sao cloud đã thay đổi hoặc không còn khớp bản bạn chọn. Hãy tải lại danh sách trước khi khôi phục.');
        }
        data = row.payload;
      } else if (where === '💾') {
        // The IndexedDB row may have changed after the history list was opened.
        // Re-read it and compare both its metadata and payload before applying.
        const row = await tx('readonly', store => store.get(x.id));
        if (
          !validOwnedBackupEntry(row) ||
          row.id !== x.id ||
          row.created_at !== x.created_at ||
          row.device !== x.device ||
          row.reason !== x.reason ||
          row.players !== x.players ||
          hashOf(row.payload) !== hashOf(x.payload)
        ) {
          throw new Error('Bản sao trên thiết bị đã thay đổi hoặc bị lỗi. Hãy tải lại danh sách trước khi khôi phục.');
        }
        data = row.payload;
      } else {
        throw new Error('Không xác định được nơi lưu bản sao.');
      }

      if (!valid(data) || data.players.length !== x.players) {
        throw new Error('Nội dung bản sao không hợp lệ hoặc số cầu thủ không khớp thông tin lưu trữ.');
      }

      const now = snap(), nowHash = hashOf(now);
      await saveOnDevice(now, 'truoc-khoi-phuc');
      await saveOnCloud(now, 'truoc-khoi-phuc');

      // Restoring can also wait on asynchronous backup writes. Abort if the
      // user edited locally during that wait; the pre-restore snapshots remain
      // available and the current in-memory data is left untouched.
      if (hashOf(snap()) !== nowHash || hasActiveEditor()) {
        throw new Error('Bạn vừa chỉnh sửa dữ liệu trong lúc chuẩn bị khôi phục. Bản khôi phục đã dừng để bảo vệ thay đổi mới.');
      }

      // Keep the current sync revision: the next sync can resolve a remote
      // change as a conflict instead of silently overwriting it.
      await applyLocal(JSON.parse(JSON.stringify(data)), nowHash);
      location.reload();
    } catch (e) {
      alert('Không khôi phục được, dữ liệu giữ nguyên: ' + (e?.message || e));
    } finally {
      busy = false;
    }
  }

  let wait = 0;
  const later = () => { clearTimeout(wait); wait = setTimeout(sync, 3000); };
  saveData = async function (options = {}) {
    await queueLocalWrite(() => localSave(options));
    if (user && !(typeof window !== 'undefined' && window.FOOTMOTCareerScopeActive === true)) later();
  };

  // Supabase PKCE stores one pending verifier per auth client. Prevent a
  // second click from starting another flow and overwriting the first verifier.
  let loginBusy = false;
  async function login() {
    if (loginBusy) return;
    loginBusy = true;
    try {
      if (!isPC) return await db.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: location.origin + location.pathname } });
      const { data, error } = await db.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: 'http://127.0.0.1:54321/callback', skipBrowserRedirect: true } });
      if (error) throw error;
      status('🌐 Đăng nhập trên trình duyệt vừa mở…');
      const code = await window.footmotAuth.login(data.url);
      const r = await db.auth.exchangeCodeForSession(code);
      if (r.error) throw r.error;
    } catch (e) { alert('Đăng nhập lỗi: ' + e.message); status('🔑 Đăng nhập GitHub'); }
    finally { loginBusy = false; }
  }
  pill.onclick = async () => {
    if (!user) return login();
    if (asking) return;
    const pick = await ask(`Đang đăng nhập: ${user.user_metadata?.user_name || user.email}`, [['Đồng bộ ngay', 'sync'], ['Bản sao lưu / khôi phục', 'history'], ['Đăng xuất (dữ liệu máy này giữ nguyên)', 'out']]);
    if (pick === 'sync') sync(true);
    else if (pick === 'history') history().catch(e => alert(e.message));
    else if (pick === 'out') await db.auth.signOut();
  };
  db.auth.onAuthStateChange((_e, session) => setTimeout(() => { // không gọi database ngay trong callback
    const next = session?.user || null;
    if (next?.id === user?.id) return;
    user = next;
    if (channel) { db.removeChannel(channel); channel = null; }
    if (!user) return status('🔑 Đăng nhập GitHub');
    channel = db.channel('footmot').on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'owner_id=eq.' + user.id }, () => asking || sync()).subscribe();
    sync();
  }, 0));
  status('🔑 Đăng nhập GitHub');
  addEventListener('online', () => sync());
  addEventListener('offline', () => user && status('📴 Ngoại tuyến'));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !asking && sync());
  setInterval(() => sync(), 30000); // phòng khi realtime bị lỡ
})();
