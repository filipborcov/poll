// Turso (hosted SQLite / libSQL) connection and schema.
// Vercel env vars: TURSO_DATABASE_URL (libsql://...turso.io) and TURSO_AUTH_TOKEN.
const { createClient } = require("@libsql/client");

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS votes (
     id     INTEGER PRIMARY KEY AUTOINCREMENT,
     team   TEXT    NOT NULL,
     device TEXT    NOT NULL,
     name   TEXT    NOT NULL DEFAULT '',
     r      TEXT    NOT NULL,
     ts     INTEGER NOT NULL,
     UNIQUE (device, team)
   )`,
  // A reset moves votes here instead of deleting them, so a reset can be undone.
  `CREATE TABLE IF NOT EXISTS votes_archive (
     id       INTEGER PRIMARY KEY AUTOINCREMENT,
     reset_at INTEGER NOT NULL,
     team     TEXT    NOT NULL,
     device   TEXT    NOT NULL,
     name     TEXT    NOT NULL DEFAULT '',
     r        TEXT    NOT NULL,
     ts       INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  // Waiting room: who has joined this round (device id -> nickname).
  `CREATE TABLE IF NOT EXISTS participants (
     device    TEXT    PRIMARY KEY,
     nick      TEXT    NOT NULL,
     nick_key  TEXT    NOT NULL UNIQUE,
     joined_at INTEGER NOT NULL
   )`,
  // Who has already voted in which poll. Kept apart from the ballots (votes.device is a random
  // id per ballot), and WITHOUT ROWID so not even the insert order links a ballot to a person.
  `CREATE TABLE IF NOT EXISTS voted (
     device TEXT NOT NULL,
     team   TEXT NOT NULL,
     PRIMARY KEY (device, team)
   ) WITHOUT ROWID`,
  // Ballots from before the waiting room carry the real device id: mark those devices as voted.
  `INSERT OR IGNORE INTO voted (device, team) SELECT device, team FROM votes WHERE device NOT LIKE 'b:%'`,
  `CREATE TABLE IF NOT EXISTS admin_log (
     id     INTEGER PRIMARY KEY AUTOINCREMENT,
     ts     INTEGER NOT NULL,
     action TEXT    NOT NULL,
     ip     TEXT    NOT NULL,
     ok     INTEGER NOT NULL
   )`,
];

let client = null;
let ready = null;

// The Vercel Marketplace integration may add a prefix to the names (e.g. STORAGE_TURSO_DATABASE_URL).
function env(name) {
  if (process.env[name]) return process.env[name];
  const k = Object.keys(process.env).find((key) => key.endsWith("_" + name) && process.env[key]);
  return k ? process.env[k] : "";
}

// One-time seed: the old votes are read (read-only, public page) from rentry the first time
// the database is empty. Marked done in meta, so it never runs again, even after a reset.
const SEED_URL = process.env.POLL_SEED_URL || "https://rentry.co/uszdsiz8";

function decode(s) {
  return s.replace(/&quot;|&#34;|&#x22;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function parseSeed(page) {
  const tries = [];
  const tm = page.match(/<title>([\s\S]*?)<\/title>/i);
  if (tm) tries.push(decode(tm[1]).trim());
  const am = page.match(/<article>([\s\S]*?)<\/article>/i);
  const text = decode((am ? am[1] : page).replace(/<[^>]+>/g, " "));
  const a = text.indexOf('{"votes"');
  const b = text.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    try { const o = JSON.parse(t); if (o && Array.isArray(o.votes)) return o; } catch (_) {}
  }
  return null;
}

async function seed(c) {
  const done = await c.execute("SELECT v FROM meta WHERE k = 'seeded'");
  if (done.rows.length) return;
  const n = Number((await c.execute("SELECT COUNT(*) AS n FROM votes")).rows[0].n);
  if (n > 0) {
    await c.execute("INSERT OR IGNORE INTO meta (k, v) VALUES ('seeded', 'skip')");
    return;
  }
  let data = null;
  try {
    const r = await fetch(SEED_URL, { headers: { "User-Agent": "Mozilla/5.0 poll-seed", Accept: "text/html" } });
    if (r.ok) data = parseSeed(await r.text());
  } catch (e) {
    console.error("poll seed fetch:", e);
  }
  if (!data) return; // try again on a later cold start
  const stmts = data.votes
    .filter((v) => (v.t || v.team_id) && (v.d || v.device) && typeof v.r === "string")
    .map((v) => ({
      sql: "INSERT OR IGNORE INTO votes (team, device, name, r, ts) VALUES (?, ?, ?, ?, ?)",
      args: [v.t || v.team_id, v.d || v.device, String(v.n || v.name || ""), v.r, Number(v.ts) || 0],
    }));
  if (data.meta && data.meta.reset_at) {
    stmts.push({ sql: "INSERT OR IGNORE INTO meta (k, v) VALUES ('reset_at', ?)", args: [String(data.meta.reset_at)] });
  }
  stmts.push({ sql: "INSERT OR IGNORE INTO meta (k, v) VALUES ('seeded', ?)", args: [String(data.votes.length)] });
  await c.batch(stmts, "write");
}

// Privacy policy: nothing is kept longer than six months. Checked on every cold start (no cron):
// ballots, archived rounds, room nicknames and admin log entries older than that are deleted.
const KEEP_MS = 183 * 24 * 3600 * 1000;
function purgeOld(c) {
  const cutoff = Date.now() - KEEP_MS;
  return c.batch(
    [
      { sql: "DELETE FROM votes WHERE ts < ?", args: [cutoff] },
      { sql: "DELETE FROM votes_archive WHERE reset_at < ?", args: [cutoff] },
      { sql: "DELETE FROM participants WHERE joined_at < ?", args: [cutoff] },
      { sql: "DELETE FROM admin_log WHERE ts < ?", args: [cutoff] },
      // "Who already voted" has no date: drop it once the round it belonged to is gone entirely.
      "DELETE FROM voted WHERE NOT EXISTS (SELECT 1 FROM votes) AND NOT EXISTS (SELECT 1 FROM participants)",
    ],
    "write"
  );
}

// Columns added after the table first went live (ALTER TABLE ADD COLUMN can't say IF NOT EXISTS).
async function addColumns(c) {
  for (const col of [
    "participants ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0",
    "participants ADD COLUMN grp TEXT NOT NULL DEFAULT ''", // category of someone who came in through ClickUp: m, t or p
    "votes ADD COLUMN w INTEGER NOT NULL DEFAULT 1", // weight, see vote.js
    "votes_archive ADD COLUMN w INTEGER NOT NULL DEFAULT 1",
  ]) {
    try {
      await c.execute("ALTER TABLE " + col);
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
}

function db() {
  if (!client) {
    const url = env("TURSO_DATABASE_URL");
    if (!url) throw new Error("TURSO_DATABASE_URL is not set");
    client = createClient({ url, authToken: env("TURSO_AUTH_TOKEN") });
  }
  if (!ready) {
    ready = client
      .batch(SCHEMA, "write")
      .then(() => addColumns(client))
      .then(() => seed(client))
      .then(() => purgeOld(client))
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready.then(() => client);
}

async function getMeta(c, k, dflt = null) {
  const rs = await c.execute({ sql: "SELECT v FROM meta WHERE k = ?", args: [k] });
  return rs.rows.length ? rs.rows[0].v : dflt;
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Admin-Key");
}

function body(req) {
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body || "{}"); } catch (_) { return {}; }
  }
  return req.body && typeof req.body === "object" ? req.body : {};
}

function fail(res, e) {
  console.error("poll api:", e);
  res.setHeader("Cache-Control", "no-store");
  return res.status(500).json({ error: "server error", message: "Server error, please try again" });
}

// Polls of each version. The admin picks the version (meta "poll_version"); both keep their own ballots.
const POLLS = {
  1: ["speed", "comm", "nobug", "amount", "punct", "ai"],
  2: ["people2", "depts2"],
};
const asVersion = (v) => (String(v) === "2" ? 2 : 1);

module.exports = { db, getMeta, cors, body, fail, POLLS, asVersion };
