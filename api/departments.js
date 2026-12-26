// Departments from Teamsite Pro (the org chart app), with their people and hours, read over MCP. Admin only.
// GET  /api/departments -> {departments: [{id, name, parent, hours, people: [{name, hours}]}], at}, as saved last
// POST /api/departments -> fetches them again from Teamsite Pro, saves them, and answers the same
//
// Vercel env: TEAMSITE_MCP_URL (MCP server address, Streamable HTTP), TEAMSITE_MCP_TOKEN (sent as a
// Bearer token), TEAMSITE_MCP_TOOL (optional, the tool that returns the org chart).
// The tool must return {departments: [{id, name, parent_id?, order?}], people: [{id, name}],
// assignments: [{department_id, person_id, hours, order?}]}, as structuredContent or as JSON text.
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { db, getMeta, cors, fail } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");

const TIMEOUT_MS = 8000;
const TOOL = process.env.TEAMSITE_MCP_TOOL || "get_departments";

// Shown to the admin as a translated message; the details only go to the server log.
class SyncError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

async function fetchOrgChart() {
  const url = process.env.TEAMSITE_MCP_URL;
  if (!url) throw new SyncError("not_configured");
  const token = process.env.TEAMSITE_MCP_TOKEN;
  const client = new Client({ name: "poll", version: "1.0.0" });
  let result;
  try {
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: token ? { headers: { Authorization: "Bearer " + token } } : {},
    });
    await client.connect(transport, { timeout: TIMEOUT_MS });
    result = await client.callTool({ name: TOOL, arguments: {} }, undefined, { timeout: TIMEOUT_MS });
  } catch (e) {
    const denied = e && (e.code === 401 || e.code === 403 || /\b(401|403)\b|unauthori[sz]ed/i.test(String(e.message)));
    throw new SyncError(denied ? "unauthorized" : "unreachable", String((e && e.message) || e));
  } finally {
    await client.close().catch(() => {});
  }
  const text = ((result.content || []).find((x) => x.type === "text") || {}).text || "";
  if (result.isError) throw new SyncError("bad_answer", text);
  let data = result.structuredContent;
  if (!data) {
    try { data = JSON.parse(text); } catch (_) {}
  }
  // An empty answer must not wipe the departments saved before.
  if (!data || !["departments", "people", "assignments"].every((k) => Array.isArray(data[k])) || !data.departments.length) {
    throw new SyncError("bad_answer", "unexpected answer from " + TOOL);
  }
  return data;
}

// Same rules as in Teamsite Pro: hours may be typed as "7,5" or "10 h", and a department's hours are the
// sum for the people listed in that department itself, without the departments below it.
const round = (n) => Math.round(n * 100) / 100;
function hoursOf(v) {
  const m = String(v == null ? "" : v).replace(",", ".").match(/-?\d+(?:\.\d+)?/);
  return m ? round(Number(m[0])) : 0;
}
const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
const clean = (s) => String(s || "").trim().slice(0, 80);

function build(data) {
  const names = new Map(data.people.map((p) => [String(p.id), clean(p.name)]));
  const departments = data.departments
    .filter((d) => d && d.id != null && clean(d.name))
    .sort(byOrder)
    .map((d) => ({ id: String(d.id), name: clean(d.name), parent: d.parent_id == null ? "" : String(d.parent_id), hours: 0, people: [] }));
  const byId = new Map(departments.map((d) => [d.id, d]));
  for (const a of [...data.assignments].sort(byOrder)) {
    const dep = byId.get(String(a.department_id));
    const name = names.get(String(a.person_id));
    if (!dep || !name) continue;
    const hours = hoursOf(a.hours);
    dep.people.push({ name, hours });
    dep.hours = round(dep.hours + hours);
  }
  return { departments, at: Date.now() };
}

module.exports = async function handler(req, res) {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "GET or POST only" });
  try {
    const c = await db();
    const ok = isAdmin(req);
    if (req.method === "POST") {
      await c.execute({
        sql: "INSERT INTO admin_log (ts, action, ip, ok) VALUES (?, 'departments', ?, ?)",
        args: [Date.now(), clientIp(req), ok ? 1 : 0],
      });
    }
    if (!ok) {
      await new Promise((r) => setTimeout(r, 500)); // slow down key guessing
      return res.status(403).json({ error: "forbidden" });
    }
    if (req.method === "GET") {
      return res.status(200).json(JSON.parse(await getMeta(c, "departments", '{"departments":[],"at":0}')));
    }
    const saved = build(await fetchOrgChart());
    await c.execute({
      sql: "INSERT INTO meta (k, v) VALUES ('departments', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      args: [JSON.stringify(saved)],
    });
    return res.status(200).json(saved);
  } catch (e) {
    if (!(e instanceof SyncError)) return fail(res, e);
    console.error("poll departments:", e.code, e.message);
    return res.status(502).json({ error: e.code });
  }
};
