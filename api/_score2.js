// Version 2 of the poll: how the ballots become results. Pure functions, no database.
//
// Ballots:
//   people2  "p2:" + "index=a/b" pairs: a = works at full capacity, b = helps others, 0..10 each.
//            Either may be empty (not rated); a person nobody rated isn't on the ballot at all.
//   depts2   "d2:" + "id=score" pairs, the department id is URI-encoded. No pairs = the voter knows none of them.
//
// With the ClickUp login a people ballot (of either version) is stored as one row per rated person (splitPeople), each with a weight:
// 2 when voter and person are in the same category, otherwise 1 (see vote.js). Without that login it is always 1.
//
// Results per person: s1 and s2 are averages by that weight, (10·2 + 4·1) / 3 = 8; s3 is the average score of the person's departments,
// weighted by the person's hours there; total = s1 * s2 * s3. A missing score is left out:
// 8 and 8 without s3 give 64, a lone 9 stays 9. A real 0 is a score and makes the total 0.
const PEOPLE_BALLOT = /^p2:\d{1,3}=(?:(?:10|\d)\/(?:10|\d)?|\/(?:10|\d))(?:,\d{1,3}=(?:(?:10|\d)\/(?:10|\d)?|\/(?:10|\d)))*$/;
const DEPTS_BALLOT = /^d2:(?:[\w.!~*'()%-]+=(?:10|\d)(?:,[\w.!~*'()%-]+=(?:10|\d))*)?$/;

// "k=v,k=v" -> Map. A key written twice counts once.
const pairs = (r) => new Map(r.slice(3).split(",").filter(Boolean).map((p) => p.split("=")));

function deptIds(r) {
  try {
    return [...pairs(r).keys()].map(decodeURIComponent);
  } catch (_) {
    return null;
  }
}

// "p2:3=7/8,5=/2" -> [{idx: 3, r: "p2:3=7/8"}, {idx: 5, r: "p2:5=/2"}]
const splitPeople = (r) => [...pairs(r)].map(([idx, s]) => ({ idx: Number(idx), r: `${r.slice(0, 3)}${idx}=${s}` }));

function tally() {
  const m = new Map();
  return {
    add(k, v, w = 1) {
      const x = m.get(k) || { sum: 0, weight: 0, votes: 0 };
      x.sum += Number(v) * w;
      x.weight += w;
      x.votes++;
      m.set(k, x);
    },
    get(k) {
      const x = m.get(k);
      return x ? { score: x.sum / x.weight, votes: x.votes } : { score: null, votes: 0 };
    },
  };
}

// people: [{idx, cu, name, gone, group}]; departments: [{id, name, parent, vep, people: [{id, name, hours}]}];
// votes: [{team, r, w}]; ballots: {people2, depts2} = how many people voted
function results(people, departments, votes, ballots) {
  const t1 = tally(), t2 = tally(), td = tally();
  for (const v of votes) {
    if (v.team === "people2" && PEOPLE_BALLOT.test(v.r)) {
      for (const [idx, s] of pairs(v.r)) {
        const [a, b] = s.split("/");
        if (a !== "") t1.add(Number(idx), a, Number(v.w) || 1);
        if (b !== "") t2.add(Number(idx), b, Number(v.w) || 1);
      }
    } else if (v.team === "depts2" && DEPTS_BALLOT.test(v.r)) {
      for (const [id, s] of pairs(v.r)) td.add(decodeURIComponent(id), s);
    }
  }

  const active = people.filter((p) => !p.gone);
  const byCu = new Map(active.map((p) => [Number(p.cu), p]));
  const byName = new Map(active.map((p) => [p.name, p]));
  const parts = new Map(active.map((p) => [p, []]));
  const unmatched = new Set();
  const team = new Map(); // department -> its people with their hours there, most hours first
  for (const d of departments) {
    team.set(d, []);
    for (const x of d.people) {
      const p = byCu.get(Number(x.id)) || byName.get(x.name);
      team.get(d).push({ name: p ? p.name : x.name, hours: x.hours });
      if (!p) unmatched.add(x.name);
      else parts.get(p).push({ name: d.name, hours: x.hours, score: td.get(d.id).score });
    }
  }

  const rows = active.map((p) => {
    const s1 = t1.get(Number(p.idx)), s2 = t2.get(Number(p.idx));
    // Departments nobody scored, or where the person has no hours, carry no weight.
    const counted = parts.get(p).filter((x) => x.score != null && x.hours > 0);
    const hours = counted.reduce((a, x) => a + x.hours, 0);
    const s3 = { score: hours ? counted.reduce((a, x) => a + x.score * x.hours, 0) / hours : null, parts: counted };
    const have = [s1.score, s2.score, s3.score].filter((x) => x != null);
    return { name: p.name, group: p.group, s1, s2, s3, total: have.length ? have.reduce((a, x) => a * x, 1) : null };
  });
  rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.name.localeCompare(b.name));
  return {
    people: rows,
    departments: departments
      .map((d) => ({ id: d.id, name: d.name, parent: d.parent, ...td.get(d.id), people: team.get(d).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name)) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name)),
    ballots,
    unmatched: [...unmatched].sort(),
  };
}

module.exports = { PEOPLE_BALLOT, DEPTS_BALLOT, deptIds, splitPeople, results };
