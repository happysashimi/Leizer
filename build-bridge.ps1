# Rebuilds bridge\media_bridge\ (the bundled media reader) from media_bridge.py.
# Needs: python -m pip install pyinstaller winrt-runtime winrt-Windows.Media.Control winrt-Windows.Foundation
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$tmp = Join-Path $env:TEMP 'leizer-bridge-build'
python -m PyInstaller --noconfirm --onedir --console --name media_bridge `
  --distpath "$root\bridge" --workpath $tmp --specpath $tmp `
  --collect-submodules winrt "$root\media_bridge.py"
