// Waiting room.
// GET  /api/room?device=...  -> {state, participants: [{nick, me}], me, total, voted: {team: n}, done_all, admin}
// POST /api/room {action, ...}:
//   join  {device, nick, agree: true}  enter the room (or change your nickname)
//   leave {device}                     leave the room
//   start | stop                       (admin) open voting for everyone / send everyone back to the room
//   kick  {nick}                       (admin) remove someone from the room
// Nobody but the server ever sees device ids; the room only shows nicknames.
const { db, cors, body, fail, TEAMS } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");

const NICK_MAX = 32;

function cleanNick(s) {
  return String(s || "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
const nickKey = (n) => n.toLocaleLowerCase("en");

async function roomState(c, device, admin) {
  const [st, people, perTeam, done] = await c.batch(
    [
      "SELECT v FROM meta WHERE k = 'room_state'",
      "SELECT device, nick FROM participants ORDER BY joined_at, nick",
      "SELECT team, COUNT(*) AS n FROM voted WHERE device IN (SELECT device FROM participants) GROUP BY team",
      {
        sql: `SELECT COUNT(*) AS n FROM (SELECT device FROM voted WHERE device IN (SELECT device FROM participants)
              GROUP BY device HAVING COUNT(*) >= ?)`,
        args: [TEAMS.length],
      },
    ],
    "read"
  );
  const voted = Object.fromEntries(TEAMS.map((t) => [t, 0]));
  for (const r of perTeam.rows) if (r.team in voted) voted[r.team] = Number(r.n);
  let me = null;
  const participants = people.rows.map((r) => {
    const mine = !!device && r.device === device;
    if (mine) me = { nick: r.nick };
    return { nick: r.nick, me: mine };
  });
  return {
    state: st.rows.length && st.rows[0].v === "voting" ? "voting" : "waiting",
    participants,
    me,
    total: participants.length,
    voted,
    done_all: Number(done.rows[0].n),
    admin,
  };
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    const c = await db();
    if (req.method === "GET") {
      const device = String((req.query && req.query.device) || "").slice(0, 80);
      return res.status(200).json(await roomState(c, device, isAdmin(req)));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "GET or POST only" });

    const b = body(req);
    const action = String(b.action || "");
    const device = String(b.device || "").slice(0, 80);
    const admin = isAdmin(req, b);

    if (action === "join") {
      const nick = cleanNick(b.nick);
      if (!device) return res.status(400).json({ error: "need device" });
      if (b.agree !== true) return res.status(400).json({ error: "agree" });
      if (!nick || [...nick].length > NICK_MAX) return res.status(400).json({ error: "nick" });
      try {
        await c.execute({
          sql: `INSERT INTO participants (device, nick, nick_key, joined_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(device) DO UPDATE SET nick = excluded.nick, nick_key = excluded.nick_key`,
          args: [device, nick, nickKey(nick), Date.now()],
        });
      } catch (e) {
        if (/UNIQUE|constraint/i.test(String(e && e.message))) return res.status(409).json({ error: "taken" });
        throw e;
      }
      return res.status(200).json(await roomState(c, device, admin));
    }

    if (action === "leave") {
      if (device) await c.execute({ sql: "DELETE FROM participants WHERE device = ?", args: [device] });
      return res.status(200).json(await roomState(c, device, admin));
    }

    if (action === "start" || action === "stop" || action === "kick") {
      await c.execute({
        sql: "INSERT INTO admin_log (ts, action, ip, ok) VALUES (?, ?, ?, ?)",
        args: [Date.now(), "room:" + action, clientIp(req), admin ? 1 : 0],
      });
      if (!admin) {
        await new Promise((r) => setTimeout(r, 500));
        return res.status(403).json({ error: "forbidden" });
      }
      if (action === "kick") {
        await c.execute({ sql: "DELETE FROM participants WHERE nick_key = ?", args: [nickKey(cleanNick(b.nick))] });
      } else {
        await c.execute({
          sql: "INSERT INTO meta (k, v) VALUES ('room_state', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
          args: [action === "start" ? "voting" : "waiting"],
        });
      }
      return res.status(200).json(await roomState(c, device, admin));
    }

    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return fail(res, e);
  }
};
