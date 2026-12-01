import { app, BrowserWindow, protocol, net } from 'electron'
import { join, relative, isAbsolute } from 'path'
import { pathToFileURL } from 'url'
import { existsSync, readFileSync, realpathSync, statSync } from 'fs'
import { registerHandlers, startScan } from './ipc'
import { closeExiftool } from './scanner'
import { MEDIA_DIR, PINS_PATH } from './paths'

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'atlas',
    privileges: { secure: true, standard: true, supportFetchAPI: true, stream: true }
  }
])

// Map an atlas://media/<category>/<file> URL to a file inside the media folder, or null
// if it points anywhere else. Symlinks are resolved before checking, so a link inside
// media/ can't be used to reach files outside it.
function resolveMediaUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.host !== 'media') return null

  let segments
  try {
    segments = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null  // malformed percent-encoding
  }

  try {
    const root = realpathSync(MEDIA_DIR)
    const target = realpathSync(join(MEDIA_DIR, ...segments))
    const rel = relative(root, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
    return statSync(target).isFile() ? target : null
  } catch {
    return null  // missing file or media folder
  }
}

// atlas://media/<category>/<file> -> serves that file from the media folder only.
// Range headers are forwarded so video seeking and looping work correctly.
function registerMediaProtocol() {
  protocol.handle('atlas', (request) => {
    const filePath = resolveMediaUrl(request.url)
    if (!filePath) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(filePath).toString(), { headers: request.headers })
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0a0e1a',
    webPreferences: {
      // Sandboxed (Electron's default): the renderer and preload get no Node.js access.
      // The preload only needs contextBridge and ipcRenderer, which work sandboxed.
      preload: join(__dirname, '../preload/index.js')
    }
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
  registerMediaProtocol()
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
