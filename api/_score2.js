// Version 2 of the poll: how the ballots become results. Pure functions, no database.
//
// Ballots:
//   people2  "p2:" + "index=a/b" pairs: a = works at full capacity, b = helps others, 0..10 each.
//            Either may be empty (not rated); a person nobody rated isn't on the ballot at all.
//   depts2   "d2:" + "id=score" pairs, the department id is URI-encoded. No pairs = the voter knows none of them.
//
// Results per person: s1 and s2 are plain averages; s3 is the average score of the person's departments,
// weighted by the person's hours there; total = s1 * s2 * s3. A missing score makes the total missing too.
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

function tally() {
  const m = new Map();
  return {
    add(k, v) {
      const x = m.get(k) || { sum: 0, votes: 0 };
      x.sum += Number(v);
      x.votes++;
      m.set(k, x);
    },
    get(k) {
      const x = m.get(k);
      return x ? { score: x.sum / x.votes, votes: x.votes } : { score: null, votes: 0 };
    },
  };
}

// people: [{idx, cu, name, gone, group}]; departments: [{id, name, parent, vep, people: [{id, name, hours}]}];
// votes: [{team, r}]
function results(people, departments, votes) {
  const t1 = tally(), t2 = tally(), td = tally();
  const ballots = { people2: 0, depts2: 0 };
  for (const v of votes) {
    if (v.team === "people2" && PEOPLE_BALLOT.test(v.r)) {
      ballots.people2++;
      for (const [idx, s] of pairs(v.r)) {
        const [a, b] = s.split("/");
        if (a !== "") t1.add(Number(idx), a);
        if (b !== "") t2.add(Number(idx), b);
      }
    } else if (v.team === "depts2" && DEPTS_BALLOT.test(v.r)) {
      ballots.depts2++;
      for (const [id, s] of pairs(v.r)) td.add(decodeURIComponent(id), s);
    }
  }

  const active = people.filter((p) => !p.gone);
  const byCu = new Map(active.map((p) => [Number(p.cu), p]));
  const byName = new Map(active.map((p) => [p.name, p]));
  const parts = new Map(active.map((p) => [p, []]));
  const unmatched = new Set();
  for (const d of departments) {
    for (const x of d.people) {
      const p = byCu.get(Number(x.id)) || byName.get(x.name);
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
    const all = [s1.score, s2.score, s3.score];
    return { name: p.name, group: p.group, s1, s2, s3, total: all.includes(null) ? null : all[0] * all[1] * all[2] };
  });
  rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.name.localeCompare(b.name));
  return {
    people: rows,
    departments: departments
      .map((d) => ({ id: d.id, name: d.name, parent: d.parent, ...td.get(d.id) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name)),
    ballots,
    unmatched: [...unmatched].sort(),
  };
}

module.exports = { PEOPLE_BALLOT, DEPTS_BALLOT, deptIds, results };
