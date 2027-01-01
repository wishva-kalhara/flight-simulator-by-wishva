# Lists the serial (COM) ports on this computer. The board is the "USB-SERIAL CH340 (COMx)" line.
#
#   .\scripts\find-port.ps1
#
# Then upload with that port: .\scripts\upload-firmware.ps1 -Port COMx

$ports = Get-CimInstance Win32_PnPEntity | Where-Object Name -match '\(COM\d+\)' | Select-Object Name
if (-not $ports) {
  Write-Host 'No COM ports found. Plug the board in with a data cable (not charge-only).' -ForegroundColor Yellow
  return
}
$ports
$board = $ports | Where-Object Name -match 'CH340'
if ($board) {
  $com = [regex]::Match($board[0].Name, 'COM\d+').Value
  Write-Host "Board found on $com. Upload with: .\scripts\upload-firmware.ps1 -Port $com" -ForegroundColor Green
} else {
  Write-Host 'No CH340 port found. Check the cable, or install the CH340 driver.' -ForegroundColor Yellow
}
