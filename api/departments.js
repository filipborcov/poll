// Departments from Teamsite Pro (the org chart app), with their people and hours, read over MCP. Admin only.
// GET  /api/departments -> {departments: [{id, name, parent, vep, hours, people: [{id, name, hours}]}], min, at}, as saved last
// POST /api/departments {min} -> fetches them again from Teamsite Pro, saves them, and answers the same.
//   min = the workload picked on the slider: the departments in use are those with hours >= min (0 = all).
//   All departments are saved, so the slider can also be moved back.
//
// Teamsite Pro's data comes through the Site.pro admin MCP server (Streamable HTTP), tool list_team_members:
// {members: [{id, name, teams: [{id, hours?}]}], teams: [{id, name, parentId, vep?}]}. Without "hours" in the answer
// the hours here are null: the departments are shown, but can't be filtered by workload.
// vep = the department's valuable end product, a text. A numeric person id is the ClickUp user id.
//
// Vercel env: TEAMSITE_MCP_TOKEN (sent as a Bearer token), TEAMSITE_MCP_URL (optional, another address).
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { db, getMeta, cors, body, fail } = require("./_db");
const { isAdmin, clientIp } = require("./_admin");

const TIMEOUT_MS = 8000;
const TOOL = "list_team_members";
const MCP_URL = process.env.TEAMSITE_MCP_URL || "https://site.pro/admin-mcp";

// Shown to the admin as a translated message; the details only go to the server log.
class SyncError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

async function fetchOrgChart() {
  const token = process.env.TEAMSITE_MCP_TOKEN;
  if (!token) throw new SyncError("not_configured");
  const client = new Client({ name: "poll", version: "1.0.0" });
  let result;
  try {
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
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
  if (!data || !Array.isArray(data.members) || !Array.isArray(data.teams) || !data.teams.length) {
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
const clean = (s, max = 80) => String(s || "").trim().slice(0, max);

// Only ids, names, hours and end products are kept; emails, phones and the rest of the answer are dropped.
function build(data, min) {
  const hasHours = data.members.some((m) => (m.teams || []).some((x) => "hours" in x));
  const departments = data.teams
    .filter((d) => d && d.id != null && clean(d.name))
    .map((d) => ({ id: String(d.id), name: clean(d.name), parent: d.parentId == null ? "" : String(d.parentId), vep: clean(d.vep, 1000), hours: hasHours ? 0 : null, people: [] }));
  const byId = new Map(departments.map((d) => [d.id, d]));
  for (const m of data.members) {
    for (const x of m.teams || []) {
      const dep = byId.get(String(x.id));
      if (!dep || !clean(m.name)) continue;
      const hours = hasHours ? hoursOf(x.hours) : null;
      dep.people.push({ id: String(m.id), name: clean(m.name), hours });
      if (hasHours) dep.hours = round(dep.hours + hours);
    }
  }
  return { departments, min: hasHours ? min : 0, at: Date.now() };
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
      return res.status(200).json(JSON.parse(await getMeta(c, "departments", '{"departments":[],"min":0,"at":0}')));
    }
    const saved = build(await fetchOrgChart(), Math.max(0, Number(body(req).min) || 0));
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
