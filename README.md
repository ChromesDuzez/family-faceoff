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
python3 -m http.server 8765
# then open http://localhost:8765/host.html
```

> Use Chrome, Edge, Safari, or Firefox. Open both windows in the **same
> browser**. They talk to each other through the browser, with no internet
> needed.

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

**Private question sets:** if `questions.local.txt` exists, the game uses it
instead of `questions.txt`. It's git-ignored, so question packs licensed for
personal use stay off GitHub.

**Game settings** are in **`game-config.js`**:

- `title`, `subtitle`, `teams`: what shows on the title screen
- `rounds`: the round plan. Each round has a `multiplier` (1, 2, or 3) and
  `maxAnswers`, the number of top survey answers shown on the board (up to 8).
- `fastMoneyTarget` and `fastMoneySeconds`: the goal (default 200) and the timer
  lengths for each player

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

**Other**
- Team names and scores can be edited directly in the host console.
- The game state survives a page refresh. **New game** resets everything.
- **Esc** stops all sounds.

## Files

```
host.html / js/host.js        host console (game logic + sounds)
display.html / js/display.js  TV display (renders what the host sends)
js/shared.js                  shared helpers
questions.txt                 questions (plain text, shareable)
questions.local.txt           your private questions (git-ignored, optional)
game-config.js                title, teams, round plan, sounds
js/questions.js               reads the question text files
sounds/default/               bundled original sounds
sounds/custom/                your sounds (git-ignored)
tools/make_sounds.py          sound synthesizer
start.command                 double-click launcher for macOS
```
