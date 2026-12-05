"use strict";

const fs = require("fs");
const path = require("path");

function redactLog(text) {
  return String(text || "")
    .replace(/((?:password|passwd|token|secret|authorization)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]")
    .replace(/(username\s+["']?)[^"'\s]+/gi, "$1[REDACTED]")
    .replace(/\b(?:[A-F0-9]{32,})\b/gi, "[REDACTED]");
}

function cleanupLogs(directory, options) {
  const opts = options || {};
  const maxAgeDays = Math.max(1, Number(opts.maxAgeDays) || 7);
  const maxBytes = Math.max(1024 * 1024, Number(opts.maxBytes) || 20 * 1024 * 1024);
  const cutoff = Date.now() - maxAgeDays * 86400000;
  const exclude = opts.exclude ? path.resolve(String(opts.exclude)) : "";
  const removed = [];
  const errors = [];
  let files = [];
  try {
    files = fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^engine-.*\.log$/i.test(entry.name))
      .map((entry) => {
        const file = path.join(directory, entry.name);
        try {
          const stat = fs.statSync(file);
          return { file, size: stat.size, mtime: stat.mtimeMs };
        } catch (err) { return null; }
      }).filter(Boolean).sort((a, b) => b.mtime - a.mtime);
  } catch (err) {
    if (err.code !== "ENOENT") errors.push(err.message);
  }
  let total = files.reduce((sum, file) => sum + file.size, 0);
  for (const file of files) {
    if (exclude && path.resolve(file.file) === exclude) continue;
    if (file.mtime >= cutoff && total <= maxBytes) continue;
    try {
      fs.unlinkSync(file.file);
      removed.push(file.file);
      total -= file.size;
    } catch (err) { errors.push(err.message); }
  }
  return { removed, errors, totalBytes: total };
}

module.exports = { redactLog, cleanupLogs };
