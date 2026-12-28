// Manettes sans fil (Windows) : recherche, appairage et oubli d'appareils Bluetooth par l'API de Windows
// (Windows.Devices.Enumeration, WinRT), appelée depuis PowerShell (winrt.js).
const { run: runWinrt } = require('./winrt');

const PRELUDE = String.raw`
[void][Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$DI = [Windows.Devices.Enumeration.DeviceInformation]
function BtRadio { RadioOf 'Bluetooth' }
function Device($id) { Await ($DI::CreateFromIdAsync($id)) ($DI) }
`;
// Bluetooth classique et Bluetooth basse consommation (manettes Xbox récentes)
const PROTO = '(System.Devices.Aep.ProtocolId:="{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}" OR System.Devices.Aep.ProtocolId:="{bb7bb05e-5972-42b5-94fc-76eaa7084d49}")';

const SCAN = String.raw`
$r = @{ radio = 'none'; found = @(); paired = @() }
try { $bt = BtRadio; if ($bt) { $r.radio = "$($bt.State)" } } catch {}
$props = [string[]]@('System.Devices.Aep.IsConnected')
function Find($paired) {
  $q = '${PROTO} AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#' + $paired
  foreach ($d in (Await ($DI::FindAllAsync($q, $props, [Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)) ([Windows.Devices.Enumeration.DeviceInformationCollection]))) {
    if ($d.Name) { @{ id = $d.Id; name = $d.Name; connected = [bool]$d.Properties['System.Devices.Aep.IsConnected'] } }
  }
}
if ($r.radio -ne 'none') { $r.found = @(Find 'False'); $r.paired = @(Find 'True') }
ConvertTo-Json $r -Compress -Depth 3
`;

const run = (body, timeout = 60000) => runWinrt(PRELUDE + body, { timeout, what: 'Bluetooth' });
// identifiant d'appareil Windows (Bluetooth#Bluetooth00:11:22:33:44:55-66:77:88:99:aa:bb…), mis entre apostrophes
function quoted(id) {
  if (typeof id !== 'string' || id.length > 300 || !/^[\w#:.&{}\-]+$/.test(id)) throw new Error('Appareil inconnu');
  return `'${id}'`;
}
const PAD = /manette|controller|gamepad|xbox|dualsense|dualshock|wireless\s*controller|pro\s*controller|joy-?con|8bitdo|stadia|luna/i;
const tag = (list) => (Array.isArray(list) ? list : list ? [list] : []).map((d) => ({ ...d, pad: PAD.test(d.name) }))
  .sort((a, b) => b.pad - a.pad || a.name.localeCompare(b.name));

// { radio: 'On' | 'Off' | 'Disabled' | 'none', found: [...], paired: [...] } ; appareil : { id, name, connected, pad }
async function scan() {
  const r = await run(SCAN);
  return { radio: r.radio, found: tag(r.found), paired: tag(r.paired) };
}
// appairage simple : Windows affiche lui-même une confirmation si l'appareil en demande une
async function pair(id) {
  const r = await run(`$d = Device ${quoted(id)}; $res = Await ($d.Pairing.PairAsync()) ([Windows.Devices.Enumeration.DevicePairingResult]); ConvertTo-Json @{ status = "$($res.Status)" } -Compress`, 90000);
  return { ok: r.status === 'Paired' || r.status === 'AlreadyPaired', status: r.status };
}
async function unpair(id) {
  const r = await run(`$d = Device ${quoted(id)}; $res = Await ($d.Pairing.UnpairAsync()) ([Windows.Devices.Enumeration.DeviceUnpairingResult]); ConvertTo-Json @{ status = "$($res.Status)" } -Compress`);
  return { ok: r.status === 'Unpaired' || r.status === 'AlreadyUnpaired', status: r.status };
}
// active le Bluetooth coupé dans Windows
async function radioOn() {
  const r = await run(String.raw`$a = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]); $bt = BtRadio
if (-not $bt) { ConvertTo-Json @{ status = 'none' } -Compress; return }
$s = Await ($bt.SetStateAsync([Windows.Devices.Radios.RadioState]::On)) ([Windows.Devices.Radios.RadioAccessStatus]); ConvertTo-Json @{ status = "$s" } -Compress`);
  return { ok: r.status === 'Allowed', status: r.status };
}

module.exports = { scan, pair, unpair, radioOn };
