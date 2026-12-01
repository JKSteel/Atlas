import { app, BrowserWindow, protocol, net } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { existsSync, readFileSync } from 'fs'
import { registerHandlers, startScan } from './ipc'
import { closeExiftool, PINS_PATH } from './scanner'

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'atlas',
    privileges: { secure: true, standard: true, supportFetchAPI: true, stream: true }
  }
])

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0a0e1a',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  // atlas://media/some/file.mp4 -> serves the local file relative to project root
  // Range headers forwarded so video seeking and looping work correctly
  protocol.handle('atlas', (request) => {
    const relativePath = decodeURIComponent(request.url.slice('atlas://'.length))
    const absolutePath = join(process.cwd(), relativePath)
    return net.fetch(pathToFileURL(absolutePath).toString(), {
      headers: request.headers
    })
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.whenReady().then(async () => {
  registerHandlers()
  createWindow()

  // Scan at startup only if there's no usable index. An empty array is a valid result
  // (no geotagged media), not a reason to rescan; the user can rescan manually.
  let hasIndex = false
  try {
    hasIndex = existsSync(PINS_PATH) && Array.isArray(JSON.parse(readFileSync(PINS_PATH, 'utf-8')))
  } catch { /* malformed file — rebuild it */ }

  if (hasIndex) {
    console.log('Existing pin index found, skipping initial scan.')
  } else {
    console.log('No pin index — scanning media in background...')
    startScan().catch(() => {})  // failure is logged and broadcast by startScan
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  closeExiftool()
})
