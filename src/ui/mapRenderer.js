/* Canvas world map: coastlines, cables, networks, player footprint, traffic animation. */
import { LAND } from '../data/land.js';
import { CITIES, CITY, IXPS, IXP, CABLES } from '../data/world.js';
import { S, W } from '../sim/state.js';
import { fmtBps, fmtMoney, fmtDate, esc } from '../lib/util.js';

const KIND_COLOR = { transit: '#ffb454', isp: '#3fdcff', content: '#a294ff', cdn: '#ff7ac2', cloud: '#63a4ff', hosting: '#63a4ff', enterprise: '#7890a6', research: '#37e6a8' };

export class WorldMap {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.interactive = opts.interactive !== false;
    this.zoom = 1; this.panX = 0; this.panY = 0;
    this.hover = null; this.selected = null;
    this.t = 0;
    this.destroyed = false;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.hits = [];
    this.static = null;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement || canvas);
    this.bind();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  resize() {
    const parent = this.canvas.parentElement || this.canvas;
    const w = Math.max(100, parent.clientWidth);
    const h = Math.max(100, parent.clientHeight);
    const dpr = this.dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.w = w; this.h = h;
    this.baseScale = Math.min(w / 360, h / 176) * 0.985;
    this.cx = w / 2; this.cy = h / 2 + (this.opts.offsetY || 0);
    this.buildStatic();
  }

  project(lat, lon) {
    const s = this.baseScale * this.zoom;
    return { x: this.cx + lon * s + this.panX, y: this.cy - lat * s + this.panY };
  }

  buildStatic() {
    const w = this.w, h = this.h, dpr = this.dpr;
    const off = document.createElement('canvas');
    off.width = w * dpr; off.height = h * dpr;
    const c = off.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    /* ocean */
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#07121c'); g.addColorStop(1, '#050c14');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    /* graticule */
    c.strokeStyle = 'rgba(63,220,255,.045)'; c.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 30) {
      const a = this.project(90, lon), b = this.project(-90, lon);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const a = this.project(lat, -180), b = this.project(lat, 180);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    /* equator */
    const eq1 = this.project(0, -180), eq2 = this.project(0, 180);
    c.strokeStyle = 'rgba(63,220,255,.09)'; c.beginPath(); c.moveTo(eq1.x, eq1.y); c.lineTo(eq2.x, eq2.y); c.stroke();
    /* land */
    for (const country of LAND) {
      for (const ring of country.r) {
        if (ring.length < 3) continue;
        c.beginPath();
        for (let i = 0; i < ring.length; i++) {
          const p = this.project(ring[i][1], ring[i][0]);
          i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y);
        }
        c.closePath();
        c.fillStyle = '#0c1c2a';
        c.fill();
        c.strokeStyle = 'rgba(84,124,156,.34)';
        c.lineWidth = 0.5;
        c.stroke();
      }
    }
    this.static = off;
  }

  bind() {
    if (!this.interactive) return;
    this._wheel = e => {
      e.preventDefault();
      const old = this.zoom;
      const z = Math.max(1, Math.min(5, old * (e.deltaY < 0 ? 1.12 : 0.89)));
      if (z === old) return;
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const cx = this.cx + this.panX, cy = this.cy + this.panY;
      this.panX = mx - (mx - cx) * (z / old) - this.cx;
      this.panY = my - (my - cy) * (z / old) - this.cy;
      this.zoom = z;
      this.clampPan();
    };
    this._down = e => {
      this.dragging = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY, moved: 0 };
      this.canvas.setPointerCapture?.(e.pointerId);
    };
    this._move = e => {
      if (this.dragging) {
        const dx = e.clientX - this.dragging.x, dy = e.clientY - this.dragging.y;
        this.dragging.moved = Math.abs(dx) + Math.abs(dy);
        this.panX = this.dragging.px + dx; this.panY = this.dragging.py + dy;
        this.clampPan();
      }
      this.updateHover(e);
    };
    this._up = e => {
      if (this.dragging && this.dragging.moved < 4) this.click(e);
      this.dragging = null;
    };
    this._leave = () => { this.hover = null; hideTip(); };
    this.canvas.addEventListener('wheel', this._wheel, { passive: false });
    this.canvas.addEventListener('pointerdown', this._down);
    this.canvas.addEventListener('pointermove', this._move);
    this.canvas.addEventListener('pointerup', this._up);
    this.canvas.addEventListener('pointerleave', this._leave);
  }

  clampPan() {
    const maxX = (this.baseScale * this.zoom * 360) * 0.5;
    const maxY = (this.baseScale * this.zoom * 180) * 0.5;
    this.panX = Math.max(-maxX * .85, Math.min(maxX * .85, this.panX));
    this.panY = Math.max(-maxY * .85, Math.min(maxY * .85, this.panY));
  }

  zoomBy(f) {
    this.zoom = Math.max(1, Math.min(5, this.zoom * f));
    if (this.zoom === 1) { this.panX = 0; this.panY = 0; }
    this.clampPan();
  }
  resetView() { this.zoom = 1; this.panX = 0; this.panY = 0; }

  pointOnArc(a, b, t, bend = 0.18) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const cx = mx - dy * bend, cy = my + dx * bend;
    const it = 1 - t;
    return { x: it * it * a.x + 2 * it * t * cx + t * t * b.x, y: it * it * a.y + 2 * it * t * cy + t * t * b.y };
  }

  playerCurves() {
    const curves = [];
    for (const l of S.links) {
      if (l.kind === 'fiber') continue;
      const a = S.sites.find(s => s.id === l.a);
      if (!a) continue;
      let target = null, label = l.peerName || l.name, kind = l.kind;
      if (l.ixpId) { const ix = IXP[l.ixpId]; if (ix) target = { lat: ix.lat, lon: ix.lon, name: ix.name }; }
      else if (l.peerAsn) { const n = W.byAsn.get(l.peerAsn); if (n) target = { lat: n.lat, lon: n.lon, name: n.name }; }
      else if (l.b) { const b = S.sites.find(s => s.id === l.b); if (b) target = { lat: b.lat, lon: b.lon, name: b.name }; }
      if (!target) { const n = W.byAsn.get(l.peerAsn || 3356); if (n) target = { lat: n.lat, lon: n.lon, name: n.name }; }
      if (!target) continue;
      curves.push({ a: { lat: a.lat, lon: a.lon }, b: target, status: l.status, kind, label, util: l.utilization || 0, capacity: l.capacity, link: l });
    }
    return curves;
  }

  loop(ts) {
    if (this.destroyed) return;
    this.t = ts / 1000;
    this.draw(ts);
    this.raf = requestAnimationFrame(this.loop);
  }

  draw(ts) {
    const c = this.ctx, w = this.w, h = this.h;
    this.hits = [];
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    if (this.static) {
      c.save();
      c.translate(this.cx + this.panX, this.cy + this.panY);
      c.scale(this.zoom, this.zoom);
      c.translate(-this.cx, -this.cy);
      c.drawImage(this.static, 0, 0, w, h);
      c.restore();
    }
    /* vignette */
    const vg = c.createRadialGradient(w / 2, h / 2, h * .2, w / 2, h / 2, h * .85);
    vg.addColorStop(0, 'rgba(5,9,15,0)'); vg.addColorStop(1, 'rgba(5,9,15,.55)');
    c.fillStyle = vg; c.fillRect(0, 0, w, h);

    const showCables = S.settings.showCables !== false;
    if (showCables) this.drawCables(c);
    this.drawWorldNetworks(c, ts);
    this.drawPlayer(c, ts);
    if (this.hover) this.drawHover(c, this.hover);
  }

  drawCables(c) {
    for (const cab of CABLES) {
      const down = S.worldState?.cables?.[cab.id] === 'down';
      c.beginPath();
      cab.path.forEach(([lat, lon], i) => {
        const p = this.project(lat, lon);
        i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y);
      });
      c.strokeStyle = down ? 'rgba(255,95,120,.55)' : 'rgba(55,230,168,.18)';
      c.lineWidth = down ? 1.1 : 0.8;
      c.setLineDash(down ? [3, 4] : []);
      c.stroke();
      c.setLineDash([]);
      /* landing nodes */
      if (cab.tbps >= 100) {
        for (const [lat, lon] of [cab.path[0], cab.path[cab.path.length - 1]]) {
          const p = this.project(lat, lon);
          c.beginPath(); c.arc(p.x, p.y, 1.5, 0, 7); c.fillStyle = down ? '#ff5f78' : 'rgba(55,230,168,.5)'; c.fill();
        }
      }
    }
  }

  drawWorldNetworks(c, ts) {
    const zoomHidden = this.zoom < 1.3;
    /* major provider edges */
    c.lineWidth = 0.5;
    for (const a of W.sampled.slice(0, 90)) {
      if (!a.up?.length) continue;
      const b = W.byAsn.get(a.up[0]);
      if (!b) continue;
      const pa = this.project(a.lat, a.lon), pb = this.project(b.lat, b.lon);
      c.strokeStyle = 'rgba(99,164,255,.055)';
      c.beginPath(); c.moveTo(pa.x, pa.y); c.lineTo(pb.x, pb.y); c.stroke();
    }
    /* nodes */
    for (const a of W.sampled) {
      const p = this.project(a.lat, a.lon);
      if (p.x < -20 || p.x > this.w + 20 || p.y < -20 || p.y > this.h + 20) continue;
      const player = S.asn && a.asn === S.asn.number;
      const r = a.tier === 1 ? 2.1 : a.tier === 2 ? 1.5 : 1.05;
      c.beginPath(); c.arc(p.x, p.y, r, 0, 7);
      c.fillStyle = player ? '#fff' : (KIND_COLOR[a.kind] || '#7890a6');
      c.globalAlpha = a.curated ? 0.85 : 0.45;
      c.fill();
      c.globalAlpha = 1;
      this.hits.push({ x: p.x, y: p.y, r: Math.max(6, r + 4), type: 'asn', data: a });
    }
    /* IXPs */
    for (const ix of IXPS) {
      const p = this.project(ix.lat, ix.lon);
      if (p.x < 0 || p.x > this.w || p.y < 0 || p.y > this.h) continue;
      const member = S.ixp.some(x => x.ixpId === ix.id);
      const s = member ? 3.4 : 2.3;
      c.save(); c.translate(p.x, p.y); c.rotate(Math.PI / 4);
      c.fillStyle = member ? 'rgba(55,230,168,.95)' : 'rgba(255,180,84,.4)';
      c.fillRect(-s / 2, -s / 2, s, s);
      c.restore();
      this.hits.push({ x: p.x, y: p.y, r: 6, type: 'ixp', data: ix });
    }
    /* labels for tier1 */
    if (S.settings.showLabels !== false && zoomHidden) {
      c.font = '8px "IBM Plex Mono"';
      c.fillStyle = 'rgba(168,191,212,.48)';
      for (const a of W.sampled.filter(x => x.tier === 1).slice(0, 22)) {
        const p = this.project(a.lat, a.lon);
        if (p.x < 30 || p.x > this.w - 30 || p.y < 20 || p.y > this.h - 20) continue;
        c.fillText(a.name.split(' ')[0], p.x + 5, p.y - 4);
      }
    }
  }

  drawPlayer(c, ts) {
    const curves = this.playerCurves();
    for (const cu of curves) {
      const a = this.project(cu.a.lat, cu.a.lon);
      const b = this.project(cu.b.lat, cu.b.lon);
      const down = cu.status === 'down';
      const warn = cu.util > .85 || cu.status === 'degraded';
      c.beginPath();
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const p = this.pointOnArc(a, b, i / steps, 0.2);
        i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y);
      }
      c.strokeStyle = down ? 'rgba(255,95,120,.8)' : warn ? 'rgba(255,180,84,.75)' : 'rgba(63,220,255,.5)';
      c.lineWidth = cu.kind === 'transit' ? 1.3 : cu.kind === 'subsea' ? 1.6 : 1;
      c.setLineDash(down ? [3, 4] : []);
      c.stroke(); c.setLineDash([]);

      /* packets */
      if (!down && S.settings.showTraffic !== false) {
        const count = cu.capacity >= 40 ? 3 : 2;
        for (let k = 0; k < count; k++) {
          const t = ((ts / 4200 + k / count + cu.a.lon * 0.01) % 1);
          const p = this.pointOnArc(a, b, t, 0.2);
          c.beginPath(); c.arc(p.x, p.y, 1.6, 0, 7);
          c.fillStyle = warn ? '#ffb454' : '#7ceaff';
          c.shadowColor = c.fillStyle; c.shadowBlur = 7; c.fill(); c.shadowBlur = 0;
        }
      }
      /* destination marker */
      c.beginPath(); c.arc(b.x, b.y, 2.4, 0, 7);
      c.strokeStyle = down ? '#ff5f78' : 'rgba(63,220,255,.8)'; c.lineWidth = 1; c.stroke();
      this.hits.push({ x: b.x, y: b.y, r: 7, type: 'peer', data: { ...cu } });
    }
    /* sites */
    for (const s of S.sites) {
      const p = this.project(s.lat, s.lon);
      const bad = s.status !== 'online';
      const pulse = (Math.sin(ts / 620) + 1) / 2;
      c.beginPath(); c.arc(p.x, p.y, 7 + pulse * 7, 0, 7);
      c.strokeStyle = bad ? `rgba(255,95,120,${.25 + pulse * .25})` : `rgba(63,220,255,${.16 + pulse * .2})`;
      c.lineWidth = 1; c.stroke();
      c.beginPath(); c.arc(p.x, p.y, 3.1, 0, 7);
      c.fillStyle = bad ? '#ff5f78' : '#3fdcff';
      c.shadowColor = c.fillStyle; c.shadowBlur = 12; c.fill(); c.shadowBlur = 0;
      if (S.settings.showLabels !== false) {
        c.font = '600 8.5px "IBM Plex Mono"';
        c.fillStyle = 'rgba(222,242,255,.9)';
        c.fillText(s.name, p.x + 7, p.y - 6);
        c.font = '8px "IBM Plex Mono"';
        c.fillStyle = 'rgba(120,144,166,.8)';
        c.fillText(CITY[s.city]?.name || '', p.x + 7, p.y + 4);
      }
      this.hits.push({ x: p.x, y: p.y, r: 11, type: 'site', data: s });
    }
  }

  drawHover(c, h) {
    c.beginPath(); c.arc(h.x, h.y, 12, 0, 7);
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 1; c.stroke();
  }

  updateHover(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let best = null, bd = 14;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < Math.max(h.r, 7) && d < bd) { bd = d; best = h; }
    }
    if (best && (!this.hover || this.hover.data !== best.data)) {
      this.hover = best;
      this.showTip(best, e);
    } else if (best) this.positionTip(e);
    else if (this.hover) { this.hover = null; hideTip(); }
  }

  showTip(h, e) {
    const tip = document.getElementById('tooltip');
    if (!tip) return;
    let html = '';
    if (h.type === 'site') {
      const s = h.data;
      html = `<b>${esc(s.name)}</b><div class="tt-row"><span>REGION</span><b>${CITY[s.city]?.region}</b></div><div class="tt-row"><span>STATUS</span><b>${s.status}</b></div><div class="tt-row"><span>RACKS</span><b>${s.racks}U</b></div><div class="tt-row"><span>MONTHLY</span><b>${fmtMoney(s.rent)}</b></div>`;
    } else if (h.type === 'asn') {
      const a = h.data;
      html = `<b>AS${a.asn} · ${esc(a.name)}</b><div class="tt-row"><span>TIER</span><b>${a.tier}</b></div><div class="tt-row"><span>TYPE</span><b>${a.kind}</b></div><div class="tt-row"><span>REGION</span><b>${a.region}</b></div><div class="tt-row"><span>PREFIXES</span><b>${a.prefixes}</b></div>`;
    } else if (h.type === 'ixp') {
      html = `<b>${esc(h.data.name)}</b><div class="tt-row"><span>MEMBERS</span><b>${h.data.members}</b></div><div class="tt-row"><span>CITY</span><b>${CITY[h.data.city]?.name}</b></div><div class="tt-row"><span>10G PORT</span><b>${fmtMoney(h.data.port10)}/mo</b></div>`;
    } else {
      html = `<b>${esc(h.data.label || 'Circuit')}</b><div class="tt-row"><span>TYPE</span><b>${h.data.kind}</b></div><div class="tt-row"><span>CAPACITY</span><b>${fmtBps(h.data.capacity)}</b></div><div class="tt-row"><span>UTIL</span><b>${((h.data.util || 0) * 100).toFixed(0)}%</b></div>`;
    }
    tip.innerHTML = html; tip.hidden = false;
    this.positionTip(e);
  }
  positionTip(e) {
    const tip = document.getElementById('tooltip');
    if (!tip) return;
    const x = Math.min(window.innerWidth - 260, e.clientX + 16);
    const y = Math.min(window.innerHeight - 120, e.clientY + 12);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }

  click(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let best = null, bd = 16;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < Math.max(h.r, 9) && d < bd) { bd = d; best = h; }
    }
    this.selected = best;
    this.opts.onSelect?.(best, this);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    if (this.interactive) {
      this.canvas.removeEventListener('wheel', this._wheel);
      this.canvas.removeEventListener('pointerdown', this._down);
      this.canvas.removeEventListener('pointermove', this._move);
      this.canvas.removeEventListener('pointerup', this._up);
      this.canvas.removeEventListener('pointerleave', this._leave);
    }
    hideTip();
  }
}
function hideTip() { const t = document.getElementById('tooltip'); if (t) t.hidden = true; }

export function mapLegend() {
  return `<div class="map-legend">
    <span class="legend-item"><span class="legend-dot" style="background:#ffb454"></span>TIER 1</span>
    <span class="legend-item"><span class="legend-dot" style="background:#3fdcff"></span>ISP</span>
    <span class="legend-item"><span class="legend-dot" style="background:#a294ff"></span>CONTENT</span>
    <span class="legend-item"><span class="legend-dot" style="background:#37e6a8"></span>IXP</span>
    <span class="legend-item"><span class="legend-dot" style="background:#fff"></span>YOUR FOOTPRINT</span>
  </div>`;
}
