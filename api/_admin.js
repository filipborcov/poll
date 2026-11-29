// Admin = right key (Vercel env POLL_ADMIN_KEY, or the default key below) AND an allowed IP.
const crypto = require("crypto");

const ADMIN_IPS = (process.env.POLL_ADMIN_IPS || "41.208.149.123").split(",").map((s) => s.trim()).filter(Boolean);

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

function isAdmin(req, body) {
  if (!ipAllowed(req)) return false;
  const given = (req.headers && req.headers["x-admin-key"]) || (body && body.key) || "";
  return keyMatches(given);
}

// Why admin access failed: "ip" (IP not allowed) or "key" (wrong key).
function adminReason(req, body) {
  if (!ipAllowed(req)) return "ip";
  return isAdmin(req, body) ? "" : "key";
}

module.exports = { clientIp, isAdmin, adminReason };
