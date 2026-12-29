const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let mainWindow;

/* ---- Përditësimet automatike ----
   Programi i instaluar pyet GitHub-in (depoja te
   package.json > build.publish) pak pas nisjes, pastaj çdo 2 orë, dhe kur shtypet “Kontrollo”. Versioni i ri shkarkohet në sfond dhe
   instalohet kur dikush shtyp butonin te menuja anësore ose, ndryshe, kur
   programi mbyllet. Të dhënat (localStorage te AppData) nuk preken. Pa internet
   nuk ndodh asgjë: provohet përsëri herën tjetër. Shih README > Përditësimet. */
const CHECK_EVERY = 2 * 60 * 60 * 1000;
/* Depoja vetëm e këtij programi, e njëjta me build.publish te package.json. */
const RELEASES_URL = 'https://github.com/ervinmarku1/premium-tyres/releases';
let autoUpdater = null;
let readyVersion = null;
/* Një shkarkim pa asnjë bajt për 2 minuta quhet i ngecur dhe ndalet: pa këtë,
   "Kontrollo" përgjigjej "po shkarkohet" derisa të mbyllej programi. */
const STALL_MS = 2 * 60 * 1000;
let stallTimer = null, cancelDownload = null;
let downloading = null;   // versioni që po shkarkohet: s'niset një shkarkim i dytë

function updateLog(level, message) {
  try {
    const file = path.join(app.getPath('userData'), 'update.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 256 * 1024) fs.writeFileSync(file, '');
    fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${String(message)}\n`);
  } catch { /* log-u nuk duhet ta ndalë kurrë programin */ }
}

function toPage(channel, data) { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data); }
function watchDownload() {
  clearTimeout(stallTimer);
  stallTimer = setTimeout(() => {
    updateLog('error', 'Shkarkimi ngeci dhe u ndal');
    if (cancelDownload) cancelDownload();
    downloadFailed();
  }, STALL_MS);
}
function downloadFailed() { clearTimeout(stallTimer); downloading = null; cancelDownload = null; toPage('update-error'); }

function setupUpdates() {
  if (!app.isPackaged) return;   // npm start / testet: pa përditësime
  /* Pa build.publish nuk krijohet app-update.yml: përditësimet janë të fikura. */
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  try { ({ autoUpdater } = require('electron-updater')); }
  catch (err) { updateLog('error', 'electron-updater mungon: ' + err.message); return; }
  autoUpdater.logger = {
    info: m => updateLog('info', m), warn: m => updateLog('warn', m),
    error: m => updateLog('error', m), debug: () => {}
  };
  autoUpdater.autoDownload = true;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', info => {
    clearTimeout(stallTimer);
    readyVersion = info.version; downloading = null;
    toPage('update-ready', { version: readyVersion });
  });
  // Pa këtë dëgjues, një gabim rrjeti do të hidhej si gabim i pakapur.
  autoUpdater.on('error', downloadFailed);
  autoUpdater.on('update-available', info => { downloading = info.version; watchDownload(); });
  autoUpdater.on('download-progress', info => {
    /* Pas 100% mbetet vetëm verifikimi në disk: s'ka më çfarë të ngecë. */
    if (info.percent >= 100) clearTimeout(stallTimer); else watchDownload();
    toPage('update-progress', { percent: Math.floor(info.percent) });
  });
  const check = () => { checkNow(); };
  setTimeout(check, 15 * 1000);
  setInterval(check, CHECK_EVERY);
}

async function checkNow() {
  if (readyVersion) return { state: 'ready', version: readyVersion };
  if (downloading) return { state: 'downloading', version: downloading };
  if (!autoUpdater) return { state: 'off' };
  try {
    const result = await autoUpdater.checkForUpdates();
    // Gabimi i shkarkimit shënohet te update.log; këtu vetëm të mos mbetet i pakapur.
    if (result && result.downloadPromise) {
      cancelDownload = () => result.cancellationToken.cancel();
      result.downloadPromise.catch(() => {});
    }
    return result && result.isUpdateAvailable
      ? { state: 'downloading', version: result.updateInfo.version } : { state: 'latest' };
  } catch { return { state: 'error' }; }
}

ipcMain.handle('update-check', checkNow);
ipcMain.handle('update-status', () => ({ current: app.getVersion(), ready: readyVersion, releases: RELEASES_URL }));
ipcMain.handle('update-install', async () => {
  if (!autoUpdater || !readyVersion) return false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { await mainWindow.webContents.session.flushStorageData(); } catch {}
  }
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: '#f5f7f5',
    title: 'Premium Tyres Center',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  /* Linket e jashtme (p.sh. verifikimi i fatures ne tatime) hapen ne
     shfletuesin e kompjuterit, jo ne nje dritare te re te programit. */
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  setupUpdates();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
