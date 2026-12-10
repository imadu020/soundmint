/* SoundMint Score Mode UI — "Score a Video".
   The visitor describes their video, picks an exact length (1:00 to
   30:00) and an intensity arc; score.js composes ONE continuous piece
   from a single locked seed, and this module renders it section by
   section — up to three sections render at once, the finished ones are
   joined with short crossfades in order, and the whole piece is then
   mastered to about -14 LUFS with a single constant gain and encoded:
   MP3 at 192 kbps by default, WAV as well for scores up to 3 minutes.
   The player plays the exact file the download saves. */

import * as C from './core.js';
import { renderSongOffline } from './audio.js';
import { composeScore, detectScoreGenre, SCORE_GENRES, SCORE_ARCS } from './score.js';

const $ = (id) => document.getElementById(id);
const SR = 44100;
const MP3_KBPS = 192;

let selGenre = null;   // null = let the words decide
let selArc = 'build';
let cur = null;        // { meta, plan, mp3Url, mp3Bytes, wavUrl, wavBytes, fileBase }
let rendering = null;  // { cancelled } token while a render runs

/* ---------------- MP3 encoder (vendored lamejs, loaded on demand) --- */

let lamePromise = null;
function loadLame() {
  if (window.lamejs && window.lamejs.Mp3Encoder) return Promise.resolve(window.lamejs);
  if (!lamePromise) {
    lamePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'assets/js/vendor/lame.min.js';
      s.onload = () => (window.lamejs && window.lamejs.Mp3Encoder)
        ? resolve(window.lamejs)
        : reject(new Error('the MP3 encoder did not load'));
      s.onerror = () => reject(new Error('the MP3 encoder failed to load'));
      document.head.appendChild(s);
    });
  }
  return lamePromise;
}

/* ---------------- The chunked renderer ----------------
   Sections render through the site's own offline engine (the download
   is the performance the Studio plays), up to three at a time, and are
   consumed strictly in order. Each finished section is crossfaded onto
   the previous one and converted to 16-bit chunks; loudness statistics
   are gathered on the way, so at the end one constant gain masters the
   whole piece (no section ever jumps in level) before the MP3 encode.
   Only one section's float audio is ever held whole. */

async function renderScore(composed, token, onProgress) {
  const { meta, plan, projects } = composed;
  const XF = Math.round(plan.xfadeSec * SR);
  const totalSamples = Math.round(meta.durationSec * SR);
  const barSamples = (bars) => Math.round(bars * (240 / meta.renderBpm) * SR);
  const keepPcm = meta.durationSec <= 180;
  const n = projects.length;

  /* Render pool: at most 3 sections in flight. */
  const promises = new Array(n).fill(null);
  let started = 0, consumed = 0;
  const pump = () => {
    while (started < n && started - consumed < 3) {
      const i = started++;
      promises[i] = renderSongOffline(projects[i], {}, SR, { master: false });
    }
  };

  const chunks16 = [];                 // { L: Int16Array, R: Int16Array }
  const chunksF = keepPcm ? [] : null; // Float32 copies for the WAV
  let written = 0;
  let pendL = null, pendR = null;      // unfinalised audio (≤ 1 section + overlap)
  let sumPow = 0, sumN = 0, peak = 0;

  const emit = (L, R, count) => {
    if (count <= 0 || written >= totalSamples) return;
    const take = Math.min(count, totalSamples - written);
    const cL = new Int16Array(take), cR = new Int16Array(take);
    for (let i = 0; i < take; i++) {
      const a = Math.max(-1, Math.min(1, L[i])), b = Math.max(-1, Math.min(1, R[i]));
      cL[i] = a < 0 ? Math.round(a * 0x8000) : Math.round(a * 0x7FFF);
      cR[i] = b < 0 ? Math.round(b * 0x8000) : Math.round(b * 0x7FFF);
    }
    chunks16.push({ L: cL, R: cR });
    if (chunksF) chunksF.push({ L: L.slice(0, take), R: R.slice(0, take) });
    written += take;
  };

  const mixIn = (bufL, bufR, secLen) => {
    if (!pendL) {
      pendL = bufL.slice(0, secLen); pendR = bufR.slice(0, secLen);
      return;
    }
    // Equal-power crossfade: this section's first XF samples blend over
    // the previous section's last XF samples — bar-aligned, click-free.
    for (let j = 0; j < XF; j++) {
      const th = (j / XF) * Math.PI / 2;
      const fo = Math.cos(th), fi = Math.sin(th);
      const at = pendL.length - XF + j;
      pendL[at] = pendL[at] * fo + bufL[j] * fi;
      pendR[at] = pendR[at] * fo + bufR[j] * fi;
    }
    emit(pendL, pendR, pendL.length - XF);
    const nL = new Float32Array(secLen), nR = new Float32Array(secLen);
    nL.set(pendL.subarray(pendL.length - XF), 0); nR.set(pendR.subarray(pendR.length - XF), 0);
    nL.set(bufL.subarray(XF, secLen), XF); nR.set(bufR.subarray(XF, secLen), XF);
    pendL = nL; pendR = nR;
  };

  onProgress(1, 'Loading the instruments and starting your score…');
  for (let i = 0; i < n; i++) {
    if (token.cancelled) throw new Error('cancelled');
    pump();
    const buf = await promises[i];
    promises[i] = null;
    consumed++;
    const chans = [buf.getChannelData(0), buf.getChannelData(1)];
    const lufs = C.measureLoudness(chans, SR);
    if (isFinite(lufs)) {
      sumPow += Math.pow(10, (lufs + 0.691) / 10) * chans[0].length;
      sumN += chans[0].length;
    }
    for (const ch of chans) {
      const st = C.pcmStats(ch);
      if (st.peak > peak) peak = st.peak;
    }
    mixIn(chans[0], chans[1], barSamples(plan.sections[i].bars));
    onProgress(Math.round(((i + 1) / n) * 96), 'Building your score — part ' + (i + 1) + ' of ' + n + '…');
    await new Promise(r => setTimeout(r, 0));
  }
  // Final fade-out, then flush whatever is still pending.
  if (pendL) {
    const fade = Math.min(pendL.length, Math.round(0.6 * SR));
    for (let j = 0; j < fade; j++) {
      const f = 1 - j / fade;
      pendL[pendL.length - fade + j] *= f;
      pendR[pendR.length - fade + j] *= f;
    }
    emit(pendL, pendR, pendL.length);
  }
  if (written < totalSamples) { // rounding guard: pad to the exact length
    const pad = new Float32Array(totalSamples - written);
    emit(pad, pad, pad.length);
  }

  /* Mastering: one constant gain for the whole piece → about -14 LUFS,
     peak kept under -1 dBFS, applied to the stored 16-bit chunks. */
  let gain = 1;
  if (sumN > 0 && sumPow > 0) {
    const lufs = -0.691 + 10 * Math.log10(sumPow / sumN);
    gain = Math.pow(10, (-14 - lufs) / 20);
    if (peak > 0) gain = Math.min(gain, 0.89 / peak);
  }
  if (gain !== 1) {
    for (const c of chunks16) {
      if (token.cancelled) throw new Error('cancelled');
      for (let i = 0; i < c.L.length; i++) {
        c.L[i] = Math.max(-32768, Math.min(32767, Math.round(c.L[i] * gain)));
        c.R[i] = Math.max(-32768, Math.min(32767, Math.round(c.R[i] * gain)));
      }
      await new Promise(r => setTimeout(r, 0));
    }
    if (chunksF) for (const c of chunksF) {
      for (let i = 0; i < c.L.length; i++) { c.L[i] *= gain; c.R[i] *= gain; }
    }
  }

  /* Encode — in slices, yielding to the page between them so the tab
     stays alive and Cancel keeps working even on a 30-minute score. */
  onProgress(97, 'Packing your score into one MP3 file…');
  const lame = await loadLame();
  const enc = new lame.Mp3Encoder(2, SR, MP3_KBPS);
  const mp3Parts = [];
  const totalChunks = chunks16.length;
  for (let ci = 0; ci < totalChunks; ci++) {
    if (token.cancelled) throw new Error('cancelled');
    const c = chunks16[ci];
    for (let off = 0; off < c.L.length; off += 65536) {
      const d = enc.encodeBuffer(c.L.subarray(off, off + 65536), c.R.subarray(off, off + 65536));
      if (d.length) mp3Parts.push(new Uint8Array(d));
    }
    if (ci % 4 === 3) {
      onProgress(97 + Math.round(((ci + 1) / totalChunks) * 3), 'Packing your score into one MP3 file…');
      await new Promise(r => setTimeout(r, 0));
    }
  }
  const tail = enc.flush();
  if (tail.length) mp3Parts.push(new Uint8Array(tail));
  const mp3Blob = new Blob(mp3Parts, { type: 'audio/mpeg' });
  let wavBytes = null;
  if (chunksF) {
    const L = new Float32Array(totalSamples), R = new Float32Array(totalSamples);
    let off = 0;
    for (const c of chunksF) { L.set(c.L, off); R.set(c.R, off); off += c.L.length; }
    wavBytes = C.encodeWav([L, R], SR);
  }
  onProgress(100, '');
  return { mp3Blob, wavBytes };
}

/* ---------------- UI ---------------- */

function setStatus(msg) { const s = $('scStatus'); if (s) s.textContent = msg || ''; }
function setResultStatus(msg) { const s = $('scResultStatus'); if (s) s.textContent = msg || ''; }

function fmtDur(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}
function durLabel(sec) {
  return sec % 60 === 0 ? (sec / 60) + 'min' : Math.floor(sec / 60) + 'min' + (sec % 60) + 's';
}

function readLength() {
  let mins = parseInt(($('scMin').value || '0'), 10);
  let secs = parseInt(($('scSec').value || '0'), 10);
  if (!isFinite(mins) || mins < 0) mins = 0;
  if (!isFinite(secs) || secs < 0) secs = 0;
  if (secs > 59) { mins += Math.floor(secs / 60); secs = secs % 60; }
  let total = mins * 60 + secs;
  if (total < 60) { total = 60; }
  if (total > 1800) { total = 1800; }
  $('scMin').value = Math.floor(total / 60);
  $('scSec').value = total % 60;
  return total;
}

async function generate() {
  if (rendering) return;
  const text = ($('scText').value || '').trim();
  const genre = selGenre || detectScoreGenre(text) || 'cinematic';
  const total = readLength();
  const composed = composeScore({
    text, genre, minutes: Math.floor(total / 60), seconds: total % 60, arc: selArc,
  });
  const { meta, plan } = composed;

  const token = { cancelled: false };
  rendering = token;
  const btn = $('scGenerate'), wrap = $('scProgressWrap'), fill = $('scProgressFill'), bar = $('scProgress');
  btn.disabled = true;
  $('scResult').hidden = true;
  wrap.hidden = false;
  setStatus('Composing one continuous ' + meta.genreLabel.toLowerCase() + ' score in ' + meta.keyName + '…');
  const started = Date.now();
  try {
    const { mp3Blob, wavBytes } = await renderScore(composed, token, (pct, msg) => {
      fill.style.width = pct + '%';
      bar.setAttribute('aria-valuenow', String(pct));
      if (msg) setStatus(msg);
    });
    if (cur) {
      if (cur.mp3Url) URL.revokeObjectURL(cur.mp3Url);
      if (cur.wavUrl) URL.revokeObjectURL(cur.wavUrl);
    }
    const mp3Url = URL.createObjectURL(mp3Blob);
    const wavUrl = wavBytes ? URL.createObjectURL(new Blob([wavBytes], { type: 'audio/wav' })) : null;
    const fileBase = 'soundmint-' + meta.genre + '-score-' + durLabel(meta.durationSec);
    cur = { meta, plan, mp3Url, wavUrl, wavBytes, fileBase };
    const ab = await mp3Blob.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let fnv = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i += 7) { fnv ^= bytes[i]; fnv = Math.imul(fnv, 0x01000193) >>> 0; }
    window.__score = { meta, plan, mp3Len: bytes.length, mp3Fnv: fnv, renderSecs: (Date.now() - started) / 1000 };
    showResult();
    setResultStatus('Your score is ready — press play. The player above is the exact MP3 file the download saves.');
  } catch (err) {
    if (err && err.message === 'cancelled') setStatus('Score cancelled — nothing was saved. Change anything you like and press the button again.');
    else setStatus('Something went wrong while building the score on this device: ' + (err && err.message ? err.message : err));
  } finally {
    rendering = null;
    btn.disabled = false;
    wrap.hidden = true;
    fill.style.width = '0%';
  }
}

function showResult() {
  const { meta, plan } = cur;
  const res = $('scResult');
  res.hidden = false;
  $('scAudio').src = cur.mp3Url;
  $('scTitle').textContent = meta.title + ' — ' + fmtDur(meta.durationSec);
  const facts = [
    meta.keyName, Math.round(meta.renderBpm) + ' BPM', fmtDur(meta.durationSec) + ' long',
    'one continuous piece — ' + meta.sectionCount + ' sections joined seamlessly',
    'MP3 · ' + MP3_KBPS + ' kbps' + (cur.wavBytes ? ' · WAV too (scores up to 3 minutes get both)' : ''),
  ];
  $('scFacts').textContent = facts.join('  ·  ');
  // The arc, drawn from the plan's real per-section intensities.
  const map = $('scArcMap');
  map.innerHTML = plan.sections.map(s =>
    '<span class="sc-arcbar" style="height:' + Math.max(12, Math.round(s.intensity * 100)) + '%" title="Part ' + (s.index + 1) + '"></span>').join('');
  $('scDlWav').hidden = !cur.wavBytes;
  $('scWavNote').hidden = !!cur.wavBytes;
  res.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function download(url, filename) {
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
}

function init() {
  // Genre chips: single-select; tapping the lit chip clears it.
  const gbox = $('scGenres');
  if (gbox) gbox.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    const val = b.getAttribute('data-val');
    selGenre = selGenre === val ? null : val;
    for (const x of gbox.querySelectorAll('button[data-val]')) {
      const on = x.getAttribute('data-val') === selGenre;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  });
  // Arc segmented control.
  const abox = $('scArc');
  if (abox) abox.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    selArc = b.getAttribute('data-val');
    for (const x of abox.querySelectorAll('button[data-val]')) {
      const on = x.getAttribute('data-val') === selArc;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  });
  // Quick lengths.
  const q = $('scQuick');
  if (q) q.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-min]');
    if (!b) return;
    $('scMin').value = b.getAttribute('data-min');
    $('scSec').value = 0;
  });
  const ex = $('scExamples');
  if (ex) ex.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-text]');
    if (!b) return;
    $('scText').value = b.getAttribute('data-text');
    $('scText').focus();
    setStatus('Example loaded — set your length, then press Make my score.');
  });
  $('scGenerate').addEventListener('click', generate);
  $('scCancel').addEventListener('click', () => { if (rendering) rendering.cancelled = true; });
  $('scDlMp3').addEventListener('click', () => {
    if (!cur) return;
    download(cur.mp3Url, cur.fileBase + '.mp3');
    setResultStatus('MP3 downloaded — one file, the full ' + fmtDur(cur.meta.durationSec) + ', ready to drop under your video.');
  });
  $('scDlWav').addEventListener('click', () => {
    if (!cur || !cur.wavUrl) return;
    download(cur.wavUrl, cur.fileBase + '.wav');
    setResultStatus('WAV downloaded — the same score, uncompressed.');
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
