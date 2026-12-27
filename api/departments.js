// Departments from Teamsite Pro (the org chart app), with their people and hours. Admin only.
// GET  /api/departments -> {departments: [{id, name, parent, vep, hours, people: [{id, name, hours}]}], min, at, token}, as saved last
//   token = whether Teamsite Pro can be asked directly; without it the departments come only from a pasted text or a file.
// POST /api/departments {min} -> fetches them again from Teamsite Pro, saves them, and answers the same.
//   With {members, teams} in the body these are used instead (the admin pasted the org chart by hand, see
//   parseOrgChart in js/storage.js); people's tags are then saved too, for api/people.js.
//   With {clear: true} the saved departments are removed; an open vote, its results and people stay as they are.
//   min = the workload picked on the slider: the departments in use are those with hours >= min (0 = all).
//   All departments are saved, so the slider can also be moved back.
//
// Teamsite Pro answers GET /api/team/members with {data: {members: [{id, name, teams: [{id, hours}]}],
// teams: [{id, name, parentId, vep}]}}. Without "hours" in the answer
// the hours here are null: the departments are shown, but can't be filtered by workload.
// vep = the department's valuable end product, a text. A numeric person id is the ClickUp user id.
//
// Vercel env: TEAMSITE_API_TOKEN = the read-only token set on team.site.pro as SITEPRO_TEAM_API_TOKEN;
// TEAMSITE_API_URL (optional, another address).
const { db, getMeta, cors, body, fail } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");
const { listPeople, newTags } = require("./people");

const TIMEOUT_MS = 8000;
const API_URL = process.env.TEAMSITE_API_URL || "https://team.site.pro/api/team/members";

// Shown to the admin as a translated message; the details only go to the server log.
class SyncError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

async function fetchOrgChart() {
  const token = process.env.TEAMSITE_API_TOKEN;
  if (!token) throw new SyncError("not_configured");
  let r;
  try {
    // A redirect would lead to the sign-in page, so it is not followed.
    r = await fetch(API_URL, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new SyncError("unreachable", String((e && e.message) || e));
  }
  if (r.status === 401 || r.status === 403) throw new SyncError("unauthorized", "HTTP " + r.status);
  if (!r.ok) throw new SyncError("unreachable", "HTTP " + r.status);
  return checked(((await r.json().catch(() => null)) || {}).data);
}

function checked(data) {
  // An empty answer must not wipe the departments saved before.
  if (!data || !Array.isArray(data.members) || !Array.isArray(data.teams) || !data.teams.length) {
    throw new SyncError("bad_answer", "not an org chart");
  }
  return data;
}

// Same rules as in Teamsite Pro: hours may be typed as "7,5" or "10 h", and a department's hours are the
// sum for the people listed in that department itself, without the departments below it.
const round = (n) => Math.round(n * 100) / 100;
function hoursOf(v) {
  const m = String(v == null ? "" : v).replace(",", ".").match(/-?\d+(?:\.\d+)?/);
  return m ? round(Number(m[0])) : 0;
}
const clean = (s, max = 80) => String(s || "").trim().slice(0, max);

// Only ids, names, hours and end products are kept; emails, phones and the rest of the answer are dropped.
function build(data, min) {
  const hasHours = data.members.some((m) => (m.teams || []).some((x) => "hours" in x));
  const departments = data.teams
    .filter((d) => d && d.id != null && clean(d.name))
    .map((d) => ({ id: String(d.id), name: clean(d.name), parent: d.parentId == null ? "" : String(d.parentId), vep: clean(d.vep, 1000), hours: hasHours ? 0 : null, people: [] }));
  const byId = new Map(departments.map((d) => [d.id, d]));
  for (const m of data.members) {
    for (const x of m.teams || []) {
      const dep = byId.get(String(x.id));
      if (!dep || !clean(m.name)) continue;
      const hours = hasHours ? hoursOf(x.hours) : null;
      dep.people.push({ id: String(m.id), name: clean(m.name), hours });
      if (hasHours) dep.hours = round(dep.hours + hours);
    }
  }
  return { departments, min: hasHours ? min : 0, at: Date.now() };
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "GET or POST only" });
  try {
    const c = await db();
    const ok = isAdmin(req);
    if (req.method === "POST") {
      await c.execute({
        sql: "INSERT INTO admin_log (ts, action, ip, ok) VALUES (?, 'departments', ?, ?)",
        args: [Date.now(), clientIp(req), ok ? 1 : 0],
      });
    }
    if (!ok) {
      await new Promise((r) => setTimeout(r, 500)); // slow down key guessing
      return res.status(403).json({ error: "forbidden" });
    }
    if (req.method === "GET") {
      const saved = JSON.parse(await getMeta(c, "departments", '{"departments":[],"min":0,"at":0}'));
      return res.status(200).json({ ...saved, token: !!process.env.TEAMSITE_API_TOKEN });
    }
    const b = body(req);
    const min = Math.max(0, Number(b.min) || 0);
    const pasted = !b.clear && (b.members || b.teams) ? checked(b) : null;
    const tags = pasted && (await newTags(c, pasted.members));
    if (pasted) {
      // Teamsite Pro itself leaves out people who left ClickUp; the pasted chart still has them.
      const here = new Set((await listPeople(c)).filter((p) => !p.gone).map((p) => String(p.cu)));
      pasted.members = pasted.members.filter((m) => !/^\d+$/.test(String(m.id)) || here.has(String(m.id)));
    }
    const before = JSON.parse(await getMeta(c, "departments", "null"));
    // Without a token the pasted departments stay, and the button only applies the slider.
    const saved = b.clear
      ? { departments: [], min, at: 0 }
      : !pasted && !process.env.TEAMSITE_API_TOKEN && before && before.departments.length
        ? { ...before, min }
        : build(pasted || (await fetchOrgChart()), min);
    const put = (k, json) => ({
      sql: "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      args: [k, json],
    });
    await c.batch([put("departments", JSON.stringify(saved)), ...(tags ? [put("people_tags", tags)] : [])], "write");
    if (!tags) return res.status(200).json(saved);
    const people = await listPeople(c);
    const n = (g) => people.filter((p) => !p.gone && p.group === g).length;
    return res.status(200).json({ ...saved, managers: n("m"), part_time: n("p") });
  } catch (e) {
    if (!(e instanceof SyncError)) return fail(res, e);
    console.error("poll departments:", e.code, e.message);
    return res.status(502).json({ error: e.code });
  }
};
