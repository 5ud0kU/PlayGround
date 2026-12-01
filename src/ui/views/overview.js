/* Dashboard: global posture, footprint, signals, milestones and live feed. */
import { S, W, activeIncidents, monthlyRevenue, monthlyOpex, monthlyNet, site } from '../../sim/state.js';
import { OBJECTIVES } from '../../sim/objectives.js';
import { SERVICE_TYPES } from '../../data/catalog.js';
import { CITY } from '../../data/world.js';
import { WorldMap, mapLegend } from '../mapRenderer.js';
import { sparkline } from '../charts.js';
import { bus } from '../../lib/bus.js';
import {
  pageHead, panel, kpi, statusTag, meterBar, fmtMoney, fmtNum, fmtPct, fmtBps, fmtDate, fmtTime, esc, navTo,
} from './common.js';

const STAGES = ['LOCAL OPERATOR', 'CONNECTED', 'PUBLIC EDGE', 'AUTONOMOUS SYSTEM', 'PEERING NETWORK', 'REGIONAL ISP', 'BACKBONE OPERATOR', 'GLOBAL CARRIER'];

let root = null;
let map = null;
let onTick = null;

function series(arr) {
  const values = (arr || []).map(x => x.v).filter(v => Number.isFinite(v));
  if (!values.length) return [0, 0];
  return values.length > 1 ? values : [values[0], values[0]];
}

function shell() {
  return `<div class="page overview">
    ${pageHead('Network Overview', 'Every prefix, peer and petawatt is yours to operate. The Internet does not forgive unmaintained policy.', `
      <button class="btn btn-sm" data-action="nav" data-view="map">${'World map'}</button>
      <button class="btn btn-sm" data-action="nav" data-view="terminal">NOC shell</button>
      <button class="btn btn-sm btn-primary" data-action="nav" data-view="infra">Build capacity</button>`)}
    <div class="kpi-grid mb" id="ov-kpis"></div>
    <div class="grid g-main mb">
      <div class="panel map-panel map-home">
        <canvas id="ov-map"></canvas>
        <div class="map-head">
          <div><h4>Global footprint</h4><div class="sub" id="ov-map-sub">—</div></div>
          <button class="btn btn-sm" data-action="nav" data-view="map" style="pointer-events:auto">Open map ${'→'}</button>
        </div>
        ${mapLegend()}
        <div class="map-coords" id="ov-map-coords"></div>
      </div>
      <div class="stack">
        <div id="ov-signals"></div>
        <div id="ov-incidents"></div>
      </div>
    </div>
    <div class="grid g-wide mb">
      <div id="ov-objectives"></div>
      <div id="ov-feed"></div>
    </div>
    <div id="ov-services"></div>
  </div>`;
}

function renderKpis() {
  const n = S.network || {};
  const net = monthlyNet();
  const stage = STAGES[S.org.stage] || STAGES[0];
  const history = S.history || {};
  return [
    kpi('CASH', fmtMoney(S.cash), `${fmtMoney(monthlyRevenue())} revenue · ${fmtMoney(monthlyOpex())} opex`, { spark: 'sp-cash' }),
    kpi('NET / MONTH', `${net >= 0 ? '+' : ''}${fmtMoney(net)}`, `${fmtMoney(S.stats.revenue || 0)} earned to date`, { tone: net >= 0 ? 'c-teal' : 'c-red', spark: 'sp-net' }),
    kpi('TRAFFIC', fmtBps(n.demand || 0), `${fmtBps(n.capacity || 0)} capacity · ${fmtPct(n.utilization || 0, 0)} utilised`, { spark: 'sp-traffic' }),
    kpi('CUSTOMERS', fmtNum(n.customers || 0), `NPS ${Math.round(S.org.nps || 0)} · ${S.services.length} service lines`, { spark: 'sp-customers' }),
    kpi('NETWORK HEALTH', `${Math.round(n.health ?? 100)}<span class="unit">%</span>`, `${activeIncidents().length} active incident${activeIncidents().length === 1 ? '' : 's'} · ${fmtPct(n.loss || 0)} loss`, { tone: (n.health ?? 100) > 80 ? 'c-teal' : (n.health ?? 100) > 55 ? 'c-amber' : 'c-red' }),
    kpi('REPUTATION', `${Math.round(S.org.reputation)}<span class="unit">/100</span>`, `Stage ${S.org.stage} · ${stage}`, { tone: S.org.reputation > 50 ? 'c-cyan' : 'c-amber' }),
  ].join('');
}

function renderSignals() {
  const n = S.network || {};
  const est = S.bgp.sessions.filter(s => s.state === 'Established').length;
  const ann = S.bgp.announced.filter(a => a.status === 'announced').length;
  const logged = (S.log || []).filter(l => l.level === 'err' || l.level === 'warn').length;
  return panel('Operational signals', `
    <div class="stat-line"><span class="k">Utilisation</span><span class="v">${fmtPct(n.utilization || 0, 0)}</span></div>
    <div class="spacer-4">${meterBar(n.utilization || 0, 1, fmtBps(n.demand || 0))}</div>
    <div class="stat-line"><span class="k">Packet loss</span><span class="v ${(n.loss || 0) > 0.03 ? 'c-red' : 'c-teal'}">${fmtPct(n.loss || 0, 2)}</span></div>
    <div class="stat-line"><span class="k">Median latency</span><span class="v">${n.latency ? n.latency.toFixed(1) + ' ms' : '—'}</span></div>
    <div class="stat-line"><span class="k">BGP sessions</span><span class="v">${est} established</span></div>
    <div class="stat-line"><span class="k">Announced prefixes</span><span class="v">${ann}</span></div>
    <div class="stat-line"><span class="k">Regions</span><span class="v">${n.regions || 1} / 5</span></div>
    <div class="stat-line"><span class="k">Warning events</span><span class="v">${logged}</span></div>
    <div class="btn-row" style="margin-top:10px">
      <button class="btn btn-sm" data-action="nav" data-view="routing">Routing</button>
      <button class="btn btn-sm" data-action="nav" data-view="dns">DNS</button>
      <button class="btn btn-sm" data-action="nav" data-view="incidents">Incidents</button>
    </div>`, { sub: 'LIVE TELEMETRY' });
}

function renderIncidents() {
  const inc = activeIncidents();
  const body = inc.length
    ? `<div class="feed">${inc.slice(0, 4).map(e => `
        <div class="feed-item">
          <span class="sev-dot ${e.severity === 'crit' ? 'crit' : 'warn'}"></span>
          <div class="feed-body">
            <b>${esc(e.title)}</b>
            <p>${esc(e.detail)}</p>
            <div class="meta">${statusTag(e.severity)}<span class="tiny dim">${fmtDate(e.startedAt)} ${fmtTime(e.startedAt)}</span></div>
          </div>
        </div>`).join('')}</div>`
    : `<div class="notice cyan"><span>${'✓'}</span><div><b>All monitored objects nominal.</b><br>No open incidents. Utilisation, DNS and BGP health are within policy.</div></div>`;
  return panel('Active incidents', body, {
    sub: inc.length ? `${inc.length} OPEN` : 'CLEAR',
    foot: `<span>Detected by the NOC supervisor</span><button class="btn btn-xs" data-action="nav" data-view="incidents">Respond ${'→'}</button>`,
  });
}

function renderObjectives() {
  const next = OBJECTIVES.filter(o => !S.objectives.done[o.id]).slice(0, 4);
  const done = OBJECTIVES.filter(o => S.objectives.done[o.id]).length;
  const body = `
    <div class="obj-progress mb">
      <div class="spread"><span class="tiny dim">MILESTONES COMPLETE</span><b class="mono">${done} / ${OBJECTIVES.length}</b></div>
      ${meterBar(done, OBJECTIVES.length, `${Math.round(done / OBJECTIVES.length * 100)}%`, 'cyan')}
    </div>
    ${next.length ? next.map(o => {
      const p = Math.max(0, Math.min(1, o.progress ? o.progress(S) : 0));
      return `<div class="obj">
        <span class="obj-check">${''}</span>
        <div style="flex:1;min-width:0">
          <div class="obj-title">${esc(o.title)}</div>
          <div class="obj-desc">${esc(o.desc)}</div>
          <div style="margin-top:5px">${meterBar(p, 1, `${Math.round(p * 100)}%`, 'cyan')}</div>
          <div class="obj-reward">+${fmtMoney(o.reward)} · +${o.rep} rep</div>
        </div>
      </div>`;
    }).join('') : `<div class="notice cyan">All milestones complete. You are operating a global carrier.</div>`}`;
  return panel('Milestones', body, { sub: 'OPTIONAL TARGETS', foot: `<span>Progression is emergent, not gated</span>` });
}

function renderFeed() {
  const lines = (S.log || []).slice(0, 10);
  const body = lines.length ? `<div class="feed">${lines.map(l => `
    <div class="feed-item">
      <span class="feed-time">${fmtDate(l.t, false)} ${fmtTime(l.t)}</span>
      <span class="sev-dot ${l.level === 'err' ? 'crit' : l.level === 'warn' ? 'warn' : l.level === 'ok' ? 'good' : 'info'}"></span>
      <div class="feed-body"><p class="${l.level === 'err' ? 'c-red' : l.level === 'warn' ? 'c-amber' : ''}">${esc(l.msg)}</p>
      <div class="meta"><span class="tiny dim">${esc(l.cat || 'system')}</span></div></div>
    </div>`).join('')}</div>` : `<div class="empty"><b>No log entries</b>The NOC log is quiet.</div>`;
  return panel('Operations feed', body, { sub: 'MOST RECENT FIRST', foot: `<span>${(S.log || []).length} entries retained</span><button class="btn btn-xs" data-action="nav" data-view="terminal">Shell ${'→'}</button>` });
}

function renderServices() {
  const groups = {};
  for (const svc of S.services) (groups[svc.type] ||= []).push(svc);
  const rows = Object.entries(groups).map(([type, list]) => {
    const t = SERVICE_TYPES[type];
    const customers = list.reduce((a, x) => a + (x.customers || 0), 0);
    const revenue = list.reduce((a, x) => a + (x.revenueRate || 0), 0);
    return `<div class="list-item">
      <span class="avatar-acronym">${esc((t?.name || type).slice(0, 3).toUpperCase())}</span>
      <div class="li-main"><b>${esc(t?.name || type)}</b><span>${list.length} service${list.length === 1 ? '' : 's'} · ${fmtNum(customers)} ${esc(t?.unit || 'units')}</span></div>
      <div class="mono tiny c-teal">${fmtMoney(revenue)}/mo</div>
    </div>`;
  }).join('');
  return panel('Service lines', rows || `<div class="empty"><b>No services yet</b>Launch a customer-facing service from the Services screen.<div><button class="btn btn-sm btn-primary mt" data-action="nav" data-view="services">Launch service</button></div></div>`, {
    sub: `${S.services.length} ACTIVE LINES`,
    foot: `<span>${fmtMoney(S.network?.revenue || 0)}/mo recurring</span><button class="btn btn-xs" data-action="nav" data-view="services">Manage ${'→'}</button>`,
  });
}

function drawSparks() {
  if (!root) return;
  const h = S.history || {};
  sparkline(root.querySelector('#sp-cash'), series(h.cash), '#3fdcff', 30);
  sparkline(root.querySelector('#sp-net'), series(h.revenue), monthlyNet() >= 0 ? '#37e6a8' : '#ff5f78', 30);
  sparkline(root.querySelector('#sp-traffic'), series(h.traffic), '#a294ff', 30);
  sparkline(root.querySelector('#sp-customers'), series(h.customers), '#63a4ff', 30);
}

function refresh() {
  if (!root || !S) return;
  const k = root.querySelector('#ov-kpis');
  if (k) k.innerHTML = renderKpis();
  const sig = root.querySelector('#ov-signals');
  if (sig) sig.innerHTML = renderSignals();
  const inc = root.querySelector('#ov-incidents');
  if (inc) inc.innerHTML = renderIncidents();
  const obj = root.querySelector('#ov-objectives');
  if (obj) obj.innerHTML = renderObjectives();
  const feed = root.querySelector('#ov-feed');
  if (feed) feed.innerHTML = renderFeed();
  const svc = root.querySelector('#ov-services');
  if (svc) svc.innerHTML = renderServices();
  const sub = root.querySelector('#ov-map-sub');
  if (sub) sub.innerHTML = `${S.sites.length} PoPs · ${S.links.length} circuits · ${S.bgp.sessions.length} BGP sessions · ${fmtBps(S.network?.demand || 0)} live traffic`;
  const coords = root.querySelector('#ov-map-coords');
  if (coords) coords.textContent = `${CITY[S.org.hq]?.name || 'Amsterdam'} HQ · ${S.org.name}`;
  drawSparks();
}

export default {
  title: 'Network Overview',
  eyebrow: 'GLOBAL OPERATIONS',
  mount(el) {
    root = el;
    root.innerHTML = shell();
    const canvas = root.querySelector('#ov-map');
    if (canvas) map = new WorldMap(canvas, { interactive: false, offsetY: -6 });
    refresh();
    onTick = () => refresh();
    bus.addEventListener('tick', onTick);
  },
  paint() { refresh(); },
  destroy() {
    if (onTick) bus.removeEventListener('tick', onTick);
    onTick = null;
    map?.destroy();
    map = null;
    root = null;
  },
};
