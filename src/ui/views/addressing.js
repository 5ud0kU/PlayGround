/* Addressing & registries: ASN, RIR allocations, RPKI and reverse DNS. */
import { S, site } from '../../sim/state.js';
import {
  requestAsn, requestAllocation, createRoa, enableRpki, requestReverseZone, ALLOC_SIZES,
} from '../../actions.js';
import { announcePrefix, prefixState } from '../../sim/bgp.js';
import { RIRS, RIR } from '../../data/catalog.js';
import { CITY } from '../../data/world.js';
import {
  pageHead, panel, reg, modalAction, fmtMoney, fmtNum, fmtPct, fmtDate, esc, statusTag,
  meterBar, emptyState, navTo, toast,
} from './common.js';

let tab = 'allocations';

const TABS = [['allocations', 'Allocations'], ['asn', 'Autonomous system'], ['rpki', 'RPKI'], ['reverse', 'Reverse DNS']];

function shell() {
  return `<div class="page">
    ${pageHead('Addressing & Registries', 'Numbers are assigned by registries, not by convenience. Justify your need, register your routes and keep the reverse tree delegated.', `
      <button class="btn btn-sm" data-action="goto-view" data-view="routing">Routing</button>
      <button class="btn btn-sm btn-primary" data-action="alloc-request">Request allocation</button>`)}
    <div class="tabs">${TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-action="addr-tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>
    <div id="addr-body"></div>
  </div>`;
}

function kpis() {
  const v4 = S.allocations.filter(a => a.version === 4);
  const v6 = S.allocations.filter(a => a.version === 6);
  const portable = S.allocations.filter(a => a.source === 'rir');
  const ann = S.bgp.announced.filter(a => a.status === 'announced');
  const fees = S.allocations.reduce((a, x) => a + (x.annualFee || 0), 0);
  return `<div class="grid g-4 mb">
    <div class="panel kpi"><div class="kpi-label">ASN</div><div class="kpi-value">${S.asn ? 'AS' + S.asn.number : '—'}</div><div class="kpi-sub">${S.asn ? `${RIR[S.asn.rir]?.name || S.asn.rir} · four-byte` : 'Not assigned'}</div></div>
    <div class="panel kpi"><div class="kpi-label">IPv4 SPACE</div><div class="kpi-value">${v4.length}</div><div class="kpi-sub">${v4.filter(a => a.source === 'rir').length} provider-independent</div></div>
    <div class="panel kpi"><div class="kpi-label">IPv6 SPACE</div><div class="kpi-value">${v6.length}</div><div class="kpi-sub">${v6.length ? 'Dual-stack ready' : 'No IPv6 allocation'}</div></div>
    <div class="panel kpi"><div class="kpi-label">REGISTRY FEES</div><div class="kpi-value">${fmtMoney(fees)}</div><div class="kpi-sub">${fmtNum(portable.length)} portable blocks · ${ann.length} announced</div></div>
  </div>`;
}

function allocationsView() {
  const rows = S.allocations.map(a => {
    const s = a.siteId ? site(a.siteId) : null;
    const ann = S.bgp.announced.find(x => x.prefix === a.prefix && x.status === 'announced');
    return `<tr>
      <td><div class="primary mono">${esc(a.prefix)}</div><div class="tiny dim">${a.version === 6 ? 'IPv6' : 'IPv4'} · /${a.bits}</div></td>
      <td><span class="badge ${a.source === 'rir' ? 'cyan' : 'amber'}">${a.source === 'rir' ? 'PI' : 'PA'}</span></td>
      <td>${a.source === 'rir' ? esc(RIR[a.rir]?.name || a.rir) : 'Upstream ISP'}</td>
      <td>${s ? esc(s.name) : '<span class="dim">unassigned</span>'}</td>
      <td>${ann ? statusTag('announced') : statusTag('withdrawn')}</td>
      <td>${a.roa ? `<span class="badge green">ROA /${a.roa.maxLength}</span>` : `<span class="badge amber">no ROA</span>`}</td>
      <td class="num">${a.annualFee ? fmtMoney(a.annualFee) : '—'}</td>
      <td class="act">
        ${a.source === 'rir' && !a.roa ? `<button class="btn btn-xs" data-action="alloc-roa" data-id="${a.id}">ROA</button>` : ''}
        ${a.source === 'rir' && !ann ? `<button class="btn btn-xs" data-action="alloc-announce" data-id="${a.id}">Announce</button>` : ''}
        ${a.version === 4 ? `<button class="btn btn-xs" data-action="alloc-reverse" data-id="${a.id}">Reverse</button>` : ''}
      </td>
    </tr>`;
  }).join('');
  const rirCards = RIRS.map(r => {
    const selected = S.governance.rirMember === r.id;
    return `<div class="org-card">
      <div class="oc-head"><span class="avatar-acronym">${esc(r.name.slice(0, 3).toUpperCase())}</span><div><b>${esc(r.name)}</b><div class="tiny dim">${esc(r.region)} · ${esc(r.city.toUpperCase())}</div></div>${selected ? '<span class="badge green" style="margin-left:auto">HOME RIR</span>' : ''}</div>
      <p>${esc(r.full)}. Allocation window ${esc(r.wait)}, transfers ${r.transfer ? 'permitted' : 'restricted'}.</p>
      <div class="oc-foot"><span class="tiny dim mono">${fmtMoney(r.fee)}/yr</span><span class="tiny dim">${esc(r.region)}</span></div>
    </div>`;
  }).join('');
  return kpis() + panel('Registered address space', S.allocations.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Prefix</th><th>Status</th><th>Registry</th><th>Site</th><th>BGP</th><th>RPKI</th><th>Annual fee</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No address space', 'Obtain an ASN, then request a provider-independent allocation from your RIR.', `<button class="btn btn-sm btn-primary" data-action="alloc-request">Request allocation</button>`), {
    sub: 'LOCAL INTERNET REGISTRY', foot: `<span>Provider-aggregatable space cannot be announced independently of your upstream</span><button class="btn btn-xs" data-action="alloc-request">Request more</button>`,
  }) + `<div class="section-label mt">Regional Internet Registries</div><div class="grid g-5">${rirCards}</div>`;
}

function asnView() {
  if (!S.asn) {
    const body = `<div class="grid g-wide">
      ${panel('Autonomous system number', `
        <div class="notice cyan mb"><span>i</span><div><b>An ASN represents a single routing policy.</b> You need one to originate prefixes, peer at IXPs and run eBGP. Multihoming with two upstreams is the usual justification.</div></div>
        <div class="stat-line"><span class="k">Assignment fee</span><span class="v">$550 one-off</span></div>
        <div class="stat-line"><span class="k">Registry annual fee</span><span class="v">$750–$1,550 / yr</span></div>
        <div class="stat-line"><span class="k">Format</span><span class="v">4-byte (32-bit) private or public</span></div>
        <div class="stat-line"><span class="k">Processing</span><span class="v">Same day in this simulation</span></div>
        <div class="divider"></div>
        <button class="btn btn-primary" data-action="asn-request" ${S.cash >= 550 ? '' : 'disabled'}>Apply to a registry</button>
      `, { sub: 'NOT YET ASSIGNED' })}
      ${panel('Why registries exist', `<p class="small" style="color:var(--muted);line-height:1.65">Addresses and ASNs are shared global resources. RIRs apply local policy within a bottom-up, member-driven process. IANA holds the global pools; ICANN coordinates the functions; the IETF defines the protocols that make the registry data usable.</p><div class="divider"></div><div class="stat-line"><span class="k">IANA</span><span class="v">Global pools</span></div><div class="stat-line"><span class="k">RIR</span><span class="v">Regional allocation</span></div><div class="stat-line"><span class="k">NIR / LIR</span><span class="v">Local assignment</span></div><div class="stat-line"><span class="k">RPKI</span><span class="v">Route authorization</span></div>`, { sub: 'GOVERNANCE CHAIN' })}
    </div>`;
    return kpis() + body;
  }
  const asn = S.asn;
  const sessionCount = S.bgp.sessions.filter(x => x.state === 'Established').length;
  return kpis() + `<div class="grid g-wide">
    ${panel('Autonomous system record', `
      <div class="row mb"><span class="avatar-acronym" style="width:42px;height:42px;font-size:12px">AS</span><div><div class="big-num">AS${asn.number}</div><div class="tiny dim">${esc(asn.name)}</div></div><span class="badge green" style="margin-left:auto">${esc(asn.registryStatus || 'assigned')}</span></div>
      <div class="stat-line"><span class="k">Registry</span><span class="v">${esc(RIR[asn.rir]?.name || asn.rir)}</span></div>
      <div class="stat-line"><span class="k">Assigned</span><span class="v">${fmtDate(asn.allocatedAt)}</span></div>
      <div class="stat-line"><span class="k">Width</span><span class="v">${asn.fourByte ? '32-bit (4-byte)' : '16-bit'}</span></div>
      <div class="stat-line"><span class="k">Established sessions</span><span class="v">${sessionCount}</span></div>
      <div class="stat-line"><span class="k">Announced prefixes</span><span class="v">${S.bgp.announced.filter(a => a.status === 'announced').length}</span></div>
      <div class="stat-line"><span class="k">RPKI ROV</span><span class="v">${S.bgp.settings.rpki ? '<span class="c-teal">enabled</span>' : '<span class="c-amber">disabled</span>'}</span></div>
      <div class="divider"></div>
      <div class="btn-row"><button class="btn btn-sm" data-action="goto-view" data-view="routing">Configure BGP</button><button class="btn btn-sm" data-action="goto-view" data-view="governance">Registry policy</button></div>
    `, { sub: 'REGISTRY OBJECT' })}
    ${panel('Routing policy footprint', `
      <div class="section-label">IRR / WHOIS</div>
      <div class="stat-line"><span class="k">aut-num</span><span class="v mono">AS${asn.number}</span></div>
      <div class="stat-line"><span class="k">as-name</span><span class="v">${esc(asn.name)}</span></div>
      <div class="stat-line"><span class="k">route objects</span><span class="v">${S.allocations.filter(a => a.source === 'rir').length}</span></div>
      <div class="stat-line"><span class="k">ROAs</span><span class="v">${S.allocations.filter(a => a.roa).length}</span></div>
      <div class="stat-line"><span class="k">Reverse zones</span><span class="v">${S.domains.filter(d => d.reverse).length}</span></div>
      <div class="divider"></div>
      <div class="notice"><span>!</span><div>Registry objects are authoritative for route filters. An announced prefix with no route object is routinely filtered by tier-1 providers.</div></div>
    `, { sub: 'PUBLIC RECORD' })}
  </div>`;
}

function rpkiView() {
  const roas = S.allocations.filter(a => a.roa);
  const missing = S.allocations.filter(a => a.source === 'rir' && !a.roa);
  const invalid = S.worldState.hijacks.filter(h => !h.resolved);
  const rows = S.allocations.filter(a => a.source === 'rir').map(a => {
    const state = prefixState(a.prefix);
    return `<tr>
      <td class="primary mono">${esc(a.prefix)}</td>
      <td>${a.roa ? `<span class="mono tiny">AS${a.roa.asn} · max /${a.roa.maxLength}</span>` : '<span class="dim">none</span>'}</td>
      <td>${a.roa ? statusTag('valid') : statusTag('not-found')}</td>
      <td>${invalid.some(h => h.prefix === a.prefix) ? statusTag('invalid') : statusTag(state === 'valid' ? 'valid' : 'not-found')}</td>
      <td class="act">${a.roa ? '' : `<button class="btn btn-xs" data-action="alloc-roa" data-id="${a.id}">Publish ROA</button>`}</td>
    </tr>`;
  }).join('');
  return kpis() + `<div class="grid g-wide">
    ${panel('Route Origin Authorizations', rows ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Prefix</th><th>ROA</th><th>Repository</th><th>Validation</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('No provider-independent space', 'Request an allocation first.', `<button class="btn btn-sm btn-primary" data-action="alloc-request">Request allocation</button>`), {
      sub: `${roas.length} ROA${roas.length === 1 ? '' : 'S'}`, foot: `<span>${missing.length} allocation(s) without authorization</span><button class="btn btn-xs" data-action="rpki-all">Publish all</button>`,
    })}
    ${panel('Validator status', `
      <div class="stat-line"><span class="k">RPKI ROV</span><span class="v">${S.bgp.settings.rpki ? '<span class="c-teal">enabled</span>' : '<span class="c-red">disabled</span>'}</span></div>
      <div class="stat-line"><span class="k">Validator</span><span class="v mono">routinator 0.13</span></div>
      <div class="stat-line"><span class="k">VRP count</span><span class="v">${fmtNum(531204)}</span></div>
      <div class="stat-line"><span class="k">Cache age</span><span class="v">42 s</span></div>
      <div class="stat-line"><span class="k">Invalid origins</span><span class="v ${invalid.length ? 'c-red' : ''}">${invalid.length}</span></div>
      <div class="divider"></div>
      <div class="btn-row"><button class="btn btn-sm ${S.bgp.settings.rpki ? '' : 'btn-primary'}" data-action="rpki-enable" ${S.bgp.settings.rpki ? 'disabled' : ''}>Enable origin validation</button><button class="btn btn-sm" data-action="rpki-all">Publish ROAs</button></div>
      <div class="notice mt"><span>!</span><div>ROV protects against accidental origin mistakes. It does not stop a more-specific hijack from an authorized ASN with a forged path. Pair it with prefix filters and IRR objects.</div></div>
    `, { sub: 'VALIDATION' })}
  </div>`;
}

function reverseView() {
  const v4 = S.allocations.filter(a => a.version === 4);
  const zones = S.domains.filter(d => d.reverse);
  return kpis() + `<div class="grid g-wide">
    ${panel('Reverse DNS delegations', zones.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Zone</th><th>Records</th><th>Status</th><th></th></tr></thead>
      <tbody>${zones.map(d => `<tr><td class="primary mono">${esc(d.name)}</td><td class="num">${d.zone.records.length}</td><td>${statusTag(d.status)}</td><td class="act"><button class="btn btn-xs" data-action="goto-view" data-view="dns">Manage</button></td></tr>`).join('')}</tbody></table></div>` : emptyState('No reverse zones', 'Request delegation for your IPv4 allocation so PTR records resolve.', ''), { sub: 'IN-ADDR.ARPA' })}
    ${panel('Request delegation', v4.length ? `<div class="section-label">ELIGIBLE ALLOCATIONS</div>${v4.map(a => `<div class="list-item"><span class="avatar-acronym">PTR</span><div class="li-main"><b class="mono">${esc(a.prefix)}</b><span>${esc(a.siteId ? site(a.siteId)?.name : 'unassigned')}</span></div><button class="btn btn-xs" data-action="alloc-reverse" data-id="${a.id}">Request</button></div>`).join('')}` : `<div class="empty"><b>No IPv4 allocation</b>Reverse delegation is requested for IPv4 blocks from your RIR.<div><button class="btn btn-sm btn-primary mt" data-action="alloc-request">Request allocation</button></div></div>`, {
      sub: 'RIR DELEGATION', foot: `<span>IPv6 reverse zones are delegated on nibble boundaries</span>`,
    })}
  </div>`;
}

function render() {
  const el = document.querySelector('#addr-body');
  if (!el) return;
  el.innerHTML = tab === 'allocations' ? allocationsView() : tab === 'asn' ? asnView() : tab === 'rpki' ? rpkiView() : reverseView();
}

export default {
  title: 'Addressing & Registries',
  eyebrow: 'NUMBER RESOURCES',
  mount(el) { el.innerHTML = shell(); render(); },
  paint() { render(); },
  destroy() {},
};

reg('addr-tab', ds => { tab = ds.tab; return true; });
reg('goto-view', ds => { navTo(ds.view); return false; });

reg('asn-request', () => {
  const options = RIRS.map(r => `<option value="${r.id}" ${r.region === CITY[S.org.hq]?.region ? 'selected' : ''}>${esc(r.name)} · ${esc(r.full)} · ${fmtMoney(r.fee)}/yr</option>`).join('');
  modalAction({
    title: 'Request an Autonomous System Number', subtitle: 'Justify the need for an independent routing policy.',
    body: `<div class="field"><label>Regional Internet Registry</label><select name="rirId">${options}</select><span class="hint">Policy and fees vary by region. Your home market is ${esc(CITY[S.org.hq]?.name || 'Amsterdam')}.</span></div>
      <div class="field"><label>Multihoming justification</label><textarea name="justification" rows="3" placeholder="We will connect two upstream providers and operate a distinct routing policy for our hosting and transit customers."></textarea><span class="hint">Minimum 8 characters. Registries require a real technical or business justification.</span></div>
      <div class="notice cyan"><span>i</span><div>Fee: <b>$550</b> assignment charge. The annual registry fee is billed monthly and appears in opex. The ASN is 4-byte and globally unique in this simulation.</div></div>`,
    submit: 'Submit application', success: 'ASN assigned',
    run: v => requestAsn({ rirId: v.rirId, justification: v.justification }),
  });
  return false;
});

reg('alloc-request', () => {
  if (!S.asn) { toast('ASN required', 'You need an autonomous system before requesting provider-independent space.', 'warn'); return false; }
  const siteOpts = S.sites.map(s => `<option value="${s.id}">${esc(s.name)} · ${esc(CITY[s.city]?.name || '')}</option>`).join('');
  const v4 = ALLOC_SIZES.v4.map(x => `<option value="4|${x.bits}">${esc(x.label)} · ${fmtMoney(x.fee + x.setup)}</option>`).join('');
  const v6 = ALLOC_SIZES.v6.map(x => `<option value="6|${x.bits}">${esc(x.label)} · ${fmtMoney(x.fee + x.setup)}</option>`).join('');
  const rirOpts = RIRS.map(r => `<option value="${r.id}" ${S.asn?.rir === r.id ? 'selected' : ''}>${esc(r.name)} · ${esc(r.full)}</option>`).join('');
  modalAction({
    title: 'Request address space', subtitle: 'Provider-independent, registered to your ASN.',
    body: `<div class="form-row">
      <div class="field"><label>Registry</label><select name="rirId">${rirOpts}</select></div>
      <div class="field"><label>Landing site</label><select name="siteId">${siteOpts}</select></div>
    </div>
    <div class="field"><label>Allocation size</label><select name="size"><optgroup label="IPv4">${v4}</optgroup><optgroup label="IPv6">${v6}</optgroup></select></div>
    <div class="field"><label>Purpose</label><input name="purpose" value="Network infrastructure and customer services"></div>
    <div class="notice"><span>!</span><div>IPv4 is scarce. Larger blocks cost more and are scrutinised more closely. IPv6 /48 and shorter prefixes are currently allocated without a per-address fee in this scenario.</div></div>`,
    submit: 'Submit request', success: 'Allocation approved',
    run: v => {
      const [version, bits] = String(v.size).split('|').map(Number);
      return requestAllocation({ rirId: v.rirId, siteId: v.siteId, version, bits, purpose: v.purpose });
    },
  });
  return false;
});

reg('alloc-roa', ds => {
  const r = createRoa(ds.id);
  if (r.ok) toast('ROA published', 'Validators can now authenticate this origin.', 'success');
  return r;
});

reg('alloc-announce', ds => {
  const a = S.allocations.find(x => x.id === ds.id);
  if (!a) return { ok: false, err: 'Allocation not found' };
  const r = announcePrefix(ds.id);
  if (r.ok) toast('Prefix announced', a.prefix, 'success');
  return r;
});

reg('alloc-reverse', ds => {
  const r = requestReverseZone(ds.id);
  if (r.ok) toast('Reverse zone delegated', 'The RIR delegated the in-addr.arpa zone to you.', 'success');
  return r;
});

reg('rpki-enable', () => { const r = enableRpki(); if (r.ok) toast('RPKI ROV enabled', 'Invalid origins will be rejected.', 'success'); return r; });

reg('rpki-all', () => {
  const missing = S.allocations.filter(a => !a.roa && a.source === 'rir');
  if (!missing.length) { toast('Nothing to publish', 'Every provider-independent allocation already has a ROA.', 'info'); return false; }
  for (const a of missing) createRoa(a.id);
  toast('ROAs published', `${missing.length} authorization(s) created`, 'success');
  return true;
});
