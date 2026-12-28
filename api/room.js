// Waiting room.
// GET  /api/room?device=...  -> {state, version, login, round, participants: [{nick, me, group}], me, total, voted: {team: n},
//                                 done_all, roster, groups, admin, clickup}
//   roster (while voting) = [{nick, me, group, done}]: everyone in this vote and whether they have finished.
//   login = how people enter: "nick" or "clickup" (see _voter.js; with clickup the device is ignored, a cookie counts).
//   groups (clickup) = {m | t | p: {total, voted: {team: n}}}, how many came and voted in each category.
//   clickup (admin) = {configured, tested}: can that login be switched on.
// POST /api/room {action, ...}:
//   join  {device, nick, agree: true}  enter the room (or change your nickname)
//   leave {device}                     leave the room
//   start | stop                       (admin) open voting for everyone / send everyone back to the room
//         {people_only: true}          version 2 without departments: only its first stage
//   version {version: 1 | 2}           (admin) which poll people will get; not while voting is open
//   login {login: "nick" | "clickup"}  (admin) how people enter; not while voting is open
//   kick  {nick}                       (admin) remove someone from the room
// Nobody but the server ever sees device ids; the room only shows nicknames.
//
// Presence: every open page asks GET /api/room every few seconds, which stamps participants.last_seen.
// The room lists only people seen in the last ONLINE_MS, so closed browsers drop out by themselves.
// Their place is kept: coming back (reload, unlocked phone) shows them again with no new join.
// During voting, "N of M" counts everyone seen since the vote started, plus anyone who has voted,
// so a locked phone doesn't make M shrink.
const { db, cors, body, fail, getMeta, POLLS, asVersion } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");
const { PREFIX, COOKIE, MAY_ENTER, configured, asLogin, loginMode, voterId, cuKey } = require("./_voter");
const { listPeople } = require("./people");

const NICK_MAX = 32;
const ONLINE_MS = 60 * 1000;

function cleanNick(s) {
  return String(s || "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
const nickKey = (n) => n.toLocaleLowerCase("en");

const setMeta = (k, v) => ({
  sql: "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
  args: [k, v],
});

// Has anyone already voted in this version's polls after entering the other way? One person could then vote twice.
async function mixedVotes(c, version, login) {
  const polls = POLLS[version];
  const rs = await c.execute({
    sql: `SELECT 1 FROM voted WHERE team IN (${polls.map(() => "?").join(",")}) AND (device LIKE '${PREFIX}%') <> ? LIMIT 1`,
    args: [...polls, login === "clickup" ? 1 : 0],
  });
  return rs.rows.length > 0;
}

async function roomState(c, device, admin, login) {
  const now = Date.now();
  const cu = login === "clickup" ? 1 : 0;
  if (device) {
    // Heartbeat; written at most every 5 s per device.
    await c.execute({
      sql: "UPDATE participants SET last_seen = ? WHERE device = ? AND last_seen < ?",
      args: [now, device, now - 5000],
    });
  }
  const [st, ver, people, marks, started, tested, round2, ended] = await c.batch(
    [
      "SELECT v FROM meta WHERE k = 'room_state'",
      "SELECT v FROM meta WHERE k = 'poll_version'",
      { sql: `SELECT device, nick, grp, joined_at, last_seen FROM participants WHERE (device LIKE '${PREFIX}%') = ? ORDER BY joined_at, nick`, args: [cu] },
      { sql: `SELECT device, team FROM voted WHERE device IN (SELECT device FROM participants) AND (device LIKE '${PREFIX}%') = ?`, args: [cu] },
      "SELECT v FROM meta WHERE k = 'room_started_at'",
      "SELECT v FROM meta WHERE k = 'clickup_tested'",
      "SELECT v FROM meta WHERE k = 'round2'",
      "SELECT v FROM meta WHERE k = 'room_finished_at'",
    ],
    "read"
  );
  const version = asVersion(ver.rows.length && ver.rows[0].v);
  const polls = POLLS[version];
  const voted = Object.fromEntries(polls.map((t) => [t, 0]));
  const none = () => ({ total: 0, voted: Object.fromEntries(polls.map((t) => [t, 0])) });
  const groups = { m: none(), t: none(), p: none() };
  const groupOf = new Map(people.rows.map((r) => [r.device, r.grp in groups ? r.grp : "t"]));
  const perDevice = {};
  for (const r of marks.rows) {
    if (!(r.team in voted)) continue;
    voted[r.team]++;
    groups[groupOf.get(r.device)].voted[r.team]++;
    perDevice[r.device] = (perDevice[r.device] || 0) + 1;
  }
  // Without departments version 2 ends after its first stage.
  const noDepts = version === 2 && (!round2.rows.length || round2.rows[0].v === "[]");
  const needed = noDepts ? 1 : polls.length;
  const roster = [];
  const state = st.rows.length && st.rows[0].v === "voting" ? "voting" : "waiting";
  const startedAt = started.rows.length ? Number(started.rows[0].v) || 0 : 0;
  // Voting is closed and there was one: whoever voted sees "thank you" until the next start or reset, also after signing in
  // again. Whoever was there when the admin pressed "stop" (room_finished_at) but sent nothing sees that the vote is over.
  const endedAt = state === "waiting" && ended.rows.length ? Number(ended.rows[0].v) || 0 : 0;
  let finished = false;
  let me = null;
  let total = 0;
  const participants = [];
  for (const r of people.rows) {
    const mine = !!device && r.device === device;
    if (mine) {
      me = { nick: r.nick, done: (perDevice[r.device] || 0) >= needed };
      finished = state === "waiting" && (!!perDevice[r.device] || Number(r.joined_at) < endedAt);
    }
    const seen = mine ? now : Number(r.last_seen) || 0;
    const online = now - seen < ONLINE_MS;
    if (online) participants.push({ nick: r.nick, me: mine, ...(cu ? { group: groupOf.get(r.device) } : {}) });
    // Waiting: who is here now. Voting: who took part in this vote (seen since it started, or voted).
    if (state === "voting" ? online || (startedAt && seen >= startedAt) || perDevice[r.device] : online) {
      total++;
      groups[groupOf.get(r.device)].total++;
      if (state === "voting") roster.push({ nick: r.nick, me: mine, done: (perDevice[r.device] || 0) >= needed, ...(cu ? { group: groupOf.get(r.device) } : {}) });
    }
  }
  return {
    state,
    finished,
    version,
    login,
    round: startedAt, // changes with every start, so open pages notice a quick stop and restart
    participants,
    me,
    total,
    voted,
    done_all: roster.filter((p) => p.done).length,
    ...(state === "voting" ? { roster } : {}),
    ...(cu ? { groups } : {}),
    admin,
    ...(admin ? { clickup: { configured: configured(), tested: tested.rows.length > 0 } } : {}),
  };
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    const c = await db();
    if (req.method === "GET") {
      const login = await loginMode(c);
      return res.status(200).json(await roomState(c, voterId(req, req.query && req.query.device, login), isAdmin(req), login));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "GET or POST only" });

    const b = body(req);
    const action = String(b.action || "");
    const login = await loginMode(c);
    const device = voterId(req, b.device, login);
    const admin = isAdmin(req, b);

    if (action === "join") {
      if (login === "clickup") return res.status(403).json({ error: "clickup" }); // only through /api/clickup
      const nick = cleanNick(b.nick);
      if (!device) return res.status(400).json({ error: "need device" });
      if (b.agree !== true) return res.status(400).json({ error: "agree" });
      if (!nick || [...nick].length > NICK_MAX) return res.status(400).json({ error: "nick" });
      const now = Date.now();
      let entered;
      try {
        [, entered] = await c.batch(
          [
            // A nickname left behind by a browser that's gone (not seen for a minute) can be taken again,
            // but only while waiting: during a vote its owner may just have a locked phone.
            {
              sql: `DELETE FROM participants WHERE nick_key = ? AND device <> ? AND last_seen < ?
                    AND COALESCE((SELECT v FROM meta WHERE k = 'room_state'), 'waiting') <> 'voting'`,
              args: [nickKey(nick), device, now - ONLINE_MS],
            },
            {
              sql: `INSERT INTO participants (device, nick, nick_key, joined_at, last_seen) SELECT ?, ?, ?, ?, ? WHERE ${MAY_ENTER}
                    ON CONFLICT(device) DO UPDATE SET nick = excluded.nick, nick_key = excluded.nick_key, last_seen = excluded.last_seen`,
              args: [device, nick, nickKey(nick), now, now, device, device],
            },
          ],
          "write"
        );
      } catch (e) {
        if (/UNIQUE|constraint/i.test(String(e && e.message))) return res.status(409).json({ error: "taken" });
        throw e;
      }
      if (!entered.rowsAffected) return res.status(403).json({ error: "closed" }); // voting has already started
      return res.status(200).json(await roomState(c, device, admin, login));
    }

    if (action === "leave") {
      if (device) await c.execute({ sql: "DELETE FROM participants WHERE device = ?", args: [device] });
      if (login === "clickup") res.setHeader("Set-Cookie", `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
      return res.status(200).json(await roomState(c, device, admin, login));
    }

    if (action === "start" || action === "stop" || action === "kick" || action === "version" || action === "login") {
      await c.execute({
        sql: "INSERT INTO admin_log (ts, action, ip, ok) VALUES (?, ?, ?, ?)",
        args: [Date.now(), "room:" + action, clientIp(req), admin ? 1 : 0],
      });
      if (!admin) {
        await new Promise((r) => setTimeout(r, 500));
        return res.status(403).json({ error: "forbidden" });
      }
      if (action === "kick") {
        await c.execute(
          login === "clickup"
            ? { sql: `DELETE FROM participants WHERE nick = ? AND device LIKE '${PREFIX}%'`, args: [String(b.nick || "")] }
            : { sql: "DELETE FROM participants WHERE nick_key = ?", args: [nickKey(cleanNick(b.nick))] }
        );
      } else if (action === "version") {
        if ((await getMeta(c, "room_state")) === "voting") return res.status(409).json({ error: "voting_open" });
        if (await mixedVotes(c, asVersion(b.version), login)) return res.status(409).json({ error: "mixed" });
        await c.batch([setMeta("poll_version", String(asVersion(b.version))), setMeta("room_finished_at", "0")], "write");
      } else if (action === "login") {
        const next = asLogin(b.login);
        if ((await getMeta(c, "room_state")) === "voting") return res.status(409).json({ error: "voting_open" });
        // Switched on only after someone has really come through ClickUp, so nobody is locked out by a wrong key.
        if (next === "clickup" && !(configured() && (await getMeta(c, "clickup_tested")))) return res.status(409).json({ error: "not_tested" });
        if (await mixedVotes(c, asVersion(await getMeta(c, "poll_version")), next)) return res.status(409).json({ error: "mixed" });
        await c.batch([setMeta("login_mode", next), setMeta("room_finished_at", "0")], "write");
        return res.status(200).json(await roomState(c, voterId(req, b.device, next), admin, next));
      } else {
        const stmts = [setMeta("room_state", action === "start" ? "voting" : "waiting")];
        if (action === "start") stmts.push(setMeta("room_finished_at", "0"));
        // Pressing "stop" twice, or before any start, finishes nothing.
        else if ((await getMeta(c, "room_state")) === "voting") stmts.push(setMeta("room_finished_at", String(Date.now())));
        if (action === "start") stmts.push(setMeta("room_started_at", String(Date.now())));
        if (action === "start" && login === "clickup") {
          // The tags may have been loaded after someone came in: the weights need today's categories.
          for (const p of await listPeople(c)) {
            stmts.push({ sql: "UPDATE participants SET grp = ? WHERE nick_key = ?", args: [p.group, cuKey(p.cu)] });
          }
        }
        if (action === "start" && asVersion(await getMeta(c, "poll_version")) === 2) {
          // The departments the admin's slider shows are the ones people vote on, fixed from here on.
          const { departments, min } = JSON.parse(await getMeta(c, "departments", '{"departments":[],"min":0}'));
          const open = departments.filter((d) => d.hours == null || d.hours >= (min || 0));
          // Without departments people can still be rated; stage 2 opens after departments are loaded and voting restarted.
          if (!open.length && b.people_only !== true) return res.status(409).json({ error: "no_departments" });
          stmts.push(setMeta("round2", JSON.stringify(open)));
        }
        await c.batch(stmts, "write");
      }
      return res.status(200).json(await roomState(c, device, admin, login));
    }

    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return fail(res, e);
  }
};
