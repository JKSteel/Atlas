import { contextBridge, ipcRenderer } from 'electron'

// Subscribe to a main-process event, passing only its data (never Electron's event
// object) to the renderer. Returns an unsubscribe function for effect cleanup.
function subscribe(channel, cb) {
  const listener = (_event, data) => cb(data)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('api', {
  getPins:        ()         => ipcRenderer.invoke('get-pins'),
  scanMedia:      ()         => ipcRenderer.invoke('scan-media'),
  isScanning:     ()         => ipcRenderer.invoke('is-scanning'),
  getSettings:    ()         => ipcRenderer.invoke('get-settings'),
  saveSettings:   (settings) => ipcRenderer.invoke('save-settings', settings),
  onScanProgress: (cb)       => subscribe('scan-progress', cb),
  onScanComplete: (cb)       => subscribe('scan-complete', cb),
  onScanFailed:   (cb)       => subscribe('scan-failed', cb)
})
