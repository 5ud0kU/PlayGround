/* Lightweight canvas charts tuned for the NOC theme. */
export function prep(canvas, height) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
  const h = height || canvas.clientHeight || 120;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function sparkline(canvas, values, color = '#3fdcff', height = 34) {
  if (!canvas || !values?.length) return;
  const { ctx, w, h } = prep(canvas, height);
  const min = Math.min(...values), max = Math.max(...values);
  const range = max - min || 1;
  const pts = values.map((v, i) => [i / (values.length - 1) * w, h - 3 - (v - min) / range * (h - 8)]);
  ctx.beginPath();
  pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, color + '38'); g.addColorStop(1, color + '00');
  ctx.fillStyle = g; ctx.fill();
}

export function lineChart(canvas, series, opts = {}) {
  if (!canvas) return;
  const height = opts.height || 150;
  const { ctx, w, h } = prep(canvas, height);
  const padL = 42, padR = 10, padT = 12, padB = 20;
  const all = series.flatMap(s => s.values || []);
  if (!all.length) {
    ctx.fillStyle = '#4d647a'; ctx.font = '10px "IBM Plex Mono"';
    ctx.fillText('NO DATA', w / 2 - 24, h / 2); return;
  }
  let min = opts.min != null ? opts.min : Math.min(...all);
  let max = opts.max != null ? opts.max : Math.max(...all);
  if (max === min) max = min + 1;
  if (opts.zero) min = 0;
  const pad = (max - min) * 0.08;
  min -= opts.zero ? 0 : pad; max += pad;
  const X = i => padL + i / Math.max(1, (series[0].values.length - 1)) * (w - padL - padR);
  const Y = v => padT + (1 - (v - min) / (max - min)) * (h - padT - padB);

  /* grid */
  ctx.strokeStyle = 'rgba(36,58,82,.55)';
  ctx.fillStyle = '#4d647a';
  ctx.font = '8px "IBM Plex Mono"';
  ctx.lineWidth = 1;
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const y = padT + i / ticks * (h - padT - padB);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    const v = max - i / ticks * (max - min);
    ctx.fillText(opts.yFormat ? opts.yFormat(v) : compact(v), 4, y + 3);
  }
  if (opts.xLabels) {
    const step = Math.ceil(opts.xLabels.length / 6);
    opts.xLabels.forEach((lbl, i) => {
      if (i % step) return;
      const x = padL + i / Math.max(1, opts.xLabels.length - 1) * (w - padL - padR);
      ctx.fillText(lbl, x - 8, h - 5);
    });
  }
  for (const s of series) {
    if (!s.values?.length) continue;
    ctx.beginPath();
    s.values.forEach((v, i) => { const x = X(i), y = Y(v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.5; ctx.stroke();
    if (s.fill) {
      ctx.lineTo(X(s.values.length - 1), h - padB); ctx.lineTo(padL, h - padB); ctx.closePath();
      const g = ctx.createLinearGradient(0, padT, 0, h - padB);
      g.addColorStop(0, s.color + '30'); g.addColorStop(1, s.color + '00');
      ctx.fillStyle = g; ctx.fill();
    }
  }
  /* last point */
  for (const s of series) {
    if (!s.values?.length || s.dot === false) continue;
    const x = X(s.values.length - 1), y = Y(s.values[s.values.length - 1]);
    ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fillStyle = s.color; ctx.fill();
  }
}

export function barChart(canvas, values, labels, opts = {}) {
  if (!canvas) return;
  const height = opts.height || 120;
  const { ctx, w, h } = prep(canvas, height);
  const padL = 4, padR = 4, padT = 8, padB = 18;
  const max = Math.max(...values, 1);
  const bw = (w - padL - padR) / values.length;
  values.forEach((v, i) => {
    const bh = (v / max) * (h - padT - padB);
    const x = padL + i * bw + bw * 0.18;
    const col = opts.colorFn ? opts.colorFn(v, i) : (opts.color || '#3fdcff');
    ctx.fillStyle = col;
    ctx.fillRect(x, h - padB - bh, bw * 0.64, bh);
  });
  ctx.fillStyle = '#4d647a'; ctx.font = '8px "IBM Plex Mono"';
  if (labels) labels.forEach((l, i) => { if (i % Math.ceil(labels.length / 8) === 0) ctx.fillText(l, padL + i * bw + 2, h - 5); });
}

export function donut(canvas, segments, size = 120, thickness = 9) {
  if (!canvas) return;
  const { ctx, w, h } = prep(canvas, size);
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - thickness / 2 - 2;
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  let a0 = -Math.PI / 2;
  for (const s of segments) {
    const a1 = a0 + s.value / total * Math.PI * 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1);
    ctx.strokeStyle = s.color; ctx.lineWidth = thickness; ctx.stroke();
    a0 = a1;
  }
}

function compact(v) {
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(1) + 'B';
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (Math.abs(v) >= 1000) return (v / 1000).toFixed(0) + 'k';
  if (Math.abs(v) >= 10) return v.toFixed(0);
  return v.toFixed(1);
}
