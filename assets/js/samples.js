/* SoundMint sampled instruments — real recordings, lazily loaded.
   The samples are single notes rendered from the FluidR3 soundfont
   (© Frank Wen, MIT licence — see LICENCES.md and tools/build-samples.py),
   served as small OGG files under /assets/samples/. Nothing here blocks
   first paint: the manifest and the notes an instrument needs are fetched
   on demand, decoded once, and cached for the session. If samples are
   not loaded (yet, or the fetch failed), callers fall back to the synth
   voices in audio.js — a song never plays silent because a sample was
   still on the wire. */

const BASE = '/assets/samples/';
const INST_FOR = { lead: 'piano', pluck: 'guitar', bass: 'bass', pad: 'strings', softpad: 'strings', chip: null };
/* Playback level per sampled instrument (the recordings differ in
   loudness; these were balanced against the mix in the realism proof). */
const INST_LEVEL = { piano: 0.95, guitar: 0.85, bass: 1.0, strings: 0.6 };
const DRUM_LEVEL = {
  kick: 1.0, snare: 0.95, ghost: 1.0, snare2: 0.9, clap: 0.9, chat: 0.8,
  ohat: 0.85, perc: 0.8, tamb: 0.75, tomHi: 0.9, tomMid: 0.9, tomLow: 0.92,
  tomFloor: 0.95, crash: 0.8, ride: 0.7,
};

let manifest = null;
let manifestPromise = null;
const instCache = new Map();  // name -> Promise<Map<key, entry>>
const instReady = new Map();  // name -> Map<key, entry> (resolved)
let drumsPromise = null;
let drumsReady = null;
let decodeCtx = null;

function audioCtx() {
  if (decodeCtx) return decodeCtx;
  const AC = window.AudioContext || window.webkitAudioContext;
  decodeCtx = new AC();
  return decodeCtx;
}

export function sampledInstrument(inst) {
  return Object.prototype.hasOwnProperty.call(INST_FOR, inst) ? INST_FOR[inst] : null;
}

export function loadManifest() {
  if (manifest) return Promise.resolve(manifest);
  if (!manifestPromise) {
    manifestPromise = fetch(BASE + 'manifest.json')
      .then(r => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); })
      .then(m => { manifest = m; return m; })
      .catch(e => { manifestPromise = null; throw e; });
  }
  return manifestPromise;
}

async function decode(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('sample ' + res.status);
  const ab = await res.arrayBuffer();
  return await audioCtx().decodeAudioData(ab);
}

function ensureInstrument(name) {
  if (instCache.has(name)) return instCache.get(name);
  const p = (async () => {
    const m = await loadManifest();
    const spec = m.instruments[name];
    if (!spec) throw new Error('no such instrument ' + name);
    const map = new Map();
    await Promise.all(spec.notes.map(async (n) => {
      const buffer = await decode(BASE + n.file);
      map.set(n.midi + '|' + n.vel, { ...n, buffer });
    }));
    instReady.set(name, map);
    return map;
  })();
  p.catch(() => { instCache.delete(name); }); // a failed load may be retried
  instCache.set(name, p);
  return p;
}

function ensureDrums() {
  if (drumsPromise) return drumsPromise;
  drumsPromise = (async () => {
    const m = await loadManifest();
    const map = new Map();
    await Promise.all(Object.entries(m.instruments.drums.hits).map(async ([name, h]) => {
      const buffer = await decode(BASE + h.file);
      map.set(name, { ...h, buffer });
    }));
    drumsReady = map;
    return map;
  })();
  drumsPromise.catch(() => { drumsPromise = null; });
  return drumsPromise;
}

/* Kick off loads for everything a project uses (drums always). Returns a
   promise that resolves when loading finishes or the timeout wins —
   callers proceed either way; readiness is per-instrument. */
export function preloadForProject(project, timeoutMs = 6000) {
  const jobs = [ensureDrums()];
  const used = new Set();
  for (const pat of (project && project.patterns) || []) {
    for (const n of pat.notes || []) {
      const name = sampledInstrument(n.inst);
      if (name) used.add(name);
    }
  }
  for (const name of used) jobs.push(ensureInstrument(name));
  const all = Promise.all(jobs).then(() => true).catch(() => false);
  if (!timeoutMs) return all;
  return Promise.race([all, new Promise(r => setTimeout(() => r(false), timeoutMs))]);
}

export function instrumentReady(name) { return instReady.get(name) || null; }
export function drumsReadyMap() { return drumsReady; }

/* Nearest recorded note (and nearest velocity layer for it). */
function pickEntry(map, midi, vel01) {
  let bestMidi = null, bestDist = Infinity;
  for (const e of map.values()) {
    const d = Math.abs(e.midi - midi);
    if (d < bestDist) { bestDist = d; bestMidi = e.midi; }
  }
  if (bestMidi === null) return null;
  const targetVel = 1 + Math.round(vel01 * 126);
  let best = null, bestVelDist = Infinity;
  for (const e of map.values()) {
    if (e.midi !== bestMidi) continue;
    const d = Math.abs(e.vel - targetVel);
    if (d < bestVelDist) { bestVelDist = d; best = e; }
  }
  return best;
}

function panner(ctx, dest, pan) {
  if (!pan || !ctx.createStereoPanner) return dest;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(dest);
  return p;
}

/* Play one sampled note. Returns true if a sample was used.
   Decaying instruments (piano, guitar, bass) ring naturally and are
   damped at the note's end; strings loop their sustain region and get
   a played envelope (soft attack, release tail). */
export function sampleNote(ctx, dest, inst, midi, time, dur, vel = 0.8, pan = 0) {
  const name = sampledInstrument(inst);
  if (!name) return false;
  const map = instReady.get(name);
  if (!map) return false;
  const e = pickEntry(map, midi, vel);
  if (!e) return false;
  const rate = Math.pow(2, (midi - e.midi) / 12);
  const src = ctx.createBufferSource();
  src.buffer = e.buffer;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  const level = (INST_LEVEL[name] || 0.9) * vel * Math.pow(0.92 / Math.max(0.05, e.peak || 0.92), 0.25);
  const out = panner(ctx, dest, pan);
  src.connect(g); g.connect(out);
  const sampleDur = e.buffer.duration / rate;
  if (name === 'strings' && e.loopEnd > e.loopStart) {
    src.loop = true;
    src.loopStart = e.loopStart;
    src.loopEnd = e.loopEnd;
    const atk = inst === 'softpad' ? 0.14 : 0.07;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), time + atk);
    const relAt = Math.max(time + atk, time + dur);
    g.gain.setValueAtTime(Math.max(0.0002, level), relAt);
    g.gain.exponentialRampToValueAtTime(0.0001, relAt + 0.28);
    src.start(time);
    src.stop(relAt + 0.35);
  } else {
    g.gain.setValueAtTime(level, time);
    if (dur < sampleDur - 0.05) {
      // Damper: the note ends before the recording decays — fade it the
      // way a piano damper / a muted string would.
      const endAt = time + dur;
      g.gain.setValueAtTime(level, Math.max(time, endAt - 0.015));
      g.gain.exponentialRampToValueAtTime(0.0001, endAt + 0.07);
      src.start(time);
      src.stop(endAt + 0.12);
    } else {
      src.start(time);
      src.stop(time + sampleDur + 0.05);
    }
  }
  return true;
}

/* Drum name resolution: performance rows/variants -> recorded hit. */
export function drumSampleName(row, variant) {
  if (variant === 'ghost') return 'ghost';
  if (variant === 'crash') return 'crash';
  if (variant && variant.startsWith('tom')) return variant;
  if (row === 'snare') return 'snare';
  if (row === 'kick' || row === 'clap' || row === 'chat' || row === 'ohat' || row === 'perc') return row;
  if (row === 'crash') return 'crash';
  if (row === 'ride') return 'ride';
  return null;
}

/* Play one recorded drum hit. Returns true if a sample was used. */
export function sampleDrum(ctx, dest, row, variant, time, vel = 0.9) {
  if (!drumsReady) return false;
  const name = drumSampleName(row, variant);
  if (!name) return false;
  const e = drumsReady.get(name);
  if (!e) return false;
  const src = ctx.createBufferSource();
  src.buffer = e.buffer;
  const g = ctx.createGain();
  g.gain.value = (DRUM_LEVEL[name] || 0.9) * vel;
  src.connect(g); g.connect(dest);
  src.start(time);
  src.stop(time + e.buffer.duration + 0.05);
  return true;
}
