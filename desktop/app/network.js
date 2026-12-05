"use strict";

const net = require("net");
const { spawn } = require("child_process");

function powershell(script, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], { windowsHide: true });
    let out = "";
    let settled = false;
    const timer = setTimeout(() => {
      try { child.kill(); } catch (err) {}
      finish({ ok: false, out: "", error: "网卡查询超时。" });
    }, timeoutMs || 6000);
    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    }
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.on("error", (error) => finish({ ok: false, out: "", error: error.message }));
    child.on("close", (code) => finish({ ok: code === 0, out: out.trim(), error: code === 0 ? "" : "网卡查询失败。" }));
  });
}

async function findVpnInterface(localIp, runner) {
  if (net.isIP(localIp) !== 4) throw new Error("无效的 VPN 本地 IPv4 地址。");
  const script = `Get-NetIPAddress -AddressFamily IPv4 -IPAddress '${localIp}' -ErrorAction Stop | Select-Object -First 1 InterfaceIndex,InterfaceAlias | ConvertTo-Json -Compress`;
  const result = await (runner || powershell)(script);
  if (!result || !result.ok || !result.out) throw new Error((result && result.error) || "找不到 VPN 本地地址对应的网卡。");
  const row = JSON.parse(result.out);
  const ifIndex = Number(row.InterfaceIndex);
  if (!Number.isSafeInteger(ifIndex) || ifIndex <= 0) throw new Error("VPN 网卡返回了无效的 InterfaceIndex。");
  return { ifIndex, alias: typeof row.InterfaceAlias === "string" ? row.InterfaceAlias : "" };
}

module.exports = { findVpnInterface };
