/* SoundMint headless proof — serves the repo, boots the real app in
   Chromium, exercises Play/Stop, then renders a known song with the app's
   own engine (renderSongOffline), encodes WAV with core.js, and verifies
   the file with ffprobe + volumedetect.
   Needs playwright-core (repo-external) and a local Chromium build.
   Run: node tools/render-proof.mjs */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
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
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.xml': 'application/xml', '.md': 'text/plain' };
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
await new Promise(r => server.listen(8977, r));

const exe = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? ' — ' + extra : '')); ok ? pass++ : fail++; };

/* The Studio now lives behind the Studio tab; /#studio boots straight
   into it (maker.js hash routing), which is what this proof exercises. */
await page.goto('http://127.0.0.1:8977/#studio', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);

check('boot: drum grid rendered', await page.locator('#drumGrid > div').count() > 100);
check('boot: piano roll rendered', await page.locator('#pianoRoll > div').count() > 400);
check('boot: pattern tab rendered', await page.locator('#patTabs .pat-tab').count() >= 1);
check('boot: loop library rendered', await page.locator('#loopLib .item').count() === 6);
check('boot: no page errors on load', errors.length === 0, errors.join(' | '));

/* Exercise the live scheduler: Play, let it run, Stop. At 112 BPM the
   playhead reaches ~step 11 (1.47 s in) after 1.6 s of wall time. */
await page.click('#btnPlay');
await page.waitForTimeout(1600);
const pos = await page.textContent('#posReadout');
check('transport: playhead advanced', /Bar 1 · 0:01/.test(pos), pos.trim());
await page.click('#btnStop');
await page.waitForTimeout(250);
check('transport: no errors during play/stop', errors.length === 0, errors.join(' | '));

/* Render the app's real first-run starter project with its own engine.
   Phase 2 starter truth (core.js makeProject): BPM 112, swing 0, one
   16-step pattern (starter drums + melody) repeated 4x in the song chain
   = 64 steps. Expected render length, from the app's own timing math:
   stepsDuration(64, 112, 0) = 64 x (60/112/4) = 8.571 s, plus the 0.35 s
   tail renderSongOffline adds = 8.921 s. */
const EXPECTED_DUR = 64 * (60 / 112 / 4) + 0.35; // 8.921 s
const proof = await page.evaluate(async () => {
  const C = await import('/assets/js/core.js');
  const A = await import('/assets/js/audio.js');
  const V = await import('/assets/js/voice.js');
  const proj = C.makeProject(); // starter project exactly as a first-run visitor gets it
  // Add a real decoded backing loop spanning the whole 4-bar song.
  const actx = new AudioContext();
  const ab = await (await fetch('/assets/loops/carefree-loop.mp3')).arrayBuffer();
  const loopBuf = await actx.decodeAudioData(ab);
  const rendered = await A.renderSongOffline(proj, {
    loopLayers: [{ buffer: loopBuf, startBar: 0, bars: 4, vol: 0.35, trimStart: 0, trimEnd: 30 }],
    takeBuffers: [],
  });
  let peak = 0;
  const ch0 = rendered.getChannelData(0);
  for (let i = 0; i < ch0.length; i++) { const a = Math.abs(ch0[i]); if (a > peak) peak = a; }
  const bytes = C.encodeWav([rendered.getChannelData(0), rendered.getChannelData(1)], rendered.sampleRate);
  let bin = '';
  const CH = 32768;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  // Voice transform proof: 220 Hz sine -> "deep" preset should lower its rate.
  const sr = actx.sampleRate, len = Math.floor(sr * 0.6);
  const srcBuf = actx.createBuffer(1, len, sr);
  const d = srcBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = 0.5 * Math.sin(2 * Math.PI * 220 * i / sr);
  const deep = await V.applyVoiceTransform(srcBuf, 'deep');
  const dd = deep.getChannelData(0);
  // Measure zero-crossings over the first 0.5 s only: the reverb tail after
  // the voice ends is generated noise and would swamp the count.
  const win = Math.min(dd.length, Math.floor(sr * 0.5));
  let cross = 0;
  for (let i = 1; i < win; i++) if ((dd[i - 1] < 0 && dd[i] >= 0) || (dd[i - 1] >= 0 && dd[i] < 0)) cross++;
  const deepRate = cross / 2 / (win / sr);
  return { duration: rendered.duration, sampleRate: rendered.sampleRate, channels: rendered.numberOfChannels, peak, wavB64: btoa(bin), deepRate, deepDur: deep.duration };
});

check('render: duration ≈ 8.92 s (starter: 64 steps @112 BPM = 8.571 s + 0.35 s tail)', Math.abs(proof.duration - EXPECTED_DUR) < 0.12, proof.duration.toFixed(3) + ' s');
check('render: 44.1 kHz stereo', proof.sampleRate === 44100 && proof.channels === 2);
check('render: not silent (peak > 0.15)', proof.peak > 0.15, 'peak ' + proof.peak.toFixed(3));
check('voice: deep preset lowers a 220 Hz voice', proof.deepRate < 200 && proof.deepRate > 100, proof.deepRate.toFixed(0) + ' Hz, dur ' + proof.deepDur.toFixed(2) + ' s');

const wavPath = '/tmp/soundmint-proof.wav';
await readFile('/dev/null').catch(() => {});
const { writeFile } = await import('node:fs/promises');
await writeFile(wavPath, Buffer.from(proof.wavB64, 'base64'));
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', wavPath]).toString());
const st = probe.streams[0];
check('ffprobe: pcm_s16le, 44100 Hz, 2 channels', st.codec_name === 'pcm_s16le' && st.sample_rate === '44100' && st.channels === 2, st.codec_name + ' ' + st.sample_rate + 'Hz ' + st.channels + 'ch');
check('ffprobe: duration ≈ 8.92 s', Math.abs(parseFloat(probe.format.duration) - EXPECTED_DUR) < 0.12, probe.format.duration + ' s');
const { spawnSync } = await import('node:child_process');
const volRes = spawnSync('ffmpeg', ['-i', wavPath, '-af', 'volumedetect', '-f', 'null', '/dev/null'], { encoding: 'utf8' });
const mean = /mean_volume:\s*(-?[\d.]+)/.exec(volRes.stderr || '');
check('ffmpeg: mean volume proves real audio', mean && parseFloat(mean[1]) > -45, mean ? mean[1] + ' dB' : 'unparsed');

await browser.close();
server.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
