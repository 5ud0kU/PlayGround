/* Realistic incident generation, technical causes, and operator responses. */
import { S, W, addLog, activeIncidents } from './state.js';
import { pick, clamp, fmtDate, fmtTime, uid } from '../lib/util.js';
import { toast } from '../lib/bus.js';
import { HARDWARE } from '../data/catalog.js';

export const CATEGORIES = {
  fiber: { label: 'Fiber plant', icon: 'fiber', color: 'amber' },
  subsea: { label: 'Submarine', icon: 'wave', color: 'red' },
  routeleak: { label: 'Routing', icon: 'route', color: 'red' },
  hijack: { label: 'Routing', icon: 'shield', color: 'red' },
  ddos: { label: 'Security', icon: 'zap', color: 'red' },
  power: { label: 'Facilities', icon: 'power', color: 'amber' },
  hardware: { label: 'Hardware', icon: 'cpu', color: 'amber' },
  dns: { label: 'DNS', icon: 'dns', color: 'red' },
  congestion: { label: 'Capacity', icon: 'chart', color: 'amber' },
  tls: { label: 'Certificates', icon: 'lock', color: 'amber' },
  misconfig: { label: 'Configuration', icon: 'sliders', color: 'amber' },
  vuln: { label: 'Security', icon: 'bug', color: 'amber' },
  ixp: { label: 'Peering', icon: 'nodes', color: 'amber' },
  root: { label: 'DNS', icon: 'globe', color: 'red' },
};

function incident(cat, title, detail, tech, opts = {}) {
  const e = {
    id: uid('ev'), category: cat, severity: opts.severity || 'warn', title, detail, tech,
    startedAt: S.clock.t, status: 'active', actions: opts.actions || [], autoResolveH: opts.autoResolveH || null,
    effects: opts.effects || {}, meta: opts.meta || {}, mitigation: null,
  };
  S.events.unshift(e);
  if (S.events.length > 30) S.events.length = 30;
  addLog(e.severity === 'crit' ? 'err' : 'warn', `${title} — ${detail}`, cat);
  toast(title, detail, e.severity === 'crit' ? 'error' : 'warn');
  return e;
}

export function makeEvent(forcedCat = null) {
  const cats = ['fiber', 'hardware', 'congestion', 'routeleak', 'hijack', 'ddos', 'power', 'dns', 'tls', 'misconfig', 'vuln', 'ixp', 'subsea', 'root'];
  let cat = forcedCat || weightedCat();
  const safePick = (arr) => arr.length ? pick(arr) : null;

  if (cat === 'subsea') {
    if (!S.links.some(l => l.kind === 'subsea' || l.kind === 'transit')) cat = 'fiber';
    else if (S.links.some(l => l.kind === 'subsea')) {
      const link = pick(S.links.filter(l => l.kind === 'subsea' && l.status === 'up'));
      if (!link) cat = 'fiber';
      else {
        link.status = 'down';
        const e = incident('subsea', `Submarine cable fault · ${link.name}`,
          `Repeater power fault on ${link.name}. Traffic is rerouting over alternate paths.`,
          `OTDR trace shows a shunt fault ${Math.round(1800 + Math.random() * 6000)} km from the landing station. The cable ship has been mobilised; repairs typically take 5–12 days. Leased capacity on this segment is unavailable.`,
          {
            severity: 'crit', autoResolveH: 72 + Math.random() * 96,
            meta: { linkId: link.id },
            actions: [
              { id: 'reroute', label: 'Reroute via alternate capacity', cost: Math.round(18000 * (link.capacity / 100 + 0.3)), hint: 'Restores service with +8 ms path latency' },
              { id: 'wait', label: 'Accept degraded service', cost: 0, hint: 'SLA penalties apply while down' },
            ],
          });
        return e;
      }
    }
  }

  if (cat === 'fiber') {
    const cands = S.links.filter(l => (l.kind === 'fiber' || l.kind === 'transit' || l.kind === 'ixp') && l.status === 'up');
    const link = safePick(cands);
    if (!link) cat = 'power';
    else {
      link.status = link.kind === 'transit' ? 'degraded' : 'down';
      const e = incident('fiber', 'Fiber cut on metro span',
        `Physical plant damage detected on ${link.name}. ${link.kind === 'transit' ? 'Capacity reduced to 30%.' : 'Circuit is down.'}`,
        `OTDR event at ${(Math.random() * 42 + 1).toFixed(1)} dB indicates a complete break, consistent with a third-party excavation strike. ${link.kind === 'transit' ? 'The provider has shifted traffic to a protection path with reduced bandwidth.' : 'No protected path is provisioned on this span.'}`,
        {
          severity: 'warn', autoResolveH: 8 + Math.random() * 20,
          meta: { linkId: link.id },
          actions: [
            { id: 'splice', label: 'Dispatch splice team', cost: 9500 + Math.round(link.capacity * 90), hint: 'Immediate repair, 2h restoration window' },
            { id: 'reroute', label: 'Shift traffic to alternate path', cost: 1500, hint: 'Requires spare backbone capacity' },
          ],
        });
      return e;
    }
  }

  if (cat === 'hardware') {
    const cands = S.devices.filter(d => d.status === 'online');
    const dev = safePick(cands);
    if (!dev) cat = 'power';
    else {
      dev.status = 'failed';
      const hw = HARDWARE[dev.model];
      const e = incident('hardware', `Hardware failure · ${dev.name}`,
        `${hw.name} has dropped off the management plane. Forwarding has stopped.`,
        `Redfish/iLO reports PSU ${Math.random() < .5 ? '2' : '1'} failure followed by thermal shutdown. ${hw.cat === 'router' ? 'BGP sessions are flapping; advertised prefixes remain but paths are withdrawn.' : 'Hosted workloads have failed over where redundancy exists.'}`,
        {
          severity: 'crit', autoResolveH: 24 + Math.random() * 24,
          meta: { deviceId: dev.id },
          actions: [
            { id: 'replace', label: `Replace unit (${Math.round(hw.price * 0.42 / 100) * 100 > 0 ? '$' + (Math.round(hw.price * 0.42)).toLocaleString() : '$0'})`, cost: Math.round(hw.price * 0.42), hint: '4h lead time, restores full capacity' },
            { id: 'failover', label: 'Fail over to redundant capacity', cost: 2500, hint: 'Partial service restored' },
          ],
        });
      return e;
    }
  }

  if (cat === 'power') {
    const site = safePick(S.sites.filter(s => s.status === 'online'));
    if (!site) cat = 'hardware';
    else {
      site.status = 'power';
      const e = incident('power', 'Utility power loss',
        `Site ${site.name} has lost utility feed A. Load is on UPS.`,
        `Feeder 4 kV event at the utility substation. UPS runtime is 18 minutes at current load. Diesel generators are ${Math.random() < .6 ? 'online but transfer switch did not close' : 'offline due to fuel pump failure'}.`,
        {
          severity: 'crit', autoResolveH: 3 + Math.random() * 5,
          meta: { siteId: site.id },
          actions: [
            { id: 'genset', label: 'Start generators / transfer load', cost: 7500, hint: 'Site returns to utility-equivalent operation' },
            { id: 'failover', label: 'Evacuate traffic to other PoPs', cost: 3500, hint: 'Capacity limited; requires anycast' },
          ],
        });
      return e;
    }
  }

  if (cat === 'routeleak') {
    const ses = safePick(S.bgp.sessions.filter(s => s.state === 'Established' && !s.leaking));
    if (!ses) cat = 'congestion';
    else {
      ses.leaking = true;
      const peer = W.byAsn.get(ses.peerAsn);
      const e = incident('routeleak', 'BGP route leak detected',
        `Peer ${ses.peerName} is announcing routes learned from its own upstreams.`,
        `Prefix count from ${ses.peerName} jumped to ${Math.round((peer?.prefixes || 500) * 40).toLocaleString()} (limit ${ses.importPolicy.maxPrefix.toLocaleString()}). AS_PATH contains unexpected transit. A route leak is redistributing traffic toward your network and saturating a link.`,
        {
          severity: 'crit', autoResolveH: 10 + Math.random() * 14,
          meta: { sessionId: ses.id },
          actions: [
            { id: 'filter', label: 'Apply inbound prefix filter', cost: 0, hint: 'Reject routes with unexpected AS_PATH; instant' },
            { id: 'shutdown', label: 'Administratively shut session', cost: 0, hint: 'Cuts peer off; may cause reachability loss' },
            { id: 'contact', label: 'Contact peer NOC', cost: 0, hint: 'Peer may fix in 6–12h' },
          ],
        });
      return e;
    }
  }

  if (cat === 'hijack') {
    const ann = safePick(S.bgp.announced.filter(a => a.status === 'announced' && !a.hijack));
    if (!ann) cat = 'misconfig';
    else {
      ann.hijack = true;
      const rogue = 64512 + Math.floor(Math.random() * 300000);
      S.worldState.hijacks.push({ prefix: ann.prefix, rogue, started: S.clock.t, resolved: false });
      const e = incident('hijack', 'BGP origin hijack in progress',
        `Prefix ${ann.prefix} is being originated by AS${rogue} with a more-specific /24.`,
        `Looking glass shows AS${rogue} announcing ${ann.prefix.replace(/\/\d+$/, '')}/24 with a short AS_PATH. ${S.bgp.settings.rpki ? 'RPKI ROV is enabled but the more-specific bypasses a non-ROA origin; peer filters are incomplete.' : 'No ROA exists for this prefix, so RPKI cannot invalidate the announcement.'} Traffic from a portion of the Internet is being blackholed.`,
        {
          severity: 'crit', autoResolveH: 12 + Math.random() * 24,
          meta: { prefix: ann.prefix, rogue, annId: ann.id },
          actions: [
            { id: 'roa', label: 'Publish ROA / tighten RPKI', cost: 2800, hint: 'Requires IP allocation; makes prefix cryptographically verifiable' },
            { id: 'contact', label: 'Escalate to upstreams & CERT', cost: 4200, hint: 'Peer pressure + abuse contact; 6–12h' },
            { id: 'morespecific', label: 'Announce /24 more-specifics', cost: 0, hint: 'Partial mitigation; reputation damage' },
          ],
        });
      return e;
    }
  }

  if (cat === 'ddos') {
    const svc = safePick(S.services.filter(x => x.status === 'active'));
    if (!svc) cat = 'congestion';
    else {
      const gbps = Math.round((8 + Math.random() * 240) * (1 + S.org.reputation / 80));
      const scrubber = S.devices.find(d => d.model === 'scrubber' && d.status === 'online');
      svc.ddos = true; svc.ddosGbps = gbps;
      const e = incident('ddos', 'Volumetric DDoS attack',
        `${gbps} Gbps of UDP reflection traffic is targeting ${svc.name}.`,
        `Traffic profile: NTP monlist and DNS ANY amplification from ${Math.round(gbps * 1400)} unique sources. PPS is ${Math.round(gbps * 1.4)} Mpps. ${scrubber ? 'Local scrubbing capacity is online and can absorb the attack.' : 'No scrubbing centre is deployed; upstream blackhole is the only immediate option.'}`,
        {
          severity: 'crit', autoResolveH: 2 + Math.random() * 4,
          meta: { serviceId: svc.id, gbps },
          actions: scrubber ? [
            { id: 'scrub', label: 'Activate scrubbing centre', cost: 1800, hint: 'Clean traffic forwarded; attack absorbed' },
            { id: 'blackhole', label: 'Upstream blackhole route', cost: 0, hint: 'Stops attack, service goes dark' },
          ] : [
            { id: 'upstream', label: 'Buy upstream scrubbing (emergency)', cost: 14000, hint: '3h activation; mitigates volumetric attack' },
            { id: 'blackhole', label: 'Upstream blackhole route', cost: 0, hint: 'Stops attack, service goes dark' },
          ],
        });
      return e;
    }
  }

  if (cat === 'dns') {
    const dom = safePick(S.domains.filter(d => d.status !== 'degraded'));
    if (!dom) cat = 'tls';
    else {
      dom.status = 'degraded';
      const auths = S.devices.filter(d => d.cat === 'dns' && d.status === 'online');
      const e = incident('dns', 'Authoritative DNS failure',
        `Nameserver for ${dom.name} is returning SERVFAIL.`,
        `${auths.length ? 'The primary authoritative resolver hit an RCODE 2 / FORMERR loop after a zone transfer.' : 'No authoritative DNS appliance is online.'} DNSSEC validators are returning bogus for signed records. Resolver caches are expiring, so failure will become total within the TTL (${Math.round(Math.random() * 300)}s).`,
        {
          severity: 'crit', autoResolveH: 3 + Math.random() * 6,
          meta: { domainId: dom.id },
          actions: [
            { id: 'failover', label: 'Promote secondary nameserver', cost: 0, hint: 'Requires 2+ DNS appliances online' },
            { id: 'restart', label: 'Restart DNS service & reload zone', cost: 900, hint: 'Rebuild zone from primary; flushes journal' },
          ],
        });
      return e;
    }
  }

  if (cat === 'tls') {
    const svc = safePick(S.services.filter(x => x.domain && x.status === 'active'));
    if (!svc) cat = 'misconfig';
    else {
      svc.tlsBroken = true;
      const dom = S.domains.find(d => d.name === svc.domain);
      const e = incident('tls', 'TLS certificate expiry',
        `Certificate for ${svc.domain} expired. HTTPS clients are rejecting the connection.`,
        `Not After: ${fmtDate(S.clock.t + 864e5)}. ACME renewal failed: the DNS-01 challenge could not publish _acme-challenge.${svc.domain} because the zone was not updated (SERVFAIL). OCSP stapling is also stale.`,
        {
          severity: 'warn', autoResolveH: 6 + Math.random() * 12,
          meta: { serviceId: svc.id, domainId: dom?.id },
          actions: [
            { id: 'renew', label: 'Issue replacement certificate', cost: 180, hint: 'Manual CSR; instant' },
            { id: 'http', label: 'Serve HTTP with HSTS disabled', cost: 0, hint: 'Temporary; customer trust impact' },
          ],
        });
      return e;
    }
  }

  if (cat === 'congestion') {
    const link = safePick(S.links.filter(l => l.status === 'up' && (l.capacity || 0) > 0).sort((a, b) => (b.utilization || 0) - (a.utilization || 0)).slice(0, 4));
    if (!link) cat = 'fiber';
    else {
      link.congested = true;
      const e = incident('congestion', 'Backbone congestion',
        `${link.name} is carrying more than 92% of committed capacity.`,
        `95th percentile has crossed the commit. TCP throughput collapse and bufferbloat are visible. Microbursts exceed the 100ms line-rate buffer; ECN marking is not enabled end-to-end.${link.kind === 'transit' ? ' Overage is billed at the burst rate.' : ''}`,
        {
          severity: 'warn', autoResolveH: 12 + Math.random() * 24,
          meta: { linkId: link.id },
          actions: [
            { id: 'qos', label: 'Apply QoS / traffic shaping', cost: 0, hint: 'Protects latency-sensitive classes' },
            { id: 'upgrade', label: 'Upgrade circuit capacity', cost: Math.round(link.capacity * 4200), hint: 'Permanent capacity increase; billed monthly' },
          ],
        });
      return e;
    }
  }

  if (cat === 'misconfig') {
    const ann = safePick(S.bgp.announced.filter(a => a.status === 'announced'));
    if (!ann) cat = 'tls';
    else {
      ann.status = 'withdrawn';
      const e = incident('misconfig', 'Routing policy misconfiguration',
        `Prefix ${ann.prefix} was withdrawn from all eBGP sessions.`,
        `A change to the export route-map replaced the prefix-list permit statement with an implicit deny. The configuration was committed without a looking-glass check. Upstreams retain the route until their hold time, then global visibility collapses.`,
        {
          severity: 'warn', autoResolveH: 2 + Math.random() * 4,
          meta: { annId: ann.id, prefix: ann.prefix },
          actions: [
            { id: 'reannounce', label: 'Restore export policy & re-announce', cost: 0, hint: 'Immediate' },
            { id: 'rollback', label: 'Roll back to last known good config', cost: 0, hint: 'Restores all prefixes' },
          ],
        });
      return e;
    }
  }

  if (cat === 'vuln') {
    const dev = safePick(S.devices.filter(d => d.status === 'online'));
    if (!dev) cat = 'hardware';
    else {
      dev.vulnerable = true; dev.health = Math.max(20, dev.health - 10);
      const cve = 40000 + Math.floor(Math.random() * 3000);
      const e = incident('vuln', 'Protocol implementation vulnerability',
        `CVE-2026-${cve} affects ${dev.name}.`,
        `A crafted BGP UPDATE with a malformed optional transitive attribute can trigger a heap overflow in the control-plane parser of ${HARDWARE[dev.model].name}. Remote, unauthenticated. A vendor patch is available but requires a maintenance window.`,
        {
          severity: 'warn', autoResolveH: 18 + Math.random() * 24,
          meta: { deviceId: dev.id, cve },
          actions: [
            { id: 'patch', label: 'Apply vendor patch & reboot', cost: 1200, hint: '30 min control-plane outage' },
            { id: 'mitigate', label: 'Apply ACL / disable affected feature', cost: 0, hint: 'Operational workaround' },
          ],
        });
      return e;
    }
  }

  if (cat === 'ixp') {
    const member = safePick(S.ixp.filter(x => x.status === 'active'));
    if (!member) cat = 'congestion';
    else {
      member.status = 'degraded';
      const e = incident('ixp', 'IXP fabric degradation',
        `Peering LAN at ${member.name} is lossy.`,
        `CRC errors and FCS rejects on multiple member ports. A broadcast storm is circulating on the peering VLAN; ARP/ND rate limiters are dropping legitimate traffic. BGP hold timers may expire.`,
        {
          severity: 'warn', autoResolveH: 4 + Math.random() * 8,
          meta: { ixpId: member.ixpId },
          actions: [
            { id: 'failover', label: 'Shift peering to transit backup', cost: 2200, hint: 'Preserves reachability, higher latency' },
            { id: 'wait', label: 'Monitor IXP NOC response', cost: 0, hint: 'Possible peer flaps' },
          ],
        });
      return e;
    }
  }

  if (cat === 'root') {
    const tld = safePick(S.domains.map(d => d.tld)) || 'com';
    S.worldState.rootIssueUntil = S.clock.t + (4 + Math.random() * 8) * 3600e3;
    const e = incident('root', 'Root server anomaly',
      `An anycast root instance is returning lame delegations for .${tld}.`,
      `A-root instance 198.41.0.4 in region ${pick(['EU', 'NA', 'APAC'])} is serving stale NS sets. DNSSEC validators are observing SERVFAIL on chain building for .${tld}. Resolvers with primed caches are unaffected until TTL expiry.`,
      {
        severity: 'crit', autoResolveH: 4 + Math.random() * 8,
        meta: { tld },
        actions: [
          { id: 'switch', label: 'Steer resolvers to alternate root instance', cost: 0, hint: 'Anycast withdrawal; immediate' },
          { id: 'wait', label: 'Wait for root operators', cost: 0, hint: 'Global impact may persist' },
        ],
      });
    return e;
  }

  /* fallback */
  return makeEvent('congestion');
}

function weightedCat() {
  const weights = { fiber: 16, hardware: 14, congestion: 13, routeleak: 10, hijack: 7, ddos: 10, power: 7, dns: 7, tls: 5, misconfig: 6, vuln: 5, ixp: 6, subsea: 3, root: 2 };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [k, v] of Object.entries(weights)) { r -= v; if (r <= 0) return k; }
  return 'fiber';
}

export function tickEvents() {
  for (const e of S.events) {
    if (e.status !== 'active') continue;
    if (e.autoResolveH && S.clock.t - e.startedAt >= e.autoResolveH * 3600e3) {
      restore(e, 'auto');
    }
  }
}

function restore(e, how) {
  if (e.status !== 'active') return;
  const m = e.meta || {};
  if (m.linkId) {
    const l = S.links.find(x => x.id === m.linkId);
    if (l) { l.status = 'up'; l.congested = false; }
  }
  if (m.deviceId) {
    const d = S.devices.find(x => x.id === m.deviceId);
    if (d) { d.status = 'online'; d.health = Math.max(80, d.health); d.vulnerable = false; }
  }
  if (m.siteId) {
    const s = S.sites.find(x => x.id === m.siteId);
    if (s) s.status = 'online';
    for (const d of S.devices.filter(x => x.siteId === m.siteId)) if (d.status === 'offline') d.status = 'online';
  }
  if (m.sessionId) {
    const s = S.bgp.sessions.find(x => x.id === m.sessionId);
    if (s) { s.leaking = false; s.prefixesRecv = Math.round(s.prefixesRecv / 40); }
  }
  if (m.prefix) {
    const ann = S.bgp.announced.find(a => a.prefix === m.prefix);
    if (ann) ann.hijack = false;
    for (const h of S.worldState.hijacks) if (h.prefix === m.prefix) h.resolved = true;
  }
  if (m.serviceId) {
    const s = S.services.find(x => x.id === m.serviceId);
    if (s) { s.ddos = false; s.ddosGbps = 0; s.tlsBroken = false; }
  }
  if (m.domainId) {
    const d = S.domains.find(x => x.id === m.domainId);
    if (d) d.status = 'active';
  }
  if (m.annId) {
    const a = S.bgp.announced.find(x => x.id === m.annId);
    if (a) a.status = 'announced';
  }
  if (m.ixpId) {
    const m2 = S.ixp.find(x => x.ixpId === m.ixpId);
    if (m2) m2.status = 'active';
  }
  if (e.category === 'root') S.worldState.rootIssueUntil = 0;
  e.status = 'resolved';
  e.resolvedAt = S.clock.t;
  e.resolvedBy = how;
  S.eventHistory.unshift(e);
  if (S.eventHistory.length > 120) S.eventHistory.length = 120;
  const idx = S.events.indexOf(e);
  if (idx >= 0) S.events.splice(idx, 1);
  addLog('ok', `${e.title} resolved ${how === 'auto' ? 'automatically' : 'by operator action'}`, 'event');

  /* host impact / learning */
  if (e.category === 'hijack') S.org.reputation = clamp(S.org.reputation - 1, 0, 100);
  if (e.category === 'ddos') S.stats.attacksMitigated++;
  if (e.category === 'fiber' || e.category === 'power') S.stats.downtimeMin += Math.round((S.clock.t - e.startedAt) / 60000 * 4);
}

export function resolveEvent(eventId, actionId) {
  const e = S.events.find(x => x.id === eventId);
  if (!e || e.status !== 'active') return { ok: false, err: 'Incident no longer active' };
  const action = e.actions.find(a => a.id === actionId);
  if (!action) return { ok: false, err: 'Unknown action' };
  if (action.cost > S.cash) return { ok: false, err: 'Insufficient cash' };
  S.cash -= action.cost;
  if (action.cost > 0) S.stats.opex += action.cost;
  S.finance.ledger.unshift({ t: S.clock.t, desc: `Incident response: ${e.title}`, amount: -action.cost, cat: 'incident' });

  if (actionId === 'wait' || actionId === 'contact') {
    e.autoResolveH = catWait(e.category);
    e.startedAt = S.clock.t;
    e.actions = e.actions.filter(a => a.id !== actionId);
    e.mitigation = action.label;
    toast('Mitigation in progress', `${e.title} — ${action.label}`, 'warn');
    addLog('warn', `${e.title}: ${action.label}`, 'event');
    return { ok: true, msg: action.label };
  }

  if (actionId === 'blackhole') {
    const svc = S.services.find(x => x.id === e.meta.serviceId);
    if (svc) { svc.ddos = false; svc.blackholedUntil = S.clock.t + 6 * 3600e3; }
    restore(e, 'blackhole');
    toast('Blackhole deployed', 'Attack traffic dropped; service unavailable for 6h', 'warn');
    return { ok: true };
  }
  if (actionId === 'http') {
    const svc = S.services.find(x => x.id === e.meta.serviceId);
    if (svc) svc.tlsBroken = false;
    restore(e, 'insecure-http');
    S.org.reputation = clamp(S.org.reputation - 2, 0, 100);
    return { ok: true };
  }
  if (actionId === 'morespecific') {
    restore(e, 'morespecific');
    S.org.reputation = clamp(S.org.reputation - 3, 0, 100);
    if (e.meta.prefix) {
      const ann = S.bgp.announced.find(a => a.prefix === e.meta.prefix);
      if (ann) ann.visibility = Math.max(40, ann.visibility);
    }
    return { ok: true };
  }
  if (actionId === 'upgrade') {
    const l = S.links.find(x => x.id === e.meta.linkId);
    if (l) { l.capacity = Math.round(l.capacity * 2); l.cost = Math.round(l.cost * 1.7); l.congested = false; }
    restore(e, 'upgraded');
    addLog('ok', 'Backbone circuit upgraded and congestion cleared', 'infra');
    return { ok: true };
  }

  restore(e, 'action');
  toast('Incident resolved', `${e.title} — ${action.label}`, 'success');
  return { ok: true };
}

function catWait(cat) { return { hijack: 8, ddos: 3, dns: 3, fiber: 6, hardware: 12, power: 3, routeleak: 8, tls: 4, root: 4, ixp: 4, subsea: 72, congestion: 12, misconfig: 2, vuln: 12 }[cat] || 6; }

export function eventLoss() {
  let loss = 0;
  for (const e of activeIncidents()) {
    if (e.category === 'ddos' || e.category === 'hijack') loss += 0.12;
    if (e.category === 'dns' || e.category === 'tls') loss += 0.05;
    if (e.category === 'subsea') loss += 0.04;
    if (e.category === 'root') loss += 0.03;
  }
  return clamp(loss, 0, 0.45);
}

export function eventSiteDown(siteId) {
  return S.events.some(e => e.status === 'active' && e.meta.siteId === siteId);
}

export function injectDrill(category = null) {
  const e = makeEvent(category);
  e.drill = true;
  return e;
}

const WORLD_FEED = [
  [1299, 'Arelion turned up a new 400G route between Stockholm and Frankfurt.'],
  [3356, 'Lumen completed a 200G capacity upgrade on its US backbone.'],
  [13335, 'Cloudflare expanded anycast coverage in Lagos and Nairobi.'],
  [2914, 'NTT activated a new PoP in Jakarta.'],
  [6939, 'Hurricane Electric added a 100G peering port at AMS-IX.'],
  [15169, 'Google began rolling out a new TCP congestion control experiment in EU.'],
  [20940, 'Akamai signed a new edge deployment with an ISP in São Paulo.'],
  [174, 'Cogent and a regional ISP reached a new settlement-free peering agreement.'],
  [16509, 'AWS launched a new Local Zone in Perth.'],
  [8075, 'Microsoft completed maintenance on its Azure edge in Amsterdam.'],
  [7018, 'AT&T withdrew a dozen more-specific routes after a customer misconfiguration.'],
  [12956, 'Telxius lit a new fibre pair on the MAREA system.'],
  [60068, 'CDN77 reported record cache hit ratio across EMEA.'],
  [24940, 'Hetzner added a new availability zone.'],
];
export function worldFlavor() {
  const item = pick(WORLD_FEED);
  const net = W.byAsn.get(item[0]);
  const ev = {
    id: uid('wf'), category: 'world', severity: 'info', title: `AS${item[0]} · ${net?.name || 'Global network'}`,
    detail: item[1], tech: 'World routing event — no direct impact on your network.', startedAt: S.clock.t,
    status: 'resolved', resolvedAt: S.clock.t, world: true,
  };
  S.eventHistory.unshift(ev);
  if (S.eventHistory.length > 120) S.eventHistory.length = 120;
}
