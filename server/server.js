const http = require("http");
const https = require("https");
const { URL } = require("url");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const os = require("os");

function loadMomentoEnv() {
  const candidates = [
    path.join(__dirname, ".env"),
    path.join(__dirname, "..", ".env"),
    path.join(process.cwd(), ".env"),
    path.join(process.cwd(), "server", ".env"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        let key = trimmed.slice(0, eq).trim();
        let val = trimmed.slice(eq + 1).trim();
        
        key = key.replace(/\s+/g, "_");
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (process.env[key] === undefined || process.env[key] === "") {
          process.env[key] = val;
        }
      }
    } catch (e) {}
  }
}
loadMomentoEnv();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "YOUR_GOOGLE_CLIENT_ID";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "YOUR_GOOGLE_CLIENT_SECRET";
const REDIRECT_URI = "http://127.0.0.1:8787/auth/google/callback";

const DEFAULT_PORT = process.env.PORT || 8787;

function resolveMomentoUserFile() {
  if (process.env.MOMENTO_USERS_FILE) return process.env.MOMENTO_USERS_FILE;
  if (process.env.MOMENTO_DATA_DIR) return path.join(process.env.MOMENTO_DATA_DIR, "users.json");
  if (process.env.RAILWAY_VOLUME_MOUNT_PATH) {
    return path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, "users.json");
  }
  if (process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID) {
    return path.join("/data", "users.json");
  }
  if (process.platform === "win32") {
    return path.join("C:\\", "Momento", "users.json");
  }
  return path.join(os.homedir(), "Momento", "users.json");
}

function resolveOfflineSyncFile() {
  if (process.env.MOMENTO_OFFLINE_SYNC) return process.env.MOMENTO_OFFLINE_SYNC;
  if (process.platform === "win32") {
    return path.join("C:\\", "Momento", "Offline-Sync.json");
  }
  return path.join(os.homedir(), "Momento", "Offline-Sync.json");
}
const OFFLINE_SYNC_FILE = resolveOfflineSyncFile();

function resolveDeviceConfigFile() {
  if (process.env.MOMENTO_DEVICE_CONFIG) return process.env.MOMENTO_DEVICE_CONFIG;
  if (process.env.MOMENTO_DATA_DIR) return path.join(process.env.MOMENTO_DATA_DIR, "deviceConfig.json");
  if (process.platform === "win32") {
    return path.join("C:\\", "Momento", "deviceConfig.json");
  }
  return path.join(os.homedir(), "Momento", "deviceConfig.json");
}
const DEVICE_CONFIG_FILE = resolveDeviceConfigFile();
const DEFAULT_DEVICE_CONFIG = {
  openedFirstTime: true,
  tutorialCompleted: false,
  tutorialStep: 0,
  showedCL6_2: false,
  showedCL10_0: false,
  showedCL10_1: false,
  showedCL10_1_1: false,
  showedCL10_2_0: false,
  changelogVersionShown: null
};

function readDeviceConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(DEVICE_CONFIG_FILE, "utf8"));
    return Object.assign({}, DEFAULT_DEVICE_CONFIG, raw && typeof raw === "object" ? raw : {});
  } catch {
    return Object.assign({}, DEFAULT_DEVICE_CONFIG);
  }
}
function writeDeviceConfig(cfg) {
  const merged = Object.assign({}, DEFAULT_DEVICE_CONFIG, cfg && typeof cfg === "object" ? cfg : {});
  fs.mkdirSync(path.dirname(DEVICE_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(DEVICE_CONFIG_FILE, JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

function readOfflineSync() {
  try {
    return JSON.parse(fs.readFileSync(OFFLINE_SYNC_FILE, "utf8"));
  } catch {
    return null;
  }
}
function writeOfflineSync(payload) {
  fs.mkdirSync(path.dirname(OFFLINE_SYNC_FILE), { recursive: true });
  fs.writeFileSync(OFFLINE_SYNC_FILE, JSON.stringify(payload, null, 2), "utf8");
  return OFFLINE_SYNC_FILE;
}

const PROFILE_FILE = resolveMomentoUserFile();
const PROFILE_DIR = path.dirname(PROFILE_FILE);

const tokensMemory = new Map();
const tokenExpiry = new Map();

console.log("[Momento] Profile file:", PROFILE_FILE);

let profilesLoadFailed = false;

function tkey(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function loadTokensFrom(data) {
  if (!data || !data.sessionTokens) return;
  Object.entries(data.sessionTokens).forEach(([stored, username]) => {
    /* Older files kept raw tokens; hash them so no plain token is kept in memory or on disk. */
    const key = /^[0-9a-f]{64}$/.test(stored) ? stored : tkey(stored);
    const saved = Number((data.sessionExpiry && (data.sessionExpiry[key] || data.sessionExpiry[stored])) || 0);
    const exp = saved || Date.now() + 30 * 24 * 60 * 60 * 1000;
    if (exp <= Date.now()) return;
    tokensMemory.set(key, username);
    tokenExpiry.set(key, exp);
  });
}

function loadProfiles() {
  if (fs.existsSync(PROFILE_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(PROFILE_FILE, "utf8"));
      if (!data || typeof data !== "object") throw new Error("users.json is not an object");
      if (!data.users || typeof data.users !== "object") data.users = {};
      loadTokensFrom(data);
      return data;
    } catch (e) {
      /* Never treat an unreadable file as empty: a save would overwrite every account. */
      profilesLoadFailed = true;
      const copy = PROFILE_FILE + ".unreadable-" + Date.now() + ".bak";
      try { fs.copyFileSync(PROFILE_FILE, copy); } catch (e2) {}
      console.error("[Momento] users.json could not be read. Account saves are paused until it is fixed. A copy was kept at " + copy);
      return { users: {}, sessionTokens: {} };
    }
  }

  const legacyCandidates = [
    path.join(__dirname, "momento-profiles.json"),
    path.join(PROFILE_DIR, "momento-profiles.json"),
  ];
  for (const leg of legacyCandidates) {
    try {
      if (fs.existsSync(leg)) {
        const data = JSON.parse(fs.readFileSync(leg, "utf8"));
        if (data && data.users) {
          saveProfiles(data);
          loadTokensFrom(data);
          try {
            const archived = leg + ".migrated.bak";
            if (fs.existsSync(archived)) fs.unlinkSync(archived);
            fs.renameSync(leg, archived);
            console.log("[Momento] Migrated accounts from", leg, "to", PROFILE_FILE, "(legacy renamed to .migrated.bak)");
          } catch (renErr) {
            try { fs.unlinkSync(leg); } catch (e2) {}
            console.log("[Momento] Migrated accounts from", leg, "to", PROFILE_FILE, "(legacy removed)");
          }
          return data;
        }
      }
    } catch (e) {}
  }
  return { users: {}, sessionTokens: {} };
}

/* Writes to a temp file and renames it, so a crash mid-write can't leave a broken file.
   Returns false instead of throwing, so request handlers can answer with an error. */
function saveProfiles(db) {
  if (profilesLoadFailed) {
    console.error("[Momento] refused to save accounts: users.json could not be read at startup");
    return false;
  }
  try {
    fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
  } catch (e) {}
  db.sessionTokens = Object.fromEntries(tokensMemory);
  db.sessionExpiry = Object.fromEntries(tokenExpiry);
  const tmp = PROFILE_FILE + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(tmp, PROFILE_FILE);
    return true;
  } catch (e) {
    console.error("[Momento] could not save accounts:", e.message);
    try { fs.unlinkSync(tmp); } catch (e2) {}
    return false;
  }
}

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const attemptLog = new Map();

function attemptLocked(key) {
  const r = attemptLog.get(key);
  return !!(r && r.until && r.until > Date.now());
}

function attemptFailed(key, max) {
  const now = Date.now();
  let r = attemptLog.get(key);
  if (!r || now - r.first > ATTEMPT_WINDOW_MS) r = { count: 0, first: now, until: 0 };
  r.count += 1;
  if (r.count >= max) r.until = now + LOCK_MS;
  attemptLog.set(key, r);
}

function attemptCleared(key) {
  attemptLog.delete(key);
}

function ipOf(req) {
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

/* Checks a save payload has the shape the app writes. Returns an error message or null. */
const NUMBER_FIELDS = ["xp", "streak", "totalTasksCompleted", "crateKeys", "savedAt", "todoSlotBonus"];
const ARRAY_FIELDS = ["todos", "calendarEvents", "rewardsUnlocked", "crateHistory", "boosterInventory", "crateUnlocks", "dismissedMissedEvents", "activeCosmetics"];
const OBJECT_FIELDS = ["schedules", "presets", "notes", "focusLog", "questStats", "widgetLayout", "themeAliases", "dayClaims", "completionLog", "quests", "personalization"];
const STRING_FIELDS = ["recurringRoutine", "lastCompletedDate", "customRankTitle", "profileFlair"];
function validateSavePayload(d) {
  if (d === null) return null;
  if (typeof d !== "object" || Array.isArray(d)) return "data must be an object";
  for (const k of NUMBER_FIELDS) if (d[k] != null && !(typeof d[k] === "number" && Number.isFinite(d[k]))) return "field " + k + " must be a number";
  for (const k of ARRAY_FIELDS) if (d[k] != null && !Array.isArray(d[k])) return "field " + k + " must be a list";
  for (const k of OBJECT_FIELDS) if (d[k] != null && (typeof d[k] !== "object" || Array.isArray(d[k]))) return "field " + k + " must be an object";
  for (const k of STRING_FIELDS) if (d[k] != null && typeof d[k] !== "string") return "field " + k + " must be text";
  if (d.schedules) {
    for (const day of Object.keys(d.schedules)) {
      const blocks = d.schedules[day];
      if (blocks != null && !Array.isArray(blocks)) return "schedule for " + day + " must be a list";
    }
  }
  return null;
}

function hasUserData(d) {
  if (!d || typeof d !== "object") return false;
  const countBlocks = (schedules) => {
    if (!schedules || typeof schedules !== "object") return 0;
    return Object.keys(schedules).reduce((n, day) => {
      const arr = schedules[day];
      if (!Array.isArray(arr)) return n;
      return n + arr.filter((b) => b && !b.isSleep).length;
    }, 0);
  };
  if (Number(d.xp) > 0) return true;
  if (Number(d.streak) > 0) return true;
  if (Number(d.totalTasksCompleted) > 0) return true;
  if (Number(d.crateKeys) > 0) return true;
  if (typeof d.recurringRoutine === "string" && d.recurringRoutine) return true;
  if (Array.isArray(d.todos) && d.todos.length > 0) return true;
  if (countBlocks(d.schedules) > 0) return true;
  if (Array.isArray(d.rewardsUnlocked) && d.rewardsUnlocked.length > 0) return true;
  if (Array.isArray(d.calendarEvents) && d.calendarEvents.length > 0) return true;
  if (Array.isArray(d.crateHistory) && d.crateHistory.length > 0) return true;
  if (Array.isArray(d.boosterInventory) && d.boosterInventory.length > 0) return true;
  if (Array.isArray(d.crateUnlocks) && d.crateUnlocks.length > 0) return true;
  if (Array.isArray(d.dismissedMissedEvents) && d.dismissedMissedEvents.length > 0) return true;
  if (d.notes && typeof d.notes === "object" && Object.values(d.notes).some((v) => String(v || "").trim())) return true;
  if (d.presets && typeof d.presets === "object" && Object.keys(d.presets).length > 0) return true;
  if (d.focusLog && typeof d.focusLog === "object" && Object.values(d.focusLog).some((v) => Number(v) > 0)) return true;
  if (d.quests && typeof d.quests === "object" &&
      ((Array.isArray(d.quests.daily) && d.quests.daily.length > 0) ||
       (Array.isArray(d.quests.weekly) && d.quests.weekly.length > 0))) return true;
  if (d.questStats && typeof d.questStats === "object" && Object.keys(d.questStats).length > 0) return true;
  if (d.widgetLayout && typeof d.widgetLayout === "object" && Object.keys(d.widgetLayout).length > 0) return true;
  if (d.dayClaims && typeof d.dayClaims === "object" && Object.keys(d.dayClaims).length > 0) return true;
  if (d.activeBooster) return true;
  if (String(d.customRankTitle || "").trim()) return true;
  if (String(d.profileFlair || "").trim()) return true;
  if (d.themeAliases && typeof d.themeAliases === "object" && Object.keys(d.themeAliases).length > 0) return true;
  if (d.lastCompletedDate) return true;
  return false;
}

function hashPass(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
}

function makeToken() {
  return crypto.randomBytes(24).toString("hex");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 20e6) {
        reject(new Error("body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error("invalid json"));
      }
    });
    req.on("error", reject);
  });
}

const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.private.coffee",
  "https://pipedapi.projekt.net.in",
  "https://pipedapi.syncpundit.io",
];

function fetchJson(url, timeoutMs = 12000, depth = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(
      url,
      {
        headers: { "User-Agent": "MomentoMusic/1.0", Accept: "application/json" },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (depth >= 5) { reject(new Error("too many redirects")); return; }
          let next;
          try { next = new URL(res.headers.location, url); } catch (e) { reject(new Error("bad redirect")); return; }
          if (next.protocol !== "https:") { reject(new Error("redirect to a non-HTTPS address refused")); return; }
          fetchJson(next.href, timeoutMs, depth + 1).then(resolve).catch(reject);
          return;
        }
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error("HTTP " + res.statusCode));
            return;
          }
          try { resolve(JSON.parse(data)); }
          catch (e) { reject(new Error("Invalid JSON")); }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
  });
}

async function withInstances(pathAndQuery) {
  let lastErr;
  for (const base of PIPED_INSTANCES) {
    try {
      const json = await fetchJson(base + pathAndQuery);
      return { json, base };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Search services temporarily unavailable");
}

function pickBestAudio(audioStreams) {
  if (!Array.isArray(audioStreams) || !audioStreams.length) return null;
  const scored = audioStreams
    .filter((s) => s.url)
    .map((s) => {
      const mime = (s.mimeType || s.format || "").toLowerCase();
      let score = s.bitrate || s.quality || 0;
      if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) score += 50000;
      if (mime.includes("opus")) score += 20000;
      return { s, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].s : null;
}

const CORS_ORIGINS = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost", "http://127.0.0.1:8787", "http://localhost:8787"];

function allowOrigin(res) {
  const origin = (res.req && res.req.headers && res.req.headers.origin) || "";
  return CORS_ORIGINS.includes(origin) ? origin : CORS_ORIGINS[0];
}

function isLoopback(req) {
  const addr = (req.socket && req.socket.remoteAddress) || "";
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": allowOrigin(res),
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

const AI_API_KEY = process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY || process.env.GROQ_KEY || "";
const AI_API_BASE = (process.env.AI_API_BASE || process.env.OPENAI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");

const DEAD_AI_MODELS = new Set([
  "google/gemini-2.0-flash-001",
  "google/gemini-2.0-flash",
  "openai/gpt-4o",
  "openai/gpt-4o-2024-05-13",
  "openai/gpt-4o-2024-08-06",
  "openai/gpt-4o-2024-11-20",
  "openai/gpt-4o-mini",
  "openai/gpt-4o-mini-2024-07-18",
  "openai/gpt-4.1",
  "openai/gpt-4.1-mini"
]);
function resolveAiModel(raw) {
  const id = String(raw || "").trim();
  if (!id || DEAD_AI_MODELS.has(id)) return "google/gemini-2.5-flash";
  return id;
}
const AI_MODEL = resolveAiModel(process.env.AI_MODEL || process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash");
const AI_RPM_LIMIT = Math.max(5, parseInt(process.env.AI_RPM_LIMIT || "30", 10) || 30);
if (AI_API_KEY) {
  console.log("[Momento AI] configured, model=" + AI_MODEL + " base=" + AI_API_BASE);
  if (process.env.AI_MODEL || process.env.OPENROUTER_MODEL) {
    const envModel = process.env.AI_MODEL || process.env.OPENROUTER_MODEL;
    if (DEAD_AI_MODELS.has(String(envModel).trim())) {
      console.warn("[Momento AI] env model " + envModel + " is retired, using " + AI_MODEL + " instead");
    }
  }
} else {
  console.log("[Momento AI] not configured, set AI_API_KEY or OPENROUTER_API_KEY");
}
const _aiHits = new Map(); 

function aiClientIp(req) {
  return (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local").toString().split(",")[0].trim();
}

function aiRateOk(ip) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  let arr = _aiHits.get(ip) || [];
  arr = arr.filter((t) => now - t < windowMs);
  if (arr.length >= AI_RPM_LIMIT) {
    _aiHits.set(ip, arr);
    return false;
  }
  arr.push(now);
  _aiHits.set(ip, arr);
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 1e6) reject(new Error("body too large")); });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

function openaiChat(messages, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    if (!AI_API_KEY) {
      reject(new Error("AI_API_KEY not configured on server"));
      return;
    }
    const url = new URL(AI_API_BASE + "/chat/completions");
    const body = {
      model: opts.modelOverride || AI_MODEL,
      temperature: opts.temperature != null ? opts.temperature : 0.3,
      messages
    };
    
    const mt = opts.max_tokens || 2500;
    body.max_completion_tokens = mt;
    body.max_tokens = mt;
    const payload = JSON.stringify(body);
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: url.pathname + url.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + AI_API_KEY,
        "Content-Length": Buffer.byteLength(payload),
        "HTTP-Referer": process.env.AI_HTTP_REFERER || "https://momento-silk.vercel.app",
        "X-Title": process.env.AI_X_TITLE || "Momento"
      }
    }, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => {
        try {
          const j = JSON.parse(data);
          if (j.error) {
            
            const err = j.error;
            const failed =
              err.failed_generation ||
              (err.error && err.error.failed_generation) ||
              err.failedGeneration ||
              (typeof err === "object" && err.details && err.details.failed_generation) ||
              null;
            const msg = err.message || err.code || JSON.stringify(err);
            console.error("[Momento AI] provider error full payload:", data.slice(0, 4000));
            if (failed) console.error("[Momento AI] failed_generation:", String(failed).slice(0, 4000));
            const errObj = new Error(msg);
            errObj.failed_generation = failed ? String(failed) : null;
            errObj.raw = data.slice(0, 4000);
            errObj.status = res.statusCode;
            return reject(errObj);
          }
          const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (!text) return reject(new Error("Empty model response: " + data.slice(0, 300)));
          resolve(text);
        } catch (e) {
          console.error("[Momento AI] non-JSON response:", data.slice(0, 2000));
          reject(new Error("Bad AI response: " + data.slice(0, 500)));
        }
      });
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function extractJsonObject(text) {
  if (!text || typeof text !== "string") return null;
  const cleaned = text.replace(/```json\s*/gi, "```").replace(/```/g, "").trim();
  try { return JSON.parse(cleaned); } catch (e) {}
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (e) {}
  }
  return null;
}

const AI_PLAN_SYSTEM = `You maintain schedules for Momento.

COLLECTING fixed commitments:
- Only lock what the user stated (school, classes, sports, work).
- week arrays = fixed blocks only. Empty [] for days with none.
- Never invent Study/Homework/Leisure filler while collecting.

When user says no / nothing else / done:
- JSON only: {"reply":"...","done":true,"week":{...}} with fixed blocks only for Mon-Sun.

EDIT MODE (user is fixing a full week):
- You receive the current FULL week JSON and a change request.
- Apply their changes precisely (times, remove, add, rename, which days).
- Return the FULL updated week for all 7 days (not fixed-only).
- Do NOT spam duplicate Study or Homework blocks. Keep schedules clean.
- If a time is missing, ask for it in reply and set done:false.
- After changes, still done:false until they say nothing else.

Always prefer correct days: "mon-sat" / "every day except Sunday" = Monday through Saturday.`;

function createHandler() {
  return async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": allowOrigin(res),
        "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      });
      res.end();
      return;
    }
    const u = new URL(req.url, "http://127.0.0.1");

    if ((u.pathname.startsWith("/api/offline-sync") || u.pathname.startsWith("/api/device-config")) && !isLoopback(req)) {
      return sendJson(res, 403, { error: "Only available on this computer" });
    }
    if (u.pathname === "/api/device-config" && req.method === "GET") {
      const cfg = readDeviceConfig();
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": allowOrigin(res) });
      res.end(JSON.stringify(cfg));
      return;
    }
    if (u.pathname === "/api/device-config" && req.method === "POST") {
      readBody(req).then((body) => {
        const current = readDeviceConfig();
        const next = Object.assign({}, current, body && typeof body === "object" ? body : {});
        const saved = writeDeviceConfig(next);
        res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": allowOrigin(res) });
        res.end(JSON.stringify(saved));
      }).catch((e) => {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e.message || e) }));
      });
      return;
    }
    if (u.pathname === "/api/device-config" && req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": allowOrigin(res),
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      res.end();
      return;
    }

    try {
      
      if (u.pathname === "/api/offline-sync" && req.method === "PUT") {
        const body = await readBody(req);
        const file = writeOfflineSync({
          updatedAt: Date.now(),
          userId: body.userId || null,
          email: body.email || null,
          data: body.data || body,
        });
        return sendJson(res, 200, { ok: true, file });
      }
      if (u.pathname === "/api/offline-sync" && req.method === "GET") {
        const stored = readOfflineSync();
        if (!stored) return sendJson(res, 404, { error: "No offline sync file" });
        return sendJson(res, 200, stored);
      }
      if (u.pathname === "/api/offline-sync" && req.method === "DELETE") {
        try { fs.unlinkSync(OFFLINE_SYNC_FILE); } catch (e) {}
        return sendJson(res, 200, { ok: true });
      }

      if (u.pathname === "/api/ai/status" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          configured: !!AI_API_KEY,
          model: AI_MODEL,
          base: AI_API_BASE,
          rpmLimit: AI_RPM_LIMIT
        });
      }

      if (u.pathname === "/api/ai/plan" && req.method === "POST") {
        try {
          const ip = aiClientIp(req);
          if (!aiRateOk(ip)) {
            return sendJson(res, 429, { error: "Rate limit, try again in a minute." });
          }
          if (!AI_API_KEY) {
            return sendJson(res, 503, { error: "AI not configured. Set AI_API_KEY on the server." });
          }
          const body = await readJsonBody(req);
          const history = Array.isArray(body.history) ? body.history.slice(-16) : [];
          const userMessage = String(body.message || "").slice(0, 4000);
          const context = body.context && typeof body.context === "object" ? body.context : {};
          const messages = [
            { role: "system", content: AI_PLAN_SYSTEM + "\nApp context: " + JSON.stringify(context).slice(0, 1500) },
            ...history.map((h) => ({
              role: h.role === "assistant" ? "assistant" : "user",
              content: String(h.content || "").slice(0, 2000)
            })),
            { role: "user", content: userMessage || "Help me plan my week." }
          ];
          let raw = null;
          let lastErr = null;
          
          const modelsTry = [AI_MODEL, "google/gemini-2.5-flash", "google/gemini-flash-latest", "openrouter/free"]
            .map(resolveAiModel)
            .filter((v, i, a) => v && a.indexOf(v) === i && !DEAD_AI_MODELS.has(v));
          console.log("[Momento AI] trying models:", modelsTry.join(" → "));
          for (const model of modelsTry) {
            try {
              console.log("[Momento AI] requesting", model);
              raw = await openaiChat(messages, { temperature: 0.2, max_tokens: 2500, modelOverride: model });
              lastErr = null;
              console.log("[Momento AI] success with", model);
              break;
            } catch (e1) {
              lastErr = e1;
              console.warn("[Momento AI] model failed", model, e1.message || e1);
            }
          }
          if (raw == null) {
            const fg = lastErr && lastErr.failed_generation ? String(lastErr.failed_generation) : null;
            console.error("[Momento AI] all models failed:", lastErr && lastErr.message, fg ? ("\nfailed_generation:\n" + fg) : "");
            return sendJson(res, 200, {
              reply: "I had trouble reaching the model (" + String(lastErr && lastErr.message || lastErr) + ")." +
                (fg ? ("\n\n**failed_generation:**\n```\n" + fg.slice(0, 1500) + "\n```") : "") +
                "\n\nSay your fixed times again, or say **no** to use a local build.",
              done: false,
              askAnythingElse: true,
              week: null,
              error: String(lastErr && lastErr.message || lastErr || "unknown"),
              failed_generation: fg
            });
          }
          let parsed = extractJsonObject(raw);
          if (!parsed) {
            
            parsed = { reply: String(raw).trim().slice(0, 1000), done: false, askAnythingElse: true, week: null };
          }
          if (parsed.week && typeof parsed.week === "object") {
            const map = {
              mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday",
              fri: "Friday", sat: "Saturday", sun: "Sunday",
              monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday",
              thursday: "Thursday", friday: "Friday", saturday: "Saturday", sunday: "Sunday"
            };
            const norm = {};
            for (const [k, v] of Object.entries(parsed.week)) {
              const key = map[String(k).toLowerCase()] || k;
              norm[key] = v;
            }
            parsed.week = norm;
          }
          return sendJson(res, 200, {
            reply: parsed.reply || String(raw).trim().slice(0, 500) || "Got it.",
            done: !!parsed.done,
            askAnythingElse: parsed.askAnythingElse !== false,
            week: parsed.week || null
          });
        } catch (e) {
          const fg = e && e.failed_generation ? String(e.failed_generation) : null;
          console.error("[Momento AI] plan error:", e && e.message, fg || "", e && e.raw || "");
          return sendJson(res, 200, {
            reply: "Planning hiccup: " + String(e.message || e) +
              (fg ? ("\n\n**failed_generation:**\n```\n" + fg.slice(0, 1500) + "\n```") : "") +
              ". Tell me your fixed times again, or say **no**.",
            done: false,
            askAnythingElse: true,
            week: null,
            error: String(e.message || e),
            failed_generation: fg
          });
        }
      }

      if (u.pathname === "/api/health") {
        sendJson(res, 200, { ok: true, service: "Momento Music", auth: true });
        return;
      }

      
      
      
      if (u.pathname === "/auth/google") {
        const supabaseUrl = "https://zfvaylgvhgmwmlpiwjzw.supabase.co";
        const redirectUrl = `${supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent("http://127.0.0.1:8787/")}`;
        res.writeHead(302, { Location: redirectUrl });
        res.end();
        return;
      }

      if (u.pathname === "/auth/google/callback") {
        res.writeHead(302, { Location: "/" });
        res.end();
        return;
      }

      
      
      
      if (u.pathname === "/api/auth/signup" && req.method === "POST") {
        if (attemptLocked("signup:" + ipOf(req))) {
          return sendJson(res, 429, { error: "Too many new accounts from this address. Try again later." });
        }
        attemptFailed("signup:" + ipOf(req), 20);
        const body = await readBody(req);
        const username = String(body.username || "").trim().toLowerCase();
        const password = String(body.password || "");
        if (!/^[a-z0-9_]{3,24}$/.test(username)) {
          return sendJson(res, 400, { error: "Invalid username" });
        }
        if (password.length < 4) return sendJson(res, 400, { error: "Password too short" });
        const db = loadProfiles();
        if (db.users[username]) return sendJson(res, 409, { error: "Username already taken" });
        const salt = crypto.randomBytes(16).toString("hex");
        db.users[username] = {
          salt,
          passHash: hashPass(password, salt),
          data: null,
          created: Date.now()
        };
        if (!saveProfiles(db)) return sendJson(res, 503, { error: "Accounts are paused. users.json could not be read on the server." });
        const token = makeToken();
        tokensMemory.set(tkey(token), username);
        tokenExpiry.set(tkey(token), Date.now() + 30 * 24 * 60 * 60 * 1000);
        if (!saveProfiles(db)) return sendJson(res, 503, { error: "Accounts are paused. users.json could not be read on the server." });
        return sendJson(res, 200, { token, username, data: null });
      }

      if (u.pathname === "/api/auth/login" && req.method === "POST") {
        const body = await readBody(req);
        const username = String(body.username || "").trim().toLowerCase();
        const password = String(body.password || "");
        const db = loadProfiles();
        const user = db.users[username];
        const ip = ipOf(req);
        if (attemptLocked("user:" + username) || attemptLocked("ip:" + ip)) {
          return sendJson(res, 429, { error: "Too many attempts. Try again in a few minutes." });
        }
        if (!user) {
          attemptFailed("ip:" + ip, 30);
          return sendJson(res, 401, { error: "No account found" });
        }
        if (hashPass(password, user.salt) !== user.passHash) {
          attemptFailed("user:" + username, 5);
          attemptFailed("ip:" + ip, 30);
          return sendJson(res, 401, { error: "Wrong password" });
        }
        attemptCleared("user:" + username);
        const token = makeToken();
        tokensMemory.set(tkey(token), username);
        tokenExpiry.set(tkey(token), Date.now() + 30 * 24 * 60 * 60 * 1000);
        const db2 = loadProfiles();
        db2.sessionTokens = Object.fromEntries(tokensMemory);
        if (!saveProfiles(db2)) return sendJson(res, 503, { error: "Accounts are paused. users.json could not be read on the server." });
        return sendJson(res, 200, { token, username, data: user.data || null });
      }

      if (u.pathname === "/api/auth/data" && (req.method === "GET" || req.method === "PUT")) {
        const auth = String(req.headers.authorization || "");
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        const tokenNow = tkey(token);
        const sessionExp = tokenExpiry.get(tokenNow) || 0;
        const username = sessionExp > Date.now() ? tokensMemory.get(tokenNow) : undefined;
        if (!username) return sendJson(res, 401, { error: "Not logged in" });
        const db = loadProfiles();
        const user = db.users[username];
        if (!user) return sendJson(res, 401, { error: "User missing" });
        if (req.method === "GET") {
          return sendJson(res, 200, { data: user.data || null });
        }
        const body = await readBody(req);
        const incoming = body.data || null;
        const shapeError = validateSavePayload(incoming);
        if (shapeError) return sendJson(res, 400, { error: "Invalid data: " + shapeError });

        if (hasUserData(user.data) && !hasUserData(incoming)) {
          console.warn("[Momento] ignored empty data upload for", username, "- kept existing data");
          return sendJson(res, 200, { ok: true, ignored: "empty-payload" });
        }

        user.data = incoming;
        user.updated = Date.now();
        if (!saveProfiles(db)) return sendJson(res, 503, { error: "Accounts are paused. users.json could not be read on the server." });
        return sendJson(res, 200, { ok: true });
      }

      if (u.pathname === "/api/search") {
        const rawQ = (u.searchParams.get("q") || "").trim();
        if (!rawQ) return sendJson(res, 400, { error: "Please enter a search term" });

        let json;
        try {
          ({ json } = await withInstances(`/search?q=${encodeURIComponent(rawQ)}&filter=music_songs`));
        } catch {
          try {
            ({ json } = await withInstances(`/search?q=${encodeURIComponent(rawQ)}&filter=videos`));
          } catch {
            ({ json } = await withInstances(`/search?q=${encodeURIComponent(rawQ + " official")}&filter=videos`));
          }
        }

        const items = (json.items || json) || [];
        const tracks = (Array.isArray(items) ? items : [])
          .filter((it) => {
            const type = (it.type || "").toLowerCase();
            if (type && type !== "stream" && type !== "video") return false;
            return it.url || it.id || it.videoId;
          })
          .map((it) => {
            let id = it.id || it.videoId || "";
            const rawUrl = it.url || "";

            if (!id && rawUrl) {
              if (rawUrl.includes("v=")) {
                const match = rawUrl.match(/[?&]v=([^&]+)/);
                if (match) id = match[1];
              } else {
                id = rawUrl.split("/").pop();
              }
            }

            if (!id || id.startsWith("UC") || id.startsWith("PL") || id.startsWith("RD") || id.length < 5) {
              return null;
            }

            return {
              id: id.trim(),
              title: (it.title || "Untitled").trim(),
              artist: (it.uploaderName || it.uploader || it.author || "Unknown").toString().trim(),
              artwork: it.thumbnail || (it.thumbnails && it.thumbnails[0]) || null,
              duration: it.duration || it.lengthSeconds || null,
              source: "youtube",
            };
          })
          .filter((t) => t !== null && t.id && t.title)
          .slice(0, 15);

        sendJson(res, 200, { tracks });
        return;
      }
      if (u.pathname === "/api/play") {
        const id = (u.searchParams.get("id") || "").trim();
        if (!id) return sendJson(res, 400, { error: "Track ID required" });
        const { json } = await withInstances(`/streams/${encodeURIComponent(id)}`);
        const best = pickBestAudio(json.audioStreams || []);
        if (!best || !best.url) {
          sendJson(res, 404, { error: "Track unavailable" });
          return;
        }
        sendJson(res, 200, {
          id,
          title: json.title || null,
          artist: json.uploader || json.uploaderName || null,
          duration: json.duration || null,
          streamUrl: best.url,
          mimeType: best.mimeType || null,
          bitrate: best.bitrate || null,
        });
        return;
      }

      const publicDir = path.join(__dirname, "..");
      const staticPath = u.pathname === "/" ? "/index.html" : u.pathname;
      const staticOk = /^\/(index\.html|style\.css)$/.test(staticPath) || /^\/(src|data|assets)\/[^\\]+$/.test(staticPath);
      if (!staticOk || staticPath.includes("..")) return sendJson(res, 404, { error: "Page not found" });
      let filePath = path.join(publicDir, staticPath);

      fs.readFile(filePath, (err, content) => {
        if (err) {
          fs.readFile(path.join(publicDir, "index.html"), (err2, indexContent) => {
            if (err2) {
              sendJson(res, 404, { error: "Page not found" });
            } else {
              res.writeHead(200, {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                "Pragma": "no-cache",
                "Expires": "0"
              });
              res.end(indexContent);
            }
          });
          return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = {
          ".html": "text/html",
          ".css": "text/css",
          ".js": "application/javascript",
          ".json": "application/json",
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".svg": "image/svg+xml",
          ".ico": "image/x-icon",
          ".woff2": "font/woff2",
          ".woff": "font/woff",
          ".ttf": "font/ttf",
        };
        const contentType = mimeTypes[ext] || "application/octet-stream";

        res.writeHead(200, {
          "Content-Type": contentType,
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
          "Pragma": "no-cache",
          "Expires": "0"
        });
        res.end(content);
      });
      return;
    } catch (e) {
      console.error(e);
      sendJson(res, 502, { error: "Service temporarily unavailable", detail: String(e.message || e) });
    }
  };
}

function startMusicServer(port = DEFAULT_PORT, host = process.env.HOST || "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const server = http.createServer(createHandler());
    server.once("error", reject);
loadProfiles();
    server.listen(port, host, () => {
      const addr = server.address();
      const p = typeof addr === "object" && addr ? addr.port : port;
      console.log("[Momento] Music service ready on http://" + host + ":" + p);
      resolve({ server, port: p, host });
    });
  });
}

module.exports = { startMusicServer, createHandler };

if (require.main === module) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const host = process.env.HOST || "127.0.0.1";
  startMusicServer(port, host).then(({ port, host }) => {
    console.log("\n🎵 Momento Music Backend");
    console.log("   listening on " + host + ":" + port + "\n");
  }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}