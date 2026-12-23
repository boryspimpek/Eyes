# Wgrywa projekt do Termux przez USB i uruchamia tam serwer.
#
#   .\deploy.ps1 -Setup     jednorazowo: klucz SSH (raz poda hasło z Termux)
#   .\deploy.ps1            wgraj pliki, zrestartuj serwer, otwórz stronę
#
# W Termux musi działać sshd (wpisz: sshd).
param(
    [switch]$Setup,
    [int]$Port = 8000,          # port serwera na telefonie
    [string]$Dir = 'Eyes'       # folder w katalogu domowym Termux
)
$ErrorActionPreference = 'Continue'   # błędy ssh/scp sprawdzamy przez $LASTEXITCODE

$Files = @('index.html', 'gesture_worker.js', 'eyes.js', 'eye_styles.js', 'dev_server.py', 'vendor', 'models')
$Marker = '.deployed-by-script'

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path $adb)) { $adb = 'adb' }
$key = "$env:USERPROFILE\.ssh\termux_eyes"
$PhoneHost = '127.0.0.1'   # nie "localhost": Windows próbuje najpierw IPv6, a tunel adb słucha tylko na IPv4
function Stop-Deploy($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }
function Invoke-Phone($cmd) {
    & ssh -p 8022 @opts -o BatchMode=yes $PhoneHost $cmd
    if ($LASTEXITCODE -ne 0) { Stop-Deploy "Polecenie na telefonie nie powiodło się: $cmd" }
}

# --- telefon i tunel USB ---
if (-not (& $adb devices | Select-String "`tdevice$")) { Stop-Deploy 'Brak telefonu: podłącz USB i włącz Debugowanie USB.' }
& $adb forward tcp:8022 tcp:8022 | Out-Null
# Każdy telefon ma własny klucz hosta, więc zapisujemy go pod nazwą z numerem seryjnym:
# inny telefon na tym samym tunelu nie wywoła błędu „Host key ... has changed”.
$serial = (& $adb get-serialno).Trim()
$opts = @('-i', $key, '-o', "HostKeyAlias=termux-eyes-$serial", '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=5')

# --- jednorazowa konfiguracja klucza ---
if ($Setup) {
    if (-not (Test-Path $key)) {
        Write-Host 'Tworzę klucz SSH...' -ForegroundColor Cyan
        & ssh-keygen -t ed25519 -f $key -q -N '""' -C eyes-deploy
    }
    $pub = (Get-Content "$key.pub" -Raw).Trim()
    Write-Host 'Podaj hasło z Termux (ustawione przez: passwd)' -ForegroundColor Cyan
    & ssh -p 8022 @opts $PhoneHost "mkdir -p ~/.ssh && chmod 700 ~/.ssh && grep -qxF '$pub' ~/.ssh/authorized_keys 2>/dev/null || echo '$pub' >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys"
    if ($LASTEXITCODE -ne 0) { Stop-Deploy 'Nie udało się wgrać klucza. Czy w Termux działa sshd i ustawiono hasło (passwd)?' }
    Write-Host 'Klucz wgrany. Teraz wystarczy: .\deploy.ps1' -ForegroundColor Green
    exit 0
}

# --- czy da się połączyć ---
if (-not (Test-Path $key)) { Stop-Deploy 'Brak klucza: uruchom najpierw .\deploy.ps1 -Setup' }
& ssh -p 8022 @opts -o BatchMode=yes $PhoneHost exit 2>$null
if ($LASTEXITCODE -ne 0) { Stop-Deploy 'Brak połączenia z Termux. Otwórz Termux i wpisz: sshd   (jeśli to pierwszy raz: .\deploy.ps1 -Setup)' }

# --- nie nadpisuj cudzego folderu ---
Invoke-Phone "[ ! -e ~/$Dir ] || [ -e ~/$Dir/$Marker ] || { echo 'Folder ~/$Dir istnieje i nie pochodzi z deploy.ps1 - zmień nazwę lub użyj -Dir'; exit 1; }"

# --- wgranie do folderu tymczasowego, potem podmiana ---
Write-Host 'Wgrywam pliki...' -ForegroundColor Cyan
Invoke-Phone "rm -rf ~/$Dir.new && mkdir -p ~/$Dir.new && touch ~/$Dir.new/$Marker"
Push-Location $PSScriptRoot
try {
    & scp -P 8022 @opts -o BatchMode=yes -q -r @Files "${PhoneHost}:$Dir.new/"
    if ($LASTEXITCODE -ne 0) { Stop-Deploy 'Kopiowanie nie powiodło się.' }
} finally { Pop-Location }
Invoke-Phone "rm -rf ~/$Dir.old; if [ -e ~/$Dir ]; then mv ~/$Dir ~/$Dir.old; fi; mv ~/$Dir.new ~/$Dir && rm -rf ~/$Dir.old"

# --- skrót na pulpit (Termux:Widget czyta ~/.shortcuts) ---
Invoke-Phone "mkdir -p ~/.shortcuts"
& scp -P 8022 @opts -o BatchMode=yes -q "$PSScriptRoot\shortcuts\Oczka" "${PhoneHost}:.shortcuts/Oczka"
if ($LASTEXITCODE -ne 0) { Stop-Deploy 'Kopiowanie skrótu nie powiodło się.' }
Invoke-Phone "sed -i 's/\r$//' ~/.shortcuts/Oczka && chmod +x ~/.shortcuts/Oczka"

# --- restart serwera (^python: pasuje tylko do serwera, nie do powłoki ssh, która też ma dev_server.py w poleceniu) ---
Write-Host 'Restartuję serwer na telefonie...' -ForegroundColor Cyan
Invoke-Phone "pkill -f '^python dev_server.py' ; sleep 0.3; termux-wake-lock 2>/dev/null; cd ~/$Dir || exit 1; nohup python dev_server.py $Port > ~/$Dir-server.log 2>&1 < /dev/null & sleep 1; pgrep -f '^python dev_server.py' > /dev/null || { cat ~/$Dir-server.log; exit 1; }"

& $adb shell am start -a android.intent.action.VIEW -d "http://localhost:$Port" com.android.chrome | Out-Null
Write-Host "Gotowe: serwer działa na telefonie, http://localhost:$Port (można odłączyć kabel)" -ForegroundColor Green
