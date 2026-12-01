import { newGame, loadGame, hasSave, readSave, saveGame, deleteSave, S, W, DIFF, monthlyNet, activeIncidents, recomputeOrg, addLog } from './sim/state.js';
import { tick, primeSimulation } from './sim/engine.js';
import { setRefreshHandler, action, toast, modal, closeModal, confirmDialog, icon, esc } from './ui/components.js';
import { navTo } from './ui/viewkit.js';
import { bus } from './lib/bus.js';
import { CITIES, CITY, REGIONS } from './data/world.js';
import { fmtMoney, fmtNum, fmtDate, fmtTime, fmtBps } from './lib/util.js';
import overview from './ui/views/overview.js';
import mapView from './ui/views/map.js';
import infraView from './ui/views/infra.js';
import routingView from './ui/views/routing.js';
import dnsView from './ui/views/dns.js';
import addressingView from './ui/views/addressing.js';
import servicesView from './ui/views/services.js';
import marketView from './ui/views/market.js';
import financeView from './ui/views/finance.js';
import incidentsView from './ui/views/incidents.js';
import governanceView from './ui/views/governance.js';
import terminalView from './ui/views/terminal.js';

const VIEWS = {
  overview, map: mapView, infra: infraView, routing: routingView, dns: dnsView, addressing: addressingView,
  services: servicesView, market: marketView, finance: financeView, incidents: incidentsView,
  governance: governanceView, terminal: terminalView,
};

const NAV = [
  { group: 'OPERATIONS', items: [
    { id: 'overview', label: 'Overview', icon: 'overview' },
    { id: 'map', label: 'World Map', icon: 'map' },
    { id: 'infra', label: 'Infrastructure', icon: 'infra' },
    { id: 'routing', label: 'Routing & BGP', icon: 'routing' },
    { id: 'dns', label: 'DNS & Names', icon: 'dns' },
    { id: 'addressing', label: 'Addressing', icon: 'ip' },
  ]},
  { group: 'BUSINESS', items: [
    { id: 'services', label: 'Services', icon: 'services' },
    { id: 'market', label: 'Market', icon: 'market' },
    { id: 'finance', label: 'Finance', icon: 'finance' },
  ]},
  { group: 'INTELLIGENCE', items: [
    { id: 'incidents', label: 'Incidents', icon: 'incidents' },
    { id: 'governance', label: 'Governance', icon: 'governance' },
    { id: 'terminal', label: 'NOC Shell', icon: 'terminal' },
  ]},
];

const STAGES = ['LOCAL OPERATOR', 'CONNECTED', 'PUBLIC EDGE', 'AUTONOMOUS SYSTEM', 'PEERING NETWORK', 'REGIONAL ISP', 'BACKBONE OPERATOR', 'GLOBAL CARRIER'];

let activeView = null;
let activeName = null;
let started = false;
let timer = null;
let lastChrome = 0;

/* ---------------- boot ---------------- */

function initBoot() {
  const saved = readSave();
  const ticker = document.querySelector('#boot-ticker');
  const phrases = [
    'ESTABLISHING BGP SESSION WITH AS3356…',
    'VALIDATING 531,204 RPKI ROAS…',
    'LOADING 1,750 AUTONOMOUS SYSTEMS…',
    'SYNCING IXP FABRIC MEMBERSHIP…',
    'SIGNING ROOT ZONE KSK…',
    'CALCULATING 95TH PERCENTILE…',
  ];
  let pi = 0;
  setInterval(() => { if (!document.getElementById('boot').hidden) { pi = (pi + 1) % phrases.length; ticker.textContent = phrases[pi]; } }, 2600);
  drawBootMap();
  renderBootForm(saved);
}

function drawBootMap() {
  const canvas = document.getElementById('boot-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w, h, dpr, landPts;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  }
  resize();
  window.addEventListener('resize', resize);
  const scale = Math.min(w / 380, h / 190);
  const cx = w / 2, cy = h / 2;
  const project = (lat, lon) => ({ x: cx + lon * scale, y: cy - lat * scale });
  const arcs = [];
  for (let i = 0; i < 14; i++) arcs.push({ a: [Math.random() * 140 - 60, Math.random() * 300 - 150], b: [Math.random() * 120 - 50, Math.random() * 300 - 150], sp: .2 + Math.random() * .5, off: Math.random() });
  import('./data/land.js').then(({ LAND }) => {
    landPts = LAND;
  });
  function frame(ts) {
    if (document.getElementById('boot').hidden) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (landPts) {
      for (const country of landPts) for (const ring of country.r) {
        ctx.beginPath();
        for (let i = 0; i < ring.length; i++) {
          const p = project(ring[i][1], ring[i][0]);
          i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(15,38,56,.55)'; ctx.fill();
        ctx.strokeStyle = 'rgba(63,220,255,.1)'; ctx.lineWidth = .55; ctx.stroke();
      }
    }
    for (const a of arcs) {
      const p1 = project(...a.a), p2 = project(...a.b);
      const mx = (p1.x + p2.x) / 2 - (p2.y - p1.y) * .22;
      const my = (p1.y + p2.y) / 2 + (p2.x - p1.x) * .22;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
      ctx.strokeStyle = 'rgba(63,220,255,.13)'; ctx.lineWidth = .8; ctx.stroke();
      const t = ((ts / 9000 * a.sp + a.off) % 1);
      const it = 1 - t;
      const x = it * it * p1.x + 2 * it * t * mx + t * t * p2.x;
      const y = it * it * p1.y + 2 * it * t * my + t * t * p2.y;
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fillStyle = 'rgba(63,220,255,.75)'; ctx.shadowColor = '#3fdcff'; ctx.shadowBlur = 8; ctx.fill(); ctx.shadowBlur = 0;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function renderBootForm(saved) {
  const wrap = document.getElementById('boot-form-wrap');
  const resumeBlock = saved ? `
    <div class="resume-box">
      <div class="rb-head"><b>${esc(saved.org?.name || 'Saved network')}</b><span class="badge green">SAVED</span></div>
      <p>${saved.asn ? 'AS' + saved.asn.number + ' · ' : ''}${fmtMoney(saved.cash)} cash · ${fmtDate(saved.clock?.t || Date.now())} · stage ${saved.org?.stage || 0} · ${saved.sites?.length || 0} sites</p>
      <div style="display:flex;gap:6px;margin-top:9px">
        <button class="btn btn-primary btn-sm" id="resume-btn">Resume operations →</button>
        <button class="btn btn-sm btn-ghost" id="discard-btn">Discard</button>
      </div>
    </div>` : '';
  wrap.innerHTML = `
    ${resumeBlock}
    ${saved ? '<div class="boot-panel-head" style="padding:0 0 8px;border:0;justify-content:flex-start"><span class="mono dim">OR START A NEW NETWORK</span></div>' : ''}
    <div class="field"><label for="org-name">ORGANIZATION</label><input id="org-name" maxlength="34" value="Nexus Networks" placeholder="e.g. Meridian Networks"></div>
    <div class="field"><label for="city">HOME MARKET</label>
      <select id="city">${Object.entries(REGIONS).map(([code, r]) => `<optgroup label="${r.name}">${CITIES.filter(c => c.region === code).map(c => `<option value="${c.id}" ${c.id === 'ams' ? 'selected' : ''}>${c.name}, ${c.country}</option>`).join('')}</optgroup>`).join('')}</select>
      <span class="hint">Your first PoP. Market size and power costs vary by city.</span>
    </div>
    <label style="font-family:var(--mono);font-size:9px;letter-spacing:.1em;color:var(--muted);display:block;margin-bottom:6px">DIFFICULTY</label>
    <div class="diff-grid">
      ${Object.values(DIFF).map(d => `<button type="button" class="diff-opt ${d.id === 'normal' ? 'on' : ''}" data-diff="${d.id}"><b>${d.label}</b><span>${d.desc}</span><span class="mod">${fmtMoney(d.cash)} START</span></button>`).join('')}
    </div>
    <button class="btn btn-primary btn-block" id="start-btn" style="padding:10px">INITIALIZE NETWORK →</button>
    <div style="font-size:9px;color:var(--dim);margin-top:9px;line-height:1.5">You begin with a leased edge rack, two servers, a DNS appliance and a 500 Mbps static-IP transit circuit. No ASN yet.</div>`;
  let diff = 'normal';
  const start = () => {
    const org = document.getElementById('org-name').value.trim() || 'Nexus Networks';
    const city = document.getElementById('city').value;
    const begin = () => {
      newGame({ org, city, difficulty: diff });
      primeSimulation();
      saveGame(true);
      showApp();
      toast('Network initialized', `${org} is now operating from ${CITY[city].name}`, 'success');
    };
    if (saved && hasSave()) {
      confirmDialog({
        title: 'Overwrite saved network?',
        body: 'A saved operation already exists on this device. Starting a new network will permanently replace it.',
        confirm: 'Overwrite & initialize', danger: true, onConfirm: begin,
      });
    } else begin();
  };
  document.getElementById('start-btn').onclick = start;
  document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-diff]').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); diff = b.dataset.diff;
  });
  document.getElementById('resume-btn')?.addEventListener('click', () => {
    if (loadGame()) { primeSimulation(); showApp(); toast('Operations resumed', `${S.org.name} · ${fmtDate(S.clock.t)}`, 'success'); }
  });
  document.getElementById('discard-btn')?.addEventListener('click', () => {
    confirmDialog({ title: 'Discard saved network?', body: 'This deletes the save permanently. This cannot be undone.', confirm: 'Discard', danger: true, onConfirm: () => { deleteSave(); location.reload(); } });
  });
}

/* ---------------- app ---------------- */

function showApp() {
  document.getElementById('boot').hidden = true;
  document.getElementById('app').hidden = false;
  renderNav();
  bindChromeActions();
  navigate(location.hash.replace('#', '') in VIEWS ? location.hash.slice(1) : 'overview');
  updateChrome();
  started = true;
  schedule();
  saveGame(true);
  setTimeout(() => { if (S.flags.intro) { S.flags.intro = false; showHelp(true); } }, 700);
}

function renderNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = NAV.map(g => `<div class="nav-label">${g.group}</div>` + g.items.map(it => `
    <button class="nav-item" data-nav="${it.id}" title="${it.label}">${icon(it.icon)}<span>${it.label}</span><span class="nav-badge hidden" data-badge="${it.id}"></span></button>`).join('')).join('');
  nav.querySelectorAll('[data-nav]').forEach(btn => btn.onclick = () => navigate(btn.dataset.nav));
}

function navigate(name) {
  if (!VIEWS[name]) name = 'overview';
  if (activeView?.destroy) activeView.destroy();
  const view = VIEWS[name];
  activeName = name;
  activeView = view;
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === name));
  document.getElementById('view-title').textContent = view.title;
  document.getElementById('view-eyebrow').textContent = view.eyebrow || 'NETWORK OPERATIONS';
  const el = document.getElementById('view');
  el.innerHTML = '';
  el.scrollTop = 0;
  view.mount(el);
  location.hash = name;
  document.body.classList.remove('rail-open');
  updateChrome();
}

function updateChrome() {
  if (!S) return;
  const n = S.network || {};
  const inc = activeIncidents();
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.innerHTML = val; };
  set('tb-cash', fmtMoney(S.cash));
  const net = (n.revenue || 0) - (n.opex || 0);
  set('tb-net', `<span class="${net >= 0 ? 'c-teal' : 'c-red'}">${net >= 0 ? '+' : ''}${fmtMoney(net)}</span>`);
  set('tb-traffic', `${fmtBps(n.demand || 0)}`);
  set('tb-rep', `${Math.round(S.org.reputation)}`);
  set('clock-time', fmtTime(S.clock.t));
  set('clock-date', fmtDate(S.clock.t));
  set('nb-health', inc.length ? `${inc.length} INCIDENT${inc.length > 1 ? 'S' : ''} ACTIVE` : 'ALL SYSTEMS NOMINAL');
  document.querySelector('#nb-health')?.parentElement.querySelector('.status-dot')?.classList.toggle('bad', inc.some(e => e.severity === 'crit'));
  set('nb-as', S.asn ? 'AS' + S.asn.number : 'NO ASN');
  set('nb-prefixes', `${S.bgp.announced.filter(a => a.status === 'announced').length} PREFIXES`);
  set('nb-peers', `${S.bgp.sessions.filter(s => s.state === 'Established').length} BGP SESSIONS`);
  set('nb-stage', `STAGE ${S.org.stage} · ${STAGES[S.org.stage] || 'LOCAL OPERATOR'}`);
  set('nb-save', 'AUTOSAVED');
  set('rail-org', S.org.name);
  set('rail-asn', S.asn ? 'AS' + S.asn.number : 'NO ASN');
  const avatar = document.getElementById('rail-avatar');
  if (avatar) avatar.textContent = S.org.name.split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
  set('tb-alerts', inc.length ? `<div class="alert-pill" data-action="nav" data-view="incidents"><span class="status-dot bad"></span>${inc.length} ACTIVE</div>` : '');
  const nav = document.querySelector('[data-badge="incidents"]');
  if (nav) { nav.textContent = inc.length || ''; nav.classList.toggle('hidden', !inc.length); }
  const navMap = document.querySelector('[data-badge="map"]');
  if (navMap) { navMap.textContent = ''; navMap.classList.add('hidden'); }
  document.querySelectorAll('#speed button').forEach(b => {
    const v = Number(b.dataset.speed);
    b.classList.toggle('on', v === 0 ? S.clock.paused : (!S.clock.paused && v === (S.clock.speed || 1)));
  });
}

function bindChromeActions() {
  document.getElementById('speed').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const v = Number(b.dataset.speed);
    if (v === 0) S.clock.paused = !S.clock.paused;
    else { S.clock.paused = false; S.clock.speed = v; }
    schedule(); updateChrome();
  });
  action('nav', d => { navigate(d.view); });
  action('toggle-rail', () => document.body.classList.toggle('rail-open'));
  action('save', () => { const ok = saveGame(); toast(ok ? 'Network saved' : 'Save failed', ok ? `${S.org.name} · ${fmtDate(S.clock.t)}` : 'Browser storage unavailable', ok ? 'success' : 'error'); });
  action('help', () => showHelp());
  action('settings', () => showSettings());
  action('goto-map', () => navigate('map'));
  action('goto-terminal', () => navigate('terminal'));
  action('close-modal', () => closeModal());
}

function schedule() {
  clearTimeout(timer);
  if (!started) return;
  const fast = S.clock.paused ? 500 : Math.max(140, Math.round(1500 / (S.clock.speed || 1)));
  timer = setTimeout(() => {
    if (!S.clock.paused) tick();
    updateChrome();
    schedule();
  }, fast);
}

setRefreshHandler(() => { activeView?.paint?.(); updateChrome(); });

bus.addEventListener('tick', () => { updateChrome(); });

/* ---------------- modals ---------------- */

function showHelp(isIntro = false) {
  modal({
    title: isIntro ? 'Welcome to the NOC' : 'Operations manual',
    subtitle: isIntro ? `${S.org.name} · ${CITY[S.org.hq]?.name || 'Amsterdam'} · ${DIFF[S.org.difficulty]?.label}` : 'How the simulation works',
    wide: true,
    body: `
      <div class="grid g-2" style="gap:18px">
        <div>
          <div class="section-label">THE OBJECTIVE</div>
          <p style="font-size:12px;color:var(--text-2);line-height:1.6">Build and operate a real Internet presence: lease rack space, install routers, buy transit, obtain an ASN and provider-independent addresses, establish BGP sessions, join IXPs, sign customers, and keep it all running through cable cuts, route leaks and attacks. Progression is not gated — specialise in hosting, transit, CDN, access or IXP operations.</p>
          <div class="section-label" style="margin-top:14px">DAILY LOOP</div>
          <div class="role-grid">
            <div class="role-card"><b>Build</b><span>Add PoPs, hardware and circuits under Infrastructure.</span><span class="tag">CAPEX</span></div>
            <div class="role-card"><b>Sell</b><span>Launch services and win contracts in Services / Market.</span><span class="tag">REVENUE</span></div>
            <div class="role-card"><b>Operate</b><span>Resolve incidents, tune routing, keep SLAs green.</span><span class="tag">OPEX</span></div>
          </div>
          <div class="section-label" style="margin-top:14px">TECHNICAL SYSTEMS</div>
          <ul style="font-size:11px;color:var(--muted);line-height:1.7;padding-left:16px;margin:0">
            <li>TCP/IP, IPv4/IPv6, BGP best-path selection, RPKI ROV, prefix filtering</li>
            <li>Hierarchical DNS with delegation, caching and DNSSEC chain validation</li>
            <li>RIR allocation policy, ASN assignment, reverse DNS, IXP peering</li>
            <li>Traffic engineering, 95th-percentile economics, congestion and loss</li>
            <li>Real incidents: route leaks, hijacks, cable faults, DDoS, power loss</li>
          </ul>
        </div>
        <div>
          <div class="section-label">KEYBOARD</div>
          <div class="stat-line"><span class="k">Save</span><span class="v">Ctrl / ⌘ + S</span></div>
          <div class="stat-line"><span class="k">Help</span><span class="v">?</span></div>
          <div class="stat-line"><span class="k">Shell</span><span class="v">Alt + T</span></div>
          <div class="stat-line"><span class="k">Map</span><span class="v">Alt + M</span></div>
          <div class="stat-line"><span class="k">Pause</span><span class="v">Space</span></div>
          <div class="section-label" style="margin-top:14px">STARTING POSITION</div>
          <div class="notice cyan"><span>${icon('info')}</span><div>You have <b>${fmtMoney(S.cash)}</b>, one edge site in <b>${CITY[S.org.hq]?.name}</b>, 500 Mbps of static-IP transit, and two customer services. The first milestones are already complete. Your next goals are on the Overview.</div></div>
          <div class="section-label" style="margin-top:14px">TIPS</div>
          <p style="font-size:10.5px;color:var(--dim);line-height:1.6">Margins are thin. Watch the 95th percentile and customer SLAs. An ASN without address space or BGP is useless; BGP without RPKI and prefix filters is a liability. Read the incident detail — the fix is usually a real operational procedure.</p>
          <div style="display:flex;gap:6px;margin-top:12px"><button class="btn btn-primary btn-sm" data-modal-close>${isIntro ? 'Take command' : 'Close'}</button></div>
        </div>
      </div>`,
  });
}

function showSettings() {
  modal({
    title: 'Settings', subtitle: `Build 2026.1 · save schema v${S.version}`,
    body: `
      <div class="form-row">
        <div class="field"><label>ORGANIZATION NAME</label><input id="set-org" value="${esc(S.org.name)}" maxlength="34"></div>
        <div class="field"><label>DIFFICULTY</label><input value="${DIFF[S.org.difficulty]?.label}" disabled></div>
      </div>
      <div class="section-label" style="margin-top:6px">MAP LAYERS</div>
      <label class="check"><input type="checkbox" id="set-cables" ${S.settings.showCables ? 'checked' : ''}><span>Submarine cable overlay</span></label>
      <label class="check"><input type="checkbox" id="set-traffic" ${S.settings.showTraffic ? 'checked' : ''}><span>Animated traffic</span></label>
      <label class="check"><input type="checkbox" id="set-labels" ${S.settings.showLabels ? 'checked' : ''}><span>Network labels</span></label>
      <div class="divider"></div>
      <label class="check"><input type="checkbox" id="set-autosave" ${S.settings.autosave ? 'checked' : ''}><span>Autosave every 24 game-hours</span></label>
      <div class="divider"></div>
      <div class="row" style="justify-content:space-between">
        <div><div class="small" style="color:var(--text-2)">Persistent save</div><div class="tiny dim">${S.savedAt ? 'Last written ' + new Date(S.savedAt).toLocaleString() : 'Not yet saved'}</div></div>
        <button class="btn btn-sm" data-action="save">Save now</button>
      </div>
      <div class="divider"></div>
      <div class="row" style="justify-content:space-between">
        <div><div class="small c-red">Abandon network</div><div class="tiny dim">Deletes the save and returns to initialization</div></div>
        <button class="btn btn-sm btn-danger" data-action="reset-game">Reset…</button>
      </div>`,
    submit: 'Apply settings',
    onSubmit: async v => {
      const org = document.getElementById('set-org').value.trim();
      if (org && org !== S.org.name) { S.org.name = org.slice(0, 34); if (S.asn) S.asn.name = org; }
      S.settings.showCables = document.getElementById('set-cables').checked;
      S.settings.showTraffic = document.getElementById('set-traffic').checked;
      S.settings.showLabels = document.getElementById('set-labels').checked;
      S.settings.autosave = document.getElementById('set-autosave').checked;
      saveGame(true);
      toast('Settings applied', '', 'success');
      updateChrome();
    },
  });
}

action('reset-game', () => {
  confirmDialog({
    title: 'Reset network?', body: 'This deletes the current operation and all progress. The browser will return to the initialization screen.', confirm: 'Delete everything', danger: true,
    onConfirm: () => { deleteSave(); location.reload(); },
  });
});

document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable || document.querySelector('.modal');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveGame(); toast('Network saved', '', 'success'); return; }
  if (typing) return;
  if (e.key === '?') { e.preventDefault(); showHelp(); }
  else if (e.key === ' ') { e.preventDefault(); S.clock.paused = !S.clock.paused; schedule(); updateChrome(); }
  else if (e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); navigate('terminal'); }
  else if (e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); navigate('map'); }
  else if (e.key.toLowerCase() === 'g') { /* leader key reserved */ }
});

/* ---------------- start ---------------- */
initBoot();
