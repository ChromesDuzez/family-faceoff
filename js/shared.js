// Shared bits between the Host console and the Display screen.
// The two windows talk over a BroadcastChannel (same browser, same origin).
window.FO = {
  CHANNEL: "family-faceoff-v1",
  VIEW_KEY: "family-faceoff-view",
  STATE_KEY: "family-faceoff-state",
  VOLUME_KEY: "family-faceoff-volume",

  // Animate a number inside an element from its current value to `to`.
  tweenNumber(el, to, ms = 700) {
    const from = Number(el.dataset.val ?? to);
    el.dataset.val = to;
    if (from === to) { el.textContent = to; return; }
    cancelAnimationFrame(el._raf);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * eased);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  },

  // Size bucket for answer text so long answers fit on a tile.
  textSize(s) {
    const n = String(s || "").length;
    return n <= 20 ? "" : n <= 26 ? "m" : n <= 40 ? "s" : "xs";
  },

  esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },
};
