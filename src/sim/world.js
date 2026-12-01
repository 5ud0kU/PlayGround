/* Deterministic generation of the global Internet graph. */
import { NETWORKS, CITIES, CITY, IXPS, IXP, CABLES } from '../data/world.js';
import { mulberry32, randPublicPrefix, pick } from '../lib/util.js';

const PRE = ['Aurora','Zenith','Vantage','Cobalt','Meridian','Northwind','Solstice','Atlas','Helix','Orion','Terra','Nimbus',
  'Kestrel','Pacific','Baltic','Cascade','Summit','Silver','Granite','Crescent','Horizon','Vector','Delta','Vertex','Alpine',
  'Titan','Nova','Prime','Apex','Cedar','Falcon','Harbor','Iron','Jade','Lumen','Mosaic','Nexus','Onyx','Pioneer','Quartz',
  'Redwood','Sable','Trident','Umbra','Vega','Wave','Xenon','Yellowstone','Zephyr','Amber','Borealis','Cygnus','Drift','Echo',
  'Frontier','Glacier','Halo','Indigo','Juniper','Keystone','Lantern','Mirage','Neptune','Obsidian','Polar','Quantum','Ridge',
  'Stellar','Thunder','Uplink','Velocity','Willow','Axis','Byte','Circuit','Data','Edge','Fiber','Grid','Host','Infra','Link'];
const SUF = ['Networks','Telecom','Broadband','Cable','Connect','Communications','Fiber','Internet','Online','Systems',
  'Hosting','Cloud','Data','Digital','Services','Group','ISP','Media','Mobile','Net','Wireless','Works','Technologies','Link'];

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

export function generateWorld(seed = 861204) {
  const rng = mulberry32(seed);
  const asns = [], byAsn = new Map(), used = new Set();
  const cityList = CITIES;

  const add = (obj) => { asns.push(obj); byAsn.set(obj.asn, obj); used.add(obj.asn); };

  for (const n of NETWORKS) {
    if (used.has(n.asn)) continue;
    const c = CITY[n.city] || CITY.ams;
    add({
      ...n, lat: c.lat + (rng() - 0.5) * 0.5, lon: c.lon + (rng() - 0.5) * 0.5,
      cityName: c.name, country: c.country, region: c.region,
      ix: (n.ix || []).filter(id => IXP[id]), up: [], curated: true,
      prefixes: Math.round(20 + rng() * 900 + (n.tier === 1 ? 2000 : 0)),
      traffic: 5 + rng() * 40, color: n.kind === 'content' ? '#a294ff' : n.kind === 'cdn' ? '#ff7ac2'
        : n.kind === 'cloud' ? '#63a4ff' : n.kind === 'isp' ? '#3fdcff' : n.tier === 1 ? '#ffb454' : '#7890a6',
    });
  }

  const regionWeights = [['EU', .24], ['NA', .23], ['APAC', .26], ['LATAM', .13], ['MEA', .14]];
  const citiesByRegion = {};
  for (const c of cityList) (citiesByRegion[c.region] ||= []).push(c);
  const tier1 = asns.filter(a => a.tier === 1);

  const genName = () => {
    let name = pick(PRE) + ' ' + pick(SUF);
    if (byAsn.size > 0 && [...byAsn.values()].some(a => a.name === name)) name = pick(PRE) + ' ' + pick(PRE) + ' ' + pick(SUF);
    return name;
  };

  const N = 1750;
  for (let i = 0; i < N; i++) {
    let r = rng(), region = 'EU';
    let acc = 0; for (const [reg, w] of regionWeights) { acc += w; if (r <= acc) { region = reg; break; } }
    const cs = citiesByRegion[region];
    const totalMarket = cs.reduce((s, c) => s + c.market, 0);
    let rr = rng() * totalMarket, city = cs[0];
    for (const c of cs) { rr -= c.market; if (rr <= 0) { city = c; break; } }

    const tier = rng() < 0.24 ? 2 : 3;
    const kr = rng();
    const kind = tier === 2
      ? (kr < .62 ? 'isp' : kr < .78 ? 'transit' : kr < .92 ? 'cloud' : 'hosting')
      : (kr < .38 ? 'isp' : kr < .58 ? 'enterprise' : kr < .76 ? 'hosting' : kr < .9 ? 'content' : 'research');

    let asn;
    do { asn = 64512 + Math.floor(rng() * 355000); } while (used.has(asn));

    const regionIx = IXPS.filter(x => x.region === region);
    const ix = [];
    if (regionIx.length) {
      ix.push(pick(regionIx).id);
      if (rng() < .22) { const second = pick(IXPS.filter(x => x.region !== region)).id; if (!ix.includes(second)) ix.push(second); }
    }
    const obj = {
      asn, name: genName(), tier, kind, curated: false,
      cityName: city.name, country: city.country, region,
      lat: city.lat + (rng() - .5) * 3.4, lon: city.lon + (rng() - .5) * 3.4,
      ix, up: [], prefixes: Math.round(3 + rng() * (tier === 2 ? 380 : 45)),
      traffic: 0.15 + rng() * (tier === 2 ? 8 : 1.4),
      color: kind === 'content' ? '#a294ff' : kind === 'hosting' ? '#63a4ff' : kind === 'enterprise' ? '#7890a6' : '#3fdcff',
    };
    add(obj);
  }

  /* Provider selection. Generated networks attach to a regional tier-2 or tier-1. */
  const regionalHubs = {};
  for (const a of asns) {
    const hubPool = asns.filter(x => x !== a && (x.tier <= 2) &&
      (x.region === a.region || x.tier === 1) && (x.kind === 'isp' || x.kind === 'transit' || x.tier === 1));
    if (!hubPool.length) continue;
    const near = hubPool.sort((p, q) => dist(p, a) - dist(q, a)).slice(0, 14);
    if (a.curated) {
      if (a.tier > 1) a.up = [pick(near).asn];
      continue;
    }
    (regionalHubs[a.region] ||= []).push(a);
    const first = near[Math.floor(rng() * Math.min(5, near.length))];
    a.up.push(first.asn);
    if (a.tier === 2 && rng() < .55) {
      const t1 = tier1[Math.floor(rng() * tier1.length)];
      if (t1 && t1.asn !== first.asn) a.up.push(t1.asn);
    }
    if (a.tier === 3 && rng() < .18) {
      const second = pick(near);
      if (second && second.asn !== first.asn) a.up.push(second.asn);
    }
  }
  /* Curated tier-2 networks attach to real tier-1s; tier-1s mesh. */
  for (const a of asns.filter(x => x.curated && x.tier === 2)) {
    const c = tier1.filter(x => dist(x, a) < 9000);
    if (c.length) a.up = c.sort((p, q) => dist(p, a) - dist(q, a)).slice(0, 2 + Math.floor(rng() * 2)).map(x => x.asn);
    else a.up = [pick(tier1).asn];
  }
  const mesh = [];
  for (let i = 0; i < tier1.length; i++) for (let j = i + 1; j < tier1.length; j++) {
    if (rng() < .82) mesh.push([tier1[i].asn, tier1[j].asn]);
  }

  /* Build adjacency for path exploration: provider links + tier-1 mesh + a few IXP peer edges. */
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b); adj.get(b).add(a);
  };
  for (const a of asns) for (const u of a.up) link(a.asn, u);
  for (const [a, b] of mesh) link(a, b);
  for (let i = 0; i < 900; i++) {
    const ix = pick(IXPS); const members = asns.filter(x => x.ix.includes(ix.id) && x.tier <= 2);
    if (members.length > 2) link(pick(members).asn, pick(members).asn);
  }

  /* IXP membership index */
  const ixMembers = {};
  for (const x of IXPS) ixMembers[x.id] = [];
  for (const a of asns) for (const id of a.ix) if (ixMembers[id]) ixMembers[id].push(a.asn);
  for (const id in ixMembers) ixMembers[id].sort((a, b) => byAsn.get(a).tier - byAsn.get(b).tier);

  const sampled = asns.filter(a => a.curated);
  const extra = asns.filter(a => !a.curated && a.tier === 2);
  for (let i = 0; i < 140 && extra.length; i++) { const x = extra.splice(Math.floor(rng() * extra.length), 1)[0]; if (x) sampled.push(x); }

  const world = {
    seed, asns, byAsn, adj, ixMembers, ixps: IXPS, cables: CABLES, tier1,
    stats: {
      asns: asns.length,
      countries: new Set(asns.map(a => a.country)).size,
      ixps: IXPS.length,
      prefixes: asns.reduce((s, a) => s + a.prefixes, 0),
      trafficTbps: asns.reduce((s, a) => s + a.traffic, 0) / 1000,
      cables: CABLES.length,
    },
    sampled,
    nameOf(asn) { return byAsn.get(asn)?.name || `AS${asn}`; },
    path(from, to, max = 16) {
      if (from === to) return [from];
      if (!adj.has(from) || !adj.has(to)) return [];
      const prev = new Map([[from, null]]); let q = [from];
      for (let d = 0; d < max && q.length; d++) {
        const next = [];
        for (const cur of q) {
          for (const nb of adj.get(cur) || []) {
            if (prev.has(nb)) continue;
            prev.set(nb, cur);
            if (nb === to) { const out = [nb]; let p = cur; while (p != null) { out.unshift(p); p = prev.get(p); } return out; }
            next.push(nb);
          }
        }
        q = next;
      }
      return [];
    },
  };
  return world;
}

function dist(a, b) {
  return Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 90);
}

/* Pick a synthetic public prefix for a world network, stable per ASN. */
export function worldPrefix(asn, bits = 24) {
  const rng = mulberry32(asn * 7919);
  return randPublicPrefix(bits, rng);
}

export function worldIp(asn, side = 0) {
  const rng = mulberry32(asn * 104729 + side);
  return `192.0.2.${1 + Math.floor(rng() * 250)}`;
}
