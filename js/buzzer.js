// Phone buzzer: pick a team, tap the big button. The server decides who was first.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = "family-faceoff-buzzer";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const me = {
    id: saved.id || Math.random().toString(36).slice(2) + Date.now().toString(36),
    team: saved.team ?? null,
    name: saved.name || "",
  };
  const save = () => localStorage.setItem(KEY, JSON.stringify(me));
  save();

  let teamNames = ["Team 1", "Team 2"];
  let buzzState = { team: null, id: null, name: null };
  let online = false;
  let waiting = false; // a tap is on its way to the server

  const ch = FO.connect(onMsg, { serverOnly: true, onStatus: (ok) => { online = ok; render(); } });

  let ended = false;
  let phonesOff = false; // the host turned phone buzzers off
  function onMsg(m) {
    if (m.type === "quit") { ended = true; render(); return; }
    if (m.type === "view") ended = false;
    if (m.type === "view" && m.view && m.view.teams) {
      teamNames = m.view.teams.map((t) => t.name);
      if (m.view.theme) document.documentElement.dataset.theme = m.view.theme;
      render();
    } else if (m.type === "buzzState") {
      buzzState = m;
      phonesOff = m.phones === false;
      waiting = false;
      if (m.team !== null && m.id === me.id && navigator.vibrate) navigator.vibrate([80, 40, 80]);
      render();
    } else if (m.type === "ping" && me.team !== null) {
      ch.send({ type: "pong", role: "buzzer", id: me.id, team: me.team, name: me.name });
    }
  }

  function render() {
    document.querySelectorAll(".team-btn").forEach((b) => (b.querySelector("span").textContent = teamNames[b.dataset.team]));
    $("setupStatus").textContent = online ? "" : "Connecting to the game…";
    $("setup").hidden = me.team !== null;
    $("buzz").hidden = me.team === null;
    if (me.team === null) return;

    document.body.className = `t${me.team}`;
    $("myTeam").textContent = teamNames[me.team];
    $("myName").textContent = me.name;

    let text = "BUZZ!", status = "", cls = "";
    if (ended) {
      cls = "locked"; text = "BYE!"; status = "The game has ended. Thanks for playing!";
    } else if (phonesOff) {
      cls = "locked"; text = "OFF"; status = "Phone buzzers are turned off for this game.";
    } else if (!online) {
      cls = "offline locked"; status = "Reconnecting… make sure you're on the same Wi-Fi as the game.";
    } else if (waiting) {
      text = "…";
    } else if (buzzState.team !== null) {
      const who = buzzState.name ? `${buzzState.name} (${teamNames[buzzState.team]})` : teamNames[buzzState.team];
      if (buzzState.id === me.id) { cls = "won"; text = "FIRST!"; status = "You buzzed in first!"; }
      else if (buzzState.team === me.team) { cls = "won"; text = "TEAM!"; status = `${who} buzzed in for your team.`; }
      else { cls = "locked"; text = "LOCKED"; status = `${who} buzzed in first.`; }
    } else {
      status = "Tap as soon as you know the answer!";
    }
    document.body.className += " " + cls;
    $("btnText").textContent = text;
    $("status").textContent = status;
  }

  // Fire on touch-down (not click) so the tap goes out as fast as possible.
  $("button").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (ended || phonesOff || !online || waiting || buzzState.team !== null) return;
    waiting = true;
    $("button").classList.add("pressed");
    render();
    fetch("api/buzz", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: me.team, id: me.id, name: me.name }),
    }).then((r) => r.json()).then((res) => {
      // The buzzState broadcast normally arrives too; this covers a slow stream.
      if (res.phonesOff) phonesOff = true;
      if (!res.won) { waiting = false; render(); }
    }).catch(() => { waiting = false; render(); });
  });
  const release = () => $("button").classList.remove("pressed");
  $("button").addEventListener("pointerup", release);
  $("button").addEventListener("pointercancel", release);
  $("button").addEventListener("contextmenu", (e) => e.preventDefault());

  document.querySelectorAll(".team-btn").forEach((b) => b.addEventListener("click", () => {
    me.team = +b.dataset.team;
    me.name = $("name").value.trim();
    save(); render();
  }));
  $("change").addEventListener("click", () => {
    me.team = null; $("name").value = me.name; save(); render();
  });

  $("name").value = me.name;
  render();
})();
