/* Milestones. Progression is emergent: these are optional targets, not gates. */
import { S } from './state.js';

export const OBJECTIVES = [
  { id:'transit', group:'Foundation', title:'Secure dedicated transit', desc:'Lease a transit circuit from an ISP.', reward:12000, rep:2,
    check:s => s.links.some(l => l.kind === 'transit' && l.status !== 'down'),
    progress:s => Math.min(1, s.links.filter(l => l.kind === 'transit').length) },
  { id:'local', group:'Foundation', title:'Operate a live service', desc:'Run at least one customer-facing service from your own rack.', reward:8000, rep:2,
    check:s => s.services.length > 0 && s.services.some(x => x.status === 'active'),
    progress:s => Math.min(1, s.services.filter(x => x.status === 'active').length) },
  { id:'domain', group:'Naming', title:'Register a domain name', desc:'Pick a name at a registrar and create an authoritative zone.', reward:15000, rep:3,
    check:s => s.domains.length > 0, progress:s => Math.min(1, s.domains.length) },
  { id:'public', group:'Naming', title:'Serve a domain over TLS', desc:'Attach a registered domain to a public service and enable TLS 1.3.', reward:25000, rep:4,
    check:s => s.services.some(x => x.domain && x.features.includes('tls') && x.status === 'active'),
    progress:s => Math.min(1, s.services.filter(x => x.domain && x.features.includes('tls')).length) },
  { id:'asn', group:'Autonomy', title:'Obtain an Autonomous System Number', desc:'Submit an ASN request through your RIR.', reward:40000, rep:6,
    check:s => !!s.asn, progress:s => s.asn ? 1 : 0 },
  { id:'addresses', group:'Autonomy', title:'Receive a provider-independent allocation', desc:'Get IPv4 and IPv6 space registered in the RIR.', reward:30000, rep:5,
    check:s => s.allocations.some(a => a.source === 'rir' && a.version === 4),
    progress:s => s.allocations.some(a => a.source === 'rir') ? 1 : 0 },
  { id:'bgp', group:'Autonomy', title:'Bring up eBGP', desc:'Establish a BGP session and announce your prefix.', reward:50000, rep:8,
    check:s => s.bgp.sessions.some(x => x.state === 'Established') && s.bgp.announced.length > 0,
    progress:s => s.bgp.sessions.some(x => x.state === 'Established') ? 0.6 : 0 },
  { id:'ixp', group:'Peering', title:'Join an Internet Exchange', desc:'Take a port at an IXP and connect your router to the fabric.', reward:45000, rep:7,
    check:s => s.ixp.some(x => x.status === 'active'), progress:s => s.ixp.length ? 1 : 0 },
  { id:'peer', group:'Peering', title:'Negotiate settlement-free peering', desc:'Maintain two established peering sessions at an IXP.', reward:60000, rep:9,
    check:s => s.bgp.sessions.filter(x => x.kind === 'peer' && x.state === 'Established').length >= 2,
    progress:s => Math.min(1, s.bgp.sessions.filter(x => x.kind === 'peer' && x.state === 'Established').length / 2) },
  { id:'dnssec', group:'Hardening', title:'Sign your zones with DNSSEC', desc:'Enable DNSSEC and publish DS records at the parent.', reward:35000, rep:8,
    check:s => s.domains.some(d => d.dnssec && d.zone.records.some(r => r.type === 'DS')),
    progress:s => s.domains.some(d => d.dnssec) ? 0.6 : 0 },
  { id:'rpki', group:'Hardening', title:'Deploy RPKI origin validation', desc:'Validate BGP announcements against ROAs and reject invalid origins.', reward:55000, rep:10,
    check:s => s.bgp.settings.rpki === true && s.allocations.some(a => a.roa),
    progress:s => (s.bgp.settings.rpki ? 0.5 : 0) + (s.allocations.some(a => a.roa) ? 0.5 : 0) },
  { id:'ddos', group:'Hardening', title:'Build DDoS mitigation capacity', desc:'Deploy a scrubbing system and enable it for a service.', reward:65000, rep:9,
    check:s => s.devices.some(d => d.cat === 'security' && d.model === 'scrubber' && d.status === 'online'),
    progress:s => s.devices.some(d => d.model === 'scrubber') ? 1 : 0 },
  { id:'customers', group:'Scale', title:'Reach 25,000 end customers', desc:'Grow your customer base across any service lines.', reward:90000, rep:12,
    check:s => s.services.reduce((a, x) => a + x.customers, 0) >= 25000,
    progress:s => Math.min(1, s.services.reduce((a, x) => a + x.customers, 0) / 25000) },
  { id:'regions', group:'Scale', title:'Operate in three regions', desc:'Deploy PoPs on three continents.', reward:160000, rep:15,
    check:s => new Set(s.sites.filter(x => x.status !== 'planned').map(x => x.region)).size >= 3,
    progress:s => Math.min(1, new Set(s.sites.map(x => x.region)).size / 3) },
  { id:'backbone', group:'Scale', title:'Build a 100 Gbps backbone', desc:'Aggregate 100 Gbps of usable inter-site and transit capacity.', reward:180000, rep:16,
    check:s => s.links.filter(l => l.status === 'up').reduce((a, l) => a + l.capacity, 0) >= 100,
    progress:s => Math.min(1, s.links.filter(l => l.status === 'up').reduce((a, l) => a + l.capacity, 0) / 100) },
  { id:'lanes', group:'Scale', title:'Serve 250,000 customers', desc:'Become a significant regional service provider.', reward:260000, rep:18,
    check:s => s.services.reduce((a, x) => a + x.customers, 0) >= 250000,
    progress:s => Math.min(1, s.services.reduce((a, x) => a + x.customers, 0) / 250000) },
  { id:'global', group:'Global', title:'Operate a global carrier', desc:'Five regions, 1 Tbps of capacity and 50 established BGP sessions.', reward:750000, rep:30,
    check:s => new Set(s.sites.map(x => x.region)).size >= 5 &&
      s.links.filter(l => l.status === 'up').reduce((a, l) => a + l.capacity, 0) >= 1000 &&
      s.bgp.sessions.filter(x => x.state === 'Established').length >= 50,
    progress:s => Math.min(1, (new Set(s.sites.map(x => x.region)).size / 5 +
      Math.min(1, s.links.filter(l => l.status === 'up').reduce((a, l) => a + l.capacity, 0) / 1000) +
      Math.min(1, s.bgp.sessions.filter(x => x.state === 'Established').length / 50)) / 3) },
];

export function evaluateObjectives() {
  const newly = [];
  for (const o of OBJECTIVES) {
    if (S.objectives.done[o.id]) continue;
    try { if (o.check(S)) newly.push(o); } catch {}
  }
  return newly;
}
