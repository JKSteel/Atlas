import { app, ipcMain, BrowserWindow } from 'electron'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { scanMedia, isScanning } from './scanner'
import { PINS_PATH } from './paths'

// Settings live in Electron's userData directory so they persist across app updates
function settingsPath() {
  return join(app.getPath('userData'), 'settings.json')
}

function broadcast(channel, data) {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, data)
}

// Start a scan (or join the one already running) and tell every window how it goes.
// The renderer learns about scans through these events whether it asked for the scan
// or the scan started on its own at launch.
export function startScan() {
  const alreadyRunning = isScanning()
  const scan = scanMedia((current, total) => broadcast('scan-progress', { current, total }))
  if (!alreadyRunning) {
    scan.then(
      result => broadcast('scan-complete', result),
      err => {
        console.error('Media scan failed:', err)
        broadcast('scan-failed', err.message)
      }
    )
  }
  return scan
}

export function registerHandlers() {
  ipcMain.handle('get-pins', () => {
    if (!existsSync(PINS_PATH)) return []
    try {
      return JSON.parse(readFileSync(PINS_PATH, 'utf-8'))
    } catch (err) {
      // A corrupt index triggers a rebuild at startup (see index.js); show nothing meanwhile
      console.error('Pin index unreadable:', err.message)
      return []
    }
  })

  // Results arrive via the scan-complete / scan-failed events, so don't return the pins
  // (or the error) here as well.
  ipcMain.handle('scan-media', () => { startScan().catch(() => {}) })

  ipcMain.handle('is-scanning', () => isScanning())

  ipcMain.handle('get-settings', () => {
    const path = settingsPath()
    if (!existsSync(path)) return {}
    try {
      return JSON.parse(readFileSync(path, 'utf-8'))
    } catch {
      return {}
    }
  })

  ipcMain.handle('save-settings', (_event, settings) => {
    writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
  })
}
