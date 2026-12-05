"use strict";

const fs = require("fs");
const path = require("path");
const dns = require("dns");
const { spawn } = require("child_process");

function ps(script) {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ ok: false, out: "", err: error.message, status: -1 });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (error) {}
    }, 30000);
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.stderr.on("data", (chunk) => { err += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, out: out.trim(), err: `${err}${error.message}`, status: -1 });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out: out.trim(), err: err.trim(), status: code });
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

function resolveIpv4(host) {
  if (!host) return Promise.resolve([]);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return Promise.resolve([host]);
  return new Promise((resolve) => {
    dns.lookup(host, { family: 4, all: true }, (err, addresses) => {
      if (err || !addresses) return resolve([]);
      resolve(addresses.map((a) => a.address).filter(Boolean));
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
    this.watchTimer = null;
    this.watchBusy = false;
    this.generation = 0;
    this.op = Promise.resolve();
    this.onRestored = opts.onRestored || null;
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

  async defaults() {
    const script = `
      $rows = @()
      foreach ($af in @('IPv4','IPv6')) {
        $prefix = if ($af -eq 'IPv4') { '0.0.0.0/0' } else { '::/0' }
        Get-NetRoute -AddressFamily $af -DestinationPrefix $prefix -ErrorAction SilentlyContinue | ForEach-Object {
          $a = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
          $rows += [pscustomobject]@{
            af = $af; ifIndex = $_.InterfaceIndex; nextHop = $_.NextHop; metric = $_.RouteMetric;
            alias = $a.Name; desc = $a.InterfaceDescription; isVpn = [bool]($a.InterfaceDescription -match 'OpenVPN|Wintun|TAP-Windows|ovpn-dco|Data Channel Offload')
          }
        }
      }
      $rows | ConvertTo-Json -Compress
    `;
    const r = await ps(script);
    if (!r.ok) return [];
    return parseJsonArray(r.out);
  }

  async addHostRoute(ip, ifIndex, gateway) {
    if (!ip || !ifIndex || !gateway || gateway === "0.0.0.0") return false;
    const script = `New-NetRoute -DestinationPrefix '${ip}/32' -InterfaceIndex ${ifIndex} -NextHop '${gateway}' -RouteMetric 1 -PolicyStore ActiveStore -ErrorAction Stop`;
    const r = await ps(script);
    if (r.ok) return true;
    const fallback = await ps(`route add ${ip} mask 255.255.255.255 ${gateway} metric 1 if ${ifIndex}`);
    return fallback.ok;
  }

  async removeHostRoute(ip) {
    if (!ip) return;
    await ps(`Get-NetRoute -DestinationPrefix '${ip}/32' -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue`);
  }

  async removeDefault(route) {
    if (!route) return;
    const af = route.af === "IPv6" ? "IPv6" : "IPv4";
    const prefix = af === "IPv6" ? "::/0" : "0.0.0.0/0";
    await ps(`Remove-NetRoute -AddressFamily ${af} -DestinationPrefix '${prefix}' -InterfaceIndex ${route.ifIndex} -NextHop '${route.nextHop}' -Confirm:$false -ErrorAction SilentlyContinue`);
  }

  async restoreSnapshot(snapshot) {
    const routes = (snapshot || []).filter((route) => route && route.ifIndex && route.nextHop);
    for (const route of routes) {
      const af = route.af === "IPv6" ? "IPv6" : "IPv4";
      const prefix = af === "IPv6" ? "::/0" : "0.0.0.0/0";
      await ps(`New-NetRoute -AddressFamily ${af} -DestinationPrefix '${prefix}' -InterfaceIndex ${route.ifIndex} -NextHop '${route.nextHop}' -RouteMetric ${Number(route.metric) || 25} -PolicyStore ActiveStore -ErrorAction SilentlyContinue`);
    }
    if (!routes.length) return { ok: true, attempted: 0, failed: [] };

    // Verify against the live table instead of trusting the command exit code.
    const current = await this.defaults();
    const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
    const failed = routes.filter((route) => {
      const af = route.af === "IPv6" ? "IPv6" : "IPv4";
      return !current.some((row) => {
        return row.af === af
          && Number(row.ifIndex) === Number(route.ifIndex)
          && same(row.nextHop, route.nextHop);
      });
    });
    return { ok: failed.length === 0, attempted: routes.length, failed };
  }

  writeMarker() {
    try {
      fs.writeFileSync(this.markerPath, JSON.stringify({
        locked: this.locked || !!this.snapshot,
        restoreFailed: !!this.restoreFailed,
        snapshot: this.snapshot,
        serverRoutes: this.serverRoutes,
        serverHost: this.serverHost,
        at: new Date().toISOString(),
      }, null, 2), "utf8");
    } catch (err) {}
  }

  removeMarker() {
    try { fs.unlinkSync(this.markerPath); } catch (err) {}
  }

  async _lock(serverHost) {
    if (this.locked) return { ok: true, already: true };
    if (this.restoreFailed || (this.snapshot && !this.locked)) {
      return {
        ok: false,
        restoreFailed: true,
        message: "上次默认路由恢复未完成，请先重试恢复网络。",
      };
    }
    const routes = await this.defaults();
    if (!routes.length) return { ok: false, message: "没有检测到默认路由。" };
    const physical = routes.filter((r) => !r.isVpn && r.af === "IPv4");
    if (!physical.length) return { ok: false, message: "没有可用的物理默认路由。" };
    const primary = physical.slice().sort((a, b) => (Number(a.metric) || 9999) - (Number(b.metric) || 9999))[0];
    const gateway = primary.nextHop;
    if (!gateway || gateway === "0.0.0.0") return { ok: false, message: "无法确定物理网关。" };

    const ips = await resolveIpv4(serverHost);
    if (!ips.length) return { ok: false, message: `无法解析服务器地址：${serverHost}` };

    const snapshot = routes.filter((r) => !r.isVpn);
    this.snapshot = snapshot;
    this.serverHost = serverHost;
    this.serverRoutes = ips.map((ip) => ({ ip, ifIndex: primary.ifIndex, gateway }));
    this.writeMarker();

    let hostRoutes = 0;
    for (const item of this.serverRoutes) {
      if (await this.addHostRoute(item.ip, item.ifIndex, item.gateway)) hostRoutes += 1;
    }
    if (!hostRoutes) {
      this.snapshot = null;
      this.serverRoutes = [];
      this.serverHost = "";
      this.removeMarker();
      return { ok: false, message: "无法为 VPN 服务器添加主机路由，未改动默认路由。" };
    }

    for (const route of snapshot) await this.removeDefault(route);

    const leftovers = (await this.defaults()).filter((r) => !r.isVpn);
    if (leftovers.length) {
      const undo = await this.restoreSnapshot(this.snapshot);
      if (!undo.ok) {
        this.locked = false;
        this.restoreFailed = true;
        this.writeMarker();
        return {
          ok: false,
          restoreFailed: true,
          message: "部分默认路由无法移除，恢复也失败；已保留恢复记录。",
          failed: undo.failed,
        };
      }
      for (const item of this.serverRoutes) await this.removeHostRoute(item.ip);
      this.snapshot = null;
      this.serverRoutes = [];
      this.serverHost = "";
      this.restoreFailed = false;
      this.removeMarker();
      return { ok: false, message: "部分物理默认路由无法移除，已恢复原状。" };
    }

    this.locked = true;
    this.restoreFailed = false;
    const generation = ++this.generation;

    // Fail-closed watcher: remove any default route that does not belong to the VPN adapter.
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.watchTimer = setInterval(async () => {
      if (!this.locked || this.watchBusy || this.generation !== generation) return;
      this.watchBusy = true;
      try {
        for (const route of await this.defaults()) {
          if (!this.locked || this.generation !== generation) break;
          if (!route.isVpn) await this.removeDefault(route);
        }
      } finally {
        this.watchBusy = false;
      }
    }, 4000);
    return { ok: true, gateway, serverRoutes: this.serverRoutes, removed: snapshot.length };
  }

  async _unlock() {
    this.generation += 1;
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    // Let an in-flight watcher pass abort before restoring the default routes.
    while (this.watchBusy) await new Promise((resolve) => setTimeout(resolve, 50));
    if (!this.locked && !this.snapshot) {
      this.restoreFailed = false;
      this.removeMarker();
      return { ok: true };
    }

    const restore = await this.restoreSnapshot(this.snapshot);
    if (!restore.ok) {
      // Keep the snapshot and marker so the user can retry and the next launch can recover.
      this.locked = false;
      this.restoreFailed = true;
      this.writeMarker();
      return {
        ok: false,
        restoreFailed: true,
        message: "默认路由恢复失败；已保留恢复记录，网络可能仍被阻断。",
        failed: restore.failed,
      };
    }

    for (const item of this.serverRoutes || []) await this.removeHostRoute(item.ip);
    this.locked = false;
    this.restoreFailed = false;
    this.snapshot = null;
    this.serverRoutes = [];
    this.serverHost = "";
    this.removeMarker();
    return { ok: true, serverHost: "" };
  }

  async _restoreOnStartup() {
    let marker;
    try {
      marker = JSON.parse(fs.readFileSync(this.markerPath, "utf8"));
    } catch (err) {
      return { restored: false };
    }
    if (!marker || !marker.locked) {
      this.removeMarker();
      return { restored: false };
    }
    this.snapshot = marker.snapshot || [];
    this.serverRoutes = marker.serverRoutes || [];
    this.serverHost = marker.serverHost || "";
    this.locked = true;
    const restore = await this.restoreSnapshot(this.snapshot);
    if (!restore.ok) {
      this.locked = false;
      this.restoreFailed = true;
      this.writeMarker();
      return {
        restored: false,
        restoreFailed: true,
        message: "上次 Kill Switch 的默认路由恢复失败；已保留恢复记录，网络可能仍被阻断。",
        failed: restore.failed,
      };
    }
    for (const item of this.serverRoutes) await this.removeHostRoute(item.ip);
    this.locked = false;
    this.restoreFailed = false;
    this.snapshot = null;
    this.serverRoutes = [];
    this.serverHost = "";
    this.removeMarker();
    if (this.onRestored) this.onRestored();
    return { restored: true };
  }

  status() {
    return {
      locked: this.locked,
      restoreFailed: this.restoreFailed,
      serverHost: this.serverHost,
      serverRoutes: this.serverRoutes,
      snapshot: this.snapshot,
    };
  }
}

module.exports = { KillSwitch, resolveIpv4, parseJsonArray };
