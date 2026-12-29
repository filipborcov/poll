(function () {
  const DEVICE_KEY = "team-rank-poll-device";
  const LOCAL_KEY = "team-rank-poll-local-votes";

  function getDeviceId() {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = "d_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem(DEVICE_KEY, id); } catch (_) {}
    }
    return id;
  }

  function localGet() {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]"); } catch (_) { return []; }
  }
  function localAdd(vote) {
    try {
      const arr = localGet();
      arr.push(vote);
      localStorage.setItem(LOCAL_KEY, JSON.stringify(arr));
    } catch (_) {}
  }
  function localClear() {
    try { localStorage.removeItem(LOCAL_KEY); } catch (_) {}
  }

  // Ballot encoding in the shared store (field "r"):
  // memberIndex is the position in POLL_CONFIG.ROSTER (js/people.js), which never changes.
  //   board ballots: "v2:" + "memberIndex=score" pairs, e.g. "v2:3=87,14=12" (score 0..100)
  //   old list ballots: "memberIndex,memberIndex,..." best first (score = place percentile)
  function compact(scored) {
    const members = window.POLL_CONFIG.ROSTER;
    const parts = scored
      .map((x) => [members.indexOf(x.name), Math.round(Math.max(0, Math.min(100, x.score)))])
      .filter(([i]) => i >= 0)
      .map(([i, sc]) => i + "=" + sc);
    return parts.length ? "v2:" + parts.join(",") : "";
  }

  function expand(row) {
    const teamId = row.t || row.team_id;
    const members = window.POLL_CONFIG.ROSTER;
    let ranking = row.ranking;
    let scores = null;
    if (typeof row.r === "string" && row.r.startsWith("v2:")) {
      scores = {};
      for (const pair of row.r.slice(3).split(",")) {
        const [i, sc] = pair.split("=");
        const name = members[parseInt(i, 10)];
        const v = Number(sc);
        if (name && Number.isFinite(v)) scores[name] = Math.max(0, Math.min(100, v));
      }
      ranking = Object.keys(scores).sort((a, b) => scores[b] - scores[a]);
    } else if (typeof row.r === "string" && row.r.length) {
      if (row._fmt === "names" || row.r.indexOf("||") !== -1) {
        ranking = row.r.split("||").filter(Boolean);
      } else {
        ranking = row.r.split(",").map((x) => members[parseInt(x, 10)]).filter(Boolean);
      }
    }
    return {
      _id: row._id,
      team_id: teamId,
      ranking: ranking || [],
      scores,
      device: row.d || row.device || "",
      name: row.n || row.name || "",
      ts: row.ts || 0,
    };
  }

  async function api(path, opts) {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch (_) {}
    return { res, data };
  }

  // Current list of people (kept in step with ClickUp by the server). If it can't be read,
  // the list built into the page stays.
  async function loadPeople() {
    try {
      const { res, data } = await api("/api/people?_=" + Date.now(), { cache: "no-store" });
      if (res.ok && data && Array.isArray(data.people) && data.people.length) window.POLL_CONFIG.setPeople(data.people);
    } catch (e) {
      console.warn("people load failed", e);
    }
  }

  // Admin: the Teamsite Pro tags the categories come from: {loaded, tags: [{tag, dept, n, group}]}.
  async function peopleTags() {
    const { res, data } = await api("/api/people?tags=1", { cache: "no-store", headers: adminHeaders() });
    if (!res.ok || !data) throw new Error((data && data.error) || "api " + res.status);
    return data;
  }

  // One shared /api/votes request per moment: the home page needs both the
  // status pill and "your votes", which used to be two separate database reads.
  let votesReq = null; // { at, promise }
  function fetchVotes(force) {
    if (!force && votesReq && Date.now() - votesReq.at < 2000) return votesReq.promise;
    const url = "/api/votes?device=" + encodeURIComponent(getDeviceId()) + "&_=" + Date.now();
    const promise = (async () => {
      let last;
      for (let i = 0; i < 2; i++) {
        try {
          const { res, data } = await api(url, { cache: "no-store", headers: adminHeaders() });
          if (res.ok && data && Array.isArray(data.votes)) return data;
          last = new Error((data && data.error) || "api " + res.status);
        } catch (e) {
          last = e;
        }
        await new Promise((r) => setTimeout(r, 800));
      }
      throw last;
    })();
    votesReq = { at: Date.now(), promise };
    promise.catch(() => { if (votesReq && votesReq.promise === promise) votesReq = null; });
    return promise;
  }

  let ballotCounts = null; // {team: ballots}, as counted by the server
  async function loadVotes(force) {
    try {
      const data = await fetchVotes(force);
      ballotCounts = data.counts || null;
      return data.votes.map(expand);
    } catch (e) {
      console.warn("api load failed", e);
      return localGet();
    }
  }

  async function load() {
    const votes = await loadVotes();
    const devices = {};
    for (const v of votes) {
      if (v.device && v.team_id) devices[v.device + ":" + v.team_id] = { ts: v.ts, name: v.name };
    }
    return { votes, devices, meta: {} };
  }

  // Polls this device has voted in, from the server ("mine").
  async function mineSet() {
    try {
      const data = await fetchVotes();
      return new Set(data.mine || []);
    } catch (_) {
      return new Set();
    }
  }

  async function hasVoted(teamId) {
    return (await mineSet()).has(teamId);
  }

  // scored: [{name, score}] from the board.
  function addVote(teamId, scored) {
    return sendBallot(teamId, compact(scored));
  }

  // Version 2 ballots, see api/_score2.js for the format.
  // scored: [{name, a, b}], each score 0..10 or null.
  function addPeople2(scored) {
    const v = (x) => (x == null ? "" : x);
    const parts = scored
      .filter((x) => x.a != null || x.b != null)
      .map((x) => [window.POLL_CONFIG.ROSTER.indexOf(x.name), v(x.a) + "/" + v(x.b)])
      .filter(([i]) => i >= 0)
      .map((p) => p.join("="));
    return sendBallot("people2", parts.length ? "p2:" + parts.join(",") : "");
  }
  // scored: [{id, a}]
  function addDepts2(scored) {
    const parts = scored.filter((x) => x.a != null).map((x) => encodeURIComponent(x.id) + "=" + x.a);
    return sendBallot("depts2", "d2:" + parts.join(","));
  }

  async function sendBallot(teamId, r) {
    const device = getDeviceId();
    if ((await mineSet()).has(teamId)) {
      const e = new Error(I18N.t("errAlreadyDevice"));
      e.code = "ALREADY";
      throw e;
    }
    if (!r) throw new Error(I18N.t("errEmpty"));

    const { res, data } = await api("/api/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        team_id: teamId,
        r: r,
        device: device,
      }),
    });

    if (res.status === 403 && data && (data.error === "not_joined" || data.error === "not_started")) {
      const e = new Error(I18N.t(data.error === "not_joined" ? "errNotJoined" : "errNotStarted"));
      e.code = data.error;
      throw e;
    }
    if (res.status === 409) {
      const e = new Error(I18N.t("errAlreadyDevice"));
      e.code = "ALREADY";
      throw e;
    }
    if (!res.ok) {
      throw new Error((data && data.message) || (data && data.error) || I18N.t("errSave", { s: res.status }));
    }
    const { login } = (await fetchVotes().catch(() => null)) || {};
    votesReq = null; // next read must include this vote

    // With the ClickUp login no copy of the ballot stays in the browser either.
    if (login !== "clickup") localAdd({
      team_id: teamId,
      r: r,
      device: device,
      ts: Date.now(),
    });
    return data;
  }

  async function votedIds() {
    const device = getDeviceId();
    const ids = {};
    // Local copies too (only those newer than the last reset): a read served a moment
    // before our own write might not show it yet.
    let resetAt = 0;
    let login = "nick";
    try { ({ reset_at: resetAt, login } = await fetchVotes()); } catch (_) {}
    resetAt = resetAt || 0;
    for (const tid of await mineSet()) ids[tid] = true;
    if (login === "clickup") return ids; // someone else may have voted in this browser: only the server knows
    for (const v of localGet().filter((x) => (x.ts || 0) > resetAt)) {
      if (v.device === device) ids[v.team_id] = true;
    }
    return ids;
  }

  // Score of one ballot for a person, 0..100:
  //   board ballots carry the score directly (height on the board: top = 100, bottom = 0);
  //   old list ballots use the place as a percentile: 1st = 100, last = 0, a one-person ballot = 100.
  // People a voter left in "no idea" aren't on that ballot, so a person's poll score
  // averages only the ballots that rated them.
  async function pollScores(teamId, allVotes) {
    const team = (window.POLL_CONFIG.TEAMS || {})[teamId];
    if (!team) return { ranked: [], vote_count: 0, name: "", member_count: 0 };
    const active = new Set(team.members);
    const members = window.POLL_CONFIG.ROSTER; // people who left still hold their place in old ballots
    const sum = Object.fromEntries(members.map((m) => [m, 0]));
    const cnt = Object.fromEntries(members.map((m) => [m, 0]));
    let voteCount = 0;
    for (const vote of allVotes || (await loadVotes())) {
      if (vote.team_id !== teamId) continue;
      if (vote.scores) {
        const names = Object.keys(vote.scores).filter((name) => name in sum);
        if (!names.length) continue;
        voteCount++;
        names.forEach((name) => {
          sum[name] += vote.scores[name];
          cnt[name] += 1;
        });
        continue;
      }
      const ranking = (vote.ranking || []).filter((name) => name in sum);
      if (!ranking.length) continue;
      voteCount++;
      const k = ranking.length;
      ranking.forEach((name, pos) => {
        sum[name] += k === 1 ? 100 : (100 * (k - 1 - pos)) / (k - 1);
        cnt[name] += 1;
      });
    }
    const ranked = members
      .filter((name) => active.has(name))
      .map((name) => ({ name, votes: cnt[name], score: cnt[name] ? sum[name] / cnt[name] : null }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.votes - a.votes || a.name.localeCompare(b.name));
    ranked.forEach((item, i) => (item.place = i + 1));
    return { ranked, vote_count: ballotCounts ? ballotCounts[teamId] || 0 : voteCount, name: team.name, member_count: team.members.length };
  }

  // Admin key comes from the admin page URL (#/admin?key=...), never from this file.
  // The server checks it (and the admin IP list, if set) on every admin request.
  // It is kept for this tab only (sessionStorage), so the admin can go to the waiting room.
  const ADMIN_KEY = "poll_admin_key";
  let adminKey = "";
  try { adminKey = sessionStorage.getItem(ADMIN_KEY) || ""; } catch (_) {}
  function keepAdminKey() {
    try { adminKey ? sessionStorage.setItem(ADMIN_KEY, adminKey) : sessionStorage.removeItem(ADMIN_KEY); } catch (_) {}
  }
  // "Open as participant": this tab shows what everyone else sees, although the browser is signed in as the admin.
  const PARTICIPANT_KEY = "poll_as_participant";
  let participant = false;
  try { participant = sessionStorage.getItem(PARTICIPANT_KEY) === "1"; } catch (_) {}
  function asParticipant(on) {
    participant = on;
    try { on ? sessionStorage.setItem(PARTICIPANT_KEY, "1") : sessionStorage.removeItem(PARTICIPANT_KEY); } catch (_) {}
  }
  function adminHeaders() {
    if (participant) return { "X-As-Participant": "1" };
    return adminKey ? { "X-Admin-Key": adminKey } : {};
  }

  // Without a key the server looks at the ClickUp sign-in (an HttpOnly cookie, which this page can't see).
  async function isAdmin(key) {
    adminKey = key || "";
    try {
      const { res, data } = await api("/api/admin?_=" + Date.now(), { cache: "no-store", headers: adminHeaders() });
      const ok = !!(res.ok && data && data.ok);
      if (!ok) adminKey = "";
      keepAdminKey();
      votesReq = null; // admin sees all ballots: drop a cached device-only read
      return ok;
    } catch (_) {
      adminKey = "";
      keepAdminKey();
      return false;
    }
  }

  async function adminSignOut() {
    adminKey = "";
    keepAdminKey();
    votesReq = null;
    const { res } = await api("/api/admin", { method: "POST" });
    if (!res.ok) throw new Error("api " + res.status);
  }

  // ---- Waiting room ----
  async function room() {
    const url = "/api/room?device=" + encodeURIComponent(getDeviceId()) + "&_=" + Date.now();
    const { res, data } = await api(url, { cache: "no-store", headers: adminHeaders() });
    if (!res.ok || !data || !data.state) throw new Error((data && data.message) || "api " + res.status);
    return data;
  }

  async function roomAction(action, extra) {
    const { res, data } = await api("/api/room", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, adminHeaders()),
      body: JSON.stringify(Object.assign({ action, device: getDeviceId() }, extra || {})),
    });
    if (!res.ok) {
      const e = new Error((data && data.message) || (data && data.error) || "api " + res.status);
      e.code = data && data.error;
      throw e;
    }
    votesReq = null;
    return data;
  }

  async function resetAll() {
    const { res, data } = await api("/api/reset", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, adminHeaders()),
      body: "{}",
    });
    if (!res.ok) throw new Error((data && data.error) || I18N.t("resetFailed"));
    votesReq = null;
    localClear();
  }

  // Version 2: departments to vote on, and the admin's results.
  async function getV2(query) {
    const { res, data } = await api("/api/v2?" + query + "&_=" + Date.now(), { cache: "no-store", headers: adminHeaders() });
    if (!res.ok || !data) throw new Error((data && data.message) || (data && data.error) || "api " + res.status);
    return data;
  }
  const departments2 = async () => (await getV2("device=" + encodeURIComponent(getDeviceId()))).departments;
  const results2 = () => getV2("results=1");

  // The org chart as team.site.pro/api/data?_format=json shows it to someone signed in there, copied by hand:
  // {chart: [{id, name, parent_id, description = end product}], people: [{id, name, tags}],
  // assignments: [{department_id, person_id, hours}]}. Only what the poll needs leaves this browser.
  function parseOrgChart(text) {
    let raw = null;
    // The browser may add words of its own around the data.
    try { raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch (_) {}
    if (raw && raw.data && !raw.chart) raw = raw.data;
    if (!raw || ![raw.chart, raw.people, raw.assignments].every(Array.isArray) || !raw.chart.length) return null;
    const plain = (html) =>
      new DOMParser()
        .parseFromString(String(html || "").replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n"), "text/html")
        .body.textContent.trim();
    const hours = (v) => Number((String(v == null ? "" : v).replace(",", ".").match(/-?\d+(\.\d+)?/) || [0])[0]);
    // Someone can be there twice: a card added by hand (it has the departments) and one from ClickUp, whose
    // numeric id the poll knows. Count both as the ClickUp one, by email or, failing that, by a name used once.
    const fromClickUp = raw.people.filter((p) => /^\d+$/.test(String(p.id)));
    const key = (v) => String(v || "").trim().toLowerCase();
    const realId = {};
    for (const p of raw.people) {
      realId[p.id] = String(p.id);
      if (fromClickUp.includes(p)) continue;
      const same = (f) => (key(p[f]) ? fromClickUp.filter((o) => key(o[f]) === key(p[f])) : []);
      const hit = [same("email"), same("field_Email"), same("name")].find((l) => l.length === 1);
      if (hit) realId[p.id] = String(hit[0].id);
    }
    const list = (tags) => (Array.isArray(tags) ? tags : String(tags || "").split(/[,;]/));
    const teamTags = {}; // person id -> tags set on them inside a department
    const of = {}; // person id -> department id -> hours; someone may be in a department twice, in two roles
    for (const a of raw.assignments) {
      const id = realId[a.person_id];
      if (!id) continue;
      (teamTags[id] = teamTags[id] || []).push(...list(a.tags));
      const mine = (of[id] = of[id] || {});
      mine[a.department_id] = (mine[a.department_id] || 0) + hours(a.hours);
    }
    return {
      teams: raw.chart.map((d) => ({ id: d.id, name: d.name, parentId: d.parent_id, vep: plain(d.description) })),
      members: raw.people.filter((p) => realId[p.id] === String(p.id)).map((p) => ({
        id: p.id,
        name: p.name,
        tags: raw.people.filter((o) => realId[o.id] === String(p.id)).flatMap((o) => list(o.tags)),
        teamTags: teamTags[p.id] || [],
        teams: Object.entries(of[p.id] || {}).map(([id, h]) => ({ id, hours: h })),
      })),
    };
  }

  // Departments from Teamsite Pro: the saved ones, or, with a workload given, loaded again and saved with it.
  // chart = the result of parseOrgChart, saved instead of asking Teamsite Pro, or {clear: true} to remove them.
  async function departments(min, chart) {
    const { res, data } = await api("/api/departments", {
      cache: "no-store",
      headers: Object.assign({ "Content-Type": "application/json" }, adminHeaders()),
      ...(min == null ? {} : { method: "POST", body: JSON.stringify({ min, ...chart }) }),
    });
    if (!res.ok || !data) {
      const e = new Error((data && data.error) || "api " + res.status);
      e.code = data && data.error;
      e.detail = data && data.detail;
      throw e;
    }
    return data;
  }

  async function totalBallots(allVotes) {
    const teams = window.POLL_CONFIG.TEAMS || {};
    if (ballotCounts) return Object.keys(teams).reduce((a, id) => a + (ballotCounts[id] || 0), 0);
    return (allVotes || (await loadVotes())).filter((v) => v.team_id in teams).length;
  }

  function exportJSON() {
    return JSON.stringify({ votes: localGet() }, null, 2);
  }
  async function importJSON() { return 0; }

  async function ping() {
    try {
      const data = await fetchVotes();
      return { ok: true, mode: "api", count: data.count || 0 };
    } catch (e) {
      return { ok: false, mode: "down", error: String(e.message || e) };
    }
  }

  window.PollStore = {
    loadPeople, peopleTags, room, roomAction, getAdminKey: () => adminKey, adminSignOut, asParticipant, isParticipantTab: () => participant,
    load, loadVotes, hasVoted, votedIds, isAdmin, addVote, addPeople2, addDepts2, departments2, results2, pollScores, resetAll, departments, parseOrgChart,
    exportJSON, importJSON, totalBallots, getDeviceId, ping,
    getMode: () => "api",
    cacheGet: () => ({ votes: localGet() }),
  };
})();
