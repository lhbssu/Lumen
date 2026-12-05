"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const init = ipcRenderer.sendSync("app:init");

const api = {
  isNative: true,
  init,
  diagnostics: () => ipcRenderer.invoke("app:diagnostics"),
  connect: (id, credentials, overrides) => ipcRenderer.invoke("engine:connect", { id, credentials: credentials || null, overrides: overrides || null }),
  disconnect: () => ipcRenderer.invoke("engine:disconnect"),
  provideCredentials: (credentials) => ipcRenderer.invoke("engine:credentials", credentials),
  provideChallenge: (response) => ipcRenderer.invoke("engine:challenge", response),
  saveCredentials: (payload) => ipcRenderer.invoke("credentials:save", payload),
  deleteCredentials: (id) => ipcRenderer.invoke("credentials:delete", id),
  importProfiles: (mode) => ipcRenderer.invoke("profiles:import", mode),
  confirmProfileSecurity: (token) => ipcRenderer.invoke("profiles:confirm-security", { token }),
  migrateProfiles: (payload) => ipcRenderer.invoke("profiles:migrate", payload),
  updateProfileMeta: (payload) => ipcRenderer.invoke("profiles:update-meta", payload),
  recordConnected: (id) => ipcRenderer.invoke("profiles:connected", { id }),
  measureLatency: (items) => ipcRenderer.invoke("profiles:ping", items),
  repairRuntime: (options) => ipcRenderer.invoke("runtime:repair", options || {}),
  runtimeStatus: () => ipcRenderer.invoke("runtime:status"),
  cleanupLogs: () => ipcRenderer.invoke("logs:cleanup"),
  exportDiagnostics: () => ipcRenderer.invoke("logs:export-diagnostics"),
  setKillSwitch: (enabled, id) => ipcRenderer.invoke("killswitch:set", { enabled: !!enabled, id: id || "" }),
  killSwitchStatus: () => ipcRenderer.invoke("killswitch:status"),
  restoreKillSwitch: () => ipcRenderer.invoke("killswitch:restore"),
  deleteProfiles: (ids) => ipcRenderer.invoke("profiles:delete", ids),
  deleteAllProfiles: () => ipcRenderer.invoke("profiles:delete-all"),
  openConfig: (id) => ipcRenderer.invoke("profiles:open-config", id),
  openFolder: () => ipcRenderer.invoke("profiles:open-folder"),
  saveSettings: (patch) => ipcRenderer.invoke("settings:update", patch),
  setTheme: (theme) => ipcRenderer.invoke("app:set-theme", theme),
  setDefault: (id) => ipcRenderer.invoke("settings:update", { defaultId: id }),
  notify: (title, body) => ipcRenderer.invoke("notification:show", { title, body }),
  updateTray: (payload) => ipcRenderer.send("tray:update", payload),
  hideToTray: () => ipcRenderer.invoke("app:hide"),
  showWindow: () => ipcRenderer.invoke("app:show"),
  quit: () => ipcRenderer.invoke("app:quit"),
  relaunchElevated: () => ipcRenderer.invoke("app:relaunch-elevated"),
  log: (line) => ipcRenderer.send("app:log", line),

  onState: (cb) => ipcRenderer.on("engine:state", (event, payload) => cb(payload)),
  onLog: (cb) => ipcRenderer.on("engine:log", (event, payload) => cb(payload)),
  onBytes: (cb) => ipcRenderer.on("engine:bytes", (event, payload) => cb(payload)),
  onInfo: (cb) => ipcRenderer.on("engine:info", (event, payload) => cb(payload)),
  onAuthRequired: (cb) => ipcRenderer.on("engine:auth-required", (event, payload) => cb(payload)),
  onChallengeRequired: (cb) => ipcRenderer.on("engine:challenge-required", (event, payload) => cb(payload)),
  onKillSwitchState: (cb) => ipcRenderer.on("killswitch:state", (event, payload) => cb(payload)),
  onCloseRequest: (cb) => ipcRenderer.on("app:close-request", () => cb()),
  onTrayToggle: (cb) => ipcRenderer.on("tray:toggle", () => cb()),
  onTrayConnect: (cb) => ipcRenderer.on("tray:connect", (event, id) => cb(id)),
  onAutoConnect: (cb) => ipcRenderer.on("app:auto-connect", () => cb()),
  onLoaded: (cb) => ipcRenderer.on("app:loaded", () => cb()),
};

contextBridge.exposeInMainWorld("lumenNative", api);
