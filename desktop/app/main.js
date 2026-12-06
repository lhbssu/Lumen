"use strict";

const {
  app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage,
  nativeTheme, Notification, shell, safeStorage,
} = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
const { Engine, readTail } = require("./engine");
const { KillSwitch } = require("./killswitch");
const { JsonStore, atomicWriteJson, validateSettings } = require("./store");
const { scanProfileSecurity } = require("./profile-security");
const { redactLog, cleanupLogs } = require("./log-manager");
const { findVpnInterface } = require("./network");

app.setName("Lumen");
const WIN11 = Number((os.release().split(".")[2] || 0)) >= 22000;
const STARTED_AT = Date.now();
app.setAppUserModelId("Lumen.Desktop");

const APP_DATA = path.join(app.getPath("appData"), "Lumen");
const PROFILE_DIR = path.join(APP_DATA, "profiles");
const LOG_DIR = path.join(APP_DATA, "logs");
const SETTINGS_FILE = path.join(APP_DATA, "settings.json");
const CREDENTIALS_FILE = path.join(APP_DATA, "credentials.json");
const PROFILE_META_FILE = path.join(APP_DATA, "profile-meta.json");
fs.mkdirSync(PROFILE_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });
app.setPath("userData", path.join(APP_DATA, "chromium"));

const DEFAULT_SETTINGS = {
  theme: "system",
  notifications: true,
  autostart: false,
  connectOnLaunch: false,
  trayClickToggle: false,
  closeHintSeen: false,
  simpleMode: true,
  forceUdp53: false,
  defaultId: null,
  dnsLeak: true,
  ipv4Only: true,
  splitTunnel: false,
  killSwitch: false,
  autoReconnect: true,
  window: { width: 1000, height: 700 },
};
const settingsStore = new JsonStore(SETTINGS_FILE, DEFAULT_SETTINGS, validateSettings);
const profileMetaStore = new JsonStore(PROFILE_META_FILE, { profiles: {} }, (raw) => {
  const result = { profiles: {} };
  const profiles = raw && raw.profiles && typeof raw.profiles === "object" ? raw.profiles : {};
  Object.keys(profiles).slice(0, 2000).forEach((id) => {
    const entry = profiles[id];
    if (!entry || typeof entry !== "object") return;
    const clean = {};
    if (typeof entry.favorite === "boolean") clean.favorite = entry.favorite;
    if (Number.isFinite(Number(entry.lastConnectedAt))) clean.lastConnectedAt = Number(entry.lastConnectedAt);
    if (entry.overrides && typeof entry.overrides === "object") clean.overrides = entry.overrides;
    if (entry.security && typeof entry.security === "object") clean.security = entry.security;
    result.profiles[id] = clean;
  });
  return result;
});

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
let killSwitchAlert = "";
let settings = settingsStore.load();
// Network protection is intentionally always on: these are strictly safer defaults,
// so they are not exposed as user choices.
settings.dnsLeak = true;
settings.ipv4Only = true;
settings.autoReconnect = true;
let profileMeta = profileMetaStore.load();
let lastTray = { state: "disconnected", label: "未连接", recent: [] };
let lastWindowState = "disconnected";
let authWindowShown = false;
let engineOperation = Promise.resolve();
const pendingImports = new Map();

function securityDigest(file) {
  try { return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"); } catch (err) { return ""; }
}

function dangerousSources(paths) {
  const result = [];
  (paths || []).forEach((file) => {
    try {
      const security = scanProfileSecurity(fs.readFileSync(file, "utf8"));
      if (security.dangerous) result.push({ file, name: path.basename(file), security });
    } catch (err) {}
  });
  return result;
}

function saveImportRequest(paths) {
  const dangerous = dangerousSources(paths);
  if (!dangerous.length) return null;
  const token = crypto.randomBytes(24).toString("hex");
  pendingImports.set(token, { paths: paths.slice(), expires: Date.now() + 10 * 60 * 1000 });
  for (const [key, request] of pendingImports) if (request.expires < Date.now()) pendingImports.delete(key);
  return { requiresConfirmation: true, token, dangerous };
}

function confirmedImportPaths(token) {
  const request = pendingImports.get(token);
  if (!request || request.expires < Date.now()) return null;
  pendingImports.delete(token);
  return request.paths;
}

function serializeEngineOperation(fn) {
  const next = engineOperation.then(fn, fn);
  engineOperation = next.then(() => {}, () => {});
  return next;
}

function saveSettings(patch) {
  try {
    settings = settingsStore.update(patch || {});
  } catch (err) {
    console.error("settings write failed", err);
  }
}

function saveProfileMeta() {
  try {
    profileMeta = profileMetaStore.update(profileMeta);
  } catch (err) {
    console.error("profile metadata write failed", err);
  }
}

function getProfileOverrides(id) {
  const entry = profileMeta.profiles[id];
  return entry && entry.overrides ? entry.overrides : null;
}

function profileHosts(profile) {
  const remotes = profile && Array.isArray(profile.remotes) ? profile.remotes.map((remote) => remote.host).filter(Boolean) : [];
  const hosts = remotes.length ? remotes : [profile && profile.host].filter(Boolean);
  return Array.from(new Set(hosts.filter((host) => host && host !== "—")));
}

function sameHostSet(left, right) {
  const a = Array.from(new Set((left || []).map((host) => String(host).toLowerCase()))).sort();
  const b = Array.from(new Set((right || []).map((host) => String(host).toLowerCase()))).sort();
  return a.length === b.length && a.every((host, index) => host === b[index]);
}

function recordConnectedProfile(id) {
  if (!id) return;
  const entry = profileMeta.profiles[id] || {};
  entry.lastConnectedAt = Date.now();
  profileMeta.profiles[id] = entry;
  saveProfileMeta();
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
    atomicWriteJson(CREDENTIALS_FILE, { data: encrypted.toString("base64") });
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
  return entry && (typeof entry.username === "string" || typeof entry.password === "string") ? entry : null;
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
  return path.join(__dirname.replace(`${path.sep}app.asar`, `${path.sep}app.asar.unpacked`), "resources", "openvpn", "bin", "openvpn.exe");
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

function bundledEngineDir() {
  return path.join(__dirname.replace(`${path.sep}app.asar`, `${path.sep}app.asar.unpacked`), "resources", "openvpn");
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
  const dirs = [PROFILE_DIR];
  try {
    for (const entry of fs.readdirSync(PROFILE_DIR, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(path.join(PROFILE_DIR, entry.name));
    }
  } catch (err) {}
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir); } catch (err) { continue; }
    for (const file of files) {
      if (/^runtime-.*\.conf$/i.test(file)) {
        try { fs.unlinkSync(path.join(dir, file)); } catch (err) {}
      }
    }
  }
}

function sanitizeOverrides(overrides) {
  if (!overrides || typeof overrides !== "object") return null;
  const safe = {};
  const transport = String(overrides.transport || "").toUpperCase();
  if (transport === "UDP" || transport === "TCP") safe.transport = transport;
  const port = Number(overrides.port);
  if (Number.isInteger(port) && port > 0 && port < 65536) safe.port = port;
  if (typeof overrides.cipher === "string" && /^[A-Za-z0-9:._-]{1,80}$/.test(overrides.cipher)) {
    if (overrides.cipher !== "自动协商") safe.cipher = overrides.cipher;
  }
  if (typeof overrides.tls === "string" && /^1\.[0-3]$/.test(overrides.tls)) {
    safe.tls = overrides.tls;
  }
  if (overrides.compress === "关闭" || overrides.compress === "自适应") {
    safe.compress = overrides.compress;
  }
  return Object.keys(safe).length ? safe : null;
}

function splitConfigLine(raw) {
  const text = String(raw || "");
  const hash = text.search(/\s+#/);
  if (hash >= 0) return { body: text.slice(0, hash).trim(), comment: text.slice(hash) };
  return { body: text.trim(), comment: "" };
}

function createRuntimeConfig(profile, rawOverrides) {
  const overrides = sanitizeOverrides(rawOverrides);
  if (!overrides) return profile;
  let source = "";
  try { source = fs.readFileSync(profile.configPath, "utf8"); } catch (err) { return profile; }
  const lines = source.split(/\r?\n/);
  const output = [];
  let blockName = "";
  let sawProto = false;
  let sawPort = false;
  let sawTls = false;
  let sawRemote = false;
  const portChanged = !!overrides.port;
  const transportChanged = !!overrides.transport;
  const cipherOverride = !!overrides.cipher;
  const tlsOverride = !!overrides.tls;
  const compressOverride = !!overrides.compress;

  for (const raw of lines) {
    const trimmed = raw.trim();
    const open = trimmed.match(/^<([a-zA-Z0-9_-]+)>$/);
    if (open) {
      blockName = open[1].toLowerCase();
      output.push(raw);
      continue;
    }
    if (/^<\/[a-zA-Z0-9_-]+>$/.test(trimmed)) {
      blockName = "";
      output.push(raw);
      continue;
    }
    // Only <connection> blocks are safe to rewrite; inline cert/key blocks must stay untouched.
    if (blockName && blockName !== "connection") {
      output.push(raw);
      continue;
    }
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) {
      output.push(raw);
      continue;
    }

    const { body, comment } = splitConfigLine(raw);
    const parts = body.split(/\s+/);
    const key = (parts[0] || "").toLowerCase();
    const suffix = comment ? ` ${comment.trim()}` : "";

    if (key === "proto" && transportChanged) {
      sawProto = true;
      output.push(`proto ${overrides.transport.toLowerCase()}${suffix}`);
      continue;
    }
    if (key === "port" && portChanged) {
      sawPort = true;
      output.push(`port ${overrides.port}${suffix}`);
      continue;
    }
    if ((key === "cipher" || key === "data-ciphers") && cipherOverride) {
      continue;
    }
    if (key === "tls-version-min" && tlsOverride) {
      sawTls = true;
      output.push(`tls-version-min ${overrides.tls}${suffix}`);
      continue;
    }
    if (key === "allow-compression" || key === "compress") {
      if (compressOverride) continue;
      output.push(raw);
      continue;
    }
    if (key === "remote") {
      sawRemote = true;
      if (!portChanged && !transportChanged) {
        output.push(raw);
        continue;
      }
      const tokens = parts.slice(1);
      if (!tokens.length) {
        output.push(raw);
        continue;
      }
      const portIndex = tokens.length > 1 && Number(tokens[1]) ? 1 : (tokens.length > 2 && Number(tokens[2]) ? 2 : -1);
      let protoIndex = tokens.length > 2 && !Number(tokens[2]) ? 2 : (tokens.length > 1 && !Number(tokens[1]) ? 1 : -1);
      if (portChanged) {
        if (portIndex >= 0) tokens[portIndex] = String(overrides.port);
        else {
          tokens.splice(1, 0, String(overrides.port));
          if (protoIndex >= 0) protoIndex += 1;
        }
      }
      if (transportChanged && protoIndex >= 0) {
        tokens[protoIndex] = overrides.transport.toLowerCase();
      }
      output.push(`remote ${tokens.join(" ")}${suffix}`);
      continue;
    }
    output.push(raw);
  }

  const prefix = [];
  if (transportChanged && !sawProto) prefix.push(`proto ${overrides.transport.toLowerCase()}`);
  if (portChanged && !sawPort && !sawRemote) prefix.push(`port ${overrides.port}`);
  if (cipherOverride) prefix.push(`data-ciphers ${overrides.cipher}`);
  if (tlsOverride && !sawTls) prefix.push(`tls-version-min ${overrides.tls}`);
  if (compressOverride) prefix.push(overrides.compress === "自适应" ? "allow-compression asym" : "allow-compression no");

  // Write the derived config next to the profile so relative cert/key paths keep working.
  const target = path.join(path.dirname(profile.configPath), `runtime-${profile.id}-${Date.now()}.conf`);
  fs.writeFileSync(target, `${prefix.join("\n")}\n${output.join("\n")}\n`, "utf8");
  return Object.assign({}, profile, { configPath: target, name: `${profile.name} (runtime)` });
}

async function repairRuntime(options) {
  const opts = options || {};
  if (!(await isElevatedAsync())) return { ok: false, message: "需要管理员权限。", log: [] };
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

async function engineVersionAsync() {
  const exe = findOpenVpn();
  if (!exe) return "OpenVPN 未安装";
  const r = await runAsync(exe, ["--version"], 4000);
  const line = String(r.out || "").split(/\r?\n/).find((l) => /OpenVPN\s+[\d.]+/i.test(l));
  const match = line && line.match(/OpenVPN\s+[\d.]+/i);
  return match ? match[0] : "OpenVPN";
}

async function isElevatedAsync() {
  const r = await runAsync("net", ["session"], 4000);
  return r.ok;
}

async function serviceStatusAsync() {
  const r = await runAsync("powershell.exe", [
    "-NoProfile", "-Command",
    "(Get-Service OpenVPNService -ErrorAction SilentlyContinue).Status",
  ], 5000);
  return String(r.out || "").trim() === "Running";
}

async function adapterCountAsync() {
  const tapctl = tapctlPath();
  if (!tapctl) return 0;
  const r = await runAsync(tapctl, ["list"], 5000);
  return String(r.out || "").split(/\r?\n/).filter((line) => /TAP|Wintun|ovpn-dco/i.test(line)).length;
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
  const remoteRows = [];
  for (const raw of lines) {
    const line = raw.trim();
    const open = line.match(/^<([a-zA-Z0-9_-]+)>$/);
    if (open) { inline = open[1]; continue; }
    if (line.match(/^<\/[a-zA-Z0-9_-]+>$/)) { inline = ""; continue; }
    if (inline && inline.toLowerCase() !== "connection") continue;
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const clean = line.replace(/\s+#.*$/, "").trim();
    if (!clean) continue;
    const row = clean.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+(.*))?$/) || [];
    const directive = row[1] || row[2] || row[3] || "";
    const rest = row[4] || "";
    const tokens = rest.match(/"[^"]*"|'[^']*'|\S+/g) || [];
    const parsed = [directive].concat(tokens.map((token) => token.replace(/^(['"])(.*)\1$/, "$2")));
    values.push(parsed);
    if (directive.toLowerCase() === "remote") remoteRows.push(parsed);
  }
  const first = (key) => {
    const row = values.find((v) => v[0].toLowerCase() === key);
    return row ? row.slice(1) : null;
  };
  const remote = remoteRows[0] ? remoteRows[0].slice(1) : (first("remote") || []);
  const host = remote[0] || "";
  const remotes = remoteRows.map((row) => ({
    host: row[1] || "",
    port: Number(row[2]) || Number((first("port") || [])[0]) || 1194,
    proto: String(row[3] || (first("proto") || [])[0] || "udp").toUpperCase(),
  })).filter((item) => item.host);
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
    remotes,
    security: scanProfileSecurity(text),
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

function profileConfigFiles() {
  const files = [];
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && /\.ovpn$/i.test(entry.name)) files.push(full);
      else if (entry.isDirectory() && depth < 1) walk(full, depth + 1);
    }
  };
  walk(PROFILE_DIR, 0);
  return files;
}

function listProfiles() {
  const seen = new Set();
  const list = [];
  for (const full of profileConfigFiles()) {
    const profile = parseProfile(full);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    list.push(profile);
  }
  list.forEach((profile) => {
    const meta = profileMeta.profiles[profile.id] || {};
    profile.fav = !!meta.favorite;
    profile.recentAt = Number(meta.lastConnectedAt) || null;
    profile.recent = profile.recentAt ? -profile.recentAt : null;
    profile.overrides = getProfileOverrides(profile.id);
  });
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

function safeFileName(value, fallback) {
  let base = String(value || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/[. ]+$/g, "").slice(0, 60);
  if (!base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) base = fallback;
  return base;
}

function uniqueProfileDir(src) {
  const base = safeFileName(path.basename(src, path.extname(src)), "profile");
  let dir = path.join(PROFILE_DIR, base);
  let n = 2;
  while (fs.existsSync(dir)) {
    dir = path.join(PROFILE_DIR, `${base}-${n}`);
    n += 1;
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function uniqueAttachment(dir, fileName) {
  const safe = safeFileName(fileName, "attachment");
  const ext = path.extname(safe);
  const stem = path.basename(safe, ext) || "attachment";
  let dest = path.join(dir, safe);
  let n = 2;
  while (fs.existsSync(dest)) {
    dest = path.join(dir, `${stem}-${n}${ext}`);
    n += 1;
  }
  return dest;
}

const ATTACHMENT_RE = /^\s*(ca|cert|key|tls-auth|tls-crypt|tls-crypt-v2|pkcs12|dh|crl-verify|extra-certs|auth-user-pass)\s+(.+?)\s*$/i;

function importOneProfile(src) {
  const dir = uniqueProfileDir(src);
  const dest = path.join(dir, path.basename(src));
  fs.copyFileSync(src, dest);

  const missing = [];
  const source = fs.readFileSync(src, "utf8");
  const out = [];
  for (const raw of source.split(/\r?\n/)) {
    const match = raw.match(ATTACHMENT_RE);
    if (!match) {
      out.push(raw);
      continue;
    }
    const value = match[2].trim().replace(/\s+#.*$/, "").trim();
    if (!value || value.startsWith("<") || value.startsWith("[[")) {
      out.push(raw);
      continue;
    }
    const quoted = value.match(/^"([^"]+)"\s*(.*)$/) || value.match(/^'([^']+)'\s*(.*)$/);
    const bits = quoted ? [quoted[1], quoted[2] || ""] : value.match(/^(\S+)\s*(.*)$/);
    if (!bits) {
      missing.push(value);
      out.push(raw);
      continue;
    }
    const fileValue = bits[1];
    const extra = bits[2] || "";
    const resolved = path.isAbsolute(fileValue) ? fileValue : path.join(path.dirname(src), fileValue);
    let isFile = false;
    try { isFile = fs.statSync(resolved).isFile(); } catch (err) { isFile = false; }
    if (!isFile) {
      missing.push(fileValue);
      out.push(raw);
      continue;
    }
    try {
      const copy = uniqueAttachment(dir, path.basename(resolved));
      fs.copyFileSync(resolved, copy);
      const name = path.basename(copy);
      const printed = /\s/.test(name) ? `"${name}"` : name;
      out.push(`${match[1]} ${printed}${extra ? ` ${extra}` : ""}`);
    } catch (err) {
      missing.push(fileValue);
      out.push(raw);
    }
  }
  fs.writeFileSync(dest, out.join("\n"), "utf8");
  return { dest, missing };
}

function importSources(paths) {
  const imported = [];
  const missing = [];
  const signatures = new Set(listProfiles().map((p) => profileSignature(p.configPath)));
  for (const src of paths) {
    if (!fs.existsSync(src)) continue;
    const sig = profileSignature(src);
    if (sig && signatures.has(sig)) continue;
    try {
      const result = importOneProfile(src);
      imported.push(result.dest);
      if (result.missing.length) missing.push({ profile: path.basename(src), files: result.missing });
      if (sig) signatures.add(sig);
    } catch (err) {
      missing.push({ profile: path.basename(src), files: [String(err.message || err)] });
    }
  }
  return { profiles: listProfiles(), imported: imported.map((p) => parseProfile(p)).filter(Boolean), missing };
}

function importPaths(paths, token) {
  const requested = token ? confirmedImportPaths(token) : paths;
  if (token && !requested) return { ok: false, error: "安全确认已过期，请重新导入配置。" };
  if (!token) {
    const confirmation = saveImportRequest(paths);
    if (confirmation) return confirmation;
  }
  const result = importSources(requested);
  result.imported.forEach((profile) => {
    const entry = profileMeta.profiles[profile.id] || {};
    entry.security = { acknowledged: true, digest: securityDigest(profile.configPath), at: Date.now() };
    profileMeta.profiles[profile.id] = entry;
  });
  if (result.imported.length) saveProfileMeta();
  return result;
}

async function migrateProfiles(token) {
  const dirs = [
    "C:\\Program Files\\OpenVPN\\config",
    "C:\\Program Files\\OpenVPN\\config-auto",
    path.join(os.homedir(), "OpenVPN", "config"),
    path.join(app.getPath("appData"), "OpenVPN", "config"),
  ];
  const sources = [];
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /\.ovpn$/i.test(f)); } catch (err) { continue; }
    for (const file of files) sources.push(path.join(dir, file));
  }
  if (!token) {
    const confirmation = saveImportRequest(sources);
    if (confirmation) return confirmation;
  }
  return importPaths(token ? token : sources, token || undefined);
}

function deleteProfiles(ids) {
  const set = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string"));
  for (const profile of listProfiles()) {
    if (!set.has(profile.id)) continue;
    const dir = path.dirname(profile.configPath);
    try {
      if (dir !== PROFILE_DIR && dir.startsWith(PROFILE_DIR + path.sep)) {
        const siblings = fs.readdirSync(dir).filter((f) => /\.ovpn$/i.test(f));
        if (siblings.length <= 1) fs.rmSync(dir, { recursive: true, force: true });
        else fs.unlinkSync(profile.configPath);
      } else {
        fs.unlinkSync(profile.configPath);
      }
    } catch (err) {}
  }
  if (set.size) deleteCredentials(Array.from(set));
  if (settings.defaultId && set.has(settings.defaultId)) {
    settings.defaultId = null;
    saveSettings();
  }
  set.forEach((id) => { delete profileMeta.profiles[id]; });
  saveProfileMeta();
  return listProfiles();
}

function deleteAllProfiles() {
  try {
    for (const entry of fs.readdirSync(PROFILE_DIR, { withFileTypes: true })) {
      try {
        const full = path.join(PROFILE_DIR, entry.name);
        fs.rmSync(full, { recursive: true, force: true });
      } catch (err) {}
    }
  } catch (err) {}
  settings.defaultId = null;
  saveSettings();
  deleteCredentials(null);
  profileMeta.profiles = {};
  saveProfileMeta();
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
  if (!win.isVisible()) win.show();
  win.moveTop();
  win.focus();
  app.focus({ steal: true });
}

function hideWindow() {
  if (win && !win.isDestroyed()) win.hide();
}

function buildTrayMenu() {
  const recent = Array.isArray(lastTray.recent) ? lastTray.recent.slice(0, 3) : [];
  const items = [];
  if (killSwitchAlert) {
    items.push({ label: `⚠ ${killSwitchAlert}`, enabled: false });
    items.push({ label: "重试恢复网络", click: () => { retryKillSwitchRestore(); } });
    items.push({ type: "separator" });
  }
  const recentItems = recent.map((p) => ({
    label: p.name + (p.latency ? `  ·  ${p.latency} ms` : ""),
    click: () => {
      if (win && !win.isDestroyed()) win.webContents.send("tray:connect", p.id);
    },
  }));
  if (recentItems.length) {
    items.push(...recentItems);
    items.push({ type: "separator" });
  }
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
  tray.setImage(iconForState(killSwitchAlert ? "needs-admin" : lastTray.state));
  tray.setToolTip(`Lumen · ${killSwitchAlert || lastTray.label || "未连接"}`);
  tray.setContextMenu(buildTrayMenu());
}

function broadcastKillSwitchState() {
  if (win && !win.isDestroyed()) {
    win.webContents.send("killswitch:state", {
      alert: killSwitchAlert,
      restoreFailed: !!killSwitch.restoreFailed,
      locked: !!killSwitch.locked,
      enabled: !!settings.killSwitch,
      watcherError: killSwitch.watcherError,
      lastError: killSwitch.lastError,
    });
  }
}

async function retryKillSwitchRestore() {
  const result = await killSwitch.retryRestore();
  killSwitchAlert = result && result.ok ? "" : "网络仍被阻断";
  updateTray();
  broadcastKillSwitchState();
  return result;
}

function createTray() {
  if (tray) return;
  tray = new Tray(iconForState(killSwitchAlert ? "needs-admin" : lastTray.state));
  tray.setToolTip(`Lumen · ${killSwitchAlert || "未连接"}`);
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", () => {
    if (settings.trayClickToggle) {
      if (win && !win.isDestroyed()) win.webContents.send("tray:toggle");
    } else {
      showWindow();
    }
  });
  tray.on("double-click", showWindow);
}

let shutdownPromise = null;
let shutdownComplete = false;

function quitApp() {
  if (shutdownPromise) return shutdownPromise;
  quitting = true;
  shutdownPromise = (async () => {
    try { if (win && !win.isDestroyed()) saveWindowBounds(); } catch (err) {}
    try { if (engine) await engine.disconnect(); } catch (err) { console.error("engine shutdown failed", err); }
    try { if (killSwitch) await killSwitch.unlock(); } catch (err) { console.error("route shutdown failed", err); }
  })().finally(() => {
    shutdownComplete = true;
    try { if (tray) tray.destroy(); } catch (err) {}
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(0);
  });
  return shutdownPromise;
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

async function runUiSmokeTest(file) {
  const result = { ok: false, checks: [] };
  try {
    await sleep(800);
    const initial = await win.webContents.executeJavaScript(`({
      title: document.title,
      native: document.documentElement.classList.contains('native'),
      state: document.querySelector('#app').dataset.state,
      scripts: [...document.scripts].map(s => s.src),
      hasNativeBridge: !!window.lumenNative
    })`, true);
    result.initial = initial;
    result.checks.push({ name: "renderer", ok: initial.native && initial.hasNativeBridge && initial.scripts.every((src) => src.startsWith("file:")) });
    await win.webContents.executeJavaScript(`document.querySelector('.nav__item[data-page="settings"]')?.click(); true`, true);
    await sleep(100);
    result.settings = await win.webContents.executeJavaScript(`document.querySelector('#app').dataset.page`, true);
    result.checks.push({ name: "navigation", ok: result.settings === "settings" });
    result.ok = result.checks.every((check) => check.ok);
  } catch (err) {
    result.error = String(err.stack || err);
  }
  fs.writeFileSync(file, JSON.stringify(result, null, 2), "utf8");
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
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  const startHidden = process.argv.includes("--hidden");
  win.once("ready-to-show", () => {
    updateOverlay();
    if (process.env.LUMEN_DEBUG || process.env.LUMEN_STARTUP) {
      console.info(`[startup] window ready in ${Date.now() - STARTED_AT} ms`);
    }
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
  win.webContents.on("will-navigate", (event, url) => {
    try {
      const current = new URL(win.webContents.getURL());
      const target = new URL(url);
      if (current.protocol === "file:" && target.protocol === "file:" && current.pathname === target.pathname) return;
    } catch (err) {}
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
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
    if (!app.isPackaged && process.env.LUMEN_TEST_AUTO === "1") runAutoTest();
    if (!app.isPackaged && process.env.LUMEN_CAPTURE) captureForReview(process.env.LUMEN_CAPTURE);
    if (!app.isPackaged && process.env.LUMEN_DIAG) diagnoseLayout(process.env.LUMEN_DIAG);
    if (!app.isPackaged && process.env.LUMEN_UI_SMOKE) runUiSmokeTest(process.env.LUMEN_UI_SMOKE);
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
    if (payload.state === "connected" && payload.localIp && killSwitch.locked) {
      findVpnInterface(payload.localIp).then((adapter) => {
        if (engine && engine.connected && engine.localIp === payload.localIp) {
          killSwitch.setTrustedVpnInterface(adapter.ifIndex, adapter.alias);
        }
      }).catch((err) => {
        killSwitch.watcherError = { message: err.message, operation: "identify-vpn-interface", at: new Date().toISOString() };
        broadcastKillSwitchState();
      });
    } else if (["disconnected", "reconnecting"].includes(payload.state)) {
      killSwitch.clearTrustedVpnInterface();
    }
    if (win && !win.isDestroyed()) win.webContents.send("engine:state", payload);
    updateTray({ state: payload.state, label: labelForState(payload.state) });
    broadcastKillSwitchState();
  });
  engine.on("log", (payload) => {
    const clean = Object.assign({}, payload, { message: redactLog(payload.message) });
    if (win && !win.isDestroyed()) win.webContents.send("engine:log", clean);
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

function isTrustedIpc(event) {
  if (!win || win.isDestroyed()) return false;
  if (!event || event.sender !== win.webContents) return false;
  let url = "";
  try { url = event.sender.getURL() || ""; } catch (err) { url = ""; }
  if (!url) {
    try { url = (event.senderFrame && event.senderFrame.url) || ""; } catch (err) { url = ""; }
  }
  try {
    const current = new URL(win.webContents.getURL());
    const source = new URL(url);
    return current.protocol === "file:" && source.protocol === "file:" && current.pathname === source.pathname;
  } catch (err) {
    return false;
  }
}

function secureHandle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "untrusted_sender" };
    return fn(event, ...args);
  });
}

function registerIpc() {
  ipcMain.on("app:init", (event) => {
    if (!isTrustedIpc(event)) {
      event.returnValue = { profiles: [], settings: DEFAULT_SETTINGS, win11: WIN11, version: app.getVersion() };
      return;
    }
    // Keep this synchronous path small. Driver/service/engine probes run in app:diagnostics.
    event.returnValue = {
      profiles: listProfiles(),
      settings,
      user: os.userInfo().username,
      win11: WIN11,
      killSwitchRestored,
      killSwitchLocked: killSwitch.locked,
      killSwitchRestoreFailed: !!killSwitch.restoreFailed || !!killSwitchAlert,
      killSwitchAlert,
      version: app.getVersion(),
    };
  });

  secureHandle("app:diagnostics", async () => {
    const [openvpnVersion, elevated, serviceRunning, adapterCountValue] = await Promise.all([
      engineVersionAsync(),
      isElevatedAsync(),
      serviceStatusAsync(),
      adapterCountAsync(),
    ]);
    return {
      openvpn: findOpenVpn(),
      openvpnVersion,
      elevated,
      serviceRunning,
      adapterCount: adapterCountValue,
    };
  });

  secureHandle("engine:connect", (event, payload) => serializeEngineOperation(async () => {
    if (!payload || typeof payload !== "object" || typeof payload.id !== "string") {
      return { ok: false, state: "no-config", message: "无效的连接请求。" };
    }
    const id = payload.id;
    const credentials = payload.credentials && typeof payload.credentials === "object"
      ? {
          username: String(payload.credentials.username || "").slice(0, 256),
          password: String(payload.credentials.password || "").slice(0, 1024),
        }
      : null;
    const overrides = payload.overrides && typeof payload.overrides === "object" ? payload.overrides : null;
    const profile = profileById(id);
    if (!profile) return { ok: false, state: "no-config", message: "配置文件不存在。" };
    try {
      if (profile.security && profile.security.dangerous) {
        const acknowledged = profileMeta.profiles[id] && profileMeta.profiles[id].security;
        if (!acknowledged || acknowledged.digest !== securityDigest(profile.configPath)) {
          const confirmation = saveImportRequest([profile.configPath]);
          return Object.assign({ ok: false, state: "disconnected" }, confirmation);
        }
      }
      if (settings.killSwitch) {
        // Routes may already be locked for another server. Relock around the new host
        // so DNS can resolve it before the physical default routes are removed again.
        const desiredHosts = profileHosts(profile);
        const lockedHosts = String(killSwitch.serverHost || "").split(",").map((host) => host.trim()).filter(Boolean);
        if (killSwitch.locked && killSwitch.serverHost && !sameHostSet(desiredHosts, lockedHosts)) {
          const unlocked = await killSwitch.unlock();
          if (!unlocked.ok && unlocked.restoreFailed) {
            killSwitchAlert = "网络仍被阻断";
            settings.killSwitch = false;
            saveSettings();
            updateTray();
            broadcastKillSwitchState();
            const restoreError = new Error(unlocked.message || "Kill Switch 路由恢复失败。");
            restoreError.state = "needs-admin";
            throw restoreError;
          }
        }
        if (!killSwitch.locked) {
          const locked = await killSwitch.lock(desiredHosts);
          if (!locked.ok) {
            if (locked.restoreFailed) killSwitchAlert = "网络仍被阻断";
            settings.killSwitch = false;
            saveSettings();
            updateTray();
            broadcastKillSwitchState();
            const lockError = new Error(locked.message || "Kill Switch 路由锁定失败。");
            lockError.state = "needs-admin";
            throw lockError;
          }
          killSwitchAlert = "";
          updateTray();
          broadcastKillSwitchState();
        }
      }
      const stored = credentials && credentials.username ? credentials : getCredential(id);
      const baseOverrides = overrides || getProfileOverrides(id);
      const selectedOverrides = settings.forceUdp53
        ? Object.assign({}, baseOverrides || {}, { transport: "UDP", port: 53 })
        : baseOverrides;
      const runtimeProfile = createRuntimeConfig(profile, selectedOverrides);
      if (overrides) {
        const entry = profileMeta.profiles[id] || {};
        entry.overrides = sanitizeOverrides(overrides);
        profileMeta.profiles[id] = entry;
        saveProfileMeta();
      }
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
  }));

  secureHandle("engine:disconnect", () => serializeEngineOperation(async () => {
    if (engine) await engine.disconnect();
    return true;
  }));

  secureHandle("engine:credentials", (event, credentials) => {
    if (engine) engine.provideCredentials(credentials || {});
    return true;
  });

  secureHandle("engine:challenge", (event, response) => {
    if (engine) engine.provideChallenge(response);
    return true;
  });

  secureHandle("killswitch:set", async (event, payload) => {
    if (!payload || typeof payload !== "object") return { ok: false, message: "无效的请求。" };
    const enabled = payload.enabled === true;
    if (enabled) {
      const profile = (typeof payload.id === "string" && payload.id ? profileById(payload.id) : null)
        || (engine && engine.currentProfile)
        || profileById(settings.defaultId)
        || listProfiles()[0];
      if (!profile) return { ok: false, message: "没有可用于锁定路由的配置。" };
      const result = await killSwitch.lock(profileHosts(profile));
      if (!result.ok) {
        if (result.restoreFailed) killSwitchAlert = "网络仍被阻断";
        updateTray();
        broadcastKillSwitchState();
        return result;
      }
      killSwitchAlert = "";
      settings.killSwitch = true;
      saveSettings();
      if (engine && engine.connected && engine.localIp) {
        try {
          const adapter = await findVpnInterface(engine.localIp);
          killSwitch.setTrustedVpnInterface(adapter.ifIndex, adapter.alias);
        } catch (err) {
          killSwitch.watcherError = { message: err.message, operation: "identify-vpn-interface", at: new Date().toISOString() };
        }
      }
      updateTray();
      broadcastKillSwitchState();
      return result;
    }
    const result = await killSwitch.unlock();
    settings.killSwitch = false;
    saveSettings();
    killSwitchAlert = result && result.ok ? "" : "网络仍被阻断";
    updateTray();
    broadcastKillSwitchState();
    return result;
  });

  secureHandle("killswitch:status", () => killSwitch.status());

  secureHandle("killswitch:restore", async () => {
    const result = await retryKillSwitchRestore();
    if (result && result.ok) {
      settings.killSwitch = false;
      saveSettings();
    }
    return result;
  });

  secureHandle("runtime:repair", async (event, options) => {
    const safe = options && typeof options === "object"
      ? { installDrivers: options.installDrivers !== false, restartService: options.restartService === true }
      : {};
    try { if (engine) await engine.disconnect(); } catch (err) {}
    return repairRuntime(safe);
  });

  secureHandle("runtime:status", async () => ({
    openvpn: findOpenVpn(),
    bundled: fs.existsSync(bundledOpenVpnPath()),
    elevated: await isElevatedAsync(),
    serviceRunning: await serviceStatusAsync(),
    adapterCount: await adapterCountAsync(),
  }));

  secureHandle("logs:cleanup", () => {
    try {
      return cleanupLogs(LOG_DIR, { maxAgeDays: 1, maxBytes: 1024 * 1024, exclude: engine && engine.logFile });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  secureHandle("logs:export-diagnostics", async () => {
    const result = await dialog.showSaveDialog(win, {
      title: "导出脱敏诊断日志",
      defaultPath: path.join(app.getPath("documents"), `lumen-diagnostics-${new Date().toISOString().slice(0, 10)}.log`),
      filters: [{ name: "Log", extensions: ["log", "txt"] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const diagnostics = await Promise.all([engineVersionAsync(), isElevatedAsync(), serviceStatusAsync(), adapterCountAsync()]);
    const header = [
      `Lumen ${app.getVersion()}`, `Windows ${os.release()}`, `OpenVPN ${diagnostics[0]}`,
      `Elevated ${diagnostics[1]}`, `OpenVPNService ${diagnostics[2]}`, `Adapters ${diagnostics[3]}`,
      `State ${lastWindowState}`, `KillSwitch ${JSON.stringify(killSwitch.status())}`, "",
    ].join("\r\n");
    const tail = redactLog(readTail(engine && engine.logFile, 500));
    fs.writeFileSync(result.filePath, `${header}\r\n${tail}\r\n`, "utf8");
    return { ok: true, file: result.filePath };
  });

  secureHandle("profiles:import", async (event, payload) => {
    if (payload && payload.token) return importPaths([], payload.token);
    const result = await dialog.showOpenDialog(win, {
      title: "导入 OpenVPN 配置",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "OpenVPN profile", extensions: ["ovpn"] }],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    return importPaths(result.filePaths);
  });

  secureHandle("profiles:migrate", async (event, payload) => migrateProfiles(payload && payload.token));
  secureHandle("profiles:confirm-security", (event, payload) => {
    if (!payload || typeof payload.token !== "string") return { ok: false, error: "无效的确认请求。" };
    const paths = confirmedImportPaths(payload.token);
    if (!paths || !paths.length) return { ok: false, error: "安全确认已过期，请重试。" };
    const profile = listProfiles().find((item) => item.configPath === paths[0]);
    if (profile) {
      const entry = profileMeta.profiles[profile.id] || {};
      entry.security = { acknowledged: true, digest: securityDigest(profile.configPath), at: Date.now() };
      profileMeta.profiles[profile.id] = entry;
      saveProfileMeta();
      return { ok: true, profile };
    }
    const result = importSources(paths);
    result.imported.forEach((item) => {
      const entry = profileMeta.profiles[item.id] || {};
      entry.security = { acknowledged: true, digest: securityDigest(item.configPath), at: Date.now() };
      profileMeta.profiles[item.id] = entry;
    });
    if (result.imported.length) saveProfileMeta();
    result.ok = true;
    return result;
  });
  secureHandle("profiles:update-meta", (event, payload) => {
    if (!payload || typeof payload.id !== "string" || !profileById(payload.id)) return false;
    const entry = profileMeta.profiles[payload.id] || {};
    if (typeof payload.favorite === "boolean") entry.favorite = payload.favorite;
    profileMeta.profiles[payload.id] = entry;
    saveProfileMeta();
    return true;
  });

  secureHandle("profiles:ping", async (event, items) => {
    const result = {};
    const list = Array.isArray(items) ? items.slice(0, 16) : [];
    await Promise.all(list.map((item) => new Promise((resolve) => {
      const id = item && typeof item.id === "string" ? item.id : "";
      const profile = id ? profileById(id) : null;
      const host = profile ? profile.host : "";
      if (!profile) { resolve(); return; }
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

  secureHandle("profiles:connected", (event, payload) => {
    if (payload && typeof payload.id === "string" && profileById(payload.id)) recordConnectedProfile(payload.id);
    return true;
  });
  secureHandle("profiles:delete", (event, ids) => deleteProfiles(ids || []));
  secureHandle("profiles:delete-all", () => deleteAllProfiles());
  secureHandle("profiles:open-config", (event, id) => {
    if (typeof id !== "string") return false;
    const profile = profileById(id);
    return profile ? openInEditor(profile.configPath) : false;
  });
  secureHandle("profiles:open-folder", () => {
    shell.openPath(PROFILE_DIR).catch(() => {});
    return true;
  });

  secureHandle("credentials:save", (event, payload) => {
    if (!payload || typeof payload !== "object" || typeof payload.id !== "string") return false;
    const username = String(payload.username || "").slice(0, 256);
    const password = String(payload.password || "").slice(0, 1024);
    return saveCredential(payload.id, username, password);
  });
  secureHandle("credentials:delete", (event, id) => {
    deleteCredentials(typeof id === "string" ? [id] : null);
    return true;
  });

  secureHandle("settings:update", (event, patch) => {
    const safe = {};
    if (patch && typeof patch === "object") {
      if (typeof patch.notifications === "boolean") safe.notifications = patch.notifications;
      if (typeof patch.autostart === "boolean") safe.autostart = patch.autostart;
      if (typeof patch.connectOnLaunch === "boolean") safe.connectOnLaunch = patch.connectOnLaunch;
      if (typeof patch.trayClickToggle === "boolean") safe.trayClickToggle = patch.trayClickToggle;
      if (typeof patch.closeHintSeen === "boolean") safe.closeHintSeen = patch.closeHintSeen;
      if (typeof patch.simpleMode === "boolean") safe.simpleMode = patch.simpleMode;
      if (typeof patch.forceUdp53 === "boolean") safe.forceUdp53 = patch.forceUdp53;
      if (typeof patch.splitTunnel === "boolean") safe.splitTunnel = patch.splitTunnel;
      if (typeof patch.defaultId === "string" || patch.defaultId === null) safe.defaultId = patch.defaultId;
    }
    saveSettings(safe);
    if ("autostart" in safe) applyAutostart();
    return settings;
  });

  secureHandle("app:set-theme", (event, theme) => {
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

  secureHandle("app:hide", () => { hideWindow(); return true; });
  secureHandle("app:show", () => { showWindow(); return true; });
  secureHandle("app:quit", () => { quitApp(); return true; });
  secureHandle("app:relaunch-elevated", () => relaunchElevated());

  secureHandle("notification:show", (event, payload) => {
    if (!settings.notifications) return false;
    try {
      if (!Notification.isSupported()) return false;
      const notification = new Notification({
        title: String((payload && payload.title) || "Lumen").slice(0, 120),
        body: String((payload && payload.body) || "").slice(0, 500),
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
    if (!isTrustedIpc(event)) return;
    const safe = payload && typeof payload === "object" ? payload : {};
    updateTray({
      state: typeof safe.state === "string" ? safe.state : lastTray.state,
      label: typeof safe.label === "string" ? safe.label.slice(0, 80) : lastTray.label,
      recent: Array.isArray(safe.recent) ? safe.recent.slice(0, 3) : lastTray.recent,
    });
  });

  ipcMain.on("app:log", (event, line) => {
    if (!isTrustedIpc(event)) return;
    if (process.env.LUMEN_DEBUG) console.log("[renderer]", String(line || "").slice(0, 2000));
  });
}

app.on("second-instance", () => {
  showWindow();
});

app.on("before-quit", (event) => {
  if (shutdownComplete) return;
  event.preventDefault();
  quitApp();
});

app.whenReady().then(async () => {
  nativeTheme.themeSource = settings.theme === "system" ? "system" : settings.theme === "dark" ? "dark" : "light";
  try {
    const restored = await killSwitch.restoreOnStartup();
    killSwitchRestored = !!restored.restored;
    if (restored.restoreFailed) {
      killSwitchAlert = "网络仍被阻断";
      settings.killSwitch = false;
      saveSettings();
    } else if (killSwitchRestored) {
      settings.killSwitch = false;
      saveSettings();
    }
  } catch (err) {}
  if (settings.killSwitch && !killSwitch.locked) {
    const profile = profileById(settings.defaultId) || listProfiles()[0];
    if (profile) {
      const locked = await killSwitch.lock(profileHosts(profile));
      if (!locked.ok && locked.restoreFailed) {
        killSwitchAlert = "网络仍被阻断";
        settings.killSwitch = false;
        saveSettings();
      } else if (!locked.ok) {
        settings.killSwitch = false;
        saveSettings();
      }
    } else {
      settings.killSwitch = false;
      saveSettings();
    }
  }
  cleanupRuntimeConfigs();
  cleanupLogs(LOG_DIR);
  try { Engine.recoverStaleEngine(APP_DATA); } catch (err) { console.error("stale engine recovery failed", err); }
  applyAutostart();
  registerIpc();
  setupEngine();
  createWindow();
  createTray();
  updateTray();
  nativeTheme.on("updated", updateOverlay);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow();
  });
});

app.on("window-all-closed", () => {
  // Stay in the tray. Quit only through the tray / explicit action.
});
