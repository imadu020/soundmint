#!/usr/bin/env python3
"""SoundMint audio analysis — ear-equivalent evidence for renders.

Usage: python3 tools/analyze-audio.py file.wav [more.wav ...]
Prints one JSON object per file with:
  duration_s, peak_dbfs, rms_dbfs,
  lufs          integrated loudness via ffmpeg's loudnorm analysis,
  centroid_hz   mean spectral centroid (timbral brightness),
  flatness      mean spectral flatness (0 = tonal, 1 = noise-like),
  onsets        detected note/hit onsets (spectral flux),
  onsets_per_s  onset density — performed music has more articulation
                than a grid of identical synth blips.
Only stdlib + numpy + ffmpeg are used.
"""
import json
import subprocess
import sys
import wave

import numpy as np


def read_wav(path):
    with wave.open(path, 'rb') as w:
        sr = w.getframerate()
        ch = w.getnchannels()
        n = w.getnframes()
        raw = w.readframes(n)
        sw = w.getsampwidth()
    if sw == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    elif sw == 4:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float64) / 2147483648.0
    else:
        raise ValueError(f'unsupported sample width {sw}')
    data = data.reshape(-1, ch)
    return sr, data


def lufs_ffmpeg(path):
    out = subprocess.run(
        ['ffmpeg', '-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '/dev/null'],
        capture_output=True, text=True)
    text = out.stderr
    start = text.rfind('{')
    if start < 0:
        return None
    try:
        return float(json.loads(text[start:text.rfind('}') + 1])['input_i'])
    except Exception:
        return None


def analyse(path):
    sr, data = read_wav(path)
    mono = data.mean(axis=1)
    dur = len(mono) / sr
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    rms = float(np.sqrt(np.mean(mono ** 2))) if mono.size else 0.0

    # STFT: 2048 window, 512 hop, Hann.
    win = 2048
    hop = 512
    window = np.hanning(win)
    frames = []
    for start in range(0, max(1, len(mono) - win), hop):
        frames.append(mono[start:start + win] * window)
    if not frames:
        frames = [np.pad(mono, (0, win - len(mono))) * window]
    spec = np.abs(np.fft.rfft(np.array(frames), axis=1)) + 1e-12
    freqs = np.fft.rfftfreq(win, 1 / sr)
    centroid = float(np.mean((spec * freqs).sum(axis=1) / spec.sum(axis=1)))
    flatness = float(np.mean(np.exp(np.mean(np.log(spec), axis=1)) / np.mean(spec, axis=1)))

    # Onsets: spectral flux with an adaptive threshold.
    flux = np.zeros(len(spec))
    flux[1:] = np.maximum(0, np.diff(spec, axis=0)).sum(axis=1)
    flux /= (flux.max() + 1e-12)
    thresh = flux.mean() + 1.2 * flux.std()
    onsets = 0
    last = -10 ** 9
    min_gap = int(0.06 * sr / hop)
    for i in range(1, len(flux) - 1):
        if flux[i] > thresh and flux[i] >= flux[i - 1] and flux[i] >= flux[i + 1] and i - last >= min_gap:
            onsets += 1
            last = i

    return {
        'file': path,
        'duration_s': round(dur, 3),
        'peak_dbfs': round(20 * np.log10(peak + 1e-12), 2),
        'rms_dbfs': round(20 * np.log10(rms + 1e-12), 2),
        'lufs': lufs_ffmpeg(path),
        'centroid_hz': round(centroid, 1),
        'flatness': round(flatness, 4),
        'onsets': int(onsets),
        'onsets_per_s': round(onsets / dur, 2) if dur else 0,
    }


if __name__ == '__main__':
    for p in sys.argv[1:]:
        print(json.dumps(analyse(p)))
