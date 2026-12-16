const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('IziDesktopBridge', {
  isElectron: true,
  minimize: () => ipcRenderer.send('izi-window-minimize'),
  toggleMaximize: () => ipcRenderer.send('izi-window-toggle-maximize'),
  closeToTray: () => ipcRenderer.send('izi-window-close-to-tray'),
  quitApp: () => ipcRenderer.send('izi-window-quit'),
  setFullScreen: (flag) => ipcRenderer.invoke('izi-window-set-fullscreen', Boolean(flag)),
  isFullScreen: () => ipcRenderer.invoke('izi-window-is-fullscreen'),
  isMaximized: () => ipcRenderer.invoke('izi-window-is-maximized'),
  setTheme: (theme) => ipcRenderer.send('izi-set-theme', theme === 'dark' ? 'dark' : 'light'),
  setZoomFactor: (factor) => {
    const clamped = Math.max(0.25, Math.min(3.0, Number(factor) || 1));
    try {
      webFrame?.setZoomFactor?.(clamped);
    } catch {}
    ipcRenderer.send('izi-set-zoom-factor', clamped);
  },
  getZoomFactor: () => ipcRenderer.invoke('izi-get-zoom-factor'),
  showNotification: (payload) => ipcRenderer.send('izi-show-notification', payload || {}),
  setBadgeCount: (count) => ipcRenderer.send('izi-set-badge-count', Number(count) || 0),
  onFullScreenChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, isFs) => callback(Boolean(isFs));
    ipcRenderer.on('izi-fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('izi-fullscreen-changed', handler);
  },
  onMaximizedChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, isMax) => callback(Boolean(isMax));
    ipcRenderer.on('izi-maximized-changed', handler);
    return () => ipcRenderer.removeListener('izi-maximized-changed', handler);
  },
  onNotificationClicked: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data || {});
    ipcRenderer.on('izi-notification-clicked', handler);
    return () => ipcRenderer.removeListener('izi-notification-clicked', handler);
  },
});
