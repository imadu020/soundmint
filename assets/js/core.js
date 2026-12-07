/* SoundMint core logic — pure functions, no DOM, no WebAudio.
   Imported by the browser app and by the Node unit tests.
   Everything here is deterministic and testable. */

export function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
export function round3(v) { return Math.round(v * 1000) / 1000; }

export function fmtClock(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60), s = Math.floor(t - m * 60);
  return m + ':' + String(s).padStart(2, '0');
}

/* ---------------- Notes, scales, chords ---------------- */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
export function midiName(midi) {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}
export function nameToMidi(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(String(name).trim());
  if (!m) return null;
  let pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  if (m[2] === '#') pc += 1;
  if (m[2] === 'b') pc -= 1;
  return pc + (parseInt(m[3], 10) + 1) * 12;
}

/* Scale definitions as semitone offsets from the root. */
export const SCALES = {
  major:      { label: 'Major',            steps: [0, 2, 4, 5, 7, 9, 11] },
  minor:      { label: 'Natural minor',    steps: [0, 2, 3, 5, 7, 8, 10] },
  dorian:     { label: 'Dorian',           steps: [0, 2, 3, 5, 7, 9, 10] },
  mixolydian: { label: 'Mixolydian',       steps: [0, 2, 4, 5, 7, 9, 10] },
  pentMajor:  { label: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  pentMinor:  { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  blues:      { label: 'Blues',            steps: [0, 3, 5, 6, 7, 10] },
  harmonic:   { label: 'Harmonic minor',   steps: [0, 2, 3, 5, 7, 8, 11] },
};

export function scalePitchClasses(rootMidi, scaleKey) {
  const sc = SCALES[scaleKey] || SCALES.major;
  const rootPc = ((rootMidi % 12) + 12) % 12;
  return sc.steps.map(s => (rootPc + s) % 12).sort((a, b) => a - b);
}

export function inScale(midi, rootMidi, scaleKey) {
  const pc = ((midi % 12) + 12) % 12;
  return scalePitchClasses(rootMidi, scaleKey).includes(pc);
}

/* Snap a midi note to the nearest note inside the scale (ties go down). */
export function snapToScale(midi, rootMidi, scaleKey) {
  if (inScale(midi, rootMidi, scaleKey)) return midi;
  for (let d = 1; d <= 6; d++) {
    if (inScale(midi - d, rootMidi, scaleKey)) return midi - d;
    if (inScale(midi + d, rootMidi, scaleKey)) return midi + d;
  }
  return midi;
}

/* Chord tones for a scale degree (1-based). Returns midi notes of the triad
   built on that degree, rooted at the octave of rootMidi. */
export function degreeChord(rootMidi, scaleKey, degree, octaveShift = 0) {
  const sc = SCALES[scaleKey] || SCALES.major;
  const steps = sc.steps;
  const n = steps.length;
  const i = ((degree - 1) % n + n) % n;
  const base = Math.floor(rootMidi / 12) * 12 + (((rootMidi % 12) + 12) % 12);
  const tone = (idx) => {
    const oct = Math.floor(idx / n);
    return base + steps[((idx % n) + n) % n] + oct * 12 + octaveShift * 12;
  };
  return [tone(i), tone(i + 2), tone(i + 4)];
}

export const CHORD_QUALITIES = {
  maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8],
  maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dom7: [0, 4, 7, 10], sus4: [0, 5, 7],
};
export function chordFromRoot(rootMidi, quality) {
  const q = CHORD_QUALITIES[quality] || CHORD_QUALITIES.maj;
  return q.map(s => rootMidi + s);
}

/* ---------------- Timing: steps, swing, bars ----------------
   A step is a 16th note. A bar is 16 steps. */

export const STEPS_PER_BAR = 16;

export function stepDuration(bpm) { return 60 / bpm / 4; }
export function barDuration(bpm) { return stepDuration(bpm) * STEPS_PER_BAR; }

/* Time offset (seconds) of step n from the start, with swing.
   Swing (0..1) delays every odd (off-beat) 16th by swing * 50% of a step,
   the classic MPC-style feel. Step 0 is always at 0. */
export function stepTime(n, bpm, swing = 0) {
  const sd = stepDuration(bpm);
  let t = n * sd;
  if (n % 2 === 1) t += swing * 0.5 * sd;
  return t;
}

/* Duration of `steps` steps: the end time of the last step's slot. */
export function stepsDuration(steps, bpm, swing = 0) {
  if (steps <= 0) return 0;
  return stepTime(steps - 1, bpm, swing) + stepDuration(bpm);
}

/* Tap-tempo: average interval of the last taps → BPM (30..300). */
export function bpmFromTaps(tapTimesMs) {
  if (!tapTimesMs || tapTimesMs.length < 2) return null;
  const diffs = [];
  for (let i = 1; i < tapTimesMs.length; i++) diffs.push(tapTimesMs[i] - tapTimesMs[i - 1]);
  const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  if (avg <= 0) return null;
  return clamp(Math.round(60000 / avg), 30, 300);
}

/* ---------------- Patterns & songs ---------------- */

export const DRUM_ROWS = ['kick', 'snare', 'clap', 'chat', 'ohat', 'perc'];
export const INSTRUMENTS = ['lead', 'bass', 'pluck', 'pad'];

let _uid = 1;
export function uid(prefix = 'id') { return prefix + '_' + (_uid++) + '_' + Math.random().toString(36).slice(2, 7); }

export function makePattern(name = 'Pattern', len = 16) {
  const drums = {};
  for (const r of DRUM_ROWS) drums[r] = new Array(len).fill(false);
  return { id: uid('pat'), name, len, drums, notes: [] };
}

/* Flatten a song chain into absolute-step events.
   Returns { totalSteps, totalBars, segments: [{pattern, startStep, startBar}] ,
             drumHits: [{row, step}], notes: [{midi, step, len, inst}] }
   All steps are absolute from song start. */
export function flattenSong(project) {
  const byId = new Map(project.patterns.map(p => [p.id, p]));
  const drumHits = [], notes = [], segments = [];
  let stepCursor = 0;
  for (const pid of project.song) {
    const pat = byId.get(pid);
    if (!pat) continue;
    segments.push({ pattern: pat, startStep: stepCursor, startBar: stepCursor / STEPS_PER_BAR });
    for (const row of DRUM_ROWS) {
      const grid = pat.drums[row] || [];
      for (let s = 0; s < pat.len; s++) if (grid[s]) drumHits.push({ row, step: stepCursor + s });
    }
    for (const n of pat.notes) {
      notes.push({ midi: n.midi, step: stepCursor + n.step, len: Math.max(1, n.len || 1), inst: n.inst || 'lead' });
    }
    stepCursor += pat.len;
  }
  drumHits.sort((a, b) => a.step - b.step);
  notes.sort((a, b) => a.step - b.step);
  return { totalSteps: stepCursor, totalBars: stepCursor / STEPS_PER_BAR, segments, drumHits, notes };
}

export function songDurationSec(project) {
  const flat = flattenSong(project);
  return stepsDuration(flat.totalSteps, project.bpm, project.swing);
}

/* ---------------- Project model ---------------- */

export function makeProject() {
  const p1 = makePattern('Pattern 1', 16);
  // A friendly starter groove so the studio makes sound immediately.
  const kick = [0, 4, 8, 12], snare = [4, 12], chat = [0, 2, 4, 6, 8, 10, 12, 14];
  for (const s of kick) p1.drums.kick[s] = true;
  for (const s of snare) p1.drums.snare[s] = true;
  for (const s of chat) p1.drums.chat[s] = true;
  return {
    version: 1, bpm: 112, swing: 0, root: 60, scale: 'minor',
    patterns: [p1], song: [p1.id],
    loopLayers: [], takes: [], ttsLines: [],
  };
}

/* ---------------- Saved-projects library ----------------
   A visitor can keep several named projects on their own device.
   An entry is { id, name, savedAt, project } where project is a deep,
   normalized copy — later edits to the live project never leak into it. */

export function libraryEntryName(name) {
  const n = String(name == null ? '' : name).trim().slice(0, 60);
  return n || 'Untitled project';
}

export function makeLibraryEntry(name, project, now = Date.now()) {
  const copy = projectFromJson(JSON.parse(JSON.stringify(project)));
  return { id: uid('proj'), name: libraryEntryName(name), savedAt: now, project: copy };
}

/* Short factual summary shown next to a saved project in the list. */
export function librarySummary(project) {
  const p = projectFromJson(JSON.parse(JSON.stringify(project)));
  const flat = flattenSong(p);
  return {
    patterns: p.patterns.length,
    bars: flat.totalBars,
    bpm: p.bpm,
    takes: p.takes.length,
    lines: p.ttsLines.length,
  };
}

/* Insert or replace (same id) an entry; newest first. Returns a new list. */
export function upsertLibrary(list, entry) {
  const rest = (Array.isArray(list) ? list : []).filter(e => e && e.id !== entry.id);
  return [entry, ...rest];
}

export function removeFromLibrary(list, id) {
  return (Array.isArray(list) ? list : []).filter(e => e && e.id !== id);
}

export function findInLibrary(list, id) {
  return (Array.isArray(list) ? list : []).find(e => e && e.id === id) || null;
}

/* Validate whatever came out of storage: keep only well-formed entries,
   normalize their projects, drop anything else. */
export function sanitizeLibrary(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list) {
    if (!e || typeof e.id !== 'string' || !e.project) continue;
    out.push({
      id: e.id,
      name: libraryEntryName(e.name),
      savedAt: isFinite(+e.savedAt) ? +e.savedAt : 0,
      project: projectFromJson(JSON.parse(JSON.stringify(e.project))),
    });
  }
  return out;
}

export function projectToJson(project) { return JSON.stringify(project); }

export function projectFromJson(json) {
  const p = typeof json === 'string' ? JSON.parse(json) : json;
  if (!p || !Array.isArray(p.patterns) || p.patterns.length === 0) return makeProject();
  p.version = 1;
  p.bpm = clamp(+p.bpm || 112, 30, 300);
  p.swing = clamp(+p.swing || 0, 0, 1);
  p.root = clamp(+p.root || 60, 24, 96);
  if (!SCALES[p.scale]) p.scale = 'major';
  if (!Array.isArray(p.song) || p.song.length === 0) p.song = [p.patterns[0].id];
  if (!Array.isArray(p.loopLayers)) p.loopLayers = [];
  if (!Array.isArray(p.takes)) p.takes = [];
  if (!Array.isArray(p.ttsLines)) p.ttsLines = [];
  for (const pat of p.patterns) {
    if (!pat.drums) pat.drums = {};
    for (const r of DRUM_ROWS) {
      if (!Array.isArray(pat.drums[r])) pat.drums[r] = new Array(pat.len).fill(false);
      pat.drums[r].length = pat.len;
    }
    if (!Array.isArray(pat.notes)) pat.notes = [];
  }
  return p;
}

/* ---------------- PCM helpers & WAV ---------------- */

/* Linear-interpolation resample by a rate factor (>1 = faster/higher). */
export function resample(samples, rate) {
  const outLen = Math.max(1, Math.floor(samples.length / rate));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * rate, j = Math.floor(pos), frac = pos - j;
    const a = samples[j] || 0, b = samples[Math.min(j + 1, samples.length - 1)] || 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/* Simple overlap-add (OLA) time stretch. factor > 1 = longer (slower),
   factor < 1 = shorter. Pitch is preserved (that's the point of OLA). */
export function olaStretch(samples, factor, winSize = 1024) {
  if (factor === 1 || samples.length < winSize * 2) return Float32Array.from(samples);
  const hopA = Math.floor(winSize / 4);              // analysis hop
  const hopS = Math.max(1, Math.round(hopA * factor)); // synthesis hop
  const win = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (winSize - 1)); // Hann
  const outLen = Math.ceil(samples.length * factor) + winSize;
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  let outPos = 0;
  for (let inPos = 0; inPos < samples.length; inPos += hopA) {
    const avail = Math.min(winSize, samples.length - inPos);
    for (let i = 0; i < avail; i++) {
      out[outPos + i] += samples[inPos + i] * win[i];
      norm[outPos + i] += win[i];
    }
    outPos += hopS;
  }
  for (let i = 0; i < outLen; i++) if (norm[i] > 1e-4) out[i] /= Math.max(norm[i], 0.5);
  return out.subarray(0, Math.ceil(samples.length * factor));
}

/* WSOLA time stretch (waveform-similarity overlap-add). Unlike plain OLA,
   each frame is phase-aligned with the tail already written by searching
   for the most similar segment near the nominal position — so the pitch
   survives at real-world sample rates. factor > 1 = longer, < 1 = shorter. */
export function wsolaStretch(samples, factor, winSize = 1024) {
  if (factor === 1 || samples.length < winSize) return Float32Array.from(samples);
  const hopS = Math.floor(winSize / 4);
  const hopA = hopS / factor; // output length = input * (hopS / hopA) = input * factor
  const win = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (winSize - 1));
  const outLen = Math.ceil(samples.length * factor) + winSize;
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  const maxDelta = Math.floor(winSize / 4);
  const overlap = winSize - hopS;
  let outPos = 0, inNominal = 0, first = true;
  while (inNominal < samples.length) {
    let bestPos = Math.round(inNominal);
    if (!first) {
      let best = -Infinity;
      const start = Math.max(0, Math.round(inNominal) - maxDelta);
      const end = Math.min(samples.length - 1, Math.round(inNominal) + maxDelta);
      for (let cand = start; cand <= end; cand++) {
        let corr = 0;
        const maxI = Math.min(overlap, samples.length - cand, outLen - outPos);
        for (let i = 0; i < maxI; i += 2) corr += samples[cand + i] * out[outPos + i];
        if (corr > best) { best = corr; bestPos = cand; }
      }
    }
    first = false;
    const avail = Math.min(winSize, samples.length - bestPos, outLen - outPos);
    for (let i = 0; i < avail; i++) {
      out[outPos + i] += samples[bestPos + i] * win[i];
      norm[outPos + i] += win[i];
    }
    outPos += hopS;
    inNominal += hopA;
  }
  for (let i = 0; i < outLen; i++) if (norm[i] > 1e-4) out[i] /= Math.max(norm[i], 0.5);
  return out.subarray(0, Math.ceil(samples.length * factor));
}

/* Pitch shift preserving duration: resample (changes pitch+speed), then
   WSOLA-stretch back to the original length. semitones may be fractional. */
export function pitchShift(samples, semitones) {
  if (!semitones) return Float32Array.from(samples);
  const rate = Math.pow(2, semitones / 12);
  const shifted = resample(samples, rate);
  return wsolaStretch(shifted, rate);
}

/* Ring modulation (robot voice). freq in Hz, mix 0..1. */
export function ringMod(samples, sampleRate, freq = 45, mix = 0.85) {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const mod = Math.sin(2 * Math.PI * freq * i / sampleRate);
    out[i] = samples[i] * (1 - mix) + samples[i] * mod * mix;
  }
  return out;
}

/* Encode channel Float32Arrays (-1..1) as a 16-bit PCM WAV file. */
export function encodeWav(channels, sampleRate) {
  const numCh = channels.length;
  const len = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, numCh, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * blockAlign, true); v.setUint16(32, blockAlign, true);
  v.setUint16(34, 16, true); wstr(36, 'data'); v.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      let s = clamp(channels[c][i] || 0, -1, 1);
      v.setInt16(off, Math.round(s < 0 ? s * 0x8000 : s * 0x7FFF), true);
      off += 2;
    }
  }
  return new Uint8Array(buf);
}

/* Peak + RMS of a PCM array (for meters and honest level readouts). */
export function pcmStats(samples) {
  let peak = 0, sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    sum += samples[i] * samples[i];
  }
  return { peak, rms: samples.length ? Math.sqrt(sum / samples.length) : 0 };
}
