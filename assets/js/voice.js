/* SoundMint Voice Studio — record your own voice and transform the
   recording. This is NOT AI voice cloning, and the page says so plainly:
   true cloning needs server-side AI models. What you get here, free and
   on-device, is your own recording plus a real transformation chain:
   pitch shift (duration-preserving, via core.js OLA), formant-style EQ
   shift, ring modulation, echo and reverb. */

import * as C from './core.js';

export const VOICE_PRESETS = {
  natural:  { label: 'Natural',        pitch: 0,  formant: 0,  robot: 0,    echo: 0,    reverb: 0.08 },
  deep:     { label: 'Deep voice',     pitch: -4, formant: -3, robot: 0,    echo: 0,    reverb: 0.1 },
  child:    { label: 'Child voice',    pitch: 5,  formant: 4,  robot: 0,    echo: 0,    reverb: 0.05 },
  robot:    { label: 'Robot',          pitch: 0,  formant: 0,  robot: 0.9,  echo: 0.1,  reverb: 0.05 },
  monster:  { label: 'Monster',        pitch: -7, formant: -5, robot: 0.25, echo: 0.15, reverb: 0.25 },
  echo:     { label: 'Echo room',      pitch: 0,  formant: 0,  robot: 0,    echo: 0.55, reverb: 0.2 },
  cathedral:{ label: 'Cathedral',      pitch: 0,  formant: 0,  robot: 0,    echo: 0,    reverb: 0.8 },
  phone:    { label: 'Old phone',      pitch: 0,  formant: 1,  robot: 0,    echo: 0,    reverb: 0, phone: true },
};

function makeImpulse(ctx, seconds = 2.2, decay = 2.6) {
  const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/* Apply a preset to an AudioBuffer; resolves with a new AudioBuffer. */
export async function applyVoiceTransform(buffer, presetKey) {
  const p = VOICE_PRESETS[presetKey] || VOICE_PRESETS.natural;
  const sr = buffer.sampleRate;
  const numCh = Math.min(2, buffer.numberOfChannels);
  // 1) PCM-domain work per channel: pitch, then robot modulation.
  const chans = [];
  for (let c = 0; c < numCh; c++) {
    let x = Float32Array.from(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
    if (p.pitch) x = C.pitchShift(x, p.pitch);
    if (p.robot) x = C.ringMod(x, sr, 42, p.robot);
    chans.push(x);
  }
  const len = chans[0].length;
  // 2) Offline graph for formant-style EQ, phone band, echo, reverb.
  const tail = 2.4;
  const off = new OfflineAudioContext(numCh, len + Math.floor(sr * tail), sr);
  const src = off.createBuffer(numCh, len, sr);
  for (let c = 0; c < numCh; c++) src.copyToChannel(chans[c], c);
  const input = off.createBufferSource(); input.buffer = src;
  let node = input;
  // Formant-style shift: a broad peaking band whose centre moves with the
  // formant amount, plus a presence shelf. (An approximation — labelled so.)
  const peak = off.createBiquadFilter(); peak.type = 'peaking'; peak.Q.value = 0.7;
  peak.frequency.value = 1100 * Math.pow(2, (p.formant || 0) / 12);
  peak.gain.value = p.formant ? 7 : 0;
  node.connect(peak); node = peak;
  if (p.phone) {
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 480;
    const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2900;
    node.connect(hp); hp.connect(lp); node = lp;
  }
  const dry = off.createGain(); dry.gain.value = 1;
  node.connect(dry); dry.connect(off.destination);
  if (p.echo) {
    const d = off.createDelay(1); d.delayTime.value = 0.27;
    const fb = off.createGain(); fb.gain.value = 0.35;
    const dg = off.createGain(); dg.gain.value = p.echo * 0.6;
    node.connect(d); d.connect(fb); fb.connect(d); d.connect(dg); dg.connect(off.destination);
  }
  if (p.reverb) {
    const verb = off.createConvolver(); verb.buffer = makeImpulse(off);
    const rg = off.createGain(); rg.gain.value = p.reverb * 0.8;
    node.connect(verb); verb.connect(rg); rg.connect(off.destination);
  }
  input.start(0);
  const rendered = await off.startRendering();
  // Trim the tail back to a sensible length (keep up to 1.2 s of decay).
  const keep = Math.min(rendered.length, len + Math.floor(sr * 1.2));
  if (keep >= rendered.length) return rendered;
  const out = new AudioBuffer({ length: keep, numberOfChannels: rendered.numberOfChannels, sampleRate: sr });
  for (let c = 0; c < rendered.numberOfChannels; c++) out.copyToChannel(rendered.getChannelData(c).subarray(0, keep), c);
  return out;
}

export function bufferToWavBlob(buffer) {
  const chans = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c));
  const bytes = C.encodeWav(chans, buffer.sampleRate);
  return new Blob([bytes], { type: 'audio/wav' });
}
