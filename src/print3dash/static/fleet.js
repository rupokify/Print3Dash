/* All printers, adding a printer, and the first-run flow (welcome, then the import progress screen). */
(() => {
  const { state, $, api, send, money, every, go, standalone, ensureShell, BRAND } = P3D;
  const { esc, icon, h2, num, dur, hhmm, when, grams } = U;
  const thumb = (rel, pid) => U.thumbUrl(rel, pid);
  const COLORS = ["#FF7A2F", "#12B5A2", "#4361EE", "#C94DAB", "#E5A50A", "#7A8699"];
  const MAT_GRAD = { PETG: "linear-gradient(135deg,#FF9A55,#9A3A0C)", PLA: "linear-gradient(135deg,#43D9C5,#0F5A52)", ABS: "linear-gradient(135deg,#8AA4FF,#27388A)", "PA-CF": "linear-gradient(135deg,#F5C451,#6B5410)", TPU: "linear-gradient(135deg,#E58AD0,#6B2B5C)" };
  const grad = (m) => MAT_GRAD[m] || "linear-gradient(135deg,#7A8699,#2F3846)";
  const layered = (g) => `repeating-linear-gradient(0deg,rgba(0,0,0,.2) 0 2px,transparent 2px 5px),${g}`;

  // ---------------------------------------------------------------- all printers
  const CHIP = {
    printing: ["🔥 Printing", "var(--runbg)", "var(--acct)"], paused: ["⏸️ Paused", "var(--runbg)", "var(--acct)"],
    idle: ["😴 Idle", "var(--card2)", "var(--mut)"], offline: ["⚠️ Offline", "var(--badbg)", "var(--bad)"],
    connecting: ["Connecting…", "var(--card2)", "var(--mut)"],
  };

  function cardHtml(p) {
    const [label, bg, fg] = CHIP[p.status] || CHIP.connecting;
    const tile = (k, v) => `<div style="padding:10px 12px;border-radius:12px;background:var(--card2);min-width:0"><div style="font-size:11px;color:var(--mut)">${k}</div><div class="mono ellipsis">${v}</div></div>`;
    const t = (x) => (x && x.temp != null ? `${Math.round(x.temp)}°` : "–");
    let body = "";
    if (p.import && p.import.state === "running") {
      body = `<div style="display:flex;flex-direction:column;gap:10px;padding:10px 0"><div style="font-weight:600;display:flex;align-items:center;gap:8px"><span class="pulse" style="width:8px;height:8px;border-radius:4px;background:var(--acc)"></span>Importing history</div><div class="bar" style="height:10px"><i style="width:${p.import.pct}%"></i></div><div class="mono muted" style="font-size:12px">${p.import.pct}% · you can use the dashboard while this finishes</div></div>`;
    } else if (p.status === "printing" || p.status === "paused") {
      const j = p.job || {};
      const eta = p.status === "paused" ? "paused" : j.remaining != null ? `${dur(j.remaining)} left · ${hhmm(j.eta)}` : "";
      body = `<div style="display:flex;gap:14px;align-items:center"><div style="width:84px;height:84px;border-radius:16px;flex:0 0 84px;background:var(--card2);border:1px solid var(--line);overflow:hidden;display:flex;align-items:center;justify-content:center">${j.thumb ? `<img alt="" src="${thumb(j.thumb, p.id)}" style="width:100%;height:100%;object-fit:contain">` : ""}</div>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px"><div class="ellipsis" style="font-weight:600">${esc((p.filename || "").replace(/\.gcode\.3mf$|\.3mf$|\.gcode$/i, ""))}</div>
        <div style="height:10px;border-radius:5px;background:var(--line);overflow:hidden"><div style="width:${p.progress || 0}%;height:100%;border-radius:5px;background:linear-gradient(90deg,#FFB070,${esc(p.color)})"></div></div>
        <div style="display:flex;justify-content:space-between;gap:8px;font-size:12px"><span class="mono" style="font-weight:500">${p.progress || 0}%</span><span class="mono muted">${esc(eta)}</span></div></div></div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${tile("Nozzle", t(p.nozzle))}${tile("Bed", t(p.bed))}${tile("Material", esc(j.material || "–"))}</div>`;
    } else if (p.status === "idle") {
      const lp = p.last_print;
      body = `<div style="display:flex;gap:14px;align-items:center"><div style="width:84px;height:84px;border-radius:16px;flex:0 0 84px;background:var(--card2);border:1px solid var(--line);overflow:hidden;display:flex;align-items:center;justify-content:center">${lp && lp.thumb ? `<img alt="" src="${thumb(lp.thumb, p.id)}" style="width:100%;height:100%;object-fit:contain">` : ""}</div>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">${lp ? `<div style="font-size:12px;color:var(--mut)">Last print · ${when(lp.start)}</div><div class="ellipsis" style="font-weight:600">${esc(lp.name)}</div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${U.chip(lp.group)}<span class="mono muted" style="font-size:12px">${num(lp.grams)} g · ${dur(lp.duration)}</span></div>` : `<div class="muted">No prints yet</div>`}</div></div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${tile("Nozzle", t(p.nozzle))}${tile("Bed", t(p.bed))}${tile("Material", esc(lp ? lp.material : "–"))}</div>`;
    } else if (p.status === "offline") {
      const seen = p.last_seen ? `Last seen ${when(p.last_seen)}.` : "It hasn't answered yet.";
      body = `<div style="padding:16px;border-radius:14px;background:var(--badbg);color:var(--bad);line-height:1.5;font-weight:500">⚠️ Can't reach this printer. ${esc(seen)} Check that it is on and on the network. Retrying every few seconds.</div><span class="mono muted" style="font-size:12px;overflow-wrap:anywhere">${esc(p.error || "")}</span>`;
    } else {
      body = `<div class="muted" style="padding:18px 0">Connecting to ${esc(p.address)}…</div>`;
    }
    return `<div class="pcardx" style="border-top-color:${esc(p.color)};opacity:${p.status === "offline" ? 0.88 : 1}">
      <div style="display:flex;align-items:center;gap:10px;min-width:0"><span style="width:12px;height:12px;border-radius:6px;background:${esc(p.color)};flex:0 0 12px"></span>
        <div style="min-width:0;flex:1"><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:19px;font-weight:600;line-height:1.1" class="ellipsis"><a class="cardlink" href="#/p/${p.id}">${esc(p.name)}</a></div><div class="mono muted ellipsis" style="font-size:11px">${esc(p.address)}</div></div>
        <span style="padding:5px 11px;border-radius:999px;font-size:12px;font-weight:600;background:${bg};color:${fg};white-space:nowrap">${label}</span>
        <a class="editbtn" href="#/printers/${p.id}" aria-label="Edit ${esc(p.name)}" title="Edit ${esc(p.name)}">${icon("edit", 16, 2)}</a></div>${body}${P3D.spoolRow(p)}</div>`;
  }

  function renderCards() {
    const el = $("#fcards");
    if (!el) return;
    el.innerHTML = state.printers.map(cardHtml).join("");
    const n = state.printers, c = (s) => n.filter((p) => p.status === s).length;
    const parts = [`${n.length} printer${n.length === 1 ? "" : "s"}`, c("printing") ? `${c("printing")} printing 🔥` : null, c("paused") ? `${c("paused")} paused` : null,
      c("idle") ? `${c("idle")} idle` : null, c("offline") ? `${c("offline")} offline` : null].filter(Boolean);
    if ($("#fsub")) $("#fsub").textContent = parts.join(" · ");
  }

  async function fleet() {
    $("#main").innerHTML = `<header class="head"><div><h1>All printers</h1><div class="muted" id="fsub"></div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="pill">${icon("cal", 16)}Last 30 days</span><a class="btn" href="#/printers" style="border-radius:999px">${icon("settings", 16, 2)}Manage printers</a><a class="btn primary" href="#/add" style="border-radius:999px">+ Add printer</a></div></header>
      <section class="cards" id="fcards"></section><div id="fbody" style="display:flex;flex-direction:column;gap:22px"></div>`;
    state.hooks.printers = renderCards;
    renderCards();
    await loadFleet();
    every(loadFleet, 60000);
  }

  async function loadFleet() {
    const [f, s] = await Promise.all([api("/api/fleet"), api("/api/settings")]);
    state.settings = { ...state.settings, ...s };
    if (state.page !== "fleet" || !$("#fbody")) return;
    const k = f.kpis, sr = f.series;
    const filVal = k.grams >= 1000 ? [(k.grams / 1000).toFixed(2), "kg"] : [Math.round(k.grams), "g"];
    const diff = k.finished - k.finished_prev;
    const kpis = [
      { l: "Prints finished", v: k.finished, u: "prints", d: k.finished_prev ? `${diff >= 0 ? "+" : ""}${diff} vs previous ${f.days} days` : "first period recorded", c: diff >= 0 ? "var(--good)" : "var(--bad)", i: "check", s: U.spark(sr.prints, "var(--acc)") },
      { l: "Success rate", v: k.success_rate ?? "–", u: "%", d: `${k.failed} failed, ${k.cancelled} cancelled`, c: k.failed ? "var(--warn)" : "var(--mut)", i: "shield", s: U.spark(sr.success_rate, "var(--cyan)") },
      { l: "Filament extruded", v: filVal[0], u: filVal[1], d: `≈ ${k.spools} spools · ${k.length_m} m · ${money(k.cost)}`, c: "var(--mut)", i: "spool", s: U.spark(sr.grams, "var(--blue)") },
      { l: "Print time", v: Math.round(k.hours), u: "h", d: k.avg_hours ? `avg ${dur(k.avg_hours * 3600)} per print` : "no prints yet", c: "var(--mut)", i: "clock", s: U.spark(sr.hours, "var(--pink)") },
    ].map((x) => `<div class="card kpi"><span class="ib">${icon(x.i)}</span><div class="muted" style="font-size:13px">${x.l}</div><div style="display:flex;align-items:baseline;gap:6px"><span class="mono" style="font-size:32px;font-weight:500">${x.v}</span><span class="muted" style="font-size:16px">${x.u}</span></div><div style="font-size:12px;font-weight:500;color:${x.c}">${esc(x.d)}</div>${x.s}</div>`).join("");
    const top = Math.max(...f.usage.map((u) => u.grams), 1);
    const usage = f.usage.map((u) => `<div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;gap:8px"><span style="display:flex;align-items:center;gap:8px;font-weight:500"><span class="tag-dot" style="background:${esc(u.color)};width:10px;height:10px"></span>${esc(u.name)}</span><span class="mono" style="font-size:12px"><span class="muted">${u.success_rate == null ? "no prints" : u.success_rate + "% ok"} · </span>${grams(u.grams)}</span></div><div style="height:12px;border-radius:6px;background:var(--line);box-shadow:inset 0 1px 2px rgba(0,0,0,.12)"><div style="width:${(u.grams / top) * 100}%;height:100%;border-radius:6px;background:linear-gradient(90deg,${esc(u.color)}AA,${esc(u.color)});box-shadow:0 2px 8px ${esc(u.color)}55"></div></div></div>`).join("");
    $("#fbody").innerHTML = `<section class="kpis">${kpis}</section>
      <section class="row"><div class="card" style="flex:1 1 300px;display:flex;flex-direction:column;gap:16px"><div class="between">${h2("layers", "Filament by printer", "c")}<span class="mono muted" style="font-size:12px">${f.days} days</span></div>${usage}</div>
      <div class="card" id="recent" style="flex:3 1 620px"></div></section>`;
    state.q.printer = "";
    await P3D.renderPrintsTable($("#recent"), 8, { all: true, link: true });
  }

  // ---------------------------------------------------------------- add a printer (shared by the welcome step)
  function stepper(active) {
    const mk = (n, name, st) => {
      const done = st === "done", on = st === "active";
      return `<li style="display:flex;align-items:center;gap:10px"><span style="display:flex;align-items:center;gap:8px"><span style="width:28px;height:28px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;background:${done ? "var(--good)" : on ? "var(--acc)" : "var(--card)"};color:${done ? "#fff" : on ? "var(--onacc)" : "var(--mut)"};border:1px solid ${done ? "var(--good)" : on ? "var(--acc)" : "var(--line)"}">${done ? "✓" : n}</span><span style="font-weight:${on ? 700 : 500};color:${done || on ? "var(--text)" : "var(--mut)"}">${name}</span></span>${n < 3 ? `<span style="width:36px;height:2px;border-radius:1px;background:${done ? "var(--good)" : "var(--line)"}"></span>` : ""}</li>`;
    };
    const st = (i) => (i < active ? "done" : i === active ? "active" : "todo");
    return `<ol class="stepper" aria-label="Setup steps">${mk(1, "Create login", "done")}${mk(2, "Add your printer", st(2))}${mk(3, "Import history", st(3) === "active" && active === 4 ? "done" : st(3))}</ol>`;
  }

  function formHtml(first) {
    const nextColor = COLORS[state.printers.length % COLORS.length];
    return `<form id="pform" style="display:flex;flex-direction:column;gap:16px" novalidate>
      <label class="field">Name<input class="input wide" id="pn" maxlength="40" value="${first ? "Workshop" : `Printer ${state.printers.length + 1}`}" required></label>
      <label class="field">Printer address<input class="input wide mono" id="pa" placeholder="192.168.1.50" autocomplete="off" autocapitalize="none" spellcheck="false" required>
        <span class="muted" style="font-weight:400;font-size:12px;line-height:1.5">Find it in the Qidi Maker app, or on the printer's screen under Settings, Network. It looks like four numbers separated by dots.</span></label>
      <div class="field">Colour<div style="display:flex;gap:10px;flex-wrap:wrap">${COLORS.map((c) => `<button type="button" class="swatch ${c === nextColor ? "on" : ""}" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}</div></div>
      <label class="switchrow"><span><span style="font-weight:600">🔴 Record temperature curves</span><span class="muted" style="display:block;font-size:12px;margin-top:2px">Off by default. Totals and filament always come from the printer's history.</span></span><input type="checkbox" id="prec" role="switch"></label>
      <div id="pres" aria-live="polite"></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><button class="btn primary" id="padd" type="submit">${first ? "Connect and import history" : "Add printer"}</button><button class="btn" id="ptest" type="button">Test connection</button></div></form>`;
  }

  function wireForm(first) {
    let color = COLORS[state.printers.length % COLORS.length], okFor = null;
    const res = $("#pres");
    document.querySelectorAll("[data-color]").forEach((b) => (b.onclick = () => { color = b.dataset.color; document.querySelectorAll("[data-color]").forEach((x) => x.classList.toggle("on", x === b)); }));
    const showOk = (r) => {
      res.innerHTML = `<div class="okbox"><div style="font-weight:600">✅ Connected</div><div class="mono" style="font-size:12px;line-height:1.7;color:var(--text)">${esc((r.klippy_state || "unknown").replace(/^./, (c) => c.toUpperCase()))} · Moonraker API ${esc(r.moonraker_api || "?")}<br>${r.camera ? "📷 Camera found" : "📷 No camera"} · 🎬 ${r.timelapses} timelapse${r.timelapses === 1 ? "" : "s"} · 📁 ${r.files} file${r.files === 1 ? "" : "s"}<br>🧾 ${r.prints} print${r.prints === 1 ? "" : "s"} in history will be imported</div></div>`;
    };
    const showErr = (m) => { res.innerHTML = `<div class="notice" role="alert"><div style="font-weight:600;margin-bottom:4px">⚠️ ${esc(m.split(". ")[0])}.</div><div style="font-size:13px;line-height:1.55">${esc(m.split(". ").slice(1).join(". "))}</div></div>`; };
    async function test() {
      const addr = $("#pa").value.trim();
      okFor = null;
      if (!addr) { showErr("Enter the printer's address first. Look in the Qidi Maker app or the printer's Network settings."); return false; }
      res.innerHTML = `<div class="muted" style="display:flex;gap:8px;align-items:center"><svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 019 9"/></svg>Connecting to ${esc(addr)}…</div>`;
      $("#ptest").disabled = $("#padd").disabled = true;
      try { const r = await send("POST", "/api/printers/test", { address: addr }); okFor = addr; showOk(r); return true; }
      catch (e) { showErr(e.message); return false; }
      finally { $("#ptest").disabled = $("#padd").disabled = false; }
    }
    $("#ptest").onclick = test;
    $("#pform").onsubmit = async (e) => {
      e.preventDefault();
      const addr = $("#pa").value.trim();
      if (okFor !== addr && !(await test())) return;
      $("#padd").disabled = true;
      try {
        const p = await send("POST", "/api/printers", { name: $("#pn").value, address: addr, color, record: $("#prec").checked });
        await P3D.refreshPrinters();
        go(`#/import/${p.id}`);
      } catch (err) { showErr(err.message); $("#padd").disabled = false; }
    };
    $("#pa").focus();
  }

  async function add() {
    $("#main").innerHTML = `<header class="head"><div><h1>Add a printer</h1><div class="muted">Any printer that runs Klipper with Moonraker works, including Qidi's Plus 4, Plus 5, Q1 Pro and X-Max 3. Print3Dash only reads from it.</div></div></header>
      <section class="card" style="max-width:560px">${formHtml(false)}</section>`;
    wireForm(false);
  }

  async function welcome() {
    if (state.printers.length) return go("#/");
    state.pid = null; state.page = "welcome";
    standalone(`<div class="onb">${`<div class="brand">${BRAND("lg3")}Print3Dash</div>`}${stepper(2)}
      <div class="card" style="width:100%;max-width:540px;padding:32px;border-radius:24px;display:flex;flex-direction:column;gap:16px">
        <div><h1 style="font-size:30px">Welcome 👋 Let's connect your printer</h1><div class="muted" style="margin-top:8px;line-height:1.55">Print3Dash only reads from your printer. It never changes anything on it. You can add more printers later.</div></div>
        ${formHtml(true)}
        <div class="muted" style="font-size:12px;line-height:1.5">Recording of temperature curves is off. You can turn it on later under Advanced.</div></div></div>`);
    wireForm(true);
  }

  // ---------------------------------------------------------------- import progress (the first-run screen)
  const TIPS = ["Turn on recording in Advanced to also save temperature curves for future prints.",
    "Add more printers any time from the Printers list in the sidebar.",
    "Filament weights come from your slicer, so they match what QIDIStudio estimated.",
    "Prints you did while recording was off are labelled \"not recorded\", never shown as empty charts."];

  const VASE = "M100 222 C88 190 90 160 108 140 C120 126 120 110 112 92 L188 92 C180 110 180 126 192 140 C210 160 212 190 200 222 C180 236 120 236 100 222Z";

  async function importing(id) {
    const printer = P3D.printerById(id);
    if (!printer) return go("#/");
    state.pid = null; state.page = "import";
    const first = state.printers.length === 1;
    standalone(`<div class="onb"><div class="brand">${BRAND("lg4")}Print3Dash</div>${first ? stepper(3) : ""}
      <div class="impcard" id="impcard">
        <div class="between" style="align-items:center"><div class="pill" style="color:var(--text)"><span class="tag-dot" style="background:${esc(printer.color)};width:10px;height:10px"></span><strong>${esc(printer.name)}</strong><span class="mono muted" style="font-size:12px">${esc(printer.address)}</span></div><span id="i-eta" style="padding:6px 12px;border-radius:999px;font-size:12px;font-weight:600"></span></div>
        <div class="impgrid">
          <div style="flex:1 1 360px;min-width:0;display:flex;flex-direction:column;gap:18px">
            <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
              <div class="vasebox"><svg viewBox="0 0 300 290" width="200" height="210" style="display:block" role="img" aria-label="A vase being printed as the import progresses">
                <defs><linearGradient id="vsh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#B84A12"/><stop offset="0.38" stop-color="#FF9A55"/><stop offset="0.62" stop-color="#FF7A2F"/><stop offset="1" stop-color="#7A2E0A"/></linearGradient>
                <pattern id="vl" width="6" height="5" patternUnits="userSpaceOnUse"><rect width="6" height="1.2" y="3.8" fill="#000" opacity="0.22"/></pattern>
                <clipPath id="vclip"><rect id="vrect" x="0" y="222" width="300" height="300"/></clipPath></defs>
                <polygon points="150,168 285,218 150,268 15,218" style="fill:var(--card2);stroke:var(--plate)" stroke-width="1.5"/><ellipse cx="150" cy="222" rx="70" ry="16" fill="#000" opacity="0.22"/>
                <path d="${VASE}" fill="none" style="stroke:var(--mut)" stroke-width="1.4" stroke-dasharray="4 4" opacity="0.8"/>
                <g clip-path="url(#vclip)"><path d="${VASE}" fill="url(#vsh)"/><path d="${VASE}" fill="url(#vl)"/></g>
                <rect id="vn1" x="140" y="182" width="20" height="30" rx="4" style="fill:var(--plate)"/><polygon id="vn2" points="144,212 156,212 150,226" fill="#FF7A2F"/><circle id="vn3" cx="150" cy="226" r="5" fill="#43D9C5"/><circle id="vn4" cx="150" cy="226" r="11" fill="#43D9C5" opacity="0.25"/></svg></div>
              <div style="flex:1 1 150px;min-width:0;display:flex;flex-direction:column;gap:6px"><div class="mono" style="font-size:54px;font-weight:500;line-height:1"><span id="i-pct">0</span><span style="font-size:24px;color:var(--mut)">%</span></div>
                <h1 id="i-head" style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:24px;line-height:1.15"></h1><div id="i-lead" class="muted" style="line-height:1.5;font-size:13px"></div></div></div>
            <div style="height:12px;border-radius:6px;background:var(--line);overflow:hidden"><div class="shim" id="i-bar" style="width:0;height:100%;border-radius:6px;background-color:var(--acc);transition:width .5s ease"></div></div>
            <div id="i-stages" style="display:flex;flex-direction:column;gap:2px"></div></div>
          <div style="flex:1 1 360px;min-width:0;display:flex;flex-direction:column;gap:16px"><div id="i-counters" class="grid3"></div><div id="i-right" style="flex:1;display:flex;flex-direction:column"></div></div></div>
        <div id="i-foot" class="impfoot"><div class="muted" style="display:flex;gap:8px;align-items:center;min-width:0;flex:1 1 320px;font-size:13px">💡 <span id="i-tip">${esc(TIPS[0])}</span></div><button class="btn" id="i-now" type="button">Open dashboard now</button></div></div></div>`);

    const dash = () => go(printer && P3D.printerById(id) ? `#/p/${id}` : "#/");
    $("#i-now").onclick = dash;
    let tip = 0, lastKey = {}, lastTop = null, summary = null;
    every(() => { tip = (tip + 1) % TIPS.length; const el = $("#i-tip"); if (el) el.textContent = TIPS[tip]; }, 6000);

    const etaText = (p) => {
      if (p.state === "done") return `Finished in ${dur(p.elapsed)}`;
      if (p.state === "error") return "Paused";
      if (p.eta == null) return "Estimating time…";
      return p.eta < 60 ? `About ${Math.max(5, Math.round(p.eta / 5) * 5)} seconds left` : `About ${Math.max(1, Math.round(p.eta / 60))} min left`;
    };

    function paint(p) {
      const stage = p.state === "done" ? "done" : p.state === "error" ? "error" : p.found === 0 ? "early" : "mid";
      $("#i-pct").textContent = p.pct;
      const y = Math.round(222 - (p.pct / 100) * 130);
      $("#vrect").setAttribute("y", y);
      $("#vn1").setAttribute("y", y - 40); $("#vn2").setAttribute("points", `144,${y - 10} 156,${y - 10} 150,${y + 4}`);
      $("#vn3").setAttribute("cy", y + 4); $("#vn4").setAttribute("cy", y + 4);
      $("#i-head").textContent = { early: "Connecting to your printer", mid: "Reading your print history", error: "Lost the connection", done: "All set, you're ready to go" }[stage];
      $("#i-lead").textContent = { early: "This takes about a minute the first time. You can open the dashboard now and it will keep filling in.", mid: "This takes about a minute the first time. You can open the dashboard now and it will keep filling in.", error: "Nothing is lost. Your progress is saved.", done: "Everything from your printer is in." }[stage];
      const eta = $("#i-eta");
      eta.textContent = etaText(p);
      const sty = { early: ["var(--card)", "var(--mut)"], mid: ["var(--runbg)", "var(--acct)"], error: ["var(--badbg)", "var(--bad)"], done: ["var(--goodbg)", "var(--good)"] }[stage];
      eta.style.background = sty[0]; eta.style.color = sty[1];
      const bar = $("#i-bar");
      bar.style.width = `${p.pct}%`;
      bar.style.backgroundColor = stage === "error" ? "var(--bad)" : stage === "done" ? "var(--good)" : "var(--acc)";

      const sk = JSON.stringify(p.stages);
      if (sk !== lastKey.stages) {
        lastKey.stages = sk;
        $("#i-stages").innerHTML = p.stages.map((s, i) => {
          const mark = { done: "✓", warn: "!", todo: String(i + 1), active: "" }[s.status];
          const bg = { done: "var(--good)", active: "var(--acc)", warn: "var(--bad)", todo: "var(--card2)" }[s.status];
          const fg = { done: "#fff", active: "var(--onacc)", warn: "#fff", todo: "var(--mut)" }[s.status];
          const spin = s.status === "active" ? `<svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 019 9"/></svg>` : mark;
          return `<div style="display:flex;gap:12px;align-items:flex-start;padding:9px 0"><span style="width:24px;height:24px;border-radius:12px;flex:0 0 24px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;background:${bg};color:${fg}">${spin}</span><div style="min-width:0;flex:1"><div style="font-weight:${s.status === "active" || s.status === "warn" ? 700 : 500};color:${s.status === "warn" ? "var(--bad)" : s.status === "todo" ? "var(--mut)" : "var(--text)"}">${esc(s.label)}</div><div class="mono muted" style="font-size:12px;margin-top:2px">${esc(s.status === "todo" ? "waiting" : s.detail)}</div></div></div>`;
        }).join("");
      }
      const kg = p.grams >= 1000 ? `${(p.grams / 1000).toFixed(1)} kg` : `${Math.round(p.grams)} g`;
      const ck = JSON.stringify([p.found, p.total, kg, p.hours, stage]);
      if (ck !== lastKey.counters) {
        lastKey.counters = ck;
        const c = (l, v, s) => `<div style="padding:14px;border-radius:16px;background:var(--card);border:1px solid var(--line);min-width:0"><div style="font-size:12px;color:var(--mut)">${l}</div><div class="mono" style="font-size:26px;font-weight:500;margin-top:2px">${v}</div><div class="mono muted" style="font-size:11px">${s}</div></div>`;
        $("#i-counters").innerHTML = c("Prints found", stage === "early" ? "–" : p.found, p.total ? `of ${p.total} in history` : "in history")
          + c("Filament", stage === "early" ? "–" : kg, stage === "done" ? "extruded in total" : "extruded so far") + c("Print time", stage === "early" ? "–" : `${Math.round(p.hours)} h`, "of printing");
      }
      $("#i-foot").style.display = stage === "early" || stage === "mid" ? "flex" : "none";

      const right = $("#i-right");
      const rk = stage === "early" ? "early" : stage === "done" ? "done" : `feed:${stage}`;
      if (stage === "mid" || stage === "error") {
        const top = p.feed[0] ? `${p.feed[0].name}|${p.feed[0].start}` : "";
        const fk = JSON.stringify([p.feed.map((f) => f.name + f.start), p.oldest, p.newest, stage]);
        if (fk !== lastKey.feed) {
          const isNew = top && top !== lastTop && lastKey.rk === rk;
          lastTop = top; lastKey.feed = fk;
          const ops = [1, 0.85, 0.65, 0.45, 0.28];
          const span = p.newest && p.oldest ? Math.min(100, Math.round(((p.newest - p.oldest) / Math.max(1, (p.newest - (p.oldest_total || p.oldest)))) * 100)) : 0;
          const rows = p.feed.map((f, i) => `<div class="${i === 0 && isNew ? "newrow" : ""}" style="display:flex;gap:12px;align-items:center;padding:8px 10px;border-radius:14px;opacity:${ops[i] || 0.25};background:${i === 0 && stage === "mid" ? "var(--card2)" : "transparent"}"><div style="width:44px;height:44px;border-radius:12px;flex:0 0 44px;background:${layered(grad(f.material))};box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)"></div><div style="min-width:0;flex:1"><div class="ellipsis" style="font-weight:600">${esc(f.name)}</div><div style="font-size:12px;color:var(--mut)">${U.day(f.start)} · ${esc(f.material)}</div></div><div style="text-align:right"><div class="mono">${num(f.grams)} g</div><div style="font-size:12px">${f.group === "success" ? "✅" : f.group === "printing" ? "🔥" : "❌"}</div></div></div>`).join("");
          const pctBack = p.total ? Math.round((p.found / p.total) * 100) : 0;
          right.innerHTML = `<div style="flex:1;padding:18px;border-radius:20px;background:var(--card);border:1px solid var(--line);display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-weight:600;display:flex;align-items:center;gap:8px"><span class="pulse" style="width:8px;height:8px;border-radius:4px;background:var(--acc)"></span>Just imported</span><span class="mono muted" style="font-size:12px">newest first, going back in time</span></div>${rows}
            <div style="display:flex;align-items:center;gap:10px;padding-top:4px"><div style="flex:1;height:6px;border-radius:3px;background:var(--line);overflow:hidden"><div style="width:${pctBack}%;height:100%;background:linear-gradient(90deg,var(--cyan),var(--acc))"></div></div><span class="mono muted" style="font-size:11px;white-space:nowrap">${p.newest ? U.day(p.newest) : ""} ← ${p.oldest ? U.day(p.oldest) : ""}</span></div></div>
            ${stage === "error" ? `<div role="alert" class="notice" style="margin-top:12px;display:flex;flex-direction:column;gap:10px"><div style="font-weight:600">⚠️ The printer stopped answering</div><div style="font-size:13px;line-height:1.55">We kept the ${p.found} prints already imported and will carry on from there once the printer is back. Check that it is on and on the network.</div><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="i-retry" type="button" style="background:var(--card);color:var(--text)">Retry now</button><button class="btn" id="i-cont" type="button" style="background:transparent;border:1px solid currentColor;color:inherit">Continue with what we have</button></div></div>` : ""}`;
          if (stage === "error") {
            $("#i-retry").onclick = () => send("POST", `/api/printers/${id}/import/retry`);
            $("#i-cont").onclick = dash;
          }
        }
        lastKey.rk = rk;
      } else if (rk !== lastKey.rk) {
        lastKey.rk = rk; lastKey.feed = null;
        if (stage === "early") {
          right.innerHTML = `<div style="flex:1;padding:22px;border-radius:20px;background:var(--card);border:2px dashed var(--line);display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center;text-align:center;color:var(--mut)"><div style="font-size:30px">🧵</div><div style="font-weight:600;color:var(--text)">Your first prints will appear here</div><div style="font-size:13px;line-height:1.5;max-width:300px">Print3Dash starts with the most recent print and works back through your history.</div></div>`;
        } else {
          right.innerHTML = `<div id="i-done" style="flex:1;padding:22px;border-radius:20px;background:var(--card);border:1px solid var(--line);display:flex;flex-direction:column;gap:12px;justify-content:center"><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:22px;font-weight:600">🎉 Your dashboard is ready</div><div class="muted" style="line-height:1.55;font-size:13px">${p.found} print${p.found === 1 ? "" : "s"}${p.oldest ? ` from ${U.day(p.oldest)} to ${U.day(p.newest)}` : ""}, ${kg} of filament. From now on it updates itself.</div><div id="i-sum" class="grid3"></div><button class="btn primary" id="i-open" type="button" style="align-self:flex-start;padding:14px 24px">Open dashboard →</button></div>`;
          $("#i-open").onclick = dash;
          if (!summary) {
            api(`/api/overview?printer=${id}&days=30`).then((o) => {
              const g = o.series.grams, i = g.indexOf(Math.max(...g, 0));
              const best = o.materials[0];
              summary = [["Busiest day", g[i] > 0 ? `${U.day(new Date(o.series.dates[i] + "T12:00:00") / 1000)} · ${Math.round(g[i])} g` : "–"], ["Most used", best ? `${best.name} · ${Math.round((best.grams / o.materials.reduce((a, m) => a + m.grams, 0)) * 100)}%` : "–"], ["Success rate", o.kpis.success_rate != null ? `${o.kpis.success_rate}%` : "–"]];
              const el = $("#i-sum");
              if (el) el.innerHTML = summary.map(([k, v]) => `<div style="padding:12px 14px;border-radius:14px;background:var(--card2);min-width:0"><div style="font-size:12px;color:var(--mut)">${k}</div><div class="mono" style="overflow-wrap:anywhere">${esc(v)}</div></div>`).join("");
            }).catch(() => {});
          }
        }
      }
      return stage;
    }

    const timer = setInterval(tick, 800);
    state.timers.push(timer);
    async function tick() {
      let p;
      try { p = await api(`/api/printers/${id}/import`); }
      catch (e) { if (e.status === 404) go("#/"); return; }
      if (paint(p) === "done") { clearInterval(timer); }
    }
    tick();
  }

  // ---------------------------------------------------------------- manage printers
  const statusChip = (p) => {
    if (p.import && p.import.state === "running") return ["⏳ Importing " + p.import.pct + "%", "var(--runbg)", "var(--acct)"];
    return CHIP[p.status] || CHIP.connecting;
  };
  const headHtml = (p) => {
    const [label, bg, fg] = statusChip(p);
    return `<span style="width:14px;height:14px;border-radius:7px;background:${esc(p.color)};flex:0 0 14px"></span>
      <div style="flex:1 1 200px;min-width:0"><div class="ellipsis" style="font-weight:600;font-size:16px">${esc(p.name)}</div><div class="mono muted ellipsis" style="font-size:12px">${esc(p.address)}</div></div>
      <span class="mstatus" style="padding:5px 11px;border-radius:999px;font-size:12px;font-weight:600;background:${bg};color:${fg};white-space:nowrap">${label}</span>
      <span class="chip cancelled">${p.record ? "📈 Recording on" : "📜 History only"}</span>
      <a class="btn" href="#/p/${p.id}">Open</a>
      <button class="btn mbtn" type="button" data-id="${p.id}" aria-expanded="false">${icon("edit", 16, 2)}Edit</button>`;
  };

  async function manage(openId) {
    $("#main").innerHTML = `<header class="head"><div><h1>Manage printers</h1><div class="muted">Rename, recolour or change the address of a printer, turn recording on or off, or remove it.</div></div>
      <a class="btn primary" href="#/add" style="border-radius:999px">+ Add printer</a></header><section class="card" id="mlist" style="display:flex;flex-direction:column;gap:12px"></section>
      <section class="card" id="spool-card" style="display:flex;flex-direction:column;gap:14px"></section>
      <section class="card" id="cost-card" style="display:flex;flex-direction:column;gap:12px"></section>`;
    P3D.spoolSourceCard($("#spool-card")).catch(() => { $("#spool-card").remove(); });
    $("#cost-card").innerHTML = `${h2("coin", "Currency and price", "c")}<div class="muted" style="line-height:1.55;max-width:620px">Used for what each print cost and for the value of your spools, on every printer. A spool's own price is used first when you have given it one. The default price per kg is used for everything else.</div>${P3D.costControls()}`;
    P3D.wireCost($("#cost-card"));
    const list = $("#mlist");
    const render = () => {
      list.innerHTML = state.printers.map((p) => `<div class="mrow" data-row="${p.id}"><div class="mhead">${headHtml(p)}</div><div class="meditor" hidden></div></div>`).join("")
        || `<div class="empty">No printers yet. <a href="#/add">Add one</a>.</div>`;
    };
    render();
    const closeAll = () => list.querySelectorAll(".mrow.open").forEach((r) => {
      r.classList.remove("open"); r.querySelector(".meditor").hidden = true; r.querySelector(".mbtn").setAttribute("aria-expanded", "false");
    });
    const openRow = (id) => {
      const row = list.querySelector(`[data-row="${id}"]`), p = P3D.printerById(id);
      if (!row || !p) return;
      closeAll();
      row.classList.add("open");
      const ed = row.querySelector(".meditor");
      ed.hidden = false;
      row.querySelector(".mbtn").setAttribute("aria-expanded", "true");
      P3D.printerEditor(ed, p, {
        withRecord: true, title: `Edit ${p.name}`,
        onSaved: () => { const q = P3D.printerById(id); if (q) row.querySelector(".mhead").innerHTML = headHtml(q); row.querySelector(".mbtn").setAttribute("aria-expanded", "true"); },
        onRemoved: async () => { if (!state.printers.length) return go("#/"); render(); },
      });
      row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      const nm = ed.querySelector(".pf-name");
      if (nm) nm.focus({ preventScroll: true });
    };
    list.onclick = (e) => {
      const b = e.target.closest(".mbtn");
      if (!b) return;
      const row = b.closest(".mrow");
      if (row.classList.contains("open")) closeAll(); else openRow(Number(b.dataset.id));
    };
    // keep the status chips fresh without touching an editor that is open
    state.hooks.printers = () => state.printers.forEach((p) => {
      const el = list.querySelector(`[data-row="${p.id}"] .mstatus`);
      if (!el) return;
      const [label, bg, fg] = statusChip(p);
      el.textContent = label; el.style.background = bg; el.style.color = fg;
    });
    if (openId) openRow(openId);
  }

  Object.assign(P3D.pages, { fleet, add, welcome, importing, manage });
})();
