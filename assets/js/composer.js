/* SoundMint prompt-to-song composer — pure, deterministic, no DOM.
   Turns a text prompt and/or lyrics into a complete SoundMint project
   (see core.js for the project shape) using only seeded randomness:
   identical options always produce a JSON-identical project.

   Exports: hashSeed, makeRng, countSyllables, analyzeLyrics,
            parsePrompt, composeSong. */
import * as C from './core.js';

/* ---------------- Seeded randomness ---------------- */

/* FNV-1a 32-bit hash of a string -> uint32. */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str == null ? '' : str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/* mulberry32 PRNG: seed uint32 -> () => float in [0, 1). */
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- Syllables & lyrics ---------------- */

/* Vowel-group heuristic with silent-e handling. Good enough for English. */
export function countSyllables(word) {
  const raw = String(word == null ? '' : word).trim();
  if (!raw) return 0;
  const w = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 1; // a non-empty token with no letters still gets sung somehow
  if (w.length <= 3) return 1;
  const vowels = 'aeiouy';
  let groups = 0, prevVowel = false;
  for (const ch of w) {
    const isVowel = vowels.includes(ch);
    if (isVowel && !prevVowel) groups++;
    prevVowel = isVowel;
  }
  // Silent trailing 'e' ("goodbye", "fire") — except consonant + "le" ("table").
  if (w.endsWith('e') && groups > 1) {
    const beforeE = w[w.length - 2];
    const consonantLe = w.endsWith('le') && w.length >= 3 && !vowels.includes(w[w.length - 3]);
    if (!vowels.includes(beforeE) && !consonantLe) groups--;
  }
  return Math.max(1, groups);
}

function lineSyllables(text) {
  return text.split(/\s+/).filter(Boolean).reduce((sum, w) => sum + countSyllables(w), 0);
}

const SECTION_TYPES = ['verse', 'chorus', 'bridge', 'intro', 'outro'];
const TAG_RE = /^\s*\[\s*(verse|chorus|bridge|intro|outro)\b[^\]]*\]\s*(.*)$/i;
const PREFIX_RE = /^\s*(verse|chorus|bridge|intro|outro)\s*:\s*(.*)$/i;

/* Parse lyrics into sections. Tagged sections keep their type; untagged
   lyrics split into blank-line-separated blocks (verses), and a block that
   exactly repeats an earlier block becomes a chorus. Max 40 lines total. */
export function analyzeLyrics(text) {
  const rawLines = String(text == null ? '' : text).split(/\r?\n/);
  const hasTags = rawLines.some(l => TAG_RE.test(l) || PREFIX_RE.test(l));
  const sections = [];
  const seenLabels = {};
  let lineCount = 0, syllableCount = 0;
  let current = null;

  const newSection = (type) => {
    const n = (seenLabels[type] = (seenLabels[type] || 0) + 1);
    const base = type[0].toUpperCase() + type.slice(1);
    const sec = { type, label: n > 1 ? base + ' ' + n : base, lines: [] };
    sections.push(sec);
    return sec;
  };
  const addLine = (sec, txt) => {
    if (lineCount >= 40) return;
    const syllables = lineSyllables(txt);
    sec.lines.push({ text: txt, syllables });
    lineCount++; syllableCount += syllables;
  };

  if (hasTags) {
    for (const raw of rawLines) {
      if (lineCount >= 40) break;
      const tag = TAG_RE.exec(raw) || PREFIX_RE.exec(raw);
      if (tag) {
        current = newSection(tag[1].toLowerCase());
        const rest = (tag[2] || '').trim();
        if (rest) addLine(current, rest);
        continue;
      }
      const txt = raw.trim();
      if (!txt) continue; // blank lines do not end a tagged section
      if (!current) current = newSection('verse');
      addLine(current, txt);
    }
  } else {
    // Untagged: blank-line-separated blocks.
    const blocks = [];
    let block = [];
    for (const raw of rawLines) {
      const txt = raw.trim();
      if (!txt) { if (block.length) { blocks.push(block); block = []; } continue; }
      block.push(txt);
    }
    if (block.length) blocks.push(block);
    const seenBlocks = new Map(); // normalized block text -> first section
    for (const b of blocks) {
      if (lineCount >= 40) break;
      const key = b.map(t => t.toLowerCase()).join('\n');
      const type = seenBlocks.has(key) ? 'chorus' : 'verse';
      const sec = newSection(type);
      if (!seenBlocks.has(key)) seenBlocks.set(key, sec);
      for (const txt of b) { if (lineCount >= 40) break; addLine(sec, txt); }
    }
  }

  const kept = sections.filter(s => s.lines.length > 0);
  return { sections: kept, lineCount, syllableCount };
}

/* ---------------- Prompt parsing ---------------- */

const MOOD_KEYWORDS = {
  happy: ['happy', 'joyful', 'joy', 'upbeat', 'cheerful', 'fun', 'sunny', 'celebration', 'party'],
  sad: ['sad', 'melancholy', 'heartbreak', 'lonely', 'rain', 'tears', 'goodbye', 'missing'],
  calm: ['calm', 'chill', 'relax', 'relaxing', 'peaceful', 'lofi', 'lo-fi', 'study', 'focus', 'sleep', 'lullaby', 'meditation', 'ambient', 'soft'],
  energetic: ['energetic', 'energy', 'workout', 'running', 'dance', 'party', 'hype', 'pump', 'fast', 'intense', 'club'],
  romantic: ['romantic', 'love', 'wedding', 'valentine', 'anniversary', 'sweetheart'],
  epic: ['epic', 'cinematic', 'heroic', 'trailer', 'battle', 'dramatic', 'orchestral'],
};
const GENRE_KEYWORDS = {
  pop: ['pop'],
  rock: ['rock'],
  electronic: ['electronic', 'techno', 'edm', 'house', 'synthwave'],
  hiphop: ['hip hop', 'hip-hop', 'rap', 'trap', 'boom bap'],
  lofi: ['lofi', 'lo-fi'],
  jazz: ['jazz'],
  folk: ['folk', 'acoustic', 'country'],
  cinematic: ['cinematic', 'orchestral', 'soundtrack', 'film'],
};
const OCCASIONS = ['birthday', 'wedding', 'christmas', 'anniversary', 'graduation', 'new year'];
const MOOD_ENERGY = { happy: 0.65, sad: 0.3, calm: 0.2, energetic: 0.95, romantic: 0.45, epic: 0.7 };

function keywordHits(lowerText, tokens, keywords) {
  let hits = 0;
  for (const kw of keywords) {
    if (kw.includes(' ') || kw.includes('-')) { if (lowerText.includes(kw)) hits++; }
    else if (tokens.has(kw)) hits++;
  }
  return hits;
}

export function parsePrompt(text) {
  const original = String(text == null ? '' : text);
  const lower = original.toLowerCase();
  const tokens = new Set(lower.split(/[^a-z0-9-]+/).filter(Boolean));

  let mood = 'happy', best = 0;
  for (const [m, kws] of Object.entries(MOOD_KEYWORDS)) {
    const hits = keywordHits(lower, tokens, kws);
    if (hits > best) { best = hits; mood = m; }
  }

  let genre = null; best = 0;
  for (const [g, kws] of Object.entries(GENRE_KEYWORDS)) {
    let hits = keywordHits(lower, tokens, kws);
    if (g === 'electronic' && mood === 'energetic' && tokens.has('dance')) hits++;
    if (hits > best) { best = hits; genre = g; }
  }

  let occasion = null;
  for (const occ of OCCASIONS) {
    if (occ.includes(' ') ? lower.includes(occ) : tokens.has(occ)) { occasion = occ; break; }
  }

  const nameMatch = /\bfor\s+([A-Z][a-zA-Z]+)/.exec(original);
  const nameHint = nameMatch ? nameMatch[1] : null;

  let energy = MOOD_ENERGY[mood];
  if (genre === 'electronic') energy = Math.min(1, energy + 0.05);
  return { mood, genre, energy, occasion, nameHint };
}

/* ---------------- Composition helpers ---------------- */

const MOOD_GENRE = { happy: 'pop', sad: 'folk', calm: 'lofi', energetic: 'electronic', romantic: 'pop', epic: 'cinematic' };
const BPM_RANGES = { happy: [104, 124], sad: [66, 84], calm: [68, 86], energetic: [122, 140], romantic: [78, 96], epic: [84, 104] };
const GENRE_BPM_TWEAK = { electronic: 6, lofi: -8, jazz: 4, hiphop: -4 };
const MAJOR_POOL = [[1, 5, 6, 4], [1, 6, 4, 5], [1, 4, 5, 4], [6, 4, 1, 5]];
const MINOR_POOL = [[1, 6, 3, 7], [1, 4, 6, 5], [1, 7, 6, 7], [1, 4, 1, 4]];
const MAJOR_SCALES = ['major', 'pentMajor', 'mixolydian'];
const KEY_LABELS = {
  major: 'major', minor: 'minor', dorian: 'Dorian', mixolydian: 'Mixolydian',
  pentMajor: 'major pentatonic', pentMinor: 'minor pentatonic', blues: 'blues', harmonic: 'harmonic minor',
};
const STOPWORDS = new Set(['a', 'an', 'the', 'about', 'of', 'to', 'in', 'on', 'for', 'and', 'with', 'me', 'my',
  'please', 'make', 'create', 'song', 'music', 'beat', 'beats', 'track', 'some', 'that', 'this', 'it', 'is', 'feel', 'feeling']);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const titleCase = (w) => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;

/* Scale tones (MIDI numbers) inside [lo, hi], ascending. */
function toneLadder(root, scale, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (C.inScale(m, root, scale)) out.push(m);
  return out;
}

/* Fold by octaves into [lo, hi]; if the pitch class has no representative in
   the (narrow) range, land on the nearest octave above lo instead, so the
   result is always a valid in-range note. */
function foldSafe(midi, lo, hi) {
  let m = midi;
  while (m < lo) m += 12;
  while (m > hi) m -= 12;
  if (m < lo) m += 12;
  return m;
}

function drumTemplate(genre, sectionType) {
  const every2 = [0, 2, 4, 6, 8, 10, 12, 14];
  switch (genre) {
    case 'rock': return { kick: [0, 8, 10], snare: [4, 12], chat: every2 };
    case 'electronic': return { kick: [0, 4, 8, 12], clap: [4, 12], ohat: [2, 6, 10, 14], chat: [0, 4, 8, 12] };
    case 'hiphop': return { kick: [0, 7, 10], snare: [4, 12], chat: every2, perc: [3, 11] };
    case 'lofi': return { kick: [0, 10], snare: [4, 12], chat: every2 };
    case 'jazz': return { perc: [0, 4, 8, 12, 14], kick: [0], snare: [7, 12] };
    case 'folk': return { kick: [0, 8], perc: [4, 12], chat: [0, 8] };
    case 'cinematic': return { kick: [0, 8], perc: [0, 6, 12], snare: sectionType === 'chorus' ? [12] : [] };
    default: return { kick: [0, 8], snare: [4, 12], chat: every2, ohat: [14] }; // pop
  }
}

/* The per-bar drum template for a section, after intro/outro thinning
   and the chorus lift. Computed once per pattern so the accompaniment
   can follow the same kick pattern the drums will play. */
function sectionDrumTemplate(genre, sectionType, mood, energy) {
  const base = drumTemplate(genre, sectionType);
  let tpl = base;
  if (sectionType === 'intro' || sectionType === 'outro') {
    if (mood === 'calm' && sectionType === 'intro') tpl = {};
    else tpl = { kick: (base.kick || []).slice(0, 2), chat: (base.chat || [0, 8]).slice(0, 4) };
  } else if (sectionType === 'chorus') {
    tpl = { ...base };
    if (energy >= 0.4) {
      const kick = new Set(tpl.kick || []); kick.add(14);
      tpl = { ...tpl, kick: [...kick].sort((a, b) => a - b) };
    }
  }
  return tpl;
}

/* Apply a per-bar drum template to a pattern. */
function applyDrums(pat, tpl, bars) {
  for (let bar = 0; bar < bars; bar++) {
    for (const [row, steps] of Object.entries(tpl)) {
      for (const s of steps) pat.drums[row][bar * 16 + s] = true;
    }
  }
}

/* Pad chord tones + bass for one bar of a pattern.
   Real-arrangement touches, all deterministic:
   - jazz and lo-fi chords gain their 7th, cinematic chords an added 9th
     (both are scale tones of the degree chord, folded into pad range);
   - the bass plays the chord root ON the kick drum's own steps — the
     oldest lock-in trick in recorded music — with the last note of the
     bar sometimes stepping to the chord's fifth, like a bassist walking
     into the next bar. Calm/sad songs keep long half-bar roots. */
function applyAccompaniment(pat, bar, degree, ctx) {
  const { root, scale, mood, genre, kickSteps, rng } = ctx;
  const chord = C.degreeChord(root, scale, degree);
  const padInst = (mood === 'calm' || mood === 'sad') ? 'softpad' : 'pad';
  const seen = new Set();
  const padTones = [...chord];
  if (genre === 'jazz' || genre === 'lofi') padTones.push(C.degreeChord(root, scale, degree + 6)[0]);
  else if (genre === 'cinematic') padTones.push(C.degreeChord(root, scale, degree + 8)[0]);
  for (const tone of padTones) {
    const m = C.foldIntoRange(tone, 52, 67);
    if (seen.has(m)) continue;
    seen.add(m);
    pat.notes.push({ midi: m, step: bar * 16, len: 16, inst: padInst });
  }
  const bassMidi = foldSafe(chord[0], 48, 55);
  if (mood === 'calm' || mood === 'sad') {
    pat.notes.push({ midi: bassMidi, step: bar * 16, len: 8, inst: 'bass' });
    pat.notes.push({ midi: bassMidi, step: bar * 16 + 8, len: 8, inst: 'bass' });
    return;
  }
  const kicks = (kickSteps && kickSteps.length ? [...kickSteps] : [0, 4, 8, 12]).sort((a, b) => a - b);
  const fifthMidi = foldSafe(chord[2], 48, 57);
  kicks.forEach((s, i) => {
    const next = i + 1 < kicks.length ? kicks[i + 1] : 16;
    const isLast = i === kicks.length - 1;
    const walk = isLast && kicks.length > 1 && rng && rng() < 0.35;
    pat.notes.push({
      midi: walk ? fifthMidi : bassMidi,
      step: bar * 16 + s, len: Math.max(2, Math.min(4, next - s)), inst: 'bass',
    });
  });
}

/* Arpeggiated chord tones — the quiet second voice that answers the
   melody in real arrangements. Plucked, off the beat, cycling the chord
   tones. Only where the melody itself is not the pluck (folk/lo-fi
   melodies already carry that texture). */
function applyArpeggio(pat, bar, degree, ctx, steps) {
  const { root, scale } = ctx;
  const chord = C.degreeChord(root, scale, degree);
  const tones = chord.map(t => C.foldIntoRange(t, 55, 70));
  const cycle = [0, 1, 2, 1];
  steps.forEach((s, i) => {
    pat.notes.push({ midi: tones[cycle[i % cycle.length]], step: bar * 16 + s, len: 2, inst: 'pluck' });
  });
}

const ARP_GENRES = ['pop', 'rock', 'electronic', 'hiphop', 'cinematic', 'jazz'];

function melodyInstFor(genre, mood) {
  if (genre === 'electronic') return 'chip';
  if (genre === 'folk' || mood === 'calm' || genre === 'lofi') return 'pluck';
  return 'lead';
}

/* ---------------- composeSong ---------------- */

export function composeSong(opts = {}) {
  const prompt = String(opts.prompt || '');
  const lyricsText = String(opts.lyrics || '');
  const seed = opts.seed == null ? 1 : opts.seed;
  const feel = opts.feel || 'balanced';
  const length = opts.length || 'normal';

  const parsed = parsePrompt(prompt);
  const mood = opts.mood || parsed.mood;
  const genre = opts.genre || parsed.genre || MOOD_GENRE[mood] || 'pop';
  const rng = makeRng(hashSeed('soundmint:' + String(seed)));

  /* --- BPM --- */
  let [lo, hi] = BPM_RANGES[mood] || BPM_RANGES.happy;
  const tweak = GENRE_BPM_TWEAK[genre] || 0;
  lo += tweak; hi += tweak;
  if (feel === 'gentle') { lo -= 8; hi -= 8; }
  if (feel === 'driving') { lo += 8; hi += 8; }
  lo = clamp(lo, 60, 150); hi = clamp(hi, 60, 150);
  if (hi < lo) hi = lo;
  const bpm = lo + Math.floor(rng() * (hi - lo + 1));

  /* --- Scale --- */
  let scale;
  if (mood === 'happy') scale = rng() < 0.5 ? 'major' : 'pentMajor';
  else if (mood === 'sad') scale = 'minor';
  else if (mood === 'calm') scale = genre === 'lofi' ? 'minor' : genre === 'jazz' ? 'dorian' : genre === 'folk' ? 'pentMinor' : 'dorian';
  else if (mood === 'romantic') scale = rng() < 0.5 ? 'major' : 'mixolydian';
  else if (mood === 'epic') scale = rng() < 0.5 ? 'harmonic' : 'minor';
  else if (mood === 'energetic') scale = (genre === 'electronic' || genre === 'hiphop') ? 'minor' : 'major';
  else scale = 'major';

  /* --- Root & key --- */
  const majorish = MAJOR_SCALES.includes(scale);
  const rootSet = majorish ? [60, 65, 67, 62] : [57, 62, 64, 60];
  const root = rootSet[Math.floor(rng() * rootSet.length)];
  const keyName = C.NOTE_NAMES[((root % 12) + 12) % 12] + ' ' + KEY_LABELS[scale];

  /* --- Swing --- */
  const swing = genre === 'hiphop' ? 0.12 : genre === 'lofi' ? 0.16 : genre === 'jazz' ? 0.22 : genre === 'folk' ? 0.04 : rng() * 0.05;

  /* --- Progressions --- */
  const pool = majorish ? MAJOR_POOL : MINOR_POOL;
  const progIdx = Math.floor(rng() * pool.length);
  const prog = pool[progIdx];
  const chorusProg = rng() < 0.5 ? prog : pool[(progIdx + 1) % pool.length];
  const bridgeProg = pool[(progIdx + 2) % pool.length];
  const progFor = (type) => type === 'chorus' ? chorusProg : type === 'bridge' ? bridgeProg : prog;

  /* --- Energy --- */
  let energy = prompt ? parsed.energy : (MOOD_ENERGY[mood] ?? 0.5);
  if (feel === 'gentle') energy -= 0.15;
  if (feel === 'driving') energy += 0.15;
  energy = clamp(energy, 0, 1);

  /* --- Melody ladder (57..72) --- */
  const ladder = toneLadder(root, scale, 57, 72);
  let rootIdx = ladder.indexOf(root);
  if (rootIdx < 0) rootIdx = ladder.findIndex(m => m >= root);
  if (rootIdx < 0) rootIdx = 0;
  const tonicIdx = (() => {
    const up = ladder.indexOf(root + 12);
    return up >= 0 ? up : rootIdx;
  })();
  const clampIdx = (i) => clamp(i, 0, ladder.length - 1);

  /* --- Pattern factory (deterministic ids; never C.uid) --- */
  const patterns = [];
  const song = [];
  let patCounter = 0;
  const newPattern = (name, bars) => {
    patCounter++;
    const len = bars * 16;
    const drums = {};
    for (const r of C.DRUM_ROWS) drums[r] = new Array(len).fill(false);
    const pat = { id: 'pat_c' + patCounter, name, len, drums, notes: [] };
    patterns.push(pat);
    return pat;
  };

  /* Instrumental (non-lyric) melody for one pattern. */
  const genInstrumentalMelody = (pat, bars, sectionType) => {
    const inst = melodyInstFor(genre, mood);
    let idx;
    if (sectionType === 'chorus') idx = rootIdx + 5 + Math.floor(rng() * 2);
    else if (sectionType === 'intro') idx = rootIdx + 2;
    else if (sectionType === 'bridge') idx = rootIdx + 4;
    else idx = rootIdx + 3 + Math.floor(rng() * 3);
    idx = clampIdx(idx);
    for (let bar = 0; bar < bars; bar++) {
      const lowEnergy = sectionType === 'intro' || sectionType === 'outro' || energy < 0.35;
      let onsets;
      if (lowEnergy) {
        onsets = rng() < 0.5 ? [0, 6, 10] : [0, 8];
      } else if (energy < 0.65) {
        onsets = [0, 4, 8, 12].filter(() => rng() >= 0.15);
        if (rng() < 0.3) onsets.push(rng() < 0.5 ? 6 : 14);
        if (onsets.length < 2) onsets = [0, 8];
        onsets.sort((a, b) => a - b);
      } else {
        onsets = [0, 2, 4, 6, 8, 10, 12, 14].filter(() => rng() >= 0.2);
        if (onsets.length < 5) onsets = [0, 2, 4, 8, 10, 12];
      }
      for (let i = 0; i < onsets.length; i++) {
        const onset = onsets[i];
        const next = i + 1 < onsets.length ? onsets[i + 1] : 16;
        let noteIdx = idx;
        const isLastOfSong = (sectionType === 'chorus' || sectionType === 'outro') && bar === bars - 1 && i === onsets.length - 1;
        if (isLastOfSong) noteIdx = tonicIdx;
        pat.notes.push({ midi: ladder[clampIdx(noteIdx)], step: bar * 16 + onset, len: Math.min(next - onset, 4), inst });
        // Advance the walk for the next note.
        if (rng() < 0.12) idx += rng() < 0.5 ? -4 : 4;
        else idx += Math.floor(rng() * 5) - 2;
        idx = clampIdx(idx);
      }
    }
  };

  /* Build one fully arranged instrumental pattern. */
  const buildInstrumentalPattern = (name, bars, sectionType, withMelody = true) => {
    const pat = newPattern(name, bars);
    const p = progFor(sectionType);
    const tpl = sectionDrumTemplate(genre, sectionType, mood, energy);
    const arp = withMelody && ARP_GENRES.includes(genre) &&
      (sectionType === 'verse' || sectionType === 'chorus') && melodyInstFor(genre, mood) !== 'pluck';
    for (let bar = 0; bar < bars; bar++) {
      const degree = p[bar % 4];
      applyAccompaniment(pat, bar, degree, { root, scale, mood, genre, kickSteps: tpl.kick || [], rng });
      if (arp) applyArpeggio(pat, bar, degree, { root, scale }, [2, 6, 10, 14]);
    }
    applyDrums(pat, tpl, bars);
    if (withMelody) genInstrumentalMelody(pat, bars, sectionType);
    pat.notes.sort((a, b) => a.step - b.step || a.midi - b.midi);
    return pat;
  };

  const analysis = lyricsText.trim() ? analyzeLyrics(lyricsText) : { sections: [], lineCount: 0, syllableCount: 0 };
  const hasLyrics = analysis.sections.length > 0 && analysis.lineCount > 0;
  const metaSections = [];
  let lyricNotes = null;

  if (!hasLyrics) {
    /* --- Instrumental song form --- */
    const form = length === 'short'
      ? [{ name: 'Verse', bars: 4, type: 'verse' }, { name: 'Chorus', bars: 4, type: 'chorus' }]
      : length === 'long'
        ? [{ name: 'Intro', bars: 2, type: 'intro' }, { name: 'Verse', bars: 4, type: 'verse' }, { name: 'Chorus', bars: 4, type: 'chorus' },
           { name: 'Verse 2', bars: 4, type: 'verse' }, { name: 'Bridge', bars: 2, type: 'bridge' }, { name: 'Chorus', bars: 4, type: 'chorus' }, { name: 'Outro', bars: 2, type: 'outro' }]
        : [{ name: 'Intro', bars: 2, type: 'intro' }, { name: 'Verse', bars: 4, type: 'verse' }, { name: 'Chorus', bars: 4, type: 'chorus' },
           { name: 'Verse 2', bars: 4, type: 'verse' }, { name: 'Chorus', bars: 4, type: 'chorus' }, { name: 'Outro', bars: 2, type: 'outro' }];
    const made = {}; // section type -> pattern (chorus reuses its pattern)
    for (const sec of form) {
      let pat;
      if (sec.name === 'Verse 2') {
        pat = buildInstrumentalPattern('Verse 2', sec.bars, 'verse'); // variation: same chords, new melody walk
      } else if (made[sec.type] && (sec.type === 'chorus')) {
        pat = made[sec.type];
      } else {
        pat = buildInstrumentalPattern(sec.name, sec.bars, sec.type);
        made[sec.type] = pat;
      }
      song.push(pat.id);
      metaSections.push({ name: sec.name, bars: sec.bars });
    }
  } else {
    /* --- Lyric-driven song --- */
    lyricNotes = analysis.syllableCount;
    // Bars per lyric line: 1, or 2 when the line has more than 14 syllables.
    const lineBars = (line) => line.syllables > 14 ? 2 : 1;
    const totalLyricBars = analysis.sections.reduce((s, sec) => s + sec.lines.reduce((a, l) => a + lineBars(l), 0), 0);
    const addBookends = length !== 'short' && totalLyricBars <= 24;

    if (addBookends) {
      const intro = buildInstrumentalPattern('Intro', 2, 'intro', false);
      song.push(intro.id);
      metaSections.push({ name: 'Intro', bars: 2 });
    }

    // Pitch sequences are cached per normalized line text, so a repeated
    // line (e.g. the chorus coming back) sings exactly the same melody.
    const pitchCache = new Map();
    const pitchesForLine = (line) => {
      const key = line.text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (pitchCache.has(key)) return pitchCache.get(key);
      const lineRng = makeRng(hashSeed('soundmint:' + String(seed) + '|' + key));
      const n = line.syllables;
      let idx = clampIdx(rootIdx + 2 + Math.floor(lineRng() * 3)); // scale degree 3-5
      const seq = [];
      for (let i = 0; i < n; i++) {
        if (i > 0) { idx += Math.floor(lineRng() * 5) - 2; idx = clampIdx(idx); }
        if (i === n - 1 && n > 1) idx = rootIdx + Math.round((idx - rootIdx) * 0.25); // lean to tonic
        seq.push(ladder[clampIdx(idx)]);
      }
      pitchCache.set(key, seq);
      return seq;
    };

    for (const sec of analysis.sections) {
      // Flatten the section into bars: [{ line, pitches, offsetInLine }]
      const bars = [];
      for (const line of sec.lines) {
        const pitches = pitchesForLine(line);
        if (lineBars(line) === 1) {
          bars.push({ pitches });
        } else {
          const half = Math.ceil(pitches.length / 2);
          bars.push({ pitches: pitches.slice(0, half) });
          bars.push({ pitches: pitches.slice(half) });
        }
      }
      metaSections.push({ name: sec.label, bars: bars.length });

      // Partition bars into patterns of 1, 2 or 4 bars (len 16/32/64 only).
      const groupSizes = [];
      let rem = bars.length;
      while (rem > 0) {
        if (rem === 1) { groupSizes.push(1); rem -= 1; }
        else if (rem === 2) { groupSizes.push(2); rem -= 2; }
        else if (rem === 3) { groupSizes.push(2); rem -= 2; }
        else { groupSizes.push(4); rem -= 4; }
      }
      let barCursor = 0;
      groupSizes.forEach((size, gi) => {
        const patName = gi === 0 ? sec.label : sec.label + ' ' + (gi + 1);
        const pat = newPattern(patName, size);
        const p = progFor(sec.type);
        const tpl = sectionDrumTemplate(genre, sec.type, mood, energy);
        const arp = sec.type === 'chorus' && ARP_GENRES.includes(genre);
        for (let b = 0; b < size; b++) {
          const degree = p[(barCursor + b) % 4];
          applyAccompaniment(pat, b, degree, { root, scale, mood, genre, kickSteps: tpl.kick || [], rng });
          if (arp) applyArpeggio(pat, b, degree, { root, scale }, [4, 12]);
          const chunk = bars[barCursor + b].pitches;
          const n = chunk.length;
          for (let i = 0; i < n; i++) {
            const onset = Math.floor(i * 16 / n);
            const next = i + 1 < n ? Math.floor((i + 1) * 16 / n) : 16;
            pat.notes.push({ midi: chunk[i], step: b * 16 + onset, len: Math.min(next - onset, 4), inst: 'lead' });
          }
        }
        applyDrums(pat, tpl, size);
        pat.notes.sort((a, b2) => a.step - b2.step || a.midi - b2.midi);
        song.push(pat.id);
        barCursor += size;
      });
    }

    if (addBookends) {
      const outro = buildInstrumentalPattern('Outro', 2, 'outro', false);
      song.push(outro.id);
      metaSections.push({ name: 'Outro', bars: 2 });
    }
  }

  const project = {
    version: 1, bpm, swing, root, scale,
    patterns, song,
    loopLayers: [], takes: [], ttsLines: [],
  };

  /* --- Title --- */
  let title = String(opts.title || '').trim();
  if (!title) {
    if (parsed.nameHint || parsed.occasion) {
      const occLabel = parsed.occasion ? parsed.occasion.split(' ').map(titleCase).join(' ') : null;
      if (occLabel && parsed.nameHint) title = occLabel + ' Song for ' + parsed.nameHint;
      else if (parsed.nameHint) title = 'Song for ' + parsed.nameHint;
      else title = occLabel + ' Song';
    } else if (prompt.trim()) {
      const words = prompt.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !STOPWORDS.has(w)).slice(0, 4);
      if (words.length >= 2) {
        title = words.map(titleCase).join(' ');
        if (words.length <= 3) title += ' Song';
      }
    }
    if (!title && hasLyrics) {
      const first = analysis.sections[0].lines[0].text.split(/\s+/).filter(Boolean).slice(0, 4);
      if (first.length) title = first.map(w => titleCase(w.replace(/[^a-zA-Z0-9'-]/g, ''))).filter(Boolean).join(' ');
    }
    if (!title) title = titleCase(mood) + ' ' + titleCase(genre) + ' Song';
    title = title.slice(0, 60).trim();
  }

  const meta = {
    title, mood, genre, bpm, root, scale, keyName,
    sections: metaSections,
    durationSec: C.songDurationSec(project),
    lyricNotes,
    seed,
  };
  return { project, meta };
}
