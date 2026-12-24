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

  function spark(vals, color) {
    const pts = [];
    const n = vals.length;
    const nums = vals.filter((x) => x != null);
    if (nums.length < 2) return '<div style="height:48px"></div>';
    const mx = Math.max(...nums), mn = Math.min(...nums);
    vals.forEach((x, i) => { if (x != null) pts.push([(i * 120) / (n - 1), 32 - ((x - mn) / (mx - mn || 1)) * 28]); });
    const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const area = `${line} ${pts[pts.length - 1][0].toFixed(1)},36 ${pts[0][0].toFixed(1)},36`;
    return `<svg viewBox="0 0 120 36" preserveAspectRatio="none" width="100%" height="40" style="display:block;margin-top:8px" aria-hidden="true"><polygon points="${area}" fill="${color}" fill-opacity=".16"/><polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  function areaChart(values, dates) {
    const n = values.length;
    const peak = Math.max(...values, 0);
    const mx = niceMax(peak);
    const pts = values.map((v, i) => [n > 1 ? (i * 640) / (n - 1) : 0, 189 - (v / mx) * 189]);
    const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const area = `${line} 640,190 0,190`;
    const peakI = values.indexOf(peak);
    const peakX = n > 1 ? (peakI / (n - 1)) * 100 : 0;
    const lastY = (values[n - 1] / mx) * 189;
    const ticks = [mx, (mx * 2) / 3, mx / 3, 0].map((t) => Math.round(t));
    const d0 = dates[0], d1 = dates[n - 1], dm = dates[Math.floor(n / 2)];
    const fd = (s) => new Date(s + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
    return `<div style="display:flex;gap:10px">
      <div class="mono muted" style="display:flex;flex-direction:column;justify-content:space-between;height:190px;font-size:11px;text-align:right">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
        <div style="position:relative;height:190px">
          <svg viewBox="0 0 640 190" preserveAspectRatio="none" width="100%" height="190" style="display:block" role="img" aria-label="Filament extruded per day">
            <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A2F" stop-opacity=".5"/><stop offset="1" stop-color="#FF7A2F" stop-opacity="0"/></linearGradient></defs>
            <g stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"><line x1="0" y1="0" x2="640" y2="0"/><line x1="0" y1="63" x2="640" y2="63"/><line x1="0" y1="127" x2="640" y2="127"/><line x1="0" y1="189" x2="640" y2="189"/></g>
            <polygon points="${area}" fill="url(#ag)"/>
            <polyline points="${line}" fill="none" stroke="#FF7A2F" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
          </svg>
          <div style="position:absolute;right:0;bottom:${lastY}px;width:12px;height:12px;margin:0 -6px -6px 0;border-radius:6px;background:var(--acc);box-shadow:0 0 0 5px rgba(255,122,47,.25)"></div>
          ${peak > 0 ? `<div class="mono" style="position:absolute;left:${Math.min(Math.max(peakX, 8), 92)}%;top:6px;transform:translateX(-50%);white-space:nowrap;padding:3px 8px;border-radius:8px;background:var(--card2);border:1px solid var(--line);font-size:11px">${Math.round(peak)} g · ${fd(dates[peakI])}</div>` : ""}
        </div>
        <div class="mono muted" style="display:flex;justify-content:space-between;font-size:11px"><span>${fd(d0)}</span><span>${fd(dm)}</span><span>${fd(d1)}</span></div>
      </div></div>`;
  }

  function donut(mats) {
    const total = mats.reduce((a, m) => a + m.grams, 0);
    const C = 2 * Math.PI * 56;
    let acc = 0;
    const segs = mats.map((m) => {
      const len = total ? (m.grams / total) * C : 0;
      const s = `<circle cx="75" cy="75" r="56" fill="none" stroke="${matColor(m.name)}" stroke-width="20" stroke-dasharray="${Math.max(len - (mats.length > 1 ? 3 : 0), 0).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-acc).toFixed(1)}"/>`;
      acc += len;
      return s;
    }).join("");
    const label = total >= 1000 ? [(total / 1000).toFixed(2), "kg total"] : [Math.round(total), "g total"];
    return `<div style="position:relative;width:150px;height:150px;flex:0 0 150px">
      <svg width="150" height="150" viewBox="0 0 150 150" role="img" aria-label="Filament by material"><circle cx="75" cy="75" r="56" fill="none" stroke="var(--line)" stroke-width="20"/><g transform="rotate(-90 75 75)">${segs}</g></svg>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="mono" style="font-size:22px;font-weight:500">${label[0]}</div><div class="muted" style="font-size:11px">${label[1]}</div></div></div>`;
  }

  function gauge(display, frac, color, label, sub, iconName) {
    const dash = (Math.min(Math.max(frac, 0), 1) * 226.2).toFixed(1);
    return `<div class="gauge"><div class="g">
      <svg width="112" height="112" viewBox="0 0 120 120" role="img" aria-label="${esc(label)} ${esc(display)}" style="display:block"><circle cx="60" cy="60" r="48" fill="none" stroke="var(--line)" stroke-width="10" stroke-linecap="round" stroke-dasharray="226.2 301.6" transform="rotate(135 60 60)"/><circle cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${dash} 301.6" transform="rotate(135 60 60)"/></svg>
      <div class="gv mono">${esc(display)}</div></div>
      <div style="display:flex;align-items:center;gap:6px;font-weight:600"><span style="display:inline-flex;color:${color}">${icon(iconName, 16, 2)}</span>${esc(label)}</div>
      <div class="mono muted" style="font-size:12px">${esc(sub)}</div></div>`;
  }

  function ring(pct) {
    const dash = (Math.min(Math.max(pct, 0), 100) / 100) * 301.6;
    return `<div style="position:relative;width:116px;height:116px;flex:0 0 116px">
      <svg width="116" height="116" viewBox="0 0 116 116" role="img" aria-label="${Math.round(pct)} percent complete"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFB070"/><stop offset="1" stop-color="#FF6A1A"/></linearGradient></defs><circle cx="58" cy="58" r="48" fill="none" stroke="var(--line)" stroke-width="10"/><circle cx="58" cy="58" r="48" fill="none" stroke="url(#rg)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} 301.6" transform="rotate(-90 58 58)"/></svg>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="mono" style="font-size:26px;font-weight:500">${Math.round(pct)}%</div><div class="muted" style="font-size:11px">done</div></div></div>`;
  }

  function heatmap(cells) {
    const dows = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div class="muted" style="text-align:center;font-size:11px">${d}</div>`).join("");
    const body = cells.map((c) => {
      if (c.future) return `<i style="background:transparent;border:1px dashed var(--line)" title="${c.date}"></i>`;
      const h = c.hours;
      const op = h <= 0 ? 1 : h <= 1 ? 0.3 : h <= 3 ? 0.6 : 1;
      return `<i style="background:${h <= 0 ? "var(--heat0)" : "var(--acc)"};opacity:${op}" title="${c.date}: ${h.toFixed(1)} h"></i>`;
    }).join("");
    return `<div class="heat" role="img" aria-label="Print hours per day">${dows}${body}</div>
      <div class="muted" style="display:flex;align-items:center;gap:6px;font-size:11px;margin-top:12px">Less<i style="width:14px;height:14px;border-radius:4px;background:var(--heat0)"></i><i style="width:14px;height:14px;border-radius:4px;background:var(--acc);opacity:.3"></i><i style="width:14px;height:14px;border-radius:4px;background:var(--acc);opacity:.6"></i><i style="width:14px;height:14px;border-radius:4px;background:var(--acc)"></i>More</div>`;
  }

  function tempChart(samples) {
    if (samples.length < 2) return "";
    const tmax = samples[samples.length - 1].t || 1;
    const top = niceMax(Math.max(...samples.map((s) => Math.max(s.nozzle || 0, s.bed || 0, s.chamber || 0)), 50));
    const X = (t) => 40 + (t / tmax) * 590, Y = (v) => 170 - (v / top) * 150;
    const series = (key) => samples.filter((s) => s[key] != null).map((s) => `${X(s.t).toFixed(1)},${Y(s[key]).toFixed(1)}`);
    const mk = (key, color, fill) => {
      const pts = series(key);
      if (pts.length < 2) return "";
      const last = pts[pts.length - 1].split(",");
      const first = pts[0].split(",");
      return `${fill ? `<polygon points="${pts.join(" ")} ${last[0]},170 ${first[0]},170" fill="${color}" fill-opacity=".14"/>` : ""}<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="5" fill="${color}"/>`;
    };
    const grid = [0, 1 / 3, 2 / 3, 1].map((f) => `<line x1="40" y1="${Y(top * f).toFixed(1)}" x2="630" y2="${Y(top * f).toFixed(1)}" stroke="var(--line)"/><text x="34" y="${(Y(top * f) + 4).toFixed(1)}" text-anchor="end" fill="var(--mut)" font-size="10" font-family="monospace">${Math.round(top * f)}°</text>`).join("");
    const tl = (t) => { const m = Math.round(t / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
    const xs = [0, 1 / 3, 2 / 3, 1].map((f, i) => `<text x="${(40 + f * 590 - (i === 3 ? 4 : 0)).toFixed(1)}" y="196" text-anchor="${i === 0 ? "start" : i === 3 ? "end" : "middle"}" fill="var(--mut)" font-size="10" font-family="monospace">${tl(tmax * f)}</text>`).join("");
    return `<svg viewBox="0 0 640 205" width="100%" role="img" aria-label="Temperatures during the print" style="display:block">${grid}${xs}${mk("nozzle", "#FF7A2F", true)}${mk("bed", "#12B5A2", true)}${mk("chamber", "#6B7FF0", false)}</svg>`;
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

  return { esc, icon, ib, h2, num, dur, hhmm, day, when, grams, mb, theme, thumbUrl, matColor, chip, spark, areaChart, donut, gauge, ring, heatmap, tempChart, meshMap, meshLegend, bedMap, prettyJson };
})();
