# Holiday Family Face-Off

A two-screen survey-style game-show board for a family party. One window is the
**Display** (on the TV / second monitor). The other is the **Host Console** (on
your laptop) where you reveal answers, show strikes, award points, run Fast
Money, and play sounds.

It's plain HTML and JavaScript with no build step and no dependencies. The only
requirement is Python 3 for a local web server (it comes with macOS).

## Quick start (macOS)

1. Double-click **`start.command`**. The first time, macOS may block it. If so,
   right-click it, choose **Open**, then confirm. Or run `chmod +x start.command`
   first.
2. The Host Console opens in your browser. Click **Open display window**.
3. Drag that window onto the TV and **double-click it** (or press **F**) to go
   fullscreen.

You can also start it by hand:

```bash
cd family-faceoff
python3 server.py
# then open http://localhost:8765/host.html
```

> Use Chrome, Edge, Safari, or Firefox. No internet connection is needed.

## Display on another computer

The display can run on any computer, tablet, or smart TV browser on the same
Wi-Fi as the Mac:

1. Start the game on the Mac with `start.command` (or `python3 server.py`).
2. The host console's top bar shows an address like
   `http://192.168.1.23:8765/display.html`. It's also printed in the Terminal
   window. Open that address on the other computer.
3. If macOS asks whether Python may accept incoming connections, click
   **Allow**.

Don't type `localhost` on the other computer: there it means that computer
itself, not the Mac. Plain `python3 -m http.server` also won't work across
computers, since the windows sync through `server.py`.

Sound still plays from the Mac.

## Phone buzzers

Players can use their phones as buzzers. Phones need to be on the same Wi-Fi
as the Mac, and the game must be started with `start.command` or
`python3 server.py`.

1. Players scan the QR code on the TV's title screen, or open the address shown
   in the host console's **Phone buzzers** panel (like
   `http://192.168.1.23:8765/buzz`).
2. Each player enters their name (optional) and taps their team.
3. They tap the big button to buzz in. The first tap to reach the Mac wins: the
   buzz sound plays, the TV shows the team and player's name, and every other
   phone locks.
4. Press **Reset buzzers** (or **R**) to unlock them. They also reset when you
   change rounds.

The host console lists which phones have joined each team. Players should
keep their phone screen on, since a locked phone reconnects when it wakes up.

**Using physical buttons only?** Untick **Allow phone buzzers** in the
Buzzers panel. The TV stops showing the join code, and the game ignores any
phone that tries to buzz, even one that already has the address. Phones still
connected show "OFF". Physical buttons keep working, and the setting is
remembered. Only the Mac running the game can change it, reset the buzzers,
or update the board, so nobody can cheat from a phone.

## Physical buzzer buttons

Any USB game controller or keyboard-style button can be a buzzer. An arcade
"zero delay" USB encoder with two big buttons works well.

**What I used for two buzzers:**

| Part | Notes |
|------|-------|
| [BEYEE Zero Delay Arcade USB Encoder (4.8mm)](https://www.amazon.com/dp/B07ZQ9W71L) | Shows up on the Mac as a USB game controller, no driver needed. Comes with the USB cable and 2-pin harnesses that end in 4.8mm spade connectors, which push straight onto the buttons. The joystick in the kit isn't needed. |
| [EG STARTS 100mm Big Dome Arcade Buttons, 2-pack](https://www.amazon.com/dp/B01LZMANZ7) | One button per team. Their LEDs need 12V, so they won't light up from USB, but the buttons work fine unlit. |

No soldering or code is needed. One encoder handles both buttons, and it can
plug into the Mac directly or through a USB hub. The encoder's button wires are
short, so it's easiest to mount both buttons on one sturdy box or board between
the two players.

**No encoder? Use a Raspberry Pi Pico instead.** A Pico (about $5–8) can act
as a USB keyboard for both buttons. See [pico/README.md](pico/README.md) for
the parts, wiring, and the ready-made script.

**Wiring an arcade encoder:**

1. Plug each button's harness into any button socket on the encoder board.
2. Push the harness's two spade connectors onto the button's switch, using the
   **COM** and **NO** prongs and leaving **NC** empty. Polarity doesn't matter.
3. Leave the LED prongs alone. 12V LEDs won't light from USB, but the buttons
   still work.
4. Plug the encoder into the Mac by USB.

**Setting them up:** in the host console's **Buzzers** panel, click **Learn**
next to a team and press that team's button. Do the same for the other team.
The settings are saved, so you only do this once. Keyboard keys and other
controllers can be learned the same way.

Physical buttons and phones share the same lockout: whichever buzz arrives
first wins. Keep the host window **visible** on the Mac, because browsers only
read controllers on a visible page. Chrome works best with generic USB
controllers.

## Setting up your questions

Questions live in **`questions.txt`**, a plain text file you can edit in any
text editor:

```
[Christmas]

Q: Name a popular Christmas song.
Jingle Bells - 45
White Christmas - 16
Silent Night - 4

[Fast Money: Christmas]

Q: Name one of Santa's reindeer.
Rudolph - 28
Dasher - 21
```

- `[Category]` starts a group of main-round questions. `[Fast Money: Category]`
  starts a group of Fast Money questions.
- `Q:` starts a question. Each answer goes on its own line, ending in
  ` - points`. Numbering like `1. Answer - 45` also works.
- Lines starting with `#` are comments.

Save the file and reload the Host page. If a line can't be read, the host
console says which line it is.

**Private question sets:** if `questions.local.txt` exists, the game loads it
first and its categories start checked in Game setup. It's git-ignored, so
question packs licensed for personal use stay off GitHub. The samples in
`questions.txt` are still loaded as the **Sample** category, unchecked, so you
can tick it to run a practice game.

**More than 8 answers:** the board shows the top 8 (or fewer, if you set a
lower limit). The host console lists the rest under "Not on the board", so you
can tell a player their answer was in the survey but didn't make the board.

**Game settings** are in **`game-config.js`**:

- `title`, `subtitle`, `teams`: what shows on the title screen
- `rounds`: the round plan. Each round has a `multiplier` (1, 2, or 3) and
  `maxAnswers`, the number of top survey answers shown on the board (up to 8).
- `fastMoneyTarget` and `fastMoneySeconds`: the goal (default 200) and the timer
  lengths for each player

**Game setup:** while the Title screen is showing, the host console has a
**Game setup** panel where you choose:

- which categories to use (every `[Category]` in the questions file is listed)
- how many single, double, and triple rounds to play, up to the number of
  questions in the chosen categories
- how many answers each round type shows on the board
- how many Fast Money rounds to play (5 questions each)
- whether questions go in file order or shuffled
- the title on the TV: "Holiday Family Face-Off" or "Family Face-Off" (add more
  with `titleOptions` in `game-config.js`)
- the display theme: **Classic** (blue and gold), **Winter** (pine and berry
  with snow), or **Fall** (orange and amber with falling leaves). The theme
  switches the TV and phone buzzers right away, with no new game needed.

Click **Start new game with these settings** to apply them. Only questions
from the chosen categories are used, and the in-game question dropdowns hide
the others. The settings are remembered for the next **New game**.

During the game, pick any question for the current round from the dropdown in
the host console. You can also change that round's multiplier and answer count
there, and add or remove rounds. Questions you've already played are marked
`✓ played`. For Fast Money, click an answer chip to fill in the contestant's
answer and points.

## Sounds

Default sounds are in `sounds/default/`. They are synthesized from scratch by
`tools/make_sounds.py`, so they're original and free to share. Regenerate or
tweak them with:

```bash
python3 tools/make_sounds.py
```

To use your own clips, drop `.mp3`, `.wav`, or `.m4a` files into
`sounds/custom/` named `intro`, `reveal`, `strike`, `buzzin`, `duplicate`,
`roundwin`, `applause`, or `timeup` (for example `sounds/custom/strike.mp3`).
You can also point any sound at a file path in `game-config.js`. The sound
board in the host console shows which file each sound is actually using.
`sounds/custom/` is git-ignored.

Sound plays from the **host** window, but macOS sends it to whatever output is
selected. If the TV is connected over HDMI and you want sound from the TV
speakers, pick the TV under **System Settings → Sound → Output**.

## Running the game

**Main rounds**
- Read the question. Press **B** for the buzz-in sound if you like.
- Click an answer (or press **1–8**) to flip it. It dings and adds to the pot,
  times the multiplier.
- Wrong answer: press **X**. This adds a strike and shows 1, 2, or 3 big X's.
  For a face-off miss or a failed steal, press **Z** to show a single X without
  counting it.
- Click **Award N pts →** under the winning team. If you award by mistake, use
  **Undo award**.
- After awarding, flip the remaining answers (or use **Reveal remaining**).
  They won't add points.
- Press **→** for the next round.

**Fast Money**
- Switch to **Fast Money** at the top.
- Click **Start P1**. As they answer, type the answers in, or click the
  cheat-sheet chips. Chips fill in whichever player is selected.
- Click **Reveal** to show the answer, then (after a beat) the points. The
  points ding if they're above 0 and buzz if they're 0.
- Click **Start P2**. This hides Player 1's answers on the display and starts
  the second timer. Use **Duplicate!** when they repeat an answer. Untick
  *Hide Player 1's answers* at the end to show everything.
- Or, when both players are done, click **Reveal all answers** to show every
  answer and its points for both players at once, with no sounds.

**Other**
- Team names and scores can be edited directly in the host console.
- The game is saved as you play. A page refresh (or starting the game again
  later) opens on the Title screen with your scores, rounds, and reveals kept;
  click **Main Rounds** to pick up where you left off. **New game** resets
  everything.
- **Esc** stops all sounds.
- **Quit game** (top right) stops the game server. The TV shows "Thanks for
  playing!" and the phones say the game has ended. Only the Mac running the
  game can quit it. Scores are kept for next time.

## Files

```
host.html / js/host.js        host console (game logic + sounds)
display.html / js/display.js  TV display (renders what the host sends)
js/shared.js                  shared helpers
questions.txt                 questions (plain text, shareable)
questions.local.txt           your private questions (git-ignored, optional)
game-config.js                title, teams, round plan, sounds
js/questions.js               reads the question text files
buzzer.html / js/buzzer.js    phone buzzer page
server.py                     game server (relays updates, decides who buzzed first)
js/vendor/qrcode.js           QR code library (MIT, Kazuhiko Arase)
fonts/                        Barlow Condensed display font (SIL Open Font License, see fonts/OFL.txt)
sounds/default/               bundled original sounds
sounds/custom/                your sounds (git-ignored)
tools/make_sounds.py          sound synthesizer
start.command                 double-click launcher for macOS
```
