"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");

const {
  Engine,
  parseCrv1,
  readTail,
  quoteManagementArg,
} = require("../engine");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-engine-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeEngine(rootDir, options) {
  return new Engine(Object.assign({
    rootDir,
    openvpnPath: path.join(rootDir, "openvpn.exe"),
  }, options));
}

function fakeSocket() {
  const socket = new EventEmitter();
  socket.writes = [];
  socket.destroyed = false;
  socket.setEncoding = () => {};
  socket.setNoDelay = () => {};
  socket.write = (value) => { socket.writes.push(value); return true; };
  socket.destroy = () => {
    if (socket.destroyed) return;
    socket.destroyed = true;
    socket.emit("close");
  };
  return socket;
}

function fakeProcess(pid) {
  const proc = new EventEmitter();
  proc.pid = pid;
  proc.killed = false;
  proc.exitCode = null;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdout.setEncoding = () => {};
  proc.stderr.setEncoding = () => {};
  proc.kill = () => {
    proc.killed = true;
    proc.exitCode = 1;
    process.nextTick(() => proc.emit("exit", 1));
  };
  return proc;
}

function recordWrites(engine, lines) {
  engine.mgmt = fakeSocket();
  for (const line of lines) engine.handleManagementLine(line);
  return engine.mgmt.writes;
}

test("quoteManagementArg escapes separators, quotes, and CRLF command injection", () => {
  assert.equal(
    quoteManagementArg('a\\b"c\r\nusername "Auth" "attacker"'),
    '"a\\\\b\\"c\\r\\nusername \\"Auth\\" \\"attacker\\""',
  );
  assert.equal(quoteManagementArg(null), '""');
  assert.equal(quoteManagementArg("plain"), '"plain"');
});

test("management password is random, sent once, not logged, and always cleaned", async (t) => {
  const rootDir = tempDir(t);
  const config = path.join(rootDir, "profile.ovpn");
  const executable = path.join(rootDir, "openvpn.exe");
  fs.writeFileSync(config, "client\n");
  fs.writeFileSync(executable, "not executed");

  const sessions = [];
  const engine = makeEngine(rootDir, {
    spawn: (exe, args) => {
      const proc = fakeProcess(4000 + sessions.length);
      const session = {
        proc, args,
        passwordFile: args[args.indexOf("--management") + 3],
        password: null,
      };
      sessions.push(session);
      assert.match(fs.readFileSync(session.passwordFile, "utf8").trim(), /^[A-Za-z0-9_-]{43}$/);
      assert.equal(fs.existsSync(session.passwordFile), true);
      return proc;
    },
    netConnect: () => {
      const socket = fakeSocket();
      setImmediate(() => {
        const session = sessions[socket.sessionIndex];
        socket.emit("connect");
        session.password = socket.writes[0].replace(/\r\n$/, "");
      });
      socket.sessionIndex = sessions.length - 1;
      return socket;
    },
  });
  const logs = [];
  engine.on("log", (entry) => logs.push(entry.message));

  await engine.connect({ id: "one", name: "one", configPath: config });
  const first = sessions[0];
  assert.match(first.password, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(first.args[first.args.indexOf("--management") + 3], first.passwordFile);
  assert.equal(fs.existsSync(first.passwordFile), false);
  assert.equal(fs.existsSync(path.dirname(first.passwordFile)), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(rootDir, "engine.pid"), "utf8")).pid, 4000);

  await engine.connect({ id: "two", name: "two", configPath: config });
  const second = sessions[1];
  assert.notEqual(first.password, second.password);
  assert.equal(fs.existsSync(first.passwordFile), false);
  assert.equal(fs.existsSync(second.passwordFile), false);
  assert.ok(!logs.some((line) => line.includes(first.password) || line.includes(second.password)));
  await engine.disconnect();
  assert.equal(fs.existsSync(path.join(rootDir, "engine.pid")), false);
});

test("disconnect cancels management retry immediately and cleans its timers/password", async (t) => {
  const engine = new Engine({ rootDir: tempDir(t), openvpnPath: "unused" });
  const session = makeSession(engine);
  engine._session = session;
  engine.sessionId = session.id;
  engine._createManagementPassword(session);
  const file = session.passwordFile;
  const socket = fakeSocket();
  let attempts = 0;
  engine._netConnect = () => {
    attempts += 1;
    process.nextTick(() => socket.emit("error", new Error("ECONNREFUSED")));
    return socket;
  };
  const waiting = engine.waitForManagement(10000, session);
  await new Promise((resolve) => setImmediate(resolve));
  await engine.disconnect();
  await assert.rejects(waiting, { code: "ERR_ENGINE_CANCELLED" });
  assert.equal(session.wait, null);
  assert.equal(session.mgmtPromise, null);
  assert.equal(session.timers.size, 0);
  assert.equal(fs.existsSync(file), false);
  const count = attempts;
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(attempts, count);
});

function makeSession(engine, id = 1) {
  return {
    id,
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
    profileId: "profile",
    exe: engine.openvpnPath,
    pidRecord: null,
  };
}

test("spawn failure removes the temporary password without logging its value", async (t) => {
  const root = tempDir(t);
  fs.writeFileSync(path.join(root, "openvpn.exe"), "not executed");
  fs.writeFileSync(path.join(root, "profile.ovpn"), "client\n");
  let password;
  let passwordFile;
  const logs = [];
  const engine = new Engine({
    rootDir: root,
    openvpnPath: path.join(root, "openvpn.exe"),
    spawn: (exe, args) => {
      passwordFile = args[args.indexOf("--management") + 3];
      password = fs.readFileSync(passwordFile, "utf8");
      throw new Error("simulated spawn failure");
    },
  });
  engine.on("log", (entry) => logs.push(entry.message));
  await assert.rejects(
    engine.connect({ id: "failure", configPath: path.join(root, "profile.ovpn") }),
    /simulated spawn failure/,
  );
  assert.equal(fs.existsSync(passwordFile), false);
  assert.equal(fs.existsSync(path.dirname(passwordFile)), false);
  assert.equal(fs.existsSync(path.join(root, "engine.pid")), false);
  assert.equal(engine.credentials, null);
  assert.ok(!logs.some((line) => line.includes(password)));
});

test("old process exit cannot clear new management socket/profile or secrets", () => {
  const engine = new Engine({ rootDir: "unused" });
  const old = makeSession(engine, 1);
  const current = makeSession(engine, 2);
  const socket = fakeSocket();
  engine._session = current;
  engine.sessionId = 2;
  engine.currentProfile = { id: "new" };
  engine.mgmt = socket;
  engine._mgmtReady = true;
  current.socket = socket;
  engine.credentials = { username: "new-user", password: "new-password" };
  engine.challengeResponse = "new-otp";
  old.timers.add(setTimeout(() => assert.fail("stale timer must not run"), 5));

  engine.onProcessExit(1, old);
  assert.equal(engine._session, current);
  assert.equal(engine.currentProfile.id, "new");
  assert.equal(engine.mgmt, socket);
  assert.equal(engine._mgmtReady, true);
  assert.equal(engine.credentials.username, "new-user");
  assert.equal(engine.challengeResponse, "new-otp");
  assert.equal(socket.destroyed, false);
  clearTimeout([...old.timers][0]);

  engine.onProcessExit(0, 1);
  assert.equal(engine.currentProfile.id, "new");
  engine.onProcessExit(0, current);
  assert.equal(engine._session, null);
  assert.equal(engine.mgmt, null);
  assert.equal(engine.currentProfile, null);
  assert.equal(engine.credentials, null);
  assert.equal(engine.challengeResponse, null);
});

test("stored credentials auto-submit once; auth failure requests fresh input without replay", () => {
  const engine = new Engine({ rootDir: "unused" });
  const prompts = [];
  engine.on("auth-required", (event) => prompts.push(event));
  engine.credentials = { username: "alice", password: "wrong" };

  let writes = recordWrites(engine, [
    ">PASSWORD:Need 'Auth' username/password",
    ">PASSWORD:Verification Failed: 'Auth'",
    ">PASSWORD:Need 'Auth' username/password",
  ]);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes, [
    'username "Auth" "alice"\r\n',
    'password "Auth" "wrong"\r\n',
  ]);
  assert.deepEqual(prompts.map((event) => event.kind), ["Auth", "Auth"]);

  engine.provideCredentials({ username: "alice", password: "correct" });
  writes = engine.mgmt.writes;
  assert.equal(writes.length, 4);
  assert.equal(writes[3], 'password "Auth" "correct"\r\n');
});

test("Auth and Private Key prompts are fulfilled independently and all secrets are escaped", () => {
  const engine = new Engine({ rootDir: "unused" });
  engine.credentials = { username: "alice" };
  recordWrites(engine, [
    ">PASSWORD:Need 'Private Key' password",
    ">PASSWORD:Need 'Auth' username/password",
    ">PASSWORD:Need 'Private Key' password",
  ]);
  assert.equal(engine._keyRequested, true);
  assert.equal(engine.usedAuth, true);
  assert.equal(engine.mgmt.writes.length, 2);

  // Supplying the private-key password must not replay or submit Auth again.
  engine.provideCredentials({ username: "alice", password: 'p\\"\n bad' });
  assert.deepEqual(engine.mgmt.writes.slice(2), [
    `password "Private Key" ${quoteManagementArg('p\\"\n bad')}\r\n`,
  ]);

  engine.handleManagementLine(">PASSWORD:Verification Failed: 'Auth'");
  engine.provideCredentials({ username: 'a\\"\r\nbad', password: "correct" });
  const writes = engine.mgmt.writes;
  assert.equal(writes[writes.length - 2], `username "Auth" ${quoteManagementArg('a\\"\r\nbad')}\r\n`);
  assert.equal(writes[writes.length - 1], `password "Auth" ${quoteManagementArg("correct")}\r\n`);
  assert.equal(engine._keyRequested, false);

  engine.handleManagementLine(">PASSWORD:Verification Failed: 'Private Key'");
  engine.provideCredentials({ username: "ignored", password: "new-key" });
  assert.equal(writes[writes.length - 1], 'password "Private Key" "new-key"\r\n');
  assert.ok(!writes.some((write) => write.includes('username "Auth" "ignored"')));
});

test("CRV1 challenge waits for user response, then sends escaped CRV1 credentials", () => {
  const engine = new Engine({ rootDir: "unused" });
  const username = Buffer.from("alice", "utf8").toString("base64");
  const challenges = [];
  engine.on("challenge-required", (event) => challenges.push(event));
  engine.handleManagementLine(`>LOG:0,I,CRV1:R:abc:${username}:OTP required`);
  assert.equal(parseCrv1(`CRV1:R:abc:${username}:OTP required`).stateId, "abc");
  assert.deepEqual(challenges.map((event) => event.stateId), ["abc"]);
  assert.equal(engine.provideChallenge("123456"), true);
  assert.equal(engine.challengeResponse, "123456");

  engine.mgmt = fakeSocket();
  engine.challengeResponse = null;
  engine.handleManagementLine(">PASSWORD:Need 'Auth' username/password");
  assert.equal(engine.mgmt.writes.length, 0);
  engine.provideChallenge('1"\r\nhold release\\x');
  assert.deepEqual(engine.mgmt.writes, [
    'username "Auth" "alice"\r\n',
    'password "Auth" "CRV1::abc::1\\"\\r\\nhold release\\\\x"\r\n',
  ]);
});

test("process output joins fragmented stdout/stderr lines independently and flushes on exit", () => {
  const engine = new Engine({ rootDir: "unused" });
  const session = makeSession(engine);
  engine._session = session;
  engine.sessionId = session.id;
  engine.ingestProcessOutput("first ", "OUT", session);
  engine.ingestProcessOutput("half\r", "OUT", session);
  engine.ingestProcessOutput("error ", "ERR", session);
  engine.ingestProcessOutput("\nsecond", "OUT", session);
  engine.ingestProcessOutput("line\n", "ERR", session);
  engine.ingestProcessOutput(" tail", "OUT", session);
  assert.deepEqual(engine.lastLines, ["first half", "error line"]);
  engine.onProcessExit(0, session);
  assert.equal(engine.lastLines[2], "second tail");
});

test("readTail returns only requested lines and does not read a large prefix", (t) => {
  const root = tempDir(t);
  const file = path.join(root, "large.log");
  fs.writeFileSync(file, "prefix\n".repeat(20000) + "last-one\nlast-two\n");
  assert.equal(readTail(file, 2), "last-one\nlast-two");
});

test("PID file belongs to session and stale recovery never kills live/ambiguous processes", async (t) => {
  const root = tempDir(t);
  const engine = makeEngine(root);
  const file = path.join(root, "engine.pid");
  const record = { pid: 424242, startedAt: 1234, profileId: "p", exe: "openvpn.exe" };
  fs.writeFileSync(file, JSON.stringify(record));
  const calls = [];
  const originalKill = process.kill;
  process.kill = (pid, signal) => {
    calls.push({ pid, signal });
    throw Object.assign(new Error("no such process"), { code: "ESRCH" });
  };
  t.after(() => { process.kill = originalKill; });
  assert.equal(engine.recoverStaleEngine(), true);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(calls, [{ pid: 424242, signal: 0 }]);

  fs.writeFileSync(file, JSON.stringify(record));
  process.kill = () => true;
  assert.equal(Engine.recoverStaleEngine(root), false);
  assert.equal(fs.existsSync(file), true);

  const own = makeSession(engine, 7);
  own.pidRecord = record;
  engine._removePidFile(own);
  assert.equal(fs.existsSync(file), false);
  const other = makeSession(engine, 8);
  other.pidRecord = Object.assign({}, record, { pid: 98765 });
  fs.writeFileSync(file, JSON.stringify(record));
  engine._removePidFile(other);
  assert.equal(fs.existsSync(file), true);
});
