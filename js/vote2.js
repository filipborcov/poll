(function () {
  // Version 2 of the poll: stage 1 rates people (two scores 0..10), stage 2 rates departments (one score).
  // A slider that hasn't been touched is "not rated"; it is never counted as a number.
  const DRAFT = "poll_v2_draft_";
  const STAGES = ["people2", "depts2"];
  const GROUPS = ["m", "t", "p"]; // managers, technical, part-time

  window.initVote2 = function ({ root, esc, avatar, showFlash, pushFlash, route, watchRoom, adminBarHtml }) {
    const t = I18N.t;
    const cfg = window.POLL_CONFIG;

    // Unsent scores survive a reload or a language switch: {order: [key], rows: {key: {a, b, skip}}}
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

    function stepper(current) {
      return `<ol class="stages">${[1, 2]
        .map(
          (n) => `<li class="${n < current ? "past" : n === current ? "now" : ""}" ${n === current ? 'aria-current="step"' : ""}>
            <b>${n < current ? "✓" : n}</b><span><small>${t("stageN", { n })}</small>${t("stage" + n)}</span></li>`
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

    async function renderVoting(room) {
      const voted = await PollStore.votedIds();
      if (!voted.people2) return renderPeople(room);
      if (!voted.depts2) return renderDepartments(room);
      renderDone(room);
    }

    async function renderPeople(room) {
      await PollStore.loadPeople();
      const people = cfg.PEOPLE2.map((p) => p.name);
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
          ${[1, 2].map((n) => `<span><b>${t("s" + n)}</b><small>${t("s" + n + "Desc")}</small></span>`).join("")}<span class="rate-skip">${t("dontKnow")}</span></div>`,
        group: (name) => groupOf[name],
        row: (name, d) => `
          <div class="rate-who">${avatar(name)}<strong>${esc(name)}</strong></div>
          ${slider("a", t("s1"), d.a)}${slider("b", t("s2"), d.b)}
          <label class="skip" title="${t("dontKnow")}"><input type="checkbox" data-skip ${d.skip ? "checked" : ""}><span>${t("dontKnow")}</span></label>`,
        send: (rows) => PollStore.addPeople2(rows.map((x) => ({ name: x.key, a: x.a, b: x.b }))),
      });
    }

    async function renderDepartments(room) {
      const list = await PollStore.departments2();
      if (!list.length) return renderWait(room);
      const byId = Object.fromEntries(list.map((d) => [d.id, d]));
      const draft = readDraft("depts2");
      draft.order = list.map((d) => d.id);
      renderStage(room, 2, {
        draft,
        fields: ["a"],
        head: "",
        row: (id, d) => {
          const dep = byId[id];
          return `<div class="rate-dept"><h2>${esc(dep.name)}</h2>
              ${dep.vep ? `<p>${esc(dep.vep)}</p>` : ""}</div>
            ${slider("a", dep.name, d.a)}`;
        },
        send: (rows) => PollStore.addDepts2(rows.map((x) => ({ id: x.key, a: x.a }))),
      });
    }

    function renderStage(room, n, { draft, fields, head, row, send, group }) {
      const team = STAGES[n - 1];
      const of = (key) => draft.rows[key] || (draft.rows[key] = {});
      // What counts: nothing for a person marked "don't know".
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
        ${stepper(n)}
        <p class="subtitle rate-hint">${t(n === 1 ? "p2Hint" : "d2Hint")}</p>
        <div class="rate rate-${n}" style="--rows:${draft.order.length + GROUPS.filter((g) => group && draft.order.some((k) => group(k) === g)).length}">${head}
          ${draft.order.map((key, i) => `${heading(i)}<div class="rate-row ${of(key).skip ? "skipped" : ""}" data-i="${i}">${row(key, of(key))}</div>`).join("")}
        </div>
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}
        <div class="rate-foot">
          <span class="pill" id="rate-count"></span>
          <span class="pill live" id="live-count"></span>
          <button type="button" class="btn primary" id="rate-submit">${t(n === 1 ? "next2" : "finish")}</button>
        </div>`;

      const list = root.querySelector(".rate");
      const count = () => {
        const all = rows();
        document.getElementById("rate-count").textContent = t("rated", { a: all.filter((x) => full(x) || x.skip).length, b: all.length });
      };
      const live = (r) => {
        const el = document.getElementById("live-count");
        if (el) el.textContent = t("votedOf", { a: r.voted[team] || 0, b: r.total });
      };
      count();
      live(room);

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
        if (!all.some((x) => fields.some((f) => x[f] != null))) return showFlashTop(t(n === 1 ? "need1" : "need1d"));
        const left = all.filter((x) => !x.skip && !full(x)).length;
        if (left && !confirm(t("leftOut", { n: left }))) return;
        btn.disabled = true;
        btn.textContent = t("saving");
        try {
          await send(all);
          try { sessionStorage.removeItem(DRAFT + team); } catch (_) {}
        } catch (e) {
          if (e.code !== "ALREADY") {
            btn.disabled = false;
            btn.textContent = t(n === 1 ? "next2" : "finish");
            return showFlashTop(e.message || t("saveFailed"));
          }
          pushFlash(e.message, "warning");
        }
        await route();
        window.scrollTo(0, 0);
      });
      watchRoom(room, live, 3000);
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
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;
      watchRoom(room, null, 3000);
    }

    function renderDone(room) {
      document.title = cfg.TITLE;
      const line = (r) => t("doneAll", { a: r.done_all, b: r.total });
      root.innerHTML = `
        <div id="flash" class="flash-wrap"></div>
        ${stepper(3)}
        <header class="hero"><h1>${t("done2")}</h1><p class="subtitle">${t("waitOthers")}</p>
          <p style="margin-top:12px"><span class="pill live" id="done-all">${line(room)}</span></p></header>
        ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;
      watchRoom(room, (next) => {
        const el = document.getElementById("done-all");
        if (el) el.textContent = line(next);
      }, 3000);
    }

    // ---------- Results ----------
    const num = (v, digits) => (v == null ? "—" : v.toLocaleString(I18N.getLang(), { maximumFractionDigits: digits }));

    function resultsHtml(res) {
      const cell = (s) => `<td>${num(s.score, 2)}<small>${I18N.votes(s.votes)}</small></td>`;
      const parts = (s3) => s3.parts.map((x) => `<small>${esc(x.name)}: ${num(x.score, 2)} · ${t("depHours", { n: num(x.hours, 2) })}</small>`).join("");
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
            <tbody>${res.people
              .map(
                (p, i) => `<tr class="${i < 3 && p.total != null ? "top top" + (i + 1) : ""}">
                <td class="pl">${i + 1}</td>
                <td class="l"><span class="who">${avatar(p.name)}<span>${esc(p.name)}<small>${t("group_" + p.group)}</small></span></span></td>
                ${cell(p.s1)}${cell(p.s2)}<td>${num(p.s3.score, 2)}${parts(p.s3)}</td>
                <td class="tot">${num(p.total, 1)}</td></tr>`
              )
              .join("")}</tbody>
          </table></div>
          ${res.unmatched.length ? `<p class="muted r2-info">${t("r2Unmatched", { names: esc(res.unmatched.join(", ")) })}</p>` : ""}
        </section>
        <section class="result-card">
          <div class="result-head"><h2>${t("r2Depts")}</h2><span class="pill">${I18N.votes(res.ballots.depts2)}</span></div>
          ${
            res.departments.length
              ? `<ol class="results-list">${res.departments
                  .map(
                    (d, i) => `<li class="result-row"><span class="r-place">${i + 1}</span><span class="r-name">${esc(d.name)}</span>
                    <span class="r-pts"><strong>${num(d.score, 2)}</strong> <small>· ${I18N.votes(d.votes)}</small></span>
                    <div class="r-bar-wrap"><div class="r-bar" style="width:${(d.score || 0) * 10}%"></div></div></li>`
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

    function initGroups(box, tags) {
      const paint = () => {
        const n = (g) => cfg.PEOPLE2.filter((p) => p.group === g).length;
        box.querySelector("[data-counts]").textContent = GROUPS.map((g) => `${t("group_" + g)}: ${n(g)}`).join(" · ");
      };
      const list = cfg.PEOPLE2.slice().sort((a, b) => a.name.localeCompare(b.name));
      box.innerHTML = `
        <strong>${t("groupsTitle")}</strong>
        <p class="muted">${t("groupsDesc")}</p>
        <p class="group-counts" data-counts></p>
        ${tagsHtml(tags)}
        <div class="group-list">${list
          .map(
            (p) => `<label><span class="who">${avatar(p.name)}<span>${esc(p.name)}</span></span>
              <select data-idx="${p.idx}">${GROUPS.map((g) => `<option value="${g}" ${p.group === g ? "selected" : ""}>${t("group_" + g)}</option>`).join("")}</select></label>`
          )
          .join("")}</div>`;
      box.addEventListener("change", async (e) => {
        const p = cfg.PEOPLE2.find((x) => x.idx === Number(e.target.dataset.idx));
        if (!p) return;
        const group = e.target.value;
        e.target.disabled = true;
        try {
          await PollStore.setGroup(p.idx, group);
          p.group = group;
          paint();
        } catch (err) {
          e.target.value = p.group;
          showFlashTop(t("saveFailed") + ": " + esc(err.message));
        }
        e.target.disabled = false;
      });
      paint();
    }

    return { renderVoting, resultsHtml, clearDrafts, initGroups };
  };
})();
