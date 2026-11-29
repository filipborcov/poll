// GET /api/admin with X-Admin-Key -> {ok: true} when the key (and IP) match.
const { cors } = require("./_db");
const { adminReason } = require("./_admin");

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  const reason = adminReason(req);
  return res.status(200).json(reason ? { ok: false, reason } : { ok: true });
};
