# Starts Atlas from its built files, rebuilding first if the code has changed since the
# last build. Used by the desktop shortcut (see scripts/make-shortcuts.ps1).

$root = Split-Path -Parent $PSScriptRoot
$builtMain = Join-Path $root 'out\main\index.js'
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'

function Show-Error($message) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, 'Atlas', 'OK', 'Error') | Out-Null
}

if (-not (Test-Path $electron)) {
    Show-Error "Electron isn't installed. Run 'npm install' in $root first."
    exit 1
}

# Rebuild if there's no build yet, or any source/config file is newer than it
$stale = -not (Test-Path $builtMain)
if (-not $stale) {
    $builtAt = (Get-Item $builtMain).LastWriteTime
    $inputs = @(Get-ChildItem (Join-Path $root 'src') -Recurse -File) +
              @(Get-Item (Join-Path $root 'electron.vite.config.js'), (Join-Path $root 'package.json'))
    $stale = [bool]($inputs | Where-Object { $_.LastWriteTime -gt $builtAt })
}

if ($stale) {
    Push-Location $root
    $log = & npm.cmd run build 2>&1
    $buildFailed = $LASTEXITCODE -ne 0
    Pop-Location
    if ($buildFailed) {
        Show-Error ("Build failed:`n`n" + (($log | Select-Object -Last 15) -join "`n"))
        exit 1
    }
}

# Electron treats this variable's mere existence as "run as plain Node", so remove it
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process -FilePath $electron -ArgumentList "`"$root`"" -WorkingDirectory $root
