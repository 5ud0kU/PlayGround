/* DNS & Names: registrations, authoritative zones, resolver and DNSSEC. */
import { S, site } from '../../sim/state.js';
import {
  registerDomain, attachDomain, addDnsRecord, removeDnsRecord, toggleDomainDnssec,
  toggleAutoRenew,
} from '../../actions.js';
import { resolve, zoneHealth, answersFor } from '../../sim/dns.js';
import { TLDS } from '../../data/catalog.js';
import {
  pageHead, panel, reg, modalAction, confirmAction, navTo, toast, esc, statusTag, meterBar,
  emptyState, fmtMoney, fmtNum, fmtPct, fmtDate, fmtTime, fmtDuration,
} from './common.js';
import { changeAction } from '../components.js';

let tab = 'domains';
let selectedDomain = null;

const TABS = [['domains', 'Domains'], ['zone', 'Zone editor'], ['resolver', 'Resolver'], ['dnssec', 'DNSSEC']];
const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA', 'PTR'];

function shell() {
  return `<div class="page">
    ${pageHead('DNS & Names', 'The domain name system is a delegated, hierarchical database. Operate authoritative zones, publish delegations, sign with DNSSEC and watch the resolver work.', `
      <button class="btn btn-sm" data-action="dns-query-focus">Test resolution</button>
      <button class="btn btn-sm" data-action="goto-view" data-view="addressing">Reverse DNS</button>
      <button class="btn btn-sm btn-primary" data-action="dns-register">Register domain</button>`)}
    <div class="tabs">${TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'on' : ''}" data-action="dns-tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>
    <div id="dns-body"></div>
  </div>`;
}

function domainOptions(selected) {
  return S.domains.map(d => `<option value="${d.id}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)}${d.reverse ? ' · reverse' : ''}</option>`).join('');
}

function signedCount() { return S.domains.filter(d => d.dnssec).length; }
function recordCount() { return S.domains.reduce((a, d) => a + d.zone.records.length, 0); }

function kpis() {
  const onlineDns = S.devices.filter(d => d.cat === 'dns' && d.status === 'online').length;
  const cache = S.resolver || { cacheHits: 0, cacheMisses: 0, queries: 0, validationFailures: 0 };
  const total = cache.cacheHits + cache.cacheMisses;
  const hitRate = total ? cache.cacheHits / total : 0;
  return `<div class="grid g-5 mb">
    <div class="panel kpi"><div class="kpi-label">DOMAINS</div><div class="kpi-value">${S.domains.length}</div><div class="kpi-sub">${S.domains.filter(d => d.status === 'active').length} active · ${S.domains.filter(d => d.reverse).length} reverse</div></div>
    <div class="panel kpi"><div class="kpi-label">ZONE RECORDS</div><div class="kpi-value">${fmtNum(recordCount())}</div><div class="kpi-sub">across ${S.domains.length} authoritative zones</div></div>
    <div class="panel kpi"><div class="kpi-label">AUTHORITATIVE SERVERS</div><div class="kpi-value">${onlineDns}<small> online</small></div><div class="kpi-sub">${S.devices.filter(d => d.cat === 'dns').length} deployed · ${onlineDns > 1 ? 'redundant' : 'single point of failure'}</div></div>
    <div class="panel kpi"><div class="kpi-label">SIGNED ZONES</div><div class="kpi-value">${signedCount()}<small> / ${S.domains.length}</small></div><div class="kpi-sub">${signedCount() ? 'chain of trust published' : 'no DNSSEC in production'}</div></div>
    <div class="panel kpi"><div class="kpi-label">RESOLVER CACHE</div><div class="kpi-value">${fmtPct(hitRate, 0)}</div><div class="kpi-sub">${fmtNum(cache.cacheHits)} hits · ${fmtNum(cache.queries)} queries · ${cache.validationFailures} bogus</div></div>
  </div>`;
}

function domainsView() {
  const rows = S.domains.map(d => {
    const h = zoneHealth(d);
    const ns = d.zone.records.filter(r => r.type === 'NS');
    const attached = S.services.filter(s => s.domain === d.name);
    return `<tr>
      <td><div class="primary mono">${esc(d.name)}</div><div class="tiny dim">${esc(d.registrar)} · ${d.reverse ? 'reverse delegation' : '.' + d.tld}</div></td>
      <td>${statusTag(d.status)} ${d.expired ? '<span class="badge red">EXPIRED</span>' : ''}</td>
      <td>${d.dnssec ? '<span class="badge green">SIGNED</span>' : '<span class="badge amber">UNSIGNED</span>'}</td>
      <td>${d.expires <= S.clock.t ? '<span class="c-red">expired</span>' : fmtDate(d.expires)}<div class="tiny dim">${d.autoRenew ? 'auto-renew on' : 'manual renewal'}</div></td>
      <td class="num">${d.zone.records.length}<div class="tiny dim">serial ${d.zone.serial}</div></td>
      <td class="num">${ns.length} NS</td>
      <td class="num ${h.score > 85 ? 'c-teal' : h.score > 60 ? 'c-amber' : 'c-red'}">${h.score}%</td>
      <td class="act">
        <button class="btn btn-xs" data-action="dns-open-zone" data-id="${d.id}">Edit zone</button>
        <button class="btn btn-xs" data-action="dns-dnssec" data-id="${d.id}">${d.dnssec ? 'Unsign' : 'Sign'}</button>
        ${attached.length ? `<span class="tiny dim">${attached.length} svc</span>` : `<button class="btn btn-xs" data-action="dns-attach" data-id="${d.id}">Bind</button>`}
      </td>
    </tr>`;
  }).join('');
  const healthNotes = S.domains.map(d => {
    const h = zoneHealth(d);
    return h.issues.length ? `<div class="list-item"><span class="avatar-acronym">${h.score}</span><div class="li-main"><b class="mono">${esc(d.name)}</b><span>${esc(h.issues[0])}</span></div><span class="badge ${h.score > 85 ? 'green' : 'amber'}">${h.score}%</span></div>` : '';
  }).filter(Boolean).join('');
  return kpis() + `<div class="grid g-wide">
    ${panel('Registered domains and delegations', S.domains.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Domain</th><th>Status</th><th>Security</th><th>Expires</th><th>Records</th><th>NS</th><th>Health</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : emptyState('No domains', 'Register a name to create an authoritative zone and begin serving DNS.', `<button class="btn btn-sm btn-primary" data-action="dns-register">Register your first domain</button>`), {
      sub: `${S.domains.length} ZONES`, foot: `<span>Registrar: Nexus Registrar · ICANN accredited</span><button class="btn btn-xs" data-action="goto-view" data-view="governance">Registry policy</button>`,
    })}
    ${panel('Zone health', healthNotes || `<div class="notice cyan"><span>i</span><div>All zones have redundant nameservers and valid delegation data.</div></div>`, { sub: 'CHECKS' })}
  </div>`;
}

function zoneView() {
  if (!S.domains.length) {
    return kpis() + panel('Zone editor', emptyState('No zones to edit', 'Register a domain first; a zone file is created automatically.', `<button class="btn btn-sm btn-primary" data-action="dns-register">Register domain</button>`), { sub: 'AUTHORITATIVE DATA' });
  }
  if (!selectedDomain || !S.domains.some(d => d.id === selectedDomain)) selectedDomain = S.domains[0].id;
  const d = S.domains.find(x => x.id === selectedDomain);
  const h = zoneHealth(d);
  const rows = d.zone.records.map(r => `<tr>
    <td class="primary mono">${esc(r.name)}</td>
    <td><span class="badge cyan">${esc(r.type)}</span></td>
    <td class="mono tiny" style="word-break:break-all">${esc(r.value)}</td>
    <td class="num">${r.ttl}</td>
    <td class="act"><button class="btn btn-xs btn-danger" data-action="dns-record-del" data-id="${d.id}" data-rid="${r.id}">Delete</button></td>
  </tr>`).join('');
  const ns = d.zone.records.filter(r => r.type === 'NS');
  return kpis() + `<div class="toolbar mb">
      <select class="mini-select" data-change="dns-zone-select">${domainOptions(d.id)}</select>
      <span class="toolbar-spacer"></span>
      <button class="btn btn-sm" data-action="dns-record-add" data-id="${d.id}">Add record</button>
      <button class="btn btn-sm" data-action="dns-dnssec" data-id="${d.id}">${d.dnssec ? 'Disable DNSSEC' : 'Enable DNSSEC'}</button>
    </div>
    <div class="grid g-wide">
      ${panel('Resource records', `<div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Name</th><th>Type</th><th>Value</th><th>TTL</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`, { sub: `${esc(d.name)} · SERIAL ${d.zone.serial}`, foot: `<span>Changes increment the SOA serial automatically</span>` })}
      ${panel('Delegation', `
        <div class="stat-line"><span class="k">Zone</span><span class="v mono">${esc(d.name)}</span></div>
        <div class="stat-line"><span class="k">Registrar</span><span class="v">${esc(d.registrar)}</span></div>
        <div class="stat-line"><span class="k">Registry</span><span class="v">${esc(TLDS.find(t => t.tld === d.tld)?.registry || 'IANA')}</span></div>
        <div class="stat-line"><span class="k">Renewal</span><span class="v">${fmtDate(d.expires)}</span></div>
        <div class="stat-line"><span class="k">Auto-renew</span><span class="v">${d.autoRenew ? '<span class="c-teal">enabled</span>' : '<span class="c-amber">manual</span>'}</span></div>
        <div class="stat-line"><span class="k">DNSSEC</span><span class="v">${d.dnssec ? '<span class="c-teal">signed</span>' : '<span class="c-amber">unsigned</span>'}</span></div>
        <div class="divider"></div>
        <div class="section-label">AUTHORITATIVE NAMESERVERS</div>
        ${ns.map(n => `<div class="stat-line"><span class="k mono">${esc(n.value)}</span><span class="v">${fmtPct(1, 0)} reachable</span></div>`).join('')}
        <div class="divider"></div>
        <div class="section-label">ZONE HEALTH</div>
        <div class="stat-line"><span class="k">Score</span><span class="v ${h.score > 85 ? 'c-teal' : 'c-amber'}">${h.score}%</span></div>
        ${h.issues.map(i => `<div class="tiny dim" style="padding:2px 0">• ${esc(i)}</div>`).join('') || '<div class="tiny c-teal">No issues detected.</div>'}
        <div class="divider"></div>
        <div class="btn-row"><button class="btn btn-sm" data-action="dns-attach" data-id="${d.id}">Attach to service</button><button class="btn btn-sm" data-action="dns-autorenew" data-id="${d.id}">${d.autoRenew ? 'Disable auto-renew' : 'Enable auto-renew'}</button></div>
      `, { sub: 'PARENT / CHILD' })}
    </div>`;
}

function queryResultHtml(r) {
  const steps = r.steps.map(s => `<div class="log-line ${s.kind === 'error' ? 'err' : s.kind === 'cache' ? 'ok' : ''}">
    <span class="t">${s.ms}ms</span><span class="m">${esc(s.from)} → ${esc(s.to)} · ${esc(s.msg)}</span></div>`).join('');
  const answers = r.answer.length ? `<div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>Name</th><th>Type</th><th>Value</th><th>TTL</th></tr></thead><tbody>${r.answer.map(a => `<tr><td class="mono tiny">${esc(a.name)}</td><td>${esc(a.type)}</td><td class="mono tiny" style="word-break:break-all">${esc(a.value)}</td><td class="num">${a.ttl}</td></tr>`).join('')}</tbody></table></div>` : `<div class="notice red"><span>!</span><div><b>${esc(r.status)}</b> — no answer records returned.</div></div>`;
  return `<div class="spread mb"><span class="badge ${r.ok ? 'green' : 'red'}">${esc(r.status)}</span><span class="mono tiny dim">${r.latency} ms · DNSSEC ${esc(r.dnssec)}${r.cached ? ' · cached' : ''}</span></div>
    ${answers}
    <div class="section-label mt">Resolution path</div>
    <div class="log">${steps}</div>`;
}

function resolverView() {
  const cache = S.resolver || { cacheHits: 0, cacheMisses: 0, queries: 0, validationFailures: 0 };
  const entries = (S.dnsCache || []).slice(-12).reverse();
  const cacheRows = entries.map(c => `<tr>
    <td class="primary mono">${esc(c.name)}</td><td>${esc(c.type)}</td><td>${statusTag(c.status === 'NOERROR' ? 'valid' : 'failed')}</td>
    <td class="mono tiny">${esc(c.dnssec || '-')}</td><td class="num">${Math.max(0, Math.round((c.expires - S.clock.t) / 1000))}s</td>
  </tr>`).join('');
  return kpis() + `<div class="grid g-wide">
    ${panel('Resolver query', `
      <div class="form-row">
        <div class="field"><label for="dns-qname">NAME</label><input id="dns-qname" value="example.com" placeholder="www.example.com"></div>
        <div class="field"><label for="dns-qtype">TYPE</label><select id="dns-qtype">${RECORD_TYPES.map(t => `<option>${t}</option>`).join('')}</select></div>
      </div>
      <div class="btn-row mb"><button class="btn btn-primary btn-sm" data-action="dns-query">Resolve</button><button class="btn btn-sm" data-action="dns-flush">Flush cache</button><span class="toolbar-spacer"></span><span class="tiny dim mono">RD=1 · EDNS0 1232 · DO=1</span></div>
      <div id="dns-query-result"><div class="empty"><b>No query yet</b>Ask the recursive resolver for an A, AAAA, MX, NS or TXT record.<div class="btn-row" style="justify-content:center;margin-top:8px"><button class="btn btn-xs" data-action="dns-quick" data-name="example.com">example.com</button><button class="btn btn-xs" data-action="dns-quick" data-name="cloudflare.com">cloudflare.com</button><button class="btn btn-xs" data-action="dns-quick" data-name="ietf.org">ietf.org</button></div></div></div>
    `, { sub: 'RECURSIVE RESOLUTION' })}
    ${panel('Resolver statistics', `
      <div class="stat-line"><span class="k">Queries handled</span><span class="v">${fmtNum(cache.queries)}</span></div>
      <div class="stat-line"><span class="k">Cache hits</span><span class="v c-teal">${fmtNum(cache.cacheHits)}</span></div>
      <div class="stat-line"><span class="k">Cache misses</span><span class="v">${fmtNum(cache.cacheMisses)}</span></div>
      <div class="stat-line"><span class="k">Validation failures</span><span class="v ${cache.validationFailures ? 'c-red' : ''}">${fmtNum(cache.validationFailures)}</span></div>
      <div class="stat-line"><span class="k">Cache entries</span><span class="v">${(S.dnsCache || []).length}</span></div>
      <div class="divider"></div>
      <div class="section-label">CACHE</div>
      <div class="tbl-wrap" style="max-height:260px;overflow:auto"><table class="tbl compact"><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>DNSSEC</th><th>TTL</th></tr></thead><tbody>${cacheRows || '<tr><td colspan="5" class="dim">Cache is empty</td></tr>'}</tbody></table></div>
    `, { sub: 'LIVE STATE' })}
  </div>`;
}

function dnssecView() {
  const rows = S.domains.map(d => {
    const ds = d.zone.records.filter(r => r.type === 'DS').length;
    const key = d.zone.records.filter(r => r.type === 'DNSKEY').length;
    const sig = d.zone.records.filter(r => r.type === 'RRSIG').length;
    return `<tr>
      <td class="primary mono">${esc(d.name)}</td>
      <td>${d.dnssec ? '<span class="badge green">SIGNED</span>' : '<span class="badge amber">INSECURE</span>'}</td>
      <td class="num">${ds}</td><td class="num">${key}</td><td class="num">${sig}</td>
      <td>${d.dnssec && ds && key && sig ? '<span class="c-teal">chain intact</span>' : d.dnssec ? '<span class="c-red">broken chain</span>' : '<span class="dim">no chain</span>'}</td>
      <td class="act"><button class="btn btn-xs" data-action="dns-dnssec" data-id="${d.id}">${d.dnssec ? 'Unsign zone' : 'Sign zone'}</button></td>
    </tr>`;
  }).join('');
  return kpis() + `<div class="grid g-wide">
    ${panel('DNSSEC status', S.domains.length ? `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>Zone</th><th>State</th><th>DS</th><th>DNSKEY</th><th>RRSIG</th><th>Chain</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState('No zones', 'Register a domain before signing.', ''), { sub: `${signedCount()} SIGNED`, foot: `<span>Algorithm 13 (ECDSAP256) · key tag 20840</span>` })}
    ${panel('Chain of trust', `
      <div class="timeline">
        <div class="tl-item done"><div class="tl-date">ROOT</div><b>. root KSK</b><p>Trust anchor distributed with validators.</p></div>
        <div class="tl-item done"><div class="tl-date">TLD</div><b>Parent DS record</b><p>Registry publishes DS for each signed delegation.</p></div>
        <div class="tl-item ${signedCount() ? 'done' : ''}"><div class="tl-date">ZONE</div><b>DNSKEY + RRSIG</b><p>Authoritative server signs every RRset.</p></div>
        <div class="tl-item"><div class="tl-date">RESOLVER</div><b>Validation</b><p>Bogus answers are discarded, not cached.</p></div>
      </div>
      <div class="divider"></div>
      <div class="notice"><span>!</span><div>Signed zones without a DS at the parent are <b>insecure</b>, not secure. Publish the DS through your registrar or the chain is cosmetic.</div></div>
      <div class="divider"></div>
      <div class="btn-row"><button class="btn btn-sm btn-primary" data-action="dns-sign-all">Sign every zone</button><button class="btn btn-sm" data-action="goto-view" data-view="routing">RPKI &amp; routing</button></div>
    `, { sub: 'VALIDATION PATH' })}
  </div>`;
}

function render() {
  const el = document.querySelector('#dns-body');
  if (!el) return;
  el.innerHTML = tab === 'domains' ? domainsView() : tab === 'zone' ? zoneView() : tab === 'resolver' ? resolverView() : dnssecView();
}

export default {
  title: 'DNS & Names',
  eyebrow: 'NAMING & RESOLUTION',
  mount(el) { el.innerHTML = shell(); render(); },
  paint() { render(); },
  destroy() {},
};

reg('dns-tab', ds => { tab = ds.tab; return true; });
reg('goto-view', ds => { navTo(ds.view); return false; });

changeAction('dns-zone-select', v => { selectedDomain = v; render(); return false; });

reg('dns-open-zone', ds => { selectedDomain = ds.id; tab = 'zone'; return true; });

reg('dns-query-focus', () => { tab = 'resolver'; render(); setTimeout(() => document.querySelector('#dns-qname')?.focus(), 40); return false; });

reg('dns-register', () => {
  const tlds = TLDS.map(t => `<option value="${t.tld}">.${t.tld} · ${esc(t.registry)} · ${fmtMoney(t.price)}/yr</option>`).join('');
  const sites = S.sites.map(s => `<option value="${s.id}">${esc(s.name)} · ${esc(s.city.toUpperCase())}</option>`).join('');
  modalAction({
    title: 'Register a domain name', subtitle: 'Creates the registration and an authoritative zone with default records.',
    body: `<div class="form-row">
        <div class="field"><label for="f-domain">DOMAIN LABEL</label><input id="f-domain" name="name" placeholder="meridian" maxlength="40"><span class="hint">Letters, digits and hyphens only.</span></div>
        <div class="field"><label for="f-tld">TLD</label><select id="f-tld" name="tld">${tlds}</select></div>
      </div>
      <div class="form-row">
        <div class="field"><label for="f-site">PRIMARY SITE</label><select id="f-site" name="siteId">${sites}</select></div>
        <div class="field"><label for="f-dnssec">DNSSEC</label><label class="check" style="padding-top:9px"><input id="f-dnssec" type="checkbox" name="dnssec"><span>Sign the zone immediately<span>Adds DS, DNSKEY and RRSIG records (+$35).</span></span></label></div>
      </div>
      <div class="notice cyan"><span>i</span><div>The zone is delegated from the registry to your authoritative nameservers. Registering does not create TLS certificates; attach the domain to a service for that.</div></div>`,
    submit: 'Register domain', success: 'Domain registered',
    run: v => {
      const res = registerDomain({ name: String(v.name || '').toLowerCase().replace(/[^a-z0-9-]/g, ''), tld: v.tld, siteId: v.siteId, dnssec: !!v.dnssec });
      if (res.ok && res.domainId) { selectedDomain = res.domainId; tab = 'zone'; }
      return res;
    },
  });
  return false;
});

reg('dns-record-add', ds => {
  const d = S.domains.find(x => x.id === ds.id);
  if (!d) return { ok: false, err: 'Zone not found' };
  modalAction({
    title: `Add record · ${d.name}`, subtitle: `Zone serial ${d.zone.serial}`,
    body: `<div class="form-row">
        <div class="field"><label for="f-rname">NAME</label><input id="f-rname" name="rname" value="@" placeholder="@ or www"><span class="hint">Relative to ${esc(d.name)}.</span></div>
        <div class="field"><label for="f-rtype">TYPE</label><select id="f-rtype" name="rtype">${RECORD_TYPES.map(t => `<option>${t}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="f-rvalue">VALUE</label><input id="f-rvalue" name="rvalue" placeholder="203.0.113.10 or target.example.com."></div>
      <div class="field"><label for="f-rttl">TTL (SECONDS)</label><input id="f-rttl" name="rttl" type="number" value="300" min="30" max="86400"></div>
      <div class="notice"><span>!</span><div>A, AAAA, CNAME, MX, TXT, NS and CAA are supported. CNAME records must not coexist with other data at the same name.</div></div>`,
    submit: 'Add record', success: 'Record added',
    run: v => addDnsRecord(d.id, { name: v.rname || '@', type: v.rtype, value: v.rvalue, ttl: +v.rttl || 300 }),
  });
  return false;
});

reg('dns-record-del', ds => {
  const d = S.domains.find(x => x.id === ds.id);
  if (!d) return { ok: false, err: 'Zone not found' };
  const r = d.zone.records.find(x => x.id === ds.rid);
  if (!r) return { ok: false, err: 'Record not found' };
  confirmAction({
    title: 'Delete record?', body: `Delete ${esc(r.type)} ${esc(r.name)} from ${esc(d.name)}? Resolvers will continue serving cached answers until TTL expiry.`,
    confirm: 'Delete record', danger: true, success: 'Record deleted',
    run: () => removeDnsRecord(d.id, r.id),
  });
  return false;
});

reg('dns-dnssec', ds => {
  const d = S.domains.find(x => x.id === ds.id);
  if (!d) return { ok: false, err: 'Zone not found' };
  const r = toggleDomainDnssec(d.id);
  if (r.ok) toast(d.dnssec ? 'Zone signed' : 'Zone unsigned', `${d.name} · DNSSEC ${d.dnssec ? 'enabled' : 'disabled'}`, d.dnssec ? 'success' : 'warn');
  return r;
});

reg('dns-autorenew', ds => {
  const r = toggleAutoRenew(ds.id);
  if (r.ok) toast('Renewal policy updated', '', 'success');
  return r;
});

reg('dns-attach', ds => {
  const domains = S.domains.filter(d => !d.reverse);
  if (!domains.length) { toast('No domain', 'Register a domain first.', 'warn'); return false; }
  if (!S.services.length) { toast('No services', 'Launch a service before binding a name.', 'warn'); return false; }
  const selected = ds.id || domains[0].id;
  modalAction({
    title: 'Attach domain to service', subtitle: 'Creates or updates the apex A record and enables TLS.',
    body: `<div class="form-row">
        <div class="field"><label>DOMAIN</label><select name="domainId">${domains.map(d => `<option value="${d.id}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
        <div class="field"><label>SERVICE</label><select name="serviceId">${S.services.map(s => `<option value="${s.id}">${esc(s.name)} · ${esc(s.siteId)}</option>`).join('')}</select></div>
      </div>
      <label class="check"><input type="checkbox" name="tls" checked><span>Enable TLS 1.3 / ACME<span>The service is issued a certificate and presented over HTTPS.</span></span></label>
      <div class="notice cyan"><span>i</span><div>The apex A record is pointed at the service IP from your provider-independent allocation. If you have no allocation, the ISP-assigned address is used.</div></div>`,
    submit: 'Attach', success: 'Domain bound to service',
    run: v => attachDomain(v.serviceId, v.domainId, v.tls !== false),
  });
  return false;
});

reg('dns-query', () => {
  const name = document.querySelector('#dns-qname')?.value.trim();
  const type = document.querySelector('#dns-qtype')?.value || 'A';
  const box = document.querySelector('#dns-query-result');
  if (!name) { toast('Enter a name', 'A query needs a domain name.', 'warn'); return false; }
  const r = resolve(name, type, { cache: true });
  if (box) box.innerHTML = queryResultHtml(r);
  return false;
});

reg('dns-quick', ds => {
  const name = ds.name;
  const input = document.querySelector('#dns-qname');
  if (input) input.value = name;
  const r = resolve(name, 'A', { cache: false });
  const box = document.querySelector('#dns-query-result');
  if (box) box.innerHTML = queryResultHtml(r);
  return false;
});

reg('dns-flush', () => {
  S.dnsCache = [];
  if (S.resolver) { S.resolver.cacheHits = 0; S.resolver.cacheMisses = 0; }
  toast('Resolver cache flushed', 'All cached RRsets were discarded.', 'warn');
  return true;
});

reg('dns-sign-all', () => {
  let n = 0;
  for (const d of S.domains) if (!d.dnssec) { const r = toggleDomainDnssec(d.id); if (r.ok) n++; }
  if (n) toast('Zones signed', `${n} zone(s) now have DNSSEC records.`, 'success');
  else toast('Nothing to sign', 'Every zone is already signed.', 'info');
  return true;
});
