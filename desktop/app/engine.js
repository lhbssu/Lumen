"use strict";

const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readTail(file, lines) {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text.split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
  } catch (err) {
    return "";
  }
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
    this._exitEmitted = false;
    this._mgmtReady = false;
    this._mgmtPromise = null;
    this._holdWatch = null;
    this._stopping = false;
    this._authPromptPending = false;
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._challengeNotified = false;
    this._testNoPull = !!opts.testNoPull;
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
    if (!this.mgmt || this.mgmt.destroyed) return;
    try {
      this.mgmt.write(`${command}\r\n`);
    } catch (err) {
      /* socket may be closing */
    }
  }

  async connect(profile, credentials, runtime) {
    if (!profile || !profile.configPath) throw new Error("配置文件不存在。");
    if (!this.openvpnPath || !fs.existsSync(this.openvpnPath)) throw new Error("找不到 openvpn.exe，请先安装 OpenVPN。");
    if (!fs.existsSync(profile.configPath)) throw new Error("找不到 .ovpn 文件，可能已被移动或删除。");

    await this.disconnect();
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
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._challengeNotified = false;
    this.lastLines = [];
    this.localIp = "";

    fs.mkdirSync(this.logDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    this.logFile = path.join(this.logDir, `engine-${stamp}.log`);
    this.port = await this.findPort();

    const args = [
      "--config", profile.configPath,
      "--management", "127.0.0.1", String(this.port),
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
      this.proc = spawn(this.openvpnPath, args, {
        // Resolve relative cert/key/ta paths next to the profile, not inside the engine bin.
        cwd: path.dirname(profile.configPath),
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      throw new Error(`无法启动 OpenVPN：${err.message}`);
    }

    this.proc.stdout.setEncoding("utf8");
    this.proc.stderr.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => this.ingestProcessOutput(chunk, "OUT"));
    this.proc.stderr.on("data", (chunk) => this.ingestProcessOutput(chunk, "ERR"));
    this.proc.on("error", (err) => {
      this.emitLog("ERROR", `OpenVPN process error: ${err.message}`, "engine");
    });
    this.proc.on("exit", (code) => this.onProcessExit(code));

    await this.waitForManagement(26000);
    return true;
  }

  ingestProcessOutput(chunk) {
    const text = String(chunk || "");
    const lines = text.split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      if (this.lastLines.length > 120) this.lastLines.shift();
      this.lastLines.push(line);
    }
  }

  waitForManagement(timeoutMs) {
    if (this._mgmtPromise) return this._mgmtPromise;
    const started = Date.now();
    this._mgmtPromise = new Promise((resolve, reject) => {
      let done = false;
      const attempt = () => {
        if (done) return;
        if (Date.now() - started > timeoutMs) {
          done = true;
          const tail = readTail(this.logFile, 30) || this.lastLines.slice(-30).join("\n");
          const kind = classifyText(tail);
          const message = kind
            ? `${kind.code}: ${tail.split(/\r?\n/).filter(Boolean).slice(-1)[0] || kind.code}`
            : (tail.split(/\r?\n/).filter(Boolean).slice(-1)[0] || "OpenVPN 引擎没有在预期时间内响应。");
          reject(Object.assign(new Error(message), { state: kind ? kind.state : "needs-admin" }));
          return;
        }
        const socket = net.connect({ host: "127.0.0.1", port: this.port });
        socket.setEncoding("utf8");
        socket.setNoDelay(true);
        const onError = () => {
          socket.destroy();
          setTimeout(attempt, 260);
        };
        socket.once("error", onError);
        socket.once("connect", () => {
          if (done) {
            socket.destroy();
            return;
          }
          done = true;
          socket.removeListener("error", onError);
          this.mgmt = socket;
          this._mgmtReady = true;
          this.buffer = "";
          socket.on("data", (chunk) => this.onManagementData(chunk));
          socket.on("error", (err) => {
            if (!this._stopping) this.emitLog("WARN", `Management channel: ${err.message}`, "engine");
          });
          socket.on("close", () => {
            this.mgmt = null;
            this._mgmtReady = false;
          });
          this.send("state on");
          setTimeout(() => { if (this._mgmtReady) this.send("bytecount 1"); }, 40);
          setTimeout(() => { if (this._mgmtReady) this.send("log on all"); }, 90);
          setTimeout(() => { if (this._mgmtReady) this.send("hold release"); }, 180);
          if (this._holdWatch) clearInterval(this._holdWatch);
          this._holdWatch = setInterval(() => {
            if (this._mgmtReady && !this.connected && !this.terminal) this.send("hold release");
          }, 1500);
          this.emitLog("INFO", "Management channel connected · releasing hold", "engine");
          resolve(true);
        });
      };
      attempt();
    });
    return this._mgmtPromise;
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
    if (!this._challengeNotified) {
      this._challengeNotified = true;
      this.emit("challenge-required", {
        challenge: challenge.challenge,
        stateId: challenge.stateId,
        username: challenge.username,
        responseRequired: challenge.responseRequired,
        echo: challenge.echo,
      });
      this.emitLog("WARN", `Dynamic challenge: ${challenge.challenge}`, "auth");
    }
  }

  sendChallengeCredentials() {
    if (!this.challenge || this.challengeSent) return false;
    if (this.challengeResponse === null) return false;
    const user = this.challenge.username || (this.credentials && this.credentials.username) || "";
    const password = `CRV1::${this.challenge.stateId}::${this.challengeResponse}`;
    this.send(`username "Auth" "${String(user).replace(/"/g, '\\"')}"`);
    this.send(`password "Auth" "${password.replace(/"/g, '\\"')}"`);
    this.challengeSent = true;
    this.usedAuth = true;
    this._authPromptPending = false;
    this.emitLog("INFO", "Dynamic challenge response submitted", "auth");
    return true;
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
        this.challenge = null;
        this.challengeResponse = null;
        this.challengeSent = false;
        this._authPromptPending = false;
        this._challengeNotified = false;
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
        if (this.challenge) {
          this._authPromptPending = true;
          if (this.challengeResponse !== null) {
            this.sendChallengeCredentials();
          } else {
            this.emitState("connecting", `需要二次验证：${this.challenge.challenge}`);
            if (!this._challengeNotified) {
              this._challengeNotified = true;
              this.emit("challenge-required", {
                challenge: this.challenge.challenge,
                stateId: this.challenge.stateId,
                username: this.challenge.username,
                responseRequired: this.challenge.responseRequired,
                echo: this.challenge.echo,
              });
            }
          }
        } else if (this.credentials && this.credentials.username && !this.usedAuth) {
          this.usedAuth = true;
          this.send(`username "Auth" "${String(this.credentials.username).replace(/"/g, '\\"')}"`);
          this.send(`password "Auth" "${String(this.credentials.password || "").replace(/"/g, '\\"')}"`);
          this.emitLog("INFO", "Credentials submitted to OpenVPN", "auth");
        } else {
          this.emitState("connecting", "服务器要求用户名与密码");
          this.emit("auth-required", { kind: "Auth" });
          this.emitLog("WARN", "Server requested credentials", "auth");
        }
      } else if (/Private Key/i.test(need)) {
        if (this.credentials && this.credentials.password && !this.usedKey) {
          this.usedKey = true;
          this.send(`password "Private Key" "${String(this.credentials.password).replace(/"/g, '\\"')}"`);
        } else {
          this.emitState("connecting", "私钥需要密码");
          this.emit("auth-required", { kind: "Private Key" });
          this.emitLog("WARN", "Private key requires a password", "auth");
        }
      }
      return;
    }

    if (line.startsWith(">PASSWORD:Verification Failed")) {
      const crv = parseCrv1(line);
      if (crv) {
        this.handleChallenge(crv, true);
      } else {
        this.failWith("auth-failed", line, "AUTH_FAILED");
        this.send("signal SIGTERM");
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
    if (this._authPromptPending || !this.challengeSent) {
      if (this._authPromptPending) this.sendChallengeCredentials();
    }
    return true;
  }

  provideCredentials(credentials) {
    this.credentials = credentials || {};
    if (this.usedAuth && this.credentials.username) {
      this.send(`username "Auth" "${String(this.credentials.username).replace(/"/g, '\\"')}"`);
    }
    if (this.credentials.username && this.credentials.password) {
      this.usedAuth = true;
      this.send(`username "Auth" "${String(this.credentials.username).replace(/"/g, '\\"')}"`);
      this.send(`password "Auth" "${String(this.credentials.password).replace(/"/g, '\\"')}"`);
    }
    if (this.credentials.password) {
      this.usedKey = true;
      this.send(`password "Private Key" "${String(this.credentials.password).replace(/"/g, '\\"')}"`);
    }
    this.emitLog("INFO", "Credentials submitted", "auth");
  }

  onProcessExit(code) {
    if (this._holdWatch) {
      clearInterval(this._holdWatch);
      this._holdWatch = null;
    }
    const wasIntentional = this.intentional;
    const terminal = this.terminal;
    this.connected = false;
    this.mgmt = null;
    this._mgmtReady = false;
    this._mgmtPromise = null;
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
    this._stopping = false;
  }

  async disconnect() {
    this.intentional = true;
    this._stopping = true;
    if (this._holdWatch) {
      clearInterval(this._holdWatch);
      this._holdWatch = null;
    }
    const hadProcess = !!this.proc && !this.proc.killed;
    if (this.mgmt && !this.mgmt.destroyed) {
      this.send("signal SIGTERM");
      await sleep(120);
    }
    if (this.proc) {
      const proc = this.proc;
      this.proc = null;
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        proc.once("exit", finish);
        setTimeout(() => {
          try { proc.kill(); } catch (err) {}
          finish();
        }, 2200);
      });
    }
    if (this.mgmt && !this.mgmt.destroyed) {
      try { this.mgmt.destroy(); } catch (err) {}
    }
    this.mgmt = null;
    this._mgmtReady = false;
    this._mgmtPromise = null;
    this.connected = false;
    this.currentProfile = null;
    this.terminal = null;
    this.challenge = null;
    this.challengeResponse = null;
    this.challengeSent = false;
    this._authPromptPending = false;
    this._challengeNotified = false;
    if (hadProcess) this.emitState("disconnected", "已断开连接");
  }

  isRunning() {
    return !!(this.proc && !this.proc.killed);
  }
}

module.exports = { Engine, classifyText, readTail, parseCrv1 };
