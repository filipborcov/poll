// Sign in with ClickUp (OAuth, https://developer.clickup.com/docs/authentication).
// GET /api/clickup?start=join&agree=1  -> to ClickUp, and back into the waiting room
//   (an admin lands on the admin page; start=room is the same without that, for "Open as participant")
// GET /api/clickup?start=admin         -> to the admin page, without joining the room; works while the login is off
// GET /api/clickup?start=test          -> the same, but only shows who was recognised; works while the login is off
// GET /api/clickup?code=...&state=...  <- ClickUp comes back here (the app's Redirect URL)
//
// ClickUp is asked for one thing, the id of the person who signed in. The access token is used for that one
// request and then forgotten: it is not stored, logged or sent to the browser.
//
// Vercel env: CLICKUP_CLIENT_ID, CLICKUP_CLIENT_SECRET (from the ClickUp app); POLL_SITE_URL (optional, another address).
const crypto = require("crypto");
const { db, getMeta } = require("./_db");
const { listPeople } = require("./people");
const { ADMIN_COOKIE, ADMIN_DAYS, ipAllowed, isAdminCu, adminPass } = require("./_admin");
const { COOKIE, MAY_ENTER, configured, loginMode, cookie, passOf, idOfPass, cuKey } = require("./_voter");

const SITE = (process.env.POLL_SITE_URL || "https://poll-filip-borcov-team.vercel.app").replace(/\/$/, "");
const REDIRECT = SITE + "/api/clickup";
const AUTHORIZE = process.env.CLICKUP_AUTHORIZE_URL || "https://app.clickup.com/api";
const API = process.env.CLICKUP_API_URL || "https://api.clickup.com/api/v2";
const STATE_COOKIE = "poll_oauth";

const setCookie = (name, value, maxAge) => `${name}=${value}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function go(res, url, cookies = []) {
  if (cookies.length) res.setHeader("Set-Cookie", cookies);
  res.setHeader("Location", url);
  return res.status(302).end();
}

async function clickupUserId(code) {
  const ask = async (path, opts) => {
    const r = await fetch(API + path, { ...opts, signal: AbortSignal.timeout(8000) });
    // Only the status: the answer could hold personal data, and the request holds the keys.
    if (!r.ok) throw new Error(`ClickUp ${path} ${r.status}`);
    return r.json();
  };
  const { access_token: token } = await ask("/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: process.env.CLICKUP_CLIENT_ID, client_secret: process.env.CLICKUP_CLIENT_SECRET, code }),
  });
  if (!token) throw new Error("ClickUp gave no token");
  const { user } = await ask("/user", { headers: { Authorization: "Bearer " + token } });
  if (!user || !user.id) throw new Error("ClickUp gave no user");
  return Number(user.id);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  const q = req.query || {};
  const home = (why) => SITE + "/#/" + (why ? "?login=" + why : "");
  const forget = setCookie(STATE_COOKIE, "", 0);
  try {
    if (!configured()) return go(res, home("off"));

    if (q.start) {
      const kind = ["test", "admin", "room"].includes(q.start) ? q.start : "join";
      // The cookies must be set on the address ClickUp comes back to.
      const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "");
      if (host !== new URL(SITE).host) return go(res, `${REDIRECT}?start=${kind}${q.agree === "1" ? "&agree=1" : ""}`);
      if (kind === "join" || kind === "room") {
        if (q.agree !== "1") return go(res, home("agree"));
        if ((await loginMode(await db())) !== "clickup") return go(res, home());
      }
      const state = crypto.randomBytes(24).toString("base64url");
      const to = new URL(AUTHORIZE);
      to.search = new URLSearchParams({ client_id: process.env.CLICKUP_CLIENT_ID, redirect_uri: REDIRECT, state });
      return go(res, to.href, [setCookie(STATE_COOKIE, `${kind}.${state}`, 600)]);
    }

    // Back from ClickUp. The state proves that this browser started the sign-in.
    const [kind, state] = cookie(req, STATE_COOKIE).split(".");
    if (!state || state !== String(q.state || "")) return go(res, home("expired"), [forget]);
    if (!q.code) return go(res, home("denied"), [forget]);

    const cu = await clickupUserId(String(q.code));
    const asAdmin = isAdminCu(cu) && ipAllowed(req);
    const adminCookie = () => setCookie(ADMIN_COOKIE, adminPass(cu), ADMIN_DAYS * 24 * 3600);
    if (kind === "admin") {
      if (asAdmin) return go(res, SITE + "/#/admin", [forget, adminCookie()]);
      return go(res, home(isAdminCu(cu) ? "admin_ip" : "not_admin"), [forget]);
    }

    const c = await db();
    const person = (await listPeople(c)).find((p) => p.cu === cu && !p.gone);

    if (kind === "test") {
      if (person) {
        await c.execute("INSERT INTO meta (k, v) VALUES ('clickup_tested', '1') ON CONFLICT(k) DO NOTHING");
      }
      const seen = person ? new URLSearchParams({ name: person.name, group: person.group }) : "";
      return go(res, `${SITE}/#/login-test?${seen}`, [forget]);
    }

    if (!person) return go(res, home("not_member"), [forget]);
    if ((await loginMode(c)) !== "clickup") return go(res, home(), [forget]);
    const pass = passOf(cu, await getMeta(c, "reset_at", "0"));
    const now = Date.now();
    const id = idOfPass(pass);
    const entered = await c.execute({
      sql: `INSERT INTO participants (device, nick, nick_key, grp, joined_at, last_seen) SELECT ?, ?, ?, ?, ?, ? WHERE ${MAY_ENTER}
            ON CONFLICT(device) DO UPDATE SET nick = excluded.nick, nick_key = excluded.nick_key, grp = excluded.grp, last_seen = excluded.last_seen`,
      args: [id, person.name, cuKey(cu), person.group, now, now, id, id],
    });
    if (!entered.rowsAffected) {
      // Voting has already started without this person. The admin still gets to the admin page.
      if (kind === "join" && asAdmin) return go(res, SITE + "/#/admin", [forget, adminCookie()]);
      return go(res, home("closed"), [forget]);
    }
    const cookies = [forget, setCookie(COOKIE, pass, 30 * 24 * 3600)];
    if (kind === "join" && asAdmin) return go(res, SITE + "/#/admin", [...cookies, adminCookie()]);
    return go(res, home(kind === "join" && isAdminCu(cu) ? "admin_ip" : ""), cookies);
  } catch (e) {
    console.error("poll clickup login:", String((e && e.message) || e));
    return go(res, home("failed"), [forget]);
  }
};
