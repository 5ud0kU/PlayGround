/* Routing & BGP: sessions, announcements, policy, RPKI and looking-glass. */
import { S, W, site, siteLinks, activeIncidents } from '../../sim/state.js';
import {
  addBgpSession, shutdownSession, resetSession, deleteSession, enableRpki,
  createRoa,
} from '../../actions.js';
import {
  announcePrefix, withdrawPrefix, announceAll, decisionTable, sessionSummary,
  visibilityPct, bgpHealth, establishedSessions,
} from '../../sim/bgp.js';
import { resolveEvent } from '../../sim/events.js';
import { CITY } from '../../data/world.js';
import {
  pageHead, panel, reg, modalAction, confirmAction, fmtMoney, fmtNum, fmtBps, fmtPct,
  fmtDate, fmtTime, esc, statusTag, meterBar, emptyState, navTo, toast,
} from './common.js';
import { changeAction } from '../components.js';

let tab = 'sessions';
let onlyEstablished = false;

const TABS = [
  ['sessions', 'Sessions'],
  ['announcements', 'Announcements'],
  ['policy', 'Policy & RPKI'],
  ['looking-glass', 'Looking glass'],
];

function peerLabel(asn) {
  const n = W.byAsn.get(+asn);
  return n ? `AS${n.asn} · ${n.name}` : `AS${asn}`;
}

function shell() {
  return `<div class="page">
    ${pageHead('Routing & BGP', 'Inter-domain routing is policy, not magic. Configure sessions, announce only what you own, and validate what you hear.', `
      <button class="btn btn-sm" data-action="bgp-session">Configure session</button>
      <button class="btn btn-sm" data-action="bgp-announce">Announce prefix</button>
      <button class="btn btn-sm btn-primary" data-action="bgp-rpki-quick">${S.bgp.settings.rpki ? 'RPKI enabled' : 'Enable RPKI ROV'}</button>`)}
    <div class="tabs">${TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-action="routing-tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>
    <div id="routing-body"></div>
  </div>`;
}

function kpis() {
  const sum = sessionSummary();
  const ann = S.bgp.announced.filter(a => a.status === 'announced');
  const health = bgpHealth();
  return `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">BGP SESSIONS</div><div class="kpi-value">${sum.established}<small> / ${sum.total}</small></div><div class="kpi-sub">${sum.transit} transit · ${sum.peers} peer · ${sum.customers} customer</div></div>
    <div class="panel kpi"><div class="kpi-label">ANNOUNCED PREFIXES</div><div class="kpi-value">${ann.length}</div><div class="kpi-sub">${fmtNum(sum.recv)} routes received · ${fmtNum(sum.accepted)} accepted</div></div>
    <div class="panel kpi"><div class="kpi-label">GLOBAL VISIBILITY</div><div class="kpi-value">${visibilityPct().toFixed(1)}<span class="unit">%</span></div><div class="kpi-sub">${S.bgp.converged ? 'Control plane converged' : 'No established sessions'}</div></div>
    <div class="panel kpi"><div class="kpi-label">ROUTING HEALTH</div><div class="kpi-value ${health > 80 ? 'c-teal' : health > 55 ? 'c-amber' : 'c-red'}">${health}<span class="unit">%</span></div><div class="kpi-sub">${S.bgp.settings.rpki ? 'RPKI ROV active' : 'RPKI disabled'} · ${S.bgp.settings.bogonFilter ? 'bogons filtered' : 'bogon filter off'}</div></div>
  </div>`;
}

function alertStrip() {
  const leaks = S.bgp.sessions.filter(s => s.leaking);
  const hijacks = S.worldState.hijacks.filter(h => !h.resolved);
  if (!leaks.length && !hijacks.length) return '';
  return `<div class="notice red mb"><div><b>${leaks.length ? 'Route leak in progress' : 'Prefix hijack active'}.</b> ${leaks.length ? `${leaks.length} session(s) are importing an unexpected prefix volume.` : `${hijacks.length} announced prefix(es) are being originated by an unauthorised ASN.`} <button class="btn btn-xs btn-danger" data-action="bgp-respond">Open incident response</button></div></div>`;
}

function sessionsView() {
  const list = S.bgp.sessions.filter(s => !onlyEstablished || s.state === 'Established');
  const rows = list.map(s => {
    const up = s.state === 'Established' ? (s.upSince ? `${Math.max(0, Math.round((S.clock.t - s.upSince) / 3600e3))}h` : '—') : '—';
    return `<tr>
      <td><div class="primary mono">AS${s.peerAsn}</div><div class="tiny dim">${esc(s.peerName)}</div></td>
      <td><span class="badge ${s.kind === 'transit' ? 'amber' : s.kind === 'customer' ? 'green' : 'violet'}">${esc(s.kind)}</span></td>
      <td><div class="mono tiny">${esc(s.remoteIp)}</div><div class="tiny dim">local ${esc(s.localIp)}</div></td>
      <td>${statusTag(s.state)}</td>
      <td class="num">${s.state === 'Established' ? fmtNum(s.prefixesAcc) : '—'}</td>
      <td class="num">${up}</td>
      <td class="num">${s.flaps || 0}</td>
      <td><div class="tiny dim mono">${esc(s.ixpId ? 'IXP fabric' : s.kind === 'transit' ? 'transit' : 'direct')}</div></td>
      <td class="act">
        ${s.shutdown ? `<button class="btn btn-xs" data-action="bgp-reset" data-id="${s.id}">Activate</button>` : `<button class="btn btn-xs btn-danger" data-action="bgp-shutdown" data-id="${s.id}">Shut</button>`}
        <button class="btn btn-xs" data-action="bgp-delete" data-id="${s.id}">Delete</button>
      </td>
    </tr>`;
  }).join('');
  return kpis() + alertStrip() + panel('BGP neighbors', `
    <div class="toolbar mb"><label class="check" style="padding:0"><input type="checkbox" data-change="routing-only-est" ${onlyEstablished ? 'checked' : ''}><span>Established only</span></label><span class="toolbar-spacer"></span><button class="btn btn-sm" data-action="bgp-session">Add neighbor</button></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Peer</th><th>Type</th><th>Addresses</th><th>State</th><th>Prefixes</th><th>Uptime</th><th>Flaps</th><th>Path</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No BGP sessions', 'You need an ASN, a provider-independent prefix and an online router before configuring a neighbor.', `<button class="btn btn-sm btn-primary" data-action="bgp-session" ${S.asn ? '' : 'disabled'}>Configure session</button>`)}
  `, { sub: `${list.length} SESSION${list.length === 1 ? '' : 'S'}`, foot: `<span>Hold time 90s · keepalive 30s · eBGP multihop disabled</span>` });
}

function announcementsView() {
  const ann = S.bgp.announced;
  const rows = ann.map(a => `<tr>
    <td class="primary mono">${esc(a.prefix)}</td>
    <td>${statusTag(a.status)}</td>
    <td class="num">${a.status === 'announced' ? (a.visibility || 0).toFixed(1) + '%' : '—'}</td>
    <td>${a.roa ? '<span class="badge green">ROA</span>' : '<span class="badge amber">NO ROA</span>'}</td>
    <td>${a.hijack ? '<span class="badge red">HIJACKED</span>' : '<span class="badge">CLEAN</span>'}</td>
    <td class="tiny dim">${fmtDate(a.since)}</td>
    <td class="act">${a.status === 'announced'
      ? `<button class="btn btn-xs btn-danger" data-action="bgp-withdraw" data-id="${a.id}">Withdraw</button>`
      : `<button class="btn btn-xs" data-action="bgp-reannounce" data-id="${a.id}">Announce</button>`}</td>
  </tr>`).join('');
  const candidates = S.allocations.filter(a => a.source === 'rir' && !ann.some(x => x.prefix === a.prefix && x.status === 'announced'));
  const noAsn = !S.asn ? `<div class="notice mb"><span>!</span><div>Announcing prefixes requires an ASN. <button class="btn btn-xs" data-action="goto-view" data-view="addressing">Apply for an ASN</button></div></div>` : '';
  return kpis() + alertStrip() + noAsn + panel('Prefix announcements', `
    <div class="toolbar mb"><span class="mono tiny dim">ORIGIN AS${S.asn ? S.asn.number : '—'}</span><span class="toolbar-spacer"></span>
      <button class="btn btn-sm" data-action="bgp-announce">Announce prefix</button>
      <button class="btn btn-sm btn-primary" data-action="bgp-announce-all" ${candidates.length ? '' : 'disabled'}>Announce all eligible</button>
    </div>
    ${ann.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Prefix</th><th>Status</th><th>Visibility</th><th>RPKI</th><th>Integrity</th><th>Since</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('Nothing announced', 'Announce your provider-independent allocation so the rest of the Internet can reach it.', `<button class="btn btn-sm btn-primary" data-action="bgp-announce">Announce a prefix</button>`)}
  `, { sub: `${ann.filter(a => a.status === 'announced').length} ACTIVE ANNOUNCEMENTS`, foot: `<span>Visibility is estimated from observed upstreams, IXP route servers and reputation</span>` });
}

function policyView() {
  const b = S.bgp.settings;
  const toggle = (key, label, desc) => `<label class="check"><input type="checkbox" data-change="routing-policy" data-key="${key}" ${b[key] ? 'checked' : ''}><span>${label}<small>${desc}</small></span></label>`;
  const roas = S.allocations.filter(a => a.roa);
  return `<div class="grid g-wide">
    ${panel('Inbound and outbound policy', `
      ${toggle('rpki', 'RPKI origin validation (ROV)', 'Reject routes whose origin AS is invalid against a Route Origin Authorization.')}
      ${toggle('bogonFilter', 'Bogon and martian filtering', 'Drop private, reserved, loopback and unallocated prefixes at the edge.')}
      ${toggle('leakProtection', 'Route-leak protection', 'Enforce customer/peer/provider relationships in import and export policy.')}
      ${toggle('graceful', 'Graceful shutdown', 'Deprefer paths with the GRACEFUL_SHUTDOWN community before maintenance.')}
      ${toggle('routeRefresh', 'Route refresh capability', 'Allow soft reconfiguration without tearing down sessions.')}
      <div class="divider"></div>
      <div class="notice cyan"><span>i</span><div><b>RPKI is not a silver bullet.</b> It validates origin only. A more-specific hijack still requires route filtering, RPKI ASPA-style policy and fast NOC response. ${b.rpki ? 'Your validators are currently signing and validating.' : 'Without ROV, invalid announcements are accepted as long as the path is best.'}</div></div>
    `, { sub: 'ROUTING SECURITY' })}
    ${panel('Route Origin Authorizations', roas.length ? roas.map(a => `<div class="list-item"><span class="avatar-acronym">ROA</span><div class="li-main"><b class="mono">${esc(a.prefix)}</b><span>origin AS${a.roa.asn} · maxLength /${a.roa.maxLength}</span></div><span class="badge green">VALID</span></div>`).join('') : `<div class="empty"><b>No ROAs published</b>Create a ROA for each allocation so validators can verify your origin.<div><button class="btn btn-sm btn-primary mt" data-action="goto-view" data-view="addressing">Manage allocations</button></div></div>`, { sub: `${roas.length} AUTHORIZATIONS`, foot: `<span>Validator: routinator 0.13 · 531,204 VRPs</span>` })}
  </div>
  <div class="grid g-wide mt">
    ${panel('Import / export matrix', `<div class="tbl-wrap"><table class="tbl compact">
      <thead><tr><th>Neighbor type</th><th>Receive</th><th>Send</th><th>Local preference</th><th>Communities</th></tr></thead>
      <tbody>
        <tr><td class="primary">Transit provider</td><td>Default + full table</td><td>Your prefixes + customers</td><td class="num">80</td><td class="tiny dim">provider-tagged</td></tr>
        <tr><td class="primary">Peer (IXP)</td><td>Peer + downstream</td><td>Your prefixes + customers</td><td class="num">100</td><td class="tiny dim">no transit</td></tr>
        <tr><td class="primary">Customer</td><td>Customer routes</td><td>Default + full table</td><td class="num">200</td><td class="tiny dim">customer-tagged</td></tr>
      </tbody></table></div>`, { sub: 'POLICY TEMPLATE' })}
    ${panel('Session hygiene', `
      <div class="stat-line"><span class="k">Max-prefix limit</span><span class="v">${fmtNum(500000)}</span></div>
      <div class="stat-line"><span class="k">Bogon filter</span><span class="v">${b.bogonFilter ? '<span class="c-teal">enabled</span>' : '<span class="c-red">disabled</span>'}</span></div>
      <div class="stat-line"><span class="k">Leak protection</span><span class="v">${b.leakProtection ? '<span class="c-teal">enabled</span>' : '<span class="c-red">disabled</span>'}</span></div>
      <div class="stat-line"><span class="k">RPKI ROV</span><span class="v">${b.rpki ? '<span class="c-teal">enabled</span>' : '<span class="c-amber">disabled</span>'}</span></div>
      <div class="stat-line"><span class="k">IRR objects</span><span class="v">${b.irr ? '<span class="c-teal">published</span>' : '<span class="c-amber">missing</span>'}</span></div>
      <div class="divider"></div>
      <div class="btn-row"><button class="btn btn-sm" data-action="bgp-enable-rpki" ${b.rpki ? 'disabled' : ''}>Enable RPKI</button><button class="btn btn-sm" data-action="bgp-publish-roas">Publish all ROAs</button></div>
    `, { sub: 'CONTROL PLANE' })}
  </div>`;
}

function lookingGlassView() {
  const table = decisionTable();
  if (!table.length) {
    return kpis() + panel('BGP decision process', `<div class="empty"><b>No routes in the local RIB</b>Establish at least one eBGP session to populate the table.<div><button class="btn btn-sm btn-primary mt" data-action="bgp-session">Configure session</button></div></div>`, { sub: 'LOOKING GLASS' });
  }
  const blocks = table.map(d => `<div class="panel mb">
    <div class="p-head"><h4 class="mono">${esc(d.prefix)}</h4><span class="sub">${esc(d.name)} · origin AS${d.asn}</span></div>
    <div class="p-body tight"><div class="tbl-wrap"><table class="tbl compact">
      <thead><tr><th></th><th>Next hop</th><th>Peer</th><th>AS path</th><th>Local pref</th><th>MED</th><th>Origin</th></tr></thead>
      <tbody>${d.routes.map(r => `<tr class="${r === d.best ? 'selected' : ''}">
        <td>${r === d.best ? '<span class="badge green">BEST</span>' : ''}</td>
        <td class="mono tiny">${esc(r.nextHop)}</td>
        <td class="tiny">AS${r.peerAsn} · ${esc(r.source)}</td>
        <td class="mono tiny">${r.asPath.join(' ')}</td>
        <td class="num">${r.localPref}</td><td class="num">${r.med}</td><td class="num">${r.origin}</td>
      </tr>`).join('')}</tbody></table></div>
      <div class="tiny dim" style="padding:8px 12px">Best-path reason: ${esc(d.reason)}</div>
    </div>
  </div>`).join('');
  return kpis() + `<div class="notice cyan mb"><span>i</span><div>The local best-path decision uses weight, LOCAL_PREF, AS_PATH length, origin, MED and router-ID. This table is derived from your established sessions and the synthetic global graph.</div></div>` + blocks;
}

function render() {
  const el = document.querySelector('#routing-body');
  if (!el) return;
  const main = tab === 'sessions' ? sessionsView() : tab === 'announcements' ? announcementsView() : tab === 'policy' ? policyView() : lookingGlassView();
  el.innerHTML = main;
}

function refreshShell() {
  const page = document.querySelector('#view .page');
  if (!page) return;
  const old = page.querySelector('.tabs');
  if (!old) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = shell();
  old.replaceWith(tmp.querySelector('.tabs'));
  const head = page.querySelector('.page-actions');
  if (head) head.innerHTML = `<button class="btn btn-sm" data-action="bgp-session">Configure session</button><button class="btn btn-sm" data-action="bgp-announce">Announce prefix</button><button class="btn btn-sm btn-primary" data-action="bgp-rpki-quick">${S.bgp.settings.rpki ? 'RPKI enabled' : 'Enable RPKI ROV'}</button>`;
}

export default {
  title: 'Routing & BGP',
  eyebrow: 'INTER-DOMAIN ROUTING',
  mount(el) {
    el.innerHTML = shell();
    render();
  },
  paint() { render(); },
  destroy() {},
};

reg('routing-tab', ds => { tab = ds.tab; return true; });

changeAction('routing-only-est', value => { onlyEstablished = !!value; render(); return false; });

changeAction('routing-policy', (value, ds) => {
  const key = ds.key;
  if (key === 'rpki') {
    if (value && !S.bgp.settings.rpki) enableRpki();
    else if (!value) S.bgp.settings.rpki = false;
  } else {
    S.bgp.settings[key] = value;
  }
  render();
  return false;
});

reg('bgp-session', () => {
  if (!S.asn) {
    toast('ASN required', 'Obtain an autonomous system number before configuring BGP.', 'warn');
    navTo('addressing');
    return false;
  }
  if (!S.devices.some(d => d.cat === 'router' && d.status === 'online')) {
    toast('No router online', 'Install or restore an operational router first.', 'error');
    navTo('infra');
    return false;
  }
  const transitLinks = S.links.filter(l => l.kind === 'transit' && l.status !== 'down');
  const ixpMemberships = S.ixp.filter(x => x.status === 'active');
  const peerPool = new Map();
  for (const m of ixpMemberships) {
    for (const asn of (W.ixMembers[m.ixpId] || []).slice(0, 90)) {
      const n = W.byAsn.get(asn);
      if (!n || asn === S.asn?.number) continue;
      if (!peerPool.has(asn)) peerPool.set(asn, { ...n, ixpId: m.ixpId, siteId: m.siteId, transport: 'ixp' });
    }
  }
  for (const l of transitLinks) {
    if (!l.peerAsn || peerPool.has(l.peerAsn)) continue;
    const n = W.byAsn.get(l.peerAsn);
    if (n) peerPool.set(l.peerAsn, { ...n, linkId: l.id, siteId: l.a, transport: 'transit' });
  }
  const options = [...peerPool.values()].sort((a, b) => (a.tier - b.tier) || a.name.localeCompare(b.name)).slice(0, 120)
    .map(p => `<option value="${p.asn}|${p.transport}|${p.ixpId || ''}|${p.linkId || ''}|${p.siteId || ''}">AS${p.asn} · ${esc(p.name)} · ${p.transport === 'ixp' ? 'IXP peer' : 'transit'} · T${p.tier}</option>`).join('');
  const siteOpts = S.sites.map(s => `<option value="${s.id}">${esc(s.name)} · ${esc(CITY[s.city]?.name || '')}</option>`).join('');
  if (!options) {
    toast('No neighbors available', 'Buy transit or join an IXP first, then return to configure a session.', 'warn');
    return false;
  }
  modalAction({
    title: 'Configure BGP neighbor', subtitle: `Local AS${S.asn.number} · ${S.asn.name}`,
    body: `<div class="field"><label>Neighbor</label><select name="peer">${options}</select><span class="hint">Peering candidates at your IXPs and your transit providers are listed.</span></div>
      <div class="form-row">
        <div class="field"><label>Your site / router</label><select name="siteId">${siteOpts}</select></div>
        <div class="field"><label>Relationship</label><select name="kind"><option value="peer">Settlement-free peer</option><option value="transit">Transit session</option></select></div>
      </div>
      <div class="notice cyan"><span>i</span><div>Peer sessions require an IXP port or private interconnect. Transit sessions require an active circuit from the selected provider. The session will enter Active → OpenSent → OpenConfirm → Established over a few simulation ticks.</div></div>`,
    submit: 'Configure neighbor', success: 'BGP session configured',
    run: v => {
      const [asn, transport, ixpId, linkId, siteId] = String(v.peer).split('|');
      const kind = v.kind || (transport === 'ixp' ? 'peer' : 'transit');
      return addBgpSession({
        peerAsn: +asn, kind, ixpId: ixpId || null, linkId: linkId || null,
        siteId: v.siteId || siteId || S.sites[0].id,
      });
    },
  });
  return false;
});

reg('bgp-announce', () => {
  if (!S.asn) { toast('ASN required', 'Obtain an ASN first.', 'warn'); navTo('addressing'); return false; }
  const available = S.allocations.filter(a => a.source === 'rir' && !S.bgp.announced.some(x => x.prefix === a.prefix && x.status === 'announced'));
  if (!available.length) {
    toast('Nothing to announce', 'Every provider-independent allocation is already announced, or you have none yet.', 'warn');
    return false;
  }
  modalAction({
    title: 'Announce a prefix', subtitle: `Origin AS${S.asn.number}`,
    body: `<div class="field"><label>Provider-independent allocation</label><select name="allocId">${available.map(a => `<option value="${a.id}">${esc(a.prefix)} · ${a.version === 6 ? 'IPv6' : 'IPv4'} · ${a.roa ? 'ROA present' : 'no ROA'}</option>`).join('')}</select><span class="hint">Only RIR-allocated space can be announced by your AS.</span></div>
      <div class="notice"><span>!</span><div>Announcing without a ROA weakens origin validation. Publish a ROA first for production networks.</div></div>`,
    submit: 'Announce prefix', success: 'Prefix announced',
    run: v => {
      const r = announcePrefix(v.allocId);
      return r.ok ? { ok: true, msg: 'Prefix is now in the global routing table' } : r;
    },
  });
  return false;
});

reg('bgp-announce-all', () => {
  const before = S.bgp.announced.filter(a => a.status === 'announced').length;
  announceAll();
  const after = S.bgp.announced.filter(a => a.status === 'announced').length;
  toast('Announcements updated', `${after - before} new prefix(es) announced`, 'success');
  return true;
});

reg('bgp-withdraw', ds => {
  withdrawPrefix(ds.id);
  toast('Prefix withdrawn', 'The announcement was removed from all sessions.', 'warn');
  return true;
});

reg('bgp-reannounce', ds => {
  const a = S.bgp.announced.find(x => x.id === ds.id);
  if (!a) return { ok: false, err: 'Announcement not found' };
  const r = announcePrefix(a.allocId);
  if (r.ok) toast('Prefix announced', a.prefix, 'success');
  return r;
});

reg('bgp-shutdown', ds => {
  const s = S.bgp.sessions.find(x => x.id === ds.id);
  if (!s) return { ok: false, err: 'Session not found' };
  confirmAction({ title: 'Shut down session?', body: `Administratively shut down the session with ${esc(s.peerName)} (AS${s.peerAsn}). Prefixes learned from this peer will be removed and reachability may fall.`, confirm: 'Shut down', danger: true, success: 'Session shut down', run: () => shutdownSession(ds.id) });
  return false;
});

reg('bgp-reset', ds => {
  const r = resetSession(ds.id);
  if (r.ok) toast('Session activated', 'Negotiation restarted.', 'success');
  return r;
});

reg('bgp-delete', ds => {
  const s = S.bgp.sessions.find(x => x.id === ds.id);
  if (!s) return { ok: false, err: 'Session not found' };
  confirmAction({ title: 'Delete neighbor?', body: `Delete the configuration for ${esc(s.peerName)} (AS${s.peerAsn}). This is a configuration change and takes effect immediately.`, confirm: 'Delete neighbor', danger: true, success: 'Neighbor deleted', run: () => deleteSession(ds.id) });
  return false;
});

reg('bgp-respond', () => { navTo('incidents'); return false; });

reg('bgp-enable-rpki', () => {
  const r = enableRpki();
  if (r.ok) toast('RPKI ROV enabled', 'Origin validation is active on all eBGP sessions.', 'success');
  return r;
});

reg('bgp-rpki-quick', () => {
  if (S.bgp.settings.rpki) { toast('RPKI already enabled', 'Origin validation is active.', 'info'); return false; }
  const r = enableRpki();
  if (r.ok) toast('RPKI ROV enabled', 'Validators will reject invalid origins.', 'success');
  return r;
});

reg('bgp-publish-roas', () => {
  const need = S.allocations.filter(a => !a.roa && a.source === 'rir');
  if (!need.length) { toast('ROAs already published', 'Every allocation has an authorization.', 'info'); return false; }
  for (const a of need) createRoa(a.id);
  toast('ROAs published', `${need.length} route origin authorizations created`, 'success');
  return true;
});

reg('goto-view', ds => { navTo(ds.view); return false; });
