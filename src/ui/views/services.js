/* Services: customer-facing product lines, capacity, features, contracts and domains. */
import { S, site, device } from '../../sim/state.js';
import { createService, updateService, toggleFeature, attachDomain, cancelContract } from '../../actions.js';
import { serviceCapacity, serviceTraffic } from '../../sim/engine.js';
import { SERVICE_TYPES, SERVICE_FEATURES } from '../../data/catalog.js';
import { CITY } from '../../data/world.js';
import {
  pageHead, panel, reg, modalAction, confirmAction, fmtMoney, fmtNum, fmtPct, fmtBps,
  esc, statusTag, meterBar, emptyState, navTo, toast,
} from './common.js';
import { changeAction } from '../components.js';

let tab = 'lines';
let filter = 'all';

const TABS = [['lines', 'Service lines'], ['contracts', 'Contracts'], ['features', 'Capabilities'], ['margin', 'Unit economics']];

const typeOpts = () => Object.entries(SERVICE_TYPES).map(([id, t]) => `<option value="${id}">${esc(t.name)} · ${esc(t.unit)}</option>`).join('');
const siteOpts = (sel) => S.sites.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)} · ${esc(CITY[s.city]?.name || '')}</option>`).join('');
const deviceOpts = (sel) => S.devices.filter(d => d.status === 'online').map(d => `<option value="${d.id}" ${d.id === sel ? 'selected' : ''}>${esc(d.name)} · ${esc(d.cat)} · ${esc(site(d.siteId)?.name || '')}</option>`).join('');
const domainOpts = () => S.domains.filter(d => !d.reverse).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('');

function shell() {
  return `<div class="page">
    ${pageHead('Services & Products', 'Sell what the network can actually deliver. Every product line consumes capacity, hardware and reputation — price it accordingly.', `
      <button class="btn btn-sm" data-action="nav" data-view="market">Open market</button>
      <button class="btn btn-sm btn-primary" data-action="svc-launch">Launch service</button>`)}
    <div class="tabs">${TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-action="svc-tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>
    <div id="svc-body"></div>
  </div>`;
}

function totals() {
  const revenue = S.services.reduce((a, x) => a + (x.revenueRate || serviceRevenue(x)), 0);
  const customers = S.services.reduce((a, x) => a + (x.customers || 0), 0);
  const active = S.services.filter(s => s.status === 'active').length;
  const contractRev = S.contracts.filter(c => c.status === 'active').reduce((a, c) => a + c.price, 0);
  return { revenue, customers, active, contractRev };
}

function serviceRevenue(svc) {
  const t = SERVICE_TYPES[svc.type];
  return t ? (svc.customers || 0) * t.basePrice * (svc.price || 1) * (svc.served ?? 1) : 0;
}

function kpis() {
  const t = totals();
  const net = (S.network?.revenue || t.revenue + t.contractRev) - (S.network?.opex || 0);
  return `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">SERVICE REVENUE</div><div class="kpi-value">${fmtMoney(S.network?.revenue || t.revenue + t.contractRev)}<small> /mo</small></div><div class="kpi-sub">${t.active} active lines · ${fmtMoney(t.contractRev)} contracted</div></div>
    <div class="panel kpi"><div class="kpi-label">CUSTOMERS</div><div class="kpi-value">${fmtNum(t.customers)}</div><div class="kpi-sub">NPS ${Math.round(S.org.nps || 0)} · rep ${Math.round(S.org.reputation)}/100</div></div>
    <div class="panel kpi"><div class="kpi-label">DELIVERED TRAFFIC</div><div class="kpi-value">${fmtBps(S.network?.demand || 0)}</div><div class="kpi-sub">${fmtPct(S.network?.utilization || 0, 0)} of ${fmtBps(S.network?.capacity || 0)} capacity</div></div>
    <div class="panel kpi"><div class="kpi-label">MONTHLY NET</div><div class="kpi-value ${net >= 0 ? 'c-teal' : 'c-red'}">${net >= 0 ? '+' : ''}${fmtMoney(net)}</div><div class="kpi-sub">${fmtPct(S.network?.served || 1, 1)} of demand served</div></div>
  </div>`;
}

function linesView() {
  const list = S.services.filter(s => filter === 'all' || s.status === filter);
  const cards = list.map(svc => {
    const t = SERVICE_TYPES[svc.type];
    const cap = serviceCapacity(svc);
    const util = cap ? Math.min(1.5, (svc.customers || 0) / Math.max(1, cap)) : 1;
    const rev = svc.revenueRate || serviceRevenue(svc);
    const devs = (svc.deviceIds || []).map(id => device(id)).filter(Boolean);
    return `<div class="panel mb" style="padding:0">
      <div class="p-head"><div><h4>${esc(svc.name)}</h4><span class="sub">${esc(t?.name || svc.type)} · ${esc(site(svc.siteId)?.name || svc.siteId)}</span></div><div class="row">${statusTag(svc.status)}<span class="badge ${svc.served > .95 ? 'green' : svc.served > .7 ? 'amber' : 'red'}">${fmtPct(svc.served ?? 1, 0)} SERVED</span></div></div>
      <div class="p-body">
        <div class="grid g-4" style="gap:10px;margin-bottom:10px">
          <div><div class="kpi-label">CUSTOMERS</div><div class="mono" style="font-size:16px">${fmtNum(svc.customers || 0)}</div><div class="tiny dim">${esc(t?.unit || 'units')} · target ${fmtNum(svc.demandTarget || 0)}</div></div>
          <div><div class="kpi-label">REVENUE</div><div class="mono c-teal" style="font-size:16px">${fmtMoney(rev)}</div><div class="tiny dim">per month at current volume</div></div>
          <div><div class="kpi-label">CAPACITY</div><div class="mono" style="font-size:16px">${fmtNum(cap)}</div><div class="tiny dim">${esc(t?.unit || 'units')} supported</div></div>
          <div><div class="kpi-label">PRICE INDEX</div><div class="mono" style="font-size:16px">${(svc.price || 1).toFixed(2)}×</div><div class="tiny dim">${fmtMoney(t?.basePrice || 0)} base</div></div>
        </div>
        <div class="spread"><span class="tiny dim">UTILISATION</span><span class="tiny mono ${util > .9 ? 'c-red' : util > .75 ? 'c-amber' : 'c-teal'}">${fmtPct(util, 0)}</span></div>
        ${meterBar(util, 1, '', util > .9 ? 'bad' : util > .75 ? 'warn' : '')}
        <div class="spread" style="margin-top:10px"><span class="tiny dim">FEATURES</span><span class="tiny dim">${devs.length} device${devs.length === 1 ? '' : 's'}</span></div>
        <div class="btn-row" style="margin-top:5px">${(svc.features || []).map(f => `<span class="chip chip-on"><b>${esc(SERVICE_FEATURES[f]?.name || f)}</b></span>`).join('') || '<span class="tiny dim">No optional features</span>'}</div>
        ${svc.domain ? `<div class="stat-line" style="margin-top:8px"><span class="k">Bound name</span><span class="v mono">${esc(svc.domain)}</span></div>` : ''}
      </div>
      <div class="p-foot"><span>${svc.domain ? 'DNS active' : 'No domain bound'} · ${svc.nps ? 'NPS ' + Math.round(svc.nps) : 'no survey'}</span>
        <div class="btn-row">
          <button class="btn btn-xs" data-action="svc-manage" data-id="${svc.id}">Manage</button>
          <button class="btn btn-xs" data-action="svc-features" data-id="${svc.id}">Features</button>
          <button class="btn btn-xs" data-action="svc-attach" data-id="${svc.id}" ${S.domains.length ? '' : 'disabled'}>Attach DNS</button>
          <button class="btn btn-xs ${svc.status === 'active' ? 'btn-danger' : ''}" data-action="svc-toggle" data-id="${svc.id}">${svc.status === 'active' ? 'Pause' : 'Resume'}</button>
        </div>
      </div>
    </div>`;
  }).join('');

  const typeSummary = Object.entries(SERVICE_TYPES).map(([id, t]) => {
    const lines = S.services.filter(s => s.type === id);
    if (!lines.length) return '';
    const customers = lines.reduce((a, x) => a + (x.customers || 0), 0);
    return `<div class="list-item"><span class="avatar-acronym">${esc(t.name.slice(0, 3).toUpperCase())}</span><div class="li-main"><b>${esc(t.name)}</b><span>${lines.length} line${lines.length === 1 ? '' : 's'} · ${fmtNum(customers)} ${esc(t.unit)}</span></div><span class="tiny mono c-teal">${fmtMoney(lines.reduce((a, x) => a + (x.revenueRate || serviceRevenue(x)), 0))}/mo</span></div>`;
  }).join('');

  return kpis() + `<div class="grid g-main">
    <div>
      <div class="toolbar mb" style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <select style="width:auto" data-change="svc-filter"><option value="all">All statuses</option><option value="active" ${filter === 'active' ? 'selected' : ''}>Active</option><option value="paused" ${filter === 'paused' ? 'selected' : ''}>Paused</option></select>
        <span style="flex:1"></span>
        <button class="btn btn-sm" data-action="svc-launch">Launch service</button>
      </div>
      ${list.length ? cards : emptyState('No service lines', 'Launch a customer-facing product from a site with the right hardware. Colocation needs only rack space; hosting needs servers; DNSSEC needs a DNS appliance.', `<button class="btn btn-sm btn-primary" data-action="svc-launch">Launch service</button>`)}
    </div>
    <div class="stack">
      ${panel('Product mix', typeSummary || '<div class="empty"><b>Nothing to sell yet</b>Launch your first service line.</div>', { sub: 'BY REVENUE' })}
      ${panel('Service quality', `
        <div class="stat-line"><span class="k">Served ratio</span><span class="v ${(S.network?.served || 1) > .95 ? 'c-teal' : 'c-amber'}">${fmtPct(S.network?.served || 1, 1)}</span></div>
        <div class="stat-line"><span class="k">Packet loss</span><span class="v ${(S.network?.loss || 0) > .03 ? 'c-red' : 'c-teal'}">${fmtPct(S.network?.loss || 0, 2)}</span></div>
        <div class="stat-line"><span class="k">Median latency</span><span class="v">${(S.network?.latency || 0).toFixed(1)} ms</span></div>
        <div class="stat-line"><span class="k">NPS</span><span class="v">${Math.round(S.org.nps || 0)}</span></div>
        <div class="divider"></div>
        <div class="notice cyan"><span>i</span><div>Quality is a product of capacity headroom, DNS health, DDoS protection and BGP reachability. Pause a line before maintenance to stop churn.</div></div>`, { sub: 'CUSTOMER EXPERIENCE' })}
    </div>
  </div>`;
}

function contractsView() {
  const active = S.contracts.filter(c => c.status === 'active');
  const churned = S.contracts.filter(c => c.status !== 'active');
  const market = S.marketContracts || [];
  const rows = active.map(c => `<tr>
    <td><div class="primary">${esc(c.customer)}</div><div class="tiny dim">${esc(c.type)} · ${c.term} month term</div></td>
    <td>${statusTag(c.status)}</td>
    <td class="num">${fmtMoney(c.price)}</td>
    <td class="num">${fmtBps(c.bandwidth / 1000)}</td>
    <td class="num">${Math.max(0, c.monthsLeft || 0).toFixed(1)} mo</td>
    <td class="num ${(c.breachHours || 0) > 6 ? 'c-amber' : ''}">${(c.breachHours || 0).toFixed(0)}h</td>
    <td class="act"><button class="btn btn-xs" data-action="nav" data-view="market">Market</button> <button class="btn btn-xs btn-danger" data-action="contract-cancel" data-id="${c.id}">Terminate</button></td>
  </tr>`).join('');
  const churnRows = churned.slice(0, 8).map(c => `<div class="list-item"><span class="status-dot bad"></span><div class="li-main"><b>${esc(c.customer)}</b><span>${esc(c.type)} · ${esc(c.status)}</span></div><span class="tiny mono">${fmtMoney(c.price)}/mo</span></div>`).join('');
  return kpis() + `<div class="grid g-main">
    <div>
      ${panel('Contracted revenue', active.length ? `<div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Customer</th><th>Status</th><th>MRR</th><th>Bandwidth</th><th>Remaining</th><th>SLA breach</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : emptyState('No contracts', 'Win enterprise agreements in the Market. Contracts are stable but carry SLA obligations.', `<button class="btn btn-sm btn-primary" data-action="nav" data-view="market">Open market</button>`), {
        sub: `${active.length} ACTIVE · ${fmtMoney(active.reduce((a, c) => a + c.price, 0))}/MO`,
        foot: `<span>SLA credits apply below 95% service quality</span><button class="btn btn-xs" data-action="nav" data-view="market">Find contracts</button>`,
      })}
      ${panel('Open tenders', market.length ? market.map(c => `<div class="list-item">
        <span class="avatar-acronym">${esc(c.customer.slice(0, 3).toUpperCase())}</span>
        <div class="li-main"><b>${esc(c.customer)}</b><span>${esc(c.type)} · ${c.term} mo · ${fmtBps(c.bandwidth / 1000)} · ≤${c.req.latency} ms${c.req.regions > 1 ? ` · ${c.req.regions} regions` : ''}</span></div>
        <div class="right"><div class="mono tiny c-teal">${fmtMoney(c.price)}/mo</div><button class="btn btn-xs" data-action="market-accept" data-id="${c.id}" style="margin-top:3px">Bid</button></div>
      </div>`).join('') : `<div class="empty"><b>No open tenders</b>The market refreshes as time advances.</div>`, { sub: 'MARKET DEMAND' })}
    </div>
    <div class="stack">
      ${panel('Contract economics', `
        <div class="stat-line"><span class="k">Contracted MRR</span><span class="v c-teal">${fmtMoney(active.reduce((a, c) => a + c.price, 0))}</span></div>
        <div class="stat-line"><span class="k">Average term</span><span class="v">${active.length ? Math.round(active.reduce((a, c) => a + c.term, 0) / active.length) : 0} months</span></div>
        <div class="stat-line"><span class="k">Bandwidth committed</span><span class="v">${fmtBps(active.reduce((a, c) => a + c.bandwidth / 1000, 0))}</span></div>
        <div class="stat-line"><span class="k">Contracts lost</span><span class="v">${churned.length}</span></div>
        <div class="btn-row" style="margin-top:9px"><button class="btn btn-sm" data-action="nav" data-view="market">Marketplace</button></div>`, { sub: 'BOOK OF BUSINESS' })}
      ${panel('Churned accounts', churnRows || '<div class="empty"><b>No churn</b>Every contract is still live.</div>', { sub: `${churned.length} LOST` })}
    </div>
  </div>`;
}

function featuresView() {
  const cards = S.services.map(svc => {
    const allowed = SERVICE_TYPES[svc.type]?.features || [];
    return `<div class="panel mb"><div class="p-head"><h4>${esc(svc.name)}</h4><span class="sub">${esc(SERVICE_TYPES[svc.type]?.name || svc.type)}</span></div><div class="p-body">
      <div class="btn-row">${Object.entries(SERVICE_FEATURES).map(([id, f]) => {
        const supported = allowed.includes(id);
        const on = (svc.features || []).includes(id);
        return `<button class="chip ${on ? 'chip-on' : ''}" data-action="svc-feature-toggle" data-id="${svc.id}" data-feature="${id}" ${supported ? '' : 'disabled style="opacity:.35"'} title="${esc(f.desc)}">${esc(f.name)}</button>`;
      }).join('')}</div>
      <div class="tiny dim" style="margin-top:8px">Enabled features raise demand and reputation but add operating cost. Unsupported features are dimmed for this product type.</div>
    </div></div>`;
  }).join('');
  return kpis() + `<div class="grid g-wide">
    ${panel('Feature matrix', cards || emptyState('No services', 'Launch a service before enabling capabilities.', `<button class="btn btn-sm btn-primary" data-action="svc-launch">Launch service</button>`), { sub: 'PRODUCT CAPABILITIES' })}
    ${panel('Capability catalog', Object.entries(SERVICE_FEATURES).map(([id, f]) => `<div class="list-item"><span class="avatar-acronym">${esc((f.name || id).slice(0, 3).toUpperCase())}</span><div class="li-main"><b>${esc(f.name)}</b><span>${esc(f.desc)}</span></div><div class="right"><div class="tiny mono c-teal">+${Math.round(f.demand * 100)}% demand</div><div class="tiny dim">+${f.rep} rep</div></div></div>`).join(''), { sub: 'EFFECTS' })}
  </div>`;
}

function marginView() {
  const rows = S.services.map(svc => {
    const t = SERVICE_TYPES[svc.type];
    const rev = svc.revenueRate || serviceRevenue(svc);
    const traffic = serviceTraffic(svc);
    const revPerGbps = traffic > 0 ? rev / traffic : 0;
    const devCost = (svc.deviceIds || []).reduce((a, id) => a + ((device(id)?.cat === 'server' ? 140 : 40)), 0);
    return `<tr>
      <td><div class="primary">${esc(svc.name)}</div><div class="tiny dim">${esc(t?.name || svc.type)}</div></td>
      <td class="num">${fmtMoney(rev)}</td>
      <td class="num">${fmtBps(traffic)}</td>
      <td class="num">${revPerGbps ? fmtMoney(revPerGbps) + '/G' : '—'}</td>
      <td class="num">${fmtMoney(devCost)}</td>
      <td class="num ${rev - devCost > 0 ? 'c-teal' : 'c-red'}">${fmtMoney(rev - devCost)}</td>
      <td class="num">${Math.round(svc.nps || S.org.nps || 0)}</td>
    </tr>`;
  }).join('');
  const byType = {};
  for (const svc of S.services) {
    const t = SERVICE_TYPES[svc.type];
    if (!byType[svc.type]) byType[svc.type] = { rev: 0, bw: 0, name: t?.name || svc.type };
    byType[svc.type].rev += svc.revenueRate || serviceRevenue(svc);
    byType[svc.type].bw += serviceTraffic(svc);
  }
  const typeRows = Object.values(byType).sort((a, b) => b.rev - a.rev).map(x => `<div class="list-item"><div class="li-main"><b>${esc(x.name)}</b><span>${fmtBps(x.bw)} delivered</span></div><span class="mono tiny c-teal">${fmtMoney(x.rev)}/mo</span></div>`).join('');
  return kpis() + `<div class="grid g-main">
    ${panel('Unit economics by service line', S.services.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Service</th><th>Revenue / mo</th><th>Traffic</th><th>Revenue / Gbps</th><th>Est. device cost</th><th>Contribution</th><th>NPS</th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No service lines', 'Launch a service to see unit economics.'), { sub: 'CONTRIBUTION MARGIN' })}
    <div class="stack">
      ${panel('Revenue by product', typeRows || '<div class="empty"><b>No revenue</b>Launch a service.</div>', { sub: 'MIX' })}
      ${panel('Margin levers', `<div class="stat-line"><span class="k">Price index</span><span class="v">Adjust per service</span></div><div class="stat-line"><span class="k">Marketing</span><span class="v">${fmtMoney(S.finance.marketing || 0)}/mo</span></div><div class="stat-line"><span class="k">Served ratio</span><span class="v">${fmtPct(S.network?.served || 1, 1)}</span></div><div class="divider"></div><div class="notice cyan"><span>i</span><div>Raising price increases revenue per customer but reduces demand. Adding capacity raises served ratio and protects SLA credits.</div></div>`, { sub: 'PRICING & COST' })}
    </div>
  </div>`;
}

function render() {
  const el = document.querySelector('#svc-body');
  if (!el) return;
  document.querySelectorAll('[data-action="svc-tab"]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  el.innerHTML = tab === 'lines' ? linesView() : tab === 'contracts' ? contractsView() : tab === 'features' ? featuresView() : marginView();
}

export default {
  title: 'Services & Products',
  eyebrow: 'COMMERCIAL OPERATIONS',
  mount(el) { el.innerHTML = shell(); render(); },
  paint() { render(); },
  destroy() {},
};

reg('svc-tab', ds => { tab = ds.tab; return true; });

changeAction('svc-filter', v => { filter = v; render(); return false; });

reg('svc-launch', () => {
  modalAction({
    title: 'Launch a service line', subtitle: 'Product, location and hardware must all line up.',
    body: `<div class="form-row">
        <div class="field"><label for="f-type">PRODUCT TYPE</label><select id="f-type" name="type">${typeOpts()}</select><span class="hint">Compute, DNS, storage or rack space is required depending on the product.</span></div>
        <div class="field"><label for="f-name">SERVICE NAME</label><input id="f-name" name="name" placeholder="Horizon Web" value="Horizon ${new Date(S.clock.t).getUTCFullYear()}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="f-site">SITE</label><select id="f-site" name="siteId">${siteOpts(S.sites[0]?.id)}</select></div>
        <div class="field"><label for="f-device">PRIMARY DEVICE</label><select id="f-device" name="deviceId">${deviceOpts(S.devices.find(d => d.status === 'online')?.id)}</select></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="f-price">PRICE INDEX</label><input id="f-price" name="price" type="number" value="1" min="0.4" max="2.5" step="0.05"><span class="hint">1.0 is list price. Higher prices cut demand.</span></div>
        <div class="field"><label for="f-domain">DOMAIN (OPTIONAL)</label><select id="f-domain" name="domainId"><option value="">No domain yet</option>${domainOpts()}</select></div>
      </div>
      <div class="notice cyan"><span>i</span><div>IP transit sales require an ASN. Colocation needs only rack space. Hosting, cloud, DNS, CDN and streaming require matching online hardware.</div></div>`,
    submit: 'Launch service', success: 'Service launched',
    run: v => {
      const t = SERVICE_TYPES[v.type];
      const needsDevice = t && !t.need.includes('site') && !t.need.includes('bgp');
      return createService({
        type: v.type, name: v.name, siteId: v.siteId,
        deviceIds: needsDevice && v.deviceId ? [v.deviceId] : [],
        features: [], price: +v.price || 1, domainId: v.domainId || null,
      });
    },
  });
  return false;
});

reg('svc-manage', ds => {
  const svc = S.services.find(x => x.id === ds.id);
  if (!svc) return { ok: false, err: 'Service not found' };
  const t = SERVICE_TYPES[svc.type];
  modalAction({
    title: `Manage ${svc.name}`, subtitle: `${t?.name || svc.type} · ${site(svc.siteId)?.name || svc.siteId}`,
    body: `<div class="form-row">
        <div class="field"><label for="f-sname">SERVICE NAME</label><input id="f-sname" name="name" value="${esc(svc.name)}"></div>
        <div class="field"><label for="f-sprice">PRICE INDEX</label><input id="f-sprice" name="price" type="number" value="${svc.price || 1}" min="0.4" max="2.5" step="0.05"><span class="hint">${fmtMoney(t?.basePrice || 0)} base · current ${fmtMoney(serviceRevenue(svc))}/mo</span></div>
      </div>
      <div class="field"><label for="f-sstatus">STATUS</label><select id="f-sstatus" name="status"><option value="active" ${svc.status === 'active' ? 'selected' : ''}>Active — sell and serve</option><option value="paused" ${svc.status === 'paused' ? 'selected' : ''}>Paused — stop new demand</option><option value="retired" ${svc.status === 'retired' ? 'selected' : ''}>Retired — shut down</option></select></div>
      <div class="stat-line"><span class="k">Customers</span><span class="v">${fmtNum(svc.customers || 0)}</span></div>
      <div class="stat-line"><span class="k">Capacity</span><span class="v">${fmtNum(serviceCapacity(svc))}</span></div>
      <div class="stat-line"><span class="k">Devices</span><span class="v">${esc((svc.deviceIds || []).join(', ') || 'none')}</span></div>
      <div class="stat-line"><span class="k">Created</span><span class="v">${new Date(svc.created || S.clock.t).toISOString().slice(0, 10)}</span></div>`,
    submit: 'Apply changes', success: 'Service updated',
    run: v => updateService(svc.id, { name: v.name, price: +v.price, status: v.status }),
  });
  return false;
});

reg('svc-features', ds => {
  const svc = S.services.find(x => x.id === ds.id);
  if (!svc) return { ok: false, err: 'Service not found' };
  const allowed = SERVICE_TYPES[svc.type]?.features || [];
  modalAction({
    title: `Capabilities · ${svc.name}`, subtitle: 'Enable the features customers will pay for.',
    body: `${Object.entries(SERVICE_FEATURES).map(([id, f]) => `<label class="check"><input type="checkbox" name="feat-${id}" ${(svc.features || []).includes(id) ? 'checked' : ''} ${allowed.includes(id) ? '' : 'disabled'}><span>${esc(f.name)}<small>${esc(f.desc)} ${allowed.includes(id) ? '' : '· not supported by this product'}</small></span></label>`).join('')}
      <div class="notice cyan"><span>i</span><div>Some features require specific hardware: WAF needs a firewall, CDN needs a cache node, anycast needs two or more PoPs, DNSSEC needs an online DNS appliance.</div></div>`,
    submit: 'Save capabilities', success: 'Capabilities updated',
    run: v => {
      const wanted = Object.keys(SERVICE_FEATURES).filter(id => v[`feat-${id}`] && allowed.includes(id));
      for (const id of wanted) if (!(svc.features || []).includes(id)) {
        const r = toggleFeature(svc.id, id);
        if (r && r.ok === false) return r;
      }
      for (const id of [...(svc.features || [])]) if (!wanted.includes(id) && allowed.includes(id)) toggleFeature(svc.id, id);
      return { ok: true, msg: 'Features saved' };
    },
  });
  return false;
});

reg('svc-feature-toggle', ds => {
  const r = toggleFeature(ds.id, ds.feature);
  if (r.ok) toast('Capability updated', `${SERVICE_FEATURES[ds.feature]?.name || ds.feature} toggled`, 'success');
  return r;
});

reg('svc-attach', ds => {
  const svc = S.services.find(x => x.id === ds.id);
  if (!svc) return { ok: false, err: 'Service not found' };
  if (!S.domains.length) { toast('No domain', 'Register a domain in DNS & Names first.', 'warn'); navTo('dns'); return false; }
  modalAction({
    title: `Attach domain · ${svc.name}`, subtitle: 'Apex A record and TLS are configured automatically.',
    body: `<div class="field"><label>DOMAIN</label><select name="domainId">${domainOpts()}</select></div>
      <label class="check"><input type="checkbox" name="tls" checked><span>Issue TLS 1.3 certificate<span>ACME HTTP-01 challenge via the edge.</span></span></label>
      <div class="notice cyan"><span>i</span><div>The service will be reachable at the selected name once DNS caches expire. The apex and www records are updated.</div></div>`,
    submit: 'Attach domain', success: 'Domain bound to service',
    run: v => attachDomain(svc.id, v.domainId, v.tls !== false),
  });
  return false;
});

reg('svc-toggle', ds => {
  const svc = S.services.find(x => x.id === ds.id);
  if (!svc) return { ok: false, err: 'Service not found' };
  const next = svc.status === 'active' ? 'paused' : 'active';
  const r = updateService(svc.id, { status: next });
  if (r.ok) toast(next === 'active' ? 'Service resumed' : 'Service paused', svc.name, next === 'active' ? 'success' : 'warn');
  return r;
});

reg('contract-cancel', ds => {
  const c = S.contracts.find(x => x.id === ds.id);
  if (!c) return { ok: false, err: 'Contract not found' };
  confirmAction({
    title: 'Terminate contract?', body: `End the agreement with ${esc(c.customer)}. A termination penalty of ${fmtMoney(Math.round(c.price * 1.5))} applies and the customer will not return.`,
    confirm: 'Terminate contract', danger: true, success: 'Contract terminated',
    run: () => cancelContract(c.id),
  });
  return false;
});
