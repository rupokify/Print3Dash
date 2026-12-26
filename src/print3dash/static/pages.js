/* Pages for one printer: overview, prints, print detail and Advanced. */
(() => {
  const { state, $, api, papi, send, money, every, go, cur, stopCamera } = P3D;
  const { esc, icon, h2, num, dur, hhmm, when, grams, mb, matColor, chip } = U;
  const thumb = (rel, pid) => U.thumbUrl(rel, pid);
  const cleanName = (f) => (f || "").replace(/\.gcode\.3mf$|\.3mf$|\.gcode$/i, "");
  const COLORS = ["#FF7A2F", "#12B5A2", "#4361EE", "#C94DAB", "#E5A50A", "#7A8699"];

  const titleOf = (p) => `<h1 style="display:flex;align-items:center;gap:12px"><span style="width:14px;height:14px;border-radius:7px;background:${esc(p.color)};flex:0 0 14px"></span>${esc(p.name)}</h1>`;

  // ---------------------------------------------------------------- live card (overview)
  function stageHtml(lv) {
    const pid = state.pid, job = lv.job;
    const t = job ? job.thumb : state.lastPrint && state.lastPrint.thumb;
    const seg = `<div class="seg" role="group" aria-label="Preview"><button type="button" data-cam="model" class="${state.cam === "model" ? "on" : ""}">Model</button><button type="button" data-cam="camera" class="${state.cam === "camera" ? "on" : ""}">Camera</button></div>`;
    if (state.cam === "camera") return `${seg}<img class="cam" id="camimg" alt="Live camera" src="/api/camera/stream?printer=${pid}"><div class="badge" id="camnote">● Live</div>`;
    return `${seg}${t ? `<img class="thumb" alt="Model preview" src="${thumb(t, pid)}">` : `<div class="muted" style="padding:20px;text-align:center">No preview available</div>`}${job ? `<div class="badge mono">Layer ${lv.layer ?? "–"} / ${lv.total_layers ?? "–"}</div>` : ""}`;
  }

  function wireStage() {
    document.querySelectorAll("[data-cam]").forEach((b) => (b.onclick = () => { state.cam = b.dataset.cam; state.stageKey = null; stopCamera(); renderLive(); }));
    const img = $("#camimg");
    if (img) {
      img.onerror = () => {
        stopCamera();
        const note = $("#camnote");
        if (note) note.textContent = "Stream unavailable · snapshot every 5 s";
        const refresh = () => { const i = $("#camimg"); if (i) i.src = `/api/camera/snapshot?printer=${state.pid}&ts=${Date.now()}`; };
        refresh();
        state.camTimer = setInterval(refresh, 5000);
      };
    }
  }

  function renderLive() {
    const lv = state.live;
    if (!$("#live-card") || !lv) return;
    const key = `${state.pid}|${state.cam}|${lv.job ? lv.job.thumb : state.lastPrint ? state.lastPrint.thumb : ""}|${state.cam === "model" ? `${lv.layer}/${lv.total_layers}` : ""}`;
    if (key !== state.stageKey) { state.stageKey = key; $("#stage").innerHTML = stageHtml(lv); wireStage(); }

    const printing = lv.state === "printing" || lv.state === "paused";
    let info = "";
    if (!lv.connected) {
      info = `<div class="notice">Can't reach the printer at ${esc(lv.printer || "the configured address")}. Retrying every few seconds.<div class="mono" style="font-size:12px;margin-top:6px;opacity:.8">${esc(lv.error || "")}</div></div>`;
    } else if (printing && lv.job) {
      const j = lv.job, pct = (lv.progress || 0) * 100;
      info = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span class="chip printing">${lv.state === "paused" ? "⏸️ Paused" : "🔥 Printing"}</span><span class="muted" style="font-size:12px">${[j.started ? `started ${hhmm(j.started)}` : "", j.material || ""].filter(Boolean).map(esc).join(" · ")}</span></div>
        <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">${U.ring(pct, j.remaining != null ? `${dur(j.remaining)} left` : "")}
          <div style="min-width:0;flex:1 1 200px"><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:28px;font-weight:600;line-height:1.1;overflow-wrap:anywhere">${esc(cleanName(lv.filename))}</div>
          <div class="mono muted" style="font-size:12px;margin-top:6px;overflow-wrap:anywhere">${esc(lv.filename)}${j.layer_height ? ` · ${j.layer_height.toFixed(2)} mm` : ""}</div></div></div>
        <div class="grid-auto">
          <div class="tile"><div class="k">Layer</div><div class="v mono">${lv.layer ?? "–"}/${lv.total_layers ?? "–"}</div></div>
          <div class="tile"><div class="k">Time left</div><div class="v mono">${j.remaining != null ? dur(j.remaining) : "–"}</div></div>
          <div class="tile"><div class="k">Finishes</div><div class="v mono">${j.eta != null ? hhmm(j.eta) : "–"}</div></div>
          <div class="tile"><div class="k">Extruded</div><div class="v mono">${j.extruded_grams != null ? `${num(j.extruded_grams)} g` : "–"}</div><div class="k mono">${j.est_grams ? `of ${num(j.est_grams)} g est.` : ""}</div></div>
        </div>`;
    } else {
      const lp = state.lastPrint;
      info = `<div style="display:flex;align-items:center;gap:10px"><span class="chip cancelled">😴 Idle</span><span class="muted" style="font-size:12px">${lv.klippy && lv.klippy !== "ready" ? esc(lv.klippy) : "Printer is ready"}</span></div>
        <div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:28px;font-weight:600;line-height:1.1">Nothing printing</div>
        ${lp ? `<div class="grid-auto"><div class="tile" style="grid-column:span 2"><div class="k">Last print · ${when(lp.start)}</div><div class="v ellipsis">${esc(lp.name)}</div></div><div class="tile"><div class="k">Result</div><div class="v">${chip(lp.group)}</div></div><div class="tile"><div class="k">Filament</div><div class="v mono">${num(lp.grams)} g</div></div></div>` : ""}`;
    }
    $("#live-info").innerHTML = info + (lv.connected ? P3D.spoolStrip(lv) : "");

    const n = lv.nozzle || {}, b = lv.bed || {}, c = lv.chamber || {};
    const t = (v) => (v == null ? "–" : `${Math.round(v)}°`);
    const sub = (x, off = "off") => (x && x.target > 0 ? `target ${Math.round(x.target)}°` : off);
    // a heater: heating up, at its target, cooling down or off
    const heater = (name, x, max, iconName, iconColor, ramp) => {
      const temp = x.temp, target = x.target || 0, hotNow = temp != null && temp >= 50;
      let pill, tone;
      if (target > 0) { pill = temp < target - 3 ? `Heating to ${Math.round(target)}°` : "At target"; tone = temp < target - 3 ? "run" : "good"; }
      else if (hotNow) { pill = "Cooling down"; tone = "cool"; }
      else { pill = "Off"; tone = "cool"; }
      return U.gauge({ display: temp == null ? "–" : Math.round(temp), unit: "°C", frac: (temp || 0) / max, ramp, label: name, icon: iconName, iconColor, pill, tone, target: target > 0 ? target / max : null, off: target <= 0 && !hotNow, sub: target > 0 ? `target ${Math.round(target)}°` : "off" });
    };
    const chamberHot = c.temp != null && c.temp >= 30;
    const chamber = c.target > 0 ? heater("Chamber", c, 65, "box", "var(--cyan)", "cool")
      : U.gauge({ display: c.temp == null ? "–" : Math.round(c.temp), unit: "°C", frac: (c.temp || 0) / 65, ramp: "cool", label: "Chamber", icon: "box", iconColor: "var(--cyan)", pill: chamberHot ? "Passive heat" : "Passive", tone: chamberHot ? "cyan" : "cool", off: !chamberHot, sub: "passive" });
    const sf = lv.speed_factor;
    const speed = U.gauge({ display: sf != null ? Math.round(sf * 100) : "–", unit: "%", frac: (sf || 0) / 2, ramp: "speed", label: "Speed", icon: "gauge", iconColor: "var(--blue)", pill: lv.speed_mms != null ? `${lv.speed_mms} mm/s` : "", tone: "blue", target: 0.5, sub: "of 100% set" });
    $("#live-gauges").innerHTML = lv.connected ? [
      heater("Nozzle", n, 300, "flame", "var(--acc)", "heat"),
      heater("Bed", b, 120, "plate", "var(--acc)", "heat"),
      chamber,
      speed,
    ].join("") : "";
  }

  function importBanner() {
    const el = $("#imp-banner");
    const p = cur();
    if (!el || !p) return;
    const imp = p.import || {};
    if (imp.state === "running") el.innerHTML = `<a href="#/import/${p.id}" class="card" style="display:flex;align-items:center;gap:14px;padding:14px 18px;text-decoration:none;color:inherit"><span class="pulse" style="width:10px;height:10px;border-radius:5px;background:var(--acc)"></span><span style="font-weight:600">Importing this printer's history</span><span class="bar" style="flex:1;height:8px"><i style="width:${imp.pct}%"></i></span><span class="mono">${imp.pct}%</span></a>`;
    else if (imp.state === "error") el.innerHTML = `<a href="#/import/${p.id}" class="notice" style="display:block;text-decoration:none">⚠️ The history import paused because the printer stopped answering. It will carry on by itself. Tap to see details.</a>`;
    else el.innerHTML = "";
  }

  // ---------------------------------------------------------------- overview
  async function overview() {
    const p = cur();
    $("#main").innerHTML = `<header class="head"><div>${titleOf(p)}<div class="muted" id="sub"></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="pill">${icon("cal", 16)}Last 30 days</span></div></header>
      <div id="imp-banner"></div>
      <section class="hero" id="live-card"><div class="stage" id="stage"></div><div id="live-info" style="flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:16px;justify-content:center"></div><div class="gauges" id="live-gauges"></div></section>
      <div id="ov-body" style="display:flex;flex-direction:column;gap:22px"><div class="empty">Loading…</div></div>`;
    const hr = new Date().getHours();
    $("#sub").textContent = `${hr < 12 ? "Good morning 👋" : hr < 18 ? "Good afternoon 👋" : "Good evening 👋"} · ${new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })} · ${p.address}`;
    state.hooks.live = renderLive;
    state.hooks.printers = importBanner;
    importBanner();
    P3D.pollLive();
    await loadOverview();
    every(loadOverview, 60000);
  }

  async function loadOverview() {
    const [o, pr, s] = await Promise.all([papi("/api/overview?days=30"), papi("/api/prints?sort=date&limit=1"), api("/api/settings")]);
    state.settings = { ...state.settings, ...s };
    state.lastPrint = pr.prints.find((x) => x.group !== "printing") || null;
    if (state.page !== "overview" || !$("#ov-body")) return;
    const body = $("#ov-body");
    if (!o.synced && !o.kpis.finished) { body.innerHTML = `<div class="empty">Reading the printer's history for the first time…</div>`; return; }
    const k = o.kpis, sr = o.series;
    const filVal = k.grams >= 1000 ? [(k.grams / 1000).toFixed(2), "kg"] : [Math.round(k.grams), "g"];
    const diff = k.finished - k.finished_prev;
    const kpis = [
      { l: "Prints finished", v: k.finished, u: "prints", d: k.finished_prev ? `${diff >= 0 ? "+" : ""}${diff} vs previous ${o.days} days` : "first period recorded", c: diff >= 0 ? "var(--good)" : "var(--bad)", i: "check", s: U.spark(sr.prints, "var(--acc)") },
      { l: "Success rate", v: k.success_rate ?? "–", u: "%", d: `${k.failed} failed, ${k.cancelled} cancelled`, c: k.failed ? "var(--warn)" : "var(--mut)", i: "shield", s: U.spark(sr.success_rate, "var(--cyan)") },
      { l: "Filament extruded", v: filVal[0], u: filVal[1], d: `≈ ${k.spools} spools · ${k.length_m} m · ${money(k.cost)}`, c: "var(--mut)", i: "spool", s: U.spark(sr.grams, "var(--blue)") },
      { l: "Print time", v: Math.round(k.hours), u: "h", d: k.avg_hours ? `avg ${dur(k.avg_hours * 3600)} per print` : "no prints yet", c: "var(--mut)", i: "clock", s: U.spark(sr.hours, "var(--pink)") },
    ].map((x) => `<div class="card kpi"><span class="ib">${icon(x.i)}</span><div class="muted" style="font-size:13px">${x.l}</div><div style="display:flex;align-items:baseline;gap:6px"><span class="mono" style="font-size:32px;font-weight:500">${x.v}</span><span class="muted" style="font-size:16px">${x.u}</span></div><div style="font-size:12px;font-weight:500;color:${x.c}">${esc(x.d)}</div>${x.s}</div>`).join("");

    const matTotal = o.materials.reduce((a, m) => a + m.grams, 0) || 1;
    const legend = o.materials.map((m) => `<div style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;align-items:center;gap:8px"><span class="tag-dot" style="background:${matColor(m.name)}"></span><span style="flex:1">${esc(m.name)}</span><span class="mono" style="font-size:12px">${grams(m.grams)}</span><span class="mono muted" style="font-size:11px;width:32px;text-align:right">${Math.round((m.grams / matTotal) * 100)}%</span></div><div class="bar" style="height:5px"><i style="width:${(m.grams / matTotal) * 100}%;background:linear-gradient(90deg,color-mix(in srgb,${matColor(m.name)} 55%,transparent),${matColor(m.name)})"></i></div></div>`).join("") || `<div class="muted">No filament used yet.</div>`;
    const heavy = o.heaviest.map((h) => `<div style="display:flex;flex-direction:column;gap:6px"><div class="between" style="flex-wrap:nowrap"><a href="#/p/${state.pid}/print/${esc(h.id)}" style="font-weight:600;color:inherit;text-decoration:none" class="ellipsis">${esc(h.name)}</a><span class="mono">${num(h.grams)} g</span></div>
      <div style="position:relative;height:12px;border-radius:6px;background:var(--line);box-shadow:inset 0 1px 2px rgba(0,0,0,.12)"><div style="width:${h.pct}%;height:100%;border-radius:6px;background:${h.group === "success" ? "linear-gradient(90deg,#FFB070,#FF6A1A)" : "linear-gradient(90deg,#FF9A55,#E5383B)"};box-shadow:0 2px 8px ${h.group === "success" ? "rgba(255,106,26,.35)" : "rgba(229,56,59,.35)"}"></div>${h.est_grams ? `<div class="diamond" style="left:${h.est_pct}%"></div>` : ""}</div>
      <div class="mono muted" style="font-size:11px">${h.est_grams ? `slicer estimate ${num(h.est_grams)} g · ` : ""}${h.group !== "success" ? "⚠️ " : ""}${esc(h.note)}</div></div>`).join("") || `<div class="muted">Nothing finished yet.</div>`;

    body.innerHTML = `<section class="kpis">${kpis}</section>
      <section class="row">
        <div class="card" style="flex:2 1 480px;display:flex;flex-direction:column;gap:14px"><div class="between">${h2("bars", "Filament extruded per day")}<span class="mono muted" style="font-size:12px">grams · ${U.day(new Date(o.range.from + "T12:00:00") / 1000)} – ${U.day(new Date(o.range.to + "T12:00:00") / 1000)}</span></div>${U.areaChart(sr.grams, sr.dates)}</div>
        <div class="card" style="flex:1 1 320px;display:flex;flex-direction:column;gap:16px"><div class="between">${h2("layers", "By material", "c")}<span class="mono muted" style="font-size:12px">30 days</span></div>
          <div style="flex:1;display:flex;gap:18px;align-items:center;flex-wrap:wrap">${U.donut(o.materials)}<div style="display:flex;flex-direction:column;gap:9px;flex:1 1 120px;min-width:0">${legend}</div></div></div>
      </section>
      <section class="row">
        <div class="card" style="flex:1 1 360px;display:flex;flex-direction:column;gap:14px"><div class="between">${h2("trophy", "Heaviest prints")}<span class="mono muted" style="font-size:12px">grams · bar = extruded</span></div>${heavy}<div class="muted" style="display:flex;align-items:center;gap:8px;font-size:12px"><span class="diamond" style="position:static;display:inline-block;margin:0 3px 0 0"></span>Slicer estimate</div></div>
        <div class="card" style="flex:1 1 300px"><div class="between" style="margin-bottom:14px">${h2("cal", "Print activity", "b")}<span class="mono muted" style="font-size:12px">hours per day</span></div>${U.heatmap(o.heatmap)}</div>
      </section>
      <section class="card" id="recent"></section>`;
    await renderPrintsTable($("#recent"), 6, { link: true });
  }

  // ---------------------------------------------------------------- prints table (overview, prints page, all printers)
  async function renderPrintsTable(el, limit, opts = {}) {
    const all = !!opts.all;
    const qs = new URLSearchParams({ sort: state.q.sort, limit, printer: all ? state.q.printer || "all" : state.pid });
    if (state.q.material) qs.set("material", state.q.material);
    const d = await api(`/api/prints?${qs}`);
    const mats = ["", ...d.materials];
    const rows = d.prints.map((p) => `<a class="tr ${all ? "wide" : ""}" href="#/p/${p.printer_id}/print/${esc(p.id)}">
        <div class="thumbbox">${p.thumb ? `<img loading="lazy" alt="" src="${thumb(p.thumb, p.printer_id)}">` : ""}</div>
        <div style="min-width:0"><div class="ellipsis" style="font-weight:600">${esc(p.name)}${p.recorded ? ` <span title="Temperature curves recorded" style="font-weight:400">📈</span>` : ""}</div><div class="muted ellipsis" style="font-size:12px">${when(p.start)}${all ? ` · ${esc(p.material)}` : ""}</div></div>
        ${all ? `<span style="display:flex;align-items:center;gap:7px;min-width:0"><span class="tag-dot" style="background:${esc(p.printer_color)};flex:0 0 9px"></span><span class="ellipsis">${esc(p.printer)}</span></span>` : ""}
        ${all ? "" : `<span style="display:flex;align-items:center;gap:7px"><span class="tag-dot" style="background:${matColor(p.material)}"></span>${esc(p.material)}</span>`}
        <span class="mono">${dur(p.duration)}</span>
        <div style="display:flex;flex-direction:column;gap:4px"><span class="mono">${num(p.grams)} g</span><div class="bar" style="height:4px"><i style="width:${p.bar}%;background:${p.group === "success" || p.group === "printing" ? "var(--acc)" : "var(--bad)"}"></i></div><span class="mono muted" style="font-size:11px">${p.est_grams != null ? `est ${num(p.est_grams)} g` : "no estimate"}</span></div>
        <span>${chip(p.group)}</span></a>`).join("");
    const printerChips = all ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0">${[{ id: "", name: "All printers" }, ...state.printers].map((p) => `<button type="button" class="filter ${String(state.q.printer) === String(p.id) ? "on" : ""}" data-printer="${p.id}">${p.id ? `<span class="tag-dot" style="background:${esc(p.color)};margin-right:6px"></span>` : ""}${esc(p.name)}</button>`).join("")}</div>` : "";
    el.innerHTML = `<div class="between">${h2("list", all ? "Recent prints, all printers" : "Recent prints", "b")}${opts.link ? `<a href="#/${all ? "all" : `p/${state.pid}`}/prints">View all prints</a>` : `<span class="mono muted" style="font-size:12px">${d.prints.length} shown</span>`}</div>
      ${printerChips}
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0 6px">${mats.map((m) => `<button type="button" class="filter ${state.q.material === m ? "on" : ""}" data-mat="${esc(m)}">${m || "All materials"}</button>`).join("")}<span style="flex:1"></span><span class="muted" style="font-size:12px">Sorted by ${state.q.sort === "filament" ? "filament, high to low" : "date, newest first"}</span></div>
      <div class="table-wrap"><div class="table ${all ? "wide" : ""}"><div class="tr th ${all ? "wide" : ""}"><span></span><button type="button" data-sort="date" class="${state.q.sort === "date" ? "on" : ""}">Name ${state.q.sort === "date" ? "↓" : ""}</button>${all ? "<span>Printer</span>" : "<span>Material</span>"}<span>Time</span><button type="button" data-sort="filament" class="${state.q.sort === "filament" ? "on" : ""}">Filament ${state.q.sort === "filament" ? "↓" : ""}</button><span>Result</span></div>${rows || `<div class="empty" style="margin:16px 0">No prints match.</div>`}</div></div>`;
    const again = () => renderPrintsTable(el, limit, opts);
    el.querySelectorAll("[data-mat]").forEach((b) => (b.onclick = () => { state.q.material = b.dataset.mat; again(); }));
    el.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => { state.q.sort = b.dataset.sort; again(); }));
    el.querySelectorAll("[data-printer]").forEach((b) => (b.onclick = () => { state.q.printer = b.dataset.printer; again(); }));
  }

  async function prints() {
    const all = state.pid === "all";
    const p = cur();
    $("#main").innerHTML = `<header class="head"><div>${all ? "<h1>All prints</h1>" : titleOf(p)}<div class="muted">Everything ${all ? "your printers have" : "this printer has"} recorded</div></div></header><section class="card" id="recent"></section>`;
    state.q.printer = "";
    await renderPrintsTable($("#recent"), 200, { all });
  }

  // ---------------------------------------------------------------- print detail
  async function print(id) {
    const [d, s] = await Promise.all([papi(`/api/prints/${encodeURIComponent(id)}`), api("/api/settings")]);
    state.settings = { ...state.settings, ...s };
    const pid = state.pid, pr = cur();
    const p = d.print, m = d.meta, rec = d.recorded;
    const est = p.est_grams, diffPct = est ? ((p.grams - est) / est) * 100 : null;
    const maxLayer = rec ? Math.max(...d.samples.map((x) => x.layer || 0)) : null;
    const stat = (iconName, label, value, subHtml, extra = "", size = 30) => `<div class="card" style="padding:20px;display:flex;flex-direction:column;gap:4px"><div class="muted" style="display:flex;align-items:center;gap:7px;font-size:12px"><span style="display:inline-flex;color:var(--acct)">${icon(iconName, 15, 2)}</span>${label}</div><div class="mono" style="font-size:${size}px;font-weight:500;overflow-wrap:anywhere">${value}</div><div class="mono muted" style="font-size:12px">${subHtml}</div>${extra}</div>`;
    const lengthCm3 = (p.length_m * 1000 * Math.PI * 0.875 ** 2) / 1000;
    const estBar = diffPct == null ? "" : `<div style="height:6px;border-radius:3px;background:var(--line);margin-top:8px;position:relative"><div style="width:100%;height:100%;border-radius:3px;background:${diffPct > 12 ? "var(--amb)" : "var(--acc)"}"></div><div style="position:absolute;top:-3px;bottom:-3px;left:${Math.min(100, Math.max(0, (est / Math.max(p.grams, est)) * 100))}%;width:2px;background:var(--text)"></div></div>`;
    const stage = `<div style="flex:1 1 340px;min-width:0;min-height:340px;border-radius:24px;background:var(--stage);border:1px solid var(--line);box-shadow:var(--shadow);display:flex;align-items:center;justify-content:center;overflow:hidden">${p.thumb ? `<img alt="Model preview" src="${thumb(p.thumb, pid)}" style="max-width:80%;max-height:300px;object-fit:contain;filter:drop-shadow(0 14px 14px rgba(0,0,0,.25))">` : `<span class="muted">No preview</span>`}</div>`;
    const stats = `<div style="flex:2 1 520px;min-width:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px">
      ${stat("spool", "Filament extruded", `${num(p.grams)} g`, `${p.length_m} m · ${num(lengthCm3, 1)} cm³`)}
      ${stat("clock", "Print time", dur(p.duration), p.est_time ? `estimate ${dur(p.est_time)}` : "no estimate")}
      ${stat("coin", "Material cost", money(p.cost), `${money(p.per_kg ?? state.settings.price_per_kg)} / kg`)}
      ${stat("layers", "Layers", rec ? maxLayer : "–", `${m.layer_height ? m.layer_height.toFixed(2) + " mm" : ""}${m.nozzle ? " · nozzle " + m.nozzle : ""}`)}
      ${stat("act", "Estimate vs actual", diffPct == null ? "–" : `${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(1)}%`, est ? `est ${num(est)} g · extruded ${num(p.grams)} g` : "slicer gave no estimate", estBar)}
      ${stat("file", "Slicer", esc(m.slicer || "–"), esc(m.slicer_version || ""), "", 22)}</div>`;

    let charts;
    if (rec) {
      const ranges = d.layer_ranges;
      charts = `<section class="row"><div class="card" style="flex:2 1 520px;display:flex;flex-direction:column;gap:12px"><div class="between">${h2("therm", "Temperatures during the print")}<span class="muted" style="font-size:12px;display:flex;gap:14px"><span><span style="color:var(--acc)">━</span> Nozzle</span><span><span style="color:var(--cyan)">━</span> Bed</span><span><span style="color:var(--blue)">━</span> Chamber</span></span></div>${U.tempChart(d.samples)}</div>
        <div class="card" style="flex:1 1 300px;display:flex;flex-direction:column;gap:14px">${h2("layers", "Filament per layer range", "c")}${ranges.length ? U.columns(ranges) : `<div class="muted">Not enough layers recorded.</div>`}</div></section>`;
    } else if (p.group === "printing") {
      charts = `<section class="card empty">This print is still running. ${pr && pr.record ? "Temperature curves are being recorded." : "Recording is off, so only totals will be kept."}</section>`;
    } else {
      charts = `<section class="card" style="border:2px dashed var(--line);display:flex;flex-wrap:wrap;gap:28px;align-items:center">
        <svg viewBox="0 0 320 130" width="300" height="122" style="flex:0 0 300px;max-width:100%" role="img" aria-label="Empty chart"><g stroke="var(--line)" stroke-width="1.5"><line x1="10" y1="20" x2="310" y2="20"/><line x1="10" y1="60" x2="310" y2="60"/><line x1="10" y1="100" x2="310" y2="100"/></g><path d="M10 100 C60 98 90 40 140 38 C190 36 250 40 310 38" fill="none" stroke="var(--mut)" stroke-width="3" stroke-dasharray="3 8" stroke-linecap="round" opacity=".7"/></svg>
        <div style="flex:1 1 320px;display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">${h2("therm", "Temperature curves and filament per layer")}<span class="chip printing">Not recorded</span></div>
        <div class="muted" style="line-height:1.55;max-width:560px">This print finished while recording was off. The totals above come from the printer's own history. Temperature curves and the layer breakdown are only saved while recording is on.</div>
        <a class="btn" href="#/p/${pid}/advanced" style="align-self:flex-start">Turn on recording for future prints</a></div></section>`;
    }
    const lapCard = d.timelapse ? `<section class="card" style="display:flex;flex-direction:column;gap:12px"><div class="between">${h2("film", "Timelapse", "p")}<span class="mono muted" style="font-size:12px;overflow-wrap:anywhere">${esc(d.timelapse.name)} · ${mb(d.timelapse.size)}</span></div>
      <video controls preload="metadata" playsinline aria-label="Timelapse of ${esc(p.name)}" ${d.timelapse.thumb ? `poster="${esc(d.timelapse.thumb)}"` : ""} src="${esc(d.timelapse.url)}" style="width:100%;max-width:820px;max-height:520px;border-radius:14px;background:#000;align-self:flex-start"></video></section>` : "";
    const events = d.events.map((e) => `<div style="display:flex;gap:14px;align-items:baseline;position:relative"><span style="position:absolute;left:-27px;top:5px;width:10px;height:10px;border-radius:5px;background:var(--acc);box-shadow:0 0 0 4px var(--card)"></span><span class="mono muted" style="flex:0 0 48px">${hhmm(e.t)}</span><span>${esc(e.text)}${e.source === "history" ? ` <span class="muted" style="font-size:12px">(printer history)</span>` : ""}</span></div>`).join("");
    const details = [["Printer", d.printer.name], ["Filament", m.filament_name || p.material], ["Layer height", m.layer_height ? m.layer_height.toFixed(2) + " mm" : "–"], ["Nozzle", m.nozzle ? m.nozzle + " mm" : "–"], ["File size", mb(m.size)], ["Status", p.status]]
      .map(([k, v]) => `<div class="kv"><span>${k}</span><span class="mono" style="text-align:right;overflow-wrap:anywhere">${esc(v)}</span></div>`).join("");
    $("#main").innerHTML = `<a href="#/p/${pid}/prints" style="display:inline-flex;align-items:center;gap:8px;font-weight:500;text-decoration:none">${icon("back", 16, 2)}Back to prints</a>
      <header class="head"><div style="display:flex;flex-direction:column;gap:8px"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${chip(p.group)}${state.printers.length > 1 ? `<span class="pill" style="padding:4px 12px"><span class="tag-dot" style="background:${esc(d.printer.color)}"></span>${esc(d.printer.name)}</span>` : ""}<span class="muted" style="font-size:12px">${when(p.start)} → ${p.end ? hhmm(p.end) : "now"} · ${esc(p.material)}</span>${!rec && p.group !== "printing" ? `<span class="chip cancelled" style="border-style:dashed">History only · not recorded</span>` : ""}</div><h1 style="overflow-wrap:anywhere">${esc(p.name)}</h1></div></header>
      <section class="row">${stage}${stats}</section>${charts}${P3D.spoolCard(d, pid)}${lapCard}
      <section class="row"><div class="card" style="flex:1 1 380px;display:flex;flex-direction:column;gap:12px">${h2("file", "Job details")}${details}</div>
        <div class="card" style="flex:1 1 380px;display:flex;flex-direction:column;gap:12px">${h2("list", "Event log", "b")}<div style="display:flex;flex-direction:column;gap:20px;padding-left:20px;border-left:2px solid var(--line)">${events}</div></div></section>`;
    P3D.wireSpoolCard(d, pid, id, () => P3D.route());
  }

  // ---------------------------------------------------------------- advanced
  const pct = (v) => (v == null ? 0 : Math.round(v * 100));
  function advLive(a) {
    const hl = a.health, mcu = hl.mcu, host = hl.host;
    const tile = (l, v, sub, ok = true) => `<div class="card" style="padding:18px;display:flex;flex-direction:column;gap:4px"><div class="muted" style="font-size:12px">${l}</div><div style="display:flex;align-items:center;gap:8px"><span class="tag-dot" style="width:10px;height:10px;background:${ok ? "var(--good)" : "var(--amb)"}"></span><span class="mono" style="font-size:20px;font-weight:500">${v}</span></div><div class="mono muted" style="font-size:12px;overflow-wrap:anywhere">${sub}</div></div>`;
    const health = `<section class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(210px,1fr))">
      ${tile("⚙️ Klipper", esc((hl.klippy_state || "unknown").replace(/^./, (c) => c.toUpperCase())), esc(hl.state_message || ""), hl.klippy_state === "ready")}
      ${tile("🔌 Controller board", esc((mcu.chip || "").replace("xx", "").toUpperCase() || "–"), `fw ${esc(mcu.version || "–")} · ${mcu.freq ? Math.round(mcu.freq / 1e6) + " MHz" : ""}`)}
      ${tile("🖥️ Host load", num(host.load, 2), `${host.mem_free_kb ? Math.round(host.mem_free_kb / 1024) + " MB free" : ""} · Moonraker ${num(host.moonraker_cpu, 0)}% CPU`, (host.load || 0) < 3)}
      ${tile("🔗 Board link", `${mcu.retransmit ?? 0} retries`, `${mcu.invalid ?? 0} invalid · ${mcu.received ? (mcu.received / 1048576).toFixed(1) + " MB received" : ""}`, !mcu.invalid)}</section>`;
    const fanRow = (name, p, right) => U.fanRing(p, name, right);
    const fans = a.fans.map((f) => fanRow(f.name.replace(/_/g, " "), pct(f.speed), `${pct(f.speed)}% · ${f.rpm ? Math.round(f.rpm).toLocaleString() + " rpm" : f.rpm === 0 ? "0 rpm" : "no tach"}`)).join("")
      + a.pins.filter((x) => x.name === "polar_cooler").map((x) => fanRow("polar cooler", pct(x.value), x.value ? "on" : "off")).join("");
    const heaters = a.heaters.map((h) => `<div style="display:flex;flex-direction:column;gap:6px"><div class="between" style="flex-wrap:nowrap"><span style="font-weight:500">${esc(h.name.replace(/_/g, " "))}</span><span class="mono">${num(h.temperature, 1)}°</span></div><div style="position:relative"><div class="bar" style="height:12px"><i style="width:${Math.min(100, ((h.temperature || 0) / (h.name === "extruder" ? 300 : h.name === "heater_bed" ? 120 : 65)) * 100)}%;background:${h.name === "chamber" ? "linear-gradient(90deg,#12B5A288,#12B5A2)" : "linear-gradient(90deg,#FFB07088,#FF6A1A)"}"></i></div>${h.target > 0 ? `<div class="tmark" style="left:${Math.min(100, (h.target / (h.name === "extruder" ? 300 : h.name === "heater_bed" ? 120 : 65)) * 100)}%"></div>` : ""}</div><div class="mono muted" style="font-size:11px">${h.target > 0 ? `target ${num(h.target, 0)}°` : "target off"} · power ${pct(h.power)}%</div></div>`).join("")
      + a.temp_sensors.map((t) => `<div style="display:flex;flex-direction:column;gap:6px"><div class="between" style="flex-wrap:nowrap"><span style="font-weight:500">${esc(t.name.replace(/_/g, " "))}</span><span class="mono">${num(t.temperature, 1)}°</span></div><div class="bar"><i style="width:${Math.min(100, t.temperature)}%;background:var(--blue)"></i></div><div class="mono muted" style="font-size:11px">measured range ${num(t.min, 1)}° to ${num(t.max, 1)}°</div></div>`).join("");
    const fs = a.filament_sensors[0];
    const light = a.pins.find((x) => x.name === "caselight");
    const sens = [
      ["Filament sensor", fs ? (fs.detected ? ["success", "✅ Detected"] : ["failed", "⚠️ No filament"]) : ["cancelled", "None"], fs ? (fs.enabled ? "enabled" : "disabled") : ""],
      ["Case light", light ? ["cancelled", `💡 ${light.value ? "On" : "Off"}`] : ["cancelled", "–"], "output pin"],
      ["Z tilt", a.z_tilt_applied == null ? ["cancelled", "–"] : [a.z_tilt_applied ? "success" : "failed", a.z_tilt_applied ? "✅ Applied" : "Not applied"], "gantry levelling"],
      ["Probe", ["success", "✅ Ready"], a.probe_last_z != null ? `last Z ${num(a.probe_last_z, 3)} mm` : ""],
      ["Idle timeout", [a.idle.state === "Printing" ? "printing" : "cancelled", `${a.idle.state === "Printing" ? "🔥 " : ""}${esc(a.idle.state || "–")}`], a.idle.printing_time ? dur(a.idle.printing_time) : ""],
      ["Exclude objects", ["cancelled", `🧩 ${a.objects.list.length} object${a.objects.list.length === 1 ? "" : "s"}`], `${a.objects.excluded.length} excluded`],
    ].map(([n, [c, t], s]) => `<div class="tile" style="border:1px solid var(--line);display:flex;flex-direction:column;gap:6px;padding:14px"><div class="k">${n}</div><span class="chip ${c}" style="align-self:flex-start">${t}</span><div class="mono muted" style="font-size:11px">${esc(s)}</div></div>`).join("");
    return `${health}
      <section class="row"><div class="card" style="flex:3 1 440px;display:flex;flex-direction:column;gap:18px">${h2("fan", "Fans and cooling", "c")}<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px">${fans}</div></div>
      <div class="card" style="flex:2 1 340px;display:flex;flex-direction:column;gap:14px">${h2("therm", "Heaters and temperatures")}${heaters}</div></section>
      <section class="card" style="display:flex;flex-direction:column;gap:14px">${h2("act", "Sensors and switches", "c")}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">${sens}</div></section>`;
  }

  async function advanced() {
    const p = cur();
    let a;
    try { a = await papi("/api/advanced"); }
    catch (e) {
      if (e.message === "signed out") return;
      $("#main").innerHTML = `<header class="head"><div>${titleOf(p)}<div class="muted">Advanced</div></div></header><section class="card" id="printer-card"></section><div class="notice">Can't read this printer right now: ${esc(e.message)}</div>`;
      renderPrinterCard(p);
      return;
    }
    state.settings = { ...state.settings, ...(await api("/api/settings")) };
    const mesh = a.bed_mesh.matrix && a.bed_mesh.matrix.length ? U.meshMap(a.bed_mesh.matrix) : null;
    const job = a.job_file;
    const jobRows = job ? [["File", job.filename], ["Slicer", `${job.slicer || "–"} ${job.slicer_version || ""}`], ["Layer height", job.layer_height ? job.layer_height.toFixed(2) + " mm" : "–"], ["Nozzle", job.nozzle ? job.nozzle + " mm" : "–"], ["Filament", job.filament_name || job.filament_type || "–"], ["Estimated time", job.est_time_s ? dur(job.est_time_s) : "–"], ["Estimated filament", job.est_weight_g ? `${num(job.est_weight_g)} g · ${num((job.est_length_mm || 0) / 1000, 1)} m` : "–"], ["File size", mb(job.size)]].map(([k, v]) => `<div class="kv"><span>${k}</span><span class="mono" style="text-align:right;overflow-wrap:anywhere">${esc(v)}</span></div>`).join("") : `<div class="muted">No print is running.</div>`;
    const box = a.box;
    const slots = (box.slots.length ? box.slots : [1, 2, 3, 4].map((n) => ({ slot: n, name: "–", vendor: "", color: "#999999", percent: 0 })))
      .map((sl) => `<div style="padding:16px;border-radius:16px;background:var(--card2);border:1px dashed var(--line);display:flex;flex-direction:column;gap:8px;${box.online ? "" : "opacity:.6"}"><div class="between" style="flex-wrap:nowrap"><span style="font-weight:600">Slot ${sl.slot}</span><span class="mono muted" style="font-size:12px">${sl.min_temp ? `${sl.min_temp}° to ${sl.max_temp}°` : ""}</span></div><div style="display:flex;align-items:center;gap:10px"><span style="width:26px;height:26px;border-radius:13px;background:${esc(sl.color)};box-shadow:inset 0 0 0 1px rgba(0,0,0,.2)"></span><div><div style="font-weight:500">${esc(sl.name)}</div><div class="muted" style="font-size:12px">${esc(sl.vendor || "")}</div></div></div><div class="bar" style="height:6px"><i style="width:${sl.percent || 0}%;background:${esc(sl.color)}"></i></div></div>`).join("");
    const laps = a.timelapses.length ? a.timelapses.slice(0, 6).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" style="display:flex;flex-direction:column;gap:8px;text-decoration:none;color:inherit"><div style="aspect-ratio:1;border-radius:14px;background:${l.thumb ? `center/cover url('${esc(l.thumb)}')` : "linear-gradient(135deg,#46505F,#1B2028)"};position:relative;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)"><svg width="40" height="40" viewBox="0 0 40 40" style="position:absolute;left:50%;top:50%;margin:-20px 0 0 -20px" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="rgba(10,13,18,.65)"/><polygon points="16,12 30,20 16,28" fill="#fff"/></svg></div><div class="ellipsis" style="font-weight:600">${esc(l.name.replace(/^timelapse_/, "").replace(/\.gcode(\.3mf)?_\d{8}_\d{4}\.mp4$/, ""))}</div><div class="mono muted" style="font-size:12px">${mb(l.size)} · ${l.modified ? when(l.modified) : ""}</div></a>`).join("") : `<div class="muted">No timelapse videos yet.</div>`;
    const files = a.gcode_files.slice(0, 6).map((f) => `<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--line)"><span style="width:34px;height:34px;border-radius:9px;background:var(--card2);border:1px solid var(--line);flex:0 0 34px;display:flex;align-items:center;justify-content:center;color:var(--acct)">${icon("file", 17)}</span><span class="ellipsis" style="flex:1;min-width:0">${esc(f.name)}</span><span class="mono muted" style="font-size:12px">${mb(f.size)}</span></div>`).join("");
    const rawTabs = ["print_stats", "extruder", "toolhead", "gcode_move", "heater_bed", "multi_color_controller"].filter((o) => a.raw_objects.includes(o));
    $("#main").innerHTML = `<header class="head"><div>${titleOf(p)}<div class="muted">Advanced · everything this printer reports through Moonraker, read only</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="pill" style="color:var(--text)"><span class="dot"></span>Live · updates every 5 s</span><span class="pill mono">Moonraker API ${esc(a.health.moonraker_api || "–")}</span></div></header>
      <section class="card row" style="align-items:center;justify-content:space-between;gap:24px" id="rec-card"></section>
      <div id="adv-live" style="display:flex;flex-direction:column;gap:22px">${advLive(a)}</div>
      <section class="row">
        <div class="card" style="flex:1 1 320px;display:flex;flex-direction:column;gap:12px"><div class="between">${h2("grid", "Bed map", "b")}<span class="mono muted" style="font-size:12px">${a.objects.list.length} object${a.objects.list.length === 1 ? "" : "s"} on plate</span></div>${U.bedMap(a)}
          <div style="display:flex;flex-direction:column;gap:6px;font-size:12px"><div style="display:flex;align-items:center;gap:8px"><span style="width:14px;height:10px;border-radius:2px;background:var(--acc);opacity:.6"></span><span class="mono ellipsis">${esc(a.objects.current || "no object printing")}</span></div><div class="muted" style="display:flex;align-items:center;gap:8px"><span style="width:14px;border-top:2px dashed var(--cyan)"></span>Probed area${a.bed_mesh.profile ? ` · profile ${esc(a.bed_mesh.profile)}` : ""}</div></div></div>
        <div class="card" style="flex:1 1 320px;display:flex;flex-direction:column;gap:12px"><div class="between">${h2("mesh", "Bed mesh", "c")}<span class="mono muted" style="font-size:12px">${mesh ? `${a.bed_mesh.matrix.length} × ${a.bed_mesh.matrix[0].length}` : ""}</span></div>${mesh ? `${mesh.html}<div style="height:10px;border-radius:5px;background:${U.meshLegend()}"></div><div class="mono muted" style="display:flex;justify-content:space-between;font-size:11px"><span>${mesh.lo >= 0 ? "+" : ""}${mesh.lo.toFixed(3)} mm</span><span>height range</span><span>${mesh.hi >= 0 ? "+" : ""}${mesh.hi.toFixed(3)} mm</span></div><div class="muted" style="font-size:12px">${a.probe_last_z != null ? `Probe check: last Z ${num(a.probe_last_z, 3)} mm` : ""}${a.z_tilt_applied ? " · Z tilt applied" : ""}</div>` : `<div class="muted">No bed mesh loaded.</div>`}</div>
        <div class="card" style="flex:1 1 300px;display:flex;flex-direction:column;gap:10px">${h2("file", "Current job file")}${jobRows}</div></section>
      <section class="card" style="display:flex;flex-direction:column;gap:14px"><div class="between">${h2("box", "Qidi Box and multi-colour")}<span class="chip ${box.online ? "success" : "printing"}">${box.online ? "✅ Box connected" : "📦 No box detected"}</span></div>
        <div class="muted" style="font-size:13px">${box.online ? `Loaded slot: ${esc(box.loaded_slot || "–")}.` : `The printer reports ${box.count || 0} boxes and an external spool as the loaded slot. This is how the panel looks once a box is connected.`}</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">${slots}</div></section>
      <section class="row"><div class="card" style="flex:3 1 460px;display:flex;flex-direction:column;gap:14px"><div class="between">${h2("film", "Timelapses", "p")}<span class="mono muted" style="font-size:12px">${a.timelapses.length} video${a.timelapses.length === 1 ? "" : "s"}</span></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px">${laps}</div></div>
        <div class="card" style="flex:2 1 340px;display:flex;flex-direction:column;gap:6px"><div class="between">${h2("folder", "File library", "b")}<span class="mono muted" style="font-size:12px">${a.gcode_files.length} files · ${Math.min(6, a.gcode_files.length)} shown</span></div>${files}</div></section>
      <section class="card" id="printer-card" style="display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between"></section>
      ${state.auth.enabled ? `<section class="card" id="account-card" style="display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between"></section>` : ""}
      <section class="card" style="display:flex;flex-direction:column;gap:12px"><div class="between">${h2("code", "Raw data explorer")}<span style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${rawTabs.map((o, i) => `<button type="button" class="filter ${i === 0 ? "on" : ""}" data-raw="${esc(o)}">${esc(o)}</button>`).join("")}<select class="input" style="width:auto;max-width:200px" id="raw-sel" aria-label="Other objects"><option value="">more…</option>${a.raw_objects.filter((o) => !rawTabs.includes(o)).map((o) => `<option>${esc(o)}</option>`).join("")}</select></span></div>
        <div class="code mono" id="raw-out">Loading…</div></section>`;
    renderRecCard(a.recording);
    renderPrinterCard(p);
    if (state.auth.enabled) renderAccount();
    wireRaw(rawTabs[0] || "print_stats");
    every(async () => { try { const x = await papi("/api/advanced"); const el = $("#adv-live"); if (el) el.innerHTML = advLive(x); } catch (e) { /* keep last view */ } }, 5000);
  }

  // ---- currency and price per kg (shared by the Advanced page and Manage printers)
  const CURRENCIES = [["$", "US dollar"], ["€", "Euro"], ["£", "British pound"], ["¥", "Yen or yuan"], ["₹", "Indian rupee"], ["৳", "Bangladeshi taka"], ["A$", "Australian dollar"],
    ["C$", "Canadian dollar"], ["NZ$", "New Zealand dollar"], ["CHF", "Swiss franc"], ["kr", "Krona or krone"], ["zł", "Polish złoty"], ["Kč", "Czech koruna"], ["R$", "Brazilian real"],
    ["Mex$", "Mexican peso"], ["₩", "Korean won"], ["₺", "Turkish lira"], ["₫", "Vietnamese dong"], ["฿", "Thai baht"], ["₱", "Philippine peso"], ["RM", "Malaysian ringgit"],
    ["S$", "Singapore dollar"], ["HK$", "Hong Kong dollar"], ["AED", "UAE dirham"], ["SAR", "Saudi riyal"], ["R", "South African rand"]];
  function costControls() {
    const cur = state.settings.currency || "$", known = CURRENCIES.some(([c]) => c === cur);
    return `<div style="display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap">
      <label class="field" style="font-size:12px;color:var(--mut)">Currency<select class="input" id="cur-sel" style="width:230px">${CURRENCIES.map(([c, n]) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(c)}  ·  ${esc(n)}</option>`).join("")}<option value="__other" ${known ? "" : "selected"}>Other…</option></select></label>
      <label class="field" id="cur-other-wrap" style="font-size:12px;color:var(--mut)" ${known ? "hidden" : ""}>Symbol<input class="input" id="cur-other" maxlength="5" value="${known ? "" : esc(cur)}" style="width:80px" placeholder="e.g. Rs"></label>
      <label class="field" style="font-size:12px;color:var(--mut)">Default price per kg<input class="input" id="price" type="number" min="0" step="0.5" value="${esc(state.settings.price_per_kg)}" style="width:110px"></label>
      <span id="cost-msg" role="status" style="font-size:12px;min-height:18px;padding-bottom:10px"></span></div>`;
  }
  function wireCost(root) {
    const msg = root.querySelector("#cost-msg"), sel = root.querySelector("#cur-sel"), other = root.querySelector("#cur-other"), wrap = root.querySelector("#cur-other-wrap"), price = root.querySelector("#price");
    const save = async () => {
      const symbol = sel.value === "__other" ? other.value.trim() : sel.value;
      wrap.hidden = sel.value !== "__other";
      if (!symbol) { msg.style.color = "var(--mut)"; msg.textContent = "Type the symbol to use."; return; }
      try {
        const r = await send("PUT", "/api/settings", { price_per_kg: parseFloat(price.value) || 0, currency: symbol });
        state.settings = { ...state.settings, ...r };
        msg.style.color = "var(--good)"; msg.textContent = `Saved. Amounts now show as ${money(12.5)}.`;
      } catch (e) { msg.style.color = "var(--bad)"; msg.textContent = e.message; }
    };
    sel.onchange = () => { if (sel.value === "__other") { wrap.hidden = false; other.focus(); } else save(); };
    other.onchange = save; price.onchange = save;
  }
  P3D.costControls = costControls; P3D.wireCost = wireCost;

  function renderRecCard(rec) {
    const el = $("#rec-card");
    if (!el) return;
    const on = rec.record;
    el.innerHTML = `<div style="flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:6px">${h2("rec", "Recording")}<div class="muted" style="line-height:1.55;max-width:520px">Off by default. The dashboard reads the printer's own history. Turn recording on to also save temperature curves and filament per layer while a print runs on <strong style="color:var(--text)">${esc(cur().name)}</strong>, as long as this app is running.</div>
      <div style="margin-top:6px">${costControls()}</div></div>
      <div style="flex:1 1 420px;min-width:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">
        <button type="button" class="choice ${on ? "" : "on"}" data-rec="0"><span style="font-weight:600">📜 History only ${on ? "" : `<span class="chip printing" style="margin-left:6px">Active</span>`}</span><span class="muted" style="font-size:12px">Totals, filament and status from the printer. Unrecorded prints are labelled.</span></button>
        <button type="button" class="choice ${on ? "on" : ""}" data-rec="1"><span style="font-weight:600">🔴 Record during prints ${on ? `<span class="chip printing" style="margin-left:6px">Active</span>` : ""}</span><span class="muted" style="font-size:12px">One sample every ${rec.record_interval} s while printing, about 40 KB per print.</span></button></div>`;
    el.querySelectorAll("[data-rec]").forEach((b) => (b.onclick = async () => {
      await send("PATCH", `/api/printers/${state.pid}`, { record: b.dataset.rec === "1" });
      await P3D.refreshPrinters();
      renderRecCard({ ...rec, record: b.dataset.rec === "1" });
    }));
    wireCost(el);
  }

  // The editor for one printer: name, address, colour, (optionally) recording, and removal.
  // opts.withRecord adds the recording switch; opts.onSaved(card) and opts.onRemoved() let the caller react.
  function printerEditor(el, p, opts = {}) {
    if (!el) return;
    el.innerHTML = `<div style="flex:1 1 280px;min-width:0;display:flex;flex-direction:column;gap:10px">${h2("printer", opts.title || "This printer")}
        <div class="muted" style="line-height:1.55">Change how this printer is named or reached. Removing it also deletes its saved history from this app. Nothing is changed on the printer itself.</div>
        <div class="rm-area" style="display:flex;flex-direction:column;gap:8px;align-items:flex-start"><button class="btn rm" type="button" style="background:var(--badbg);color:var(--bad)">Remove this printer…</button></div></div>
      <form class="pf" style="flex:1 1 340px;min-width:0;max-width:440px;display:flex;flex-direction:column;gap:12px">
        <label class="field">Name<input class="input wide pf-name" maxlength="40" value="${esc(p.name)}" required></label>
        <label class="field">Address<input class="input wide mono pf-addr" value="${esc(p.address)}" required></label>
        <div class="field">Colour<div style="display:flex;gap:10px;flex-wrap:wrap">${COLORS.map((c) => `<button type="button" class="swatch ${c.toLowerCase() === p.color.toLowerCase() ? "on" : ""}" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}</div></div>
        ${opts.withRecord ? `<label class="switchrow"><span><span style="font-weight:600">🔴 Record temperature curves</span><span class="muted" style="display:block;font-size:12px;margin-top:2px">Saved while this printer prints, as long as this app is running.</span></span><input type="checkbox" class="pf-rec" role="switch" ${p.record ? "checked" : ""}></label>` : ""}
        <div class="pf-msg" role="status" style="font-size:13px"></div>
        <button class="btn" type="submit" style="align-self:flex-start">Save changes</button></form>`;
    const q = (sel) => el.querySelector(sel);
    let color = p.color;
    el.querySelectorAll("[data-color]").forEach((b) => (b.onclick = () => { color = b.dataset.color; el.querySelectorAll("[data-color]").forEach((x) => x.classList.toggle("on", x === b)); }));
    q(".pf").onsubmit = async (e) => {
      e.preventDefault();
      const msg = q(".pf-msg");
      const body = { name: q(".pf-name").value, address: q(".pf-addr").value, color };
      if (opts.withRecord) body.record = q(".pf-rec").checked;
      try {
        const card = await send("PATCH", `/api/printers/${p.id}`, body);
        await P3D.refreshPrinters();
        msg.style.color = "var(--good)"; msg.textContent = body.address !== p.address ? "Saved. Reconnecting to the new address…" : "Saved.";
        p = { ...p, ...body };
        if (opts.onSaved) opts.onSaved(card);
      } catch (err) { msg.style.color = "var(--bad)"; msg.textContent = err.message; }
    };
    q(".rm").onclick = () => {
      q(".rm-area").innerHTML = `<label class="field" style="width:100%"><span>Type <strong>${esc(p.name)}</strong> to confirm</span><input class="input wide rm-name" autocomplete="off"></label><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn rm-go" type="button" style="background:var(--bad);color:#fff" disabled>Remove and delete its history</button><button class="btn rm-no" type="button">Cancel</button></div>`;
      q(".rm-name").oninput = (ev) => { q(".rm-go").disabled = ev.target.value.trim() !== p.name; };
      q(".rm-no").onclick = () => printerEditor(el, p, opts);
      q(".rm-go").onclick = async () => {
        await api(`/api/printers/${p.id}`, { method: "DELETE" });
        await P3D.refreshPrinters();
        if (state.lastPid === p.id) state.lastPid = null;
        try { if (localStorage.getItem("p3d-last") === String(p.id)) localStorage.removeItem("p3d-last"); } catch (e) { /* ignore */ }
        if (opts.onRemoved) await opts.onRemoved(p); else { state.pid = null; go("#/"); }
      };
    };
  }
  const renderPrinterCard = (p) => printerEditor($("#printer-card"), p);

  function renderAccount() {
    const el = $("#account-card");
    if (!el) return;
    el.innerHTML = `<div style="flex:1 1 280px;min-width:0;display:flex;flex-direction:column;gap:10px">${h2("lock", "Account", "b")}
        <div class="muted" style="line-height:1.55">Signed in as <strong style="color:var(--text)">${esc(state.auth.username)}</strong>. Changing the password signs out every other device.</div>
        <button class="btn" id="signout" type="button" style="align-self:flex-start">${icon("logout", 16, 2)}Sign out</button></div>
      <form id="pw-form" style="flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:12px;max-width:420px">
        <label class="field">Current password<input class="input wide" id="pw-cur" type="password" autocomplete="current-password" required></label>
        <label class="field">New password (8 or more characters)<input class="input wide" id="pw-new" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="field">Repeat new password<input class="input wide" id="pw-rep" type="password" autocomplete="new-password" minlength="8" required></label>
        <div id="pw-msg" role="status" style="font-size:13px"></div>
        <button class="btn" type="submit" style="align-self:flex-start">Change password</button></form>`;
    $("#signout").onclick = async () => { try { await fetch("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ } location.reload(); };
    $("#pw-form").onsubmit = async (e) => {
      e.preventDefault();
      const msg = $("#pw-msg");
      if ($("#pw-new").value !== $("#pw-rep").value) { msg.style.color = "var(--bad)"; msg.textContent = "The new passwords don't match."; return; }
      try {
        await send("POST", "/api/auth/password", { current: $("#pw-cur").value, new: $("#pw-new").value });
        msg.style.color = "var(--good)"; msg.textContent = "Password changed. Other devices were signed out.";
        $("#pw-form").reset();
      } catch (err) { msg.style.color = "var(--bad)"; msg.textContent = err.message; }
    };
  }

  function wireRaw(first) {
    const load = async (name) => {
      document.querySelectorAll("[data-raw]").forEach((b) => b.classList.toggle("on", b.dataset.raw === name));
      $("#raw-out").textContent = "Loading…";
      try { const d = await papi(`/api/raw?object=${encodeURIComponent(name)}`); $("#raw-out").innerHTML = `<span class="k">${esc(name)}</span>:\n${U.prettyJson(d.data)}`; }
      catch (e) { $("#raw-out").textContent = "Could not read this object."; }
    };
    document.querySelectorAll("[data-raw]").forEach((b) => (b.onclick = () => load(b.dataset.raw)));
    $("#raw-sel").onchange = (e) => { if (e.target.value) load(e.target.value); };
    load(first);
  }

  Object.assign(P3D.pages, { overview, prints, print, advanced });
  P3D.renderPrintsTable = renderPrintsTable;
  P3D.printerEditor = printerEditor;
})();
