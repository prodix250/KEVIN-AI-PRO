const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  Notification,
  ipcMain,
  nativeImage,
  nativeTheme,
  session,
  shell,
} = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

let mainWindow = null;
let tray = null;
let localServer = null;
let localServerIpv6 = null;
let localAppOrigin = '';
let isQuitting = false;
let currentTheme = 'light';

process.on('uncaughtException', (err) => {
  console.error('[Izi AI Desktop] Uncaught main exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Izi AI Desktop] Unhandled main rejection:', reason);
});

const PREFERRED_LOCAL_PORT = 47321;
const APP_ICON_PATH = path.join(__dirname, 'icon.png');

// Required on Windows 10/11 so native toast notifications display with "Izi AI" name & icon
if (process.platform === 'win32') {
  app.setAppUserModelId('com.kevinai.pro');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function resolveDistDir() {
  const candidates = [
    ...(app.isPackaged && process.resourcesPath ? [path.join(process.resourcesPath, 'dist')] : []),
    path.join(__dirname, '../dist'),
    path.join(__dirname, 'dist'),
    ...(process.resourcesPath ? [path.join(process.resourcesPath, 'dist')] : []),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(path.join(candidate, 'index.html'))) {
        return candidate;
      }
    } catch {
      // try next candidate
    }
  }

  return candidates[0];
}

function startLocalStaticServer(distDir) {
  const normalizedRoot = path.resolve(distDir);
  const indexHtmlPath = path.join(normalizedRoot, 'index.html');

  const createHttpServer = () => http.createServer((req, res) => {
    try {
      const requestPath = decodeURIComponent((req.url || '/').split('?')[0]);

      if (requestPath === '/api' || requestPath.startsWith('/api/')) {
        res.writeHead(404, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: 'Local Electron static server does not expose /api routes.' }));
        return;
      }

      const relativePath = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/+/, '');
      const candidatePath = path.resolve(normalizedRoot, relativePath);

      if (candidatePath !== normalizedRoot && !candidatePath.startsWith(normalizedRoot + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const sendFile = (filePath) => {
        fs.readFile(filePath, (err, content) => {
          if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not found');
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            Pragma: 'no-cache',
            Expires: '0',
          });
          res.end(content);
        });
      };

      fs.stat(candidatePath, (statErr, stats) => {
        if (!statErr && stats.isFile()) {
          sendFile(candidatePath);
        } else if (!path.extname(relativePath)) {
          sendFile(indexHtmlPath);
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
        }
      });
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
    }
  });

  const listenOnPort = (port) => new Promise((resolve, reject) => {
    const server = createHttpServer();
    server.once('error', (err) => reject({ err, server }));
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const ipv6Server = createHttpServer();
      ipv6Server.once('error', () => {
        try { ipv6Server.close(); } catch {}
        resolve({ server, ipv6Server: null, port: boundPort });
      });
      try {
        ipv6Server.listen(boundPort, '::1', () => {
          resolve({ server, ipv6Server, port: boundPort });
        });
      } catch {
        resolve({ server, ipv6Server: null, port: boundPort });
      }
    });
  });

  return listenOnPort(PREFERRED_LOCAL_PORT).catch(({ err, server }) => {
    try { server.close(); } catch {}
    if (err && err.code === 'EADDRINUSE') {
      return listenOnPort(0);
    }
    throw err;
  });
}

function isAllowedAuthPopupUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol === 'about:' && urlString === 'about:blank') {
      return true;
    }
    if (localAppOrigin && parsed.origin === localAppOrigin) {
      return true;
    }
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host === 'apis.google.com' ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app')
    );
  } catch {
    return false;
  }
}

function isHttpUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getAppIcon() {
  try {
    if (fs.existsSync(APP_ICON_PATH)) {
      return nativeImage.createFromPath(APP_ICON_PATH);
    }
  } catch {}
  return undefined;
}

function applyNativeTheme(theme) {
  currentTheme = theme === 'dark' ? 'dark' : 'light';
  try {
    nativeTheme.themeSource = currentTheme;
  } catch {}
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setBackgroundColor(currentTheme === 'dark' ? '#0b141a' : '#efeae2');
    } catch {}
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    void createWindow({ startHidden: false });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return;
  try {
    const icon = getAppIcon();
    const trayIcon = icon ? icon.resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
    tray = new Tray(trayIcon);
    tray.setToolTip('Izi AI — Background Live News & Scores Active');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open Izi AI',
        click: () => showMainWindow(),
      },
      {
        label: 'Toggle Full Screen',
        click: () => {
          showMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setFullScreen(!mainWindow.isFullScreen());
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Izi AI',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

    tray.setContextMenu(contextMenu);
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
  } catch (err) {
    console.warn('[Izi AI Desktop] Tray creation warning:', err);
  }
}

async function clearStaleCacheIfNeeded(distDir) {
  try {
    const indexPath = path.join(distDir, 'index.html');
    const html = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
    const buildHash = crypto.createHash('sha256').update(`${app.getVersion()}:${html}`).digest('hex').slice(0, 16);
    const stampPath = path.join(app.getPath('userData'), 'izi-build-stamp.txt');
    let previousStamp = '';
    try {
      if (fs.existsSync(stampPath)) {
        previousStamp = fs.readFileSync(stampPath, 'utf8').trim();
      }
    } catch {}
    if (previousStamp !== buildHash) {
      await session.defaultSession.clearCache().catch(() => {});
      await session.defaultSession.clearCodeCaches({}).catch(() => {});
      await session.defaultSession.clearStorageData({ storages: ['cachestorage', 'serviceworkers'] }).catch(() => {});
      fs.writeFileSync(stampPath, buildHash, 'utf8');
    }
  } catch (err) {
    console.warn('[Izi AI Desktop] Cache invalidation check warning:', err);
  }
}

async function createWindow({ startHidden = false } = {}) {
  const distDir = resolveDistDir();
  const indexPath = path.join(distDir, 'index.html');
  await clearStaleCacheIfNeeded(distDir);

  if (!localServer) {
    try {
      const started = await startLocalStaticServer(distDir);
      localServer = started.server;
      localServerIpv6 = started.ipv6Server || null;
      localAppOrigin = `http://localhost:${started.port}`;
    } catch (err) {
      console.warn('[Izi AI Desktop] Localhost static server failed, falling back to file://:', err);
      localAppOrigin = '';
    }
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: 'Izi AI',
    icon: fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined,
    frame: false,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: currentTheme === 'dark' ? '#0b141a' : '#efeae2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.setMenuBarVisibility(false);

  let shown = false;
  let fellBackToFile = false;
  const showWindowSafely = () => {
    if (startHidden || shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.show();
  };

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return;
    console.warn('[Izi AI Desktop] Page load failed:', errorCode, errorDescription, validatedURL);
    if (!fellBackToFile && mainWindow && !mainWindow.isDestroyed() && fs.existsSync(indexPath)) {
      fellBackToFile = true;
      mainWindow.loadFile(indexPath).catch((fileErr) => {
        console.error('[Izi AI Desktop] Fallback loadFile failed:', fileErr);
      });
    }
    showWindowSafely();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Izi AI Desktop] Renderer process gone:', details);
    if (mainWindow && !mainWindow.isDestroyed() && !isQuitting) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.reload();
        }
      }, 300);
    }
  });

  if (localAppOrigin) {
    mainWindow.loadURL(`${localAppOrigin}/`).catch((err) => {
      console.error('[Izi AI Desktop] Failed to load localhost URL:', err);
      if (!fellBackToFile && mainWindow && !mainWindow.isDestroyed() && fs.existsSync(indexPath)) {
        fellBackToFile = true;
        void mainWindow.loadFile(indexPath).catch(() => {});
      }
      showWindowSafely();
    });
  } else {
    mainWindow.loadFile(indexPath).catch((err) => {
      console.error('[Izi AI Desktop] Failed to load dist/index.html:', err);
      showWindowSafely();
    });
  }

  mainWindow.once('ready-to-show', showWindowSafely);
  if (!startHidden) {
    setTimeout(showWindowSafely, 1200);
  }

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('izi-fullscreen-changed', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('izi-fullscreen-changed', false);
  });
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('izi-maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('izi-maximized-changed', false);
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
      return;
    }
    if (input.key === 'Escape' && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
      event.preventDefault();
      mainWindow.setFullScreen(false);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: currentTheme === 'dark' ? '#0b141a' : '#ffffff',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }

    if (isHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (
      navigationUrl.startsWith('file://') ||
      (localAppOrigin && navigationUrl.startsWith(localAppOrigin)) ||
      isAllowedAuthPopupUrl(navigationUrl)
    ) {
      return;
    }
    if (isHttpUrl(navigationUrl)) {
      event.preventDefault();
      void shell.openExternal(navigationUrl);
    }
  });

  // Hide to Windows System Tray on close so news & live football notifications keep arriving in background
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      if (mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false);
      }
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.on('izi-window-minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });

  ipcMain.on('izi-window-toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    } else if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.on('izi-window-close-to-tray', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
    mainWindow.hide();
  });

  ipcMain.on('izi-window-quit', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('izi-window-set-fullscreen', (_event, flag) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    mainWindow.setFullScreen(Boolean(flag));
    return mainWindow.isFullScreen();
  });

  ipcMain.handle('izi-window-is-fullscreen', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  });

  ipcMain.handle('izi-window-is-maximized', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
  });

  ipcMain.on('izi-set-theme', (_event, theme) => {
    applyNativeTheme(theme);
  });

  ipcMain.on('izi-set-zoom-factor', (_event, factor) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const clamped = Math.max(0.25, Math.min(3.0, Number(factor) || 1));
    mainWindow.webContents.setZoomFactor(clamped);
  });

  ipcMain.handle('izi-get-zoom-factor', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return 1;
    return mainWindow.webContents.getZoomFactor();
  });

  const recentNotificationTags = new Map();

  ipcMain.on('izi-show-notification', (_event, payload) => {
    try {
      const title = String(payload?.title || 'Izi AI').trim();
      const body = String(payload?.body || '').trim();
      const tag = payload?.tag ? String(payload.tag).trim() : '';

      if (tag) {
        const now = Date.now();
        if (recentNotificationTags.has(tag)) {
          return;
        }
        recentNotificationTags.set(tag, now);
        if (recentNotificationTags.size > 400) {
          const oldestKey = recentNotificationTags.keys().next().value;
          if (oldestKey) recentNotificationTags.delete(oldestKey);
        }
      }

      const appIcon = getAppIcon();
      const hasValidIcon = Boolean(appIcon && typeof appIcon.isEmpty === 'function' && !appIcon.isEmpty());

      if (Notification.isSupported()) {
        const notif = new Notification({
          title,
          body,
          ...(hasValidIcon ? { icon: appIcon } : {}),
          silent: false,
          urgency: 'normal',
        });
        notif.on('click', () => {
          showMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.flashFrame(false);
            mainWindow.webContents.send('izi-notification-clicked', { tag });
          }
        });
        notif.show();
      } else if (process.platform === 'win32' && tray && !tray.isDestroyed()) {
        tray.displayBalloon({
          title,
          content: body || title,
          ...(hasValidIcon ? { icon: appIcon } : {}),
        });
      }

      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
        try {
          mainWindow.flashFrame(true);
        } catch {}
      }
    } catch (err) {
      console.warn('[Izi AI Desktop] Notification error:', err);
    }
  });

  ipcMain.on('izi-set-badge-count', (_event, count) => {
    try {
      const safeCount = Math.max(0, Math.min(999, Math.floor(Number(count) || 0)));
      if (typeof app.setBadgeCount === 'function') {
        app.setBadgeCount(safeCount);
      }
      if (safeCount === 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.flashFrame(false);
      }
    } catch {}
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (app.isReady()) {
      showMainWindow();
    } else {
      void app.whenReady().then(() => showMainWindow());
    }
  });

  app.whenReady().then(() => {
    // Allow notifications automatically inside the desktop shell
    try {
      session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
        if (permission === 'notifications' || permission === 'media') {
          callback(true);
          return;
        }
        callback(true);
      });
      session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
        if (permission === 'notifications') return true;
        return true;
      });
    } catch {}

    // Auto-start silently in background on Windows login so News & Live Scores notifications arrive automatically
    if (app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin')) {
      try {
        app.setLoginItemSettings({
          openAtLogin: true,
          args: ['--hidden'],
        });
      } catch {}
    }

    registerIpcHandlers();
    createTray();

    const startHidden = process.argv.includes('--hidden');
    createWindow({ startHidden }).catch((err) => {
      console.error('[Izi AI Desktop] createWindow error:', err);
    });

    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow({ startHidden: false }).catch((err) => {
          console.error('[Izi AI Desktop] activate createWindow error:', err);
        });
      } else {
        showMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    if (tray) {
      try { tray.destroy(); } catch {}
      tray = null;
    }
    if (localServer) {
      try { localServer.close(); } catch {}
      localServer = null;
    }
    if (localServerIpv6) {
      try { localServerIpv6.close(); } catch {}
      localServerIpv6 = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
