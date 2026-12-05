/* ============================================================
   Lumen prototype behaviour
   - deterministic local state machine, no network calls
   - every action is real DOM interaction; nothing is a static mock
   ============================================================ */
(function () {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const app = $("#app");
  const live = $("#live");
  const overlay = $("#overlay");
  const dialog = $("#dialog");
  const dialogs = { prevFocus: null };

  const native = window.lumenNative && window.lumenNative.isNative ? window.lumenNative : null;
  const nativeMode = !!native;
  const nativeInit = Object.assign({}, native && native.init ? native.init : {});
  if (nativeMode) {
    document.documentElement.classList.add("native");
    if (nativeInit.win11 === false) document.documentElement.classList.add("no-mica");
  }

  const PREF_KEY = "lumen.prototype.v1";
  const PREF_NAME_PREFIX = "Lumen.Prefs:";
  const mq = window.matchMedia("(prefers-color-scheme: dark)");

  const esc = (value) =>
    String(value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));

  const glyph = (hex) => String.fromCodePoint(parseInt(hex, 16));
  const pad = (n) => String(n).padStart(2, "0");
  const nowStamp = () => {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  };
  const shortTime = () => {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  /* ----------------------------- flags ----------------------------- */
  const FLAGS = {
    jp: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="4.2" fill="#BC002D"/></svg>`,
    kr: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#fff"/><path d="M4 8a8 8 0 0 1 16 0Z" fill="#CD2E3A"/><path d="M20 8a8 8 0 0 1-16 0Z" fill="#0047A0"/><g stroke="#111" stroke-width="1"><path d="M2 3h4M3 5h4M18 3h4M17 5h4M2 13h4M3 11h4M18 13h4M17 11h4"/></g></svg>`,
    sg: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="8" fill="#EF3340"/><rect y="8" width="24" height="8" fill="#fff"/><circle cx="6.4" cy="4" r="2.8" fill="#fff"/><circle cx="7.6" cy="4" r="2.4" fill="#EF3340"/><g fill="#fff"><circle cx="10" cy="2.1" r=".45"/><circle cx="11.3" cy="3.2" r=".45"/><circle cx="10.8" cy="4.9" r=".45"/><circle cx="9.2" cy="4.9" r=".45"/><circle cx="8.7" cy="3.2" r=".45"/></g></svg>`,
    de: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="5.34" fill="#111"/><rect y="5.34" width="24" height="5.33" fill="#DD0000"/><rect y="10.67" width="24" height="5.33" fill="#FFCE00"/></svg>`,
    nl: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="5.34" fill="#AE1C28"/><rect y="5.34" width="24" height="5.33" fill="#fff"/><rect y="10.67" width="24" height="5.33" fill="#21468B"/></svg>`,
    ch: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#D52B1E"/><rect x="10.2" y="3.6" width="3.6" height="8.8" fill="#fff"/><rect x="7.6" y="6.2" width="8.8" height="3.6" fill="#fff"/></svg>`,
    gb: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#012169"/><path d="M0 0 24 16M24 0 0 16" stroke="#fff" stroke-width="3.2"/><path d="M0 0 24 16M24 0 0 16" stroke="#C8102E" stroke-width="1.6"/><path d="M12 0v16M0 8h24" stroke="#fff" stroke-width="5.4"/><path d="M12 0v16M0 8h24" stroke="#C8102E" stroke-width="3"/></svg>`,
    us: `<svg viewBox="0 0 24 16" aria-hidden="true"><rect width="24" height="16" fill="#fff"/><g fill="#B22234"><rect width="24" height="1.23"/><rect y="2.46" width="24" height="1.23"/><rect y="4.92" width="24" height="1.23"/><rect y="7.38" width="24" height="1.23"/><rect y="9.85" width="24" height="1.23"/><rect y="12.31" width="24" height="1.23"/><rect y="14.77" width="24" height="1.23"/></g><rect width="10.2" height="8.6" fill="#3C3B6E"/><g fill="#fff"><circle cx="2" cy="1.8" r=".42"/><circle cx="4" cy="1.8" r=".42"/><circle cx="6" cy="1.8" r=".42"/><circle cx="8" cy="1.8" r=".42"/><circle cx="3" cy="3.3" r=".42"/><circle cx="5" cy="3.3" r=".42"/><circle cx="7" cy="3.3" r=".42"/><circle cx="9" cy="3.3" r=".42"/><circle cx="2" cy="4.8" r=".42"/><circle cx="4" cy="4.8" r=".42"/><circle cx="6" cy="4.8" r=".42"/><circle cx="8" cy="4.8" r=".42"/><circle cx="3" cy="6.3" r=".42"/><circle cx="5" cy="6.3" r=".42"/><circle cx="7" cy="6.3" r=".42"/><circle cx="9" cy="6.3" r=".42"/><circle cx="2" cy="7.8" r=".42"/><circle cx="4" cy="7.8" r=".42"/><circle cx="6" cy="7.8" r=".42"/><circle cx="8" cy="7.8" r=".42"/></g></svg>`,
  };

  function flag(key) {
    if (!key || key === "generic") {
      return `<span class="flag flag--generic" aria-hidden="true">OVPN</span>`;
    }
    return `<span class="flag" aria-hidden="true">${FLAGS[key] || FLAGS.jp}</span>`;
  }

  /* ---------------------------- servers ---------------------------- */
  const DEFAULT_SERVERS = [
    { id: "tokyo-01", name: "Tokyo-01", country: "日本", cc: "JP", flag: "jp", latency: 38, load: 34, fav: true, recent: 0, host: "jp-tok-01.lumen.net", port: 1194 },
    { id: "seoul-01", name: "Seoul-01", country: "韩国", cc: "KR", flag: "kr", latency: 47, load: 77, fav: false, recent: 1, host: "kr-sel-01.lumen.net", port: 1194 },
    { id: "singapore-01", name: "Singapore-01", country: "新加坡", cc: "SG", flag: "sg", latency: 64, load: 58, fav: false, recent: 2, host: "sg-sin-01.lumen.net", port: 1194 },
    { id: "frankfurt-02", name: "Frankfurt-02", country: "德国", cc: "DE", flag: "de", latency: 112, load: 47, fav: true, recent: 3, host: "de-fra-02.lumen.net", port: 1194 },
    { id: "amsterdam-01", name: "Amsterdam-01", country: "荷兰", cc: "NL", flag: "nl", latency: 128, load: 62, fav: false, recent: 5, host: "nl-ams-01.lumen.net", port: 1194 },
    { id: "zurich-01", name: "Zurich-01", country: "瑞士", cc: "CH", flag: "ch", latency: 141, load: 28, fav: false, recent: 6, host: "ch-zrh-01.lumen.net", port: 1194 },
    { id: "london-02", name: "London-02", country: "英国", cc: "GB", flag: "gb", latency: 156, load: 55, fav: false, recent: 7, host: "uk-lon-02.lumen.net", port: 1194 },
    { id: "seattle-03", name: "Seattle-03", country: "美国", cc: "US", flag: "us", latency: 194, load: 66, fav: true, recent: 4, host: "us-sea-03.lumen.net", port: 1194 },
  ];

  function migrateFavoriteMeta() {
    if (!nativeMode || prefs.nativeMetaMigrated || !native.updateProfileMeta) return;
    const favorites = new Set(prefs.favorites || []);
    servers.forEach((server) => {
      if (!favorites.has(server.id)) return;
      native.updateProfileMeta({ id: server.id, favorite: true }).catch(() => {});
    });
    prefs.nativeMetaMigrated = true;
    savePrefs();
  }

  function normalizeProfile(profile) {
    return Object.assign({
      country: "本地配置",
      cc: "OVPN",
      flag: "generic",
      latency: null,
      load: null,
      fav: false,
      recent: null,
      proto: "UDP",
      port: 1194,
      cipher: "自动协商",
      tls: "自动协商",
      compress: "关闭",
      authUserPass: false,
      configPath: "",
    }, profile);
  }

  const nativeProfiles = Array.isArray(nativeInit.profiles) ? nativeInit.profiles.map(normalizeProfile) : null;
  let servers = (nativeProfiles || DEFAULT_SERVERS).map((s) => Object.assign({}, s));
  let defaultId = nativeMode
    ? ((nativeInit.settings && nativeInit.settings.defaultId) || (servers[0] && servers[0].id) || null)
    : "tokyo-01";
  let activeId = defaultId || (servers[0] && servers[0].id) || null;
  let selected = new Set();
  let filter = "all";
  let query = "";
  let lastSelectedIndex = -1;
  let ctxId = null;

  const settings = {
    notifications: true,
    autostart: false,
    autoReconnect: true,
    connectOnLaunch: false,
    simpleMode: true,
    forceUdp53: false,
    killSwitch: false,
    dnsLeak: true,
    splitTunnel: false,
    ipv4Only: true,
    twoFactor: false,
  };
  const protocol = { transport: "UDP", port: 1194, cipher: "AES-256-GCM", tls: "1.3", compress: "关闭" };

  let prefs = {
    theme: "system",
    collapsed: false,
    width: 1000,
    page: "connect",
    closeHintSeen: false,
    nativeMetaMigrated: false,
    defaultId: "tokyo-01",
    settings,
    protocol,
  };

  /* ---------------------------- state ----------------------------- */
  const STATUS = {
    disconnected: { label: "未连接", glyph: "E7E8", tone: "neutral" },
    connecting: { label: "正在连接…", glyph: "E7E8", tone: "accent" },
    connected: { label: "已连接", glyph: "EA18", tone: "success" },
    reconnecting: { label: "正在重连…", glyph: "E72C", tone: "warning" },
    "auth-failed": { label: "认证失败", glyph: "E783", tone: "error" },
    "cert-expired": { label: "证书已过期", glyph: "EB95", tone: "error" },
    "needs-admin": { label: "需要管理员权限", glyph: "E7EF", tone: "error" },
    "adapter-error": { label: "适配器异常", glyph: "E90F", tone: "error" },
    "no-config": { label: "还没有配置", glyph: "E8E5", tone: "neutral" },
    offline: { label: "网络不可用", glyph: "E968", tone: "error" },
  };

  let currentState = "disconnected";
  let lastAttempt = "14:31:52";
  let connectTimers = [];
  let connectHintTimer = null;
  let connectHintTimer2 = null;
  let connectSawTlsInitial = false;
  let lastConnectCancelAt = 0;
  let sessionTimer = null;
  let session = { startedAt: 0, down: 0, up: 0, rx: 0, tx: 0, ticks: 0 };
  let trayExited = false;
  let logDarkOverride = null;
  let nativeError = "";
  let killSwitchAlert = "";
  let sessionFlags = null;
  let protocolDirty = false;
  let protocolProfileId = null;
  let nativeAuthPending = false;
  let nativeProfileId = null;
  let nativeLastBytes = { rx: 0, tx: 0, at: 0 };
  let nativeLocalIp = "";

  const currentServer = () => servers.find((s) => s.id === activeId) || servers[0] || null;
  const serverById = (id) => servers.find((s) => s.id === id) || null;

  /* ----------------------------- prefs ----------------------------- */
  function readPrefObject(raw) {
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      return value && typeof value === "object" ? value : null;
    } catch (err) {
      return null;
    }
  }

  function loadPrefs() {
    let fromName = null;
    let fromStore = null;
    if (typeof window.name === "string" && window.name.startsWith(PREF_NAME_PREFIX)) {
      fromName = readPrefObject(window.name.slice(PREF_NAME_PREFIX.length));
    }
    try {
      fromStore = readPrefObject(localStorage.getItem(PREF_KEY));
    } catch (err) {
      fromStore = null;
    }
    // file:// storage is inconsistent between browsers; window.name survives reload.
    const loaded = [fromName, fromStore]
      .filter(Boolean)
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0];
    if (!loaded) return;
    if (["system", "light", "dark", "hc"].includes(loaded.theme)) prefs.theme = loaded.theme;
    prefs.collapsed = !!loaded.collapsed;
    if ([860, 1000, 1400].includes(loaded.width)) prefs.width = loaded.width;
    if (["connect", "servers", "settings", "logs"].includes(loaded.page)) prefs.page = loaded.page;
    if (loaded.settings) Object.assign(settings, loaded.settings);
    if (loaded.protocol) Object.assign(protocol, loaded.protocol);
    if (typeof loaded.protocolDirty === "boolean") protocolDirty = loaded.protocolDirty;
    if (typeof loaded.protocolProfileId === "string") protocolProfileId = loaded.protocolProfileId;
    prefs.closeHintSeen = !!loaded.closeHintSeen;
    prefs.nativeMetaMigrated = !!loaded.nativeMetaMigrated;
    if (typeof loaded.defaultId === "string") prefs.defaultId = loaded.defaultId;
    if (Array.isArray(loaded.favorites)) prefs.favorites = loaded.favorites.slice();
    if (Array.isArray(loaded.recentOrder)) prefs.recentOrder = loaded.recentOrder.slice();
  }

  function applySavedProfileMeta() {
    const favorites = new Set(prefs.favorites || []);
    const recentOrder = Array.isArray(prefs.recentOrder) ? prefs.recentOrder : [];
    servers.forEach((server) => {
      // profile-meta.json is the source of truth once it has data. Old
      // localStorage values are still merged so upgrades do not lose favorites.
      if (favorites.has(server.id)) server.fav = true;
      const rank = recentOrder.indexOf(server.id);
      if (rank >= 0 && server.recentAt == null) {
        server.recent = rank;
        server.recentAt = Date.now() - rank * 1000;
      }
    });
  }

  function savePrefs() {
    prefs.settings = settings;
    prefs.protocol = protocol;
    prefs.protocolDirty = protocolDirty;
    prefs.protocolProfileId = protocolProfileId;
    prefs.defaultId = defaultId;
    prefs.favorites = servers.filter((s) => s.fav).map((s) => s.id);
    prefs.recentOrder = servers
      .filter((s) => s.recent != null)
      .sort((a, b) => a.recent - b.recent)
      .map((s) => s.id);
    prefs.savedAt = Date.now();
    const json = JSON.stringify(prefs);
    try {
      localStorage.setItem(PREF_KEY, json);
    } catch (err) {
      /* ignore */
    }
    try {
      window.name = PREF_NAME_PREFIX + json;
    } catch (err) {
      /* ignore */
    }
  }

  /* ----------------------------- theme ----------------------------- */
  function resolvedTheme() {
    if (prefs.theme === "system") return mq.matches ? "dark" : "light";
    return prefs.theme;
  }

  function applyTheme() {
    const theme = resolvedTheme();
    document.documentElement.dataset.theme = theme;
    app.dataset.theme = theme;
    syncThemeButtons();
    if (logDarkOverride === null) {
      $("#logCard").dataset.dark = theme === "dark" || theme === "hc" ? "true" : "false";
    }
    updateLogThemeButton();
  }

  function syncThemeButtons() {
    const settingsChoice = prefs.theme === "hc" ? "system" : prefs.theme;
    $$("#themeSeg [data-theme-choice]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeChoice === settingsChoice));
    });
    $$("#demoTheme [data-theme-choice]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeChoice === prefs.theme));
    });
  }

  function setTheme(theme) {
    if (!["system", "light", "dark", "hc"].includes(theme)) return;
    prefs.theme = theme;
    applyTheme();
    savePrefs();
    if (nativeMode) native.setTheme(theme);
  }

  /* ----------------------------- layout ---------------------------- */
  function setCollapsed(collapsed, silent) {
    prefs.collapsed = !!collapsed;
    app.dataset.collapsed = String(!!collapsed);
    const btn = $("#collapseBtn");
    btn.setAttribute("aria-expanded", String(!collapsed));
    btn.setAttribute("aria-label", collapsed ? "展开侧边栏" : "折叠侧边栏");
    btn.dataset.tip = collapsed ? "展开侧边栏" : "折叠侧边栏";
    $("#collapseIcon").innerHTML = collapsed ? "&#xE76C;" : "&#xE76B;";
    const label = $(".nav__label", btn);
    if (label) label.textContent = collapsed ? "展开" : "折叠";
    hideTip();
    if (!silent) savePrefs();
  }

  function setWidth(width, silent) {
    const w = [860, 1000, 1400].includes(Number(width)) ? Number(width) : 1000;
    prefs.width = w;
    app.dataset.width = String(w);
    app.style.width = w + "px";
    const maxBtn = $('[data-caption="max"]');
    if (maxBtn) {
      const isWide = w === 1400;
      maxBtn.setAttribute("aria-label", isWide ? "还原" : "最大化");
      maxBtn.dataset.tip = isWide ? "还原" : "最大化";
      maxBtn.innerHTML = `<span class="icon" aria-hidden="true">${isWide ? "&#xE923;" : "&#xE922;"}</span>`;
    }
    $$("#demoWidth [data-width]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === w));
    });
    fitWindow();
    if (!silent) savePrefs();
  }

  function fitWindow() {
    if (nativeMode) {
      app.style.zoom = "";
      app.dataset.scale = "1";
      return;
    }
    const logical = prefs.width || 1000;
    const gutter = window.innerWidth > 1032 ? 48 : 16;
    const scale = window.innerWidth >= logical ? 1 : Math.max(0.4, (window.innerWidth - gutter) / logical);
    app.style.zoom = scale < 0.999 ? String(scale) : "";
    app.dataset.scale = String(scale);
  }

  function uiScale() {
    const rect = app.getBoundingClientRect();
    return rect.width > 0 ? rect.width / (prefs.width || 1000) : 1;
  }

  /* ----------------------------- pages ----------------------------- */
  const PAGE_NAMES = { connect: "连接", servers: "服务器", settings: "设置", logs: "日志" };

  function setPage(name, opts) {
    const options = opts || {};
    if (!PAGE_NAMES[name]) return;
    if (settings.simpleMode !== false && name === "settings") return;
    prefs.page = name;
    $$(".page").forEach((page) => page.classList.toggle("is-active", page.dataset.page === name));
    $$(".nav__item").forEach((btn) => {
      if (btn.dataset.page === name) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    const search = $("#titleSearch");
    search.hidden = name !== "servers";
    app.dataset.page = name;
    hideFlyouts();
    hideTip();
    if (name === "servers") renderServers();
    if (name === "logs") {
      if (logFollow) requestAnimationFrame(scrollLogToBottom);
      updateLogSub();
    }
    if (options.focus !== false) {
      const target = name === "connect" ? $("#connectStatus") : $(`#${name === "servers" ? "servers" : name === "settings" ? "settings" : "logs"}Title`);
      if (target) requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
    savePrefs();
  }

  function applySimpleMode() {
    const simple = settings.simpleMode !== false;
    const settingsNav = $('.nav__item[data-page="settings"]');
    if (settingsNav) settingsNav.hidden = simple;
    const label = $("#modeToggleLabel");
    if (label) label.textContent = simple ? "高级" : "简洁模式";
    const button = $("#modeToggleBtn");
    if (button) {
      const tip = simple ? "显示设置与高级功能" : "切换到简洁模式";
      button.dataset.tip = tip;
      button.setAttribute("aria-label", tip);
    }
    if (simple && app.dataset.page === "settings") setPage("connect", { focus: false });
  }

  /* ---------------------------- identity --------------------------- */
  function renderIdentity() {
    const server = currentServer();
    const profileBtn = $("#profileBtn");
    const emptyView = servers.length === 0 || currentState === "no-config";
    profileBtn.disabled = servers.length === 0 || currentState === "no-config";
    if (server && !emptyView) {
      if (nativeMode) {
        if (protocolProfileId !== server.id) {
          protocolProfileId = server.id;
          protocolDirty = false;
        }
        if (!protocolDirty) {
          const saved = server.overrides || {};
          protocol.transport = saved.transport || (server.proto || "UDP").toUpperCase();
          protocol.port = saved.port || server.port || 1194;
          protocol.cipher = saved.cipher || server.cipher || "自动协商";
          protocol.tls = saved.tls || server.tls || "自动";
          protocol.compress = saved.compress || server.compress || "关闭";
          protocolDirty = Object.keys(saved).length > 0;
        }
      }
      $("#profileName").textContent = server.name;
      $("#profileFlag").innerHTML = flag(server.flag);
      profileBtn.dataset.tip = `${server.name} · ${server.country}`;
      $("#connectServer").innerHTML = `${flag(server.flag)}<b>${esc(server.name)}</b><span class="dot-sep">·</span><span class="country">${esc(server.country)}</span>`;
    } else {
      $("#profileName").textContent = "未选择配置";
      $("#profileFlag").innerHTML = "";
      profileBtn.dataset.tip = "未选择配置";
      $("#connectServer").textContent = "未选择服务器";
    }
    const modeEl = $("#connectMode");
    if (modeEl) {
      if (!server || emptyView || !nativeMode) {
        modeEl.textContent = "";
        modeEl.className = "connect__mode";
      } else {
        const profileUdp53 = isUdp53Profile(server);
        const isUdp53 = isUdp53Mode(server);
        modeEl.textContent = settings.forceUdp53
          ? (profileUdp53 ? "UDP 53 · 绕过模式" : "强制 UDP 53")
          : (profileUdp53 ? "UDP 53 · 绕过模式" : `${String(server.proto || "UDP").toUpperCase()} ${server.port || 1194} · 普通模式`);
        modeEl.className = `connect__mode${isUdp53 ? " is-udp53" : ""}`;
      }
    }
    updateProto();
    if (currentState !== "no-config") renderDetail();
  }

  function setSelectValue(select, value) {
    if (!select) return;
    const text = String(value == null ? "" : value);
    const found = Array.from(select.options).some((option) => option.value === text);
    if (!found && text) {
      const option = document.createElement("option");
      option.value = text;
      option.textContent = text;
      select.appendChild(option);
    }
    select.value = text;
    if (!select.value && select.options.length) select.selectedIndex = 0;
  }

  function updateProto() {
    $("#badgeText").textContent = "连接详情";
    $("#protoSeg").querySelectorAll("[data-proto]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.proto === protocol.transport));
    });
    const port = $("#portInput");
    if (document.activeElement !== port) port.value = String(protocol.port);
    setSelectValue($("#cipherSelect"), protocol.cipher);
    setSelectValue($("#tlsSelect"), protocol.tls);
    setSelectValue($("#compressSelect"), protocol.compress);

    if (nativeMode) {
      const card = $("#protoSeg").closest(".card");
      if (card && !card.querySelector(".native-edit-config")) {
        const row = document.createElement("div");
        row.className = "row native-edit-config";
        row.innerHTML = `
          <div class="row__main">
            <div class="row__label">配置文件</div>
            <div class="row__desc">这里的修改会写入运行副本，下次连接生效；原 .ovpn 不变</div>
          </div>
          <button class="btn btn--quiet btn--sm" id="editConfigBtn">打开 .ovpn</button>`;
        card.appendChild(row);
        row.querySelector("#editConfigBtn").addEventListener("click", () => {
          if (activeId) native.openConfig(activeId);
        });
      }
    }
  }

  function isUdp53Profile(server) {
    return !!server && String(server.proto || "").toUpperCase() === "UDP" && Number(server.port) === 53;
  }

  function isUdp53Mode(server) {
    return settings.forceUdp53 || isUdp53Profile(server);
  }

  function effectiveProtocol() {
    return settings.forceUdp53
      ? Object.assign({}, protocol, { transport: "UDP", port: 53 })
      : protocol;
  }

  function noteProtocolChanged() {
    if (currentState === "connected") {
      showToast("参数已保存", "协议改动将在下次连接时生效。", "info");
    }
  }

  function currentProtocolOverrides() {
    if (!protocolDirty) return null;
    const server = currentServer();
    if (!server) return null;
    const overrides = {};
    if (protocol.transport && protocol.transport !== (server.proto || "UDP").toUpperCase()) {
      overrides.transport = protocol.transport;
    }
    if (Number(protocol.port) !== Number(server.port || 1194)) {
      overrides.port = Number(protocol.port);
    }
    if (protocol.cipher !== (server.cipher || "自动协商")) {
      overrides.cipher = protocol.cipher;
    }
    if (protocol.tls !== (server.tls || "自动")) {
      overrides.tls = protocol.tls;
    }
    if (protocol.compress !== (server.compress || "关闭")) {
      overrides.compress = protocol.compress;
    }
    // An empty object is intentional when the user reverted edits: it clears
    // formerly saved per-profile overrides instead of re-applying them.
    return protocolDirty ? overrides : null;
  }

  /* ------------------------- connection UI ------------------------- */
  function renderDetail() {
    const el = $("#connectDetail");
    const server = currentServer();
    if (currentState === "no-config") {
      el.innerHTML = "";
      return;
    }
    if (nativeMode && ["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(currentState)) {
      el.textContent = nativeError || STATUS[currentState].label;
      return;
    }
    if (currentState === "connected") {
      el.innerHTML = nativeMode && nativeLocalIp
        ? `本机地址 <span class="mono">${esc(nativeLocalIp)}</span>`
        : "加密隧道已建立";
      return;
    }
    if (currentState === "connecting") {
      const proto = effectiveProtocol();
      el.innerHTML = `正在协商 TLS ${esc(proto.tls)}<span class="dot-sep">·</span>${esc(proto.transport)} ${esc(proto.port)}`;
      return;
    }
    if (currentState === "reconnecting") {
      if (nativeMode) {
        el.textContent = nativeError || "链路中断，OpenVPN 正在重连…";
        return;
      }
      el.innerHTML = `keepalive timeout<span class="dot-sep">·</span>第 2 次重试，<span class="mono">4</span> 秒后开始`;
      return;
    }
    if (currentState === "auth-failed") {
      el.innerHTML = `<span class="mono">AUTH_FAILED</span><span class="dot-sep">·</span>上次尝试 <span class="mono">${lastAttempt}</span>`;
      return;
    }
    if (currentState === "cert-expired") {
      el.innerHTML = `<span class="mono">certificate has expired</span><span class="dot-sep">·</span>2026-11-30 09:12 UTC`;
      return;
    }
    if (currentState === "needs-admin") {
      el.innerHTML = `<span class="mono">openvpnserv2</span><span class="dot-sep">·</span>服务未运行`;
      return;
    }
    if (currentState === "adapter-error") {
      el.innerHTML = `<span class="mono">TAP_NOT_FOUND</span><span class="dot-sep">·</span>Wintun 适配器缺失`;
      return;
    }
    if (currentState === "offline") {
      el.innerHTML = `没有活动的网络连接<span class="dot-sep">·</span>上次在线 <span class="mono">14:28:06</span>`;
      return;
    }
    el.innerHTML = "";
  }

  function nativeReason(state) {
    if (state === "auth-failed") return "服务器拒绝了用户名或密码。";
    if (state === "cert-expired") return "服务器证书校验失败或已经过期。";
    if (state === "needs-admin") return "OpenVPN 需要管理员权限才能创建虚拟网卡。";
    if (state === "adapter-error") return "系统没有可用的 TUN/TAP 适配器。";
    if (state === "offline") return "网络不可用，无法到达服务器。";
    return null;
  }

  function sessionStateLabel(key) {
    if (currentState !== "connected" || !sessionFlags) return "未连接";
    const applied = sessionFlags[key] === settings[key];
    if (settings[key]) return applied ? "当前会话已应用" : "当前会话未应用 · 下次连接生效";
    return sessionFlags[key] ? "当前会话已启用 · 下次连接生效" : "当前会话未启用";
  }

  function updateSessionFlagsUI() {
    $$("[data-session-state]").forEach((el) => {
      const key = el.dataset.sessionState;
      const label = sessionStateLabel(key);
      el.textContent = label;
      if (label === "当前会话已应用") el.className = "row__state is-applied";
      else if (label.includes("下次连接生效")) el.className = "row__state is-pending";
      else el.className = "row__state";
    });
  }

  function setKillSwitchAlert(message) {
    killSwitchAlert = String(message || "");
    const alert = $("#ksAlert");
    if (!alert) return;
    alert.hidden = !killSwitchAlert;
    if (killSwitchAlert) $("#ksAlertText").textContent = killSwitchAlert;
  }

  async function retryKillSwitchRestore() {
    if (!nativeMode || !native.restoreKillSwitch) return;
    showToast("正在恢复网络", "重新写入物理默认路由并核验结果。", "info");
    try {
      const result = await native.restoreKillSwitch();
      if (result && result.ok) {
        settings.killSwitch = false;
        syncSettings();
        savePrefs();
        setKillSwitchAlert("");
        addLog("INFO", "net", "Kill Switch restore verified");
        showToast("网络已恢复", "默认路由已重新写入并通过核验。", "success");
      } else {
        const message = (result && result.message) || "默认路由恢复失败，恢复记录已保留。";
        setKillSwitchAlert(message);
        addLog("ERROR", "net", message);
        showToast("恢复失败", message, "error");
      }
    } catch (err) {
      const message = String(err.message || err);
      setKillSwitchAlert(message);
      showToast("恢复失败", message, "error");
    }
  }

  function noticeMarkup(state) {
    if (state === "auth-failed") {
      return {
        title: "认证失败",
        icon: "E783",
        body: "服务器拒绝了用户名或密码（<code>AUTH_FAILED</code>）。密码可能已更改，或此账户在服务器端被禁用。",
        actions: [
          { label: "重新输入凭据", action: "creds", primary: true },
          { label: "切换服务器", action: "servers" },
        ],
      };
    }
    if (state === "cert-expired") {
      return {
        title: "服务器证书已过期",
        icon: "EB95",
        body: "证书已于 <b>2026-11-30 09:12 UTC</b> 到期（<code>certificate has expired</code>）。TLS 无法建立可信通道，继续连接也不会成功。",
        actions: [
          { label: "更新配置", action: "cert-update", primary: true },
          { label: "查看证书", action: "cert-view" },
        ],
      };
    }
    if (state === "needs-admin") {
      return {
        title: "OpenVPN 服务未运行",
        icon: "E7EF",
        body: "创建隧道依赖 OpenVPN 交互式服务（<code>openvpnserv2</code>），当前进程没有管理员权限启动它。",
        actions: [
          { label: "以管理员身份启动服务", action: "admin-fix", primary: true },
          { label: "查看服务状态", action: "service-status" },
        ],
      };
    }
    if (state === "adapter-error") {
      return {
        title: "适配器不可用",
        icon: "E90F",
        body: "系统里没有可用的 Wintun 适配器，TAP-Windows 也未安装（<code>TAP_NOT_FOUND</code>）。隧道无法创建。",
        actions: [
          { label: "修复适配器", action: "adapter-fix", primary: true },
          { label: "查看驱动详情", action: "driver-info" },
        ],
      };
    }
    if (state === "offline") {
      return {
        title: "网络不可用",
        icon: "E968",
        body: "Windows 报告没有活动的网络连接（NLA 探测失败）。先恢复 Wi-Fi 或有线网络，再重试。",
        actions: [
          { label: "重试", action: "net-retry", primary: true },
          { label: "打开网络设置", action: "net-settings" },
        ],
      };
    }
    return null;
  }

  function renderState() {
    const info = STATUS[currentState] || STATUS.disconnected;
    app.dataset.state = currentState;
    $("#connectStatus").textContent = info.label;
    $("#connectStatusIcon").innerHTML = `&#x${info.glyph};`;

    const canStop = currentState === "connected" || currentState === "reconnecting" || currentState === "connecting";
    const action = $("#connectActionBtn");
    action.classList.toggle("btn--primary", !canStop);
    action.classList.toggle("btn--secondary", canStop);
    action.classList.toggle("connect__action--stop", canStop);
    action.textContent =
      currentState === "connected" ? "断开连接" :
      currentState === "connecting" ? "取消连接" :
      currentState === "reconnecting" ? "断开连接" :
      currentState === "no-config" ? "导入配置" :
      ["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(currentState) ? "重试连接" :
      "连接";
    action.setAttribute("aria-label", action.textContent);
    $("#retryBtn").hidden = currentState !== "reconnecting";
    $("#connectMetrics").hidden = currentState !== "connected";
    updateSessionFlagsUI();

    const noConfig = currentState === "no-config" || servers.length === 0;
    $("#connectCluster").hidden = noConfig;
    $("#connectEmpty").hidden = !noConfig;
    $("#connectFooter").hidden = noConfig;

    const notice = $("#notice");
    const data = noticeMarkup(currentState);
    if (data) {
      let body = data.body;
      let actions = data.actions;
      if (nativeMode) {
        body = nativeReason(currentState) || body;
        if (currentState === "cert-expired") {
          actions = [
            { label: "打开配置文件", action: "native-open-config", primary: true },
            { label: "查看日志", action: "native-logs" },
          ];
        } else if (currentState === "needs-admin") {
          actions = [
            { label: "以管理员身份重启", action: "native-relaunch", primary: true },
            { label: "查看日志", action: "native-logs" },
          ];
        } else if (currentState === "adapter-error") {
          actions = [
            { label: "修复适配器", action: "native-repair", primary: true },
            { label: "查看日志", action: "native-logs" },
          ];
        } else if (currentState === "offline") {
          actions = [
            { label: "重试", action: "native-retry", primary: true },
            { label: "查看日志", action: "native-logs" },
          ];
        }
      }
      notice.hidden = false;
      notice.className = "notice";
      notice.setAttribute("role", "alert");
      notice.innerHTML = `
        <div class="notice__title"><span class="icon" aria-hidden="true">&#x${data.icon};</span>${data.title}</div>
        <div class="notice__body">${body}${nativeMode && nativeError ? `<div class="native-error">${esc(nativeError)}</div>` : ""}</div>
        <div class="notice__actions">
          ${actions.map((a) => `<button class="btn ${a.primary ? "btn--primary" : "btn--quiet"} btn--sm" data-action="${a.action}">${a.label}</button>`).join("")}
        </div>`;
    } else {
      notice.hidden = true;
      notice.innerHTML = "";
      notice.removeAttribute("role");
    }

    renderDetail();
    updateTraffic();
    updateTray();
    updateDemoState();
    updateLogSub();
    document.title = `Lumen · ${info.label}`;
    if (nativeMode) updateNativeTray();
  }

  function setState(next, opts) {
    const options = opts || {};
    if (!STATUS[next]) return;
    const prev = currentState;
    currentState = next;
    if (next !== "connecting") clearConnectHint();
    if (["auth-failed", "needs-admin", "adapter-error", "cert-expired"].includes(next)) {
      lastAttempt = shortTime();
    }
    if (next === "connected") {
      if (prev !== "connected") startSession();
    } else {
      stopTicker();
    }
    renderIdentity();
    renderState();
    if (currentState === "no-config") {
      $("#connectEmpty").hidden = false;
      $("#connectCluster").hidden = true;
    }
    if (currentState === "connected") {
      live.textContent = `已连接到 ${currentServer() ? currentServer().name : "服务器"}`;
    } else {
      live.textContent = STATUS[currentState].label;
    }
    if (!options.silent) hideFlyouts();
  }

  function startSession() {
    session = { startedAt: Date.now(), down: 0, up: 0, rx: nativeLastBytes.rx, tx: nativeLastBytes.tx, ticks: 0 };
    stopTicker();
    if (nativeMode) {
      sessionTimer = window.setInterval(() => {
        if (currentState !== "connected") {
          stopTicker();
          return;
        }
        renderDetail();
        updateTraffic();
      }, 1000);
      renderDetail();
      updateTraffic();
      return;
    }
    tickSession();
    sessionTimer = window.setInterval(tickSession, 1000);
  }

  function stopTicker() {
    if (sessionTimer) {
      window.clearInterval(sessionTimer);
      sessionTimer = null;
    }
  }

  function tickSession() {
    if (currentState !== "connected") {
      stopTicker();
      return;
    }
    const server = currentServer();
    const latency = server && server.latency ? server.latency : 90;
    const load = server && server.load != null ? server.load : 50;
    session.down = Math.max(2, (900 / Math.max(20, latency)) * (0.86 + Math.random() * 0.28) * (load > 75 ? 0.9 : 1));
    session.up = Math.max(0.4, session.down * (0.08 + Math.random() * 0.06));
    session.rx += (session.down * 1000000) / 8;
    session.tx += (session.up * 1000000) / 8;
    session.ticks += 1;
    renderDetail();
    updateTraffic();
    if (session.ticks % 12 === 0) {
      addLog("INFO", "stats", `Throughput ↓ ${session.down.toFixed(1)} Mbps · ↑ ${session.up.toFixed(1)} Mbps`);
    }
  }

  function updateTraffic() {
    const connected = currentState === "connected";
    const secs = connected && session.startedAt ? Math.floor((Date.now() - session.startedAt) / 1000) : 0;
    const duration = $("#metricDuration");
    const down = $("#metricDown");
    const up = $("#metricUp");
    if (duration) duration.textContent = connected ? fmtDuration(secs) : "—";
    if (down) down.textContent = connected ? `${session.down.toFixed(1)} Mbps` : "—";
    if (up) up.textContent = connected ? `${session.up.toFixed(1)} Mbps` : "—";
  }

  function fmtBytes(bytes) {
    if (!bytes || bytes < 1) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i += 1;
    }
    return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function fmtDuration(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }

  function resetSession() {
    stopTicker();
    session = { startedAt: 0, down: 0, up: 0, rx: 0, tx: 0, ticks: 0 };
    nativeLastBytes = { rx: 0, tx: 0, at: 0 };
    sessionFlags = null;
    updateTraffic();
  }

  function clearConnectTimers() {
    connectTimers.forEach((t) => window.clearTimeout(t));
    connectTimers = [];
  }

  function clearConnectHint() {
    if (connectHintTimer) window.clearTimeout(connectHintTimer);
    if (connectHintTimer2) window.clearTimeout(connectHintTimer2);
    connectHintTimer = null;
    connectHintTimer2 = null;
  }

  function startConnectHint() {
    clearConnectHint();
    connectSawTlsInitial = false;
    const udp53 = isUdp53Mode(currentServer());
    connectHintTimer = window.setTimeout(() => {
      if (currentState !== "connecting") return;
      const detail = $("#connectDetail");
      if (detail) {
        detail.textContent = connectSawTlsInitial
          ? "服务器已响应，仍在等待 TLS 握手完成…"
          : (udp53 ? "未收到服务器响应：UDP 53 可能被封锁，或服务未启动。" : "未收到服务器响应：请检查服务器、端口和网络。");
      }
      addLog("WARN", "engine", connectSawTlsInitial
        ? "TLS handshake still pending after 12s"
        : (udp53 ? "No server response after 12s (UDP 53 may be blocked)" : "No server response after 12s"));
    }, 12000);
    connectHintTimer2 = window.setTimeout(() => {
      if (currentState !== "connecting") return;
      const detail = $("#connectDetail");
      if (detail) detail.textContent = "连接超时：请取消后等待 10–20 秒再重试，或查看日志。";
      addLog("ERROR", "engine", connectSawTlsInitial
        ? "Connection timeout: TLS handshake not completed after 30s"
        : (udp53 ? "Connection timeout: no response from UDP 53 server after 30s" : "Connection timeout: no server response after 30s"));
    }, 30000);
  }

  function beginConnect() {
    if (lastConnectCancelAt && Date.now() - lastConnectCancelAt < 10000) {
      const wait = Math.max(1, Math.ceil((10000 - (Date.now() - lastConnectCancelAt)) / 1000));
      showToast("请稍等", `刚断开连接，请再等 ${wait} 秒，避免服务端限流。`, "warning");
      return;
    }
    if (!servers.length) {
      setState("no-config");
      setPage("connect");
      return;
    }
    const server = currentServer();
    if (!server) return;
    if (nativeMode) {
      nativeError = "";
      nativeAuthPending = false;
      nativeProfileId = server.id;
      clearConnectTimers();
      resetSession();
      sessionFlags = { dnsLeak: settings.dnsLeak, ipv4Only: settings.ipv4Only, splitTunnel: settings.splitTunnel };
      setState("connecting");
      startConnectHint();
      addLog("INFO", "engine", `Starting OpenVPN for ${server.name}`);
      const sentOverrides = currentProtocolOverrides();
      native.connect(server.id, null, sentOverrides).then(async (result) => {
        if (result && result.ok) {
          server.overrides = sentOverrides && Object.keys(sentOverrides).length ? sentOverrides : null;
        }
        if (result && result.requiresConfirmation) {
          const confirmed = await confirmProfileSecurity(result);
          if (confirmed) beginConnect();
          else setState("disconnected");
        } else if (result && result.ok === false) {
          nativeError = result.message || "连接请求失败。";
          setState(result.state && STATUS[result.state] ? result.state : "disconnected");
        }
      }).catch((err) => {
        nativeError = (err && err.message) || String(err);
        setState("needs-admin");
      });
      return;
    }
    clearConnectTimers();
    resetSession();
    sessionFlags = { dnsLeak: settings.dnsLeak, ipv4Only: settings.ipv4Only, splitTunnel: settings.splitTunnel };
    setState("connecting");
    startConnectHint();
    addLog("INFO", "ui", `Connecting to ${server.name} (${protocol.transport} ${protocol.port})`);
    addLog("INFO", "config", `Configuration loaded: ${server.name}.ovpn`);
    connectTimers.push(window.setTimeout(() => {
      if (currentState !== "connecting") return;
      $("#connectDetail").innerHTML = `正在验证证书链<span class="dot-sep">·</span>${server.country}`;
      addLog("INFO", "tls", `TLS ${protocol.tls} handshake · ${protocol.cipher}`);
    }, 520));
    connectTimers.push(window.setTimeout(() => {
      if (currentState !== "connecting") return;
      $("#connectDetail").innerHTML = `正在创建 Wintun 适配器<span class="dot-sep">·</span>${protocol.transport} ${protocol.port}`;
      addLog("INFO", "tun", 'Wintun adapter "Lumen" opened');
    }, 1120));
    connectTimers.push(window.setTimeout(() => {
      if (currentState !== "connecting") return;
      setState("connected");
      addLog("INFO", "state", `CONNECTED · ${server.latency ? server.latency + " ms" : "latency pending"}`);
      if (settings.notifications) {
        showToast("已连接", `${server.name} · ${server.country}${server.latency ? " · " + server.latency + " ms" : ""}`, "success");
      }
    }, 1880));
  }

  function disconnect(opts) {
    const options = opts || {};
    const was = currentState;
    if (["connecting", "reconnecting", "connected"].includes(was)) lastConnectCancelAt = Date.now();
    if (nativeMode) {
      clearConnectTimers();
      resetSession();
      setState("disconnected");
      addLog("INFO", "engine", "DISCONNECT · user request");
      native.disconnect();
      if (settings.killSwitch) {
        showToast("Kill Switch 仍在阻断", "未加密流量仍被路由锁定。关闭 Kill Switch 或退出 Lumen 可恢复网络。", "warning");
      }
      return;
    }
    clearConnectTimers();
    resetSession();
    setState("disconnected");
    if (was !== "disconnected" && was !== "no-config") {
      const cancelled = was === "connecting";
      addLog("INFO", "state", cancelled ? "CANCELLED · user request" : "DISCONNECTED · user request");
      if (settings.notifications && options.silent !== true) {
        showToast(
          cancelled ? "已取消连接" : "已断开连接",
          cancelled ? "尚未建立隧道。" : "隧道已关闭，流量不再经过 Lumen。",
          "info"
        );
      }
      if (options.silent !== true) live.textContent = cancelled ? "已取消连接" : "已断开连接";
    }
  }

  function powerAction() {
    if (currentState === "connecting" || currentState === "connected" || currentState === "reconnecting") {
      disconnect();
      return;
    }
    if (currentState === "auth-failed") {
      openCredentials(true);
      return;
    }
    if (currentState === "cert-expired") {
      if (nativeMode) {
        if (activeId) native.openConfig(activeId);
      } else {
        triggerImport("cert");
      }
      return;
    }
    if (currentState === "needs-admin") {
      if (nativeMode) native.relaunchElevated();
      else openAdminDialog();
      return;
    }
    if (currentState === "adapter-error") {
      if (nativeMode) beginConnect();
      else openAdapterDialog();
      return;
    }
    if (currentState === "no-config") {
      triggerImport();
      return;
    }
    beginConnect();
  }

  /* --------------------------- server list ------------------------- */
  let latencyTimer = null;
  function measureNativeLatency() {
    if (!nativeMode) return;
    if (latencyTimer) clearTimeout(latencyTimer);
    latencyTimer = setTimeout(() => {
      const items = servers.filter((s) => s.host && s.host !== "—").map((s) => ({ id: s.id }));
      if (!items.length || !native.measureLatency) return;
      native.measureLatency(items).then((map) => {
        if (!map) return;
        servers.forEach((s) => {
          if (Object.prototype.hasOwnProperty.call(map, s.id)) s.latency = map[s.id];
        });
        renderServers();
      }).catch(() => {});
    }, 450);
  }

  function syncNativeProfiles(list) {
    if (!nativeMode || !Array.isArray(list)) return;
    servers = list.map(normalizeProfile);
    applySavedProfileMeta();
    if (!servers.some((s) => s.id === activeId)) activeId = servers[0] ? servers[0].id : null;
    if (!servers.some((s) => s.id === defaultId)) defaultId = servers[0] ? servers[0].id : null;
    renderIdentity();
    renderServers();
    savePrefs();
    measureNativeLatency();
    if (!servers.length) {
      setState("no-config");
      setPage("connect", { focus: false });
    } else if (currentState === "no-config") {
      setState("disconnected");
    }
  }

  function visibleServers() {
    let list = servers.slice();
    if (filter === "fav") list = list.filter((s) => s.fav);
    if (filter === "recent") list = list.filter((s) => s.recent != null);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((s) => `${s.name} ${s.country} ${s.cc}`.toLowerCase().includes(q));
    }
    if (filter === "recent") {
      if (nativeMode) list.sort((a, b) => (Number(b.recentAt) || 0) - (Number(a.recentAt) || 0));
      else list.sort((a, b) => (a.recent == null ? 999 : a.recent) - (b.recent == null ? 999 : b.recent));
    } else {
      list.sort((a, b) => (a.latency == null ? 9999 : a.latency) - (b.latency == null ? 9999 : b.latency));
    }
    return list;
  }

  function latencyClass(latency) {
    if (latency == null) return "unknown";
    if (latency < 60) return "good";
    if (latency <= 150) return "mid";
    return "bad";
  }

  function latencyGlyph(latency) {
    if (latency == null) return "E871";
    if (latency < 60) return "E86F";
    if (latency <= 150) return "E86E";
    return "E86C";
  }

  function renderServers() {
    const list = visibleServers();
    const container = $("#srvList");
    const favCount = servers.filter((s) => s.fav).length;
    $("#serversSub").textContent = query.trim()
      ? `${list.length} 个匹配 · ${servers.length} 个配置`
      : `${servers.length} 个配置 · ${favCount} 个收藏`;
    $("#resultCount").textContent = query.trim() ? `${list.length} 个匹配` : filter === "recent" ? "最近连接" : filter === "fav" ? `${list.length} 个收藏` : "按延迟排序";

    if (!list.length) {
      container.innerHTML = "";
      const empty = $("#srvEmpty");
      empty.hidden = false;
      if (!servers.length) {
        $("#srvEmptyIcon").innerHTML = "&#xE7C3;";
        $("#srvEmptyTitle").textContent = "还没有配置";
        $("#srvEmptyDesc").textContent = "导入一个 .ovpn 文件，或从现有的 OpenVPN 安装中迁移。";
        $("#srvEmptyBtn").textContent = "导入 .ovpn";
        $("#srvEmptyBtn").dataset.emptyAction = "import";
      } else if (query.trim()) {
        $("#srvEmptyIcon").innerHTML = "&#xE721;";
        $("#srvEmptyTitle").textContent = "没有匹配的服务器";
        $("#srvEmptyDesc").textContent = "试试城市名、国家或两位国家代码。";
        $("#srvEmptyBtn").textContent = "清除搜索";
        $("#srvEmptyBtn").dataset.emptyAction = "clear-search";
      } else {
        $("#srvEmptyIcon").innerHTML = "&#xE734;";
        $("#srvEmptyTitle").textContent = "这个列表还是空的";
        $("#srvEmptyDesc").textContent = filter === "fav" ? "在服务器行右侧点星标，收藏会出现在这里。" : "连接过的节点会出现在这里。";
        $("#srvEmptyBtn").textContent = "查看全部";
        $("#srvEmptyBtn").dataset.emptyAction = "show-all";
      }
      updateSelbar();
      return;
    }

    $("#srvEmpty").hidden = true;
    container.innerHTML = list.map((s, index) => {
      const lat = s.latency;
      const load = s.load;
      const isSel = selected.has(s.id);
      return `
        <div class="srv${isSel ? " is-selected" : ""}" role="option" aria-selected="${isSel}" tabindex="${index === 0 ? "0" : "-1"}" data-id="${esc(s.id)}"
             aria-label="${esc(s.name)}，${esc(s.country)}，${lat == null ? "延迟未知" : "延迟 " + lat + " 毫秒"}${load == null ? "" : "，负载 " + load + "%"}${s.fav ? "，已收藏" : ""}">
          ${flag(s.flag)}
          <span class="srv__name">
            <b>${esc(s.name)}</b>
            <span class="srv__country">${esc(s.country)}</span>
            ${s.id === defaultId ? '<span class="srv__default">默认</span>' : ""}
          </span>
          <span class="srv__lat" data-lat="${latencyClass(lat)}" data-tip="${lat == null ? "延迟未知" : "延迟 " + lat + " ms"}">
            <span class="icon" aria-hidden="true">&#x${latencyGlyph(lat)};</span>
            <span class="mono">${lat == null ? "—" : lat}</span>${lat == null ? "" : '<span class="unit">ms</span>'}
          </span>
          <span class="srv__load col-load">
            ${load == null ? '<span class="mono">—</span>' : `<span class="loadbar"><i style="width:${Math.max(2, Math.min(100, load))}%"></i></span><span class="mono">${load}%</span>`}
          </span>
          <button class="star" data-star="${esc(s.id)}" aria-label="${s.fav ? "取消收藏" : "收藏"} ${esc(s.name)}" aria-pressed="${s.fav}" data-tip="${s.fav ? "取消收藏" : "收藏"}">
            <span class="icon" aria-hidden="true">&#x${s.fav ? "E735" : "E734"};</span>
          </button>
        </div>`;
    }).join("");
    updateSelbar();
    if (nativeMode) updateNativeTray();
  }

  function updateSelbar() {
    const bar = $("#selbar");
    bar.hidden = selected.size === 0;
    $("#selCount").textContent = `已选 ${selected.size} 项`;
  }

  function paintSelection() {
    $$("#srvList .srv[data-id]").forEach((row) => {
      const on = selected.has(row.dataset.id);
      row.classList.toggle("is-selected", on);
      row.setAttribute("aria-selected", String(on));
    });
    updateSelbar();
  }

  function selectOnly(id) {
    selected = new Set([id]);
    paintSelection();
  }

  function toggleSelected(id) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    paintSelection();
  }

  function selectRange(index) {
    const list = visibleServers();
    if (lastSelectedIndex < 0) lastSelectedIndex = index;
    const start = Math.min(lastSelectedIndex, index);
    const end = Math.max(lastSelectedIndex, index);
    selected = new Set(list.slice(start, end + 1).map((s) => s.id));
    paintSelection();
  }

  function focusRow(index) {
    const rows = $$("#srvList .srv[data-id]");
    if (!rows.length) return;
    const i = Math.max(0, Math.min(rows.length - 1, index));
    rows.forEach((row, idx) => row.tabIndex = idx === i ? 0 : -1);
    rows[i].focus();
  }

  function toggleFav(id) {
    const server = serverById(id);
    if (!server) return;
    server.fav = !server.fav;
    if (!server.fav) selected.delete(id);
    addLog("INFO", "ui", `${server.fav ? "Favorited" : "Unfavorited"} ${server.name}`);
    renderServers();
    renderProfileMenu();
    savePrefs();
    if (nativeMode && native.updateProfileMeta) native.updateProfileMeta({ id, favorite: server.fav });
  }

  function setDefault(id) {
    const server = serverById(id);
    if (!server) return;
    defaultId = id;
    renderServers();
    savePrefs();
    if (nativeMode) native.setDefault(id);
    showToast("默认节点已更新", `${server.name} 将在启动时使用。`, "success");
  }

  function copyAddress(id) {
    const server = serverById(id);
    if (!server) return;
    const address = `${server.host}:${server.port || protocol.port}`;
    copyText(address, "地址已复制", address);
  }

  function connectTo(id) {
    const server = serverById(id);
    if (!server) return;
    activeId = id;
    server.recent = 0;
    server.recentAt = Date.now();
    currentServer().recent = 0;
    servers.forEach((s) => {
      if (s.id !== id && s.recent != null) s.recent += 1;
    });
    renderIdentity();
    savePrefs();
    setPage("connect", { focus: false });
    beginConnect();
  }

  function openChallengeDialog(data) {
    const challenge = data || {};
    const required = challenge.responseRequired !== false;
    openDialog({
      title: "二次验证",
      body: `
        <p>服务器要求额外验证。${challenge.challenge ? "" : "请输入动态验证码。"}</p>
        ${challenge.challenge ? `<p><b>${esc(challenge.challenge)}</b></p>` : ""}
        <label class="dialog__field"><span>验证码${required ? "" : "（可选）"}</span>
          <input class="input mono" id="challengeCode" type="${challenge.echo ? "text" : "password"}"
                 inputmode="numeric" autocomplete="one-time-code" placeholder="输入验证码" spellcheck="false">
        </label>
        <p class="dialog__note">验证码只提交给当前服务器，不会写入日志。</p>`,
      actions: [
        { label: "取消连接", kind: "secondary", action: () => { disconnect({ silent: true }); return true; } },
        {
          label: "继续",
          kind: "primary",
          action: (root) => {
            const code = $("#challengeCode", root).value.trim();
            if (required && !code) {
              dialogError(root, "请输入验证码。");
              return false;
            }
            if (native) native.provideChallenge(code);
            addLog("INFO", "auth", "Dynamic challenge response submitted");
            showToast("验证码已提交", "正在继续建立连接。", "success");
            return true;
          },
        },
      ],
      onDismiss: () => {
        if (["connecting", "reconnecting"].includes(currentState)) disconnect({ silent: true });
      },
    });
    window.setTimeout(() => {
      const input = $("#challengeCode");
      if (input) input.focus();
    }, 0);
  }

  /* --------------------------- credentials ------------------------ */
  function openCredentials(forConnect) {
    const server = currentServer();
    if (!server) {
      triggerImport();
      return;
    }
    const tfa = settings.twoFactor;
    openDialog({
      title: forConnect ? "重新输入凭据" : "账户与凭据",
      body: `
        <p>连接到 <b>${esc(server.name)}</b>。凭据使用 Windows DPAPI 加密保存在本机，不会写进日志。</p>
        <label class="dialog__field"><span>用户名</span><input class="input" id="credUser" type="text" value="${esc((nativeMode && nativeInit.user) || "alex@corp")}" autocomplete="username" spellcheck="false"></label>
        <label class="dialog__field"><span>密码</span><input class="input" id="credPass" type="password" placeholder="输入密码" autocomplete="current-password"></label>
        ${tfa ? '<label class="dialog__field"><span>二次验证码</span><input class="input mono" id="credCode" type="text" inputmode="numeric" maxlength="6" placeholder="6 位数字"></label>' : ""}
        <label class="dialog__check"><input type="checkbox" id="credRemember" checked><span>记住凭据（本机加密保存）</span></label>
        <div class="dialog__error" id="credError" hidden></div>`,
      actions: [
        { label: "取消", kind: "secondary" },
        {
          label: forConnect ? "连接" : "保存",
          kind: "primary",
          action: (root) => {
            const pass = $("#credPass", root).value;
            const code = tfa ? $("#credCode", root).value.trim() : "123456";
            const error = $("#credError", root);
            if (!pass) {
              error.hidden = false;
              error.textContent = "密码不能为空。";
              $("#credPass", root).focus();
              return false;
            }
            if (tfa && !/^\d{6}$/.test(code)) {
              error.hidden = false;
              error.textContent = "验证码应为 6 位数字。";
              $("#credCode", root).focus();
              return false;
            }
            error.hidden = true;
            addLog("INFO", "auth", "AUTH_SUBMITTED · waiting for server");
            const username = $("#credUser", root).value.trim() || "user";
            const remember = $("#credRemember", root).checked;
            if (nativeMode && remember) {
              native.saveCredentials({ id: server.id, username, password: pass });
            }
            if (nativeMode && forConnect) {
              const credentials = { username, password: pass };
              if (nativeAuthPending) {
                nativeAuthPending = false;
                native.provideCredentials(credentials);
              } else {
                nativeError = "";
                clearConnectTimers();
                resetSession();
                setState("connecting");
                startConnectHint();
                const sentOverrides = currentProtocolOverrides();
                native.connect(server.id, credentials, sentOverrides).then(async (result) => {
                  if (result && result.ok) {
                    server.overrides = sentOverrides && Object.keys(sentOverrides).length ? sentOverrides : null;
                  }
                  if (result && result.requiresConfirmation) {
                    if (await confirmProfileSecurity(result)) beginConnect();
                    else setState("disconnected");
                  } else if (result && result.ok === false) {
                    nativeError = result.message || "连接请求失败。";
                    setState(result.state && STATUS[result.state] ? result.state : "disconnected");
                  }
                }).catch((err) => {
                  nativeError = (err && err.message) || String(err);
                  setState("needs-admin");
                });
              }
            } else if (forConnect) {
              beginConnect();
            } else {
              showToast("凭据已保存", nativeMode ? "已使用 Windows DPAPI 加密保存在本机。" : "已写入 Windows 凭据管理器。", "success");
            }
            return true;
          },
        },
      ],
      onDismiss: forConnect
        ? () => { if (["connecting", "reconnecting"].includes(currentState)) disconnect({ silent: true }); }
        : null,
    });
  }

  /* ----------------------------- dialogs --------------------------- */
  function openDialog(options) {
    const actions = options.actions || [];
    dialogs.prevFocus = document.activeElement;
    dialog.classList.toggle("dialog--wide", !!options.wide);
    dialog.innerHTML = `
      <div class="dialog__head">
        <h2 class="dialog__title" id="dialogTitle">${esc(options.title || "")}</h2>
        <button class="dialog__close" type="button" aria-label="关闭"><span class="icon" aria-hidden="true">&#xE8BB;</span></button>
      </div>
      <div class="dialog__body">${options.body || ""}</div>
      <div class="dialog__actions">
        ${actions.map((a, i) => `<button class="btn ${a.kind === "primary" ? "btn--primary" : a.kind === "danger" ? "btn--danger" : a.kind === "quiet" ? "btn--quiet" : "btn--secondary"}" data-dialog-action="${i}" ${a.disabled ? "disabled" : ""}>${esc(a.label)}</button>`).join("")}
      </div>`;
    overlay.hidden = false;
    dialogs.onDismiss = options.onDismiss || null;
    $(".dialog__close", dialog).addEventListener("click", dismissDialog);
    $$("[data-dialog-action]", dialog).forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = actions[Number(btn.dataset.dialogAction)];
        if (!action) return;
        let shouldClose = true;
        if (action.action) {
          const result = action.action(dialog);
          if (result === false) shouldClose = false;
        }
        if (shouldClose) closeDialog();
      });
    });
    if (options.onMount) options.onMount(dialog);
    const input = dialog.querySelector("input:not([type=checkbox]), textarea, select");
    if (input) {
      window.setTimeout(() => input.focus(), 0);
    } else {
      const firstAction = dialog.querySelector('[data-dialog-action="0"]');
      window.setTimeout(() => (firstAction || $(".dialog__close", dialog)).focus(), 0);
    }
  }

  function dismissDialog() {
    const cb = dialogs.onDismiss;
    dialogs.onDismiss = null;
    closeDialog();
    if (cb) {
      try { cb(); } catch (err) {}
    }
  }

  function closeDialog() {
    overlay.hidden = true;
    dialog.innerHTML = "";
    dialogs.onDismiss = null;
    if (dialogs.prevFocus && document.contains(dialogs.prevFocus)) {
      dialogs.prevFocus.focus({ preventScroll: true });
    }
    dialogs.prevFocus = null;
  }

  function dialogError(root, text) {
    const box = $(".dialog__error", root);
    if (box) {
      box.hidden = false;
      box.textContent = text;
    }
  }

  function openCertDialog() {
    openDialog({
      title: "服务器证书已过期",
      wide: true,
      body: `
        <p>这是一张服务器证书，不是本机配置。过期后无法再通过 TLS 校验。</p>
        <dl class="dialog__meta">
          <div><dt>Subject</dt><dd>CN=jp-tok-01.lumen.net</dd></div>
          <div><dt>Issuer</dt><dd>CN=Lumen Edge CA R3</dd></div>
          <div><dt>Not before</dt><dd>2025-11-30 09:12 UTC</dd></div>
          <div><dt>Not after</dt><dd>2026-11-30 09:12 UTC</dd></div>
          <div><dt>SHA-256</dt><dd>7C:2A:19:84:5F:0D:9E:31:6B:AA:42:10:CD:73:58:E1</dd></div>
        </dl>
        <p class="dialog__note">更新 .ovpn 里的证书或联系服务器管理员。Lumen 无法绕过证书校验。</p>`,
      actions: [
        { label: "关闭", kind: "secondary" },
        {
          label: "更新配置",
          kind: "primary",
          action: () => {
            triggerImport("cert");
            return true;
          },
        },
      ],
    });
  }

  function openAdminDialog() {
    openDialog({
      title: "需要管理员权限",
      wide: true,
      body: `
        <p>OpenVPN 交互式服务（<code>openvpnserv2</code>）当前没有运行。启动服务需要提升权限，普通权限下无法创建隧道。</p>
        <dl class="dialog__meta">
          <div><dt>服务名</dt><dd>openvpnserv2</dd></div>
          <div><dt>状态</dt><dd>Stopped</dd></div>
          <div><dt>启动类型</dt><dd>Automatic</dd></div>
          <div><dt>可执行文件</dt><dd>C:\\Program Files\\OpenVPN\\bin\\openvpnserv2.exe</dd></div>
        </dl>
        <p class="dialog__note">确认后会显示 Windows UAC 提示。原型不会真的提升权限。</p>`,
      actions: [
        { label: "取消", kind: "secondary" },
        {
          label: "以管理员身份重试",
          kind: "primary",
          action: () => {
            showToast("正在请求管理员权限", "UAC 确认后启动 openvpnserv2。", "info");
            window.setTimeout(beginConnect, 700);
            return true;
          },
        },
      ],
    });
  }

  function openAdapterDialog() {
    openDialog({
      title: "修复网络适配器",
      wide: true,
      body: `
        <p>将重新安装 <b>Wintun 0.14.1</b> 适配器，并让它重新绑定到 Lumen 服务。安装期间网络会短暂中断。</p>
        <dl class="dialog__meta">
          <div><dt>当前适配器</dt><dd>未找到</dd></div>
          <div><dt>安装包</dt><dd>wintun-0.14.1.dll</dd></div>
          <div><dt>备选</dt><dd>TAP-Windows 9.24.7</dd></div>
        </dl>
        <p class="dialog__note">如果修复失败，请先卸载旧版 TAP 驱动再重试。</p>`,
      actions: [
        { label: "取消", kind: "secondary" },
        {
          label: "修复并重试",
          kind: "primary",
          action: () => {
            showToast("正在重新安装 Wintun", "这通常需要 10–20 秒。", "info");
            addLog("INFO", "tun", 'Reinstalling Wintun adapter "Lumen"');
            window.setTimeout(beginConnect, 1400);
            return true;
          },
        },
      ],
    });
  }

  function openServiceDialog() {
    openDialog({
      title: "OpenVPN 服务",
      wide: true,
      body: `
        <dl class="dialog__meta">
          <div><dt>服务名</dt><dd>openvpnserv2</dd></div>
          <div><dt>状态</dt><dd>Running</dd></div>
          <div><dt>启动类型</dt><dd>Automatic</dd></div>
          <div><dt>引擎版本</dt><dd>${nativeMode && nativeInit.openvpnVersion ? nativeInit.openvpnVersion : "OpenVPN 2.6.12"}</dd></div>
          <div><dt>管道</dt><dd>Lumen.Engine</dd></div>
        </dl>
        <p class="dialog__note">重启服务会断开当前隧道，随后自动重连。</p>`,
      actions: [
        { label: "关闭", kind: "secondary" },
        {
          label: "重启服务",
          kind: "primary",
          action: () => {
            addLog("INFO", "svc", "Restarting openvpnserv2");
            showToast("正在重启服务", "openvpnserv2", "info");
            window.setTimeout(() => {
              addLog("INFO", "svc", "Service running · openvpnserv2");
              showToast("服务已重启", "openvpnserv2 正在运行。", "success");
            }, 1200);
            return true;
          },
        },
      ],
    });
  }

  function openNetworkDialog() {
    openDialog({
      title: "网络不可用",
      wide: true,
      body: `
        <p>Lumen 没有检测到活动的网络接口。请按顺序检查：</p>
        <ul style="margin:8px 0 0 18px;padding:0">
          <li>Wi-Fi 是否已连接，或网线是否插好；</li>
          <li>是否需要先打开浏览器完成门户认证；</li>
          <li>Windows 设置 → 网络和 Internet 中是否有活动的适配器。</li>
        </ul>
        <p class="dialog__note">恢复网络后回到这里点“重试”。</p>`,
      actions: [
        { label: "关闭", kind: "secondary" },
        { label: "重试", kind: "primary", action: () => { beginConnect(); return true; } },
      ],
    });
  }

  function openDriverDialog() {
    openDialog({
      title: "驱动详情",
      wide: true,
      body: `
        <dl class="dialog__meta">
          <div><dt>Wintun</dt><dd>0.14.1 (missing)</dd></div>
          <div><dt>TAP-Windows</dt><dd>not installed</dd></div>
          <div><dt>服务</dt><dd>openvpnserv2 · Running</dd></div>
          <div><dt>设备</dt><dd>ROOT\\NET\\0001</dd></div>
        </dl>
        <p class="dialog__note">适配器需要重新安装才能在系统里出现。</p>`,
      actions: [
        { label: "关闭", kind: "secondary" },
        { label: "修复适配器", kind: "primary", action: () => { openAdapterDialog(); return true; } },
      ],
    });
  }

  function openHelpDialog() {
    openDialog({
      title: "帮助与文档",
      wide: true,
      body: `
        <p>${nativeMode ? "Lumen 通过本机 OpenVPN 引擎连接；以下快捷键在桌面窗口中可用。" : "这是一个可交互的界面原型，所有网络状态都在本地模拟。"}</p>
        <dl class="dialog__meta">
          <div><dt>切换页面</dt><dd>Ctrl + 1…4</dd></div>
          <div><dt>折叠侧边栏</dt><dd>Ctrl + B</dd></div>
          <div><dt>搜索服务器</dt><dd>Ctrl + F</dd></div>
          <div><dt>关闭浮层</dt><dd>Esc</dd></div>
          <div><dt>多选服务器</dt><dd>Ctrl / Shift + 单击</dd></div>
        </dl>
        <p class="dialog__note">生产版会把这些快捷键映射到 WinUI 的 KeyboardAccelerator。</p>`,
      actions: [{ label: "关闭", kind: "primary" }],
    });
  }

  function openAboutDialog() {
    const server = currentServer();
    openDialog({
      title: "关于 Lumen",
      wide: true,
      body: `
        <p>Windows 桌面 OpenVPN 客户端。界面按 Fluent 控件习惯构建，信息层级借鉴 Apple HIG 的克制。</p>
        <dl class="dialog__meta">
          <div><dt>版本</dt><dd>${nativeMode && nativeInit.version ? nativeInit.version : "1.7.2"} (build 700)</dd></div>
          <div><dt>引擎</dt><dd>${nativeMode && nativeInit.openvpnVersion ? nativeInit.openvpnVersion : "OpenVPN 2.7.10"}</dd></div>
          <div><dt>适配器</dt><dd>OpenVPN DCO / Wintun</dd></div>
          <div><dt>当前配置</dt><dd>${server ? esc(server.name) : "none"}</dd></div>
          <div><dt>配置数量</dt><dd>${servers.length}</dd></div>
        </dl>
        <p class="dialog__note">${nativeMode ? "通过内置或本机 OpenVPN 引擎建立真实隧道；不收集遥测。" : "原型不会收集遥测，也不会建立真实隧道。"}</p>`,
      actions: [
        {
          label: "复制诊断信息",
          kind: "secondary",
          action: () => {
            const text = `Lumen ${nativeMode && nativeInit.version ? nativeInit.version : "1.7.2"}\n${nativeMode && nativeInit.openvpnVersion ? nativeInit.openvpnVersion : "OpenVPN 2.7.10"}\nOpenVPN DCO / Wintun\nconfigs=${servers.length}\nstate=${currentState}\nserver=${server ? server.name : "none"}`;
            copyText(text, "诊断信息已复制", "已复制到剪贴板。");
            return true;
          },
        },
        { label: "关闭", kind: "primary" },
      ],
    });
  }

  function openClearConfigsDialog() {
    openDialog({
      title: "清除全部配置？",
      wide: true,
      body: `
        <p>将删除 <b>${servers.length} 个配置</b>、收藏和已保存凭据。此操作不可撤销。</p>
        <p class="dialog__note">不会影响服务器上的账户，也不会卸载 OpenVPN。</p>
        <label class="dialog__check"><input type="checkbox" id="dangerConfirm"><span>我了解这会删除本机配置和凭据</span></label>`,
      actions: [
        { label: "取消", kind: "secondary" },
        { label: "清除全部配置", kind: "danger", disabled: true, action: () => { clearAllConfigs(); return true; } },
      ],
      onMount: (root) => {
        const check = $("#dangerConfirm", root);
        const btn = $('[data-dialog-action="1"]', root);
        check.addEventListener("change", () => { btn.disabled = !check.checked; });
      },
    });
  }

  function clearAllConfigs() {
    if (nativeMode) {
      const removeAll = () => native.deleteAllProfiles().catch((err) => showToast("清除失败", String(err.message || err), "error"));
      native.disconnect().finally(removeAll);
    }
    servers = [];
    selected.clear();
    activeId = null;
    defaultId = null;
    clearConnectTimers();
    resetSession();
    renderIdentity();
    renderServers();
    setState("no-config");
    setPage("connect", { focus: false });
    addLog("WARN", "config", "All local profiles removed");
    showToast("配置已清除", "本机没有剩余的 .ovpn 配置。", "success");
  }

  function openResetStackDialog() {
    openDialog({
      title: "重置网络栈？",
      wide: true,
      body: `
        <p>将恢复 Lumen 修改过的 DNS 与路由表，并重置 Wintun 适配器。正在进行的连接会中断，网络会短暂不可用。</p>
        <p class="dialog__note">不会删除配置或凭据。</p>
        <label class="dialog__check"><input type="checkbox" id="dangerConfirm"><span>我知道网络会短暂中断</span></label>`,
      actions: [
        { label: "取消", kind: "secondary" },
        { label: "重置网络栈", kind: "danger", disabled: true, action: () => { resetNetworkStack(); return true; } },
      ],
      onMount: (root) => {
        const check = $("#dangerConfirm", root);
        const btn = $('[data-dialog-action="1"]', root);
        check.addEventListener("change", () => { btn.disabled = !check.checked; });
      },
    });
  }

  function resetNetworkStack() {
    if (nativeMode) {
      showToast("未执行网络栈重置", "此版本不会自动重置系统网络栈。断开连接时 OpenVPN 会恢复它添加的路由与 DNS。", "warning");
      return;
    }
    addLog("WARN", "net", "Resetting DNS and route table");
    showToast("网络栈已重置", "DNS 与路由表已恢复；适配器会在下次连接时重建。", "success");
  }

  function openDeleteDialog(ids) {
    const names = ids.map((id) => (serverById(id) ? serverById(id).name : id));
    openDialog({
      title: ids.length === 1 ? `删除 ${names[0]}？` : `删除 ${ids.length} 个配置？`,
      body: `<p>将从本机删除 ${ids.length === 1 ? `<b>${esc(names[0])}</b>` : `这些配置：<b>${names.map(esc).join("、")}</b>`}。不会影响服务器端账户。</p>`,
      actions: [
        { label: "取消", kind: "secondary" },
        { label: "删除", kind: "danger", action: () => { removeServers(ids); return true; } },
      ],
    });
  }

  function removeServers(ids) {
    const wasActive = ids.includes(activeId);
    const wasConnected = currentState === "connected" || currentState === "connecting" || currentState === "reconnecting";
    if (nativeMode) {
      const remove = () => native.deleteProfiles(ids).catch((err) => showToast("删除失败", String(err.message || err), "error"));
      if (wasConnected && wasActive) native.disconnect().finally(remove);
      else remove();
    }
    servers = servers.filter((s) => !ids.includes(s.id));
    ids.forEach((id) => selected.delete(id));
    if (wasActive || !serverById(activeId)) activeId = servers[0] ? servers[0].id : null;
    if (!serverById(defaultId)) defaultId = servers[0] ? servers[0].id : null;
    addLog("WARN", "config", `Removed ${ids.length} profile(s) from disk`);
    renderIdentity();
    renderServers();
    if (!servers.length) {
      clearConnectTimers();
      resetSession();
      setState("no-config");
      setPage("connect", { focus: false });
      showToast("配置已删除", "本机没有剩余的 .ovpn 配置。", "success");
      return;
    }
    if (wasConnected && wasActive) {
      clearConnectTimers();
      resetSession();
      setState("disconnected");
      showToast("配置已删除", "当前连接已断开。", "info");
    } else {
      showToast("配置已删除", `${ids.length} 个配置已从本机移除。`, "success");
    }
  }

  function openCloseDialog() {
    openDialog({
      title: "关闭窗口，还是退出 Lumen？",
      body: `
        <p>关闭窗口后，Lumen 会继续在通知区域运行，当前隧道保持连接。左键单击托盘图标切换连接，右键可以选最近节点或退出。</p>
        <p class="dialog__note">这条说明只显示一次。以后关闭窗口会直接最小化到托盘。</p>`,
      actions: [
        { label: "取消", kind: "quiet" },
        { label: "退出 Lumen", kind: "danger", action: () => { prefs.closeHintSeen = true; savePrefs(); exitApp(); return true; } },
        { label: "最小化到托盘", kind: "primary", action: () => { prefs.closeHintSeen = true; savePrefs(); minimizeToTray(); return true; } },
      ],
    });
  }

  function minimizeToTray() {
    if (nativeMode) {
      if (prefs.closeHintSeen) native.saveSettings({ closeHintSeen: true });
      native.hideToTray();
      return;
    }
    app.hidden = true;
    $("#trayDemo").hidden = false;
    $("#restoreBtn").textContent = "恢复窗口";
    trayExited = false;
    updateTray();
  }

  function exitApp() {
    if (nativeMode) {
      native.quit();
      return;
    }
    clearConnectTimers();
    resetSession();
    setState("disconnected");
    trayExited = true;
    app.hidden = true;
    $("#trayDemo").hidden = false;
    $("#restoreBtn").textContent = "重新启动";
    updateTray();
  }

  function restoreFromTray() {
    hideFlyouts();
    app.hidden = false;
    $("#trayDemo").hidden = true;
    if (trayExited) {
      trayExited = false;
      setState("disconnected");
    }
    updateTray();
    requestAnimationFrame(() => $("#profileBtn").focus({ preventScroll: true }));
  }

  function updateNativeTray() {
    if (!nativeMode) return;
    const recent = servers
      .filter((s) => s.recent != null)
      .sort((a, b) => (Number(b.recentAt) || 0) - (Number(a.recentAt) || 0))
      .slice(0, 3)
      .map((s) => ({ id: s.id, name: s.name, latency: s.latency }));
    native.updateTray({
      state: currentState,
      label: (STATUS[currentState] || STATUS.disconnected).label,
      server: currentServer() ? currentServer().name : "",
      recent,
    });
  }

  function updateTray() {
    const icon = $("#trayIcon");
    const text = $("#trayText");
    if (!icon || !text) return;
    if (trayExited) {
      icon.className = "icon is-off";
      text.textContent = "Lumen 已退出";
      return;
    }
    icon.className = "icon";
    if (currentState === "connected") icon.className = "icon";
    else if (currentState === "connecting" || currentState === "reconnecting") icon.className = "icon is-warn";
    else if (["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(currentState)) icon.className = "icon is-error";
    else icon.className = "icon is-off";
    text.textContent = `Lumen · ${STATUS[currentState].label}`;
  }

  /* ---------------------------- importing -------------------------- */
  let importMode = "";

  function reportMissingAttachments(missing) {
    if (!Array.isArray(missing) || !missing.length) return;
    missing.forEach((entry) => {
      const files = (entry.files || []).join(", ");
      addLog("WARN", "config", `Missing attachment${files ? "s" : ""} for ${entry.profile}: ${files}`);
    });
    showToast("导入完成，部分附件缺失", "缺失的证书/密钥文件不会被静默替换；详情见日志。", "warning");
  }

  function confirmProfileSecurity(request) {
    if (!native || !request || !request.token) return Promise.resolve(null);
    const items = Array.isArray(request.dangerous) ? request.dangerous : [];
    return new Promise((resolve) => {
      openDialog({
        title: "配置包含可执行内容",
        wide: true,
        body: `
          <p>这些配置包含脚本、插件或外部管理指令。Lumen 以管理员权限运行 OpenVPN，执行不受信任的配置可能控制整台电脑。</p>
          <div class="dialog__meta">${items.map((item) => `<p><b>${esc(item.name || "配置")}</b><br><span class="mono">${esc(((item.security && item.security.directives) || []).join(", "))}</span></p>`).join("")}</div>
          <p class="dialog__note">只继续信任来源明确的配置。确认与文件内容绑定，文件改变后会再次询问。</p>`,
        actions: [
          { label: "取消", kind: "secondary", action: () => { resolve(null); return true; } },
          {
            label: "信任并继续", kind: "danger",
            action: () => {
              native.confirmProfileSecurity(request.token).then((result) => {
                if (result && result.error) {
                  showToast("确认失败", result.error, "error");
                  resolve(null);
                  return;
                }
                resolve(result && result.ok !== false && !result.requiresConfirmation ? result : null);
              }).catch(() => resolve(null));
              return true;
            },
          },
        ],
        onDismiss: () => resolve(null),
      });
    });
  }

  async function finishNativeImport(result) {
    if (result && result.requiresConfirmation) {
      const confirmed = await confirmProfileSecurity(result);
      if (confirmed && Array.isArray(confirmed.profiles)) {
        syncNativeProfiles(confirmed.profiles);
        setPage("servers", { focus: false });
        if (confirmed.imported && confirmed.imported.length) {
          showToast("已导入", `${confirmed.imported.length} 个配置`, "success");
        }
        reportMissingAttachments(confirmed.missing);
      }
      return;
    }
    if (result && result.error) {
      showToast("导入失败", result.error, "error");
      return;
    }
    if (result && Array.isArray(result.profiles)) {
      syncNativeProfiles(result.profiles);
      setPage("servers", { focus: false });
      if (result.imported && result.imported.length) showToast("已导入", `${result.imported.length} 个配置`, "success");
      reportMissingAttachments(result.missing);
    }
  }

  function triggerImport(mode) {
    if (nativeMode) {
      native.importProfiles(mode || "").then(finishNativeImport).catch((err) => showToast("导入失败", String(err.message || err), "error"));
      return;
    }
    importMode = mode || "";
    $("#fileInput").click();
  }

  function handleFiles(files) {
    if (nativeMode) {
      showToast("请使用导入按钮", "原生版本通过“导入 .ovpn”或“从 OpenVPN 迁移”添加配置。", "info");
      return;
    }
    const list = Array.from(files || []).filter((f) => /\.ovpn$/i.test(f.name));
    if (!list.length) {
      showToast("没有可导入的文件", "请选择 .ovpn 配置文件。", "error");
      return;
    }
    if (importMode === "cert") {
      importMode = "";
      addLog("INFO", "cert", "Certificate chain updated from selected .ovpn");
      showToast("证书已更新", "已重新加载配置中的证书链。", "success");
      if (currentState === "cert-expired") beginConnect();
      return;
    }
    const hadServers = servers.length > 0;
    const keepActive = hadServers && ["connected", "connecting", "reconnecting"].includes(currentState);
    const added = [];
    list.forEach((file, i) => {
      const base = file.name.replace(/\.ovpn$/i, "").slice(0, 32) || "Imported";
      const id = `local-${Date.now()}-${i}`;
      const server = {
        id,
        name: base,
        country: "本地配置",
        cc: "OVPN",
        flag: "generic",
        latency: null,
        load: null,
        fav: false,
        recent: 0,
        host: base.toLowerCase().replace(/\s+/g, "-") + ".ovpn",
        port: protocol.port,
      };
      servers.unshift(server);
      added.push(server);
    });
    if (!keepActive) activeId = added[0].id;
    renderIdentity();
    renderServers();
    addLog("INFO", "config", `Imported ${added.length} profile(s): ${added.map((s) => s.name).join(", ")}`);
    if (!hadServers) {
      setState("disconnected");
      setPage("servers", { focus: false });
    }
    showToast("已导入", `${added.length} 个配置 · ${added[0].name}`, "success");
  }

  function migrateFromOpenVpn() {
    if (nativeMode) {
      native.migrateProfiles().then(finishNativeImport).catch((err) => showToast("迁移失败", String(err.message || err), "error"));
      return;
    }
    const hadServers = servers.length > 0;
    const keepActive = hadServers && ["connected", "connecting", "reconnecting"].includes(currentState);
    const names = ["office-01", "home-lab"];
    const added = names.map((name, i) => {
      const server = {
        id: `migrated-${Date.now()}-${i}`,
        name,
        country: "导入",
        cc: "OVPN",
        flag: "generic",
        latency: null,
        load: null,
        fav: false,
        recent: i,
        host: `${name}.ovpn`,
        port: protocol.port,
      };
      servers.unshift(server);
      return server;
    });
    if (!keepActive) activeId = added[0].id;
    renderIdentity();
    renderServers();
    addLog("INFO", "config", "Migrated 2 profiles from C:\\Program Files\\OpenVPN\\config");
    if (!hadServers) setState("disconnected");
    setPage("servers", { focus: false });
    showToast("已迁移 2 个配置", "来自 OpenVPN 的 config 文件夹。", "success");
  }

  /* ------------------------------ logs ----------------------------- */
  let logs = [
    { t: "14:31:58.114", level: "INFO", src: "engine", msg: "OpenVPN 2.7.10 x86_64-w64-mingw32 · Windows 11" },
    { t: "14:31:58.119", level: "INFO", src: "config", msg: "Configuration: Tokyo-01.ovpn" },
    { t: "14:31:58.121", level: "INFO", src: "tun", msg: 'Wintun 0.14.1 adapter "Lumen" opened' },
    { t: "14:31:58.402", level: "INFO", src: "tls", msg: "TLS 1.3 handshake completed · AES-256-GCM" },
    { t: "14:31:58.410", level: "INFO", src: "route", msg: "Default route via 10.8.0.1 · DNS 10.8.0.1" },
    { t: "14:31:58.433", level: "WARN", src: "tls", msg: "Keepalive timeout after 45s; reconnecting (attempt 1/3)" },
    { t: "14:31:58.511", level: "ERROR", src: "auth", msg: "AUTH_FAILED: previous profile 'lab-02' was rejected" },
    { t: "14:32:02.006", level: "INFO", src: "state", msg: "CONNECTED · 38 ms" },
  ];
  let logFollow = true;
  let logUnread = 0;
  let didSeedLogs = false;

  function logLine(entry) {
    const level = String(entry.level).toLowerCase();
    return `<div class="logline logline--${level}"><time>${esc(entry.t)}</time><span class="lvl lvl--${level}"><i></i>${esc(entry.level)}</span><span class="src">${esc(entry.src)}</span><span class="msg">${esc(entry.msg)}</span></div>`;
  }

  function renderAllLogs() {
    $("#logLines").innerHTML = logs.map(logLine).join("");
    $("#logEmpty").hidden = logs.length > 0;
    updateLogSub();
    if (logFollow) requestAnimationFrame(scrollLogToBottom);
  }

  function updateLogSub() {
    const sub = $("#logsSub");
    if (sub) sub.textContent = `${logs.length} 行 · 最多保留 500 行`;
    updateLogLatest();
  }

  function addLog(level, src, msg) {
    const entry = { t: nowStamp(), level, src, msg };
    logs.push(entry);
    if (logs.length > 500) logs.shift();
    const wrap = $("#logLines");
    if (!wrap) return;
    wrap.insertAdjacentHTML("beforeend", logLine(entry));
    while (wrap.children.length > 500) wrap.firstElementChild.remove();
    $("#logEmpty").hidden = true;
    updateLogSub();
    if (logFollow) scrollLogToBottom();
    else {
      logUnread += 1;
      updateLogLatest();
    }
  }

  function scrollLogToBottom() {
    const scroller = $("#logScroll");
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
    logFollow = true;
    logUnread = 0;
    updateLogLatest();
  }

  function updateLogLatest() {
    const btn = $("#logLatest");
    if (!btn) return;
    const paused = !logFollow && logs.length > 0;
    btn.hidden = !paused;
    if (paused) {
      $("#logLatestText").textContent = logUnread ? `回到最新 · ${logUnread} 条` : "回到最新";
    }
  }

  function updateLogThemeButton() {
    const dark = $("#logCard").dataset.dark === "true";
    const btn = $("#logThemeBtn");
    btn.setAttribute("aria-pressed", String(dark));
    btn.dataset.tip = dark ? "切换到浅色日志区" : "切换到深色日志区";
    btn.setAttribute("aria-label", btn.dataset.tip);
    btn.innerHTML = `<span class="icon" aria-hidden="true">${dark ? "&#xE793;" : "&#xE708;"}</span>`;
  }

  function logsToText() {
    return logs.map((e) => `${e.t} ${e.level.padEnd(5)} ${e.src.padEnd(7)} ${e.msg}`).join("\r\n");
  }

  function exportLogs() {
    if (nativeMode && native.exportDiagnostics) {
      native.exportDiagnostics().then((result) => {
        if (result && result.ok) showToast("诊断日志已导出", "敏感字段已脱敏。", "success");
      }).catch((err) => showToast("导出失败", String(err.message || err), "error"));
      return;
    }
    const text = logsToText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `lumen-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("日志已导出", `${logs.length} 行 · 已开始下载`, "success");
  }

  function clearLogs() {
    logs = [];
    $("#logLines").innerHTML = "";
    $("#logEmpty").hidden = false;
    logFollow = true;
    logUnread = 0;
    updateLogSub();
    if (nativeMode && native.cleanupLogs) native.cleanupLogs().catch(() => {});
    showToast("日志已清空", "当前视图已清空；新的引擎日志仍会继续显示。", "success");
  }

  /* ---------------------------- clipboard -------------------------- */
  async function copyText(text, title, body) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (err) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (err2) {
        ok = false;
      }
    }
    if (ok) showToast(title || "已复制", body || "已复制到剪贴板。", "success");
    else showToast("复制失败", "浏览器拒绝了剪贴板访问。", "error");
  }

  /* ----------------------------- toasts ---------------------------- */
  function showToast(title, body, tone) {
    const host = $("#toasts");
    if (!host) return;
    const icon = tone === "success" ? "E930" : tone === "error" ? "E783" : tone === "warning" ? "E7BA" : "E946";
    const el = document.createElement("div");
    el.className = `toast toast--${tone || "info"}`;
    el.innerHTML = `
      <span class="icon toast__icon" aria-hidden="true">&#x${icon};</span>
      <div class="toast__main">
        <div class="toast__app">Lumen · 通知</div>
        <div class="toast__title">${esc(title)}</div>
        ${body ? `<div class="toast__body">${esc(body)}</div>` : ""}
      </div>
      <button class="toast__close" aria-label="关闭通知"><span class="icon" aria-hidden="true">&#xE8BB;</span></button>`;
    host.appendChild(el);
    while (host.children.length > 3) host.firstElementChild.remove();
    const close = () => { el.remove(); };
    $(".toast__close", el).addEventListener("click", close);
    window.setTimeout(close, 4600);
  }

  /* ----------------------------- flyouts --------------------------- */
  function hideFlyouts() {
    ["#profileMenu", "#helpMenu", "#protoPopover", "#ctxMenu", "#trayMenu"].forEach((sel) => {
      const el = $(sel);
      if (el) el.hidden = true;
    });
    ["#profileBtn", "#helpBtn", "#protoBadge"].forEach((sel) => {
      const el = $(sel);
      if (el) el.setAttribute("aria-expanded", "false");
    });
  }

  function placeFlyout(el, anchor, placement) {
    const wr = app.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const scale = uiScale();
    const logicalW = wr.width / scale;
    const logicalH = wr.height / scale;
    const ew = el.offsetWidth;
    const eh = el.offsetHeight;
    let left = (ar.left - wr.left) / scale;
    let top = (ar.bottom - wr.top) / scale + 6;
    if (placement === "top") {
      top = (ar.top - wr.top) / scale - eh - 8;
      left = (ar.left - wr.left) / scale;
    }
    left = Math.max(8, Math.min(left, logicalW - ew - 8));
    top = Math.max(52, Math.min(top, logicalH - eh - 8));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  function placeAtPoint(el, x, y) {
    const wr = app.getBoundingClientRect();
    const scale = uiScale();
    const logicalW = wr.width / scale;
    const logicalH = wr.height / scale;
    const ew = el.offsetWidth;
    const eh = el.offsetHeight;
    const left = Math.max(8, Math.min((x - wr.left) / scale, logicalW - ew - 8));
    const top = Math.max(52, Math.min((y - wr.top) / scale, logicalH - eh - 8));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  let tipTimer = null;
  let tipAnchor = null;

  function hideTip() {
    if (tipTimer) {
      window.clearTimeout(tipTimer);
      tipTimer = null;
    }
    tipAnchor = null;
    const tip = $("#tooltip");
    if (tip) tip.hidden = true;
  }

  function showTip(anchor, immediate) {
    if (!anchor || app.hidden) return;
    if (anchor.closest(".sidebar") && app.dataset.collapsed !== "true") return;
    const text = anchor.dataset.tip;
    if (!text) return;
    const tip = $("#tooltip");
    tipAnchor = anchor;
    const run = () => {
      if (tipAnchor !== anchor) return;
      tip.textContent = text;
      tip.hidden = false;
      tip.style.visibility = "hidden";
      tip.style.left = "0px";
      tip.style.top = "0px";
      const wr = app.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      const scale = uiScale();
      const logicalW = wr.width / scale;
      const logicalH = wr.height / scale;
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      let left = (ar.right - wr.left) / scale + 8;
      let top = (ar.top - wr.top) / scale + (ar.height / scale - th) / 2;
      if (left + tw > logicalW - 8) left = (ar.left - wr.left) / scale - tw - 8;
      left = Math.max(8, Math.min(left, logicalW - tw - 8));
      top = Math.max(8, Math.min(top, logicalH - th - 8));
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
      tip.style.visibility = "";
    };
    if (immediate) {
      run();
    } else {
      if (tipTimer) window.clearTimeout(tipTimer);
      tipTimer = window.setTimeout(run, 420);
    }
  }

  function openFlyout(el, anchor, placement, focusFirst) {
    hideFlyouts();
    el.hidden = false;
    el.style.visibility = "hidden";
    el.style.left = "0px";
    el.style.top = "0px";
    if (placement === "top") placeFlyout(el, anchor, "top");
    else placeFlyout(el, anchor, "bottom");
    el.style.visibility = "";
    if (focusFirst) {
      const first = el.querySelector(".menu-item");
      if (first) first.focus({ preventScroll: true });
    }
  }

  function renderProfileMenu() {
    const menu = $("#profileMenu");
    if (!servers.length) {
      menu.innerHTML = `<div class="flyout__label">配置</div><div class="menu-item" style="cursor:default">还没有配置</div>`;
      return;
    }
    menu.innerHTML = `<div class="flyout__label">切换配置</div>` + servers.map((s) => `
      <button class="menu-item profile-item" role="menuitemradio" aria-checked="${s.id === activeId}" data-profile="${esc(s.id)}">
        ${flag(s.flag)}
        <span class="menu-item__text">
          ${esc(s.name)}
          <small>${esc(s.country)}${s.latency == null ? " · 延迟未知" : " · " + s.latency + " ms"}</small>
        </span>
        ${s.id === defaultId ? '<span class="profile-item__default">默认</span>' : ""}
        ${s.id === activeId ? '<span class="icon menu-check" aria-hidden="true">&#xE73E;</span>' : ""}
      </button>`).join("") + `
      <div class="menu-sep"></div>
      <button class="menu-item" role="menuitem" data-manage><span class="icon" aria-hidden="true">&#xE713;</span><span class="menu-item__text">管理配置…</span></button>`;
  }

  function openProfileMenu() {
    if (!servers.length) {
      triggerImport();
      return;
    }
    renderProfileMenu();
    openFlyout($("#profileMenu"), $("#profileBtn"), "bottom", true);
    $("#profileBtn").setAttribute("aria-expanded", "true");
  }

  function openHelpMenu() {
    openFlyout($("#helpMenu"), $("#helpBtn"), "bottom", true);
    $("#helpBtn").setAttribute("aria-expanded", "true");
  }

  function appliedLabel(key) {
    return currentState === "connected" ? sessionStateLabel(key) : "下次连接生效";
  }

  function openProtoPopover() {
    const server = currentServer();
    const pop = $("#protoPopover");
    const proto = effectiveProtocol();
    const rx = currentState === "connected" ? session.rx : 0;
    const tx = currentState === "connected" ? session.tx : 0;
    pop.innerHTML = `
      <div class="proto-head">连接详情</div>
      <dl class="proto-list">
        <div><dt>节点</dt><dd>${server ? esc(server.name) : "—"}</dd></div>
        <div><dt>累计流量</dt><dd class="mono">↓ ${fmtBytes(rx)} · ↑ ${fmtBytes(tx)}</dd></div>
        <div><dt>传输</dt><dd>${esc(proto.transport)} · ${esc(proto.port)}${settings.forceUdp53 ? " · 强制" : ""}</dd></div>
        <div><dt>加密</dt><dd>${esc(proto.cipher)}</dd></div>
        <div><dt>TLS</dt><dd>${esc(proto.tls)}</dd></div>
        <div><dt>压缩</dt><dd>${esc(proto.compress)}</dd></div>
        <div><dt>服务器</dt><dd class="mono">${server ? esc(server.host) : "—"}</dd></div>
        <div><dt>适配器</dt><dd>OpenVPN DCO / Wintun</dd></div>
      </dl>
      <div class="proto-section">当前会话</div>
      <dl class="proto-list">
        <div><dt>DNS 保护</dt><dd class="proto-state">${appliedLabel("dnsLeak")}</dd></div>
        <div><dt>仅 IPv4</dt><dd class="proto-state">${appliedLabel("ipv4Only")}</dd></div>
        <div><dt>分流隧道</dt><dd class="proto-state">${appliedLabel("splitTunnel")}</dd></div>
      </dl>
      <div class="proto-hint">协议参数可在设置 → 协议中修改；标注项在下次连接时生效。</div>`;
    openFlyout(pop, $("#protoBadge"), "top", false);
    $("#protoBadge").setAttribute("aria-expanded", "true");
  }

  function openCtxMenu(x, y, id) {
    const server = serverById(id);
    if (!server) return;
    hideFlyouts();
    ctxId = id;
    const menu = $("#ctxMenu");
    menu.innerHTML = `
      <div class="flyout__label flyout__label--plain">${esc(server.name)} · ${server.latency == null ? "延迟未知" : server.latency + " ms"}</div>
      <button class="menu-item" role="menuitem" data-ctx="connect"><span class="icon" aria-hidden="true">&#xE703;</span><span class="menu-item__text">连接</span><span class="menu-item__hint">Enter</span></button>
      <button class="menu-item" role="menuitem" data-ctx="default"><span class="icon" aria-hidden="true">&#xE718;</span><span class="menu-item__text">设为默认</span></button>
      <button class="menu-item" role="menuitem" data-ctx="copy"><span class="icon" aria-hidden="true">&#xE8C8;</span><span class="menu-item__text">复制地址</span></button>
      <div class="menu-sep"></div>
      <button class="menu-item menu-item--danger" role="menuitem" data-ctx="delete"><span class="icon" aria-hidden="true">&#xE74D;</span><span class="menu-item__text">删除</span><span class="menu-item__hint">Del</span></button>`;
    menu.hidden = false;
    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    placeAtPoint(menu, x, y);
    menu.style.visibility = "";
    const first = menu.querySelector(".menu-item");
    if (first) first.focus({ preventScroll: true });
  }

  function openTrayMenu() {
    hideFlyouts();
    const menu = $("#trayMenu");
    const recent = servers
      .filter((s) => s.recent != null)
      .sort((a, b) => a.recent - b.recent)
      .slice(0, 3);
    const fallback = recent.length ? recent : servers.slice(0, 3);
    let items = "";
    if (!trayExited && servers.length) {
      items = fallback.map((s) => `
        <button class="menu-item" role="menuitem" data-tray-node="${esc(s.id)}">
          ${flag(s.flag)}
          <span class="menu-item__text">${esc(s.name)}</span>
          <span class="menu-item__hint">${s.latency == null ? "—" : s.latency + " ms"}</span>
        </button>`).join("");
    }
    menu.innerHTML = `
      <div class="flyout__label">${trayExited ? "Lumen 已退出" : "最近节点"}</div>
      ${items || '<div class="menu-item" style="cursor:default;color:var(--text-3)">暂无最近节点</div>'}
      <div class="menu-sep"></div>
      <button class="menu-item" role="menuitem" data-tray-action="restore"><span class="icon" aria-hidden="true">&#xE78B;</span><span class="menu-item__text">显示窗口</span></button>
      <button class="menu-item menu-item--danger" role="menuitem" data-tray-action="exit"><span class="icon" aria-hidden="true">&#xE8BB;</span><span class="menu-item__text">退出 Lumen</span></button>`;
    menu.hidden = false;
    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    const rect = $("#trayChip").getBoundingClientRect();
    const ew = menu.offsetWidth;
    const eh = menu.offsetHeight;
    let left = Math.min(rect.left, window.innerWidth - ew - 12);
    let top = rect.bottom + 8;
    if (top + eh > window.innerHeight - 12) top = rect.top - eh - 8;
    menu.style.left = `${Math.max(12, left)}px`;
    menu.style.top = `${Math.max(12, top)}px`;
    menu.style.visibility = "";
    const first = menu.querySelector(".menu-item");
    if (first) first.focus({ preventScroll: true });
  }

  /* ---------------------------- demo sync -------------------------- */
  function updateDemoState() {
    const select = $("#demoState");
    if (select) select.value = currentState;
  }

  /* ------------------------------ init ----------------------------- */
  async function repairNativeRuntime(options) {
    if (!nativeMode || !native.repairRuntime) return;
    showToast("正在修复运行环境", "安装/检查 TAP/Wintun 驱动与服务，可能需要几秒钟。", "info");
    addLog("WARN", "system", "Repairing OpenVPN runtime (drivers/service)");
    try {
      const result = await native.repairRuntime(options || {});
      (result.log || []).forEach((line) => addLog("INFO", "system", line));
      if (result.ok) {
        showToast("运行环境已修复", `可用适配器 ${result.adapters || "?"} 个。`, "success");
        if (["adapter-error", "needs-admin"].includes(currentState)) {
          nativeError = "";
          beginConnect();
        }
      } else {
        showToast("修复未完成", result.message || "请查看日志。", "error");
      }
    } catch (err) {
      showToast("修复失败", String(err.message || err), "error");
    }
  }

  function nativeNotify(title, body) {
    native.notify(title, body).then((ok) => {
      if (!ok && settings.notifications) showToast(title, body, "info");
    }).catch(() => {});
  }

  function setupNativeBridge() {
    if (!nativeMode) return;
    native.onState((payload) => {
      if (!payload || !STATUS[payload.state]) return;
      const prev = currentState;
      const next = payload.state;
      if (next === "reconnecting" && !settings.autoReconnect) {
        disconnect({ silent: true });
        nativeError = "自动重连已关闭，连接中断后已停止重试。";
        setState("disconnected");
        return;
      }
      if (payload.message) nativeError = payload.message;
      else if (!["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(next)) nativeError = "";
      if (payload.localIp) nativeLocalIp = payload.localIp;
      if (next === "connected") {
        nativeLastBytes = { rx: 0, tx: 0, at: Date.now() };
        if (native.recordConnected) native.recordConnected(nativeProfileId || activeId);
      }
      setState(next);
      if (native.killSwitchStatus && ["connected", "disconnected", "needs-admin", "adapter-error", "offline"].includes(next)) {
        native.killSwitchStatus().then((ks) => {
          if (!ks) return;
          const routeError = ks.restoreFailed || ks.watcherError || ks.markerError;
          if (routeError) setKillSwitchAlert("路由保护异常，请检查 Kill Switch 状态");
          else if (settings.killSwitch && ks.locked) setKillSwitchAlert("");
          syncSettings();
        }).catch(() => {});
      }
      if (prev !== next && settings.notifications) {
        const server = currentServer();
        if (next === "connected") {
          nativeNotify("已连接", `${server ? server.name : "VPN"}${payload.localIp ? " · " + payload.localIp : ""}`);
        } else if (next === "disconnected" && prev !== "disconnected") {
          nativeNotify(prev === "connecting" ? "已取消连接" : "已断开连接", prev === "connecting" ? "尚未建立隧道。" : "隧道已关闭。");
        } else if (["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(next)) {
          nativeNotify(STATUS[next].label, payload.message || "请打开 Lumen 查看原因。");
        }
      }
    });
    native.onLog((payload) => {
      if (!payload) return;
      const level = String(payload.level || "INFO").toUpperCase();
      const src = payload.source || payload.src || "engine";
      const msg = payload.message || payload.msg || "";
      if (currentState === "connecting" && /TLS:\s*Initial packet/i.test(msg)) connectSawTlsInitial = true;
      if (msg) addLog(["INFO", "WARN", "ERROR"].includes(level) ? level : "INFO", src, msg);
    });
    native.onBytes((payload) => {
      if (!payload) return;
      const rx = Number(payload.rx) || 0;
      const tx = Number(payload.tx) || 0;
      const now = Date.now();
      if (nativeLastBytes.at > 0 && now > nativeLastBytes.at) {
        const dt = (now - nativeLastBytes.at) / 1000;
        session.down = Math.max(0, ((rx - nativeLastBytes.rx) * 8) / 1000000 / dt);
        session.up = Math.max(0, ((tx - nativeLastBytes.tx) * 8) / 1000000 / dt);
      }
      nativeLastBytes = { rx, tx, at: now };
      session.rx = rx;
      session.tx = tx;
      if (currentState === "connected") {
        renderDetail();
        updateTraffic();
      }
    });
    if (native.onInfo) {
      native.onInfo((info) => {
        const server = currentServer();
        if (!info) return;
        if (info.cipher) {
          if (!protocolDirty) protocol.cipher = info.cipher;
          if (server) server.cipher = info.cipher;
        }
        if (info.tls) {
          if (!protocolDirty) protocol.tls = String(info.tls);
          if (server) server.tls = String(info.tls);
        }
        updateProto();
      });
    }
    native.onAuthRequired((payload) => {
      nativeAuthPending = true;
      addLog("WARN", "auth", `${(payload && payload.kind) || "Auth"} credentials required`);
      if (app.hidden) native.showWindow();
      if (overlay.hidden) openCredentials(true);
    });
    if (native.onChallengeRequired) {
      native.onChallengeRequired((payload) => {
        native.showWindow();
        addLog("WARN", "auth", "Dynamic challenge required");
        openChallengeDialog(payload || {});
      });
    }
    if (native.onKillSwitchState) {
      native.onKillSwitchState((payload) => {
        if (!payload) return;
        setKillSwitchAlert(payload.alert || (payload.restoreFailed ? "网络仍被阻断" : ""));
        if (payload.restoreFailed) {
          settings.killSwitch = false;
          syncSettings();
          savePrefs();
        }
      });
    }
    native.onCloseRequest(() => {
      if (prefs.closeHintSeen) native.hideToTray();
      else openCloseDialog();
    });
    native.onTrayToggle(() => {
      if (!servers.length) {
        native.showWindow();
        setPage("connect", { focus: false });
        triggerImport();
        return;
      }
      powerAction();
    });
    native.onTrayConnect((id) => {
      if (serverById(id)) connectTo(id);
    });
    if (native.onProfiles) native.onProfiles((list) => syncNativeProfiles(list));
    if (native.onAutoConnect) {
      native.onAutoConnect(() => {
        if (defaultId && serverById(defaultId)) connectTo(defaultId);
      });
    }
  }

  function applyNativeRuntimeInfo() {
    if (!nativeMode) return;
    const rows = Array.from(document.querySelectorAll("#page-settings .row"));
    const serviceRow = rows.find((r) => r.querySelector(".row__label") && r.querySelector(".row__label").textContent.trim() === "服务状态");
    if (serviceRow) {
      const status = serviceRow.querySelector(".status-inline");
      if (status) {
        if (!nativeInit.diagnosticsLoaded) {
          status.innerHTML = `<span class="status-dot"></span>正在检测 OpenVPN 服务…`;
        } else {
          const running = !!nativeInit.serviceRunning;
          status.innerHTML = `<span class="status-dot${running ? "" : " warn"}"></span>OpenVPN 服务${running ? "运行中" : "未运行"} · openvpnserv2`;
        }
      }
    }
    const adapterRow = rows.find((r) => r.querySelector(".row__label") && r.querySelector(".row__label").textContent.trim() === "适配器");
    if (adapterRow) {
      const desc = adapterRow.querySelector(".row__desc");
      if (desc) {
        if (!nativeInit.diagnosticsLoaded) {
          desc.textContent = "正在检测 TUN/TAP 适配器…";
        } else {
          const count = Number(nativeInit.adapterCount) || 0;
          desc.textContent = count > 0 ? `Wintun / TAP 适配器可用 · ${count} 个` : "未检测到 TUN/TAP 适配器";
        }
      }
    }
    const tfaRow = rows.find((r) => r.querySelector(".row__label") && r.querySelector(".row__label").textContent.trim() === "二次验证");
    if (tfaRow) {
      tfaRow.dataset.fixed = "true";
      tfaRow.setAttribute("aria-checked", "true");
      const label = tfaRow.querySelector(".row__label");
      if (label) label.textContent = "二次验证（自动）";
      tfaRow.title = "服务器发起 CRV1 动态挑战时自动弹出验证码";
    }
  }

  function addNativeNotes() {
    if (!nativeMode) return;
    const groups = Array.from(document.querySelectorAll(".settings-group"));
    const security = groups.find((g) => {
      const title = g.querySelector(".group-title");
      return title && title.textContent.trim() === "安全";
    });
    if (security && !security.querySelector(".native-note")) {
      const note = document.createElement("p");
      note.className = "native-note";
      note.textContent = "Kill Switch 通过移除物理默认路由并保留服务器主机路由来阻断泄漏；分流隧道忽略服务器推送的路由和 DNS 设置。DNS 泄漏保护（--block-outside-dns）、阻止 IPv6（--block-ipv6）与自动重连已默认开启，连接时自动应用。";
      security.appendChild(note);
    }
  }

  function syncSettings() {
    $$("[data-setting]").forEach((el) => {
      if (el.dataset.fixed === "true") return;
      el.setAttribute("aria-checked", String(!!settings[el.dataset.setting]));
    });
  }

  function initEvents() {
    // Turn native titles into the acrylic tooltip, so no browser tooltip
    // leaks into the Fluent surface.
    $$("[title]").forEach((el) => {
      if (el.id === "trayChip") return;
      if (!el.dataset.tip) el.dataset.tip = el.getAttribute("title");
      el.removeAttribute("title");
    });
    $$(".nav__item").forEach((btn) => btn.addEventListener("click", () => setPage(btn.dataset.page)));

    $("#collapseBtn").addEventListener("click", () => setCollapsed(!prefs.collapsed));
    $("#modeToggleBtn").addEventListener("click", () => {
      settings.simpleMode = !settings.simpleMode;
      if (nativeMode) native.saveSettings({ simpleMode: settings.simpleMode });
      savePrefs();
      applySimpleMode();
      if (settings.simpleMode) {
        setPage("connect", { focus: false });
        showToast("简洁模式", "只显示连接、服务器和日志；侧边栏“高级”可恢复设置。", "info");
      } else {
        setPage("settings", { focus: false });
        showToast("高级模式", "已显示设置与高级功能。", "info");
      }
    });

    $("#profileBtn").addEventListener("click", () => {
      if (!$("#profileMenu").hidden) hideFlyouts();
      else openProfileMenu();
    });
    $("#helpBtn").addEventListener("click", () => {
      if (!$("#helpMenu").hidden) hideFlyouts();
      else openHelpMenu();
    });
    $("#protoBadge").addEventListener("click", () => {
      if (!$("#protoPopover").hidden) hideFlyouts();
      else openProtoPopover();
    });

    $("#profileMenu").addEventListener("click", (e) => {
      const item = e.target.closest("[data-profile]");
      if (item) {
        const id = item.dataset.profile;
        if (id !== activeId) {
          if (["connected", "connecting", "reconnecting"].includes(currentState)) {
            clearConnectTimers();
            disconnect({ silent: true });
            showToast("已切换配置", "原连接已断开，可以连接新的节点。", "info");
          } else if (["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(currentState)) {
            setState("disconnected");
          }
          activeId = id;
          renderIdentity();
          renderServers();
        }
        hideFlyouts();
        return;
      }
      const manage = e.target.closest("[data-manage]");
      if (manage) {
        hideFlyouts();
        setPage("servers", { focus: false });
      }
    });

    $("#helpMenu").addEventListener("click", (e) => {
      const item = e.target.closest("[data-help]");
      if (!item) return;
      hideFlyouts();
      if (item.dataset.help === "docs") openHelpDialog();
      if (item.dataset.help === "update") showToast("已是最新版本", "Lumen 1.7.2 · build 700", "success");
      if (item.dataset.help === "about") openAboutDialog();
    });

    $("#ctxMenu").addEventListener("click", (e) => {
      const item = e.target.closest("[data-ctx]");
      if (!item || !ctxId) return;
      const id = ctxId;
      const action = item.dataset.ctx;
      hideFlyouts();
      if (action === "connect") connectTo(id);
      if (action === "default") setDefault(id);
      if (action === "copy") copyAddress(id);
      if (action === "delete") {
        const ids = selected.has(id) && selected.size > 1 ? Array.from(selected) : [id];
        openDeleteDialog(ids);
      }
    });

    $("#connectActionBtn").addEventListener("click", powerAction);
    $("#retryBtn").addEventListener("click", beginConnect);
    $("#ksRetryBtn").addEventListener("click", retryKillSwitchRestore);

    $("#notice").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === "creds") openCredentials(true);
      if (action === "servers") setPage("servers");
      if (action === "cert-update") triggerImport("cert");
      if (action === "cert-view") openCertDialog();
      if (action === "admin-fix") openAdminDialog();
      if (action === "service-status") openServiceDialog();
      if (action === "adapter-fix") openAdapterDialog();
      if (action === "driver-info") openDriverDialog();
      if (action === "net-retry") beginConnect();
      if (action === "net-settings") openNetworkDialog();
      if (action === "retry") beginConnect();
      if (action === "disconnect") disconnect();
      if (action === "native-open-config" && nativeMode && activeId) native.openConfig(activeId);
      if (action === "native-logs") setPage("logs");
      if (action === "native-relaunch" && nativeMode) native.relaunchElevated();
      if (action === "native-retry") beginConnect();
      if (action === "native-repair") repairNativeRuntime({});
    });

    $("#filterSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter]");
      if (!btn) return;
      filter = btn.dataset.filter;
      selected.clear();
      lastSelectedIndex = -1;
      $$("#filterSeg [data-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderServers();
    });

    const searchInput = $("#searchInput");
    searchInput.addEventListener("input", () => {
      query = searchInput.value;
      $("#searchClear").hidden = !query;
      selected.clear();
      lastSelectedIndex = -1;
      renderServers();
    });
    $("#searchClear").addEventListener("click", () => {
      query = "";
      searchInput.value = "";
      $("#searchClear").hidden = true;
      selected.clear();
      renderServers();
      searchInput.focus();
    });

    $("#fastestBtn").addEventListener("click", () => {
      if (!servers.length) {
        triggerImport();
        return;
      }
      const fastest = servers.slice().sort((a, b) => (a.latency == null ? 9999 : a.latency) - (b.latency == null ? 9999 : b.latency))[0];
      connectTo(fastest.id);
    });
    $("#importSrvBtn").addEventListener("click", () => triggerImport());
    $("#importBtn").addEventListener("click", () => triggerImport());
    $("#importOpenVpnBtn").addEventListener("click", migrateFromOpenVpn);
    $("#fileInput").addEventListener("change", () => {
      handleFiles($("#fileInput").files);
      $("#fileInput").value = "";
    });
    $("#fileInput").addEventListener("cancel", () => { importMode = ""; });

    const list = $("#srvList");
    list.addEventListener("click", (e) => {
      const star = e.target.closest("[data-star]");
      if (star) {
        e.stopPropagation();
        toggleFav(star.dataset.star);
        return;
      }
      const row = e.target.closest(".srv[data-id]");
      if (!row) return;
      const id = row.dataset.id;
      const rows = $$("#srvList .srv[data-id]");
      const index = rows.indexOf(row);
      if (e.shiftKey) {
        selectRange(index);
      } else if (e.ctrlKey || e.metaKey) {
        toggleSelected(id);
        lastSelectedIndex = index;
      } else {
        selectOnly(id);
        lastSelectedIndex = index;
      }
    });
    list.addEventListener("dblclick", (e) => {
      if (e.target.closest("[data-star]")) return;
      const row = e.target.closest(".srv[data-id]");
      if (row) connectTo(row.dataset.id);
    });
    list.addEventListener("contextmenu", (e) => {
      const row = e.target.closest(".srv[data-id]");
      if (!row) return;
      e.preventDefault();
      const id = row.dataset.id;
      if (!selected.has(id)) {
        selectOnly(id);
        lastSelectedIndex = $$("#srvList .srv[data-id]").indexOf(row);
      } else if (selected.size === 0) {
        selectOnly(id);
      }
      openCtxMenu(e.clientX, e.clientY, id);
    });
    list.addEventListener("keydown", (e) => {
      const row = e.target.closest(".srv[data-id]");
      if (!row) return;
      const rows = $$("#srvList .srv[data-id]");
      const index = rows.indexOf(row);
      const id = row.dataset.id;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        focusRow(index + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        focusRow(index - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        focusRow(0);
      } else if (e.key === "End") {
        e.preventDefault();
        focusRow(rows.length - 1);
      } else if (e.key === " ") {
        e.preventDefault();
        toggleSelected(id);
        lastSelectedIndex = index;
      } else if (e.key === "Enter") {
        e.preventDefault();
        connectTo(id);
      } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        if (!selected.has(id)) selectOnly(id);
        const rect = row.getBoundingClientRect();
        openCtxMenu(rect.left + 24, rect.bottom - 4, id);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selected = new Set(rows.map((r) => r.dataset.id));
        paintSelection();
      }
    });

    $("#selConnectBtn").addEventListener("click", () => {
      if (!selected.size) return;
      const ids = Array.from(selected);
      const best = ids.map(serverById).filter(Boolean).sort((a, b) => (a.latency == null ? 9999 : a.latency) - (b.latency == null ? 9999 : b.latency))[0];
      if (best) connectTo(best.id);
    });
    $("#selDefaultBtn").addEventListener("click", () => {
      if (selected.size) setDefault(Array.from(selected)[0]);
    });
    $("#selDeleteBtn").addEventListener("click", () => {
      if (selected.size) openDeleteDialog(Array.from(selected));
    });
    $("#selClearBtn").addEventListener("click", () => {
      selected.clear();
      paintSelection();
    });
    $("#srvEmptyBtn").addEventListener("click", () => {
      const action = $("#srvEmptyBtn").dataset.emptyAction;
      if (action === "import") triggerImport();
      if (action === "clear-search") {
        query = "";
        $("#searchInput").value = "";
        $("#searchClear").hidden = true;
        renderServers();
      }
      if (action === "show-all") {
        filter = "all";
        $$("#filterSeg [data-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === "all")));
        renderServers();
      }
    });

    // settings
    $$("#themeSeg [data-theme-choice], #demoTheme [data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => setTheme(btn.dataset.themeChoice));
    });
    $$("#page-settings [data-setting]").forEach((el) => {
      el.addEventListener("click", () => {
        if (el.dataset.fixed === "true") {
          showToast("二次验证（自动）", "服务器发起动态挑战时会自动弹出验证码输入框。", "info");
          return;
        }
        const key = el.dataset.setting;
        settings[key] = !settings[key];
        el.setAttribute("aria-checked", String(settings[key]));
        savePrefs();
        if (nativeMode && key === "killSwitch") {
          const desired = settings.killSwitch;
          native.setKillSwitch(desired, activeId).then((result) => {
            if (!result || !result.ok) {
              if (result && result.restoreFailed) {
                settings.killSwitch = false;
                el.setAttribute("aria-checked", "false");
                savePrefs();
                setKillSwitchAlert(result.message || "默认路由恢复失败，恢复记录已保留。");
                showToast("网络仍被阻断", result.message || "默认路由恢复失败，已保留恢复记录。", "error");
                return;
              }
              settings.killSwitch = false;
              el.setAttribute("aria-checked", "false");
              savePrefs();
              showToast("Kill Switch 未启用", (result && result.message) || "路由锁定失败。", "error");
              return;
            }
            if (!desired) setKillSwitchAlert("");
            showToast(desired ? "Kill Switch 已启用" : "网络路由已恢复", desired ? "未加密流量已被默认路由锁定。" : "已恢复系统默认路由。", "success");
            addLog("WARN", "net", `Kill Switch ${desired ? "locked" : "unlocked"}`);
          }).catch((err) => {
            settings.killSwitch = false;
            el.setAttribute("aria-checked", "false");
            savePrefs();
            showToast("Kill Switch 操作失败", String(err.message || err), "error");
          });
          return;
        }
        if (nativeMode) {
          native.saveSettings({
            autostart: settings.autostart,
            notifications: settings.notifications,
            connectOnLaunch: settings.connectOnLaunch,
            closeHintSeen: prefs.closeHintSeen,
            defaultId,
            forceUdp53: settings.forceUdp53,
            dnsLeak: settings.dnsLeak,
            ipv4Only: settings.ipv4Only,
            splitTunnel: settings.splitTunnel,
            autoReconnect: settings.autoReconnect,
          });
          if (["forceUdp53", "dnsLeak", "ipv4Only", "splitTunnel", "autoReconnect"].includes(key) && currentState === "connected") {
            showToast("已保存", "该选项将在下次连接时生效。", "info");
          }
          if (["dnsLeak", "ipv4Only", "splitTunnel"].includes(key)) updateSessionFlagsUI();
        }
        if (key === "forceUdp53") renderIdentity();
        if (key === "killSwitch") {
          addLog("INFO", "ui", `Kill switch ${settings[key] ? "enabled" : "disabled"}`);
        }
      });
    });
    $("#protoSeg").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-proto]");
      if (!btn) return;
      protocol.transport = btn.dataset.proto;
      protocolDirty = true;
      updateProto();
      savePrefs();
      noteProtocolChanged();
    });
    $("#portInput").addEventListener("change", () => {
      let value = Number($("#portInput").value);
      if (!Number.isFinite(value) || value < 1 || value > 65535) value = 1194;
      protocol.port = Math.floor(value);
      protocolDirty = true;
      updateProto();
      savePrefs();
      noteProtocolChanged();
    });
    $("#cipherSelect").addEventListener("change", () => {
      protocol.cipher = $("#cipherSelect").value;
      protocolDirty = true;
      updateProto();
      savePrefs();
      noteProtocolChanged();
    });
    $("#tlsSelect").addEventListener("change", () => {
      protocol.tls = $("#tlsSelect").value;
      protocolDirty = true;
      updateProto();
      savePrefs();
      noteProtocolChanged();
    });
    $("#compressSelect").addEventListener("change", () => {
      protocol.compress = $("#compressSelect").value;
      protocolDirty = true;
      updateProto();
      savePrefs();
      noteProtocolChanged();
    });
    $("#manageCredsBtn").addEventListener("click", () => openCredentials(false));
    $("#accountBtn").addEventListener("click", () => openCredentials(false));
    $("#restartServiceBtn").addEventListener("click", () => {
      if (nativeMode) {
        repairNativeRuntime({ restartService: true, installDrivers: false });
        return;
      }
      openServiceDialog();
    });
    $("#repairAdapterBtn").addEventListener("click", () => {
      if (nativeMode) {
        repairNativeRuntime({});
        return;
      }
      openAdapterDialog();
    });
    $("#reinstallDriverBtn").addEventListener("click", () => {
      if (nativeMode) {
        repairNativeRuntime({});
        return;
      }
      openAdapterDialog();
    });
    $("#openFolderBtn").addEventListener("click", () => {
      if (nativeMode) native.openFolder();
      else showToast("已打开配置文件夹", "C:\\Users\\alex\\AppData\\Roaming\\Lumen\\profiles", "info");
    });
    $("#clearConfigsBtn").addEventListener("click", openClearConfigsDialog);
    $("#resetStackBtn").addEventListener("click", openResetStackDialog);

    // logs
    $("#logScroll").addEventListener("scroll", () => {
      const el = $("#logScroll");
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
      if (atBottom) {
        logFollow = true;
        logUnread = 0;
      } else {
        logFollow = false;
      }
      updateLogLatest();
    });
    $("#logLatest").addEventListener("click", scrollLogToBottom);
    $("#logThemeBtn").addEventListener("click", () => {
      const card = $("#logCard");
      const next = card.dataset.dark !== "true";
      card.dataset.dark = String(next);
      logDarkOverride = next;
      updateLogThemeButton();
    });
    $("#copyLogBtn").addEventListener("click", () => copyText(logsToText(), "日志已复制", `${logs.length} 行 · 已复制到剪贴板。`));
    $("#exportLogBtn").addEventListener("click", exportLogs);
    $("#clearLogBtn").addEventListener("click", clearLogs);

    // captions
    $$(".caption").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.caption;
        if (kind === "max") setWidth(prefs.width === 1400 ? 1000 : 1400);
        if (kind === "min") minimizeToTray();
        if (kind === "close") {
          if (prefs.closeHintSeen) minimizeToTray();
          else openCloseDialog();
        }
      });
    });
    $("#restoreBtn").addEventListener("click", restoreFromTray);
    $("#trayChip").addEventListener("click", () => {
      if (trayExited || !servers.length) {
        restoreFromTray();
        return;
      }
      if (["connected", "connecting", "reconnecting"].includes(currentState)) disconnect({ silent: true });
      else beginConnect();
    });
    $("#trayChip").addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openTrayMenu();
    });
    $("#trayMenu").addEventListener("click", (e) => {
      const node = e.target.closest("[data-tray-node]");
      if (node) {
        hideFlyouts();
        connectTo(node.dataset.trayNode);
        return;
      }
      const action = e.target.closest("[data-tray-action]");
      if (!action) return;
      hideFlyouts();
      if (action.dataset.trayAction === "restore") restoreFromTray();
      if (action.dataset.trayAction === "exit") exitApp();
    });

    // demo
    $$("#demoWidth [data-width]").forEach((btn) => {
      btn.addEventListener("click", () => setWidth(Number(btn.dataset.width)));
    });
    $("#demoState").addEventListener("change", () => {
      const next = $("#demoState").value;
      clearConnectTimers();
      if (next === "connected") {
        setState("connected");
      } else {
        setState(next);
      }
      addLog("INFO", "ui", `Demo state → ${STATUS[next].label}`);
    });
    $("#resetDemoBtn").addEventListener("click", () => {
      try { localStorage.removeItem(PREF_KEY); } catch (err) {}
      try { window.name = ""; } catch (err) {}
      window.location.reload();
    });

    // global keys
    document.addEventListener("keydown", (e) => {
      if (!overlay.hidden) {
        if (e.key === "Escape") {
          e.preventDefault();
          dismissDialog();
          return;
        }
        if (e.key === "Tab") {
          const items = $$('button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])', dialog).filter((el) => el.offsetParent !== null);
          if (!items.length) return;
          const first = items[0];
          const last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === "Escape") {
        hideFlyouts();
        if (selected.size) {
          selected.clear();
          paintSelection();
        }
        return;
      }
      const tag = (e.target && e.target.tagName ? e.target.tagName : "").toLowerCase();
      const typing = tag === "input" || tag === "select" || tag === "textarea";
      if (e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setCollapsed(!prefs.collapsed);
        return;
      }
      if (e.ctrlKey && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        setPage(["connect", "servers", "settings", "logs"][Number(e.key) - 1]);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (prefs.page !== "servers") setPage("servers", { focus: false });
        $("#searchInput").focus();
        $("#searchInput").select();
        return;
      }
      if (typing) return;
      if (e.key === "Delete" && selected.size) {
        e.preventDefault();
        openDeleteDialog(Array.from(selected));
      }
    });

    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".flyout") && !e.target.closest("#profileBtn,#helpBtn,#protoBadge,#trayChip")) {
        hideFlyouts();
      }
      hideTip();
    });

    document.addEventListener("pointerover", (e) => {
      const anchor = e.target.closest("[data-tip]");
      if (!anchor) return;
      if (tipAnchor === anchor && !$("#tooltip").hidden) return;
      showTip(anchor, false);
    });
    document.addEventListener("pointerout", (e) => {
      const anchor = e.target.closest("[data-tip]");
      if (!anchor) return;
      if (e.relatedTarget && anchor.contains(e.relatedTarget)) return;
      hideTip();
    });
    document.addEventListener("focusin", (e) => {
      const anchor = e.target.closest("[data-tip]");
      if (anchor) showTip(anchor, true);
      else hideTip();
    });
    document.addEventListener("focusout", hideTip);

    // menu keyboard navigation
    ["#profileMenu", "#helpMenu", "#ctxMenu", "#trayMenu"].forEach((sel) => {
      const menu = $(sel);
      menu.addEventListener("keydown", (e) => {
        const items = $$(".menu-item", menu);
        const index = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          items[Math.min(items.length - 1, index + 1)] && items[Math.min(items.length - 1, index + 1)].focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          items[Math.max(0, index - 1)] && items[Math.max(0, index - 1)].focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          items[0] && items[0].focus();
        } else if (e.key === "End") {
          e.preventDefault();
          items[items.length - 1] && items[items.length - 1].focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          hideFlyouts();
          if (sel === "#profileMenu") $("#profileBtn").focus();
          if (sel === "#helpMenu") $("#helpBtn").focus();
          if (sel === "#ctxMenu") focusRow(0);
          if (sel === "#trayMenu") $("#trayChip").focus();
        }
      });
    });

    // drag and drop .ovpn
    ["dragenter", "dragover"].forEach((name) => {
      app.addEventListener(name, (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          e.preventDefault();
          app.classList.add("is-dragover");
        }
      });
    });
    ["dragleave", "drop"].forEach((name) => {
      app.addEventListener(name, (e) => {
        if (name === "dragleave" && e.relatedTarget && app.contains(e.relatedTarget)) return;
        e.preventDefault();
        app.classList.remove("is-dragover");
      });
    });
    app.addEventListener("drop", (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        importMode = "";
        handleFiles(e.dataTransfer.files);
      }
    });

    window.addEventListener("resize", fitWindow);

    if (mq.addEventListener) {
      mq.addEventListener("change", () => {
        if (prefs.theme === "system") applyTheme();
      });
    } else if (mq.addListener) {
      mq.addListener(() => {
        if (prefs.theme === "system") applyTheme();
      });
    }
  }

  /* ------------------------------ boot ----------------------------- */
  loadPrefs();
  if (nativeMode) {
    applySavedProfileMeta();
    migrateFavoriteMeta();
    if (nativeInit.settings) {
      if (typeof nativeInit.settings.notifications === "boolean") settings.notifications = nativeInit.settings.notifications;
      if (typeof nativeInit.settings.autostart === "boolean") settings.autostart = nativeInit.settings.autostart;
      if (typeof nativeInit.settings.dnsLeak === "boolean") settings.dnsLeak = nativeInit.settings.dnsLeak;
      if (typeof nativeInit.settings.ipv4Only === "boolean") settings.ipv4Only = nativeInit.settings.ipv4Only;
      if (typeof nativeInit.settings.splitTunnel === "boolean") settings.splitTunnel = nativeInit.settings.splitTunnel;
      if (typeof nativeInit.settings.killSwitch === "boolean") settings.killSwitch = nativeInit.settings.killSwitch;
      if (typeof nativeInit.settings.autoReconnect === "boolean") settings.autoReconnect = nativeInit.settings.autoReconnect;
      if (typeof nativeInit.settings.simpleMode === "boolean") settings.simpleMode = nativeInit.settings.simpleMode;
      if (typeof nativeInit.settings.forceUdp53 === "boolean") settings.forceUdp53 = nativeInit.settings.forceUdp53;
      if (["system", "light", "dark"].includes(nativeInit.settings.theme)) prefs.theme = nativeInit.settings.theme;
      if (nativeInit.settings.closeHintSeen) prefs.closeHintSeen = true;
      if (nativeInit.settings.defaultId) prefs.defaultId = nativeInit.settings.defaultId;
      // Two-factor is server-driven; the row is informational.
      settings.twoFactor = false;
      if (nativeInit.user) {
        const user = String(nativeInit.user);
        const accountName = $(".account__text b");
        const avatar = $(".avatar");
        if (accountName) accountName.textContent = user;
        if (avatar) avatar.textContent = (user[0] || "L").toUpperCase();
      }
    }
  }
  if (nativeMode) nativeInit.diagnosticsLoaded = false;
  if (servers.some((s) => s.id === prefs.defaultId)) defaultId = prefs.defaultId;
  if (!servers.some((s) => s.id === activeId)) activeId = servers[0] ? servers[0].id : null;
  applyTheme();
  syncSettings();
  applyNativeRuntimeInfo();
  addNativeNotes();
  setCollapsed(prefs.collapsed, true);
  setWidth(prefs.width, true);
  renderIdentity();
  renderServers();
  if (nativeMode) {
    logs = [{ t: nowStamp(), level: "INFO", src: "app", msg: "Lumen started · OpenVPN engine ready" }];
  }
  renderAllLogs();
  if (nativeMode) {
    setupNativeBridge();
    measureNativeLatency();
    if (native.diagnostics) {
      native.diagnostics().then((diag) => {
        Object.assign(nativeInit, diag || {});
        nativeInit.diagnosticsLoaded = true;
        applyNativeRuntimeInfo();
      }).catch(() => {
        nativeInit.diagnosticsLoaded = true;
        applyNativeRuntimeInfo();
      });
    }
    setState(servers.length ? "disconnected" : "no-config");
    native.setTheme(prefs.theme);
    if (nativeInit.killSwitchRestoreFailed) {
      setKillSwitchAlert(nativeInit.killSwitchAlert || "默认路由恢复失败，恢复记录已保留。");
      window.setTimeout(() => showToast("网络仍被阻断", "Kill Switch 恢复未完成，恢复记录已保留；可在首页重试。", "error"), 600);
    }
    if (nativeInit.killSwitchRestored) {
      window.setTimeout(() => showToast("已恢复网络路由", "上次 Kill Switch 未正常退出，默认路由已还原。", "warning"), 900);
    }
  } else {
    setState("disconnected");
  }
  setPage(nativeMode && !servers.length ? "connect" : prefs.page, { focus: false });
  applySimpleMode();
  updateTray();
  initEvents();
  // a quiet first-run hint for the interaction model
  window.setTimeout(() => {
    if (app.hidden) return;
    if (currentState === "connected") return;
    addLog("INFO", "ui", "Prototype ready · use the console below to inspect every state");
  }, 800);

  // Hidden diagnostic hook for automated smoke tests (#diag).
  if (location.hash === "#diag") {
    window.__lumenDiag = {
      state: () => currentState,
      settings: () => settings,
      protocol: () => protocol,
      challenge: (payload) => openChallengeDialog(payload || {}),
      dismiss: () => dismissDialog(),
      toast: (title, body, kind) => showToast(title, body, kind),
    };
  }
})();
