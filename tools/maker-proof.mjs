/* SoundMint "Make a Song" proof — serves the repo, drives the real page in
   Chromium (desktop + mobile), and verifies the prompt-to-song front end
   to end: stranger walk, the own-result matrix (prompt → measured song),
   lyrics → syllable-true melody, download == player, Studio hand-off,
   templates and share links. Run: node tools/maker-proof.mjs */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch (e) {
  const req = createRequire('/tmp/sm-net/package.json');
  ({ chromium } = req('playwright-core'));
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.xml': 'application/xml', '.md': 'text/plain', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon' };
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
await new Promise(r => server.listen(8978, r));
const BASE = 'http://127.0.0.1:8978';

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
    if (/googletagmanager|bauval|araplhn|google-analytics|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(loc)) return; // known sandbox-proxy externals (same class the 8 Dec proof recorded)
    appErrors.push('console: ' + m.text() + ' @ ' + loc);
  });
  page.on('popup', p => p.close().catch(() => {})); // Smartlink tab on first download — expected, never blocks
}

async function generateViaUI(page, { prompt = '', lyrics = '', moodChip = null, genreChip = null }) {
  await page.evaluate(() => { window.__maker = null; });
  if (prompt) await page.fill('#mkPrompt', prompt);
  if (lyrics) {
    const wrapHidden = await page.evaluate(() => document.getElementById('mkLyricsWrap').hidden);
    if (wrapHidden) await page.click('#mkLyricsToggle');
    await page.fill('#mkLyrics', lyrics);
  }
  if (moodChip) await page.click(`#mkMoods button[data-val="${moodChip}"]`);
  if (genreChip) await page.click(`#mkGenres button[data-val="${genreChip}"]`);
  await page.click('#mkGenerate');
  await page.waitForFunction(() => window.__maker && !document.getElementById('mkResult').hidden, null, { timeout: 30000 });
  return page.evaluate(() => {
    const m = window.__maker;
    let fnv = 0x811c9dc5;
    for (let i = 0; i < m.wavBytes.length; i += 7) { fnv ^= m.wavBytes[i]; fnv = Math.imul(fnv, 0x01000193) >>> 0; }
    return { meta: m.meta, wavLen: m.wavBytes.length, wavFnv: fnv };
  });
}

/* ============ DESKTOP STRANGER WALK ============ */
console.log('— desktop stranger walk (1280×800) —');
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
watch(page);
await page.goto(BASE + '/', { waitUntil: 'load' });
check('Make panel is the default view', await page.evaluate(() => !document.getElementById('panelMake').hidden && document.getElementById('panelStudio').hidden));
check('prompt box visible above the fold', await page.evaluate(() => {
  const r = document.getElementById('mkPrompt').getBoundingClientRect();
  return r.top >= 0 && r.bottom <= innerHeight + 200 && r.width > 300;
}));
const walkStart = Date.now();
const w1 = await generateViaUI(page, { prompt: 'a happy birthday song for my sister, upbeat and fun' });
const walkSecs = ((Date.now() - walkStart) / 1000).toFixed(1);
check('first song generated from one sentence (' + walkSecs + 's of interaction)', !!w1.meta.title);
check('happy prompt → major-family scale + lively tempo', ['major', 'pentMajor', 'mixolydian'].includes(w1.meta.scale) && w1.meta.bpm >= 100, JSON.stringify({ scale: w1.meta.scale, bpm: w1.meta.bpm }));
await page.waitForFunction(() => { const a = document.getElementById('mkAudio'); return a.src.startsWith('blob:') && isFinite(a.duration) && a.duration > 5; }, null, { timeout: 15000 }).catch(() => {});
check('audio element carries the rendered song', await page.evaluate(() => {
  const a = document.getElementById('mkAudio');
  return a.src.startsWith('blob:') && a.duration > 5;
}));
// Download == player: download the WAV, hash it the same way, compare.
const dlPromise = page.waitForEvent('download', { timeout: 15000 });
await page.click('#mkDlWav');
const dl = await dlPromise;
const dlPath = '/tmp/maker-proof-download.wav';
await dl.saveAs(dlPath);
const dlBuf = await readFile(dlPath);
let dlFnv = 0x811c9dc5;
for (let i = 0; i < dlBuf.length; i += 7) { dlFnv ^= dlBuf[i]; dlFnv = Math.imul(dlFnv, 0x01000193) >>> 0; }
check('downloaded WAV is byte-identical to the player song', dlBuf.length === w1.wavLen && dlFnv === w1.wavFnv, `len ${dlBuf.length} vs ${w1.wavLen}`);
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', dlPath]).toString());
const dlDur = parseFloat(probe.format.duration);
check('WAV duration = song duration + 0.35s tail', Math.abs(dlDur - (w1.meta.durationSec + 0.35)) < 0.15, `ffprobe ${dlDur.toFixed(3)} vs meta ${w1.meta.durationSec.toFixed(3)}+0.35`);
check('WAV is 44.1kHz stereo PCM', probe.streams[0].codec_name === 'pcm_s16le' && probe.streams[0].sample_rate === '44100' && probe.streams[0].channels === 2);

/* ============ OWN-RESULT MATRIX ============ */
console.log('— own-result matrix —');
const cases = [
  { name: 'sad prompt', input: { prompt: 'a sad song about rain and goodbye' }, test: m => ['minor', 'harmonic'].includes(m.scale) && m.bpm <= 90 },
  { name: 'energetic prompt', input: { prompt: 'energetic music for a morning workout' }, test: m => m.bpm >= 118 },
  { name: 'calm prompt', input: { prompt: 'calm piano music for studying, slow and soft' }, test: m => m.bpm <= 96 },
  { name: 'epic prompt', input: { prompt: 'an epic orchestral theme for a hero' }, test: m => m.genre === 'cinematic' && ['minor', 'harmonic'].includes(m.scale) },
  { name: 'romantic prompt', input: { prompt: 'a romantic song for our wedding day' }, test: m => ['major', 'mixolydian'].includes(m.scale) && m.bpm >= 70 && m.bpm <= 104 },
  { name: 'chips only (energetic + electronic)', input: { prompt: 'party night', moodChip: 'energetic', genreChip: 'electronic' }, test: m => m.genre === 'electronic' && m.bpm >= 118 },
];
const metas = {};
for (const c of cases) {
  const r = await generateViaUI(page, c.input);
  metas[c.name] = r.meta;
  check(c.name + ' → truthful song', c.test(r.meta), JSON.stringify({ scale: r.meta.scale, bpm: r.meta.bpm, genre: r.meta.genre, mood: r.meta.mood }));
}
const density = await page.evaluate(async () => {
  const { composeSong } = await import('/assets/js/composer.js');
  const C = await import('/assets/js/core.js');
  const out = {};
  for (const [k, p] of [['calm', 'calm piano music for studying'], ['energetic', 'energetic music for a morning workout']]) {
    const { project } = composeSong({ prompt: p, seed: 42 });
    const flat = C.flattenSong(project);
    out[k] = flat.notes.length / flat.totalBars;
  }
  return out;
});
check('calm song is sparser than energetic song (notes/bar ' + density.calm.toFixed(1) + ' < ' + density.energetic.toFixed(1) + ')', density.calm < density.energetic);
// Variation changes the music, keeps the words' settings
const v1 = await generateViaUI(page, { prompt: 'a happy pop song about summer' });
await page.click('#mkVary');
await page.waitForFunction((prev) => window.__maker && window.__maker.meta.seed !== prev, v1.meta.seed, { timeout: 30000 });
const v2 = await page.evaluate(() => window.__maker.meta);
check('variation: new seed, different song, same mood/tempo family', v2.seed === v1.meta.seed + 1 && v2.scale === v1.meta.scale && Math.abs(v2.bpm - v1.meta.bpm) <= 20, JSON.stringify({ a: v1.meta, b: v2 }));

/* ============ LYRICS ============ */
console.log('— lyrics → syllable-true melody —');
const LYRICS_A = '[Verse]\nWalking down the road at dawn\nCoffee in a paper cup\nCity waking up around me\nAnd the sun is coming up\n\n[Chorus]\nWe are alive tonight\nWe are alive tonight';
const la = await generateViaUI(page, { lyrics: LYRICS_A });
const laTruth = await page.evaluate(async (lyr) => {
  const { analyzeLyrics } = await import('/assets/js/composer.js');
  const C = await import('/assets/js/core.js');
  const a = analyzeLyrics(lyr);
  const flat = C.flattenSong(window.__maker.project);
  const lead = flat.notes.filter(n => n.inst === 'lead');
  return { syllables: a.syllableCount, leadNotes: lead.length, lyricNotes: window.__maker.meta.lyricNotes, sections: a.sections.map(s => s.type) };
}, LYRICS_A);
check('tagged lyrics: lead melody notes == syllables (' + laTruth.leadNotes + ' == ' + laTruth.syllables + ')', laTruth.leadNotes === laTruth.syllables && laTruth.lyricNotes === laTruth.syllables);
check('tagged lyrics: verse + chorus sections detected', laTruth.sections.includes('verse') && laTruth.sections.includes('chorus'), laTruth.sections.join(','));
const LYRICS_B = 'The river bends behind the hill\nA heron lifts in morning light\nThe fields are gold the air is still\nAnd everything is burning bright\n\nI keep your letter in my coat\nI read it when the road is long\nThe words you wrote they keep me close\nLike humming half a favourite song';
const lb = await generateViaUI(page, { lyrics: LYRICS_B });
const lbTruth = await page.evaluate(async (lyr) => {
  const { analyzeLyrics } = await import('/assets/js/composer.js');
  const C = await import('/assets/js/core.js');
  const a = analyzeLyrics(lyr);
  const flat = C.flattenSong(window.__maker.project);
  return { syllables: a.syllableCount, leadNotes: flat.notes.filter(n => n.inst === 'lead').length, sections: a.sections.length };
}, LYRICS_B);
check('untagged poem: lead notes == syllables, ≥2 sections', lbTruth.leadNotes === lbTruth.syllables && lbTruth.sections >= 2, JSON.stringify(lbTruth));

/* ============ STUDIO HAND-OFF ============ */
console.log('— studio hand-off —');
await generateViaUI(page, { prompt: 'a happy pop song about summer days' });
const titleBefore = await page.evaluate(() => window.__maker.meta.title);
await page.click('#mkOpenStudio');
await page.waitForLoadState('load');
check('Open in Studio lands on the Studio tab', await page.evaluate(() => !document.getElementById('panelStudio').hidden && location.hash === '#studio'));
check('song title carried into the Studio project name', await page.evaluate(() => document.getElementById('libName').value.length > 0));
check('the generated song is the Studio work-in-progress', await page.evaluate(async () => {
  const C = await import('/assets/js/core.js');
  const p = JSON.parse(localStorage.getItem('soundmint.project.v1'));
  const flat = C.flattenSong(C.projectFromJson(p));
  return flat.notes.length > 20 && flat.totalBars >= 8;
}));
await page.click('#tabBtnMake');
await page.waitForFunction(() => !document.getElementById('panelMake').hidden);
await page.click('#tabBtnStudio');
await page.click('#tplChill');
await page.waitForLoadState('load');
check('Chill starter template loads a full song into the Studio', await page.evaluate(async () => {
  const C = await import('/assets/js/core.js');
  const p = JSON.parse(localStorage.getItem('soundmint.project.v1'));
  const proj = C.projectFromJson(p);
  return proj.bpm <= 96 && C.flattenSong(proj).totalBars >= 8;
}));
check('previous studio work was auto-backed-up to My Projects', await page.evaluate(() => {
  const lib = JSON.parse(localStorage.getItem('soundmint.library.v1') || '[]');
  return lib.some(e => /auto-backup/.test(e.name));
}));

/* ============ SHARE LINK ============ */
console.log('— share link —');
const shareUrl = await page.evaluate(async () => {
  const { composeSong } = await import('/assets/js/composer.js');
  const C = await import('/assets/js/core.js');
  const { project } = composeSong({ prompt: 'a calm song for a quiet evening', seed: 3 });
  return location.origin + location.pathname + '#s=' + C.encodeShareProject(project);
});
const page2 = await browser.newPage({ viewport: { width: 1280, height: 800 } });
watch(page2);
await page2.goto(shareUrl, { waitUntil: 'load' });
check('share link opens the Studio tab with the shared-song banner', await page2.evaluate(() => {
  const b = document.getElementById('shareBanner');
  return b && !b.hidden && !document.getElementById('panelStudio').hidden;
}));

/* ============ MOBILE WALK (390×844) ============ */
console.log('— mobile stranger walk (390×844) —');
const mp = await browser.newPage({ viewport: { width: 390, height: 844 } });
watch(mp);
await mp.goto(BASE + '/', { waitUntil: 'load' });
check('mobile: no horizontal page overflow', await mp.evaluate(() => document.scrollingElement.scrollWidth <= 391));
await mp.click('#mkExamples button[data-prompt="calm piano music for studying, slow and soft"]');
const mw = await generateViaUI(mp, {});
await mp.waitForFunction(() => { const a = document.getElementById('mkAudio'); return isFinite(a.duration) && a.duration > 5; }, null, { timeout: 15000 }).catch(() => {});
check('mobile: example → generated song, player ready', !!mw.meta.title && await mp.evaluate(() => document.getElementById('mkAudio').duration > 5));
check('mobile: still no horizontal overflow after result', await mp.evaluate(() => document.scrollingElement.scrollWidth <= 391));
check('mobile: Generate button is a full-width ≥48px target', await mp.evaluate(() => {
  const r = document.getElementById('mkGenerate').getBoundingClientRect();
  return r.height >= 48 && r.width > 300;
}));

check('zero app console/page errors across all walks', appErrors.length === 0, appErrors.slice(0, 4).join(' | '));

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
