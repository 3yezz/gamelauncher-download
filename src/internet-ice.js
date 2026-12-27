const { isIP, BlockList } = require('node:net');

// Adresses utilisables hors du réseau local. Le type ICE "host" peut aussi
// désigner l'adresse publique extraite d'un candidat Teredo de la console.
const special = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.168.0.0',16], ['192.0.0.0',24],
  ['192.0.2.0',24], ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24],
  ['224.0.0.0',3],
]) special.addSubnet(ip, bits);

function usable(candidate) {
  const fields = candidate.trim().split(/\s+/);
  const ip = fields[4], port = Number(fields[5]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (isIP(ip) === 4) return !special.check(ip);
  return isIP(ip) === 6 && /^[23]/i.test(ip) && !/^2001:0?db8:/i.test(ip);
}

function internetOnly(list) {
  return list.filter(c => usable(c.candidate));
}
function internetSdp(sdp) {
  return sdp.split('\n').filter(line => !line.startsWith('a=candidate:') || usable(line)).join('\n');
}
module.exports = { internetOnly, internetSdp };
