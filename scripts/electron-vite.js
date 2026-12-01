// Runs electron-vite with the given command: node scripts/electron-vite.js dev|build|preview
//
// VS Code sets ELECTRON_RUN_AS_NODE=1 in its terminal environment, which makes Electron
// run as plain Node.js (no browser context). Electron checks whether the variable
// exists, not its value, so it has to be deleted; setting it to "" (e.g. with cross-env)
// isn't enough.
delete process.env.ELECTRON_RUN_AS_NODE

const { spawn } = require('child_process')
const path = require('path')

const command = process.argv[2] ?? 'dev'

// Run electron-vite's JS entry directly with Node to avoid shell:true deprecation warning
const electronViteJs = path.join(__dirname, '..', 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')

const child = spawn(process.execPath, [electronViteJs, command], {
  stdio: 'inherit',
  env: process.env
})

child.on('exit', (code) => process.exit(code ?? 0))
