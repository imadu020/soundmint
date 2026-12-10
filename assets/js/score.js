/* SoundMint Score Mode — background music for videos.
   Pure, deterministic, no DOM, no WebAudio (the UI layer renders).

   One score is ONE composition, not a pile of songs. A single locked
   seed decides the key, the tempo, the chord language, the instrument
   palette and a recurring main motif; the score is then generated in
   sections (~30–60 s each) that all derive from that same seed + theme,
   so the last section is recognisably the same piece as the first.
   Sections differ only in intensity, which follows the arc the user
   picked: note density, dynamics (which layers play), dissonance,
   register and percussion all track the arc's value at that point.

   Exports: SCORE_GENRES, SCORE_ARCS, detectScoreGenre, arcIntensity,
            composeScore. composeScore returns { meta, plan, projects }
   where projects is one ordinary SoundMint project per section (core.js
   shape), ready for the shared performance/render pipeline. */

import * as C from './core.js';
import { hashSeed, makeRng } from './composer.js';

/* ---------------- Genres & arcs (UI-facing lists) ---------------- */

export const SCORE_GENRES = [
  { val: 'horror', label: 'Horror' },
  { val: 'cinematic', label: 'Cinematic' },
  { val: 'calm', label: 'Calm' },
  { val: 'corporate', label: 'Corporate' },
  { val: 'vlog', label: 'Vlog' },
  { val: 'documentary', label: 'Documentary' },
  { val: 'kids', label: 'Kids' },
  { val: 'epic', label: 'Epic' },
];

export const SCORE_ARCS = [
  { val: 'calm', label: 'Stay calm throughout' },
  { val: 'build', label: 'Slow build to a big ending' },
  { val: 'tense', label: 'Tense, calm, tense again' },
  { val: 'strong', label: 'Start strong, end calm' },
];

/* Intensity control points per arc: [position 0..1, intensity 0..1].
   arcIntensity smooth-interpolates between them (cosine easing), so the
   music swells and settles gradually instead of jumping. */
const ARC_POINTS = {
  calm: [[0, 0.28], [0.5, 0.34], [1, 0.26]],
  build: [[0, 0.18], [0.45, 0.42], [0.75, 0.68], [1, 1.0]],
  tense: [[0, 0.55], [0.25, 0.88], [0.5, 0.32], [0.62, 0.38], [0.85, 0.92], [1, 0.7]],
  strong: [[0, 0.92], [0.35, 0.78], [0.7, 0.45], [1, 0.24]],
};

export function arcIntensity(arc, t) {
  const pts = ARC_POINTS[arc] || ARC_POINTS.build;
  const x = Math.min(1, Math.max(0, t));
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x >= x0 && x <= x1) {
      const f = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      const s = 0.5 - 0.5 * Math.cos(Math.PI * f); // smoothstep
      return y0 + (y1 - y0) * s;
    }
  }
  return pts[pts.length - 1][1];
}

/* ---------------- Genre detection from free text ---------------- */

const GENRE_KEYWORDS = {
  horror: ['horror', 'scary', 'haunted', 'ghost', 'ghosts', 'creepy', 'thriller', 'dark', 'abandoned', 'demon', 'zombie', 'fear', 'nightmare', 'spooky', 'killer', 'murder'],
  cinematic: ['cinematic', 'film', 'movie', 'trailer', 'story', 'short film', 'drama', 'emotional'],
  calm: ['calm', 'relax', 'relaxing', 'meditation', 'yoga', 'sleep', 'study', 'focus', 'peaceful', 'spa', 'ambient', 'soft', 'lofi', 'lo-fi'],
  corporate: ['corporate', 'business', 'company', 'presentation', 'explainer', 'product', 'startup', 'office', 'brand'],
  vlog: ['vlog', 'travel', 'daily', 'lifestyle', 'blog', 'trip', 'adventure vlog', 'routine'],
  documentary: ['documentary', 'nature', 'history', 'science', 'wildlife', 'interview', 'education', 'educational', 'animals'],
  kids: ['kids', 'children', 'child', 'cartoon', 'nursery', 'baby', 'toy', 'school kids'],
  epic: ['epic', 'battle', 'war', 'hero', 'heroic', 'game', 'gaming', 'sport', 'sports', 'workout', 'montage', 'action'],
};

export function detectScoreGenre(text) {
  const lower = String(text == null ? '' : text).toLowerCase();
  if (!lower.trim()) return null;
  const tokens = new Set(lower.split(/[^a-z0-9-]+/).filter(Boolean));
  let best = null, bestHits = 0;
  for (const [g, kws] of Object.entries(GENRE_KEYWORDS)) {
    let hits = 0;
    for (const kw of kws) {
      if (kw.includes(' ')) { if (lower.includes(kw)) hits += 2; }
      else if (tokens.has(kw)) hits++;
    }
    if (hits > bestHits) { bestHits = hits; best = g; }
  }
  return best;
}

/* ---------------- Profiles ----------------
   Everything a genre means musically, in one table. Instruments are the
   core.js names — the sample layer maps them to real recordings:
   lead → piano, pluck → guitar, pad/softpad → strings, bass → bass. */

const MAJOR_PROG = [[1, 5, 6, 4], [1, 6, 4, 5], [1, 4, 6, 5], [6, 4, 1, 5]];
const MINOR_PROG = [[1, 6, 3, 7], [1, 4, 6, 5], [1, 7, 6, 7], [1, 6, 7, 1]];
const KEY_LABELS = {
  major: 'major', minor: 'minor', dorian: 'Dorian', mixolydian: 'Mixolydian',
  pentMajor: 'major pentatonic', pentMinor: 'minor pentatonic', blues: 'blues', harmonic: 'harmonic minor',
};

const PROFILES = {
  horror: {
    label: 'Horror', scales: ['harmonic', 'minor'], bpm: [56, 74], majorish: false,
    motifInst: 'lead', motifRange: [70, 83], motifStyle: 'sparse',
    padInst: 'pad', padRange: [36, 50], bassRange: [36, 45],
    density: 0.4, texture: 'sparse-high', dissonance: true, tonicPedal: true,
  },
  cinematic: {
    label: 'Cinematic', scales: ['minor', 'dorian', 'harmonic'], bpm: [78, 102], majorish: false,
    motifInst: 'lead', motifRange: [60, 77], motifStyle: 'balanced',
    padInst: 'pad', padRange: [46, 64], bassRange: [38, 50],
    density: 0.55, texture: 'arp', dissonance: false,
  },
  epic: {
    label: 'Epic', scales: ['minor', 'harmonic'], bpm: [88, 118], majorish: false,
    motifInst: 'lead', motifRange: [62, 79], motifStyle: 'balanced',
    padInst: 'pad', padRange: [46, 65], bassRange: [38, 50],
    density: 0.8, texture: 'arp', dissonance: false,
  },
  calm: {
    label: 'Calm', scales: ['major', 'dorian', 'pentMajor'], bpm: [60, 80], majorish: true,
    motifInst: 'lead', motifRange: [62, 77], motifStyle: 'sparse',
    padInst: 'softpad', padRange: [48, 65], bassRange: [40, 50],
    density: 0.35, texture: 'gentle', dissonance: false,
  },
  corporate: {
    label: 'Corporate', scales: ['major', 'mixolydian'], bpm: [100, 122], majorish: true,
    motifInst: 'pluck', motifRange: [60, 76], motifStyle: 'balanced',
    padInst: 'softpad', padRange: [50, 65], bassRange: [40, 52],
    density: 0.65, texture: 'arp', dissonance: false,
  },
  vlog: {
    label: 'Vlog', scales: ['major', 'pentMajor'], bpm: [92, 116], majorish: true,
    motifInst: 'pluck', motifRange: [62, 78], motifStyle: 'bouncy',
    padInst: 'softpad', padRange: [50, 65], bassRange: [40, 52],
    density: 0.6, texture: 'arp', dissonance: false,
  },
  documentary: {
    label: 'Documentary', scales: ['dorian', 'minor', 'major'], bpm: [70, 94], majorish: false,
    motifInst: 'lead', motifRange: [60, 76], motifStyle: 'sparse',
    padInst: 'softpad', padRange: [46, 62], bassRange: [38, 50],
    density: 0.4, texture: 'gentle', dissonance: false,
  },
  kids: {
    label: 'Kids', scales: ['pentMajor', 'major'], bpm: [102, 126], majorish: true,
    motifInst: 'pluck', motifRange: [64, 80], motifStyle: 'bouncy',
    padInst: 'softpad', padRange: [52, 67], bassRange: [42, 54],
    density: 0.6, texture: 'arp', dissonance: false,
  },
};

/* Motif rhythm templates: [step, len] pairs inside a 2-bar (32-step)
   window. Pitch comes from a seeded walk over the scale ladder. */
const MOTIF_RHYTHMS = {
  sparse: [[0, 6], [8, 4], [16, 6], [24, 3], [28, 4]],
  balanced: [[0, 4], [4, 4], [8, 6], [16, 4], [22, 2], [24, 6]],
  bouncy: [[0, 2], [4, 2], [8, 4], [12, 2], [16, 4], [20, 2], [24, 6]],
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function toneLadder(root, scale, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (C.inScale(m, root, scale)) out.push(m);
  return out;
}

/* ---------------- composeScore ---------------- */

export function composeScore(opts = {}) {
  const text = String(opts.text || '');
  const genre = PROFILES[opts.genre] ? opts.genre : (detectScoreGenre(text) || 'cinematic');
  const P = PROFILES[genre];
  const arc = ARC_POINTS[opts.arc] ? opts.arc : 'build';
  let targetSec = Math.round((+opts.minutes || 0) * 60 + (+opts.seconds || 0));
  if (!isFinite(targetSec) || targetSec <= 0) targetSec = 180;
  targetSec = clamp(targetSec, 60, 1800);

  const seed = opts.seed == null
    ? hashSeed('soundmint-score:' + text + '|' + genre + '|' + targetSec + '|' + arc)
    : opts.seed;
  const rng = makeRng(hashSeed('soundmint-score:' + String(seed)));

  /* --- The locked identity of this score: key, tempo, chords, motif --- */
  const scale = P.scales[Math.floor(rng() * P.scales.length)];
  const majorish = ['major', 'pentMajor', 'mixolydian'].includes(scale);
  const rootSet = majorish ? [60, 65, 67, 62] : [57, 62, 59, 64];
  const root = rootSet[Math.floor(rng() * rootSet.length)];
  const keyName = C.NOTE_NAMES[((root % 12) + 12) % 12] + ' ' + KEY_LABELS[scale];
  const nominalBpm = P.bpm[0] + Math.floor(rng() * (P.bpm[1] - P.bpm[0] + 1));
  const progPool = majorish ? MAJOR_PROG : MINOR_PROG;
  const prog = progPool[Math.floor(rng() * progPool.length)];

  /* Motif: rhythm template + a seeded pitch walk in ladder offsets.
     One leap for character; the walk is stored as offsets so the motif
     can be re-stated over any chord of the progression. */
  const rhythm = MOTIF_RHYTHMS[P.motifStyle];
  const offsets = [0];
  {
    let cur = 0;
    const leapAt = 1 + Math.floor(rng() * (rhythm.length - 2));
    for (let i = 1; i < rhythm.length; i++) {
      if (i === leapAt) cur += rng() < 0.5 ? -4 : 4;
      else cur += [-2, -1, -1, 0, 1, 1, 2][Math.floor(rng() * 7)];
      cur = clamp(cur, -3, 7);
      offsets.push(cur);
    }
    offsets[offsets.length - 1] = 0; // a statement of the theme lands home
  }
  const ladder = toneLadder(root, scale, P.motifRange[0], P.motifRange[1]);
  let tonicIdx = ladder.findIndex(m => ((m % 12) + 12) % 12 === ((root % 12) + 12) % 12);
  if (tonicIdx < 0) tonicIdx = 0;
  // Keep the whole motif inside the ladder for every chord degree.
  const maxOff = Math.max(...offsets), minOff = Math.min(...offsets);
  tonicIdx = clamp(tonicIdx, -minOff, ladder.length - 1 - maxOff - 6);
  const motifForDegree = (degree) => {
    const base = clamp(tonicIdx + (degree - 1), -minOff, ladder.length - 1 - maxOff);
    return rhythm.map(([step, len], i) => ({
      midi: ladder[clamp(base + offsets[i], 0, ladder.length - 1)], step, len,
    }));
  };
  const motifHome = motifForDegree(1).map(n => n.midi);

  /* --- Timeline: whole bars, sections of ~30–60 s --- */
  const barDur = 240 / nominalBpm;
  let barsPerSection = clamp(Math.round(42 / barDur / 4) * 4, 8, 20);
  let best = null;
  for (const totalBars of [Math.round(targetSec / barDur) - 1, Math.round(targetSec / barDur), Math.round(targetSec / barDur) + 1]) {
    if (totalBars < 4) continue;
    // Section split for this candidate (to count the joins).
    let rem = totalBars, n = 0;
    while (rem > 0) { const take = Math.min(barsPerSection, rem); rem -= take; n++; }
    const joins = Math.max(0, n - 1);
    const renderBpm = totalBars * 240 / (targetSec + joins * XFADE_SEC);
    const shift = Math.abs(renderBpm - nominalBpm) / nominalBpm;
    if (!best || shift < best.shift) best = { totalBars, renderBpm, shift };
  }
  const totalBars = best.totalBars;
  const renderBpm = Math.round(best.renderBpm * 100) / 100;

  const sectionBars = [];
  {
    let rem = totalBars;
    while (rem > 0) {
      let take = Math.min(barsPerSection, rem);
      if (rem - take > 0 && rem - take < 4) take = rem; // no runt final section
      sectionBars.push(take);
      rem -= take;
    }
  }

  /* --- Generate the sections --- */
  const projects = [];
  const planSections = [];
  const motifBySection = [];
  let globalBar = 0;

  sectionBars.forEach((bars, sIdx) => {
    const intensity = arcIntensity(arc, (globalBar + bars / 2) / totalBars);
    const srng = makeRng(hashSeed('soundmint-score:' + String(seed) + ':sec' + sIdx));
    const patterns = [];
    const song = [];
    let patCounter = 0;
    let pat = null;
    const newPat = () => {
      patCounter++;
      pat = { id: 'pat_s' + sIdx + '_' + patCounter, name: 'Section ' + (sIdx + 1), len: 0, drums: {}, notes: [] };
      for (const r of C.DRUM_ROWS) pat.drums[r] = [];
      patterns.push(pat);
      song.push(pat.id);
      return pat;
    };
    const barPat = (localBar) => {
      const need = (localBar % 4) === 0 || !pat ? newPat() : pat;
      need.len += 16;
      for (const r of C.DRUM_ROWS) need.drums[r].push(...new Array(16).fill(false));
      return need;
    };
    const note = (p, midi, stepInPat, len, inst) => p.notes.push({ midi, step: stepInPat, len, inst });
    const hit = (p, row, stepInPat) => { p.drums[row][stepInPat] = true; };

    const isLastSection = sIdx === sectionBars.length - 1;

    for (let b = 0; b < bars; b++) {
      const g = globalBar + b;
      const degree = prog[g % 4];
      const p = barPat(b);
      const base = (b % 4) * 16;
      const chord = C.degreeChord(root, scale, degree);
      const lastBarOfScore = isLastSection && b === bars - 1;

      /* Pad / drone — the harmonic bed. */
      const padTones = [];
      if (genre === 'horror') {
        padTones.push(C.foldIntoRange(chord[0], P.padRange[0], P.padRange[1]));
        padTones.push(C.foldIntoRange(chord[0] + 7, P.padRange[0], P.padRange[1]));
        if (intensity > 0.45) padTones.push(C.foldIntoRange(chord[2], P.padRange[0], P.padRange[1] + 4));
      } else if (intensity < 0.3) {
        padTones.push(C.foldIntoRange(chord[0], P.padRange[0], P.padRange[1]));
        padTones.push(C.foldIntoRange(chord[2], P.padRange[0], P.padRange[1]));
      } else {
        for (const t of chord) padTones.push(C.foldIntoRange(t, P.padRange[0], P.padRange[1]));
        if ((genre === 'cinematic' || genre === 'epic') && intensity > 0.5) {
          padTones.push(C.foldIntoRange(C.degreeChord(root, scale, degree + 8)[0], P.padRange[0], P.padRange[1]));
        }
      }
      const seenPad = new Set();
      for (const m of padTones) {
        if (seenPad.has(m)) continue;
        seenPad.add(m);
        if (intensity > 0.65 && !lastBarOfScore) {
          note(p, m, base, 8, P.padInst);
          note(p, m, base + 8, 8, P.padInst);
        } else {
          note(p, m, base, 16, P.padInst);
        }
      }

      /* Tonic pedal (horror): the tonic root drones under every
         non-tonic bar too, so the key is anchored in every section —
         the constant dread note that makes 31 sections one place.
         (On tonic bars the pad already holds the root.) */
      if (P.tonicPedal && degree !== 1) {
        note(p, C.foldIntoRange(root, 36, 47), base, 16, P.padInst);
      }

      /* Bass — the root, in the profile's rhythm. */
      const bassRoot = C.foldIntoRange(chord[0], P.bassRange[0], P.bassRange[1]);
      if (genre === 'horror' || genre === 'documentary') {
        note(p, bassRoot, base, 16, 'bass');
      } else if (genre === 'calm') {
        note(p, bassRoot, base, 8, 'bass');
        note(p, bassRoot, base + 8, 8, 'bass');
      } else {
        const kicks = genre === 'corporate' ? [0, 4, 8, 12] : [0, 8];
        for (const s of kicks) note(p, bassRoot, base + s, 3, 'bass');
      }

      /* Percussion — enters and thickens with intensity. */
      if (genre === 'horror') {
        hit(p, 'kick', base);
        if (intensity > 0.5) hit(p, 'kick', base + 8);
        if (intensity > 0.75) hit(p, 'kick', base + 11); // the second heartbeat thump
      } else if (genre === 'cinematic' || genre === 'epic') {
        if (intensity > 0.35) { hit(p, 'kick', base); hit(p, 'kick', base + 8); }
        if (intensity > 0.55) { hit(p, 'perc', base + 6); hit(p, 'perc', base + 14); }
        if (intensity > 0.75) hit(p, 'kick', base + 10);
        if (genre === 'epic' && intensity > 0.8) for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) hit(p, 'chat', base + s);
      } else if (genre === 'corporate') {
        if (intensity > 0.3) for (const s of [0, 4, 8, 12]) hit(p, 'kick', base + s);
        if (intensity > 0.5) for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) hit(p, 'chat', base + s);
        if (intensity > 0.65) { hit(p, 'clap', base + 4); hit(p, 'clap', base + 12); }
      } else if (genre === 'vlog') {
        hit(p, 'kick', base); hit(p, 'kick', base + 8);
        if (intensity > 0.35) { hit(p, 'snare', base + 4); hit(p, 'snare', base + 12); }
        if (intensity > 0.5) for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) hit(p, 'chat', base + s);
      } else if (genre === 'kids') {
        if (intensity > 0.3) { hit(p, 'kick', base); hit(p, 'kick', base + 8); }
        if (intensity > 0.45) for (const s of [0, 4, 8, 12]) hit(p, 'chat', base + s);
        if (intensity > 0.6) hit(p, 'perc', base + 14);
      } else if (genre === 'documentary') {
        if (intensity > 0.45) hit(p, 'perc', base);
        if (intensity > 0.6) hit(p, 'kick', base);
      }
      // calm: no drum grid at all — the pad and motif carry it.

      /* Texture — arpeggios, gentle answers, horror's sparse high piano
         and (only in horror, only when tense) semitone string clusters. */
      const density = P.density * (0.35 + 0.85 * intensity);
      if (P.texture === 'arp') {
        const tones = chord.map(t => C.foldIntoRange(t, P.motifRange[0] - 7, P.motifRange[1] - 5));
        const cyc = [0, 1, 2, 1];
        [2, 6, 10, 14].forEach((s, i) => {
          if (srng() < density) note(p, tones[cyc[i % 4] % tones.length], base + s, 2, 'pluck');
        });
      } else if (P.texture === 'gentle') {
        if (srng() < density) {
          const t = chord[Math.floor(srng() * chord.length)];
          note(p, C.foldIntoRange(t, P.motifRange[0], P.motifRange[1]), base + (srng() < 0.5 ? 4 : 12), 4, 'pluck');
        }
      } else if (P.texture === 'sparse-high') {
        if (srng() < density * 0.55) {
          const hi = toneLadder(root, scale, 76, 88);
          const m = hi[Math.floor(srng() * hi.length)];
          note(p, m, base + [2, 6, 10, 14][Math.floor(srng() * 4)], 3, 'lead');
        }
        if (P.dissonance && intensity > 0.55 && srng() < (intensity - 0.5)) {
          // A string cluster: the chord root and the semitone above it,
          // held together — the sound of something being wrong.
          const cRoot = C.foldIntoRange(chord[0] + 12, 55, 66);
          const at = [0, 8][Math.floor(srng() * 2)];
          note(p, cRoot, base + at, 8, 'pad');
          note(p, cRoot + 1, base + at, 8, 'pad');
        }
      }

      /* The motif — stated at the section's first bar over its chord,
         and again mid-section in longer sections. Same notes, every
         time: this is the piece's identity. */
      const stateMotif = (atBar) => {
        const mp = patterns[patterns.length - 1]; // pattern holding atBar (bars are ≤4 per pattern; atBar%4==0 → fresh pattern)
        const deg = prog[(globalBar + atBar) % 4];
        const evs = motifForDegree(deg);
        for (const n of evs) {
          note(mp, n.midi, n.step, n.len, P.motifInst);
        }
        if (atBar === 0) motifBySection[sIdx] = evs.map(n => ({ step: n.step, midi: n.midi, len: n.len }));
      };
      if (b === 0) stateMotif(0);
      if (b === 8 && bars >= 12) stateMotif(8);

      /* Closing anchor: the very last bar rests on the tonic. */
      if (lastBarOfScore) {
        const tonic = C.foldIntoRange(root, P.motifRange[0], P.motifRange[1]);
        note(p, tonic, base, 16, P.motifInst);
      }
    }

    for (const p of patterns) p.notes.sort((a, b2) => a.step - b2.step || a.midi - b2.midi);
    projects.push({
      version: 1, bpm: renderBpm, swing: 0, root, scale,
      patterns, song, loopLayers: [], takes: [], ttsLines: [],
    });
    planSections.push({ index: sIdx, bars, intensity: Math.round(intensity * 1000) / 1000, startBar: globalBar });
    globalBar += bars;
  });

  const meta = {
    title: P.label + ' background score',
    genre, genreLabel: P.label, arc,
    root, scale, keyName, bpm: nominalBpm, renderBpm,
    durationSec: targetSec, totalBars, sectionCount: sectionBars.length,
    motif: motifHome, motifInst: P.motifInst, seed,
  };
  const barDurRender = 240 / renderBpm;
  const joinTimesSec = planSections.slice(1).map((s, i) => s.startBar * barDurRender - (i + 1) * XFADE_SEC);
  const plan = { sections: planSections, xfadeSec: XFADE_SEC, prog, seed, motifBySection, joinTimesSec };
  return { meta, plan, projects };
}

export const XFADE_SEC = 0.3;
