/* ---------------------------------------------------------------------------
 * preload.js — exposes the focusAPI bridge the page checks for.
 *
 * index.html treats the mere presence of window.focusAPI as "running under
 * Electron" (no is-web class, native vibrancy background, compact mode
 * enabled), so this must expose exactly the surface the page calls and
 * nothing more.
 * ------------------------------------------------------------------------- */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('focusAPI', {
  getVersion: () => ipcRenderer.invoke('focus:get-version'),
  getToken: () => ipcRenderer.invoke('focus:get-token'),
  setToken: (token) => ipcRenderer.invoke('focus:set-token', token),
  toggleCompact: (isCompact, layout) => ipcRenderer.invoke('focus:toggle-compact', !!isCompact, layout),
  fitCompactContent: (width, height) => ipcRenderer.invoke('focus:fit-compact-content', width, height),
  compactMenu: (options) => ipcRenderer.invoke('focus:compact-menu', options),
  setCompactLayout: (layout) => ipcRenderer.invoke('focus:set-compact-layout', layout),
  showConfetti: () => ipcRenderer.invoke('focus:show-confetti'),
  openExternal: (url) => ipcRenderer.invoke('focus:open-external', url),
  getIdleSeconds: () => ipcRenderer.invoke('focus:get-idle-seconds'),
  historyPath: () => ipcRenderer.invoke('focus:history-path'),
  listHistory: () => ipcRenderer.invoke('focus:history-list'),
  appendHistory: (record) => ipcRenderer.invoke('focus:history-append', record),
  enqueueComment: (item) => ipcRenderer.invoke('focus:comment-enqueue', item),
  onSystemSuspend: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('focus:system-suspend', listener);
    return () => ipcRenderer.removeListener('focus:system-suspend', listener);
  },
  checkForUpdates: () => ipcRenderer.invoke('focus:check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('focus:install-update'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('focus:update-status', listener);
    return () => ipcRenderer.removeListener('focus:update-status', listener);
  },
  // focus://add|move|remove|clear|set arrive here; they never touch the clipboard.
  onDeepLink: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('focus:deep-link', listener);
    return () => ipcRenderer.removeListener('focus:deep-link', listener);
  },
  // Legacy add-only channel kept for older page builds.
  onDeepLinkAdd: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, ids) => callback(ids);
    ipcRenderer.on('focus:deep-link-add', listener);
    return () => ipcRenderer.removeListener('focus:deep-link-add', listener);
  }
});
