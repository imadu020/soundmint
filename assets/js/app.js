/* SoundMint app — wires the studio UI to the engine.
   All state lives in one project object (core.js model), autosaved to
   localStorage; audio blobs live in IndexedDB. Nothing leaves the device. */

import * as C from './core.js';
import { Engine, renderSongOffline, Recorder, takeChain } from './audio.js';
import { preloadForProject } from './samples.js';
import * as T from './tts.js';
import * as V from './voice.js';
import * as S from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LOOPS = [
  { file: 'aces-high-loop.mp3', title: 'Aces High', feel: 'Energetic, driving' },
  { file: 'big-mojo-loop.mp3', title: 'Big Mojo', feel: 'Groovy, confident' },
  { file: 'bit-quest-loop.mp3', title: 'Bit Quest', feel: 'Chiptune, playful' },
  { file: 'carefree-loop.mp3', title: 'Carefree', feel: 'Light, happy' },
  { file: 'ice-flow-loop.mp3', title: 'Ice Flow', feel: 'Chill, smooth' },
  { file: 'take-the-lead-loop.mp3', title: 'Take the Lead', feel: 'Funky, bold' },
];
const ROW_LABELS = { kick: 'Kick', snare: 'Snare', clap: 'Clap', chat: 'Hat closed', ohat: 'Hat open', perc: 'Percussion' };
const ROLL_TOP = 72, ROLL_BOT = 48; // C5..C3

let project = C.projectFromJson(S.loadProject() || C.makeProject());
let library = S.loadLibrary();

/* Share-a-song: a #s= link carries a whole project. Opening one shows
   that song read-only — the visitor's own autosaved work is kept aside
   untouched until they choose "Copy to my projects" or go back. */
let ownProject = null;
let sharedMode = false;
const sharedProject = C.projectFromShareHash(location.hash);
if (sharedProject) {
  ownProject = project;
  project = sharedProject;
  sharedMode = true;
}
let curPatId = project.patterns[0].id;
let mode = 'song';
const engine = new Engine();
const loopBufs = new Map();   // file -> AudioBuffer
const takeBufs = new Map();   // take id -> AudioBuffer
let voices = [];
let saveTimer = null;

const curPat = () => project.patterns.find(p => p.id === curPatId) || project.patterns[0];

/* ---------------- Undo (grid edits) ----------------
   Snapshots of a pattern's drums + notes, taken BEFORE each edit, so
   Ctrl/Cmd+Z (or the Undo button) can walk back up to 30 steps. */
const undoStack = [];
function pushUndo() {
  const p = curPat();
  undoStack.push({ patId: p.id, data: JSON.stringify({ drums: p.drums, notes: p.notes }) });
  if (undoStack.length > 30) undoStack.shift();
}
function doUndo() {
  const snap = undoStack.pop();
  if (!snap) return;
  const p = project.patterns.find(x => x.id === snap.patId);
  if (!p) return;
  const data = JSON.parse(snap.data);
  p.drums = data.drums; p.notes = data.notes;
  if (p.id === curPatId) { renderDrums(); renderRoll(); }
  save();
}

/* The name the user gave this project (the "Project name" field), used
   to name exported files. */
function projectNameForExport() {
  const el = $('libName');
  return el ? el.value : '';
}

function save() {
  if (sharedMode) { $('saveState').textContent = 'Shared song — view only'; return; }
  $('saveState').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    S.saveProject(project);
    $('saveState').textContent = 'Saved on this device · ' + new Date().toLocaleTimeString();
  }, 350);
}

/* ---------------- Saved projects (My Projects) ----------------
   Named snapshots of the whole project, kept in this browser only.
   The work-in-progress above keeps auto-saving as before; the library
   is how a visitor keeps more than one song on this device. */

function persistLibrary() {
  if (!S.saveLibrary(library)) {
    $('libStatus').textContent = 'This browser refused the save (storage may be full or blocked), so the library was not updated.';
    return false;
  }
  return true;
}

function renderLibrary() {
  const wrap = $('libList');
  wrap.innerHTML = '';
  if (!library.length) { wrap.innerHTML = '<p class="hint">No saved projects yet — make something you like, name it above, and press “Save current project”.</p>'; return; }
  for (const entry of library) {
    const sum = C.librarySummary(entry.project);
    const when = entry.savedAt ? new Date(entry.savedAt).toLocaleString() : '';
    const bits = [sum.patterns + (sum.patterns === 1 ? ' pattern' : ' patterns'), sum.bars + (sum.bars === 1 ? ' bar' : ' bars'), sum.bpm + ' BPM'];
    if (sum.takes) bits.push(sum.takes + (sum.takes === 1 ? ' take' : ' takes'));
    if (sum.lines) bits.push(sum.lines + (sum.lines === 1 ? ' voice line' : ' voice lines'));
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = '<div class="head"><b>' + esc(entry.name) + '</b><span class="hint">' + esc(bits.join(' · ') + (when ? ' · saved ' + when : '')) + '</span></div>';
    const ctrls = document.createElement('div');
    ctrls.className = 'ctrls';
    const load = document.createElement('button');
    load.className = 'btn small primary'; load.textContent = 'Load';
    load.onclick = () => loadLibraryEntry(entry.id);
    ctrls.appendChild(load);
    const del = document.createElement('button');
    del.className = 'btn small'; del.textContent = 'Delete';
    del.onclick = () => {
      if (!confirm('Delete the saved project “' + entry.name + '” from this device? This cannot be undone.')) return;
      library = C.removeFromLibrary(library, entry.id);
      if (persistLibrary()) $('libStatus').textContent = 'Deleted “' + entry.name + '” from this device.';
      renderLibrary();
    };
    ctrls.appendChild(del);
    item.appendChild(ctrls);
    wrap.appendChild(item);
  }
}

function loadLibraryEntry(id) {
  const entry = C.findInLibrary(library, id);
  if (!entry) return;
  doStop();
  project = C.projectFromJson(JSON.parse(JSON.stringify(entry.project)));
  curPatId = project.patterns[0].id;
  save();
  refreshAll();
  $('libStatus').textContent = 'Loaded “' + entry.name + '”. It is now your work in progress above and auto-saves as you edit.';
}

/* Re-render every project-driven part of the page (after New / Load). */
function refreshAll() {
  $('rootSelect').value = String(project.root);
  $('scaleSelect').value = project.scale;
  renderPatternAll(); renderSong(); renderLoopLayers(); renderTakes(); renderTtsLines();
  syncTransport();
  for (const L of project.loopLayers) ensureLoopBuf(L.file).catch(() => {});
}

/* ---------------- Patterns ---------------- */

function renderPatTabs() {
  const wrap = $('patTabs');
  wrap.innerHTML = '';
  project.patterns.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'pat-tab' + (p.id === curPatId ? ' on' : '');
    b.textContent = (i + 1) + '. ' + p.name;
    b.onclick = () => { curPatId = p.id; renderPatternAll(); };
    wrap.appendChild(b);
  });
  const add = document.createElement('button');
  add.className = 'btn small'; add.textContent = '+ New pattern';
  add.onclick = () => {
    const p = C.makePattern('Pattern ' + (project.patterns.length + 1), 16);
    project.patterns.push(p); curPatId = p.id; save(); renderPatternAll(); renderSong();
  };
  wrap.appendChild(add);
}

function renderPatMeta() {
  const p = curPat();
  $('patName').value = p.name;
  $('patLen').value = String(p.len);
}

function gridCols(len) { return '92px repeat(' + len + ', minmax(15px,1fr))'; }

let drumCells = {}; // row -> [cells]
function renderDrums() {
  const p = curPat();
  const grid = $('drumGrid');
  grid.style.gridTemplateColumns = gridCols(p.len);
  grid.innerHTML = ''; drumCells = {};
  for (const row of C.DRUM_ROWS) {
    const lab = document.createElement('div');
    lab.className = 'rlab'; lab.textContent = ROW_LABELS[row]; lab.title = 'Click to hear this sound';
    lab.onclick = () => engine.previewDrum(row);
    grid.appendChild(lab);
    drumCells[row] = [];
    for (let s = 0; s < p.len; s++) {
      const cell = document.createElement('div');
      cell.className = 'cell' + (s % 4 === 0 ? ' beat' : '') + (p.drums[row][s] ? ' on' : '');
      cell.onclick = () => {
        pushUndo();
        p.drums[row][s] = !p.drums[row][s];
        cell.classList.toggle('on', p.drums[row][s]);
        if (p.drums[row][s]) engine.previewDrum(row);
        save();
      };
      grid.appendChild(cell); drumCells[row].push(cell);
    }
  }
}

let rollCells = {}; // midi -> [cells]
function renderRoll() {
  const p = curPat();
  const roll = $('pianoRoll');
  roll.style.gridTemplateColumns = gridCols(p.len);
  roll.innerHTML = ''; rollCells = {};
  const cover = new Map(); // "midi,step" -> {note, head}
  for (const n of p.notes) {
    for (let s = n.step; s < Math.min(p.len, n.step + (n.len || 1)); s++) {
      cover.set(n.midi + ',' + s, { note: n, head: s === n.step });
    }
  }
  for (let midi = ROLL_TOP; midi >= ROLL_BOT; midi--) {
    const lab = document.createElement('div');
    const isRoot = ((midi % 12) + 12) % 12 === ((project.root % 12) + 12) % 12;
    lab.className = 'rlab' + (isRoot ? ' root' : '');
    lab.textContent = C.midiName(midi);
    roll.appendChild(lab);
    rollCells[midi] = [];
    const black = [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
    const inSc = C.inScale(midi, project.root, project.scale);
    for (let s = 0; s < p.len; s++) {
      const cell = document.createElement('div');
      const cov = cover.get(midi + ',' + s);
      cell.className = 'cell' + (s % 4 === 0 ? ' beat' : '') + (black ? ' black' : '') + (inSc ? ' inscale' : '') + (cov ? (cov.head ? ' note' : ' notecont') : '');
      cell.onclick = () => {
        pushUndo();
        const existing = p.notes.find(n => midi >= n.midi && midi <= n.midi && s >= n.step && s < n.step + (n.len || 1) && n.midi === midi);
        if (existing) {
          p.notes = p.notes.filter(n => n !== existing);
        } else {
          let m = midi;
          if ($('snapCheck').checked) m = C.snapToScale(midi, project.root, project.scale);
          const len = parseInt($('noteLenSelect').value, 10) || 4;
          const inst = $('instSelect').value;
          p.notes.push({ midi: m, step: s, len: Math.min(len, p.len - s), inst });
          engine.previewNote(m, inst);
        }
        save(); renderRoll();
      };
      roll.appendChild(cell); rollCells[midi].push(cell);
    }
  }
}

function renderChordBtns() {
  const wrap = $('chordBtns');
  wrap.innerHTML = '';
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  for (let d = 1; d <= 7; d++) {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = romans[d - 1];
    b.onclick = () => {
      const p = curPat();
      const at = Math.max(0, (parseInt($('chordStep').value, 10) || 1) - 1);
      const len = parseInt($('noteLenSelect').value, 10) || 4;
      const inst = $('instSelect').value;
      pushUndo();
      // Fold every tone into the roll's visible range (ROLL_BOT..ROLL_TOP)
      // by octave, so no chord note lands where it cannot be seen/removed.
      for (const m of C.degreeChord(project.root, project.scale, d)) {
        p.notes.push({ midi: C.foldIntoRange(m, ROLL_BOT, ROLL_TOP), step: at, len: Math.min(len, p.len - at), inst });
      }
      save(); renderRoll();
    };
    wrap.appendChild(b);
  }
}

function renderPatternAll() { renderPatTabs(); renderPatMeta(); renderDrums(); renderRoll(); }

/* ---------------- Song ---------------- */

function renderSong() {
  const wrap = $('songChain');
  wrap.innerHTML = '';
  if (!project.song.length) wrap.innerHTML = '<span class="hint">The song is empty — add a pattern below.</span>';
  project.song.forEach((pid, idx) => {
    const p = project.patterns.find(x => x.id === pid);
    if (!p) return;
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.innerHTML = esc((idx + 1) + '. ' + p.name) + ' ';
    const x = document.createElement('button');
    x.textContent = '×'; x.title = 'Remove from song';
    x.onclick = () => { project.song.splice(idx, 1); save(); renderSong(); };
    chip.appendChild(x);
    wrap.appendChild(chip);
  });
  const addWrap = $('songAddBtns');
  addWrap.innerHTML = '';
  for (const p of project.patterns) {
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = '+ ' + p.name;
    b.onclick = () => { project.song.push(p.id); save(); renderSong(); };
    addWrap.appendChild(b);
  }
  const dur = C.songDurationSec(project);
  const flat = C.flattenSong(project);
  $('songDurReadout').textContent = 'Song length: ' + flat.totalBars + ' bars · ' + C.fmtClock(dur) + ' at ' + project.bpm + ' BPM.';
}

/* ---------------- Loops ---------------- */

async function ensureLoopBuf(file) {
  if (loopBufs.has(file)) return loopBufs.get(file);
  const buf = await engine.loadLoop('assets/loops/' + file);
  loopBufs.set(file, buf);
  return buf;
}

function renderLoopLib() {
  const wrap = $('loopLib');
  wrap.innerHTML = '';
  for (const L of LOOPS) {
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = '<div class="head"><b>' + esc(L.title) + '</b><span class="hint">' + esc(L.feel) + '</span></div>';
    const btn = document.createElement('button');
    btn.className = 'btn small primary'; btn.textContent = 'Add to song';
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Loading…';
      try {
        const buf = await ensureLoopBuf(L.file);
        project.loopLayers.push({ id: C.uid('loop'), file: L.file, title: L.title, startBar: 0, bars: 4, vol: 0.7, trimStart: 0, trimEnd: Math.floor(buf.duration) });
        save(); renderLoopLayers();
      } catch (e) { btn.textContent = 'Could not load — try again'; }
      btn.disabled = false; btn.textContent = 'Add to song';
    };
    item.appendChild(btn);
    wrap.appendChild(item);
  }
}

function numCtrl(val, step, min, max, onchange) {
  const i = document.createElement('input');
  i.type = 'number'; i.value = val; i.step = step; i.min = min; i.max = max;
  i.onchange = () => { const v = parseFloat(i.value); if (isFinite(v)) onchange(Math.min(max, Math.max(min, v))); };
  return i;
}
function rangeCtrl(val, min, max, step, onchange) {
  const i = document.createElement('input');
  i.type = 'range'; i.value = val; i.min = min; i.max = max; i.step = step;
  i.oninput = () => onchange(parseFloat(i.value));
  return i;
}
function ctrlLabel(text, ctrl) {
  const l = document.createElement('label');
  l.appendChild(document.createTextNode(text)); l.appendChild(ctrl);
  return l;
}

function renderLoopLayers() {
  const wrap = $('loopLayers');
  wrap.innerHTML = '';
  if (!project.loopLayers.length) { wrap.innerHTML = '<p class="hint">None yet — add one above.</p>'; return; }
  for (const L of project.loopLayers) {
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = '<div class="head"><b>' + esc(L.title) + '</b></div>';
    const ctrls = document.createElement('div');
    ctrls.className = 'ctrls';
    ctrls.appendChild(ctrlLabel('Start bar', numCtrl(L.startBar + 1, 1, 1, 999, v => { L.startBar = v - 1; save(); })));
    ctrls.appendChild(ctrlLabel('Bars', numCtrl(L.bars, 1, 1, 64, v => { L.bars = v; save(); })));
    ctrls.appendChild(ctrlLabel('Volume', rangeCtrl(L.vol, 0, 1, 0.05, v => { L.vol = v; save(); })));
    ctrls.appendChild(ctrlLabel('Trim start (s)', numCtrl(L.trimStart, 0.5, 0, 89, v => { L.trimStart = v; save(); })));
    ctrls.appendChild(ctrlLabel('Trim end (s)', numCtrl(L.trimEnd, 0.5, 1, 90, v => { L.trimEnd = v; save(); })));
    const del = document.createElement('button');
    del.className = 'btn small'; del.textContent = 'Remove';
    del.onclick = () => { project.loopLayers = project.loopLayers.filter(x => x.id !== L.id); save(); renderLoopLayers(); };
    ctrls.appendChild(del);
    item.appendChild(ctrls);
    wrap.appendChild(item);
  }
}

/* ---------------- Takes ---------------- */

async function ensureTakeBuf(take) {
  if (takeBufs.has(take.id)) return takeBufs.get(take.id);
  const blob = await S.getBlob(take.id);
  if (!blob) return null;
  const buf = await engine.decodeBlob(blob);
  takeBufs.set(take.id, buf);
  return buf;
}

function renderTakes() {
  const wrap = $('takesList');
  wrap.innerHTML = '';
  if (!project.takes.length) { wrap.innerHTML = '<p class="hint">No takes yet.</p>'; }
  for (const t of project.takes) {
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = '<div class="head"><b>' + esc(t.name) + '</b><span class="hint">' + (t.dur ? t.dur.toFixed(1) + ' s' : '') + '</span></div>';
    const ctrls = document.createElement('div');
    ctrls.className = 'ctrls';
    ctrls.appendChild(ctrlLabel('Start bar', numCtrl(t.startBar + 1, 1, 1, 999, v => { t.startBar = v - 1; save(); })));
    ctrls.appendChild(ctrlLabel('Volume', rangeCtrl(t.vol == null ? 0.9 : t.vol, 0, 1, 0.05, v => { t.vol = v; save(); })));
    ctrls.appendChild(ctrlLabel('Pan', rangeCtrl(t.pan || 0, -1, 1, 0.1, v => { t.pan = v; save(); })));
    t.fx = t.fx || { low: 0, mid: 0, high: 0, delay: 0.15, reverb: 0.15 };
    ctrls.appendChild(ctrlLabel('EQ low (dB)', rangeCtrl(t.fx.low || 0, -12, 12, 1, v => { t.fx.low = v; save(); })));
    ctrls.appendChild(ctrlLabel('EQ mid (dB)', rangeCtrl(t.fx.mid || 0, -12, 12, 1, v => { t.fx.mid = v; save(); })));
    ctrls.appendChild(ctrlLabel('EQ high (dB)', rangeCtrl(t.fx.high || 0, -12, 12, 1, v => { t.fx.high = v; save(); })));
    ctrls.appendChild(ctrlLabel('Echo', rangeCtrl(t.fx.delay, 0, 1, 0.05, v => { t.fx.delay = v; save(); })));
    ctrls.appendChild(ctrlLabel('Reverb', rangeCtrl(t.fx.reverb, 0, 1, 0.05, v => { t.fx.reverb = v; save(); })));
    const play = document.createElement('button');
    play.className = 'btn small'; play.textContent = '▶ Hear';
    play.onclick = async () => {
      const buf = await ensureTakeBuf(t);
      if (!buf) { alert('This take\'s audio is missing from this device.'); return; }
      const ctx = engine.ensure();
      const src = ctx.createBufferSource(); src.buffer = buf;
      // Preview through the same take chain (volume, EQ, pan, sends) that
      // song playback and the offline export use, so EQ is audible here.
      const chainIn = takeChain(ctx, engine.master, engine.sends, { vol: t.vol == null ? 0.9 : t.vol, pan: t.pan || 0, ...(t.fx || {}) });
      src.connect(chainIn); src.start();
    };
    ctrls.appendChild(play);
    const dl = document.createElement('button');
    dl.className = 'btn small'; dl.textContent = 'Download';
    dl.onclick = async () => {
      const blob = await S.getBlob(t.id);
      if (!blob) { alert('This take\'s audio is missing from this device.'); return; }
      downloadBlob(blob, t.name.replace(/[^\w\- ]+/g, '') + '.webm');
    };
    ctrls.appendChild(dl);
    const del = document.createElement('button');
    del.className = 'btn small'; del.textContent = 'Delete';
    del.onclick = async () => {
      project.takes = project.takes.filter(x => x.id !== t.id);
      takeBufs.delete(t.id);
      await S.deleteBlob(t.id);
      save(); renderTakes(); renderVsTakeOptions();
    };
    ctrls.appendChild(del);
    item.appendChild(ctrls);
    wrap.appendChild(item);
  }
  renderVsTakeOptions();
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

/* ---------------- Playback ---------------- */

function buildPlayProject() {
  if (mode === 'song') return project;
  const p = curPat();
  return { ...project, patterns: [p], song: [p.id] };
}

async function collectAssets(playProj) {
  const totalBars = C.flattenSong(playProj).totalBars;
  const loopLayers = [];
  for (const L of playProj.loopLayers) {
    if (L.startBar >= totalBars) continue;
    try { const buf = await ensureLoopBuf(L.file); loopLayers.push({ ...L, buffer: buf }); } catch (e) {}
  }
  const takeBuffers = [];
  for (const t of playProj.takes) {
    if (t.startBar >= totalBars) continue;
    const buf = await ensureTakeBuf(t);
    if (buf) takeBuffers.push({ buffer: buf, startBar: t.startBar, fx: { vol: t.vol == null ? 0.9 : t.vol, pan: t.pan || 0, ...(t.fx || {}) } });
  }
  return { loopLayers, takeBuffers };
}

let lastHiStep = -1;
function clearHi() {
  if (lastHiStep < 0) return;
  for (const row of C.DRUM_ROWS) { const c = (drumCells[row] || [])[lastHiStep]; if (c) c.classList.remove('now'); }
  for (const m in rollCells) { const c = rollCells[m][lastHiStep]; if (c) c.classList.remove('now'); }
  lastHiStep = -1;
}

function onStep(step, playProj) {
  const bar = Math.floor(step / C.STEPS_PER_BAR) + 1;
  $('posReadout').textContent = 'Bar ' + bar + ' · ' + C.fmtClock(C.stepTime(step, project.bpm, project.swing));
  // Local step inside the displayed pattern.
  let local = -1;
  if (mode === 'pattern') local = step;
  else {
    const flat = C.flattenSong(playProj);
    for (const seg of flat.segments) {
      if (step >= seg.startStep && step < seg.startStep + seg.pattern.len) {
        if (seg.pattern.id === curPatId) local = step - seg.startStep;
        break;
      }
    }
  }
  clearHi();
  if (local >= 0) {
    lastHiStep = local;
    for (const row of C.DRUM_ROWS) { const c = (drumCells[row] || [])[local]; if (c) c.classList.add('now'); }
    for (const m in rollCells) { const c = rollCells[m][local]; if (c) c.classList.add('now'); }
  }
  // TTS lines fire at the start of their bar — Song mode only.
  if (mode === 'song' && step % C.STEPS_PER_BAR === 0) {
    const barIdx = step / C.STEPS_PER_BAR;
    for (const line of project.ttsLines) {
      if (line.bar === barIdx) T.speakLine(line, T.findVoice(line.voiceURI));
    }
  }
}

function setPlayState(playing) {
  const b = $('btnPlay');
  if (!b) return;
  b.textContent = playing ? '▶ Playing…' : '▶ Play';
  b.classList.toggle('playing', !!playing);
}

async function doPlay() {
  const playProj = buildPlayProject();
  const flat = C.flattenSong(playProj);
  if (!flat.totalSteps) { $('posReadout').textContent = 'Nothing to play — add a pattern to the song.'; return; }
  const fromBar = Math.max(1, parseInt($('fromBar').value, 10) || 1);
  const fromStep = Math.min((fromBar - 1) * C.STEPS_PER_BAR, flat.totalSteps - 1);
  const assets = await collectAssets(playProj);
  // Real instrument samples load on demand (and are preloaded in the
  // background from boot). Play never waits on them: the scheduler
  // looks ahead, so notes use samples the moment they are decoded and
  // the synth voices cover anything still in flight — the band swaps
  // in within a beat instead of the listener waiting on a spinner.
  preloadForProject(playProj, 0).catch(() => {});
  T.stopSpeaking();
  const started = engine.play({
    project: playProj, loopLayers: assets.loopLayers, takeBuffers: assets.takeBuffers,
    fromStep: mode === 'song' ? fromStep : 0, loop: mode === 'pattern',
    onStep: (s) => onStep(s, playProj),
    onEnd: () => { setPlayState(false); clearHi(); $('posReadout').textContent = 'Stopped · end of song'; },
  });
  setPlayState(!!started);
}

function doStop() {
  engine.stop(); T.stopSpeaking(); clearHi();
  setPlayState(false);
  $('posReadout').textContent = 'Stopped';
}

/* ---------------- Recording takes ---------------- */

const recorder = new Recorder();
let recording = false, recBackingWasPlaying = false;
let recTimer = null, recStartedAt = 0;

function stopRecTimer() { if (recTimer) { clearInterval(recTimer); recTimer = null; } }

async function toggleRecord() {
  if (recording) {
    stopRecTimer();
    const blob = await recorder.stop();
    recording = false;
    $('btnRecord').textContent = '● Record a take'; $('btnRecord').classList.remove('recording');
    if (recBackingWasPlaying) doStop();
    if (!blob) { $('recStatus').textContent = 'Recording failed — no audio was captured.'; return; }
    const id = C.uid('take');
    await S.putBlob(id, blob);
    const buf = await engine.decodeBlob(blob);
    takeBufs.set(id, buf);
    const startBar = Math.max(0, (parseInt($('fromBar').value, 10) || 1) - 1);
    project.takes.push({ id, name: 'Take ' + (project.takes.length + 1), startBar, dur: buf.duration, vol: 0.9, pan: 0, fx: { low: 0, mid: 0, high: 0, delay: 0.15, reverb: 0.15 } });
    save(); renderTakes();
    $('recStatus').textContent = 'Take saved on this device, starting at bar ' + (startBar + 1) + '.';
    return;
  }
  if (!recorder.supported) { $('recStatus').textContent = 'This browser cannot record audio (no microphone support). Try Chrome or Edge.'; return; }
  try {
    await recorder.start();
  } catch (e) {
    $('recStatus').textContent = 'Microphone permission was not granted, so nothing was recorded. Allow the microphone in your browser settings and try again.';
    return;
  }
  recording = true;
  $('btnRecord').textContent = '■ Stop recording'; $('btnRecord').classList.add('recording');
  recStartedAt = Date.now();
  const showRecTime = () => {
    const secs = Math.floor((Date.now() - recStartedAt) / 1000);
    $('recStatus').textContent = 'Recording… ' + secs + ' s — sing now. Press Stop when you finish.';
  };
  showRecTime();
  stopRecTimer();
  recTimer = setInterval(showRecTime, 250);
  recBackingWasPlaying = false;
  if ($('recBacking').checked) { mode = 'song'; syncModeButtons(); doPlay(); recBackingWasPlaying = true; }
}

/* ---------------- Text-to-Audio ---------------- */

function renderVoiceOptions() {
  const sel = $('ttsVoice');
  sel.innerHTML = '';
  if (!voices.length) {
    sel.innerHTML = '<option value="">No voices found on this device</option>';
    return;
  }
  const sorted = [...voices].sort((a, b) => (a.lang + a.name).localeCompare(b.lang + b.name));
  for (const v of sorted) {
    const o = document.createElement('option');
    o.value = v.voiceURI;
    o.textContent = v.name + ' — ' + v.lang + ' (' + T.langName(v.lang) + ')' + (v.default ? ' · device default' : '');
    sel.appendChild(o);
  }
  const en = sorted.find(v => /^en[-_]/i.test(v.lang) && v.default) || sorted.find(v => /^en[-_]/i.test(v.lang));
  if (en) sel.value = en.voiceURI;
}

function currentTtsLine() {
  return {
    text: $('ttsText').value.trim(),
    voiceURI: $('ttsVoice').value,
    rate: parseFloat($('ttsRate').value) || 1,
    pitch: parseFloat($('ttsPitch').value) || 1,
    bar: Math.max(0, (parseInt($('ttsBar').value, 10) || 1) - 1),
  };
}

function renderTtsLines() {
  const wrap = $('ttsLines');
  wrap.innerHTML = '';
  if (!project.ttsLines.length) { wrap.innerHTML = '<p class="hint">No lines yet.</p>'; return; }
  for (const line of project.ttsLines) {
    const v = T.findVoice(line.voiceURI);
    const item = document.createElement('div');
    item.className = 'item';
    item.innerHTML = '<div class="head"><b>Bar ' + (line.bar + 1) + '</b><span class="hint">' + esc(v ? v.name + ' (' + v.lang + ')' : 'Device default voice') + '</span></div><p style="margin:6px 0">“' + esc(line.text) + '”</p>';
    const ctrls = document.createElement('div');
    ctrls.className = 'ctrls';
    const play = document.createElement('button');
    play.className = 'btn small'; play.textContent = '▶ Hear';
    play.onclick = () => T.speakLine(line, T.findVoice(line.voiceURI));
    ctrls.appendChild(play);
    const del = document.createElement('button');
    del.className = 'btn small'; del.textContent = 'Delete';
    del.onclick = () => { project.ttsLines = project.ttsLines.filter(x => x.id !== line.id); save(); renderTtsLines(); };
    ctrls.appendChild(del);
    item.appendChild(ctrls);
    wrap.appendChild(item);
  }
}

/* ---------------- Voice Studio ---------------- */

let vsSourceBlob = null, vsSourceBuf = null, vsResultBuf = null;
const vsRecorder = new Recorder();
let vsRecording = false;

const VS_PROFILE_VALUE = '__profile__';

async function renderVsTakeOptions() {
  const sel = $('vsTakeSelect');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">— pick a take —</option>';
  for (const t of project.takes) {
    const o = document.createElement('option');
    o.value = t.id; o.textContent = t.name;
    sel.appendChild(o);
  }
  // The saved "My Voice" profile recording is a source too, when one exists.
  let profileBlob = null;
  try { profileBlob = await S.getBlob('voice-profile-blob'); } catch (e) {}
  if (profileBlob) {
    const o = document.createElement('option');
    o.value = VS_PROFILE_VALUE; o.textContent = 'My Voice profile';
    sel.appendChild(o);
  }
  if (cur) sel.value = cur;
}

async function vsSetSource(blob, label) {
  vsSourceBlob = blob;
  vsSourceBuf = await engine.decodeBlob(blob);
  vsResultBuf = null;
  $('vsStatus').textContent = label + ' (' + vsSourceBuf.duration.toFixed(1) + ' s). Pick an effect and press Transform.';
}

async function toggleVsRecord() {
  if (vsRecording) {
    const blob = await vsRecorder.stop();
    vsRecording = false;
    $('btnVsRecord').textContent = '● Record your voice'; $('btnVsRecord').classList.remove('recording');
    if (blob) await vsSetSource(blob, 'Recorded your voice');
    return;
  }
  if (!vsRecorder.supported) { $('vsStatus').textContent = 'This browser cannot record audio.'; return; }
  try { await vsRecorder.start(); }
  catch (e) { $('vsStatus').textContent = 'Microphone permission was not granted. Allow it and try again.'; return; }
  vsRecording = true;
  $('btnVsRecord').textContent = '■ Stop'; $('btnVsRecord').classList.add('recording');
  $('vsStatus').textContent = 'Recording your voice… press Stop when done.';
}

function playBuffer(buf) {
  if (!buf) return;
  const ctx = engine.ensure();
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(engine.master); src.start();
}

function renderVsProfileState() {
  const prof = S.loadVoiceProfile();
  $('vsProfileState').textContent = prof
    ? '“My Voice” is saved on this device (effect: ' + esc(prof.presetLabel || prof.preset) + ', saved ' + new Date(prof.createdAt).toLocaleDateString() + '). It never leaves this device.'
    : 'No “My Voice” profile saved yet.';
  // A Delete action appears only while a profile exists. The button may
  // come from the page markup or be created here — either way, wire it.
  let delBtn = $('btnVsDeleteProfile');
  if (prof && !delBtn) {
    delBtn = document.createElement('button');
    delBtn.id = 'btnVsDeleteProfile';
    delBtn.className = 'btn small'; delBtn.type = 'button';
    delBtn.textContent = 'Delete “My Voice” profile';
    $('vsProfileState').after(delBtn);
  }
  if (delBtn) {
    delBtn.hidden = !prof;
    delBtn.onclick = async () => {
      if (!confirm('Delete your saved “My Voice” profile recording from this device? This cannot be undone.')) return;
      try { await S.deleteBlob('voice-profile-blob'); } catch (e) {}
      S.clearVoiceProfile();
      renderVsProfileState();
      renderVsTakeOptions();
      $('vsStatus').textContent = '“My Voice” profile deleted from this device.';
    };
  }
}

/* ---------------- Export ---------------- */

async function doExport() {
  const btn = $('btnExportWav');
  btn.disabled = true;
  $('exportStatus').textContent = 'Rendering your song on this device…';
  try {
    const totalBars = C.flattenSong(project).totalBars;
    const loopLayers = [];
    for (const L of project.loopLayers) {
      if (L.startBar >= totalBars) continue;
      loopLayers.push({ ...L, buffer: await ensureLoopBuf(L.file) });
    }
    const takeBuffers = [];
    for (const t of project.takes) {
      if (t.startBar >= totalBars) continue;
      const buf = await ensureTakeBuf(t);
      if (buf) takeBuffers.push({ buffer: buf, startBar: t.startBar, fx: { vol: t.vol == null ? 0.9 : t.vol, pan: t.pan || 0, ...(t.fx || {}) } });
    }
    const rendered = await renderSongOffline(project, { loopLayers, takeBuffers });
    const chans = [rendered.getChannelData(0), rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0)];
    const bytes = C.encodeWav(chans, rendered.sampleRate);
    const fileName = C.exportFileName(projectNameForExport(), 'wav');
    downloadBlob(new Blob([bytes], { type: 'audio/wav' }), fileName);
    $('exportStatus').textContent = 'Exported ' + fileName + ' — ' + rendered.duration.toFixed(1) + ' seconds, ' + (bytes.length / 1048576).toFixed(2) + ' MB. (Voice lines are not in the file — see the note above.)';
  } catch (e) {
    $('exportStatus').textContent = 'Export failed on this device: ' + e.message + '. Try a shorter song or a desktop browser.';
  }
  btn.disabled = false;
}

/* ---------------- MIDI export & share-a-song ---------------- */

function doExportMidi() {
  try {
    const bytes = C.encodeMidi(project);
    const fileName = C.exportFileName(projectNameForExport(), 'mid');
    downloadBlob(new Blob([bytes], { type: 'audio/midi' }), fileName);
    const flat = C.flattenSong(project);
    $('shareStatus').textContent = 'Exported ' + fileName + ' — ' + flat.notes.length + ' notes and ' + flat.drumHits.length + ' drum hits at ' + project.bpm + ' BPM, one track per instrument. It opens in any DAW.';
  } catch (e) {
    $('shareStatus').textContent = 'MIDI export failed on this device: ' + e.message;
  }
}

async function doShareSong() {
  const url = location.origin + location.pathname + '#s=' + C.encodeShareProject(project);
  try {
    await navigator.clipboard.writeText(url);
    $('shareStatus').textContent = 'Share link copied — anyone who opens it hears this song here, read-only, and can copy it into their own projects. Recorded takes are not in the link (their audio never leaves your device).';
  } catch (e) {
    window.prompt('Copy your share link:', url);
    $('shareStatus').textContent = 'Share link ready above — anyone who opens it hears this song here, read-only.';
  }
}

/* Leave shared view: drop the #s= hash so a reload returns to normal. */
function exitSharedMode() {
  sharedMode = false;
  document.body.classList.remove('shared-view');
  $('shareBanner').hidden = true;
  document.querySelectorAll('main section.card:not(#shareBanner)').forEach(s => { s.inert = false; s.removeAttribute('inert'); });
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
}

function setupSharedMode() {
  document.body.classList.add('shared-view');
  $('shareBanner').hidden = false;
  $('saveState').textContent = 'Shared song — view only';
  // Read-only: every editing card goes inert; transport (Play) stays live.
  document.querySelectorAll('main section.card:not(#shareBanner)').forEach(s => { s.inert = true; s.setAttribute('inert', ''); });
  $('btnShareCopy').onclick = () => {
    const entry = C.makeLibraryEntry('Shared song', project);
    library = C.upsertLibrary(library, entry);
    if (!persistLibrary()) return;
    exitSharedMode();
    curPatId = project.patterns[0].id;
    save();
    refreshAll(); renderLibrary();
    $('libStatus').textContent = '“Shared song” is now in your projects below — and it is your work in progress above, ready to edit.';
    $('shareBannerStatus').textContent = '';
    document.getElementById('shareBanner').hidden = true;
  };
  $('btnShareDismiss').onclick = () => {
    doStop();
    project = ownProject || C.projectFromJson(S.loadProject() || C.makeProject());
    exitSharedMode();
    curPatId = project.patterns[0].id;
    refreshAll();
    $('saveState').textContent = 'Saved on this device';
  };
}

/* ---------------- Wiring ---------------- */

function syncModeButtons() {
  $('modePattern').classList.toggle('on', mode === 'pattern');
  $('modeSong').classList.toggle('on', mode === 'song');
}

function syncTransport() {
  $('bpmRange').value = project.bpm;
  $('bpmNum').value = project.bpm;
  $('swingRange').value = Math.round(project.swing * 100);
  $('swingVal').textContent = Math.round(project.swing * 100) + '%';
}

function init() {
  // Root + scale selects.
  const rootSel = $('rootSelect');
  for (let m = 48; m <= 71; m++) {
    const o = document.createElement('option');
    o.value = m; o.textContent = C.midiName(m);
    rootSel.appendChild(o);
  }
  rootSel.value = String(project.root);
  const scaleSel = $('scaleSelect');
  for (const k in C.SCALES) {
    const o = document.createElement('option');
    o.value = k; o.textContent = C.SCALES[k].label;
    scaleSel.appendChild(o);
  }
  scaleSel.value = project.scale;
  const vsPreset = $('vsPreset');
  for (const k in V.VOICE_PRESETS) {
    const o = document.createElement('option');
    o.value = k; o.textContent = V.VOICE_PRESETS[k].label;
    vsPreset.appendChild(o);
  }

  renderPatternAll(); renderChordBtns(); renderSong();
  renderLoopLib(); renderLoopLayers(); renderTakes(); renderTtsLines(); renderLibrary();
  syncTransport(); syncModeButtons(); renderVsProfileState();

  // Transport.
  $('btnPlay').onclick = doPlay;
  $('btnStop').onclick = doStop;
  $('modePattern').onclick = () => { mode = 'pattern'; syncModeButtons(); };
  $('modeSong').onclick = () => { mode = 'song'; syncModeButtons(); };
  const setBpm = (v) => { project.bpm = C.clamp(Math.round(v) || 112, 30, 300); syncTransport(); save(); renderSong(); };
  // One tempo range everywhere: 30–300, slider and number always in sync.
  $('bpmRange').min = 30; $('bpmRange').max = 300;
  $('bpmNum').min = 30; $('bpmNum').max = 300;
  $('bpmRange').oninput = (e) => setBpm(parseFloat(e.target.value));
  $('bpmNum').oninput = (e) => setBpm(parseFloat(e.target.value));
  $('bpmNum').onchange = (e) => setBpm(parseFloat(e.target.value));
  syncTransport();
  $('swingRange').oninput = (e) => { project.swing = parseInt(e.target.value, 10) / 100; $('swingVal').textContent = e.target.value + '%'; save(); };
  let taps = [];
  $('btnTap').onclick = () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now); if (taps.length > 6) taps.shift();
    const bpm = C.bpmFromTaps(taps);
    if (bpm) setBpm(bpm);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      e.preventDefault();
      if (engine.playing) doStop(); else doPlay();
    }
    // Ctrl/Cmd+Z undoes the last grid edit — but never while typing.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      const ae = document.activeElement;
      const typing = ae && (/INPUT|TEXTAREA|SELECT/.test(ae.tagName) || ae.isContentEditable);
      if (!typing) { e.preventDefault(); doUndo(); }
    }
  });
  const undoBtn = $('btnUndo');
  if (undoBtn) undoBtn.onclick = doUndo;

  // Pattern meta.
  $('patName').oninput = (e) => { curPat().name = e.target.value; save(); renderPatTabs(); renderSong(); };
  $('patLen').onchange = (e) => {
    const p = curPat(); const len = parseInt(e.target.value, 10);
    for (const row of C.DRUM_ROWS) { p.drums[row].length = len; for (let i = 0; i < len; i++) if (p.drums[row][i] == null) p.drums[row][i] = false; }
    p.notes = p.notes.filter(n => n.step < len).map(n => ({ ...n, len: Math.min(n.len, len - n.step) }));
    p.len = len; save(); renderPatternAll(); renderSong();
  };
  $('btnPatDup').onclick = () => {
    const p = curPat();
    const copy = JSON.parse(JSON.stringify(p));
    copy.id = C.uid('pat'); copy.name = p.name + ' copy';
    project.patterns.push(copy); curPatId = copy.id;
    save(); renderPatternAll(); renderSong();
  };
  $('btnPatDel').onclick = () => {
    if (project.patterns.length <= 1) { alert('A project needs at least one pattern.'); return; }
    const p = curPat();
    project.patterns = project.patterns.filter(x => x.id !== p.id);
    project.song = project.song.filter(id => id !== p.id);
    if (!project.song.length) project.song = [project.patterns[0].id];
    curPatId = project.patterns[0].id;
    save(); renderPatternAll(); renderSong();
  };
  $('btnClearDrums').onclick = () => {
    if (!confirm('Clear all drums in this pattern?')) return;
    pushUndo();
    const p = curPat(); for (const r of C.DRUM_ROWS) p.drums[r].fill(false); save(); renderDrums();
  };
  $('btnClearNotes').onclick = () => {
    if (!confirm('Clear the whole melody in this pattern?')) return;
    pushUndo();
    curPat().notes = []; save(); renderRoll();
  };
  $('rootSelect').onchange = (e) => { project.root = parseInt(e.target.value, 10); save(); renderRoll(); };
  $('scaleSelect').onchange = (e) => { project.scale = e.target.value; save(); renderRoll(); };

  // Record.
  $('btnRecord').onclick = toggleRecord;

  // TTS.
  if (T.ttsSupported()) {
    T.getVoices().then(v => { voices = v; renderVoiceOptions(); renderTtsLines(); });
  } else {
    $('ttsVoice').innerHTML = '<option value="">Speech is not supported in this browser</option>';
    $('btnTtsPreview').disabled = true; $('btnTtsAdd').disabled = true;
  }
  $('btnTtsPreview').onclick = () => {
    const line = currentTtsLine();
    if (!line.text) { alert('Type some text first.'); return; }
    T.speakLine(line, T.findVoice(line.voiceURI));
  };
  $('btnTtsAdd').onclick = () => {
    const line = currentTtsLine();
    if (!line.text) { alert('Type some text first.'); return; }
    const v = T.findVoice(line.voiceURI);
    project.ttsLines.push({ id: C.uid('tts'), ...line, voiceName: v ? v.name : '' });
    save(); renderTtsLines();
  };

  // Voice Studio.
  $('btnVsRecord').onclick = toggleVsRecord;
  $('vsTakeSelect').onchange = async (e) => {
    if (!e.target.value) return;
    if (e.target.value === VS_PROFILE_VALUE) {
      const blob = await S.getBlob('voice-profile-blob');
      if (!blob) { $('vsStatus').textContent = 'Your “My Voice” profile recording is missing from this device.'; return; }
      await vsSetSource(blob, 'Loaded your “My Voice” profile');
      // Preselect the effect the profile was saved with.
      const prof = S.loadVoiceProfile();
      if (prof && prof.preset && V.VOICE_PRESETS[prof.preset]) $('vsPreset').value = prof.preset;
      return;
    }
    const blob = await S.getBlob(e.target.value);
    if (!blob) { $('vsStatus').textContent = 'That take\'s audio is missing from this device.'; return; }
    await vsSetSource(blob, 'Loaded take');
  };
  $('btnVsTransform').onclick = async () => {
    if (!vsSourceBuf) { $('vsStatus').textContent = 'Record your voice or pick a take first.'; return; }
    $('vsStatus').textContent = 'Transforming on this device…';
    vsResultBuf = await V.applyVoiceTransform(vsSourceBuf, $('vsPreset').value);
    $('vsStatus').textContent = 'Done. Press ▶ Transformed to hear it.';
  };
  $('btnVsPlayOrig').onclick = () => {
    if (!vsSourceBuf) { $('vsStatus').textContent = 'Record or pick a take first — there is no original recording to play yet.'; return; }
    playBuffer(vsSourceBuf);
  };
  $('btnVsPlay').onclick = () => {
    if (!vsResultBuf) {
      $('vsStatus').textContent = vsSourceBuf ? 'Transform the recording first — there is no transformed version to play yet.' : 'Record or pick a take first, then transform it.';
      return;
    }
    playBuffer(vsResultBuf);
  };
  $('btnVsDownload').onclick = () => {
    if (!vsResultBuf) { $('vsStatus').textContent = 'Transform first, then download.'; return; }
    downloadBlob(V.bufferToWavBlob(vsResultBuf), C.exportFileName(projectNameForExport(), 'wav').replace(/\.wav$/, '-voice.wav'));
  };
  $('btnVsSaveTake').onclick = async () => {
    if (!vsResultBuf) { $('vsStatus').textContent = 'Transform first, then save.'; return; }
    const blob = V.bufferToWavBlob(vsResultBuf);
    const id = C.uid('take');
    await S.putBlob(id, blob);
    takeBufs.set(id, vsResultBuf);
    const presetLabel = V.VOICE_PRESETS[$('vsPreset').value].label;
    project.takes.push({ id, name: 'Voice — ' + presetLabel, startBar: Math.max(0, (parseInt($('fromBar').value, 10) || 1) - 1), dur: vsResultBuf.duration, vol: 0.9, pan: 0, fx: { low: 0, mid: 0, high: 0, delay: 0.1, reverb: 0.1 } });
    save(); renderTakes();
    $('vsStatus').textContent = 'Saved as a take — find it under “Your takes”.';
  };
  $('btnVsSetProfile').onclick = async () => {
    if (!vsSourceBlob) { $('vsStatus').textContent = 'Record your voice first.'; return; }
    await S.putBlob('voice-profile-blob', vsSourceBlob);
    const key = $('vsPreset').value;
    S.saveVoiceProfile({ preset: key, presetLabel: V.VOICE_PRESETS[key].label, createdAt: Date.now() });
    renderVsProfileState();
    renderVsTakeOptions();
    $('vsStatus').textContent = 'Saved as “My Voice” on this device.';
  };

  // My Projects library.
  $('btnLibSave').onclick = () => {
    const entry = C.makeLibraryEntry($('libName').value, project);
    library = C.upsertLibrary(library, entry);
    if (persistLibrary()) {
      $('libStatus').textContent = 'Saved “' + entry.name + '” on this device. Load it any time from the list below.';
      $('libName').value = '';
    }
    renderLibrary();
  };

  // Export + new.
  $('btnExportWav').onclick = doExport;
  $('btnExportMidi').onclick = doExportMidi;
  $('btnShareSong').onclick = doShareSong;
  if (sharedMode) setupSharedMode();
  $('btnNew').onclick = () => {
    if (!confirm('Start a new project? Your current work in progress on this device will be cleared (projects you saved under My Projects stay saved, and recorded takes stay in the browser storage but leave the song).')) return;
    doStop();
    S.clearProject();
    project = C.makeProject();
    curPatId = project.patterns[0].id;
    save();
    refreshAll();
  };

  // Restore take buffers lazily (decoded on first use). Preload loop buffers
  // for layers already in the project so Play is instant.
  for (const L of project.loopLayers) ensureLoopBuf(L.file).catch(() => {});
  // Warm the sampled instruments in the background so the first Play
  // already sounds like the real band.
  preloadForProject(project, 0).catch(() => {});
}

init();
