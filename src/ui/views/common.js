/* Shared view helpers used by the gameplay screens. */
import { action, toast, icon, esc, modal, confirmDialog, refreshUI } from '../components.js';
import { S, recomputeOrg } from '../../sim/state.js';
import { fmtMoney, fmtNum, fmtPct, fmtBps, fmtDate, fmtTime, fmtAgo, fmtDuration } from '../../lib/util.js';
import { navTo } from '../viewkit.js';

export {
  action, toast, icon, esc, modal, confirmDialog, refreshUI, navTo,
  fmtMoney, fmtNum, fmtPct, fmtBps, fmtDate, fmtTime, fmtAgo, fmtDuration,
};

/* ---------------- action registration ---------------- */

export function reg(name, fn) {
  action(name, async (ds, el, ev) => {
    try {
      const res = await fn(ds, el, ev);
      if (res && res.ok === false) {
        toast('Cannot proceed', res.err || 'Check the requirements and try again.', 'error');
        return false;
      }
      recomputeOrg();
      return res == null ? true : res;
    } catch (err) {
      console.error(err);
      toast('Action failed', err?.message || 'Unexpected error', 'error');
      return false;
    }
  });
}

/* Modal with a result-returning submit handler. Keeps the dialog open on failure. */
export function modalAction({ title, subtitle = '', body, submit = 'Apply', wide = false, xwide = false, mount = null, success = '', run }) {
  return modal({
    title, subtitle, body, submit, wide, xwide, mount,
    onSubmit: async (values) => {
      try {
        const res = await run(values);
        if (!res || res.ok === false) {
          toast('Cannot proceed', res?.err || 'Check the requirements and try again.', 'error');
          return false;
        }
        if (success) toast(success, res.msg || '', 'success');
        recomputeOrg();
        refreshUI();
        return res;
      } catch (err) {
        console.error(err);
        toast('Action failed', err?.message || 'Unexpected error', 'error');
        return false;
      }
    },
  });
}

export function confirmAction({ title, body, confirm = 'Confirm', success = '', danger = false, run }) {
  return confirmDialog({
    title, body, confirm, danger,
    onConfirm: async () => {
      try {
        const res = await run();
        if (!res || res.ok === false) {
          toast('Cannot proceed', res?.err || 'Check the requirements and try again.', 'error');
          return;
        }
        if (success) toast(success, res.msg || '', 'success');
        recomputeOrg();
        refreshUI();
      } catch (err) {
        console.error(err);
        toast('Action failed', err?.message || 'Unexpected error', 'error');
      }
    },
  });
}

/* ---------------- page primitives ---------------- */

export function pageHead(title, desc = '', actions = '') {
  return `<div class="page-head">
    <div><h3>${esc(title)}</h3>${desc ? `<p>${desc}</p>` : ''}</div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

export function panel(title, body, opts = {}) {
  const { sub = '', foot = '', cls = '', bodyCls = '', titleCls = '' } = opts;
  return `<section class="panel ${cls}">
    ${title ? `<div class="p-head"><h4 class="${titleCls}">${esc(title)}</h4>${sub ? `<span class="sub">${sub}</span>` : ''}</div>` : ''}
    <div class="p-body ${bodyCls}">${body}</div>
    ${foot ? `<div class="p-foot">${foot}</div>` : ''}
  </section>`;
}

export function kpi(label, value, sub = '', opts = {}) {
  const { tone = '', spark = '', cls = '' } = opts;
  return `<div class="panel kpi ${cls}">
    <div class="kpi-label">${esc(label)}</div>
    <div class="kpi-value ${tone}">${value}</div>
    <div class="kpi-sub">${sub}</div>
    ${spark ? `<canvas class="spark" id="${spark}"></canvas>` : ''}
  </div>`;
}

export function sectionLabel(text, right = '') {
  return `<div class="section-label"><span>${esc(text)}</span>${right ? `<span>${right}</span>` : ''}</div>`;
}

export function statusTag(status) {
  const s = String(status || '').toLowerCase();
  const tone = ['up', 'online', 'active', 'established', 'announced', 'secure', 'valid', 'ok'].includes(s) ? 'green'
    : ['degraded', 'warn', 'power', 'mitigating', 'pending', 'planned', 'warning', 'insecure'].includes(s) ? 'amber'
      : ['down', 'offline', 'failed', 'crit', 'critical', 'bogus', 'invalid', 'withdrawn', 'expired', 'churned'].includes(s) ? 'red'
        : 'cyan';
  return `<span class="badge ${tone}"><span class="dot"></span>${esc(status)}</span>`;
}

export function statusDot(status) {
  const s = String(status || '').toLowerCase();
  const cls = ['up', 'online', 'active', 'established', 'announced', 'ok'].includes(s) ? ''
    : ['degraded', 'warn', 'power', 'pending', 'planned'].includes(s) ? 'warn' : 'bad';
  return `<span class="status-dot ${cls}"></span>`;
}

export function meterBar(value, max, label = '', tone = '') {
  const p = max > 0 ? Math.min(1, value / max) : 0;
  const cls = tone || (p > 0.9 ? 'bad' : p > 0.75 ? 'warn' : '');
  return `<div class="meter-row"><div class="meter"><i class="${cls}" style="width:${(p * 100).toFixed(1)}%"></i></div><span class="val">${label || fmtPct(p, 0)}</span></div>`;
}

export function emptyState(title, desc = '', actionHtml = '') {
  return `<div class="empty"><b>${esc(title)}</b>${esc(desc)}${actionHtml ? `<div>${actionHtml}</div>` : ''}</div>`;
}

export function selectOptions(items, selected, placeholder = null) {
  const rows = (items || []).map(i => {
    const value = i.value ?? i.id ?? i;
    const label = i.label ?? i.name ?? i;
    return { value, label, disabled: !!i.disabled };
  });
  return `${placeholder ? `<option value="">${esc(placeholder)}</option>` : ''}${rows.map(i => `<option value="${esc(i.value)}" ${String(i.value) === String(selected) ? 'selected' : ''} ${i.disabled ? 'disabled' : ''}>${esc(i.label)}</option>`).join('')}`;
}

export function siteOptions(selected) {
  return selectOptions(S.sites.map(s => ({ value: s.id, label: `${s.name} · ${s.city.toUpperCase()}` })), selected);
}

export function kpiDelta(v) {
  return `<span class="${v >= 0 ? 'c-teal' : 'c-red'}">${v >= 0 ? '+' : ''}${fmtMoney(v)}</span>`;
}

export function featureChip(id, meta) {
  const on = meta.on;
  return `<span class="chip ${on ? 'chip-on' : ''}">${esc(meta.name || id)}</span>`;
}

export function timeSpan(t) {
  return `${fmtDate(t)} ${fmtTime(t)}`;
}

export function divisible(n, d) { return d ? n / d : 0; }
