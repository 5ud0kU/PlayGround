/* Player actions: procurement, RIR requests, BGP, DNS, contracts and finance. */
import { S, W, addLog, monthlyRevenue, monthlyOpex, site, device, playerAsn, recomputeOrg, DIFF } from './sim/state.js';
import { HARDWARE, SERVICE_TYPES, SERVICE_FEATURES, INSTITUTIONS, RIRS, TLDS, TLD, RFCS } from './data/catalog.js';
import { CITY, IXP, IXPS, NETWORKS } from './data/world.js';
import { createZone, addRecord, deleteRecord, enableDnssec, ensureDnsState, serviceIp, bumpSerial, zoneHealth } from './sim/dns.js';
import { createSession, recomputeVisibility, announcePrefix, withdrawPrefix, peerIp } from './sim/bgp.js';
import { uid, ipToInt, intToIp, randPublicPrefix, haversine, geoLatency, fmtMoney, clamp, validDomain, fmtDate, pick, mulberry32 } from './lib/util.js';
import { toast } from './lib/bus.js';

const fail = (err) => ({ ok: false, err });
const ok = (msg = 'Done', extra = {}) => ({ ok: true, msg, ...extra });
const ledger = (desc, amount, cat = 'capex') => {
  S.finance.ledger.unshift({ t: S.clock.t, desc, amount, cat });
  if (S.finance.ledger.length > 300) S.finance.ledger.pop();
  if (amount < 0) S.stats.capex += -amount;
};

function charge(n, desc, cat = 'capex') {
  S.cash -= n;
  ledger(desc, -n, cat);
}

export const TRANSIT_PRODUCTS = [
  { gbps: 0.5, label: '500 Mbps', setup: 0 },
  { gbps: 1, label: '1 Gbps', setup: 0 },
  { gbps: 10, label: '10 Gbps', setup: 900 },
  { gbps: 100, label: '100 Gbps', setup: 6500 },
  { gbps: 400, label: '400 Gbps', setup: 22000 },
];

export function transitMonthly(gbps, regionCost = 1) {
  const table = { 0.5: 180, 1: 340, 10: 2400, 100: 16800, 400: 49000 };
  return Math.round((table[gbps] || gbps * 430) * regionCost);
}

export function transitOptions(siteId) {
  const s = site(siteId);
  if (!s) return [];
  const c = CITY[s.city];
  const pool = W.asns.filter(a => a.curated && (a.tier === 1 || a.tier === 2) && (a.kind === 'transit' || a.kind === 'isp' || a.kind === 'cloud'));
  const scored = pool.map(a => {
    const ac = CITY[a.city];
    const km = ac ? haversine(c, ac) : 3000;
    return { ...a, distance: Math.round(km), latency: +(geoLatency(c, ac || c) + 1).toFixed(1), priceMul: a.tier === 1 ? 1.15 : 0.92 };
  }).sort((a, b) => a.distance - b.distance).slice(0, 10);
  return scored;
}

/* ---------------- Facilities & hardware ---------------- */

export function buySite({ cityId, kind = 'edge', racks = 8, powerKw = 16 }) {
  const c = CITY[cityId];
  if (!c) return fail('Unknown city');
  const regionCost = c.cost;
  const rentBase = kind === 'dc' ? 9500 : kind === 'ixp' ? 7200 : 4200;
  const rent = Math.round(rentBase * regionCost * (racks / 8) * 1);
  const deposit = rent * 3;
  if (S.cash < deposit) return fail(`Need ${fmtMoney(deposit)} for three months' deposit`);
  charge(deposit, `Site deposit — ${c.name}`, 'facility');
  const id = 'site-' + cityId + (S.sites.some(s => s.id === 'site-' + cityId) ? '-' + Math.random().toString(36).slice(2, 5) : '');
  S.sites.push({
    id, name: `${c.name} ${kind === 'dc' ? 'Data Center' : kind === 'ixp' ? 'IXP PoP' : 'Edge'}`, city: cityId, region: c.region,
    lat: c.lat + (Math.random() - .5) * .04, lon: c.lon + (Math.random() - .5) * .04, type: kind,
    racks, powerKw, rent, staff: kind === 'dc' ? 2 : 1, status: 'online', since: S.clock.t,
    address: `${c.name}, ${c.country}`, tier: S.sites.length + 1, buildTicks: 0,
  });
  addLog('ok', `Leased ${racks} racks / ${powerKw} kW at ${c.name} — ${fmtMoney(rent)}/mo`, 'infra');
  return ok('Site operational', { siteId: id });
}

export function buyDevice({ modelId, siteId, name, qty = 1 }) {
  const hw = HARDWARE[modelId];
  const s = site(siteId);
  if (!hw || !s) return fail('Invalid model or site');
  const total = hw.price * qty;
  if (S.cash < total) return fail(`Need ${fmtMoney(total)}`);
  const usedRu = S.devices.filter(d => d.siteId === siteId).reduce((a, d) => a + (HARDWARE[d.model]?.ru || 0), 0);
  const usedKw = S.devices.filter(d => d.siteId === siteId).reduce((a, d) => a + (HARDWARE[d.model]?.power || 0), 0) / 1000;
  if (usedRu + hw.ru * qty > s.racks * 2) return fail('Not enough rack units at this site');
  if (usedKw + hw.power * qty / 1000 > s.powerKw) return fail('Not enough power capacity at this site');
  charge(total, `Hardware — ${hw.name} ×${qty}`, 'hardware');
  const prefix = { router: 'core', switch: 'sw', server: 'srv', dns: 'dns', security: 'sec', storage: 'cache', optical: 'dwdm', access: 'olt' }[hw.cat] || 'dev';
  const ids = [];
  for (let i = 0; i < qty; i++) {
    let n = name || `${prefix}-${CITY[s.city]?.id || 'pop'}-${String(S.devices.filter(d => d.siteId === siteId).length + i + 1).padStart(2, '0')}`;
    if (S.devices.some(d => d.id === n)) n = n + '-' + Math.random().toString(36).slice(2, 4);
    S.devices.push({
      id: n, siteId, name: n, model: modelId, cat: hw.cat, role: hw.role, os: hw.cat === 'router' ? 'Junos' : hw.cat === 'switch' ? 'EOS' : 'Linux',
      status: 'online', health: 100, temp: 30 + Math.random() * 14, ru: hw.ru, bought: S.clock.t, warranty: 36, firmware: 'latest', config: {},
    });
    ids.push(n);
  }
  addLog('ok', `Installed ${hw.name} ×${qty} at ${s.name}`, 'infra');
  return ok('Hardware installed', { deviceIds: ids });
}

export function decommissionDevice(deviceId) {
  const d = device(deviceId);
  if (!d) return fail('Device not found');
  const used = S.services.filter(x => (x.deviceIds || []).includes(deviceId));
  if (used.length) return fail('Device is in use by a service');
  S.devices = S.devices.filter(x => x.id !== deviceId);
  const salvage = Math.round((HARDWARE[d.model]?.price || 0) * 0.12);
  S.cash += salvage;
  ledger(`Asset disposal — ${d.name}`, salvage, 'disposal');
  return ok('Device decommissioned');
}

/* ---------------- Connectivity ---------------- */

export function buyTransit({ siteId, providerAsn, gbps = 1 }) {
  const s = site(siteId);
  const provider = W.byAsn.get(providerAsn);
  if (!s || !provider) return fail('Invalid site or provider');
  const prod = TRANSIT_PRODUCTS.find(p => p.gbps === gbps) || TRANSIT_PRODUCTS[1];
  const c = CITY[s.city];
  const cost = transitMonthly(gbps, c.cost);
  const setup = prod.setup;
  if (S.cash < setup) return fail(`Need ${fmtMoney(setup)} for activation`);
  charge(setup, `Transit activation — ${provider.name}`, 'connectivity');
  const id = uid('link');
  S.links.push({
    id, name: `${provider.name} · ${prod.label} transit`, kind: 'transit', a: siteId, b: null,
    peerAsn: provider.asn, peerName: provider.name, capacity: gbps, latency: +(geoLatency(c, CITY[provider.city] || c) + 1).toFixed(1),
    cost, status: 'up', utilization: 0, builtAt: S.clock.t, providerCity: CITY[provider.city]?.name || '—',
    commit: gbps, v4: true, v6: true, setup,
  });
  addLog('ok', `Activated ${prod.label} transit from ${provider.name} (AS${provider.asn})`, 'connectivity');
  return ok('Transit circuit activated', { linkId: id });
}

export function buyFiber({ a, b, gbps = 10 }) {
  const sa = site(a), sb = site(b);
  if (!sa || !sb || a === b) return fail('Select two different sites');
  if (S.links.some(l => l.kind === 'fiber' && ((l.a === a && l.b === b) || (l.a === b && l.b === a)))) return fail('Fibre route already exists between these sites');
  const cA = CITY[sa.city], cB = CITY[sb.city];
  const km = haversine(cA, cB);
  const cost = Math.round((km * 0.55 + gbps * 340) * (1 + Math.random() * 0.1));
  const setup = Math.round(cost * 0.7);
  if (S.cash < setup) return fail(`Need ${fmtMoney(setup)} construction deposit`);
  charge(setup, `Fibre route build — ${sa.name} ↔ ${sb.name}`, 'connectivity');
  const id = uid('link');
  S.links.push({
    id, name: `${sa.name} ↔ ${sb.name} · ${gbps}G`, kind: 'fiber', a, b, peerAsn: null, peerName: null,
    capacity: gbps, latency: +(km / 200 * 1.3 + 1.2).toFixed(1), cost, status: 'up', utilization: 0,
    builtAt: S.clock.t, commit: gbps, km: Math.round(km), v4: true, v6: true,
  });
  addLog('ok', `Lit ${gbps}G fibre between ${sa.name} and ${sb.name} (${Math.round(km)} km)`, 'connectivity');
  return ok('Fibre route lit', { linkId: id });
}

export function leaseSubsea({ a, b, gbps = 100, cableId = null }) {
  const sa = site(a), sb = site(b);
  if (!sa || !sb || a === b) return fail('Select two different landing sites');
  if (sa.region === sb.region && Math.abs(sa.lat - sb.lat) < 8) return fail('Subsea capacity is for intercontinental routes');
  const cable = cableId ? W.cables.find(c => c.id === cableId) : W.cables[Math.floor(Math.random() * W.cables.length)];
  const monthly = Math.round(gbps * (cable?.id ? 1180 : 900));
  const setup = Math.round(monthly * 1.4);
  if (S.cash < setup) return fail(`Need ${fmtMoney(setup)} for capacity activation`);
  charge(setup, `Subsea capacity — ${cable?.name || 'consortium'} ${gbps}G`, 'connectivity');
  const id = uid('link');
  S.links.push({
    id, name: `${cable?.name || 'Subsea'} · ${gbps}G IRU`, kind: 'subsea', a, b, peerAsn: null, peerName: null,
    capacity: gbps, latency: +(haversine(CITY[sa.city], CITY[sb.city]) / 200 * 1.55 + 3).toFixed(1),
    cost: monthly, status: 'up', utilization: 0, builtAt: S.clock.t, cableId: cable?.id, commit: gbps, v4: true, v6: true,
  });
  addLog('ok', `Leased ${gbps}G on ${cable?.name || 'a subsea system'} between ${sa.name} and ${sb.name}`, 'connectivity');
  return ok('Subsea capacity activated', { linkId: id });
}

export function upgradeLink(linkId, factor = 2) {
  const l = S.links.find(x => x.id === linkId);
  if (!l) return fail('Link not found');
  const add = Math.round(l.capacity * (factor - 1));
  const cost = Math.round(add * (l.kind === 'transit' ? 140 : l.kind === 'subsea' ? 950 : 320));
  if (S.cash < cost) return fail(`Need ${fmtMoney(cost)} for capacity upgrade`);
  charge(cost, `Capacity upgrade — ${l.name}`, 'connectivity');
  l.capacity *= factor;
  l.cost = Math.round(l.cost * (l.kind === 'transit' ? 1.55 : 1.4));
  l.congested = false;
  addLog('ok', `Upgraded ${l.name} to ${l.capacity} Gbps`, 'connectivity');
  return ok('Circuit upgraded');
}

export function cancelLink(linkId) {
  const l = S.links.find(x => x.id === linkId);
  if (!l) return fail('Link not found');
  const sessions = S.bgp.sessions.filter(s => s.linkId === linkId && !s.shutdown);
  if (sessions.length) return fail('Shut down BGP sessions on this circuit first');
  S.links = S.links.filter(x => x.id !== linkId);
  const fee = Math.round(l.cost * 0.5);
  S.cash -= fee;
  ledger(`Early termination — ${l.name}`, -fee, 'connectivity');
  addLog('warn', `Terminated circuit ${l.name}`, 'connectivity');
  return ok('Circuit terminated');
}

/* ---------------- IXP & peering ---------------- */

export function joinIxp({ ixpId, siteId, portGbps = 10 }) {
  const ix = IXP[ixpId]; const s = site(siteId);
  if (!ix || !s) return fail('Invalid IXP or site');
  const ixCity = CITY[ix.city];
  const distance = haversine(CITY[s.city], ixCity);
  if (distance > 60) return fail(`Site must be in ${ixCity.name} to connect to ${ix.name}`);
  if (S.ixp.some(x => x.ixpId === ixpId)) return fail('Already a member of this IXP');
  if (S.cash < ix.join) return fail(`Need ${fmtMoney(ix.join)} joining fee`);
  charge(ix.join, `IXP joining fee — ${ix.name}`, 'peering');
  const portCost = portGbps >= 100 ? ix.port100 : ix.port10;
  S.ixp.push({
    id: uid('ixp-member'), ixpId, ixpName: ix.name, siteId, portGbps, cost: portCost,
    joined: S.clock.t, status: 'active', peers: [],
  });
  const id = uid('link');
  S.links.push({
    id, name: `${ix.name} · ${portGbps}G peering port`, kind: 'ixp', a: siteId, b: null, ixpId,
    peerAsn: null, peerName: ix.name, capacity: portGbps, latency: 0.7, cost: portCost,
    status: 'up', utilization: 0, builtAt: S.clock.t, commit: portGbps, v4: true, v6: true,
  });
  addLog('ok', `Joined ${ix.name} at ${portGbps}G — ${fmtMoney(portCost)}/mo`, 'peering');
  return ok(`Joined ${ix.name}`, { linkId: id });
}

export function canPeer(peerAsn) {
  const peer = W.byAsn.get(peerAsn);
  if (!peer) return { ok: false, reason: 'Unknown network' };
  const est = S.bgp.sessions.filter(s => s.state === 'Established').length;
  const size = S.services.reduce((a, x) => a + x.customers, 0);
  const score = S.org.reputation * 1.1 + size / 2500 + est * 2 + (S.ixp.length * 3);
  const need = peer.tier === 1 ? 95 : peer.kind === 'content' || peer.kind === 'cdn' ? 55 : 18;
  if (peer.kind === 'content' || peer.kind === 'cdn' || peer.tier === 1) {
    if (score < need) return { ok: false, reason: `${peer.name} requires a larger traffic ratio and reputation (score ${score.toFixed(0)}/${need})`, paid: true };
  }
  return { ok: true, paid: false, score };
}

export function addBgpSession({ peerAsn, kind = 'peer', ixpId = null, siteId, linkId = null }) {
  if (!S.asn) return fail('Obtain an ASN before configuring BGP');
  const s = site(siteId);
  if (!s) return fail('Select a site');
  if (!S.devices.some(d => d.siteId === siteId && d.cat === 'router' && d.status === 'online')) return fail('No operational router at this site');
  if (!S.allocations.some(a => a.source === 'rir')) return fail('A provider-independent prefix is required');
  if (S.bgp.sessions.some(x => x.peerAsn === peerAsn && !x.shutdown)) return fail('Session to this peer already exists');
  if (kind === 'peer') {
    const p = canPeer(peerAsn);
    if (!p.ok) return fail(p.reason);
    if (!ixpId && !S.links.some(l => l.kind === 'fiber' && (l.a === siteId || l.b === siteId))) return fail('Peer must be reached over an IXP or private interconnect');
  }
  if (kind === 'transit') {
    if (!S.links.some(l => l.kind === 'transit' && l.peerAsn === peerAsn && l.status !== 'down')) return fail('Order a transit circuit from this provider first');
  }
  const ses = createSession({ peerAsn, kind, ixpId, siteId, linkId });
  addLog('info', `Configured BGP neighbor AS${peerAsn} (${ses.peerName}) as ${kind}`, 'bgp');
  return ok('BGP session configured — negotiating', { sessionId: ses.id });
}

export function shutdownSession(id) {
  const s = S.bgp.sessions.find(x => x.id === id);
  if (!s) return fail('Session not found');
  s.shutdown = true; s.state = 'Idle';
  addLog('warn', `BGP session ${s.peerName} administratively shut down`, 'bgp');
  recomputeVisibility();
  return ok('Session shut down');
}

export function resetSession(id) {
  const s = S.bgp.sessions.find(x => x.id === id);
  if (!s) return fail('Session not found');
  s.shutdown = false; s.state = 'Active'; s.stateTicks = 0;
  addLog('info', `BGP session ${s.peerName} reset`, 'bgp');
  return ok('Session reset');
}

export function deleteSession(id) {
  const s = S.bgp.sessions.find(x => x.id === id);
  if (!s) return fail('Session not found');
  S.bgp.sessions = S.bgp.sessions.filter(x => x.id !== id);
  recomputeVisibility();
  return ok('Session removed');
}

export function toggleLeakFilters(id) {
  const s = S.bgp.sessions.find(x => x.id === id);
  if (!s) return fail('Session not found');
  s.leaking = false;
  s.prefixesRecv = Math.min(s.prefixesRecv, s.importPolicy.maxPrefix);
  s.prefixesAcc = s.prefixesRecv;
  addLog('ok', `Applied strict inbound prefix filters on ${s.peerName}`, 'bgp');
  return ok('Filters applied — leak contained');
}

/* ---------------- RIR / addressing ---------------- */

export function requestAsn({ rirId, justification = '' }) {
  if (S.asn) return fail('An ASN is already assigned');
  const rir = RIRS.find(r => r.id === rirId);
  if (!rir) return fail('Select a RIR');
  if (justification.trim().length < 8) return fail('Provide a multi-homing justification (minimum 8 characters)');
  const fee = 550;
  if (S.cash < fee) return fail(`Need ${fmtMoney(fee)}`);
  /* deterministic unique 4-byte ASN */
  let asn;
  let guard = 0;
  do { asn = 197000 + Math.floor(Math.random() * 220000); guard++; } while (W.byAsn.has(asn) && guard < 50);
  charge(fee, `ASN assignment fee — ${rir.name}`, 'rir');
  S.asn = { number: asn, name: S.org.name, rir: rirId, allocatedAt: S.clock.t, fourByte: true, registryStatus: 'assigned' };
  S.governance.rirMember = rirId;
  S.allocsFee = (S.allocsFee || 0) + rir.fee;
  addLog('ok', `${rir.name} assigned AS${asn} to ${S.org.name}`, 'rir');
  toast('ASN assigned', `AS${asn} · ${rir.name}`, 'success');
  return ok(`AS${asn} assigned`, { asn });
}

export const ALLOC_SIZES = {
  v4: [{ bits: 24, label: '/24 · 256 addresses', fee: 550, setup: 0 }, { bits: 23, label: '/23 · 512 addresses', fee: 900, setup: 0 }, { bits: 22, label: '/22 · 1,024 addresses', fee: 1300, setup: 0 }, { bits: 20, label: '/20 · 4,096 addresses', fee: 2600, setup: 500 }],
  v6: [{ bits: 48, label: '/48 · 65k /64s', fee: 0, setup: 0 }, { bits: 44, label: '/44 · 1M /64s', fee: 250, setup: 0 }, { bits: 40, label: '/40 · 16M /64s', fee: 500, setup: 0 }, { bits: 32, label: '/32 · global block', fee: 1200, setup: 300 }],
};

export function requestAllocation({ rirId, siteId, version = 4, bits = 22, purpose = 'Network infrastructure' }) {
  const rir = RIRS.find(r => r.id === rirId);
  if (!rir) return fail('Select a RIR');
  if (!S.asn) return fail('An ASN is required for provider-independent space');
  const size = ALLOC_SIZES[version === 6 ? 'v6' : 'v4'].find(x => x.bits === bits);
  if (!size) return fail('Invalid allocation size');
  const total = size.fee + size.setup;
  if (S.cash < total) return fail(`Need ${fmtMoney(total)}`);
  let prefix;
  let guard = 0;
  if (version === 6) {
    prefix = `2001:${(0xdb8 + Math.floor(Math.random() * 0x100)).toString(16)}:${Math.floor(Math.random() * 0xffff).toString(16)}::/${bits}`;
  } else {
    const firsts = { arin: [23, 45, 63, 66, 104, 173], ripencc: [31, 37, 46, 62, 79, 80, 89, 91, 185, 193, 194], apnic: [27, 36, 43, 49, 58, 103, 110, 114, 116, 118, 119, 120, 121, 122, 123, 124, 125, 126, 202, 203, 210, 211, 218, 220, 221, 222, 223], lacnic: [131, 138, 152, 168, 170, 177, 179, 181, 186, 187, 189, 190, 191, 200], afrinic: [41, 102, 105, 154, 196, 197] }[rirId] || [45];
    const a = firsts[Math.floor(Math.random() * firsts.length)];
    let candidate;
    do {
      const rng = Math.random;
      const b = Math.floor(rng() * 256), c = Math.floor(rng() * 256), d = Math.floor(rng() * 256);
      candidate = `${a}.${b}.${c}.${d}/${bits}`;
      const network = ipToInt(candidate.split('/')[0]) & (0xFFFFFFFF << (32 - bits));
      if (!S.allocations.some(x => x.version === 4 && (ipToInt(x.prefix) & (0xFFFFFFFF << (32 - bits))) === (network >>> 0))) break;
      guard++;
    } while (guard < 100);
    prefix = candidate;
  }
  charge(total, `RIR allocation — ${prefix} (${rir.name})`, 'rir');
  const alloc = {
    id: uid('alloc'), prefix, bits, version, source: 'rir', rir: rirId, siteId,
    purpose, createdAt: S.clock.t, annualFee: size.fee, portable: true, roa: false,
  };
  S.allocations.push(alloc);
  S.allocsFee = (S.allocsFee || 0) + size.fee;
  addLog('ok', `${rir.name} allocated ${prefix} (${version === 6 ? 'IPv6' : 'IPv4'})`, 'rir');
  toast('Address allocation approved', prefix, 'success');
  return ok(`${prefix} allocated`, { allocation: alloc });
}

export function createRoa(allocId) {
  const a = S.allocations.find(x => x.id === allocId);
  if (!a) return fail('Allocation not found');
  if (!S.asn) return fail('ASN required');
  a.roa = { asn: S.asn.number, maxLength: a.version === 4 ? Math.min(24, a.bits + 2) : a.bits, created: S.clock.t };
  const ann = S.bgp.announced.find(x => x.prefix === a.prefix);
  if (ann) ann.roa = true;
  addLog('ok', `Published ROA for ${a.prefix} (origin AS${S.asn.number})`, 'rpki');
  return ok('ROA published');
}

export function enableRpki() {
  S.bgp.settings.rpki = true;
  for (const s of S.bgp.sessions) s.importPolicy.rpki = true;
  addLog('ok', 'RPKI origin validation enabled on all eBGP sessions', 'rpki');
  return ok('RPKI ROV enabled');
}

/* ---------------- DNS / domains ---------------- */

export function registerDomain({ name, tld, siteId, dnssec = false }) {
  ensureDnsState();
  const full = `${name}.${tld}`.toLowerCase();
  if (!validDomain(full)) return fail('Invalid domain name');
  if (S.domains.some(d => d.name === full)) return fail('You already manage this domain');
  if (['google.com', 'cloudflare.com', 'example.com', 'apple.com', 'microsoft.com'].includes(full)) return fail('Domain is registered to another organization');
  const t = TLD[tld] || TLD.com;
  const cost = t.price + (dnssec ? 35 : 0);
  if (S.cash < cost) return fail(`Need ${fmtMoney(cost)}`);
  charge(cost, `Domain registration — ${full} (1 year)`, 'registry');
  const dom = createZone(full, tld, { siteId, dnssec, ip: undefined });
  S.domains.push(dom);
  addLog('ok', `Registered ${full} via ${dom.registrar} · ${t.registry}`, 'dns');
  toast('Domain registered', `${full} · ${fmtMoney(cost)}/year`, 'success');
  return ok(`${full} registered`, { domainId: dom.id });
}

export function attachDomain(serviceId, domainId, enableTls = true) {
  const svc = S.services.find(x => x.id === serviceId);
  const dom = S.domains.find(x => x.id === domainId);
  if (!svc || !dom) return fail('Invalid service or domain');
  svc.domain = dom.name;
  if (enableTls && !svc.features.includes('tls')) svc.features.push('tls');
  const ip = serviceIp(svc);
  const apex = dom.zone.records.find(r => r.name === '@' && r.type === 'A');
  if (apex) apex.value = ip; else addRecord(dom, { name: '@', type: 'A', value: ip, ttl: 300 });
  const www = dom.zone.records.find(r => r.name === 'www' && r.type === 'CNAME');
  if (!www) addRecord(dom, { name: 'www', type: 'CNAME', value: dom.name + '.', ttl: 300 });
  bumpSerial(dom);
  addLog('ok', `Bound ${dom.name} to ${svc.name} (${ip})`, 'dns');
  return ok('Domain attached');
}

export function toggleDomainDnssec(id) {
  const d = S.domains.find(x => x.id === id);
  if (!d) return fail('Domain not found');
  if (!S.devices.some(x => x.cat === 'dns' && x.status === 'online')) return fail('DNSSEC signing requires an online DNS appliance');
  d.dnssec = !d.dnssec;
  if (d.dnssec) enableDnssec(d);
  addLog('info', `${d.name} DNSSEC ${d.dnssec ? 'enabled' : 'disabled'}`, 'dns');
  return ok(`DNSSEC ${d.dnssec ? 'enabled' : 'disabled'}`);
}

export function toggleAutoRenew(id) {
  const d = S.domains.find(x => x.id === id);
  if (!d) return fail('Domain not found');
  d.autoRenew = !d.autoRenew;
  return ok(`Auto-renew ${d.autoRenew ? 'enabled' : 'disabled'}`);
}

export function addDnsRecord(domainId, rec) {
  const d = S.domains.find(x => x.id === domainId);
  if (!d) return fail('Domain not found');
  if (!rec.value) return fail('Record value is required');
  addRecord(d, rec);
  addLog('info', `Added ${rec.type} record for ${rec.name}.${d.name}`, 'dns');
  return ok('Record added');
}
export function removeDnsRecord(domainId, recordId) {
  const d = S.domains.find(x => x.id === domainId);
  if (!d) return fail('Domain not found');
  deleteRecord(d, recordId);
  return ok('Record removed');
}

export function requestReverseZone(allocId) {
  ensureDnsState();
  const a = S.allocations.find(x => x.id === allocId);
  if (!a) return fail('Allocation not found');
  if (a.version !== 4) return fail('Reverse delegation is available for IPv4 allocations');
  const octets = a.prefix.split('/')[0].split('.').slice(0, 3).reverse().join('.');
  const name = `${octets}.in-addr.arpa`;
  if (S.domains.some(d => d.name === name)) return fail('Reverse zone already exists');
  const dom = createZone(name, 'arpa', { siteId: a.siteId });
  dom.reverse = true;
  dom.zone.records = dom.zone.records.filter(r => r.type === 'SOA' || r.type === 'NS');
  for (const svc of S.services.filter(s => s.siteId === a.siteId)) {
    addRecord(dom, { name: serviceIp(svc).split('.').pop(), type: 'PTR', value: `${svc.domain || svc.name.replace(/\s+/g, '-').toLowerCase()}.`, ttl: 300 });
  }
  S.domains.push(dom);
  addLog('ok', `Reverse zone ${name} delegated by the RIR`, 'dns');
  return ok('Reverse zone created');
}

/* ---------------- Services & contracts ---------------- */

export function createService({ type, name, siteId, deviceIds = [], features = [], price = 1, domainId = null }) {
  const t = SERVICE_TYPES[type];
  const s = site(siteId);
  if (!t || !s) return fail('Invalid service type or site');
  if (name.trim().length < 2) return fail('Service name is too short');
  if (t.need.includes('bgp') && !S.asn) return fail('IP transit sales require an ASN and BGP');
  if (t.need.includes('server') && !deviceIds.length) return fail('Select at least one compute server');
  if (t.need.includes('dns') && !deviceIds.length) return fail('Select a DNS appliance');
  if (t.need.includes('storage') && !deviceIds.length) return fail('Select a cache / storage node');
  const chosen = deviceIds.map(id => device(id)).filter(Boolean);
  if (t.need.includes('server') && !chosen.some(d => d.cat === 'server')) return fail('Selected device is not a compute server');
  if (t.need.includes('dns') && !chosen.some(d => d.cat === 'dns')) return fail('Selected device is not a DNS appliance');
  if (t.need.includes('storage') && !chosen.some(d => d.cat === 'storage')) return fail('Selected device is not a cache node');
  if (chosen.some(d => d.status !== 'online')) return fail('All selected hardware must be online');
  const id = uid('svc');
  const svc = {
    id, name: name.trim(), type, siteId, deviceIds,
    customers: type === 'transit' ? 0 : type === 'cdn' ? 0.2 : type === 'cloud' ? 12 : type === 'colo' ? 1 : type === 'dns' ? 40 : type === 'streaming' ? 60 : 220,
    price, features: [...features], status: 'active', created: S.clock.t,
    domain: null, served: 1, nps: 40, incidents: 0, slaMet: 1,
  };
  if (domainId) {
    const d = S.domains.find(x => x.id === domainId);
    if (d) { svc.domain = d.name; if (!svc.features.includes('tls')) svc.features.push('tls'); const ip = serviceIp(svc); addRecord(d, { name: '@', type: 'A', value: ip, ttl: 300 }); }
  }
  S.services.push(svc);
  addLog('ok', `Launched ${t.name} service “${svc.name}” at ${s.name}`, 'service');
  toast('Service launched', `${svc.name} · ${t.name}`, 'success');
  return ok('Service launched', { serviceId: id });
}

export function updateService(id, patch) {
  const svc = S.services.find(x => x.id === id);
  if (!svc) return fail('Service not found');
  if (patch.price != null) svc.price = clamp(+patch.price, 0.4, 2.5);
  if (patch.features) svc.features = patch.features;
  if (patch.status) svc.status = patch.status;
  if (patch.deviceIds) svc.deviceIds = patch.deviceIds;
  if (patch.name) svc.name = patch.name;
  return ok('Service updated');
}

export function toggleFeature(serviceId, feature) {
  const svc = S.services.find(x => x.id === serviceId);
  if (!svc) return fail('Service not found');
  if (feature === 'dnssec' && !S.devices.some(d => d.cat === 'dns' && d.status === 'online')) return fail('DNSSEC requires an online DNS appliance');
  if (feature === 'waf' && !S.devices.some(d => d.model === 'firewall' && d.status === 'online')) return fail('WAF requires a firewall appliance');
  if (feature === 'cdn' && !S.devices.some(d => d.model === 'cdn-cache' && d.status === 'online')) return fail('CDN requires an edge cache node');
  if (feature === 'anycast' && S.sites.length < 2) return fail('Anycast requires at least two PoPs');
  if (feature === 'rpki' && !S.bgp.settings.rpki) return fail('Enable RPKI ROV in Routing first');
  svc.features = svc.features.includes(feature) ? svc.features.filter(f => f !== feature) : [...svc.features, feature];
  return ok(`${SERVICE_FEATURES[feature]?.name || feature} ${svc.features.includes(feature) ? 'enabled' : 'disabled'}`);
}

export function acceptContract(marketId) {
  if (!S.marketContracts) return fail('No contracts available');
  const c = S.marketContracts.find(x => x.id === marketId);
  if (!c) return fail('Contract no longer available');
  if (c.req.regions > (S.network?.regions || 1)) return fail(`Contract requires presence in ${c.req.regions} regions`);
  if (c.req.latency < (S.network?.latency || 99)) return fail(`Contract requires ≤ ${c.req.latency} ms latency (current ${S.network?.latency || '—'} ms)`);
  if (c.req.ddos && !S.devices.some(d => d.model === 'scrubber' && d.status === 'online')) return fail('Contract requires DDoS mitigation capacity');
  if (c.req.dnssec && !S.domains.some(d => d.dnssec)) return fail('Contract requires DNSSEC-signed zones');
  if (c.bandwidth / 1000 > (S.network?.capacity || 0) * 0.7) return fail('Insufficient committed capacity for this contract');
  S.contracts.push({
    id: c.id, customer: c.customer, type: c.type, price: c.price, bandwidth: c.bandwidth,
    term: c.term, monthsLeft: c.term, started: S.clock.t, status: 'active',
    siteId: S.sites[0]?.id, requirements: c.req, breachHours: 0,
  });
  S.marketContracts = S.marketContracts.filter(x => x.id !== marketId);
  addLog('ok', `Signed ${c.term}-month agreement with ${c.customer} — ${fmtMoney(c.price)}/mo`, 'sales');
  toast('Contract signed', `${c.customer} · ${fmtMoney(c.price)}/mo`, 'success');
  return ok('Contract active');
}

export function cancelContract(contractId) {
  const c = S.contracts.find(x => x.id === contractId);
  if (!c) return fail('Contract not found');
  const penalty = Math.round(c.price * 1.5);
  S.cash -= penalty;
  c.status = 'cancelled';
  ledger(`Contract termination — ${c.customer}`, -penalty, 'sales');
  addLog('warn', `Terminated contract with ${c.customer} (penalty ${fmtMoney(penalty)})`, 'sales');
  return ok('Contract terminated');
}

/* ---------------- Finance ---------------- */

export function takeLoan({ principal = 200000 }) {
  if (principal < 25000 || principal > 2000000) return fail('Loan must be between $25,000 and $2,000,000');
  const apr = 0.085 + (S.finance.loans.length * 0.012);
  const r = apr / 12;
  const months = 24;
  const payment = principal * r / (1 - Math.pow(1 + r, -months));
  S.cash += principal;
  S.finance.loans.push({ id: uid('loan'), principal, balance: principal, apr, payment: Math.round(payment), name: 'Term loan', taken: S.clock.t, months });
  ledger(`Loan drawdown — ${fmtMoney(principal)} at ${(apr * 100).toFixed(1)}% APR`, principal, 'financing');
  addLog('ok', `Drew ${fmtMoney(principal)} term loan at ${(apr * 100).toFixed(1)}% APR`, 'finance');
  return ok('Loan funded');
}

export function repayLoan(id) {
  const l = S.finance.loans.find(x => x.id === id);
  if (!l) return fail('Loan not found');
  const payoff = Math.round(l.balance * 1.015);
  if (S.cash < payoff) return fail(`Need ${fmtMoney(payoff)} to repay`);
  S.cash -= payoff;
  S.finance.loans = S.finance.loans.filter(x => x.id !== id);
  ledger(`Loan repayment — ${fmtMoney(payoff)}`, -payoff, 'financing');
  return ok('Loan repaid');
}

export function setMarketing(v) {
  S.finance.marketing = clamp(Math.round(v), 0, 60000);
  return ok('Marketing budget updated');
}

/* ---------------- Institutions / governance ---------------- */

export function joinInstitution(id) {
  const inst = INSTITUTIONS[id];
  if (!inst) return fail('Unknown institution');
  if (S.governance.memberships[id]) return fail('Already a member');
  const upfront = Math.round(inst.fee * 0.25);
  if (S.cash < upfront) return fail(`Need ${fmtMoney(upfront)} for the first quarter`);
  charge(upfront, `${inst.name} membership — first quarter`, 'governance');
  S.governance.memberships[id] = true;
  S.org.reputation = clamp(S.org.reputation + 2, 0, 100);
  addLog('ok', `Joined ${inst.full}`, 'governance');
  return ok(`Joined ${inst.name}`);
}

export function leaveInstitution(id) {
  if (!S.governance.memberships[id]) return fail('Not a member');
  S.governance.memberships[id] = false;
  S.org.reputation = clamp(S.org.reputation - 1, 0, 100);
  return ok('Membership cancelled');
}

export function fundAdvocacy(amount = 25000) {
  if (S.cash < amount) return fail('Insufficient cash');
  charge(amount, 'Internet Society advocacy grant', 'governance');
  S.org.reputation = clamp(S.org.reputation + 3, 0, 100);
  addLog('ok', `Contributed ${fmtMoney(amount)} to community network development`, 'governance');
  return ok('Grant funded');
}

export function researchRfc(num) {
  const rfc = RFCS.find(r => r.num === +num);
  if (!rfc) return fail('Unknown RFC');
  if (S.governance.completedResearch?.includes(rfc.num)) return fail('Already implemented');
  if (S.governance.research?.some(r => r.num === rfc.num)) return fail('Research already in progress');
  const cost = rfc.feature ? 9000 : 4000;
  if (S.cash < cost) return fail(`Need ${fmtMoney(cost)} for engineering time`);
  charge(cost, `Protocol engineering — RFC ${rfc.num}`, 'engineering');
  S.governance.research.push({ num: rfc.num, title: rfc.title, started: S.clock.t, ends: S.clock.t + 24 * 3600e3, cost, tag: rfc.tag });
  addLog('info', `Started implementation work for RFC ${rfc.num} — ${rfc.title}`, 'engineering');
  return ok('Engineering work started');
}

export function votePolicy(id, choice) {
  if (!S.governance.votes) S.governance.votes = {};
  S.governance.votes[id] = { choice, t: S.clock.t };
  const rep = choice === 'support' ? 0.5 : 0;
  S.org.reputation = clamp(S.org.reputation + rep, 0, 100);
  return ok('Vote recorded');
}

export function accreditedRegistrar() {
  if (S.governance.registrar) return fail('Already accredited');
  if (S.cash < 18500) return fail('ICANN accreditation fee is $18,500');
  charge(18500, 'ICANN registrar accreditation', 'governance');
  S.governance.registrar = true;
  S.org.reputation = clamp(S.org.reputation + 4, 0, 100);
  addLog('ok', 'ICANN registrar accreditation granted', 'governance');
  return ok('Registrar accredited');
}

/* ---------------- Settings ---------------- */

export function setSetting(key, value) {
  S.settings[key] = value;
  if (key === 'autosave' && value) import('./sim/state.js').then(m => m.saveGame(true));
  return ok('Setting saved');
}

export function updateOrgName(name) {
  if (!name || name.trim().length < 2) return fail('Name too short');
  S.org.name = name.trim().slice(0, 34);
  if (S.asn) S.asn.name = S.org.name;
  return ok('Organization renamed');
}
