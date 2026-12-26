/* Spools: how much filament is left on each spool.
   Pages: #/spools (list) · #/spools/new · #/spools/<id> · #/spools/<id>/edit
   Also the pieces other pages use: the spool card on a print, the strip on the live card and the row on a printer card.
   Everything here is the app's own bookkeeping. Nothing is ever sent to a printer. */
(() => {
  const { state, $, api, send, money, every, go } = LD;
  const { esc, icon, h2, num, when } = U;
  const thumb = (rel, pid) => U.thumbUrl(rel, pid);

  const MATS = ["PLA", "PETG", "ABS", "ASA", "TPU", "PA-CF", "PC"];
  const SWATCHES = [["#F2711C", "Orange"], ["#26262A", "Black"], ["#EDEDEA", "White"], ["#3558D6", "Blue"], ["#3DA35D", "Green"], ["#D63B3B", "Red"],
    ["#D9A441", "Gold"], ["#E58AD0", "Pink"], ["#8A93A0", "Grey"], ["#7B4FD0", "Purple"], ["#12B5A2", "Teal"], ["#E8E4C9", "Natural"]];
  const NET = [250, 500, 750, 1000, 2000];
  const MAT_GRAD = { PETG: "linear-gradient(135deg,#FF9A55,#9A3A0C)", PLA: "linear-gradient(135deg,#43D9C5,#0F5A52)", ABS: "linear-gradient(135deg,#8AA4FF,#27388A)", "PA-CF": "linear-gradient(135deg,#F5C451,#6B5410)", TPU: "linear-gradient(135deg,#E58AD0,#6B2B5C)" };
  const layered = (m) => `repeating-linear-gradient(0deg,rgba(0,0,0,.2) 0 2px,transparent 2px 5px),${MAT_GRAD[m] || "linear-gradient(135deg,#7A8699,#2F3846)"}`;

  const fmt = (g) => Math.round(g).toLocaleString();
  const amount = (g, size = 26) => `<span style="white-space:nowrap"><span class="mono" style="font-size:${size}px;font-weight:500;line-height:1">${fmt(g)}</span><span class="muted" style="font-size:${Math.max(14, Math.round(size * 0.6))}px;margin-left:4px">g</span></span>`;
  const swatchDot = (hex, s = 12) => `<span style="width:${s}px;height:${s}px;border-radius:${s / 2}px;background:${esc(hex)};box-shadow:inset 0 0 0 1px rgba(128,128,128,.5);flex:0 0 ${s}px;display:inline-block"></span>`;
  const dot = (c, s = 9) => `<span style="width:${s}px;height:${s}px;border-radius:${s / 2}px;background:${esc(c)};flex:0 0 ${s}px;display:inline-block"></span>`;
  const matTag = (m) => `<span class="sptag neutral"><span style="width:8px;height:8px;border-radius:4px;background:${U.matColor(m)}"></span>${esc(m)}</span>`;
  const printerTag = (p) => `<span class="sptag" style="background:color-mix(in srgb,${esc(p.color)} 16%,transparent);color:var(--text)">${dot(p.color)}On ${esc(p.name)}</span>`;
  const storageTag = `<span class="sptag neutral muted">${icon("box", 13, 2)}In storage</span>`;
  const warnTag = (tone) => (tone === "crit" ? `<span class="sptag" style="background:var(--badbg);color:var(--bad)">${icon("warn", 13, 2)}Almost empty</span>`
    : tone === "low" ? `<span class="sptag" style="background:var(--runbg);color:var(--acct)">${icon("warn", 13, 2)}Running low</span>` : "");
  const dateStr = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString([], { day: "numeric", month: "short" }) : "");
  const isoDay = (ts) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const smMeta = (s) => [s.location ? `Location: ${s.location}` : "", s.price != null ? money(s.price) : "", s.prints ? `${s.prints} print${s.prints === 1 ? "" : "s"} here` : ""].filter(Boolean).join(" · ") || "From Spoolman";
  const metaLine = (s) => s.mode === "spoolman" ? smMeta(s) : `${s.last_weighed ? `Weighed ${dateStr(s.last_weighed)}` : s.start_g >= s.net_g && !s.prints ? "New, unopened" : "Estimated"}${s.bought ? ` · bought ${dateStr(s.bought)}` : ""}${s.price != null ? ` · ${money(s.price)}` : ""}`;

  // ---------------------------------------------------------------- a small dialog
  function dialog(html, { label = "Dialog", onClose } = {}) {
    const back = document.createElement("div");
    back.className = "dlg-back";
    back.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div>`;
    const prev = document.activeElement;
    const close = () => { document.removeEventListener("keydown", onKey); back.remove(); if (prev && prev.focus) prev.focus(); if (onClose) onClose(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
    document.body.appendChild(back);
    back.querySelectorAll("[data-close]").forEach((b) => (b.onclick = close));
    const first = back.querySelector("input, button:not([data-close])");
    if (first) first.focus();
    return { el: back.firstElementChild, close };
  }
  const showErr = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

  // the strip at the top of the spool pages when Spoolman is the home of the spools
  function smBanner(sm) {
    if (!sm) return "";
    const bits = [];
    if (sm.connected === false) bits.push(`<div class="notice" role="alert">Can't reach Spoolman at ${esc(sm.url)}. ${sm.as_of ? `Showing the amounts as they were ${when(sm.as_of)}. ` : ""}${sm.pending ? `${sm.pending} finished print${sm.pending === 1 ? " is" : "s are"} waiting to be sent to it. ` : ""}Trying again every few seconds.</div>`);
    else if (sm.pending) bits.push(`<div class="card" style="padding:12px 16px;display:flex;gap:10px;align-items:center;color:var(--mut)">${icon("info", 16)}<span>${sm.pending} finished print${sm.pending === 1 ? "" : "s"} will be sent to Spoolman in a moment.</span></div>`);
    if (sm.conflicts && sm.conflicts.length) bits.push(`<div class="notice" role="alert">More than one spool in Spoolman has the location "${esc(sm.conflicts[0])}". Only one spool can be on a printer, so change the others in Spoolman.</div>`);
    return bits.join("");
  }

  // ---------------------------------------------------------------- the list
  let filter = "all";

  function spoolCard(s) {
    const used = s.used_up;
    const where = used ? `<span class="sptag neutral muted">Used up</span>` : s.printer ? printerTag(s.printer) : storageTag;
    return `<div class="card spcard" style="${used ? "opacity:.72" : ""}">
      <div style="display:flex;gap:14px;align-items:center;min-width:0">${U.reel(s.color_hex, s.pct, 84)}
        <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:8px">
          <div><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:18px;font-weight:600;line-height:1.15;overflow-wrap:anywhere"><a class="cardlink" href="#/spools/${s.id}">${esc(s.name)}</a></div>
            <div style="display:flex;align-items:center;gap:7px;color:var(--mut);margin-top:3px">${swatchDot(s.color_hex)}<span class="ellipsis">${esc(s.color_name || "No colour name")}</span></div></div>
          <div>${matTag(s.material)}</div></div></div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-height:28px">${used ? `<span style="font-size:22px;font-weight:600;color:var(--mut)">Used up</span>` : amount(s.left_g)}<span class="mono muted" style="font-size:12px">${used ? "was" : "of"} ${fmt(s.net_g)} g</span></div>
        ${U.toneBar(s.pct, s.tone)}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px;flex-wrap:wrap">${where}${s.archived ? "" : warnTag(s.tone)}</div>
      <div class="muted" style="font-size:12px;margin-top:-4px">${esc(metaLine(s))}</div></div>`;
  }

  function listHtml(d) {
    const all = d.spools, T = d.totals;
    const live = all.filter((s) => !s.archived);
    const counts = { all: live.length, loaded: live.filter((s) => s.printer).length, storage: live.filter((s) => !s.printer && !s.used_up).length,
      low: live.filter((s) => !s.used_up && (s.tone === "low" || s.tone === "crit")).length, archived: all.filter((s) => s.archived).length };
    const pick = { all: live, loaded: live.filter((s) => s.printer), storage: live.filter((s) => !s.printer && !s.used_up), low: live.filter((s) => !s.used_up && (s.tone === "low" || s.tone === "crit")), archived: all.filter((s) => s.archived) }[filter] || live;
    pick.sort((a, b) => (!!b.printer - !!a.printer) || (a.used_up - b.used_up) || (b.left_g - a.left_g));
    const chips = [["all", "All spools"], ["loaded", "Loaded"], ["storage", "In storage"], ["low", "Running low"], ["archived", "Archived"]]
      .map(([k, l]) => `<button type="button" class="spchip ${filter === k ? "on" : ""}" data-filter="${k}">${l}<span class="mono" style="font-size:12px;opacity:.75">${counts[k]}</span></button>`).join("");
    const mats = T.by_material;
    const order = mats.map((m) => m.name);
    const total = T.left_g || 1, top = Math.max(...mats.map((m) => m.grams), 1);
    const segs = mats.map((m) => `<div title="${esc(m.name)}" style="width:${(m.grams / total) * 100}%;background:${U.matColor(m.name)}"></div>`).join("");
    const legend = mats.map((m) => `<div style="display:flex;align-items:center;gap:12px;min-width:0"><span style="width:10px;height:10px;border-radius:3px;background:${U.matColor(m.name)};flex:0 0 10px"></span><span style="font-weight:600;width:52px">${esc(m.name)}</span>
      <div style="flex:1;height:6px;border-radius:3px;background:var(--card2);overflow:hidden"><div style="width:${(m.grams / top) * 100}%;height:100%;background:${U.matColor(m.name)};border-radius:3px"></div></div>
      <span class="mono muted" style="width:64px;text-align:right">${(m.grams / 1000).toFixed(2)} kg</span><span class="mono muted" style="width:38px;text-align:right">${Math.round((m.grams / total) * 100)}%</span></div>`).join("") || `<div class="muted">Nothing left on any spool.</div>`;
    const spoolOf = (id) => live.find((s) => s.id === id);
    const loadedRows = d.printers.map((p) => {
      const s = p.spool ? spoolOf(p.spool) : null;
      return `<div style="display:flex;align-items:center;gap:8px;min-width:0">${dot(p.color)}<span style="font-weight:600">${esc(p.name)}</span>${s ? `<span class="muted ellipsis">${esc(s.material)} ${esc(s.color_name)}</span><span style="margin-left:auto;white-space:nowrap"><span class="mono">${fmt(s.left_g)}</span><span class="muted" style="margin-left:3px">g</span></span>` : `<span class="muted">No spool loaded</span>`}</div>`;
    }).join("");
    const lowNames = T.low.map((id) => spoolOf(id)).filter(Boolean).map((s) => s.name + (s.color_name && !s.color_name.startsWith("#") ? " " + s.color_name.toLowerCase() : ""));
    const kpi = (label, big, unit, tag, note) => `<div class="card spkpi"><span class="muted">${label}</span><div><span class="mono" style="font-size:40px;font-weight:500;line-height:1">${big}</span>${unit ? ` <span class="muted" style="font-size:16px">${unit}</span>` : ""}</div>${tag}${note ? `<div class="muted" style="font-size:12px;line-height:1.5">${note}</div>` : ""}</div>`;
    const withoutNames = T.without.map((p) => p.name);
    return `<header class="head"><div><h1>Spools</h1><div class="muted">${live.length} spool${live.length === 1 ? "" : "s"} · ${(T.left_g / 1000).toFixed(2)} kg of filament left${counts.archived ? ` · ${counts.archived} archived` : ""}</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${d.mode === "spoolman" ? `<a class="btn primary" href="${esc(d.spoolman.url)}" target="_blank" rel="noopener" style="border-radius:999px">Open Spoolman${icon("chev", 14, 2.2).replace("<svg", '<svg style="transform:rotate(-90deg)"')}</a>` : `<a class="btn primary" href="#/spools/new" style="border-radius:999px">${icon("plus", 16, 2.4)}Add spool</a>`}</div></header>
      ${smBanner(d.spoolman)}
      <section class="spkpis">
        <div class="card spkpi"><span class="muted">Filament left, in total</span><div><span class="mono" style="font-size:40px;font-weight:500;line-height:1">${(T.left_g / 1000).toFixed(2)}</span> <span class="muted" style="font-size:16px">kg</span></div><span class="sptag" style="background:var(--goodbg);color:var(--good);align-self:flex-start">across ${T.count} spool${T.count === 1 ? "" : "s"}</span><div style="display:flex;height:10px;border-radius:5px;overflow:hidden;gap:2px;box-shadow:inset 0 1px 2px rgba(0,0,0,.2)">${segs}</div></div>
        ${kpi("Loaded on printers", T.loaded, `of ${T.printers} printer${T.printers === 1 ? "" : "s"}`, withoutNames.length ? `<span class="sptag" style="background:var(--runbg);color:var(--acct);align-self:flex-start">${esc(withoutNames.length > 2 ? `${withoutNames.length} printers have none` : withoutNames.join(" and ") + " " + (withoutNames.length === 1 ? "has" : "have") + " none")}</span>` : `<span class="sptag" style="background:var(--goodbg);color:var(--good);align-self:flex-start">every printer has one</span>`, "Prints on a printer with no spool are not counted.")}
        ${kpi("Running low", T.low.length, T.low.length === 1 ? "spool" : "spools", `<span class="sptag" style="background:${T.low.length ? "var(--badbg)" : "var(--card2)"};color:${T.low.length ? "var(--bad)" : "var(--mut)"};align-self:flex-start">under ${T.low_g} g left</span>`, lowNames.length ? esc(lowNames.join(" and ")) : "Nothing is close to empty.")}
        ${kpi("Value of what is left", T.value ? money(T.value).replace(/\.00$/, "") : "–", "", `<span class="sptag neutral muted" style="align-self:flex-start">at what you paid</span>`, T.value ? "Only spools with a price are counted." : "Add a price to a spool to see this.")}
      </section>
      <section class="row">
        <div class="card" style="flex:1 1 420px;display:flex;flex-direction:column;gap:14px">${h2("tag", "Left by material", "c")}<div style="display:flex;height:16px;border-radius:8px;overflow:hidden;gap:3px;box-shadow:inset 0 1px 2px rgba(0,0,0,.2)">${segs}</div><div style="display:flex;flex-direction:column;gap:12px">${legend}</div></div>
        <div class="card" style="flex:1 1 420px;display:flex;flex-direction:column;gap:14px">${h2("swap", "Loaded right now")}<div style="display:flex;flex-direction:column;gap:10px">${loadedRows}</div></div>
      </section>
      <section style="display:flex;flex-direction:column;gap:14px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${chips}<span class="muted" style="margin-left:auto;font-size:13px">Loaded first, then by most left</span></div>
        ${pick.length ? `<div class="spgrid">${pick.map(spoolCard).join("")}</div>` : `<div class="empty">Nothing here.</div>`}
      </section>
      ${d.mode === "spoolman" ? `<div class="muted" style="font-size:12px;line-height:1.6;padding:2px 4px">These spools live in Spoolman${d.spoolman.version ? ` ${esc(d.spoolman.version)}` : ""}. Add, edit, weigh, archive and delete them there. LayerDeck tells Spoolman how much each finished print used, and sets a spool's location to the printer's name when you load it. Nothing is sent to a printer.</div>` : `<div class="muted" style="font-size:12px;line-height:1.6;padding:2px 4px">Amounts are the printer's own filament counts added up, so they can be a few percent off. Weigh a spool on a scale and use <strong style="color:var(--text)">Weigh and correct</strong> to fix it. Nothing here is sent to a printer.</div>`}`;
  }

  function emptyHtml() {
    const step = (n, t, d) => `<div class="card" style="display:flex;gap:14px;align-items:flex-start;padding:20px"><span class="mono" style="width:34px;height:34px;border-radius:17px;background:var(--runbg);color:var(--acct);display:flex;align-items:center;justify-content:center;font-weight:700;flex:0 0 34px">${n}</span><div style="min-width:0"><div style="font-weight:600;font-size:16px">${t}</div><div class="muted" style="line-height:1.5;margin-top:4px">${d}</div></div></div>`;
    return `<header class="head"><div><h1>Spools</h1><div class="muted">Know how much filament you have left</div></div></header>
      <section class="card" style="padding:44px 28px;display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center">
        <div style="display:flex;gap:6px;align-items:center;justify-content:center;flex-wrap:wrap">${U.reel("#F2711C", 0.8, 104)}${U.reel("#3558D6", 0.45, 104)}${U.reel("#3DA35D", 0.15, 104)}</div>
        <div style="max-width:520px;display:flex;flex-direction:column;gap:8px"><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:26px;font-weight:700">No spools yet</div><div class="muted" style="line-height:1.6">Add the spools you own. LayerDeck already knows how much filament each print used, so it can keep count of what is left on every spool.</div></div>
        <a class="btn primary" href="#/spools/new" style="border-radius:999px;padding:13px 24px">${icon("plus", 16, 2.4)}Add your first spool</a>
        <div class="muted" style="font-size:12px">Nothing is sent to your printers. The spools live only in this app.</div></section>
      <section class="spkpis" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">${step(1, "Add a spool", "Type the brand, material, colour, what it weighs and what you paid. It takes half a minute.")}${step(2, "Say which printer it is on", "Tap Load on a printer. Swap it when you change filament.")}${step(3, "Print as normal", "Every print that finishes is taken off the spool that was loaded. You see what is left, in total and per spool.")}</section>
      <div class="card" style="display:flex;gap:12px;align-items:flex-start;padding:18px"><span class="ib b">${icon("info", 18)}</span><div class="muted" style="line-height:1.5"><strong style="color:var(--text)">Only new prints are counted.</strong> Prints that finished before you loaded a spool are left out, so an old spool is not drained by history it never printed. The amounts come from the printer, so they can be a few percent off. You can fix that any time by weighing the spool.</div></div>`;
  }

  async function spoolsList() {
    const d = await api("/api/spools");
    state.settings.spools = d.spools.filter((s) => !s.archived).length;
    if (state.page !== "spools") return;
    const main = $("#main");
    if (!d.spools.length) { main.innerHTML = d.mode === "spoolman" ? `<header class="head"><div><h1>Spools</h1><div class="muted">Kept in Spoolman</div></div></header>${smBanner(d.spoolman)}<div class="empty">Spoolman has no spools yet. <a href="${esc(d.spoolman.url)}" target="_blank" rel="noopener">Add one in Spoolman</a> and it will appear here.</div>` : emptyHtml(); return; }
    const y = window.scrollY;
    main.innerHTML = listHtml(d);
    wireList(d);
    window.scrollTo(0, y);
  }
  function wireList(d) { $("#main").querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => { filter = b.dataset.filter; $("#main").innerHTML = listHtml(d); wireList(d); })); }

  // ---------------------------------------------------------------- add / edit
  function blank() {
    return { material: "PLA", otherMat: "", brand: "", product: "", color_hex: "#F2711C", color_name: "Orange", diameter: 1.75, price: "", net: 1000, netOther: false,
      empty: 200, bought: isoDay(Date.now() / 1000), partial: false, left: "", printer: null, notes: "" };
  }
  function fromSpool(s) {
    const known = MATS.includes(s.material);
    return { material: known ? s.material : "Other", otherMat: known ? "" : s.material, brand: s.brand, product: s.product, color_hex: s.color_hex, color_name: s.color_name,
      diameter: s.diameter, price: s.price ?? "", net: s.net_g, netOther: !NET.includes(s.net_g), empty: s.empty_g, bought: s.bought ? isoDay(s.bought) : "", partial: false, left: "", printer: null, notes: s.notes || "" };
  }
  const matOf = (f) => (f.material === "Other" ? (f.otherMat || "").trim().toUpperCase() || "PLA" : f.material);
  const nameOf = (f) => [f.brand, f.product].map((x) => x.trim()).filter(Boolean).join(" ") || f.color_name.trim() || "New spool";

  function previewHtml(f, printers) {
    const net = Number(f.net) || 0, left = f.partial && f.left !== "" ? Math.min(Number(f.left) || 0, net * 1.25) : net;
    const pr = printers.find((p) => p.id === f.printer);
    const perKg = f.price !== "" && net ? (Number(f.price) / net) * 1000 : null;
    return `<div class="card" style="display:flex;flex-direction:column;gap:14px;padding:20px">
      <div style="display:flex;gap:14px;align-items:center;min-width:0">${U.reel(f.color_hex, net ? left / net : 0, 96)}
        <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:8px"><div><div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:18px;font-weight:600;line-height:1.15;overflow-wrap:anywhere">${esc(nameOf(f))}</div>
          <div style="display:flex;align-items:center;gap:7px;color:var(--mut);margin-top:3px">${swatchDot(f.color_hex)}${esc(f.color_name || "No colour name")}</div></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${matTag(matOf(f))}${pr ? printerTag(pr) : ""}</div></div></div>
      <div style="display:flex;flex-direction:column;gap:8px"><div style="display:flex;align-items:baseline;justify-content:space-between">${amount(left)}<span class="mono muted" style="font-size:12px">of ${fmt(net)} g</span></div>${U.toneBar(net ? left / net : 0, left < 50 ? "crit" : left < 150 ? "low" : "ok")}</div>
      <div class="muted" style="font-size:12px">${f.partial ? "Part used" : "New, unopened"}${f.bought ? ` · bought ${esc(dateStr(new Date(f.bought + "T12:00:00") / 1000))}` : ""}${f.price !== "" ? ` · ${money(f.price)}` : ""}</div></div>
      ${perKg != null ? `<div class="card" style="display:flex;gap:12px;align-items:flex-start;padding:16px"><span class="ib b">${icon("info", 18)}</span><div class="muted" style="line-height:1.5">That is <strong style="color:var(--text)">${money(perKg)} a kilo</strong>.${pr ? ` Prints on ${esc(pr.name)} will use this price for their cost from now on.` : " Prints on the printer it is loaded on will use this price for their cost."}</div></div>` : ""}`;
  }

  function formHtml(f, edit, printers) {
    const chip = (on, attr, label, extra = "") => `<button type="button" class="spchip ${on ? "on" : ""}" ${attr}>${extra}${label}</button>`;
    const seg = (items) => `<div class="spseg">${items.map(([on, attr, l]) => `<button type="button" class="${on ? "on" : ""}" ${attr}>${l}</button>`).join("")}</div>`;
    const fld = (label, inner, hint = "") => `<div class="spfield"><span>${label}</span>${inner}${hint ? `<div class="muted" style="font-size:12px;line-height:1.5">${hint}</div>` : ""}</div>`;
    const input = (key, val, attrs = "") => `<input class="input wide" data-k="${key}" value="${esc(val)}" ${attrs}>`;
    const sw = SWATCHES.map(([h, n]) => `<button type="button" class="swatch ${f.color_hex.toUpperCase() === h ? "on" : ""}" data-sw="${h}" data-name="${n}" style="background:${h};box-shadow:${f.color_hex.toUpperCase() === h ? "0 0 0 3px var(--card),0 0 0 5px var(--acc)," : ""}inset 0 0 0 1px rgba(128,128,128,.5)" aria-label="${n}" title="${n}"></button>`).join("");
    return `<div class="card" style="padding:24px;display:flex;flex-direction:column;gap:22px">
      ${fld("Material", `<div style="display:flex;gap:8px;flex-wrap:wrap">${[...MATS, "Other"].map((m) => chip(f.material === m, `data-mat="${m}"`, m)).join("")}</div>${f.material === "Other" ? input("otherMat", f.otherMat, 'placeholder="e.g. PVA" maxlength="12" style="max-width:200px"') : ""}`)}
      <div class="spcols">${fld("Brand", input("brand", f.brand, 'maxlength="60" placeholder="e.g. Polymaker"'))}${fld("Product, optional", input("product", f.product, 'maxlength="60" placeholder="e.g. PolyLite"'))}</div>
      ${fld("Colour", `<div style="display:flex;gap:10px;flex-wrap:wrap;padding:4px 4px 6px">${sw}</div><div class="spcols" style="max-width:520px">${input("color_name", f.color_name, 'maxlength="40" placeholder="Colour name"')}${input("color_hex", f.color_hex, 'maxlength="7" class="input wide mono" placeholder="#F2711C" aria-label="Colour code"')}</div>`)}
      <div class="spcols">${fld("Filament size", seg([[f.diameter === 1.75, 'data-dia="1.75"', "1.75 mm"], [f.diameter === 2.85, 'data-dia="2.85"', "2.85 mm"]]))}${fld("Price paid", `<div style="display:flex;align-items:center;gap:10px"><span class="muted">${esc(state.settings.currency)}</span>${input("price", f.price, 'inputmode="decimal" placeholder="optional"')}</div>`, "Used for the cost of prints on this spool. Leave empty to use your default price per kg.")}</div>
      ${fld("Filament on a new spool", `<div style="display:flex;gap:8px;flex-wrap:wrap">${NET.map((n) => chip(!f.netOther && f.net === n, `data-net="${n}"`, `${n.toLocaleString()} g`)).join("")}${chip(f.netOther, 'data-net="other"', "Other")}</div>${f.netOther ? `<div style="display:flex;align-items:center;gap:8px;max-width:200px">${input("net", f.net, 'inputmode="decimal"')}<span class="muted">g</span></div>` : ""}`)}
      <div class="spcols">${fld("Empty spool weighs", `<div style="display:flex;align-items:center;gap:8px;max-width:220px">${input("empty", f.empty, 'inputmode="decimal"')}<span class="muted">g</span></div>`, "Cardboard spools are about 150 g, plastic about 220 g. Only used to turn a scale reading into filament.")}${fld("Bought on", `<input class="input wide" type="date" data-k="bought" value="${esc(f.bought)}" max="${isoDay(Date.now() / 1000)}">`)}</div>
      ${edit ? "" : fld("How much is on it?", `${seg([[!f.partial, 'data-part="0"', "New, full"], [f.partial, 'data-part="1"', "Already used some"]])}${f.partial ? `<div style="display:flex;align-items:center;gap:8px;max-width:220px;margin-top:4px">${input("left", f.left, 'inputmode="decimal" placeholder="grams left"')}<span class="muted">g left</span></div>` : ""}`, "If it is part used, choose that and type what is left (or weigh it first).")}
      ${edit ? "" : fld("Put it on a printer now?", `<div style="display:flex;gap:8px;flex-wrap:wrap">${chip(f.printer == null, 'data-pr=""', "None")}${printers.map((p) => chip(f.printer === p.id, `data-pr="${p.id}"`, esc(p.name), dot(p.color, 10))).join("")}</div>`, "From the moment a spool is loaded, finished prints on that printer are taken off it. Earlier prints are not counted.")}
      ${fld("Notes, optional", input("notes", f.notes, 'maxlength="500"'))}
      <div class="notice" id="sp-err" role="alert" hidden></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;padding-top:18px;border-top:1px solid var(--line)"><button type="button" class="btn primary" id="sp-save" style="border-radius:999px;padding:11px 22px">${edit ? "Save changes" : "Save spool"}</button><a class="btn" href="${edit ? `#/spools/${edit}` : "#/spools"}">Cancel</a></div></div>`;
  }

  async function spoolForm(editId) {
    const d = editId ? await api(`/api/spools/${editId}`) : await api("/api/spools");
    if (d.mode === "spoolman") return go("#/spools");
    const printers = d.printers;
    const f = editId ? fromSpool(d.spool) : blank();
    const title = editId ? "Edit spool" : "Add a spool";
    $("#main").innerHTML = `<div style="display:flex;flex-direction:column;gap:6px"><a href="${editId ? `#/spools/${editId}` : "#/spools"}" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;text-decoration:none">${icon("back", 16, 2.2)}${editId ? esc(d.spool.name) : "Spools"}</a><h1>${title}</h1><div class="muted">${editId ? "Change how this spool is described. What is left stays as it is." : "Tell the app what you bought. It works out what is left as you print."}</div></div>
      <div style="display:flex;gap:22px;flex-wrap:wrap;align-items:flex-start"><div id="sp-form" style="flex:1 1 560px;min-width:0"></div><aside id="sp-prev" class="spprev"></aside></div>`;
    const paint = () => { $("#sp-form").innerHTML = formHtml(f, editId, printers); $("#sp-prev").innerHTML = `<div class="muted mono" style="font-size:12px;letter-spacing:.06em">PREVIEW</div>${previewHtml(f, printers)}`; wire(); };
    const prev = () => { $("#sp-prev").innerHTML = `<div class="muted mono" style="font-size:12px;letter-spacing:.06em">PREVIEW</div>${previewHtml(f, printers)}`; };
    function wire() {
      const root = $("#sp-form");
      root.querySelectorAll("[data-k]").forEach((el) => (el.oninput = () => { f[el.dataset.k] = el.type === "number" || ["net", "empty"].includes(el.dataset.k) ? el.value : el.value; if (el.dataset.k === "color_hex" && /^#[0-9a-f]{6}$/i.test(el.value)) { /* valid: preview below */ } prev(); }));
      root.querySelectorAll("[data-mat]").forEach((b) => (b.onclick = () => { f.material = b.dataset.mat; paint(); }));
      root.querySelectorAll("[data-sw]").forEach((b) => (b.onclick = () => { const prevName = SWATCHES.find(([h]) => h === f.color_hex.toUpperCase()); if (!f.color_name || (prevName && prevName[1] === f.color_name)) f.color_name = b.dataset.name; f.color_hex = b.dataset.sw; paint(); }));
      root.querySelectorAll("[data-dia]").forEach((b) => (b.onclick = () => { f.diameter = Number(b.dataset.dia); paint(); }));
      root.querySelectorAll("[data-net]").forEach((b) => (b.onclick = () => { if (b.dataset.net === "other") f.netOther = true; else { f.netOther = false; f.net = Number(b.dataset.net); } paint(); }));
      root.querySelectorAll("[data-part]").forEach((b) => (b.onclick = () => { f.partial = b.dataset.part === "1"; paint(); }));
      root.querySelectorAll("[data-pr]").forEach((b) => (b.onclick = () => { f.printer = b.dataset.pr ? Number(b.dataset.pr) : null; paint(); }));
      $("#sp-save").onclick = save;
    }
    async function save() {
      const err = $("#sp-err"); showErr(err, "");
      if (!/^#[0-9a-f]{6}$/i.test(f.color_hex)) return showErr(err, "The colour code must look like #F2711C.");
      if (f.partial && f.left === "") return showErr(err, "Type how many grams are left on it.");
      const body = { brand: f.brand, product: f.product, material: matOf(f), color_name: f.color_name, color_hex: f.color_hex, diameter: f.diameter,
        net_g: Number(f.net), empty_g: Number(f.empty), price: f.price === "" ? null : Number(f.price), bought: f.bought || null, notes: f.notes };
      if (!editId) { if (f.partial) body.left_g = Number(f.left); if (f.printer != null) body.printer_id = f.printer; }
      $("#sp-save").disabled = true;
      try {
        const r = editId ? await send("PATCH", `/api/spools/${editId}`, body) : await send("POST", "/api/spools", body);
        go(`#/spools/${r.id}`);
      } catch (e) { showErr(err, e.message); $("#sp-save").disabled = false; }
    }
    paint();
  }

  // ---------------------------------------------------------------- one spool
  function loadDialog(s, printers, reload) {
    const chips = printers.map((p) => `<button type="button" class="spchip" data-pick="${p.id}">${dot(p.color, 10)}${esc(p.name)}${p.spool && p.spool !== s.id ? `<span class="muted" style="font-size:11px">has one</span>` : ""}</button>`).join("");
    const dlg = dialog(`<h2 class="dlgh">Load ${esc(s.name)}</h2><div class="muted" style="line-height:1.5">Pick the printer this spool is on. Finished prints on that printer are taken off it from now on. Anything already on that printer is taken off.${s.mode === "spoolman" ? " In Spoolman the spool's location is set to the printer's name, and put back when you unload it." : ""}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0">${chips}</div><div class="notice" id="dlg-err" role="alert" hidden></div><div class="dlgfoot"><button type="button" class="btn" data-close>Cancel</button></div>`, { label: "Load on a printer" });
    dlg.el.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = async () => {
      try { await send("POST", `/api/spools/${s.id}/load`, { printer_id: Number(b.dataset.pick) }); dlg.close(); reload(); } catch (e) { showErr($("#dlg-err"), e.message); }
    }));
  }

  function weighDialog(s, reload) {
    let mode = "scale", val = "";
    const dlg = dialog(`<div id="wg" style="display:flex;flex-direction:column;gap:16px"></div>`, { label: "Weigh and correct" });
    const root = dlg.el.querySelector("#wg");
    const paint = () => {
      const n = val === "" ? null : Number(val);
      const actual = n == null || Number.isNaN(n) ? null : mode === "scale" ? n - s.empty_g : n;
      const bad = actual != null && actual < 0;
      const diff = actual == null || bad ? null : actual - s.left_g;
      root.innerHTML = `<div style="display:flex;gap:14px;align-items:center">${U.reel(s.color_hex, s.pct, 64)}<div style="flex:1;min-width:0"><h2 class="dlgh">Weigh and correct</h2><div class="muted">${esc(s.name)}${s.color_name ? `, ${esc(s.color_name)}` : ""}</div></div></div>
        <div class="spseg" style="align-self:flex-start"><button type="button" class="${mode === "scale" ? "on" : ""}" data-m="scale">Scale reading</button><button type="button" class="${mode === "left" ? "on" : ""}" data-m="left">Grams left</button></div>
        ${mode === "scale" ? `<ol class="muted" style="margin:0;padding-left:20px;line-height:1.7"><li>Take the spool off the printer.</li><li>Put it on a scale, filament and spool together.</li><li>Type what the scale says.</li></ol>` : `<div class="muted" style="line-height:1.5">Type how many grams of filament you know are left, without the spool.</div>`}
        <label class="spfield"><span>${mode === "scale" ? "Scale reading" : "Filament left"}</span><div style="display:flex;align-items:center;gap:8px"><input class="input wide mono" id="wv" inputmode="decimal" value="${esc(val)}" placeholder="${mode === "scale" ? "e.g. 868" : "e.g. 668"}" style="font-size:18px"><span class="muted">g</span></div></label>
        ${actual != null && !bad ? `<div style="border-radius:16px;background:var(--card2);border:1px solid var(--line);padding:16px;display:flex;flex-direction:column;gap:10px">
          ${mode === "scale" ? `<div class="kvs"><span class="muted">Scale reading</span><span class="mono">${fmt(n)} g</span></div><div class="kvs"><span class="muted">Empty spool</span><span class="mono">− ${fmt(s.empty_g)} g</span></div>` : ""}
          <div class="kvs" style="${mode === "scale" ? "padding-top:10px;border-top:1px solid var(--line);" : ""}font-weight:600"><span>Filament actually left</span><span class="mono">${fmt(actual)} g</span></div>
          <div class="kvs"><span class="muted">The app had counted</span><span class="mono">${fmt(s.left_g)} g</span></div>
          <div class="kvs"><span class="muted">Difference</span><span class="sptag" style="background:color-mix(in srgb,var(--cyan) 18%,transparent);color:var(--cyant)">${diff >= 0 ? "+" : "−"}${fmt(Math.abs(diff))} g${s.left_g ? `, about ${Math.round((Math.abs(diff) / Math.max(s.left_g, 1)) * 100)}%` : ""}</span></div></div>` : ""}
        ${bad ? `<div class="notice">That is less than the empty spool (${fmt(s.empty_g)} g). Check the reading, or change the empty spool weight under Edit.</div>` : ""}
        <div class="muted" style="font-size:12px;line-height:1.5;display:flex;gap:8px"><span>${icon("info", 15)}</span><span>The spool will show this amount from now on. Past prints stay as they are, and the correction is listed on the spool so you can see it.</span></div>
        <div class="notice" id="dlg-err" role="alert" hidden></div>
        <div class="dlgfoot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="wsave" style="border-radius:12px" ${actual == null || bad ? "disabled" : ""}>Save correction</button></div>`;
      root.querySelectorAll("[data-close]").forEach((b) => (b.onclick = dlg.close));
      root.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { mode = b.dataset.m; val = ""; paint(); }));
      const input = $("#wv");
      input.oninput = () => { val = input.value; const pos = input.selectionStart; paint(); const i2 = $("#wv"); i2.focus(); i2.setSelectionRange(pos, pos); };
      $("#wsave").onclick = async () => {
        try { await send("POST", `/api/spools/${s.id}/weigh`, mode === "scale" ? { scale_g: Number(val) } : { left_g: Number(val) }); dlg.close(); reload(); }
        catch (e) { showErr($("#dlg-err"), e.message); }
      };
      input.onkeydown = (e) => { if (e.key === "Enter" && !$("#wsave").disabled) $("#wsave").click(); };
    };
    paint();
    $("#wv").focus();
  }

  function confirmDelete(s) {
    const dlg = dialog(`<h2 class="dlgh">Delete ${esc(s.name)}?</h2><div class="muted" style="line-height:1.5">This removes the spool and its history of corrections. Prints that were counted against it stay in your print history, they just no longer belong to a spool. Archive it instead if you only want it out of the way.</div>
      <div class="notice" id="dlg-err" role="alert" hidden></div><div class="dlgfoot"><button type="button" class="btn" data-close>Keep it</button><button type="button" class="btn" id="del-yes" style="background:var(--bad);color:#fff">Delete spool</button></div>`, { label: "Delete spool" });
    $("#del-yes").onclick = async () => { try { await api(`/api/spools/${s.id}`, { method: "DELETE" }); dlg.close(); go("#/spools"); } catch (e) { showErr($("#dlg-err"), e.message); } };
  }

  async function spoolDetail(id) {
    const d = await api(`/api/spools/${id}`);
    if (state.page !== "spools") return;
    const s = d.spool, printers = d.printers, sm = d.mode === "spoolman";
    const reload = () => spoolDetail(id);
    const prints = d.prints.map((p) => ({ ts: p.end, html: `<div class="sprow"><div style="width:44px;height:44px;border-radius:10px;flex:0 0 44px;overflow:hidden;background:${layered(p.material)};box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)">${p.thumb ? `<img alt="" src="${thumb(p.thumb, p.printer_id)}" style="width:100%;height:100%;object-fit:contain;background:var(--card2)">` : ""}</div>
        <div style="flex:1;min-width:0"><a href="#/p/${p.printer_id}/print/${encodeURIComponent(p.id)}" class="ellipsis" style="display:block;font-weight:600;color:inherit;text-decoration:none">${esc(p.name)}</a><div class="muted" style="font-size:12px">${p.running ? "Printing now" : when(p.end)}${p.manual ? " · picked by hand" : ""}</div></div>
        ${p.running ? `<span class="chip printing">🔥 Printing</span>` : ""}<span style="white-space:nowrap;width:86px;text-align:right"><span class="mono">−${num(p.grams)}</span><span class="muted" style="margin-left:3px">g</span></span>
        <a href="#/p/${p.printer_id}/print/${encodeURIComponent(p.id)}" style="font-size:13px;font-weight:600;width:64px;text-align:right;white-space:nowrap;text-decoration:none">Change</a></div>` }));
    const adj = d.adjusts.map((a) => ({ ts: a.ts, html: `<div class="sprow"><div style="width:44px;height:44px;border-radius:10px;flex:0 0 44px;background:color-mix(in srgb,var(--cyan) 18%,transparent);color:var(--cyant);display:flex;align-items:center;justify-content:center">${icon("scale", 22)}</div>
        <div style="flex:1;min-width:0"><div style="font-weight:600">${a.kind === "weigh" ? "Weighed on a scale" : "Amount set by hand"}</div><div class="muted" style="font-size:12px">${dateStr(a.ts)}${a.kind === "weigh" && a.scale_g != null ? ` · scale said ${fmt(a.scale_g)} g with the spool` : ""}</div></div>
        <span style="white-space:nowrap;width:86px;text-align:right;color:var(--cyant)"><span class="mono">${a.delta_g >= 0 ? "+" : "−"}${num(Math.abs(a.delta_g))}</span><span style="margin-left:3px">g</span></span><span style="width:64px"></span></div>` }));
    const rows = [...prints, ...adj].sort((a, b) => b.ts - a.ts).map((r) => r.html).join("") || `<div class="muted" style="padding:14px 0">No print has come off this spool yet. Prints that finish while it is loaded on a printer show up here.</div>`;
    const avg = d.prints.filter((p) => !p.running && p.grams > 0);
    const per = avg.length ? avg.reduce((a, p) => a + p.grams, 0) / avg.length : 0;
    const more = per && s.left_g ? Math.floor(s.left_g / per) : null;
    const loaded = s.printer
      ? `<div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:var(--card2);border:1px solid var(--line);flex-wrap:wrap">${dot(s.printer.color, 12)}<div style="flex:1;min-width:140px"><div style="font-weight:600">Loaded on ${esc(s.printer.name)}</div><div class="muted" style="font-size:12px">since ${dateStr(s.printer.since)} · prints are taken off it</div></div><button type="button" class="btn" id="unload" style="padding:8px 12px">${icon("unload", 14, 2)}Unload</button></div>`
      : s.archived ? "" : `<div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;border:1.5px dashed var(--plate);flex-wrap:wrap"><span class="muted">${icon("box", 22, 1.6)}</span><div style="flex:1;min-width:140px"><div style="font-weight:600">In storage</div><div class="muted" style="font-size:12px">Not on a printer, so no prints are counted.</div></div><button type="button" class="btn" id="loadbtn" style="padding:8px 12px">${icon("swap", 14, 2)}Load on a printer</button></div>`;
    $("#main").innerHTML = `${smBanner(d.spoolman)}<div style="display:flex;flex-direction:column;gap:6px;min-width:0"><a href="#/spools" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;text-decoration:none">${icon("back", 16, 2.2)}Spools</a>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><h1 style="overflow-wrap:anywhere">${esc(s.name)}</h1>${matTag(s.material)}<span class="sptag neutral">${swatchDot(s.color_hex, 10)}${esc(s.color_name || "No colour name")}</span>${s.archived ? `<span class="sptag neutral muted">Archived</span>` : ""}</div>
        <div class="muted">${[`${s.diameter} mm`, s.bought ? `bought ${dateStr(s.bought)}` : "no purchase date", s.price != null ? `${money(s.price)}, ${money(s.per_kg)} a kilo` : "no price set", s.notes ? esc(s.notes) : ""].filter(Boolean).join(" · ")}</div></div>
      <div style="display:flex;gap:22px;flex-wrap:wrap;align-items:flex-start">
        <div class="card" style="flex:0 1 400px;min-width:300px;display:flex;flex-direction:column;gap:18px;padding:22px">
          <div style="display:flex;justify-content:center;padding-top:6px">${U.reel(s.color_hex, s.pct, 190)}</div>
          <div style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">${s.used_up ? `<span style="font-size:30px;font-weight:700">Used up</span>` : amount(s.left_g, 40)}<span class="mono muted">of ${fmt(s.net_g)} g · ${Math.round(s.pct * 100)}%</span></div>${U.toneBar(s.pct, s.tone, 12)}
            <div class="muted" style="font-size:12px">${esc(metaLine(s))}${more != null && !s.used_up ? ` · about ${more} more print${more === 1 ? "" : "s"} like your average` : ""}</div>${s.archived ? "" : warnTag(s.tone) ? `<div>${warnTag(s.tone)}</div>` : ""}</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">
            <div class="tile"><div class="k">Used so far</div><div style="margin-top:2px">${amount(s.used_g, 20)}</div></div>
            <div class="tile"><div class="k">Prints</div><div class="mono" style="font-size:20px;margin-top:2px">${s.prints}</div></div>
            <div class="tile"><div class="k">Left is worth</div><div class="mono" style="font-size:20px;margin-top:2px">${s.price != null ? money((s.left_g / s.net_g) * s.price) : "–"}</div></div></div>
          <div style="display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line);padding-top:16px">${loaded}
            ${sm ? `<a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener" style="background:var(--acc);color:var(--onacc);justify-content:center;padding:12px 16px">Open in Spoolman</a><div class="muted" style="font-size:12px;line-height:1.5;text-align:center">Edit, weigh, archive and delete happen in Spoolman.</div>` : `<button type="button" class="btn" id="weigh" style="background:var(--acc);color:var(--onacc);justify-content:center;padding:12px 16px">${icon("scale", 16)}Weigh and correct</button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><a class="btn" href="#/spools/${s.id}/edit" style="justify-content:center">${icon("edit", 16, 2)}Edit</a><button type="button" class="btn" id="arch" style="justify-content:center">${icon("archive", 16)}${s.archived ? "Restore" : "Archive"}</button></div>
            <button type="button" id="del" class="linkbtn" style="align-self:center;margin-top:4px">Delete this spool…</button>`}</div></div>
        <div style="flex:1 1 520px;min-width:0;display:flex;flex-direction:column;gap:16px">
          <div class="card" style="display:flex;flex-direction:column;gap:12px;padding:22px"><div class="between">${h2("trend", "Filament left over time")}<span style="display:flex;gap:14px;font-size:12px;color:var(--mut);align-items:center"><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:14px;height:3px;border-radius:2px;background:var(--acc)"></span>Counted from prints</span><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:9px;height:9px;transform:rotate(45deg);background:var(--cyan)"></span>Weighed</span></span></div>${U.stepChart(d.series, s.net_g, Date.now() / 1000)}</div>
          <div class="card" style="display:flex;flex-direction:column;gap:2px;padding:22px 22px 10px"><div class="between" style="padding-bottom:10px">${h2("list", "What came off this spool", "c")}<span class="mono muted" style="font-size:12px">newest first</span></div>${rows}</div></div></div>`;
    if ($("#unload")) $("#unload").onclick = async () => { await send("POST", `/api/spools/${id}/unload`); reload(); };
    if ($("#loadbtn")) $("#loadbtn").onclick = () => loadDialog(s, printers, reload);
    if (!sm) {
      $("#weigh").onclick = () => weighDialog(s, reload);
      $("#arch").onclick = async () => { await send("PATCH", `/api/spools/${id}`, { archived: !s.archived }); reload(); };
      $("#del").onclick = () => confirmDelete(s);
    }
    every(async () => { if (!document.querySelector(".dlg-back") && state.page === "spools" && location.hash === `#/spools/${id}`) reload(); }, 15000);
  }

  async function spoolsPage(rest = []) {
    if (rest[0] === "new") return spoolForm(null);
    if (rest[0] && rest[1] === "edit") return spoolForm(Number(rest[0]));
    if (rest[0]) return spoolDetail(Number(rest[0]));
    await spoolsList();
    every(spoolsList, 10000);
  }

  // ---------------------------------------------------------------- pieces for other pages
  // the card on a print: which spool it came off, and a way to pick another
  function printSpoolCard(d, pid) {
    const sp = d.spool, u = sp.used;
    if (!sp.choices.length) return "";   // no spools at all: stay out of the way
    const body = u
      ? `<div style="display:flex;align-items:center;gap:16px;flex:1 1 340px;min-width:0">${U.reel(u.color_hex, u.pct, 72)}<div style="min-width:0;display:flex;flex-direction:column;gap:3px"><div class="muted" style="font-size:13px;font-weight:600">Spool used${sp.manual ? " · picked by hand" : ""}</div>
          <div style="font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:19px;font-weight:600;line-height:1.2"><a href="#/spools/${u.id}" style="color:inherit;text-decoration:none">${esc(u.name)}</a></div>
          <div style="display:flex;align-items:center;gap:7px;color:var(--mut)">${swatchDot(u.color_hex)}<span>${esc(u.color_name || "")}${u.printer ? `${u.color_name ? " · " : ""}loaded on ${esc(u.printer.name)}` : ""}</span></div></div></div>
        <div style="display:flex;gap:26px;flex-wrap:wrap;align-items:center;flex:1 1 320px;min-width:0"><div><div class="muted" style="font-size:12px">This print took</div><div style="margin-top:2px">${amount(sp.used.grams, 22)}</div></div>
          <div style="flex:1 1 150px;min-width:130px"><div style="display:flex;justify-content:space-between;gap:8px"><span class="muted" style="font-size:12px">Left afterwards</span><span class="mono" style="font-size:12px">${fmt(u.after_g)} g</span></div><div style="margin-top:8px">${U.toneBar(u.net_g ? u.after_g / u.net_g : 0, u.after_g < 50 ? "crit" : u.after_g < 150 ? "low" : "ok")}</div></div></div>`
      : `<div style="display:flex;align-items:center;gap:12px;flex:1 1 360px;min-width:0;padding:14px;border-radius:14px;border:1.5px dashed var(--plate)"><span class="muted">${icon("box", 24, 1.6)}</span><div style="min-width:0"><div style="font-weight:600">${sp.manual ? "No spool for this print" : `No spool was loaded${d.printer ? ` on ${esc(d.printer.name)}` : ""}`}</div><div class="muted" style="font-size:12px;line-height:1.5">${sp.manual ? "You chose to leave it out of the count." : "This print was not taken off any spool. Pick the one you used and it will be."}</div></div></div>`;
    const pm = (d.print.material || "").toUpperCase(), sm = u ? u.material.toUpperCase() : "";
    const clash = u && pm && pm !== "UNKNOWN" && sm && pm !== sm && !pm.startsWith(sm) && !sm.startsWith(pm);
    const hint = clash ? `<div style="flex:1 1 100%;display:flex;gap:8px;align-items:center;padding:10px 12px;border-radius:12px;background:var(--runbg);color:var(--acct);font-size:13px;font-weight:500">${icon("warn", 15, 2)}<span>The slicer asked for ${esc(pm)}, but this spool is ${esc(sm)}. If a different spool was on the printer, choose the right one.</span></div>` : "";
    return `<section class="card" style="display:flex;flex-wrap:wrap;align-items:center;gap:18px 26px;padding:20px 22px">${body}<button type="button" class="btn" id="pick-spool" style="white-space:nowrap">${u ? "Change spool" : "Choose spool"}${icon("chev", 14, 2.2)}</button>${hint}</section>`;
  }

  function wireSpoolCard(d, pid, jobId, reload) {
    const b = $("#pick-spool");
    if (!b) return;
    b.onclick = () => {
      const sp = d.spool, cur = sp.used ? sp.used.id : null;
      const opt = (key, on, dotHtml, title, sub) => `<button type="button" class="spopt ${on ? "on" : ""}" data-opt="${key}"><span class="sp-radio ${on ? "on" : ""}"></span>${dotHtml}<span style="min-width:0;flex:1;text-align:left"><span style="display:block;font-weight:${on ? 600 : 500}">${title}</span>${sub ? `<span class="muted" style="display:block;font-size:12px">${sub}</span>` : ""}</span></button>`;
      const list = sp.choices.map((c) => opt(String(c.id), c.id === cur, swatchDot(c.color_hex, 14), `${esc(c.name)}${c.color_name ? ", " + esc(c.color_name) : ""}`,
        c.printer ? `Loaded on ${esc(c.printer.name)} · ${fmt(c.left_g)} g left now` : `${c.archived ? "Archived" : "In storage"} · ${fmt(c.left_g)} g left now`)).join("");
      const dlg = dialog(`<h2 class="dlgh">Which spool was this print on?</h2><div class="muted" style="line-height:1.5">The amounts on both spools update straight away.</div>
        <div style="display:flex;flex-direction:column;gap:2px;max-height:50vh;overflow:auto">${sp.manual ? opt("auto", false, `<span style="color:var(--mut)">${icon("swap", 14, 2)}</span>`, "Automatic", "The spool that was loaded on this printer when it finished") : ""}${list}${opt("none", sp.used == null && sp.manual, `<span style="color:var(--mut)">${icon("x", 14, 2)}</span>`, "No spool, do not count this print", "")}</div>
        <div class="notice" id="dlg-err" role="alert" hidden></div><div class="dlgfoot"><button type="button" class="btn" data-close>Cancel</button></div>`, { label: "Choose a spool" });
      dlg.el.querySelectorAll("[data-opt]").forEach((o) => (o.onclick = async () => {
        const k = o.dataset.opt, body = k === "auto" ? { auto: true } : k === "none" ? { spool_id: null } : { spool_id: Number(k) };
        try { await send("PUT", `/api/prints/${encodeURIComponent(jobId)}/spool?printer=${pid}`, body); dlg.close(); reload(); } catch (e) { showErr($("#dlg-err"), e.message); }
      }));
    };
  }

  // the line on a printer's live card: what is loaded and whether it will last
  function spoolStrip(lv) {
    const total = state.settings.spools || 0;
    if (!total || !lv || !lv.connected) return "";
    const sp = lv.spool;
    if (!sp) return `<a href="#/spools" class="spstrip dashed"><span class="muted">${icon("box", 22, 1.6)}</span><span style="flex:1;min-width:0"><span style="font-weight:600;display:block">No spool loaded</span><span class="muted" style="font-size:12px">Prints are not counted until you load one.</span></span><span style="color:var(--acct);font-weight:600;white-space:nowrap">Load a spool</span></a>`;
    const short = sp.short_g > 0, printing = lv.state === "printing" || lv.state === "paused";
    const note = short ? `Needs about ${fmt(sp.need_g)} g more, the spool has ${fmt(sp.left_g)} g.` : printing && sp.need_g != null ? `This print needs about ${fmt(sp.need_g)} g more. Enough.` : sp.tone === "low" || sp.tone === "crit" ? "Running low." : "";
    const tag = short ? `<span class="sptag" style="background:var(--card);color:var(--bad)">${icon("warn", 13, 2)}Short by ${fmt(sp.short_g)} g</span>`
      : printing && sp.need_g != null ? `<span class="sptag" style="background:var(--goodbg);color:var(--good)">${icon("check", 13, 2.4)}Enough</span>` : warnTag(sp.tone);
    return `<a href="#/spools/${sp.id}" class="spstrip" style="${short ? "background:var(--badbg)" : ""}">${U.reel(sp.color_hex, sp.pct, 40)}<span style="flex:1;min-width:0"><span style="font-weight:600;display:block;${short ? "color:var(--bad)" : ""}">${short ? "Not enough filament left" : `${fmt(sp.left_g)} g left on the spool`}</span><span class="muted ellipsis" style="font-size:12px;display:block;${short ? "color:var(--text)" : ""}">${esc(sp.name)}${sp.color_name ? ", " + esc(sp.color_name) : ""}${note ? " · " + esc(note) : ""}</span></span>${tag}</a>`;
  }

  // the row on a printer card in "All printers"
  function spoolRow(p) {
    const total = state.settings.spools || 0;
    if (!total || p.status === "offline" || p.status === "connecting" || (p.import && p.import.state === "running")) return "";
    const sp = p.spool;
    if (!sp) return `<a href="#/spools" class="sprowcard dashed" style="position:relative;z-index:2"><span class="muted">${icon("box", 22, 1.6)}</span><span style="flex:1;min-width:0"><span style="font-weight:600;display:block">No spool loaded</span><span class="muted" style="font-size:12px">Prints are not counted until you load one.</span></span><span style="color:var(--acct);font-weight:600;white-space:nowrap">Load a spool</span></a>`;
    const low = sp.tone === "low" || sp.tone === "crit", short = sp.short_g > 0;
    return `<a href="#/spools/${sp.id}" class="sprowcard" style="position:relative;z-index:2;${short || low ? "background:var(--runbg)" : ""}">${U.reel(sp.color_hex, sp.pct, 46)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><span style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><span style="font-weight:600" class="ellipsis">${esc(sp.material)} ${esc(sp.color_name)}</span><span style="white-space:nowrap"><span class="mono" style="font-weight:500">${fmt(sp.left_g)}</span><span class="muted" style="margin-left:3px">g</span></span></span>${U.toneBar(sp.pct, sp.tone, 6)}${short ? `<span style="display:flex;gap:6px;align-items:center;color:var(--bad);font-size:12px;font-weight:600">${icon("warn", 13, 2)}Short by ${fmt(sp.short_g)} g for this print</span>` : low ? `<span style="display:flex;gap:6px;align-items:center;color:var(--acct);font-size:12px;font-weight:600">${icon("warn", 13, 2)}Running low</span>` : ""}</span></a>`;
  }


  // ---------------------------------------------------------------- where do spools live? (Manage printers)
  async function spoolSourceCard(el) {
    let st = await api("/api/spoolman");
    const paint = () => {
      const sm = st.mode === "spoolman";
      const choice = (on, title, text, badge) => `<div class="choice ${on ? "on" : ""}" style="cursor:default"><span style="font-weight:600">${title} ${on ? `<span class="chip printing" style="margin-left:6px">${badge}</span>` : ""}</span><span class="muted" style="font-size:12px;line-height:1.5">${text}</span></div>`;
      const status = sm ? (st.connected === false ? `<span style="color:var(--bad)">● Can't reach Spoolman. ${esc(st.error || "")}</span>`
        : `<span style="color:var(--good)">● Connected</span><span class="muted"> · Spoolman ${esc(st.version || "")} · ${st.spools} spool${st.spools === 1 ? "" : "s"}${st.pending ? ` · ${st.pending} print${st.pending === 1 ? "" : "s"} waiting to be sent` : ""}</span>`) : "";
      el.innerHTML = `${h2("spool", "Where do spools live?", "p")}
        <div class="muted" style="line-height:1.55;max-width:680px">Spools are kept in one place at a time, so nothing is ever counted twice. Your choice applies to every printer.</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px">
          ${choice(!sm, "Built into LayerDeck", "Add and weigh spools here. The app counts every finished print off the spool that is loaded.", "In use")}
          ${choice(sm, "Spoolman", "Spoolman keeps the spools and how much is left. LayerDeck shows them, tells Spoolman what each print used, and keeps the loaded spool in step through the spool's location.", "In use")}</div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
          <label class="field" style="font-size:12px;color:var(--mut);flex:1 1 280px;max-width:420px">Spoolman address<input class="input wide" id="sm-url" value="${esc(st.url)}" placeholder="http://192.168.1.20:7912" autocomplete="off" spellcheck="false"></label>
          <button type="button" class="btn" id="sm-test">Test connection</button>
          <label class="field" style="font-size:12px;color:var(--mut)">Storage location<input class="input" id="sm-store" value="${esc(st.storage)}" style="width:140px" maxlength="40"></label></div>
        <label class="switchrow" style="max-width:520px"><span><span style="font-weight:600">Tell Spoolman what each print used</span><br><span class="muted" style="font-size:12px;line-height:1.5">When a print ends, its grams are taken off the spool in Spoolman, once. Printers that already report to Spoolman by themselves are left alone.</span></span><input type="checkbox" id="sm-report" ${st.report ? "checked" : ""}></label>
        <div id="sm-msg" role="status" style="font-size:13px;min-height:18px">${status}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn primary" id="sm-switch" style="border-radius:999px">${sm ? "Use the built-in spools instead" : "Use Spoolman"}</button></div>
        ${st.builtin_spools ? `<div style="border-top:1px solid var(--line);padding-top:14px;display:flex;flex-direction:column;gap:10px"><div><div style="font-weight:600">Copy your spools into Spoolman</div><div class="muted" style="font-size:13px;line-height:1.5;max-width:680px">You have ${st.builtin_spools} spool${st.builtin_spools === 1 ? "" : "s"} in LayerDeck that Spoolman does not have yet. Copying creates them there once, with what is left on each. Look at the plan first. Nothing is written until you confirm.</div></div>
          <div><button type="button" class="btn" id="sm-preview">Preview the copy</button></div><div id="sm-plan"></div></div>` : ""}`;
      wire();
    };
    const msg = (html, tone) => { const m = el.querySelector("#sm-msg"); m.style.color = tone || "var(--text)"; m.innerHTML = html; };
    const save = async (body) => { st = await send("PUT", "/api/spoolman", body); state.settings.spool_mode = st.mode; if (LD.renderFooter) LD.renderFooter(); paint(); };
    function wire() {
      const url = () => el.querySelector("#sm-url").value;
      el.querySelector("#sm-test").onclick = async () => {
        msg("Testing…", "var(--mut)");
        try { const r = await send("POST", "/api/spoolman/test", { url: url() }); msg(`<span style="color:var(--good)">● Connected</span> <span class="muted">· Spoolman ${esc(r.version)} · ${r.spools} spool${r.spools === 1 ? "" : "s"} at ${esc(r.url)}</span>`); }
        catch (e) { msg(esc(e.message), "var(--bad)"); }
      };
      el.querySelector("#sm-store").onchange = async () => { try { await save({ storage: el.querySelector("#sm-store").value }); } catch (e) { msg(esc(e.message), "var(--bad)"); } };
      el.querySelector("#sm-report").onchange = async () => { try { await save({ report: el.querySelector("#sm-report").checked }); } catch (e) { msg(esc(e.message), "var(--bad)"); } };
      el.querySelector("#sm-switch").onclick = async () => {
        if (st.mode === "spoolman") { try { await save({ mode: "builtin" }); } catch (e) { msg(esc(e.message), "var(--bad)"); } return; }
        const dlg = dialog(`<h2 class="dlgh">Use Spoolman for your spools?</h2><div class="muted" style="line-height:1.6">From now on Spoolman is where spools are added, edited, weighed and archived. LayerDeck will:
          <ul style="margin:8px 0 0;padding-left:20px"><li>show Spoolman's spools and how much is left on each,</li><li>set a spool's <strong style="color:var(--text)">location</strong> in Spoolman to the printer's name when you load it, and put it back when you unload it,</li><li>tell Spoolman how many grams each finished print used.</li></ul>
          <div style="margin-top:10px">Your printers are still only read. The spools you made in LayerDeck are kept and come back if you switch back.</div></div>
          <div class="notice" id="dlg-err" role="alert" hidden></div><div class="dlgfoot"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="sm-go" style="border-radius:12px">Switch to Spoolman</button></div>`, { label: "Use Spoolman" });
        dlg.el.querySelector("#sm-go").onclick = async () => {
          try { await save({ mode: "spoolman", url: url(), storage: el.querySelector("#sm-store").value, report: el.querySelector("#sm-report").checked }); dlg.close(); }
          catch (e) { showErr(dlg.el.querySelector("#dlg-err"), e.message); }
        };
      };
      const prev = el.querySelector("#sm-preview");
      if (prev) prev.onclick = async () => {
        const box = el.querySelector("#sm-plan");
        if (!url().trim()) { box.innerHTML = `<div class="notice">Type the Spoolman address above first.</div>`; return; }
        box.innerHTML = `<span class="muted">Working out the plan…</span>`;
        try {
          if (url() !== st.url) await send("PUT", "/api/spoolman", { url: url() });
          const r = await send("POST", "/api/spoolman/copy-in", { apply: false });
          const rows = r.plan.map((p) => `<div class="kv" style="padding:8px 0"><span style="color:var(--text)">${esc(p.name)}</span><span class="mono" style="text-align:right">${p.action === "copy" ? `${fmt(p.left_g)} g → ${esc(p.location)}` : esc(p.action)}</span></div>`).join("");
          box.innerHTML = `<div class="card" style="padding:14px 16px;background:var(--card2);box-shadow:none;display:flex;flex-direction:column;gap:6px">${rows}</div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px">${r.copied ? `<button type="button" class="btn primary" id="sm-apply" style="border-radius:999px">Copy ${r.copied} spool${r.copied === 1 ? "" : "s"} into Spoolman</button>` : `<span class="muted">Nothing new to copy.</span>`}<span class="muted" style="font-size:12px">Spools that share a brand, name, material and colour share one filament in Spoolman.</span></div><div id="sm-applymsg" role="status" style="margin-top:8px;font-size:13px"></div>`;
          const go2 = box.querySelector("#sm-apply");
          if (go2) go2.onclick = async () => {
            go2.disabled = true;
            try { const d = await send("POST", "/api/spoolman/copy-in", { apply: true }); st = await api("/api/spoolman"); paint(); msg(`<span style="color:var(--good)">Copied ${d.copied} spool${d.copied === 1 ? "" : "s"} into Spoolman.</span>`); }
            catch (e) { box.querySelector("#sm-applymsg").style.color = "var(--bad)"; box.querySelector("#sm-applymsg").textContent = e.message; go2.disabled = false; }
          };
        } catch (e) { box.innerHTML = `<div class="notice">${esc(e.message)}</div>`; }
      };
    }
    paint();
  }

  Object.assign(LD, { spoolSourceCard, spoolCard: printSpoolCard, wireSpoolCard, spoolStrip, spoolRow });
  Object.assign(LD.pages, { spools: spoolsPage });
})();
