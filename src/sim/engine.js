/* Core simulation loop: demand, traffic, economics, reliability, world evolution. */
import { S, W, addLog, addToHistory, monthlyRevenue, monthlyOpex, activeIncidents, site, devicesAt, recomputeOrg, saveGame, DIFF } from './state.js';
import { SERVICE_TYPES, SERVICE_FEATURES } from '../data/catalog.js';
import { tickBgp, establishedSessions, reachability } from './bgp.js';
import { tickEvents, makeEvent, worldFlavor, eventLoss } from './events.js';
import { ensureDnsState } from './dns.js';
import { evaluateObjectives, OBJECTIVES } from './objectives.js';
import { clamp, uid, pick } from '../lib/util.js';
import { toast, emit } from '../lib/bus.js';

const HOUR = 3600e3;

export function tick() {
  if (!S || S.clock.paused) return;
  ensureDnsState();
  S.clock.t += HOUR;
  S.clock.tick++;
  S.stats.hours++;

  tickBgp();
  updateServices();
  computeTraffic();
  updateContracts();
  applyFinance();
  tickEvents();
  advanceResearch();
  maybeEvents();
  addToHistory();
  evaluate();
  recomputeOrg();

  const day = new Date(S.clock.t).getUTCDate();
  if (S.clock.tick % 24 === 0) dailyTasks(day);
  if (S.clock.tick % (24 * 30) === 0) monthlyTasks();

  if (S.settings.autosave && S.clock.tick % 24 === 0) saveGame(true);
  emit('tick');
}

function updateServices() {
  const diff = DIFF[S.org.difficulty] || DIFF.normal;
  const reach = reachability();
  const loss = S.network?.loss || 0;
  const regions = new Set(S.sites.filter(s => s.status !== 'planned').map(s => s.region)).size;
  const quality = clamp((1 - loss) * (1 - eventLoss() * 0.9), 0.15, 1);
  const repF = 0.55 + S.org.reputation / 90 + (S.org.nps || 40) / 900;
  const marketF = 1 + Math.max(0, regions - 1) * 0.09;
  const marketingF = 0.82 + clamp((S.finance.marketing || 0) / 6000, 0, 1) * 0.3;
  const dnsBonus = S.devices.some(d => d.cat === 'dns' && d.status === 'online') ? 1.02 : 0.98;

  for (const svc of S.services) {
    const t = SERVICE_TYPES[svc.type];
    if (!t) continue;
    if (svc.status === 'paused') { svc.demandTarget = 0; continue; }
    const siteOk = !S.sites.find(s => s.id === svc.siteId) || S.sites.find(s => s.id === svc.siteId).status !== 'power';
    const features = 1 + svc.features.reduce((a, f) => a + (SERVICE_FEATURES[f]?.demand || 0), 0);
    const priceF = Math.pow(1 / Math.max(0.4, svc.price || 1), 1.35);
    const cap = serviceCapacity(svc);
    let target = t.baseDemand * (site(svc.siteId)?.region === 'EU' ? 1 : 0.92) * repF * marketF * features * priceF * marketingF * dnsBonus;
    target *= (0.55 + reach * 0.55) * (0.25 + quality * 0.75) * diff.growthMul;
    target = Math.min(target, cap * 1.12);
    if (!siteOk) target *= 0.15;
    svc.demandTarget = target;
    const gap = target - svc.customers;
    svc.customers = Math.max(0, svc.customers + gap * 0.0022 + svc.customers * (Math.random() - 0.5) * 0.0008);
    if (svc.customers < 1) svc.customers = 0;
    svc.revenueRate = svc.customers * t.basePrice * (svc.price || 1) * (svc.served ?? 1);
    svc.nps = clamp(Math.round((svc.nps || 40) * 0.95 + (quality * 60 + S.org.reputation * 0.3) * 0.05 - loss * 20), 0, 100);
  }
}

export function serviceCapacity(svc) {
  const t = SERVICE_TYPES[svc.type];
  const devs = (svc.deviceIds || []).map(id => S.devices.find(d => d.id === id)).filter(Boolean);
  const online = devs.filter(d => d.status === 'online');
  if (svc.type === 'site' || t.need[0] === 'site') {
    const s = site(svc.siteId);
    return s ? Math.max(0, (s.racks || 0) * 4) : 0;
  }
  if (svc.type === 'transit') {
    return S.links.filter(l => l.status === 'up' && (l.kind === 'transit' || l.kind === 'ixp' || l.kind === 'fiber')).reduce((a, l) => a + l.capacity, 0) * 1000 * 0.82;
  }
  if (!devs.length) return 0;
  const per = {
    web: 3800, cloud: 130, dns: 14000, cdn: 2.4, colo: 4, streaming: 1700,
  }[svc.type] || 100;
  return online.length * per * (online.length / Math.max(1, devs.length));
}

export function serviceTraffic(svc) {
  const t = SERVICE_TYPES[svc.type];
  if (!t) return 0;
  let gbps = svc.customers * t.unitBandwidth;
  if (svc.features.includes('cdn')) gbps *= 0.74;
  if (svc.features.includes('http3')) gbps *= 0.97;
  return gbps;
}

function computeTraffic() {
  const siteDemand = {};
  let totalDemand = 0;
  const allSites = S.sites.filter(s => s.status !== 'planned');
  for (const s of allSites) siteDemand[s.id] = 0;

  const dnsOut = activeIncidents().some(e => e.category === 'dns');
  for (const svc of S.services) {
    if (svc.status !== 'active') { svc.served = 0; continue; }
    const t = SERVICE_TYPES[svc.type];
    let gbps = svc.customers * t.unitBandwidth;
    if (svc.features.includes('cdn')) gbps *= 0.74;
    svc.rawTraffic = gbps;
    const cacheSites = svc.features.includes('cdn')
      ? allSites.filter(s => S.devices.some(d => d.siteId === s.id && d.model === 'cdn-cache' && d.status === 'online')).length
      : 0;
    const spread = 1 + Math.min(3, cacheSites) * 0.7;
    siteDemand[svc.siteId] = (siteDemand[svc.siteId] || 0) + gbps / spread;
    for (const s of allSites) {
      if (s.id !== svc.siteId && cacheSites) siteDemand[s.id] = (siteDemand[s.id] || 0) + (gbps * 0.7 / spread) / Math.max(1, cacheSites);
    }
    totalDemand += gbps;
  }
  for (const c of S.contracts.filter(c => c.status === 'active')) {
    const g = c.bandwidth / 1000;
    siteDemand[c.siteId || S.sites[0]?.id] = (siteDemand[c.siteId || S.sites[0]?.id] || 0) + g;
    totalDemand += g;
  }

  let totalCap = 0;
  for (const l of S.links) {
    l.statusFactor = l.status === 'up' ? 1 : l.status === 'degraded' ? 0.3 : 0;
    if (l.kind === 'fiber' && l.a && l.b) {
      const a = site(l.a), b = site(l.b);
      const load = (siteDemand[l.a] || 0) + (siteDemand[l.b] || 0);
      l.utilization = clamp((load * 0.18) / Math.max(0.001, l.capacity), 0, 1.6);
      totalCap += l.capacity;
      continue;
    }
    if (l.kind === 'transit' || l.kind === 'ixp' || l.kind === 'subsea') {
      const sid = l.a || l.b;
      const siteCap = S.links.filter(x => (x.a === sid || x.b === sid) && x.status !== 'down' &&
        (x.kind === 'transit' || x.kind === 'ixp' || x.kind === 'subsea')).reduce((a, x) => a + x.capacity, 0);
      const load = siteDemand[sid] || 0;
      l.utilization = clamp(load / Math.max(0.001, siteCap), 0, 1.8);
      totalCap += l.capacity;
    }
  }
  /* backbone utilization from inter-PoP replication */
  for (const l of S.links.filter(x => x.kind === 'fiber')) {
    if (l.utilization < 0.03) l.utilization = clamp(0.02 + Math.random() * 0.015, 0, 1);
  }

  const capUp = S.links.filter(l => l.status === 'up' && ['transit', 'ixp', 'subsea', 'fiber'].includes(l.kind)).reduce((a, l) => a + l.capacity, 0);
  const util = capUp ? totalDemand / capUp : 0;
  let loss = clamp((util - 0.86) * 1.9, 0, 0.55);
  loss += eventLoss() * 0.45;
  if (dnsOut && S.services.some(x => x.type === 'web')) loss += 0.03;
  loss = clamp(loss, 0, 0.75);

  let avgLat = 0;
  let wsum = 0;
  for (const l of S.links) {
    if (l.status === 'up') { avgLat += (l.latency || 3) * (l.capacity + 0.1); wsum += l.capacity + 0.1; }
  }
  const baseLat = wsum ? avgLat / wsum : 0;
  const congestionLat = S.links.reduce((a, l) => a + Math.max(0, (l.utilization || 0) - 0.8) * 35, 0);
  const dnsFr = S.domains.length ? (1 - 0.4 * (S.domains.filter(d => d.status === 'degraded').length / S.domains.length)) : 1;

  const served = clamp((1 - loss) * dnsFr, 0.15, 1);
  for (const svc of S.services) {
    let f = served;
    if (svc.ddos) f *= 0.45;
    if (svc.tlsBroken) f *= 0.6;
    if (svc.blackholedUntil && S.clock.t < svc.blackholedUntil) f = 0.02;
    svc.served = clamp(f, 0, 1);
  }

  S.network = {
    demand: totalDemand, capacity: capUp, utilization: util, loss, served,
    latency: +(baseLat + congestionLat).toFixed(1), customers: S.services.reduce((a, x) => a + x.customers, 0),
    regions: new Set(S.sites.filter(s => s.status !== 'planned').map(s => s.region)).size,
    sites: S.sites.length, sessions: establishedSessions().length,
    revenue: monthlyRevenue(), opex: monthlyOpex(),
    health: networkHealth(loss),
  };
  S.lastRevenue = S.network.revenue;
  S.stats.trafficServedTb += totalDemand * 3600 / 8 / 1000;
}

function networkHealth(loss) {
  let h = 100;
  const incidents = activeIncidents();
  for (const e of incidents) h -= e.severity === 'crit' ? 18 : 8;
  h -= loss * 55;
  if (!S.asn) h -= 5;
  if (S.links.some(l => l.status === 'down')) h -= 8;
  return clamp(Math.round(h), 0, 100);
}

function updateContracts() {
  for (const c of S.contracts.filter(c => c.status === 'active')) {
    if (c.monthsLeft != null) c.monthsLeft -= 1 / 720;
    const quality = (S.network?.served ?? 1);
    if (quality < 0.95) {
      c.breachHours = (c.breachHours || 0) + 1;
      if (c.breachHours >= 24) {
        c.breachHours = 0;
        const penalty = Math.round(c.price * 0.12);
        S.cash -= penalty;
        S.org.reputation = clamp(S.org.reputation - 0.8, 0, 100);
        addLog('warn', `SLA breach on ${c.customer}: ${penalty} credit issued`, 'finance');
        if (Math.random() < 0.12) {
          c.status = 'churned';
          addLog('err', `${c.customer} terminated contract after SLA breaches`, 'finance');
          toast('Contract churned', c.customer, 'error');
        }
      }
    } else c.breachHours = Math.max(0, (c.breachHours || 0) - 0.5);
  }
}

function applyFinance() {
  const rev = monthlyRevenue();
  const op = monthlyOpex();
  const rate = (rev - op) / 720;
  S.cash += rate;
  S.stats.revenue += rev / 720;
  S.stats.opex += op / 720;

  if (S.cash < 0 && !S.finance.autoLoanAt) {
    S.finance.autoLoanAt = S.clock.t;
    const principal = 150000;
    S.finance.loans.push({ id: uid('loan'), principal, balance: principal, apr: 0.11, payment: 3650, name: 'Emergency revolving credit', taken: S.clock.t });
    S.cash += principal;
    addLog('warn', 'Cash reserve exhausted. Emergency credit line activated: $150,000 at 11% APR.', 'finance');
    toast('Credit line activated', '$150,000 emergency liquidity at 11% APR', 'warn');
  }
  if (S.cash > 50000) S.finance.autoLoanAt = null;
}

function maybeEvents() {
  if (S.clock.tick < 14) return;
  if (activeIncidents().length >= 3) return;
  const diff = DIFF[S.org.difficulty] || DIFF.normal;
  const chance = 0.0062 * diff.eventMul;
  if (Math.random() < chance) { try { makeEvent(); } catch (e) { console.warn(e); } }
  if (Math.random() < 0.05) worldFlavor();
}

function dailyTasks(day) {
  /* reputation drift toward service quality */
  const quality = clamp((S.network?.served ?? 1) * 0.7 + (S.network?.health ?? 80) / 100 * 0.3, 0, 1);
  S.org.reputation = clamp(S.org.reputation + (quality - 0.72) * 0.28 - (activeIncidents().length > 0 ? 0.18 : 0), 0, 100);
  S.org.nps = clamp(Math.round(S.org.nps * 0.94 + (quality * 70 + S.org.reputation * 0.2) * 0.06), -20, 100);

  /* contract market refresh */
  if (S.clock.tick % 72 === 0) refreshMarket();
  /* news for severe world events */
  if (Math.random() < 0.2) worldFlavor();
  if (S.finance.marketing > 0) S.stats.opex += 0;
}

function refreshMarket() {
  if (!S.marketContracts) S.marketContracts = [];
  S.marketContracts = S.marketContracts.filter(c => c.expires > S.clock.t);
  while (S.marketContracts.length < 3) {
    const t = pick(['transit', 'hosting', 'cloud', 'cdn', 'dns']);
    const base = { transit: 4200, hosting: 9000, cloud: 16000, cdn: 12000, dns: 5000 }[t] * (0.6 + Math.random() * 0.9);
    S.marketContracts.push({
      id: uid('mkt'), type: t, customer: pick(['Meridian Bank', 'Orbital Media', 'Northwind Logistics', 'Cobalt Retail', 'Aster University', 'Pulse Streaming', 'Vertex Robotics', 'Evergreen Cloud', 'Atlas Payments', 'Kestrel Airlines', 'Helio Health', 'Sable Security']),
      price: Math.round(base / 100) * 100, bandwidth: Math.round((t === 'transit' ? 500 + Math.random() * 9000 : 40 + Math.random() * 900) / 10) * 10,
      term: pick([12, 24, 36]), expires: S.clock.t + (3 + Math.random() * 6) * 864e5,
      req: { latency: t === 'cdn' ? 40 : 80, regions: t === 'cloud' ? 2 : 1, dnssec: t === 'dns', ddos: t === 'cdn' || t === 'hosting' },
    });
  }
}

function monthlyTasks() {
  const d = new Date(S.clock.t);
  /* domain renewals */
  for (const dom of S.domains) {
    if (dom.expires <= S.clock.t) {
      if (dom.autoRenew) {
        const price = 10 + Math.random() * 20;
        S.cash -= price;
        dom.expires = S.clock.t + 365 * 864e5;
        addLog('info', `Auto-renewed ${dom.name} for 12 months`, 'dns');
      } else {
        dom.status = 'expired';
        addLog('err', `${dom.name} expired and was suspended`, 'dns');
      }
    }
  }
  S.finance.history.push({
    t: S.clock.t, month: d.toISOString().slice(0, 7), revenue: Math.round(monthlyRevenue()), opex: Math.round(monthlyOpex()),
    cash: Math.round(S.cash), customers: Math.round(S.services.reduce((a, x) => a + x.customers, 0)),
  });
  if (S.finance.history.length > 36) S.finance.history.shift();
  addLog('info', `Monthly close: revenue ${Math.round(monthlyRevenue()).toLocaleString()} · opex ${Math.round(monthlyOpex()).toLocaleString()}`, 'finance');
}

function evaluate() {
  const newly = evaluateObjectives();
  for (const o of newly) {
    S.objectives.done[o.id] = S.clock.t;
    S.cash += o.reward;
    S.org.reputation = clamp(S.org.reputation + o.rep, 0, 100);
    S.org.xp += o.rep * 10;
    addLog('ok', `Milestone complete: ${o.title} (+$${o.reward.toLocaleString()})`, 'objective');
    toast('Milestone complete', `${o.title} · +$${o.reward.toLocaleString()}`, 'success');
    S.finance.ledger.unshift({ t: S.clock.t, desc: `Milestone: ${o.title}`, amount: o.reward, cat: 'objective' });
  }
  /* first tick also picks up starter achievements */
  recomputeOrg();
}

export function networkHealthPublic() { return S.network?.health ?? 100; }

export function forceRefreshMarket() { refreshMarket(); }

export function primeSimulation() {
  ensureDnsState();
  updateServices();
  computeTraffic();
  evaluate();
  recomputeOrg();
}

function advanceResearch() {
  const g = S.governance;
  if (!g.research?.length) return;
  for (const r of [...g.research]) {
    if (S.clock.t >= r.ends) {
      g.research = g.research.filter(x => x !== r);
      g.completedResearch = g.completedResearch || [];
      if (!g.completedResearch.includes(r.num)) g.completedResearch.push(r.num);
      S.org.reputation = clamp(S.org.reputation + 1.5, 0, 100);
      addLog('ok', `Protocol implementation complete: RFC ${r.num} — ${r.title}`, 'engineering');
      toast('Standards work complete', `RFC ${r.num} · ${r.tag}`, 'success');
    }
  }
}


export function summary() {
  return S.network || { demand: 0, capacity: 0, utilization: 0, loss: 0, latency: 0, customers: 0, health: 100, revenue: 0, opex: 0 };
}
