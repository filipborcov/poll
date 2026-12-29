(function () {
  // Version 2 of the poll: stage 1 rates people (two scores 0..10), stage 2 rates departments (one score).
  // A slider that hasn't been touched is "not rated"; it is never counted as a number.
  const DRAFT = "poll_v2_draft_";
  const STAGES = ["people2", "depts2"];
  const GROUPS = ["m", "t", "p"]; // managers, technical, part-time

  window.initVote2 = function ({ root, esc, avatar, showFlash, pushFlash, route, watchRoom, adminBarHtml, rosterHtml, updateRoster }) {
    const t = I18N.t;
    const cfg = window.POLL_CONFIG;

    // Unsent scores survive a reload or a language switch: {order: [key], rows: {key: {a, b, skip}}}.
    // people2 also has next: true while the voter is in stage 2. Nothing is sent until they finish there,
    // so they can go back and forth between the stages.
    function readDraft(stage) {
      try {
        const d = JSON.parse(sessionStorage.getItem(DRAFT + stage));
        if (d && Array.isArray(d.order) && d.rows) return d;
      } catch (_) {}
      return { order: [], rows: {} };
    }
    function saveDraft(stage, d) {
      try { sessionStorage.setItem(DRAFT + stage, JSON.stringify(d)); } catch (_) {}
    }
    function clearDrafts() {
      try { STAGES.forEach((s) => sessionStorage.removeItem(DRAFT + s)); } catch (_) {}
    }

    // go = the other stage can be opened by a click on it.
    function stepper(current, go) {
      return `<ol class="stages">${[1, 2]
        .map(
          (n) => `<li class="${n < current ? "past" : n === current ? "now" : ""}" ${n === current ? 'aria-current="step"' : ""}>
            ${go && n !== current ? '<button type="button" data-go>' : "<div>"}<b>${n < current ? "✓" : n}</b><span><small>${t("stageN", { n })}</small>${t("stage" + n)}</span>${go && n !== current ? "</button>" : "</div>"}</li>`
        )
        .join("")}</ol>`;
    }

    // The higher the score, the greener: red up to 5, then orange and yellow, green from 9.
    const COLORS = ["#b91c1c", "#c41f1f", "#cf2222", "#dc2626", "#e03322", "#e5451c", "#ea6a0c", "#e0a106", "#96b512", "#3f9b2f", "#15803d"];
    const look = (v) => `--fill:${v == null ? 0 : v * 10}%;--score:${v == null ? "var(--silver)" : COLORS[v]}`;

    const slider = (field, label, v) => `
      <div class="score ${v == null ? "unset" : ""}"><span class="score-label">${label}</span>
        <input type="range" min="0" max="10" step="1" data-field="${field}" value="${v == null ? 5 : v}" style="${look(v)}" aria-label="${esc(label)}">
        <output>${v == null ? "–" : v}</output></div>`;

    const skipBox = (label, d) =>
      `<label class="skip" title="${label}"><input type="checkbox" data-skip ${d.skip ? "checked" : ""}><span>${label}</span></label>`;

    async function renderVoting(room) {
      const voted = await PollStore.votedIds();
      if (!voted.people2 && !readDraft("people2").next) return renderPeople(room);
      if (!voted.depts2) return renderDepartments(room, voted.people2);
      renderDone(room);
    }

    const isSelf = (room, name) => room.login === "clickup" && name === room.me.nick;

    async function renderPeople(room) {
      await PollStore.loadPeople();
      // Signed in through ClickUp we know who this is: nobody rates themselves (the server refuses it too).
      const people = cfg.PEOPLE2.map((p) => p.name).filter((name) => !isSelf(room, name));
      const groupOf = Object.fromEntries(cfg.PEOPLE2.map((p) => [p.name, p.group]));
      const draft = readDraft("people2");
      // Shuffled once, so nobody gets an edge from their place in the list.
      const fresh = people.filter((p) => !draft.order.includes(p));
      for (let i = fresh.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
      }
      draft.order = draft.order.filter((p) => people.includes(p)).concat(fresh);
      draft.order = GROUPS.flatMap((g) => draft.order.filter((p) => groupOf[p] === g));
      saveDraft("people2", draft);
      renderStage(room, 1, {
        draft,
        fields: ["a", "b"],
        head: `<div class="rate-head" aria-hidden="true"><span>${t("person")}</span>
          ${[1, 2].map((n) => `<span><b>${t("s" + n)}</b><small>${t("s" + n + "Desc")}</small></span>`).join("")}<span class="rate-skip"><b>${t("dontKnow1")}</b><small>${t("dontKnow2")}</small></span></div>`,
        group: (name) => groupOf[name],
        row: (name, d) => `
          <div class="rate-who">${avatar(name)}<strong>${esc(name)}</strong></div>
          ${slider("a", t("s1"), d.a)}${slider("b", t("s2"), d.b)}
          ${skipBox(t("dontKnow"), d)}`,
        send: async (rows) => {
          if ((await PollStore.departments2()).length) return saveDraft("people2", { ...draft, next: true });
          // No departments in this vote: this is all there is to send.
          await sendPeople(rows);
          clearDrafts();
        },
      });
    }

    const sendPeople = (rows) => PollStore.addPeople2(rows.map((x) => ({ name: x.key, a: x.a, b: x.b })));

    // sent = the scores for people are already on the server, so there is no way back to them
    async function renderDepartments(room, sent) {
      const list = await PollStore.departments2();
      const back = () => saveDraft("people2", { ...readDraft("people2"), next: false });
      if (!list.length && !sent) {
        back();
        return renderPeople(room);
      }
      if (!list.length) return renderWait(room);
      const byId = Object.fromEntries(list.map((d) => [d.id, d]));
      const draft = readDraft("depts2");
      draft.order = list.map((d) => d.id);
      renderStage(room, 2, {
        draft,
        fields: ["a"],
        back: sent ? null : back,
        head: `<div class="rate-head" aria-hidden="true"><span>${t("department")}</span><span></span>
          <span class="rate-skip"><b>${t("dontKnow1")}</b><small>${t("dontKnowDept2")}</small></span></div>`,
        row: (id, d) => {
          const dep = byId[id];
          return `<div class="rate-dept"><h2>${esc(dep.name)}</h2>
              ${dep.vep ? `<p>${esc(dep.vep)}</p>` : ""}</div>
            ${slider("a", dep.name, d.a)}${skipBox(t("dontKnowDept"), d)}`;
        },
        send: async (rows) => {
          if (!sent) {
            await PollStore.loadPeople(); // a ballot stores the positions in today's list
            const p = readDraft("people2");
            await sendPeople(p.order.filter((key) => p.rows[key] && !p.rows[key].skip && !isSelf(room, key)).map((key) => ({ key, ...p.rows[key] }))).catch((e) => {
              if (e.code !== "ALREADY") throw e; // sent before, only the departments failed then
            });
          }
          await PollStore.addDepts2(rows.map((x) => ({ id: x.key, a: x.a })));
          clearDrafts();
        },
      });
    }

    function renderStage(room, n, { draft, fields, head, row, send, group, back }) {
      const team = STAGES[n - 1];
      const of = (key) => draft.rows[key] || (draft.rows[key] = {});
      // What counts: nothing for a person or department marked "don't know".
      const rows = () => draft.order.map((key) => ({ key, ...(of(key).skip ? { skip: true } : of(key)) }));
      // A heading before the first person of each category.
      const heading = (i) => {
        const g = group && group(draft.order[i]);
        if (!g || (i && group(draft.order[i - 1]) === g)) return "";
        return `<h2 class="rate-group">${t("group_" + g)}<span>${draft.order.filter((k) => group(k) === g).length}</span></h2>`;
      };
      const full = (x) => fields.every((f) => x[f] != null);

      document.title = t("stage" + n) + " — " + cfg.TITLE;
      root.innerHTML = `
        <div id="flash" class="flash-wrap"></div>
        ${stepper(n, n === 1 || back)}
        <p class="subtitle rate-hint">${t(n === 1 ? "p2Hint" : "d2Hint")}</p>
        <div class="rate rate-${n}">${head}
          ${draft.order.map((key, i) => `${heading(i)}<div class="rate-row ${of(key).skip ? "skipped" : ""}" data-i="${i}">${row(key, of(key))}</div>`).join("")}
        </div>
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}
        <div class="rate-foot">
          <span class="pill" id="rate-count"></span>
          ${back ? `<button type="button" class="btn secondary" id="rate-back">${t("back")}</button>` : ""}
          <button type="button" class="btn primary" id="rate-submit">${t(n === 1 ? "next2" : "finish")}</button>
        </div>`;

      const list = root.querySelector(".rate");
      const count = () => {
        const all = rows();
        document.getElementById("rate-count").textContent = t("rated", { a: all.filter((x) => full(x) || x.skip).length, b: all.length });
      };
      count();

      const setScore = (input) => {
        const d = of(draft.order[input.closest(".rate-row").dataset.i]);
        if (d.skip) return;
        const v = Number(input.value);
        d[input.dataset.field] = v;
        input.style.cssText = look(v);
        input.parentElement.classList.remove("unset");
        input.parentElement.querySelector("output").textContent = v;
        saveDraft(team, draft);
        count();
      };
      list.addEventListener("input", (e) => {
        if (e.target.matches("[data-field]")) setScore(e.target);
      });
      // A click on the middle of an untouched slider is a 5, though the value doesn't change.
      list.addEventListener("click", (e) => {
        if (e.target.matches("input[data-field]")) setScore(e.target);
      });
      list.addEventListener("change", (e) => {
        if (!e.target.matches("[data-skip]")) return;
        const el = e.target.closest(".rate-row");
        of(draft.order[el.dataset.i]).skip = e.target.checked;
        el.classList.toggle("skipped", e.target.checked);
        disableSkipped(el);
        saveDraft(team, draft);
        count();
      });
      const disableSkipped = (el) => el.querySelectorAll("[data-field]").forEach((x) => (x.disabled = el.classList.contains("skipped")));
      list.querySelectorAll(".rate-row").forEach(disableSkipped);

      const btn = document.getElementById("rate-submit");
      btn.addEventListener("click", async () => {
        const all = rows();
        const none = n === 2 && all.every((x) => x.skip); // knowing no department is an answer too
        if (!none && !all.some((x) => fields.some((f) => x[f] != null))) return showFlashTop(t(n === 1 ? "need1" : "need1d"));
        const left = all.filter((x) => !x.skip && !full(x)).length;
        if (left && !confirm(t("leftOut", { n: left }))) return;
        btn.disabled = true;
        btn.textContent = t("saving");
        try {
          await send(all);
        } catch (e) {
          if (e.code !== "ALREADY") {
            btn.disabled = false;
            btn.textContent = t(n === 1 ? "next2" : "finish");
            return showFlashTop(e.message || t("saveFailed"));
          }
          clearDrafts();
          pushFlash(e.message, "warning");
        }
        await route();
        window.scrollTo(0, 0);
      });
      const goBack = async () => {
        back();
        await route();
        window.scrollTo(0, 0);
      };
      const step = root.querySelector("[data-go]");
      if (step) step.addEventListener("click", () => (n === 1 ? btn.click() : goBack()));
      if (back) document.getElementById("rate-back").addEventListener("click", goBack);
      watchRoom(room, null, 3000);
    }

    function showFlashTop(msg) {
      showFlash(msg, "error");
      window.scrollTo(0, 0);
    }

    // Voting was started without departments: stage 2 opens when the admin loads them and starts again.
    function renderWait(room) {
      document.title = cfg.TITLE;
      root.innerHTML = `
        <div id="flash" class="flash-wrap"></div>
        ${stepper(2)}
        <header class="hero"><h1>${t("wait2")}</h1><p class="subtitle">${t("wait2Desc")}</p></header>
        <div id="roster">${rosterHtml(room)}</div>
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;
      watchRoom(room, updateRoster, 3000);
    }

    function renderDone(room) {
      document.title = cfg.TITLE;
      const line = (r) => t("doneAll", { a: r.done_all, b: r.total });
      root.innerHTML = `
        <div id="flash" class="flash-wrap"></div>
        ${stepper(3)}
        <header class="hero"><h1>${t("done2")}</h1><p class="subtitle">${t("waitOthers")}</p>
          <p style="margin-top:12px"><span class="pill live" id="done-all">${line(room)}</span></p></header>
        <div id="roster">${rosterHtml(room)}</div>
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;
      watchRoom(room, (next) => {
        const el = document.getElementById("done-all");
        if (el) el.textContent = line(next);
        updateRoster(next);
      }, 3000);
    }

    // ---------- Results ----------
    const num = (v, digits) => (v == null ? "—" : v.toLocaleString(I18N.getLang(), { maximumFractionDigits: digits }));

    // Who works in the department and how many hours, as in Teamsite Pro. The name shows on hover.
    const teamHtml = (people) =>
      people.length
        ? `<ul class="r-team">${people
            .map((x) => `<li title="${esc(x.name)}" aria-label="${esc(x.name)}">${avatar(x.name)}${x.hours == null ? "" : `<b>${t("depHours", { n: num(x.hours, 2) })}</b>`}</li>`)
            .join("")}</ul>`
        : "";

    // The department scores as a link that opens Teamsite Pro, which asks there whether to import them. Its format:
    // base64url of {v: 1, title, ratings: [{id, name, score: 0..10, votes}]}. Only averages, nothing about who voted.
    // Everything is after the "#", so neither server sees it in its logs. No rated department: no link.
    function exportUrl(departments) {
      const ratings = departments
        .filter((d) => d.score != null)
        .map((d) => ({ id: d.id, name: d.name, score: Math.round(d.score * 100) / 100, votes: d.votes }));
      if (!ratings.length) return "";
      const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, title: cfg.TITLE, ratings }));
      const data = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
      return "https://team.site.pro/#/?ratings=" + data.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    function resultsHtml(res) {
      const exportTo = exportUrl(res.departments);
      const cell = (s) => `<td>${num(s.score, 2)}${s.votes ? `<small>${I18N.votes(s.votes)}</small>` : ""}</td>`; // nobody rated: only the dash
      const parts = (s3) => s3.parts.map((x) => `<small>${esc(x.name)}: ${num(x.score, 2)} · ${t("depHours", { n: num(x.hours, 2) })}</small>`).join("");
      // A total without all three scores says which ones it is made of.
      const madeOf = (p) => {
        const have = [p.s1, p.s2, p.s3].flatMap((s, i) => (s.score == null ? [] : [i + 1]));
        return have.length && have.length < 3 ? `<small class="partial">${t("r2Partial", { cols: have.join(" × ") })}</small>` : "";
      };
      // Each category has its own heading and its own places from 1; the list comes sorted by total.
      const groupRows = (g, people) =>
        people.length
          ? `<tbody data-group="${g}"><tr class="grp"><th colspan="6" scope="rowgroup">${t("group_" + g)}<small>${people.length}</small></th></tr>${people
              .map(
                (p, i) => `<tr class="${i < 3 && p.total != null ? "top top" + (i + 1) : ""}">
                <td class="pl">${i + 1}</td>
                <td class="l"><span class="who">${avatar(p.name)}<span>${esc(p.name)}</span></span></td>
                ${cell(p.s1)}${cell(p.s2)}<td>${num(p.s3.score, 2)}${parts(p.s3)}</td>
                <td class="tot">${num(p.total, 1)}${madeOf(p)}</td></tr>`
              )
              .join("")}</tbody>`
          : "";
      return `
        <section class="result-card summary-card">
          <div class="result-head"><h2>${t("r2Title")}</h2><span class="pill">${t("r2Scale")}</span></div>
          <p class="muted r2-info">${t("r2Info")}</p>
          ${res.departments.length && !res.hours ? `<div class="note-banner">${t("r2NoHours")}</div>` : ""}
          <div class="table-wrap"><table class="summary summary2">
            <thead><tr><th>#</th><th class="l">${t("person")}</th>
              <th>1. ${t("s1")}<br><small>${I18N.votes(res.ballots.people2)}</small></th>
              <th>2. ${t("s2")}<br><small>${I18N.votes(res.ballots.people2)}</small></th>
              <th>3. ${t("s3")}<br><small>${I18N.votes(res.ballots.depts2)}</small></th>
              <th>${t("total")}<br><small>1 × 2 × 3</small></th></tr></thead>
            ${GROUPS.map((g) => groupRows(g, res.people.filter((p) => p.group === g))).join("")}
          </table></div>
          ${res.unmatched.length ? `<p class="muted r2-info">${t("r2Unmatched", { names: esc(res.unmatched.join(", ")) })}</p>` : ""}
        </section>
        <section class="result-card">
          <div class="result-head"><h2>${t("r2Depts")}</h2><span class="pill">${I18N.votes(res.ballots.depts2)}</span></div>
          ${exportTo ? `<div class="export"><a class="btn primary" id="btn-export" href="${exportTo}" target="_blank" rel="noopener">${t("expBtn")}</a><p class="muted">${t("expDesc")}</p></div>` : ""}
          ${
            res.departments.length
              ? `<ol class="results-list">${res.departments
                  .map(
                    (d, i) => `<li class="result-row"><span class="r-place">${i + 1}</span><span class="r-name">${esc(d.name)}</span>
                    <span class="r-pts"><strong>${num(d.score, 2)}</strong>${d.votes ? ` <small>· ${I18N.votes(d.votes)}</small>` : ""}</span>
                    <div class="r-bar-wrap"><div class="r-bar" style="width:${(d.score || 0) * 10}%"></div></div>${teamHtml(d.people)}</li>`
                  )
                  .join("")}</ol>`
              : `<p class="empty">${t("noVotesYet")}</p>`
          }
        </section>`;
    }

    // ---------- Categories (admin) ----------
    // tags = PollStore.peopleTags(), or null when they could not be read
    function tagsHtml(tags) {
      if (!tags) return "";
      if (!tags.loaded) return `<p class="group-tags warn">${t("tagsNever")}</p>`;
      const rows = tags.tags.map(
        (x) => `<li class="${x.group ? "used" : ""}"><b>${esc(x.tag)}</b>${x.dept ? " " + t("tagsDept") : ""}: ${x.n}, ${x.group ? t("group_" + x.group) : t("tagsUnused")}</li>`
      );
      return `<div class="group-tags"><span>${rows.length ? t("tagsFound") : t("tagsNone")}</span><ul>${rows.join("")}</ul></div>
        ${tags.tags.some((x) => x.group === "m") ? "" : `<p class="group-tags warn">${t("tagsNoManager")}</p>`}`;
    }

    // Read only: the categories are set by the tags in Teamsite Pro.
    function groupsHtml(tags) {
      const names = (g) => cfg.PEOPLE2.filter((p) => p.group === g).map((p) => p.name).sort((a, b) => a.localeCompare(b));
      return `
        <strong>${t("groupsTitle")}</strong>
        <p class="muted">${t("groupsDesc")}</p>
        <div class="group-list">${GROUPS.map((g) => `<div><b>${t("group_" + g)}: ${names(g).length}</b><p>${esc(names(g).join(", ")) || "—"}</p></div>`).join("")}</div>
        ${tagsHtml(tags)}`;
    }

    return { renderVoting, resultsHtml, clearDrafts, groupsHtml };
  };
})();
