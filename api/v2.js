// Version 2 of the poll (people, then departments).
// GET /api/v2?device=...   -> {departments: [{id, name, parent, vep}]} to vote on; room participants, while voting is open
// GET /api/v2?results=1    -> (admin) results, see _score2.js, plus {hours: false} when the departments came without hours;
//                             not while voting is open, see votes.js
//
// The departments are the ones saved when the admin pressed "Start" (meta "round2"), so loading them
// again from Teamsite Pro neither changes an open vote nor the results of a finished one.
const { db, getMeta, cors, fail } = require("./_db");
const { isAdmin } = require("./_admin");
const { listPeople } = require("./people");
const { results } = require("./_score2");
const { loginMode, voterId } = require("./_voter");

const hasHours = (deps) => deps.some((d) => d.hours != null);

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  try {
    const c = await db();
    const q = req.query || {};
    const login = await loginMode(c);
    let departments = JSON.parse(await getMeta(c, "round2", "[]"));
    if (q.results) {
      if (!isAdmin(req)) return res.status(403).json({ error: "forbidden" });
      if ((await getMeta(c, "room_state")) === "voting") return res.status(409).json({ error: "voting_open" });
      // Voted on before Teamsite Pro sent hours: take the hours from the departments loaded since.
      if (!hasHours(departments)) {
        const saved = JSON.parse(await getMeta(c, "departments", '{"departments":[]}')).departments;
        const byId = new Map(saved.map((d) => [d.id, d]));
        departments = departments.map((d) => (byId.has(d.id) ? { ...d, hours: byId.get(d.id).hours, people: byId.get(d.id).people } : d));
      }
      const votes = (await c.execute("SELECT team, r, w FROM votes WHERE team IN ('people2', 'depts2')")).rows;
      const ballots = { people2: 0, depts2: 0 };
      for (const x of (await c.execute("SELECT team, COUNT(*) AS n FROM voted GROUP BY team")).rows) {
        if (x.team in ballots) ballots[x.team] = Number(x.n);
      }
      return res.status(200).json({ ...results(await listPeople(c), departments, votes, ballots), hours: hasHours(departments) });
    }
    const joined = await c.execute({ sql: "SELECT 1 FROM participants WHERE device = ?", args: [voterId(req, q.device, login)] });
    if (!joined.rows.length || (await getMeta(c, "room_state")) !== "voting") return res.status(403).json({ error: "forbidden" });
    return res.status(200).json({
      departments: departments.map((d) => ({ id: d.id, name: d.name, parent: d.parent, vep: d.vep || "" })),
    });
  } catch (e) {
    return fail(res, e);
  }
};
