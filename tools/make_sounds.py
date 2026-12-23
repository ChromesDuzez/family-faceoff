#!/usr/bin/env python3
"""Synthesize the default (original, royalty-free) sound effects.

Pure standard library — no numpy, no ffmpeg. Run from the project root:

    python3 tools/make_sounds.py

Writes WAV files into sounds/default/. Everything here is generated from
math and random noise, so it's safe to commit and share.
"""
import math
import os
import random
import struct
import wave

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sounds", "default")
random.seed(7)


# ---------- primitives ----------

def silence(sec):
    return [0.0] * int(sec * SR)


def mix_into(dst, src, at_sec=0.0, gain=1.0):
    start = int(at_sec * SR)
    need = start + len(src)
    if need > len(dst):
        dst.extend([0.0] * (need - len(dst)))
    for i, s in enumerate(src):
        dst[start + i] += s * gain
    return dst


def osc(kind, phase):
    p = phase % 1.0
    if kind == "sine":
        return math.sin(2 * math.pi * p)
    if kind == "square":
        return 1.0 if p < 0.5 else -1.0
    if kind == "pulse25":
        return 1.0 if p < 0.25 else -1.0
    if kind == "saw":
        return 2.0 * p - 1.0
    if kind == "tri":
        return 4.0 * abs(p - 0.5) - 1.0
    raise ValueError(kind)


def tone(freq, sec, kind="sine", attack=0.005, release=0.05, decay=0.0, vibrato=0.0, glide_to=None):
    n = int(sec * SR)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        f = freq if glide_to is None else freq + (glide_to - freq) * (i / n)
        if vibrato:
            f *= 1 + vibrato * math.sin(2 * math.pi * 5.5 * t)
        phase += f / SR
        env = 1.0
        if t < attack:
            env = t / attack
        if t > sec - release:
            env *= max(0.0, (sec - t) / release)
        if decay:
            env *= math.exp(-decay * t)
        out.append(osc(kind, phase) * env)
    return out


def lowpass(samples, cutoff):
    rc = 1.0 / (2 * math.pi * cutoff)
    a = (1 / SR) / (rc + 1 / SR)
    y = 0.0
    out = []
    for s in samples:
        y += a * (s - y)
        out.append(y)
    return out


def highpass(samples, cutoff):
    rc = 1.0 / (2 * math.pi * cutoff)
    a = rc / (rc + 1 / SR)
    out = []
    prev_x = prev_y = 0.0
    for s in samples:
        y = a * (prev_y + s - prev_x)
        out.append(y)
        prev_x, prev_y = s, y
    return out


def noise_burst(sec, decay):
    return [random.uniform(-1, 1) * math.exp(-decay * i / SR) for i in range(int(sec * SR))]


def write(name, samples, peak=0.89):
    m = max(1e-9, max(abs(s) for s in samples))
    scale = peak / m
    path = os.path.join(OUT, name + ".wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s * scale)) * 32767)) for s in samples))
    print(f"  wrote {os.path.relpath(path)}  ({len(samples) / SR:.2f}s)")


def note(name):
    """'C5' -> Hz. Sharps as 'C#5'."""
    names = {"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4, "F#": -3,
             "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[pitch] + 12 * (octave - 4)) / 12)


# ---------- sounds ----------

def bell(freq, sec=1.6, decay=3.5):
    partials = [(1.0, 1.0), (2.0, 0.45), (2.76, 0.25), (4.07, 0.12), (5.4, 0.06)]
    out = silence(sec)
    for ratio, amp in partials:
        mix_into(out, tone(freq * ratio, sec, "sine", attack=0.002, release=0.1, decay=decay * (0.8 + ratio * 0.35)), gain=amp)
    return out


def make_reveal():
    out = bell(note("E6"), 1.5)
    mix_into(out, bell(note("B6"), 1.3, decay=4.5), 0.0, 0.35)
    return out


def make_strike():
    sec = 0.95
    out = silence(sec)
    for f, k, g in [(98, "square", 0.6), (101.5, "square", 0.6), (147, "saw", 0.5), (196, "pulse25", 0.25)]:
        mix_into(out, tone(f, sec, k, attack=0.004, release=0.06), gain=g)
    out = [math.tanh(2.5 * s) for s in out]  # grit
    return lowpass(out, 3200)


def make_buzzin():
    out = silence(0.42)
    mix_into(out, tone(1175, 0.11, "square", release=0.02), 0.0, 0.5)
    mix_into(out, tone(1568, 0.22, "square", release=0.12), 0.12, 0.5)
    return lowpass(out, 5000)


def make_duplicate():
    out = silence(0.55)
    for at in (0.0, 0.25):
        mix_into(out, tone(196, 0.2, "square", release=0.03), at, 0.6)
        mix_into(out, tone(207.6, 0.2, "square", release=0.03), at, 0.4)
    return lowpass(out, 2500)


def sleigh_bell(sec=0.12):
    burst = highpass(noise_burst(sec, 35), 6000)
    jingle = tone(5200, sec, "sine", attack=0.001, release=0.02, decay=30)
    return [b * 0.8 + j * 0.25 for b, j in zip(burst, jingle)]


def make_intro():
    # An original, bouncy holiday-flavored jingle (C major, ~132 bpm).
    beat = 60 / 132
    melody = [
        ("C5", 0.5), ("E5", 0.5), ("G5", 0.5), ("C6", 1.0), ("A5", 0.5), ("G5", 1.0),
        ("F5", 0.5), ("A5", 0.5), ("G5", 0.5), ("E5", 0.5), ("D5", 0.5), ("E5", 0.5), ("G5", 1.0),
        ("C6", 0.5), ("B5", 0.5), ("A5", 0.5), ("G5", 0.5), ("A5", 0.5), ("B5", 0.5), ("C6", 2.0),
    ]
    bass = ["C3", "C3", "G2", "G2", "F2", "F2", "G2", "G2", "A2", "A2", "G2", "G2", "C3", "G2", "C3", "C3"]
    total = sum(d for _, d in melody) * beat + 1.2
    out = silence(total)
    t = 0.0
    for n, d in melody:
        sec = d * beat
        lead = tone(note(n), sec * 0.95, "pulse25", attack=0.01, release=min(0.15, sec * 0.4), vibrato=0.004)
        lead = lowpass(lead, 4200)
        mix_into(out, lead, t, 0.33)
        mix_into(out, tone(note(n) * 2, sec * 0.9, "sine", release=0.08, decay=3), t, 0.12)
        t += sec
    for i, n in enumerate(bass):
        mix_into(out, lowpass(tone(note(n), beat * 0.9, "tri", release=0.08), 900), i * beat, 0.55)
    steps = int((t / beat) * 2)
    for i in range(steps):
        mix_into(out, sleigh_bell(), i * beat / 2, 0.22 if i % 2 else 0.32)
    # final chord sparkle
    for n in ("C5", "E5", "G5", "C6"):
        mix_into(out, bell(note(n), 1.4, decay=2.5), t - 2 * beat, 0.12)
    return out


def make_roundwin():
    beat = 0.11
    out = silence(2.4)
    for i, n in enumerate(["C5", "E5", "G5", "C6", "E6"]):
        mix_into(out, lowpass(tone(note(n), beat * 1.6, "saw", release=0.05), 3000), i * beat, 0.25)
    for n in ("C5", "E5", "G5", "C6"):
        held = lowpass(tone(note(n), 1.6, "saw", attack=0.02, release=0.6, vibrato=0.006), 2600)
        mix_into(out, held, 5 * beat, 0.2)
    mix_into(out, bell(note("C7"), 1.5, decay=3), 5 * beat, 0.25)
    for i in range(10):
        mix_into(out, sleigh_bell(), 5 * beat + i * 0.09, 0.25)
    return out


def make_applause():
    sec = 5.0
    out = silence(sec)
    claps = int(sec * 140)
    for _ in range(claps):
        at = random.uniform(0, sec - 0.05)
        clap = highpass(lowpass(noise_burst(0.03, random.uniform(90, 160)), random.uniform(2500, 5500)), 500)
        # swell in, hold, fade out
        if at < 0.6:
            g = at / 0.6
        elif at > sec - 1.8:
            g = max(0.0, (sec - at) / 1.8)
        else:
            g = 1.0
        mix_into(out, clap, at, g * random.uniform(0.3, 1.0))
    return out


def make_timeup():
    out = silence(1.05)
    for i in range(3):
        mix_into(out, tone(440, 0.24, "square", release=0.03), i * 0.33, 0.5)
        mix_into(out, tone(466, 0.24, "square", release=0.03), i * 0.33, 0.4)
    return lowpass(out, 3000)


def main():
    os.makedirs(OUT, exist_ok=True)
    print("Synthesizing default sounds...")
    for name, fn in [
        ("intro", make_intro), ("reveal", make_reveal), ("strike", make_strike),
        ("buzzin", make_buzzin), ("duplicate", make_duplicate), ("roundwin", make_roundwin),
        ("applause", make_applause), ("timeup", make_timeup),
    ]:
        write(name, fn())


if __name__ == "__main__":
    main()
