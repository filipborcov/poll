// Who is asking? Two ways to enter the vote; the admin picks one (meta "login_mode"):
//   nick     anyone with the link; the browser's own random device id is the identity.
//   clickup  people from the ClickUp workspace; the identity is a pass in an HttpOnly cookie (see clickup.js).
//
// The pass is an HMAC of the person's ClickUp id and the round, so signing in again on another device gives the
// same pass: one vote per person. The database only has its hash, which can't be turned back into a pass.
// Ballots never carry the pass or its hash, see vote.js.
const crypto = require("crypto");
const { getMeta } = require("./_db");

const PREFIX = "cu:"; // marks ClickUp identities in participants.device and voted.device
const COOKIE = "poll_pass";

const configured = () => !!(process.env.CLICKUP_CLIENT_ID && process.env.CLICKUP_CLIENT_SECRET);
const asLogin = (v) => (v === "clickup" ? "clickup" : "nick");
const loginMode = async (c) => asLogin(await getMeta(c, "login_mode"));

function cookie(req, name) {
  for (const part of String((req.headers && req.headers.cookie) || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

// round = time of the last reset: a pass from an earlier round is worth nothing in the next one.
const passOf = (cu, round) =>
  crypto.createHmac("sha256", process.env.CLICKUP_CLIENT_SECRET).update(`pass:${round}:${cu}`).digest("base64url");
const idOfPass = (pass) => PREFIX + crypto.createHash("sha256").update(pass).digest("hex");

// participants.nick_key of someone from ClickUp. The control character keeps it apart from typed nicknames,
// which can't contain one.
const cuKey = (cu) => "\u0001" + PREFIX + cu;

// While voting is open only those who were in the room when it started may enter again (another device, a lost cookie).
// SQL condition for "INSERT INTO participants ... SELECT ... WHERE"; its two arguments are the visitor's key, twice.
const MAY_ENTER = `(COALESCE((SELECT v FROM meta WHERE k = 'room_state'), 'waiting') <> 'voting'
  OR EXISTS (SELECT 1 FROM participants WHERE device = ?) OR EXISTS (SELECT 1 FROM voted WHERE device = ?))`;

// The key of this visitor in participants and voted; "" = unknown.
function voterId(req, device, login) {
  if (login === "clickup") {
    const pass = cookie(req, COOKIE);
    return pass ? idOfPass(pass) : "";
  }
  const id = String(device || "").slice(0, 80);
  return id.startsWith(PREFIX) ? "" : id;
}

module.exports = { PREFIX, COOKIE, MAY_ENTER, configured, asLogin, loginMode, cookie, passOf, idOfPass, cuKey, voterId };
