/* SoundMint Score Mode tests — pure logic in assets/js/score.js. Run: npm test */
import assert from 'node:assert';
import * as C from '../assets/js/core.js';
import * as S from '../assets/js/score.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name + ' — ' + e.message); }
}

const HORROR = { text: 'a horror video exploring an abandoned hospital, scary ending', minutes: 20, seconds: 0, arc: 'build' };

test('score: genre detection hears horror in the owner example', () => {
  assert.equal(S.detectScoreGenre(HORROR.text), 'horror');
  assert.equal(S.detectScoreGenre('calm meditation music for yoga'), 'calm');
  assert.equal(S.detectScoreGenre('my travel vlog in the mountains'), 'vlog');
  assert.equal(S.detectScoreGenre(''), null);
});

test('score: arcs have the shape their names promise', () => {
  assert.ok(S.arcIntensity('build', 1) > S.arcIntensity('build', 0.5));
  assert.ok(S.arcIntensity('build', 0.5) > S.arcIntensity('build', 0));
  assert.ok(S.arcIntensity('tense', 0.25) > S.arcIntensity('tense', 0.55), 'tense dips in the middle');
  assert.ok(S.arcIntensity('tense', 0.85) > S.arcIntensity('tense', 0.55), 'tense rises again');
  assert.ok(S.arcIntensity('strong', 0) > S.arcIntensity('strong', 1), 'strong ends calm');
  const calmSpan = Math.max(...[0, 0.25, 0.5, 0.75, 1].map(t => S.arcIntensity('calm', t)))
    - Math.min(...[0, 0.25, 0.5, 0.75, 1].map(t => S.arcIntensity('calm', t)));
  assert.ok(calmSpan < 0.15, 'calm stays calm (span ' + calmSpan.toFixed(2) + ')');
});

test('score: composing is deterministic — same words, same score', () => {
  const a = S.composeScore(HORROR);
  const b = S.composeScore(HORROR);
  assert.deepEqual(a.meta, b.meta);
  assert.deepEqual(a.projects, b.projects);
});

test('score: duration lands within a second, tempo barely moves', () => {
  for (const [mins, secs] of [[1, 0], [3, 0], [5, 30], [20, 0], [30, 0]]) {
    for (const genre of ['horror', 'calm', 'kids', 'corporate', 'epic']) {
      const { meta, projects } = S.composeScore({ text: '', genre, minutes: mins, seconds: secs, arc: 'build' });
      const steps = projects.reduce((a, p) => a + C.flattenSong(p).totalSteps, 0);
      const musicSec = steps * (60 / meta.renderBpm / 4);
      const finalSec = musicSec - (projects.length - 1) * S.XFADE_SEC;
      const target = mins * 60 + secs;
      assert.ok(Math.abs(finalSec - target) <= 1, genre + ' ' + target + 's → ' + finalSec.toFixed(2) + 's');
      assert.ok(Math.abs(meta.renderBpm - meta.bpm) / meta.bpm <= 0.05, genre + ' tempo shift too big');
      assert.equal(meta.durationSec, target);
    }
  }
});

test('score: duration clamps to the promised 1:00–30:00 range', () => {
  assert.equal(S.composeScore({ text: '', genre: 'calm', minutes: 0, seconds: 20 }).meta.durationSec, 60);
  assert.equal(S.composeScore({ text: '', genre: 'calm', minutes: 45, seconds: 0 }).meta.durationSec, 1800);
});

test('score: one key and one tempo across every section', () => {
  const { meta, projects } = S.composeScore(HORROR);
  for (const p of projects) {
    assert.equal(p.root, meta.root);
    assert.equal(p.scale, meta.scale);
    assert.equal(p.bpm, meta.renderBpm);
    assert.equal(p.swing, 0);
  }
});

test('score: sections are 30–60 seconds of music each (last may run short)', () => {
  const { meta, plan } = S.composeScore(HORROR);
  const barDur = 240 / meta.renderBpm;
  plan.sections.forEach((s, i) => {
    const sec = s.bars * barDur;
    if (i < plan.sections.length - 1) assert.ok(sec >= 25 && sec <= 70, 'section ' + i + ' is ' + sec.toFixed(1) + 's');
  });
  assert.ok(plan.sections.length >= 20, 'a 20-minute score has many sections, got ' + plan.sections.length);
});

test('score: the motif is stated exactly at the start of every section', () => {
  const { meta, plan, projects } = S.composeScore(HORROR);
  projects.forEach((p, i) => {
    const flat = C.flattenSong(p);
    const expected = plan.motifBySection[i];
    assert.ok(expected && expected.length >= 5, 'motif has at least 5 notes');
    for (const ev of expected) {
      const hit = flat.notes.find(n => n.inst === meta.motifInst && n.step === ev.step && n.midi === ev.midi);
      assert.ok(hit, 'section ' + i + ' missing motif note step ' + ev.step + ' midi ' + ev.midi);
    }
  });
});

test('score: motif statements keep one scale-degree shape over different chords', () => {
  const { meta, plan } = S.composeScore({ text: '', genre: 'cinematic', minutes: 6, seconds: 0, arc: 'build' });
  // Convert each statement back to ladder offsets from its first note:
  // the offset PATTERN (in ladder steps) must be identical every time.
  const ladder = [];
  for (let m = 36; m <= 96; m++) if (C.inScale(m, meta.root, meta.scale)) ladder.push(m);
  const shapes = plan.motifBySection.map(evs => {
    const idx = evs.map(e => ladder.indexOf(e.midi));
    return idx.map(v => v - idx[0]).join(',');
  });
  for (const s of shapes) assert.equal(s, shapes[0]);
});

test('score: build arc makes later sections denser than earlier ones', () => {
  const { plan, projects } = S.composeScore(HORROR);
  const notes = projects.map(p => C.flattenSong(p).notes.length + C.flattenSong(p).drumHits.length);
  const first = notes.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
  const last = notes.slice(-3).reduce((a, b) => a + b, 0) / 3;
  assert.ok(last > first * 1.3, 'last sections denser (' + first.toFixed(0) + ' → ' + last.toFixed(0) + ' events)');
  const ints = plan.sections.map(s => s.intensity);
  assert.ok(ints[ints.length - 1] > ints[0]);
});

test('score: horror uses drones, a heartbeat kick and dissonant clusters when tense', () => {
  const { projects } = S.composeScore(HORROR);
  const lastFlat = C.flattenSong(projects[projects.length - 1]);
  assert.ok(lastFlat.drumHits.some(h => h.row === 'kick'), 'heartbeat kick present');
  // Cluster: two pad notes a semitone apart at the same step.
  const padByStep = new Map();
  for (const n of lastFlat.notes) {
    if (n.inst !== 'pad') continue;
    if (!padByStep.has(n.step)) padByStep.set(n.step, []);
    padByStep.get(n.step).push(n.midi);
  }
  let cluster = false;
  for (const midis of padByStep.values()) {
    const sorted = [...midis].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] === 1) cluster = true;
  }
  assert.ok(cluster, 'a semitone cluster appears in the tense final section');
});

test('score: horror anchors its tonic in every bar of every section (tonic pedal)', () => {
  const { projects, meta, plan } = S.composeScore(HORROR);
  const rootPc = ((meta.root % 12) + 12) % 12;
  projects.forEach((proj, i) => {
    const flat = C.flattenSong(proj);
    const bars = plan.sections[i].bars;
    for (let b = 0; b < bars; b++) {
      const at = b * 16;
      const anchored = flat.notes.some(n => n.inst === 'pad' && n.step === at
        && ((n.midi % 12) + 12) % 12 === rootPc && n.len >= 8);
      assert.ok(anchored, 'section ' + i + ' bar ' + b + ' has a tonic pad tone');
    }
  });
});

test('score: calm scores have no drum grid — pad and motif carry them', () => {
  const { projects } = S.composeScore({ text: '', genre: 'calm', minutes: 3, seconds: 0, arc: 'calm' });
  for (const p of projects) assert.equal(C.flattenSong(p).drumHits.length, 0);
});

test('score: every section project is a valid core project', () => {
  const { projects } = S.composeScore({ text: 'nature documentary about the ocean', minutes: 4, seconds: 0, arc: 'tense' });
  for (const p of projects) {
    const round = C.projectFromJson(JSON.parse(JSON.stringify(p)));
    assert.deepEqual(round, p);
    for (const pat of p.patterns) {
      assert.ok(pat.len % 16 === 0 && pat.len <= 64, 'pattern len ' + pat.len);
      for (const n of pat.notes) {
        assert.ok(n.step >= 0 && n.step + n.len <= pat.len, 'note fits its pattern');
        assert.ok(C.INSTRUMENTS.includes(n.inst), 'known instrument ' + n.inst);
      }
    }
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
