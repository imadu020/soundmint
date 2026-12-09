#!/usr/bin/env python3
"""
SoundMint sampled-instrument pack builder.

Source: FluidR3_GM SoundFont by Frank Wen, MIT licence
        (fluid-soundfont-gm package; see the package copyright file).
        Pack manifest records: "FluidR3_GM (Frank Wen, MIT)".

Renders single notes with the local FluidSynth binary from the
FluidR3_GM.sf2 SoundFont, trims leading silence, caps durations and
encodes OGG Vorbis (mono for guitar/bass/drums, stereo for
piano/strings). Writes assets/samples/manifest.json.

Environment (this machine):
  SF2        ~/workspace/sm-scratch/extracted/usr/share/sounds/sf2/FluidR3_GM.sf2
  FluidSynth ~/workspace/sm-scratch/fsroot/usr/bin/fluidsynth
             (needs LD_LIBRARY_PATH=~/workspace/sm-scratch/fsroot/usr/lib/x86_64-linux-gnu)
  Scratch    ~/workspace/sm-scratch/work  (intermediate WAV/MIDI)
  Output     ~/workspace/soundmint/assets/samples/

Usage: python3 tools/build-samples.py
Re-running rebuilds the whole pack deterministically.
"""

import json
import math
import os
import struct
import subprocess
import sys
import time

HOME = os.path.expanduser("~")
SF2 = os.path.join(HOME, "workspace/sm-scratch/extracted/usr/share/sounds/sf2/FluidR3_GM.sf2")
FLUIDSYNTH = os.path.join(HOME, "workspace/sm-scratch/fsroot/usr/bin/fluidsynth")
FLUID_LIB = os.path.join(HOME, "workspace/sm-scratch/fsroot/usr/lib/x86_64-linux-gnu")
SCRATCH = os.path.join(HOME, "workspace/sm-scratch/work")
OUT = os.path.join(HOME, "workspace/soundmint/assets/samples")

PPQ = 480
TEMPO_US = 500000  # 120 BPM
PAD_S = 0.3        # silence before note-on so the attack is never clipped

# ---------------------------------------------------------------- MIDI ----

def vlq(n):
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.append(0x80 | (n & 0x7F))
        n >>= 7
    return bytes(reversed(out))

def make_midi(path, channel, program, note, velocity, hold_s, total_s, bank=None):
    """Format-0 MIDI: optional bank select, program change, one note."""
    events = []  # (tick, bytes)
    if bank is not None:
        # Bank select MSB (CC0) + LSB (CC32). Drum kit bank 128 -> MSB 1, LSB 0
        # in the SoundFont bank-offset convention FluidSynth uses for SF2;
        # channel 10 is the GM drum channel regardless.
        events.append((0, bytes([0xB0 | channel, 0, (bank >> 7) & 0x7F])))
        events.append((0, bytes([0xB0 | channel, 32, bank & 0x7F])))
    if program is not None:
        events.append((0, bytes([0xC0 | channel, program])))
    on_tick = int(round(PAD_S * 1e6 / TEMPO_US * PPQ))
    off_tick = on_tick + int(round(hold_s * 1e6 / TEMPO_US * PPQ))
    end_tick = int(round(total_s * 1e6 / TEMPO_US * PPQ))
    events.append((on_tick, bytes([0x90 | channel, note, velocity])))
    events.append((off_tick, bytes([0x80 | channel, note, 0])))
    events.sort(key=lambda e: e[0])
    track = bytearray()
    track += vlq(0) + b"\xff\x51\x03" + struct.pack(">I", TEMPO_US)[1:]
    last = 0
    for tick, data in events:
        track += vlq(tick - last) + data
        last = tick
    track += vlq(max(0, end_tick - last)) + b"\xff\x2f\x00"
    midi = b"MThd" + struct.pack(">IHHH", 6, 0, 1, PPQ)
    midi += b"MTrk" + struct.pack(">I", len(track)) + bytes(track)
    with open(path, "wb") as f:
        f.write(midi)

# ------------------------------------------------------------- rendering ----

def run(cmd, env_extra=None, **kw):
    env = dict(os.environ)
    if env_extra:
        env.update(env_extra)
    return subprocess.run(cmd, capture_output=True, text=True, env=env, **kw)

def render_wav(mid_path, wav_path, gain=1.0):
    r = run([FLUIDSYNTH, "-ni", "-F", wav_path, "-r", "44100",
             "-g", str(gain),
             "-o", "synth.reverb.active=0",
             "-o", "synth.chorus.active=0",
             "-o", "synth.midi-channels=16",  # 2.3.1 spelling; default is already 16
             SF2, mid_path],
            env_extra={"LD_LIBRARY_PATH": FLUID_LIB})
    if r.returncode != 0 or not os.path.exists(wav_path):
        raise RuntimeError(f"fluidsynth failed: {r.stderr[-500:]}")

def read_wav(path):
    """Return (samplerate, float array shape (frames, channels)) via ffmpeg."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", path,
                        "-f", "f32le", "-acodec", "pcm_f32le", "-"],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg decode failed for {path}: {r.stderr[:300]}")
    import numpy as np
    # channel count from ffprobe
    p = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0",
                        "-show_entries", "stream=channels,sample_rate",
                        "-of", "csv=p=0", path], capture_output=True, text=True)
    ch, sr = [int(x) for x in p.stdout.strip().split(",")][::-1] if False else (None, None)
    parts = p.stdout.strip().split(",")
    # csv order follows show_entries order: channels,sample_rate may vary; use json instead
    p2 = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0",
                         "-show_entries", "stream=channels,sample_rate",
                         "-of", "json", path], capture_output=True, text=True)
    info = json.loads(p2.stdout)["streams"][0]
    ch, sr = int(info["channels"]), int(info["sample_rate"])
    data = np.frombuffer(r.stdout, dtype=np.float32).astype(np.float64)
    data = data[: (len(data) // ch) * ch].reshape(-1, ch)
    return sr, data

def wav_peak(path):
    sr, data = read_wav(path)
    return float(abs(data).max()) if len(data) else 0.0

def leading_trim_s(path, thresh=0.004):
    """Seconds of leading near-silence (keeps 10 ms before first signal)."""
    sr, data = read_wav(path)
    if not len(data):
        return 0.0
    mono = abs(data).max(axis=1)
    idx = int((mono > thresh).argmax()) if (mono > thresh).any() else 0
    return max(0.0, idx / sr - 0.010)

def encode_ogg(wav_path, out_path, stereo, cap_s, trim_s):
    """Trim leading silence, cap duration, fade last 80 ms if truncated."""
    sr, data = read_wav(wav_path)
    dur = len(data) / sr
    avail = dur - trim_s
    truncated = avail > cap_s + 1e-9
    out_dur = min(avail, cap_s)
    af = []
    if truncated:
        af.append(f"atrim=0:{out_dur:.4f}")
        af.append("afade=t=out:st=%.4f:d=0.08" % max(0.0, out_dur - 0.08))
    args = ["ffmpeg", "-v", "error", "-y", "-ss", f"{trim_s:.4f}",
            "-i", wav_path]
    if af:
        args += ["-af", ",".join(af)]
    args += ["-t", f"{out_dur:.4f}"]
    args += ["-ac", "2" if stereo else "1",
             "-c:a", "libvorbis", "-q:a", "4", out_path]
    r = subprocess.run(args, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg encode failed: {r.stderr[-400:]}")

def probe_ogg(path):
    """(duration_s, peak 0..1) of a finished ogg, measured truthfully."""
    p = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration", "-of", "json", path],
                       capture_output=True, text=True)
    dur = float(json.loads(p.stdout)["format"]["duration"])
    sr, data = read_wav(path)
    peak = float(abs(data).max()) if len(data) else 0.0
    return round(dur, 3), round(peak, 4)

# ----------------------------------------------------------------- pack ----

INSTRUMENTS = {
    "piano":   dict(program=0,  stereo=True,  notes=list(range(33, 85, 3)),
                    vels=[62, 104], hold=2.8, total=4.6, cap=4.2),
    "guitar":  dict(program=25, stereo=False, notes=list(range(40, 77, 3)),
                    vels=[62, 104], hold=2.2, total=3.7, cap=3.4),
    "bass":    dict(program=33, stereo=False, notes=list(range(28, 60, 3)),
                    vels=[70, 108], hold=2.2, total=3.7, cap=3.2),
    "strings": dict(program=48, stereo=True,  notes=list(range(36, 85, 4)),
                    vels=[88], hold=4.6, total=5.7, cap=5.4),
}

DRUMS = {  # name: (midi note, render total s, cap s)
    "kick":     (36, 2.2, 1.2),
    "snare":    (38, 2.2, 1.2),
    "ghost":    (37, 2.2, 1.2),
    "snare2":   (40, 2.2, 1.2),
    "clap":     (39, 2.2, 1.2),
    "chat":     (42, 2.2, 1.2),
    "ohat":     (46, 3.2, 1.8),
    "perc":     (70, 2.2, 1.2),
    "tamb":     (54, 2.2, 1.2),
    "tomHi":    (50, 2.2, 1.6),
    "tomMid":   (47, 2.2, 1.6),
    "tomLow":   (45, 2.2, 1.6),
    "tomFloor": (43, 2.2, 1.6),
    "crash":    (49, 3.2, 3.0),
    "ride":     (51, 3.2, 2.6),
}

def build_note(inst, spec, midi_note, vel, regains):
    name = f"{inst}-{midi_note}-v{vel}"
    mid = os.path.join(SCRATCH, name + ".mid")
    wav = os.path.join(SCRATCH, name + ".wav")
    rel = f"{inst}/{name}.ogg"
    out = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    make_midi(mid, 0, spec["program"], midi_note, vel, spec["hold"], spec["total"])
    render_wav(mid, wav, gain=1.0)
    peak = wav_peak(wav)
    if peak >= 0.999:  # quality gate: re-render quieter
        render_wav(mid, wav, gain=0.8)
        regains.append(f"{name} source peak {peak:.4f} -> re-rendered at gain 0.8")
    trim = leading_trim_s(wav)
    encode_ogg(wav, out, spec["stereo"], spec["cap"], trim)
    dur, opeak = probe_ogg(out)
    entry = {"midi": midi_note, "vel": vel, "file": rel,
             "duration": dur, "peak": opeak}
    if inst == "strings":
        entry["loopStart"] = 2.2
        entry["loopEnd"] = 3.4
    return entry

def build_drum(name, note, total, cap, regains):
    mid = os.path.join(SCRATCH, f"drum-{name}.mid")
    wav = os.path.join(SCRATCH, f"drum-{name}.wav")
    rel = f"drums/{name}.ogg"
    out = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    # GM drum channel = channel index 9; program 0 = Standard Kit.
    make_midi(mid, 9, 0, note, 100, 0.4, total)
    render_wav(mid, wav, gain=1.0)
    peak = wav_peak(wav)
    if peak >= 0.999:
        render_wav(mid, wav, gain=0.8)
        regains.append(f"drums/{name} source peak {peak:.4f} -> re-rendered at gain 0.8")
    trim = leading_trim_s(wav)
    encode_ogg(wav, out, False, cap, trim)
    dur, opeak = probe_ogg(out)
    return {"file": rel, "duration": dur, "peak": opeak}

def main():
    t0 = time.time()
    os.makedirs(SCRATCH, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    regains = []
    manifest = {"version": 1,
                "source": "FluidR3_GM (Frank Wen, MIT)",
                "instruments": {}}
    for inst, spec in INSTRUMENTS.items():
        entries = []
        for n in spec["notes"]:
            for v in spec["vels"]:
                e = build_note(inst, spec, n, v, regains)
                entries.append(e)
                print(f"{e['file']} dur={e['duration']} peak={e['peak']}", flush=True)
        manifest["instruments"][inst] = {
            "program": spec["program"], "stereo": spec["stereo"], "notes": entries}
    hits = {}
    for name, (note, total, cap) in DRUMS.items():
        h = build_drum(name, note, total, cap, regains)
        hits[name] = h
        print(f"{h['file']} dur={h['duration']} peak={h['peak']}", flush=True)
    manifest["instruments"]["drums"] = {"hits": hits}
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print(f"regains: {regains}")
    print(f"elapsed: {time.time() - t0:.1f}s")

if __name__ == "__main__":
    main()
