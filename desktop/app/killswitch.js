"use strict";

const fs = require("fs");
const path = require("path");
const dns = require("dns");
const net = require("net");
const { spawn } = require("child_process");

const DEFAULT_ROUTE = Object.freeze({ IPv4: "0.0.0.0/0", IPv6: "::/0" });
const VPN_DESCRIPTION = /OpenVPN|Wintun|TAP-Windows|ovpn-dco|Data Channel Offload/i;
let temporaryFileCounter = 0;

function errorMessage(error) {
  return error && error.message ? String(error.message) : String(error || "未知错误");
}

function commandError(message, result, code) {
  const detail = result && (result.err || result.out);
  const error = new Error(detail ? `${message}: ${String(detail).slice(0, 2000)}` : message);
  error.code = code || "POWERSHELL_FAILED";
  error.result = result;
  return error;
}

function ps(script) {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let child;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    try {
      child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ ok: false, out: "", err: errorMessage(error), status: -1 });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (error) {}
      finish({ ok: false, out: out.trim(), err: "PowerShell 命令超时。", status: -1, timedOut: true });
    }, 30000);
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.stderr.on("data", (chunk) => { err += String(chunk); });
    child.on("error", (error) => {
      finish({ ok: false, out: out.trim(), err: `${err}${errorMessage(error)}`, status: -1 });
    });
    child.on("close", (code) => {
      finish({ ok: code === 0, out: out.trim(), err: err.trim(), status: code });
    });
  });
}

function parseJsonArray(text) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value)) return value;
    return value ? [value] : [];
  } catch (err) {
    return [];
  }
}

function parseJsonArrayStrict(text, label) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  let value;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    const wrapped = new Error(`${label || "PowerShell"} 返回了无效 JSON：${errorMessage(error)}`);
    wrapped.code = "INVALID_POWERSHELL_JSON";
    throw wrapped;
  }
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return [value];
  const error = new Error(`${label || "PowerShell"} 返回了非对象数据。`);
  error.code = "INVALID_POWERSHELL_JSON";
  throw error;
}

function validIfIndex(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function normalizeIfIndex(value) {
  if (!validIfIndex(value)) {
    const error = new Error(`无效的 interfaceIndex：${String(value)}`);
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  return value;
}

function validIp(value, family) {
  if (typeof value !== "string" || value !== value.trim() || !value) return false;
  const version = net.isIP(value);
  return family ? version === family : version !== 0;
}

function normalizeIp(value, family, label) {
  if (!validIp(value, family)) {
    const error = new Error(`无效的${label || "IP 地址"}：${String(value)}`);
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  return value;
}

function validMetric(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 65535;
}

function normalizeMetric(value, allowDefault) {
  if ((value === undefined || value === null || value === "") && allowDefault) return 25;
  const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!validMetric(number)) {
    const error = new Error(`无效的路由 metric：${String(value)}`);
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  return number;
}

function normalizeDefaultRoute(route, allowLegacyMetric) {
  if (!route || typeof route !== "object" || Array.isArray(route)) {
    const error = new Error("默认路由记录不是对象。");
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  const af = route.af === "IPv6" ? "IPv6" : route.af === "IPv4" ? "IPv4" : "";
  if (!af) {
    const error = new Error(`无效的地址族：${String(route.af)}`);
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  const family = af === "IPv4" ? 4 : 6;
  const normalized = {
    af,
    ifIndex: normalizeIfIndex(route.ifIndex),
    nextHop: normalizeIp(route.nextHop, family, "默认网关"),
    metric: normalizeMetric(route.metric, allowLegacyMetric),
    alias: typeof route.alias === "string" ? route.alias : "",
    desc: typeof route.desc === "string" ? route.desc : "",
    interfaceGuid: typeof route.interfaceGuid === "string" ? route.interfaceGuid : "",
  };
  if (route.interfaceMetric !== undefined && route.interfaceMetric !== null && route.interfaceMetric !== "") {
    normalized.interfaceMetric = normalizeMetric(route.interfaceMetric, false);
  }
  normalized.isVpn = route.isVpn === true || VPN_DESCRIPTION.test(normalized.desc);
  return normalized;
}

function normalizeServerRoute(route) {
  if (!route || typeof route !== "object" || Array.isArray(route)) {
    const error = new Error("服务器主机路由记录不是对象。");
    error.code = "INVALID_ROUTE_FIELD";
    throw error;
  }
  return {
    ip: normalizeIp(route.ip, 4, "服务器 IP"),
    ifIndex: normalizeIfIndex(route.ifIndex),
    gateway: normalizeIp(route.gateway, 4, "主机路由网关"),
    // Missing owned is deliberately false: markers written by older versions did
    // not establish ownership, so their routes must never be removed.
    owned: route.owned === true,
  };
}

function routeKey(route) {
  return `${route.af}:${route.ifIndex}:${String(route.nextHop).toLowerCase()}`;
}

function hostRouteKey(route) {
  return `${route.ip}:${route.ifIndex}:${route.gateway}`;
}

function sameText(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function renameReplacingSync(temporary, destination) {
  try {
    fs.renameSync(temporary, destination);
    return;
  } catch (error) {
    // renameSync normally replaces files on Windows. Some filesystems/AV
    // filters still return EEXIST/EPERM, so use a restorable backup rotation.
    if (!["EEXIST", "EPERM", "EACCES"].includes(error.code) || !fs.existsSync(destination)) throw error;
    const backup = `${destination}.${process.pid}.${++temporaryFileCounter}.bak`;
    let movedDestination = false;
    try {
      fs.renameSync(destination, backup);
      movedDestination = true;
      fs.renameSync(temporary, destination);
      try { fs.unlinkSync(backup); } catch (cleanupError) {}
    } catch (renameError) {
      if (movedDestination && !fs.existsSync(destination)) {
        try { fs.renameSync(backup, destination); } catch (restoreError) {}
      }
      throw renameError;
    }
  }
}

function atomicWriteFileSync(destination, text) {
  const directory = path.dirname(destination);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = `${destination}.${process.pid}.${++temporaryFileCounter}.tmp`;
  try {
    fs.writeFileSync(temporary, text, { encoding: "utf8", flag: "wx" });
    renameReplacingSync(temporary, destination);
  } catch (error) {
    try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (cleanupError) {}
    throw error;
  }
}

function validateMarker(marker) {
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) throw new Error("Kill Switch marker 不是对象。");
  if (typeof marker.locked !== "boolean") throw new Error("Kill Switch marker 的 locked 字段无效。");
  const snapshot = marker.snapshot === null || marker.snapshot === undefined
    ? []
    : (Array.isArray(marker.snapshot) ? marker.snapshot.map((route) => normalizeDefaultRoute(route, true)) : (() => { throw new Error("marker snapshot 不是数组。"); })());
  const serverRoutes = marker.serverRoutes === null || marker.serverRoutes === undefined
    ? []
    : (Array.isArray(marker.serverRoutes) ? marker.serverRoutes.map(normalizeServerRoute) : (() => { throw new Error("marker serverRoutes 不是数组。"); })());
  if (marker.serverHost !== undefined && typeof marker.serverHost !== "string") throw new Error("marker serverHost 无效。");
  if (marker.serverHost && marker.serverHost.length > 2048) throw new Error("marker serverHost 过长。");
  let trustedVpnInterface = null;
  if (marker.trustedVpnInterface) {
    trustedVpnInterface = {
      ifIndex: normalizeIfIndex(marker.trustedVpnInterface.ifIndex),
      alias: typeof marker.trustedVpnInterface.alias === "string" ? marker.trustedVpnInterface.alias.slice(0, 256) : "",
    };
  }
  return {
    locked: marker.locked,
    restoreFailed: marker.restoreFailed === true,
    snapshot,
    serverRoutes,
    serverHost: marker.serverHost || "",
    trustedVpnInterface,
  };
}

function resolveIpv4(host) {
  if (!host) return Promise.resolve([]);
  if (net.isIP(host) === 4) return Promise.resolve([host]);
  if (net.isIP(host)) return Promise.resolve([]);
  return new Promise((resolve) => {
    dns.lookup(host, { family: 4, all: true }, (err, addresses) => {
      if (err || !addresses) return resolve([]);
      resolve([...new Set(addresses.map((a) => a && a.address).filter((ip) => net.isIP(ip) === 4))]);
    });
  });
}

class KillSwitch {
  constructor(options) {
    const opts = options || {};
    this.rootDir = opts.rootDir || process.cwd();
    this.markerPath = path.join(this.rootDir, "killswitch.json");
    this.locked = false;
    this.restoreFailed = false;
    this.snapshot = null;
    this.serverRoutes = [];
    this.serverHost = "";
    this.primaryRoute = null;
    this.watchTimer = null;
    this.watchBusy = false;
    this.watcherError = null;
    this.lastError = null;
    this.markerError = null;
    this.generation = 0;
    this.op = Promise.resolve();
    this.onRestored = opts.onRestored || null;
    this.runner = opts.powershellRunner || opts.psRunner || opts.runner || ps;
    this.resolve = opts.resolveIpv4 || resolveIpv4;
    this.watchInterval = validIfIndex(opts.watchInterval) ? opts.watchInterval : 4000;
    this.isTrustedVpnAdapterOption = typeof opts.isTrustedVpnAdapter === "function" ? opts.isTrustedVpnAdapter : null;
    this.trustedVpnInterfaces = opts.trustedVpnInterfaces instanceof Set ? new Set(opts.trustedVpnInterfaces) : new Set();
    this.trustedVpnInterface = null;
    this.wfpBackend = opts.wfpBackend || null; // Opt-in only; routing remains the default backend.
  }

  _track(fn) {
    const next = this.op.then(fn, fn);
    this.op = next.then(() => {}, () => {});
    return next;
  }

  lock(serverHost) {
    return this._track(() => this._lock(serverHost));
  }

  unlock() {
    return this._track(() => this._unlock());
  }

  restoreOnStartup() {
    return this._track(() => this._restoreOnStartup());
  }

  retryRestore() {
    return this._track(() => this._unlock());
  }

  setTrustedVpnInterface(ifIndex, alias) {
    this.trustedVpnInterface = {
      ifIndex: normalizeIfIndex(ifIndex),
      alias: typeof alias === "string" ? alias.slice(0, 256) : "",
    };
    return { ...this.trustedVpnInterface };
  }

  clearTrustedVpnInterface() {
    this.trustedVpnInterface = null;
  }

  // Short alias for callers which manage the trusted interface as a lock setting.
  clear() {
    this.clearTrustedVpnInterface();
  }

  _recordError(error, operation) {
    this.lastError = {
      message: errorMessage(error),
      code: error && error.code ? String(error.code) : "KILLSWITCH_ERROR",
      operation: operation || "",
      at: new Date().toISOString(),
    };
    return this.lastError;
  }

  _clearError() {
    this.lastError = null;
  }

  async _ps(script) {
    try {
      const result = await this.runner(script);
      if (!result || typeof result !== "object") {
        return { ok: false, out: "", err: "PowerShell runner 返回了无效结果。", status: -1 };
      }
      return {
        ok: result.ok === true,
        out: typeof result.out === "string" ? result.out : "",
        err: typeof result.err === "string" ? result.err : "",
        status: result.status === undefined ? (result.ok ? 0 : -1) : result.status,
      };
    } catch (error) {
      return { ok: false, out: "", err: errorMessage(error), status: -1 };
    }
  }

  async defaults(options) {
    const script = `
      $rows = @()
      foreach ($af in @('IPv4','IPv6')) {
        $prefix = if ($af -eq 'IPv4') { '0.0.0.0/0' } else { '::/0' }
        Get-NetRoute -AddressFamily $af -DestinationPrefix $prefix -ErrorAction Stop | ForEach-Object {
          $a = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
          $i = Get-NetIPInterface -InterfaceIndex $_.InterfaceIndex -AddressFamily $af -ErrorAction SilentlyContinue
          $rows += [pscustomobject]@{
            af = $af; ifIndex = $_.InterfaceIndex; nextHop = $_.NextHop; metric = $_.RouteMetric;
            interfaceMetric = $i.InterfaceMetric; interfaceGuid = if ($a) { $a.InterfaceGuid } else { '' };
            alias = if ($a) { $a.Name } else { '' }; desc = if ($a) { $a.InterfaceDescription } else { '' };
            isVpn = [bool]($a.InterfaceDescription -match 'OpenVPN|Wintun|TAP-Windows|ovpn-dco|Data Channel Offload')
          }
        }
      }
      $rows | ConvertTo-Json -Compress
    `;
    const result = await this._ps(script);
    if (!result.ok) {
      const error = commandError("无法读取默认路由", result, "DEFAULTS_QUERY_FAILED");
      this._recordError(error, "defaults");
      if (options && (options.returnStatus || options.status)) return { ok: false, routes: [], error: this.lastError };
      throw error;
    }
    try {
      const routes = parseJsonArrayStrict(result.out, "默认路由查询").map((route) => normalizeDefaultRoute(route, false));
      if (options && (options.returnStatus || options.status)) return { ok: true, routes, error: null };
      return routes;
    } catch (error) {
      this._recordError(error, "defaults");
      if (options && (options.returnStatus || options.status)) return { ok: false, routes: [], error: this.lastError };
      throw error;
    }
  }

  _isTrustedVpnRoute(route) {
    if (!route || !validIfIndex(Number(route.ifIndex))) return false;
    if (this.trustedVpnInterface) {
      if (Number(route.ifIndex) !== this.trustedVpnInterface.ifIndex) return false;
      const expectedAlias = this.trustedVpnInterface.alias;
      // Once the actual interface is pinned, neither descriptions nor a changed
      // alias on the same index are sufficient to inherit that trust.
      return !expectedAlias || sameText(route.alias, expectedAlias);
    }
    const hasSet = this.trustedVpnInterfaces.size > 0;
    const hasPredicate = !!this.isTrustedVpnAdapterOption;
    if (hasSet || hasPredicate) {
      let selected = false;
      for (const item of this.trustedVpnInterfaces) {
        if (typeof item === "number" && item === Number(route.ifIndex)) selected = true;
        if (typeof item === "string" && (
          sameText(item, route.alias)
          || sameText(item, route.interfaceGuid)
          || sameText(item, route.interfaceGuid && route.interfaceGuid.replace(/[{}]/g, ""))
          || (/^\d+$/.test(item) && Number(item) === Number(route.ifIndex))
        )) selected = true;
      }
      let predicate = false;
      if (hasPredicate) {
        try { predicate = this.isTrustedVpnAdapterOption(route, route) === true; }
        catch (error) { this._recordError(error, "isTrustedVpnAdapter"); }
      }
      return selected || predicate;
    }
    // Compatibility fallback for installations which cannot identify the VPN
    // interface. setTrustedVpnInterface() disables this heuristic completely.
    return route.isVpn === true || VPN_DESCRIPTION.test(route.desc || "");
  }

  async addHostRoute(ip, ifIndex, gateway) {
    try {
      normalizeIp(ip, 4, "服务器 IP");
      normalizeIfIndex(ifIndex);
      normalizeIp(gateway, 4, "主机路由网关");
    } catch (error) {
      this._recordError(error, "addHostRoute");
      return false;
    }
    if (gateway === "0.0.0.0") return false;
    const script = `New-NetRoute -DestinationPrefix '${ip}/32' -InterfaceIndex ${ifIndex} -NextHop '${gateway}' -RouteMetric 1 -PolicyStore ActiveStore -ErrorAction Stop`;
    const result = await this._ps(script);
    if (result.ok) return true;
    const fallback = await this._ps(`route add ${ip} mask 255.255.255.255 ${gateway} metric 1 if ${ifIndex}`);
    if (!fallback.ok) this._recordError(commandError("添加服务器主机路由失败", fallback), "addHostRoute");
    return fallback.ok;
  }

  async hostRouteExists(route) {
    const item = normalizeServerRoute(route);
    const script = `@(Get-NetRoute -DestinationPrefix '${item.ip}/32' -InterfaceIndex ${item.ifIndex} -NextHop '${item.gateway}' -ErrorAction Stop) | ConvertTo-Json -Compress`;
    const result = await this._ps(script);
    if (!result.ok) throw commandError("无法快照服务器主机路由", result, "HOST_ROUTE_QUERY_FAILED");
    return parseJsonArrayStrict(result.out, "主机路由查询").length > 0;
  }

  async removeHostRoute(ip, ifIndex, gateway) {
    let item;
    try {
      item = normalizeServerRoute(typeof ip === "object" ? ip : { ip, ifIndex, gateway });
    } catch (error) {
      this._recordError(error, "removeHostRoute");
      return { ok: false, error: this.lastError };
    }
    const script = `Get-NetRoute -DestinationPrefix '${item.ip}/32' -InterfaceIndex ${item.ifIndex} -NextHop '${item.gateway}' -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false -ErrorAction Stop`;
    const result = await this._ps(script);
    if (!result.ok) {
      const error = commandError("删除自有服务器主机路由失败", result, "HOST_ROUTE_REMOVE_FAILED");
      this._recordError(error, "removeHostRoute");
      return { ok: false, error: this.lastError };
    }
    return { ok: true };
  }

  async _removeOwnedHostRoutes(routes) {
    const failed = [];
    const remaining = [];
    for (const item of routes || []) {
      // Legacy markers and pre-lock snapshots are intentionally not owned.
      if (!item || item.owned !== true) continue;
      const result = await this.removeHostRoute(item);
      if (!result.ok) {
        failed.push(item);
        remaining.push(item);
      }
    }
    return { ok: failed.length === 0, failed, remaining };
  }

  async removeDefault(route) {
    const item = normalizeDefaultRoute(route, true);
    const prefix = DEFAULT_ROUTE[item.af];
    const result = await this._ps(`Remove-NetRoute -AddressFamily ${item.af} -DestinationPrefix '${prefix}' -InterfaceIndex ${item.ifIndex} -NextHop '${item.nextHop}' -Confirm:$false -ErrorAction Stop`);
    if (!result.ok) {
      const error = commandError("删除物理默认路由失败", result, "DEFAULT_ROUTE_REMOVE_FAILED");
      this._recordError(error, "removeDefault");
      return { ok: false, error: this.lastError };
    }
    return { ok: true };
  }

  async restoreSnapshot(snapshot) {
    let routes;
    try {
      routes = (Array.isArray(snapshot) ? snapshot : []).map((route) => normalizeDefaultRoute(route, true));
    } catch (error) {
      this._recordError(error, "restoreSnapshot");
      return { ok: false, attempted: Array.isArray(snapshot) ? snapshot.length : 0, failed: Array.isArray(snapshot) ? snapshot : [], error: this.lastError };
    }
    const errors = [];
    for (const route of routes) {
      const prefix = DEFAULT_ROUTE[route.af];
      const identity = `-AddressFamily ${route.af} -DestinationPrefix '${prefix}' -InterfaceIndex ${route.ifIndex} -NextHop '${route.nextHop}'`;
      const added = await this._ps(`New-NetRoute ${identity} -RouteMetric ${route.metric} -PolicyStore ActiveStore -ErrorAction Stop`);
      if (!added.ok) {
        // An already-present route is not enough: restore its original metric too.
        const updated = await this._ps(`Set-NetRoute ${identity} -RouteMetric ${route.metric} -ErrorAction Stop`);
        if (!updated.ok) errors.push({ route, error: commandError("恢复默认路由失败", updated.result || updated).message });
      }
    }

    let current;
    try {
      current = await this.defaults();
    } catch (error) {
      return {
        ok: false,
        attempted: routes.length,
        failed: routes,
        errors: errors.concat([{ message: errorMessage(error), code: error.code }]),
        error: this.lastError,
      };
    }
    const failed = routes.filter((route) => !current.some((row) => {
      return row.af === route.af
        && row.ifIndex === route.ifIndex
        && sameText(row.nextHop, route.nextHop)
        && validMetric(row.metric)
        && row.metric === route.metric;
    }));
    return {
      ok: failed.length === 0 && errors.length === 0,
      attempted: routes.length,
      failed: [...new Set(failed.concat(errors.map((item) => item.route).filter(Boolean)))],
      errors,
      error: failed.length || errors.length ? this.lastError || { message: "默认路由验证失败。", code: "RESTORE_VERIFY_FAILED" } : null,
    };
  }

  writeMarker() {
    const data = {
      version: 2,
      locked: this.locked || !!this.snapshot,
      restoreFailed: !!this.restoreFailed,
      snapshot: this.snapshot,
      serverRoutes: this.serverRoutes,
      serverHost: this.serverHost,
      trustedVpnInterface: this.trustedVpnInterface,
      watcherError: this.watcherError,
      at: new Date().toISOString(),
    };
    try {
      // Validate before serialization so marker data can never become shell input.
      validateMarker(data);
      atomicWriteFileSync(this.markerPath, `${JSON.stringify(data, null, 2)}\n`);
      this.markerError = null;
      return true;
    } catch (error) {
      this.markerError = this._recordError(error, "writeMarker");
      throw error;
    }
  }

  removeMarker() {
    try {
      fs.unlinkSync(this.markerPath);
      this.markerError = null;
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return true;
      this.markerError = this._recordError(error, "removeMarker");
      throw error;
    }
  }

  _resetState() {
    this.locked = false;
    this.restoreFailed = false;
    this.snapshot = null;
    this.serverRoutes = [];
    this.serverHost = "";
    this.primaryRoute = null;
    this.watcherError = null;
  }

  _finishFailure(message, extra) {
    return { ok: false, message, error: this.lastError, ...(extra || {}) };
  }

  _abortNewHostRoutes(message, error) {
    return (async () => {
      if (error) this._recordError(error, "lock");
      const cleanup = await this._removeOwnedHostRoutes(this.serverRoutes);
      if (!cleanup.ok) {
        this.locked = false;
        this.restoreFailed = true;
        this.serverRoutes = cleanup.remaining;
        try { this.writeMarker(); } catch (markerError) {}
        return this._finishFailure(`${message}；部分自有主机路由也清理失败，已保留记录。`, {
          restoreFailed: true,
          cleanupFailed: cleanup.failed,
        });
      }
      this._resetState();
      try { this.removeMarker(); } catch (markerError) {
        return this._finishFailure(`${message}；marker 删除失败。`);
      }
      return this._finishFailure(message);
    })();
  }

  async _prepareServerRoutes(ips, primary, resolvedHosts) {
    const gateway = primary.nextHop;
    const hosts = new Map((resolvedHosts || []).map((item) => [item.ip, item.host]));
    const routes = [...new Set(ips)].map((ip) => ({ ip, host: hosts.get(ip) || "", ifIndex: primary.ifIndex, gateway, owned: false }));
    const newlyOwned = [];
    for (const item of routes) {
      const exists = await this.hostRouteExists(item);
      if (exists) continue;
      item.owned = true;
      if (!(await this.addHostRoute(item.ip, item.ifIndex, item.gateway))) {
        item.owned = false;
        const cleanup = await this._removeOwnedHostRoutes(newlyOwned);
        const error = new Error(cleanup.ok ? "无法为 VPN 服务器新建完整的主机路由。" : "新建主机路由失败，且部分自有路由清理失败。");
        error.code = cleanup.ok ? "HOST_ROUTE_ADD_FAILED" : "HOST_ROUTE_CLEANUP_FAILED";
        error.cleanupFailed = cleanup.failed;
        throw error;
      }
      newlyOwned.push(item);
    }
    return routes;
  }

  _mergeSnapshot(routes) {
    const merged = (this.snapshot || []).slice();
    const keys = new Set(merged.map(routeKey));
    for (const route of routes) {
      const key = routeKey(route);
      if (!keys.has(key)) {
        merged.push(normalizeDefaultRoute(route, true));
        keys.add(key);
      }
    }
    this.snapshot = merged;
  }

  async _rollbackLock(message) {
    const undo = await this.restoreSnapshot(this.snapshot);
    if (!undo.ok) {
      this.locked = false;
      this.restoreFailed = true;
      try { this.writeMarker(); } catch (error) {}
      return this._finishFailure("部分默认路由无法移除，恢复也失败；已保留恢复记录。", {
        restoreFailed: true,
        failed: undo.failed,
      });
    }
    const cleanup = await this._removeOwnedHostRoutes(this.serverRoutes);
    if (!cleanup.ok) {
      this.locked = false;
      this.restoreFailed = true;
      this.serverRoutes = cleanup.remaining;
      try { this.writeMarker(); } catch (error) {}
      return this._finishFailure("默认路由已恢复，但自有主机路由清理失败；已保留记录。", {
        restoreFailed: true,
        cleanupFailed: cleanup.failed,
      });
    }
    this._resetState();
    try { this.removeMarker(); } catch (error) {
      return this._finishFailure("路由已恢复，但 marker 删除失败。");
    }
    return this._finishFailure(message);
  }

  async _lock(serverHost) {
    if (this.locked) return { ok: true, already: true };
    if (this.restoreFailed || (this.snapshot && !this.locked)) {
      return this._finishFailure("上次默认路由恢复未完成，请先重试恢复网络。", { restoreFailed: true });
    }
    this._clearError();
    this.watcherError = null;
    let routes;
    try {
      routes = await this.defaults();
    } catch (error) {
      return this._finishFailure("无法可靠读取默认路由，未改动路由。", { defaultsFailed: true });
    }
    if (!routes.length) return this._finishFailure("没有检测到默认路由。");
    const physical = routes.filter((route) => !this._isTrustedVpnRoute(route) && route.af === "IPv4");
    if (!physical.length) return this._finishFailure("没有可用的物理默认路由。");
    const primary = physical.slice().sort((a, b) => a.metric - b.metric)[0];
    const gateway = primary.nextHop;
    if (gateway === "0.0.0.0") return this._finishFailure("无法确定物理网关。");

    this.snapshot = routes.filter((route) => !this._isTrustedVpnRoute(route));
    const addresses = Array.isArray(serverHost) ? serverHost : [serverHost];
    this.serverHost = addresses.map((host) => String(host || "")).join(",");
    this.primaryRoute = { ifIndex: primary.ifIndex, gateway };
    const resolved = [];
    const seenAddresses = new Set();
    for (const host of addresses) {
      let addressesForHost;
      try { addressesForHost = await this.resolve(host); } catch (error) { this._recordError(error, "resolveIpv4"); }
      for (const ip of addressesForHost || []) {
        if (net.isIP(ip) !== 4 || seenAddresses.has(ip)) continue;
        seenAddresses.add(ip);
        resolved.push({ ip, host: typeof host === "string" ? host : String(host || "") });
      }
    }
    if (!resolved.length) return this._finishFailure(`无法解析服务器地址：${String(serverHost || "")}`);
    this.serverRoutes = resolved.map((item) => ({ ip: item.ip, host: item.host, ifIndex: primary.ifIndex, gateway, owned: false }));
    try {
      this.writeMarker();
      // Take the host-route snapshot before every add. A successful bool alone
      // cannot tell whether New-NetRoute created a route or raced an existing one.
      this.serverRoutes = await this._prepareServerRoutes(resolved.map((item) => item.ip), primary, resolved);
      this.writeMarker();
    } catch (error) {
      return await this._abortNewHostRoutes("无法为 VPN 服务器添加全部主机路由，未改动默认路由", error);
    }

    for (const route of this.snapshot) await this.removeDefault(route);

    let leftovers;
    try {
      leftovers = (await this.defaults()).filter((route) => !this._isTrustedVpnRoute(route));
    } catch (error) {
      return await this._rollbackLock("移除默认路由后无法验证路由表，已尝试恢复。");
    }
    if (leftovers.length) return await this._rollbackLock("部分物理默认路由无法移除，已恢复原状。");

    this.locked = true;
    this.restoreFailed = false;
    this._clearError();
    try { this.writeMarker(); } catch (error) {
      return await this._rollbackLock("无法原子保存锁定状态，已尝试恢复。");
    }
    this._startWatcher();
    return { ok: true, gateway, serverRoutes: this.serverRoutes, removed: this.snapshot.length };
  }

  _startWatcher() {
    const generation = ++this.generation;
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.watchTimer = setInterval(() => {
      this._watchOnce(generation).catch((error) => {
        this._recordError(error, "watcher");
        this.watcherError = { ...this.lastError };
      });
    }, this.watchInterval);
  }

  async _watchOnce(generation) {
    if (!this.locked || this.watchBusy || generation !== this.generation) return { ok: false, skipped: true };
    this.watchBusy = true;
    try {
      let routes;
      try {
        routes = await this.defaults();
      } catch (error) {
        // An unreadable table is not an empty table. Do not add/remove anything.
        this.watcherError = { ...(this.lastError || this._recordError(error, "watcher.defaults")) };
        return { ok: false, error: this.watcherError };
      }
      if (!this.locked || generation !== this.generation) return { ok: false, skipped: true };
      this.watcherError = null;
      const physical = routes.filter((route) => !this._isTrustedVpnRoute(route));
      const candidates = physical.filter((route) => route.af === "IPv4" && route.nextHop !== "0.0.0.0");
      const primary = candidates.slice().sort((a, b) => a.metric - b.metric)[0];
      const changed = primary && (!this.primaryRoute
        || primary.ifIndex !== this.primaryRoute.ifIndex
        || !sameText(primary.nextHop, this.primaryRoute.gateway));
      let rebuildError = null;
      let replacement = null;
      if (changed) {
        try {
          const hosts = [...new Set(this.serverRoutes.map((route) => route.host).filter(Boolean))];
          const resolved = [];
          for (const host of hosts) {
            const addresses = await this.resolve(host);
            for (const ip of addresses || []) resolved.push({ ip, host });
          }
          const ips = resolved.length ? resolved.map((route) => route.ip) : this.serverRoutes.map((route) => route.ip);
          replacement = await this._prepareServerRoutes(ips, primary, resolved);
        } catch (error) {
          rebuildError = error;
          this._recordError(error, "watcher.rebuild");
        }
      }
      if (!this.locked || generation !== this.generation) return { ok: false, skipped: true };

      // Save every newly seen physical default before removing it, so a network
      // switch can be undone even if the original interface disappeared.
      this._mergeSnapshot(physical);
      try { this.writeMarker(); } catch (error) { rebuildError = rebuildError || error; }

      const removeErrors = [];
      for (const route of physical) {
        if (!this.locked || generation !== this.generation) break;
        const result = await this.removeDefault(route);
        if (!result.ok) removeErrors.push(route);
      }

      if (replacement) {
        const oldRoutes = this.serverRoutes;
        this.serverRoutes = replacement;
        this.primaryRoute = { ifIndex: primary.ifIndex, gateway: primary.nextHop };
        const cleanup = await this._removeOwnedHostRoutes(oldRoutes);
        if (cleanup.remaining.length) this.serverRoutes = this.serverRoutes.concat(cleanup.remaining);
        if (!cleanup.ok) rebuildError = rebuildError || new Error("旧网络下的自有主机路由清理失败。");
      }
      if (rebuildError || removeErrors.length) {
        const error = rebuildError || new Error("watcher 无法删除全部物理默认路由。");
        this._recordError(error, "watcher");
        this.watcherError = { ...this.lastError, failedDefaults: removeErrors };
        try { this.writeMarker(); } catch (markerError) {}
        return { ok: false, error: this.watcherError };
      }
      this.watcherError = null;
      try { this.writeMarker(); } catch (error) {
        this.watcherError = { ...this.lastError };
        return { ok: false, error: this.watcherError };
      }
      return { ok: true, rebuilt: !!replacement, removed: physical.length };
    } finally {
      this.watchBusy = false;
    }
  }

  async _stopWatcher() {
    this.generation += 1;
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    while (this.watchBusy) await new Promise((resolve) => setTimeout(resolve, 10));
  }

  _saveRestoreFailure() {
    try { this.writeMarker(); } catch (error) {}
  }

  async _unlock() {
    await this._stopWatcher();
    if (!this.locked && !this.snapshot) {
      if (this.restoreFailed) {
        return this._finishFailure("恢复记录无效或不完整，未删除恢复 marker。", { restoreFailed: true });
      }
      try { this.removeMarker(); } catch (error) {
        return this._finishFailure("删除 Kill Switch marker 失败。");
      }
      return { ok: true };
    }

    const restore = await this.restoreSnapshot(this.snapshot);
    if (!restore.ok) {
      this.locked = false;
      this.restoreFailed = true;
      if (!restore.error) this._recordError(new Error("默认路由恢复或 metric 验证失败。"), "restoreSnapshot");
      this._saveRestoreFailure();
      return this._finishFailure("默认路由恢复失败；已保留恢复记录，网络可能仍被阻断。", {
        restoreFailed: true,
        failed: restore.failed,
        errors: restore.errors,
      });
    }

    const cleanup = await this._removeOwnedHostRoutes(this.serverRoutes);
    if (!cleanup.ok) {
      this.locked = false;
      this.restoreFailed = true;
      // Keep unowned legacy routes in the record as context, and owned routes for retry.
      this.serverRoutes = cleanup.remaining;
      this._saveRestoreFailure();
      return this._finishFailure("默认路由已恢复，但自有服务器主机路由删除失败；已保留恢复记录。", {
        restoreFailed: true,
        cleanupFailed: cleanup.failed,
      });
    }

    this._resetState();
    this._clearError();
    try { this.removeMarker(); } catch (error) {
      return this._finishFailure("路由已恢复，但 Kill Switch marker 删除失败。");
    }
    return { ok: true, serverHost: "" };
  }

  async _restoreOnStartup() {
    let marker;
    try {
      const text = fs.readFileSync(this.markerPath, "utf8");
      marker = validateMarker(JSON.parse(text));
    } catch (error) {
      if (error.code === "ENOENT") return { restored: false };
      this.locked = false;
      this.restoreFailed = true;
      this._recordError(error, "restoreOnStartup.marker");
      // Never discard a malformed/nonempty recovery record automatically.
      return {
        restored: false,
        restoreFailed: true,
        message: "Kill Switch 恢复记录无效；已保留 marker，未执行任何路由命令。",
        error: this.lastError,
      };
    }
    if (!marker.locked) {
      try { this.removeMarker(); } catch (error) {
        return { restored: false, restoreFailed: true, message: "删除已关闭的 Kill Switch marker 失败。", error: this.lastError };
      }
      return { restored: false };
    }
    this.snapshot = marker.snapshot;
    this.serverRoutes = marker.serverRoutes;
    this.serverHost = marker.serverHost;
    this.trustedVpnInterface = marker.trustedVpnInterface;
    this.primaryRoute = this.serverRoutes.length
      ? { ifIndex: this.serverRoutes[0].ifIndex, gateway: this.serverRoutes[0].gateway }
      : null;
    this.locked = true;
    const restore = await this.restoreSnapshot(this.snapshot);
    if (!restore.ok) {
      this.locked = false;
      this.restoreFailed = true;
      if (!restore.error) this._recordError(new Error("默认路由恢复或 metric 验证失败。"), "restoreSnapshot");
      this._saveRestoreFailure();
      return {
        restored: false,
        restoreFailed: true,
        message: "上次 Kill Switch 的默认路由恢复失败；已保留恢复记录，网络可能仍被阻断。",
        failed: restore.failed,
        errors: restore.errors,
        error: this.lastError,
      };
    }
    const cleanup = await this._removeOwnedHostRoutes(this.serverRoutes);
    if (!cleanup.ok) {
      this.locked = false;
      this.restoreFailed = true;
      this.serverRoutes = cleanup.remaining;
      this._saveRestoreFailure();
      return {
        restored: false,
        restoreFailed: true,
        message: "默认路由已恢复，但自有主机路由删除失败；已保留恢复记录。",
        cleanupFailed: cleanup.failed,
        error: this.lastError,
      };
    }
    this._resetState();
    this._clearError();
    try { this.removeMarker(); } catch (error) {
      return { restored: true, restoreFailed: false, message: "路由已恢复，但 marker 删除失败。", error: this.lastError };
    }
    if (this.onRestored) {
      try { this.onRestored(); } catch (error) { this._recordError(error, "onRestored"); }
    }
    return { restored: true };
  }

  status() {
    return {
      locked: this.locked,
      restoreFailed: this.restoreFailed,
      serverHost: this.serverHost,
      serverRoutes: this.serverRoutes.map((route) => ({ ...route })),
      snapshot: this.snapshot ? this.snapshot.map((route) => ({ ...route })) : this.snapshot,
      trustedVpnInterface: this.trustedVpnInterface ? { ...this.trustedVpnInterface } : null,
      watcherError: this.watcherError ? { ...this.watcherError } : null,
      lastError: this.lastError ? { ...this.lastError } : null,
      markerError: this.markerError ? { ...this.markerError } : null,
      backend: this.wfpBackend ? "wfp+routes" : "routes",
    };
  }
}

// Optional integration point, not a claim of WFP enforcement. Callers can supply
// a separately audited backend; without one this class fails explicitly and the
// KillSwitch continues to use the compatible route-based implementation.
class WfpBackend {
  constructor(provider) {
    if (!provider || typeof provider.enable !== "function" || typeof provider.disable !== "function") {
      throw new Error("WFP backend 需要显式注入 enable/disable provider；默认不启用 WFP。");
    }
    this.provider = provider;
  }

  enable(context) { return this.provider.enable(context); }
  disable(context) { return this.provider.disable(context); }
  status() {
    return typeof this.provider.status === "function" ? this.provider.status() : { enabled: false };
  }
}

module.exports = {
  KillSwitch,
  WfpBackend,
  resolveIpv4,
  parseJsonArray,
  parseJsonArrayStrict,
  normalizeDefaultRoute,
  normalizeServerRoute,
  validateMarker,
  atomicWriteFileSync,
  validIp,
  validIfIndex,
  validMetric,
  routeKey,
  hostRouteKey,
};
