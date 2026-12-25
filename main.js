const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const addGlass = require('./src/glass');
const { read, merge } = require('./src/store');

app.setName('Shushan');
process.on('unhandledRejection', err => console.error('unhandled:', err?.stack || err));
// Electron's development-only page audit trips over the data: images in src/lens.js.
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
nativeTheme.themeSource = 'dark';

// Dev aids. SHUSHAN_DATA=/dir uses throwaway progress. SHUSHAN_SHOT=/path.png
// captures the window as it looks on screen, then quits; SHUSHAN_SHOT_JS runs a
// snippet in the page first (awaited if it returns a promise).
const SHOT = process.env.SHUSHAN_SHOT;
if (process.env.SHUSHAN_DATA) app.setPath('userData', path.resolve(process.env.SHUSHAN_DATA));

const BLUR = 6;          // softens the desktop behind the glass; 0 is clear, 20+ is frosted
const RADIUS = 26;       // window corners; keep in step with --radius in style.css

let win = null;

// ---------- progress ----------

const data = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', name), 'utf8'));
const chars = data('characters.json');
const { total } = data('corpus.json');
const known = new Set(chars.map(c => c.char));
const FILE = name => path.join(app.getPath('userData'), name);

let progress = {};       // { 的: { status: 'known' | 'learning', ts } }; anything absent is not learnt yet
let prefs = { script: 'simplified' };

// Written beside the real file and then renamed, so a crash can't cut it short.
function save(name, value) {
  const file = FILE(name), tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function loadProgress() {
  progress = read(FILE('progress.json'), known);
  try { if (JSON.parse(fs.readFileSync(FILE('prefs.json'), 'utf8')).script === 'traditional') prefs.script = 'traditional'; } catch { /* first run */ }
}

ipcMain.handle('load', () => ({ chars, total, progress, prefs }));
ipcMain.handle('mark', (_e, changes) => {
  const next = merge(progress, changes, known);
  save('progress.json', next);                           // only kept once it is safely on disk
  return progress = next;
});
ipcMain.handle('script', (_e, script) => {
  prefs = { script: script === 'traditional' ? 'traditional' : 'simplified' };
  save('prefs.json', prefs);
});

let strokes = null;      // 12 MB, so only read once a character is opened
ipcMain.handle('strokes', (_e, ch) => {
  strokes ??= data('strokes.json');
  return Object.hasOwn(strokes, ch) ? strokes[ch] : null;
});

// ---------- window ----------

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 560, minHeight: 440,
    title: 'Shushan',
    show: false,
    titleBarStyle: 'hidden',          // only the native window buttons
    trafficLightPosition: { x: 20, y: 20 },
    transparent: true,                // real Liquid Glass goes behind the page, see src/glass.js
    hasShadow: false,                 // the system draws its own, tighter corners with the shadow
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
      backgroundThrottling: !SHOT,
    },
  });

  win.once('ready-to-show', () => {
    if (SHOT) { win.setAlwaysOnTop(true, 'screen-saver'); win.showInactive(); } else win.show();
    addGlass(win, { radius: RADIUS, blur: BLUR });
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('console-message', e => {
    if (e.level === 'warning' || e.level === 'error') console.error(`shushan[page] ${e.sourceId}:${e.lineNumber} ${e.message}`);
  });
  win.loadFile('index.html');
  if (SHOT) win.webContents.once('did-finish-load', shoot);
}

async function shoot() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(Number(process.env.SHUSHAN_SHOT_WAIT) || 3000);
  if (process.env.SHUSHAN_SHOT_JS) {
    try {
      const r = await win.webContents.executeJavaScript(process.env.SHUSHAN_SHOT_JS);
      if (r !== undefined) console.log('shot js:', r);
    } catch (err) { console.error('shot js:', err.message); }
    await wait(1200);
  }
  const b = win.getBounds(), m = 24;
  execFile('/usr/sbin/screencapture', ['-x', `-R${b.x - m},${b.y - m},${b.width + 2 * m},${b.height + 2 * m}`, path.resolve(SHOT)], err => {
    if (err) console.error('shot:', err.message);
    app.quit();
  });
}

if (!SHOT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => { loadProgress(); createWindow(); });
  app.on('activate', () => { if (app.isReady() && !win) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
