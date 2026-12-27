// People's tags in Teamsite Pro (team.site.pro, the org chart app) and the category they give in version 2.
// GET /api/team/members -> {data: {members: [{id, tags: [text]}]}}; a numeric id is the ClickUp user id.
// Tags set on a person inside one department are not in that answer, only in the data the admin loads by hand
// (parseOrgChart in js/storage.js), as teamTags.
// Vercel env: TEAMSITE_API_TOKEN = the read-only token set on team.site.pro as SITEPRO_TEAM_API_TOKEN.
const API_URL = process.env.TEAMSITE_API_URL || "https://team.site.pro/api/team/members";

// Tags are typed by hand: "part-time", "Part time", "parttime", "парт-тайм", "неполный день", "полставки"...
const PART_TIME = /part[\s_-]*time|парт[\s_-]*тайм|неполн|полставк/i;
// The whole tag, so that "account manager" is not one.
const MANAGER = /^#?(managers?|менеджеры?)$/i;

async function fetchMembers() {
  // A redirect would lead to the sign-in page, so it is not followed.
  const r = await fetch(API_URL, {
    headers: { Authorization: "Bearer " + process.env.TEAMSITE_API_TOKEN, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error("Teamsite Pro " + r.status);
  const members = ((await r.json()).data || {}).members;
  // An empty or tagless answer must not clear everyone's category.
  if (!Array.isArray(members) || !members.some((m) => Array.isArray(m.tags))) {
    throw new Error("Teamsite Pro answered without people or tags");
  }
  return members;
}

const clean = (tags) => [
  ...new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean)),
];

// members -> {ClickUp id: {card: [tags of the person], dept: [tags inside a department]}}, only those with tags.
// people = [{cu, name}] of the poll; a card without a ClickUp id counts by the exact name.
// before = the tags saved last: they keep the department tags when the answer has none.
function tagsOf(members, people, before = {}) {
  const ids = new Set(people.map((p) => String(p.cu)));
  const byName = new Map(people.map((p) => [p.name, String(p.cu)]));
  const out = {};
  const add = (cu, card, dept) => {
    const old = out[cu] || { card: [], dept: [] };
    out[cu] = { card: clean([...old.card, ...card]), dept: clean([...old.dept, ...dept]) };
  };
  for (const m of members) {
    const cu = ids.has(String(m.id)) ? String(m.id) : byName.get(String(m.name || "").trim());
    if (cu) add(cu, clean(m.tags), clean(m.teamTags));
  }
  if (!members.some((m) => Array.isArray(m.teamTags))) {
    for (const [cu, t] of Object.entries(before)) add(cu, [], t.dept);
  }
  return Object.fromEntries(Object.entries(out).filter(([, t]) => t.card.length || t.dept.length));
}

// What one tag means: "p" part-time, "m" manager, null nothing. A manager of one department is a manager;
// part-time in one department says nothing about the person's whole job.
function groupOfTag(tag, onCard) {
  if (PART_TIME.test(tag)) return onCard ? "p" : null;
  return MANAGER.test(tag) ? "m" : null;
}

// Someone with both tags is part-time. No tag = technical.
function groupOf({ card = [], dept = [] } = {}) {
  const found = [...card.map((t) => groupOfTag(t, true)), ...dept.map((t) => groupOfTag(t, false))];
  return found.includes("p") ? "p" : found.includes("m") ? "m" : "t";
}

// For the admin: [{tag, dept, n, group}], the tags in use with the number of people; dept = set only inside a department.
function summary(list) {
  const rows = new Map();
  const count = (tags, dept, skip = []) => {
    const seen = new Set(skip.map((t) => t.toLowerCase()));
    for (const tag of tags) {
      const low = tag.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      const key = dept + low;
      if (!rows.has(key)) rows.set(key, { tag, dept, n: 0, group: groupOfTag(tag, !dept) });
      rows.get(key).n++;
    }
  };
  for (const { card, dept } of list) {
    count(card, false);
    count(dept, true, card);
  }
  return [...rows.values()].sort((a, b) => !a.group - !b.group || b.n - a.n || a.tag.localeCompare(b.tag));
}

module.exports = { fetchMembers, tagsOf, groupOf, summary };
