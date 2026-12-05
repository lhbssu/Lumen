"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  KillSwitch,
  parseJsonArrayStrict,
  validateMarker,
  atomicWriteFileSync,
} = require("../killswitch");

const IPV4 = {
  af: "IPv4", ifIndex: 7, nextHop: "192.168.1.1", metric: 25,
  alias: "Ethernet", desc: "Intel Ethernet", interfaceGuid: "physical-guid", isVpn: false,
};
const VPN = {
  af: "IPv4", ifIndex: 12, nextHop: "0.0.0.0", metric: 5,
  alias: "Lumen", desc: "Wintun Userspace Tunnel", interfaceGuid: "vpn-guid", isVpn: true,
};
const IPV6 = {
  af: "IPv6", ifIndex: 7, nextHop: "fe80::1", metric: 30,
  alias: "Ethernet", desc: "Intel Ethernet", interfaceGuid: "physical-guid", isVpn: false,
};

function route(ip, ifIndex = 7, gateway = "192.168.1.1") {
  return { ip, ifIndex, gateway };
}

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-killswitch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function fakeNetwork(t, options = {}) {
  const defaults = options.defaults || [IPV4];
  const hostRoutes = new Map((options.hostRoutes || []).map((item) => [`${item.ip}:${item.ifIndex}:${item.gateway}`, { ...item }]));
  const scripts = [];
  let failDefaultQuery = options.failDefaultQuery || false;
  let failHostAdd = new Set(options.failHostAdd || []);
  const instance = new KillSwitch({
    rootDir: options.rootDir || tempRoot(t),
    watchInterval: 60000,
    resolveIpv4: options.resolveIpv4 || (async () => ["203.0.113.10", "203.0.113.11"]),
    isTrustedVpnAdapter: options.isTrustedVpnAdapter,
    trustedVpnInterfaces: options.trustedVpnInterfaces,
    powershellRunner: async (script) => {
      scripts.push(script);
      if (script.includes("Get-NetRoute -AddressFamily")) {
        if (failDefaultQuery) return { ok: false, err: "simulated query failure", status: 1 };
        return { ok: true, out: JSON.stringify(defaults), status: 0 };
      }
      if (script.includes("Get-NetRoute -DestinationPrefix") && script.includes("ConvertTo-Json")) {
        const match = script.match(/DestinationPrefix '([^']+)' -InterfaceIndex (\d+) -NextHop '([^']+)'/);
        assert.ok(match, `bad host query: ${script}`);
        const key = `${match[1].replace(/\/32$/, "")}:${match[2]}:${match[3]}`;
        const found = hostRoutes.get(key);
        return { ok: true, out: found ? JSON.stringify([found]) : "[]", status: 0 };
      }
      if (script.includes("New-NetRoute -DestinationPrefix")) {
        const match = script.match(/DestinationPrefix '([^']+)' -InterfaceIndex (\d+) -NextHop '([^']+)'/);
        assert.ok(match, `bad host add: ${script}`);
        const key = `${match[1].replace(/\/32$/, "")}:${match[2]}:${match[3]}`;
        if (failHostAdd.has(key)) return { ok: false, err: "simulated add failure", status: 1 };
        hostRoutes.set(key, route(match[1].replace(/\/32$/, ""), Number(match[2]), match[3]));
        return { ok: true, out: "", status: 0 };
      }
      if (script.includes("Get-NetRoute -DestinationPrefix") && script.includes("Remove-NetRoute")) {
        const match = script.match(/DestinationPrefix '([^']+)' -InterfaceIndex (\d+) -NextHop '([^']+)'/);
        assert.ok(match, `bad constrained host removal: ${script}`);
        const key = `${match[1].replace(/\/32$/, "")}:${match[2]}:${match[3]}`;
        // Simulate a route with the same IP on another interface. The command's
        // constrained selector must leave it untouched.
        hostRoutes.delete(key);
        return { ok: true, out: "", status: 0 };
      }
      if (script.includes("Remove-NetRoute -AddressFamily")) {
        const match = script.match(/AddressFamily (IPv[46]).*InterfaceIndex (\d+) -NextHop '([^']+)'/);
        assert.ok(match, `bad default removal: ${script}`);
        for (let i = defaults.length - 1; i >= 0; i -= 1) {
          if (defaults[i].af === match[1] && defaults[i].ifIndex === Number(match[2]) && defaults[i].nextHop === match[3]) defaults.splice(i, 1);
        }
        return { ok: true, out: "", status: 0 };
      }
      if (script.includes("New-NetRoute -AddressFamily") || script.includes("Set-NetRoute -AddressFamily")) {
        const match = script.match(/AddressFamily (IPv[46]) -DestinationPrefix '[^']+' -InterfaceIndex (\d+) -NextHop '([^']+)' -RouteMetric (\d+)/);
        assert.ok(match, `bad default restore: ${script}`);
        const index = defaults.findIndex((item) => item.af === match[1] && item.ifIndex === Number(match[2]) && item.nextHop === match[3]);
        if (index >= 0) defaults[index].metric = Number(match[4]);
        else defaults.push({
          af: match[1], ifIndex: Number(match[2]), nextHop: match[3], metric: Number(match[4]),
          alias: "Ethernet", desc: "Intel Ethernet", interfaceGuid: "physical-guid", isVpn: false,
        });
        return { ok: true, out: "", status: 0 };
      }
      throw new Error(`Unexpected PowerShell command: ${script}`);
    },
  });
  t.after(() => { if (instance.watchTimer) clearInterval(instance.watchTimer); });
  return {
    instance,
    defaults,
    hostRoutes,
    scripts,
    setDefaultQueryFailure(value) { failDefaultQuery = value; },
    setHostAddFailures(values) { failHostAdd = new Set(values); },
  };
}

function ownedScripts(scripts) {
  return scripts.filter((script) => script.includes("Remove-NetRoute") && script.includes("DestinationPrefix") && script.includes("/32"));
}

test("lock resolves and protects every configured remote", async (t) => {
  const net = fakeNetwork(t, {
    resolveIpv4: async (host) => [host === "one.example" ? "198.51.100.1" : "198.51.100.2"],
  });
  const result = await net.instance.lock(["one.example", "two.example"]);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(net.instance.serverRoutes.map((route) => route.ip).sort(), ["198.51.100.1", "198.51.100.2"]);
  assert.ok(net.instance.serverRoutes.every((route) => route.host));
});

test("lock snapshots existing /32 routes and only owns newly created routes", async (t) => {
  const existing = route("203.0.113.10");
  const otherInterface = route("203.0.113.10", 99, "10.0.0.1");
  const net = fakeNetwork(t, { hostRoutes: [existing, otherInterface] });
  const result = await net.instance.lock("vpn.example");
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(net.instance.serverRoutes.map((item) => item.owned), [false, true]);

  const unlocked = await net.instance.unlock();
  assert.equal(unlocked.ok, true, unlocked.message);
  assert.equal(net.hostRoutes.has("203.0.113.10:7:192.168.1.1"), true, "pre-existing route survives");
  assert.equal(net.hostRoutes.has("203.0.113.10:99:10.0.0.1"), true, "same IP on another interface survives");
  assert.equal(net.hostRoutes.has("203.0.113.11:7:192.168.1.1"), false, "owned route is removed");
  assert.equal(ownedScripts(net.scripts).length, 1);
  assert.match(ownedScripts(net.scripts)[0], /InterfaceIndex 7 -NextHop '192\.168\.1\.1'/);
});

test("partial host-route success is rolled back and existing routes are preserved", async (t) => {
  const net = fakeNetwork(t, {
    hostRoutes: [route("203.0.113.10")],
    failHostAdd: ["203.0.113.11:7:192.168.1.1"],
  });
  const result = await net.instance.lock("vpn.example");
  assert.equal(result.ok, false);
  assert.equal(net.hostRoutes.size, 1);
  assert.equal(net.hostRoutes.has("203.0.113.10:7:192.168.1.1"), true);
  assert.equal(net.scripts.some((script) => script.includes("Remove-NetRoute -AddressFamily")), false);
  assert.equal(fs.existsSync(net.instance.markerPath), false);
});

test("partial new-route creation removes only earlier routes created by this lock", async (t) => {
  const net = fakeNetwork(t, { failHostAdd: ["203.0.113.11:7:192.168.1.1"] });
  const result = await net.instance.lock("vpn.example");
  assert.equal(result.ok, false);
  assert.equal(net.hostRoutes.size, 0);
  assert.equal(ownedScripts(net.scripts).length, 1);
});

test("removeHostRoute requires a constrained owned-route selector", async (t) => {
  const net = fakeNetwork(t, { hostRoutes: [route("198.51.100.2"), route("198.51.100.2", 99, "10.0.0.1")] });
  const result = await net.instance.removeHostRoute("198.51.100.2", 7, "192.168.1.1");
  assert.equal(result.ok, true);
  assert.equal(net.hostRoutes.has("198.51.100.2:99:10.0.0.1"), true);
  const invalid = await net.instance.removeHostRoute("198.51.100.2'; Invoke-Evil; '", 7, "192.168.1.1");
  assert.equal(invalid.ok, false);
  assert.equal(net.scripts.some((script) => script.includes("Invoke-Evil")), false);
});

test("a pinned VPN interface is authoritative; spoofed descriptions cannot inherit trust", async (t) => {
  const spoof = { ...IPV4, ifIndex: 33, desc: "Wintun malicious clone", isVpn: true };
  const net = fakeNetwork(t, { defaults: [IPV4, spoof, VPN] });
  net.instance.setTrustedVpnInterface(12, "Lumen");
  assert.equal(net.instance._isTrustedVpnRoute(VPN), true);
  assert.equal(net.instance._isTrustedVpnRoute(spoof), false);
  assert.equal(net.instance._isTrustedVpnRoute({ ...VPN, alias: "Renamed" }), false);
  const result = await net.instance.lock("vpn.example");
  assert.equal(result.ok, true, result.message);
  assert.equal(net.defaults.some((item) => item.ifIndex === 33), false, "spoof route is fail-closed removed");
  net.instance.clearTrustedVpnInterface();
  assert.equal(net.instance.status().trustedVpnInterface, null);
});

test("trusted interface Set and predicate are supported while legacy description remains compatible", async (t) => {
  const bySet = fakeNetwork(t, { defaults: [], trustedVpnInterfaces: new Set(["vpn-guid"]) });
  assert.equal(bySet.instance._isTrustedVpnRoute(VPN), true);
  assert.equal(bySet.instance._isTrustedVpnRoute({ ...VPN, interfaceGuid: "other" }), false);

  const byPredicate = fakeNetwork(t, { defaults: [], isTrustedVpnAdapter: (row, adapter) => row === adapter && row.alias === "Lumen" });
  assert.equal(byPredicate.instance._isTrustedVpnRoute(VPN), true);
  const legacy = fakeNetwork(t, { defaults: [] });
  assert.equal(legacy.instance._isTrustedVpnRoute(VPN), true);
});

test("defaults can throw or return an explicit failure status; failed lock changes nothing", async (t) => {
  const net = fakeNetwork(t, { failDefaultQuery: true });
  await assert.rejects(() => net.instance.defaults(), /无法读取默认路由/);
  const status = await net.instance.defaults({ returnStatus: true });
  assert.equal(status.ok, false);
  assert.equal(status.error.code, "DEFAULTS_QUERY_FAILED");
  const result = await net.instance.lock("vpn.example");
  assert.equal(result.ok, false);
  assert.equal(result.defaultsFailed, true);
  assert.equal(net.scripts.filter((script) => script.includes("New-NetRoute") || script.includes("Remove-NetRoute")).length, 0);
  assert.equal(net.instance.status().lastError.operation, "defaults");
});

test("watcher PowerShell failure is exposed and performs no route mutation", async (t) => {
  const net = fakeNetwork(t, { defaults: [{ ...IPV4 }, { ...VPN }] });
  assert.equal((await net.instance.lock("vpn.example")).ok, true);
  const before = net.scripts.length;
  net.setDefaultQueryFailure(true);
  const watched = await net.instance._watchOnce(net.instance.generation);
  assert.equal(watched.ok, false);
  assert.equal(net.instance.status().watcherError.code, "DEFAULTS_QUERY_FAILED");
  const failureScripts = net.scripts.slice(before);
  assert.equal(failureScripts.some((script) => script.includes("New-NetRoute") || script.includes("Remove-NetRoute")), false);
  await net.instance._stopWatcher();
});

test("watcher rebuilds server host routes after a physical network change and stays fail closed", async (t) => {
  const net = fakeNetwork(t, { defaults: [{ ...IPV4 }, { ...VPN }] });
  assert.equal((await net.instance.lock("vpn.example")).ok, true);
  const newPhysical = {
    ...IPV4, ifIndex: 8, nextHop: "10.20.0.1", metric: 10,
    alias: "Wi-Fi", interfaceGuid: "wifi-guid",
  };
  net.defaults.push(newPhysical);
  const watched = await net.instance._watchOnce(net.instance.generation);
  assert.equal(watched.ok, true, JSON.stringify(watched));
  assert.equal(watched.rebuilt, true);
  assert.equal(net.hostRoutes.has("203.0.113.10:8:10.20.0.1"), true);
  assert.equal(net.hostRoutes.has("203.0.113.11:8:10.20.0.1"), true);
  assert.equal(net.hostRoutes.has("203.0.113.10:7:192.168.1.1"), false);
  assert.equal(net.defaults.some((item) => item.ifIndex === 8), false, "new physical default removed");
  assert.equal(net.instance.snapshot.some((item) => item.ifIndex === 8), true, "new default is recoverable");
  await net.instance._stopWatcher();
});

test("watcher rebuild failure still removes physical defaults and reports diagnostics", async (t) => {
  const net = fakeNetwork(t, { defaults: [{ ...IPV4 }, { ...VPN }] });
  assert.equal((await net.instance.lock("vpn.example")).ok, true);
  net.defaults.push({ ...IPV4, ifIndex: 8, nextHop: "10.20.0.1" });
  net.setHostAddFailures(["203.0.113.11:8:10.20.0.1"]);
  const watched = await net.instance._watchOnce(net.instance.generation);
  assert.equal(watched.ok, false);
  assert.ok(net.instance.status().watcherError);
  assert.equal(net.defaults.some((item) => item.ifIndex === 8), false);
  assert.equal(net.hostRoutes.has("203.0.113.10:8:10.0.0.1"), false);
  await net.instance._stopWatcher();
});

test("atomic marker writes use tmp+rename, preserve valid JSON, and restore records own flags", async (t) => {
  const root = tempRoot(t);
  const file = path.join(root, "nested", "killswitch.json");
  atomicWriteFileSync(file, "first");
  atomicWriteFileSync(file, "second");
  assert.equal(fs.readFileSync(file, "utf8"), "second");
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["killswitch.json"]);

  const net = fakeNetwork(t, { rootDir: root });
  assert.equal((await net.instance.lock("vpn.example")).ok, true);
  const raw = fs.readFileSync(net.instance.markerPath, "utf8");
  const marker = JSON.parse(raw);
  assert.equal(marker.serverRoutes.every((item) => item.owned === true), true);
  assert.equal(validateMarker(marker).serverRoutes.every((item) => item.owned === true), true);
  assert.equal(fs.readdirSync(root).some((name) => name.endsWith(".tmp")), false);
});

test("legacy marker routes default to unowned and are never deleted", async (t) => {
  const root = tempRoot(t);
  const marker = {
    locked: true,
    snapshot: [IPV4],
    serverRoutes: [{ ip: "203.0.113.10", ifIndex: 7, gateway: "192.168.1.1" }],
    serverHost: "old.example",
  };
  fs.writeFileSync(path.join(root, "killswitch.json"), JSON.stringify(marker));
  const net = fakeNetwork(t, { rootDir: root, defaults: [], hostRoutes: [route("203.0.113.10")] });
  const result = await net.instance.restoreOnStartup();
  assert.equal(result.restored, true, result.message);
  assert.equal(net.hostRoutes.size, 1);
  assert.equal(ownedScripts(net.scripts).length, 0);
});

test("restore requires exact route metric and keeps the marker after verification failure", async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, "killswitch.json"), JSON.stringify({
    locked: true,
    snapshot: [{ ...IPV4, metric: 42 }],
    serverRoutes: [],
    serverHost: "vpn.example",
  }));
  const wrongMetric = { ...IPV4, metric: 500 };
  const net = fakeNetwork(t, { rootDir: root, defaults: [wrongMetric] });
  // Simulate a machine which accepts New-NetRoute/Set-NetRoute but whose live
  // verification still reports the wrong metric.
  const originalRunner = net.instance.runner;
  net.instance.runner = async (script) => {
    if (script.includes("New-NetRoute -AddressFamily") || script.includes("Set-NetRoute -AddressFamily")) return { ok: true, status: 0, out: "" };
    return originalRunner(script);
  };
  const result = await net.instance.restoreOnStartup();
  assert.equal(result.restored, false);
  assert.equal(result.restoreFailed, true);
  assert.equal(result.failed.length, 1);
  assert.equal(fs.existsSync(net.instance.markerPath), true);
  assert.equal(net.instance.status().restoreFailed, true);
});

test("marker validation rejects shell-shaped and structurally invalid route fields", () => {
  const base = { locked: true, snapshot: [], serverRoutes: [], serverHost: "vpn.example" };
  assert.equal(validateMarker(base).serverRoutes[0], undefined);
  for (const serverRoute of [
    { ip: "1.2.3.4'; Calc; '", ifIndex: 7, gateway: "192.168.1.1" },
    { ip: "1.2.3.4", ifIndex: "7;Calc", gateway: "192.168.1.1" },
    { ip: "1.2.3.4", ifIndex: 7, gateway: "192.168.1.1' ; Calc" },
  ]) {
    assert.throws(() => validateMarker({ ...base, serverRoutes: [serverRoute] }), /无效/);
  }
  assert.throws(() => parseJsonArrayStrict("not-json"), /无效 JSON/);
});

test("invalid adapter pins cannot become PowerShell input", (t) => {
  const net = fakeNetwork(t, { defaults: [] });
  assert.throws(() => net.instance.setTrustedVpnInterface("7; Remove-NetRoute", "Ethernet"), /无效/);
  assert.throws(() => net.instance.setTrustedVpnInterface(0, "Ethernet"), /无效/);
});
