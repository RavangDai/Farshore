"""Masters the narrated "How to play" lines into public/audio/farshore/tutorial.

    python -m pip install numpy scipy soundfile   (a virtual environment is fine)
    node --experimental-strip-types scripts/audio/render-tutorial.mjs
    python -I scripts/audio/master_tutorial.py [line-id ...]

The same treatment as the pack's voice lines (master_audio.py): a gentle
compressor so quiet words survive under the trial's music and effects, short
fades, and the voice loudness target, written as OGG Vorbis plus an MP3
fallback. The bard's EQ and reverb are added in the browser by the voice chain.
"""
import os, sys
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from master_audio import ROOT, TARGET, compress, fades, loudness, normalize, write  # noqa: E402

SOURCE = os.path.join(ROOT, ".cache", "audio-build", "tutorial")
OUT = os.path.join(ROOT, "public", "audio", "farshore", "tutorial")


def main():
    if not os.path.isdir(SOURCE):
        sys.exit("Render the lines first: node --experimental-strip-types scripts/audio/render-tutorial.mjs")
    only = set(sys.argv[1:])
    for name in sorted(os.listdir(SOURCE)):
        if not name.endswith(".wav") or (only and name[:-4] not in only):
            continue
        x, sr = sf.read(os.path.join(SOURCE, name), always_2d=True, dtype="float32")
        y = normalize(fades(compress(x, sr), sr, 0.004, 0.03), sr, TARGET["voice"])
        write(y, sr, os.path.join(OUT, name[:-4]))
        print(f"tutorial/{name[:-4]:<12} {loudness(y, sr):6.1f} LUFS  {len(y) / sr:5.2f} s")


if __name__ == "__main__":
    main()
