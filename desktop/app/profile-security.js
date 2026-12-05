"use strict";

const EXECUTABLE_DIRECTIVES = new Set([
  "up", "down", "route-up", "route-pre-down", "ipchange", "tls-verify",
  "auth-user-pass-verify", "client-connect", "client-disconnect", "learn-address",
  "tls-crypt-v2-verify",
]);
const EXTERNAL_COMPONENT_DIRECTIVES = new Set([
  "plugin", "management", "management-client-user", "management-client-group",
  "pkcs11-providers", "cryptoapicert", "include", "config", "providers",
]);

function scanProfileSecurity(source) {
  const directives = new Set();
  const lines = [];
  let inlineBlock = "";
  String(source || "").split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    const open = line.match(/^<([a-zA-Z0-9_-]+)>\s*$/);
    if (open) {
      inlineBlock = open[1].toLowerCase();
      return;
    }
    if (/^<\/[a-zA-Z0-9_-]+>\s*$/.test(line)) {
      inlineBlock = "";
      return;
    }
    if ((inlineBlock && inlineBlock !== "connection") || !line || line.startsWith("#") || line.startsWith(";")) return;
    const match = line.match(/^([a-zA-Z0-9_-]+)(?:\s+(.*))?$/);
    if (!match) return;
    const directive = match[1].toLowerCase();
    const args = match[2] || "";
    const executable = EXECUTABLE_DIRECTIVES.has(directive);
    const external = EXTERNAL_COMPONENT_DIRECTIVES.has(directive) || directive === "management" || directive.startsWith("management-");
    const enablesScripts = directive === "script-security" && /^(?:2|3)(?:\s|$)/.test(args);
    if (!executable && !external && !enablesScripts) return;
    directives.add(directive);
    lines.push({ line: index + 1, directive });
  });
  return { dangerous: lines.length > 0, directives: Array.from(directives), lines };
}

module.exports = { scanProfileSecurity };
