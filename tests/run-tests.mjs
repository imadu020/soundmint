/* SoundMint unit tests — pure logic in assets/js/core.js. Run: npm test */
import assert from 'node:assert';
import * as C from '../assets/js/core.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name + ' — ' + e.message); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* --- Timing: step duration, swing, song length --- */
test('timing: a 16th at 120 BPM is 0.125 s; step 4 lands at 0.5 s', () => {
  assert.ok(near(C.stepDuration(120), 0.125, 1e-9));
  assert.ok(near(C.stepTime(0, 120), 0, 1e-9));
  assert.ok(near(C.stepTime(4, 120, 0), 0.5, 1e-9));
  assert.ok(near(C.stepTime(16, 120, 0), 2.0, 1e-9));
});
test('timing: swing delays odd steps only, by swing * half a step', () => {
  assert.ok(near(C.stepTime(1, 120, 0.5), 0.125 + 0.5 * 0.5 * 0.125, 1e-9));
  assert.ok(near(C.stepTime(2, 120, 0.5), 0.25, 1e-9), 'even steps are not swung');
  assert.ok(near(C.stepTime(3, 120, 1), 3 * 0.125 + 0.0625, 1e-9));
  assert.ok(near(C.stepTime(7, 90, 0), C.stepTime(7, 90, 0.8) - 0.8 * 0.5 * C.stepDuration(90), 1e-9));
});
test('timing: 16 steps at 120 BPM last exactly 2 s; bar = 16 steps', () => {
  assert.ok(near(C.stepsDuration(16, 120, 0), 2.0, 1e-9));
  assert.ok(near(C.barDuration(120), 2.0, 1e-9));
  assert.equal(C.stepsDuration(0, 120), 0);
});
test('timing: tap tempo — taps every 500 ms give 120 BPM', () => {
  assert.equal(C.bpmFromTaps([0, 500, 1000, 1500]), 120);
  assert.equal(C.bpmFromTaps([1000]), null);
  assert.equal(C.bpmFromTaps([0, 250, 500]), 240);
});

/* --- Notes, scales, chords --- */
test('notes: A4 = 440 Hz, C4 ≈ 261.63 Hz, names round-trip', () => {
  assert.ok(near(C.midiToFreq(69), 440, 1e-9));
  assert.ok(near(C.midiToFreq(60), 261.626, 0.01));
  assert.equal(C.midiName(60), 'C4');
  assert.equal(C.midiName(69), 'A4');
  assert.equal(C.nameToMidi('C4'), 60);
  assert.equal(C.nameToMidi('A4'), 69);
  assert.equal(C.nameToMidi('Eb3'), 51);
  assert.equal(C.nameToMidi('F#5'), 78);
});
test('scales: C major pitch classes; membership and snapping (ties go down)', () => {
  assert.deepEqual(C.scalePitchClasses(60, 'major'), [0, 2, 4, 5, 7, 9, 11]);
  assert.deepEqual(C.scalePitchClasses(57, 'minor'), [0, 2, 4, 5, 7, 9, 11], 'A natural minor shares C major pitch classes');
  assert.ok(C.inScale(64, 60, 'major'));
  assert.ok(!C.inScale(63, 60, 'major'));
  assert.equal(C.snapToScale(63, 60, 'major'), 62, 'D# snaps down to D on a tie');
  assert.equal(C.snapToScale(66, 60, 'major'), 65, 'F# snaps down to F on a tie');
  assert.equal(C.snapToScale(61, 60, 'major'), 60);
  assert.equal(C.snapToScale(64, 60, 'major'), 64, 'already in scale');
  assert.equal(C.snapToScale(58, 57, 'minor'), 57, 'Bb in A minor snaps to A');
});
test('chords: degree triads in major and minor; quality chords', () => {
  assert.deepEqual(C.degreeChord(60, 'major', 1), [60, 64, 67]);
  assert.deepEqual(C.degreeChord(60, 'major', 2), [62, 65, 69]);
  assert.deepEqual(C.degreeChord(60, 'major', 5), [67, 71, 74]);
  assert.deepEqual(C.degreeChord(57, 'minor', 1), [57, 60, 64]);
  assert.deepEqual(C.degreeChord(57, 'minor', 3), [60, 64, 67], 'III in A minor is C major');
  assert.deepEqual(C.chordFromRoot(60, 'min7'), [60, 63, 67, 70]);
  assert.deepEqual(C.chordFromRoot(65, 'dom7'), [65, 69, 72, 75]);
});

/* --- Song model: flattening, chaining, duration --- */
test('song: flattening offsets the second pattern by the first pattern length', () => {
  const proj = C.makeProject();
  const p2 = C.makePattern('P2', 32);
  p2.drums.kick[0] = true; p2.drums.kick[16] = true;
  p2.notes.push({ midi: 72, step: 4, len: 2, inst: 'lead' });
  proj.patterns.push(p2);
  proj.song = [proj.patterns[0].id, p2.id];
  const flat = C.flattenSong(proj);
  assert.equal(flat.totalSteps, 48);
  assert.equal(flat.totalBars, 3);
  const p2kicks = flat.drumHits.filter(h => h.row === 'kick' && h.step >= 16).map(h => h.step);
  assert.deepEqual(p2kicks, [16, 32]);
  const note = flat.notes.find(n => n.midi === 72);
  assert.equal(note.step, 20);
  assert.equal(flat.segments.length, 2);
  assert.equal(flat.segments[1].startBar, 1);
});
test('song: duration uses bpm + swing consistently', () => {
  const proj = C.makeProject(); // 16 steps
  proj.bpm = 120; proj.swing = 0;
  assert.ok(near(C.songDurationSec(proj), 2.0, 1e-9));
  proj.bpm = 60;
  assert.ok(near(C.songDurationSec(proj), 4.0, 1e-9));
});
test('project: JSON round-trip; garbage input falls back to a valid project', () => {
  const proj = C.makeProject();
  proj.patterns[0].notes.push({ midi: 65, step: 3, len: 4, inst: 'pad' });
  const back = C.projectFromJson(C.projectToJson(proj));
  assert.equal(back.patterns[0].notes.length, 1);
  assert.equal(back.patterns[0].notes[0].midi, 65);
  const junk = C.projectFromJson('{"patterns": []}');
  assert.ok(junk.patterns.length >= 1 && junk.song.length >= 1);
  const clamped = C.projectFromJson(JSON.stringify({ ...proj, bpm: 9999 }));
  assert.equal(clamped.bpm, 300);
});

/* --- Saved-projects library: snapshot, list, load, delete --- */
test('library: an entry snapshots the project — later edits do not leak in', () => {
  const proj = C.makeProject();
  proj.bpm = 128;
  const entry = C.makeLibraryEntry('  My Beat  ', proj, 1700000000000);
  assert.equal(entry.name, 'My Beat', 'name is trimmed');
  assert.equal(entry.savedAt, 1700000000000);
  assert.ok(entry.id);
  proj.bpm = 90; proj.patterns[0].drums.kick[1] = true;
  assert.equal(entry.project.bpm, 128, 'snapshot keeps the saved bpm');
  assert.equal(entry.project.patterns[0].drums.kick[1], false, 'snapshot keeps the saved pattern');
  assert.equal(C.makeLibraryEntry('   ', proj).name, 'Untitled project', 'blank name falls back');
  assert.equal(C.makeLibraryEntry('x'.repeat(100), proj).name.length, 60, 'name is capped at 60 chars');
});
test('library: upsert adds newest first and replaces the same id; remove deletes only its target', () => {
  const a = C.makeLibraryEntry('A', C.makeProject(), 1);
  const b = C.makeLibraryEntry('B', C.makeProject(), 2);
  let list = C.upsertLibrary([], a);
  list = C.upsertLibrary(list, b);
  assert.deepEqual(list.map(e => e.name), ['B', 'A'], 'newest first');
  const a2 = { ...a, name: 'A renamed' };
  list = C.upsertLibrary(list, a2);
  assert.equal(list.length, 2, 'same id replaces, not duplicates');
  assert.equal(C.findInLibrary(list, a.id).name, 'A renamed');
  assert.equal(C.findInLibrary(list, 'nope'), null);
  list = C.removeFromLibrary(list, a.id);
  assert.deepEqual(list.map(e => e.name), ['B']);
  assert.deepEqual(C.removeFromLibrary(null, 'x'), [], 'junk list tolerated');
});
test('library: sanitize keeps only well-formed entries and normalizes their projects', () => {
  const good = C.makeLibraryEntry('Good', C.makeProject(), 5);
  const raw = JSON.stringify([good, { id: 7, project: {} }, { name: 'no id', project: {} }, null, 'junk',
    { id: 'x1', name: '', savedAt: 'soon', project: { patterns: [{ id: 'p', name: 'P', len: 16, drums: {}, notes: [] }], bpm: 9999 } }]);
  const clean = C.sanitizeLibrary(JSON.parse(raw));
  assert.equal(clean.length, 2);
  assert.equal(clean[0].name, 'Good');
  assert.equal(clean[1].name, 'Untitled project');
  assert.equal(clean[1].savedAt, 0, 'non-numeric savedAt becomes 0');
  assert.equal(clean[1].project.bpm, 300, 'stored project is normalized/clamped like any load');
  assert.deepEqual(C.sanitizeLibrary('not an array'), []);
  assert.deepEqual(C.sanitizeLibrary(undefined), []);
});
test('library: a saved project round-trips through load with its settings intact', () => {
  const proj = C.makeProject();
  proj.bpm = 140; proj.swing = 0.25; proj.root = 57; proj.scale = 'dorian';
  const p2 = C.makePattern('Hook', 32);
  p2.notes.push({ midi: 69, step: 8, len: 4, inst: 'pluck' });
  proj.patterns.push(p2);
  proj.song = [proj.patterns[0].id, p2.id, proj.patterns[0].id];
  proj.ttsLines.push({ id: 'l1', text: 'hello', voiceURI: '', rate: 1, pitch: 1, bar: 0 });
  const entry = C.makeLibraryEntry('Round trip', proj);
  const loaded = C.projectFromJson(JSON.parse(JSON.stringify(entry.project)));
  assert.equal(loaded.bpm, 140); assert.equal(loaded.swing, 0.25);
  assert.equal(loaded.root, 57); assert.equal(loaded.scale, 'dorian');
  assert.equal(loaded.patterns.length, 2);
  assert.equal(loaded.patterns[1].notes[0].midi, 69);
  assert.deepEqual(loaded.song, proj.song);
  assert.equal(loaded.ttsLines.length, 1);
  const sum = C.librarySummary(entry.project);
  assert.deepEqual(sum, { patterns: 2, bars: 4, bpm: 140, takes: 0, lines: 1 });
});

/* --- DSP: resample, stretch, pitch, ring mod --- */
function sine(freq, sr, secs, amp = 0.5) {
  const n = Math.floor(sr * secs), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin(2 * Math.PI * freq * i / sr);
  return x;
}
function zeroCrossRate(x, sr) {
  let c = 0;
  for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0 && x[i] >= 0) || (x[i - 1] >= 0 && x[i] < 0)) c++;
  return c / 2 / (x.length / sr);
}
test('dsp: resample at rate 2 halves the length and doubles the pitch', () => {
  const sr = 8000, x = sine(220, sr, 1);
  const y = C.resample(x, 2);
  assert.ok(near(y.length, x.length / 2, 2));
  assert.ok(near(zeroCrossRate(y, sr), 440, 25));
});
test('dsp: OLA stretch x2 is about twice as long and keeps the pitch', () => {
  const sr = 8000, x = sine(220, sr, 1);
  const y = C.olaStretch(x, 2);
  assert.ok(y.length > x.length * 1.8 && y.length < x.length * 2.2, 'len ' + y.length);
  assert.ok(near(zeroCrossRate(y, sr), 220, 30), 'pitch kept, got ' + zeroCrossRate(y, sr));
});
test('dsp: WSOLA stretch keeps pitch at 44.1 kHz (the plain-OLA failure case)', () => {
  const sr = 44100, x = sine(220, sr, 0.6);
  const longer = C.wsolaStretch(x, 1.26);
  assert.ok(longer.length > x.length * 1.15 && longer.length < x.length * 1.37, 'len ' + longer.length);
  assert.ok(near(zeroCrossRate(longer, sr), 220, 25), 'stretch pitch kept, got ' + zeroCrossRate(longer, sr));
  const shorter = C.wsolaStretch(x, 0.79);
  assert.ok(near(zeroCrossRate(shorter, sr), 220, 25), 'compress pitch kept, got ' + zeroCrossRate(shorter, sr));
});
test('dsp: pitch shift -4 at 44.1 kHz lands near 175 Hz and keeps duration', () => {
  const sr = 44100, x = sine(220, sr, 0.6);
  const y = C.pitchShift(x, -4);
  assert.ok(y.length > x.length * 0.92 && y.length < x.length * 1.08, 'duration kept, len ' + y.length);
  assert.ok(near(zeroCrossRate(y, sr), 174.6, 22), 'got ' + zeroCrossRate(y, sr));
});
test('dsp: pitch shift +12 keeps duration and doubles frequency', () => {
  const sr = 8000, x = sine(220, sr, 1);
  const y = C.pitchShift(x, 12);
  assert.ok(y.length > x.length * 0.9 && y.length < x.length * 1.1, 'duration kept, len ' + y.length);
  assert.ok(near(zeroCrossRate(y, sr), 440, 45), 'freq doubled, got ' + zeroCrossRate(y, sr));
  const down = C.pitchShift(x, -12);
  assert.ok(near(zeroCrossRate(down, sr), 110, 25), 'freq halved, got ' + zeroCrossRate(down, sr));
});
test('dsp: ring modulation changes the signal but keeps its scale', () => {
  const sr = 8000, x = sine(220, sr, 0.5);
  const y = C.ringMod(x, sr, 45, 0.9);
  const sx = C.pcmStats(x), sy = C.pcmStats(y);
  assert.ok(sy.peak > 0.2 && sy.peak <= sx.peak + 0.05);
  let diff = 0; for (let i = 0; i < x.length; i++) diff += Math.abs(x[i] - y[i]);
  assert.ok(diff / x.length > 0.05, 'signal actually modulated');
});

/* --- WAV encoding --- */
test('wav: header fields and data size are correct for a stereo render', () => {
  const sr = 44100, frames = 22050;
  const L = sine(440, sr, 0.5), R = sine(220, sr, 0.5);
  const bytes = C.encodeWav([L, R], sr);
  assert.equal(bytes.length, 44 + frames * 4);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const str = (o, n) => String.fromCharCode(...bytes.slice(o, o + n));
  assert.equal(str(0, 4), 'RIFF'); assert.equal(str(8, 4), 'WAVE'); assert.equal(str(36, 4), 'data');
  assert.equal(v.getUint16(22, true), 2, 'stereo');
  assert.equal(v.getUint32(24, true), sr);
  assert.equal(v.getUint32(40, true), frames * 4);
  // A quarter-period in, the 440 Hz left channel should be near its peak.
  const idx = Math.floor(sr / 440 / 4);
  const sample = v.getInt16(44 + idx * 4, true) / 0x7FFF;
  assert.ok(sample > 0.4, 'left channel near peak, got ' + sample);
});
test('wav: silence encodes to zeros; clipping is clamped', () => {
  const bytes = C.encodeWav([new Float32Array(100)], 8000);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(v.getInt16(44, true), 0);
  const loud = C.encodeWav([new Float32Array([2, -2])], 8000);
  const v2 = new DataView(loud.buffer, loud.byteOffset, loud.byteLength);
  assert.equal(v2.getInt16(44, true), 0x7FFF);
  assert.equal(v2.getInt16(46, true), -0x8000);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
