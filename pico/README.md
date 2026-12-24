# Pico buzzers

Turn two arcade buttons into game buzzers with a Raspberry Pi Pico. The Pico
shows up on the Mac as a USB keyboard: button 1 types **Q** and button 2 types
**P**. The game learns which key belongs to which team. One Pico handles both
buttons.

## Parts

- **Raspberry Pi Pico with header pins already attached.** A Pico H, WH,
  2, 2 H, or 2 WH all work. The "H" means the pins come pre-attached, so
  nothing needs soldering. Wi-Fi ("W") isn't needed but doesn't hurt.
- **Two arcade buttons.** Any button with a microswitch works.
- **A way to connect each button to the Pico, 4 wires in all:**
  - Alligator-clip-to-Dupont jumper leads: clip onto the button prong, push
    the Dupont end onto the Pico pin. This is the quickest option. Tape the
    clips down so they don't get knocked off.
  - Or female-to-female Dupont jumpers with **4.8mm (0.187") female
    quick-disconnect** terminals crimped on one end: cut the jumper in half,
    strip about 5mm, and crimp the terminal on. This holds up best.
- **A micro-USB data cable** to plug the Pico into the Mac or a USB hub. Some
  cables only charge; those won't work.

## Wiring

Each button's switch has three prongs: **COM**, **NO**, and **NC**. Use COM and
NO, and leave NC empty. If the switch has only two prongs, use those.

```
Button 1:  COM -> GND     NO -> GP14
Button 2:  COM -> GND     NO -> GP15
```

Any of the Pico's GND pins works, and both buttons can share one. No
resistors are needed. Leave the LED prongs unconnected. The Pico can't power
12V LEDs, and the buttons work fine unlit.

```
          ┌──────── USB ────────┐
    GP0  ─┤ 1                 40├─ VBUS
    GP1  ─┤ 2                 39├─ VSYS
    GND  ─┤ 3                 38├─ GND
     ...                         ...
    GP13 ─┤17                 24├─ GP18
    GND  ─┤18  ◄─ GND         23├─ GND
    GP14 ─┤19  ◄─ Button 1 NO 22├─ GP17
    GP15 ─┤20  ◄─ Button 2 NO 21├─ GP16
          └─────────────────────┘
   (Pico seen from the top, USB end up. Both buttons' COM go to GND.)
```

## Install (about 5 minutes, once)

1. Download CircuitPython for your exact board from
   [circuitpython.org/downloads](https://circuitpython.org/downloads). Search
   for "Pico 2 W" (or whatever you have). You get a `.uf2` file.
2. Hold the **BOOTSEL** button on the Pico while plugging it into the Mac. A
   drive named **RPI-RP2** (or **RP2350**) appears.
3. Drag the `.uf2` file onto that drive. The Pico restarts and shows up as a
   drive named **CIRCUITPY**.
4. Copy [`code.py`](code.py) from this folder onto **CIRCUITPY**, replacing
   the `code.py` that's there.

That's it. From now on the Pico runs the buzzer script every time it's plugged
in. If macOS opens a "Keyboard Setup Assistant" window, close it. macOS may
also warn that CIRCUITPY "wasn't ejected properly" when you unplug the Pico;
that's harmless.

## Check it

- Open TextEdit and press the buttons: you should see `q` and `p`.
- The Pico's small onboard LED lights while a button is held.

If nothing happens, check that each button's wires are on **COM** and **NO**,
and that the other end is on the right Pico pin.

## Use it in the game

1. In the host console's **Buzzers** panel, click **Learn** next to Team 1 and
   press Team 1's button. Do the same for Team 2.
2. During the game, keep the **host window** active on the Mac (click it once).
   The Pico types into whichever window is in front, just like a keyboard.

To use different keys, edit the `BUTTONS` list near the top of `code.py`.
