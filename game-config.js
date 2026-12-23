// ============================================================
//  GAME CONFIG — edit this file to set up your game.
//  Reload the Host page after saving (the Display updates itself).
//
//  QUESTIONS are NOT in this file. They live in plain text:
//    questions.txt        (shared / sample set)
//    questions.local.txt  (your private set; used instead if it exists, git-ignored)
// ============================================================
window.GAME_CONFIG = {
  title: "Holiday Family Face-Off",
  subtitle: "We surveyed 100 relatives...",

  teams: ["Team Tinsel", "Team Eggnog"],

  // Falling snow on the display screen.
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
  // One entry per round. multiplier: 1 / 2 / 3.  maxAnswers: how many of the
  // top survey answers go on the board (max 8).
  // The host picks which question each round uses from a dropdown; by default
  // rounds take the questions from questions.txt in order. You can also add rounds live.
  rounds: [
    { multiplier: 1, maxAnswers: 6 },
    { multiplier: 1, maxAnswers: 6 },
    { multiplier: 2, maxAnswers: 5 },
    { multiplier: 3, maxAnswers: 4 },
  ],

  // ---------- FAST MONEY ----------
  // Questions live in questions.txt. The first 5 Fast Money questions are used
  // by default; the host can swap any of them from a dropdown.
  fastMoneyTarget: 200,
  fastMoneySeconds: [20, 30],   // timer lengths for player 1, player 2
};
