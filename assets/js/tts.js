/* SoundMint Text-to-Audio — uses the browser's built-in speech voices
   (Web Speech API: speechSynthesis). The voices live on the user's own
   device, which is why this is free and unlimited. The list of voices and
   languages is whatever the device offers — SoundMint cannot add voices,
   and the browser cannot save spoken lines into an exported audio file.
   That limit is stated in the UI, not hidden. */

export function ttsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

let _voicesCache = null;

/* Voices load asynchronously in most browsers; resolve when ready. */
export function getVoices() {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve([]);
    const read = () => {
      const v = speechSynthesis.getVoices();
      if (v && v.length) { _voicesCache = v; resolve(v); return true; }
      return false;
    };
    if (read()) return;
    let done = false;
    const onChange = () => { if (!done && read()) { done = true; speechSynthesis.removeEventListener('voiceschanged', onChange); } };
    speechSynthesis.addEventListener('voiceschanged', onChange);
    setTimeout(() => { if (!done) { done = true; resolve(_voicesCache || speechSynthesis.getVoices() || []); } }, 1200);
  });
}

export function findVoice(voiceURI) {
  if (!_voicesCache) return null;
  return _voicesCache.find(v => v.voiceURI === voiceURI) || null;
}

export function speakLine(line, voice) {
  if (!ttsSupported() || !line || !line.text) return false;
  const u = new SpeechSynthesisUtterance(line.text);
  if (voice) {
    // A bad/foreign voice object must never kill the line: some browsers
    // throw on assigning an unknown voice. Fall back to the default voice.
    try { u.voice = voice; u.lang = voice.lang; } catch (e) {}
  }
  u.rate = Math.min(2, Math.max(0.5, line.rate || 1));
  u.pitch = Math.min(2, Math.max(0, line.pitch == null ? 1 : line.pitch));
  speechSynthesis.speak(u);
  return true;
}

export function stopSpeaking() {
  if (ttsSupported()) speechSynthesis.cancel();
}

/* Language display name from a BCP-47 tag, best effort. */
export function langName(tag) {
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' });
    return dn.of(tag.replace('_', '-')) || tag;
  } catch (e) { return tag; }
}
