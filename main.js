const { app, BrowserWindow, screen, ipcMain, shell } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.FOOTMOT_DATA_DIR ? path.resolve(process.env.FOOTMOT_DATA_DIR) : path.join(app.isPackaged ? app.getPath('userData') : __dirname, 'data');
const BUNDLE_FILE  = path.join(DATA_DIR, 'bundle.json');
const PLAYERS_FILE = path.join(DATA_DIR, 'players.json');
const CLUBS_FILE   = path.join(DATA_DIR, 'clubs.json');
const SEASON_FILE  = path.join(DATA_DIR, 'season.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function validDataBundle(data) {
  return Boolean(data && Array.isArray(data.players) && Array.isArray(data.clubs));
}

function writeAtomicJson(file, value) {
  const temp = path.join(DATA_DIR, '.' + path.basename(file) + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2) + '.tmp');
  let fd = null;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temp, file);
  } catch (error) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch (_) {}
    throw error;
  }
}

function writeDataBundle(data) {
  if (!validDataBundle(data)) throw new Error('Dữ liệu lưu không hợp lệ');
  ensureDataDir();
  // The complete bundle is the single source of truth for future loads.
  writeAtomicJson(BUNDLE_FILE, data);
  // Keep legacy files current for older builds and manual inspection.
  // Mirror failures do not invalidate the already committed bundle.
  try {
    writeAtomicJson(PLAYERS_FILE, data.players);
    writeAtomicJson(CLUBS_FILE, data.clubs);
    if (data.season) writeAtomicJson(SEASON_FILE, data.season);
  } catch (error) {
    console.warn('Legacy data mirror update failed; bundle remains committed:', error);
  }
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  const win = new BrowserWindow({
    width: Math.min(1366, width),
    height: Math.min(768, height),
    minWidth: 900,
    minHeight: 600,
    center: true,
    show: false,
    backgroundColor: '#070b10',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // gắn đồng bộ vào trang, không phải sửa index.html
  win.webContents.on('did-finish-load', () => {
    const smokeMode = process.env.FOOTMOT_ELECTRON_SMOKE === '1';
    const syncSource = fs.readFileSync(path.join(__dirname, 'footmot-sync.js'), 'utf-8');
    const smokeSource = smokeMode ? `
      (async () => {
        if (!window.footmot || !window.footmotAuth || typeof window.footmotAuth.login !== 'function') {
          throw new Error('Preload bridges were not exposed to the renderer');
        }
        const first = {
          players: [{ id: 'electron-runtime-smoke', name: 'Electron Runtime Smoke' }],
          clubs: [{ name: 'Runtime Test FC' }],
          season: { round: 7 }
        };
        const saved = await window.footmot.saveData(first);
        if (!saved || saved.ok !== true) throw new Error('Electron save-data IPC failed');
        const loaded = await window.footmot.loadData();
        if (JSON.stringify(loaded) !== JSON.stringify(first)) throw new Error('Electron load-data roundtrip mismatch');
        const reset = {
          players: [{ id: 'electron-runtime-reset', name: 'Electron Runtime Reset' }],
          clubs: [{ name: 'Reset Test FC' }],
          season: { round: 8 }
        };
        const resetResult = await window.footmot.resetData(reset);
        if (!resetResult || resetResult.ok !== true) throw new Error('Electron reset-data IPC failed');
        const afterReset = await window.footmot.loadData();
        if (JSON.stringify(afterReset) !== JSON.stringify(reset)) throw new Error('Electron reset-data roundtrip mismatch');
        return true;
      })()
    ` : '0';
    win.webContents.executeJavaScript(syncSource + '\n' + smokeSource)
      .then(result => {
        if (!smokeMode) return;
        if (result !== true) throw new Error('Electron runtime smoke did not complete');
        console.log('FOOTMOT_ELECTRON_RUNTIME_SMOKE_OK');
        win.close();
      })
      .catch(err => {
        console.error('Electron renderer startup/smoke failed:', err);
        if (smokeMode) app.exit(1);
      });
  });

  win.loadFile(path.join(__dirname, 'index.html'));

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
}

ipcMain.handle('load-data', () => {
  try {
    ensureDataDir();
    if (fs.existsSync(BUNDLE_FILE)) {
      const bundle = JSON.parse(fs.readFileSync(BUNDLE_FILE, 'utf-8'));
      if (!validDataBundle(bundle)) throw new Error('Bundle dữ liệu không hợp lệ; từ chối nạp dữ liệu dở dang');
      return bundle;
    }
    // One-time backward-compatible migration from the three-file layout.
    if (!fs.existsSync(PLAYERS_FILE) || !fs.existsSync(CLUBS_FILE)) return null;
    const players = JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf-8'));
    const clubs = JSON.parse(fs.readFileSync(CLUBS_FILE, 'utf-8'));
    const season = fs.existsSync(SEASON_FILE) ? JSON.parse(fs.readFileSync(SEASON_FILE, 'utf-8')) : null;
    const legacy = { players, clubs, season };
    if (!validDataBundle(legacy)) throw new Error('Dữ liệu cũ không hợp lệ');
    writeAtomicJson(BUNDLE_FILE, legacy);
    return legacy;
  } catch (e) {
    console.error('load-data error:', e);
    // Do not disguise a corrupt/unreadable desktop source as an empty install.
    throw e;
  }
});

ipcMain.handle('save-data', (e, data) => {
  try {
    writeDataBundle(data);
    return { ok: true };
  } catch (err) {
    console.error('save-data error:', err);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('reset-data', (e, data) => {
  try {
    writeDataBundle(data);
    return { ok: true };
  } catch (err) {
    console.error('reset-data error:', err);
    return { ok: false, error: err.message };
  }
});

// Đăng nhập GitHub bằng trình duyệt, nhận mã trả về qua cổng nội bộ 54321
let authServer = null;
let cancelPendingAuth = null;
ipcMain.handle('github-login', async (e, url) => {
  let authUrl;
  try { authUrl = new URL(String(url)); } catch { throw new Error('URL không hợp lệ'); }
  if (
    authUrl.protocol !== 'https:' ||
    authUrl.hostname !== 'scqyszutvugmdxaphrlc.supabase.co' ||
    authUrl.port ||
    authUrl.username ||
    authUrl.password ||
    authUrl.pathname !== '/auth/v1/authorize' ||
    authUrl.searchParams.get('provider') !== 'github' ||
    authUrl.searchParams.get('redirect_to') !== 'http://127.0.0.1:54321/callback'
  ) throw new Error('URL không hợp lệ');

  // Do not bind the replacement listener until the previous listener is fully closed.
  if (cancelPendingAuth) {
    await cancelPendingAuth(new Error('Phiên đăng nhập trước đã được thay thế'));
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1:54321');
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); return res.end(); }
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
      const code = u.searchParams.get('code');
      const error = u.searchParams.get('error_description') || 'Không nhận được mã';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Xong. Bạn quay lại app FOOTMOT nhé.</h2>');
      finish(code ? null : new Error(error), code || null);
    });

    let settled = false;
    let closePromise = null;
    const cleanup = () => {
      if (closePromise) return closePromise;
      clearTimeout(timeout);
      if (authServer === server) authServer = null;
      if (cancelPendingAuth === cancel) cancelPendingAuth = null;

      closePromise = new Promise(resolveClose => {
        let closeRequested = false;
        let closed = false;
        const finishClose = () => {
          if (closed) return;
          closed = true;
          server.removeListener('listening', closeWhenListening);
          server.removeListener('close', finishClose);
          server.removeListener('error', finishClose);
          resolveClose();
        };
        const closeWhenListening = () => {
          if (closeRequested || closed) return;
          closeRequested = true;
          try {
            server.close(finishClose);
          } catch (error) {
            // A server that failed before binding has nothing left to close.
            finishClose();
          }
        };

        // Observe terminal events before requesting close to avoid missing a
        // fast close/error while the listener is transitioning to "listening".
        server.once('close', finishClose);
        server.once('error', finishClose);
        if (server.listening) closeWhenListening();
        else server.once('listening', closeWhenListening);
      });
      return closePromise;
    };
    const finish = (error, code) => {
      if (settled) return closePromise || Promise.resolve();
      settled = true;
      const closing = cleanup();
      if (error) reject(error);
      else resolve(code);
      return closing;
    };
    const cancel = error => finish(error);
    const timeout = setTimeout(() => finish(new Error('Quá thời gian đăng nhập')), 180000);
    server.on('error', err => finish(err));
    authServer = server;
    cancelPendingAuth = cancel;
    server.listen(54321, '127.0.0.1', () => {
      Promise.resolve(shell.openExternal(url)).catch(err => finish(err));
    });
  });
});

// Sao lưu thư mục data một lần trước khi đồng bộ
function backupOnce() {
  // Keep the one-time backup beside the writable data directory. In packaged
  // Electron builds, __dirname points inside app.asar and is read-only.
  const dest = path.join(path.dirname(DATA_DIR), 'data-backup-truoc-dong-bo');
  try {
    if (fs.existsSync(DATA_DIR) && !fs.existsSync(dest)) {
      fs.cpSync(DATA_DIR, dest, { recursive: true, errorOnExist: true });
    }
  } catch (error) {
    // A backup failure must never prevent the desktop app from opening.
    console.warn('FOOTMOT one-time data backup failed:', error);
  }
}

app.whenReady().then(() => { backupOnce(); createWindow(); });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});