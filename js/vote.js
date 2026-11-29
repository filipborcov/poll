(function () {
  // Voting board: unrated people wait in a pool on the left, the scale is one vertical
  // strip on the right. The height of a card's centre on the strip is its score:
  // top = 100, bottom = 0, anywhere in between. Horizontal position on the strip means
  // nothing; it only lets people spread cards out. Dropping a card back on the pool
  // un-rates it. Works with mouse and touch through Pointer Events.
  //
  // On a phone the pool scrolls (touch-action: pan-y), so a pool card is picked up only
  // by a drag that starts sideways (towards the strip) or after a short press; a plain
  // vertical swipe scrolls the list.

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // fy: card centre on the strip track, 0 = top (100) .. 1 = bottom (0).
  function scoreFor(fy) { return Math.round(100 - 100 * clamp(fy, 0, 1)); }

  const PICKUP_PX = 6;
  const HOLD_MS = 250;

  function initBoard(board, onChange) {
    const pool = board.querySelector('[data-zone="none"]');
    const strip = board.querySelector('[data-zone="strip"]');
    const zones = { none: pool, strip };
    let drag = null;

    const cards = () => Array.from(board.querySelectorAll(".board-card"));
    const onStrip = (card) => card.parentElement === strip;

    function cardScore(card) {
      return onStrip(card) && card.dataset.fy != null ? scoreFor(+card.dataset.fy) : null;
    }

    function paint(card) {
      const s = cardScore(card);
      const badge = card.querySelector(".card-score");
      if (badge) badge.textContent = s == null ? "" : String(s);
      card.classList.toggle("placed", s != null);
    }

    // Vertical inset of the track: the 100 and 0 lines sit half a card from the edges,
    // so a card centred on them still fits inside the strip.
    function inset() {
      return parseFloat(getComputedStyle(strip).getPropertyValue("--inset")) || 16;
    }

    function position(card, fx, fy) {
      const w = card.offsetWidth, h = card.offsetHeight, ins = inset();
      card.dataset.fx = fx.toFixed(4);
      card.dataset.fy = fy.toFixed(4);
      // left: fx spreads the card across the free width; top: centre on the track line.
      card.style.left = `calc(${(fx * 100).toFixed(2)}% - ${(fx * w).toFixed(1)}px)`;
      card.style.top = `calc(${ins - h / 2}px + (100% - ${2 * ins}px) * ${fy.toFixed(4)})`;
    }

    function toPool(card) {
      card.style.left = card.style.top = "";
      delete card.dataset.fx;
      delete card.dataset.fy;
      pool.appendChild(card);
      paint(card);
    }

    function toStrip(card, cx, cy) {
      strip.appendChild(card);
      const r = strip.getBoundingClientRect();
      const w = card.offsetWidth, ins = inset();
      const x = clamp(cx - r.left, w / 2, r.width - w / 2);
      const fx = r.width > w ? (x - w / 2) / (r.width - w) : 0;
      const fy = clamp((cy - r.top - ins) / (r.height - 2 * ins), 0, 1);
      position(card, fx, fy);
      paint(card);
    }

    // Anything right of the pool's edge counts as the strip; the pool itself un-rates.
    function zoneAt(cx) {
      return cx >= strip.getBoundingClientRect().left - 8 ? "strip" : "none";
    }

    function lift() {
      const c = drag.card, r = c.getBoundingClientRect();
      drag.lifted = true;
      drag.dx = drag.x0 - (r.left + r.width / 2);
      drag.dy = drag.y0 - (r.top + r.height / 2);
      if (c.setPointerCapture) try { c.setPointerCapture(drag.id); } catch (_) {}
      c.classList.remove("held");
      c.classList.add("dragging");
      c.style.width = r.width + "px";
      c.style.left = r.left + "px";
      c.style.top = r.top + "px";
      document.body.classList.add("is-dragging");
    }

    function onDown(e) {
      const card = e.target.closest(".board-card");
      if (!card || !board.contains(card) || drag || (e.button != null && e.button !== 0)) return;
      // Mouse or a card already on the strip: no scrolling to protect, take it at once.
      if (e.pointerType === "mouse" || onStrip(card)) e.preventDefault();
      drag = { card, id: e.pointerId, x0: e.clientX, y0: e.clientY, lifted: false };
      if (onStrip(card)) lift();
      else if (e.pointerType !== "mouse") {
        const d = drag;
        d.hold = setTimeout(() => { if (drag === d && !d.lifted && !d.scrolling) { d.held = true; card.classList.add("held"); } }, HOLD_MS);
      }
    }

    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.lifted) {
        if (drag.scrolling) return;
        const dx = Math.abs(e.clientX - drag.x0), dy = Math.abs(e.clientY - drag.y0);
        if (Math.hypot(dx, dy) < PICKUP_PX) return;
        // Touch in the pool: a mostly vertical swipe is a scroll, leave it to the browser.
        if (e.pointerType !== "mouse" && !drag.held && dx < dy * 0.4) { drag.scrolling = true; clearTimeout(drag.hold); return; }
        clearTimeout(drag.hold);
        lift();
      }
      e.preventDefault();
      const c = drag.card;
      c.style.left = e.clientX - drag.dx - c.offsetWidth / 2 + "px";
      c.style.top = e.clientY - drag.dy - c.offsetHeight / 2 + "px";
      const z = zoneAt(e.clientX - drag.dx);
      pool.classList.toggle("drop-target", z === "none");
      strip.classList.toggle("drop-target", z === "strip");
    }

    function finish(e, cancelled) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      clearTimeout(d.hold);
      d.card.classList.remove("held");
      if (!d.lifted) return; // a tap or a scroll of the pool, nothing moved
      const c = d.card;
      c.classList.remove("dragging");
      c.style.width = "";
      document.body.classList.remove("is-dragging");
      pool.classList.remove("drop-target");
      strip.classList.remove("drop-target");
      if (cancelled) {
        // Put it back where it was.
        if (onStrip(c) && c.dataset.fy != null) position(c, +c.dataset.fx, +c.dataset.fy);
        else toPool(c);
      } else {
        const cx = e.clientX - d.dx, cy = e.clientY - d.dy;
        if (zoneAt(cx) === "strip") toStrip(c, cx, cy);
        else toPool(c);
      }
      if (onChange) onChange();
    }

    board.addEventListener("pointerdown", onDown);
    // Once a card is up (or held), stop the page/pool from scrolling under the finger.
    board.addEventListener("touchmove", (e) => {
      if (drag && (drag.lifted || drag.held) && e.cancelable) e.preventDefault();
    }, { passive: false });
    board.addEventListener("pointermove", onMove);
    board.addEventListener("pointerup", (e) => finish(e, false));
    board.addEventListener("pointercancel", (e) => finish(e, true));
    cards().forEach(paint);

    // Cards are positioned in % of the strip, but the centring offset depends on the
    // card's own height; re-place them if the layout changes (rotation, resize).
    let resizeRaf = 0;
    window.addEventListener("resize", () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!board.isConnected) return;
        cards().filter(onStrip).forEach((c) => position(c, +c.dataset.fx, +c.dataset.fy));
      });
    });

    return {
      // [{name, score}] for every card placed on the strip.
      scores() {
        return cards()
          .map((c) => ({ name: decodeURIComponent(c.getAttribute("data-name") || ""), score: cardScore(c) }))
          .filter((x) => x.score != null);
      },
      // Board state, to keep placements when the page is re-rendered (e.g. language switch).
      snapshot() {
        return cards()
          .filter((c) => onStrip(c) && c.dataset.fy != null)
          .map((c) => ({ name: c.getAttribute("data-name"), zone: "strip", fx: +c.dataset.fx, fy: +c.dataset.fy }));
      },
      restore(list) {
        for (const it of list || []) {
          const card = cards().find((c) => c.getAttribute("data-name") === it.name);
          if (!card || it.zone !== "strip") continue;
          strip.appendChild(card);
          position(card, it.fx, it.fy);
          paint(card);
        }
        if (onChange) onChange();
      },
      zones,
    };
  }

  window.initBoard = initBoard;
  window.boardScoreFor = scoreFor;
})();
