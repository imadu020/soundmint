/* SoundMint unit tests — pure logic in assets/js/core.js. Run: npm test */
import assert from 'node:assert';
import * as C from '../assets/js/core.js';
import { noteOn, takeChain } from '../assets/js/audio.js';
import { speakLine } from '../assets/js/tts.js';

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
  const proj = C.makeProject();
  proj.song = [proj.patterns[0].id]; // pin to one 16-step pattern
  proj.bpm = 120; proj.swing = 0;
  assert.ok(near(C.songDurationSec(proj), 2.0, 1e-9));
  proj.bpm = 60;
  assert.ok(near(C.songDurationSec(proj), 4.0, 1e-9));
});
test('project: JSON round-trip; garbage input falls back to a valid project', () => {
  const proj = C.makeProject();
  proj.patterns[0].notes.push({ midi: 65, step: 3, len: 4, inst: 'pad' });
  const back = C.projectFromJson(C.projectToJson(proj));
  const pushed = back.patterns[0].notes.find(n => n.midi === 65 && n.inst === 'pad');
  assert.ok(pushed, 'the pushed note survives the round-trip');
  assert.equal(pushed.step, 3); assert.equal(pushed.len, 4);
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

/* --- MIDI export: header, tempo, and a full parse-back of the note set --- */
function parseMidi(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const str = (o, n) => String.fromCharCode(...bytes.slice(o, o + n));
  assert.equal(str(0, 4), 'MThd');
  const format = dv.getUint16(8, false), ntrk = dv.getUint16(10, false), div = dv.getUint16(12, false);
  let off = 14, tempo = null;
  const notes = [];
  for (let t = 0; t < ntrk; t++) {
    assert.equal(str(off, 4), 'MTrk');
    const len = dv.getUint32(off + 4, false);
    let p = off + 8;
    const end = p + len;
    let tick = 0, status = 0;
    const open = new Map();
    const readVlq = () => { let v = 0; for (;;) { const b = bytes[p++]; v = (v << 7) | (b & 0x7F); if (!(b & 0x80)) return v; } };
    while (p < end) {
      tick += readVlq();
      if (bytes[p] & 0x80) status = bytes[p++];
      if (status === 0xFF) {
        const type = bytes[p++]; const mlen = readVlq();
        if (type === 0x51) tempo = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
        p += mlen; status = 0;
      } else if (status === 0xF0 || status === 0xF7) {
        p += readVlq(); status = 0;
      } else {
        const hi = status & 0xF0, ch = status & 0x0F;
        const d1 = bytes[p++];
        const d2 = (hi === 0xC0 || hi === 0xD0) ? null : bytes[p++];
        if (hi === 0x90 && d2 > 0) open.set(ch + ':' + d1, tick);
        else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
          const key = ch + ':' + d1, start = open.get(key);
          if (start !== undefined) { notes.push({ ch, pitch: d1, start, dur: tick - start }); open.delete(key); }
        }
      }
    }
    off = end;
  }
  return { format, ntrk, div, tempo, notes };
}
const byNote = (a, b) => a.ch - b.ch || a.start - b.start || a.pitch - b.pitch;

test('midi: header is format 1 at 480 PPQ and the tempo meta matches the project BPM', () => {
  const proj = C.makeProject();
  proj.bpm = 120;
  const m = parseMidi(C.encodeMidi(proj));
  assert.equal(m.format, 1);
  assert.equal(m.div, 480);
  assert.equal(m.tempo, 500000, '120 BPM = 500000 µs per quarter note');
  proj.bpm = 90;
  assert.equal(parseMidi(C.encodeMidi(proj)).tempo, Math.round(60000000 / 90));
});
test('midi: parsing the file back returns exactly the song note set (drums + every instrument)', () => {
  const proj = C.makeProject(); // starter groove: kick/snare/chat hits, no notes
  proj.bpm = 112;
  proj.patterns[0].notes.push(
    { midi: 69, step: 0, len: 4, inst: 'lead' },
    { midi: 45, step: 4, len: 8, inst: 'bass' },
    { midi: 72, step: 8, len: 2, inst: 'chip' },
    { midi: 65, step: 10, len: 6, inst: 'softpad' },
    { midi: 77, step: 12, len: 1, inst: 'pluck' },
    { midi: 60, step: 14, len: 2, inst: 'pad' },
  );
  const p2 = C.makePattern('P2', 16);
  p2.drums.kick[0] = true; p2.drums.ohat[7] = true;
  p2.notes.push({ midi: 81, step: 3, len: 3, inst: 'chip' });
  proj.patterns.push(p2);
  proj.song = [proj.patterns[0].id, p2.id];
  const flat = C.flattenSong(proj);
  const expected = [
    ...flat.notes.map(n => ({ ch: C.MIDI_CHANNELS[n.inst] ?? 0, pitch: n.midi, start: n.step * C.MIDI_STEP_TICKS, dur: (n.len || 1) * C.MIDI_STEP_TICKS })),
    ...flat.drumHits.map(h => ({ ch: 9, pitch: C.MIDI_DRUM_NOTES[h.row], start: h.step * C.MIDI_STEP_TICKS, dur: C.MIDI_DRUM_TICKS })),
  ].sort(byNote);
  const m = parseMidi(C.encodeMidi(proj));
  assert.deepEqual(m.notes.sort(byNote), expected);
  assert.equal(m.ntrk, 1 + 6 + 1, 'conductor + six instrument tracks + drum track');
});

/* --- Share-a-song link: URL-safe, round-trips to the identical project --- */
test('share: the encoded link round-trips to the identical project state', () => {
  const proj = C.makeProject();
  proj.bpm = 132; proj.swing = 0.2; proj.root = 57; proj.scale = 'dorian';
  proj.patterns[0].notes.push(
    { midi: 69, step: 0, len: 4, inst: 'chip' },
    { midi: 65, step: 4, len: 2, inst: 'softpad' },
  );
  proj.loopLayers.push({ id: 'loop_x', file: 'aces-high-loop.mp3', title: 'Aces High', startBar: 0, bars: 4, vol: 0.7, trimStart: 0, trimEnd: 90 });
  proj.ttsLines.push({ id: 'l1', text: 'héllo wörld', voiceURI: '', rate: 1, pitch: 1, bar: 0 });
  const enc = C.encodeShareProject(proj);
  assert.match(enc, /^[A-Za-z0-9_-]+$/, 'base64url alphabet only — safe in a URL hash');
  const expected = C.projectFromJson(JSON.parse(JSON.stringify(proj)));
  assert.deepEqual(C.decodeShareProject(enc), expected);
  assert.deepEqual(C.projectFromShareHash('#s=' + enc), expected, 'hash form parses too');
  assert.equal(C.projectFromShareHash(''), null);
  assert.equal(C.projectFromShareHash('#other'), null);
});
test('share: garbage payloads decode to null, and recorded takes never travel in a link', () => {
  assert.equal(C.decodeShareProject('not a link!!'), null);
  assert.equal(C.decodeShareProject(''), null);
  assert.equal(C.decodeShareProject('AAAA'), null, 'valid base64 but not a project');
  const proj = C.makeProject();
  proj.takes.push({ id: 'take_1', name: 'Take 1', startBar: 0, dur: 3.2, vol: 0.9, pan: 0, fx: {} });
  const back = C.decodeShareProject(C.encodeShareProject(proj));
  assert.deepEqual(back.takes, [], 'take audio lives in device storage, so the link carries none');
});

/* --- New synth voices: instantiate and schedule without errors --- */
function stubCtx() {
  const started = [];
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
  return {
    started,
    createGain: () => ({ gain: param(), connect() {} }),
    createOscillator: () => {
      const o = { type: '', frequency: param(), detune: param(), connect() {}, start() { started.push(o.type); }, stop() {} };
      return o;
    },
    createBiquadFilter: () => ({ type: '', frequency: param(), Q: param(), gain: param(), connect() {} }),
  };
}
test('voices: chip is a square-wave lead and softpad a detuned triangle pair', () => {
  const dest = { connect() {} };
  const chipCtx = stubCtx();
  noteOn(chipCtx, dest, 72, 0, 0.4, 'chip');
  assert.deepEqual(chipCtx.started, ['square']);
  const padCtx = stubCtx();
  noteOn(padCtx, dest, 60, 0, 1.2, 'softpad');
  assert.deepEqual(padCtx.started, ['triangle', 'triangle']);
});
test('voices: every instrument in the list schedules notes without errors', () => {
  const dest = { connect() {} };
  for (const inst of C.INSTRUMENTS) {
    const ctx = stubCtx();
    noteOn(ctx, dest, 64, 0, 0.5, inst);
    assert.ok(ctx.started.length >= 1, inst + ' started at least one oscillator');
  }
  assert.deepEqual(C.INSTRUMENTS, ['lead', 'bass', 'pluck', 'pad', 'chip', 'softpad']);
});

/* --- Phase 2A: starter project, chord folding, export names, take EQ, TTS --- */
test('starter: first-run project has a lead melody in roll range and a 4-bar song', () => {
  const proj = C.makeProject();
  const notes = proj.patterns[0].notes;
  assert.ok(notes.length >= 4, 'starter melody has several notes, got ' + notes.length);
  assert.ok(notes.every(n => n.inst === 'lead'), 'starter melody uses the lead');
  assert.ok(notes.every(n => n.midi >= 48 && n.midi <= 72), 'every starter note is visible in the roll');
  assert.ok(notes.every(n => [0, 2, 4, 7, 9].includes(((n.midi - 60) % 12 + 12) % 12)), 'notes are C-major pentatonic');
  assert.equal(proj.song.length, 4, 'song chain repeats the starter pattern 4x');
  assert.ok(proj.song.every(id => id === proj.patterns[0].id));
  const dur = C.songDurationSec(proj); // 4 bars at 112 BPM
  assert.ok(dur > 7.5 && dur < 9.5, 'first Play is about 8 s of groove, got ' + dur);
  // The starter drum groove is unchanged.
  assert.deepEqual(proj.patterns[0].drums.kick.map((v, i) => v ? i : -1).filter(i => i >= 0), [0, 4, 8, 12]);
});
test('chords: foldIntoRange folds out-of-roll tones in by octave', () => {
  assert.equal(C.foldIntoRange(36), 48);
  assert.equal(C.foldIntoRange(47), 59);
  assert.equal(C.foldIntoRange(60), 60);
  assert.equal(C.foldIntoRange(72), 72);
  assert.equal(C.foldIntoRange(84), 72);
  assert.equal(C.foldIntoRange(85), 61);
  for (let m = 24; m <= 108; m++) {
    const f = C.foldIntoRange(m);
    assert.ok(f >= 48 && f <= 72 && (f - m) % 12 === 0, 'tone ' + m + ' folds to same pitch class in range, got ' + f);
  }
  // Every degree chord, folded, is fully visible in the roll.
  for (const root of [36, 48, 57, 60, 72]) {
    for (let d = 1; d <= 7; d++) {
      for (const m of C.degreeChord(root, 'major', d).map(x => C.foldIntoRange(x))) {
        assert.ok(m >= 48 && m <= 72);
      }
    }
  }
});
test('export names: project name is slugified, unnamed falls back to soundmint-song', () => {
  assert.equal(C.exportFileName('Friday Night!', 'wav'), 'soundmint-friday-night.wav');
  assert.equal(C.exportFileName('  My   Beat 2 ', 'mid'), 'soundmint-my-beat-2.mid');
  assert.equal(C.exportFileName('', 'wav'), 'soundmint-song.wav');
  assert.equal(C.exportFileName(null, 'mid'), 'soundmint-song.mid');
  assert.equal(C.exportFileName('!!!', 'wav'), 'soundmint-song.wav');
  assert.equal(C.slugifyName('Déjà Vu'), 'd-j-vu', 'non-ascii runs collapse to dashes');
});
test('take chain: EQ sliders land on lowshelf/peaking/highshelf gains', () => {
  const filters = [];
  const param = (v) => ({ value: v || 0 });
  const ctx = {
    createGain: () => ({ gain: param(), connect() {} }),
    createBiquadFilter: () => { const f = { type: '', frequency: param(), Q: param(), gain: param(), connect() {} }; filters.push(f); return f; },
    createStereoPanner: () => ({ pan: param(), connect() {} }),
  };
  takeChain(ctx, { connect() {} }, null, { low: -6, mid: 3, high: 12 });
  assert.deepEqual(filters.map(f => f.type), ['lowshelf', 'peaking', 'highshelf']);
  assert.deepEqual(filters.map(f => f.gain.value), [-6, 3, 12]);
});
test('tts: a voice object that throws on assignment cannot kill the line', () => {
  const spoken = [];
  globalThis.window = { speechSynthesis: {} };
  globalThis.speechSynthesis = { speak: (u) => spoken.push(u), cancel() {} };
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
    set voice(v) { throw new Error('bad voice'); }
    get voice() { return null; }
  };
  try {
    const ok = speakLine({ text: 'hello', rate: 1, pitch: 1 }, { voiceURI: 'x', lang: 'en-US' });
    assert.equal(ok, true, 'line still speaks with the default voice');
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].text, 'hello');
  } finally {
    delete globalThis.window; delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance;
  }
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
