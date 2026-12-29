(function () {
  const cfg = window.POLL_CONFIG;
  const root = document.getElementById("app");
  const t = I18N.t;

  // Avatar: photo from cfg.AVATARS if set, otherwise initials on a brand colour picked from the name.
  const AVATAR_COLORS = ["#EB1E2A", "#F26518", "#2196F3", "#489335", "#5833A4", "#D24B69", "#F68C14", "#7A4CD6", "#85001D", "#61B9FF"];
  function initialsAvatar(name) {
    const initials = name.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).map((w) => w[0] || "").slice(0, 2).join("").toUpperCase() || "?";
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return `<span class="avatar" style="background:${AVATAR_COLORS[h % AVATAR_COLORS.length]}">${initials}</span>`;
  }
  function avatar(name) {
    const src = (cfg.AVATARS || {})[name];
    const fallback = initialsAvatar(name);
    if (!src) return fallback;
    // If the photo can't load, swap in the initials circle.
    return `<img class="avatar" src="${src}" alt="" draggable="false" loading="lazy" referrerpolicy="no-referrer" data-fallback="${encodeURIComponent(fallback)}" onerror="this.outerHTML=decodeURIComponent(this.dataset.fallback)">`;
  }
  let currentBoard = null; // { teamId, api } while the voting board is shown

  function takeFlash() {
    try {
      const raw = sessionStorage.getItem("poll_flash");
      if (!raw) return null;
      sessionStorage.removeItem("poll_flash");
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function pushFlash(msg, cat) {
    try {
      sessionStorage.setItem("poll_flash", JSON.stringify({ msg: msg, cat: cat || "success" }));
    } catch (_) {}
  }

  function showFlash(msg, cat) {
    const el = document.getElementById("flash");
    if (!el) return;
    el.innerHTML = `<div class="flash flash-${cat || "success"}">${msg}</div>`;
    setTimeout(() => {
      if (el) el.innerHTML = "";
    }, 5000);
  }

  function applyPendingFlash() {
    const f = takeFlash();
    if (f) showFlash(f.msg, f.cat);
  }

  let pendingRestore = null;

  // Language switcher, fixed at the top of the page. Switching keeps board placements.
  function renderLangSwitch() {
    let bar = document.getElementById("lang-switch");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "lang-switch";
      bar.className = "lang-switch";
      const page = document.querySelector(".page") || document.body;
      page.insertBefore(bar, page.firstChild);
      bar.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-lang]");
        if (!b) return;
        const snap = currentBoard && document.getElementById("board") ? { teamId: currentBoard.teamId, cards: currentBoard.api.snapshot() } : null;
        if (!I18N.setLang(b.getAttribute("data-lang"))) return;
        pendingRestore = snap;
        renderLangSwitch();
        route();
      });
    }
    bar.innerHTML = I18N.LANGS.map(
      ([code, label, full]) =>
        `<button type="button" data-lang="${code}" title="${full}" class="${code === I18N.getLang() ? "active" : ""}">${label}</button>`
    ).join("");
  }

  // The admin's way back from the room or the vote, always in sight at the top.
  function showAdminLink(on) {
    const old = document.getElementById("admin-link");
    if (old) old.remove();
    if (on) document.getElementById("lang-switch").insertAdjacentHTML("afterbegin", `<a id="admin-link" href="#/admin">${t("adminPage")}</a>`);
  }

  async function route() {
    currentBoard = null;
    stopLive();
    document.body.classList.remove("vote-mode");
    const hash = location.hash.slice(1) || "/";
    const [path, qs] = hash.split("?");
    const params = new URLSearchParams(qs || "");
    if (params.get("as") === "participant") {
      PollStore.asParticipant(true);
      history.replaceState(null, "", "#/");
    }
    showAdminLink(false);
    try {
      if (path.startsWith("/vote/") || path === "/admin") await PollStore.loadPeople();
      if (path === "/" || path === "") await renderHome();
      else if (path.startsWith("/vote/")) await renderVote(path.split("/")[2]);
      else if (path === "/login-test") renderLoginTest(params);
      else if (path === "/admin") await renderAdmin(params.get("key") || "");
      else await renderHome();
      applyPendingFlash();
      // Back from ClickUp without getting in: say why, once.
      const why = params.get("login");
      if (why) {
        history.replaceState(null, "", "#/");
        if (["off", "agree", "expired", "denied", "not_member", "failed", "not_admin", "admin_ip", "closed"].includes(why)) showFlash(t("login_" + why), "error");
      }
    } catch (e) {
      root.innerHTML = `<div class="hero"><h1>${t("error")}</h1><p class="subtitle">${e.message}</p>
        <a class="back" href="#/">${t("home")}</a></div>`;
    }
  }

  // ---------- Waiting room ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const NICK_KEY = "poll_nick";
  const LOADING = `<p style="color:#595959;text-align:center;padding:3rem">${t("loading")}</p>`;

  // Live updates: poll the room every few seconds while a page is open (Vercel functions
  // can't hold websockets; a short poll is simple and fast enough for a team-sized room).
  let liveGen = 0;
  let liveTimer = 0;
  function stopLive() {
    liveGen++;
    clearTimeout(liveTimer);
  }
  // A tab in the background still checks in every 20 s, so the room keeps showing it
  // (the server drops people it hasn't heard from for a minute). Coming back checks at once.
  const HIDDEN_MS = 20000;
  let liveNow = null;
  function live(fn, ms) {
    stopLive();
    const gen = liveGen;
    let last = 0;
    let busy = false;
    const tick = async () => {
      if (gen !== liveGen || busy) return;
      busy = true;
      clearTimeout(liveTimer);
      if (!document.hidden || Date.now() - last >= HIDDEN_MS) {
        last = Date.now();
        try {
          await fn();
        } catch (e) {
          console.warn("room poll", e);
        }
      }
      busy = false;
      if (gen === liveGen) liveTimer = setTimeout(tick, ms);
    };
    liveNow = tick;
    liveTimer = setTimeout(tick, ms);
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && liveNow) liveNow();
  });

  const modeOf = (room) => (!room.me ? `join ${room.login} ${room.state}` : room.state === "voting" ? `voting ${room.version} ${room.round}` : room.finished ? "finished" : room.state);

  // Re-render when the room moves to another stage (e.g. the admin started the vote).
  function watchRoom(room, onSame, ms) {
    const mode = modeOf(room);
    live(async () => {
      const next = await PollStore.room();
      if (modeOf(next) !== mode) {
        if ((mode === "waiting" || mode === "finished") && next.state === "voting") pushFlash(t("votingOpen"), "success");
        return route();
      }
      if (onSame) onSame(next);
    }, ms);
  }

  function chipsHtml(room) {
    if (!room.participants.length) return `<p class="room-empty">${t("roomEmpty")}</p>`;
    return room.participants
      .map(
        (p) => `<span class="chip ${p.me ? "me" : ""}">${avatar(p.nick)}<span class="chip-name">${esc(p.nick)}</span>${
          p.me ? `<small>(${t("you")})</small>` : ""
        }${p.group ? `<small>${t("group_" + p.group)}</small>` : ""}${room.admin ? `<button type="button" class="chip-x" data-kick="${esc(p.nick)}" title="${t("kick")}" aria-label="${t("kick")}">×</button>` : ""}</span>`
      )
      .join("");
  }

  // While voting: who has already voted and who hasn't. Never how.
  function rosterHtml(room) {
    const list = room.roster || [];
    if (!list.length) return "";
    const chip = (p) => `<span class="chip ${p.me ? "me" : ""} ${p.done ? "voted" : ""}">${avatar(p.nick)}<span class="chip-name">${esc(p.nick)}</span>${
      p.me ? `<small>(${t("you")})</small>` : ""
    }${p.group ? `<small>${t("group_" + p.group)}</small>` : ""}${p.done ? `<b aria-hidden="true">✓</b>` : ""}</span>`;
    const part = (done) => {
      const l = list.filter((p) => p.done === done);
      return l.length ? `<h3>${t(done ? "whoVoted" : "whoNot")}: ${l.length}</h3><div class="room-field">${l.map(chip).join("")}</div>` : "";
    };
    return `<section class="room-card roster">${part(true)}${part(false)}${groupsLine(room)}</section>`;
  }

  // ClickUp login: how many people of each category have voted, per poll.
  function groupsLine(room) {
    if (!room.groups || room.state !== "voting") return "";
    const name = (id) => (id === "people2" ? t("stage1") : id === "depts2" ? t("stage2") : (cfg.TEAMS[id] || {}).name || id);
    return `<div class="group-votes">${Object.keys(room.voted)
      .map((id) => `<p><b>${name(id)}:</b> ${["m", "t", "p"].map((g) => `${t("group_" + g)} ${t("ofN", { a: room.groups[g].voted[id] || 0, b: room.groups[g].total })}`).join(" · ")}</p>`)
      .join("")}</div>`;
  }

  function updateRoster(room) {
    const el = document.getElementById("roster");
    if (!el) return;
    const html = rosterHtml(room);
    if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html;
  }

  // How people enter. ClickUp can be switched on only after a real test sign-in.
  function loginHtml(room) {
    const { configured, tested } = room.clickup || {};
    const open = room.state === "voting";
    const off = (v) => open || (v === "clickup" && room.login !== "clickup" && !(configured && tested));
    const note = open ? "verLocked" : !configured ? "loginNoKeys" : !tested ? "loginNotTested" : "loginReady";
    return `<div class="version-box login-box">
        <strong>${t("loginTitle")}</strong>
        <div class="versions">
          ${["nick", "clickup"].map((v) => `<label><input type="radio" name="login" value="${v}" ${room.login === v ? "checked" : ""} ${off(v) ? "disabled" : ""}><span>${t("loginBy_" + v)}</span></label>`).join("")}
        </div>
        <p class="muted">${t(note)}</p>
        ${configured ? `<a class="btn secondary" href="/api/clickup?start=test">${t("loginTest")}</a>` : ""}
      </div>`;
  }

  async function changeLogin(e) {
    if (!e.target.matches('.login-box [name="login"]')) return;
    try {
      await PollStore.roomAction("login", { login: e.target.value });
    } catch (err) {
      const known = { voting_open: "verLocked", not_tested: "loginNotTested", mixed: "errMixed" }[err.code];
      pushFlash(known ? t(known) : esc(err.message), "error");
    }
    route();
  }
  root.addEventListener("change", changeLogin);

  // Where a test sign-in ends: who ClickUp says you are and your category. Nobody joins the room this way.
  function renderLoginTest(params) {
    const name = params.get("name");
    const group = ["m", "t", "p"].includes(params.get("group")) ? params.get("group") : "t";
    root.innerHTML = `<div class="hero"><h1>${t(name ? "testOk" : "testUnknown")}</h1>
      <p class="subtitle">${name ? `<strong>${esc(name)}</strong>, ${t("group_" + group)}` : t("login_not_member")}</p>
      ${name ? `<p class="subtitle">${t("testNext")}</p>` : ""}
      <a class="back" href="#/admin">${t("toResults")}</a></div>`;
  }

  // Which poll people will get. Can't be changed while voting is open.
  function versionHtml(room) {
    const open = room.state === "voting";
    return `<div class="version-box">
        <strong>${t("verTitle")}</strong>
        <div class="versions">
          ${[1, 2].map((v) => `<label><input type="radio" name="version" value="${v}" ${room.version === v ? "checked" : ""} ${open ? "disabled" : ""}><span>${t("ver" + v)}</span></label>`).join("")}
        </div>
        ${open ? `<p class="muted">${t("verLocked")}</p>` : ""}
      </div>`;
  }

  async function changeVersion(e) {
    if (!e.target.matches('.version-box [name="version"]')) return;
    try {
      await PollStore.roomAction("version", { version: Number(e.target.value) });
    } catch (err) {
      pushFlash(err.code === "voting_open" ? t("verLocked") : err.code === "mixed" ? t("errMixed") : esc(err.message), "error");
    }
    route();
  }
  root.addEventListener("change", changeVersion);

  // A new tab where the admin sees what everyone sees.
  const participantLink = () => `<a class="btn secondary" href="${location.pathname}#/?as=participant" target="_blank" rel="noopener">${t("asParticipant")}</a>`;

  // Next to the admin's own ballot the button says "for everyone": that page has a "Finish voting" of its own.
  const startStopHtml = (room, stop) =>
    room.state === "waiting"
      ? `<button type="button" class="btn primary big" id="btn-start" ${room.total ? "" : "disabled"}>▶ ${t("startBtn")}</button>`
      : `<button type="button" class="btn secondary" id="btn-stop">${t(stop)}</button>`;

  // The same button on top of the admin page, with the number of people it is for.
  const adminTopHtml = (room) =>
    `<div class="room-admin">${startStopHtml(room, "stopBtn")}</div>
      <p class="muted" style="margin-top:14px">${t("roomCount", { n: room.total })}${room.state === "waiting" && !room.total ? `. ${t("startEmpty")}` : ""}</p>`;

  function adminBarHtml(room) {
    if (!room.admin) return "";
    return `${versionHtml(room)}<div class="room-admin">${startStopHtml(room, "stopAllBtn")}<a class="btn secondary" href="#/admin">${t("toResults")}</a>${participantLink()}</div>
      <p class="muted admin-only">${t("adminOnly")}</p>`;
  }

  function roomPanelHtml(room) {
    return `
      <section class="room-card">
        <div class="room-head">
          <h2>${t("roomTitle")}</h2>
          <span class="pill" id="room-count">${t("roomCount", { n: room.total })}</span>
        </div>
        <div class="room-field" id="room-field">${chipsHtml(room)}</div>
        <div id="room-admin">${adminBarHtml(room)}</div>
      </section>`;
  }

  function updateRoomPanel(room) {
    const field = document.getElementById("room-field");
    if (field) {
      const html = chipsHtml(room);
      if (field.dataset.html !== html) field.innerHTML = field.dataset.html = html;
    }
    const cnt = document.getElementById("room-count");
    if (cnt) cnt.textContent = t("roomCount", { n: room.total });
    const adm = document.getElementById("room-admin");
    if (adm) {
      const html = adminBarHtml(room);
      if (adm.dataset.html !== html) adm.innerHTML = adm.dataset.html = html;
    }
  }

  let shownRoom = null; // the last state of the room, for the privacy policy
  function openRules() {
    const room = shownRoom;
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="rules-h">
        <h2 id="rules-h">${t("rulesTitle")}</h2>
        <div class="rules">${t(room && room.login === "clickup" ? "rulesCuHtml" : "rulesHtml")}</div>
        <button type="button" class="btn primary" data-close>${t("close")}</button>
      </div>`;
    const close = () => {
      bg.remove();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => e.key === "Escape" && close();
    bg.addEventListener("click", (e) => {
      if (e.target === bg || e.target.closest("[data-close]")) close();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
    bg.querySelector("[data-close]").focus();
  }

  async function renderHome() {
    document.title = cfg.TITLE;
    root.innerHTML = LOADING;
    const room = await PollStore.room();
    shownRoom = room;
    showAdminLink(room.admin);
    if (!room.me) return room.login === "clickup" ? renderClickupJoin(room) : renderJoin(room);
    if (room.finished) return renderFinished(room);
    if (room.state === "waiting") return renderRoom(room);
    if (room.version === 2) return Vote2.renderVoting(room);
    return renderPolls(room);
  }

  function renderJoin(room) {
    Vote2.clearDrafts(); // not in the room: a new round, or never joined
    if (room.state === "voting") {
      root.innerHTML = `
        <div id="flash" class="flash-wrap"></div>
        <header class="hero"><h1>${cfg.TITLE}</h1></header>
        <div class="join-card"><h2>${t("closedTitle")}</h2><p>${t("closedText")}</p></div>
        ${room.admin ? roomPanelHtml(room) : ""}`;
      return watchRoom(room, updateRoomPanel, room.admin ? 2000 : 5000);
    }
    let saved = "";
    try { saved = localStorage.getItem(NICK_KEY) || ""; } catch (_) {}
    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero">
        <h1>${cfg.TITLE}</h1>
      </header>
      <form class="join-card" id="join-form" novalidate>
        <label class="join-label" for="nick">${t("nickLabel")}</label>
        <input id="nick" class="nick-input" type="text" maxlength="32" autocomplete="nickname" spellcheck="false" value="${esc(saved)}">
        <label class="agree"><input type="checkbox" id="agree"><span>${t("agreeHtml")}</span></label>
        <div class="join-err" id="join-err" role="alert"></div>
        <button type="submit" class="btn primary big join-btn" id="join-btn">${t("enterRoom")}</button>
      </form>
      ${room.admin ? `<p class="admin-note">${t("adminNote")}</p>${roomPanelHtml(room)}` : ""}`;

    const form = document.getElementById("join-form");
    const input = document.getElementById("nick");
    const err = document.getElementById("join-err");
    const btn = document.getElementById("join-btn");
    if (!saved) input.focus();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nick = input.value.replace(/\s+/g, " ").trim();
      err.textContent = "";
      if (!nick || [...nick].length > 32) {
        err.textContent = t("errNick");
        return input.focus();
      }
      if (!document.getElementById("agree").checked) {
        err.textContent = t("errAgree");
        return;
      }
      btn.disabled = true;
      try {
        await PollStore.roomAction("join", { nick, agree: true });
        try { localStorage.setItem(NICK_KEY, nick); } catch (_) {}
        route();
      } catch (e2) {
        btn.disabled = false;
        err.textContent = e2.code === "taken" ? t("errTaken") : e2.code === "nick" ? t("errNick") : e2.code === "closed" ? t("login_closed") : e2.message;
      }
    });
    watchRoom(room, updateRoomPanel, room.admin ? 2000 : 5000);
  }

  // The only way in when the admin has switched on the ClickUp login. ClickUp sends people straight to the room.
  function renderClickupJoin(room) {
    Vote2.clearDrafts();
    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero">
        <h1>${cfg.TITLE}</h1>
      </header>
      <form class="join-card" id="join-form" novalidate>
        ${room.state === "voting" ? `<h2>${t("closedTitle")}</h2><p>${t("closedText")} ${t("closedBack")}</p>` : `<p>${t("cuExplain")}</p>`}
        <label class="agree"><input type="checkbox" id="agree"><span>${t("agreeHtml")}</span></label>
        <div class="join-err" id="join-err" role="alert"></div>
        <button type="submit" class="btn primary big join-btn">${t("cuEnter")}</button>
      </form>
      ${room.admin ? `<p class="admin-note">${t("adminNoteCu")}</p>${roomPanelHtml(room)}` : ""}`;
    document.getElementById("join-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!document.getElementById("agree").checked) {
        document.getElementById("join-err").textContent = t("errAgree");
        return;
      }
      location.href = `/api/clickup?start=${PollStore.isParticipantTab() ? "room" : "join"}&agree=1`;
    });
    watchRoom(room, updateRoomPanel, room.admin ? 2000 : 5000);
  }

  function renderRoom(room) {
    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero">
        <h1>${cfg.TITLE}</h1>
        <p class="subtitle waiting"><span class="pulse"></span>${t("roomWait")}</p>
      </header>
      ${roomPanelHtml(room)}
      <div class="room-foot"><button type="button" class="link-btn" id="btn-leave">${t("leave")}</button></div>`;
    watchRoom(room, updateRoomPanel, 2000);
  }

  // The admin has finished the vote. No results here: only the admin sees them.
  function renderFinished(room) {
    document.title = cfg.TITLE;
    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero finished">
        <h1>${t(room.me.done ? "thanksTitle" : "overTitle")}</h1>
        <p class="subtitle">${t(room.me.done ? "thanksText" : "overText")}</p>
      </header>
      ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;
    watchRoom(room, updateRoomPanel, 3000);
  }

  async function renderPolls(room) {
    const ping = await PollStore.ping();
    const statusHtml = ping.ok
      ? `<span class="pill success">${t("dbOnline", { n: ping.count || 0 })}</span>`
      : `<span class="pill danger">${t("dbDown")}</span>`;

    const entries = Object.entries(cfg.TEAMS);
    const votedFlags = await PollStore.votedIds();
    const doneCount = entries.filter(([tid]) => votedFlags[tid]).length;

    const teamsHtml = entries
      .map(([tid, team], i) => {
        const done = votedFlags[tid];
        return `
        <a class="team-card ${done ? "done" : ""}"
           href="${done ? "#" : `#/vote/${tid}`}">
          <div class="team-badge">${i + 1}</div>
          <div class="team-info">
            <h2>${team.name}</h2>
            <p>${team.desc || t("people", { n: team.members.length })}</p>
            <span class="voted-of" data-voted-of="${tid}">${t("votedOf", { a: room.voted[tid] || 0, b: room.total })}</span>
          </div>
          <div class="team-action">
            ${
              done
                ? `<span class="pill success">${t("voted")}</span>`
                : `<span class="pill">${t("letsVote")}</span>`
            }
          </div>
        </a>`;
      })
      .join("");

    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero">
        <h1>${cfg.TITLE}</h1>
        ${cfg.SUBTITLE ? `<p class="subtitle">${cfg.SUBTITLE}</p>` : ""}
        <div style="margin-top:12px">${statusHtml}
          <span class="pill">${t("yourVotes", { a: doneCount, b: entries.length })}</span>
          <span class="pill live" id="done-all">${t("doneAll", { a: room.done_all, b: room.total })}</span></div>
      </header>
      <section class="teams">${teamsHtml}</section>
      <div id="roster">${doneCount === entries.length ? rosterHtml(room) : ""}</div>
      ${room.admin ? `<div id="room-admin" class="room-admin-wrap">${adminBarHtml(room)}</div>` : ""}`;

    watchRoom(
      room,
      (next) => {
        for (const el of document.querySelectorAll("[data-voted-of]")) {
          el.textContent = t("votedOf", { a: next.voted[el.dataset.votedOf] || 0, b: next.total });
        }
        const d = document.getElementById("done-all");
        if (d) d.textContent = t("doneAll", { a: next.done_all, b: next.total });
        if (doneCount === entries.length) updateRoster(next);
      },
      3000
    );
  }

  let toResults = false; // voting was just finished: the admin page opens at the results

  // Room buttons (delegated, since the room panel is re-rendered by the live updates).
  async function roomClick(e) {
    const rules = e.target.closest("[data-rules]");
    if (rules) {
      e.preventDefault();
      return openRules();
    }
    const el = e.target.closest("#btn-start, #btn-stop, #btn-leave, [data-kick]");
    if (!el || el.disabled) return;
    let action, extra;
    if (el.id === "btn-start") action = "start";
    else if (el.id === "btn-stop") {
      if (!confirm(t("stopConfirm"))) return;
      action = "stop";
    } else if (el.id === "btn-leave") action = "leave";
    else {
      const nick = el.getAttribute("data-kick");
      if (!confirm(t("kickConfirm", { nick }))) return;
      action = "kick";
      extra = { nick };
    }
    el.disabled = true;
    try {
      const room = await PollStore.roomAction(action, extra).catch((err) => {
        if (err.code !== "no_departments" || !confirm(t("startNoDepts"))) throw err;
        return PollStore.roomAction(action, { people_only: true });
      });
      if (action === "kick") {
        el.disabled = false;
        return updateRoomPanel(room);
      }
      if (action === "stop") {
        toResults = true;
        if (!location.hash.startsWith("#/admin")) return void (location.hash = "#/admin"); // hashchange renders it
      }
      route();
    } catch (err) {
      el.disabled = false;
      showFlash(err.code === "no_departments" ? t("errNoDepts") : err.message, "error");
    }
  }
  root.addEventListener("click", roomClick);

  const Vote2 = initVote2({ root, esc, avatar, showFlash, pushFlash, route, watchRoom, adminBarHtml, rosterHtml, updateRoster });


  async function renderVote(teamId) {
    const team = cfg.TEAMS[teamId];
    if (!team) {
      location.hash = "#/";
      return;
    }
    const room = await PollStore.room();
    if (!room.me || room.state !== "voting" || room.version !== 1) {
      location.hash = "#/";
      return;
    }
    if (await PollStore.hasVoted(teamId)) {
      pushFlash(t("alreadyVoted"), "warning");
      location.hash = "#/";
      return;
    }
    // Signed in through ClickUp we know who this is: nobody rates themselves (the server refuses it too).
    const members = team.members.filter((m) => room.login !== "clickup" || m !== room.me.nick);
    document.title = team.name + " — " + cfg.TITLE;
    document.body.classList.add("vote-mode");
    // Shuffle the starting order so nobody gets an edge from position in the "no idea" tray.
    const order = members.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cards = order
      .map(
        (m) => `<div class="board-card" data-name="${encodeURIComponent(m)}">${avatar(m)}<span class="card-name">${m}</span><span class="card-score"></span></div>`
      )
      .join("");

    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero compact vote-head">
        <a class="back" href="#/">${t("back")}</a>
        <h1>${team.name}</h1>
        ${team.desc ? `<p class="subtitle poll-desc">${team.desc}</p>` : ""}
        <p class="subtitle board-hint">${t("boardHint")}</p>
      </header>
      <div class="board" id="board">
        <div class="zone pool" data-zone="none"><span class="zone-label">${t("noIdea")}</span>${cards}</div>
        <div class="zone strip" data-zone="strip">
          <div class="ticks" aria-hidden="true"><span class="tick" style="--k:0"><b>100</b></span><span class="tick" style="--k:1"><b>80</b></span><span class="tick" style="--k:2"><b>60</b></span><span class="tick" style="--k:3"><b>40</b></span><span class="tick" style="--k:4"><b>20</b></span><span class="tick" style="--k:5"><b>0</b></span></div>
          <span class="strip-hint" aria-hidden="true">${t("dragHere")}</span>
        </div>
      </div>
      <div class="actions sticky-actions">
        <span class="pill" id="rank-count">${t("rated", { a: 0, b: members.length })}</span>
        <span class="pill live" id="live-count">${t("votedOf", { a: room.voted[teamId] || 0, b: room.total })}</span>
        <button type="button" class="btn primary" id="submit-btn">${t("submit")}</button>
      </div>`;

    const boardApi = initBoard(document.getElementById("board"), () => {
      document.getElementById("rank-count").textContent = t("rated", { a: boardApi.scores().length, b: members.length });
    });

    if (pendingRestore && pendingRestore.teamId === teamId) boardApi.restore(pendingRestore.cards);
    pendingRestore = null;
    currentBoard = { teamId, api: boardApi };

    live(async () => {
      const next = await PollStore.room();
      const el = document.getElementById("live-count");
      if (el) el.textContent = t("votedOf", { a: next.voted[teamId] || 0, b: next.total });
    }, 3000);

    const btn = document.getElementById("submit-btn");
    btn.addEventListener("click", async () => {
      const scored = boardApi.scores();
      const expected = new Set(members);
      if (!scored.length || scored.some((x) => !expected.has(x.name))) {
        showFlash(t("needOne"), "error");
        return;
      }
      btn.disabled = true;
      btn.textContent = t("saving");
      try {
        await PollStore.addVote(teamId, scored, "");
        pushFlash(t("thanks", { name: team.name }), "success");
        location.hash = "#/";
      } catch (e) {
        btn.disabled = false;
        btn.textContent = t("submit");
        showFlash(e.message || t("saveFailed"), "error");
      }
    });
  }

  const pluralVotes = (n) => I18N.votes(n);

  // ---------- Departments from Teamsite Pro ----------
  // Same slider as "Workload" in Teamsite Pro: hours per department, far left = all departments.
  const WORKLOAD = [0, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 40];

  function departmentsHtml(list, min) {
    const names = Object.fromEntries(list.map((d) => [d.id, d.name]));
    const shown = list.filter((d) => d.hours >= min);
    if (!shown.length) return list.length ? `<p class="empty">${t("depNoneLeft")}</p>` : "";
    return shown
      .map(
        (d) => `<div class="dept">
          <div class="dept-head"><h3>${esc(d.name)}${names[d.parent] ? `<small>${esc(names[d.parent])}</small>` : ""}</h3>${d.hours == null ? "" : `<span class="pill">${t("depHours", { n: d.hours })}</span>`}</div>
          ${d.vep ? `<p class="dept-vep">${esc(d.vep)}</p>` : ""}
          ${
            d.people.length
              ? `<ul>${d.people.map((p) => `<li><span>${esc(p.name)}</span>${p.hours == null ? "" : `<b>${t("depHours", { n: p.hours })}</b>`}</li>`).join("")}</ul>`
              : `<p class="muted">${t("depNobody")}</p>`
          }
        </div>`
      )
      .join("");
  }

  function initDepartments(box, data) {
    const step = Math.max(0, WORKLOAD.indexOf(data.min));
    box.innerHTML = `
      <div class="dept-bar">
        <div class="dept-title"><strong>${t("depTitle")}</strong><p class="muted" data-info></p></div>
        <label class="workload"><span>${t("depWorkload")}</span>
          <input type="range" min="0" max="${WORKLOAD.length - 1}" step="1" value="${step}">
          <output></output></label>
        <button type="button" class="btn primary">${t("depBtn")}</button>
        <button type="button" class="btn secondary dept-reset">${t("depReset")}</button>
      </div>
      <details class="dept-paste" ${data.at ? "" : "open"}>
        <summary>${t("pasteTitle")}</summary>
        <ol>
          <li><a href="https://team.site.pro/api/data?_format=json" target="_blank" rel="noopener">${t("pasteOpen")}</a> ${t("pasteSignIn")}</li>
          <li>${t("pasteCopy")}</li>
          <li>${t("pasteHere")}</li>
        </ol>
        <textarea rows="3" spellcheck="false" placeholder="${t("pastePlaceholder")}" aria-label="${t("pastePlaceholder")}"></textarea>
        <label class="muted">${t("pasteFile")} <input type="file" accept=".json,.txt,application/json,text/plain"></label>
        <p class="paste-err" role="alert"></p>
      </details>
      <div class="dept-list"></div>`;
    const range = box.querySelector(".workload input");
    const btn = box.querySelector("button");
    const reset = box.querySelector(".dept-reset");
    const token = data.token;
    const paint = () => {
      // Without a token there is nothing to load until a file is chosen; after that the button applies the slider.
      const nothing = token === false && !data.departments.length;
      btn.disabled = nothing;
      reset.style.display = data.departments.length ? "" : "none";
      const noHours = data.departments.some((d) => d.hours == null);
      const min = noHours ? 0 : WORKLOAD[range.value];
      range.disabled = noHours;
      const label = min ? t("depFrom", { n: min }) : t("depAll");
      range.style.setProperty("--fill", (100 * range.value) / range.max + "%");
      range.setAttribute("aria-valuetext", label);
      box.querySelector("output").textContent = label;
      box.querySelector(".dept-list").innerHTML = departmentsHtml(data.departments, min);
      box.querySelector("[data-info]").textContent = data.at
        ? t("depInfo", {
            a: data.departments.filter((d) => d.hours >= min).length,
            b: data.departments.length,
            at: new Date(data.at).toLocaleString(I18N.getLang()),
          }) + (noHours ? ". " + t("depNoHours") : min !== data.min ? ". " + t("depPending") : "")
        : t("depNever") + (nothing ? " " + t("depFileFirst") : "");
    };
    range.addEventListener("input", paint);

    // Pasting (or choosing a file) loads at once, no other button to press.
    const area = box.querySelector("textarea");
    const file = box.querySelector("input[type=file]");
    let busy = false;
    const load = async (text) => {
      if (busy) return;
      const err = box.querySelector(".paste-err");
      err.textContent = "";
      if (!text.trim()) return;
      const chart = PollStore.parseOrgChart(text);
      if (!chart) {
        err.textContent = t("pasteBad");
        return;
      }
      busy = true;
      area.disabled = file.disabled = true;
      try {
        const r = await PollStore.departments(WORKLOAD[range.value], chart);
        pushFlash(t("pasteDone", { n: r.departments.length, m: r.managers, p: r.part_time }), "success");
        await route(); // the people's categories on this page may have changed too
      } catch (e) {
        busy = area.disabled = file.disabled = false;
        err.textContent = t("depErr", { e: e.message });
      }
    };
    area.addEventListener("input", () => load(area.value));
    file.addEventListener("change", async () => file.files[0] && load(await file.files[0].text()));
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = t("depLoading");
      try {
        data = await PollStore.departments(WORKLOAD[range.value]);
        paint();
        showFlash(data.kept ? t("depKept") : t("depDone", { n: data.departments.length }), "success");
      } catch (e) {
        const known = ["not_configured", "unauthorized", "unreachable", "bad_answer", "directory"].includes(e.code);
        showFlash(known ? t("depErr_" + e.code) + (e.detail ? ` (${esc(e.detail)})` : "") : t("depErr", { e: esc(e.message) }), "error");
      }
      btn.disabled = false;
      btn.textContent = t("depBtn");
    });
    reset.addEventListener("click", async () => {
      if (!confirm(t("depResetConfirm"))) return;
      reset.disabled = true;
      try {
        await PollStore.departments(WORKLOAD[range.value], { clear: true });
        pushFlash(t("depResetDone"), "success");
        await route();
      } catch (e) {
        reset.disabled = false;
        showFlash(t("depErr", { e: esc(e.message) }), "error");
      }
    });
    paint();
  }

  // #/admin without a key: the admin signs in with ClickUp. Anyone else is told so by the server.
  function renderAdminLogin() {
    document.title = t("adminTitle") + " — " + cfg.TITLE;
    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero"><h1>${t("adminTitle")}</h1></header>
      <div class="join-card">
        <p>${t("adminExplain")}</p>
        <a class="btn primary big join-btn" href="/api/clickup?start=admin">${t("cuEnter")}</a>
      </div>
      <p class="hero"><a class="back" href="#/">${t("home")}</a></p>`;
  }

  async function renderAdmin(key) {
    PollStore.asParticipant(false);
    if (!(await PollStore.isAdmin(key || PollStore.getAdminKey()))) {
      if (!key) return renderAdminLogin();
      root.innerHTML = `
        <div class="hero">
          <h1>403</h1>
          <p class="subtitle">${t("accessDenied")}</p>
          <a class="back" href="#/">${t("home")}</a>
        </div>`;
      return;
    }
    document.title = t("resultsTitle") + " — " + cfg.TITLE;
    root.innerHTML = `<p style="color:#595959;text-align:center;padding:3rem">${t("loadingResults")}</p>`;

    const room = await PollStore.room();
    const allVotes = await PollStore.loadVotes();
    const total = await PollStore.totalBallots(allVotes);
    const ping = await PollStore.ping();
    // The results work without the departments too, so a failed read only leaves them empty.
    const departments = await PollStore.departments().catch((e) => (console.warn("departments", e), { departments: [], min: 0, at: 0 }));
    const tags = await PollStore.peopleTags().catch((e) => (console.warn("tags", e), null));
    const pollIds = Object.keys(cfg.TEAMS);
    const people = cfg.TEAMS[pollIds[0]].members;
    // Per poll: average percentile score (0..100) over the ballots that ranked the person.
    const scores = {};
    const votesOf = {};
    const counts = {};
    people.forEach((p) => ((scores[p] = {}), (votesOf[p] = 0)));
    const fmt = (v) => (v == null ? "—" : String(Math.round(v)));
    const cardsParts = [];
    for (const tid of pollIds) {
      const res = await PollStore.pollScores(tid, allVotes);
      counts[tid] = res.vote_count;
      res.ranked.forEach((item) => {
        if (!scores[item.name]) return;
        scores[item.name][tid] = item.score;
        votesOf[item.name] += item.votes;
      });
      const rows =
        res.vote_count === 0
          ? `<p class="empty">${t("noVotesYet")}</p>`
          : `<ol class="results-list">
            ${res.ranked
              .map((item) => {
                const top = item.place <= 3 && item.score != null ? "top" : "";
                return `<li class="result-row ${top}">
                  <span class="r-place">${item.place}</span>
                  <span class="r-name">${avatar(item.name)}${item.name}</span>
                  <span class="r-pts"><strong>${fmt(item.score)}</strong>${item.votes ? ` <small>· ${I18N.votes(item.votes)}</small>` : ""}</span>
                  <div class="r-bar-wrap"><div class="r-bar" style="width:${item.score || 0}%"></div></div>
                </li>`;
              })
              .join("")}
          </ol>`;
      cardsParts.push(`
        <section class="result-card">
          <div class="result-head">
            <h2>${res.name}</h2>
            <span class="pill">${pluralVotes(res.vote_count)}</span>
          </div>
          ${rows}
        </section>`);
    }

    // Overall = average of the person's poll scores (polls where nobody rated them are left out).
    const summary = people
      .map((name) => {
        const vals = pollIds.map((tid) => scores[name][tid]);
        const have = vals.filter((v) => v != null);
        const total = have.length ? have.reduce((a, v) => a + v, 0) / have.length : null;
        return { name, vals, total, votes: votesOf[name] };
      })
      .sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || b.votes - a.votes || a.name.localeCompare(b.name));
    const summaryHtml = `
      <section class="result-card summary-card">
        <div class="result-head">
          <h2>${t("overall")}</h2>
          <span class="pill">${t("scale")}</span>
        </div>
        <div class="table-wrap">
          <table class="summary">
            <thead><tr>
              <th>#</th><th class="l">${t("person")}</th>
              ${pollIds.map((tid) => `<th title="${cfg.TEAMS[tid].desc || ""}">${cfg.TEAMS[tid].short || cfg.TEAMS[tid].name}<br><small>${pluralVotes(counts[tid])}</small></th>`).join("")}
              <th>${t("total")}<br><small>${t("average")}</small></th>
              <th>${t("votesCol")}<br><small>${t("ratedBy")}</small></th>
            </tr></thead>
            <tbody>
              ${summary
                .map(
                  (row, i) => `<tr class="${i < 3 && row.total != null ? "top top" + (i + 1) : ""}">
                <td class="pl">${i + 1}</td>
                <td class="l"><span class="who">${avatar(row.name)}${row.name}</span></td>
                ${row.vals.map((v) => `<td>${fmt(v)}</td>`).join("")}
                <td class="tot">${fmt(row.total)}</td>
                <td class="vc">${row.votes}</td>
              </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>`;

    root.innerHTML = `
      <div id="flash" class="flash-wrap"></div>
      <header class="hero">
        <a class="back" href="#/">${t("home")}</a>
        <h1>${t("results")}</h1>
        <div id="admin-top">${adminTopHtml(room)}</div>
        <p style="margin:.5rem 0"><a class="btn secondary" href="#/">${t(room.state === "voting" ? "toVote" : "toRoom")}</a> ${participantLink()}</p>
        <p class="subtitle">${t("adminOnly")}${PollStore.getAdminKey() ? "" : ` <button type="button" class="link-btn" id="btn-admin-out">${t("adminOut")}</button>`}</p>
        ${room.version === 2 ? "" : `<p class="subtitle">${t("ballotsLine", { n: total })}</p>`}
        <p class="subtitle">${
          ping.ok
            ? t("dbOnlineBallots", { n: ping.count || 0 })
            : t("dbDownErr", { e: ping.error || "" })
        }</p>
      </header>

      <section class="dept-box" id="version-box">${versionHtml(room)}<p class="muted">${t("verDesc")}</p></section>

      <section class="dept-box">${loginHtml(room)}</section>

      <section class="dept-box" id="groups">${Vote2.groupsHtml(tags)}</section>

      <div class="reset-box">
        <div>
          <strong>${t("resetTitle")}</strong>
          <p class="muted">${t("resetDesc")}</p>
        </div>
        <button type="button" class="btn danger big" id="btn-reset-main">${t("resetBtn")}</button>
      </div>

      <section class="dept-box" id="departments"></section>

      <div id="results">${room.state === "voting" ? `<div class="note-banner">${t("resultsClosed")}</div><div id="roster">${rosterHtml(room)}</div>` : room.version === 2 ? Vote2.resultsHtml(await PollStore.results2()) : `${summaryHtml}
      <div class="admin-grid">${cardsParts.join("")}</div>`}</div>`;

    async function doReset() {
      if (!confirm(t("resetConfirm"))) return;
      try {
        await PollStore.resetAll();
        pushFlash(t("resetDone"), "success");
        await renderAdmin(key);
        applyPendingFlash();
      } catch (e) {
        showFlash(t("resetFailed") + ": " + e.message, "error");
      }
    }

    document.getElementById("btn-reset-main").onclick = doReset;
    const out = document.getElementById("btn-admin-out");
    if (out) out.onclick = () => PollStore.adminSignOut().then(() => (location.hash = "#/"), (e) => showFlash(esc(e.message), "error"));
    live(async () => {
      const next = await PollStore.room();
      if (next.state !== room.state) return route(); // closed: the results can be shown; opened: they are hidden
      updateRoster(next);
      const top = document.getElementById("admin-top");
      const html = adminTopHtml(next);
      if (top && top.dataset.html !== html) top.innerHTML = top.dataset.html = html;
    }, 3000);
    initDepartments(document.getElementById("departments"), departments);
    if (toResults && room.state !== "voting") document.getElementById("results").scrollIntoView();
    toResults = false;
  }

  renderLangSwitch();
  window.addEventListener("hashchange", () => {
    route();
  });
  route();
})();
