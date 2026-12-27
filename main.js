const { app, BrowserWindow, screen, ipcMain, shell } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
const PLAYERS_FILE = path.join(DATA_DIR, 'players.json');
const CLUBS_FILE   = path.join(DATA_DIR, 'clubs.json');
const SEASON_FILE  = path.join(DATA_DIR, 'season.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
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
    win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, 'footmot-sync.js'), 'utf-8') + '\n;0')
      .catch(err => console.error('sync inject:', err));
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
    if (!fs.existsSync(PLAYERS_FILE) || !fs.existsSync(CLUBS_FILE)) return null;
    const players = JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf-8'));
    const clubs   = JSON.parse(fs.readFileSync(CLUBS_FILE,   'utf-8'));
    let season = null;
    if (fs.existsSync(SEASON_FILE)) {
      season = JSON.parse(fs.readFileSync(SEASON_FILE, 'utf-8'));
    }
    return { players, clubs, season };
  } catch (e) {
    console.error('load-data error:', e);
    return null;
  }
});

ipcMain.handle('save-data', (e, data) => {
  try {
    ensureDataDir();
    fs.writeFileSync(PLAYERS_FILE, JSON.stringify(data.players, null, 2), 'utf-8');
    fs.writeFileSync(CLUBS_FILE,   JSON.stringify(data.clubs,   null, 2), 'utf-8');
    if (data.season) {
      fs.writeFileSync(SEASON_FILE, JSON.stringify(data.season, null, 2), 'utf-8');
    }
    return { ok: true };
  } catch (err) {
    console.error('save-data error:', err);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('reset-data', (e, data) => {
  try {
    ensureDataDir();
    fs.writeFileSync(PLAYERS_FILE, JSON.stringify(data.players, null, 2), 'utf-8');
    fs.writeFileSync(CLUBS_FILE,   JSON.stringify(data.clubs,   null, 2), 'utf-8');
    if (data.season) {
      fs.writeFileSync(SEASON_FILE, JSON.stringify(data.season, null, 2), 'utf-8');
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Đăng nhập GitHub bằng trình duyệt, nhận mã trả về qua cổng nội bộ 54321
let authServer = null;
ipcMain.handle('github-login', (e, url) => new Promise((resolve, reject) => {
  if (!String(url).startsWith('https://scqyszutvugmdxaphrlc.supabase.co/')) return reject(new Error('URL không hợp lệ'));
  if (authServer) authServer.close();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1:54321');
    if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>Xong. Bạn quay lại app FOOTMOT nhé.</h2>');
    clearTimeout(timeout); server.close(); authServer = null;
    const code = u.searchParams.get('code');
    code ? resolve(code) : reject(new Error(u.searchParams.get('error_description') || 'Không nhận được mã'));
  });
  const timeout = setTimeout(() => { server.close(); authServer = null; reject(new Error('Quá thời gian đăng nhập')); }, 180000);
  server.on('error', reject);
  server.listen(54321, '127.0.0.1', () => shell.openExternal(url));
  authServer = server;
}));

// Sao lưu thư mục data một lần trước khi đồng bộ
function backupOnce() {
  const dest = path.join(__dirname, 'data-backup-truoc-dong-bo');
  if (fs.existsSync(DATA_DIR) && !fs.existsSync(dest)) fs.cpSync(DATA_DIR, dest, { recursive: true });
}

app.whenReady().then(() => { backupOnce(); createWindow(); });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});