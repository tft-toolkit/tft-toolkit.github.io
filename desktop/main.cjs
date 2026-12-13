const { app, BrowserWindow, Menu, protocol, net, shell, screen, ipcMain, globalShortcut, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DATA = path.join(ROOT, 'public', 'data');
const DEV = process.argv.includes('--dev');
const DEV_URL = 'http://localhost:5173/';
const PKG = require('../package.json');
const DATA_URL = process.env.TFT_DATA_URL ?? PKG.tftToolkit?.dataUrl ?? '';
const SYNC_FILES = ['set.json', 'community-comps.json', 'unit-stats.json', 'comp-history.json', 'augment-stats.json', 'tw-stats.json', 'tw-ladder.json', 'tw-players.json'];
const userData = () => path.join(app.getPath('userData'), 'data');

const settingsFile = () => path.join(app.getPath('userData'), 'overlay-settings.json');
function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
}
let settings = {};
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
      fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
    } catch {
    }
  }, 300);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function serveApp() {
  protocol.handle('app', (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const isData = rel.startsWith('data/');
    if (isData && app.isPackaged) {
      const own = path.normalize(path.join(userData(), rel.slice(5)));
      if (own.startsWith(userData()) && fs.existsSync(own)) return net.fetch(pathToFileURL(own).toString());
    }
    const base = isData ? DATA : DIST;
    const file = path.normalize(path.join(base, isData ? rel.slice(5) : rel));
    if (!file.startsWith(base)) return new Response('Forbidden', { status: 403 });
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

let win = null;

function onScreen(b) {
  return screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y >= a.y - 10 && b.y < a.y + a.height - 50);
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(1360, workArea.width - 80);
  const height = Math.min(900, workArea.height - 60);
  const def = { width, height, x: workArea.x + Math.round((workArea.width - width) / 2), y: workArea.y + Math.round((workArea.height - height) / 2) };
  const bounds = settings.bounds && onScreen(settings.bounds) ? settings.bounds : def;

  win = new BrowserWindow({
    ...bounds,
    minWidth: 420,
    minHeight: 480,
    title: '聯盟戰棋小工具',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0f1117',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  if (settings.maximized) win.maximize();

  win.loadURL(DEV ? DEV_URL : 'app://tft/index.html');
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(DEV ? DEV_URL : 'app://tft/')) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  const remember = () => {
    if (win.isMinimized()) return;
    settings.maximized = win.isMaximized();
    if (!settings.maximized) settings.bounds = win.getBounds();
    saveSettings();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('maximize', remember);
  win.on('unmaximize', remember);
  win.on('closed', () => {
    win = null;
    if (ov && !ov.isDestroyed()) ov.destroy();
  });

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      e.preventDefault();
      if (installUpdate()) return;
      checkUpdates();
      Promise.race([syncData(), new Promise((r) => setTimeout(r, 5000))]).finally(() => {
        if (win && !win.isDestroyed()) win.webContents.reload();
      });
    } else if (input.key === 'F12') {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });
}

const OV_KEYS = { toggle: 'Ctrl+Alt+Q', through: 'Ctrl+Alt+W' };
let ov = null;
const ovKeysOk = { toggle: false, through: false };
const ovCfg = () => {
  const c = (settings.overlay ??= { opacity: 0.92, clickThrough: false });
  c.layout ??= 'h';
  delete c.boundsH;
  if (c.bounds) {
    c.boundsV ??= c.bounds;
    delete c.bounds;
  }
  return c;
};
const BAR_H = 60;
const OV_MIN = { h: [420, BAR_H], v: [260, 220] };
function ovDefaultBounds(layout) {
  const { workArea: a } = screen.getPrimaryDisplay();
  if (layout === 'v') return { width: 340, height: 560, x: a.x + a.width - 360, y: a.y + 80 };
  const width = Math.max(520, Math.min(760, Math.round(a.width / 3)));
  return { width, height: BAR_H, x: a.x + 72, y: a.y + 4 };
}
const ovBoundsKey = (c) => (c.layout === 'v' ? 'boundsV' : 'boundsBar');
function ovTargetBounds(c) {
  const saved = c[ovBoundsKey(c)];
  const b = saved && onScreen({ ...saved, height: Math.max(saved.height ?? BAR_H, 100) }) ? saved : ovDefaultBounds(c.layout);
  if (c.layout === 'v') return b;
  return { x: b.x, y: b.y, width: b.width, height: c.expanded ? (c.expandedH ?? 490) : BAR_H };
}
function ovApplySize() {
  if (!ov || ov.isDestroyed()) return;
  const c = ovCfg();
  const b = ovTargetBounds(c);
  if (c.layout === 'h' && !c.expanded) {
    ov.setMinimumSize(OV_MIN.h[0], BAR_H);
    ov.setMaximumSize(10000, BAR_H);
  } else {
    ov.setMaximumSize(10000, 10000);
    ov.setMinimumSize(...(c.layout === 'v' ? OV_MIN.v : [OV_MIN.h[0], 200]));
  }
  ov.setBounds(b);
}

function ovState() {
  const c = ovCfg();
  return { visible: !!ov && ov.isVisible(), clickThrough: !!c.clickThrough, opacity: c.opacity ?? 0.92, layout: c.layout, expanded: c.layout === 'v' || !!c.expanded, keys: OV_KEYS, keysOk: ovKeysOk };
}
function ovBroadcast() {
  const st = ovState();
  for (const w of [win, ov]) if (w && !w.isDestroyed()) w.webContents.send('overlay-state', st);
}

function createOverlay() {
  const c = ovCfg();
  ov = new BrowserWindow({
    ...ovTargetBounds(c),
    title: '聯盟戰棋小工具：遊戲內',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    skipTaskbar: true,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  ov.setAlwaysOnTop(true, 'screen-saver');
  ov.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  ov.setOpacity(c.opacity ?? 0.92);
  ov.setIgnoreMouseEvents(!!c.clickThrough, { forward: true });
  ovApplySize();
  ov.loadURL(DEV ? `${DEV_URL}#/overlay` : 'app://tft/index.html#/overlay');
  ov.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  ov.webContents.on('will-navigate', (e) => e.preventDefault());
  const remember = () => {
    if (!ov || ov.isDestroyed()) return;
    const c = ovCfg();
    const b = ov.getBounds();
    c[ovBoundsKey(c)] = b;
    if (c.layout === 'h' && c.expanded && b.height > BAR_H + 40) c.expandedH = b.height;
    saveSettings();
  };
  ov.on('moved', remember);
  ov.on('resized', remember);
  ov.on('show', ovBroadcast);
  ov.on('hide', ovBroadcast);
  ov.on('closed', () => {
    ov = null;
    ovBroadcast();
  });
  return ov;
}

function ovShow(show) {
  if (!ov) createOverlay();
  const want = show ?? !ov.isVisible();
  if (want) {
    const go = () => {
      ov.showInactive();
      ov.setAlwaysOnTop(true, 'screen-saver');
    };
    if (ov.webContents.isLoading()) ov.webContents.once('did-finish-load', go);
    else go();
  } else ov.hide();
  return true;
}
function ovClickThrough(on) {
  const c = ovCfg();
  c.clickThrough = on ?? !c.clickThrough;
  if (ov) ov.setIgnoreMouseEvents(c.clickThrough, { forward: true });
  saveSettings();
  ovBroadcast();
}
function ovOpacity(v) {
  const c = ovCfg();
  c.opacity = Math.min(1, Math.max(0.3, Number(v) || 0.92));
  if (ov) ov.setOpacity(c.opacity);
  saveSettings();
  ovBroadcast();
}
function ovLayout(layout) {
  const c = ovCfg();
  if (layout !== 'h' && layout !== 'v') return;
  c.layout = layout;
  ovApplySize();
  saveSettings();
  ovBroadcast();
}
function ovExpand(on) {
  const c = ovCfg();
  c.expanded = on ?? !c.expanded;
  ovApplySize();
  saveSettings();
  ovBroadcast();
}
function registerOverlayKeys() {
  ovKeysOk.toggle = globalShortcut.register(OV_KEYS.toggle, () => ovShow());
  ovKeysOk.through = globalShortcut.register(OV_KEYS.through, () => {
    if (!ov || !ov.isVisible()) ovShow(true);
    ovClickThrough();
  });
}
ipcMain.handle('overlay-state', () => ovState());
ipcMain.handle('overlay-show', (_e, show) => {
  ovShow(show === undefined ? undefined : !!show);
  return ovState();
});
ipcMain.handle('overlay-click-through', (_e, on) => {
  ovClickThrough(on === undefined ? undefined : !!on);
  return ovState();
});
ipcMain.handle('overlay-layout', (_e, layout) => {
  ovLayout(String(layout));
  return ovState();
});
ipcMain.handle('overlay-expand', (_e, on) => {
  ovExpand(on === undefined ? undefined : !!on);
  return ovState();
});
ipcMain.handle('overlay-opacity', (_e, v) => {
  ovOpacity(v);
  return ovState();
});
ipcMain.handle('main-focus', (_e, hash) => {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  if (typeof hash === 'string' && hash.startsWith('#/')) win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
  win.show();
  win.focus();
  return true;
});

const stamp = (j) => Date.parse(j?.fetchedAt ?? j?.generatedAt ?? j?.updatedAt ?? '') || 0;
async function syncData() {
  if (!DATA_URL) return 0;
  const dir = app.isPackaged ? userData() : DATA;
  let changed = 0;
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all(SYNC_FILES.map(async (f) => {
    try {
      const r = await net.fetch(`${DATA_URL}${f}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const text = await r.text();
      const remote = JSON.parse(text);
      const own = path.join(dir, f);
      const cur = [own, path.join(DATA, f)].find((x) => fs.existsSync(x));
      const local = cur ? JSON.parse(fs.readFileSync(cur, 'utf8')) : null;
      if (!local || stamp(remote) > stamp(local) || (f === 'comp-history.json' && remote.days?.length > (local.days?.length ?? 0))) {
        fs.writeFileSync(own, text);
        changed++;
      }
    } catch {
    }
  }));
  return changed;
}

let updateState = { status: 'idle', version: '', percent: 0, error: '' };
let updater = null;
function setUpdate(patch) {
  updateState = { ...updateState, ...patch };
  const st = { ...updateState, current: app.getVersion() };
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update-state', st);
}
function updateLogger() {
  const file = path.join(app.getPath('userData'), 'update.log');
  try {
    if (fs.statSync(file).size > 200_000) fs.rmSync(file);
  } catch {}
  const line = (lvl) => (m) => fs.appendFile(file, `${new Date().toISOString()} ${lvl} ${m}
`, () => {});
  return { info: line('INFO'), warn: line('WARN'), error: line('ERROR'), debug: () => {} };
}
function checkUpdates() {
  if (['checking', 'downloading', 'ready'].includes(updateState.status)) return;
  if (!app.isPackaged) {
    setUpdate({ status: 'error', error: '開發模式不檢查更新' });
    return;
  }
  try {
    if (!updater) {
      updater = require('electron-updater').autoUpdater;
      updater.logger = updateLogger();
      updater.autoInstallOnAppQuit = true;
      updater.on('checking-for-update', () => setUpdate({ status: 'checking', error: '' }));
      updater.on('update-not-available', () => setUpdate({ status: 'latest' }));
      updater.on('update-available', (i) => setUpdate({ status: 'downloading', version: i.version, percent: 0 }));
      updater.on('download-progress', (p) => {
        const percent = Math.floor(p.percent ?? 0);
        if (percent !== updateState.percent) setUpdate({ status: 'downloading', percent });
      });
      updater.on('update-downloaded', (i) => setUpdate({ status: 'ready', version: i.version, percent: 100 }));
      updater.on('error', (e) => setUpdate({ status: 'error', error: String(e?.message ?? e).slice(0, 200) }));
    }
    updater.checkForUpdates().catch(() => {});
  } catch (e) {
    setUpdate({ status: 'error', error: String(e?.message ?? e).slice(0, 200) });
  }
}
ipcMain.handle('update-state', () => ({ ...updateState, current: app.getVersion() }));
ipcMain.handle('update-check', () => {
  checkUpdates();
  return { ...updateState, current: app.getVersion() };
});
function installUpdate() {
  if (updateState.status !== 'ready' || !updater) return false;
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
}
ipcMain.handle('update-install', () => installUpdate());
ipcMain.handle('clipboard-write', async (_e, text) => {
  await clipboard.writeText(String(text ?? '').slice(0, 4000));
  return true;
});
ipcMain.handle('app-info', () => ({ version: app.getVersion(), packaged: app.isPackaged, dataUrl: DATA_URL }));

function selfTest() {
  const fail = (msg) => {
    console.log(`自我檢查失敗：${msg}`);
    app.exit(1);
  };
  const timer = setTimeout(() => fail('40 秒內沒有載入完成'), 40_000);
  win.webContents.once('did-finish-load', async () => {
    try {
      const r = await win.webContents.executeJavaScript(`new Promise((done) => {
        const t0 = Date.now();
        const check = () => {
          const rows = document.querySelectorAll('.comp-row').length;
          if (rows || Date.now() - t0 > 15000) {
            const tabs = [...document.querySelectorAll('.seg button')].map((b) => b.innerText + (b.disabled ? '(停用)' : ''));
            done({ rows, tabs, title: document.title, err: document.querySelector('.center-msg')?.innerText ?? null });
          } else setTimeout(check, 200);
        };
        check();
      })`);
      console.log(`頁面：${r.title}｜陣容列 ${r.rows}｜來源 ${r.tabs.join('、')}`);
      console.log(`置頂 ${win.isAlwaysOnTop()}`);
      if (r.err) return fail(r.err);
      const visit = (hash, sel, read) =>
        win.webContents.executeJavaScript(`new Promise((done) => {
          location.hash = ${JSON.stringify(hash)};
          const t0 = Date.now();
          const check = () => {
            const el = document.querySelector(${JSON.stringify(sel)});
            if (el || Date.now() - t0 > 10000) done(el ? (${read})(el) : null);
            else setTimeout(check, 200);
          };
          check();
        })`);
      const champ = await visit('#/champion/DA_Jinx19', '.stat-table', '() => document.querySelectorAll(".stat-table tbody tr").length');
      console.log(`英雄頁：統計表 ${champ ?? '沒有載入'} 列`);
      const smeech = await visit('#/smeech', '.route-tab', '() => [...document.querySelectorAll(".route-tab")].map((b) => b.innerText.replace(/\\s+/g, " ")).join("｜")');
      console.log(`斯米奇：${smeech ?? '沒有載入'}`);
      const assist = await visit('#/assist', '.assist-layout', '() => "OK"');
      const desk = await win.webContents.executeJavaScript('window.tftDesktop ? "有桌面功能" : "沒有桌面功能"');
      console.log(`對局助手：${assist ?? '沒有載入'}｜${desk}`);
      await win.webContents.executeJavaScript('window.tftDesktop.overlay.show(true)');
      await new Promise((res) => (ov.webContents.isLoading() ? ov.webContents.once('did-finish-load', res) : res()));
      const ovPage = await ov.webContents.executeJavaScript(`new Promise((done) => {
        const t0 = Date.now();
        const check = () => {
          const el = document.querySelector('.ov-root');
          if ((el && document.querySelector('.ovb-comp')) || Date.now() - t0 > 10000)
            done(el ? (el.classList.contains('h') ? '橫向' : '直向') + (el.classList.contains('closed') ? '收合' : '展開') + '「' + (document.querySelector('.ovb-comp')?.innerText ?? '') + '」' : null);
          else setTimeout(check, 200);
        };
        check();
      })`);
      const hSize = ov.getBounds();
      await win.webContents.executeJavaScript('window.tftDesktop.overlay.expand(true)');
      const eSize = ov.getBounds();
      const picker = await ov.webContents.executeJavaScript(`new Promise((done) => {
        document.querySelector('.ovb-comp button')?.click();
        const t0 = Date.now();
        const check = () => {
          const n = document.querySelectorAll('.ov-pick-row').length;
          if (n || Date.now() - t0 > 8000) done(n + ' 個陣容');
          else setTimeout(check, 200);
        };
        check();
      })`);
      console.log(`展開選陣容：${picker}`);
      await win.webContents.executeJavaScript('window.tftDesktop.overlay.expand(false)');
      console.log(`橫條：收合 ${hSize.width}×${hSize.height}、展開 ${eSize.width}×${eSize.height}`);
      await win.webContents.executeJavaScript("window.tftDesktop.overlay.layout('v')");
      const vSize = ov.getBounds();
      await win.webContents.executeJavaScript("window.tftDesktop.overlay.layout('h')");
      console.log(`版面：橫向 ${hSize.width}×${hSize.height}、直向 ${vSize.width}×${vSize.height}`);
      const thr = await win.webContents.executeJavaScript('window.tftDesktop.overlay.clickThrough(true).then((s) => s.clickThrough)');
      await win.webContents.executeJavaScript('window.tftDesktop.overlay.clickThrough(false)');
      console.log(`遊戲內模式：${ovPage ?? '沒有載入'}｜置頂 ${ov.isAlwaysOnTop()}｜顯示 ${ov.isVisible()}｜穿透切換 ${thr}｜快捷鍵 ${JSON.stringify(ovKeysOk)}`);
      const clipBefore = String((await clipboard.readText()) ?? '');
      await ov.webContents.executeJavaScript('window.tftDesktop.copy("tft-toolkit-self-test")');
      const copied = (await clipboard.readText()) === 'tft-toolkit-self-test';
      await clipboard.writeText(clipBefore);
      console.log(`複製陣容碼：${copied ? '可以' : '失敗'}`);
      setUpdate({ status: 'ready', version: '9.9.9' });
      await new Promise((r) => setTimeout(r, 400));
      const upd = await win.webContents.executeJavaScript("document.querySelector('.upd-btn.ready')?.textContent ?? ''");
      setUpdate({ status: 'idle', version: '', percent: 0 });
      await new Promise((r) => setTimeout(r, 400));
      const chk = await win.webContents.executeJavaScript("document.querySelector('.upd-btn.check')?.textContent ?? ''");
      console.log(`更新按鈕：${upd || '沒有出現'}｜平常：${chk || '沒有出現'}`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F5' });
      await new Promise((r) => setTimeout(r, 600));
      const f5 = updateState.status === 'error' && /開發模式/.test(updateState.error);
      console.log(`F5 觸發檢查更新：${f5 ? '可以' : '沒有'}`);
      clearTimeout(timer);
      app.exit(copied && /9\.9\.9/.test(upd) && /檢查更新/.test(chk) && f5 && r.rows && champ && smeech && assist && desk === '有桌面功能' && ovPage && ov.isAlwaysOnTop() && thr && hSize.height === BAR_H && eSize.height > 200 && /^[1-9]/.test(picker) && vSize.height > vSize.width ? 0 : 1);
    } catch (e) {
      fail(e.message);
    }
  });
}

if (process.argv.includes('--self-test')) app.setPath('userData', path.join(app.getPath('temp'), 'tft-toolkit-self-test'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(async () => {
    if (!DEV && !fs.existsSync(path.join(DIST, 'index.html'))) {
      console.error('找不到 dist/index.html，請先執行 npm run build（或直接用 npm run overlay）。');
      app.quit();
      return;
    }
    settings = loadSettings();
    delete settings.opacity;
    if (settings.bounds && settings.bounds.width < 700) delete settings.bounds;
    Menu.setApplicationMenu(null);
    serveApp();
    await Promise.race([syncData(), new Promise((r) => setTimeout(r, 4000))]);
    setInterval(syncData, 3 * 3600_000);
    createWindow();
    registerOverlayKeys();
    checkUpdates();
    setInterval(checkUpdates, 3 * 3600_000);
    if (process.argv.includes('--self-test')) selfTest();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
