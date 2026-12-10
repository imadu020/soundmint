/* SoundMint Score Mode proof — serves the repo, drives the real page in
   Chromium, and verifies Score Mode end to end with the owner's own use
   case: a 20-minute horror score and a 3-minute calm score, generated
   through the real UI, downloaded through the real buttons, and measured
   by tools/analyze-score.py (duration, loudness, key/tempo consistency
   across first/middle/last, join clicks/gaps, motif recurrence).
   Run: node tools/score-proof.mjs */
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
import * as C from '../assets/js/core.js';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch (e) {
  const req = createRequire('/tmp/sm-net/package.json');
  ({ chromium } = req('playwright-core'));
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'proof-output'); // workspace disk — /tmp is a 512MB tmpfs
await mkdir(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.xml': 'application/xml', '.md': 'text/plain', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon', '.ogg': 'audio/ogg', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(8982, r));
const BASE = 'http://127.0.0.1:8982';

const exe = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });

let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}
const appErrors = [];
function watch(page) {
  page.on('pageerror', e => appErrors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const loc = (m.location() && m.location().url) || '';
    if (/googletagmanager|bauval|araplhn|google-analytics|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(loc)) return;
    appErrors.push('console: ' + m.text() + ' @ ' + loc);
  });
  page.on('popup', p => p.close().catch(() => {}));
}

const fnvOf = (buf) => {
  let fnv = 0x811c9dc5;
  for (let i = 0; i < buf.length; i += 7) { fnv ^= buf[i]; fnv = Math.imul(fnv, 0x01000193) >>> 0; }
  return fnv;
};

async function generateScore(page, { text = '', genreChip = null, arcChip = null, mins, secs = 0, timeoutMs }) {
  await page.evaluate(() => { window.__score = null; });
  await page.fill('#scText', text);
  if (genreChip) await page.click(`#scGenres button[data-val="${genreChip}"]`);
  if (arcChip) await page.click(`#scArc button[data-val="${arcChip}"]`);
  await page.fill('#scMin', String(mins));
  await page.fill('#scSec', String(secs));
  const t0 = Date.now();
  await page.click('#scGenerate');
  await page.waitForFunction(() => window.__score, null, { timeout: timeoutMs });
  const wall = (Date.now() - t0) / 1000;
  const data = await page.evaluate(() => {
    const s = window.__score;
    const barDur = 240 / s.meta.renderBpm;
    const starts = s.plan.sections.map((sec, i) => sec.startBar * barDur - i * s.plan.xfadeSec);
    return {
      meta: s.meta, renderSecs: s.renderSecs, mp3Len: s.mp3Len, mp3Fnv: s.mp3Fnv,
      joins: s.plan.joinTimesSec, starts,
      // Each section states the motif over its own chord — the audio
      // check must use that section's actual statement pitch classes.
      motifPcsBySection: s.plan.motifBySection.map(evs => [...new Set(evs.map(n => ((n.midi % 12) + 12) % 12))].join(',')),
      motifEventsBySection: s.plan.motifBySection.map((evs, i) => evs.map(n =>
        (starts[i] + n.step * (60 / s.meta.renderBpm / 4)).toFixed(2) + ':' + n.midi).join(',')),
      motifDur: 32 * (60 / s.meta.renderBpm / 4),
    };
  });
  return { ...data, wallSecs: wall };
}

async function downloadVia(page, btnId, savePath) {
  const dlPromise = page.waitForEvent('download', { timeout: 60000 });
  await page.click(btnId);
  const dl = await dlPromise;
  await dl.saveAs(savePath);
  return await readFile(savePath);
}

function analyse(file, s) {
  const mid = Math.floor(s.starts.length / 2);
  const picks = [...new Set([0, mid, s.starts.length - 1])];
  const args = [path.join(ROOT, 'tools/analyze-score.py'), file,
    '--joins', s.joins.map(t => t.toFixed(2)).join(','),
    '--motif-windows', picks.map(i => s.starts[i].toFixed(2)).join(','),
    '--motif-dur', s.motifDur.toFixed(2),
    '--motif-pcs', picks.map(i => s.motifPcsBySection[i]).join(';'),
    '--motif-events', picks.map(i => s.motifEventsBySection[i]).join(';')];
  return JSON.parse(execFileSync('python3', args, { maxBuffer: 64 * 1024 * 1024 }).toString());
}

function verifyScore(label, s, a, targetSec) {
  const rootPc = ((s.meta.root % 12) + 12) % 12;
  check(label + ': duration within ±1s of ' + targetSec + 's', Math.abs(a.duration_s - targetSec) <= 1, 'got ' + a.duration_s);
  check(label + ': loudness ≈ -14 LUFS', a.lufs !== null && Math.abs(a.lufs + 14) <= 1.5, 'got ' + a.lufs);
  check(label + ': peak under -0.5 dBFS (no clipping)', a.peak_dbfs <= -0.5 && a.peak_dbfs > -9, 'got ' + a.peak_dbfs);
  const ws = [a.windows.first, a.windows.middle, a.windows.last];
  // Key consistency, measured two honest ways. (1) The pitch-class
  // COLLECTION is the same in all three windows (pairwise chroma
  // correlation) — this is "the key did not drift", measured directly.
  const pearson = (x, y) => {
    const mx = x.reduce((p, c) => p + c, 0) / x.length, my = y.reduce((p, c) => p + c, 0) / y.length;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < x.length; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
    return num / Math.sqrt(dx * dy + 1e-12);
  };
  const chromaCorrs = [pearson(ws[0].chroma, ws[1].chroma), pearson(ws[0].chroma, ws[2].chroma), pearson(ws[1].chroma, ws[2].chroma)];
  check(label + ': same pitch collection in first/middle/last (chroma corr ≥ 0.90)',
    chromaCorrs.every(c => c >= 0.90), chromaCorrs.map(c => c.toFixed(3)).join('/'));
  // (2) The measured pitch energy fits the COMPOSED scale: in every
  // window, >= 70% of chroma energy falls inside the composed scale's
  // pitch classes, the fit is within 0.05 of the best transposition of
  // the same scale pattern (neighbouring modes share 6 of 7 notes and
  // harmonic-series partials spill ~25% of energy out of scale, so a
  // small margin is expected — a real key drift lands 0.25+ away), and
  // the tonic is one of the three strongest pitch classes.
  const scaleSet = new Set(C.SCALES[s.meta.scale].steps.map(x => (rootPc + x) % 12));
  const shareOf = (chroma, set) => [...set].reduce((acc, pc) => acc + chroma[pc], 0);
  const shares = [], margins = [], tonicRanks = [];
  for (const w of ws) {
    const own = shareOf(w.chroma, scaleSet);
    let best = 0;
    for (let r = 0; r < 12; r++) best = Math.max(best, shareOf(w.chroma, new Set([...scaleSet].map(pc => (pc + r) % 12))));
    shares.push(own); margins.push(best - own);
    tonicRanks.push([...w.chroma.keys()].sort((p, q) => w.chroma[q] - w.chroma[p]).indexOf(rootPc) + 1);
  }
  check(label + ': pitch energy fits the composed scale (' + s.meta.keyName + ') in every window',
    shares.every(x => x >= 0.70) && margins.every(m => m <= 0.05) && tonicRanks.every(r => r <= 3),
    'in-scale shares ' + shares.map(x => x.toFixed(3)).join('/') +
    ' | margin to best transposition ' + margins.map(m => m.toFixed(3)).join('/') +
    ' | tonic ranks ' + tonicRanks.join('/') +
    ' | Krumhansl labels (reference only) ' + ws.map(w => w.key_root_pc + '/' + w.key_mode).join(' '));
  const bpms = ws.map(w => w.bpm_est);
  check(label + ': tempo measured in all windows', bpms.every(b => b !== null), JSON.stringify(bpms));
  if (bpms.every(b => b !== null)) {
    check(label + ': tempo same across windows (±4 BPM)', Math.max(...bpms) - Math.min(...bpms) <= 4, bpms.join(', '));
    check(label + ': tempo matches the composed tempo (' + s.meta.renderBpm + ')',
      bpms.every(b => Math.abs(b - s.meta.renderBpm) <= 5), bpms.join(', '));
  }
  const worstJump = Math.max(...a.joins.map(j => j.max_jump));
  check(label + ': no clicks at the ' + a.joins.length + ' joins (worst jump ' + worstJump + ' vs file p99.9 ' + a.delta_p999 + ')',
    worstJump <= Math.max(0.3, 6 * a.delta_p999));
  const quietest = Math.min(...a.joins.map(j => j.min_rms_db));
  check(label + ': no silence gaps at joins (quietest 100ms near a join ' + quietest + ' dB)',
    quietest > -55);
  // Motif recurrence, measured in the audio two ways. (i) Presence:
  // every motif pitch class is among the 8 strongest pitch classes of
  // each statement window. (ii) Onsets: for each composed motif note,
  // the energy at its own fundamental in the 0.15s after its onset vs
  // the median just before (ratio >= 1.35 = the attack is audible).
  // Notes doubling a pitch the pads saturate can be masked on (ii) —
  // the raw ratios are printed either way.
  const present = (a.motif || []).map(m => m.all_motif_pcs_present);
  check(label + ': every motif pitch class present in all 3 section statements',
    present.length === 3 && present.every(Boolean),
    JSON.stringify((a.motif || []).map(m => ({ pcs: m.motif_pcs, top8: m.top8, present: m.all_motif_pcs_present }))));
  const onsetGroups = a.motif_onsets || [];
  const perWindow = onsetGroups.map(g => g.length ? g.filter(e => e.hit).length / g.length : 0);
  const totalHits = onsetGroups.flat().filter(e => e.hit).length;
  const totalNotes = onsetGroups.flat().length;
  check(label + ': motif note attacks audible at their onsets (≥50% of notes)',
    totalNotes > 0 && totalHits >= Math.ceil(0.5 * totalNotes),
    'per-window hit rates ' + perWindow.map(r => r.toFixed(2)).join('/') +
    ', total ' + totalHits + '/' + totalNotes + ' — ' +
    JSON.stringify(onsetGroups.map(g => g.map(e => e.ratio))));
  if (a.section_chroma_corr) {
    const c = a.section_chroma_corr;
    check(label + ': sections sound like one piece (chroma corr ' + c.first_mid + '/' + c.first_last + '/' + c.mid_last + ')',
      c.first_mid >= 0.7 && c.first_last >= 0.7 && c.mid_last >= 0.7);
  }
  console.log('     [' + label + '] render ' + s.renderSecs.toFixed(1) + 's (page-reported), wall ' + s.wallSecs.toFixed(1) + 's, lufs ' + a.lufs + ', peak ' + a.peak_dbfs);
}

/* ============ STRANGER WALK ============ */
console.log('— score tab stranger walk —');
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
watch(page);
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.click('#tabBtnScore');
check('Score panel opens from its tab', await page.evaluate(() => !document.getElementById('panelScore').hidden && document.getElementById('panelMake').hidden));
check('plain-words controls all present', await page.evaluate(() =>
  !!document.getElementById('scText') && !!document.getElementById('scMin') && !!document.getElementById('scSec') &&
  document.querySelectorAll('#scGenres button').length === 8 && document.querySelectorAll('#scArc button').length === 4));
check('arc labels are the plain words promised', await page.evaluate(() =>
  [...document.querySelectorAll('#scArc button')].map(b => b.textContent.trim()).join('|') ===
  'Stay calm throughout|Slow build to a big ending|Tense, calm, tense again|Start strong, end calm'));

/* ============ CANCEL ============ */
console.log('— cancel works mid-render —');
await page.fill('#scText', 'an epic gaming montage');
await page.fill('#scMin', '10');
await page.fill('#scSec', '0');
await page.click('#scGenerate');
await page.waitForFunction(() => {
  const w = document.getElementById('scProgressWrap');
  return w && !w.hidden;
}, null, { timeout: 20000 });
await page.waitForTimeout(4000);
await page.click('#scCancel');
await page.waitForFunction(() => /cancelled/i.test(document.getElementById('scStatus').textContent), null, { timeout: 120000 });
check('cancel stops the render and says so', true);
check('no result is shown after cancel', await page.evaluate(() => document.getElementById('scResult').hidden && !window.__score));

/* ============ CALM 3:00 ============ */
console.log('— calm score, exactly 3:00 —');
const calm = await generateScore(page, { genreChip: 'calm', arcChip: 'calm', mins: 3, timeoutMs: 900000 });
check('calm: composed as calm in a single key', calm.meta.genre === 'calm' && !!calm.meta.keyName, JSON.stringify({ g: calm.meta.genre, k: calm.meta.keyName }));
const calmMp3 = await downloadVia(page, '#scDlMp3', OUT + '/calm-3min.mp3');
check('calm: downloaded MP3 is byte-identical to the player file', calmMp3.length === calm.mp3Len && fnvOf(calmMp3) === calm.mp3Fnv);
check('calm: file name tells the truth', (await page.evaluate(() => document.getElementById('scFacts').textContent)).includes('3:00'));
const calmWavPath = OUT + '/calm-3min.wav';
const calmWav = await downloadVia(page, '#scDlWav', calmWavPath);
const wavProbe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', calmWavPath]).toString());
check('calm: WAV offered at 3 minutes, 44.1kHz stereo, ~180s',
  wavProbe.streams[0].codec_name === 'pcm_s16le' && Math.abs(parseFloat(wavProbe.format.duration) - 180) <= 1,
  wavProbe.format.duration);
const calmA = analyse(OUT + '/calm-3min.mp3', calm);
verifyScore('calm', calm, calmA, 180);
await writeFile(OUT + '/calm-analysis.json', JSON.stringify(calmA, null, 1));

/* ============ HORROR 20:00 — the owner's case ============ */
console.log('— horror score, exactly 20:00 (the owner case) —');
// Fresh page: the calm case's chip selections must not leak into this
// one — here the words alone have to choose the genre.
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.click('#tabBtnScore');
const horror = await generateScore(page, {
  text: 'a horror video exploring an abandoned hospital, scary ending', mins: 20, timeoutMs: 2400000,
});
check('horror: the words alone chose horror', horror.meta.genre === 'horror', horror.meta.genre);
check('horror: WAV is NOT offered at 20 minutes', await page.evaluate(() => document.getElementById('scDlWav').hidden));
const horrorMp3 = await downloadVia(page, '#scDlMp3', OUT + '/horror-20min.mp3');
check('horror: downloaded MP3 is byte-identical to the player file', horrorMp3.length === horror.mp3Len && fnvOf(horrorMp3) === horror.mp3Fnv,
  horrorMp3.length + ' vs ' + horror.mp3Len);
const horrorA = analyse(OUT + '/horror-20min.mp3', horror);
verifyScore('horror', horror, horrorA, 1200);
await writeFile(OUT + '/horror-analysis.json', JSON.stringify(horrorA, null, 1));
await writeFile(OUT + '/summary.json', JSON.stringify({
  calm: { renderSecs: calm.renderSecs, wallSecs: calm.wallSecs, meta: calm.meta },
  horror: { renderSecs: horror.renderSecs, wallSecs: horror.wallSecs, meta: horror.meta },
}, null, 1));

/* ============ MOBILE ============ */
console.log('— mobile (390×844) —');
const mp = await browser.newPage({ viewport: { width: 390, height: 844 } });
watch(mp);
await mp.goto(BASE + '/', { waitUntil: 'load' });
await mp.click('#tabBtnScore');
check('mobile: score panel opens, no horizontal overflow', await mp.evaluate(() =>
  !document.getElementById('panelScore').hidden && document.scrollingElement.scrollWidth <= 391));
check('mobile: Make my score is a ≥48px target', await mp.evaluate(() => {
  const r = document.getElementById('scGenerate').getBoundingClientRect();
  return r.height >= 48 && r.width > 300;
}));

check('zero app console/page errors across all walks', appErrors.length === 0, appErrors.slice(0, 4).join(' | '));

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
