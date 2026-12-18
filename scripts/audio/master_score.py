"""Masters FARSHORE's score (scripts/audio/compose-score.mjs) into public/audio/farshore/score.

    python -m pip install numpy scipy soundfile   (a virtual environment is fine)
    python -I scripts/audio/master_score.py [--whispers [name ...]]   (--whispers: the whispered phrases alone, or the ones named)

For every stem and stinger rendered in .cache/audio-build/score:

- A concert-hall reverb, synthesised here (decorrelated stereo, early
  reflections, a darker tail than its onset), is added. Loops are convolved
  circularly, so the reverb that rings over the seam is the loop's own tail
  and the file repeats without a click or a gap.
- Each stem is brought to one loudness, plus a small offset per layer, so a
  stem level of 1.0 means the same in every cue: the bed, pulse and drive of
  the Cyclops sit like the bed, pulse and drive of Circe. Three stems at full
  sum to about -19 LUFS; the bed alone sits near -24.
- Stingers get their own targets (victory loudest, interface moments soft).
- Peaks are limited to -1 dBFS, then OGG Vorbis and an MP3 fallback are written.
"""
import json, math, os, sys
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from master_audio import loudness, limit  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, ".cache", "audio-build", "score")
OUT = os.path.join(ROOT, "public", "audio", "farshore", "score")

# Each stem's loudness before the engine's levels (LUFS).
STEM_BASE = -24.0
# Per-layer offsets (dB): the drive punches a little above the bed; the garden's
# drums stay a shade under it.
LAYER = {"bed": 0.0, "pulse": -0.5, "drive": 1.0}
OFFSET = {("lotus", "drive"): -1.5, ("underscore", "bed"): -3.5, ("wrath", "bed"): -1.0, ("menu", "pulse"): -0.5}
STINGER = {"victory": -16.0, "defeat": -20.0, "unlock": -19.0, "begin": -19.0, "chime": -21.0, "correct": -23.0, "wrong": -24.0}

# The room each cue is heard in: (rt60 seconds, wet level, predelay seconds, darkness 0..1).
ROOM = {
    "menu": (2.8, 0.30, 0.025, 0.4), "voyage": (2.2, 0.24, 0.02, 0.35),
    "wrath": (3.6, 0.34, 0.03, 0.55), "underscore": (3.0, 0.32, 0.03, 0.5), "lotus": (3.4, 0.34, 0.03, 0.35),
    "cyclops": (3.0, 0.30, 0.03, 0.6), "aeolus": (2.0, 0.22, 0.015, 0.35), "circe": (2.6, 0.28, 0.025, 0.4),
    "sirens": (3.4, 0.34, 0.035, 0.3), "scylla": (2.4, 0.24, 0.02, 0.5), "calypso": (2.4, 0.26, 0.02, 0.45),
    "bow": (2.2, 0.26, 0.02, 0.4), "stinger": (2.6, 0.26, 0.02, 0.4),
}
CEILING_DB = -1.0


def hall(sr, rt60, predelay, darkness, seed=7):
    """A stereo hall impulse: sparse early reflections, then decorrelated noise whose highs die first."""
    rng = np.random.default_rng(seed)
    n = int(sr * min(6.0, rt60 * 1.6))
    t = np.arange(n) / sr
    ir = np.zeros((n, 2))
    for ch in range(2):
        noise = rng.standard_normal(n)
        # Three bands with their own decay: lows ring longest, highs fade fastest.
        bands = [(butter(2, 300, "lowpass", fs=sr, output="sos"), rt60 * 1.1),
                 (butter(2, [300, 3500], "bandpass", fs=sr, output="sos"), rt60),
                 (butter(2, 3500, "highpass", fs=sr, output="sos"), rt60 * (0.75 - 0.35 * darkness))]
        tail = sum(sosfilt(sos, noise) * np.exp(-6.91 * t / rt) for sos, rt in bands)
        onset = np.clip(t / 0.08, 0, 1) ** 1.5
        ir[:, ch] = tail * onset
        for k in range(10):
            at = int(sr * (0.006 + 0.007 * k + rng.uniform(0, 0.004)))
            if at < n:
                ir[at, ch] += rng.uniform(0.4, 0.9) * (0.82 ** k) * (1 if rng.uniform() > 0.5 else -1) * 6
    shift = int(sr * predelay)
    ir = np.concatenate([np.zeros((shift, 2)), ir])
    ir /= np.sqrt(np.sum(ir ** 2) / 2)
    return ir


def filt(sos, x, sr, loop):
    """An IIR filter; a loop is filtered as if it had already been repeating, so its seam stays continuous."""
    if not loop:
        return sosfilt(sos, x, axis=0)
    warm = x[-min(len(x), int(4 * sr)):]
    return sosfilt(sos, np.concatenate([warm, x]), axis=0)[len(warm):]


def highpass(x, sr, loop, hz=30):
    return filt(butter(2, hz, "highpass", fs=sr, output="sos"), x, sr, loop)


def reverb(x, sr, room, loop):
    rt60, wet, predelay, darkness = room
    ir = hall(sr, rt60, predelay, darkness)
    send = filt(butter(2, 180, "highpass", fs=sr, output="sos"), x, sr, loop)
    out = np.zeros_like(x)
    if loop:
        n = len(x)
        ir = ir[:n]
        for ch in range(2):
            out[:, ch] = np.fft.irfft(np.fft.rfft(send[:, ch], n) * np.fft.rfft(ir[:, ch], n), n)
        return x + wet * out
    n = len(x) + len(ir)
    size = 1 << (n - 1).bit_length()
    y = np.zeros((n, 2))
    for ch in range(2):
        y[:, ch] = np.fft.irfft(np.fft.rfft(send[:, ch], size) * np.fft.rfft(ir[:, ch], size), size)[:n]
    dry = np.concatenate([x, np.zeros((len(ir), 2))])
    full = dry + wet * y
    # Trim the ringing tail once it falls below -66 dB of the peak, with a short fade.
    level = np.max(np.abs(full), axis=1)
    quiet = np.nonzero(level > np.max(level) * 10 ** (-66 / 20))[0]
    end = min(len(full), (quiet[-1] if len(quiet) else len(full)) + int(0.05 * sr))
    full = full[:end]
    fade = min(len(full), int(0.3 * sr))
    full[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2
    return full


def to_gain(x, sr, target):
    return 10 ** ((target - loudness(x, sr)) / 20)


def write(x, sr, base, quality):
    """Vorbis is sample-accurate, so the stems stay in sync and seamless; MP3 is Safari's fallback."""
    os.makedirs(os.path.dirname(base), exist_ok=True)
    x = np.ascontiguousarray(np.clip(x, -1, 1), dtype=np.float32)
    for ext, kw in ((".ogg", dict(format="OGG", subtype="VORBIS", compression_level=quality)),
                    (".mp3", dict(format="MP3", subtype="MPEG_LAYER_III", bitrate_mode="VARIABLE", compression_level=quality))):
        with sf.SoundFile(base + ext, "w", sr, x.shape[1], **kw) as f:
            for i in range(0, len(x), 4096):
                f.write(x[i:i + 4096])


def main():
    whispers_only = "--whispers" in sys.argv
    plan = {"cues": {}, "stingers": {}} if whispers_only else json.load(open(os.path.join(SRC, "plan.json"), encoding="utf-8"))
    report = []
    for cue, info in sorted(plan["cues"].items()):
        for stem in info["stems"]:
            x, sr = sf.read(os.path.join(SRC, f"{cue}-{stem}.wav"), always_2d=True, dtype="float64")
            y = reverb(highpass(x, sr, True), sr, ROOM[cue], loop=True)
            target = STEM_BASE + LAYER[stem] + OFFSET.get((cue, stem), 0.0)
            y = y * to_gain(y, sr, target)
            if np.max(np.abs(y)) > 10 ** (CEILING_DB / 20):
                y = limit(y, sr)
            write(y, sr, os.path.join(OUT, f"{cue}-{stem}"), 0.62)
            report.append((f"{cue}-{stem}", loudness(y, sr), 20 * math.log10(np.max(np.abs(y)) + 1e-12), len(y) / sr))
    for name, info in sorted(plan["stingers"].items()):
        x, sr = sf.read(os.path.join(SRC, f"stinger-{name}.wav"), always_2d=True, dtype="float64")
        y = reverb(highpass(x, sr, False), sr, ROOM["stinger"], loop=False)
        y = y * to_gain(y, sr, STINGER[name])
        if np.max(np.abs(y)) > 10 ** (CEILING_DB / 20):
            y = limit(y, sr)
        write(y, sr, os.path.join(OUT, f"stinger-{name}"), 0.5)
        report.append((f"stinger-{name}", loudness(y, sr), 20 * math.log10(np.max(np.abs(y)) + 1e-12), len(y) / sr))
    whispers = os.path.join(ROOT, ".cache", "audio-build", "whisper")
    named = {a for a in sys.argv[1:] if not a.startswith("--")}
    for name in sorted(os.listdir(whispers)) if os.path.isdir(whispers) else []:
        if named and name[:-4] not in named:
            continue
        x, sr = sf.read(os.path.join(whispers, name), always_2d=True, dtype="float64")
        y = whisperize(x[:, 0], sr)
        y = reverb(np.stack([y, y], axis=1), sr, (2.6, 0.5, 0.03, 0.5), loop=False)
        y = y * to_gain(y, sr, -24.0)
        if np.max(np.abs(y)) > 10 ** (CEILING_DB / 20):
            y = limit(y, sr)
        stem = "whisper-" + name[:-4]
        write(y, sr, os.path.join(ROOT, "public", "audio", "farshore", "sfx", stem), 0.55)
        report.append((stem, loudness(y, sr), 20 * math.log10(np.max(np.abs(y)) + 1e-12), len(y) / sr))
    for name, lufs, peak, seconds in report:
        print(f"{name:20s} {lufs:6.1f} LUFS  peak {peak:5.1f} dBFS  {seconds:6.2f} s")


def lpc(frame, order):
    """Autocorrelation LPC by Levinson-Durbin: the all-pole filter and its residual power."""
    r = np.correlate(frame, frame, "full")[len(frame) - 1:len(frame) + order]
    if r[0] <= 1e-10:
        return np.r_[1.0, np.zeros(order)], 0.0
    r[0] *= 1.0001
    a, err = np.zeros(order + 1), r[0]
    a[0] = 1.0
    for i in range(1, order + 1):
        k = -(r[i] + np.dot(a[1:i], r[i - 1:0:-1])) / err
        a[1:i] = a[1:i] + k * a[i - 1:0:-1]
        a[i] = k
        err *= 1 - k * k
    return a, max(err, 0.0)


def whisperize(x, sr, order=22, frame_s=0.03, hop_s=0.0075):
    """Speech, whispered: each frame's spectral envelope (LPC) shapes breath noise instead of the voice."""
    from scipy.signal import lfilter
    rng = np.random.default_rng(3)
    pre = np.append(x[0], x[1:] - 0.95 * x[:-1])
    n, hop = int(frame_s * sr), int(hop_s * sr)
    win = np.hanning(n)
    out = np.zeros(len(x) + n)
    for start in range(0, len(x) - n, hop):
        frame = pre[start:start + n] * win
        a, err = lpc(frame, order)
        if err <= 0:
            continue
        excitation = rng.standard_normal(n) * math.sqrt(err / n)
        out[start:start + n] += lfilter([1.0], a, excitation) * win
    out = lfilter([1.0], [1.0, -0.95], out)[:len(x)]
    # Whispers have no chest: the lows go, the breath's highs stay.
    return sosfilt(butter(2, 280, "highpass", fs=sr, output="sos"), out)


if __name__ == "__main__":
    main()
