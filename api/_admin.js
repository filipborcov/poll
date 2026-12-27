// Admin = an allowed IP AND one of:
//   the right key (Vercel env POLL_ADMIN_KEY, or the default key below);
//   the cookie given after signing in with an admin's ClickUp account (see clickup.js).
const crypto = require("crypto");
const { configured, cookie } = require("./_voter");

const ADMIN_IPS = (process.env.POLL_ADMIN_IPS || "41.207.181.243").split(",").map((s) => s.trim()).filter(Boolean);

function clientIp(req) {
  const h = req.headers || {};
  // x-vercel-forwarded-for is set by Vercel itself and can't be faked by the client.
  const raw = h["x-vercel-forwarded-for"] || h["x-real-ip"] || "";
  return String(raw).split(",")[0].trim();
}

function sameKey(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// Without POLL_ADMIN_KEY the admin key is checked against this SHA-256 hash
// (the IP allowlist above still applies). Set POLL_ADMIN_KEY in Vercel to use another key.
const DEFAULT_KEY_SHA256 = "7980b555db734c65a7760794ba18e8f26cffaac80a87d30ae5af1f3584b41498";

function sha256(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function keyMatches(given) {
  if (!given) return false;
  const key = process.env.POLL_ADMIN_KEY;
  return key ? sameKey(given, key) : sameKey(sha256(given), DEFAULT_KEY_SHA256);
}

function ipAllowed(req) {
  return !ADMIN_IPS.length || ADMIN_IPS.includes("*") || ADMIN_IPS.includes(clientIp(req));
}

// ClickUp user ids of the admins, not names or categories.
const ADMIN_CU = (process.env.POLL_ADMIN_CLICKUP_IDS || "762563").split(",").map((s) => Number(s.trim())).filter(Boolean);
const ADMIN_COOKIE = "poll_admin";
const ADMIN_DAYS = 30;

const isAdminCu = (cu) => ADMIN_CU.includes(cu);
const adminMac = (cu, until) =>
  crypto.createHmac("sha256", process.env.CLICKUP_CLIENT_SECRET).update(`admin:${until}:${cu}`).digest("base64url");

// Says only "an admin, until then". It has nothing in common with the voting pass, and nothing is saved in the
// database, so being the admin can't be linked to a vote.
function adminPass(cu) {
  const until = Date.now() + ADMIN_DAYS * 24 * 3600 * 1000;
  return `${until}.${adminMac(cu, until)}`;
}

function cookieMatches(req) {
  if (!configured()) return false;
  const [until, mac] = cookie(req, ADMIN_COOKIE).split(".");
  if (!mac || !(Number(until) > Date.now())) return false;
  return ADMIN_CU.some((cu) => sameKey(mac, adminMac(cu, until)));
}

function isAdmin(req, body) {
  if (!ipAllowed(req)) return false;
  // "Open as participant": the admin's own tab that shows what everyone else sees.
  if (req.headers && req.headers["x-as-participant"]) return false;
  if (cookieMatches(req)) return true;
  const given = (req.headers && req.headers["x-admin-key"]) || (body && body.key) || "";
  return keyMatches(given);
}

// Why admin access failed: "ip" (IP not allowed) or "key" (wrong key and not signed in).
function adminReason(req, body) {
  if (!ipAllowed(req)) return "ip";
  return isAdmin(req, body) ? "" : "key";
}

module.exports = { ADMIN_COOKIE, ADMIN_DAYS, clientIp, ipAllowed, isAdmin, isAdminCu, adminPass, adminReason };
