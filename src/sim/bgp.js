/* BGP: sessions, prefix lifecycle, route selection, reachability and incidents. */
import { S, W, playerAsn, addLog } from './state.js';
import { CITY } from '../data/world.js';
import { fmtLatency, mulberry32, clamp, pick } from '../lib/util.js';
import { toast } from '../lib/bus.js';

const ASN_DEST = {
  '8.8.8.8': 15169, '8.8.4.4': 15169, '1.1.1.1': 13335, '9.9.9.9': 19281,
  '142.250.72.14': 15169, '104.16.132.229': 13335, '93.184.216.34': 15133,
  '208.80.154.224': 14907, '140.82.112.3': 36459, '54.237.226.150': 2906,
};

export function peerIp(asn, ixpId) {
  const r = mulberry32(asn * 31 + (ixpId ? ixpId.length * 997 : 11));
  if (ixpId) {
    const prefix = { 'ams-ix': 80, 'de-cix': 80, 'linx': 195, 'franceix': 37, 'equinix-ash': 206, 'jpix': 202, 'hkix': 123, 'sgix': 103, 'ix-br': 187 }[ixpId] || 185;
    return `${prefix}.${Math.floor(r() * 200) + 20}.${Math.floor(r() * 250) + 1}`;
  }
  return `103.${Math.floor(r() * 200) + 20}.${Math.floor(r() * 250) + 1}.${Math.floor(r() * 250) + 1}`;
}

export function createSession({ peerAsn, kind = 'transit', ixpId = null, siteId, linkId = null, peerName = null }) {
  const peer = W.byAsn.get(peerAsn);
  const ses = {
    id: 'bgp-' + peerAsn + '-' + Math.random().toString(36).slice(2, 6),
    peerAsn, peerName: peerName || peer?.name || 'AS' + peerAsn, kind, ixpId, siteId, linkId,
    state: 'Active', stateTicks: 0, upSince: null, uptimeTicks: 0, flaps: 0,
    prefixesRecv: 0, prefixesAcc: 0, updates: 0, inboundMbps: 0, outboundMbps: 0,
    localIp: peerIp(playerAsn(), ixpId), remoteIp: peerIp(peerAsn, ixpId),
    localPref: kind === 'customer' ? 200 : kind === 'peer' ? 100 : 80,
    med: 0, password: false, afi: 'ipv4+ipv6', shutdown: false, leaking: false,
    importPolicy: { rpki: S.bgp.settings.rpki, bogon: S.bgp.settings.bogonFilter, maxPrefix: 500000 },
    exportPolicy: { prefixes: true, communities: true },
    createdAt: S.clock.t, history: [],
  };
  S.bgp.sessions.push(ses);
  return ses;
}

export function tickBgp() {
  let changed = false;
  for (const s of S.bgp.sessions) {
    if (s.shutdown) { if (s.state !== 'Idle') { s.state = 'Idle'; changed = true; } continue; }
    s.stateTicks++;
    if (s.state === 'Active' && s.stateTicks >= 2) { s.state = 'OpenSent'; changed = true; }
    else if (s.state === 'OpenSent' && s.stateTicks >= 3) { s.state = 'OpenConfirm'; changed = true; }
    else if (s.state === 'OpenConfirm' && s.stateTicks >= 4) {
      s.state = 'Established'; s.upSince = S.clock.t; s.stateTicks = 0; changed = true;
      const peer = W.byAsn.get(s.peerAsn);
      s.prefixesRecv = s.leaking ? (peer?.prefixes || 200) * 40 : (peer?.prefixes || Math.round(50 + Math.random() * 1200));
      s.prefixesAcc = s.importPolicy.rpki ? Math.round(s.prefixesRecv * 0.998) : Math.round(s.prefixesRecv * 0.995);
      s.updates = Math.round(s.prefixesRecv * 1.4);
      addLog('ok', `BGP session with ${s.peerName} (AS${s.peerAsn}) is Established`, 'bgp');
      toast('BGP session established', `${s.peerName} · AS${s.peerAsn} · ${s.ixpId ? 'IXP fabric' : 'direct'}`, 'success');
    }
    if (s.state === 'Established') {
      s.uptimeTicks++;
      s.inboundMbps = Math.round(1 + Math.random() * 18 + (s.kind === 'transit' ? 40 : 4)) / 100;
      s.outboundMbps = Math.round(1 + Math.random() * 8 + (s.kind === 'peer' ? 12 : 2)) / 100;
      if (Math.random() < 0.0006) {
        s.state = 'Active'; s.stateTicks = 0; s.flaps++; s.upSince = null;
        addLog('warn', `BGP session ${s.peerName} reset (hold timer expired)`, 'bgp');
      }
    }
  }
  if (changed) recomputeVisibility();
}

export function establishedSessions() { return S.bgp.sessions.filter(s => s.state === 'Established' && !s.shutdown); }

export function recomputeVisibility() {
  const est = establishedSessions();
  const tx = est.filter(s => s.kind === 'transit').length;
  const pr = est.filter(s => s.kind === 'peer').length;
  const cu = est.filter(s => s.kind === 'customer').length;
  const advertised = S.bgp.announced.filter(a => a.status === 'announced');
  for (const ann of advertised) {
    let v = 3 + tx * 24 + pr * 2.6 + cu * 5 + Math.min(20, S.org.reputation * 0.35);
    if (S.bgp.settings.rpki && ann.roa) v += 4;
    if (ann.hijack) v -= 25;
    ann.visibility = clamp(v, 0, 99.9);
  }
  S.bgp.converged = est.length > 0;
}

export function announcePrefix(allocId) {
  const alloc = S.allocations.find(a => a.id === allocId);
  if (!alloc) return { ok: false, err: 'Allocation not found' };
  if (!S.asn) return { ok: false, err: 'An ASN is required before announcing prefixes' };
  if (S.bgp.announced.some(a => a.prefix === alloc.prefix && a.status === 'announced')) return { ok: false, err: 'Prefix already announced' };
  const ann = {
    id: 'ann-' + Math.random().toString(36).slice(2, 7), prefix: alloc.prefix, allocId,
    since: S.clock.t, status: 'announced', visibility: 0, roa: !!alloc.roa, hijack: false,
  };
  const existing = S.bgp.announced.find(a => a.prefix === alloc.prefix);
  if (existing) Object.assign(existing, ann, { status: 'announced' }); else S.bgp.announced.push(ann);
  recomputeVisibility();
  addLog('ok', `Announced ${alloc.prefix} into BGP`, 'bgp');
  return { ok: true };
}

export function withdrawPrefix(id) {
  const ann = S.bgp.announced.find(a => a.id === id || a.prefix === id);
  if (!ann) return;
  ann.status = 'withdrawn';
  addLog('warn', `Withdrew ${ann.prefix} from BGP`, 'bgp');
  recomputeVisibility();
}

export function announceAll() {
  for (const a of S.allocations) if (a.source === 'rir' || a.allowAnnounce) announcePrefix(a.id);
}

export function sessionSummary() {
  const est = establishedSessions();
  return {
    total: S.bgp.sessions.length, established: est.length,
    recv: est.reduce((a, s) => a + s.prefixesRecv, 0),
    accepted: est.reduce((a, s) => a + s.prefixesAcc, 0),
    updates: est.reduce((a, s) => a + s.updates, 0),
    peers: est.filter(s => s.kind === 'peer').length,
    transit: est.filter(s => s.kind === 'transit').length,
    customers: est.filter(s => s.kind === 'customer').length,
    uptime: est.length ? est.reduce((a, s) => a + (s.uptimeTicks ? 99.9 : 99.0), 0) / est.length : 0,
  };
}

export function visibilityPct() {
  const adv = S.bgp.announced.filter(a => a.status === 'announced');
  if (!adv.length) return 0;
  return Math.max(...adv.map(a => a.visibility || 0));
}

export function reachability() {
  /* fraction of the world able to reach a given announced prefix */
  if (!S.bgp.announced.some(a => a.status === 'announced')) return 0.52;
  return clamp(0.6 + visibilityPct() / 250, 0.6, 0.99);
}

export function hijackLoss() {
  const hj = S.bgp.announced.filter(a => a.hijack);
  if (!hj.length) return 0;
  return S.bgp.settings.rpki ? 0.1 : 0.26;
}

export function selectBest(routes) {
  const reason = [];
  if (!routes.length) return null;
  const sorted = [...routes].sort((a, b) => {
    if (a.localPref !== b.localPref) return b.localPref - a.localPref;
    if (a.asPath.length !== b.asPath.length) return a.asPath.length - b.asPath.length;
    if (a.origin !== b.origin) return a.origin - b.origin;
    if (a.med !== b.med) return a.med - b.med;
    return a.routerId.localeCompare(b.routerId);
  });
  const best = sorted[0];
  if (sorted.length > 1) {
    const alt = sorted[1];
    if (best.localPref > alt.localPref) reason.push(`highest LOCAL_PREF (${best.localPref} vs ${alt.localPref})`);
    else if (best.asPath.length < alt.asPath.length) reason.push(`shortest AS_PATH (${best.asPath.length} vs ${alt.asPath.length} hops)`);
    else reason.push('lowest origin / MED / router-ID tiebreak');
  }
  return { best, sorted, reason: reason[0] || 'only path' };
}

const DESTINATIONS = [
  { prefix: '8.8.8.0/24', asn: 15169, name: 'Google Public DNS' },
  { prefix: '1.1.1.0/24', asn: 13335, name: 'Cloudflare DNS' },
  { prefix: '142.250.0.0/15', asn: 15169, name: 'Google' },
  { prefix: '104.16.0.0/13', asn: 13335, name: 'Cloudflare' },
  { prefix: '151.101.0.0/16', asn: 54113, name: 'Fastly' },
  { prefix: '13.107.0.0/16', asn: 8075, name: 'Microsoft 365' },
  { prefix: '23.32.0.0/11', asn: 20940, name: 'Akamai' },
];

export function decisionTable() {
  const est = establishedSessions();
  if (!est.length) return [];
  const table = [];
  for (const d of DESTINATIONS.slice(0, 5)) {
    const routes = [];
    for (const s of est) {
      const wpath = W.path(s.peerAsn, d.asn) || [s.peerAsn];
      const asPath = [s.peerAsn, ...wpath.slice(1)];
      routes.push({
        source: s.peerName, peerAsn: s.peerAsn, sessionId: s.id, kind: s.kind,
        nextHop: s.remoteIp, asPath, localPref: s.localPref + (s.kind === 'customer' ? 20 : 0),
        med: s.med, origin: 0, routerId: s.remoteIp,
      });
    }
    const sel = selectBest(routes);
    if (sel) table.push({ ...d, routes: sel.sorted, best: sel.best, reason: sel.reason });
  }
  return table;
}

export function primaryUpstream() {
  const est = establishedSessions().filter(s => s.kind === 'transit' || s.kind === 'peer');
  if (!est.length) {
    const tr = S.links.find(l => l.kind === 'transit' && l.status === 'up');
    return tr?.peerAsn || 3356;
  }
  est.sort((a, b) => b.prefixesRecv - a.prefixesRecv);
  return est[0].peerAsn;
}

export function asnForIp(host) {
  if (ASN_DEST[host]) return ASN_DEST[host];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const known = ASN_DEST[host];
    if (known) return known;
    const r = mulberry32(host.split('.').reduce((a, b) => a * 256 + +b, 0));
    const pool = W.asns.filter(a => a.curated && (a.kind === 'content' || a.kind === 'cdn' || a.kind === 'isp'));
    return pool[Math.floor(r() * pool.length)].asn;
  }
  const dom = S.domains.find(d => host === d.name || host.endsWith('.' + d.name));
  if (dom) return playerAsn();
  const base = host.split('.').slice(-2).join('.');
  const h = base.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const pool = W.asns.filter(a => a.curated && (a.kind === 'content' || a.kind === 'cdn' || a.kind === 'isp'));
  return pool[h % pool.length].asn;
}

export function pathFor(host) {
  const from = primaryUpstream();
  const to = asnForIp(host);
  const p = W.path(from, to) || [from];
  const asPath = S.asn ? [S.asn.number, ...p] : [65000, ...p];
  const site = S.sites[0] || CITY.ams;
  const target = W.byAsn.get(to) || W.byAsn.get(from);
  const targetCity = CITY[target?.city] || null;
  const hops = [];
  let rtt = 1.2;
  hops.push({ hop: 1, ip: site.city === 'ams' ? '10.0.0.1' : '10.0.0.1', name: `${site.name} edge`, asn: playerAsn(), ms: 0.4 });
  for (let i = 0; i < p.length; i++) {
    const a = W.byAsn.get(p[i]);
    const c = CITY[a?.city];
    const step = c ? 7 + Math.random() * 12 : 4 + Math.random() * 7;
    rtt += step;
    hops.push({
      hop: i + 2, ip: `${p[i] ? (p[i] % 200) + 20 : 20}.${Math.floor(Math.random() * 200) + 20}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
      name: i === 0 ? `upstream ${a?.name || 'transit'}` : (a?.name || 'AS' + p[i]),
      asn: p[i], city: c?.name || 'backbone', ms: +rtt.toFixed(1),
    });
    if (hops.length > 9) break;
  }
  if (S.services.length) {
    rtt += 2 + Math.random() * 6;
    hops.push({ hop: hops.length + 1, ip: host, name: 'destination', asn: to, city: targetCity?.name || 'edge', ms: +rtt.toFixed(1) });
  }
  const loss = clamp(activeLinkLoss() + (S.bgp.sessions.some(s => s.leaking) ? 0.08 : 0), 0, 0.6);
  return { asPath, hops, rtt: +rtt.toFixed(1), loss, targetAsn: to, from };
}

export function activeLinkLoss() {
  const bad = S.links.filter(l => l.status === 'down').length;
  const util = S.links.filter(l => l.capacity > 0).map(l => l.utilization || 0);
  const congested = util.filter(u => u > 0.92).length;
  return Math.min(0.35, bad * 0.05 + congested * 0.07);
}

export function prefixState(prefix) {
  if (S.worldState.hijacks.some(h => h.prefix === prefix && !h.resolved)) return 'invalid (hijacked)';
  if (S.bgp.settings.rpki) return 'valid';
  return 'not-found';
}

export function findHijack(prefix) {
  return S.worldState.hijacks.find(h => h.prefix === prefix && !h.resolved);
}

export function bgpHealth() {
  const est = establishedSessions();
  const ann = S.bgp.announced.filter(a => a.status === 'announced');
  let health = 100;
  if (!S.asn) health -= 35;
  if (!ann.length && S.asn) health -= 20;
  if (S.bgp.sessions.some(s => s.state !== 'Established' && !s.shutdown)) health -= 8;
  if (S.bgp.sessions.some(s => s.leaking)) health -= 25;
  if (S.worldState.hijacks.some(h => !h.resolved)) health -= 25;
  if (est.length < 2 && S.asn) health -= 10;
  return clamp(health, 0, 100);
}
