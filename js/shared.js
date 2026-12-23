// Shared bits between the Host console and the Display screen.
// The two windows talk over a BroadcastChannel (same browser, same origin).
window.FO = {
  CHANNEL: "family-faceoff-v1",
  VIEW_KEY: "family-faceoff-view",
  STATE_KEY: "family-faceoff-state",
  VOLUME_KEY: "family-faceoff-volume",

  // Message link between host and displays.
  // With server.py running, messages go through the server, so a display can be
  // on another computer. Otherwise (plain file server, file://) it falls back to
  // BroadcastChannel, which only works between windows of the same browser.
  connect(onMessage, { serverOnly = false, onStatus } = {}) {
    let mode = "pending";
    const pending = [];
    let chain = Promise.resolve();
    const post = (msg) => {
      // one request at a time so updates arrive in order
      chain = chain.then(() => fetch("api/send", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(msg),
      })).catch(() => {});
    };
    const bc = new BroadcastChannel(this.CHANNEL);
    const useLocal = () => {
      mode = "local";
      bc.onmessage = (e) => onMessage(e.data);
      pending.splice(0).forEach((m) => bc.postMessage(m));
    };
    if (location.protocol === "file:" && !serverOnly) useLocal();
    else {
      const es = new EventSource("api/stream");
      es.onopen = () => {
        onStatus && onStatus(true);
        if (mode !== "pending") return;
        mode = "server";
        pending.splice(0).forEach(post);
      };
      es.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch {} };
      // No relay on this server: use the same-browser channel. (Once connected,
      // EventSource reconnects by itself if the server restarts.)
      es.onerror = () => {
        onStatus && onStatus(false);
        if (mode === "pending" && !serverOnly) { es.close(); useLocal(); }
      };
    }
    return {
      send(msg) {
        if (mode === "pending") pending.push(msg);
        else if (mode === "server") post(msg);
        else bc.postMessage(msg);
      },
      get mode() { return mode; },
    };
  },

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
