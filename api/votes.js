// GET /api/votes?device=...  -> polls this device has voted in (mine); admin (X-Admin-Key) also gets the ballots
// of version 1, whose results are worked out in the page. Version 2 ballots stay on the server (v2.js answers with
// averages only), and nothing is shown while voting is open: the room shows who has voted, so watching the
// results change after each of them would show who voted how.
const { db, getMeta, cors, fail } = require("./_db");
const { isAdmin } = require("./_admin");
const { loginMode, voterId } = require("./_voter");

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  try {
    const c = await db();
    const admin = isAdmin(req);
    const login = await loginMode(c);
    const device = voterId(req, req.query && req.query.device, login);
    const closed = (await getMeta(c, "room_state")) === "voting";
    let rows = [];
    if (admin && !closed) {
      rows = (await c.execute("SELECT id, team, device, name, r, ts FROM votes WHERE team NOT IN ('people2', 'depts2') ORDER BY id")).rows;
    }
    // Ballots per poll; with the ClickUp login one ballot is several rows of votes, so the rows can't be counted.
    const counts = {};
    for (const x of (await c.execute("SELECT team, COUNT(*) AS n FROM voted GROUP BY team")).rows) counts[x.team] = Number(x.n);
    const mine = device
      ? (await c.execute({ sql: "SELECT team FROM voted WHERE device = ?", args: [device] })).rows.map((x) => x.team)
      : [];
    const count = Object.values(counts).reduce((a, n) => a + n, 0);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      votes: rows.map((v) => ({
        _id: Number(v.id),
        team_id: v.team,
        r: v.r,
        device: v.device,
        name: v.name,
        ts: Number(v.ts),
      })),
      mine,
      count,
      counts,
      reset_at: Number(await getMeta(c, "reset_at", 0)),
      login,
      closed,
      admin,
    });
  } catch (e) {
    return fail(res, e);
  }
};
