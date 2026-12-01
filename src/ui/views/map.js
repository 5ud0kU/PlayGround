/* Full-screen world map with layer controls and a live inspector. */
import { S, W, site } from '../../sim/state.js';
import { IXP, CITY } from '../../data/world.js';
import { WorldMap, mapLegend } from '../mapRenderer.js';
import {
  pageHead, panel, reg, navTo, fmtMoney, fmtBps, fmtPct, fmtNum, esc, statusTag, meterBar,
} from './common.js';

let root = null;
let map = null;
let selected = null;

const LAYERS = [
  ['showCables', 'Submarine cables'],
  ['showTraffic', 'Animated traffic'],
  ['showLabels', 'Labels'],
  ['showThreats', 'Threat overlay'],
];

function shell() {
  return `<div class="page map-page">
    ${pageHead('World Map', 'The global Internet graph, your footprint, and the physical systems carrying it. Scroll to zoom, drag to pan, click any object to inspect.', `
      <button class="btn btn-sm" data-action="map-reset">Reset view</button>
      <button class="btn btn-sm" data-action="nav" data-view="routing">Routing</button>
      <button class="btn btn-sm btn-primary" data-action="nav" data-view="infra">Build footprint</button>`)}
    <div class="toolbar mb">${LAYERS.map(([key, label]) => `<button class="layer-btn ${S.settings[key] !== false ? 'on' : ''}" data-action="map-layer" data-key="${key}">${esc(label)}</button>`).join('')}<span class="toolbar-spacer"></span><span class="mono tiny dim">WHEEL ZOOM · DRAG PAN · CLICK INSPECT</span></div>
    <div class="panel map-panel map-big">
      <canvas id="world-map"></canvas>
      <div class="map-head">
        <div><h4>Global Internet fabric</h4><div class="sub" id="map-sub">—</div></div>
      </div>
      <div class="map-tools">
        <button data-action="map-zoom-in" title="Zoom in">+</button>
        <button data-action="map-zoom-out" title="Zoom out">−</button>
        <button data-action="map-reset" title="Reset view">⌂</button>
      </div>
      <div id="map-inspector" class="map-inspector"></div>
      ${mapLegend()}
      <div class="map-coords" id="map-coords">0.0 / 0.0</div>
    </div>
    <div class="grid g-4 mt" id="map-stats"></div>
  </div>`;
}

function renderInspector() {
  const box = root?.querySelector('#map-inspector');
  if (!box) return;
  if (!selected) {
    box.innerHTML = `<div class="mi-head"><b class="mono tiny">INSPECT</b><span class="badge cyan">STANDBY</span></div>
      <div class="mi-body"><p class="tiny muted" style="line-height:1.55">Select a site, IXP, autonomous system or circuit. The inspector reads directly from the live routing and facilities state.</p>
      <div class="divider"></div><div class="stat-line"><span class="k">Your sites</span><span class="v">${S.sites.length}</span></div>
      <div class="stat-line"><span class="k">Your circuits</span><span class="v">${S.links.length}</span></div>
      <div class="stat-line"><span class="k">World ASes</span><span class="v">${fmtNum(W.asns.length)}</span></div></div>`;
    return;
  }
  const h = selected;
  if (h.type === 'site') {
    const s = h.data;
    box.innerHTML = `<div class="mi-head"><b class="mono tiny">SITE</b>${statusTag(s.status)}</div>
      <div class="mi-body">
        <div class="mono small" style="color:var(--text);margin-bottom:4px">${esc(s.name)}</div>
        <div class="kv"><span>Location</span><b>${esc(CITY[s.city]?.name || '—')}, ${esc(CITY[s.city]?.country || '')}</b></div>
        <div class="kv"><span>Region</span><b>${esc(s.region)}</b></div>
        <div class="kv"><span>Racks</span><b>${s.racks}U · ${s.powerKw} kW</b></div>
        <div class="kv"><span>Monthly rent</span><b>${fmtMoney(s.rent)}</b></div>
        <div class="kv"><span>Staff</span><b>${s.staff}</b></div>
        <button class="btn btn-sm btn-block" data-action="map-goto" data-view="infra">Manage infrastructure</button>
      </div>`;
    return;
  }
  if (h.type === 'asn') {
    const a = h.data;
    box.innerHTML = `<div class="mi-head"><b class="mono tiny">AUTONOMOUS SYSTEM</b><span class="badge ${a.tier === 1 ? 'amber' : 'cyan'}">T${a.tier}</span></div>
      <div class="mi-body">
        <div class="mono small" style="color:var(--text);margin-bottom:4px">AS${a.asn} · ${esc(a.name)}</div>
        <div class="kv"><span>Type</span><b>${esc(a.kind)}</b></div>
        <div class="kv"><span>Region</span><b>${esc(a.region)}</b></div>
        <div class="kv"><span>Prefixes</span><b>${fmtNum(a.prefixes)}</b></div>
        <div class="kv"><span>Traffic</span><b>${fmtBps(a.traffic / 1000)}</b></div>
        <div class="kv"><span>IXPs</span><b>${a.ix.length}</b></div>
        <button class="btn btn-sm btn-block" data-action="map-center" data-kind="asn" data-id="${a.asn}">Centre on map</button>
        <button class="btn btn-sm btn-block" data-action="map-goto" data-view="routing">Routing view</button>
      </div>`;
    return;
  }
  if (h.type === 'ixp') {
    const x = h.data;
    const member = S.ixp.some(m => m.ixpId === x.id);
    box.innerHTML = `<div class="mi-head"><b class="mono tiny">INTERNET EXCHANGE</b>${member ? '<span class="badge green">MEMBER</span>' : '<span class="badge">OPEN</span>'}</div>
      <div class="mi-body">
        <div class="mono small" style="color:var(--text);margin-bottom:4px">${esc(x.name)}</div>
        <div class="kv"><span>City</span><b>${esc(CITY[x.city]?.name || x.city)}</b></div>
        <div class="kv"><span>Members</span><b>${fmtNum(x.members)}</b></div>
        <div class="kv"><span>10G port</span><b>${fmtMoney(x.port10)}/mo</b></div>
        <div class="kv"><span>100G port</span><b>${fmtMoney(x.port100)}/mo</b></div>
        <button class="btn btn-sm btn-block" data-action="map-center" data-kind="ixp" data-id="${x.id}">Centre on map</button>
        <button class="btn btn-sm btn-block" data-action="map-goto" data-view="infra">${member ? 'Manage peering' : 'Join IXP'}</button>
      </div>`;
    return;
  }
  const cu = h.data;
  box.innerHTML = `<div class="mi-head"><b class="mono tiny">CIRCUIT</b>${statusTag(cu.status)}</div>
    <div class="mi-body">
      <div class="mono small" style="color:var(--text);margin-bottom:4px">${esc(cu.label || 'Circuit')}</div>
      <div class="kv"><span>Kind</span><b>${esc(cu.kind)}</b></div>
      <div class="kv"><span>Capacity</span><b>${fmtBps(cu.capacity)}</b></div>
      <div class="kv"><span>Utilisation</span><b>${fmtPct(cu.util || 0, 0)}</b></div>
      <div style="margin-top:7px">${meterBar(cu.util || 0, 1, fmtPct(cu.util || 0, 0))}</div>
      <button class="btn btn-sm btn-block" data-action="map-goto" data-view="infra">Open circuits</button>
    </div>`;
}

function renderStats() {
  const el = root?.querySelector('#map-stats');
  if (!el) return;
  const cap = S.links.filter(l => l.status === 'up').reduce((a, l) => a + l.capacity, 0);
  const regions = new Set(S.sites.map(s => s.region)).size;
  el.innerHTML = [
    `<div class="panel kpi"><div class="kpi-label">FOOTPRINT</div><div class="kpi-value">${S.sites.length}<small> PoPs</small></div><div class="kpi-sub">${regions} regions · ${S.devices.length} devices</div></div>`,
    `<div class="panel kpi"><div class="kpi-label">CAPACITY</div><div class="kpi-value">${fmtBps(cap)}</div><div class="kpi-sub">${S.links.length} circuits provisioned</div></div>`,
    `<div class="panel kpi"><div class="kpi-label">PEERING</div><div class="kpi-value">${S.ixp.length}<small> IXPs</small></div><div class="kpi-sub">${S.bgp.sessions.filter(s => s.kind === 'peer').length} peer sessions</div></div>`,
    `<div class="panel kpi"><div class="kpi-label">GLOBAL GRAPH</div><div class="kpi-value">${fmtNum(W.stats.asns)}<small> ASes</small></div><div class="kpi-sub">${fmtNum(W.stats.prefixes)} prefixes · ${W.stats.cables} cable systems</div></div>`,
  ].join('');
}

function refresh() {
  if (!root || !S) return;
  const sub = root.querySelector('#map-sub');
  if (sub) sub.textContent = `${S.sites.length} sites · ${S.links.length} circuits · ${S.bgp.sessions.length} BGP sessions · ${fmtBps(S.network?.demand || 0)} live traffic`;
  root.querySelectorAll('[data-action="map-layer"]').forEach(b => b.classList.toggle('on', S.settings[b.dataset.key] !== false));
  renderStats();
  renderInspector();
}

function centre(kind, id) {
  if (!map) return;
  let lat, lon;
  if (kind === 'site') { const s = site(id); if (!s) return; lat = s.lat; lon = s.lon; }
  else if (kind === 'ixp') { const x = IXP[id]; if (!x) return; lat = x.lat; lon = x.lon; }
  else { const a = W.byAsn.get(+id); if (!a) return; lat = a.lat; lon = a.lon; }
  map.resetView();
  map.zoom = 2.5;
  const p = map.project(lat, lon);
  map.panX = map.w / 2 - p.x;
  map.panY = map.h / 2 - p.y;
  map.clampPan();
}

export default {
  title: 'World Map',
  eyebrow: 'GLOBAL INFRASTRUCTURE',
  mount(el) {
    root = el;
    root.innerHTML = shell();
    map = new WorldMap(root.querySelector('#world-map'), {
      interactive: true,
      onSelect(hit) { selected = hit; renderInspector(); },
    });
    refresh();
  },
  paint() { refresh(); },
  destroy() {
    map?.destroy();
    map = null;
    root = null;
    selected = null;
  },
};

reg('map-zoom-in', () => { map?.zoomBy(1.3); return true; });
reg('map-zoom-out', () => { map?.zoomBy(0.77); return true; });
reg('map-reset', () => { map?.resetView(); return true; });
reg('map-layer', ds => {
  S.settings[ds.key] = S.settings[ds.key] === false;
  return { ok: true };
});
reg('map-center', ds => { centre(ds.kind, ds.id); return true; });
reg('map-goto', ds => { navTo(ds.view); return false; });
reg('map-focus-site', ds => { centre('site', ds.id); return false; });
