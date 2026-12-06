"use strict";

const fs = require("fs");
const path = require("path");

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function atomicWriteJson(file, value) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: "utf8", mode: 0o600 });
  try {
    fs.renameSync(temp, file);
  } catch (err) {
    if (!fs.existsSync(file)) throw err;
    fs.copyFileSync(temp, file);
    fs.unlinkSync(temp);
  }
}

function validateSettings(raw, defaults) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const result = clone(defaults);
  const booleanKeys = [
    "notifications", "autostart", "connectOnLaunch", "trayClickToggle", "closeHintSeen", "simpleMode", "forceUdp53", "dnsLeak",
    "ipv4Only", "splitTunnel", "killSwitch", "autoReconnect",
  ];
  booleanKeys.forEach((key) => {
    if (typeof source[key] === "boolean") result[key] = source[key];
  });
  if (["system", "light", "dark"].includes(source.theme)) result.theme = source.theme;
  if (typeof source.defaultId === "string" || source.defaultId === null) result.defaultId = source.defaultId;
  if (source.window && typeof source.window === "object") {
    result.window = {
      width: Math.max(860, Math.min(7680, Number(source.window.width) || defaults.window.width)),
      height: Math.max(580, Math.min(4320, Number(source.window.height) || defaults.window.height)),
    };
  }
  return result;
}

class JsonStore {
  constructor(file, defaults, validate) {
    this.file = file;
    this.defaults = clone(defaults);
    this.validate = validate || ((value) => Object.assign({}, defaults, value || {}));
    this.value = clone(defaults);
    this.recoveredFrom = "";
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.value = this.validate(raw, this.defaults);
    } catch (err) {
      if (err.code !== "ENOENT") {
        const backup = `${this.file}.corrupt-${Date.now()}`;
        try { fs.copyFileSync(this.file, backup); this.recoveredFrom = backup; } catch (backupErr) {}
      }
      this.value = this.validate(this.defaults, this.defaults);
    }
    return this.value;
  }

  update(patch) {
    const next = Object.assign({}, this.value, patch || {});
    const validated = this.validate(next, this.defaults);
    atomicWriteJson(this.file, validated);
    this.value = validated;
    return this.value;
  }
}

module.exports = { JsonStore, atomicWriteJson, validateSettings };
