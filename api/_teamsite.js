// The Site.pro employee directory: departments and people of Teamsite Pro (team.site.pro), served by the Site.pro admin API.
// GET /api/team-members/ -> {ok: true, data: {members: [{id, name, tags: [text], teams: [{id, hours?}]}],
// teams: [{id, name, parentId, vep?}]}} or {ok: false, error}, the latter also with HTTP 200.
// "hours" and "vep" are not in the API description yet, so either may be missing.
//
// Vercel env: TEAMSITE_API_TOKEN = a Site.pro admin API key (spak_...). It can also write in Site.pro, so it stays on the
// server and must never be logged or sent to a browser. TEAMSITE_API_URL (optional) = another address with the same answer.
const API_URL = process.env.TEAMSITE_API_URL || "https://eusite.site.pro/api/team-members/";

// code is shown to the admin as a translated message; other details only go to the server log.
class SyncError extends Error {
  constructor(code, detail, forAdmin) {
    super(detail || code);
    this.code = code;
    if (forAdmin) this.detail = detail; // the service's own words, shown with the message
  }
}

async function fetchDirectory(timeout) {
  const token = process.env.TEAMSITE_API_TOKEN;
  if (!token) throw new SyncError("not_configured");
  let r;
  try {
    // A redirect would lead to a sign-in page, so it is not followed.
    r = await fetch(API_URL, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    // Not the message: for a key with a line break in it, that would quote the key.
    throw new SyncError("unreachable", (e && e.name) || "fetch failed");
  }
  if (r.status === 401 || r.status === 403) throw new SyncError("unauthorized", "HTTP " + r.status);
  const answer = await r.json().catch(() => null);
  if (answer && answer.ok === false) {
    const error = String(answer.error || "").split(token).join("***").slice(0, 200);
    // "Team directory ..." = our key is fine, but Site.pro itself could not get the data from team.site.pro.
    const code = /^team directory/i.test(error) ? "directory" : /login|auth|key|permission|forbidden|denied/i.test(error) ? "unauthorized" : "bad_answer";
    throw new SyncError(code, error, true);
  }
  if (!r.ok) throw new SyncError("unreachable", "HTTP " + r.status);
  return checked(answer && answer.data);
}

function checked(data) {
  // An empty answer must not wipe the departments saved before.
  if (!data || !Array.isArray(data.members) || !Array.isArray(data.teams) || !data.teams.length) {
    throw new SyncError("bad_answer", "not an org chart");
  }
  return data;
}

// A person added to Teamsite Pro by hand has an id of their own instead of the ClickUp one. Their ClickUp id is found by the
// name: as in the departments saved before (a file load links people by email), or as in the poll. A name used twice is skipped.
// people = [{cu, name}] of the poll; departments = those saved before.
function withClickUpIds(members, people, departments = []) {
  const known = new Set(people.map((p) => String(p.cu)));
  const key = (s) => String(s || "").trim().toLowerCase();
  const ids = new Map();
  const add = (name, id) => ids.set(key(name), (ids.get(key(name)) || new Set()).add(String(id)));
  for (const p of people) add(p.name, p.cu);
  for (const d of departments) for (const p of d.people) if (known.has(String(p.id))) add(p.name, p.id);
  const uses = new Map();
  for (const m of members) uses.set(key(m.name), (uses.get(key(m.name)) || 0) + 1);
  return members.map((m) => {
    const found = ids.get(key(m.name));
    return known.has(String(m.id)) || !found || found.size > 1 || uses.get(key(m.name)) > 1 ? m : { ...m, id: [...found][0] };
  });
}

module.exports = { SyncError, fetchDirectory, checked, withClickUpIds };
