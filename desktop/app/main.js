"use strict";

const {
  app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage,
  nativeTheme, Notification, shell, screen, safeStorage,
} = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
const { Engine, classifyText, readTail } = require("./engine");
const { KillSwitch } = require("./killswitch");

app.setName("Lumen");
const WIN11 = Number((os.release().split(".")[2] || 0)) >= 22000;
app.setAppUserModelId("Lumen.Desktop");

const APP_DATA = path.join(app.getPath("appData"), "Lumen");
const PROFILE_DIR = path.join(APP_DATA, "profiles");
const LOG_DIR = path.join(APP_DATA, "logs");
const SETTINGS_FILE = path.join(APP_DATA, "settings.json");
const CREDENTIALS_FILE = path.join(APP_DATA, "credentials.json");
const PID_FILE = path.join(APP_DATA, "engine.pid");
fs.mkdirSync(PROFILE_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });
app.setPath("userData", path.join(APP_DATA, "chromium"));

const DEFAULT_SETTINGS = {
  theme: "system",
  notifications: true,
  autostart: false,
  connectOnLaunch: false,
  closeHintSeen: false,
  defaultId: null,
  dnsLeak: true,
  ipv4Only: false,
  splitTunnel: false,
  killSwitch: false,
  autoReconnect: true,
  window: { width: 1000, height: 700 },
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let win = null;
let tray = null;
let quitting = false;
let engine = null;
let killSwitch = new KillSwitch({ rootDir: APP_DATA });
let killSwitchRestored = false;
let settings = loadSettings();
let lastTray = { state: "disconnected", label: "未连接", recent: [] };
let lastWindowState = "disconnected";
let authWindowShown = false;

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    return Object.assign({}, DEFAULT_SETTINGS, raw, {
      window: Object.assign({}, DEFAULT_SETTINGS.window, raw.window || {}),
    });
  } catch (err) {
    return Object.assign({}, DEFAULT_SETTINGS);
  }
}

function saveSettings(patch) {
  if (patch) settings = Object.assign({}, settings, patch);
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), "utf8");
  } catch (err) {
    console.error("settings write failed", err);
  }
}

function readCredentialMap() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return {};
    const raw = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, "utf8"));
    if (!raw || !raw.data) return {};
    const json = safeStorage.decryptString(Buffer.from(raw.data, "base64"));
    const map = JSON.parse(json);
    return map && typeof map === "object" ? map : {};
  } catch (err) {
    return {};
  }
}

function writeCredentialMap(map) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const encrypted = safeStorage.encryptString(JSON.stringify(map));
    fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify({ data: encrypted.toString("base64") }), "utf8");
    return true;
  } catch (err) {
    return false;
  }
}

function saveCredential(id, username, password) {
  if (!id) return false;
  const map = readCredentialMap();
  map[id] = { username: username || "", password: password || "" };
  return writeCredentialMap(map);
}

function getCredential(id) {
  if (!id) return null;
  const entry = readCredentialMap()[id];
  return entry && entry.username ? entry : null;
}

function deleteCredentials(ids) {
  const map = readCredentialMap();
  const list = ids ? new Set(ids) : null;
  if (!list) {
    Object.keys(map).forEach((key) => delete map[key]);
  } else {
    list.forEach((id) => delete map[id]);
  }
  writeCredentialMap(map);
}

function launcherPath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function applyAutostart() {
  try {
    const args = app.isPackaged ? ["--hidden"] : [app.getAppPath(), "--hidden"];
    app.setLoginItemSettings({
      openAtLogin: !!settings.autostart,
      path: launcherPath(),
      args,
    });
  } catch (err) {
    console.error("autostart failed", err);
  }
}

function bundledOpenVpnPath() {
  return path.join(__dirname, "resources", "openvpn", "bin", "openvpn.exe");
}

function findOpenVpn() {
  const env = process.env.OPENVPN;
  const candidates = [
    bundledOpenVpnPath(),
    env,
    "C:\\Program Files\\OpenVPN\\bin\\openvpn.exe",
    "C:\\Program Files (x86)\\OpenVPN\\bin\\openvpn.exe",
    path.join(process.env.ProgramFiles || "", "OpenVPN", "bin", "openvpn.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const out = spawnSync("where.exe", ["openvpn.exe"], { encoding: "utf8", windowsHide: true });
    const line = (out.stdout || "").split(/\r?\n/).find(Boolean);
    if (line && fs.existsSync(line.trim())) return line.trim();
  } catch (err) {}
  return "";
}

function isElevated() {
  try {
    const out = spawnSync("net", ["session"], { windowsHide: true });
    return out.status === 0;
  } catch (err) {
    return false;
  }
}

function bundledEngineDir() {
  return path.join(__dirname, "resources", "openvpn");
}

function tapctlPath() {
  const bundled = path.join(bundledEngineDir(), "bin", "tapctl.exe");
  if (fs.existsSync(bundled)) return bundled;
  const installed = path.join(path.dirname(findOpenVpn()), "tapctl.exe");
  return fs.existsSync(installed) ? installed : "";
}

function runAsync(file, args, timeoutMs) {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      resolve({ ok: false, code: -1, out: "", err: e.message });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (e) {}
    }, timeoutMs || 60000);
    child.stdout.on("data", (c) => { out += String(c); });
    child.stderr.on("data", (c) => { err += String(c); });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, out, err: err + e.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, out, err });
    });
  });
}

async function cleanupRuntimeConfigs() {
  try {
    for (const file of fs.readdirSync(PROFILE_DIR)) {
      if (/^runtime-.*\.conf$/i.test(file)) {
        try { fs.unlinkSync(path.join(PROFILE_DIR, file)); } catch (err) {}
      }
    }
  } catch (err) {}
}

function createRuntimeConfig(profile, overrides) {
  if (!overrides) return profile;
  let source = "";
  try { source = fs.readFileSync(profile.configPath, "utf8"); } catch (err) { return profile; }
  const lines = source.split(/\r?\n/);
  const output = [];
  let inBlock = false;
  const portChanged = Number(overrides.port) && Number(overrides.port) !== Number(profile.port);
  const port = Number(overrides.port) || profile.port || 1194;
  const cipherOverride = overrides.cipher && overrides.cipher !== "自动协商";
  const tlsOverride = overrides.tls && overrides.tls !== "自动";
  for (const raw of lines) {
    const line = raw.trim();
    if (line.match(/^<[a-zA-Z0-9_-]+>$/)) {
      inBlock = true;
      output.push(raw);
      continue;
    }
    if (line.match(/^<\/[a-zA-Z0-9_-]+>$/)) {
      inBlock = false;
      output.push(raw);
      continue;
    }
    if (inBlock) {
      output.push(raw);
      continue;
    }
    if (!line || line.startsWith("#") || line.startsWith(";")) {
      output.push(raw);
      continue;
    }
    const parts = line.split(/\s+/);
    const key = parts[0].toLowerCase();
    if (key === "proto" && overrides.transport) continue;
    if (key === "port" && portChanged) continue;
    if (key === "cipher" && cipherOverride) continue;
    if (key === "data-ciphers" && cipherOverride) continue;
    if (key === "tls-version-min" && tlsOverride) continue;
    if (key === "allow-compression") continue;
    if (key === "compress" && overrides.compress !== "自适应") continue;
    if (key === "remote") {
      const host = (parts[1] || "").replace(/^"|"$/g, "");
      if (host) {
        const ownPort = Number(parts[2]) || Number(parts[3]) || profile.port || 1194;
        output.push(`remote ${host} ${portChanged ? port : ownPort}`);
      }
      continue;
    }
    output.push(raw);
  }
  const prefix = [];
  if (overrides.transport) prefix.push(`proto ${String(overrides.transport).toLowerCase()}`);
  if (cipherOverride) prefix.push(`data-ciphers ${overrides.cipher}`);
  if (tlsOverride) prefix.push(`tls-version-min ${overrides.tls}`);
  if (overrides.compress) prefix.push(overrides.compress === "自适应" ? "allow-compression asym" : "allow-compression no");
  // Write the derived config next to the profile so relative cert/key paths keep working.
  const target = path.join(PROFILE_DIR, `runtime-${profile.id}-${Date.now()}.conf`);
  fs.writeFileSync(target, `${prefix.join("\n")}\n${output.join("\n")}\n`, "utf8");
  return Object.assign({}, profile, { configPath: target, name: `${profile.name} (runtime)` });
}

async function repairRuntime(options) {
  const opts = options || {};
  if (!isElevated()) return { ok: false, message: "需要管理员权限。", log: [] };
  const log = [];
  if (opts.installDrivers !== false) {
    const taps = [
      path.join(bundledEngineDir(), "driver", "tap", "OemVista.inf"),
      path.join(bundledEngineDir(), "driver", "dco", "ovpn-dco.inf"),
    ];
    for (const inf of taps) {
      if (!fs.existsSync(inf)) continue;
      const r = await runAsync("pnputil.exe", ["/add-driver", inf, "/install"], 90000);
      log.push(`pnputil ${path.basename(inf)}: ${r.code} ${(r.out || r.err || "").trim()}`);
    }
  }
  if (opts.restartService) {
    const r = await runAsync("powershell.exe", [
      "-NoProfile", "-Command",
      "if (Get-Service OpenVPNService -ErrorAction SilentlyContinue) { Restart-Service OpenVPNService -Force -ErrorAction Stop; 'restarted' } else { 'service not installed' }",
    ], 45000);
    log.push(`service: ${(r.out || r.err || "").trim()}`);
  }
  const tapctl = tapctlPath();
  let adapters = [];
  if (tapctl) {
    const list = await runAsync(tapctl, ["list"], 20000);
    adapters = String(list.out || "").split(/\r?\n/).filter((l) => /TAP|Wintun|ovpn-dco|DCO/i.test(l));
    log.push(`tapctl before: ${adapters.length} adapter(s)`);
    if (!adapters.length) {
      let create = await runAsync(tapctl, ["create", "--name", "Lumen"], 60000);
      if (!create.ok) {
        create = await runAsync(tapctl, ["create", "--name", "Lumen", "--hwid", "tap0901"], 60000);
      }
      log.push(`tapctl create: ${create.code} ${(create.out || create.err || "").trim()}`);
      const after = await runAsync(tapctl, ["list"], 20000);
      adapters = String(after.out || "").split(/\r?\n/).filter((l) => /TAP|Wintun|ovpn-dco|DCO/i.test(l));
    }
  }
  return { ok: adapters.length > 0, adapters: adapters.length, message: adapters.length ? "" : "没有创建可用的 TUN/TAP 适配器。", log };
}

function engineVersion() {
  try {
    const exe = findOpenVpn();
    if (!exe) return "OpenVPN 未安装";
    const out = spawnSync(exe, ["--version"], { encoding: "utf8", windowsHide: true, timeout: 4000 });
    const line = String(out.stdout || "").split(/\r?\n/).find((l) => /OpenVPN\s+[\d.]+/i.test(l));
    const match = line && line.match(/OpenVPN\s+[\d.]+/i);
    return match ? match[0] : "OpenVPN";
  } catch (err) {
    return "OpenVPN";
  }
}

function serviceStatus() {
  try {
    const out = spawnSync("powershell.exe", [
      "-NoProfile", "-Command",
      "(Get-Service OpenVPNService -ErrorAction SilentlyContinue).Status",
    ], { encoding: "utf8", windowsHide: true, timeout: 4000 });
    return String(out.stdout || "").trim() === "Running";
  } catch (err) {
    return false;
  }
}

function adapterCount() {
  try {
    const tapctl = tapctlPath();
    if (!tapctl) return 0;
    const out = spawnSync(tapctl, ["list"], { encoding: "utf8", windowsHide: true, timeout: 4000 });
    return String(out.stdout || "").split(/\r?\n/).filter((line) => /TAP|Wintun|ovpn-dco/i.test(line)).length;
  } catch (err) {
    return 0;
  }
}

function profileSignature(file) {
  try {
    return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  } catch (err) {
    return "";
  }
}

function parseProfile(file) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    return null;
  }
  const lines = text.split(/\r?\n/);
  let inline = "";
  const values = [];
  for (const raw of lines) {
    const line = raw.trim();
    const open = line.match(/^<([a-zA-Z0-9_-]+)>$/);
    if (open) { inline = open[1]; continue; }
    if (line.match(/^<\/[a-zA-Z0-9_-]+>$/)) { inline = ""; continue; }
    if (inline) continue;
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const clean = line.replace(/\s+#.*$/, "").trim();
    if (!clean) continue;
    values.push(clean.split(/\s+/));
  }
  const first = (key) => {
    const row = values.find((v) => v[0].toLowerCase() === key);
    return row ? row.slice(1) : null;
  };
  const remote = first("remote") || [];
  const host = (remote[0] || "").replace(/^"|"$/g, "");
  const remotePort = Number(remote[1]) || Number((first("port") || [])[0]) || 1194;
  const proto = (remote[2] || (first("proto") || [])[0] || "udp").toUpperCase();
  const dataCiphers = ((first("data-ciphers") || [])[0] || "").split(":");
  const cipher = (first("cipher") || [])[0] || dataCiphers.find((c) => /GCM|CHACHA|CBC/i.test(c)) || "自动协商";
  const tls = (first("tls-version-min") || [])[0] || "自动";
  const compression = first("allow-compression");
  const compress = compression && /no/i.test(compression[0]) ? "关闭" : first("compress") ? "自适应" : "关闭";
  const authRow = first("auth-user-pass");
  const authUserPass = !!authRow && !authRow[0];
  const dev = ((first("dev") || [])[0] || "tun").toLowerCase();
  const name = path.basename(file, path.extname(file)).slice(0, 48) || "OpenVPN";
  const id = crypto.createHash("sha1").update(file.toLowerCase()).digest("hex").slice(0, 10);
  return {
    id,
    name,
    country: "本地配置",
    cc: "OVPN",
    flag: "generic",
    host: host || "—",
    port: remotePort,
    proto,
    cipher,
    tls,
    compress,
    dev,
    authUserPass,
    configPath: file,
    latency: null,
    load: null,
    fav: false,
    recent: null,
  };
}

function listProfiles() {
  let files = [];
  try {
    files = fs.readdirSync(PROFILE_DIR).filter((f) => /\.ovpn$/i.test(f));
  } catch (err) {
    files = [];
  }
  const seen = new Set();
  const list = [];
  for (const file of files) {
    const full = path.join(PROFILE_DIR, file);
    const profile = parseProfile(full);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    list.push(profile);
  }
  list.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
  if (settings.defaultId && !list.some((p) => p.id === settings.defaultId)) {
    settings.defaultId = list[0] ? list[0].id : null;
    saveSettings();
  }
  if (!settings.defaultId && list[0]) {
    settings.defaultId = list[0].id;
    saveSettings();
  }
  return list;
}

function uniqueDestination(src) {
  const base = path.basename(src, path.extname(src)).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 60) || "profile";
  let dest = path.join(PROFILE_DIR, `${base}.ovpn`);
  let n = 2;
  while (fs.existsSync(dest)) {
    dest = path.join(PROFILE_DIR, `${base}-${n}.ovpn`);
    n += 1;
  }
  return dest;
}

function copyProfile(src) {
  const dest = uniqueDestination(src);
  fs.copyFileSync(src, dest);
  return dest;
}

function copyAuxiliaryFiles(dir) {
  try {
    for (const file of fs.readdirSync(dir)) {
      if (!/\.(crt|key|pem|p12|pfx|ta|tls|txt|conf)$/i.test(file)) continue;
      const dest = path.join(PROFILE_DIR, file);
      if (fs.existsSync(dest)) continue;
      fs.copyFileSync(path.join(dir, file), dest);
    }
  } catch (err) {}
}

function importPaths(paths) {
  const imported = [];
  const signatures = new Set(listProfiles().map((p) => profileSignature(p.configPath)));
  for (const src of paths) {
    if (!fs.existsSync(src)) continue;
    const sig = profileSignature(src);
    if (sig && signatures.has(sig)) continue;
    copyAuxiliaryFiles(path.dirname(src));
    const dest = copyProfile(src);
    imported.push(dest);
    if (sig) signatures.add(sig);
  }
  return { profiles: listProfiles(), imported: imported.map((p) => parseProfile(p)).filter(Boolean) };
}

async function migrateProfiles() {
  const dirs = [
    "C:\\Program Files\\OpenVPN\\config",
    "C:\\Program Files\\OpenVPN\\config-auto",
    path.join(os.homedir(), "OpenVPN", "config"),
    path.join(app.getPath("appData"), "OpenVPN", "config"),
  ];
  const signatures = new Set(listProfiles().map((p) => profileSignature(p.configPath)));
  const imported = [];
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /\.ovpn$/i.test(f)); } catch (err) { continue; }
    copyAuxiliaryFiles(dir);
    for (const file of files) {
      const src = path.join(dir, file);
      const sig = profileSignature(src);
      if (!sig || signatures.has(sig)) continue;
      const dest = copyProfile(src);
      signatures.add(sig);
      imported.push(dest);
    }
  }
  return { profiles: listProfiles(), imported: imported.map((p) => parseProfile(p)).filter(Boolean) };
}

function deleteProfiles(ids) {
  const set = new Set(ids || []);
  for (const profile of listProfiles()) {
    if (set.has(profile.id)) {
      try { fs.unlinkSync(profile.configPath); } catch (err) {}
    }
  }
  if (set.size) deleteCredentials(Array.from(set));
  if (settings.defaultId && set.has(settings.defaultId)) {
    settings.defaultId = null;
    saveSettings();
  }
  return listProfiles();
}

function deleteAllProfiles() {
  try {
    for (const file of fs.readdirSync(PROFILE_DIR)) {
      try {
        const full = path.join(PROFILE_DIR, file);
        if (fs.statSync(full).isFile()) fs.unlinkSync(full);
      } catch (err) {}
    }
  } catch (err) {}
  settings.defaultId = null;
  saveSettings();
  deleteCredentials(null);
  return [];
}

function profileById(id) {
  return listProfiles().find((p) => p.id === id) || null;
}

function openInEditor(file) {
  if (!file || !fs.existsSync(file)) return false;
  try {
    spawn("notepad.exe", [file], { detached: true, stdio: "ignore", windowsHide: false }).unref();
    return true;
  } catch (err) {
    shell.openPath(file).catch(() => {});
    return false;
  }
}

function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return {
    color: dark ? "#202020" : "#F3F3F3",
    symbolColor: dark ? "#FFFFFF" : "#5D5D5D",
    height: 48,
  };
}

function updateOverlay() {
  if (!win || win.isDestroyed()) return;
  if (!WIN11) {
    try { win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#202020" : "#F3F3F3"); } catch (err) {}
  }
  try {
    win.setTitleBarOverlay(overlayColors());
  } catch (err) {
    try {
      win.setTitleBarOverlay({
        color: nativeTheme.shouldUseDarkColors ? "#202020" : "#F3F3F3",
        symbolColor: nativeTheme.shouldUseDarkColors ? "#FFFFFF" : "#5D5D5D",
        height: 48,
      });
    } catch (err2) {}
  }
}

function iconForState(state) {
  const map = {
    connected: "tray-green.png",
    connecting: "tray-amber.png",
    reconnecting: "tray-amber.png",
    "auth-failed": "tray-red.png",
    "cert-expired": "tray-red.png",
    "needs-admin": "tray-red.png",
    "adapter-error": "tray-red.png",
    offline: "tray-red.png",
    disconnected: "tray-gray.png",
    "no-config": "tray-gray.png",
  };
  const file = path.join(__dirname, "assets", map[state] || "tray-gray.png");
  try { return nativeImage.createFromPath(file); } catch (err) { return nativeImage.createFromPath(path.join(__dirname, "assets", "lumen.ico")); }
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function hideWindow() {
  if (win && !win.isDestroyed()) win.hide();
}

function buildTrayMenu() {
  const recent = Array.isArray(lastTray.recent) ? lastTray.recent.slice(0, 3) : [];
  const items = recent.map((p) => ({
    label: p.name + (p.latency ? `  ·  ${p.latency} ms` : ""),
    click: () => {
      if (win && !win.isDestroyed()) win.webContents.send("tray:connect", p.id);
    },
  }));
  if (items.length) items.push({ type: "separator" });
  items.push({
    label: lastTray.state === "connected" ? "断开连接" : "连接当前节点",
    click: () => { if (win && !win.isDestroyed()) win.webContents.send("tray:toggle"); },
  });
  items.push({ label: "显示窗口", click: showWindow });
  items.push({ type: "separator" });
  items.push({ label: "退出 Lumen", click: quitApp });
  return Menu.buildFromTemplate(items);
}

function updateTray(payload) {
  if (payload) lastTray = Object.assign({}, lastTray, payload);
  if (!tray) return;
  tray.setImage(iconForState(lastTray.state));
  tray.setToolTip(`Lumen · ${lastTray.label || "未连接"}`);
  tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  if (tray) return;
  tray = new Tray(iconForState(lastTray.state));
  tray.setToolTip("Lumen · 未连接");
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", () => {
    if (win && !win.isDestroyed()) win.webContents.send("tray:toggle");
  });
  tray.on("double-click", showWindow);
}

async function quitApp() {
  if (quitting) return;
  quitting = true;
  try { if (win && !win.isDestroyed()) saveWindowBounds(); } catch (err) {}
  try { if (engine) await engine.disconnect(); } catch (err) {}
  try { if (killSwitch) await killSwitch.unlock(); } catch (err) {}
  try { if (tray) tray.destroy(); } catch (err) {}
  if (win && !win.isDestroyed()) win.destroy();
  app.quit();
}

function saveWindowBounds() {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  settings.window = { width: Math.max(860, bounds.width), height: Math.max(580, bounds.height) };
  saveSettings();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function captureForReview(file) {
  await sleep(1400);
  try {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(file, image.toPNG());
  } catch (err) {
    console.error("capture failed", err);
  }
  quitApp();
}

async function diagnoseLayout(file) {
  await sleep(1200);
  try {
    await win.webContents.executeJavaScript(`document.querySelector('.nav__item[data-page="settings"]')?.click(); true`, true);
    await sleep(500);
    const data = await win.webContents.executeJavaScript(`(() => {
      const rect = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height }; };
      const cs = getComputedStyle(document.querySelector('.titlebar'));
      return {
        inner: [innerWidth, innerHeight],
        native: document.documentElement.classList.contains('native'),
        titlebarPadding: [cs.paddingLeft, cs.paddingRight],
        titlebar: rect('.titlebar'),
        help: rect('#helpBtn'),
        captions: rect('.captions'),
        main: rect('#main'),
        sidebar: rect('.sidebar'),
        page: document.querySelector('#app').dataset.page,
        activePage: document.querySelector('.page.is-active')?.dataset.page,
        settingsActive: document.querySelector('#page-settings')?.classList.contains('is-active')
      };
    })()`, true);
    fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    fs.writeFileSync(file, String(err), "utf8");
  }
  quitApp();
}

async function runAutoTest() {
  const file = path.join(app.getPath("temp"), "lumen-auto-test.log");
  const write = (line) => {
    try { fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`); } catch (err) {}
    console.log("[test]", line);
  };
  const js = (code) => win.webContents.executeJavaScript(code, true);
  write("start");
  await sleep(1200);
  await js(`document.querySelector('#demoTheme [data-theme-choice="light"]')?.click(); true`);
  await sleep(300);
  write(`initial ${JSON.stringify(await js(`({state:document.querySelector('#app').dataset.state,page:document.querySelector('#app').dataset.page,empty:!document.querySelector('#connectEmpty').hidden})`))}`);
  await js(`document.querySelector('#importOpenVpnBtn')?.click(); true`);
  await sleep(4500);
  const profiles = await js(`({
    state:document.querySelector('#app').dataset.state,
    page:document.querySelector('#app').dataset.page,
    profiles:[...document.querySelectorAll('#srvList .srv[data-id]')].map(r=>r.dataset.id),
    count:document.querySelectorAll('#srvList .srv[data-id]').length
  })`);
  write(`after import ${JSON.stringify(profiles)}`);
  try {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(app.getPath("temp"), "lumen-auto-servers.png"), image.toPNG());
  } catch (err) {}
  if (!profiles.profiles.length) {
    write("no profiles, abort");
    quitApp();
    return;
  }
  await js(`document.querySelector('#srvList .srv[data-id]')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); true`);
  let pinged = false;
  for (let i = 0; i < 16; i += 1) {
    await sleep(2000);
    const snap = await js(`({
      state:document.querySelector('#app').dataset.state,
      detail:document.querySelector('#connectDetail').textContent.trim(),
      notice:document.querySelector('#notice').hidden ? "" : document.querySelector('#notice').innerText.replace(/\\s+/g,' ').trim(),
      logs:[...document.querySelectorAll('.logline')].slice(-5).map(l=>l.innerText.replace(/\\s+/g,' ').trim())
    })`);
    write(`t+${(i + 1) * 2}s ${JSON.stringify(snap)}`);
    if (snap.state === "connected" && !pinged) {
      pinged = true;
      spawn("ping.exe", ["-n", "4", "10.8.0.1"], { windowsHide: true, stdio: "ignore" });
      await sleep(3800);
      try {
        const image = await win.webContents.capturePage();
        fs.writeFileSync(path.join(app.getPath("temp"), "lumen-auto-connected.png"), image.toPNG());
        write("captured connected state");
      } catch (err) {
        write(`capture failed ${err.message}`);
      }
    }
    if (snap.state === "connected" && i > 2) break;
    if (["auth-failed", "cert-expired", "needs-admin", "adapter-error", "offline"].includes(snap.state)) break;
  }
  try {
    await js(`document.querySelector('.nav__item[data-page="settings"]')?.click(); true`);
    await sleep(1200);
    write(`settings page ${JSON.stringify(await js(`({dataset:document.querySelector('#app').dataset.page,active:document.querySelector('.page.is-active')?.dataset.page})`))}`);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(app.getPath("temp"), "lumen-auto-settings.png"), image.toPNG());
  } catch (err) { write(`settings capture failed ${err.message}`); }
  await js(`document.querySelector('#disconnectBtn')?.click(); true`);
  await sleep(3500);
  write(`after disconnect ${JSON.stringify(await js(`({state:document.querySelector('#app').dataset.state,detail:document.querySelector('#connectDetail').textContent.trim()})`))}`);
  write("done, quitting");
  quitApp();
}

function createWindow() {
  const w = Math.max(860, Number(settings.window.width) || 1000);
  const h = Math.max(580, Number(settings.window.height) || 700);
  win = new BrowserWindow({
    width: w,
    height: h,
    minWidth: 860,
    minHeight: 580,
    show: false,
    title: "Lumen",
    icon: path.join(__dirname, "assets", "lumen.ico"),
    backgroundColor: WIN11 ? "#00000000" : (nativeTheme.shouldUseDarkColors ? "#202020" : "#F3F3F3"),
    backgroundMaterial: WIN11 ? "mica" : "none",
    titleBarStyle: "hidden",
    titleBarOverlay: overlayColors(),
    roundedCorners: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  const startHidden = process.argv.includes("--hidden");
  win.once("ready-to-show", () => {
    updateOverlay();
    if (!startHidden) showWindow();
    createTray();
    if (settings.connectOnLaunch && settings.defaultId) {
      setTimeout(() => {
        if (win && !win.isDestroyed()) win.webContents.send("app:auto-connect");
      }, 900);
    }
  });

  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (win && !win.isDestroyed()) win.webContents.send("app:close-request");
  });

  win.on("resize", () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    settings.window = { width: b.width, height: b.height };
  });
  win.on("closed", () => { win = null; });
  win.on("minimize", () => {});
  win.on("restore", () => {});
  win.on("show", updateOverlay);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("before-input-event", (event, input) => {
    if ((input.control || input.meta) && input.key && input.key.toLowerCase() === "r") {
      event.preventDefault();
    }
    if (input.key === "F5") event.preventDefault();
  });
  win.webContents.on("render-process-gone", (event, details) => {
    console.error("renderer gone", details);
  });
  win.webContents.on("did-finish-load", () => {
    updateOverlay();
    if (win && !win.isDestroyed()) win.webContents.send("app:loaded");
    if (process.env.LUMEN_TEST_AUTO === "1") runAutoTest();
    if (process.env.LUMEN_CAPTURE) captureForReview(process.env.LUMEN_CAPTURE);
    if (process.env.LUMEN_DIAG) diagnoseLayout(process.env.LUMEN_DIAG);
  });
}

function relaunchElevated() {
  try {
    const exe = launcherPath().replace(/'/g, "''");
    const appPath = app.getAppPath();
    const args = app.isPackaged ? "" : ` -ArgumentList '"${appPath.replace(/'/g, "''")}"'`;
    const command = `Start-Process -FilePath '${exe}'${args} -Verb RunAs`;
    try { app.releaseSingleInstanceLock(); } catch (err) {}
    spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command], {
      windowsHide: true, detached: true, stdio: "ignore",
    }).unref();
    setTimeout(() => quitApp(), 700);
    return true;
  } catch (err) {
    return false;
  }
}

function setupEngine() {
  engine = new Engine({
    openvpnPath: findOpenVpn(),
    rootDir: APP_DATA,
    testNoPull: process.env.LUMEN_TEST_NOPULL === "1",
  });
  engine.on("state", (payload) => {
    lastWindowState = payload.state;
    if (win && !win.isDestroyed()) win.webContents.send("engine:state", payload);
    updateTray({ state: payload.state, label: labelForState(payload.state) });
  });
  engine.on("log", (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("engine:log", payload);
  });
  engine.on("bytes", (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("engine:bytes", payload);
  });
  engine.on("info", (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("engine:info", payload);
  });
  engine.on("auth-required", (payload) => {
    authWindowShown = true;
    showWindow();
    if (win && !win.isDestroyed()) win.webContents.send("engine:auth-required", payload);
  });
  engine.on("challenge-required", (payload) => {
    showWindow();
    if (win && !win.isDestroyed()) win.webContents.send("engine:challenge-required", payload);
  });
}

function labelForState(state) {
  const labels = {
    disconnected: "未连接",
    connecting: "正在连接…",
    connected: "已连接",
    reconnecting: "正在重连…",
    "auth-failed": "认证失败",
    "cert-expired": "证书已过期",
    "needs-admin": "需要管理员权限",
    "adapter-error": "适配器异常",
    "no-config": "还没有配置",
    offline: "网络不可用",
  };
  return labels[state] || "未连接";
}

function registerIpc() {
  ipcMain.on("app:init", (event) => {
    const profiles = listProfiles();
    event.returnValue = {
      profiles,
      settings,
      user: os.userInfo().username,
      openvpn: findOpenVpn(),
      openvpnVersion: engineVersion(),
      elevated: isElevated(),
      win11: WIN11,
      serviceRunning: serviceStatus(),
      adapterCount: adapterCount(),
      killSwitchRestored,
      killSwitchLocked: killSwitch.locked,
      version: app.getVersion(),
    };
  });

  ipcMain.handle("engine:connect", async (event, { id, credentials, overrides }) => {
    const profile = profileById(id);
    if (!profile) return { ok: false, state: "no-config", message: "配置文件不存在。" };
    try {
      if (settings.killSwitch) {
        // Routes may already be locked for another server. Relock around the new host
        // so DNS can resolve it before the physical default routes are removed again.
        if (killSwitch.locked && killSwitch.serverHost && killSwitch.serverHost !== profile.host) {
          await killSwitch.unlock();
        }
        if (!killSwitch.locked) {
          const locked = await killSwitch.lock(profile.host);
          if (!locked.ok) {
            settings.killSwitch = false;
            saveSettings();
            const lockError = new Error(locked.message || "Kill Switch 路由锁定失败。");
            lockError.state = "needs-admin";
            throw lockError;
          }
        }
      }
      const stored = credentials && credentials.username ? credentials : getCredential(id);
      const runtimeProfile = createRuntimeConfig(profile, overrides);
      await engine.connect(runtimeProfile, stored, {
        blockOutsideDns: !!settings.dnsLeak,
        blockIpv6: !!settings.ipv4Only,
        splitTunnel: !!settings.splitTunnel,
      });
      return { ok: true };
    } catch (err) {
      try { await engine.disconnect(); } catch (err2) {}
      const state = err.state || "needs-admin";
      if (win && !win.isDestroyed()) win.webContents.send("engine:state", { state, message: err.message });
      return { ok: false, state, message: err.message };
    }
  });

  ipcMain.handle("engine:disconnect", async () => {
    if (engine) await engine.disconnect();
    return true;
  });

  ipcMain.handle("engine:credentials", (event, credentials) => {
    if (engine) engine.provideCredentials(credentials || {});
    return true;
  });

  ipcMain.handle("engine:challenge", (event, response) => {
    if (engine) engine.provideChallenge(response);
    return true;
  });

  ipcMain.handle("killswitch:set", async (event, payload) => {
    const enabled = !!(payload && payload.enabled);
    if (enabled) {
      const profile = (payload && payload.id ? profileById(payload.id) : null)
        || (engine && engine.currentProfile)
        || profileById(settings.defaultId)
        || listProfiles()[0];
      if (!profile) return { ok: false, message: "没有可用于锁定路由的配置。" };
      const result = await killSwitch.lock(profile.host);
      if (!result.ok) return result;
      settings.killSwitch = true;
      saveSettings();
      return result;
    }
    const result = await killSwitch.unlock();
    settings.killSwitch = false;
    saveSettings();
    return result;
  });

  ipcMain.handle("killswitch:status", () => killSwitch.status());

  ipcMain.handle("runtime:repair", async (event, options) => {
    try { if (engine) await engine.disconnect(); } catch (err) {}
    return repairRuntime(options || {});
  });

  ipcMain.handle("runtime:status", () => ({
    openvpn: findOpenVpn(),
    bundled: fs.existsSync(bundledOpenVpnPath()),
    elevated: isElevated(),
    serviceRunning: serviceStatus(),
    adapterCount: adapterCount(),
  }));

  ipcMain.handle("profiles:import", async () => {
    const result = await dialog.showOpenDialog(win, {
      title: "导入 OpenVPN 配置",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "OpenVPN profile", extensions: ["ovpn"] }],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    return importPaths(result.filePaths);
  });

  ipcMain.handle("profiles:migrate", async () => migrateProfiles());

  ipcMain.handle("profiles:ping", async (event, items) => {
    const result = {};
    const list = Array.isArray(items) ? items.slice(0, 16) : [];
    await Promise.all(list.map((item) => new Promise((resolve) => {
      const host = (item && item.host) || "";
      if (!host || host === "—") { resolve(); return; }
      let out = "";
      let child;
      try {
        child = spawn("ping.exe", ["-n", "1", "-w", "1200", host], { windowsHide: true });
      } catch (err) { resolve(); return; }
      child.stdout.on("data", (chunk) => { out += String(chunk); });
      child.on("close", () => {
        const m = out.match(/(\d+)\s*ms/i);
        if (m) result[item.id] = Number(m[1]);
        resolve();
      });
      child.on("error", () => resolve());
    })));
    return result;
  });

  ipcMain.handle("profiles:delete", (event, ids) => deleteProfiles(ids || []));
  ipcMain.handle("profiles:delete-all", () => deleteAllProfiles());
  ipcMain.handle("profiles:open-config", (event, id) => {
    const profile = profileById(id);
    return profile ? openInEditor(profile.configPath) : false;
  });
  ipcMain.handle("profiles:open-folder", () => {
    shell.openPath(PROFILE_DIR).catch(() => {});
    return true;
  });

  ipcMain.handle("credentials:save", (event, payload) => {
    if (!payload || !payload.id) return false;
    return saveCredential(payload.id, payload.username, payload.password);
  });
  ipcMain.handle("credentials:delete", (event, id) => {
    deleteCredentials(id ? [id] : null);
    return true;
  });

  ipcMain.handle("settings:update", (event, patch) => {
    const safe = {};
    if (patch && typeof patch === "object") {
      if (typeof patch.notifications === "boolean") safe.notifications = patch.notifications;
      if (typeof patch.autostart === "boolean") safe.autostart = patch.autostart;
      if (typeof patch.connectOnLaunch === "boolean") safe.connectOnLaunch = patch.connectOnLaunch;
      if (typeof patch.closeHintSeen === "boolean") safe.closeHintSeen = patch.closeHintSeen;
      if (typeof patch.dnsLeak === "boolean") safe.dnsLeak = patch.dnsLeak;
      if (typeof patch.ipv4Only === "boolean") safe.ipv4Only = patch.ipv4Only;
      if (typeof patch.splitTunnel === "boolean") safe.splitTunnel = patch.splitTunnel;
      if (typeof patch.autoReconnect === "boolean") safe.autoReconnect = patch.autoReconnect;
      if (typeof patch.defaultId === "string" || patch.defaultId === null) safe.defaultId = patch.defaultId;
    }
    saveSettings(safe);
    if ("autostart" in safe) applyAutostart();
    return settings;
  });

  ipcMain.handle("app:set-theme", (event, theme) => {
    try {
      nativeTheme.themeSource = theme === "system" ? "system" : theme === "dark" ? "dark" : "light";
      settings.theme = theme;
      saveSettings();
      updateOverlay();
      return true;
    } catch (err) {
      return false;
    }
  });

  ipcMain.handle("app:hide", () => { hideWindow(); return true; });
  ipcMain.handle("app:show", () => { showWindow(); return true; });
  ipcMain.handle("app:quit", () => { quitApp(); return true; });
  ipcMain.handle("app:relaunch-elevated", () => relaunchElevated());

  ipcMain.handle("notification:show", (event, payload) => {
    if (!settings.notifications) return false;
    try {
      if (!Notification.isSupported()) return false;
      const notification = new Notification({
        title: (payload && payload.title) || "Lumen",
        body: (payload && payload.body) || "",
        icon: path.join(__dirname, "assets", "lumen.ico"),
        silent: false,
      });
      notification.on("click", showWindow);
      notification.show();
      return true;
    } catch (err) {
      return false;
    }
  });

  ipcMain.on("tray:update", (event, payload) => {
    updateTray(payload || {});
  });

  ipcMain.on("app:log", (event, line) => {
    if (process.env.LUMEN_DEBUG) console.log("[renderer]", line);
  });
}

app.on("second-instance", () => {
  showWindow();
});

app.on("before-quit", () => {
  quitting = true;
  try { if (engine) engine.disconnect(); } catch (err) {}
});

app.whenReady().then(async () => {
  nativeTheme.themeSource = settings.theme === "system" ? "system" : settings.theme === "dark" ? "dark" : "light";
  try {
    const restored = await killSwitch.restoreOnStartup();
    killSwitchRestored = !!restored.restored;
    if (killSwitchRestored) {
      settings.killSwitch = false;
      saveSettings();
    }
  } catch (err) {}
  if (settings.killSwitch && !killSwitch.locked) {
    const profile = profileById(settings.defaultId) || listProfiles()[0];
    if (profile) {
      const locked = await killSwitch.lock(profile.host);
      if (!locked.ok) {
        settings.killSwitch = false;
        saveSettings();
      }
    } else {
      settings.killSwitch = false;
      saveSettings();
    }
  }
  cleanupRuntimeConfigs();
  applyAutostart();
  registerIpc();
  setupEngine();
  createWindow();
  createTray();
  nativeTheme.on("updated", updateOverlay);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow();
  });
});

app.on("window-all-closed", () => {
  // Stay in the tray. Quit only through the tray / explicit action.
});
