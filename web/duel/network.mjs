import { networkInterfaces } from "node:os";

// Require an explicit interface or one of this machine's assigned private IPv4
// addresses. Never pick among Wi-Fi, VPNs and virtual adapters on the user's behalf.
export function lanAddress(target, interfaces=networkInterfaces()) {
  const addresses=[];
  for (const [name,entries] of Object.entries(interfaces)) {
    for (const {address,family,internal} of entries ?? []) {
      if (internal || family!=="IPv4" || (name!==target && address!==target)) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) addresses.push(address);
    }
  }
  if (addresses.length!==1) throw Error("Choose a single local private IPv4 address or interface: npm run duel:lan -- en0");
  return addresses[0];
}

export function acceptsRequest(req,host,port,localOnly) {
  const authority=host+":"+port;
  return req.headers.host===authority &&
    (!localOnly || req.socket.remoteAddress===host) &&
    (!req.headers.origin || req.headers.origin==="http://"+authority);
}
