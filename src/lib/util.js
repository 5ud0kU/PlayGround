/* Small utilities shared across the simulation and UI. */

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const sum = (arr, fn = x => x) => arr.reduce((a, x) => a + fn(x), 0);
export const uid = (p = 'id') => p + '-' + Math.random().toString(36).slice(2, 9);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function escaped(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const esc = escaped;

export function fmtMoney(n, opts = {}) {
  if (n == null || Number.isNaN(n)) return '—';
  const neg = n < 0;
  const a = Math.abs(n);
  let s;
  if (opts.compact !== false && a >= 1e9) s = (a / 1e9).toFixed(2) + 'B';
  else if (opts.compact !== false && a >= 1e6) s = (a / 1e6).toFixed(2) + 'M';
  else if (opts.compact !== false && a >= 1e4) s = (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'k';
  else s = a.toLocaleString('en-US', { maximumFractionDigits: opts.decimals ?? 0 });
  return (neg ? '-' : '') + '$' + s;
}
export function fmtMoneyExact(n) {
  return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
}
export function fmtNum(n, d = 0) {
  if (n == null || Number.isNaN(n)) return '—';
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
}
export function fmtPct(v, d = 1) { return (v * 100).toFixed(d) + '%'; }
export function fmtBps(gbps) {
  if (gbps == null) return '—';
  if (gbps < 0.001) return (gbps * 1e6).toFixed(0) + ' kbps';
  if (gbps < 1) return (gbps * 1000).toFixed(gbps < 0.01 ? 1 : 0) + ' Mbps';
  if (gbps < 1000) return gbps.toFixed(gbps < 10 ? 2 : 1) + ' Gbps';
  return (gbps / 1000).toFixed(2) + ' Tbps';
}
export function fmtBpsShort(gbps) {
  if (gbps < 1) return Math.round(gbps * 1000) + 'M';
  if (gbps < 1000) return (gbps < 10 ? gbps.toFixed(1) : Math.round(gbps)) + 'G';
  return (gbps / 1000).toFixed(1) + 'T';
}
export function fmtLatency(ms) { return ms < 10 ? ms.toFixed(1) + ' ms' : Math.round(ms) + ' ms'; }

const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
export function fmtDate(d, year = true) {
  const dt = d instanceof Date ? d : new Date(d);
  const s = String(dt.getUTCDate()).padStart(2, '0') + ' ' + MONTHS[dt.getUTCMonth()];
  return year ? s + ' ' + dt.getUTCFullYear() : s;
}
export function fmtTime(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return String(dt.getUTCHours()).padStart(2, '0') + ':' + String(dt.getUTCMinutes()).padStart(2, '0');
}
export function fmtDateTime(d) { return fmtDate(d) + ' · ' + fmtTime(d) + ' UTC'; }
export function fmtAgo(hours) {
  if (hours < 1) return Math.max(1, Math.round(hours * 60)) + 'm ago';
  if (hours < 48) return Math.round(hours) + 'h ago';
  return Math.round(hours / 24) + 'd ago';
}
export function fmtDuration(hours) {
  if (hours < 1) return Math.round(hours * 60) + 'm';
  if (hours < 48) return hours.toFixed(1) + 'h';
  return Math.floor(hours / 24) + 'd ' + Math.round(hours % 24) + 'h';
}

export function haversine(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/* Approximate one-way latency: fiber at ~2/3c plus routing overhead. */
export function geoLatency(a, b) {
  const km = haversine(a, b);
  return km / 200 * 1.5 + 1.2;
}

export function ipToInt(ip) {
  return ip.split('.').reduce((a, o) => (a * 256 + parseInt(o, 10)) >>> 0, 0) >>> 0;
}
export function intToIp(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}
export function cidrInfo(cidr) {
  const [ip, bitsRaw] = String(cidr).split('/');
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return null;
  const bits = Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
  const int = ipToInt(ip);
  const network = (int & mask) >>> 0;
  const broadcast = (network + (2 ** (32 - bits) - 1)) >>> 0;
  const usable = bits >= 31 ? (bits === 31 ? 2 : 1) : 2 ** (32 - bits) - 2;
  return {
    cidr: `${intToIp(network)}/${bits}`, ip, bits, maskInt: mask, network, broadcast, usable,
    mask: intToIp(mask), wildcard: intToIp((~mask) >>> 0), first: intToIp(bits >= 31 ? network : network + 1),
    last: intToIp(bits >= 31 ? broadcast : broadcast - 1), size: 2 ** (32 - bits),
  };
}
export function prefixFromInt(n, bits) { return `${intToIp(n)}/${bits}`; }
export function randPublicPrefix(bits = 24, rng = Math.random) {
  const firsts = [23, 37, 45, 62, 77, 80, 85, 89, 91, 93, 94, 95, 103, 109, 141, 145, 151, 176, 185, 188, 193, 194, 195, 196, 212, 213, 217];
  const a = firsts[Math.floor(rng() * firsts.length)];
  const b = Math.floor(rng() * 256), c = Math.floor(rng() * 256);
  const int = ((a << 24) | (b << 16) | (c << 8)) >>> 0;
  const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
  return prefixFromInt((int & mask) >>> 0, bits);
}
export function validIp(ip) { return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(o => +o <= 255); }
export function validDomain(s) { return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(String(s).trim()); }

export const q = (sel, root = document) => root.querySelector(sel);
export const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
export function on(root, ev, sel, fn) {
  root.addEventListener(ev, e => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) fn(e, t);
  });
}
export function debounce(fn, ms = 150) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export function bytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1e6) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1e6).toFixed(1) + ' MB';
}
export function randHex(n, rng = Math.random) {
  let s = ''; const h = '0123456789abcdef';
  for (let i = 0; i < n; i++) s += h[Math.floor(rng() * 16)];
  return s;
}
export function shuffle(a, rng = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function seededChoose(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }
