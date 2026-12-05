"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { scanProfileSecurity } = require("../profile-security");
const { validateSettings, JsonStore, atomicWriteJson } = require("../store");
const { cleanupLogs, redactLog } = require("../log-manager");
const { findVpnInterface } = require("../network");

const defaults = { theme: "system", notifications: true, autostart: false, connectOnLaunch: false,
  closeHintSeen: false, defaultId: null, dnsLeak: true, ipv4Only: false, splitTunnel: false,
  killSwitch: false, autoReconnect: true, window: { width: 1000, height: 700 } };

test("profile security detects scripts, plugins and management overrides, but ignores certificates", () => {
  const result = scanProfileSecurity(`<ca>\nplugin ignored\n</ca>\nscript-security 2\nup "up.cmd"\n# down ignored\n`);
  assert.equal(result.dangerous, true);
  assert.deepEqual(result.directives.sort(), ["script-security", "up"]);
  assert.equal(scanProfileSecurity("client\nremote vpn.example 1194\n").dangerous, false);
  const management = scanProfileSecurity("client\nmanagement-client-auth\nmanagement-external-key /tmp/key\n");
  assert.equal(management.dangerous, true);
  assert.ok(management.directives.includes("management-client-auth"));
  assert.ok(management.directives.includes("management-external-key"));
  const connection = scanProfileSecurity("<connection>\nplugin /tmp/x.dll\n</connection>\n");
  assert.equal(connection.dangerous, true);
  assert.equal(scanProfileSecurity("include C:\\tmp\\extra.conf\n").dangerous, true);
  assert.equal(scanProfileSecurity("tls-crypt-v2-verify verify.cmd\n").dangerous, true);
  assert.equal(scanProfileSecurity("providers legacy\n").dangerous, true);
});

test("settings validator rejects unknown and invalid values", () => {
  const value = validateSettings({ theme: "javascript:bad", notifications: "false", window: { width: -4 }, extra: true }, defaults);
  assert.equal(value.theme, "system");
  assert.equal(value.notifications, true);
  assert.equal(value.window.width, 860);
  assert.equal("extra" in value, false);
});

test("JsonStore preserves corrupt settings and writes updates", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-store-"));
  const file = path.join(dir, "settings.json");
  fs.writeFileSync(file, "{broken", "utf8");
  const store = new JsonStore(file, defaults, validateSettings);
  assert.equal(store.load().theme, "system");
  assert.ok(store.recoveredFrom);
  store.update({ theme: "dark" });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).theme, "dark");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("atomic JSON writer replaces existing files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-atomic-"));
  const file = path.join(dir, "data.json");
  atomicWriteJson(file, { a: 1 });
  atomicWriteJson(file, { a: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: 2 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("log cleanup applies retention and size bounds", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-logs-"));
  const old = path.join(dir, "engine-old.log");
  const recent = path.join(dir, "engine-recent.log");
  fs.writeFileSync(old, "old");
  fs.writeFileSync(recent, Buffer.alloc(1024 * 1024));
  fs.utimesSync(old, new Date(Date.now() - 10 * 86400000), new Date(Date.now() - 10 * 86400000));
  const result = cleanupLogs(dir, { maxAgeDays: 7, maxBytes: 20 * 1024 * 1024 });
  assert.equal(result.removed.length, 1);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(recent), true);
  assert.equal(cleanupLogs(dir, { maxAgeDays: 1, maxBytes: 1024, exclude: recent }).removed.length, 0);
  assert.equal(fs.existsSync(recent), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("VPN interface is identified by exact local IP", async () => {
  let script = "";
  const result = await findVpnInterface("10.8.0.2", async (command) => {
    script = command;
    return { ok: true, out: JSON.stringify({ InterfaceIndex: 14, InterfaceAlias: "Lumen" }) };
  });
  assert.deepEqual(result, { ifIndex: 14, alias: "Lumen" });
  assert.ok(script.includes("10.8.0.2"));
  await assert.rejects(() => findVpnInterface("10.8.0.2;calc", async () => ({ ok: true, out: "" })));
});

test("diagnostic redaction strips common credential forms", () => {
  const text = redactLog("password=hunter2 username alice token: abcdef1234567890abcdef1234567890");
  assert.equal(text.includes("hunter2"), false);
  assert.equal(text.includes("alice"), false);
  assert.equal(text.includes("abcdef1234567890"), false);
});
