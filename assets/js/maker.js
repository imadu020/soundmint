/* SoundMint — "Make a Song" simple front + page tabs.
   The simple front is for everyone: describe a song (or paste lyrics),
   the composer (composer.js) writes an original instrumental song with
   the same engine the Studio uses, and this module renders it with the
   Studio's own offline renderer — so the song you hear is exactly the
   song you download. The Studio tab holds the full existing studio;
   songs move between the two through the normal project storage. */

import * as C from './core.js';
import { renderSongOffline } from './audio.js';
import * as S from './storage.js';
import { composeSong, analyzeLyrics, hashSeed } from './composer.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Tabs (Make a Song / Studio) ---------------- */

function showPanel(which) {
  const make = $('panelMake'), studio = $('panelStudio'), score = $('panelScore');
  if (!make || !studio) return;
  make.hidden = which !== 'make';
  studio.hidden = which !== 'studio';
  if (score) score.hidden = which !== 'score';
  const bm = $('tabBtnMake'), bs = $('tabBtnStudio'), bc = $('tabBtnScore');
  if (bm) { bm.classList.toggle('on', which === 'make'); bm.setAttribute('aria-selected', which === 'make' ? 'true' : 'false'); }
  if (bs) { bs.classList.toggle('on', which === 'studio'); bs.setAttribute('aria-selected', which === 'studio' ? 'true' : 'false'); }
  if (bc) { bc.classList.toggle('on', which === 'score'); bc.setAttribute('aria-selected', which === 'score' ? 'true' : 'false'); }
}

function routeFromHash(scroll) {
  const h = location.hash || '';
  if (/[#&]s=/.test(h) || h === '#studio' || h === '#transport') {
    showPanel('studio');
    if (h === '#transport' && scroll) {
      setTimeout(() => { const t = $('transport'); if (t) t.scrollIntoView({ block: 'start' }); }, 60);
    }
    return;
  }
  if (h === '#lyrics') {
    showPanel('make');
    openLyrics(true);
    setTimeout(() => { const l = $('mkLyrics'); if (l) l.focus({ preventScroll: false }); }, 60);
    return;
  }
  if (h === '#score') { showPanel('score'); return; }
  showPanel('make'); // '#make', '' and anything else → the simple front
}

/* ---------------- Maker state ---------------- */

let selMood = null;    // null = let the words decide
let selGenre = null;
let selFeel = 'balanced';
let selLength = 'normal';
let cur = null;        // { project, meta, seed, wavUrl }
let curInputs = '';    // prompt|lyrics fingerprint for the current song

function chipGroup(containerId, get, set) {
  const box = $(containerId);
  if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    const val = b.getAttribute('data-val');
    set(get() === val ? null : val);
    for (const x of box.querySelectorAll('button[data-val]')) {
      const on = x.getAttribute('data-val') === get();
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  });
}

function segGroup(containerId, get, set) {
  const box = $(containerId);
  if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    set(b.getAttribute('data-val'));
    for (const x of box.querySelectorAll('button[data-val]')) {
      const on = x.getAttribute('data-val') === get();
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  });
}

function openLyrics(focus) {
  const wrap = $('mkLyricsWrap'), tog = $('mkLyricsToggle');
  if (wrap) wrap.hidden = false;
  if (tog) tog.setAttribute('aria-expanded', 'true');
  if (focus) { const l = $('mkLyrics'); if (l) l.focus(); }
}

function setStatus(msg) { const s = $('mkStatus'); if (s) s.textContent = msg || ''; }
function setResultStatus(msg) { const s = $('mkResultStatus'); if (s) s.textContent = msg || ''; }

/* ---------------- Generate ---------------- */

async function generate(seedOverride) {
  const prompt = ($('mkPrompt').value || '').trim();
  const lyrics = ($('mkLyrics').value || '').trim();
  if (!prompt && !lyrics) {
    setStatus('Type a few words about your song — or paste lyrics — then press Make my song. The examples below work too.');
    $('mkPrompt').focus();
    return;
  }
  const fingerprint = prompt + '|' + lyrics + '|' + (selMood || '') + '|' + (selGenre || '') + '|' + selFeel + '|' + selLength;
  let seed;
  if (typeof seedOverride === 'number') seed = seedOverride;
  else if (cur && curInputs === fingerprint) seed = cur.seed; // same words, same song
  else seed = hashSeed(fingerprint);
  curInputs = fingerprint;

  const btn = $('mkGenerate');
  btn.disabled = true;
  const oldLabel = btn.textContent;
  btn.textContent = 'Composing your song…';
  setStatus('');
  try {
    const { project, meta } = composeSong({
      prompt, lyrics, seed,
      mood: selMood, genre: selGenre, feel: selFeel, length: selLength,
    });
    const buf = await renderSongOffline(project, { loopLayers: [], takeBuffers: [] });
    const bytes = C.encodeWav([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate);
    if (cur && cur.wavUrl) URL.revokeObjectURL(cur.wavUrl);
    const wavUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    cur = { project, meta, seed, wavUrl, wavBytes: bytes, channels: [buf.getChannelData(0).slice(), buf.getChannelData(1).slice()], sampleRate: buf.sampleRate, mp3Bytes: null };
    window.__maker = { project, meta, wavBytes: bytes };
    renderResult(lyrics);
    setResultStatus('Your song is ready — press play. Like the idea but not this version? “Another variation” keeps your words and changes the music.');
  } catch (err) {
    setStatus('Something went wrong while composing on this device: ' + (err && err.message ? err.message : err));
  } finally {
    btn.disabled = false;
    btn.textContent = oldLabel;
  }
}

function renderResult(lyricsText) {
  const { project, meta } = cur;
  const res = $('mkResult');
  res.hidden = false;
  $('mkTitle').value = meta.title;
  const audio = $('mkAudio');
  audio.src = cur.wavUrl;
  const facts = [
    meta.keyName, meta.bpm + ' BPM', 'about ' + C.fmtClock(meta.durationSec) + ' long',
    meta.sections.map(s => s.name).join(' · '),
  ];
  $('mkFacts').textContent = facts.join('  ·  ');
  // Section list
  const sec = $('mkSections');
  sec.innerHTML = meta.sections.map(s =>
    '<span class="mk-sec"><b>' + esc(s.name) + '</b> ' + s.bars + (s.bars === 1 ? ' bar' : ' bars') + '</span>').join('');
  // Lyrics view — show the words back with their sections, so the singer
  // can follow along. The melody follows these lines, one note per syllable.
  const lv = $('mkLyricsView');
  if (lyricsText) {
    const a = analyzeLyrics(lyricsText);
    lv.hidden = false;
    lv.innerHTML = '<h3>Your words, set to music</h3>' + a.sections.map(s =>
      '<div class="mk-lyr-sec"><h4>' + esc(s.label) + '</h4>' +
      s.lines.map(l => '<p>' + esc(l.text) + '</p>').join('') + '</div>').join('') +
      '<p class="hint">The melody follows your words — one note for every syllable (' + a.syllableCount + ' in total). ' +
      'SoundMint composed the music; it does not sing. To hear it sung, record your own voice over it in the Studio.</p>';
  } else {
    lv.hidden = true;
    lv.innerHTML = '';
  }
  res.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}


/* MP3 of the SAME rendered song the player plays (192 kbps, vendored
   lamejs loaded on demand — the encoder Score Mode already uses). */
let lamePromise = null;
function loadLame() {
  if (window.lamejs && window.lamejs.Mp3Encoder) return Promise.resolve(window.lamejs);
  if (!lamePromise) {
    lamePromise = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'assets/js/vendor/lame.min.js';
      sc.onload = () => (window.lamejs && window.lamejs.Mp3Encoder)
        ? resolve(window.lamejs) : reject(new Error('the MP3 encoder did not load'));
      sc.onerror = () => reject(new Error('the MP3 encoder failed to load'));
      document.head.appendChild(sc);
    });
  }
  return lamePromise;
}
async function encodeMp3(channels, sampleRate) {
  const lame = await loadLame();
  const enc = new lame.Mp3Encoder(2, sampleRate, 192);
  const n = channels[0].length, parts = [];
  const to16 = (ch, off, len) => {
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const v = Math.max(-1, Math.min(1, ch[off + i]));
      out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7FFF);
    }
    return out;
  };
  for (let off = 0; off < n; off += 65536) {
    const len = Math.min(65536, n - off);
    const d = enc.encodeBuffer(to16(channels[0], off, len), to16(channels[1], off, len));
    if (d.length) parts.push(new Uint8Array(d));
    await new Promise(r => setTimeout(r, 0));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const total = parts.reduce((a, p) => a + p.length, 0);
  const bytes = new Uint8Array(total);
  let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  return bytes;
}

/* ---------------- Downloads / share / studio hand-off ---------------- */

function downloadBytes(bytes, type, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function songTitle() {
  const t = ($('mkTitle').value || '').trim();
  return t || (cur ? cur.meta.title : 'My song');
}

function isStarterLike(p) {
  try {
    const f = C.flattenSong(C.projectFromJson(JSON.parse(JSON.stringify(p))));
    return f.totalSteps === 64 && f.notes.length === 32 && f.drumHits.length === 56 && p.patterns.length === 1;
  } catch (e) { return false; }
}

/* Move a project into the Studio: back the visitor's current studio work
   up to My Projects first (unless it's just the untouched starter), then
   make the new project the studio's work-in-progress and reload on the
   Studio tab. Nothing the visitor made is silently overwritten. */
function loadIntoStudio(project, title) {
  const existing = S.loadProject();
  if (existing && !isStarterLike(existing)) {
    const entry = C.makeLibraryEntry('Studio work — auto-backup', existing);
    S.saveLibrary(C.upsertLibrary(S.loadLibrary(), entry));
  }
  S.saveProject(project);
  try { localStorage.setItem('soundmint.maker.title', title || ''); } catch (e) {}
  location.hash = 'studio';
  location.reload();
}

/* ---------------- Init ---------------- */

function init() {
  const bm = $('tabBtnMake'), bs = $('tabBtnStudio'), bc = $('tabBtnScore');
  if (bm) bm.addEventListener('click', () => { showPanel('make'); history.replaceState(null, '', '#make'); });
  if (bs) bs.addEventListener('click', () => { showPanel('studio'); history.replaceState(null, '', '#studio'); });
  if (bc) bc.addEventListener('click', () => { showPanel('score'); history.replaceState(null, '', '#score'); });
  window.addEventListener('hashchange', () => routeFromHash(true));

  chipGroup('mkMoods', () => selMood, (v) => { selMood = v; });
  chipGroup('mkGenres', () => selGenre, (v) => { selGenre = v; });
  segGroup('mkFeel', () => selFeel, (v) => { selFeel = v; });
  segGroup('mkLength', () => selLength, (v) => { selLength = v; });

  const tog = $('mkLyricsToggle');
  if (tog) tog.addEventListener('click', () => {
    const wrap = $('mkLyricsWrap');
    const open = wrap.hidden;
    wrap.hidden = !open;
    tog.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { const l = $('mkLyrics'); if (l) l.focus(); }
  });

  const ex = $('mkExamples');
  if (ex) ex.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-prompt]');
    if (!b) return;
    $('mkPrompt').value = b.getAttribute('data-prompt');
    $('mkPrompt').focus();
    setStatus('Example loaded — press Make my song, or edit the words first.');
  });

  $('mkGenerate').addEventListener('click', () => generate());
  $('mkVary').addEventListener('click', () => { if (cur) generate(cur.seed + 1); });
  $('mkDlWav').addEventListener('click', () => {
    if (!cur) return;
    downloadBytes(cur.wavBytes, 'audio/wav', C.exportFileName(songTitle(), 'wav'));
    setResultStatus('WAV downloaded — that file is exactly the song in the player above.');
  });
  $('mkDlMp3').addEventListener('click', async () => {
    if (!cur) return;
    const btn = $('mkDlMp3');
    btn.disabled = true;
    try {
      if (!cur.mp3Bytes) cur.mp3Bytes = await encodeMp3(cur.channels, cur.sampleRate);
      window.__makerMp3 = cur.mp3Bytes;
      downloadBytes(cur.mp3Bytes, 'audio/mpeg', C.exportFileName(songTitle(), 'mp3'));
      setResultStatus('MP3 downloaded (192 kbps) — the same song as the player above, in the smaller file video editors and phones prefer. WAV stays the lossless copy.');
    } catch (err) {
      setResultStatus('The MP3 could not be made on this device (' + (err && err.message ? err.message : err) + ') — the WAV download still works.');
    } finally { btn.disabled = false; }
  });
  $('mkDlMidi').addEventListener('click', () => {
    if (!cur) return;
    downloadBytes(C.encodeMidi(cur.project), 'audio/midi', C.exportFileName(songTitle(), 'mid'));
    setResultStatus('MIDI downloaded — every note of the song, ready for any music app (DAW).');
  });
  $('mkShare').addEventListener('click', async () => {
    if (!cur) return;
    const link = location.origin + location.pathname + '#s=' + C.encodeShareProject(cur.project);
    try {
      await navigator.clipboard.writeText(link);
      setResultStatus('Share link copied — anyone who opens it hears this song here and can copy it into their own projects. (The song travels inside the link; nothing is uploaded.)');
    } catch (e) {
      window.prompt('Copy your share link:', link);
    }
  });
  $('mkSaveLib').addEventListener('click', () => {
    if (!cur) return;
    const entry = C.makeLibraryEntry(songTitle(), cur.project);
    if (S.saveLibrary(C.upsertLibrary(S.loadLibrary(), entry))) {
      setResultStatus('Saved to My Projects — find it any time in the Studio tab, under “My Projects”.');
    } else {
      setResultStatus('This browser refused the save (storage may be full or blocked), so the song was not saved.');
    }
  });
  $('mkOpenStudio').addEventListener('click', () => {
    if (!cur) return;
    loadIntoStudio(cur.project, songTitle());
  });

  /* Studio starter templates — dogfooding the composer for the genre
     starters, plus a truly empty project. */
  const templates = {
    tplPop: () => composeSong({ prompt: 'a happy upbeat pop song', seed: 11 }),
    tplRock: () => composeSong({ prompt: 'a driving rock anthem with energy', seed: 7 }),
    tplChill: () => composeSong({ prompt: 'calm lofi beats to relax and study', seed: 5 }),
  };
  for (const [id, make] of Object.entries(templates)) {
    const b = $(id);
    if (!b) continue;
    b.addEventListener('click', () => {
      const { project, meta } = make();
      loadIntoStudio(project, meta.title);
    });
  }
  const tplEmpty = $('tplEmpty');
  if (tplEmpty) tplEmpty.addEventListener('click', () => {
    const p = C.makePattern('Pattern 1', 16);
    loadIntoStudio({
      version: 1, bpm: 112, swing: 0, root: 60, scale: 'major',
      patterns: [p], song: [p.id], loopLayers: [], takes: [], ttsLines: [],
    }, '');
  });

  /* A song title handed over from the maker becomes the Studio's project
     name, so exports from the Studio keep the name too. */
  try {
    const t = localStorage.getItem('soundmint.maker.title');
    if (t) {
      localStorage.removeItem('soundmint.maker.title');
      const el = $('libName');
      if (el && !el.value) el.value = t;
    }
  } catch (e) {}

  routeFromHash(false);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
