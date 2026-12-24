# Family Face-Off buzzers for a Raspberry Pi Pico / Pico 2 (W/H/WH) running CircuitPython.
#
# The Pico shows up on the Mac as a USB keyboard. Each buzzer button "holds down"
# its own key while it's pressed. In the host console's Buzzers panel, click
# Learn next to a team and press that team's button.
#
# Wiring (no resistors needed; the Pico's internal pull-ups are used):
#   Button 1: COM -> any GND pin,  NO -> GP14
#   Button 2: COM -> any GND pin,  NO -> GP15
#   Leave the NC prong and the LED prongs unconnected.
#
# Needs only CircuitPython itself (no extra libraries). Copy this file to the
# CIRCUITPY drive as code.py. It runs every time the Pico is plugged in.

import time

import board
import digitalio
import usb_hid

# ---- settings you can change ----------------------------------------------
# (pin, HID key code). Default keys are Q and P, which the game doesn't use for
# anything else. HID codes: A=0x04 ... Z=0x1D, 1=0x1E ... 0=0x27, F13=0x68 ... F24=0x73
BUTTONS = [
    (board.GP14, 0x14),  # button 1 -> "Q"
    (board.GP15, 0x13),  # button 2 -> "P"
]
DEBOUNCE_S = 0.008  # a press has to be steady this long to count (switches bounce)
# ---------------------------------------------------------------------------

# Find the keyboard that CircuitPython provides over USB by default.
keyboard = None
for dev in usb_hid.devices:
    if dev.usage_page == 0x01 and dev.usage == 0x06:
        keyboard = dev
if keyboard is None:
    raise RuntimeError("No USB keyboard device; is usb_hid turned off in boot.py?")

# Onboard LED blinks while a button is held (handy for checking wiring).
# On a Pico W / Pico 2 W the LED is on the Wi-Fi chip; CircuitPython still calls it board.LED.
try:
    led = digitalio.DigitalInOut(board.LED)
    led.direction = digitalio.Direction.OUTPUT
except Exception:
    led = None

pins = []
for pin, _ in BUTTONS:
    p = digitalio.DigitalInOut(pin)
    p.direction = digitalio.Direction.INPUT
    p.pull = digitalio.Pull.UP  # not pressed = high; pressed connects to GND = low
    pins.append(p)

reported = [False] * len(BUTTONS)  # what the Mac currently thinks is held
raw = [False] * len(BUTTONS)       # latest reading
changed_at = [0.0] * len(BUTTONS)  # when the reading last changed


def send_report():
    # Standard 8-byte keyboard report: [modifiers, reserved, key1 .. key6]
    report = bytearray(8)
    slot = 2
    for i, (_, code) in enumerate(BUTTONS):
        if reported[i] and slot < 8:
            report[slot] = code
            slot += 1
    try:
        keyboard.send_report(report)
    except OSError:
        pass  # USB not ready yet (e.g. the Mac is still setting up the device)


send_report()  # start with nothing pressed
while True:
    now = time.monotonic()
    dirty = False
    for i, p in enumerate(pins):
        down = not p.value
        if down != raw[i]:
            raw[i] = down
            changed_at[i] = now
        elif down != reported[i] and now - changed_at[i] >= DEBOUNCE_S:
            reported[i] = down
            dirty = True
    if dirty:
        send_report()
        if led:
            led.value = any(reported)
    time.sleep(0.001)
