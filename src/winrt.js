// Appels à l'API de Windows (WinRT) depuis PowerShell, pour le Bluetooth (bluetooth.js) et le Wi-Fi (wifi.js).
// Le script est passé en ligne de commande (-EncodedCommand) : les fichiers de l'app sont dans app.asar, que
// PowerShell ne peut pas lire. Il rend une ligne JSON ; ses erreurs sont rendues en JSON { error }.
const { execFile } = require('child_process');

const COMMON = String.raw`
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$asTask = $ext | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1' } | Select-Object -First 1
$asTaskAction = $ext | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
function AwaitAction($op) { $task = $asTaskAction.Invoke($null, @($op)); $task.Wait(-1) | Out-Null }
[void][Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType = WindowsRuntime]
function RadioOf($kind) { @(Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])) | Where-Object { "$($_.Kind)" -eq $kind } | Select-Object -First 1 }
`;

// texte de l'utilisateur (nom de réseau, mot de passe…) mis dans le script sans risque : décodé depuis du base64
const psString = (s) => `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(String(s), 'utf8').toString('base64')}')))`;

function run(body, { timeout = 60000, what = 'Windows' } = {}) {
  const script = `try {\n${COMMON}\n${body}\n} catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; ConvertTo-Json @{ error = $e.Message } -Compress }`;
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((ok, ko) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
    { windowsHide: true, timeout, maxBuffer: 1 << 20 }, (e, out, err) => {
      if (e) return ko(new Error(String(err || e.message).trim().split(/\r?\n/)[0] || `${what} indisponible`));
      let r;
      try { r = JSON.parse(String(out).trim().split(/\r?\n/).pop()); } catch { return ko(new Error(`Réponse illisible (${what})`)); }
      if (r && r.error) return ko(new Error(String(r.error).trim()));
      ok(r);
    }));
}

module.exports = { run, psString };
