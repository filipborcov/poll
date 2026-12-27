// Who works part-time, by the tags on people's cards in Teamsite Pro (team.site.pro, the org chart app).
// GET /api/team/members -> {data: {members: [{id, tags: [text]}]}}; a numeric id is the ClickUp user id.
// Tags set on a person inside one department are not in that answer, only the tags of the person.
// Vercel env: TEAMSITE_API_TOKEN = the read-only token set on team.site.pro as SITEPRO_TEAM_API_TOKEN.
const API_URL = process.env.TEAMSITE_API_URL || "https://team.site.pro/api/team/members";

// Tags are typed by hand: "part-time", "Part time", "parttime", "парт-тайм", "неполный день", "полставки"...
const PART_TIME = /part[\s_-]*time|парт[\s_-]*тайм|неполн|полставк/i;

async function partTimeIds() {
  // A redirect would lead to the sign-in page, so it is not followed.
  const r = await fetch(API_URL, {
    headers: { Authorization: "Bearer " + process.env.TEAMSITE_API_TOKEN, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error("Teamsite Pro " + r.status);
  const members = ((await r.json()).data || {}).members;
  // An empty or tagless answer must not bring everyone back.
  if (!Array.isArray(members) || !members.some((m) => Array.isArray(m.tags))) {
    throw new Error("Teamsite Pro answered without people or tags");
  }
  return partTimeOf(members);
}

function partTimeOf(members) {
  return members
    .filter((m) => (m.tags || []).some((t) => PART_TIME.test(String(t))))
    .map((m) => Number(m.id))
    .filter(Number.isFinite);
}

module.exports = { partTimeIds, partTimeOf };
