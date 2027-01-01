// Wi-Fi (Windows) : réseaux visibles, connexion (mot de passe), déconnexion et oubli, par l'API de Windows
// (Windows.Devices.WiFi, WinRT) appelée depuis PowerShell (winrt.js). Utilisé par Paramètres > Wi-Fi et par
// l'étape Wi-Fi de l'installation de la console (Game Launcher --wifi-setup).
// Windows 11 24H2 : la liste des réseaux demande que la localisation soit autorisée aux applications de bureau.
const { run: runWinrt, psString } = require('./winrt');

const PRELUDE = String.raw`
[void][Windows.Devices.WiFi.WiFiAdapter, Windows.Devices.WiFi, ContentType = WindowsRuntime]
[void][Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
[void][Windows.Security.Credentials.PasswordCredential, Windows.Security.Credentials, ContentType = WindowsRuntime]
$NI = [Windows.Networking.Connectivity.NetworkInformation]
function WifiAdapter {
  $script:access = 'DeniedBySystem'
  $script:access = "$(Await ([Windows.Devices.WiFi.WiFiAdapter]::RequestAccessAsync()) ([Windows.Devices.WiFi.WiFiAccessStatus]))"
  @(Await ([Windows.Devices.WiFi.WiFiAdapter]::FindAllAdaptersAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.WiFi.WiFiAdapter]])) | Select-Object -First 1
}
function Internet {
  $p = $NI::GetInternetConnectionProfile()
  if (-not $p) { return 'none' }
  switch ("$($p.GetNetworkConnectivityLevel())") { 'InternetAccess' { 'internet' } 'ConstrainedInternetAccess' { 'limited' } 'LocalAccess' { 'local' } default { 'none' } }
}
function ConnectedSsid($a) {
  try { $p = Await ($a.NetworkAdapter.GetConnectedProfileAsync()) ([Windows.Networking.Connectivity.ConnectionProfile]) } catch { return $null }
  if ($p -and $p.IsWlanConnectionProfile) { $p.WlanConnectionProfileDetails.GetConnectedSsid() } else { $null }
}
function Known { @($NI::GetConnectionProfiles() | Where-Object { $_.IsWlanConnectionProfile } | ForEach-Object { $_.ProfileName }) }
function FindNetwork($a, $ssid) {
  AwaitAction ($a.ScanAsync())
  $a.NetworkReport.AvailableNetworks | Where-Object { $_.Ssid -eq $ssid } | Sort-Object NetworkRssiInDecibelMilliwatts -Descending | Select-Object -First 1
}
`;

const STATUS = String.raw`
$r = @{ adapter = $false; radio = 'none'; access = ''; connected = $null; internet = (Internet); networks = @() }
try { $w = RadioOf 'WiFi'; if ($w) { $r.radio = "$($w.State)" } } catch {}
$a = $null
try { $a = WifiAdapter } catch {}  # localisation refusée : Windows refuse aussi la liste des cartes
$r.access = $script:access
# carte Wi-Fi vue par Windows même sans accès (802.11 natif)
$r.adapter = [bool]$a -or [bool](Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.NdisPhysicalMedium -eq 9 })
if ($a) {
  $r.connected = ConnectedSsid $a
  $known = Known
  if ($r.radio -ne 'Off' -and $script:access -eq 'Allowed') {
    try { AwaitAction ($a.ScanAsync()) } catch {}
    $seen = @{}
    foreach ($n in ($a.NetworkReport.AvailableNetworks | Sort-Object NetworkRssiInDecibelMilliwatts -Descending)) {
      if (-not $n.Ssid -or $seen.ContainsKey($n.Ssid)) { continue }
      $seen[$n.Ssid] = 1
      $auth = "$($n.SecuritySettings.NetworkAuthenticationType)"
      $r.networks += @{ ssid = $n.Ssid; bars = [int]$n.SignalBars; secure = -not ($auth -in 'None', 'Open80211', 'Owe'); known = $known -contains $n.Ssid }
    }
  }
}
ConvertTo-Json $r -Compress -Depth 4
`;

// { adapter, radio: 'On' | 'Off' | 'Disabled' | 'none', access: 'Allowed' | 'DeniedBySystem' | …, connected: ssid | null,
//   internet: 'internet' | 'limited' | 'local' | 'none', networks: [{ ssid, bars (0-4), secure, known }] }
async function status() {
  const r = await runWinrt(PRELUDE + STATUS, { timeout: 45000, what: 'Wi-Fi' });
  const list = Array.isArray(r.networks) ? r.networks : r.networks ? [r.networks] : [];
  return { ...r, networks: list.map((n) => ({ ...n, connected: n.ssid === r.connected })) };
}

// sans mot de passe : réseau ouvert ou déjà enregistré ; la connexion est mémorisée (reconnexion automatique).
// hidden : réseau masqué (QR code) : il apparaît sans nom, son nom est essayé sur chacun des réseaux sans nom
async function connect(ssid, password, hidden = false) {
  if (typeof ssid !== 'string' || !ssid || ssid.length > 64) throw new Error('Réseau inconnu');
  const pass = password ? `$c = New-Object Windows.Security.Credentials.PasswordCredential; $c.Password = ${psString(password)}; ` : '';
  const r = await runWinrt(PRELUDE + `$a = WifiAdapter; if (-not $a) { throw 'Aucune carte Wi-Fi' }
$n = FindNetwork $a ${psString(ssid)}
${pass}$k = [Windows.Devices.WiFi.WiFiReconnectionKind]::Automatic
if (-not $n -and ${hidden ? '$true' : '$false'}) {
  if (-not $c) { $c = New-Object Windows.Security.Credentials.PasswordCredential }
  $st = 'NetworkNotAvailable'
  foreach ($h in @($a.NetworkReport.AvailableNetworks | Where-Object { -not $_.Ssid } | Sort-Object NetworkRssiInDecibelMilliwatts -Descending | Select-Object -First 4)) {
    $res = Await ($a.ConnectAsync($h, $k, $c, ${psString(ssid)})) ([Windows.Devices.WiFi.WiFiConnectionResult])
    $st = "$($res.ConnectionStatus)"
    if ($st -eq 'Success') { break }
  }
  ConvertTo-Json @{ status = $st } -Compress; return
}
if (-not $n) { ConvertTo-Json @{ status = 'NetworkNotAvailable' } -Compress; return }
$res = if ($c) { Await ($a.ConnectAsync($n, $k, $c)) ([Windows.Devices.WiFi.WiFiConnectionResult]) } else { Await ($a.ConnectAsync($n, $k)) ([Windows.Devices.WiFi.WiFiConnectionResult]) }
ConvertTo-Json @{ status = "$($res.ConnectionStatus)" } -Compress`, { timeout: hidden ? 120000 : 60000, what: 'Wi-Fi' });
  return { ok: r.status === 'Success', status: r.status };
}

async function disconnect() {
  await runWinrt(PRELUDE + `$a = WifiAdapter; if ($a) { $a.Disconnect() }; ConvertTo-Json @{ ok = $true } -Compress`, { what: 'Wi-Fi' });
  return { ok: true };
}

// réseau enregistré oublié (mot de passe effacé) : profil Wi-Fi de Windows supprimé
async function forget(ssid) {
  if (typeof ssid !== 'string' || !ssid || ssid.length > 64) throw new Error('Réseau inconnu');
  const r = await runWinrt(PRELUDE + `& netsh.exe wlan delete profile ('name=' + ${psString(ssid)}) | Out-Null; ConvertTo-Json @{ ok = ($LASTEXITCODE -eq 0) } -Compress`, { what: 'Wi-Fi' });
  return { ok: !!r.ok };
}

async function radioOn() {
  const r = await runWinrt(PRELUDE + String.raw`$x = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]); $w = RadioOf 'WiFi'
if (-not $w) { ConvertTo-Json @{ status = 'none' } -Compress; return }
$s = Await ($w.SetStateAsync([Windows.Devices.Radios.RadioState]::On)) ([Windows.Devices.Radios.RadioAccessStatus]); ConvertTo-Json @{ status = "$s" } -Compress`, { what: 'Wi-Fi' });
  return { ok: r.status === 'Allowed', status: r.status };
}

// localisation autorisée depuis l'app (sans ouvrir les Paramètres de Windows) : pour ce compte, sans droits
// administrateur ; pour tout le PC (bloquée par un administrateur), avec l'accord administrateur (admin = true)
async function allowLocation(admin = false) {
  const key = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location';
  const r = await runWinrt(admin
    ? `$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-Command',"Set-ItemProperty 'HKLM:\\${key}' Value Allow"
ConvertTo-Json @{ machine = (Get-ItemProperty 'HKLM:\\${key}' -ErrorAction SilentlyContinue).Value } -Compress`
    : `foreach ($k in 'HKCU:\\${key}', 'HKCU:\\${key}\\NonPackaged') { if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }; Set-ItemProperty $k Value Allow }
ConvertTo-Json @{ machine = (Get-ItemProperty 'HKLM:\\${key}' -ErrorAction SilentlyContinue).Value } -Compress`, { timeout: 120000, what: 'Wi-Fi' });
  return { machine: r.machine || null };
}


// caméra autorisée pour ce compte aux applications de bureau (QR code Wi-Fi), sans droits administrateur
async function allowCamera() {
  const key = 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam';
  await runWinrt(`foreach ($k in '${key}', '${key}\\NonPackaged') { if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }; Set-ItemProperty $k Value Allow }
ConvertTo-Json @{ ok = $true } -Compress`, { what: 'Caméra' });
}

module.exports = { status, connect, disconnect, forget, radioOn, allowLocation, allowCamera };
