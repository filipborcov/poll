// POST /api/vote {team_id, r, device}. Only room participants, only while voting is open.
// One vote per device (or, signed in through ClickUp, per person) per poll: the "voted" table enforces it.
// The ballot itself has nothing that leads back to the voter: a random id, a random place in the table instead of
// the order of arrival, the day instead of the time (the time could be matched with the request log), and no category.
// With the ClickUp login a score within the voter's own category counts double. That weight would give the category
// away, and so would the one person missing from the ballot, because nobody may rate themselves. So a ballot about
// people is cut up: every rated person is stored as a separate row, and nothing says which rows came from one voter.
const crypto = require("crypto");
const { db, cors, body, fail, POLLS, asVersion } = require("./_db");
const { PEOPLE_BALLOT, DEPTS_BALLOT, deptIds, splitPeople } = require("./_score2");
const { loginMode, voterId, cuKey } = require("./_voter");
const { listPeople } = require("./people");

const DAY = 24 * 3600 * 1000;

const BALLOT = /^v2:\d{1,2}=\d{1,3}(,\d{1,2}=\d{1,3})*$/; // version 1: "v2:" + "index=score" pairs
const FORMAT = { people2: PEOPLE_BALLOT, depts2: DEPTS_BALLOT }; // version 2, see _score2.js

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const b = body(req);
    const team = String(b.team_id || "");
    const r = String(b.r || "");
    if (![...POLLS[1], ...POLLS[2]].includes(team)) return res.status(400).json({ error: "need team_id" });
    if (r.length > 10000 || !(FORMAT[team] || BALLOT).test(r)) return res.status(400).json({ error: "bad ranking" });

    const c = await db();
    const login = await loginMode(c);
    const device = voterId(req, b.device, login);
    if (!device) return res.status(login === "clickup" ? 403 : 400).json({ error: login === "clickup" ? "not_joined" : "need device" });
    const [joined, st, ver, round] = await c.batch(
      [{ sql: "SELECT grp, nick_key FROM participants WHERE device = ?", args: [device] }, "SELECT v FROM meta WHERE k = 'room_state'",
        "SELECT v FROM meta WHERE k = 'poll_version'", "SELECT v FROM meta WHERE k = 'round2'"],
      "read"
    );
    if (!joined.rows.length) return res.status(403).json({ error: "not_joined", message: "Join the waiting room first" });
    if (!st.rows.length || st.rows[0].v !== "voting") {
      return res.status(403).json({ error: "not_started", message: "Voting has not started yet" });
    }
    if (!POLLS[asVersion(ver.rows.length && ver.rows[0].v)].includes(team)) {
      return res.status(403).json({ error: "not_started", message: "This poll is not open" });
    }
    if (team === "depts2") {
      const open = new Set(JSON.parse(round.rows.length ? round.rows[0].v : "[]").map((d) => d.id));
      const ids = deptIds(r);
      if (!ids || !ids.every((id) => open.has(id))) return res.status(400).json({ error: "bad ranking" });
    }
    let rows = [{ r, w: 1 }];
    if (team !== "depts2" && login === "clickup") {
      const { grp, nick_key: key } = joined.rows[0];
      const people = new Map((await listPeople(c)).map((p) => [p.idx, p]));
      rows = splitPeople(r).map((x) => ({ ...x, person: people.get(x.idx) }));
      if (rows.some((x) => x.person && key === cuKey(x.person.cu))) {
        return res.status(400).json({ error: "self", message: "You can't rate yourself" });
      }
      rows = rows.map((x) => ({ r: x.r, w: team === "people2" && x.person && x.person.group === grp ? 2 : 1 }));
    }
    try {
      // One transaction: if this device already voted here, the first insert fails and nothing is saved.
      await c.batch(
        [
          { sql: "INSERT INTO voted (device, team) VALUES (?, ?)", args: [device, team] },
          ...rows.map((x) => ({
            sql: "INSERT INTO votes (id, team, device, name, r, ts, w) VALUES (?, ?, ?, '', ?, ?, ?)",
            args: [crypto.randomInt(2 ** 32, 2 ** 47), team, "b:" + crypto.randomUUID(), x.r, Math.floor(Date.now() / DAY) * DAY, x.w],
          })),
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
