/* SoundMint audio engine — WebAudio.
   - Lookahead scheduler (25 ms tick, 0.12 s horizon) drives the song from
     the audio clock, so timing is sample-accurate, not setInterval drift.
   - Drums and instruments are synthesized live (no samples).
   - The same event list renders offline for WAV export. */

import * as C from './core.js';

function makeImpulse(ctx, seconds = 1.9, decay = 2.8) {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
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
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.knee.value = 18;
    comp.connect(this.ctx.destination);
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9;
    this.master.connect(comp);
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
    drumHit(this.ctx, this.master, this.noiseBuf, row, this.ctx.currentTime + 0.01);
  }
  previewNote(midi, inst) {
    this.ensure();
    noteOn(this.ctx, this.master, midi, this.ctx.currentTime + 0.01, 0.45, inst);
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
    const sess = {
      flat, bus, fromStep: items.fromStep || 0, loop: !!items.loop,
      startTime: ctx.currentTime + 0.06, drumIdx: 0, noteIdx: 0,
      onStep: items.onStep, onEnd: items.onEnd, lastStepShown: -1,
      bpm: project.bpm, swing: project.swing,
    };
    // Skip events before fromStep.
    while (sess.drumIdx < flat.drumHits.length && flat.drumHits[sess.drumIdx].step < sess.fromStep) sess.drumIdx++;
    while (sess.noteIdx < flat.notes.length && flat.notes[sess.noteIdx].step < sess.fromStep) sess.noteIdx++;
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
        if (sess.drumIdx < flat.drumHits.length) { const t = rel(flat.drumHits[sess.drumIdx].step); if (t < nextT) { nextT = t; kind = 'd'; } }
        if (sess.noteIdx < flat.notes.length) { const t = rel(flat.notes[sess.noteIdx].step); if (t < nextT) { nextT = t; kind = 'n'; } }
        if (kind === null || nextT > horizon) break;
        if (kind === 'd') { const h = flat.drumHits[sess.drumIdx++]; drumHit(ctx, bus, this.noiseBuf, h.row, Math.max(nextT, ctx.currentTime)); }
        else {
          const n = flat.notes[sess.noteIdx++];
          const dur = C.stepTime(n.step + n.len, sess.bpm, sess.swing) - C.stepTime(n.step, sess.bpm, sess.swing);
          noteOn(ctx, bus, n.midi, Math.max(nextT, ctx.currentTime), dur, n.inst);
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
export async function renderSongOffline(project, assets = {}, sampleRate = 44100) {
  const flat = C.flattenSong(project);
  const dur = C.stepsDuration(flat.totalSteps, project.bpm, project.swing) + 0.35;
  const off = new OfflineAudioContext(2, Math.ceil(dur * sampleRate), sampleRate);
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.knee.value = 18;
  comp.connect(off.destination);
  const master = off.createGain(); master.gain.value = 0.9; master.connect(comp);
  const sends = makeSends(off, master);
  const noiseBuf = makeNoiseBuffer(off);
  for (const h of flat.drumHits) {
    drumHit(off, master, noiseBuf, h.row, C.stepTime(h.step, project.bpm, project.swing));
  }
  for (const n of flat.notes) {
    const t = C.stepTime(n.step, project.bpm, project.swing);
    const d = C.stepTime(n.step + n.len, project.bpm, project.swing) - t;
    noteOn(off, master, n.midi, t, d, n.inst);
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
  return await off.startRendering();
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
