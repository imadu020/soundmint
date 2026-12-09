/* SoundMint performance layer — pure, deterministic, no DOM, no WebAudio.
   Turns a project's flat score (core.flattenSong) into a *performance*:
   every hit and note gains a velocity and a micro-timing offset, chord
   tones are strummed, ghost snares and end-of-phrase drum fills are added,
   and the bass locks to the kick drum's own timing.

   The performance is derived only from the project's musical content
   (a content hash seeds the RNG), so the same project always performs
   identically — live playback and the WAV export share this exact event
   list, which is what keeps the download equal to what the player plays.
   The raw project (and therefore the MIDI export and share links) is
   never modified: this is interpretation, not composition. */

import * as C from './core.js';
import { hashSeed, makeRng } from './composer.js';

/* Groove character inferred from the project itself (the project model
   carries no genre tag): swung projects play laid-back, fast ones drive,
   slow ones stay gentle. */
export function feelProfile(project) {
  if ((project.swing || 0) >= 0.10) return 'laidback';
  if ((project.bpm || 112) >= 122) return 'driving';
  if ((project.bpm || 112) <= 84) return 'gentle';
  return 'standard';
}

function contentSeed(project) {
  const slim = {
    bpm: project.bpm, swing: project.swing, root: project.root, scale: project.scale,
    song: project.song,
    patterns: project.patterns.map(p => ({ drums: p.drums, notes: p.notes })),
  };
  return hashSeed('soundmint-perf:' + JSON.stringify(slim));
}

const clamp01 = (v) => Math.min(1, Math.max(0.03, v));

/* buildPerformance(project) ->
   { profile,
     drumHits: [{row, step, dt, vel, variant}],   // dt in seconds, may be < 0
     notes:    [{midi, step, len, inst, dt, vel}] }
   Both lists sorted by (step, dt). variant is null except for added
   performance-only hits: 'ghost' (soft snare), 'crash', 'tomHi', 'tomMid',
   'tomLow', 'tomFloor', 'ride' — rows/variants the audio layer knows but
   the step-sequencer grid does not. */
export function buildPerformance(project) {
  const flat = C.flattenSong(project);
  const profile = feelProfile(project);
  const rng = makeRng(contentSeed(project));
  const jit = (amt) => (rng() * 2 - 1) * amt;

  /* ---------- drums: velocity + micro-timing ---------- */
  const hits = [];
  const kickDt = new Map(); // step -> the kick's own dt (bass locks to it)
  for (const h of flat.drumHits) {
    let vel, dt;
    const inBar = ((h.step % 16) + 16) % 16;
    if (h.row === 'kick') {
      vel = inBar === 0 ? 0.97 : inBar % 4 === 0 ? 0.9 : 0.82;
      dt = jit(0.0028);
      kickDt.set(h.step, dt);
    } else if (h.row === 'snare' || h.row === 'clap') {
      vel = 0.93; dt = jit(0.0022);
    } else if (h.row === 'chat') {
      vel = inBar % 4 === 0 ? 0.62 : 0.44;
      dt = 0.0018 + jit(0.002); // hats sit a hair behind the beat
    } else if (h.row === 'ohat') {
      vel = 0.6; dt = jit(0.0025);
    } else { // perc
      vel = 0.5; dt = jit(0.003);
    }
    vel = clamp01(vel + jit(0.05));
    hits.push({ row: h.row, step: h.step, dt, vel, variant: null });
  }

  /* Collision map for performance-only additions. */
  const occupied = new Set(hits.map(h => h.row + '@' + h.step));
  const hasRowAt = (row, step) => occupied.has(row + '@' + step);
  const addHit = (row, step, vel, dt, variant) => {
    hits.push({ row, step, dt, vel, variant: variant || null });
    occupied.add(row + '@' + step);
  };

  /* ---------- which bars carry a fill ---------- */
  // A fill closes a phrase: the last bar of every 4-bar group, or the last
  // bar of a segment whose successor is a different pattern — but never
  // the song's final bar (the song ends, it doesn't fill into silence).
  const totalBars = Math.floor(flat.totalSteps / 16);
  const fillBars = new Set();
  for (let bar = 0; bar < totalBars - 1; bar++) {
    const endsFour = (bar + 1) % 4 === 0;
    let endsSegment = false;
    for (let i = 0; i < flat.segments.length - 1; i++) {
      const seg = flat.segments[i];
      if (Math.floor((seg.startStep + seg.pattern.len) / 16) - 1 === bar &&
          flat.segments[i + 1].pattern.id !== seg.pattern.id) endsSegment = true;
    }
    if (endsFour || endsSegment) fillBars.add(bar);
  }

  /* ---------- ghost snares ---------- */
  // A quiet snare ghost just before/after the backbeat is the oldest
  // drummer's trick there is. Only where the bar already has a backbeat,
  // never in a fill bar, never on top of an existing snare or kick.
  const ghostChance = profile === 'gentle' ? 0.16 : profile === 'laidback' ? 0.42 : 0.34;
  for (let bar = 0; bar < totalBars; bar++) {
    if (fillBars.has(bar)) continue;
    const base = bar * 16;
    const hasBackbeat = hasRowAt('snare', base + 4) || hasRowAt('snare', base + 12);
    if (!hasBackbeat) continue;
    for (const s of [3, 7, 11, 14, 15]) {
      const step = base + s;
      if (hasRowAt('snare', step) || hasRowAt('kick', step)) continue;
      if (rng() < ghostChance) {
        addHit('snare', step, 0.15 + rng() * 0.13, jit(0.003), 'ghost');
      }
    }
  }

  /* ---------- fills + crashes ---------- */
  for (const bar of [...fillBars].sort((a, b) => a - b)) {
    const base = bar * 16;
    // Hats stop for the fill — a real drummer's hands are busy.
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (h.step >= base + 8 && h.step < base + 16 && (h.row === 'chat' || h.row === 'ohat') && !h.variant) {
        occupied.delete(h.row + '@' + h.step);
        hits.splice(i, 1);
      }
    }
    const kind = rng();
    if (profile === 'gentle' || kind < 0.38) {
      // Snare build: hits gather and crescendo into the next bar.
      const steps = [8, 10, 12, 13, 14, 15];
      steps.forEach((s, i) => {
        if (!hasRowAt('snare', base + s)) {
          addHit('snare', base + s, 0.36 + (0.58 * i) / (steps.length - 1), jit(0.002), null);
        }
      });
    } else if (kind < 0.74) {
      // Tom descent around the kit.
      const toms = [['tomHi', 8], ['tomMid', 10], ['tomLow', 12], ['tomFloor', 14]];
      for (const [row, s] of toms) addHit(row, base + s, 0.74 + (s - 8) * 0.03, jit(0.002), row);
    } else {
      // Hat-and-snare roll for driving/laid-back grooves.
      for (const s of [8, 10]) if (!hasRowAt('ohat', base + s)) addHit('ohat', base + s, 0.55, jit(0.002), null);
      const steps = [12, 13, 14, 15];
      steps.forEach((s, i) => {
        if (!hasRowAt('snare', base + s)) addHit('snare', base + s, 0.5 + 0.15 * i, jit(0.0018), null);
      });
    }
    // Crash on the downbeat the fill lands on (if the song continues).
    if (bar + 1 < totalBars && rng() < 0.85) {
      addHit('crash', (bar + 1) * 16, 0.8, 0, 'crash');
    }
  }

  hits.sort((a, b) => a.step - b.step || a.dt - b.dt);

  /* ---------- notes: velocity curves, strum, bass lock ---------- */
  // Phrase arc per segment: performances breathe — the middle of a phrase
  // is played a little stronger than its edges.
  const segOf = (step) => {
    for (const s of flat.segments) {
      if (step >= s.startStep && step < s.startStep + s.pattern.len) return s;
    }
    return null;
  };
  const arc = (step) => {
    const s = segOf(step);
    if (!s || !s.pattern.len) return 1;
    const pos = (step - s.startStep) / s.pattern.len;
    return 0.93 + 0.11 * Math.sin(Math.PI * Math.min(1, Math.max(0, pos)));
  };

  // Strum groups: pad-family notes sharing a step are one chord gesture.
  const strumIndex = new Map(); // key step|inst -> count assigned so far
  const strummed = flat.notes
    .filter(n => n.inst === 'pad' || n.inst === 'softpad')
    .sort((a, b) => a.step - b.step || a.midi - b.midi);
  const strumDt = new Map();
  for (const n of strummed) {
    const key = n.step + '|' + n.inst;
    const i = strumIndex.get(key) || 0;
    strumIndex.set(key, i + 1);
    strumDt.set(n, i * (n.inst === 'softpad' ? 0.026 : 0.015));
  }

  const notes = flat.notes.map(n => {
    let vel, dt;
    const a = arc(n.step);
    if (n.inst === 'bass') {
      vel = (n.step % 16 === 0 ? 0.95 : 0.86) * a;
      dt = kickDt.has(n.step) ? kickDt.get(n.step) : jit(0.002); // locked to the kick
    } else if (n.inst === 'pad') {
      vel = 0.52 * a; dt = strumDt.get(n) || 0;
    } else if (n.inst === 'softpad') {
      vel = 0.46 * a; dt = strumDt.get(n) || 0;
    } else if (n.inst === 'chip') {
      vel = 0.72 * a; dt = jit(0.0016);
    } else if (n.inst === 'pluck') {
      vel = (n.step % 8 === 0 ? 0.8 : 0.72) * a; dt = jit(0.004);
    } else { // lead
      vel = (n.step % 8 === 0 ? 0.84 : 0.78) * a;
      dt = jit(0.0055) + (profile === 'laidback' ? 0.004 : profile === 'driving' ? -0.0015 : 0);
    }
    vel = clamp01(vel + jit(0.045));
    return { midi: n.midi, step: n.step, len: n.len, inst: n.inst, dt, vel };
  });
  notes.sort((a, b) => a.step - b.step || a.dt - b.dt);

  return { profile, drumHits: hits, notes };
}
