/* Infrastructure: sites, hardware, circuits, capacity and IXP ports. */
import { S, W, site, siteRackUse, sitePowerUse, devicesAt, siteLinks, hw, monthlyOpex } from '../../sim/state.js';
import {
  buySite, buyDevice, buyTransit, buyFiber, leaseSubsea, upgradeLink, cancelLink,
  decommissionDevice, joinIxp, transitOptions, TRANSIT_PRODUCTS,
} from '../../actions.js';
import { HARDWARE, HARDWARE_CATS } from '../../data/catalog.js';
import { CITIES, CITY, REGIONS, IXPS, IXP, CABLES } from '../../data/world.js';
import {
  pageHead, panel, reg, modalAction, confirmAction, fmtMoney, fmtNum, fmtBps, fmtPct, fmtDate,
  esc, statusTag, meterBar, emptyState,
} from './common.js';
import { changeAction } from '../components.js';

let tab = 'sites';
let hwSite = 'all';
let linkKind = 'all';

const TABS = [['sites', 'Sites & PoPs'], ['hardware', 'Hardware'], ['circuits', 'Circuits'], ['capacity', 'Capacity']];

const cityOpts = (sel) => CITIES.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}, ${esc(c.country)} · ${REGIONS[c.region].code}</option>`).join('');
const siteOpts = (sel) => S.sites.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)} · ${esc(s.city.toUpperCase())}</option>`).join('');
const modelOpts = HARDWARE_CATS.map(cat => `<optgroup label="${esc(cat.name)}">${Object.entries(HARDWARE).filter(([, h]) => h.cat === cat.id).map(([id, h]) => `<option value="${id}">${esc(h.name)} · ${fmtMoney(h.price)}</option>`).join('')}</optgroup>`).join('');
const providerList = () => W.asns.filter(a => a.curated && (a.tier <= 2) && ['transit', 'isp', 'cloud'].includes(a.kind)).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));

function shell() {
  return `<div class="page">
    ${pageHead('Infrastructure', 'Lease facilities, install hardware, light fibre and buy capacity. Every circuit has a monthly cost and a physical failure mode.', `
      <button class="btn btn-sm" data-action="infra-new-site">New site</button>
      <button class="btn btn-sm" data-action="infra-install">Install hardware</button>
      <button class="btn btn-sm btn-primary" data-action="infra-transit">Buy transit</button>`)}
    <div class="tabs">${TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-action="infra-tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>
    <div id="infra-body"></div>
  </div>`;
}

function sitesView() {
  const totalRent = S.sites.reduce((a, s) => a + s.rent, 0);
  const totalRacks = S.sites.reduce((a, s) => a + s.racks * 2, 0);
  const usedRacks = S.sites.reduce((a, s) => a + siteRackUse(s.id), 0);
  const totalPower = S.sites.reduce((a, s) => a + s.powerKw, 0);
  const usedPower = S.sites.reduce((a, s) => a + sitePowerUse(s.id), 0);
  const cards = `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">FACILITIES</div><div class="kpi-value">${S.sites.length}</div><div class="kpi-sub">${new Set(S.sites.map(s => s.region)).size} regions</div></div>
    <div class="panel kpi"><div class="kpi-label">RACK SPACE</div><div class="kpi-value">${usedRacks}<small> / ${totalRacks} RU</small></div><div class="kpi-sub">${fmtPct(usedRacks / Math.max(1, totalRacks), 0)} utilised</div></div>
    <div class="panel kpi"><div class="kpi-label">POWER DRAW</div><div class="kpi-value">${usedPower.toFixed(1)}<small> / ${totalPower} kW</small></div><div class="kpi-sub">${fmtPct(usedPower / Math.max(0.1, totalPower), 0)} of contracted power</div></div>
    <div class="panel kpi"><div class="kpi-label">FACILITY SPEND</div><div class="kpi-value">${fmtMoney(totalRent)}</div><div class="kpi-sub">Monthly rent · ${fmtMoney(monthlyOpex())} total opex</div></div>
  </div>`;
  const rows = S.sites.map(s => {
    const ru = siteRackUse(s.id), maxRu = s.racks * 2;
    const kw = sitePowerUse(s.id);
    const city = CITY[s.city] || {};
    return `<tr>
      <td><div class="primary">${esc(s.name)}</div><div class="tiny dim">${s.type.toUpperCase()} · tier ${s.tier} · since ${fmtDate(s.since)}</div></td>
      <td><div>${esc(city.name || s.city)}</div><div class="tiny dim">${esc(city.country || '')} · ${esc(s.region)}</div></td>
      <td>${statusTag(s.status)}</td>
      <td class="num">${ru} / ${maxRu}<div style="width:74px;margin-top:3px">${meterBar(ru, maxRu, '', 'cyan')}</div></td>
      <td class="num">${kw.toFixed(1)} / ${s.powerKw} kW<div style="width:74px;margin-top:3px">${meterBar(kw, s.powerKw)}</div></td>
      <td class="num">${fmtMoney(s.rent)}</td>
      <td class="num">${devicesAt(s.id).length}</td>
      <td class="act"><button class="btn btn-xs" data-action="infra-site" data-id="${s.id}">Details</button> <button class="btn btn-xs" data-action="infra-install" data-site="${s.id}">Add HW</button></td>
    </tr>`;
  }).join('');
  return cards + panel('Sites and points of presence', S.sites.length ? `<div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Site</th><th>Location</th><th>Status</th><th>Rack units</th><th>Power</th><th>Rent / mo</th><th>Devices</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>` : emptyState('No sites', 'Lease a facility to begin.', `<button class="btn btn-sm btn-primary" data-action="infra-new-site">New site</button>`),
    { sub: 'PHYSICAL FOOTPRINT', foot: `<span>${S.sites.length} facilities · ${fmtMoney(totalRent)}/mo</span><button class="btn btn-xs" data-action="infra-new-site">Lease another</button>` });
}

function hardwareView() {
  const list = S.devices.filter(d => hwSite === 'all' || d.siteId === hwSite);
  const online = list.filter(d => d.status === 'online').length;
  const cards = `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">DEVICES</div><div class="kpi-value">${list.length}</div><div class="kpi-sub">${online} online</div></div>
    <div class="panel kpi"><div class="kpi-label">ROUTERS</div><div class="kpi-value">${list.filter(d => d.cat === 'router').length}</div><div class="kpi-sub">Control plane and BGP</div></div>
    <div class="panel kpi"><div class="kpi-label">COMPUTE</div><div class="kpi-value">${list.filter(d => d.cat === 'server').length}</div><div class="kpi-sub">Web, cloud and control</div></div>
    <div class="panel kpi"><div class="kpi-label">CACHE / SECURITY</div><div class="kpi-value">${list.filter(d => ['storage', 'security'].includes(d.cat)).length}</div><div class="kpi-sub">CDN and mitigation</div></div>
  </div>`;
  const rows = list.map(d => {
    const h = hw(d);
    return `<tr>
      <td><div class="primary">${esc(d.name)}</div><div class="tiny dim">${esc(h.role)}</div></td>
      <td><div>${esc(h.name)}</div><div class="tiny dim">${esc(h.cat)} · ${esc(d.os || '')}</div></td>
      <td>${esc(site(d.siteId)?.name || d.siteId)}</td>
      <td>${statusTag(d.status)}</td>
      <td class="num">${Math.round(d.health)}%<div style="width:60px;margin-top:3px">${meterBar(d.health, 100)}</div></td>
      <td class="num">${fmtBps(h.capacity)}</td>
      <td class="num">${Math.round(d.temp || 30)}°C</td>
      <td class="act"><button class="btn btn-xs btn-danger" data-action="infra-decommission" data-id="${d.id}">Dispose</button></td>
    </tr>`;
  }).join('');
  return cards + panel('Installed hardware', `<div class="toolbar mb"><select class="mini-select" data-change="infra-hw-site"><option value="all">All sites</option>${siteOpts(hwSite).replace(/ value="[^"]+"/g, m => m)}</select><span class="toolbar-spacer"></span><button class="btn btn-sm" data-action="infra-install">Install hardware</button></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Device</th><th>Model</th><th>Site</th><th>Status</th><th>Health</th><th>Capacity</th><th>Temp</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No hardware at this site', 'Install routers, switches and servers to build service capacity.', `<button class="btn btn-sm btn-primary" data-action="infra-install">Install hardware</button>`)}
  `, { sub: `${list.length} UNITS`, foot: `<span>Rack and power limits are enforced at install time</span>` });
}

function circuitsView() {
  const links = S.links.filter(l => linkKind === 'all' || l.kind === linkKind);
  const up = S.links.filter(l => l.status === 'up');
  const capacity = up.reduce((a, l) => a + l.capacity, 0);
  const spend = S.links.reduce((a, l) => a + (l.cost || 0), 0);
  const cards = `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">CIRCUITS</div><div class="kpi-value">${S.links.length}</div><div class="kpi-sub">${up.length} up · ${S.links.length - up.length} degraded/down</div></div>
    <div class="panel kpi"><div class="kpi-label">TOTAL CAPACITY</div><div class="kpi-value">${fmtBps(capacity)}</div><div class="kpi-sub">${fmtBps(S.network?.demand || 0)} carried</div></div>
    <div class="panel kpi"><div class="kpi-label">CIRCUIT SPEND</div><div class="kpi-value">${fmtMoney(spend)}</div><div class="kpi-sub">Monthly recurring</div></div>
    <div class="panel kpi"><div class="kpi-label">IXP PORTS</div><div class="kpi-value">${S.ixp.length}</div><div class="kpi-sub">${S.bgp.sessions.filter(s => s.ixpId).length} fabric sessions</div></div>
  </div>`;
  const rows = links.map(l => {
    const endpoint = l.b ? `${esc(site(l.a)?.name || '—')} ↔ ${esc(site(l.b)?.name || '—')}` : `${esc(site(l.a || l.b)?.name || '—')} → ${esc(l.peerName || l.providerCity || 'upstream')}`;
    const util = l.utilization || 0;
    return `<tr>
      <td><div class="primary">${esc(l.name)}</div><div class="tiny dim">${esc(l.kind)}${l.ixpId ? ' · ' + esc(IXP[l.ixpId]?.name || '') : ''}</div></td>
      <td>${endpoint}</td>
      <td>${statusTag(l.status)}</td>
      <td class="num">${fmtBps(l.capacity)}</td>
      <td class="num">${fmtPct(util, 0)}<div style="width:64px;margin-top:3px">${meterBar(util, 1)}</div></td>
      <td class="num">${(l.latency || 0).toFixed(1)} ms</td>
      <td class="num">${fmtMoney(l.cost || 0)}</td>
      <td class="act">${l.status !== 'down' ? `<button class="btn btn-xs" data-action="infra-upgrade" data-id="${l.id}">Upgrade</button> ` : ''}<button class="btn btn-xs btn-danger" data-action="infra-cancel" data-id="${l.id}">Terminate</button></td>
    </tr>`;
  }).join('');
  return cards + panel('Provisioned circuits', `<div class="toolbar mb">
      <select class="mini-select" data-change="infra-link-kind"><option value="all">All circuit types</option>${['transit', 'fiber', 'ixp', 'subsea'].map(k => `<option value="${k}" ${k === linkKind ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <span class="toolbar-spacer"></span>
      <button class="btn btn-sm" data-action="infra-transit">Buy transit</button>
      <button class="btn btn-sm" data-action="infra-fiber">Build fibre</button>
      <button class="btn btn-sm" data-action="infra-subsea">Lease subsea</button>
      <button class="btn btn-sm" data-action="infra-ixp">Join IXP</button>
    </div>
    ${links.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Circuit</th><th>Path</th><th>Status</th><th>Capacity</th><th>Util</th><th>RTT</th><th>Cost / mo</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No circuits match this filter', 'Buy transit or build a private fibre route.')}`, {
    sub: `${links.length} SHOWN`, foot: `<span>95th-percentile billing applies to burstable transit</span>`,
  });
}

function capacityView() {
  const rows = S.sites.map(s => {
    const links = siteLinks(s.id).filter(l => l.status === 'up');
    const cap = links.reduce((a, l) => a + l.capacity, 0);
    const ru = siteRackUse(s.id), maxRu = s.racks * 2;
    const kw = sitePowerUse(s.id);
    return `<tr>
      <td><div class="primary">${esc(s.name)}</div><div class="tiny dim">${esc(CITY[s.city]?.name || '')}</div></td>
      <td class="num">${fmtBps(cap)}</td>
      <td class="num">${links.length}</td>
      <td class="num">${ru} / ${maxRu} RU<div style="width:110px;margin-top:3px">${meterBar(ru, maxRu, '', 'cyan')}</div></td>
      <td class="num">${kw.toFixed(1)} / ${s.powerKw} kW<div style="width:110px;margin-top:3px">${meterBar(kw, s.powerKw)}</div></td>
      <td class="num">${devicesAt(s.id).length}</td>
    </tr>`;
  }).join('');
  const linkRows = S.links.slice().sort((a, b) => (b.utilization || 0) - (a.utilization || 0)).slice(0, 10).map(l => `<tr>
    <td class="primary">${esc(l.name)}</td><td class="num">${fmtBps(l.capacity)}</td><td class="num">${fmtPct(l.utilization || 0, 0)}</td>
    <td style="width:160px">${meterBar(l.utilization || 0, 1, fmtPct(l.utilization || 0, 0))}</td></tr>`).join('');
  return `<div class="grid g-wide">
    ${panel('Site capacity and facilities', `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Site</th><th>Capacity</th><th>Links</th><th>Rack use</th><th>Power use</th><th>Devices</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`, { sub: 'ALL SITES' })}
    ${panel('Hottest circuits', `<div class="tbl-wrap"><table class="tbl compact">
      <thead><tr><th>Circuit</th><th>Capacity</th><th>Util</th><th>Load</th></tr></thead><tbody>${linkRows || '<tr><td colspan="4" class="dim">No circuits</td></tr>'}</tbody></table></div>`, { sub: 'TOP 10 BY UTILISATION' })}
  </div>`;
}

function render() {
  const el = document.querySelector('#infra-body');
  if (!el) return;
  el.innerHTML = tab === 'sites' ? sitesView() : tab === 'hardware' ? hardwareView() : tab === 'circuits' ? circuitsView() : capacityView();
  const sel = el.querySelector('[data-change="infra-hw-site"]');
  if (sel) sel.innerHTML = `<option value="all">All sites</option>${siteOpts(hwSite)}`;
}

export default {
  title: 'Infrastructure',
  eyebrow: 'FACILITIES & CAPACITY',
  mount(el) {
    el.innerHTML = shell();
    render();
  },
  paint() { render(); },
  destroy() {},
};

reg('infra-tab', ds => { tab = ds.tab; return true; });
changeAction('infra-hw-site', v => { hwSite = v; render(); return false; });
changeAction('infra-link-kind', v => { linkKind = v; render(); return false; });

reg('infra-new-site', () => {
  modalAction({
    title: 'Lease a new facility', subtitle: 'Three months deposit is charged immediately.',
    body: `<div class="form-row">
      <div class="field"><label>City</label><select name="city">${cityOpts('ams')}</select></div>
      <div class="field"><label>Facility type</label><select name="kind"><option value="edge">Edge PoP</option><option value="dc">Data center</option><option value="ixp">IXP PoP</option></select></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Racks</label><input type="number" name="racks" value="8" min="1" max="64"><span class="hint">Each rack provides 2 usable units in this model.</span></div>
      <div class="field"><label>Power (kW)</label><input type="number" name="powerKw" value="16" min="1" max="400"></div>
    </div>
    <div class="notice cyan"><span>i</span><div>Rent scales with city cost, rack count and facility type. Power is billed separately by region.</div></div>`,
    submit: 'Sign lease', success: 'Facility leased',
    run: v => buySite({ cityId: v.city, kind: v.kind, racks: +v.racks, powerKw: +v.powerKw }),
  });
  return false;
});

reg('infra-install', ds => {
  const preset = ds.site || S.sites[0]?.id;
  modalAction({
    title: 'Install hardware', subtitle: 'Rack units and power are validated against the selected site.',
    body: `<div class="field"><label>Model</label><select name="modelId">${modelOpts}</select></div>
      <div class="form-row">
        <div class="field"><label>Site</label><select name="siteId">${siteOpts(preset)}</select></div>
        <div class="field"><label>Quantity</label><input type="number" name="qty" value="1" min="1" max="32"></div>
      </div>
      <div class="notice"><span>!</span><div>Switches, routers, DNS appliances, caches and scrubbers each have a specific operational role. A second router is required for any realistic redundancy story.</div></div>`,
    submit: 'Install', success: 'Hardware installed',
    run: v => buyDevice({ modelId: v.modelId, siteId: v.siteId, qty: +v.qty }),
  });
  return false;
});

reg('infra-transit', () => {
  const providers = providerList().map(a => `<option value="${a.asn}">AS${a.asn} · ${esc(a.name)} · T${a.tier}</option>`).join('');
  modalAction({
    title: 'Buy IP transit', subtitle: 'Activation charges are one-off; monthly recurring is billed from next month.',
    body: `<div class="form-row">
      <div class="field"><label>Site</label><select name="siteId">${siteOpts(S.sites[0]?.id)}</select></div>
      <div class="field"><label>Provider</label><select name="providerAsn">${providers}</select></div>
    </div>
    <div class="field"><label>Committed capacity</label><select name="gbps">${TRANSIT_PRODUCTS.map(p => `<option value="${p.gbps}">${p.label}${p.setup ? ` · ${fmtMoney(p.setup)} activation` : ' · no activation fee'}</option>`).join('')}</select><span class="hint">Monthly cost depends on the city cost index and provider tier.</span></div>
    <div class="notice cyan"><span>i</span><div>Transit alone does not create BGP. You still need an ASN, provider-independent space and a configured session.</div></div>`,
    submit: 'Order transit', success: 'Transit circuit ordered',
    run: v => buyTransit({ siteId: v.siteId, providerAsn: +v.providerAsn, gbps: +v.gbps }),
  });
  return false;
});

reg('infra-fiber', ds => {
  modalAction({
    title: 'Build private fibre', subtitle: 'Lit fibre between your own sites. Construction is charged up front.',
    body: `<div class="form-row">
      <div class="field"><label>Site A</label><select name="a">${siteOpts(ds.site || S.sites[0]?.id)}</select></div>
      <div class="field"><label>Site B</label><select name="b">${siteOpts(S.sites[1]?.id || S.sites[0]?.id)}</select></div>
    </div>
    <div class="field"><label>Capacity</label><select name="gbps"><option value="10">10 Gbps</option><option value="100">100 Gbps</option><option value="400">400 Gbps</option></select></div>
    <div class="notice"><span>!</span><div>Route cost scales with great-circle distance. Long-haul terrestrial routes may be more expensive than leasing subsea capacity.</div></div>`,
    submit: 'Light fibre', success: 'Fibre route lit',
    run: v => buyFiber({ a: v.a, b: v.b, gbps: +v.gbps }),
  });
  return false;
});

reg('infra-subsea', () => {
  const cableOpts = CABLES.slice(0, 18).map(c => `<option value="${c.id}">${esc(c.name)} · ${esc(c.via)} · ${c.tbps} Tbps</option>`).join('');
  modalAction({
    title: 'Lease subsea capacity', subtitle: 'IRU capacity between landing regions. Billed monthly.',
    body: `<div class="form-row">
      <div class="field"><label>Landing site A</label><select name="a">${siteOpts(S.sites[0]?.id)}</select></div>
      <div class="field"><label>Landing site B</label><select name="b">${siteOpts(S.sites[1]?.id || S.sites[0]?.id)}</select></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Capacity</label><select name="gbps"><option value="10">10 Gbps</option><option value="100" selected>100 Gbps</option><option value="400">400 Gbps</option></select></div>
      <div class="field"><label>Cable system</label><select name="cableId">${cableOpts}</select></div>
    </div>
    <div class="notice"><span>!</span><div>Subsea systems fail independently. A protected design needs at least two geographically diverse cable paths.</div></div>`,
    submit: 'Lease capacity', success: 'Subsea capacity activated',
    run: v => leaseSubsea({ a: v.a, b: v.b, gbps: +v.gbps, cableId: v.cableId }),
  });
  return false;
});

reg('infra-ixp', () => {
  const ixOpts = IXPS.map(x => `<option value="${x.id}">${esc(x.name)} · ${esc(CITY[x.city]?.name || '')} · ${fmtMoney(x.port10)}/mo</option>`).join('');
  modalAction({
    title: 'Join an Internet exchange', subtitle: 'Your site must be in the same city as the IXP.',
    body: `<div class="field"><label>Internet exchange</label><select name="ixpId">${ixOpts}</select></div>
      <div class="form-row">
        <div class="field"><label>Your site</label><select name="siteId">${siteOpts(S.sites[0]?.id)}</select></div>
        <div class="field"><label>Port size</label><select name="portGbps"><option value="10">10 Gbps</option><option value="100">100 Gbps</option></select></div>
      </div>
      <div class="notice cyan"><span>i</span><div>An IXP port gives you a peering LAN. You still need BGP sessions, prefix filters and a peering policy.</div></div>`,
    submit: 'Join exchange', success: 'IXP port activated',
    run: v => joinIxp({ ixpId: v.ixpId, siteId: v.siteId, portGbps: +v.portGbps }),
  });
  return false;
});

reg('infra-site', ds => {
  const s = site(ds.id);
  if (!s) return { ok: false, err: 'Site not found' };
  const devs = devicesAt(s.id).map(d => `<tr><td class="primary">${esc(d.name)}</td><td>${esc(hw(d).name)}</td><td>${statusTag(d.status)}</td><td class="num">${Math.round(d.health)}%</td></tr>`).join('');
  const links = siteLinks(s.id).map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.kind)}</td><td>${statusTag(l.status)}</td><td class="num">${fmtBps(l.capacity)}</td></tr>`).join('');
  const modal = document.getElementById('modal-root');
  import('../components.js').then(({ modal }) => modal({
    title: s.name, subtitle: `${CITY[s.city]?.name || s.city} · ${s.region} · ${fmtMoney(s.rent)}/mo`,
    wide: true,
    body: `<div class="form-row">
      <div><div class="section-label">HARDWARE</div><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>Device</th><th>Model</th><th>Status</th><th>Health</th></tr></thead><tbody>${devs || '<tr><td colspan="4" class="dim">No hardware</td></tr>'}</tbody></table></div></div>
      <div><div class="section-label">CIRCUITS</div><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>Circuit</th><th>Type</th><th>Status</th><th>Capacity</th></tr></thead><tbody>${links || '<tr><td colspan="4" class="dim">No circuits</td></tr>'}</tbody></table></div></div>
    </div>
    <div class="divider"></div>
    <div class="row" style="justify-content:space-between"><span class="tiny dim">${s.racks} racks · ${s.powerKw} kW · staff ${s.staff}</span><button class="btn btn-sm" data-action="infra-install" data-site="${s.id}">Install hardware here</button></div>`,
  }));
  return false;
});

reg('infra-decommission', ds => {
  confirmAction({
    title: 'Decommission hardware?', body: 'The unit is removed from the rack. Salvage value is credited at 12% of purchase price. It cannot be in use by a service.',
    confirm: 'Dispose unit', danger: true, success: 'Device decommissioned',
    run: () => decommissionDevice(ds.id),
  });
  return false;
});

reg('infra-upgrade', ds => {
  const l = S.links.find(x => x.id === ds.id);
  if (!l) return { ok: false, err: 'Circuit not found' };
  confirmAction({
    title: 'Upgrade circuit?', body: `Double ${esc(l.name)} from ${fmtBps(l.capacity)} to ${fmtBps(l.capacity * 2)}. Monthly recurring cost also rises.`,
    confirm: 'Upgrade', success: 'Capacity upgraded',
    run: () => upgradeLink(ds.id),
  });
  return false;
});

reg('infra-cancel', ds => {
  const l = S.links.find(x => x.id === ds.id);
  if (!l) return { ok: false, err: 'Circuit not found' };
  confirmAction({
    title: 'Terminate circuit?', body: `Terminate ${esc(l.name)}. An early-termination fee of half the monthly cost applies. BGP sessions on the circuit must be shut down first.`,
    confirm: 'Terminate', danger: true, success: 'Circuit terminated',
    run: () => cancelLink(ds.id),
  });
  return false;
});
