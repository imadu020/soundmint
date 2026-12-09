/* SoundMint audio engine — WebAudio.
   - Lookahead scheduler (25 ms tick, 0.12 s horizon) drives the song from
     the audio clock, so timing is sample-accurate, not setInterval drift.
   - Instruments and drums play real recorded samples (samples.js) once
     loaded, with the original synth voices as the always-available
     fallback — the performance layer (performance.js) supplies the
     velocities and human timing both paths share.
   - The same performance event list renders offline for WAV export,
     through the same mix, so the download is the song the player plays. */

import * as C from './core.js';
import { buildPerformance } from './performance.js';
import { sampleNote, sampleDrum, preloadForProject } from './samples.js';

/* Small deterministic PRNG (mulberry32) — the reverb impulse is seeded
   so live playback and offline renders use the identical room. */
function rng32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeImpulse(ctx, seconds = 2.2, decay = 3.0) {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  const rand = rng32(0x51ab2);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Progressive one-pole smoothing: the tail darkens as it decays,
      // the way a real room absorbs high frequencies first.
      const a = 0.92 - 0.72 * t;
      lp += a * ((rand() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - t, decay) * 1.6;
    }
  }
  return buf;
}

function makeNoiseBuffer(ctx, seconds = 1) {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/* ------- Synth voices (shared by live playback and offline render) ------- */

export function drumHit(ctx, dest, noiseBuf, row, time, vel = 0.9) {
  const g = ctx.createGain(); g.connect(dest);
  if (row === 'kick') {
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(155, time);
    o.frequency.exponentialRampToValueAtTime(47, time + 0.11);
    og.gain.setValueAtTime(vel, time);
    og.gain.exponentialRampToValueAtTime(0.001, time + 0.26);
    o.connect(og); og.connect(g); o.start(time); o.stop(time + 0.3);
  } else if (row === 'snare' || row === 'clap') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = row === 'snare' ? 1900 : 1250; bp.Q.value = 0.9;
    const ng = ctx.createGain();
    if (row === 'snare') {
      ng.gain.setValueAtTime(vel * 0.8, time);
      ng.gain.exponentialRampToValueAtTime(0.001, time + 0.17);
    } else {
      ng.gain.setValueAtTime(0.001, time);
      for (const dt of [0, 0.014, 0.028]) {
        ng.gain.exponentialRampToValueAtTime(vel * 0.75, time + dt + 0.004);
        ng.gain.exponentialRampToValueAtTime(vel * 0.3, time + dt + 0.012);
      }
      ng.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
    }
    n.connect(bp); bp.connect(ng); ng.connect(g); n.start(time); n.stop(time + 0.35);
    if (row === 'snare') {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = 192;
      og.gain.setValueAtTime(vel * 0.5, time);
      og.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      o.connect(og); og.connect(g); o.start(time); o.stop(time + 0.1);
    }
  } else { // chat / ohat / perc — filtered noise
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    const dur = row === 'chat' ? 0.05 : row === 'ohat' ? 0.34 : 0.08;
    if (row === 'perc') { f.type = 'bandpass'; f.frequency.value = 3300; f.Q.value = 1.2; }
    else { f.type = 'highpass'; f.frequency.value = 7600; }
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * (row === 'perc' ? 0.55 : 0.42), time);
    ng.gain.exponentialRampToValueAtTime(0.001, time + dur);
    n.connect(f); f.connect(ng); ng.connect(g); n.start(time); n.stop(time + dur + 0.02);
  }
}

export function noteOn(ctx, dest, midi, time, dur, inst, vel = 0.8) {
  const freq = C.midiToFreq(midi);
  const g = ctx.createGain(); g.connect(dest);
  const end = time + Math.max(dur, 0.06);
  if (inst === 'bass') {
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; f.Q.value = 2;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vel * 0.5, time + 0.012);
    og.gain.setValueAtTime(vel * 0.5, time + Math.max(0.02, dur - 0.05));
    og.gain.exponentialRampToValueAtTime(0.001, end);
    o.connect(f); sub.connect(f); f.connect(og); og.connect(g);
    o.start(time); o.stop(end + 0.02); sub.start(time); sub.stop(end + 0.02);
  } else if (inst === 'pluck') {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
    const og = ctx.createGain();
    const d = Math.min(Math.max(dur, 0.1), 0.4);
    og.gain.setValueAtTime(vel * 0.55, time);
    og.gain.exponentialRampToValueAtTime(0.001, time + d);
    o.connect(og); og.connect(g); o.start(time); o.stop(time + d + 0.02);
  } else if (inst === 'pad') {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 950;
    const og = ctx.createGain();
    const atk = Math.min(0.35, dur * 0.3);
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vel * 0.16, time + atk);
    og.gain.setValueAtTime(vel * 0.16, time + Math.max(atk, dur - 0.15));
    og.gain.exponentialRampToValueAtTime(0.001, end + 0.25);
    f.connect(og); og.connect(g);
    for (const det of [-8, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = freq; o.detune.value = det;
      o.connect(f); o.start(time); o.stop(end + 0.3);
    }
  } else if (inst === 'chip') {
    // Chiptune lead: a single square wave, bright and punchy, with a fast
    // attack and a tight release — pure synthesis, no samples.
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 4200;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vel * 0.22, time + 0.006);
    og.gain.setValueAtTime(vel * 0.22, time + Math.max(0.02, dur - 0.03));
    og.gain.exponentialRampToValueAtTime(0.001, end);
    o.connect(f); f.connect(og); og.connect(g);
    o.start(time); o.stop(end + 0.02);
  } else if (inst === 'softpad') {
    // Soft pad: two detuned triangle waves through a dark lowpass, with a
    // slow swell in and a gentle tail — pure synthesis, no samples.
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 720;
    const og = ctx.createGain();
    const atk = Math.min(0.5, dur * 0.4);
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vel * 0.2, time + atk);
    og.gain.setValueAtTime(vel * 0.2, time + Math.max(atk, dur - 0.2));
    og.gain.exponentialRampToValueAtTime(0.001, end + 0.4);
    f.connect(og); og.connect(g);
    for (const det of [-5, 5]) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.value = freq; o.detune.value = det;
      o.connect(f); o.start(time); o.stop(end + 0.45);
    }
  } else { // lead
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(2600, time);
    f.frequency.exponentialRampToValueAtTime(750, end);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vel * 0.34, time + 0.01);
    og.gain.setValueAtTime(vel * 0.34, time + Math.max(0.02, dur - 0.04));
    og.gain.exponentialRampToValueAtTime(0.001, end);
    f.connect(og); og.connect(g);
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = freq; o.detune.value = det;
      o.connect(f); o.start(time); o.stop(end + 0.02);
    }
  }
}

/* A small FX chain for a recorded take: gain → EQ → pan → dest, with
   delay/reverb sends. Used live and in the offline render. */
export function takeChain(ctx, dest, sends, fx = {}) {
  const input = ctx.createGain();
  const vol = ctx.createGain(); vol.gain.value = fx.vol == null ? 0.9 : fx.vol;
  const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = fx.low || 0;
  const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1200; mid.Q.value = 0.8; mid.gain.value = fx.mid || 0;
  const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 4200; high.gain.value = fx.high || 0;
  const pan = (ctx.createStereoPanner ? ctx.createStereoPanner() : null);
  input.connect(vol); vol.connect(low); low.connect(mid); mid.connect(high);
  if (pan) { pan.pan.value = fx.pan || 0; high.connect(pan); pan.connect(dest); }
  else high.connect(dest);
  if (sends) {
    const dSend = ctx.createGain(); dSend.gain.value = fx.delay || 0;
    high.connect(dSend); dSend.connect(sends.delay);
    const rSend = ctx.createGain(); rSend.gain.value = fx.reverb || 0;
    high.connect(rSend); rSend.connect(sends.reverb);
  }
  return input;
}

export function makeSends(ctx, dest) {
  const delay = ctx.createDelay(1.5); delay.delayTime.value = 0.29;
  const fb = ctx.createGain(); fb.gain.value = 0.34;
  const dFilter = ctx.createBiquadFilter(); dFilter.type = 'lowpass'; dFilter.frequency.value = 2600;
  delay.connect(dFilter); dFilter.connect(fb); fb.connect(delay);
  const dOut = ctx.createGain(); dOut.gain.value = 0.5;
  delay.connect(dOut); dOut.connect(dest);
  const verb = ctx.createConvolver(); verb.buffer = makeImpulse(ctx);
  const vOut = ctx.createGain(); vOut.gain.value = 0.6;
  verb.connect(vOut); vOut.connect(dest);
  return { delay, reverb: verb };
}

/* ---------------- Master chain & mix buses ----------------
   One master chain for live and offline alike: gentle high-pass to
   clear sub-rumble, then a glue compressor. Each instrument family
   gets a bus with its own EQ (and compression for drums and bass),
   a fader, and fixed reverb/delay sends — a small, honest version of
   what a mixing desk does to a real recording. */

export function makeMaster(ctx, dest) {
  const g = ctx.createGain(); g.gain.value = 0.9;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 26; hp.Q.value = 0.5;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 4;
  comp.attack.value = 0.004; comp.release.value = 0.19;
  g.connect(hp); hp.connect(comp); comp.connect(dest);
  return g;
}

function busEq(ctx, out, specs) {
  let node = out;
  for (const s of specs) {
    const f = ctx.createBiquadFilter();
    f.type = s.type; f.frequency.value = s.freq;
    if (s.q) f.Q.value = s.q;
    if (s.gain) f.gain.value = s.gain;
    node.connect(f); node = f;
  }
  return node;
}

function busComp(ctx, out, thr, ratio, attack, release) {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = thr; c.ratio.value = ratio; c.knee.value = 12;
  c.attack.value = attack; c.release.value = release;
  out.connect(c);
  return c;
}

export function makeMix(ctx, dest, sends) {
  const mk = (eqSpecs, comp, level, revSend, delSend) => {
    const input = ctx.createGain();
    let tail = busEq(ctx, input, eqSpecs);
    if (comp) tail = busComp(ctx, tail, comp[0], comp[1], comp[2], comp[3]);
    const fader = ctx.createGain(); fader.gain.value = level;
    tail.connect(fader); fader.connect(dest);
    if (sends) {
      if (revSend) { const s = ctx.createGain(); s.gain.value = revSend; tail.connect(s); s.connect(sends.reverb); }
      if (delSend) { const s = ctx.createGain(); s.gain.value = delSend; tail.connect(s); s.connect(sends.delay); }
    }
    return input;
  };
  return {
    drums: mk([
      { type: 'peaking', freq: 400, q: 0.8, gain: -2 },
      { type: 'highshelf', freq: 6500, gain: 2 },
    ], [-18, 3, 0.003, 0.16], 0.95, 0.10, 0),
    bass: mk([
      { type: 'lowshelf', freq: 110, gain: 3 },
      { type: 'lowpass', freq: 3200 },
    ], [-20, 4, 0.01, 0.2], 0.95, 0.03, 0),
    mel: mk([
      { type: 'peaking', freq: 2800, q: 0.7, gain: 1.5 },
      { type: 'highshelf', freq: 8500, gain: 1 },
    ], null, 0.9, 0.20, 0.07),
    pad: mk([
      { type: 'lowshelf', freq: 200, gain: -2 },
      { type: 'lowpass', freq: 5200 },
    ], null, 0.85, 0.32, 0.05),
    chip: mk([
      { type: 'highpass', freq: 280 },
      { type: 'peaking', freq: 3200, q: 0.8, gain: 1 },
    ], null, 0.8, 0.14, 0.10),
  };
}

export function busForInst(mix, inst) {
  if (inst === 'bass') return mix.bass;
  if (inst === 'pad' || inst === 'softpad') return mix.pad;
  if (inst === 'chip') return mix.chip;
  return mix.mel;
}

/* ---------------- Performed voices (samples first, synth fallback) --- */

const TOM_SYNTH = { tomHi: [168, 92], tomMid: [132, 76], tomLow: [106, 63], tomFloor: [89, 53] };

/* hit: a performance drum event {row, variant, vel}. Recorded hits are
   used when loaded; the synth kit (plus synth toms/crash/ride) covers
   everything else, so a fill never plays silent. */
export function drumHitEx(ctx, dest, noiseBuf, hit, time) {
  const vel = hit.vel == null ? 0.9 : hit.vel;
  if (sampleDrum(ctx, dest, hit.row, hit.variant, time, vel)) return;
  if (hit.variant === 'ghost') { drumHit(ctx, dest, noiseBuf, 'snare', time, vel * 1.6); return; }
  if (hit.variant === 'crash' || hit.row === 'crash') {
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.5, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 1.5);
    n.connect(f); f.connect(g); g.connect(dest);
    n.start(time); n.stop(time + 1.55);
    return;
  }
  const tom = TOM_SYNTH[hit.variant] || TOM_SYNTH[hit.row];
  if (tom) {
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(tom[0], time);
    o.frequency.exponentialRampToValueAtTime(tom[1], time + 0.16);
    og.gain.setValueAtTime(vel * 0.85, time);
    og.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
    o.connect(og); og.connect(dest);
    o.start(time); o.stop(time + 0.32);
    return;
  }
  drumHit(ctx, dest, noiseBuf, hit.row, time, vel);
}

/* note: a performance note {midi, inst, vel}. Sampled instruments are
   used when loaded (pans: pads spread a little across the stereo field,
   the way a string section sits); otherwise the synth voice plays. */
export function noteOnEx(ctx, dest, note, time, dur) {
  const vel = note.vel == null ? 0.8 : note.vel;
  let pan = 0;
  if (note.inst === 'pad' || note.inst === 'softpad') pan = (((note.midi % 7) + 7) % 7 - 3) * 0.055;
  if (sampleNote(ctx, dest, note.inst, note.midi, time, dur, vel, pan)) return;
  noteOn(ctx, dest, note.midi, time, dur, note.inst, vel);
}

/* ---------------- Live engine ---------------- */

export class Engine {
  constructor() {
    this.ctx = null; this.master = null; this.sends = null; this.noiseBuf = null;
    this.playing = false; this.timer = null; this.playBus = null;
    this._sess = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return this.ctx; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = makeMaster(this.ctx, this.ctx.destination);
    this.sends = makeSends(this.ctx, this.master);
    this.noiseBuf = makeNoiseBuffer(this.ctx);
    return this.ctx;
  }

  async loadLoop(url) {
    this.ensure();
    const res = await fetch(url);
    const ab = await res.arrayBuffer();
    return await this.ctx.decodeAudioData(ab);
  }

  async decodeBlob(blob) {
    this.ensure();
    const ab = await blob.arrayBuffer();
    return await this.ctx.decodeAudioData(ab.slice(0));
  }

  previewDrum(row) {
    this.ensure();
    drumHitEx(this.ctx, this.master, this.noiseBuf, { row, variant: null, vel: 0.9 }, this.ctx.currentTime + 0.01);
  }
  previewNote(midi, inst) {
    this.ensure();
    noteOnEx(this.ctx, this.master, { midi, inst, vel: 0.8 }, this.ctx.currentTime + 0.01, 0.45);
  }

  /* items: { project (flattened source), loopLayers:[{buffer,startBar,bars,vol,trimStart,trimEnd}],
            takeBuffers:[{buffer,startBar,fx}] , fromStep, loop (bool),
            onStep(step), onEnd() } */
  play(items) {
    this.ensure();
    this.stop(true);
    const ctx = this.ctx;
    const project = items.project;
    const flat = C.flattenSong(project);
    if (!flat.totalSteps) return false;
    const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(this.master);
    const perf = buildPerformance(project);
    const mix = makeMix(ctx, bus, this.sends);
    const sess = {
      flat, bus, perf, mix, fromStep: items.fromStep || 0, loop: !!items.loop,
      startTime: ctx.currentTime + 0.06, drumIdx: 0, noteIdx: 0,
      onStep: items.onStep, onEnd: items.onEnd, lastStepShown: -1,
      bpm: project.bpm, swing: project.swing,
    };
    // Skip events before fromStep.
    while (sess.drumIdx < perf.drumHits.length && perf.drumHits[sess.drumIdx].step < sess.fromStep) sess.drumIdx++;
    while (sess.noteIdx < perf.notes.length && perf.notes[sess.noteIdx].step < sess.fromStep) sess.noteIdx++;
    const rel = (step) => sess.startTime + (C.stepTime(step, sess.bpm, sess.swing) - C.stepTime(sess.fromStep, sess.bpm, sess.swing));
    sess.rel = rel;
    // Loops & takes (bar-aligned, scheduled once for the whole pass).
    const barDur = C.barDuration(sess.bpm);
    const songEnd = rel(flat.totalSteps);
    for (const L of items.loopLayers || []) {
      if (!L.buffer) continue;
      const layerStartStep = L.startBar * C.STEPS_PER_BAR;
      const layerEndStep = layerStartStep + L.bars * C.STEPS_PER_BAR;
      if (layerEndStep <= sess.fromStep) continue;
      const src = ctx.createBufferSource();
      src.buffer = L.buffer; src.loop = true;
      src.loopStart = L.trimStart || 0;
      src.loopEnd = Math.min(L.trimEnd || L.buffer.duration, L.buffer.duration);
      const gl = ctx.createGain(); gl.gain.value = L.vol == null ? 0.7 : L.vol;
      src.connect(gl); gl.connect(bus);
      const when = Math.max(ctx.currentTime + 0.02, rel(Math.max(layerStartStep, sess.fromStep)));
      const into = (Math.max(0, sess.fromStep - layerStartStep) / C.STEPS_PER_BAR) * barDur;
      const span = L.trimEnd - L.trimStart > 0 ? (L.trimEnd - L.trimStart) : L.buffer.duration;
      src.start(when, (L.trimStart || 0) + (into % span));
      src.stop(Math.min(songEnd, rel(layerEndStep)) + 0.05);
    }
    for (const T of items.takeBuffers || []) {
      if (!T.buffer) continue;
      const startStep = T.startBar * C.STEPS_PER_BAR;
      if (startStep + (T.buffer.duration / C.stepDuration(sess.bpm)) < sess.fromStep) continue;
      const src = ctx.createBufferSource(); src.buffer = T.buffer;
      const chainIn = takeChain(ctx, bus, this.sends, T.fx || {});
      src.connect(chainIn);
      const when = Math.max(ctx.currentTime + 0.02, rel(Math.max(startStep, sess.fromStep)));
      const offset = Math.max(0, (sess.fromStep - startStep) / C.STEPS_PER_BAR) * barDur;
      src.start(when, Math.min(offset, Math.max(0, T.buffer.duration - 0.05)));
      src.stop(songEnd + 0.05);
    }
    this._sess = sess; this.playing = true; this.playBus = bus;
    const tick = () => {
      if (this._sess !== sess) return;
      const horizon = ctx.currentTime + 0.12;
      for (;;) {
        let nextT = Infinity, kind = null;
        if (sess.drumIdx < perf.drumHits.length) { const h = perf.drumHits[sess.drumIdx]; const t = rel(h.step) + h.dt; if (t < nextT) { nextT = t; kind = 'd'; } }
        if (sess.noteIdx < perf.notes.length) { const n = perf.notes[sess.noteIdx]; const t = rel(n.step) + n.dt; if (t < nextT) { nextT = t; kind = 'n'; } }
        if (kind === null || nextT > horizon) break;
        if (kind === 'd') { const h = perf.drumHits[sess.drumIdx++]; drumHitEx(ctx, mix.drums, this.noiseBuf, h, Math.max(nextT, ctx.currentTime)); }
        else {
          const n = perf.notes[sess.noteIdx++];
          const dur = C.stepTime(n.step + n.len, sess.bpm, sess.swing) - C.stepTime(n.step, sess.bpm, sess.swing);
          noteOnEx(ctx, busForInst(mix, n.inst), n, Math.max(nextT, ctx.currentTime), dur);
        }
      }
      // Playhead callback + end detection.
      const elapsed = ctx.currentTime - sess.startTime + C.stepTime(sess.fromStep, sess.bpm, sess.swing);
      let cur = sess.fromStep;
      while (cur < flat.totalSteps && C.stepTime(cur + 1, sess.bpm, sess.swing) <= elapsed) cur++;
      if (cur !== sess.lastStepShown) { sess.lastStepShown = cur; if (sess.onStep) sess.onStep(cur); }
      if (elapsed >= C.stepTime(flat.totalSteps, sess.bpm, sess.swing)) {
        if (sess.loop) {
          sess.startTime = ctx.currentTime + 0.05;
          sess.drumIdx = 0; sess.noteIdx = 0; sess.fromStep = 0; sess.lastStepShown = -1;
          // Note: loop layers/takes do not re-trigger in pattern-loop mode;
          // the app uses song mode (no loop) when they are present.
        } else {
          const onEnd = sess.onEnd;
          this.stop(true);
          if (onEnd) onEnd();
        }
      }
    };
    this.timer = setInterval(tick, 25);
    tick();
    return true;
  }

  stop(silent) {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.playBus && this.ctx) {
      const bus = this.playBus, t = this.ctx.currentTime;
      try {
        bus.gain.cancelScheduledValues(t);
        bus.gain.setValueAtTime(bus.gain.value, t);
        bus.gain.linearRampToValueAtTime(0, t + 0.06);
        setTimeout(() => { try { bus.disconnect(); } catch (e) {} }, 140);
      } catch (e) {}
    }
    this.playBus = null; this._sess = null; this.playing = false;
  }

  get currentStep() { return this._sess ? this._sess.lastStepShown : -1; }
}

/* ---------------- Offline render (export) ---------------- */

/* Renders drums + melody + loops + recorded takes to an AudioBuffer.
   TTS voice lines are NOT included — browsers cannot bake speechSynthesis
   into a file; the UI states this plainly. */
export async function renderSongOffline(project, assets = {}, sampleRate = 44100, opts = {}) {
  const flat = C.flattenSong(project);
  const dur = C.stepsDuration(flat.totalSteps, project.bpm, project.swing) + 0.35;
  // Samples first (they decode on a helper context; the buffers are
  // context-independent). An export waits properly for the band to load
  // — the download must be the full performance, every time, so two
  // exports of the same song come out byte-identical. Only a genuinely
  // failed load falls back to the synth voices.
  if (opts.samples !== false) {
    try { await preloadForProject(project, 30000); } catch (e) { /* synth fallback */ }
  }
  const off = new OfflineAudioContext(2, Math.ceil(dur * sampleRate), sampleRate);
  const master = makeMaster(off, off.destination);
  const sends = makeSends(off, master);
  const mix = makeMix(off, master, sends);
  const noiseBuf = makeNoiseBuffer(off);
  const perf = buildPerformance(project);
  for (const h of perf.drumHits) {
    drumHitEx(off, mix.drums, noiseBuf, h, Math.max(0, C.stepTime(h.step, project.bpm, project.swing) + h.dt));
  }
  for (const n of perf.notes) {
    const t = Math.max(0, C.stepTime(n.step, project.bpm, project.swing) + n.dt);
    const d = C.stepTime(n.step + n.len, project.bpm, project.swing) - C.stepTime(n.step, project.bpm, project.swing);
    noteOnEx(off, busForInst(mix, n.inst), n, t, d);
  }
  const barDur = C.barDuration(project.bpm);
  for (const L of assets.loopLayers || []) {
    if (!L.buffer) continue;
    const src = off.createBufferSource();
    src.buffer = L.buffer; src.loop = true;
    src.loopStart = L.trimStart || 0;
    src.loopEnd = Math.min(L.trimEnd || L.buffer.duration, L.buffer.duration);
    const gl = off.createGain(); gl.gain.value = L.vol == null ? 0.7 : L.vol;
    src.connect(gl); gl.connect(master);
    src.start(L.startBar * barDur, L.trimStart || 0);
    src.stop((L.startBar + L.bars) * barDur);
  }
  for (const T of assets.takeBuffers || []) {
    if (!T.buffer) continue;
    const src = off.createBufferSource(); src.buffer = T.buffer;
    const chainIn = takeChain(off, master, sends, T.fx || {});
    src.connect(chainIn);
    src.start(T.startBar * barDur);
  }
  const rendered = await off.startRendering();
  if (opts.master === false) return rendered;
  /* Mastering: one constant gain for the whole song, chosen so the
     integrated loudness lands on -14 LUFS (the streaming norm) with
     the peak kept under -1 dBFS. A level change only — the mix,
     performance and notes are exactly what the live engine plays. */
  const chans = [rendered.getChannelData(0), rendered.getChannelData(1)];
  const gain = C.loudnessGain(chans, rendered.sampleRate, -14, 0.89);
  if (gain === 1) return rendered;
  const out = off.createBuffer(2, rendered.length, rendered.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = out.getChannelData(c), s = chans[c];
    for (let i = 0; i < s.length; i++) d[i] = s[i] * gain;
  }
  return out;
}

/* ---------------- Microphone recorder ---------------- */

export class Recorder {
  constructor() { this.stream = null; this.rec = null; this.chunks = []; }
  get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream);
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(200);
  }
  stop() {
    return new Promise((resolve) => {
      if (!this.rec) return resolve(null);
      this.rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' });
        if (this.stream) this.stream.getTracks().forEach(t => t.stop());
        this.stream = null; this.rec = null;
        resolve(blob);
      };
      this.rec.stop();
    });
  }
}
