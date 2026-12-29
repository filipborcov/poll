// Departments from Teamsite Pro (the org chart app), with their people and hours. Admin only.
// GET  /api/departments -> {departments: [{id, name, parent, vep, hours, people: [{id, name, hours}]}], min, at, token}, as saved last
//   token = whether Teamsite Pro can be asked directly; without it the departments come only from a pasted text or a file.
// GET  /api/departments?check=1 -> for anyone: only counts and the time of the last load, see summary().
// POST /api/departments {min} -> fetches them again from Teamsite Pro, saves them, and answers the same.
//   With {members, teams} in the body these are used instead (the admin pasted the org chart by hand, see
//   parseOrgChart in js/storage.js); people's tags are then saved too, for api/people.js.
//   With {clear: true} the saved departments are removed; an open vote, its results and people stay as they are.
//   min = the workload picked on the slider: the departments in use are those with hours >= min (0 = all).
//   All departments are saved, so the slider can also be moved back.
//
// Where they come from, and the token: see _teamsite.js. An answer without hours never replaces saved departments that have
// them: only min is saved then, and the answer has {kept: true}. A missing end product (vep) is kept from before as well.
// Without anything saved before, departments without hours are shown, but can't be filtered by workload (hours = null).
// vep = the department's valuable end product, a text. A numeric person id is the ClickUp user id.
const crypto = require("crypto");
const { db, getMeta, cors, body, fail } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");
const { listPeople, newTags } = require("./people");
const { SyncError, fetchDirectory, checked, withClickUpIds } = require("./_teamsite");

const TIMEOUT_MS = 8000;

// Same rules as in Teamsite Pro: hours may be typed as "7,5" or "10 h", and a department's hours are the
// sum for the people listed in that department itself, without the departments below it.
const round = (n) => Math.round(n * 100) / 100;
function hoursOf(v) {
  const m = String(v == null ? "" : v).replace(",", ".").match(/-?\d+(?:\.\d+)?/);
  return m ? round(Number(m[0])) : 0;
}
const clean = (s, max = 80) => String(s || "").trim().slice(0, max);

// A service that doesn't know the hours or end products may also send 0 and null for everyone: that counts as missing.
const hoursIn = (data) => data.members.some((m) => (m.teams || []).some((x) => hoursOf(x.hours) > 0));
const vepIn = (data) => data.teams.some((d) => d && clean(d.vep));

// Only ids, names, hours and end products are kept; emails, phones and the rest of the answer are dropped.
function build(data, min, before) {
  const hasHours = hoursIn(data);
  const vepBefore = new Map(vepIn(data) ? [] : ((before && before.departments) || []).map((d) => [d.id, d.vep]));
  const departments = data.teams
    .filter((d) => d && d.id != null && clean(d.name))
    .map((d) => ({ id: String(d.id), name: clean(d.name), parent: d.parentId == null ? "" : String(d.parentId), vep: clean(d.vep || vepBefore.get(String(d.id)), 1000), hours: hasHours ? 0 : null, people: [] }));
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

// Checks a load without the admin's access: numbers only, no names, ids, titles or anyone's hours.
// same = fingerprints of everything saved, to tell whether it equals an export from Teamsite Pro.
// vote = the departments of the last vote (saved at its start), compared with the ones loaded now.
const print = (lines) => crypto.createHash("sha256").update(lines.sort().join("\n")).digest("hex").slice(0, 16);
function summary(saved, vote) {
  const deps = saved.departments;
  const byId = new Map(deps.map((d) => [d.id, d]));
  const ids = (list) => new Set(list.flatMap((d) => d.people.map((p) => p.id)));
  const people = ids(deps);
  const still = vote.filter((d) => byId.has(d.id));
  return {
    at: saved.at,
    min: saved.min,
    departments: deps.length,
    with_hours: deps.filter((d) => d.hours > 0).length,
    with_vep: deps.filter((d) => d.vep).length,
    with_people: deps.filter((d) => d.people.length).length,
    in_vote_now: deps.filter((d) => d.hours == null || d.hours >= (saved.min || 0)).length,
    parent_missing: deps.filter((d) => d.parent && !byId.has(d.parent)).length,
    people: people.size,
    places: deps.reduce((n, d) => n + d.people.length, 0),
    places_without_hours: deps.reduce((n, d) => n + d.people.filter((p) => !(p.hours > 0)).length, 0),
    hours: round(deps.reduce((n, d) => n + (d.hours || 0), 0)),
    same: {
      chart: print(deps.map((d) => [d.id, d.name, d.parent].join("|"))),
      vep: print(deps.map((d) => [d.id, d.vep].join("|"))),
      hours: print(deps.flatMap((d) => d.people.map((p) => [d.id, p.id, p.hours].join("|")))),
      dept_hours: print(deps.map((d) => [d.id, d.hours].join("|"))),
    },
    vote: {
      departments: vote.length,
      missing_now: vote.length - still.length,
      same_hours: still.filter((d) => d.hours === byId.get(d.id).hours).length,
      same_vep: still.filter((d) => (d.vep || "") === (byId.get(d.id).vep || "")).length,
      people: ids(vote).size,
      people_missing_now: [...ids(vote)].filter((id) => !people.has(id)).length,
    },
  };
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "GET or POST only" });
  try {
    const c = await db();
    if (req.method === "GET" && req.query && req.query.check) {
      const saved = JSON.parse(await getMeta(c, "departments", '{"departments":[],"min":0,"at":0}'));
      return res.status(200).json(summary(saved, JSON.parse(await getMeta(c, "round2", "[]"))));
    }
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
    const has = before && before.departments.length;
    let saved, kept = false;
    if (b.clear) saved = { departments: [], min, at: 0 };
    else if (pasted) saved = build(pasted, min, before);
    else if (has && !process.env.TEAMSITE_API_TOKEN) saved = { ...before, min };
    else {
      const data = await fetchDirectory(TIMEOUT_MS);
      kept = !!has && before.departments.some((d) => d.hours != null) && !hoursIn(data);
      if (!kept) data.members = withClickUpIds(data.members, await listPeople(c), has ? before.departments : []);
      saved = kept ? { ...before, min } : build(data, min, before);
    }
    const put = (k, json) => ({
      sql: "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      args: [k, json],
    });
    await c.batch([put("departments", JSON.stringify(saved)), ...(tags ? [put("people_tags", tags)] : [])], "write");
    if (!tags) return res.status(200).json(kept ? { ...saved, kept } : saved);
    const people = await listPeople(c);
    const n = (g) => people.filter((p) => !p.gone && p.group === g).length;
    return res.status(200).json({ ...saved, managers: n("m"), part_time: n("p") });
  } catch (e) {
    if (!(e instanceof SyncError)) return fail(res, e);
    console.error("poll departments:", e.code, e.message);
    return res.status(502).json({ error: e.code, detail: e.detail });
  }
};
