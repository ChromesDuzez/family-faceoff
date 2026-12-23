// Loads the plain-text question files and hands them to the host console.
//
// Format (see questions.txt for the full description):
//   [Category]              starts a group of main-round questions
//   [Fast Money: Category]  starts a group of Fast Money questions
//   Q: question text        starts a question
//   Answer text - 45        an answer and its points (leading "1." numbering is fine)
//   # comment               ignored
(() => {
  const ANSWER_RE = /^\s*(?:\d+\s*[.)]\s+)?(.+?)\s*[-–—:]\s*(\d+)\s*$/;

  function parseQuestions(text, fileName = "questions") {
    const main = [], fast = [], warnings = [];
    let category = "Questions", isFast = false, current = null;

    text.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      const where = `${fileName} line ${i + 1}`;
      if (!line || line.startsWith("#")) return;

      const section = line.match(/^\[(.+)\]$/);
      if (section) {
        const fm = section[1].match(/^fast\s*money\s*(?:[:\-–—]\s*(.*))?$/i);
        isFast = !!fm;
        category = (fm ? fm[1] : section[1])?.trim() || (isFast ? "Fast Money" : "Questions");
        current = null;
        return;
      }

      const q = line.match(/^q\s*[:.)]\s*(.+)$/i);
      if (q) {
        current = { category, question: q[1].trim(), answers: [] };
        (isFast ? fast : main).push(current);
        return;
      }

      const a = line.match(ANSWER_RE);
      if (a && current) {
        current.answers.push({ text: a[1].trim(), points: Number(a[2]) });
        return;
      }
      warnings.push(a ? `${where}: answer before any "Q:" line — "${line}"`
                      : `${where}: couldn't read — "${line}" (answers need " - points" at the end)`);
    });

    [...main, ...fast].forEach((q) => {
      if (!q.answers.length) warnings.push(`${fileName}: "${q.question}" has no answers`);
    });
    return { main: main.filter((q) => q.answers.length), fast: fast.filter((q) => q.answers.length), warnings };
  }

  async function fetchText(url) {
    try {
      const r = await fetch(url, { cache: "no-store" });
      return r.ok ? await r.text() : null;
    } catch { return null; }
  }

  // Exposed for tools/tests.
  window.FO_parseQuestions = parseQuestions;

  // Host bootstrap: load every question file that exists, then start the host console.
  // The first file found is the "main" set: its categories start checked in Game setup.
  // Later files (e.g. the samples in questions.txt) add categories that start unchecked.
  window.FO_loadQuestions = async function () {
    const cfg = window.GAME_CONFIG;
    const files = cfg.questionFiles || ["questions.local.txt", "questions.txt"];
    const loaded = [];
    for (const f of files) {
      const text = await fetchText(f);
      if (text !== null) loaded.push({ file: f, ...parseQuestions(text, f) });
    }
    if (!loaded.length) {
      window.FO_QUESTIONS_INFO = { files: [], warnings: [`Couldn't load ${files.join(" or ")}. Start the game with start.command (it needs the local web server).`] };
      return;
    }
    // A category name that appears in two files stays separate, e.g. "Sample (questions.txt)".
    const seen = new Map();
    loaded.forEach((l, n) => [...l.main, ...l.fast].forEach((q) => {
      if (!seen.has(q.category)) seen.set(q.category, n);
      else if (seen.get(q.category) !== n) q.category = `${q.category} (${l.file})`;
      q.source = l.file;
    }));
    window.FO_QUESTIONS_INFO = {
      files: loaded.map((l) => ({ file: l.file, count: l.main.length, fmCount: l.fast.length })),
      warnings: loaded.flatMap((l) => l.warnings),
    };
    const main = loaded.flatMap((l) => l.main), fast = loaded.flatMap((l) => l.fast);
    if (main.length) cfg.questions = main;
    if (fast.length) cfg.fastMoneyQuestions = fast;
    cfg.primaryCategories = [...new Set([...loaded[0].main, ...loaded[0].fast].map((q) => q.category))];
  };
})();
