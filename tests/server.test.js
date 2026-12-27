const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "momento-test-"));
const usersFile = path.join(dir, "users.json");
const port = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${port}`;
let server;

async function call(method, url, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    return { status: res.status, json, text };
}

before(async () => {
    server = spawn(process.execPath, ["server/server.js"], {
        cwd: root,
        env: { ...process.env, MOMENTO_USERS_FILE: usersFile, PORT: String(port), HOST: "127.0.0.1" },
        stdio: "ignore",
    });
    for (let i = 0; i < 50; i++) {
        try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch (e) {}
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("server did not start");
});

after(() => {
    if (server) server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
});

test("health check answers", async () => {
    const r = await call("GET", "/api/health");
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
});

test("sign up, save data, and load it back", async () => {
    const s = await call("POST", "/api/auth/signup", { username: "tester1", password: "pass1234" });
    assert.equal(s.status, 200);
    const saved = await call("PUT", "/api/auth/data", { data: { xp: 42, recurringRoutine: "Morning" } }, s.json.token);
    assert.equal(saved.status, 200);
    const loaded = await call("GET", "/api/auth/data", undefined, s.json.token);
    assert.equal(loaded.json.data.xp, 42);
    assert.equal(loaded.json.data.recurringRoutine, "Morning");
});

test("the token is stored hashed, not in plain text", async () => {
    const s = await call("POST", "/api/auth/signup", { username: "tester2", password: "pass1234" });
    assert.equal(fs.readFileSync(usersFile, "utf8").includes(s.json.token), false);
});

test("a bad session token is refused", async () => {
    const r = await call("GET", "/api/auth/data", undefined, "not-a-real-token");
    assert.equal(r.status, 401);
});

test("saves with the wrong shape are refused", async () => {
    const s = await call("POST", "/api/auth/signup", { username: "tester3", password: "pass1234" });
    const bad = await call("PUT", "/api/auth/data", { data: { xp: "lots" } }, s.json.token);
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /xp/);
});

test("repeated wrong passwords lock the account", async () => {
    await call("POST", "/api/auth/signup", { username: "lockme", password: "pass1234" });
    for (let i = 0; i < 5; i++) {
        const r = await call("POST", "/api/auth/login", { username: "lockme", password: "wrong" });
        assert.equal(r.status, 401);
    }
    const locked = await call("POST", "/api/auth/login", { username: "lockme", password: "pass1234" });
    assert.equal(locked.status, 429);
});

test("only the app's own files are served", async () => {
    assert.equal((await call("GET", "/index.html")).status, 200);
    assert.equal((await call("GET", "/src/script.js")).status, 200);
    assert.equal((await call("GET", "/.git/config")).status, 404);
    assert.equal((await call("GET", "/server/server.js")).status, 404);
});

test("the server listens on this computer only by default", () => {
    const src = fs.readFileSync(path.join(root, "server", "server.js"), "utf8");
    assert.doesNotMatch(src, /process\.env\.HOST \|\| "0\.0\.0\.0"/);
});
