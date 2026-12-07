const { app, BrowserWindow, Menu, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

let mainWindow = null;
let localServer = null;
let localAppOrigin = '';

const PREFERRED_LOCAL_PORT = 47321;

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

      if (requestPath.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('API handled by remote backend');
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
            'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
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
      resolve({ server, port: boundPort });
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

async function createWindow() {
  const distDir = resolveDistDir();
  const indexPath = path.join(distDir, 'index.html');

  try {
    const started = await startLocalStaticServer(distDir);
    localServer = started.server;
    localAppOrigin = `http://localhost:${started.port}`;
  } catch (err) {
    console.warn('[Izi AI Desktop] Localhost static server failed, falling back to file://:', err);
    localAppOrigin = '';
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: 'Izi AI',
    frame: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#111b21',
      symbolColor: '#00FF88',
      height: 32,
    },
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#111b21',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  // Hide the top application menu bar cleanly on Windows/Linux
  Menu.setApplicationMenu(null);
  mainWindow.setMenuBarVisibility(false);

  if (localAppOrigin) {
    mainWindow.loadURL(`${localAppOrigin}/`).catch((err) => {
      console.error('[Izi AI Desktop] Failed to load localhost URL:', err);
    });
  } else {
    mainWindow.loadFile(indexPath).catch((err) => {
      console.error('[Izi AI Desktop] Failed to load dist/index.html:', err);
    });
  }

  let shown = false;
  const showWindowSafely = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.show();
  };

  mainWindow.once('ready-to-show', showWindowSafely);
  setTimeout(showWindowSafely, 2500);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    void createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow();
      }
    });
  });

  app.on('will-quit', () => {
    if (localServer) {
      try { localServer.close(); } catch {}
      localServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
