// Host console: owns the game state, plays sounds, and pushes a "view" to the display.
(() => {
  const CFG = window.GAME_CONFIG;
  const $ = (id) => document.getElementById(id);
  const esc = FO.esc;
  const ch = new BroadcastChannel(FO.CHANNEL);

  // ---------- question banks ----------
  const norm = (q, cat) => ({
    category: q.category || cat || "Questions",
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

  function optionsHtml(bank, selected, labelFor = (q) => q.question) {
    const groups = new Map();
    bank.forEach((q, i) => {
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
  const freshFM = () => ({
    p: [0, 1].map(() => Array.from({ length: 5 }, () => ({ text: "", points: "", showText: false, showPoints: false }))),
    hideP1: false,
    active: 0,
    q: [0, 1, 2, 3, 4].map((i) => (i < FM_BANK.length ? i : null)),
  });
  let slotSeq = 0;
  const freshState = () => ({
    v: 2,
    screen: "title",
    teams: CFG.teams.map((name) => ({ name, score: 0 })),
    round: 0,
    plan: ROUND_PLAN.map((p) => ({ ...p, id: ++slotSeq })),
    slotSeq,
    rounds: {},
    showQuestion: true,
    fm: freshFM(),
  });

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(FO.STATE_KEY));
      if (!s || s.v !== 2 || !s.teams || s.teams.length !== 2 || !s.plan?.length) return null;
      // drop picks that point past the end of the bank (e.g. questions file changed)
      s.plan.forEach((p) => { if (p.q !== null && !BANK[p.q]) p.q = null; });
      s.fm.q = s.fm.q.map((q) => (q !== null && FM_BANK[q] ? q : null));
      s.round = Math.min(Math.max(0, s.round || 0), s.plan.length - 1);
      slotSeq = s.slotSeq || 100;
      return s;
    } catch { return null; }
  }

  let S = loadState() || freshState();
  const timer = { remaining: FM_SECONDS[0], running: false, handle: null };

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
      title: CFG.title, subtitle: CFG.subtitle,
      snow: CFG.snow !== false,
      teams: S.teams,
      timer: timer.remaining, timerRunning: timer.running,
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
      v.fm = { rows, total, target: FM_TARGET };
    }
    return v;
  }

  function broadcast() {
    const view = buildView();
    localStorage.setItem(FO.VIEW_KEY, JSON.stringify(view));
    ch.postMessage({ type: "view", view });
  }

  function commit({ render = true } = {}) {
    localStorage.setItem(FO.STATE_KEY, JSON.stringify(S));
    broadcast();
    if (render) renderAll();
  }

  function sendX(count) { ch.postMessage({ type: "event", name: "x", count }); }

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
    resetRound() {
      if (rs().awarded !== null && !confirm("This round was already awarded. Reset it anyway? (Scores are not changed.)")) return;
      S.rounds[`${slot().id}:${slot().q}`] = freshRound(); commit();
    },
    goRound(i) {
      if (i < 0 || i >= S.plan.length) return;
      S.round = i; S.screen = "round"; commit();
    },
    pickQuestion(q) {
      const st = rs();
      if ((st.revealed.some(Boolean) && st.awarded === null) &&
          !confirm("This round has answers showing and hasn't been awarded. Switch questions anyway?")) { renderRound(); return; }
      slot().q = q; commit();
    },
    setMult(m) { slot().mult = m; commit(); },
    setMax(n) { slot().max = n; commit(); },
    addRound() {
      const used = new Set(S.plan.map((p) => p.q));
      const played = playedQs();
      let q = BANK.findIndex((_, i) => !used.has(i) && !played.has(i));
      S.plan.push({ mult: 1, max: 8, q: q < 0 ? null : q, id: ++slotSeq });
      S.slotSeq = slotSeq;
      S.round = S.plan.length - 1; S.screen = "round"; commit();
    },
    removeRound() {
      if (S.plan.length <= 1) return;
      if (!confirm(`Remove Round ${S.round + 1} from the plan? (Scores are not changed.)`)) return;
      S.plan.splice(S.round, 1);
      S.round = Math.min(S.round, S.plan.length - 1); commit();
    },
    fmPickQuestion(i, q) { S.fm.q[i] = q; commit(); },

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
    fmHideP1(on) { S.fm.hideP1 = on; commit(); },
    fmClear() { if (confirm("Clear all Fast Money answers?")) { S.fm = freshFM(); A.timerReset(); } },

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
    document.querySelectorAll("#screens button").forEach((b) => b.classList.toggle("on", b.dataset.screen === S.screen));
    $("roundPanel").hidden = S.screen === "fm";
    $("fmPanel").hidden = S.screen !== "fm";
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
    const maxOpts = [3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === p.max ? "selected" : ""}>${n}</option>`).join("");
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
      <p class="host-question">${esc(r.question) || "<span class='dim'>Pick a question above.</span>"}</p>
      <div class="answers">
        ${r.answers.map((a, i) => `
          <button class="answer ${st.revealed[i] ? "on" : ""}" data-reveal="${i}">
            <span class="n">${i + 1}</span>
            <span class="t">${esc(a.text)}</span>
            <span class="p">${a.points}</span>
            <span class="state">${st.revealed[i] ? "Shown" : "Reveal"}</span>
          </button>`).join("")}
      </div>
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

    $("fmPanel").innerHTML = `
      <div class="fm-top">
        <h2>Fast Money</h2>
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
        <span class="spacer"></span>
        <span class="fm-total" id="fmTotals">${fmTotalsHtml()}</span>
        <button class="danger-ghost" data-act="fmClear">Clear all</button>
      </div>
      <div class="fm-rows">
        ${[0, 1, 2, 3, 4].map((i) => fmQ(i)).map((q, i) => `
          <div class="fm-row">
            <div class="fm-q"><span class="n">${i + 1}</span>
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
    el.classList.toggle("warn", w.length > 0 || !info.file);
    el.innerHTML = (info.file
      ? `Questions from <code>${esc(info.file)}</code>: ${info.count} main, ${info.fmCount} Fast Money.
         Edit the file and reload this page to update.`
      : "") +
      (w.length ? `<ul>${w.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join("")}${w.length > 12 ? `<li>…and ${w.length - 12} more</li>` : ""}</ul>` : "");
  }

  function renderAll() {
    renderTop();
    renderTeams();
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
      case "fmClear": return A.fmClear();
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.fm) { const [p, i, f] = t.dataset.fm.split(":"); A.fmInput(+p, +i, f, t.value); }
    if (t.id === "vol") Sound.setVolume(+t.value);
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.rename) A.rename(+t.dataset.rename, t.value);
    if (t.dataset.score) A.setScore(+t.dataset.score, t.value);
    if (t.id === "showQ") { S.showQuestion = t.checked; commit(); }
    if (t.id === "hideP1") A.fmHideP1(t.checked);
    if (t.id === "qPick" && t.value !== "") { A.pickQuestion(+t.value); t.blur(); }
    if (t.id === "multPick") { A.setMult(+t.value); t.blur(); }
    if (t.id === "maxPick") { A.setMax(+t.value); t.blur(); }
    if (t.dataset.fmq !== undefined && t.value !== "") { A.fmPickQuestion(+t.dataset.fmq, +t.value); }
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select")) {
      if (e.key === "Enter") e.target.blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "escape") return Sound.stopAll();
    if (k === "b") return Sound.play("buzzin");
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
  $("newGame").addEventListener("click", () => {
    if (!confirm("Start a new game? Scores and reveals will be reset.")) return;
    clearInterval(timer.handle);
    S = freshState(); timer.running = false; timer.remaining = FM_SECONDS[0];
    commit();
  });

  // =====================================================================
  //  DISPLAY LINK
  // =====================================================================
  let lastPong = 0;
  ch.onmessage = (e) => {
    const m = e.data;
    if (m.type === "hello") { lastPong = Date.now(); broadcast(); }
    if (m.type === "pong") lastPong = Date.now();
    updateLink();
  };
  function updateLink() {
    const ok = Date.now() - lastPong < 5000;
    const el = $("linkStatus");
    el.textContent = ok ? "Display: connected" : "Display: not connected";
    el.classList.toggle("ok", ok);
  }
  setInterval(() => { ch.postMessage({ type: "ping" }); setTimeout(updateLink, 500); }, 2000);

  // =====================================================================
  //  BOOT
  // =====================================================================
  renderQInfo();
  renderAll();
  broadcast();
  Sound.resolve().then(renderSounds);
})();
