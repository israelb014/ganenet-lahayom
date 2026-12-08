// Electron shell for גננת להיום – loads the live site, so content updates arrive instantly. The shell itself updates only when needed.
const { app, BrowserWindow, shell, nativeTheme, Menu, session } = require('electron');
const path = require('node:path');
const { START, isSiteUrl, isExternalLink, updateMode, userAgentSuffix, allowPermission } = require('./lib.cjs');

const mode = updateMode({ isPackaged: app.isPackaged, platform: process.platform, appImage: process.env.APPIMAGE });
let win = null;

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function createWindow() {
  win = new BrowserWindow({
    width: 520, height: 900, minWidth: 360, minHeight: 600,
    title: 'גננת להיום',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141922' : '#FBF6EF',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setUserAgent(win.webContents.getUserAgent() + userAgentSuffix(app.getVersion(), mode));
  if (!process.env.GL_HIDDEN) win.once('ready-to-show', () => win.show()); // GL_HIDDEN: automated smoke tests

  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 /* aborted */ && !url.startsWith('file:')) win.loadFile(path.join(__dirname, 'offline.html'));
  });
  // WhatsApp, phone, mail and downloads → the system
  win.webContents.setWindowOpenHandler(({ url }) => { if (isSiteUrl(url)) win.loadURL(url); else if (isExternalLink(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (isSiteUrl(url)) return;
    if (url.startsWith('file:')) { e.preventDefault(); win.loadURL(START); return; } // "try again" on the offline page
    e.preventDefault();
    if (isExternalLink(url)) shell.openExternal(url);
  });
  win.loadURL(START);
}

function initAutoUpdate() {
  if (mode !== 'auto') return; // .deb: the site shows a banner with a download link instead
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // silent, applied on the next start
  autoUpdater.on('error', (e) => console.warn('updater:', e && e.message));
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowPermission(permission, (details && details.requestingUrl) || (wc && wc.getURL()))));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowPermission(permission, origin || (wc && wc.getURL())));
  createWindow();
  initAutoUpdate();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
