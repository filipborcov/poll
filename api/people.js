// GET  /api/people -> {people: [{name, photo, left, gone, group}]} in ballot order (a ballot stores the position).
//   gone = left ClickUp; left = not in version 1 of the poll (gone or part-time); group = category in version 2.
// GET  /api/people?tags=1 -> (admin) {loaded, tags: [{tag, dept, n, group}]}: the Teamsite Pro tags found, see _tags.js
//
// With CLICKUP_API_TOKEN set in Vercel, the list follows the ClickUp workspace members: new members
// are appended, members who are gone are marked as left, photos are refreshed. Positions never
// change, so existing ballots keep pointing at the same people. Without the token, or if ClickUp
// doesn't answer, the list saved last is used.
//
// A person's category comes from their tags in Teamsite Pro (asked with TEAMSITE_API_TOKEN, or loaded by the admin
// together with the departments). Everyone without such a tag is technical.
const { db, getMeta, cors, fail } = require("./_db");
const { PEOPLE, SKIP } = require("../js/people");
const { fetchMembers, tagsOf, groupOf, summary } = require("./_tags");
const { withClickUpIds } = require("./_teamsite");
const { isAdmin } = require("./_admin");

const SYNC_MS = 10 * 60 * 1000;
const API = process.env.CLICKUP_API_URL || "https://api.clickup.com/api/v2";

const TABLE = `CREATE TABLE IF NOT EXISTS people (
  idx   INTEGER PRIMARY KEY,
  cu    INTEGER NOT NULL UNIQUE,
  name  TEXT    NOT NULL UNIQUE,
  photo TEXT    NOT NULL DEFAULT '',
  gone  INTEGER NOT NULL DEFAULT 0
)`;

// js/people.js is loaded into the table on every cold start. Without the ClickUp token that file is
// the only source, so its changes win. With the token the table is newer: only fill missing photos.
const seedSql = () =>
  "INSERT INTO people (idx, cu, name, photo, gone) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET " +
  (process.env.CLICKUP_API_TOKEN
    ? "photo = excluded.photo WHERE cu = excluded.cu AND photo = ''"
    : "name = excluded.name, photo = excluded.photo, gone = excluded.gone WHERE cu = excluded.cu");

let ready = null;
function setup(c) {
  if (!ready) {
    ready = c
      .batch(
        [
          TABLE,
          ...PEOPLE.map((p, i) => ({
            sql: seedSql(),
            args: [i, p.cu, p.name, p.photo || "", p.left ? 1 : 0],
          })),
        ],
        "write"
      )
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

// Names and photos end up in the page's HTML: keep only what is safe there.
const cleanName = (s) => String(s || "").replace(/[<>&"\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
const cleanPhoto = (s) => (/^https:\/\/attachments\.clickup\.com\/[\w./-]+$/.test(String(s || "")) ? s : "");

const readPeople = async (c) => (await c.execute("SELECT idx, cu, name, photo, gone FROM people ORDER BY idx")).rows;

async function clickupMembers(known) {
  const r = await fetch(API + "/team", {
    headers: { Authorization: process.env.CLICKUP_API_TOKEN },
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error("ClickUp " + r.status);
  const teams = ((await r.json()).teams || []).map((t) => (t.members || []).map((m) => m.user).filter((u) => u && u.id));
  // The token may see several workspaces: ours is the one with the most people we know.
  const hits = (users) => users.filter((u) => known.has(Number(u.id))).length;
  const users = teams.sort((a, b) => hits(b) - hits(a))[0] || [];
  // A wrong token or a half-empty answer must not wipe the list.
  if (hits(users) < known.size / 2) throw new Error("ClickUp answered with an unexpected member list");
  return users;
}

async function sync(c) {
  const rows = await readPeople(c);
  const byCu = new Map(rows.map((p) => [Number(p.cu), p]));
  const users = await clickupMembers(new Set(rows.filter((p) => !p.gone).map((p) => Number(p.cu))));
  const here = new Set(users.map((u) => Number(u.id)));
  const names = new Set(rows.map((p) => p.name));
  const stmts = [];
  for (const p of rows) {
    const gone = here.has(Number(p.cu)) ? 0 : 1;
    if (gone !== Number(p.gone)) stmts.push({ sql: "UPDATE people SET gone = ? WHERE cu = ?", args: [gone, p.cu] });
  }
  for (const u of users) {
    const cu = Number(u.id);
    const photo = cleanPhoto(u.profilePicture);
    const old = byCu.get(cu);
    if (old) {
      if (photo && photo !== old.photo) stmts.push({ sql: "UPDATE people SET photo = ? WHERE cu = ?", args: [photo, cu] });
      continue;
    }
    const base = cleanName(u.username);
    if (SKIP.includes(cu) || !base) continue; // no name yet: an invitation that wasn't accepted
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
    names.add(name);
    stmts.push({
      sql: "INSERT OR IGNORE INTO people (idx, cu, name, photo) SELECT MAX(idx) + 1, ?, ?, ? FROM people",
      args: [cu, name, photo],
    });
  }
  if (stmts.length) await c.batch(stmts, "write");
}

const setMeta = (c, k, v) =>
  c.execute({
    sql: "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
    args: [k, v],
  });

// The tags to save as meta "people_tags" for these Teamsite Pro members.
async function newTags(c, members) {
  await setup(c);
  const people = await readPeople(c);
  const { departments } = JSON.parse(await getMeta(c, "departments", '{"departments":[]}'));
  return JSON.stringify(tagsOf(withClickUpIds(members, people, departments), people, (await savedTags(c)) || {}));
}
const savedTags = async (c) => JSON.parse(await getMeta(c, "people_tags", "null"));

// Everyone in ballot order; gone = left ClickUp.
async function listPeople(c) {
  await setup(c);
  // Before all tags were saved, only the ids of part-time people were.
  const tags =
    (await savedTags(c)) ||
    Object.fromEntries(JSON.parse(await getMeta(c, "part_time", "[]")).map((cu) => [cu, { card: ["part-time"] }]));
  return (await readPeople(c)).map((p) => ({
    idx: Number(p.idx),
    cu: Number(p.cu),
    name: p.name,
    photo: p.photo,
    gone: !!Number(p.gone),
    group: groupOf(tags[p.cu]),
  }));
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  try {
    const c = await db();
    await setup(c);
    if (req.query && req.query.tags) {
      if (!isAdmin(req)) return res.status(403).json({ error: "forbidden" });
      const tags = await savedTags(c);
      const here = (await readPeople(c)).filter((p) => !Number(p.gone) && tags && tags[p.cu]);
      return res.status(200).json({ loaded: !!tags, tags: summary(here.map((p) => tags[p.cu])) });
    }
    // Not while a vote is open, so that everyone rates the same people.
    const { CLICKUP_API_TOKEN, TEAMSITE_API_TOKEN } = process.env;
    if ((CLICKUP_API_TOKEN || TEAMSITE_API_TOKEN) && (await getMeta(c, "room_state")) !== "voting") {
      const now = Date.now();
      if (now - Number(await getMeta(c, "people_sync_at", 0)) > SYNC_MS) {
        // Noted before asking, so a slow or failing service isn't asked on every page view.
        await setMeta(c, "people_sync_at", String(now));
        const failed = (e) => console.error("poll people sync:", e);
        await Promise.all([
          CLICKUP_API_TOKEN && sync(c).catch(failed),
          TEAMSITE_API_TOKEN && fetchMembers().then(async (m) => setMeta(c, "people_tags", await newTags(c, m))).catch(failed),
        ]);
      }
    }
    const people = (await listPeople(c)).map((p) => ({
      name: p.name,
      photo: p.photo,
      left: p.gone || p.group === "p",
      gone: p.gone,
      group: p.group,
    }));
    return res.status(200).json({ people });
  } catch (e) {
    return fail(res, e);
  }
};
module.exports.listPeople = listPeople;
module.exports.newTags = newTags;
