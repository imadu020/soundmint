/* SoundMint realism tests — performance layer (performance.js),
   loudness (core.js), arrangement upgrades (composer.js) and the
   sampled-instrument pack (assets/samples/manifest.json).
   Run: npm test */
import assert from 'node:assert';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../assets/js/core.js';
import * as Comp from '../assets/js/composer.js';
import { buildPerformance, feelProfile } from '../assets/js/performance.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name + ' — ' + e.message); }
}

const popSong = () => Comp.composeSong({ prompt: 'happy sunny pop celebration', seed: 7 }).project;
const longRock = () => Comp.composeSong({ prompt: 'rock anthem', seed: 9, genre: 'rock', length: 'long' }).project;

/* --- Performance: determinism & faithfulness to the score --- */
test('perf: the same project performs identically twice', () => {
  const p = popSong();
  assert.deepEqual(buildPerformance(p), buildPerformance(p));
});
test('perf: every scored note is performed, with the same pitch, step and length', () => {
  const p = popSong();
  const flat = C.flattenSong(p);
  const perf = buildPerformance(p);
  const key = (n) => n.midi + '@' + n.step + ':' + n.len + ':' + n.inst;
  const scored = flat.notes.map(key).sort();
  const played = perf.notes.map(key).sort();
  assert.deepEqual(played, scored);
});
test('perf: every scored kick and snare is performed (fills only ever thin the hats)', () => {
  const p = longRock();
  const flat = C.flattenSong(p);
  const perf = buildPerformance(p);
  const played = new Set(perf.drumHits.filter(h => !h.variant).map(h => h.row + '@' + h.step));
  for (const h of flat.drumHits) {
    if (h.row === 'kick' || h.row === 'snare' || h.row === 'clap') {
      assert.ok(played.has(h.row + '@' + h.step), h.row + '@' + h.step + ' performed');
    }
  }
});
test('perf: velocities are playable and timing offsets stay human-small', () => {
  const perf = buildPerformance(longRock());
  for (const h of perf.drumHits) {
    assert.ok(h.vel > 0 && h.vel <= 1, 'drum vel ' + h.vel);
    assert.ok(Math.abs(h.dt) <= 0.006, 'drum dt ' + h.dt);
  }
  for (const n of perf.notes) {
    assert.ok(n.vel > 0 && n.vel <= 1, 'note vel ' + n.vel);
    if (n.inst === 'pad' || n.inst === 'softpad') assert.ok(n.dt >= 0 && n.dt <= 0.09, 'strum dt ' + n.dt);
    else assert.ok(Math.abs(n.dt) <= 0.011, 'note dt ' + n.dt);
  }
});
test('perf: chord tones strum low-to-high — first tone on the beat, the rest after', () => {
  const perf = buildPerformance(popSong());
  const byStep = new Map();
  for (const n of perf.notes) {
    if (n.inst !== 'pad' && n.inst !== 'softpad') continue;
    if (!byStep.has(n.step)) byStep.set(n.step, []);
    byStep.get(n.step).push(n);
  }
  let chords = 0;
  for (const group of byStep.values()) {
    if (group.length < 2) continue;
    chords++;
    const sorted = [...group].sort((a, b) => a.midi - b.midi);
    assert.equal(sorted[0].dt, 0, 'lowest tone lands on the beat');
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].dt > sorted[i - 1].dt, 'strum ascends in time');
  }
  assert.ok(chords > 0, 'the song has chords to strum');
});
test('perf: the bass locks to the kick — same step, same micro-timing', () => {
  const perf = buildPerformance(longRock());
  const kickDt = new Map();
  for (const h of perf.drumHits) if (h.row === 'kick' && !h.variant) kickDt.set(h.step, h.dt);
  let locked = 0;
  for (const n of perf.notes) {
    if (n.inst !== 'bass') continue;
    if (kickDt.has(n.step)) { assert.equal(n.dt, kickDt.get(n.step)); locked++; }
  }
  assert.ok(locked > 0, 'some bass notes lock to kicks');
});
test('perf: ghost snares appear in a long song, always quiet, never on a scored snare', () => {
  const p = longRock();
  const flat = C.flattenSong(p);
  const scoredSnare = new Set(flat.drumHits.filter(h => h.row === 'snare').map(h => h.step));
  const perf = buildPerformance(p);
  const ghosts = perf.drumHits.filter(h => h.variant === 'ghost');
  assert.ok(ghosts.length > 0, 'a long rock song earns some ghosts');
  for (const g of ghosts) {
    assert.ok(g.vel <= 0.3, 'ghost vel ' + g.vel);
    assert.ok(!scoredSnare.has(g.step), 'ghost never doubles a scored snare');
  }
});
test('perf: fills and a crash appear across a long multi-section song', () => {
  const perf = buildPerformance(longRock());
  const fills = perf.drumHits.filter(h => h.variant && (h.variant.startsWith('tom') || h.variant === 'crash'));
  assert.ok(fills.length > 0, 'tom fills or crashes exist');
  const crash = perf.drumHits.find(h => h.variant === 'crash');
  if (crash) assert.equal(crash.step % 16, 0, 'a crash lands on a bar line');
});
test('perf: feel profile follows tempo and swing', () => {
  assert.equal(feelProfile({ bpm: 130, swing: 0 }), 'driving');
  assert.equal(feelProfile({ bpm: 76, swing: 0 }), 'gentle');
  assert.equal(feelProfile({ bpm: 95, swing: 0.14 }), 'laidback');
  assert.equal(feelProfile({ bpm: 100, swing: 0 }), 'standard');
});

/* --- Arrangement: bass follows kick, extensions, arpeggio --- */
test('arrange: in a rock song every bass note starts on a kick step', () => {
  const { project } = Comp.composeSong({ prompt: 'rock anthem', seed: 9, genre: 'rock' });
  const flat = C.flattenSong(project);
  const kicks = new Set(flat.drumHits.filter(h => h.row === 'kick').map(h => h.step));
  const bass = flat.notes.filter(n => n.inst === 'bass');
  assert.ok(bass.length > 0);
  for (const n of bass) assert.ok(kicks.has(n.step), 'bass@' + n.step + ' is on a kick');
});
test('arrange: pop songs carry a plucked arpeggio countermelody on off-beats', () => {
  const { project } = Comp.composeSong({ prompt: 'happy sunny pop celebration', seed: 7 });
  const flat = C.flattenSong(project);
  const arp = flat.notes.filter(n => n.inst === 'pluck');
  assert.ok(arp.length >= 8, 'arpeggio notes exist: ' + arp.length);
  for (const n of arp) assert.ok([2, 6, 10, 14].includes(n.step % 16), 'arp on off-beat step ' + (n.step % 16));
});
test('arrange: jazz chords are four-note (the 7th is added)', () => {
  const { project } = Comp.composeSong({ prompt: 'romantic evening', seed: 5, genre: 'jazz' });
  const flat = C.flattenSong(project);
  const byStep = new Map();
  for (const n of flat.notes) {
    if (n.inst !== 'pad' && n.inst !== 'softpad') continue;
    byStep.set(n.step, (byStep.get(n.step) || 0) + 1);
  }
  assert.ok([...byStep.values()].some(c => c >= 4), 'a jazz chord has 4+ tones');
});
test('arrange: composing stays deterministic after the upgrades', () => {
  const opts = { prompt: 'rock anthem', seed: 9, genre: 'rock', length: 'long' };
  assert.equal(JSON.stringify(Comp.composeSong(opts).project), JSON.stringify(Comp.composeSong(opts).project));
});

/* --- Loudness --- */
function sine(amp, freq = 1000, seconds = 1, sr = 44100) {
  const d = new Float32Array(Math.floor(sr * seconds));
  for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin(2 * Math.PI * freq * i / sr);
  return d;
}
test('loudness: a full-scale 1 kHz sine measures about -3 LUFS', () => {
  const l = C.measureLoudness([sine(1)], 44100);
  assert.ok(l > -4.6 && l < -1.6, 'measured ' + l.toFixed(2) + ' LUFS');
});
test('loudness: silence is -Infinity and its gain is 1', () => {
  assert.equal(C.measureLoudness([new Float32Array(4410)], 44100), -Infinity);
  assert.equal(C.loudnessGain([new Float32Array(4410)], 44100), 1);
});
test('loudness: a quiet sine is gained up, a loud one down, peaks never pass the ceiling', () => {
  const quiet = [sine(0.05)];
  const g1 = C.loudnessGain(quiet, 44100, -14, 0.89);
  assert.ok(g1 > 1.5, 'quiet gain ' + g1.toFixed(2));
  assert.ok(g1 * 0.05 <= 0.8901, 'ceiling respected');
  const loud = [sine(0.9)];
  const g2 = C.loudnessGain(loud, 44100, -14, 0.89);
  assert.ok(g2 < 1, 'loud gain ' + g2.toFixed(2));
  const after = C.measureLoudness([sine(0.05).map(v => v * g1)], 44100);
  assert.ok(Math.abs(after - -14) < 0.6, 'normalised to ' + after.toFixed(2) + ' LUFS');
});

/* --- The sample pack on disk --- */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('samples: manifest exists, every file is real, the pack stays web-sized', () => {
  const mp = path.join(ROOT, 'assets/samples/manifest.json');
  assert.ok(existsSync(mp), 'manifest.json exists');
  const m = JSON.parse(readFileSync(mp, 'utf8'));
  let total = 0, count = 0;
  for (const [name, spec] of Object.entries(m.instruments)) {
    if (name === 'drums') {
      for (const h of Object.values(spec.hits)) {
        const f = path.join(ROOT, 'assets/samples', h.file);
        assert.ok(existsSync(f), 'drum file ' + h.file);
        const sz = statSync(f).size;
        assert.ok(sz > 800, 'drum file non-trivial: ' + h.file);
        assert.ok(h.duration > 0.05 && h.peak > 0.05, 'drum measured: ' + h.file);
        total += sz; count++;
      }
    } else {
      assert.ok(spec.notes.length >= 8, name + ' covers a range: ' + spec.notes.length + ' notes');
      for (const n of spec.notes) {
        const f = path.join(ROOT, 'assets/samples', n.file);
        assert.ok(existsSync(f), 'note file ' + n.file);
        const sz = statSync(f).size;
        assert.ok(sz > 1500, 'note file non-trivial: ' + n.file);
        assert.ok(n.duration > 0.3 && n.peak > 0.05, 'note measured: ' + n.file);
        total += sz; count++;
      }
    }
  }
  assert.ok(count >= 100, 'pack has substance: ' + count + ' files');
  assert.ok(total < 9 * 1024 * 1024, 'pack under 9 MB, is ' + (total / 1048576).toFixed(2) + ' MB');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
