/* Formatting helpers, icons and SVG charts. No dependencies. */
const U = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const ICONS = {
    overview: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    prints: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
    advanced: "M4 6h16M4 12h16M4 18h10",
    camera: "M3 8h3l2-3h8l2 3h3v11H3zM12 17a4 4 0 100-8 4 4 0 000 8z",
    trophy: "M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3M12 14v4M8 20h8",
    bars: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
    cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    spool: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 9a3 3 0 100 6 3 3 0 000-6z",
    list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
    fan: "M12 12m-1.5 0a1.5 1.5 0 103 0 1.5 1.5 0 10-3 0M12 10.5C12 5 15 3 17 4c2 1 1 5-5 6.5M13.5 12c5.5 0 7.5 3 6.5 5-1 2-5 1-6.5-5M12 13.5c0 5.5-3 7.5-5 6.5-2-1-1-5 5-6.5M10.5 12C5 12 3 9 4 7c1-2 5-1 6.5 5",
    therm: "M14 14.8V5a2 2 0 10-4 0v9.8a4 4 0 104 0z",
    grid: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18",
    mesh: "M3 14c3-6 6 2 9-3s6 2 9-3M3 20h18",
    file: "M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6",
    act: "M3 12h4l3-8 4 16 3-8h4",
    box: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
    film: "M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4",
    folder: "M3 6h6l2 2h10v11H3z",
    code: "M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14",
    rec: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z",
    clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2",
    flame: "M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z",
    check: "M12 3a9 9 0 100 18 9 9 0 000-18zM8 12l3 3 5-6",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
    plate: "M3 15h18v4H3zM6 15V9h12v6",
    gauge: "M12 14l4-4M3 15a9 9 0 0118 0",
    bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
    coin: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v10M9 9.5c0-1 1-1.5 3-1.5s3 .5 3 1.5-1 1.5-3 1.5-3 .5-3 1.5 1 1.5 3 1.5 3-.5 3-1.5",
    sun: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
    moon: "M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z",
    back: "M19 12H5M11 6l-6 6 6 6",
    play: "M8 5l11 7-11 7z",
    plus: "M12 5v14M5 12h14",
    edit: "M4 20h4l10-10-4-4L4 16zM13 7l4 4",
    settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4",
    printer: "M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z",
    logout: "M9 4H5v16h4M16 8l4 4-4 4M20 12H9",
    user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6",
    lock: "M5 11h14v10H5zM8 11V7a4 4 0 018 0v4",
    spools: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21",
    scale: "M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 006 0zM19 7l-3 7a3 3 0 006 0z",
    tag: "M3 12V4h8l10 10-8 8zM7.5 8.5v.01",
    swap: "M7 7h13l-4-4M17 17H4l4 4",
    archive: "M3 5h18v4H3zM5 9v10h14V9M10 13h4",
    unload: "M4 12h12M12 6l6 6-6 6M20 4v16",
    warn: "M12 4l9 16H3zM12 10v4M12 17.5v.01",
    info: "M12 8v.01M11 12h1v5h1M12 3a9 9 0 100 18 9 9 0 000-18z",
    chev: "M6 9l6 6 6-6",
    trend: "M3 17l6-6 4 4 8-9",
    x: "M6 6l12 12M18 6L6 18",
  };
  const icon = (name, size = 18, sw = 1.8) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ""}"/></svg>`;
  const ib = (name, cls = "") => `<span class="ib ${cls}">${icon(name)}</span>`;
  const h2 = (name, text, cls = "") => `<h2 class="h2">${ib(name, cls)}${esc(text)}</h2>`;

  // ---- formatting
  const num = (v, d = 1) => (v == null || Number.isNaN(v) ? "–" : Number(v).toFixed(d));
  const dur = (s) => {
    s = Math.max(0, Math.round(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m) return `${m}m`;
    return `${s}s`;
  };
  const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = (ts) => new Date(ts * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
  const when = (ts) => {
    if (!ts) return "";
    const d = new Date(ts * 1000), now = new Date();
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const diff = Math.round((b - a) / 86400000);
    if (diff === 0) return `Today, ${hhmm(ts)}`;
    if (diff === 1) return `Yesterday, ${hhmm(ts)}`;
    return `${day(ts)}, ${hhmm(ts)}`;
  };
  const grams = (g) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${num(g, 1)} g`);
  const mb = (bytes) => (bytes == null ? "–" : `${(bytes / 1048576).toFixed(2)} MB`);
  const theme = () => document.documentElement.dataset.theme || "light";
  const thumbUrl = (p, pid) => (p ? `/api/thumb?path=${encodeURIComponent(p)}${pid ? `&printer=${pid}` : ""}` : "");

  const MAT_COLORS = { PETG: "var(--acc)", PLA: "var(--cyan)", ABS: "var(--blue)", PA: "var(--amb)", "PA-CF": "var(--amb)", PAHT: "var(--amb)", TPU: "var(--pink)" };
  const matColor = (m) => MAT_COLORS[m] || MAT_COLORS[(m || "").split("-")[0]] || "var(--mut)";
  const STATUS = {
    success: ["success", "✅", "Success"], failed: ["failed", "❌", "Failed"],
    cancelled: ["cancelled", "⏹️", "Cancelled"], printing: ["printing", "🔥", "Printing"],
  };
  const chip = (group) => { const [c, e, t] = STATUS[group] || STATUS.failed; return `<span class="chip ${c}">${e} ${t}</span>`; };

  // ---- charts
  const niceMax = (v) => {
    if (v <= 0) return 100;
    const steps = [10, 20, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000];
    return steps.find((s) => s >= v * 1.05) || Math.ceil(v / 1000) * 1000;
  };

  // small drawing helpers
  let uidN = 0;
  const uid = (p) => `${p}${++uidN}`;
  const clamp01 = (x) => Math.min(1, Math.max(0, x || 0));
  const polar = (cx, cy, r, deg) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const arcPath = (cx, cy, r, a0, a1) => {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const hex3 = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const rampAt = (stops, t) => {
    t = clamp01(t);
    const n = stops.length - 1, i = Math.min(Math.floor(t * n), n - 1), u = t * n - i;
    const a = hex3(stops[i]), b = hex3(stops[i + 1]);
    return "#" + a.map((v, k) => Math.round(v + (b[k] - v) * u).toString(16).padStart(2, "0")).join("");
  };
  const RAMPS = {
    heat: ["#12B5A2", "#43D9C5", "#F5C451", "#FF9A55", "#FF6A1A", "#E5383B"],
    cool: ["#12B5A2", "#43D9C5", "#6FE3F0"],
    speed: ["#4361EE", "#6C8BFF", "#43D9C5"],
    orange: ["#FFB070", "#FF7A2F", "#FF5A12"],
  };
  // a smooth curve through the points that never overshoots between two of them
  const smoothPath = (pts) => {
    if (!pts.length) return "";
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const lo = Math.min(p1[1], p2[1]), hi = Math.max(p1[1], p2[1]);
      const cy1 = Math.max(lo, Math.min(hi, p1[1] + (p2[1] - p0[1]) / 6)), cy2 = Math.max(lo, Math.min(hi, p2[1] - (p3[1] - p1[1]) / 6));
      d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${cy1.toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${cy2.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  };

  function spark(vals, color) {
    const nums = vals.filter((x) => x != null);
    if (nums.length < 2) return '<div style="height:48px"></div>';
    const n = vals.length, mx = Math.max(...nums), mn = Math.min(...nums), W = 240, H = 46;
    const pts = [];
    vals.forEach((x, i) => { if (x != null) pts.push([2 + (i * (W - 4)) / (n - 1), H - 8 - ((x - mn) / (mx - mn || 1)) * (H - 18)]); });
    const line = smoothPath(pts), id = uid("sp"), last = pts[pts.length - 1];
    return `<div style="position:relative;margin-top:8px"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="46" aria-hidden="true" style="display:block"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${line}L${last[0].toFixed(1)} ${H}L${pts[0][0].toFixed(1)} ${H}Z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg><i class="sdot" style="left:${((last[0] / W) * 100).toFixed(1)}%;top:${((last[1] / H) * 100).toFixed(1)}%;background:${color}"></i></div>`;
  }

  function areaChart(values, dates) {
    const n = values.length;
    const peak = Math.max(...values, 0);
    const mx = niceMax(peak);
    const Y = (v) => 189 - (v / mx) * 189;
    const pts = values.map((v, i) => [n > 1 ? (i * 640) / (n - 1) : 0, Y(v)]);
    const line = smoothPath(pts), id = uid("ar"), lg = uid("al");
    const peakI = values.indexOf(peak);
    const peakX = n > 1 ? (peakI / (n - 1)) * 100 : 0, peakY = Y(peak);
    const lastY = (values[n - 1] / mx) * 189;
    const avg = n ? values.reduce((a, b) => a + b, 0) / n : 0;
    const ticks = [mx, (mx * 2) / 3, mx / 3, 0].map((t) => Math.round(t));
    const d0 = dates[0], d1 = dates[n - 1], dm = dates[Math.floor(n / 2)];
    const fd = (s) => new Date(s + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
    return `<div style="display:flex;gap:10px">
      <div class="mono muted" style="display:flex;flex-direction:column;justify-content:space-between;height:190px;font-size:11px;text-align:right">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
        <div style="position:relative;height:190px">
          <svg viewBox="0 0 640 190" preserveAspectRatio="none" width="100%" height="190" style="display:block" role="img" aria-label="Filament extruded per day">
            <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A2F" stop-opacity=".42"/><stop offset=".7" stop-color="#FF7A2F" stop-opacity=".07"/><stop offset="1" stop-color="#FF7A2F" stop-opacity="0"/></linearGradient><linearGradient id="${lg}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFB070"/><stop offset="1" stop-color="#FF5A12"/></linearGradient></defs>
            <g stroke="var(--line)" stroke-width="1" stroke-dasharray="3 5" vector-effect="non-scaling-stroke"><line x1="0" y1="0" x2="640" y2="0"/><line x1="0" y1="63" x2="640" y2="63"/><line x1="0" y1="127" x2="640" y2="127"/></g>
            <line x1="0" y1="189" x2="640" y2="189" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/>
            <path d="${line}L${pts[n - 1] ? pts[n - 1][0] : 0} 190L0 190Z" fill="url(#${id})"/>
            ${peak > 0 ? `<line x1="0" y1="${Y(avg).toFixed(1)}" x2="640" y2="${Y(avg).toFixed(1)}" stroke="var(--cyan)" stroke-width="1.4" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/>` : ""}
            <path d="${line}" fill="none" stroke="url(#${lg})" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 3px 5px rgba(255,106,26,.45))"/>
          </svg>
          ${peak > 0 ? `<div class="mono" style="position:absolute;left:${peakX}%;top:${Math.max(0, peakY - 44).toFixed(0)}px;transform:translateX(${peakX > 78 ? "-88%" : "-50%"});white-space:nowrap;padding:5px 10px;border-radius:8px;background:var(--text);color:var(--card);font-size:11px;z-index:2">${Math.round(peak)} g · ${fd(dates[peakI])}</div>
          <i style="position:absolute;left:${peakX}%;top:${peakY.toFixed(0)}px;bottom:0;border-left:1px dashed var(--mut);opacity:.7"></i>
          <i style="position:absolute;left:${peakX}%;top:${peakY.toFixed(0)}px;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;border-radius:50%;background:var(--card);border:3px solid #FF5A12"></i>
          <span class="mono" style="position:absolute;left:6px;top:${Math.max(0, Y(avg) - 18).toFixed(0)}px;font-size:10px;color:var(--cyant)">average ${Math.round(avg)} g/day</span>` : ""}
          <div style="position:absolute;right:0;bottom:${lastY}px;width:22px;height:22px;margin:0 -11px -11px 0;border-radius:50%;background:rgba(255,122,47,.2)"></div>
          <div style="position:absolute;right:0;bottom:${lastY}px;width:10px;height:10px;margin:0 -5px -5px 0;border-radius:50%;background:var(--card);border:3px solid #FF5A12"></div>
        </div>
        <div class="mono muted" style="display:flex;justify-content:space-between;font-size:11px"><span>${fd(d0)}</span><span>${fd(dm)}</span><span>${fd(d1)}</span></div>
      </div></div>`;
  }

  function donut(mats) {
    const total = mats.reduce((a, m) => a + m.grams, 0);
    const cx = 80, cy = 80, r = 56, gap = mats.length > 1 ? 7 : 0;
    let a = -90;
    const segs = mats.map((m) => {
      const span = total ? (360 * m.grams) / total : 0;
      const sweep = Math.max(span - gap, 0.5);
      const col = matColor(m.name);
      const path = span >= 359.9 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="18"/>` : `<path d="${arcPath(cx, cy, r, a + gap / 2, a + gap / 2 + sweep)}" fill="none" stroke="${col}" stroke-width="18" stroke-linecap="round"/>`;
      a += span;
      return path;
    }).join("");
    const label = total >= 1000 ? [(total / 1000).toFixed(2), "kg total"] : [Math.round(total), "g total"];
    return `<div style="position:relative;width:160px;height:160px;flex:0 0 160px">
      <svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label="Filament by material"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="18"/><g style="filter:drop-shadow(0 4px 6px rgba(0,0,0,.14))">${segs}</g><circle cx="${cx}" cy="${cy}" r="39" fill="var(--card2)" opacity=".7"/></svg>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="mono" style="font-size:24px;font-weight:500">${label[0]}</div><div class="muted" style="font-size:11px">${label[1]}</div></div></div>`;
  }

  // o: { display, unit, frac 0..1, ramp, label, icon, iconColor, pill, tone, target 0..1|null, off, sub }
  function gauge(o) {
    const cx = 90, cy = 86, r = 62, s = 135, e = 405;
    const frac = clamp01(o.frac), ramp = RAMPS[o.ramp] || RAMPS.heat, off = !!o.off;
    const face = uid("gf");
    let g = `<defs><radialGradient id="${face}" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="var(--card)"/><stop offset="1" stop-color="var(--card2)"/></radialGradient></defs>
      <circle cx="${cx}" cy="${cy}" r="49" fill="url(#${face})" stroke="var(--line)" stroke-width="1"/><circle cx="${cx}" cy="${cy}" r="43" fill="none" stroke="var(--line)" stroke-width="1" stroke-dasharray="1.5 4" opacity=".8"/>`;
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const t = i / N, ang = s + (e - s) * t, major = i % 5 === 0;
      const [x0, y0] = polar(cx, cy, major ? 73 : 75, ang), [x1, y1] = polar(cx, cy, 80, ang);
      const lit = t <= frac && !off;
      g += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${lit ? rampAt(ramp, t) : "var(--line)"}" stroke-width="${major ? 2.2 : 1.4}" stroke-linecap="round" opacity="${major ? 1 : 0.75}"/>`;
    }
    g += `<path d="${arcPath(cx, cy, r, s, e)}" fill="none" stroke="var(--line)" stroke-width="12" stroke-linecap="round"/>`;
    if (frac > 0.004 && !off) {
      const aEnd = s + (e - s) * frac, segs = Math.max(2, Math.round(54 * frac));
      let paths = "";
      for (let i = 0; i < segs; i++) {
        const a0 = s + ((aEnd - s) * i) / segs, a1 = Math.min(s + ((aEnd - s) * (i + 1)) / segs + 0.6, aEnd);
        paths += `<path d="${arcPath(cx, cy, r, a0, a1)}" fill="none" stroke="${rampAt(ramp, (a0 - s) / (e - s))}" stroke-width="12"/>`;
      }
      const c0 = rampAt(ramp, 0), c1 = rampAt(ramp, frac), [x0, y0] = polar(cx, cy, r, s), [x1, y1] = polar(cx, cy, r, aEnd);
      paths += `<circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="6" fill="${c0}"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="6" fill="${c1}"/>`;
      g += `<g style="filter:drop-shadow(0 0 5px ${c1}99)">${paths}</g><path d="${arcPath(cx, cy, r - 3.5, s + 2, Math.max(s + 2.5, aEnd - 2))}" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2" stroke-linecap="round"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="9" fill="var(--card)" stroke="${c1}" stroke-width="4"/>`;
    }
    if (o.target != null) {
      const ta = s + (e - s) * clamp01(o.target), [ix, iy] = polar(cx, cy, r - 12, ta), [ox, oy] = polar(cx, cy, r + 12, ta);
      g += `<line x1="${ix.toFixed(1)}" y1="${iy.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/><circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="3.2" fill="var(--text)"/>`;
    }
    return `<div class="gauge"><div class="g"><svg viewBox="0 0 180 168" width="100%" role="img" aria-label="${esc(o.label)} ${esc(o.display)}${esc(o.unit || "")}, ${esc(o.pill || "")}" style="display:block">${g}</svg>
      <div class="gc"><div class="gv mono${off ? " off" : ""}">${esc(o.display)}<span class="gu">${esc(o.unit || "")}</span></div><div class="gs">${esc(o.sub || "")}</div></div></div>
      <div class="gl"><span style="display:inline-flex;color:${o.iconColor || "var(--acc)"}">${icon(o.icon, 16, 2)}</span>${esc(o.label)}</div>
      ${o.pill ? `<span class="gpill ${o.tone || "cool"}">${esc(o.pill)}</span>` : ""}</div>`;
  }

  function ring(pct, sub, size = 150) {
    pct = Math.min(Math.max(pct || 0, 0), 100);
    const cx = size / 2, cy = size / 2, r = size / 2 - 22, s = -90, aEnd = s + (360 * pct) / 100;
    let g = "";
    for (let i = 0; i < 36; i++) {
      const ang = s + (360 * i) / 36, major = i % 3 === 0;
      const [x0, y0] = polar(cx, cy, major ? r + 14 : r + 15, ang), [x1, y1] = polar(cx, cy, r + 19, ang);
      g += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${i / 36 < pct / 100 ? rampAt(RAMPS.orange, i / 36) : "var(--line)"}" stroke-width="${major ? 2.2 : 1.4}" stroke-linecap="round"/>`;
    }
    g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="14"/>`;
    const segs = Math.round((60 * pct) / 100);
    if (segs > 0) {
      let paths = "";
      for (let i = 0; i < segs; i++) {
        const a0 = s + ((aEnd - s) * i) / segs, a1 = Math.min(s + ((aEnd - s) * (i + 1)) / segs + 0.6, aEnd);
        paths += `<path d="${arcPath(cx, cy, r, a0, a1)}" fill="none" stroke="${rampAt(RAMPS.orange, ((a0 - s) / 360 / (pct / 100)) * 0.9)}" stroke-width="14"/>`;
      }
      const [x0, y0] = polar(cx, cy, r, s), [x1, y1] = polar(cx, cy, r, aEnd);
      paths += `<circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="7" fill="${RAMPS.orange[0]}"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="7" fill="${RAMPS.orange[2]}"/>`;
      g += `<g style="filter:drop-shadow(0 0 6px #FF6A1A88)">${paths}</g><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="10.5" fill="var(--card)" stroke="#FF6A1A" stroke-width="4.5"/>`;
    }
    return `<div style="position:relative;width:${size}px;height:${size}px;flex:0 0 ${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${Math.round(pct)} percent complete">${g}</svg>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="mono" style="font-size:${Math.round(size * 0.21)}px;font-weight:500;line-height:1">${Math.round(pct)}<span style="font-size:${Math.round(size * 0.095)}px;color:var(--mut)">%</span></div><div class="muted" style="font-size:11px;margin-top:4px;text-align:center;line-height:1.35">done${sub ? `<br>${esc(sub)}` : ""}</div></div></div>`;
  }

  const HEAT_COLORS = ["var(--heat0)", "#FFD9BD", "#FFB27D", "#FF7F36", "#E8470C"];
  function heatmap(cells) {
    const dows = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div class="muted" style="text-align:center;font-size:11px">${d}</div>`).join("");
    let todayI = -1;
    cells.forEach((c, i) => { if (!c.future) todayI = i; });
    const body = cells.map((c, i) => {
      if (c.future) return `<i style="background:transparent;border:1.5px dashed var(--line)" title="${c.date}"></i>`;
      const h = c.hours, lvl = h <= 0 ? 0 : h <= 1 ? 1 : h <= 3 ? 2 : h <= 6 ? 3 : 4;
      const extra = i === todayI ? "box-shadow:0 0 0 2px var(--card),0 0 0 4px var(--text);" : lvl === 4 ? "box-shadow:0 3px 8px rgba(232,71,12,.35);" : "";
      return `<i style="background:${HEAT_COLORS[lvl]};${extra}" title="${c.date}: ${h.toFixed(1)} h"></i>`;
    }).join("");
    return `<div class="heat" role="img" aria-label="Print hours per day">${dows}${body}</div>
      <div class="muted" style="display:flex;align-items:center;gap:8px;font-size:11px;margin-top:14px">Less<span style="width:110px;height:10px;border-radius:5px;background:linear-gradient(90deg,var(--heat0),#FFD9BD,#FFB27D,#FF7F36,#E8470C)"></span>More<span style="margin-left:auto;display:flex;align-items:center;gap:6px"><i style="width:12px;height:12px;border-radius:4px;background:var(--heat0);box-shadow:0 0 0 2px var(--card),0 0 0 3.5px var(--text)"></i>today</span></div>`;
  }

  // temperature curves with target lines and a hover read-out
  const TC = {};
  function tempChart(samples) {
    if (samples.length < 2) return "";
    const W = 640, H = 240, L = 40, R = 10, T = 14, B = 28;
    const tmax = samples[samples.length - 1].t || 1;
    const top = niceMax(Math.max(...samples.map((s) => Math.max(s.nozzle || 0, s.bed || 0, s.chamber || 0, s.nozzle_target || 0, s.bed_target || 0)), 50));
    const X = (t) => L + (t / tmax) * (W - L - R), Y = (v) => T + (H - T - B) * (1 - v / top);
    const tl = (t) => { const m = Math.round(t / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
    const grid = [0, 1 / 3, 2 / 3, 1].map((f) => `<line x1="${L}" y1="${Y(top * f).toFixed(1)}" x2="${W - R}" y2="${Y(top * f).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 5"/><text x="${L - 8}" y="${(Y(top * f) + 4).toFixed(1)}" text-anchor="end" fill="var(--mut)" font-size="10" font-family="monospace">${Math.round(top * f)}°</text>`).join("");
    const xs = [0, 1 / 3, 2 / 3, 1].map((f, i) => `<text x="${(X(tmax * f) - (i === 3 ? 4 : 0)).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === 3 ? "end" : "middle"}" fill="var(--mut)" font-size="10" font-family="monospace">${tl(tmax * f)}</text>`).join("");
    const lastTarget = (key) => { const v = samples.map((s) => s[key]).filter((x) => x > 0); return v.length ? v[v.length - 1] : 0; };
    const mk = (key, color, tkey) => {
      const P = samples.filter((s) => s[key] != null).map((s) => [X(s.t), Y(s[key])]);
      if (P.length < 2) return "";
      const id = uid("tc"), d = smoothPath(P), tgt = tkey ? lastTarget(tkey) : 0;
      return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${P[P.length - 1][0].toFixed(1)} ${Y(0).toFixed(1)}L${P[0][0].toFixed(1)} ${Y(0).toFixed(1)}Z" fill="url(#${id})"/>${tgt ? `<line x1="${L}" x2="${W - R}" y1="${Y(tgt).toFixed(1)}" y2="${Y(tgt).toFixed(1)}" stroke="${color}" stroke-width="1.2" stroke-dasharray="2 5" opacity=".8"/>` : ""}<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" style="filter:drop-shadow(0 2px 4px ${color}66)"/><circle cx="${P[P.length - 1][0].toFixed(1)}" cy="${P[P.length - 1][1].toFixed(1)}" r="4.5" fill="var(--card)" stroke="${color}" stroke-width="2.6"/>`;
    };
    // when the nozzle first reached its target
    let reached = "";
    const hot = samples.find((s) => s.nozzle_target > 0 && s.nozzle != null && s.nozzle >= s.nozzle_target - 2);
    if (hot) {
      const rx = X(hot.t), ry = Y(hot.nozzle), bx = Math.min(rx + 10, W - R - 132);
      reached = `<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="5" fill="var(--card)" stroke="#FF7A2F" stroke-width="2.6"/><g transform="translate(${bx.toFixed(1)},${Math.max(2, ry - 32).toFixed(1)})"><rect width="128" height="22" rx="7" fill="var(--card2)" stroke="var(--line)"/><text x="64" y="15" text-anchor="middle" font-size="10" font-family="monospace" fill="var(--text)">target reached ${tl(hot.t)}</text></g>`;
    }
    const id = uid("tcx");
    TC[id] = { samples, W, H, L, R, T, B, tmax, top, tl };
    return `<div class="tc" data-tc="${id}" style="position:relative;touch-action:pan-y"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Temperatures during the print" style="display:block">${grid}${xs}${mk("nozzle", "#FF7A2F", "nozzle_target")}${mk("bed", "#12B5A2", "bed_target")}${mk("chamber", "#6B7FF0", null)}${reached}
      <g class="tcx" style="display:none"><line y1="${T}" y2="${H - B}" stroke="var(--mut)" stroke-dasharray="3 4"/><circle class="tcd0" r="4.5" fill="var(--card)" stroke="#FF7A2F" stroke-width="2.6"/><circle class="tcd1" r="4.5" fill="var(--card)" stroke="#12B5A2" stroke-width="2.6"/><circle class="tcd2" r="4.5" fill="var(--card)" stroke="#6B7FF0" stroke-width="2.6"/></g></svg><div class="tctip" hidden></div></div>`;
  }
  let tcActive = null;
  const tcHide = () => { if (tcActive) { const x = tcActive.querySelector(".tcx"), t = tcActive.querySelector(".tctip"); if (x) x.style.display = "none"; if (t) t.hidden = true; tcActive = null; } };
  document.addEventListener("pointermove", (ev) => {
    const el = ev.target.closest && ev.target.closest("[data-tc]");
    if (!el) return tcHide();
    const c = TC[el.dataset.tc];
    if (!c) return;
    if (tcActive && tcActive !== el) tcHide();
    const svg = el.querySelector("svg"), box = svg.getBoundingClientRect();
    const xv = ((ev.clientX - box.left) / box.width) * c.W;
    if (xv < c.L || xv > c.W - c.R) return tcHide();
    const t = ((xv - c.L) / (c.W - c.L - c.R)) * c.tmax;
    let best = c.samples[0];
    for (const s of c.samples) if (Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
    const bx = c.L + (best.t / c.tmax) * (c.W - c.L - c.R), Y = (v) => c.T + (c.H - c.T - c.B) * (1 - v / c.top);
    const cross = el.querySelector(".tcx");
    cross.style.display = "";
    const ln = cross.querySelector("line");
    ln.setAttribute("x1", bx); ln.setAttribute("x2", bx);
    ["nozzle", "bed", "chamber"].forEach((k, i) => {
      const dot = cross.querySelector(`.tcd${i}`);
      if (best[k] == null) { dot.style.display = "none"; } else { dot.style.display = ""; dot.setAttribute("cx", bx); dot.setAttribute("cy", Y(best[k])); }
    });
    const tip = el.querySelector(".tctip");
    const f = (v) => (v == null ? "–" : `${Math.round(v)}°`);
    tip.innerHTML = `<div style="opacity:.7">${c.tl(best.t)}</div><div style="color:#FFB070">nozzle ${f(best.nozzle)}</div><div style="color:#43D9C5">bed ${f(best.bed)}</div>${best.chamber != null ? `<div style="color:#8AA4FF">chamber ${f(best.chamber)}</div>` : ""}`;
    tip.hidden = false;
    const px = ((bx / c.W) * box.width);
    tip.style.left = `${px > box.width * 0.6 ? px - tip.offsetWidth - 12 : px + 12}px`;
    tip.style.top = "18px";
    tcActive = el;
  });
  document.documentElement.addEventListener("mouseleave", tcHide);

  // vertical bars, one per layer range
  function columns(ranges) {
    const val = (r) => r.grams != null ? r.grams : r.mm;
    const mx = Math.max(...ranges.map(val), 1);
    const fmt = (r) => (r.grams != null ? `${num(r.grams)} g` : `${num(r.mm / 1000, 2)} m`);
    return `<div class="cols" role="img" aria-label="Filament per layer range">${ranges.map((r) => `<div class="col"><span class="mono" style="font-size:12px">${fmt(r)}</span><i style="height:${Math.max(6, (val(r) / mx) * 170).toFixed(0)}px"></i><span class="mono muted" style="font-size:10px">${esc(String(r.label).replace(/^Layers\s*/i, ""))}</span></div>`).join("")}</div><div class="muted" style="font-size:12px;text-align:center">layer ranges</div>`;
  }

  // a fan as a small ring with a propeller in the middle
  function fanRing(p, name, right) {
    const cx = 32, cy = 32, r = 25, on = p > 0, col = on ? "#12B5A2" : "var(--mut)";
    const blades = [0, 120, 240].map((a) => `<ellipse cx="12" cy="6.6" rx="2.7" ry="4.6" transform="rotate(${a} 12 12)"/>`).join("");
    const arcEl = on ? `<path d="${arcPath(cx, cy, r, -90, p >= 100 ? 269.9 : -90 + (360 * p) / 100)}" fill="none" stroke="#12B5A2" stroke-width="6" stroke-linecap="round" style="filter:drop-shadow(0 0 3px #12B5A299)"/>` : "";
    return `<div style="display:flex;align-items:center;gap:12px;min-width:0"><div style="position:relative;width:64px;height:64px;flex:0 0 64px"><svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="6"/>${arcEl}</svg><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${col}"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">${blades}<circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg></div></div><div style="min-width:0"><div style="font-weight:600;overflow-wrap:anywhere">${esc(name)}</div><div class="mono muted" style="font-size:12px">${right}</div></div></div>`;
  }

  function meshColor(t) {
    const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
    if (theme() === "dark") return t < 0.5 ? `hsl(215 ${Math.round(70 - 58 * u)}% ${Math.round(52 - 34 * u)}%)` : `hsl(24 ${Math.round(20 + 70 * u)}% ${Math.round(18 + 37 * u)}%)`;
    return t < 0.5 ? `hsl(215 62% ${Math.round(42 + u * 46)}%)` : `hsl(24 88% ${Math.round(88 - u * 38)}%)`;
  }
  function meshLegend() {
    return theme() === "dark" ? "linear-gradient(90deg,hsl(215 70% 52%),hsl(215 12% 18%),hsl(24 90% 55%))" : "linear-gradient(90deg,hsl(215 62% 42%),hsl(215 30% 88%),hsl(24 88% 50%))";
  }
  function meshMap(matrix) {
    const flat = matrix.flat();
    const lo = Math.min(...flat), hi = Math.max(...flat);
    const cols = matrix[0].length;
    const cells = matrix.slice().reverse().map((row) => row.map((v) => `<i style="background:${meshColor(hi === lo ? 0.5 : (v - lo) / (hi - lo))}" title="${v.toFixed(3)} mm"></i>`).join("")).join("");
    return { html: `<div class="mesh" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cells}</div>`, lo, hi };
  }

  function bedMap(adv) {
    const min = adv.bed.min || [0, 0], max = adv.bed.max || [326, 340];
    const W = max[0], H = max[1];
    const fy = (y) => (H - y).toFixed(1);
    const mesh = adv.bed_mesh;
    const probe = mesh && mesh.min && mesh.max ? `<rect x="${mesh.min[0]}" y="${fy(mesh.max[1])}" width="${mesh.max[0] - mesh.min[0]}" height="${mesh.max[1] - mesh.min[1]}" fill="none" stroke="var(--cyan)" stroke-width="2" stroke-dasharray="6 5"/>` : "";
    const polys = adv.objects.list.map((o) => {
      const cur = o.name === adv.objects.current;
      const pts = (o.polygon || []).map((p) => `${p[0]},${fy(p[1])}`).join(" ");
      return `<polygon points="${pts}" fill="var(--acc)" fill-opacity="${cur ? 0.4 : 0.18}" stroke="var(--acct)" stroke-width="2.5"/>`;
    }).join("");
    const lines = [0.2, 0.4, 0.6, 0.8].map((f) => `<line x1="${(W * f).toFixed(0)}" y1="0" x2="${(W * f).toFixed(0)}" y2="${H}"/><line x1="0" y1="${(H * f).toFixed(0)}" x2="${W}" y2="${(H * f).toFixed(0)}"/>`).join("");
    return `<svg viewBox="-6 -6 ${W + 12} ${H + 12}" width="100%" role="img" aria-label="Build plate with objects and probed area" style="display:block"><rect x="0" y="0" width="${W}" height="${H}" rx="8" fill="var(--card2)" stroke="var(--line)" stroke-width="2"/><g stroke="var(--line)" stroke-width="1">${lines}</g>${probe}${polys}</svg>`;
  }

  function prettyJson(obj) {
    const s = JSON.stringify(obj, null, 2) || "";
    return esc(s).replace(/^(\s*)&quot;([^&]+?)&quot;:/gm, '$1<span class="k">$2</span>:');
  }


  // ---- spools: a reel that empties as the filament is used, and the left-over-time step chart
  let reelSeq = 0;
  function reel(hex, frac, size = 84) {
    const n = ++reelSeq, core = 17, fmax = 42;
    frac = Math.max(0, Math.min(1, frac || 0));
    const rf = frac > 0.004 ? Math.sqrt(core * core + frac * (fmax * fmax - core * core)) : 0;
    let wind = "";
    for (let r = core + 3; rf && r < rf - 1.2; r += 2.6) wind += `<circle cx="50" cy="50" r="${r.toFixed(1)}" fill="none" stroke="rgba(0,0,0,.16)" stroke-width=".7"/>`;
    const fil = rf ? `<circle cx="50" cy="50" r="${rf.toFixed(1)}" fill="${hex}"/>${wind}<circle cx="50" cy="50" r="${rf.toFixed(1)}" fill="url(#rs${n})"/><circle cx="50" cy="50" r="${rf.toFixed(1)}" fill="none" stroke="rgba(128,128,128,.45)" stroke-width="1"/>` : "";
    return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true" style="flex:0 0 ${size}px"><defs><radialGradient id="rs${n}" cx=".32" cy=".28" r=".95"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".26"/></radialGradient></defs>
      <circle cx="50" cy="50" r="46" fill="var(--card2)" stroke="var(--plate)" stroke-width="2"/><circle cx="50" cy="50" r="43" fill="none" stroke="var(--line)" stroke-width="1" stroke-dasharray="2 4"/>${fil}
      <circle cx="50" cy="50" r="${core}" fill="#C9A87A" stroke="rgba(0,0,0,.25)" stroke-width="1"/><circle cx="50" cy="50" r="${core - 3}" fill="none" stroke="rgba(0,0,0,.12)" stroke-width=".8"/><circle cx="50" cy="50" r="8" fill="var(--card)" stroke="var(--plate)" stroke-width="1.5"/></svg>`;
  }

  // the bar under a spool's amount: orange, amber when low, red when almost empty
  const TONE_FILL = { ok: "linear-gradient(90deg,#FF6A1A,#FFA05C)", low: "linear-gradient(90deg,#E5A50A,#F5C451)", crit: "linear-gradient(90deg,#DC2626,#FF8A8A)", out: "var(--plate)" };
  const toneBar = (frac, tone, h = 8) => `<div style="height:${h}px;border-radius:${h / 2}px;background:var(--card2);box-shadow:inset 0 1px 2px rgba(0,0,0,.18);overflow:hidden"><div style="width:${Math.max(0, Math.min(100, frac * 100)).toFixed(1)}%;height:100%;border-radius:${h / 2}px;background:${TONE_FILL[tone] || TONE_FILL.ok};box-shadow:inset 0 1px 0 rgba(255,255,255,.35)"></div></div>`;

  function stepChart(series, max, nowTs) {
    const W = 600, H = 250, L = 46, R = 14, T = 14, B = 30;
    if (!series || !series.length) return "";
    const t0 = series[0].t, t1 = Math.max(nowTs, series[series.length - 1].t, t0 + 3600);
    const top = niceTop(Math.max(max || 0, ...series.map((p) => p.left)));
    const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R), Y = (g) => T + (1 - Math.max(0, g) / top) * (H - T - B);
    let path = `M${X(t0).toFixed(1)},${Y(series[0].left).toFixed(1)}`, prev = series[0].left;
    series.slice(1).forEach((p) => { path += ` L${X(p.t).toFixed(1)},${Y(prev).toFixed(1)} L${X(p.t).toFixed(1)},${Y(p.left).toFixed(1)}`; prev = p.left; });
    path += ` L${X(t1).toFixed(1)},${Y(prev).toFixed(1)}`;
    const area = `${path} L${X(t1).toFixed(1)},${Y(0)} L${X(t0).toFixed(1)},${Y(0)} Z`;
    const ticks = [0, 1, 2, 3, 4].map((i) => (top * i) / 4);
    const grid = ticks.map((g, i) => `<line x1="${L}" x2="${W - R}" y1="${Y(g).toFixed(1)}" y2="${Y(g).toFixed(1)}" stroke="var(--line)" stroke-width="1"${i ? ' stroke-dasharray="3 4"' : ""}/><text x="${L - 8}" y="${(Y(g) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--mut)" font-family="JetBrains Mono,monospace">${Math.round(g)}</text>`).join("");
    const xl = [0, 0.25, 0.5, 0.75, 1].map((f, i) => `<text x="${X(t0 + f * (t1 - t0)).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}" font-size="11" fill="var(--mut)" font-family="JetBrains Mono,monospace">${day(t0 + f * (t1 - t0))}</text>`).join("");
    const dia = series.filter((p) => p.kind === "weigh" || p.kind === "edit").map((p) => { const x = X(p.t), y = Y(p.left); return `<path d="M${x.toFixed(1)},${(y - 8).toFixed(1)} L${(x + 7).toFixed(1)},${y.toFixed(1)} L${x.toFixed(1)},${(y + 8).toFixed(1)} L${(x - 7).toFixed(1)},${y.toFixed(1)}Z" fill="var(--cyan)" stroke="var(--card)" stroke-width="2"><title>Weighed: ${Math.round(p.left)} g</title></path>`; }).join("");
    const gid = `st${++reelSeq}`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;max-width:100%" role="img" aria-label="Filament left on this spool over time"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A2F" stop-opacity=".34"/><stop offset="1" stop-color="#FF7A2F" stop-opacity=".02"/></linearGradient></defs>${grid}${xl}<path d="${area}" fill="url(#${gid})"/><path d="${path}" fill="none" stroke="var(--acc)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${dia}<circle cx="${X(t1).toFixed(1)}" cy="${Y(prev).toFixed(1)}" r="5" fill="var(--acc)" stroke="var(--card)" stroke-width="2.5"/></svg>`;
  }
  function niceTop(v) { const steps = [100, 250, 500, 1000, 1500, 2000, 3000, 5000, 10000, 20000]; return steps.find((s) => s >= v) || Math.ceil(v / 1000) * 1000; }

  return { reel, toneBar, stepChart, esc, icon, ib, h2, num, dur, hhmm, day, when, grams, mb, theme, thumbUrl, matColor, chip, spark, areaChart, donut, gauge, ring, heatmap, tempChart, columns, fanRing, meshMap, meshLegend, bedMap, prettyJson };
})();
