// POST /api/vote {team_id, r, device}. Only room participants, only while voting is open.
// One vote per device per poll: the "voted" table enforces it. The ballot itself is stored
// under a random id, so the database can't tell whose ballot is whose.
const crypto = require("crypto");
const { db, cors, body, fail, TEAMS } = require("./_db");

const BALLOT = /^v2:\d{1,2}=\d{1,3}(,\d{1,2}=\d{1,3})*$/; // "v2:" + "index=score" pairs

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const b = body(req);
    const team = String(b.team_id || "");
    const r = String(b.r || "");
    const device = String(b.device || "").slice(0, 80);
    if (!TEAMS.includes(team) || !device) return res.status(400).json({ error: "need team_id and device" });
    if (r.length > 2000 || !BALLOT.test(r)) return res.status(400).json({ error: "bad ranking" });

    const c = await db();
    const [joined, st] = await c.batch(
      [{ sql: "SELECT 1 FROM participants WHERE device = ?", args: [device] }, "SELECT v FROM meta WHERE k = 'room_state'"],
      "read"
    );
    if (!joined.rows.length) return res.status(403).json({ error: "not_joined", message: "Join the waiting room first" });
    if (!st.rows.length || st.rows[0].v !== "voting") {
      return res.status(403).json({ error: "not_started", message: "Voting has not started yet" });
    }
    try {
      // One transaction: if this device already voted here, the first insert fails and nothing is saved.
      await c.batch(
        [
          { sql: "INSERT INTO voted (device, team) VALUES (?, ?)", args: [device, team] },
          {
            sql: "INSERT INTO votes (team, device, name, r, ts) VALUES (?, ?, '', ?, ?)",
            args: [team, "b:" + crypto.randomUUID(), r, Date.now()],
          },
        ],
        "write"
      );
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e && e.message))) {
        return res.status(409).json({ error: "already", message: "Already voted from this device" });
      }
      throw e;
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    return fail(res, e);
  }
};
