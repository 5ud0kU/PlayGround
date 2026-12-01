/* Shared UI primitives: action bus, modals, toasts, small markup helpers. */
import { esc, fmtMoney, fmtNum, fmtPct } from '../lib/util.js';
import { bus } from '../lib/bus.js';
import { icon } from './icons.js';

export { icon, esc, fmtMoney, fmtNum, fmtPct };

const ACTIONS = new Map();
const CHANGE_ACTIONS = new Map();
let refreshHandler = () => {};
export function setRefreshHandler(fn) { refreshHandler = fn; }
export function refreshUI() { refreshHandler(); }
export function action(name, fn) { ACTIONS.set(name, fn); }
export function changeAction(name, fn) { CHANGE_ACTIONS.set(name, fn); }

document.addEventListener('click', async (e) => {
  const close = e.target.closest('[data-modal-close]');
  if (close) { closeModal(); return; }
  const back = e.target.closest('.modal-back');
  if (back) { closeModal(); return; }
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const fn = ACTIONS.get(t.dataset.action);
  if (!fn) return;
  e.preventDefault(); e.stopPropagation();
  try {
    const r = await fn(t.dataset, t, e);
    if (r !== false) refreshHandler();
  } catch (err) {
    console.error(err);
    toast('Action failed', err.message || 'Unknown error', 'error');
  }
});
document.addEventListener('change', async (e) => {
  const t = e.target.closest('[data-change]');
  if (!t) return;
  const fn = CHANGE_ACTIONS.get(t.dataset.change);
  if (!fn) return;
  try {
    const r = await fn(t.value, t.dataset, t, e);
    if (r !== false) refreshHandler();
  } catch (err) { console.error(err); }
});

export function toast(title, msg = '', kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<div style="flex:1"><b>${esc(title)}</b>${msg ? `<p>${esc(msg)}</p>` : ''}</div><button class="modal-x" aria-label="Dismiss">×</button>`;
  el.querySelector('button').onclick = () => el.remove();
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 5200);
  while (root.children.length > 4) root.firstChild.remove();
}

bus.addEventListener('toast', e => toast(e.detail.title, e.detail.msg, e.detail.kind));

/* ---------------- Modals ---------------- */
export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('modal-open');
}
export function isModalOpen() { return !!document.querySelector('.modal'); }

export function modal({ title, subtitle = '', body = '', submit = null, onSubmit = null, foot = '', wide = false, xwide = false, mount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-back"></div>
    <div class="modal ${xwide ? 'xwide' : wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div><h4>${esc(title)}</h4>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
        <button class="modal-x" data-modal-close aria-label="Close">×</button>
      </div>
      <form id="modal-form" autocomplete="off">
        <div class="modal-body">${body}</div>
        <div class="modal-foot">
          ${foot}
          <button type="button" class="btn" data-modal-close>Cancel</button>
          ${submit ? `<button type="submit" class="btn btn-primary">${esc(submit)}</button>` : ''}
        </div>
      </form>
    </div>`;
  document.body.classList.add('modal-open');
  const form = root.querySelector('#modal-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!onSubmit) { closeModal(); return; }
    const values = {};
    for (const el of form.querySelectorAll('input,select,textarea')) {
      if (!el.name) continue;
      if (el.type === 'checkbox') values[el.name] = el.checked;
      else if (el.type === 'number' || el.type === 'range') values[el.name] = Number(el.value);
      else if (el.type === 'radio') { if (el.checked) values[el.name] = el.value; }
      else values[el.name] = el.value;
    }
    const keep = await onSubmit(values, closeModal);
    if (keep !== false) closeModal();
  });
  if (mount) mount(root, closeModal);
  setTimeout(() => { const f = root.querySelector('input:not([type=checkbox]),select,textarea'); if (f && !isMobile()) f.focus(); }, 60);
  return closeModal;
}
function isMobile() { return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 760; }

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isModalOpen() && !document.querySelector('.modal input:focus')) closeModal();
});

export function confirmDialog({ title, body, confirm = 'Confirm', danger = false, onConfirm, subtitle = '' }) {
  return modal({
    title, subtitle, body: `<div style="font-size:12px;color:var(--muted);line-height:1.6">${body}</div>`, submit: confirm,
    onSubmit: async () => { await onConfirm(); },
  });
}

/* ---------------- Markup helpers ---------------- */
export function statusDot(status) {
  const cls = status === 'up' || status === 'online' || status === 'Established' || status === 'active' || status === 'ok' ? ''
    : status === 'degraded' || status === 'warn' || status === 'power' || status === 'mitigating' ? 'warn'
      : 'bad';
  return `<span class="status-dot ${cls}"></span>`;
}
export function badge(text, tone = '') { return `<span class="badge ${tone}">${esc(text)}</span>`; }
export function meter(value, max = 1, tone = '') {
  const p = Math.max(0, Math.min(1, max ? value / max : 0));
  const cls = tone || (p > 0.9 ? 'bad' : p > 0.75 ? 'warn' : '');
  return `<div class="meter"><i class="${cls}" style="width:${(p * 100).toFixed(1)}%"></i></div>`;
}
export function meterRow(value, max, label, tone = '') {
  return `<div class="meter-row"><div class="meter"><i class="${tone || (value / max > .9 ? 'bad' : value / max > .75 ? 'warn' : '')}" style="width:${Math.min(100, value / (max || 1) * 100).toFixed(1)}%"></i></div><span class="val">${label}</span></div>`;
}
export function empty(title, desc, actionHtml = '') {
  return `<div class="empty"><b>${esc(title)}</b>${esc(desc)}${actionHtml ? `<div>${actionHtml}</div>` : ''}</div>`;
}
export function sectionLabel(text, right = '') {
  return `<div class="section-label"><span>${esc(text)}</span>${right ? `<span>${right}</span>` : ''}</div>`;
}
export function kv(k, v, cls = '') {
  return `<div class="stat-line"><span class="k">${k}</span><span class="v ${cls}">${v}</span></div>`;
}
export function serviceIcon(type) {
  const map = { web: 'globe', cloud: 'cpu', dns: 'dns', cdn: 'zap', colo: 'rack', transit: 'route', streaming: 'video' };
  return icon(map[type] || 'services');
}
export function selectOptions(items, selected, placeholder = null) {
  return `${placeholder ? `<option value="">${esc(placeholder)}</option>` : ''}${items.map(i => `<option value="${esc(i.value)}" ${String(i.value) === String(selected) ? 'selected' : ''} ${i.disabled ? 'disabled' : ''}>${esc(i.label)}</option>`).join('')}`;
}
export function inputField(label, name, opts = {}) {
  const { type = 'text', value = '', placeholder = '', hint = '', min, max, step, required } = opts;
  return `<div class="field"><label for="f-${name}">${esc(label)}</label>
    <input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${min != null ? `min="${min}"` : ''} ${max != null ? `max="${max}"` : ''} ${step != null ? `step="${step}"` : ''} ${required ? 'required' : ''}>
    ${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
}
export function selectField(label, name, items, selected, hint = '', placeholder = null) {
  return `<div class="field"><label for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}">${selectOptions(items, selected, placeholder)}</select>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
}
export function timeAgo(t) {
  const h = (Date.now() - t) / 36e5;
  if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm';
  if (h < 48) return Math.round(h) + 'h';
  return Math.round(h / 24) + 'd';
}
export function tierBadge(tier) {
  return `<span class="badge ${tier === 1 ? 'amber' : tier === 2 ? 'cyan' : ''}">T${tier}</span>`;
}
export function kindBadge(kind) {
  const tone = { content: 'violet', cdn: 'violet', cloud: 'blue', isp: 'cyan', transit: 'amber', hosting: 'blue', research: 'green' }[kind] || '';
  return `<span class="badge ${tone}">${esc(kind)}</span>`;
}
