/* Hierarchical DNS: zones, records, delegation, recursion, caching, DNSSEC. */
import { S } from './state.js';
import { uid, ipToInt, intToIp, haversine, fmtLatency } from '../lib/util.js';
import { CITY } from '../data/world.js';
import { TLD } from '../data/catalog.js';

const WORLD_DNS = {
  'google.com': { a: ['142.250.72.14', '142.250.74.46'], mx: ['10 smtp.google.com'], ns: ['ns1.google.com', 'ns2.google.com'], ttl: 300 },
  'cloudflare.com': { a: ['104.16.132.229', '104.16.133.229'], ns: ['ns3.cloudflare.com', 'ns4.cloudflare.com'], ttl: 300 },
  'example.com': { a: ['93.184.216.34'], aaaa: ['2606:2800:220:1:248:1893:25c8:1946'], mx: ['0 .'], ns: ['a.iana-servers.net', 'b.iana-servers.net'], ttl: 86400 },
  'wikipedia.org': { a: ['208.80.154.224'], ns: ['ns0.wikimedia.org', 'ns1.wikimedia.org'], ttl: 600 },
  'github.com': { a: ['140.82.112.3'], ns: ['ns-1283.awsdns-32.org'], ttl: 60 },
  'netflix.com': { a: ['54.237.226.150'], ns: ['ns-81.awsdns-10.com'], ttl: 60 },
  'cloudflare-dns.com': { a: ['104.16.248.249'], ns: ['ns3.cloudflare.com'], ttl: 300 },
  'ietf.org': { a: ['104.16.45.99'], ns: ['ns0.amsl.com'], ttl: 3600 },
  'icann.org': { a: ['192.0.47.6'], ns: ['a.iana-servers.net'], ttl: 3600 },
  'ripe.net': { a: ['193.0.6.139'], ns: ['ns.ripe.net'], ttl: 3600 },
};

export function slugify(name) { return name.toLowerCase().replace(/[^a-z0-9]/g, ''); }

export function ensureDnsState() {
  if (!S.dnsCache) S.dnsCache = [];
  if (!S.resolver) S.resolver = { cacheHits: 0, cacheMisses: 0, queries: 0, validationFailures: 0 };
}

export function serviceIp(svc, idx = 0) {
  const alloc = S.allocations.find(a => a.version === 4 && a.siteId === svc.siteId && a.source === 'rir')
    || S.allocations.find(a => a.version === 4 && a.source === 'rir')
    || S.allocations.find(a => a.version === 4 && a.siteId === svc.siteId)
    || S.allocations[0];
  if (!alloc) return '192.0.2.10';
  const base = ipToInt(alloc.prefix.split('/')[0]);
  const used = S.services.findIndex(x => x.id === svc.id);
  return intToIp((base + 11 + Math.max(0, used) + idx) >>> 0);
}

export function dnsNsFor(dom) {
  const dnsDevices = S.devices.filter(d => d.cat === 'dns' && d.status === 'online');
  if (dnsDevices.length >= 2) {
    return dnsDevices.slice(0, 2).map((d, i) => ({
      host: `ns${i + 1}.${dom.name}`,
      ip: intToIp(ipToInt(allocIpFor(d.siteId)) + 53 + i),
      siteId: d.siteId,
    }));
  }
  return [
    { host: `ns1.${dom.name}`, ip: intToIp(ipToInt(allocIpFor(dnsDevices[0]?.siteId || S.sites[0]?.id)) + 53), siteId: dnsDevices[0]?.siteId || S.sites[0]?.id },
    { host: `ns2.${dom.name}`, ip: intToIp(ipToInt(allocIpFor(S.sites[1]?.id || S.sites[0]?.id)) + 54), siteId: S.sites[1]?.id || S.sites[0]?.id },
  ];
}
function allocIpFor(siteId) {
  const a = S.allocations.find(x => x.version === 4 && x.siteId === siteId && x.source === 'rir')
    || S.allocations.find(x => x.version === 4 && x.siteId === siteId)
    || S.allocations[0];
  return a ? a.prefix.split('/')[0] : '192.0.2.0';
}

export function createZone(name, tld, opts = {}) {
  const t = TLD[tld] || TLD.com;
  const dom = {
    id: uid('dom'), name, tld, registrar: opts.registrar || 'Nexus Registrar', created: S.clock.t,
    expires: S.clock.t + 365 * 864e5, autoRenew: true, dnssec: false, status: 'active',
    zone: { serial: Math.floor(S.clock.t / 1000) % 4294967295, records: [], ns: [] },
  };
  const ns = dnsNsFor(dom);
  dom.zone.ns = ns;
  const records = dom.zone.records;
  const push = (r) => records.push({ id: uid('rr'), ttl: 3600, ...r });
  push({ name: '@', type: 'SOA', value: `ns1.${name}. hostmaster.${name}. ${dom.zone.serial} 7200 3600 1209600 300`, ttl: 3600 });
  ns.forEach(n => push({ name: '@', type: 'NS', value: n.host, ttl: 3600 }));
  ns.forEach(n => push({ name: n.host.split('.')[0], type: 'A', value: n.ip, ttl: 3600 }));
  push({ name: '@', type: 'A', value: opts.ip || intToIp(ipToInt(allocIpFor(opts.siteId || S.sites[0].id)) + 20), ttl: 300 });
  push({ name: 'www', type: 'CNAME', value: name + '.', ttl: 300 });
  push({ name: '@', type: 'MX', value: `10 mail.${name}.`, ttl: 3600, priority: 10 });
  push({ name: 'mail', type: 'A', value: intToIp(ipToInt(allocIpFor(opts.siteId || S.sites[0].id)) + 25), ttl: 3600 });
  push({ name: '@', type: 'TXT', value: 'v=spf1 mx -all', ttl: 3600 });
  push({ name: '@', type: 'CAA', value: `0 issue "letsencrypt.org"`, ttl: 3600 });
  if (opts.dnssec) {
    dom.dnssec = true;
    push({ name: '@', type: 'DS', value: `${20840} 13 2 ${hex(64)}`, ttl: 86400 });
    push({ name: '@', type: 'DNSKEY', value: `257 3 13 ${base64ish(86)}`, ttl: 86400 });
    push({ name: '@', type: 'RRSIG', value: `A 13 2 300 20260701000000 20260601000000 20840 ${name}. ${base64ish(64)}`, ttl: 300 });
  }
  return dom;
}

function hex(n) { return [...Array(n)].map(() => '0123456789ABCDEF'[Math.floor(Math.random() * 16)]).join(''); }
function base64ish(n) { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; return [...Array(n)].map(() => c[Math.floor(Math.random() * c.length)]).join(''); }

export function bumpSerial(dom) {
  dom.zone.serial = (dom.zone.serial + 1) % 4294967295;
  const soa = dom.zone.records.find(r => r.type === 'SOA');
  if (soa) {
    const parts = soa.value.split(' ');
    parts[2] = dom.zone.serial;
    soa.value = parts.join(' ');
  }
}

export function addRecord(dom, rec) {
  const r = { id: uid('rr'), ttl: 300, name: '@', type: 'A', value: '', ...rec };
  dom.zone.records.push(r);
  bumpSerial(dom);
  return r;
}
export function deleteRecord(dom, id) {
  const i = dom.zone.records.findIndex(r => r.id === id);
  if (i >= 0) { dom.zone.records.splice(i, 1); bumpSerial(dom); }
}

export function enableDnssec(dom) {
  dom.dnssec = true;
  if (!dom.zone.records.some(r => r.type === 'DS')) {
    addRecord(dom, { name: '@', type: 'DS', value: `20840 13 2 ${hex(64)}`, ttl: 86400 });
    addRecord(dom, { name: '@', type: 'DNSKEY', value: `257 3 13 ${base64ish(86)}`, ttl: 86400 });
    addRecord(dom, { name: '@', type: 'RRSIG', value: `A 13 2 300 20260701000000 20260601000000 20840 ${dom.name}. ${base64ish(64)}`, ttl: 300 });
  }
  bumpSerial(dom);
}

export function zoneHealth(dom) {
  let score = 100;
  const issues = [];
  const ns = dom.zone.records.filter(r => r.type === 'NS');
  if (ns.length < 2) { score -= 25; issues.push('Only one NS record — no redundancy'); }
  for (const n of ns) {
    const glue = dom.zone.records.find(r => r.type === 'A' && r.name === n.value.split('.').slice(0, -2).join('.'));
    if (!glue) issues.push(`Missing in-bailiwick glue for ${n.value}`);
  }
  const auths = S.devices.filter(d => d.cat === 'dns' && d.status === 'online');
  if (!auths.length) { score -= 60; issues.push('No authoritative DNS server online'); }
  if (auths.length === 1) { score -= 15; issues.push('Single authoritative server'); }
  if (dom.dnssec) {
    if (!dom.zone.records.some(r => r.type === 'DS')) { score -= 20; issues.push('DNSSEC enabled without DS'); }
    if (!auths.some(d => d.status === 'online')) { score -= 20; issues.push('DNSSEC validator cannot reach signer'); }
  } else issues.push('Zone is unsigned — vulnerable to cache poisoning');
  return { score: Math.max(0, score), issues, nscount: ns.length };
}

function relativeName(full, zone) {
  const f = full.replace(/\.$/, '').toLowerCase();
  if (f === zone) return '@';
  if (f.endsWith('.' + zone)) return f.slice(0, -zone.length - 1);
  return null;
}

export function findZone(name) {
  const n = name.replace(/\.$/, '').toLowerCase();
  let best = null;
  for (const d of S.domains) {
    if (n === d.name || n.endsWith('.' + d.name)) {
      if (!best || d.name.length > best.name.length) best = d;
    }
  }
  return best;
}

export function answersFor(dom, name, type) {
  const rel = relativeName(name, dom.name);
  if (rel == null) return null;
  const recs = dom.zone.records.filter(r => r.name.toLowerCase() === rel && r.type !== 'RRSIG' && r.type !== 'DNSKEY' && r.type !== 'DS');
  let matches = recs.filter(r => r.type === type);
  if (type !== 'CNAME') {
    const cn = recs.find(r => r.type === 'CNAME');
    if (cn) return { type: 'CNAME', records: [cn], chain: cn.value.replace(/\.$/, '') };
  }
  if (!matches.length) {
    const wild = dom.zone.records.filter(r => r.name === '*' && r.type === type);
    if (wild.length) matches = wild;
  }
  return { type, records: matches, chain: null };
}

export function resolve(nameRaw, type = 'A', opts = {}) {
  ensureDnsState();
  const name = String(nameRaw || '').trim().replace(/\.$/, '').toLowerCase();
  const t = String(type).toUpperCase();
  const steps = [];
  const started = performance.now();
  const add = (from, to, ms, msg, kind = 'query', extra = {}) => steps.push({ from, to, ms, msg, kind, ...extra });
  S.resolver.queries++;

  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(name)) {
    return { ok: false, status: 'FORMERR', answer: [], steps: [{ from: 'stub', to: 'resolver', msg: 'Malformed query name', kind: 'error' }], dnssec: '-', latency: 0 };
  }

  /* cache */
  if (opts.cache !== false) {
    const hit = S.dnsCache.find(c => c.name === name && c.type === t && c.expires > S.clock.t);
    if (hit) {
      S.resolver.cacheHits++;
      add('stub', 'cache', 0.2, `cache HIT · TTL ${Math.max(0, Math.round((hit.expires - S.clock.t) / 1000))}s remaining`, 'cache');
      return {
        ok: hit.status === 'NOERROR', status: hit.status, answer: hit.answer,
        steps, dnssec: hit.dnssec || '-', latency: 0.4, cached: true,
      };
    }
    S.resolver.cacheMisses++;
  }

  /* world domains */
  const base = name.split('.').slice(-2).join('.');
  const world = WORLD_DNS[base];
  if (!world && !findZone(name)) {
    add('stub', 'resolver', 0.4, `udp 53 → recursive resolver`);
    add('resolver', 'a.root-servers.net', 11.2, `NS . (198.41.0.4): no delegation for ${name.split('.').pop()}`, 'root');
    add('resolver', 'stub', 0.1, `NXDOMAIN · NXDOMAIN (no such domain)`, 'error');
    return { ok: false, status: 'NXDOMAIN', answer: [], steps, dnssec: '-', latency: 12.7, cached: false };
  }
  if (world && !findZone(name)) {
    let ans = [];
    if (t === 'A') ans = (world.a || []).map(v => ({ name, type: 'A', value: v, ttl: world.ttl }));
    else if (t === 'AAAA') ans = (world.aaaa || []).map(v => ({ name, type: 'AAAA', value: v, ttl: world.ttl }));
    else if (t === 'MX') ans = (world.mx || []).map(v => ({ name, type: 'MX', value: v, ttl: world.ttl }));
    else if (t === 'NS') ans = (world.ns || []).map(v => ({ name, type: 'NS', value: v, ttl: world.ttl }));
    else if (t === 'TXT') ans = [{ name, type: 'TXT', value: '"v=spf1 include:_spf.google.com ~all"', ttl: 300 }];
    add('stub', 'resolver', 0.4, `udp 53 → resolver (RD=1)`);
    add('resolver', 'a.root-servers.net', 11.2, `NS . → referral  ${name.split('.').pop().toUpperCase()}`, 'root');
    add('resolver', 'a.gtld-servers.net', 9.4, `NS ${base} → referral  ${world.ns[0]}`, 'tld');
    add('resolver', world.ns[0], 17.8, `${t} ${name} → ${ans.length} answer(s)`, 'auth');
    add('resolver', 'stub', 0.3, `NOERROR · ${ans.length} answer(s) · TTL ${world.ttl}`, 'answer');
    S.dnsCache.push({ name, type: t, answer: ans, status: 'NOERROR', expires: S.clock.t + 300 * 1000, dnssec: 'signed' });
    return { ok: true, status: 'NOERROR', answer: ans, steps, dnssec: 'signed', latency: 39.1, cached: false };
  }

  const zone = findZone(name);
  add('stub', 'resolver', 0.4, `udp 53 → resolver (RD=1, EDNS0 1232)`);
  const tld = '.'.split('.').concat(name.split('.').pop())[0];
  add('resolver', 'a.root-servers.net', 11.2, `NS . (198.41.0.4) → referral  ${name.split('.').pop().toUpperCase()}`, 'root');
  add('resolver', `a.${name.split('.').pop()}-servers.net`, 9.4, `delegation  ${zone.name} → ${zone.zone.ns.map(n => n.host).join(', ')}`, 'tld');

  const authDevs = S.devices.filter(d => d.cat === 'dns' && d.status === 'online');
  if (!authDevs.length) {
    add('resolver', zone.zone.ns[0]?.host || 'ns1', 5000, `SERVFAIL · no authoritative server reachable`, 'error');
    S.resolver.validationFailures++;
    return { ok: false, status: 'SERVFAIL', answer: [], steps, dnssec: 'bogus', latency: 5000, cached: false };
  }

  /* DNSSEC chain */
  let dnssec = 'insecure';
  if (zone.dnssec) {
    const ds = zone.zone.records.find(r => r.type === 'DS');
    const dnskey = zone.zone.records.find(r => r.type === 'DNSKEY');
    const sig = zone.zone.records.find(r => r.type === 'RRSIG');
    if (ds && dnskey && sig) {
      add('resolver', 'parent DS', 2.1, `DS ${zone.name} · key tag 20840 · alg 13 (ECDSAP256)`, 'dnssec');
      add('resolver', zone.zone.ns[0]?.host || 'ns1', 6.7, `DNSKEY ok · RRSIG valid · chain of trust INTACT`, 'dnssec');
      dnssec = 'secure';
    } else {
      add('resolver', 'parent DS', 2.1, `DS absent — zone claims signed but chain is broken`, 'error');
      dnssec = 'bogus';
    }
  } else {
    add('resolver', 'parent DS', 1.2, `no DS · zone unsigned (insecure delegation)`, 'dnssec');
  }

  const found = answersFor(zone, name, t);
  if (!found) {
    add('resolver', zone.zone.ns[0]?.host || 'ns1', 8.3, `NOERROR · NODATA (name exists, no ${t})`, 'auth');
    return { ok: false, status: 'NODATA', answer: [], steps, dnssec, latency: 30, cached: false };
  }
  let answers = found.records.map(r => ({ name: r.name === '@' ? zone.name : r.name + '.' + zone.name, type: r.type, value: r.value, ttl: r.ttl }));
  let status = 'NOERROR';
  if (found.chain && t !== 'CNAME') {
    const target = found.chain;
    const z2 = findZone(target);
    if (z2) {
      const f2 = answersFor(z2, target, t);
      if (f2) answers = answers.concat(f2.records.map(r => ({ name: target, type: r.type, value: r.value, ttl: r.ttl })));
    }
    add('resolver', zone.zone.ns[0]?.host || 'ns1', 3.4, `CNAME chain → ${target}`, 'auth');
  }
  if (!answers.length) status = 'NODATA';
  const ttl = Math.min(...answers.map(a => +a.ttl || 300), 3600);
  add('resolver', zone.zone.ns[0]?.host || 'ns1', 8.3, `${status} · ${answers.length} answer(s) · AA=1 · TTL ${ttl}`, 'auth');
  add('resolver', 'stub', 0.2, `${status} · DNSSEC ${dnssec.toUpperCase()}`, 'answer');
  if (status === 'NOERROR') {
    S.dnsCache.push({ name, type: t, answer: answers, status, expires: S.clock.t + ttl * 1000, dnssec });
    if (S.dnsCache.length > 200) S.dnsCache.shift();
  }
  const latency = +(24 + Math.random() * 12).toFixed(1);
  return { ok: status === 'NOERROR', status, answer: answers, steps, dnssec, latency, cached: false, ttl };
}

/* Query the structured world for TCP/UDP reachability and traceroute. */
export function hostReachable(host) {
  if (!host) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
  const r = resolve(host, 'A', { cache: false });
  return r.ok;
}
