// Display screen: a "dumb" renderer. The host sends a view; we draw it.
(() => {
  const $ = (id) => document.getElementById(id);
  // X marks drawn as shapes (not a font character) so they're centered on every computer.
  const X_SMALL = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M18 18L82 82M82 18L18 82"
    stroke="currentColor" stroke-width="16" stroke-linecap="round"/></svg>`;
  const X_BIG = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M16 16L84 84M84 16L16 84" stroke="#5a0000" stroke-width="27" stroke-linecap="round"/>
    <path d="M16 16L84 84M84 16L16 84" stroke="#ff2a2a" stroke-width="18" stroke-linecap="round"/></svg>`;
  const stage = $("stage");
  const ch = FO.connect((m) => onMsg(m));

  // ---------- fit the 1920×1080 stage to the window ----------
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = `scale(${s}) translate(-50%, -50%)`;
  }
  addEventListener("resize", fit);
  fit();

  // ---------- fullscreen + idle cursor ----------
  const hint = $("fs-hint");
  function toggleFs() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
  addEventListener("dblclick", toggleFs);
  addEventListener("keydown", (e) => { if (e.key === "f" || e.key === "F") toggleFs(); });
  let idleT;
  function wake() {
    document.body.classList.remove("idle");
    hint.classList.toggle("hide", !!document.fullscreenElement);
    clearTimeout(idleT);
    idleT = setTimeout(() => { document.body.classList.add("idle"); hint.classList.add("hide"); }, 2500);
  }
  addEventListener("mousemove", wake);
  document.addEventListener("fullscreenchange", wake);
  wake();

  // ---------- theme + falling particles ----------
  const THEMES = {
    winter: { particles: "snow", icon: "★", bye: "Merry Christmas from the whole family" },
    fall: { particles: "leaves", icon: "🍁", bye: "Happy Thanksgiving from the whole family" },
    classic: { particles: null, icon: "★", bye: "See you next time!" },
  };
  const LEAF_COLORS = ["#d9601c", "#b8481a", "#e8a02a", "#9c2f12", "#c97b1e", "#7d3a12"];
  let particleKey = null;
  function setTheme(name, particlesOn) {
    const t = THEMES[name] ? name : "winter";
    document.body.dataset.theme = t;
    document.querySelector(".title-star").textContent = THEMES[t].icon;
    document.querySelector(".thanks-star").textContent = THEMES[t].icon;
    document.querySelector("#thanks small").textContent = THEMES[t].bye;
    const kind = particlesOn ? THEMES[t].particles : null;
    if (kind === particleKey) return;
    particleKey = kind;
    const box = $("snow");
    box.innerHTML = "";
    if (kind === "snow") {
      for (let i = 0; i < 70; i++) {
        const f = document.createElement("i");
        const size = 3 + Math.random() * 7;
        f.style.cssText = `left:${Math.random() * 1920}px;width:${size}px;height:${size}px;` +
          `opacity:${0.25 + Math.random() * 0.55};--drift:${(Math.random() - 0.5) * 200}px;` +
          `animation-duration:${9 + Math.random() * 12}s;animation-delay:${-Math.random() * 20}s;`;
        box.appendChild(f);
      }
    } else if (kind === "leaves") {
      for (let i = 0; i < 28; i++) {
        const f = document.createElement("i");
        f.className = "leaf";
        const size = 14 + Math.random() * 16;
        f.style.cssText = `left:${Math.random() * 1920}px;width:${size}px;height:${size * 0.8}px;` +
          `--leaf:${LEAF_COLORS[i % LEAF_COLORS.length]};--drift:${(Math.random() - 0.5) * 260}px;` +
          `animation-duration:${12 + Math.random() * 12}s;animation-delay:${-Math.random() * 24}s;`;
        box.appendChild(f);
      }
    }
  }

  // ---------- rendering ----------
  let boardKey = null;
  let lastTeams = [null, null];

  function showScreen(name) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + name));
    $("teams").classList.toggle("on", name === "round" || name === "fm");
  }

  function renderTeams(teams) {
    teams.forEach((t, i) => {
      const el = $("team" + i);
      el.querySelector(".name").textContent = t.name;
      FO.tweenNumber(el.querySelector(".score"), t.score, 1000);
      if (lastTeams[i] !== null && t.score > lastTeams[i]) {
        el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
      }
      lastTeams[i] = t.score;
    });
  }

  function buildBoard(count) {
    const board = $("r-board");
    board.innerHTML = "";
    for (let i = 0; i < 8; i++) {
      const tile = document.createElement("div");
      tile.className = "tile" + (i >= count ? " empty" : "");
      tile.innerHTML = `<div class="tile-inner">
          <div class="face front"><span class="num">${i + 1}</span></div>
          <div class="face back"><span class="ans"></span><span class="pts"></span></div>
        </div>`;
      board.appendChild(tile);
    }
  }

  function renderRound(v) {
    $("r-label").textContent = v.roundLabel;
    const mult = $("r-mult");
    mult.textContent = v.multiplier === 2 ? "Double Points" : v.multiplier === 3 ? "Triple Points" : v.multiplier > 1 ? `×${v.multiplier} Points` : "";
    mult.classList.toggle("on", v.multiplier > 1);
    $("r-question").textContent = v.question || "";
    FO.tweenNumber($("r-pot"), v.pot);

    const key = v.roundKey + ":" + v.slots.length;
    if (key !== boardKey) { buildBoard(v.slots.length); boardKey = key; }
    const tiles = $("r-board").children;
    v.slots.forEach((slot, i) => {
      const tile = tiles[i];
      if (slot) {
        const ans = tile.querySelector(".ans");
        ans.textContent = slot.text;
        ans.dataset.size = FO.textSize(slot.text);
        tile.querySelector(".pts").textContent = slot.points;
      }
      tile.classList.toggle("revealed", !!slot);
    });

    $("r-strikes").innerHTML = `<span>${X_SMALL}</span>`.repeat(v.strikes);
  }

  function renderFm(v) {
    $("fm-label").textContent = v.fm.label || "Fast Money";
    const fm = v.fm;
    const board = $("fm-board");
    if (board.children.length !== 10) {
      board.innerHTML = "";
      for (let i = 0; i < 10; i++) {
        board.insertAdjacentHTML("beforeend", `<div class="fm-cell"><span class="ans"></span><span class="pts"></span></div>`);
      }
    }
    fm.rows.forEach((row, r) => {
      row.forEach((cell, p) => {
        const el = board.children[r * 2 + p];
        const ans = el.querySelector(".ans");
        const pts = el.querySelector(".pts");
        if (ans.textContent !== cell.text) {
          ans.textContent = cell.text;
          ans.dataset.size = FO.textSize(cell.text);
          ans.classList.remove("pop"); void ans.offsetWidth; if (cell.text) ans.classList.add("pop");
        }
        const pv = cell.points === null ? "" : String(cell.points);
        if (pts.textContent !== pv) {
          pts.textContent = pv;
          pts.classList.remove("pop"); void pts.offsetWidth; if (pv) pts.classList.add("pop");
        }
      });
    });
    FO.tweenNumber($("fm-total"), fm.total, 900);
    $("fm-target").textContent = `Goal: ${fm.target}`;
    document.querySelector(".fm-total").classList.toggle("win", fm.total >= fm.target);

    const t = $("fm-timer");
    t.textContent = v.timer;
    t.classList.toggle("running", v.timerRunning);
    t.classList.toggle("low", v.timerRunning && v.timer <= 5);
  }

  // ---------- phone buzzers ----------
  let lastBuzzSeq = null, qrFor = null, bannerT;
  function renderBuzz(v) {
    const b = v.buzz || { team: null };
    [0, 1].forEach((i) => $("team" + i).classList.toggle("buzzed", b.team === i));
    // banner only for a new buzz (not when the display first loads)
    if (lastBuzzSeq !== null && b.seq !== lastBuzzSeq && b.team !== null) {
      const el = $("buzzBanner");
      el.className = `show t${b.team}`;
      el.querySelector(".bb-team").textContent = v.teams[b.team].name;
      el.querySelector(".bb-name").textContent = b.name || "";
      clearTimeout(bannerT);
      bannerT = setTimeout(() => el.classList.remove("show"), 2200);
    }
    if (b.team === null) $("buzzBanner").classList.remove("show");
    lastBuzzSeq = b.seq ?? null;

    $("join").hidden = !v.buzzerUrl;
    if (v.buzzerUrl && qrFor !== v.buzzerUrl && window.qrcode) {
      const qr = qrcode(0, "M");
      qr.addData(v.buzzerUrl); qr.make();
      $("joinQr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      $("joinUrl").textContent = v.buzzerUrl.replace(/^https?:\/\//, "");
      qrFor = v.buzzerUrl;
    }
  }

  function render(v) {
    if (!v) return;
    setTheme(v.theme, v.snow);
    $("t-title").textContent = v.title;
    $("t-subtitle").textContent = v.subtitle || "";
    $("t-team0").textContent = v.teams[0].name;
    $("t-team1").textContent = v.teams[1].name;
    renderTeams(v.teams);
    renderBuzz(v);
    if (v.screen === "round") renderRound(v);
    if (v.screen === "fm") renderFm(v);
    showScreen(v.screen);
  }

  // ---------- events ----------
  let xTimer;
  function showX(count) {
    const o = $("xoverlay");
    o.innerHTML = "";
    for (let i = 0; i < count; i++) {
      const s = document.createElement("span");
      s.innerHTML = X_BIG;
      s.style.animationDelay = i * 0.08 + "s";
      o.appendChild(s);
    }
    o.classList.add("show");
    clearTimeout(xTimer);
    xTimer = setTimeout(() => { o.classList.remove("show"); o.innerHTML = ""; }, 1500);
  }

  function onMsg(m) {
    if (m.type === "ping") ch.send({ type: "pong" });
    else if (m.type === "quit") $("thanks").classList.add("show");
    else if (m.type === "view") { $("thanks").classList.remove("show"); render(m.view); }
    else if (m.type === "event" && m.name === "x") showX(m.count);
  }

  // Restore the last view immediately (e.g. after a refresh), then ask the host for the latest.
  try { render(JSON.parse(localStorage.getItem(FO.VIEW_KEY))); } catch {}
  ch.send({ type: "hello" });
})();
