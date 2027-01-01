# Builds the game and the controller firmware, then uploads both to the board.
#
#   .\scripts\upload-firmware.ps1 -Port COM12              # program + game files
#   .\scripts\upload-firmware.ps1 -Port COM12 -SkipGame    # program only (skips the web build)
#   .\scripts\upload-firmware.ps1 -Port COM12 -SkipProgram # game files only
#
# Not sure of the port? Run .\scripts\find-port.ps1 and look for the CH340 line.
#
# Needs: Node/npm, Arduino CLI with the esp8266 core (board: NodeMCU 1.0, 4MB, 2MB file storage).
param(
  [Parameter(Mandatory = $true, HelpMessage = 'The board''s port, e.g. COM12. Run .\scripts\find-port.ps1 to find it.')]
  [ValidatePattern('^COM\d+$')]
  [string]$Port,
  [int]$Baud = 460800,
  [switch]$SkipGame,
  [switch]$SkipProgram
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

$fqbn = 'esp8266:esp8266:nodemcuv2:eesz=4M2M'
$sketch = 'src/firmware/flight_controller'
$build = 'src/firmware/build'
$pkgs = "$env:LOCALAPPDATA\Arduino15\packages\esp8266"

function Find-Tool([string]$dir, [string]$name) {
  $hit = Get-ChildItem $dir -Recurse -Filter $name -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $hit) { throw "Can't find $name under $dir. Is the esp8266 core installed in Arduino CLI?" }
  $hit.FullName
}

function Invoke-Flash([string]$address, [string]$file) {
  Write-Host "Uploading $file to $address on $Port..." -ForegroundColor Cyan
  & $py $uploader --chip esp8266 --port $Port --baud $Baud write_flash $address $file
  if ($LASTEXITCODE -ne 0) {
    throw "Upload failed. Unplug the board, plug it back in, close anything using $Port (Serial Monitor, the game tab), and try again."
  }
}

# Tools
$cli = (Get-Command arduino-cli -ErrorAction SilentlyContinue).Source
if (-not $cli) { $cli = 'C:\Program Files\Arduino CLI\arduino-cli.exe' }
if (-not (Test-Path $cli)) { throw 'Arduino CLI not found. Install it or add it to PATH.' }
$py = Find-Tool "$pkgs\tools\python3" 'python3.exe'
$uploader = Find-Tool "$pkgs\hardware\esp8266" 'upload.py'

# Board present?
if ([System.IO.Ports.SerialPort]::GetPortNames() -notcontains $Port) {
  $found = [System.IO.Ports.SerialPort]::GetPortNames() -join ', '
  throw "$Port isn't connected. Ports found: $found. Plug the board in with a data cable, or pass -Port."
}

New-Item -ItemType Directory -Force $build | Out-Null

if (-not $SkipGame) {
  Write-Host 'Building the game...' -ForegroundColor Cyan
  npm run pack:controller
  if ($LASTEXITCODE -ne 0) { throw 'Game build failed.' }
  $mk = Find-Tool "$pkgs\tools\mklittlefs" 'mklittlefs.exe'
  & $mk -c "$sketch/data" -p 256 -b 8192 -s 2072576 "$build/littlefs.bin"
  if ($LASTEXITCODE -ne 0) { throw 'Packing the game files failed.' }
}

if (-not $SkipProgram) {
  Write-Host 'Compiling the firmware...' -ForegroundColor Cyan
  & $cli compile --fqbn $fqbn --output-dir $build $sketch
  if ($LASTEXITCODE -ne 0) { throw 'Compile failed.' }
  Invoke-Flash '0x0' "$build/flight_controller.ino.bin"
}

if (-not $SkipGame) {
  Invoke-Flash '0x200000' "$build/littlefs.bin"
}

Write-Host 'Done. Join the "Wishva''s Flight Simulator" Wi-Fi and open http://192.168.4.1' -ForegroundColor Green
