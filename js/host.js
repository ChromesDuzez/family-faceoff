// Host console: owns the game state, plays sounds, and pushes a "view" to the display.
(() => {
  const CFG = window.GAME_CONFIG;
  const $ = (id) => document.getElementById(id);
  const esc = FO.esc;
  const ch = FO.connect((m) => onMsg(m));

  // In-page confirm box. The browser's own confirm() makes Chrome kick the
  // display window out of fullscreen, so never use it here.
  let dialogOpen = false;
  function ask(message, okLabel = "OK") {
    return new Promise((resolve) => {
      const wrap = document.createElement("div");
      wrap.className = "modal";
      wrap.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true">
          <p>${esc(message)}</p>
          <div class="modal-actions">
            <button data-modal="no">Cancel</button>
            <button class="danger" data-modal="yes">${esc(okLabel)}</button>
          </div></div>`;
      const done = (ok) => {
        dialogOpen = false;
        removeEventListener("keydown", onKey, true);
        wrap.remove();
        resolve(ok);
      };
      const onKey = (e) => {
        e.stopPropagation(); e.preventDefault();
        if (e.key === "Enter") done(true);
        else if (e.key === "Escape") done(false);
      };
      wrap.addEventListener("click", (e) => {
        e.stopPropagation();
        const b = e.target.closest("[data-modal]");
        if (b) done(b.dataset.modal === "yes");
        else if (e.target === wrap) done(false); // click outside = cancel
      });
      addEventListener("keydown", onKey, true);
      dialogOpen = true;
      document.body.appendChild(wrap);
      wrap.querySelector('[data-modal="yes"]').focus();
    });
  }

  // ---------- question banks ----------
  const norm = (q, cat) => ({
    category: q.category || cat || "Questions",
    source: q.source || "",
    question: q.question || "",
    answers: [...(q.answers || [])].filter((a) => a && a.text).map((a) => ({ text: a.text, points: Number(a.points) || 0 }))
      .sort((a, b) => b.points - a.points),
  });
  const BANK = (CFG.questions || []).map((q) => norm(q));
  const ROUND_PLAN = (CFG.rounds && CFG.rounds.length ? CFG.rounds : [{ multiplier: 1 }, { multiplier: 1 }, { multiplier: 2 }, { multiplier: 3 }])
    .map((r) => {
      let q = null;
      if (r.answers) { BANK.push(norm(r, "Custom")); q = BANK.length - 1; } // old-style inline round
      else if (typeof r.question === "number") q = r.question;
      return { mult: Number(r.multiplier) || 1, max: Math.min(8, Number(r.maxAnswers) || 8), q };
    });
  {
    const taken = new Set(ROUND_PLAN.map((p) => p.q).filter((q) => q !== null));
    let next = 0;
    ROUND_PLAN.forEach((p) => {
      if (p.q !== null) return;
      while (taken.has(next)) next++;
      p.q = next < BANK.length ? next : null;
      taken.add(next);
    });
  }
  const FM_BANK = (CFG.fastMoneyQuestions || CFG.fastMoney || []).map((q) => norm(q));
  const FM_SECONDS = CFG.fastMoneySeconds || [20, 30];
  const FM_TARGET = CFG.fastMoneyTarget || 200;

  // Categories in the order they first appear in the question file.
  const CATEGORIES = [...new Set([...BANK, ...FM_BANK].map((q) => q.category))];

  // ---------- game setup (picked on the Title screen, remembered between games) ----------
  const SETUP_KEY = "family-faceoff-setup";
  const MULTS = [[1, "single", "Single"], [2, "double", "Double"], [3, "triple", "Triple"]];
  function defaultSetup() {
    const count = { single: 0, double: 0, triple: 0 }, max = { single: 8, double: 8, triple: 8 };
    const seen = new Set();
    ROUND_PLAN.forEach((p) => {
      const k = (MULTS.find(([m]) => m === p.mult) || MULTS[0])[1];
      count[k]++;
      if (!seen.has(k)) { max[k] = p.max; seen.add(k); }
    });
    // Start with the main question file's categories checked; samples from other files start unchecked.
    const cats = (CFG.defaultCategories || CFG.primaryCategories || CATEGORIES).filter((c) => CATEGORIES.includes(c));
    return { v: 2, ...count, max, fm: CFG.fastMoneyRounds ?? 1, cats: cats.length ? cats : CATEGORIES, shuffle: false };
  }
  function loadSetup() {
    const d = defaultSetup();
    try {
      const s = JSON.parse(localStorage.getItem(SETUP_KEY));
      if (!s) return d;
      const cats = (s.cats || []).filter((c) => CATEGORIES.includes(c));
      // v2: answers-on-board defaults changed to "All"; older saved limits are dropped once.
      const max = s.v === 2 ? { ...d.max, ...(s.max || {}) } : d.max;
      return { ...d, ...s, v: 2, max, cats: cats.length ? cats : d.cats };
    } catch { return d; }
  }
  let setup = loadSetup();

  // Display theme: applied right away (no new game needed) and remembered.
  const THEME_KEY = "family-faceoff-theme";
  const THEMES = [["classic", "Classic", "Blue & gold game show"], ["winter", "Winter", "Pine, berry & gold, with snow"], ["fall", "Fall", "Orange & amber, with falling leaves"]];
  let theme = localStorage.getItem(THEME_KEY) || CFG.theme || "winter";

  // Title shown on the TV: pick between the options (applied right away, remembered).
  const TITLE_KEY = "family-faceoff-title";
  const TITLES = [...new Set([CFG.title, ...(CFG.titleOptions || ["Holiday Family Face-Off", "Family Face-Off"])].filter(Boolean))];
  let gameTitle = localStorage.getItem(TITLE_KEY) || CFG.title || TITLES[0];
  if (!TITLES.includes(gameTitle)) gameTitle = TITLES[0];
  if (!THEMES.some(([k]) => k === theme)) theme = "winter";
  let draft = JSON.parse(JSON.stringify(setup)); // what the setup panel is editing
  const catCounts = (c) => [BANK.filter((q) => q.category === c).length, FM_BANK.filter((q) => q.category === c).length];
  const shuffled = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function optionsHtml(bank, selected, labelFor = (q) => q.question) {
    const allowed = new Set(S.cats || CATEGORIES);
    const groups = new Map();
    bank.forEach((q, i) => {
      if (!allowed.has(q.category) && i !== selected) return; // hide unchecked categories
      if (!groups.has(q.category)) groups.set(q.category, []);
      groups.get(q.category).push(`<option value="${i}" ${i === selected ? "selected" : ""}>${esc(labelFor(q, i))}</option>`);
    });
    const none = selected === null || selected === undefined ? `<option value="" selected>— pick a question —</option>` : "";
    return none + [...groups].map(([cat, opts]) => `<optgroup label="${esc(cat)}">${opts.join("")}</optgroup>`).join("");
  }

  // =====================================================================
  //  SOUND
  // =====================================================================
  const SOUND_KEYS = [
    ["intro", "Intro / theme"], ["reveal", "Answer reveal"], ["strike", "Strike / wrong"],
    ["buzzin", "Buzz-in"], ["duplicate", "Duplicate (FM)"], ["roundwin", "Round win"],
    ["applause", "Applause"], ["timeup", "Time's up"],
  ];
  const Sound = {
    urls: {},
    active: new Set(),
    volume: Number(localStorage.getItem(FO.VOLUME_KEY) ?? 0.9),

    candidates(key) {
      const list = [];
      const custom = CFG.sounds && CFG.sounds[key];
      if (custom) list.push(custom);
      for (const ext of ["mp3", "wav", "m4a"]) list.push(`sounds/custom/${key}.${ext}`);
      list.push(`sounds/default/${key}.wav`);
      return list;
    },
    async exists(url) {
      try { return (await fetch(url, { method: "HEAD", cache: "no-store" })).ok; } catch { return false; }
    },
    // Read the folder listing that python's http.server provides, so we don't spray 404s probing.
    async listCustom() {
      try {
        const r = await fetch("sounds/custom/", { cache: "no-store" });
        if (!r.ok) return null;
        const doc = new DOMParser().parseFromString(await r.text(), "text/html");
        return new Set([...doc.querySelectorAll("a[href]")].map((a) => "sounds/custom/" + decodeURIComponent(a.getAttribute("href"))));
      } catch { return null; }
    },
    async resolve() {
      const fileMode = location.protocol === "file:";
      const custom = fileMode ? null : await this.listCustom();
      await Promise.all(SOUND_KEYS.map(async ([key]) => {
        const cands = this.candidates(key);
        // Opened straight from disk: can't probe for files, so use the config path or the default.
        if (fileMode) { this.urls[key] = (CFG.sounds && CFG.sounds[key]) || cands.at(-1); return; }
        for (const c of cands) {
          const known = custom && c.startsWith("sounds/custom/") ? custom.has(c) : await this.exists(c);
          if (known) { this.urls[key] = c; return; }
        }
        this.urls[key] = null;
      }));
    },
    play(key) {
      const url = this.urls[key];
      if (!url) return;
      const a = new Audio(url);
      a.volume = this.volume;
      this.active.add(a);
      a.addEventListener("ended", () => this.active.delete(a));
      a.play().catch((err) => console.warn("Sound failed:", key, err));
    },
    stopAll() {
      this.active.forEach((a) => { a.pause(); a.currentTime = 0; });
      this.active.clear();
    },
    setVolume(v) {
      this.volume = v;
      localStorage.setItem(FO.VOLUME_KEY, v);
      this.active.forEach((a) => (a.volume = v));
    },
  };

  // =====================================================================
  //  STATE
  // =====================================================================
  // revealed[i]: false | "pot" (counts toward pot) | "free" (shown after the round was awarded)
  const freshRound = () => ({ revealed: [], strikes: 0, awarded: null, awardedAmount: 0 });
  const freshFM = (q = [null, null, null, null, null]) => ({
    p: [0, 1].map(() => Array.from({ length: 5 }, () => ({ text: "", points: "", showText: false, showPoints: false }))),
    hideP1: false,
    active: 0,
    q: [...q],
  });
  let slotSeq = 0;
  // Build a new game from a setup: pick questions only from the chosen categories.
  const freshState = (su = setup, teamNames = CFG.teams) => {
    const cats = new Set(su.cats);
    const pool = (bank) => {
      const idx = bank.map((_, i) => i).filter((i) => cats.has(bank[i].category));
      return su.shuffle ? shuffled(idx) : idx;
    };
    const main = pool(BANK), fast = pool(FM_BANK);
    const plan = [];
    MULTS.forEach(([mult, k]) => {
      for (let n = 0; n < su[k]; n++) plan.push({ mult, max: su.max[k], q: main.length ? main.shift() : null, id: ++slotSeq });
    });
    if (!plan.length) plan.push({ mult: 1, max: 6, q: main.length ? main.shift() : null, id: ++slotSeq });
    const fmList = Array.from({ length: su.fm }, () => freshFM([0, 1, 2, 3, 4].map(() => (fast.length ? fast.shift() : null))));
    return {
      v: 2,
      screen: "title",
      teams: teamNames.map((name) => ({ name, score: 0 })),
      round: 0,
      plan,
      slotSeq,
      rounds: {},
      showQuestion: true,
      cats: [...su.cats],
      allAnswers: true,
      fmList,
      fmIdx: 0,
      fm: fmList[0] || freshFM(),
    };
  };

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(FO.STATE_KEY));
      if (!s || s.v !== 2 || !s.teams || s.teams.length !== 2 || !s.plan?.length) return null;
      // drop picks that point past the end of the bank (e.g. questions file changed)
      s.plan.forEach((p) => { if (p.q !== null && !BANK[p.q]) p.q = null; });
      if (!s.fmList) { s.fmList = [s.fm]; s.fmIdx = 0; }       // older saves had one Fast Money
      s.fmIdx = Math.min(s.fmIdx || 0, Math.max(0, s.fmList.length - 1));
      if (s.fmList.length) s.fmList[s.fmIdx] = s.fm;          // s.fm is the live copy
      [s.fm, ...s.fmList].forEach((f) => { f.q = f.q.map((q) => (q !== null && FM_BANK[q] ? q : null)); });
      if (!s.allAnswers) { s.plan.forEach((p) => (p.max = 8)); s.allAnswers = true; } // one-time: show all answers
      s.cats = (s.cats || CFG.primaryCategories || CATEGORIES).filter((c) => CATEGORIES.includes(c));
      if (!s.cats.length) s.cats = [...CATEGORIES];
      s.round = Math.min(Math.max(0, s.round || 0), s.plan.length - 1);
      slotSeq = s.slotSeq || 100;
      s.screen = "title"; // every launch/reload starts on the Title screen (game progress is kept)
      return s;
    } catch { return null; }
  }

  let S = loadState() || freshState();
  const timer = { remaining: FM_SECONDS[0], running: false, handle: null };
  // Phone buzzers: the server owns who-buzzed-first; we mirror it here.
  let buzz = { team: null, name: null, seq: 0 };
  const phones = new Map(); // id -> { team, name, t (last seen) }
  let buzzerUrl = null;
  // Phone buzzers can be switched off (e.g. when using physical buttons) so nobody can
  // join or buzz from a phone. Remembered between games; the server enforces it.
  const PHONES_KEY = "family-faceoff-phones";
  let phonesOn = localStorage.getItem(PHONES_KEY) !== "off";
  const sendPhones = () => ch.send({ type: "phonesSet", enabled: phonesOn });

  const slot = () => S.plan[S.round];
  const roundQ = () => {
    const p = slot(), q = BANK[p.q];
    return q ? { question: q.question, answers: q.answers.slice(0, p.max), total: q.answers.length }
             : { question: "", answers: [], total: 0 };
  };
  const rs = () => (S.rounds[`${slot().id}:${slot().q}`] ||= freshRound());
  const potOf = (st = rs()) => {
    if (st.awarded !== null) return 0;
    const r = roundQ();
    return r.answers.reduce((s, a, i) => s + (st.revealed[i] === "pot" ? a.points : 0), 0) * slot().mult;
  };
  const playedQs = () => {
    const set = new Set();
    for (const [k, st] of Object.entries(S.rounds)) if (st.revealed.some(Boolean) || st.awarded !== null) set.add(+k.split(":")[1]);
    return set;
  };
  const fmQ = (i) => FM_BANK[S.fm.q[i]] || { question: "(no question selected)", answers: [] };
  const fmPoints = (c) => Math.max(0, parseInt(c.points, 10) || 0);

  function buildView() {
    const v = {
      screen: S.screen,
      title: gameTitle, subtitle: CFG.subtitle,
      snow: CFG.snow !== false,
      theme,
      teams: S.teams,
      timer: timer.remaining, timerRunning: timer.running,
      buzz: { team: buzz.team, name: buzz.name, seq: buzz.seq },
      buzzerUrl: phonesOn ? buzzerUrl : null, // no join code on the TV while phones are off
    };
    if (S.screen === "round") {
      const r = roundQ(), st = rs();
      Object.assign(v, {
        roundKey: `${slot().id}:${slot().q}`,
        roundLabel: `Round ${S.round + 1}`,
        multiplier: slot().mult,
        question: S.showQuestion ? r.question : "",
        slots: r.answers.map((a, i) => (st.revealed[i] ? { text: a.text, points: a.points } : null)),
        pot: potOf(st),
        strikes: st.strikes,
      });
    }
    if (S.screen === "fm") {
      let total = 0;
      const rows = [0, 1, 2, 3, 4].map((i) => [0, 1].map((p) => {
        const c = S.fm.p[p][i];
        if (c.showPoints) total += fmPoints(c);
        const hidden = p === 0 && S.fm.hideP1;
        return {
          text: c.showText && !hidden ? c.text : "",
          points: c.showPoints && !hidden ? fmPoints(c) : null,
        };
      }));
      v.fm = { rows, total, target: FM_TARGET,
        label: S.fmList.length > 1 ? `Fast Money ${S.fmIdx + 1}` : "Fast Money" };
    }
    return v;
  }

  function broadcast() {
    const view = buildView();
    localStorage.setItem(FO.VIEW_KEY, JSON.stringify(view));
    ch.send({ type: "view", view });
  }

  function commit({ render = true } = {}) {
    localStorage.setItem(FO.STATE_KEY, JSON.stringify(S));
    broadcast();
    if (render) renderAll();
  }

  function sendX(count) { ch.send({ type: "event", name: "x", count }); }

  // =====================================================================
  //  ACTIONS
  // =====================================================================
  const A = {
    screen(name) {
      if (name === "fm" && !timer.running) timer.remaining = FM_SECONDS[S.fm.active] ?? 20;
      S.screen = name; commit();
    },

    // --- main rounds ---
    toggleReveal(i) {
      const st = rs();
      if (!roundQ().answers[i]) return;
      if (S.screen !== "round") S.screen = "round";
      if (st.revealed[i]) {
        st.revealed[i] = false;
      } else {
        st.revealed[i] = st.awarded === null ? "pot" : "free";
        Sound.play("reveal");
      }
      commit();
    },
    revealRemaining() {
      const st = rs();
      roundQ().answers.forEach((_, i) => { if (!st.revealed[i]) st.revealed[i] = "free"; });
      Sound.play("reveal");
      commit();
    },
    strike() {
      const st = rs();
      st.strikes = Math.min(3, st.strikes + 1);
      Sound.play("strike"); sendX(st.strikes); commit();
    },
    singleX() { Sound.play("strike"); sendX(1); },
    clearStrikes() { rs().strikes = 0; commit(); },
    award(t) {
      const st = rs();
      const pot = potOf(st);
      if (st.awarded !== null || !pot) return;
      S.teams[t].score += pot;
      st.awarded = t; st.awardedAmount = pot;
      Sound.play("roundwin"); commit();
    },
    undoAward() {
      const st = rs();
      if (st.awarded === null) return;
      S.teams[st.awarded].score -= st.awardedAmount;
      st.awarded = null; st.awardedAmount = 0;
      // answers revealed after the award stay "free", so the pot goes back to what was awarded
      commit();
    },
    async resetRound() {
      if (rs().awarded !== null && !(await ask("This round was already awarded. Reset it anyway? (Scores are not changed.)", "Reset round"))) return;
      S.rounds[`${slot().id}:${slot().q}`] = freshRound(); commit();
    },
    buzzReset() {
      if (ch.mode === "server") return ch.send({ type: "buzzReset" });
      buzz = { team: null, name: null, seq: buzz.seq + 1 }; // no server: keep it local
      broadcast(); renderBuzz();
    },
    goRound(i) {
      if (i < 0 || i >= S.plan.length) return;
      S.round = i; S.screen = "round"; A.buzzReset(); commit();
    },
    async pickQuestion(q) {
      const st = rs();
      if ((st.revealed.some(Boolean) && st.awarded === null) &&
          !(await ask("This round has answers showing and hasn't been awarded. Switch questions anyway?", "Switch question"))) { renderRound(); return; }
      slot().q = q; commit();
    },
    setMult(m) { slot().mult = m; commit(); },
    setMax(n) { slot().max = n; commit(); },
    addRound() {
      const used = new Set(S.plan.map((p) => p.q));
      const played = playedQs();
      const cats = new Set(S.cats);
      let q = BANK.findIndex((x, i) => cats.has(x.category) && !used.has(i) && !played.has(i));
      S.plan.push({ mult: 1, max: 8, q: q < 0 ? null : q, id: ++slotSeq });
      S.slotSeq = slotSeq;
      S.round = S.plan.length - 1; S.screen = "round"; commit();
    },
    async removeRound() {
      if (S.plan.length <= 1) return;
      if (!(await ask(`Remove Round ${S.round + 1} from the plan? (Scores are not changed.)`, "Remove round"))) return;
      S.plan.splice(S.round, 1);
      S.round = Math.min(S.round, S.plan.length - 1); commit();
    },
    fmPickQuestion(i, q) { S.fm.q[i] = q; commit(); },
    fmGo(i) {
      if (i < 0 || i >= S.fmList.length || i === S.fmIdx) return;
      S.fmList[S.fmIdx] = S.fm;
      S.fmIdx = i; S.fm = S.fmList[i];
      clearInterval(timer.handle); timer.running = false; timer.remaining = FM_SECONDS[S.fm.active];
      commit();
    },

    // --- game setup ---
    async applySetup() {
      const total = MULTS.reduce((n, [, k]) => n + draft[k], 0);
      if (!total || !draft.cats.length) return;
      const started = S.teams.some((t) => t.score) ||
        Object.values(S.rounds).some((st) => st.revealed.some(Boolean)) ||
        (S.fmList || []).concat(S.fm).some((f) => f.p.some((pl) => pl.some((c) => c.text)));
      if (started && !(await ask("Start a new game with these settings? Scores and reveals will be reset.", "Start new game"))) return;
      setup = JSON.parse(JSON.stringify(draft));
      localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
      clearInterval(timer.handle); timer.running = false; timer.remaining = FM_SECONDS[0];
      S = freshState(setup, S.teams.map((t) => t.name));
      A.buzzReset();
      commit();
      setupMsg = "New game ready. Round 1 is loaded; switch to Main Rounds when you start.";
      renderSetup();
    },

    // --- teams ---
    rename(t, name) { S.teams[t].name = name.trim() || S.teams[t].name; commit(); },
    setScore(t, val) { S.teams[t].score = parseInt(val, 10) || 0; commit(); },
    addScore(t, d) { S.teams[t].score += d; commit(); },

    // --- fast money ---
    fmSetActive(p) { S.fm.active = p; if (!timer.running) timer.remaining = FM_SECONDS[p]; commit(); },
    fmInput(p, i, field, val) { S.fm.p[p][i][field] = val; commit({ render: false }); updateFmTotals(); },
    fmPick(i, ans) {
      const c = S.fm.p[S.fm.active][i];
      c.text = ans.text; c.points = String(ans.points); commit();
    },
    fmShowText(p, i) { const c = S.fm.p[p][i]; c.showText = !c.showText; commit(); },
    fmShowPoints(p, i) {
      const c = S.fm.p[p][i];
      c.showPoints = !c.showPoints;
      if (c.showPoints) Sound.play(fmPoints(c) > 0 ? "reveal" : "strike");
      commit();
    },
    fmRevealBoth(p, i) {
      const c = S.fm.p[p][i];
      c.showText = true; commit();
      setTimeout(() => { c.showPoints = true; Sound.play(fmPoints(c) > 0 ? "reveal" : "strike"); commit(); }, 900);
    },
    fmDuplicate() { Sound.play("duplicate"); },
    // Show every entered answer and its points in this Fast Money round at once (no sounds).
    fmRevealAll() {
      S.fm.hideP1 = false;
      S.fm.p.forEach((pl) => pl.forEach((c) => {
        if (!c.text && c.points === "") return; // nothing entered
        c.showText = true; c.showPoints = true;
      }));
      commit();
    },
    fmHideP1(on) { S.fm.hideP1 = on; commit(); },
    async fmClear() {
      if (!(await ask("Clear all answers in this Fast Money round?", "Clear all"))) return;
      S.fm = freshFM(S.fm.q);
      if (S.fmList.length) S.fmList[S.fmIdx] = S.fm;
      A.timerReset();
    },

    // --- timer ---
    timerStart(p) {
      if (p !== undefined) {
        S.fm.active = p;
        if (p === 1) S.fm.hideP1 = true;
        timer.remaining = FM_SECONDS[p];
      }
      if (timer.remaining <= 0) return;
      clearInterval(timer.handle);
      timer.running = true;
      timer.handle = setInterval(tick, 1000);
      if (S.screen !== "fm") S.screen = "fm";
      commit();
    },
    timerPause() { clearInterval(timer.handle); timer.running = false; commit(); },
    timerReset() { clearInterval(timer.handle); timer.running = false; timer.remaining = FM_SECONDS[S.fm.active]; commit(); },
    timerAdjust(d) { timer.remaining = Math.max(0, timer.remaining + d); updateTimerEl(); broadcast(); },
  };

  function tick() {
    timer.remaining = Math.max(0, timer.remaining - 1);
    if (timer.remaining === 0) {
      clearInterval(timer.handle); timer.running = false;
      Sound.play("timeup");
      commit({ render: false });
      renderFmTimerButtons();
    } else {
      broadcast();
    }
    updateTimerEl();
  }

  // =====================================================================
  //  RENDERING
  // =====================================================================
  function renderTop() {
    document.querySelectorAll("#screens button").forEach((b) => {
      b.classList.toggle("on", b.dataset.screen === S.screen);
      if (b.dataset.screen === "fm") b.hidden = !S.fmList.length && S.screen !== "fm";
    });
    $("setupPanel").hidden = S.screen !== "title";
    $("roundPanel").hidden = S.screen !== "round";
    $("fmPanel").hidden = S.screen !== "fm";
  }

  // ---------- game setup panel (Title screen) ----------
  let setupMsg = "";
  function renderSetup() {
    const el = $("setupPanel");
    if (S.screen !== "title") return;
    const sel = (id, val, from, to, label = (n) => n) =>
      `<select data-setup="${id}">${Array.from({ length: to - from + 1 }, (_, i) => from + i)
        .map((n) => `<option value="${n}" ${n === val ? "selected" : ""}>${label(n)}</option>`).join("")}</select>`;
    const total = MULTS.reduce((n, [, k]) => n + draft[k], 0);
    const cats = new Set(draft.cats);
    const avail = BANK.filter((q) => cats.has(q.category)).length;
    const availFm = FM_BANK.filter((q) => cats.has(q.category)).length;
    // each round type can go up to the questions left after the other two types
    const maxFor = (k) => Math.max(draft[k], avail - MULTS.reduce((n, [, o]) => n + (o === k ? 0 : draft[o]), 0));
    const warn = [];
    if (!draft.cats.length) warn.push("Pick at least one category.");
    if (!total) warn.push("Add at least one main round.");
    if (draft.cats.length && avail < total) warn.push(`Only ${avail} main-round questions in these categories for ${total} rounds; extra rounds start empty.`);
    if (draft.cats.length && availFm < draft.fm * 5) warn.push(`Only ${availFm} Fast Money questions in these categories (${draft.fm * 5} needed).`);
    const changed = JSON.stringify(draft) !== JSON.stringify(setup);

    const cur = { single: 0, double: 0, triple: 0 };
    S.plan.forEach((p) => { const m = MULTS.find(([x]) => x === p.mult); if (m) cur[m[1]]++; });
    const curText = `${S.plan.length} main round${S.plan.length === 1 ? "" : "s"} (` +
      MULTS.filter(([, k]) => cur[k]).map(([, k, t]) => `${cur[k]} ${t.toLowerCase()}`).join(", ") + `)` +
      (S.fmList.length ? ` + ${S.fmList.length} Fast Money` : ", no Fast Money") + ` · ${S.cats.join(", ")}`;

    el.innerHTML = `
      <h2>Game setup</h2>
      <div class="setup-grid">
        <div class="setup-label">Categories</div>
        <div class="setup-cats">${CATEGORIES.map((c) => {
          const [m, f] = catCounts(c);
          return `<label class="check cat"><input type="checkbox" data-cat="${esc(c)}" ${cats.has(c) ? "checked" : ""}>
            <b>${esc(c)}</b> <span class="dim">${m} main · ${f} Fast Money</span>
            ${CFG.primaryCategories && !CFG.primaryCategories.includes(c)
              ? `<span class="dim">· from ${esc(([...BANK, ...FM_BANK].find((q) => q.category === c) || {}).source || "another file")}</span>` : ""}</label>`;
        }).join("")}</div>

        <div class="setup-label">Main rounds</div>
        <div class="setup-row">${MULTS.map(([, k, t]) => `<label>${t} points ${sel(k, draft[k], 0, maxFor(k))}</label>`).join("")}
          <span class="dim">${total} total, played single → double → triple</span></div>

        <div class="setup-label">Answers on board</div>
        <div class="setup-row">${MULTS.map(([, k, t]) => `<label>${t} ${sel("max." + k, draft.max[k], 3, 8, (n) => (n === 8 ? "All (up to 8)" : n))}</label>`).join("")}
          <span class="dim">top answers shown per round type</span></div>

        <div class="setup-label">Fast Money</div>
        <div class="setup-row">${sel("fm", draft.fm, 0, Math.max(draft.fm, Math.floor(availFm / 5)), (n) => (n ? `${n} round${n > 1 ? "s" : ""}` : "None"))}
          <span class="dim">5 questions each</span></div>

        <div class="setup-label">Title</div>
        <div class="setup-row">${TITLES.map((t) => `<button class="${t === gameTitle ? "on" : ""}" data-title="${esc(t)}">${esc(t)}</button>`).join("")}
          <span class="dim">changes the TV right away</span></div>

        <div class="setup-label">Display theme</div>
        <div class="setup-row themes">${THEMES.map(([k, name, desc]) => `
          <button class="theme-btn th-${k} ${theme === k ? "on" : ""}" data-theme="${k}">
            <span class="swatch"></span><b>${name}</b><small>${desc}</small></button>`).join("")}
          <span class="dim">changes the TV right away</span></div>

        <div class="setup-label">Question order</div>
        <div class="setup-row">
          <label class="check"><input type="radio" name="order" data-order="file" ${!draft.shuffle ? "checked" : ""}> As listed in the file</label>
          <label class="check"><input type="radio" name="order" data-order="shuffle" ${draft.shuffle ? "checked" : ""}> Shuffled</label>
        </div>
      </div>
      ${warn.length ? `<ul class="setup-warn">${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
      <div class="setup-actions">
        <button class="primary" data-act="applySetup" ${!total || !draft.cats.length ? "disabled" : ""}>
          ${changed ? "Start new game with these settings" : "Start a fresh game"}</button>
        <span class="dim">Current game: ${esc(curText)}</span>
      </div>
      ${setupMsg ? `<p class="setup-msg">${esc(setupMsg)}</p>` : ""}
      <p class="dim">You can still change any round's question, points or answer count during the game.
        Question dropdowns only list the categories this game uses.</p>`;
  }

  function setupChange(t) {
    setupMsg = "";
    if (t.dataset.cat !== undefined) {
      const c = t.dataset.cat;
      draft.cats = CATEGORIES.filter((x) => (x === c ? t.checked : draft.cats.includes(x)));
    } else if (t.dataset.order) {
      draft.shuffle = t.dataset.order === "shuffle";
    } else if (t.dataset.setup) {
      const [a, b] = t.dataset.setup.split(".");
      if (b) draft[a][b] = +t.value; else draft[a] = +t.value;
    }
    renderSetup();
  }

  function renderTeams() {
    const pot = potOf();
    $("teams").innerHTML = `<h2>Teams</h2><div class="team-grid">` + S.teams.map((t, i) => `
      <div class="team-card">
        <input class="team-name" value="${esc(t.name)}" data-rename="${i}" aria-label="Team ${i + 1} name">
        <input class="team-score" type="number" value="${t.score}" data-score="${i}" aria-label="Team ${i + 1} score">
        <div class="row">
          <button data-add="${i}:-10">−10</button><button data-add="${i}:-1">−1</button>
          <button data-add="${i}:1">+1</button><button data-add="${i}:10">+10</button>
        </div>
        ${S.screen !== "fm" ? `<button class="primary award" data-award="${i}" ${rs().awarded !== null || !pot ? "disabled" : ""}>Award ${pot} pts →</button>` : ""}
      </div>`).join("") + `</div>`;
  }

  function renderRound() {
    const el = $("roundPanel");
    const p = slot(), r = roundQ(), st = rs();
    const multTxt = p.mult > 1 ? `<span class="badge">×${p.mult}</span>` : "";
    const awarded = st.awarded !== null
      ? `<div class="awarded">Awarded <b>${st.awardedAmount}</b> to <b>${esc(S.teams[st.awarded].name)}</b>
           — further reveals don't add points. <button data-act="undoAward">Undo award</button></div>` : "";

    const played = playedQs();
    const where = new Map(S.plan.map((x, i) => [x.q, i]));
    const label = (q, i) => {
      const tags = [];
      if (played.has(i) && i !== p.q) tags.push("✓ played");
      else if (where.has(i) && where.get(i) !== S.round) tags.push(`Round ${where.get(i) + 1}`);
      return (tags.length ? `[${tags.join(", ")}] ` : "") + q.question;
    };
    const maxOpts = [3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === p.max ? "selected" : ""}>${n === 8 ? "All (up to 8)" : n}</option>`).join("");
    const bq = BANK[p.q];
    const offBoard = bq ? bq.answers.slice(r.answers.length) : [];
    const catBadge = bq ? `<span class="cat-badge" title="${esc(bq.source)}">${esc(bq.category)}</span>` : "";
    const multOpts = [[1, "Single"], [2, "Double"], [3, "Triple"]]
      .map(([m, t]) => `<option value="${m}" ${m === p.mult ? "selected" : ""}>×${m} ${t}</option>`).join("");

    el.innerHTML = `
      <div class="round-nav">
        <button data-act="prev" ${S.round === 0 ? "disabled" : ""}>‹ Prev</button>
        <h2>Round ${S.round + 1} of ${S.plan.length} ${multTxt}</h2>
        <button data-act="next" ${S.round >= S.plan.length - 1 ? "disabled" : ""}>Next ›</button>
        <button data-act="addRound">+ Add round</button>
        <span class="spacer"></span>
        <label class="check"><input type="checkbox" id="showQ" ${S.showQuestion ? "checked" : ""}> Show question on display</label>
        <button data-act="resetRound" class="danger-ghost">Reset round</button>
      </div>
      <div class="round-setup">
        <select id="qPick" class="q-pick">${optionsHtml(BANK, p.q, label)}</select>
        <label>Points <select id="multPick">${multOpts}</select></label>
        <label>Answers on board <select id="maxPick">${maxOpts}</select>
          <span class="dim">of ${r.total}</span></label>
        ${S.plan.length > 1 ? `<button data-act="removeRound" class="danger-ghost small">Remove round</button>` : ""}
      </div>
      <p class="host-question">${catBadge}${esc(r.question) || "<span class='dim'>Pick a question above.</span>"}</p>
      <div class="answers">
        ${r.answers.map((a, i) => `
          <button class="answer ${st.revealed[i] ? "on" : ""}" data-reveal="${i}">
            <span class="n">${i + 1}</span>
            <span class="t">${esc(a.text)}</span>
            <span class="p">${a.points}</span>
            <span class="state">${st.revealed[i] ? "Shown" : "Reveal"}</span>
          </button>`).join("")}
      </div>
      ${offBoard.length ? `<p class="off-board"><b>Not on the board</b> (real survey answers, but too low to make it):
        ${offBoard.map((a) => `${esc(a.text)} <span class="dim">${a.points}</span>`).join(" · ")}</p>` : ""}
      <div class="round-controls">
        <div class="pot-box"><span>Pot</span><b>${potOf(st)}</b></div>
        <div class="strike-box">
          <span class="dots">${[1, 2, 3].map((n) => `<i class="${st.strikes >= n ? "on" : ""}">✕</i>`).join("")}</span>
          <button class="danger" data-act="strike">Strike (X)</button>
          <button data-act="singleX">Single X (Z)</button>
          <button data-act="clearStrikes">Clear</button>
        </div>
        <button data-act="revealRemaining">Reveal remaining (no points)</button>
      </div>
      ${awarded}`;
  }

  function updateTimerEl() {
    const t = $("fmTimer");
    if (t) { t.textContent = timer.remaining; t.classList.toggle("running", timer.running); }
  }
  function renderFmTimerButtons() {
    const b = $("timerToggle");
    if (b) b.textContent = timer.running ? "Pause" : "Resume";
  }

  function fmTotalsHtml() {
    let total = 0;
    S.fm.p.forEach((pl) => pl.forEach((c) => { if (c.showPoints) total += fmPoints(c); }));
    const sum = (p) => S.fm.p[p].reduce((s, c) => s + fmPoints(c), 0);
    return `Shown <b>${total}</b> / ${FM_TARGET} · entered P1 ${sum(0)} + P2 ${sum(1)} = ${sum(0) + sum(1)}`;
  }
  function updateFmTotals() {
    const el = $("fmTotals");
    if (el) el.innerHTML = fmTotalsHtml();
  }

  function renderFm() {
    const fm = S.fm;

    const cell = (p, i) => {
      const c = fm.p[p][i];
      return `<div class="fm-entry ${fm.active === p ? "active" : ""}">
        <input class="fm-text" placeholder="Player ${p + 1} answer" value="${esc(c.text)}" data-fm="${p}:${i}:text">
        <input class="fm-pts" placeholder="pts" inputmode="numeric" value="${esc(c.points)}" data-fm="${p}:${i}:points">
        <button class="${c.showText && c.showPoints ? "on" : ""}" data-fmboth="${p}:${i}" title="Show answer, then points">Reveal</button>
        <button class="small ${c.showText ? "on" : ""}" data-fmtext="${p}:${i}" title="Toggle answer text">A</button>
        <button class="small ${c.showPoints ? "on" : ""}" data-fmpts="${p}:${i}" title="Toggle points">#</button>
      </div>`;
    };

    if (!S.fmList.length) {
      $("fmPanel").innerHTML = `<h2>Fast Money</h2><p class="dim">This game has no Fast Money rounds. Add some in Game setup on the Title screen.</p>`;
      return;
    }
    const n = S.fmList.length;
    $("fmPanel").innerHTML = `
      <div class="fm-top">
        ${n > 1 ? `<button data-fmgo="${S.fmIdx - 1}" ${S.fmIdx === 0 ? "disabled" : ""}>‹</button>` : ""}
        <h2>Fast Money${n > 1 ? ` ${S.fmIdx + 1} of ${n}` : ""}</h2>
        ${n > 1 ? `<button data-fmgo="${S.fmIdx + 1}" ${S.fmIdx === n - 1 ? "disabled" : ""}>›</button>` : ""}
        <div class="fm-timer-box">
          <b id="fmTimer">${timer.remaining}</b>
          <button class="primary" data-act="timerP1">Start P1 (${FM_SECONDS[0]}s)</button>
          <button class="primary" data-act="timerP2">Start P2 (${FM_SECONDS[1]}s)</button>
          <button id="timerToggle" data-act="timerToggle">${timer.running ? "Pause" : "Resume"}</button>
          <button data-act="timerMinus">−1</button><button data-act="timerPlus">+1</button>
          <button data-act="timerReset">Reset</button>
        </div>
      </div>
      <div class="fm-opts">
        <span>Cheat-sheet clicks fill in:</span>
        <button class="${fm.active === 0 ? "on" : ""}" data-active="0">Player 1</button>
        <button class="${fm.active === 1 ? "on" : ""}" data-active="1">Player 2</button>
        <label class="check"><input type="checkbox" id="hideP1" ${fm.hideP1 ? "checked" : ""}> Hide Player 1's answers on display</label>
        <button data-act="fmDuplicate">Duplicate! (buzz)</button>
        <button class="primary" data-act="fmRevealAll">Reveal all answers</button>
        <span class="spacer"></span>
        <span class="fm-total" id="fmTotals">${fmTotalsHtml()}</span>
        <button class="danger-ghost" data-act="fmClear">Clear all</button>
      </div>
      <div class="fm-rows">
        ${[0, 1, 2, 3, 4].map((i) => fmQ(i)).map((q, i) => `
          <div class="fm-row">
            <div class="fm-q"><span class="n">${i + 1}</span>
              ${FM_BANK[S.fm.q[i]] ? `<span class="cat-badge">${esc(FM_BANK[S.fm.q[i]].category)}</span>` : ""}
              <select class="q-pick" data-fmq="${i}">${optionsHtml(FM_BANK, S.fm.q[i])}</select></div>
            <div class="chips">${(q.answers || []).map((a, k) =>
              `<button class="chip" data-pick="${i}:${k}">${esc(a.text)} <b>${a.points}</b></button>`).join("")}</div>
            <div class="fm-pair">${cell(0, i)}${cell(1, i)}</div>
          </div>`).join("")}
      </div>`;
  }

  function renderSounds() {
    $("soundPanel").innerHTML = `
      <div class="sound-top">
        <h2>Sound board</h2>
        <label class="vol">Volume <input type="range" min="0" max="1" step="0.05" value="${Sound.volume}" id="vol"></label>
        <button class="danger" data-act="stopAll">Stop all (Esc)</button>
      </div>
      <div class="sounds">
        ${SOUND_KEYS.map(([k, label]) => `
          <button class="sound" data-sound="${k}" ${Sound.urls[k] ? "" : "disabled"}>
            <b>${label}</b><small>${Sound.urls[k] ? esc(Sound.urls[k].replace(/^sounds\//, "")) : "file not found"}</small>
          </button>`).join("")}
      </div>
      <p class="hint">Put your own files in <code>sounds/custom/</code> named <code>intro.mp3</code>, <code>strike.mp3</code>, etc., then reload this page.</p>`;
  }

  function renderQInfo() {
    const info = window.FO_QUESTIONS_INFO || { warnings: [] };
    const el = $("qinfo");
    const w = info.warnings || [];
    const files = info.files || [];
    el.classList.toggle("warn", w.length > 0 || !files.length);
    el.innerHTML = (files.length
      ? `Questions from ${files.map((f) => `<code>${esc(f.file)}</code> (${f.count} main, ${f.fmCount} Fast Money)`).join(" + ")}.
         Edit a file and reload this page to update.`
      : "") +
      (w.length ? `<ul>${w.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join("")}${w.length > 12 ? `<li>…and ${w.length - 12} more</li>` : ""}</ul>` : "");
  }

  // ---------- phone buzzers ----------
  let lastBuzzHtml = "";
  let qrFor = null;
  function renderBuzz() {
    const el = $("buzzPanel");
    el.hidden = S.screen === "fm";
    const status = buzz.team !== null
      ? `<div class="buzz-status hit t${buzz.team}">🔔 <b>${esc(S.teams[buzz.team].name)}</b>
           ${buzz.name ? `<span>— ${esc(buzz.name)}</span>` : ""} buzzed in first</div>`
      : `<div class="buzz-status">Ready: waiting for a buzz…</div>`;
    let html = `
      <div class="buzz-top">
        <h2>Buzzers</h2>
        ${status}
        <button class="primary" data-act="buzzReset">Reset buzzers (R)</button>
      </div>
      <div class="buzz-cols">`;
    if (ch.mode === "local") {
      html += `<div class="buzz-col"><h3>Phones</h3><p class="dim">Phone buzzers need the game server. Start the game with
        <code>start.command</code> (or <code>python3 server.py</code>) instead of another web server.</p></div>`;
    } else {
      const now = Date.now();
      const byTeam = [[], []];
      phones.forEach((p, id) => {
        if (now - p.t > 6000) { phones.delete(id); return; }
        if (byTeam[p.team]) byTeam[p.team].push(p.name || "phone");
      });
      const toggle = `<label class="check phones-toggle"><input type="checkbox" id="phonesOn" ${phonesOn ? "checked" : ""}>
          Allow phone buzzers</label>`;
      if (!phonesOn) {
        html += `<div class="buzz-col"><h3>Phones</h3>${toggle}
          <p class="phones-off">Phone buzzers are <b>off</b>. The TV doesn't show the join code, and the game
            ignores any phone that tries to buzz. Physical buttons still work.</p></div>`;
      } else html += `
        <div class="buzz-col"><h3>Phones</h3>${toggle}
        <div class="buzz-info">
          <div class="qr" id="buzzQr"></div>
          <div>
            <p>Players open <code>${esc(buzzerUrl || "…")}</code> on their phone (same Wi-Fi), or scan the code.
               The title screen on the TV shows the code too.</p>
            ${S.teams.map((t, i) => `<p><b>${esc(t.name)}:</b> ${byTeam[i].length
              ? `${byTeam[i].length} phone${byTeam[i].length > 1 ? "s" : ""} (${byTeam[i].map(esc).join(", ")})`
              : "<span class='dim'>no phones yet</span>"}</p>`).join("")}
            <p class="dim">Buzzers reset automatically when you change rounds.</p>
          </div>
        </div></div>`;
    }
    html += hwPanelHtml() + `</div>`;
    if (html === lastBuzzHtml) return; // don't redraw (and eat clicks) when nothing changed
    lastBuzzHtml = html;
    el.innerHTML = html;
    qrFor = null;
    drawQr();
  }
  // ---------- physical buzzers (USB game controllers / arcade encoders, or keyboard keys) ----------
  // A binding is { kind: "pad", id, index, button } or { kind: "key", code }.
  const HW_KEY = "family-faceoff-hw-buzzers";
  let hw = (() => { try { return JSON.parse(localStorage.getItem(HW_KEY)) || [null, null]; } catch { return [null, null]; } })();
  let learning = null;      // team index waiting for a press
  let lastInput = "";       // "Gamepad … button 3" for troubleshooting
  const padPrev = new Map(); // "padIndex:button" -> pressed last poll
  const saveHw = () => localStorage.setItem(HW_KEY, JSON.stringify(hw));

  const describe = (b) => !b ? "not set"
    : b.kind === "key" ? `key “${b.code.replace(/^Key|^Digit/, "")}”`
    : `${b.id.split("(")[0].trim() || "controller"}, button ${b.button + 1}`;

  function hwPanelHtml() {
    const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
    return `
      <div class="buzz-col"><h3>Physical buttons</h3>
        ${S.teams.map((t, i) => `<div class="hw-row">
          <b>${esc(t.name)}:</b>
          <span class="${hw[i] ? "" : "dim"}">${learning === i ? "<span class='learning'>Press the button now…</span>" : esc(describe(hw[i]))}</span>
          <button class="small" data-learn="${i}">${learning === i ? "Cancel" : hw[i] ? "Re-learn" : "Learn"}</button>
          ${hw[i] ? `<button class="small danger-ghost" data-unlearn="${i}">Clear</button>` : ""}
        </div>`).join("")}
        <p class="dim">Controllers seen: ${pads.length ? pads.map((p) => esc(p.id.split("(")[0].trim())).join(", ")
          : "none yet. Plug in the encoder and press a button once."}${lastInput ? `<br>Last press: ${esc(lastInput)}` : ""}</p>
        <p class="dim">Keep this window visible on the Mac so it can read the buttons. Any key works too.</p>
      </div>`;
  }

  function hwBuzz(team) {
    if (S.screen === "fm") return;
    if (ch.mode === "server") {
      fetch("api/buzz", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ team, id: `button-${team}`, name: "" }) }).catch(() => {});
    } else if (buzz.team === null) {
      buzz = { team, name: "", seq: buzz.seq + 1 };
      Sound.play("buzzin"); broadcast(); renderBuzz();
    }
  }

  // An input happened: either finish learning, or buzz if it's bound. Returns true if used.
  function hwInput(binding, label) {
    lastInput = label;
    if (learning !== null) {
      const other = hw[1 - learning];
      if (other && JSON.stringify(other) === JSON.stringify(binding)) {
        lastInput = `${label} — already used by ${S.teams[1 - learning].name}`;
      } else {
        hw[learning] = binding; saveHw(); learning = null;
      }
      renderBuzz();
      return true;
    }
    const team = hw.findIndex((b) => b && (b.kind === binding.kind) &&
      (b.kind === "key" ? b.code === binding.code
        : b.button === binding.button && b.id === binding.id && (b.index === binding.index || !samePadTwice(b.id))));
    renderBuzz();
    if (team < 0) return false;
    hwBuzz(team);
    return true;
  }
  const samePadTwice = (id) => [...navigator.getGamepads()].filter((p) => p && p.id === id).length > 1;

  function pollPads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      p.buttons.forEach((btn, i) => {
        const key = `${p.index}:${i}`;
        const down = btn.pressed || btn.value > 0.5;
        if (down && !padPrev.get(key)) {
          hwInput({ kind: "pad", id: p.id, index: p.index, button: i }, `${p.id.split("(")[0].trim()}, button ${i + 1}`);
        }
        padPrev.set(key, down);
      });
    }
  }
  (function loop() { pollPads(); requestAnimationFrame(loop); })();
  addEventListener("gamepadconnected", () => renderBuzz());
  addEventListener("gamepaddisconnected", () => renderBuzz());

  function drawQr() {
    const box = $("buzzQr");
    if (!box || !buzzerUrl || !phonesOn || qrFor === buzzerUrl || !window.qrcode) return;
    const qr = qrcode(0, "M");
    qr.addData(buzzerUrl); qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    qrFor = buzzerUrl;
  }

  function renderAll() {
    renderTop();
    renderTeams();
    renderBuzz();
    renderSetup();
    if (S.screen === "fm") renderFm(); else renderRound();
    renderSounds();
  }

  // =====================================================================
  //  INPUT WIRING (event delegation)
  // =====================================================================
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.screen) return A.screen(d.screen);
    if (d.fmgo !== undefined) return A.fmGo(+d.fmgo);
    if (d.title) {
      gameTitle = d.title; localStorage.setItem(TITLE_KEY, gameTitle);
      broadcast(); renderSetup(); return;
    }
    if (d.theme) {
      theme = d.theme; localStorage.setItem(THEME_KEY, theme);
      broadcast(); renderSetup(); return;
    }
    if (d.learn !== undefined) { learning = learning === +d.learn ? null : +d.learn; b.blur(); return renderBuzz(); }
    if (d.unlearn !== undefined) { hw[+d.unlearn] = null; saveHw(); return renderBuzz(); }
    if (d.reveal) return A.toggleReveal(+d.reveal);
    if (d.award) return A.award(+d.award);
    if (d.add) { const [t, n] = d.add.split(":"); return A.addScore(+t, +n); }
    if (d.sound) return Sound.play(d.sound);
    if (d.active) return A.fmSetActive(+d.active);
    if (d.pick) { const [i, k] = d.pick.split(":").map(Number); return A.fmPick(i, fmQ(i).answers[k]); }
    if (d.fmboth) { const [p, i] = d.fmboth.split(":").map(Number); return A.fmRevealBoth(p, i); }
    if (d.fmtext) { const [p, i] = d.fmtext.split(":").map(Number); return A.fmShowText(p, i); }
    if (d.fmpts) { const [p, i] = d.fmpts.split(":").map(Number); return A.fmShowPoints(p, i); }
    switch (d.act) {
      case "prev": return A.goRound(S.round - 1);
      case "next": return A.goRound(S.round + 1);
      case "strike": return A.strike();
      case "singleX": return A.singleX();
      case "clearStrikes": return A.clearStrikes();
      case "undoAward": return A.undoAward();
      case "resetRound": return A.resetRound();
      case "addRound": return A.addRound();
      case "removeRound": return A.removeRound();
      case "revealRemaining": return A.revealRemaining();
      case "stopAll": return Sound.stopAll();
      case "timerP1": return A.timerStart(0);
      case "timerP2": return A.timerStart(1);
      case "timerToggle": return timer.running ? A.timerPause() : A.timerStart();
      case "timerReset": return A.timerReset();
      case "timerMinus": return A.timerAdjust(-1);
      case "timerPlus": return A.timerAdjust(1);
      case "fmDuplicate": return A.fmDuplicate();
      case "fmRevealAll": return A.fmRevealAll();
      case "fmClear": return A.fmClear();
      case "buzzReset": return A.buzzReset();
      case "applySetup": return A.applySetup();
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.fm) { const [p, i, f] = t.dataset.fm.split(":"); A.fmInput(+p, +i, f, t.value); }
    if (t.id === "vol") Sound.setVolume(+t.value);
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.closest("#setupPanel")) return setupChange(t);
    if (t.dataset.rename) A.rename(+t.dataset.rename, t.value);
    if (t.dataset.score) A.setScore(+t.dataset.score, t.value);
    if (t.id === "showQ") { S.showQuestion = t.checked; commit(); }
    if (t.id === "hideP1") A.fmHideP1(t.checked);
    if (t.id === "phonesOn") {
      phonesOn = t.checked;
      localStorage.setItem(PHONES_KEY, phonesOn ? "on" : "off");
      sendPhones(); broadcast(); lastBuzzHtml = ""; renderBuzz();
    }
    if (t.id === "qPick" && t.value !== "") { A.pickQuestion(+t.value); t.blur(); }
    if (t.id === "multPick") { A.setMult(+t.value); t.blur(); }
    if (t.id === "maxPick") { A.setMax(+t.value); t.blur(); }
    if (t.dataset.fmq !== undefined && t.value !== "") { A.fmPickQuestion(+t.dataset.fmq, +t.value); }
  });

  document.addEventListener("keydown", (e) => {
    if (dialogOpen) return;
    if (e.target.matches("input, textarea, select")) {
      if (e.key === "Enter") e.target.blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // physical buzzers that act like keyboards (and learning a key)
    if (learning !== null && e.code === "Escape") { learning = null; return renderBuzz(); }
    if (!e.repeat && (learning !== null || hw.some((b) => b && b.kind === "key" && b.code === e.code))) {
      e.preventDefault();
      return hwInput({ kind: "key", code: e.code }, `key “${e.key}”`);
    }
    const k = e.key.toLowerCase();
    if (k === "escape") return Sound.stopAll();
    if (k === "b") return Sound.play("buzzin");
    if (k === "r") return A.buzzReset();
    if (S.screen === "fm") return;
    if (/^[1-8]$/.test(k)) return A.toggleReveal(+k - 1);
    if (k === "x") return A.strike();
    if (k === "z") return A.singleX();
    if (k === "arrowleft") return A.goRound(S.round - 1);
    if (k === "arrowright") return A.goRound(S.round + 1);
  });

  $("openDisplay").addEventListener("click", () => {
    window.open("display.html", "faceoff-display", "popup,width=1280,height=720");
  });
  $("quitGame").addEventListener("click", async () => {
    if (!(await ask("Quit the game? This stops the game server. The TV shows \"Thanks for playing!\" and the phone buzzers stop working. Scores are kept for next time.", "Quit game"))) return;
    clearInterval(timer.handle); timer.running = false;
    Sound.stopAll();
    let msg;
    try {
      const r = await fetch("api/quit", { method: "POST" });
      msg = r.ok ? "The game server has stopped. You can close this window (and the Terminal window)."
                 : "This server can't be stopped from here. Close the Terminal window running it instead.";
    } catch {
      msg = "Couldn't reach the game server. It may already be stopped. Close the Terminal window running it.";
    }
    const wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = `<div class="modal-box"><p><b>Thanks for playing!</b></p><p>${esc(msg)}</p></div>`;
    document.body.appendChild(wrap);
    dialogOpen = true; // keep game shortcuts off from here on
  });

  $("newGame").addEventListener("click", async () => {
    if (!(await ask("Start a new game? Scores and reveals will be reset.", "Start new game"))) return;
    clearInterval(timer.handle);
    S = freshState(setup, S.teams.map((t) => t.name)); timer.running = false; timer.remaining = FM_SECONDS[0];
    commit();
  });

  // =====================================================================
  //  DISPLAY LINK
  // =====================================================================
  let lastPong = 0;
  let firstBuzzState = true;
  function onMsg(m) {
    if (m.type === "hello") { lastPong = Date.now(); broadcast(); }
    if (m.type === "pong") {
      if (m.role === "buzzer") phones.set(m.id, { team: m.team, name: m.name, t: Date.now() });
      else lastPong = Date.now();
    }
    if (m.type === "buzzState") {
      const isNewBuzz = m.team !== null && m.seq !== buzz.seq && !firstBuzzState;
      firstBuzzState = false;
      buzz = { team: m.team, name: m.name, seq: m.seq };
      if (isNewBuzz) Sound.play("buzzin");
      broadcast();
      renderBuzz();
      renderTeams();
    }
    updateLink();
  }
  function updateLink() {
    const ok = Date.now() - lastPong < 5000;
    const el = $("linkStatus");
    el.textContent = ok ? "Display: connected" : "Display: not connected";
    el.classList.toggle("ok", ok);
    renderBuzz();
  }
  setInterval(() => {
    ch.send({ type: "ping" });
    if (ch.mode === "server") sendPhones(); // keeps the server in sync even after a restart
    setTimeout(updateLink, 500);
  }, 2000);

  // Show the addresses to type on another computer / phone.
  fetch("api/info").then((r) => (r.ok ? r.json() : null)).then((info) => {
    const url = info && info.displayUrls && info.displayUrls[0];
    if (url) $("lanUrl").innerHTML = `Other computer: <code>${esc(url)}</code>`;
    buzzerUrl = (info && info.buzzerUrls && info.buzzerUrls[0]) || null;
    lastBuzzHtml = ""; renderBuzz(); broadcast();
    sendPhones();
  }).catch(() => {});

  // =====================================================================
  //  BOOT
  // =====================================================================
  renderQInfo();
  renderAll();
  broadcast();
  Sound.resolve().then(renderSounds);
})();
