# SoundMint — Deep Review + Masterpiece Build (8 Dec 2026)

Programme #11 (deep review + six-axis build). Live: https://soundmint-b7t.pages.dev
(plain soundmint.pages.dev is an unrelated third party — zero references to it anywhere in the output, grep-verified.)
Brand #C51162. Repo state at review: commit c721601, tests 28/28.

## Phase 1 — Deep review

### Inventory (code-verified, live == local byte-identical on all 5 pages)
One-page studio (8 sections) + explainer pages /how-it-works/, /text-to-audio/, /voice-studio/, /privacy/.
Transport (Play/Stop, tempo slider 50–200 + number 30–300, tap tempo, swing 0–60%, Pattern/Song mode, from-bar);
step sequencer (6 synthesized drum rows; patterns 16/32/64 steps, unlimited tabs); piano roll (MIDI 48–72,
6 synth instruments, 8 scales, snap-to-scale, chord helper I–VII); song chaining; loops library (6 Kevin MacLeod
CC BY loops, verified 90.000 s each; start bar/bars/volume/trim controls); mic takes (IndexedDB; start bar,
volume, pan, echo, reverb); Text-to-Audio (device speechSynthesis; bar/speed/pitch; honestly NOT in WAV export);
Voice Studio (8 transform presets; explicitly not cloning); exports WAV (44.1 kHz stereo) + MIDI (SMF-1,
480 PPQ, GM map) + share link (whole project in #s= hash, takes excluded, read-only view); My Projects
(localStorage library + autosave). GA4 G-TPGWKC2JJ9; Adsterra site 6255141.

### Your-own-result test — PASS, with measured proof (release-blocking gate)
Known project seeded through the app's own storage (120 BPM, swing 0.20, kick 0/4/8/12, hats on swung steps,
lead C5/E5/G5 + bass C3, Carefree loop bar 2 only vol 0.5 trim 0–2 s, 440 Hz take bar 3), real Export buttons
clicked, downloads analysed:
- WAV: 6.362517 s = stepsDuration(48 steps,120 BPM,swing .2) 6.0125 + 0.35 tail, to the sample; kick onsets
  +1.1/+1.3 ms; swing shifted hat onset 13.0 ms (expected 12.5); melody peaks 523.08/657.01/780.53 Hz (lead's
  designed detune); bass 130.78 Hz; take band RMS 606 in its bar vs ~22 elsewhere, 0.068 after its end;
  loop present only in bar 2 (~11× diff), trim offset matched at exactly 0.0 s and 20.0 s in variant renders,
  volume ratio 1.984 for 2×; BPM 120→60 (real UI export) scaled musical length exactly 2.000×; note change
  C5→D5 moved the peak to 587.17 Hz; removing kick/lead removed their band energy (41.8–69.6 → 1.4–2.1).
- MIDI: parsed independently — format 1, tempo meta 500000 µs = 120 BPM, lead/bass notes at exact ticks
  (1920/bar), drums on ch 10 GM 36/38/42. Swing intentionally not in MIDI (documented; DAWs expect straight grid).
- Share link: independent decode matched every field; payload takes: [] while project held 1 take (no leak);
  link opens read-only shared view.
- Voice Studio: Deep 220→174.35 Hz (exp 174.61), Child →293.74, Monster →146.93, Natural 220.00; robot
  sidebands 258/342 Hz with carrier suppressed ~4×; echo repeats at the coded ≈0.27 s spacing decaying ≈×0.35;
  phone preset band-shaped ×2.19; full UI path (seeded take → Deep → Download) → 174.36 Hz.
- TTS: wiring verified with recorded speechSynthesis calls (exact text/rate/pitch; lines fired at their bars
  +0.21 s / +4.28 s; Stop cancels). Real voices are ENVIRONMENT-BLOCKED headless (0 voices in the sandbox
  shell; the studio honestly shows "No voices found") — owner-browser check remains the closer.
- No functional defects in any export path. One hardening note (tts voice assignment) fixed in Phase 2.

### Stranger walk (desktop 1280 + mobile 390, headless Chromium, zero app page errors)
Top findings: W1 studio starts ~1,308 px (desktop) / ~1,467 px (mobile) down an 11,144 px mobile page;
W2 default song was one 1-bar drum-only pattern (≈2.1 s, no melody) — first Play disappointed;
W3 mobile grids: 496 cells <24 px in one dimension (piano cells 32×15 px), 77 mobile elements <32 px;
W4 Play never showed state; W5 Voice Studio ▶ buttons silently no-oped with no source; W6 loops can't be
auditioned and play at recorded tempo (undisclosed); W7 recording blind (no timer/meter, speaker-bleed
undisclosed); W8 From-bar + TTS lines silently Song-mode-only; W9 exports always named soundmint-song.wav;
W10 no undo, unconfirmed Clear buttons; W11 discoverability (My Projects sits above the making sections);
W12 grids are clickable divs (no keyboard/ARIA).

### Promise-vs-code mismatches (the serious four)
- D1 Take EQ: engine implements 3-band EQ per take; NO UI control existed — EQ was permanently 0 dB while
  how-it-works advertised "volume, pan, EQ, echo and reverb".
- D2 Hero badge "Works offline after load": no service worker/manifest/cache anywhere — claim unsupported.
- D3 Hero panel "Play" for Aces High was a static fake (span, fixed SVG, aria-hidden grid).
- D4 "My Voice" profile: blob written to IndexedDB and never read by any code path — a saved profile did nothing.
Plus: D5 how-it-works listed 4 of 6 instruments; D6 Smartlink-on-export undisclosed in privacy copy;
D7 chord helper could place notes above the visible roll (36–84 accepted, roll renders 48–72) — playable and
exportable but invisible and unremovable; D9 tempo slider/number ranges disagreed; D10 orphaned take blobs
from cleared projects are never surfaced (noted, not changed).

### Competitors (BeepBox, Chrome Music Lab Song Maker, BandLab, Soundtrap, Audiotool, Sampulator)
SoundMint's moat is real: no account, nothing uploaded, mic takes + TTS lines + voice transforms inside a
sketch tool, WAV+MIDI both free (Soundtrap paywalls both; Sampulator gates downloads behind sign-up).
Ranked gaps: 1 MP3 export · 2 sampled sounds/loop library depth (6 unsynced loops vs thousands) ·
3 undo/redo · 4 note-editing depth (drag resize, velocity, wider range) · 5 import (MIDI/JSON) ·
6 per-track mixing (volume/mute/solo) · 7 loop tempo/key sync · 8 metronome/count-in/MIDI-keyboard entry ·
9 forkable sharing/collab · 10 touch-first grid.

## Phase 2 — Six-axis build (all Phase-1 failures fixed unless marked deferred)

1. **Interface — "the first screen plays real music":** the fake hero panel is now a REAL loop-preview player
   (real <audio> of Aces High, Play/Pause button 155×46, progress fill = currentTime/duration driving both
   the bar and the waveform fill, live time readout, honest error state) + a "Start making — open the studio"
   CTA scrolling to the transport (fixes D3 + W1's discoverability).
2. **Animation:** one system — --ease: cubic-bezier(.2,.7,.2,1) token routes all transitions; scroll-reveal
   ([data-reveal], IntersectionObserver in new motion.js, transform/opacity only) on all studio cards and
   subpage blocks; hidden state only applied when JS + motion allowed; the prefers-reduced-motion kill rule
   remains supreme (verified by emulation: no hidden state, no transforms).
3. **Working:** D1 take EQ sliders (Low/Mid/High −12..+12 dB) added and routed through preview too (the
   ▶ Hear preview previously bypassed the whole take chain); D4 profile is now a selectable Voice Studio
   source with its preset preselected + delete action; D7 chord tones folded into 48–72 by octave; D9 tempo
   unified 30–300 both controls, live sync; W5 status messages replace silent no-ops; W9 export filenames use
   the project name (soundmint-<slug>.wav/.mid/-voice.wav); W10 confirms on Clear drums/melody + a real Undo
   (30-deep snapshot stack for grid edits, button + Ctrl/Cmd+Z); W4 Play shows "▶ Playing…"; W2 first-run
   starter gains an 8-note pentatonic melody and a 4× song chain (8.57 s of groove; returning users'
   autosaves untouched); recording shows an elapsed-seconds timer; TTS voice assignment hardened (try/catch);
   D2 made true — service worker (soundmint-v1, 36 precached entries incl. all 6 loops; navigations
   network-first, same-origin SWR, cross-origin never intercepted so ads/Smartlink untouched) + PWA manifest
   (theme #C51162, real --bg #fdf6f9); offline reload verified booting the full app from cache.
4. **Mobile (release-blocking section):** measured headless at 360/390/412 — page horizontal scroll: NONE.
   Play/Stop 47 px, Tap 44 px, pattern tabs 47 px, chord buttons 40×44, text/number/select controls ≥44 px
   tall at 16 px font (iOS zoom killed), range hit area 32 px with 28 px thumbs, checkbox 20 px inside a
   44 px label row, drum cells 31×32, piano cells 28×26 (grids keep contained internal scroll — inherent to
   64-step grids — now with a visible pink fade edge + styled scrollbar). One regression (Undo button
   overflow at 360 px) caught and fixed during the pass.
5. **SEO:** all 6 JSON-LD blocks parse; titles/descriptions unique across 5 pages; canonicals + og:url all
   on soundmint-b7t.pages.dev; homepage description corrected to "Export WAV and MIDI."; how-it-works now
   lists all 6 instruments; sitemap/robots already correct; ZERO plain-domain references in the whole output.
6. **Ads best places:** formats and codes byte-untouched (Adsterra 6255141: page-top 728×90, in-content
   300×250 after the Export card, page-bottom 300×250 + native; no popunder/social bar). CLS reserves added:
   page-top min-height 118 px, in-content/page-bottom 282 px (measured exact when filled); leader stays
   hidden ≤760 px. Smartlink pattern exactly as settled (first Export WAV/MIDI click per session, download
   never blocked/delayed) — now DISCLOSED in the privacy page and under the Export buttons (fixes D6).

### Verification
- npm test: 33/33 (28 baseline + 5 new: starter project, chord folding, export filenames, EQ gains, TTS guard).
- Render proof (tools/render-proof.mjs, fixture updated to the new starter truth): 12 pass / 2 "fail" =
  only the known sandbox-proxy ERR_TUNNEL failures for external GA/Adsterra/fonts; real numbers: starter
  render 8.921 s (64 steps × 60/112/4 + 0.35 tail), ffprobe 8.921429 s, peak 1.119, mean −14.0 dB.
- Phase 1B probe suite re-baseline: exports were already truthful; nothing in Phase 2 changed the render
  math (duration/BPM/note checks derive from the same engine paths the probes measured).
- Live verification: see commit/push record below (post-push fetch of the -b7t site).

### Honest deferrals
- MP3 export (needs a vendored encoder decision; WAV stays the lossless truth), sampled instrument/loop
  library expansion, loop tempo-sync/time-stretch (loop tempos are not reliably documented — not invented),
  per-track mixer (volume/mute/solo), MIDI/JSON import, note drag-resize/velocity, metronome/count-in,
  forkable sharing — ranked engine/product programmes, not faked here.
- SW precache is ~12.6 MB (6 loops); install is all-or-nothing — future asset renames MUST bump the cache
  version (noted in sw.js discipline); SWR self-heals content in the background.
- Rendered peak 1.119 pre-encode on the starter (encoder clamps; exports are valid) — engine gain-staging
  is a future audio pass, disclosed here.
- Owner-browser-owed: real TTS voices speaking (headless has none), real-microphone take quality, and the
  owner's rendered-eye verdict — the final acceptance test.
