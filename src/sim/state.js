/* Persistent game state, initial scenario and shared selectors. */
import { CITY, IXPS, IXP, NETWORKS } from '../data/world.js';
import { HARDWARE, SERVICE_TYPES } from '../data/catalog.js';
import { generateWorld } from '../sim/world.js';
import { uid, haversine, mulberry32, fmtMoney } from '../lib/util.js';
import { emit } from '../lib/bus.js';

const KEY = 'internet-architect.save.v1';
export const START_TIME = Date.UTC(2026, 0, 5, 8, 0, 0);

export const DIFF = {
  easy: { id: 'easy', label: 'Sandbox', cash: 1250000, revMul: 1.12, costMul: 0.86, eventMul: 0.55, growthMul: 1.15, desc: 'Forgiving economics. Learn the systems.' },
  normal: { id: 'normal', label: 'Operator', cash: 750000, revMul: 1, costMul: 1, eventMul: 1, growthMul: 1, desc: 'The intended challenge. Real margins.' },
  realistic: { id: 'realistic', label: 'Hard Mode', cash: 480000, revMul: 0.94, costMul: 1.09, eventMul: 1.4, growthMul: 0.92, desc: 'Thin margins, frequent failures, no slack.' },
};

export let S = null;
export let W = null;

const defaultSettings = () => ({
  autosave: true, showCables: true, showThreats: true, showTraffic: true, showLabels: true,
  reduced: false, tutorial: true, sound: false,
});

export function newGame(profile = {}) {
  const city = CITY[profile.city] || CITY.ams;
  const diff = DIFF[profile.difficulty] || DIFF.normal;
  const seed = profile.seed || Math.floor(Math.random() * 900000) + 1000;
  const org = (profile.org || 'Nexus Networks').trim().slice(0, 34);
  const rng = mulberry32(seed);

  const siteId = 'site-' + city.id;
  const localIsp = starterIsp(city);
  const devices = [
    dev('mk-ccr2216', siteId, 'edge-' + city.id + '-01', 'core', 'COS'),
    dev('arista-7050', siteId, 'sw-' + city.id + '-01', 'switch', 'IOS-XE'),
    dev('dell-r660', siteId, 'web-' + city.id + '-01', 'server', 'RHEL 9'),
    dev('dell-r660', siteId, 'web-' + city.id + '-02', 'server', 'RHEL 9'),
    dev('dns-appliance', siteId, 'dns-' + city.id + '-01', 'dns', 'NIOS 9.0'),
  ];
  devices[0].role = 'edge';
  const site = {
    id: siteId, name: city.name + ' Edge', city: city.id, region: city.region,
    lat: city.lat, lon: city.lon, type: 'edge', racks: 12, powerKw: 20,
    rent: Math.round(4200 * city.cost), staff: 1, status: 'online', since: START_TIME,
    address: `${city.name}, ${city.country}`, tier: 1, buildTicks: 0,
  };
  const transit = {
    id: 'link-' + city.id + '-uplink', name: localIsp.name + ' · Dedicated Internet', kind: 'transit',
    a: siteId, b: null, peerAsn: localIsp.asn, peerName: localIsp.name, capacity: 0.5, latency: 2.1,
    cost: 180, status: 'up', utilization: 0, builtAt: START_TIME, providerCity: localIsp.cityName,
    commit: 0.5, v4: true, v6: false,
  };
  const webDevices = ['web-' + city.id + '-01', 'web-' + city.id + '-02'];
  const dnsDev = 'dns-' + city.id + '-01';
  const services = [
    {
      id: 'svc-web-starter', name: 'Horizon Web', type: 'web', siteId, deviceIds: webDevices,
      customers: 4200, price: 1.0, features: ['tls'], status: 'active', created: START_TIME,
      demandTarget: 4200, reputation: 3, nps: 42, incidents: 0, slaMet: 1,
    },
    {
      id: 'svc-dns-starter', name: 'Horizon DNS', type: 'dns', siteId, deviceIds: [dnsDev],
      customers: 600, price: 1.0, features: ['dnssec'], status: 'active', created: START_TIME,
      demandTarget: 600, reputation: 3, nps: 46, incidents: 0, slaMet: 1,
    },
  ];

  S = {
    version: 1,
    org: { name: org, founded: START_TIME, hq: city.id, reputation: 18, nps: 44, stage: 0, xp: 0, difficulty: diff.id },
    seed,
    clock: { t: START_TIME, tick: 0, speed: 1, paused: false, lastReal: Date.now() },
    cash: diff.cash,
    sites: [site],
    devices,
    links: [transit],
    allocations: [
      { id: 'alloc-isp', prefix: '198.51.100.0/29', bits: 29, version: 4, source: 'isp', rir: null, siteId, purpose: 'ISP-assigned static block (non-portable)', createdAt: START_TIME, annualFee: 0, portable: false },
    ],
    asn: null,
    bgp: {
      sessions: [], announced: [],
      settings: { rpki: false, irr: false, maxPrefix: 500000, bogonFilter: true, leakProtection: true, graceful: false, routeRefresh: true },
      lastScan: null, converged: false,
    },
    domains: [],
    services,
    contracts: [],
    marketContracts: [
      { id: 'mkt-1', type: 'hosting', customer: 'Meridian Bank', price: 12400, bandwidth: 800, term: 24, expires: START_TIME + 4 * 864e5, req: { latency: 60, regions: 1, dnssec: false, ddos: true } },
      { id: 'mkt-2', type: 'transit', customer: 'Copperline Telecom', price: 6800, bandwidth: 4200, term: 12, expires: START_TIME + 5 * 864e5, req: { latency: 80, regions: 1, dnssec: false, ddos: false } },
      { id: 'mkt-3', type: 'cloud', customer: 'Orbital Media', price: 17600, bandwidth: 1200, term: 36, expires: START_TIME + 6 * 864e5, req: { latency: 50, regions: 2, dnssec: false, ddos: false } },
    ],
    ixp: [],
    governance: {
      memberships: { w3c: false, isoc: false, ietf: false }, rirMember: null, registrar: false,
      research: [], completedResearch: [], votes: {}, policyEffects: { accessibility: 0 },
    },
    objectives: { done: {} },
    events: [], eventHistory: [], log: [],
    finance: { loans: [], ledger: [], history: [], lastMonth: START_TIME, marketing: 1500, priceIndex: 1 },
    history: { traffic: [], cash: [], revenue: [], incidents: [], latency: [], customers: [] },
    worldState: { cables: {}, rirWait: {}, hijacks: [] },
    settings: defaultSettings(),
    stats: { revenue: 0, opex: 0, capex: 0, attacksMitigated: 0, packets: 0, hours: 0, downtimeMin: 0, trafficServedTb: 0 },
    flags: { intro: true, firstService: true, lastAutoSave: 0, terminalHistory: [] },
  };

  W = generateWorld(seed);
  S.worldState.cables = Object.fromEntries(W.cables.map(c => [c.id, 'up']));
  addLog('info', `NOC initialized in ${city.name}. ${org} is online.`);
  addLog('ok', `Starter transit established with ${localIsp.name} (AS${localIsp.asn}) — 500 Mbps static IP service.`);
  return S;
}

function dev(modelId, siteId, name, role, os) {
  const hw = HARDWARE[modelId];
  return {
    id: name, siteId, name, model: modelId, cat: hw.cat, role, os,
    status: 'online', health: 100, temp: 32 + Math.random() * 12, ru: hw.ru,
    bought: START_TIME, warranty: 36, firmware: 'latest', config: {},
  };
}

function starterIsp(city) {
  const options = NETWORKS.filter(n => n.kind === 'isp' || n.kind === 'transit').map(n => {
    const c = CITY[n.city];
    return { ...n, lat: c.lat, lon: c.lon, cityName: c.name, region: c.region };
  });
  const same = options.filter(n => n.region === city.region);
  const pool = same.length ? same : options;
  pool.sort((a, b) => haversine(city, a) - haversine(city, b));
  return pool[0];
}

/* ---------------- persistence ---------------- */

export function hasSave() {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}
export function readSave() {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export function saveGame(silent = false) {
  if (!S) return false;
  try {
    S.savedAt = Date.now();
    S.clock.lastReal = Date.now();
    localStorage.setItem(KEY, JSON.stringify(S));
    if (!silent) { S.flags.lastAutoSave = Date.now(); emit('saved'); }
    return true;
  } catch (e) { return false; }
}
export function loadGame(saved = readSave()) {
  if (!saved) return false;
  S = saved;
  /* migrate defaults for new fields */
  S.settings = { ...defaultSettings(), ...(S.settings || {}) };
  S.flags = { ...{ intro: true, firstService: true, lastAutoSave: 0, terminalHistory: [] }, ...(S.flags || {}) };
  S.stats = { ...{ revenue: 0, opex: 0, capex: 0, attacksMitigated: 0, packets: 0, hours: 0, downtimeMin: 0, trafficServedTb: 0 }, ...(S.stats || {}) };
  S.finance = { ...{ loans: [], ledger: [], history: [], lastMonth: START_TIME, marketing: 1500, priceIndex: 1 }, ...(S.finance || {}) };
  S.history = { traffic: [], cash: [], revenue: [], incidents: [], latency: [], customers: [], ...(S.history || {}) };
  S.clock.paused = true;
  S.clock.lastReal = Date.now();
  W = generateWorld(S.seed);
  if (!S.worldState) S.worldState = { cables: {}, rirWait: {}, hijacks: [] };
  for (const c of W.cables) if (!S.worldState.cables[c.id]) S.worldState.cables[c.id] = 'up';
  return true;
}
export function deleteSave() { try { localStorage.removeItem(KEY); } catch {} }

export function setWorld(w) { W = w; }

/* ---------------- selectors ---------------- */

export function site(id) { return S.sites.find(s => s.id === id); }
export function device(id) { return S.devices.find(d => d.id === id); }
export function link(id) { return S.links.find(l => l.id === id); }
export function service(id) { return S.services.find(s => s.id === id); }
export function domain(name) { return S.domains.find(d => d.name === name); }
export function session(id) { return S.bgp.sessions.find(x => x.id === id); }
export function devicesAt(siteId) { return S.devices.filter(d => d.siteId === siteId); }
export function cycles(...arr) { return arr.flat(); }

export function hw(d) { return HARDWARE[d.model] || HARDWARE['dell-r660']; }
export function deviceCapacity(d) { const h = hw(d); return d.status === 'online' ? h.capacity : d.status === 'degraded' ? h.capacity * 0.4 : 0; }
export function devicePower(d) { return hw(d).power * (d.status === 'offline' ? 0 : 1) / 1000; }

export function sitePowerUse(siteId) {
  return S.devices.filter(d => d.siteId === siteId).reduce((s, d) => s + devicePower(d), 0);
}
export function siteRackUse(siteId) {
  return S.devices.filter(d => d.siteId === siteId).reduce((s, d) => s + (hw(d).ru || 0), 0);
}
export function siteLinks(siteId) {
  return S.links.filter(l => l.a === siteId || l.b === siteId);
}
export function siteUplinks(siteId) {
  return S.links.filter(l => (l.a === siteId || l.b === siteId) && (l.kind === 'transit' || l.kind === 'ixp' || l.kind === 'subsea'));
}
export function totalCapacity() {
  return S.links.filter(l => l.status === 'up' && (l.kind === 'transit' || l.kind === 'fiber' || l.kind === 'subsea' || l.kind === 'ixp'))
    .reduce((s, l) => s + l.capacity, 0);
}
export function siteCapacity(siteId) {
  return S.links.filter(l => l.status === 'up' && (l.a === siteId || l.b === siteId) && (l.kind === 'transit' || l.kind === 'fiber' || l.kind === 'subsea'))
    .reduce((s, l) => s + l.capacity, 0);
}
export function isIxpMember(ixpId) { return S.ixp.some(x => x.ixpId === ixpId && x.status === 'active'); }
export function asnLabel() { return S.asn ? 'AS' + S.asn.number : 'NO ASN'; }

export function siteLabel(id) { return site(id)?.name || 'Unknown site'; }
export function allAnnounced() { return S.bgp.announced.filter(a => a.status !== 'withdrawn'); }

export function playerAsn() { return S.asn?.number || 65000; }

export function marketMultiplier() {
  return 1 + (S.org.reputation - 20) / 160;
}

export function powerRate(region) {
  const base = { EU: 165, NA: 130, APAC: 155, LATAM: 145, MEA: 120 }[region] || 140;
  return base;
}

export function addLog(level, msg, category = 'system') {
  if (!S) return;
  S.log.unshift({ t: S.clock.t, level, msg, cat: category });
  if (S.log.length > 400) S.log.length = 400;
}

export function addToHistory() {
  const h = S.history;
  const t = S.clock.t;
  const traffic = S.links.reduce((s, l) => s + (l.utilization || 0) * l.capacity, 0);
  const cust = S.services.reduce((s, x) => s + (x.customers || 0), 0);
  h.traffic.push({ t, v: +traffic.toFixed(4) }); if (h.traffic.length > 360) h.traffic.shift();
  h.cash.push({ t, v: Math.round(S.cash) }); if (h.cash.length > 360) h.cash.shift();
  h.revenue.push({ t, v: +(S.lastRevenue || 0).toFixed(2) }); if (h.revenue.length > 360) h.revenue.shift();
  h.customers.push({ t, v: cust }); if (h.customers.length > 360) h.customers.shift();
  h.incidents.push({ t, v: activeIncidents().length }); if (h.incidents.length > 360) h.incidents.shift();
}

export function activeIncidents() {
  return S.events.filter(e => e.status === 'active');
}
export function incidentPenalty() {
  return activeIncidents().reduce((sum, e) => sum + (e.severity === 'crit' ? 0.05 : 0.02), 0);
}

export function monthlyOpex() {
  const diff = DIFF[S.org.difficulty] || DIFF.normal;
  let cost = 0;
  for (const s of S.sites) {
    cost += s.rent;
    cost += 6200 * s.staff;
    cost += sitePowerUse(s.id) * powerRate(s.region);
  }
  for (const l of S.links) cost += l.cost;
  for (const x of S.ixp) cost += x.cost;
  cost += S.finance.marketing || 0;
  for (const l of S.finance.loans) cost += l.payment;
  if (S.asn) cost += 250;
  for (const a of S.allocations) cost += (a.annualFee || 0) / 12;
  if (S.governance.memberships.w3c) cost += 625;
  if (S.governance.memberships.isoc) cost += 200;
  if (S.governance.memberships.ietf) cost += 417;
  return cost * diff.costMul;
}

export function monthlyRevenue() {
  const diff = DIFF[S.org.difficulty] || DIFF.normal;
  let rev = 0;
  for (const x of S.services) {
    if (x.status !== 'active') continue;
    const t = SERVICE_TYPES[x.type];
    rev += (x.customers || 0) * t.basePrice * (x.price || 1) * (x.served ?? 1);
  }
  for (const c of S.contracts) if (c.status === 'active') rev += c.price;
  return rev * diff.revMul;
}

export function monthlyNet() { return monthlyRevenue() - monthlyOpex(); }

export function fmtOrg() { return S.org.name; }

export function recomputeOrg() {
  /* stage derived from achievements */
  const d = S.objectives.done;
  const stages = [
    'LOCAL OPERATOR', 'CONNECTED', 'PUBLIC EDGE', 'AUTONOMOUS SYSTEM', 'PEERING NETWORK',
    'REGIONAL ISP', 'BACKBONE OPERATOR', 'GLOBAL CARRIER',
  ];
  let stage = 0;
  if (d.local || d.transit) stage = 1;
  if (d.public || d.domain) stage = 2;
  if (d.asn) stage = 3;
  if (d.ixp || d.peer) stage = 4;
  if (d.customers) stage = 5;
  if (d.regions) stage = 6;
  if (d.global) stage = 7;
  S.org.stage = stage;
}
