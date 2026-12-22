# Uruchamia serwer na PC i udostępnia go telefonowi przez USB (adb reverse).
# Telefon otwiera http://localhost:5500 -> ruch idzie kablem do PC.
param([int]$Port = 5500)

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path $adb)) { $adb = 'adb' }

$devices = & $adb devices | Select-String "`tdevice$"
if (-not $devices) {
    Write-Host 'Brak telefonu. Podlacz USB, wlacz Debugowanie USB i zaakceptuj komunikat na telefonie.' -ForegroundColor Yellow
} else {
    & $adb reverse "tcp:$Port" "tcp:$Port" | Out-Null
    Write-Host "Telefon: localhost:$Port -> PC:$Port" -ForegroundColor Green
    # otwórz stronę w Chrome na telefonie
    & $adb shell am start -a android.intent.action.VIEW -d "http://localhost:$Port" com.android.chrome | Out-Null
    Write-Host 'Konsola telefonu: na PC otworz chrome://inspect/#devices -> inspect' -ForegroundColor Cyan
}

python "$PSScriptRoot\dev_server.py" $Port
