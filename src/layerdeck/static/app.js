/* LayerDeck core: state, routing, the sidebar with the printers list, theme and login.
   Hash routes: #/ (home) · #/welcome · #/import/<id> · #/all · #/all/prints · #/add
                #/p/<id> · #/p/<id>/prints · #/p/<id>/print/<job> · #/p/<id>/advanced
                #/spools · #/spools/new · #/spools/<id> · #/spools/<id>/edit */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const { esc, icon } = U;

  const state = {
    printers: [], pid: null, lastPid: null,
    settings: { currency: "$", price_per_kg: 20, record_interval: 5 },
    auth: { enabled: false, username: "" }, authed: true, loginShown: false,
    live: null, timers: [], page: null, hooks: {}, shellOn: false, routeSeq: 0,
    q: { sort: "filament", material: "", printer: "" }, cam: "model", stageKey: null, camTimer: null, lastPrint: null,
  };

  // A page that is still loading when you move on must not touch the page you moved to. Every route gets a number,
  // and an answer that arrives after the number changed is dropped (it throws a "stale" error that nothing shows).
  const stale = () => Object.assign(new Error("page changed"), { stale: true });
  async function api(path, opts) {
    const seq = state.routeSeq;
    const write = !!(opts && opts.method && opts.method !== "GET");   // something you did on purpose always finishes properly
    const r = await fetch(path, opts);
    if (r.status === 401 && !path.startsWith("/api/auth/")) { authLost(); throw new Error("signed out"); }
    if (!r.ok) {
      let detail = "";
      try { detail = (await r.json()).detail || ""; } catch (e) { /* not json */ }
      if (!write && seq !== state.routeSeq) throw stale();
      const err = new Error(detail || `${path}: ${r.status}`);
      err.status = r.status;
      throw err;
    }
    const data = await r.json();
    if (!write && seq !== state.routeSeq) throw stale();
    return data;
  }
  // printer scoped calls carry ?printer=<current id>
  const ppath = (path, pid = state.pid) => (typeof pid === "number" ? `${path}${path.includes("?") ? "&" : "?"}printer=${pid}` : path);
  const papi = (path, opts) => api(ppath(path), opts);
  const send = (method, path, body) => api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const money = (v) => { const c = state.settings.currency || "$"; return `${c}${/\p{L}$/u.test(c) ? " " : ""}${Number(v).toFixed(2)}`; };
  const printerById = (id) => state.printers.find((p) => p.id === Number(id));
  const cur = () => printerById(state.pid);

  // ---------------------------------------------------------------- theme
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("ld-theme", t); } catch (e) { /* storage may be blocked */ }
  }
  (function initTheme() {
    let t = "light";
    try { t = localStorage.getItem("ld-theme") || "light"; } catch (e) { /* ignore */ }
    const forced = new URLSearchParams(location.search).get("theme");
    if (forced === "dark" || forced === "light") t = forced;
    document.documentElement.dataset.theme = t;
  })();

  // ---------------------------------------------------------------- timers
  function stopCamera() {
    clearInterval(state.camTimer); state.camTimer = null;
    const img = $("#camimg");
    if (img) img.src = "";
  }
  function clearTimers() { state.timers.forEach(clearInterval); state.timers = []; stopCamera(); state.stageKey = null; state.hooks = {}; }
  const every = (fn, ms) => state.timers.push(setInterval(fn, ms));

  // ---------------------------------------------------------------- layout
  const BRAND = (id) => `<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7A2F"/><stop offset="1" stop-color="#FFB070"/></linearGradient></defs><rect width="34" height="34" rx="9" fill="url(#${id})"/><path d="M9 22h16M10 17h14M12 12h10" stroke="#1A0E05" stroke-width="2.4" stroke-linecap="round"/></svg>`;

  function ensureShell() {
    if (state.shellOn && $("#main")) return;
    state.shellOn = true;
    $("#app").innerHTML = `<div class="app">
      <nav class="side" aria-label="Main">
        <div class="brand">${BRAND("lg")}LayerDeck</div>
        <select class="pswitch" id="pswitch" aria-label="Choose printer"></select>
        <div class="links" id="links"></div>
        <div class="plist" id="plist" aria-label="Printers"></div>
        <button class="theme-btn" id="theme" type="button"></button>
        ${state.auth.enabled ? `<button class="theme-btn" id="logout" type="button">${icon("logout", 18)}<span>Sign out</span></button>` : ""}
      </nav>
      <div class="colw"><main class="main" id="main"></main><footer class="foot" id="foot" aria-label="About this app"></footer></div></div>`;
    if ($("#logout")) $("#logout").onclick = signOut;
    $("#theme").onclick = () => { setTheme(U.theme() === "dark" ? "light" : "dark"); themeBtn(); route(); };
    $("#pswitch").onchange = (e) => { const v = e.target.value; e.target.value = ""; if (v) go(v); };
    themeBtn();
    renderSidebar();
    renderFooter();
  }
  function standalone(html) {
    state.shellOn = false;
    $("#app").innerHTML = html;
  }
  function themeBtn() {
    const dark = U.theme() === "dark";
    $("#theme").innerHTML = `${icon(dark ? "sun" : "moon", 18)}<span>${dark ? "Light mode" : "Dark mode"}</span>`;
  }

  const statusText = (p) => {
    if (p.import && p.import.state === "running") return ["Importing", "var(--acct)"];
    return {
      printing: [`${p.progress ?? 0}%`, "var(--acct)"], paused: ["Paused", "var(--acct)"], idle: ["Idle", "var(--mut)"],
      offline: ["Offline", "var(--bad)"], connecting: ["…", "var(--mut)"],
    }[p.status] || ["", "var(--mut)"];
  };

  function renderSidebar() {
    if (!state.shellOn || !$("#links")) return;
    const pid = state.pid;
    const target = typeof pid === "number" ? pid : state.lastPid;
    const solo = state.printers.length === 1 ? state.printers[0].id : null;   // with one printer the links go straight to it
    const base = typeof pid === "number" ? pid : solo;
    const items = typeof base === "number"
      ? [["overview", "Overview", `#/p/${base}`], ["prints", "Prints", `#/p/${base}/prints`], ["spools", "Spools", "#/spools"], ["advanced", "Advanced", `#/p/${base}/advanced`]]
      : [["overview", "Overview", "#/all"], ["prints", "Prints", "#/all/prints"], ["spools", "Spools", "#/spools"], ["advanced", "Advanced", target ? `#/p/${target}/advanced` : "#/all"]];
    const active = { overview: "overview", fleet: "overview", prints: "prints", print: "prints", spools: "spools", advanced: "advanced" }[state.page] || "";
    $("#links").innerHTML = items.map(([k, label, href]) => `<a href="${href}" class="${k === active ? "on" : ""}" ${k === active ? 'aria-current="page"' : ""}>${icon(k, 20)}${label}</a>`).join("");

    const rows = [];
    const many = state.printers.length > 1;
    if (many) rows.push(`<a class="prow ${pid === "all" ? "on" : ""}" href="#/all"><span class="pico">${icon("overview", 14, 2)}</span><span class="pname">All printers</span><span class="mono pstat">${state.printers.length}</span></a>`);
    state.printers.forEach((p) => {
      const [t, c] = statusText(p);
      rows.push(`<a class="prow ${pid === p.id ? "on" : ""}" href="#/p/${p.id}"><span class="pdot" style="background:${esc(p.color)}"></span><span class="pname ellipsis">${esc(p.name)}</span><span class="mono pstat" style="color:${c}">${t}</span></a>`);
    });
    rows.push(`<a class="prow add ${state.page === "add" ? "on" : ""}" href="#/add"><span class="pico">${icon("plus", 14, 2.4)}</span><span class="pname">Add printer</span></a>`);
    $("#plist").innerHTML = `<div class="plabel mono"><span>PRINTERS</span><a href="#/printers" class="${state.page === "manage" ? "on" : ""}">Manage</a></div>${rows.join("")}`;

    const sw = [many ? `<option value="#/all" ${pid === "all" ? "selected" : ""}>All printers</option>` : "",
      ...state.printers.map((p) => `<option value="#/p/${p.id}" ${pid === p.id ? "selected" : ""}>${esc(p.name)}</option>`),
      `<option value="#/add">+ Add printer</option>`, `<option value="#/printers">Manage printers</option>`].join("");
    $("#pswitch").innerHTML = sw;
  }


  // ---------------------------------------------------------------- footer
  const SITE = "https://rupokify.github.io/LayerDeck/", REPO = "https://github.com/rupokify/LayerDeck";
  let smVersion = null;
  function renderFooter() {
    const el = $("#foot");
    if (!el) return;
    const ext = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
    const sm = state.settings.spool_mode === "spoolman" && smVersion ? `<span class="sep">·</span><span>Spoolman ${esc(smVersion.version)}${smVersion.connected === false ? " (not reachable)" : ""}</span>` : "";
    el.innerHTML = `<span><strong>LayerDeck</strong> ${state.settings.version ? "v" + esc(state.settings.version) : ""}</span>${sm}
      <span class="sep">·</span>${ext(REPO + "/wiki", "Documentation")}<span class="sep">·</span>${ext(REPO + "/issues/new?template=bug-report.yml", "Report an issue")}
      <span class="sep">·</span>${ext(REPO + "/issues/new?template=printer-report.yml", "Report a printer test")}<span class="sep">·</span>${ext(REPO + "/releases", "What's new")}<span class="sep">·</span>${ext(SITE, "Website")}`;
    if (state.settings.spool_mode === "spoolman" && !smVersion) {
      smVersion = { version: "", connected: null };       // ask once; a plain fetch so moving between pages can't drop the answer
      fetch("/api/spoolman").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.version) { smVersion = { version: d.version, connected: d.connected }; renderFooter(); } else smVersion = null; }).catch(() => { smVersion = null; });
    }
    if (state.settings.spool_mode !== "spoolman") smVersion = null;
  }

  // ---------------------------------------------------------------- data
  async function refreshPrinters() {
    const d = await api("/api/printers");
    state.printers = d.printers;
    if (state.pid && typeof state.pid === "number" && !printerById(state.pid)) state.pid = null;
    renderSidebar();
    if (state.hooks.printers) state.hooks.printers();
    return d.printers;
  }
  async function pollLive() {
    if (!state.authed || typeof state.pid !== "number") return;
    try { state.live = await papi("/api/live"); } catch (e) { if (e.message === "signed out" || e.stale) return; state.live = { connected: false, state: "unknown", error: String(e.message) }; }
    if (state.hooks.live) state.hooks.live();
  }

  // ---------------------------------------------------------------- routing
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

  async function home() {
    const list = await refreshPrinters();
    if (!list.length) return go("#/welcome");
    let last = null;
    try { last = Number(localStorage.getItem("ld-last")); } catch (e) { /* ignore */ }
    if (list.length === 1) return go(`#/p/${list[0].id}`);
    return go(last && printerById(last) ? `#/p/${last}` : "#/all");
  }

  async function route() {
    const seq = ++state.routeSeq;
    clearTimers();
    state.live = null;
    const parts = (location.hash.replace(/^#/, "") || "/").split("/").filter(Boolean);
    const P = LD.pages;
    try {
      if (!parts.length) return await home();
      await refreshPrinters();
      const head = parts[0];
      if (head === "welcome") return await P.welcome();
      if (head === "import") return await P.importing(Number(parts[1]));
      if (!state.printers.length) return go("#/welcome");
      if (head === "all") { state.pid = "all"; state.page = parts[1] === "prints" ? "prints" : "fleet"; ensureShell(); renderSidebar(); return await (parts[1] === "prints" ? P.prints() : P.fleet()); }
      if (head === "printers") { state.pid = null; state.page = "manage"; ensureShell(); renderSidebar(); return await P.manage(Number(parts[1]) || null); }
      if (head === "spools") { state.pid = null; state.page = "spools"; ensureShell(); renderSidebar(); return await P.spools(parts.slice(1)); }
      if (head === "add") { state.pid = null; state.page = "add"; ensureShell(); renderSidebar(); return await P.add(); }
      let pid, rest;
      if (head === "p") { pid = Number(parts[1]); rest = parts.slice(2); }
      else { pid = state.lastPid || state.printers[0].id; rest = parts; }           // older links such as #/advanced
      if (!printerById(pid)) return go("#/");
      state.pid = state.lastPid = pid;
      try { localStorage.setItem("ld-last", String(pid)); } catch (e) { /* ignore */ }
      ensureShell();
      state.page = rest[0] === "prints" ? "prints" : rest[0] === "print" ? "print" : rest[0] === "advanced" ? "advanced" : "overview";
      renderSidebar();
      if (state.page === "print") await P.print(decodeURIComponent(rest[1] || ""));
      else await P[state.page]();
      window.scrollTo(0, 0);
      renderFooter();
    } catch (e) {
      if (e.message === "signed out" || e.stale || seq !== state.routeSeq) return;   // an old page failing must not cover the new one
      ensureShell();
      $("#main").innerHTML = `<div class="notice">Something went wrong loading this page: ${esc(e.message)}</div>`;
    }
  }

  // ---------------------------------------------------------------- login
  async function signOut() {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
    location.reload();
  }

  function showLogin(st) {
    const setup = !!(st && st.setup_needed);
    state.authed = false;
    clearTimers();
    standalone(`<div class="login-wrap"><form class="card login" id="login-form">
      <div class="brand">${BRAND("lg2")}LayerDeck</div>
      <div><h1 style="font-size:26px">${setup ? "Create your login" : "Sign in"}</h1>
        <div class="muted" style="margin-top:6px;line-height:1.5">${setup ? "Choose a user name and password to protect this dashboard. You'll use them on every device." : "Enter your user name and password to see your printers."}</div></div>
      <label>User name<input class="input wide" id="lu" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="40"></label>
      <label>Password<input class="input wide" id="lp" type="password" autocomplete="${setup ? "new-password" : "current-password"}" required ${setup ? 'minlength="8"' : ""}></label>
      ${setup ? `<label>Repeat password<input class="input wide" id="lr" type="password" autocomplete="new-password" required minlength="8"></label>` : ""}
      <div class="notice" id="lerr" role="alert" hidden></div>
      <button class="btn primary" id="lgo" type="submit">${setup ? "Create login" : "Sign in"}</button>
      ${setup ? `<div class="muted" style="font-size:12px;line-height:1.5">Whoever opens this page first can create the login, so do this on a network you trust. You can also set <span class="mono">LAYERDECK_PASSWORD</span> when starting the app.</div>` : ""}
    </form></div>`);
    const err = $("#lerr");
    $("#lu").focus();
    $("#login-form").onsubmit = async (e) => {
      e.preventDefault();
      err.hidden = true;
      if (setup && $("#lp").value !== $("#lr").value) { err.textContent = "The passwords don't match."; err.hidden = false; return; }
      $("#lgo").disabled = true;
      try {
        await send("POST", setup ? "/api/auth/setup" : "/api/auth/login", { username: $("#lu").value, password: $("#lp").value });
        location.reload();
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; $("#lgo").disabled = false; $("#lp").value = ""; $("#lp").focus();
      }
    };
  }

  async function authLost() {
    if (state.loginShown) return;
    state.loginShown = true;
    let st = { setup_needed: false };
    try { st = await (await fetch("/api/auth/status")).json(); } catch (e) { /* offline */ }
    showLogin(st);
  }

  // ---------------------------------------------------------------- start
  const LD = window.LD = { state, $, api, papi, ppath, send, money, every, go, route, ensureShell, standalone, renderSidebar,
    refreshPrinters, printerById, cur, stopCamera, renderFooter, BRAND, pollLive, pages: {} };

  async function start() {
    window.addEventListener("hashchange", route);
    try { state.settings = { ...state.settings, ...(await api("/api/settings")) }; } catch (e) { if (e.message === "signed out") return; }
    route();
    setInterval(() => { if (state.authed) refreshPrinters().catch(() => {}); }, 3000);
    setInterval(pollLive, 2500);
  }

  (async function boot() {
    let st = { enabled: false, authenticated: true };
    try { st = await (await fetch("/api/auth/status")).json(); } catch (e) { /* server hiccup: try anyway */ }
    state.auth = { enabled: !!st.enabled, username: st.username || "" };
    if (st.enabled && !st.authenticated) { state.loginShown = true; showLogin(st); return; }
    start();
  })();
})();
