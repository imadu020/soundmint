/* SoundMint composer tests — pure logic in assets/js/composer.js. Run: npm test */
import assert from 'node:assert';
import * as C from '../assets/js/core.js';
import * as Comp from '../assets/js/composer.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name + ' — ' + e.message); }
}

const melodyNotes = (project) => C.flattenSong(project).notes
  .filter(n => !['pad', 'softpad', 'bass'].includes(n.inst));
const leadNotes = (project) => C.flattenSong(project).notes.filter(n => n.inst === 'lead');
const pitchesByBar = (project) => {
  const bars = new Map();
  for (const n of C.flattenSong(project).notes) {
    if (n.inst !== 'lead') continue;
    const bar = Math.floor(n.step / 16);
    if (!bars.has(bar)) bars.set(bar, []);
    bars.get(bar).push(n.midi);
  }
  return bars;
};
function assertValidProject(project) {
  assert.deepEqual(C.projectFromJson(JSON.parse(JSON.stringify(project))), project, 'projectFromJson round-trip is deep-equal');
  const byId = new Map(project.patterns.map(p => [p.id, p]));
  for (const pat of project.patterns) assert.ok([16, 32, 64].includes(pat.len), 'pattern len ' + pat.len);
  for (const id of project.song) assert.ok(byId.has(id), 'song id resolves: ' + id);
  for (const pat of project.patterns) {
    for (const n of pat.notes) {
      assert.ok(n.midi >= 48 && n.midi <= 72, 'note in [48,72]: ' + n.midi);
      assert.ok(C.inScale(n.midi, project.root, project.scale), 'note in scale: ' + n.midi);
      assert.ok(n.step >= 0 && n.step + n.len <= pat.len, 'note fits pattern');
      assert.ok(C.INSTRUMENTS.includes(n.inst), 'known instrument ' + n.inst);
    }
  }
  assert.deepEqual(project.takes, []); assert.deepEqual(project.loopLayers, []); assert.deepEqual(project.ttsLines, []);
  assert.ok(project.swing >= 0 && project.swing <= 0.6, 'swing in range');
  assert.ok(project.bpm >= 30 && project.bpm <= 300, 'bpm in range');
}

/* --- Seeded randomness & syllables --- */
test('rng: hashSeed is stable and makeRng is deterministic and in [0,1)', () => {
  assert.equal(Comp.hashSeed('hello'), Comp.hashSeed('hello'));
  assert.notEqual(Comp.hashSeed('hello'), Comp.hashSeed('world'));
  const a = Comp.makeRng(42), b = Comp.makeRng(42);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});
test('syllables: vowel-group heuristic on common words', () => {
  assert.equal(Comp.countSyllables('hello'), 2);
  assert.equal(Comp.countSyllables('rain'), 1);
  assert.equal(Comp.countSyllables('beautiful'), 3);
  assert.equal(Comp.countSyllables('goodbye'), 2);
  assert.equal(Comp.countSyllables('table'), 2);
  assert.ok(Comp.countSyllables('a') >= 1 && Comp.countSyllables('fire') >= 1);
});

/* --- 1. Determinism --- */
test('determinism: identical opts produce a JSON-identical project', () => {
  const opts = { prompt: 'a happy sunny pop song', seed: 7 };
  const a = Comp.composeSong(opts), b = Comp.composeSong(opts);
  assert.equal(JSON.stringify(a.project), JSON.stringify(b.project));
  assert.equal(JSON.stringify(a.meta), JSON.stringify(b.meta));
});
test('determinism: a different seed changes the melody but not mood, bpm range or scale family', () => {
  const a = Comp.composeSong({ prompt: 'happy upbeat tune', seed: 1 });
  const b = Comp.composeSong({ prompt: 'happy upbeat tune', seed: 99 });
  const seqA = melodyNotes(a.project).map(n => n.midi).join(',');
  const seqB = melodyNotes(b.project).map(n => n.midi).join(',');
  assert.notEqual(seqA, seqB, 'melodies differ across seeds');
  assert.equal(a.meta.mood, b.meta.mood);
  for (const m of [a.meta, b.meta]) {
    assert.ok(m.bpm >= 104 && m.bpm <= 124, 'happy bpm range, got ' + m.bpm);
    assert.ok(['major', 'pentMajor'].includes(m.scale), 'major-family scale, got ' + m.scale);
  }
});

/* --- 2. Mood truth --- */
test('mood truth: a sad rain-and-goodbye prompt is minor-ish and slow', () => {
  const { meta } = Comp.composeSong({ prompt: 'a sad song about rain and goodbye' });
  assert.ok(['minor', 'harmonic'].includes(meta.scale), 'scale ' + meta.scale);
  assert.ok(meta.bpm <= 90, 'bpm ' + meta.bpm);
});
test('mood truth: a happy birthday party prompt is major-ish and brisk', () => {
  const { meta } = Comp.composeSong({ prompt: 'happy upbeat birthday party' });
  assert.ok(['major', 'pentMajor', 'mixolydian'].includes(meta.scale), 'scale ' + meta.scale);
  assert.ok(meta.bpm >= 100, 'bpm ' + meta.bpm);
});
test('mood truth: an energetic workout prompt is fast', () => {
  const { meta } = Comp.composeSong({ prompt: 'energetic workout dance' });
  assert.ok(meta.bpm >= 118, 'bpm ' + meta.bpm);
});
test('mood truth: calm songs are sparser than energetic songs', () => {
  const calm = Comp.composeSong({ prompt: 'calm peaceful music to relax', seed: 3 });
  const hot = Comp.composeSong({ prompt: 'energetic workout dance party', seed: 3 });
  const density = (p) => melodyNotes(p).length / C.flattenSong(p).totalBars;
  assert.ok(density(calm.project) < density(hot.project),
    'calm density ' + density(calm.project) + ' < energetic ' + density(hot.project));
});

/* --- 3. Lyrics --- */
const LYRICS_A = [
  '[Verse]',
  'Walking down the quiet road',
  'Stars are shining in the sky',
  'Every step a brand new story',
  'With the moonlight in my eyes',
  '[Chorus]',
  'Shine bright tonight',
  'We are alive and free',
  '[Chorus]',
  'Shine bright tonight',
  'We are alive and free',
].join('\n');
test('lyrics: tagged lyrics find a chorus and sing exactly one lead note per syllable', () => {
  const analysis = Comp.analyzeLyrics(LYRICS_A);
  assert.ok(analysis.sections.some(s => s.type === 'chorus'), 'a chorus section exists');
  assert.ok(analysis.sections.some(s => s.type === 'verse'), 'a verse section exists');
  const { project, meta } = Comp.composeSong({ lyrics: LYRICS_A, seed: 5 });
  assert.equal(leadNotes(project).length, analysis.syllableCount,
    'lead notes ' + leadNotes(project).length + ' == syllables ' + analysis.syllableCount);
  assert.equal(meta.lyricNotes, analysis.syllableCount);
});
test('lyrics: a repeated line sings the identical pitch sequence both times', () => {
  const lyrics = ['Shine bright tonight', 'Walking home so slowly', '', 'Shine bright tonight', 'Walking home so slowly'].join('\n');
  const { project } = Comp.composeSong({ lyrics, seed: 5, length: 'short' });
  const bars = pitchesByBar(project);
  assert.deepEqual(bars.get(0), bars.get(2), 'first line repeats with the same pitches');
  assert.deepEqual(bars.get(1), bars.get(3), 'second line repeats with the same pitches');
});
const LYRICS_B = [
  'Morning light on the window',
  'Coffee steam in the air',
  'You are humming a soft tune',
  'With a smile in your hair',
  '',
  'And the day feels easy',
  'Like a song on repeat',
  'Every moment is golden',
  'Every heartbeat is sweet',
].join('\n');
test('lyrics: untagged blocks become sections and notes match syllables', () => {
  const analysis = Comp.analyzeLyrics(LYRICS_B);
  assert.ok(analysis.sections.length >= 2, 'sections ' + analysis.sections.length);
  const { project } = Comp.composeSong({ lyrics: LYRICS_B, seed: 2 });
  assert.equal(leadNotes(project).length, analysis.syllableCount);
});

/* --- 4. Validity sweep --- */
test('validity sweep: a matrix of prompt/genre/mood/length combos all produce valid projects', () => {
  const combos = [
    { prompt: 'happy pop celebration', seed: 1 },
    { prompt: 'sad lonely rain', seed: 2, length: 'short' },
    { prompt: 'calm lofi beats to study to', seed: 3, length: 'long' },
    { prompt: 'energetic club dance', seed: 4, genre: 'electronic' },
    { prompt: 'romantic wedding love song', seed: 5, genre: 'jazz' },
    { prompt: 'epic cinematic battle', seed: 6, feel: 'driving' },
    { prompt: 'a quiet evening', seed: 7, mood: 'sad', genre: 'folk', feel: 'gentle' },
    { prompt: 'hip hop trap hype', seed: 8, genre: 'hiphop' },
    { prompt: 'rock anthem', seed: 9, genre: 'rock', length: 'long' },
    { lyrics: LYRICS_B, seed: 10 },
    { lyrics: LYRICS_A, seed: 11, length: 'long' },
    { seed: 12 },
  ];
  assert.ok(combos.length >= 8);
  for (const opts of combos) assertValidProject(Comp.composeSong(opts).project);
});
test('validity sweep: duration grows with length for the same seed and prompt', () => {
  const base = { prompt: 'happy sunny day', seed: 4 };
  const short = Comp.composeSong({ ...base, length: 'short' });
  const normal = Comp.composeSong({ ...base, length: 'normal' });
  const long = Comp.composeSong({ ...base, length: 'long' });
  assert.ok(short.meta.durationSec < normal.meta.durationSec, 'short < normal');
  assert.ok(normal.meta.durationSec < long.meta.durationSec, 'normal < long');
  assert.equal(short.meta.durationSec, C.songDurationSec(short.project));
});

/* --- 5. Title --- */
test('title: a birthday song for a named person uses the name', () => {
  const { meta } = Comp.composeSong({ prompt: 'a birthday song for Aisha' });
  assert.ok(meta.title.includes('Aisha'), 'title: ' + meta.title);
});
test('title: empty prompt and lyrics still yield a non-empty fallback title', () => {
  const { meta } = Comp.composeSong({});
  assert.ok(meta.title && meta.title.length > 0 && meta.title.length <= 60, 'title: ' + meta.title);
  const explicit = Comp.composeSong({ title: 'My Own Title', prompt: 'sad rain' });
  assert.equal(explicit.meta.title, 'My Own Title');
});

/* --- 6. parsePrompt units --- */
test('parsePrompt: sad piano ballad in the rain is sad', () => {
  assert.equal(Comp.parsePrompt('sad piano ballad in the rain').mood, 'sad');
});
test('parsePrompt: lofi beats to study to is lofi (and calm)', () => {
  const p = Comp.parsePrompt('lofi beats to study to');
  assert.equal(p.genre, 'lofi');
  assert.equal(p.mood, 'calm');
});
test('parsePrompt: epic orchestral trailer is epic cinematic', () => {
  const p = Comp.parsePrompt('epic orchestral trailer');
  assert.equal(p.mood, 'epic');
  assert.equal(p.genre, 'cinematic');
});
test('parsePrompt: occasion and name hint are extracted', () => {
  const p = Comp.parsePrompt('a birthday song for Aisha');
  assert.equal(p.occasion, 'birthday');
  assert.equal(p.nameHint, 'Aisha');
  const none = Comp.parsePrompt('just a tune');
  assert.equal(none.occasion, null);
  assert.equal(none.nameHint, null);
  assert.equal(none.mood, 'happy', 'default mood is happy');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
