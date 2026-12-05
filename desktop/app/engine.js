"use strict";

const { EventEmitter } = require("events");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const crypto = require("crypto");
const { spawn } = require("child_process");

const MANAGEMENT_PASSWORD_BYTES = 32;
const TAIL_READ_BYTES = 64 * 1024;

function cancelledError() {
  return Object.assign(new Error("连接已取消。"), { code: "ERR_ENGINE_CANCELLED" });
}

// Only read the end of the log. OpenVPN logs can grow for the whole session.
function readTail(file, lines) {
  let fd;
  try {
    const size = fs.statSync(file).size;
    if (!size) return "";
    const length = Math.min(size, TAIL_READ_BYTES);
    const buffer = Buffer.alloc(length);
    fd = fs.openSync(file, "r");
    fs.readSync(fd, buffer, 0, length, size - length);
    return buffer.toString("utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
  } catch (err) {
    return "";
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (err) {}
    }
  }
}

// Management arguments are quoted, never interpolated as raw command lines.
// CR/LF are escaped as text so a credential cannot inject another command.
function quoteManagementArg(value) {
  return `"${String(value == null ? "" : value)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")}"`;
}

function classifyText(text) {
  const s = String(text || "");
  if (/AUTH_FAILED|authentication failed|verification failed/i.test(s)) return { state: "auth-failed", code: "AUTH_FAILED" };
  if (/certificate has expired|certificate verify failed|VERIFY ERROR|not yet valid/i.test(s)) return { state: "cert-expired", code: "CERT_INVALID" };
  if (/Cannot open TAP|All TAP-Windows adapters|TAP-Windows|CreateFile failed on TAP|Wintun.*(failed|not found|missing)|adapter.*(not found|missing)/i.test(s)) return { state: "adapter-error", code: "ADAPTER_NOT_FOUND" };
  if (/Access is denied|requires administrator|elevation|OpenVPNService|service.*not (running|installed)/i.test(s)) return { state: "needs-admin", code: "ACCESS_DENIED" };
  if (/getaddrinfo|Temporary failure in name resolution|Network is unreachable|No route to host|Could not resolve/i.test(s)) return { state: "offline", code: "NETWORK_UNAVAILABLE" };
  return null;
}

function parseCrv1(text) {
  const m = String(text || "").match(/CRV1:([^:]*):([^:]*):([^:]*):([^\]'\r\n]*)/);
  if (!m) return null;
  let username = "";
  try { username = Buffer.from(m[3] || "", "base64").toString("utf8"); } catch (err) { username = ""; }
  return {
    flags: m[1] || "",
    stateId: m[2] || "",
    username,
    challenge: (m[4] || "").trim(),
    responseRequired: /R/i.test(m[1] || ""),
    echo: /E/i.test(m[1] || ""),
  };
}

function classifyLogLevel(flags) {
  if (/[EF]/.test(flags)) return "ERROR";
  if (/W/.test(flags)) return "WARN";
  return "INFO";
}

function inferSource(message) {
  const s = String(message || "");
  if (/AUTH|PASSWORD|username|credential/i.test(s)) return "auth";
  if (/TLS|VERIFY|cipher|handshake|Control Channel/i.test(s)) return "tls";
  if (/PUSH|OPTIONS|config|cipher negotiation/i.test(s)) return "config";
  if (/TAP|Wintun|DCO|tun|ifconfig|adapter/i.test(s)) return "tun";
  if (/route|NETSH|DNS|dhcp/i.test(s)) return "route";
  return "engine";
}

class Engine extends EventEmitter {
  constructor(options) {
    super();
    const opts = options || {};
    this.openvpnPath = opts.openvpnPath || "";
    this.rootDir = opts.rootDir || process.cwd();
    this.logDir = path.join(this.rootDir, "logs");
    this.proc = null;
    this.mgmt = null;
    this.buffer = "";
    this.port = 0;
    this.logFile = "";
    this.currentProfile = null;
    this.credentials = null;
    this.usedAuth = false;
    this.usedKey = false;
    this.intentional = false;
    this.terminal = null;
    this.lastLines = [];
    this.connected = false;
    this.localIp = "";
    this._exitEmitted = false;
    this._mgmtReady = false;
    this._mgmtPromise = null;
    this._holdWatch = null;
    this._stopping = false;
    this._authPromptPending = false;
    this._authRequested = false;
    this._keyRequested = false;
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._challengeNotified = false;
    this._testNoPull = !!opts.testNoPull;
    this._spawn = opts.spawn || spawn;
    this._netConnect = opts.netConnect || net.connect;
    this._session = null;
    this._nextSessionId = 0;
    this.sessionId = 0;
  }

  static recoverStaleEngine(rootDir) {
    const dir = rootDir && typeof rootDir === "object" ? rootDir.rootDir : (rootDir || process.cwd());
    const file = path.join(dir, "engine.pid");
    let record;
    try {
      record = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      return false;
    }
    if (!record || !Number.isInteger(record.pid) || record.pid <= 0) return false;

    // Never kill a process here. PID reuse is possible, so only a process that
    // no longer exists is sufficient evidence that our record is stale.
    try {
      process.kill(record.pid, 0);
      return false;
    } catch (err) {
      if (err && err.code === "EPERM") return false;
      if (!err || err.code !== "ESRCH") return false;
    }

    // Do not remove a record replaced between the read and the process check.
    try {
      const current = JSON.parse(fs.readFileSync(file, "utf8"));
      if (JSON.stringify(current) !== JSON.stringify(record)) return false;
      fs.unlinkSync(file);
      return true;
    } catch (err) {
      return false;
    }
  }

  recoverStaleEngine() {
    return Engine.recoverStaleEngine(this.rootDir);
  }

  _isCurrent(session) {
    return !!session && this._session === session && this.sessionId === session.id;
  }

  _matchesSession(session) {
    if (!session) return this._session;
    if (typeof session === "number") return this._session && this._session.id === session ? this._session : null;
    return this._isCurrent(session) ? session : null;
  }

  _setTimer(session, callback, delay, interval) {
    const timer = (interval ? setInterval : setTimeout)(() => {
      if (!this._isCurrent(session)) return;
      callback();
    }, delay);
    session.timers.add(timer);
    return timer;
  }

  _clearSessionTimers(session) {
    if (!session) return;
    for (const timer of session.timers) {
      clearTimeout(timer);
      clearInterval(timer);
    }
    session.timers.clear();
    if (this._holdWatch && this._isCurrent(session)) this._holdWatch = null;
  }

  _cleanupManagementPassword(session) {
    if (!session) return;
    session.managementPassword = null;
    const file = session.passwordFile;
    const dir = session.passwordDir;
    session.passwordFile = null;
    session.passwordDir = null;
    if (file) {
      try { fs.unlinkSync(file); } catch (err) {}
    }
    if (dir) {
      try { fs.rmdirSync(dir); } catch (err) {}
    }
  }

  _createManagementPassword(session) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-engine-"), { mode: 0o700 });
    const file = path.join(dir, "management-password");
    const password = crypto.randomBytes(MANAGEMENT_PASSWORD_BYTES).toString("base64url");
    session.passwordDir = dir;
    session.passwordFile = file;
    session.managementPassword = password;
    try {
      fs.writeFileSync(file, `${password}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
      try { fs.chmodSync(file, 0o600); } catch (err) {}
    } catch (err) {
      this._cleanupManagementPassword(session);
      throw err;
    }
    return file;
  }

  _pidRecord(session) {
    return {
      pid: session.proc.pid,
      startedAt: session.startedAt,
      profileId: session.profileId,
      exe: session.exe,
    };
  }

  _writePidFile(session) {
    if (!session.proc || !Number.isInteger(session.proc.pid) || session.proc.pid <= 0) {
      throw new Error("OpenVPN 没有返回有效的进程 PID。");
    }
    session.pidRecord = this._pidRecord(session);
    fs.writeFileSync(path.join(this.rootDir, "engine.pid"), JSON.stringify(session.pidRecord), { encoding: "utf8", mode: 0o600 });
  }

  _removePidFile(session) {
    if (!session || !session.pidRecord) return;
    const file = path.join(this.rootDir, "engine.pid");
    try {
      const current = JSON.parse(fs.readFileSync(file, "utf8"));
      const own = session.pidRecord;
      if (current.pid !== own.pid || current.startedAt !== own.startedAt ||
          current.profileId !== own.profileId || current.exe !== own.exe) return;
      fs.unlinkSync(file);
    } catch (err) {}
    session.pidRecord = null;
  }

  _clearSecrets() {
    this.credentials = null;
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._authPromptPending = false;
    this._authRequested = false;
    this._keyRequested = false;
    this._challengeNotified = false;
  }

  async findPort() {
    for (let port = 7505; port < 7600; port += 1) {
      const free = await new Promise((resolve) => {
        const server = net.createServer();
        server.once("error", () => resolve(false));
        server.once("listening", () => server.close(() => resolve(true)));
        server.listen(port, "127.0.0.1");
      });
      if (free) return port;
    }
    throw new Error("没有可用的本地管理端口。");
  }

  emitState(state, message, localIp) {
    this.emit("state", { state, message: message || "", localIp: localIp || "" });
  }

  emitLog(level, message, source) {
    const line = String(message || "").trim();
    if (!line) return;
    this.lastLines.push(`${level} ${line}`);
    if (this.lastLines.length > 120) this.lastLines.shift();
    this.emit("log", { level: level || "INFO", source: source || inferSource(line), message: line });
  }

  failWith(state, message, code) {
    if (this.terminal) return;
    this.terminal = { state, message: message || "", code: code || "" };
    this.emitState(state, message || "", this.localIp || "");
    this.emitLog("ERROR", message || state, "engine");
  }

  send(command) {
    if (!this.mgmt || this.mgmt.destroyed) return false;
    try {
      this.mgmt.write(`${command}\r\n`);
      return true;
    } catch (err) {
      return false;
    }
  }

  async connect(profile, credentials, runtime) {
    if (!profile || !profile.configPath) throw new Error("配置文件不存在。");
    if (!this.openvpnPath || !fs.existsSync(this.openvpnPath)) throw new Error("找不到 openvpn.exe，请先安装 OpenVPN。");
    if (!fs.existsSync(profile.configPath)) throw new Error("找不到 .ovpn 文件，可能已被移动或删除。");

    await this.disconnect();
    const session = {
      id: ++this._nextSessionId,
      proc: null,
      socket: null,
      passwordFile: null,
      passwordDir: null,
      managementPassword: null,
      wait: null,
      mgmtPromise: null,
      timers: new Set(),
      stdoutBuffer: "",
      stderrBuffer: "",
      startedAt: Date.now(),
      profileId: profile.id || profile.name || "",
      exe: this.openvpnPath,
      pidRecord: null,
    };
    this._session = session;
    this.sessionId = session.id;
    this.currentProfile = profile;
    this.credentials = credentials || null;
    this.usedAuth = false;
    this.usedKey = false;
    this.intentional = false;
    this.terminal = null;
    this.connected = false;
    this._exitEmitted = false;
    this._mgmtReady = false;
    this._stopping = false;
    this._authPromptPending = false;
    this._authRequested = false;
    this._keyRequested = false;
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._challengeNotified = false;
    this.lastLines = [];
    this.localIp = "";

    try {
      fs.mkdirSync(this.logDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      this.logFile = path.join(this.logDir, `engine-${stamp}-${session.id}.log`);
      this.port = await this.findPort();
      if (!this._isCurrent(session)) throw cancelledError();
      const passwordFile = this._createManagementPassword(session);

      const args = [
        "--config", profile.configPath,
        "--management", "127.0.0.1", String(this.port), passwordFile,
        "--management-hold",
        "--management-query-passwords",
        "--log", this.logFile,
        "--verb", "3",
      ];
      if (this._testNoPull) args.push("--route-nopull");
      if (runtime && runtime.blockOutsideDns) args.push("--block-outside-dns");
      if (runtime && runtime.blockIpv6) args.push("--block-ipv6");
      if (runtime && runtime.splitTunnel) {
        args.push("--route-nopull");
        args.push("--pull-filter", "ignore", "dhcp-option");
      }
      args.push("--auth-retry", "interact");

      this.emitState("connecting", "正在启动 OpenVPN…");
      this.emitLog("INFO", `Starting ${path.basename(this.openvpnPath)} for ${profile.name}`, "engine");

      try {
        session.proc = this._spawn(this.openvpnPath, args, {
          // Resolve relative cert/key/ta paths next to the profile, not inside the engine bin.
          cwd: path.dirname(profile.configPath),
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
        this.proc = session.proc;
      } catch (err) {
        throw new Error(`无法启动 OpenVPN：${err.message}`);
      }

      this._writePidFile(session);
      session.proc.stdout.setEncoding("utf8");
      session.proc.stderr.setEncoding("utf8");
      session.proc.stdout.on("data", (chunk) => this.ingestProcessOutput(chunk, "OUT", session));
      session.proc.stderr.on("data", (chunk) => this.ingestProcessOutput(chunk, "ERR", session));
      session.proc.on("error", (err) => {
        if (this._isCurrent(session)) this.emitLog("ERROR", `OpenVPN process error: ${err.message}`, "engine");
      });
      session.proc.on("exit", (code) => this.onProcessExit(code, session));

      await this.waitForManagement(26000, session);
      if (!this._isCurrent(session)) throw cancelledError();
      return true;
    } catch (err) {
      this._cleanupManagementPassword(session);
      if (this._isCurrent(session)) await this.disconnect();
      throw err;
    }
  }

  ingestProcessOutput(chunk, stream, session) {
    const active = session ? this._matchesSession(session) : this._session;
    if (!active || (session && !this._isCurrent(active))) return;
    const key = stream === "ERR" ? "stderrBuffer" : "stdoutBuffer";
    active[key] += String(chunk || "");
    const lines = active[key].split(/\r?\n/);
    active[key] = lines.pop() || "";
    for (const line of lines) {
      if (!line) continue;
      if (this.lastLines.length > 120) this.lastLines.shift();
      this.lastLines.push(line);
    }
  }

  _flushProcessOutput(session) {
    if (!session) return;
    for (const key of ["stdoutBuffer", "stderrBuffer"]) {
      if (session[key]) {
        this.lastLines.push(session[key]);
        session[key] = "";
      }
    }
    while (this.lastLines.length > 120) this.lastLines.shift();
  }

  _cancelManagementWait(session, error) {
    if (!session || !session.wait) return;
    const wait = session.wait;
    session.wait = null;
    session.mgmtPromise = null;
    if (this._isCurrent(session)) this._mgmtPromise = null;
    if (wait.retryTimer) clearTimeout(wait.retryTimer);
    if (wait.timeoutTimer) clearTimeout(wait.timeoutTimer);
    if (wait.socket) {
      try { wait.socket.destroy(); } catch (err) {}
    }
    if (!wait.done) {
      wait.done = true;
      wait.reject(error || cancelledError());
    }
  }

  waitForManagement(timeoutMs, session) {
    const active = session ? this._matchesSession(session) : this._session;
    if (!active || (session && !this._isCurrent(active))) return Promise.reject(cancelledError());
    if (active.mgmtPromise) return active.mgmtPromise;

    const promise = new Promise((resolve, reject) => {
      const wait = { socket: null, retryTimer: null, timeoutTimer: null, done: false, reject };
      active.wait = wait;

      const finish = (err) => {
        if (wait.done) return;
        wait.done = true;
        if (wait.retryTimer) clearTimeout(wait.retryTimer);
        if (wait.timeoutTimer) clearTimeout(wait.timeoutTimer);
        active.wait = null;
        if (err) {
          active.mgmtPromise = null;
          if (this._isCurrent(active)) this._mgmtPromise = null;
          this._cleanupManagementPassword(active);
          reject(err);
        } else {
          resolve(true);
        }
      };

      const attempt = () => {
        if (wait.done || !this._isCurrent(active)) {
          finish(cancelledError());
          return;
        }
        const socket = this._netConnect({ host: "127.0.0.1", port: this.port });
        wait.socket = socket;
        socket.setEncoding("utf8");
        socket.setNoDelay(true);
        let attemptDone = false;
        const retry = () => {
          if (attemptDone || wait.done) return;
          attemptDone = true;
          try { socket.destroy(); } catch (err) {}
          if (wait.done || !this._isCurrent(active)) {
            finish(cancelledError());
            return;
          }
          wait.retryTimer = setTimeout(() => {
            wait.retryTimer = null;
            attempt();
          }, 260);
        };
        socket.once("error", retry);
        socket.once("connect", () => {
          if (attemptDone || wait.done || !this._isCurrent(active)) {
            try { socket.destroy(); } catch (err) {}
            finish(cancelledError());
            return;
          }
          attemptDone = true;
          socket.removeListener("error", retry);
          active.socket = socket;
          this.mgmt = socket;
          this._mgmtReady = true;
          this.buffer = "";
          try {
            // The initial management password is a raw protocol line, not an
            // OpenVPN credential argument. It is generated without CR/LF.
            socket.write(`${active.managementPassword}\r\n`);
          } catch (err) {
            finish(Object.assign(new Error("管理通道认证失败。"), { cause: err }));
            try { socket.destroy(); } catch (err2) {}
            return;
          } finally {
            this._cleanupManagementPassword(active);
          }

          socket.on("data", (chunk) => {
            if (this._isCurrent(active) && active.socket === socket) this.onManagementData(chunk);
          });
          socket.on("error", (err) => {
            if (this._isCurrent(active) && active.socket === socket && !this._stopping) {
              this.emitLog("WARN", `Management channel: ${err.message}`, "engine");
            }
          });
          socket.on("close", () => {
            if (!this._isCurrent(active) || active.socket !== socket) return;
            active.socket = null;
            this.mgmt = null;
            this._mgmtReady = false;
          });
          finish();
          this.send("state on");
          this._setTimer(active, () => { if (this._mgmtReady) this.send("bytecount 1"); }, 40);
          this._setTimer(active, () => { if (this._mgmtReady) this.send("log on all"); }, 90);
          this._setTimer(active, () => { if (this._mgmtReady) this.send("hold release"); }, 180);
          if (this._holdWatch) clearInterval(this._holdWatch);
          this._holdWatch = this._setTimer(active, () => {
            if (this._mgmtReady && !this.connected && !this.terminal) this.send("hold release");
          }, 1500, true);
          this.emitLog("INFO", "Management channel connected · releasing hold", "engine");
        });
      };
      wait.timeoutTimer = setTimeout(() => {
        const tail = readTail(this.logFile, 30) || this.lastLines.slice(-30).join("\n");
        const kind = classifyText(tail);
        const message = kind
          ? `${kind.code}: ${tail.split(/\r?\n/).filter(Boolean).slice(-1)[0] || kind.code}`
          : (tail.split(/\r?\n/).filter(Boolean).slice(-1)[0] || "OpenVPN 引擎没有在预期时间内响应。");
        finish(Object.assign(new Error(message), { state: kind ? kind.state : "needs-admin" }));
      }, timeoutMs);
      attempt();
    });
    active.mgmtPromise = promise;
    this._mgmtPromise = promise;
    return promise;
  }

  onManagementData(chunk) {
    this.buffer += String(chunk || "");
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const raw = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      if (raw.trim()) this.handleManagementLine(raw);
    }
  }

  handleChallenge(challenge, force) {
    if (!challenge) return;
    const same = this.challenge && this.challenge.stateId === challenge.stateId;
    if (!same || force) {
      this.challenge = challenge;
      this.challengeResponse = null;
      this.challengeSent = false;
      this.usedAuth = false;
      this._challengeNotified = false;
    }
    this.emitState("connecting", `需要二次验证：${challenge.challenge}`);
    this.emitChallengeRequired();
  }

  emitChallengeRequired() {
    if (!this.challenge || this._challengeNotified) return;
    this._challengeNotified = true;
    this.emit("challenge-required", {
      challenge: this.challenge.challenge,
      stateId: this.challenge.stateId,
      username: this.challenge.username,
      responseRequired: this.challenge.responseRequired,
      echo: this.challenge.echo,
    });
    this.emitLog("WARN", `Dynamic challenge: ${this.challenge.challenge}`, "auth");
  }

  sendChallengeCredentials() {
    if (!this.challenge || this.challengeSent || !this._authPromptPending) return false;
    if (this.challengeResponse === null) return false;
    const user = this.challenge.username || (this.credentials && this.credentials.username) || "";
    const password = `CRV1::${this.challenge.stateId}::${this.challengeResponse}`;
    this.send(`username "Auth" ${quoteManagementArg(user)}`);
    this.send(`password "Auth" ${quoteManagementArg(password)}`);
    this.challengeSent = true;
    this.usedAuth = true;
    this._authPromptPending = false;
    this._authRequested = false;
    this.emitLog("INFO", "Dynamic challenge response submitted", "auth");
    return true;
  }

  _requestAuth(kind) {
    if (kind === "Private Key") {
      this._keyRequested = true;
      this.emitState("connecting", "私钥需要密码");
      this.emitLog("WARN", "Private key requires a password", "auth");
    } else {
      this._authRequested = true;
      this.emitState("connecting", "服务器要求用户名与密码");
      this.emitLog("WARN", "Server requested credentials", "auth");
    }
    this.emit("auth-required", { kind });
  }

  handleManagementLine(line) {
    if (line.startsWith(">STATE:")) {
      if (this._holdWatch) {
        clearInterval(this._holdWatch);
        this._holdWatch = null;
      }
      const payload = line.slice(7);
      const parts = payload.split(",");
      const state = parts[1] || "";
      const description = parts[2] || "";
      const localIp = parts[3] || "";
      this.emitLog("INFO", `STATE ${state}${description ? " · " + description : ""}`, "state");
      if (state === "CONNECTED") {
        this.connected = true;
        this.localIp = localIp;
        this.terminal = null;
        this._clearSecrets();
        this.emitState("connected", description, localIp);
      } else if (state === "RECONNECTING") {
        this.connected = false;
        this.emitState("reconnecting", description || "连接中断，正在重连…");
      } else if (["WAIT", "AUTH", "GET_CONFIG", "ASSIGN_IP", "ADD_ROUTES", "RESOLVE"].includes(state)) {
        this.emitState("connecting", description || state);
      } else if (state === "EXITING") {
        this.connected = false;
        if (!this.terminal) this.emitState("disconnected", description || "OpenVPN 已退出");
      }
      return;
    }

    if (line.startsWith(">BYTECOUNT:")) {
      const parts = line.slice(11).split(",");
      const rx = Number(parts[0]) || 0;
      const tx = Number(parts[1]) || 0;
      this.emit("bytes", { rx, tx });
      return;
    }

    if (line.startsWith(">LOG:")) {
      const payload = line.slice(5);
      const first = payload.indexOf(",");
      const second = first >= 0 ? payload.indexOf(",", first + 1) : -1;
      const flags = first >= 0 && second > first ? payload.slice(first + 1, second) : "";
      const message = second > first ? payload.slice(second + 1) : payload;
      const level = classifyLogLevel(flags);
      const cipherMatch = message.match(/Data Channel: cipher '([^']+)'/i);
      if (cipherMatch) this.emit("info", { cipher: cipherMatch[1] });
      const tlsMatch = message.match(/Control Channel: (TLSv[0-9.]+)/i);
      if (tlsMatch) this.emit("info", { tls: tlsMatch[1].replace(/^TLSv/i, "") });
      this.emitLog(level, message, inferSource(message));
      const crv = parseCrv1(message);
      if (crv) {
        this.handleChallenge(crv);
        return;
      }
      const kind = classifyText(message);
      if (kind) {
        if (kind.state === "offline") {
          this.emitState("offline", message);
        } else {
          this.failWith(kind.state, message, kind.code);
        }
      }
      return;
    }

    if (line.startsWith(">PASSWORD:Need ")) {
      const need = line.slice(">PASSWORD:Need ".length);
      if (/Auth/i.test(need)) {
        this._authRequested = true;
        if (this.challenge) {
          this._authPromptPending = true;
          if (this.challengeResponse !== null) {
            this.sendChallengeCredentials();
          } else {
            this.emitState("connecting", `需要二次验证：${this.challenge.challenge}`);
            this.emitChallengeRequired();
          }
        } else if (this.credentials && this.credentials.username && !this.usedAuth) {
          this.usedAuth = true;
          this._authRequested = false;
          this.send(`username "Auth" ${quoteManagementArg(this.credentials.username)}`);
          this.send(`password "Auth" ${quoteManagementArg(this.credentials.password || "")}`);
          this.emitLog("INFO", "Credentials submitted to OpenVPN", "auth");
        } else {
          this._requestAuth("Auth");
        }
      } else if (/Private Key/i.test(need)) {
        this._keyRequested = true;
        if (this.credentials && this.credentials.password && !this.usedKey) {
          this.usedKey = true;
          this._keyRequested = false;
          this.send(`password "Private Key" ${quoteManagementArg(this.credentials.password)}`);
        } else {
          this._requestAuth("Private Key");
        }
      }
      return;
    }

    if (line.startsWith(">PASSWORD:Verification Failed")) {
      const crv = parseCrv1(line);
      if (crv) {
        this.handleChallenge(crv, true);
      } else if (/Private Key/i.test(line)) {
        this.usedKey = true;
        this.failWith("auth-failed", line, "AUTH_FAILED");
        this._requestAuth("Private Key");
      } else {
        // Keep --auth-retry interact alive, but require explicit new input.
        // In particular, do not auto-submit the rejected stored password again.
        this.usedAuth = true;
        this.failWith("auth-failed", line, "AUTH_FAILED");
        this._requestAuth("Auth");
      }
      return;
    }

    if (line.startsWith(">INFO:")) {
      this.emitLog("INFO", line.slice(6), inferSource(line));
      return;
    }

    if (line.startsWith(">HOLD:")) {
      this.emitLog("INFO", line.slice(6), "engine");
    }
  }

  provideChallenge(response) {
    if (!this.challenge) return false;
    this.challengeResponse = String(response == null ? "" : response);
    if (this._authPromptPending) this.sendChallengeCredentials();
    return true;
  }

  provideCredentials(credentials) {
    this.credentials = credentials || {};
    let submitted = false;
    if (this._authRequested && this.credentials.username) {
      this.usedAuth = true;
      this._authRequested = false;
      this._authPromptPending = false;
      this.send(`username "Auth" ${quoteManagementArg(this.credentials.username)}`);
      this.send(`password "Auth" ${quoteManagementArg(this.credentials.password || "")}`);
      submitted = true;
    }
    if (this._keyRequested && this.credentials.password) {
      this.usedKey = true;
      this._keyRequested = false;
      this.send(`password "Private Key" ${quoteManagementArg(this.credentials.password)}`);
      submitted = true;
    }
    if (submitted) this.emitLog("INFO", "Credentials submitted", "auth");
  }

  onProcessExit(code, session) {
    const active = session === undefined ? this._session : this._matchesSession(session);
    if (!active || (session !== undefined && !this._isCurrent(active))) return;

    this._flushProcessOutput(active);
    this._clearSessionTimers(active);
    this._cancelManagementWait(active, Object.assign(new Error("OpenVPN 已退出。"), { code: "ERR_ENGINE_EXIT" }));
    this._cleanupManagementPassword(active);
    this._removePidFile(active);
    const socket = active.socket;
    active.socket = null;
    if (socket && !socket.destroyed) {
      try { socket.destroy(); } catch (err) {}
    }

    const wasIntentional = this.intentional;
    const terminal = this.terminal;
    this._session = null;
    this.sessionId = 0;
    this.proc = null;
    this.connected = false;
    this.mgmt = null;
    this._mgmtReady = false;
    this._mgmtPromise = null;
    this._holdWatch = null;
    this.emitLog(wasIntentional ? "INFO" : "ERROR", `OpenVPN exited${code == null ? "" : " · code " + code}`, "engine");
    if (!this._exitEmitted) {
      this._exitEmitted = true;
      if (!wasIntentional && !terminal) {
        const tail = readTail(this.logFile, 30) || this.lastLines.slice(-30).join("\n");
        const kind = classifyText(tail);
        if (kind) {
          this.failWith(kind.state, tail.split(/\r?\n/).filter(Boolean).slice(-1)[0] || kind.code, kind.code);
        } else {
          this.emitState("disconnected", "OpenVPN 已退出");
        }
      } else if (wasIntentional) {
        this.emitState("disconnected", "已断开连接");
      }
    }
    this.currentProfile = null;
    this._clearSecrets();
    this._stopping = false;
  }

  async disconnect() {
    const session = this._session;
    if (!session) {
      this._clearSecrets();
      return;
    }
    this.intentional = true;
    this._stopping = true;

    // Detach first: every late process/socket/timer callback now becomes stale.
    this._session = null;
    this.sessionId = 0;
    this.proc = null;
    this.mgmt = null;
    this._mgmtReady = false;
    this._mgmtPromise = null;
    this._holdWatch = null;
    this.connected = false;
    this.currentProfile = null;
    this.terminal = null;
    this._clearSecrets();
    this._clearSessionTimers(session);
    this._cancelManagementWait(session, cancelledError());
    this._cleanupManagementPassword(session);
    this._removePidFile(session);

    const proc = session.proc;
    const socket = session.socket;
    session.socket = null;
    const hadProcess = !!proc && !proc.killed;
    if (socket && !socket.destroyed) this.sendToSocket(socket, "signal SIGTERM");
    if (proc) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(killTimer);
          resolve();
        };
        const killTimer = setTimeout(() => {
          try { proc.kill(); } catch (err) {}
          finish();
        }, 2200);
        proc.once("exit", finish);
        if (proc.exitCode !== null && proc.exitCode !== undefined) finish();
        else if (!socket) {
          try { proc.kill(); } catch (err) {}
        }
      });
    }
    if (socket && !socket.destroyed) {
      try { socket.destroy(); } catch (err) {}
    }
    if (!this._session) {
      this._stopping = false;
      if (hadProcess) this.emitState("disconnected", "已断开连接");
    }
  }

  sendToSocket(socket, command) {
    if (!socket || socket.destroyed) return false;
    try {
      socket.write(`${command}\r\n`);
      return true;
    } catch (err) {
      return false;
    }
  }

  isRunning() {
    return !!(this.proc && !this.proc.killed && (this.proc.exitCode === null || this.proc.exitCode === undefined));
  }
}

module.exports = { Engine, classifyText, readTail, parseCrv1, quoteManagementArg };
