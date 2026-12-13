# SoundMint

A free, client-side browser **music studio + voice studio**. Static site for
Cloudflare Pages — no server, no uploads, no sign-up. Everything (synthesis,
recording, effects, export) runs on the user's device with the Web Audio API.

**Live:** https://soundmint-b7t.pages.dev · **Hard colour:** #C51162
**IndexNow key:** `d41bd0f3df90b03251475fab86fe40ce` (key file in repo root)

## What's inside
- **Beat studio** — step-sequencer drum machine (synthesized kick/snare/clap/
  hats/percussion), lookahead scheduler on the audio clock, tempo + tap +
  swing, patterns of 1/2/4 bars.
- **Piano roll** — 4 synthesized instruments (lead, bass, pluck, pad), key +
  scale helper with snapping, chord helper, song mode chaining patterns.
- **Loops library** — six Kevin MacLeod CC BY 90-second loops (see LICENCES.md),
  layerable with start bar, length, volume and trim.
- **Recording** — microphone takes over the beat, per-take volume/pan/EQ/echo/
  reverb, stored in IndexedDB on the device.
- **Text-to-Audio** — spoken voice lines using the device's own speech voices
  (Web Speech API; languages = whatever the device offers). Lines play live in
  Song mode. Honest limit, stated in the UI: browsers cannot bake
  speechSynthesis into an exported file, so lines are not in the WAV export.
- **Voice Studio** — record your own voice, save a "My Voice" profile locally,
  transform recordings (pitch, formant-style shift, robot, echo, reverb).
  Explicitly **not** AI voice cloning — the page says so.
- **Export** — OfflineAudioContext render of drums + melody + loops + takes
  to a downloadable WAV. Project autosaves to localStorage.
- **My Projects** — a named library of saved projects in localStorage
  (`soundmint.library.v1`): save the current project under a name, load it
  back, or delete it. Labelled in the UI as saved on this device only.

## Guides
- [Can you monetize AI music on YouTube?](https://soundmint-b7t.pages.dev/guides/monetize-ai-music-on-youtube/) — licence gate + YouTube disclosure/original-content rules, plainly.
- [Can I use AI music commercially?](https://soundmint-b7t.pages.dev/guides/can-i-use-ai-music-commercially/)
- [Free AI song makers compared](https://soundmint-b7t.pages.dev/guides/ai-song-maker-free-downloads/)

## Develop / test
```
npm test            # Node unit tests: timing, scales, chords, song model, DSP, WAV
node tools/render-proof.mjs   # headless Chromium: boot check + real offline render proof
```
The render proof needs `playwright-core` (installed outside the repo) and a
local Chromium; it serves the repo, drives the actual app modules in a real
browser, renders a known song, and verifies the WAV with ffprobe.
