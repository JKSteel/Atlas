# Creates "Atlas" shortcuts (globe icon) in the repo's shortcut/ folder (git-ignored)
# and on the desktop. Both run scripts/launch.ps1 without leaving a console window.
#   powershell -File scripts\make-shortcuts.ps1

$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $root 'scripts\launch.ps1'
$icon = Join-Path $root 'resources\atlas.ico'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

$shortcutDir = Join-Path $root 'shortcut'
New-Item -ItemType Directory -Force $shortcutDir | Out-Null

$targets = @(
    (Join-Path $shortcutDir 'Atlas.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atlas.lnk')
)

$shell = New-Object -ComObject WScript.Shell
foreach ($path in $targets) {
    $lnk = $shell.CreateShortcut($path)
    $lnk.TargetPath = $powershell
    $lnk.Arguments = "-NoProfile -WindowStyle Hidden -File `"$launcher`""
    $lnk.WorkingDirectory = $root
    $lnk.IconLocation = "$icon,0"
    $lnk.WindowStyle = 7          # start minimised, so the brief console isn't seen
    $lnk.Description = 'Atlas: travel media globe'
    $lnk.Save()
    Write-Output "Created $path"
}
