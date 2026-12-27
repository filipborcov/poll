// GET  /api/admin -> {ok: true} for the admin (X-Admin-Key or the ClickUp sign-in, and an allowed IP).
// POST /api/admin -> signs this browser out of the admin (the ClickUp sign-in; a key lives in the page's address).
const { cors } = require("./_db");
const { ADMIN_COOKIE, adminReason } = require("./_admin");

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    res.setHeader("Set-Cookie", `${ADMIN_COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    return res.status(200).json({ ok: true });
  }
  const reason = adminReason(req);
  return res.status(200).json(reason ? { ok: false, reason } : { ok: true });
};
