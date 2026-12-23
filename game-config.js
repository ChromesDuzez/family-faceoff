// ============================================================
//  GAME CONFIG — edit this file to set up your game.
//  Reload the Host page after saving (the Display updates itself).
//
//  QUESTIONS are NOT in this file. They live in plain text:
//    questions.txt        (shared / sample set)
//    questions.local.txt  (your private set, git-ignored; loaded first, its categories start checked)
// ============================================================
window.GAME_CONFIG = {
  title: "Holiday Family Face-Off",
  // Titles you can switch between in Game setup (the TV changes right away).
  titleOptions: ["Holiday Family Face-Off", "Family Face-Off"],
  subtitle: "We surveyed 100 relatives...",

  teams: ["Team Tinsel", "Team Eggnog"],

  // Display theme to start with: "classic", "winter" or "fall". You can switch
  // themes any time from Game setup on the host's Title screen.
  theme: "winter",

  // Falling snow (winter) / leaves (fall) on the display. false turns them off.
  snow: true,

  // ---------- SOUNDS ----------
  // Easiest way to use your own sounds: drop a file into sounds/custom/
  // named after the sound (e.g. sounds/custom/strike.mp3). Supported: .mp3 .wav .m4a
  // Or point a sound at any path here, e.g.  strike: "sounds/my-buzzer.mp3"
  // Anything not set falls back to the bundled sounds in sounds/default/.
  sounds: {
    // intro:     "sounds/custom/theme.mp3",
    // reveal:    "",   // answer revealed on the board
    // strike:    "",   // wrong answer X
    // buzzin:    "",   // someone buzzed in on the face-off
    // duplicate: "",   // fast money repeated answer
    // roundwin:  "",   // pot awarded to a team
    // applause:  "",
    // timeup:    "",   // fast money timer hits zero
  },

  // ---------- ROUND PLAN ----------
  // Starting choices for the Game setup panel: one entry per round.
  // multiplier: 1 / 2 / 3.  maxAnswers: how many of the top survey answers go
  // on the board (3–8; leave it out to show all of them, up to 8).
  rounds: [
    { multiplier: 1 },
    { multiplier: 1 },
    { multiplier: 2 },
    { multiplier: 3 },
  ],

  // ---------- FAST MONEY ----------
  // Questions live in questions.txt. The first 5 Fast Money questions are used
  // by default; the host can swap any of them from a dropdown.
  // Starting choices for the Game setup panel on the Title screen. Once you
  // change them there, the panel remembers your choices instead.
  // defaultCategories: ["Christmas"],   // omit to start with every category checked
  fastMoneyRounds: 1,
  fastMoneyTarget: 200,
  fastMoneySeconds: [20, 30],   // timer lengths for player 1, player 2
};
