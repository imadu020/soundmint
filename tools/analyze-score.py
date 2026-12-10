#!/usr/bin/env python3
"""SoundMint Score Mode analysis — measures a finished score file.

Usage:
  python3 tools/analyze-score.py FILE \
      --expect-bpm 73.65 --expect-root-pc 9 --expect-mode minor \
      --joins 38.9,77.9,... \
      --motif-windows 0.0,290.5,1150.2 --motif-dur 6.5 --motif-pcs 9,2,4,11

Prints one JSON object:
  duration_s, lufs, peak_dbfs,
  windows: first/middle/last 60 s each with an estimated key (Krumhansl
    correlation over the window chroma), an estimated tempo (onset-flux
    autocorrelation at bar period -> BPM), and the 12-bin chroma,
  joins: per join time, the largest sample-to-sample jump within ±0.3 s
    and the quietest 100 ms RMS within ±1 s (click / gap evidence),
    plus the file-wide 99.9th-percentile jump as the reference scale,
  motif: per motif window, the correlation of the window chroma with
    the motif's own pitch-class profile vs the best shifted profile,
  section_chroma_corr: chroma correlation between the first, middle
    and last sections (same-piece evidence).

Only stdlib + numpy + ffmpeg are used (same contract as analyze-audio.py).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

SR = 44100


def decode(path):
    # Temp WAV goes on the workspace disk, never /tmp (a 512 MB tmpfs;
    # a 20-minute decode is ~212 MB) and is always deleted afterwards.
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False,
                                     dir='/home/hatch/workspace/soundmint') as f:
        tmp = f.name
    try:
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path,
                        '-ac', '2', '-ar', str(SR), tmp], check=True)
        with wave.open(tmp, 'rb') as w:
            n = w.getnframes()
            raw = w.readframes(n)
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass
    data = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    return data.reshape(-1, 2)


def duration_ffprobe(path):
    out = subprocess.run(['ffprobe', '-v', 'quiet', '-print_format', 'json',
                            '-show_format', path], capture_output=True, text=True)
    return float(json.loads(out.stdout)['format']['duration'])


def lufs_ffmpeg(path):
    out = subprocess.run(['ffmpeg', '-i', path, '-af', 'loudnorm=print_format=json',
                          '-f', 'null', '/dev/null'], capture_output=True, text=True)
    text = out.stderr
    start = text.rfind('{')
    try:
        return float(json.loads(text[start:text.rfind('}') + 1])['input_i'])
    except Exception:
        return None


_CHROMA_MAPS = {}


def _chroma_map(sr, win):
    """(12 x bins) matrix mapping FFT magnitudes to pitch classes."""
    key = (sr, win)
    if key in _CHROMA_MAPS:
        return _CHROMA_MAPS[key]
    freqs = np.fft.rfftfreq(win, 1 / sr)
    midi = np.round(69 + 12 * np.log2(np.maximum(freqs, 1e-6) / 440.0)).astype(int)
    pc = ((midi % 12) + 12) % 12
    m = np.zeros((12, len(freqs)))
    valid = (midi >= 55) & (midi <= 96)
    valid[0] = False
    m[pc[valid], np.nonzero(valid)[0]] = 1.0
    _CHROMA_MAPS[key] = m
    return m


def chroma(mono, sr, t0, t1):
    """Mean pitch-class profile over [t0, t1] (energy-gated frames)."""
    seg = mono[int(t0 * sr):int(t1 * sr)]
    win = 4096
    hop = 2048
    window = np.hanning(win)
    acc = np.zeros(12)
    frames = []
    for start in range(0, max(1, len(seg) - win), hop):
        frames.append(np.abs(np.fft.rfft(seg[start:start + win] * window)))
    if not frames:
        return acc, 0.0
    frames = np.array(frames)
    energy = frames.sum(axis=1)
    floor = np.percentile(energy, 40) if len(energy) > 4 else 0
    gated = frames[energy >= floor]
    if len(gated):
        acc = _chroma_map(sr, win) @ gated.sum(axis=0)
    s = acc.sum()
    if s > 0:
        acc = acc / s
    return acc, float(np.mean(energy))


def krumbansl(ch):
    major = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minor = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    best = (None, None, -2)
    for pc0 in range(12):
        for mode, prof in (('major', major), ('minor', minor)):
            rolled = np.roll(prof, pc0)
            c = np.corrcoef(ch, rolled)[0, 1]
            if c > best[2]:
                best = (pc0, mode, float(c))
    return best


def estimate_tempo(mono, sr, t0, t1):
    """Tempo from the harmonic rhythm: chords change once per bar, so
    the bar is the fundamental period of the chroma-novelty curve
    (1 - cosine similarity of consecutive chroma frames). BPM =
    240 / bar_seconds. The best lag wins; if doubling it keeps >= 92%
    of its correlation, the longer period is the bar (a half-bar bass
    pulse can otherwise masquerade as the tempo — measured on the calm
    proof score, the bar lag correlates 0.999-1.06x the half-bar lag,
    so the doubling rule is safe)."""
    seg = mono[int(t0 * sr):int(t1 * sr)]
    win = 2048
    hop = 512
    window = np.hanning(win)
    specs = []
    for start in range(0, max(1, len(seg) - win), hop):
        specs.append(np.abs(np.fft.rfft(seg[start:start + win] * window)))
    if len(specs) < 16:
        return None
    specs = np.array(specs)
    ch = specs @ _chroma_map(sr, win).T
    ch = ch / (np.linalg.norm(ch, axis=1, keepdims=True) + 1e-12)
    cos = np.sum(ch[1:] * ch[:-1], axis=1)
    nov = np.maximum(0, 1 - cos)
    nov = nov - nov.mean()
    fps = sr / hop
    lo = int(1.2 * fps)
    hi = int(min(5.5 * fps, len(nov) - 1))
    if hi <= lo:
        return None
    ac = np.array([np.dot(nov[:-lag], nov[lag:]) for lag in range(lo, hi)])
    ac = ac / (ac.max() + 1e-12)
    chosen = lo + int(np.argmax(ac))
    while chosen * 2 < hi and ac[chosen * 2 - lo] >= 0.92 * ac[chosen - lo]:
        chosen = chosen * 2
    return 240.0 / (chosen / fps)


def band_energy(mono, sr, freq, t0, t1):
    """Mean spectral energy at a frequency over [t0, t1]."""
    win = 4096 if freq < 250 else 2048
    seg = mono[int(max(0, t0) * sr):int(t1 * sr)]
    if len(seg) < win:
        return 0.0
    freqs = np.fft.rfftfreq(win, 1 / sr)
    b = int(np.argmin(np.abs(freqs - freq)))
    window = np.hanning(win)
    vals = []
    for start in range(0, len(seg) - win, win // 2):
        spec = np.abs(np.fft.rfft(seg[start:start + win] * window))
        vals.append(float(spec[max(0, b - 1):b + 2].sum()))
    return float(np.mean(vals)) if vals else 0.0


def motif_onset_test(mono, sr, events):
    """For each composed motif note (absolute time, midi): the energy at
    the note's own fundamental in the 0.15s right after its onset (max
    frame) vs the median frame energy in the 0.35s before it. A piano
    attack lifts its band fast (ratio >= 1.35) even over sustained
    pads; a note doubling a pitch the pads already saturate can still
    be masked — its raw ratio is reported, not hidden.
    """
    rows = []
    win, hop = 2048, 512
    window = np.hanning(win)
    for (t, midi) in events:
        freq = 440.0 * 2 ** ((midi - 69) / 12)
        freqs = np.fft.rfftfreq(win, 1 / sr)
        b = int(np.argmin(np.abs(freqs - freq)))
        seg_start = max(0.0, t - 0.4)
        seg = mono[int(seg_start * sr):int((t + 0.25) * sr)]
        frames = []
        for start in range(0, max(1, len(seg) - win), hop):
            spec = np.abs(np.fft.rfft(seg[start:start + win] * window))
            frames.append(float(spec[max(0, b - 1):b + 2].sum()))
        frames = np.array(frames) if frames else np.array([0.0])
        fps = sr / hop
        onset_frame = int((t - seg_start) * fps)
        before = frames[:onset_frame] if onset_frame > 0 else np.array([0.0])
        after = frames[onset_frame:onset_frame + int(0.15 * fps) + 1]
        base = float(np.median(before)) if len(before) else 0.0
        peak = float(after.max()) if len(after) else 0.0
        ratio = peak / base if base > 1e-9 else (99.0 if peak > 0 else 0.0)
        rows.append({'t': round(t, 2), 'midi': midi, 'ratio': round(float(ratio), 2),
                     'hit': bool(ratio >= 1.35)})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('file')
    ap.add_argument('--joins', default='')
    ap.add_argument('--motif-windows', default='')
    ap.add_argument('--motif-dur', type=float, default=0.0)
    ap.add_argument('--motif-pcs', default='')
    ap.add_argument('--motif-events', default='',
                    help="'t:midi,t:midi;...' one group per window")
    args = ap.parse_args()

    data = decode(args.file)
    mono = data.mean(axis=1)
    dur = len(mono) / SR
    peak = float(np.max(np.abs(data))) if data.size else 0.0

    windows = {}
    spans = {'first': (0, min(60, dur)), 'middle': (max(0, dur / 2 - 30), min(dur, dur / 2 + 30)),
             'last': (max(0, dur - 60), dur)}
    chromas = {}
    for name, (a, b) in spans.items():
        ch, _ = chroma(mono, SR, a, b)
        chromas[name] = ch
        pc0, mode, corr = krumbansl(ch)
        windows[name] = {
            'span': [round(a, 1), round(b, 1)],
            'key_root_pc': pc0, 'key_mode': mode, 'key_corr': round(corr, 3),
            'bpm_est': (round(estimate_tempo(mono, SR, a, b), 2)
                        if estimate_tempo(mono, SR, a, b) else None),
            'chroma': [round(float(x), 4) for x in ch],
        }

    # Section chroma similarity: sections are the spans between joins.
    joins = [float(x) for x in args.joins.split(',') if x] if args.joins else []
    bounds = [0.0] + joins + [dur]
    sec_chroma = []
    for i in range(len(bounds) - 1):
        a, b = bounds[i], bounds[i + 1]
        if b - a < 8:
            continue
        ch, _ = chroma(mono, SR, a + 1, b - 1)
        sec_chroma.append(ch)
    sec_corr = None
    if len(sec_chroma) >= 3:
        f, m, l = sec_chroma[0], sec_chroma[len(sec_chroma) // 2], sec_chroma[-1]
        sec_corr = {
            'first_mid': round(float(np.corrcoef(f, m)[0, 1]), 3),
            'first_last': round(float(np.corrcoef(f, l)[0, 1]), 3),
            'mid_last': round(float(np.corrcoef(m, l)[0, 1]), 3),
        }

    # Join evidence: clicks (sample jumps) and gaps (quiet windows).
    delta = np.abs(np.diff(mono))
    ref = float(np.percentile(delta, 99.9)) if delta.size else 0.0
    join_rows = []
    for t in joins:
        c = int(t * SR)
        w0, w1 = max(0, c - int(0.3 * SR)), min(len(delta), c + int(0.3 * SR))
        max_jump = float(delta[w0:w1].max()) if w1 > w0 else 0.0
        g0, g1 = max(0, c - SR), min(len(mono), c + SR)
        seg = mono[g0:g1]
        rms_min = None
        step = int(0.05 * SR)
        wlen = int(0.1 * SR)
        for s0 in range(0, max(1, len(seg) - wlen), step):
            r = float(np.sqrt(np.mean(seg[s0:s0 + wlen] ** 2)))
            if rms_min is None or r < rms_min:
                rms_min = r
        join_rows.append({
            't': t, 'max_jump': round(max_jump, 4),
            'min_rms_db': round(20 * np.log10(rms_min + 1e-12), 1) if rms_min is not None else None,
        })

    # Motif evidence: window chroma vs the motif's pitch-class profile.
    motif_rows = []
    if args.motif_windows and args.motif_pcs and args.motif_dur > 0:
        # One pitch-class profile per window (';'-separated): each
        # section states the motif over its own chord, so each window
        # must be tested against that section's actual statement.
        profiles = []
        for group in args.motif_pcs.split(';'):
            prof = np.zeros(12)
            for pcv in [int(x) for x in group.split(',') if x != '']:
                prof[pcv] += 1.0
            if prof.sum() > 0:
                profiles.append(prof / prof.sum())
        for wi, t in enumerate([float(x) for x in args.motif_windows.split(',') if x]):
            prof = profiles[min(wi, len(profiles) - 1)]
            ch, _ = chroma(mono, SR, t, min(dur, t + args.motif_dur))
            own = float(np.corrcoef(ch, prof)[0, 1])
            best_shift = max(float(np.corrcoef(ch, np.roll(prof, s))[0, 1]) for s in range(1, 12))
            top8 = [int(i) for i in np.argsort(ch)[::-1][:8]]
            motif_pcs = [int(i) for i in np.nonzero(prof)[0]]
            motif_rows.append({'t': t, 'corr_own': round(own, 3), 'corr_best_shift': round(best_shift, 3),
                               'top8': top8, 'motif_pcs': motif_pcs,
                               'all_motif_pcs_present': bool(all(p in top8 for p in motif_pcs))})

    # Motif onset evidence (band energy at each note's fundamental).
    motif_onsets = []
    if args.motif_events:
        for group in args.motif_events.split(';'):
            events = []
            for pair in group.split(','):
                if ':' in pair:
                    t, m = pair.split(':')
                    events.append((float(t), int(m)))
            motif_onsets.append(motif_onset_test(mono, SR, events))

    print(json.dumps({
        'file': args.file,
        'duration_s': round(duration_ffprobe(args.file), 3),
        'decoded_s': round(dur, 3),
        'lufs': lufs_ffmpeg(args.file),
        'peak_dbfs': round(20 * np.log10(peak + 1e-12), 2),
        'windows': windows,
        'section_chroma_corr': sec_corr,
        'delta_p999': round(ref, 4),
        'joins': join_rows,
        'motif': motif_rows,
        'motif_onsets': motif_onsets,
    }))


if __name__ == '__main__':
    main()
