"""Writes assets/sounds/camera_chime.wav: the short two-note chime that plays
just before the recorded speed camera voice note. Rerun to regenerate:
    python3 scripts/make-camera-chime.py
"""
import math
import struct
import wave

RATE = 44100
OUT = "assets/sounds/camera_chime.wav"

# (start seconds, frequency Hz, length seconds): a rising perfect fifth, A5 then E6.
NOTES = [(0.00, 880.00, 0.42), (0.20, 1318.51, 0.55)]
# Bell partials: (multiple of the base frequency, level, decay rate per second).
PARTIALS = [(1.0, 1.00, 5.0), (2.0, 0.45, 7.0), (3.0, 0.22, 9.5), (4.2, 0.10, 12.0)]
TOTAL = 0.80

samples = [0.0] * int(RATE * TOTAL)
for start, freq, length in NOTES:
    first = int(RATE * start)
    for i in range(int(RATE * length)):
        t = i / RATE
        attack = min(1.0, t / 0.004)
        value = sum(level * math.exp(-decay * t) * math.sin(2 * math.pi * freq * mult * t) for mult, level, decay in PARTIALS)
        if first + i < len(samples):
            samples[first + i] += value * attack

peak = max(abs(s) for s in samples) or 1.0
# Loud on purpose: it has to cut through a ducked navigation voice. Headroom stays under full scale.
scale = 0.92 / peak
fade = int(RATE * 0.03)
for i in range(fade):
    samples[-1 - i] *= i / fade

with wave.open(OUT, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s * scale)) * 32767)) for s in samples))
print("wrote", OUT, f"{TOTAL:.2f}s")
