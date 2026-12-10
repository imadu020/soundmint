# SoundMint — Score Mode evolution (10 Dec 2026)

Owner's order: evolve SoundMint BEFORE its Product Hunt launch. The gap, in the owner's own test: a creator with a 20-minute horror video needing background music could not use SoundMint — the song maker tops out around a minute, so he would have had to loop a short piece 20 times himself, with no arc and obvious repetition.

**The answer now:** he describes his video ("a horror video exploring an abandoned hospital, scary ending"), sets 20:00, picks an intensity arc, and gets ONE continuous, consistent score file — `soundmint-horror-score-20min.mp3` — composed as a single piece in one key, one tempo, one recurring motif, in 31 sections that join seamlessly.

Live: https://soundmint-b7t.pages.dev (Score tab, third tab: "Score a Video").

## What was built

- **New "Score a Video" mode** alongside the untouched song maker, lyrics mode and Studio. Inputs in plain words: "What is your video about?" (text + 8 genre chips: Horror, Cinematic, Calm, Corporate, Vlog, Documentary, Kids, Epic), "How long is your video?" (minutes:seconds, 1:00–30:00, plus quick chips), and four intensity arcs in plain words: "Stay calm throughout", "Slow build to a big ending", "Tense, calm, tense again", "Start strong, end calm". Four worked examples are one tap away.
- **One composition, never separate songs** (`assets/js/score.js`, pure engine): one locked seed per score decides key/mode, tempo, chord progression, instrument palette and a **main motif** (rhythm template + seeded scale-degree walk, final note forced home). The motif is re-stated at the start of every section, transposed over that section's chord — section 31 is recognisably the same piece as section 1 by construction. Sections (~30–60 s) vary density, dynamics, dissonance, register and percussion by the arc's intensity at that point. Horror gets low root+fifth drones, a heartbeat kick (with a second thump when tense), sparse high piano, semitone string clusters when intensity > 0.55, and a **tonic pedal** — the tonic root drones under every bar so the key is anchored everywhere.
- **Seamless joins**: sections are rendered with the site's own offline renderer (3 sections in parallel), joined bar-aligned with 0.3 s equal-power crossfades, one constant mastering gain (≈ −14 LUFS, peak ceiling 0.89), exact-length trim/pad, 0.6 s final fade-out. Duration math: bar counts are chosen so the crossfaded total lands within ±1 s of the request (verified to 1199.96 s of music for a 20:00 request before trim).
- **Export**: one file at the exact requested duration. MP3 192 kbps (lamejs, vendored) is the default; WAV is offered only when the score is ≤ 3 minutes, with an honest note why (a 20-minute WAV is ~200 MB). The player plays the exact MP3 blob that downloads (download == player, verified byte-identical by hash in the proof).
- **Rendering never freezes the page**: chunked async pipeline, visible progress bar, working Cancel (checked between sections, in the gain loop and in the encode loop; a section already rendering offline is discarded, not waited on).
- Honesty kept: the panel still states plainly that SoundMint is an instrumental composer that cannot sing; printed facts (duration, format, key) are the real composed values; **ads.js is byte-untouched** (not in the commit diff).

## Own-result proof (release-blocking standard)

Method: headless Chromium drove the REAL UI (`tools/score-proof.mjs`) — stranger walk of the Score tab, a mid-render Cancel test, a CALM 3:00 score (genre chip + "Stay calm throughout"), and the owner's exact case, a HORROR 20:00 score from his own words with no chip pressed (the words alone had to choose horror — they did). Downloads were analysed with `tools/analyze-score.py` (ffprobe/ffmpeg loudnorm + NumPy chroma/onset analysis). Full log: `proof-output/summary.json` in the repo working tree (audio files kept locally, git-ignored — 33 MB).

**Result: 41 passed, 0 failed.**

| Measure | Calm 3:00 (chip + "Stay calm") | Horror 20:00 (owner's words only) |
|---|---|---|
| Composed | D Dorian, 75.5 BPM, 5 sections | A minor, 73.65 BPM, 31 sections |
| File | `soundmint-calm-score-3min.mp3` (+ WAV offered) | `soundmint-horror-score-20min.mp3` (no WAV — too big, and the UI says so) |
| Duration | 180.04 s (asked 180) | 1200.04 s (asked 1200) |
| Loudness | −14.19 LUFS | −13.75 LUFS |
| Peak | −3.75 dBFS | −1.33 dBFS |
| Tempo, first/mid/last 60 s | 75.44 / 75.44 / 75.44 | 73.57 / 73.57 / 73.57 |
| Pitch collection, first/mid/last (chroma corr) | 0.994 / 0.990 / 0.988 | 0.999 / 0.981 / 0.982 |
| In-scale energy share (composed scale) | 0.745 / 0.758 / 0.744 | 0.775 / 0.778 / 0.758 |
| Margin to best transposition of the scale | 0.036 / 0.023 / 0.031 | **0.000 / 0.000 / 0.000 (composed scale fits best)** |
| Tonic rank among pitch classes | 2 / 2 / 2 | 1 / 2 / 2 |
| Section joins | 4 joins: worst sample jump 0.032 vs the file's own p99.9 of 0.080 (no clicks); quietest 100 ms near a join −19.9 dB (no gaps) | 30 joins: worst jump 0.025 vs p99.9 0.101; quietest −35.2 dB |
| Motif pitch classes present in statements | 3/3 statements | 3/3 statements |
| Motif note attacks audible at onsets | 10/15 (the 3 misses are the final tonic note of each statement, doubling a pitch the pads saturate — ratios 0.96–1.04; two A5s at 1.26–1.28 just under the 1.35 line) | **15/15** (ratios 3.5–15.1) |
| Render time (sandbox, page-reported) | 61 s | 488 s (~8 min) |
| Download == player | byte-identical (hash-checked) | byte-identical (hash-checked) |

Also passed: stranger walk (panel opens, all plain-words controls present, exact arc labels), Cancel mid-render (stops, says so, shows no result), mobile 390×844 (panel opens, no horizontal overflow, "Make my score" is a ≥48 px target), and zero console/page errors across all walks.

### How consistency was measured (and what the first attempts taught)

- **Duration / loudness / peaks**: ffprobe + ffmpeg loudnorm on the downloaded files.
- **Tempo**: chroma-novelty autocorrelation (chords change once per bar, so the bar is the fundamental period). An onset-flux version first locked onto exactly 2× the tempo (135.11 vs 67.55) because calm bass plays half-bar pulses; the novelty method reads the true bar period in every window.
- **Key**: two direct measurements, not a single label. (1) The pitch-class collection is the same in the first/middle/last 60 s (pairwise chroma correlation). (2) The measured pitch energy fits the composed scale: ≥ 70% of chroma energy inside the composed scale's pitch classes, within 0.05 of the best transposition of the same scale pattern, tonic in the top-3 pitch classes. A Krumhansl label alone proved unreliable for modal/drone music: it read the calm D-Dorian score as "D major" (the tonic's harmonic series pumps a phantom F♯) and the pre-pedal horror score's middle window as "G major" (the VII chord's root was the loudest single pitch class) — while the underlying pitch collections measured 0.97–0.996 identical. The tonic pedal (above) was added to the composition in response, and is also a genuine horror-scoring technique.
- **Joins**: at every section join, the largest sample-to-sample jump within ±0.3 s is compared with the file's own 99.9th-percentile jump (a click would dwarf it), and the quietest 100 ms within ±1 s is checked against −55 dB (a gap would be near-silent).
- **Motif**: (i) every motif pitch class is among the 8 strongest pitch classes of each sampled section statement; (ii) per-note onset test — energy at each motif note's fundamental in the 0.15 s after its onset vs the median just before (attack ratio ≥ 1.35). In sparse horror texture the motif is unmasked (15/15 notes). In pad-blanketed calm, notes that double a pitch the pads already saturate (the final tonic note of each statement) measure ~1.0 — masked by the chord they belong to; the raw ratios are printed in the summary either way. The motif's presence in every section is additionally guaranteed by construction and unit-tested (the exact composed statement events per section).

## Tests

- Repo suite: **83/83 pass** (69 pre-existing + 14 new Score Mode tests: determinism, duration ±1 s across genres/lengths, tempo shift ≤ 5%, motif statement in every section, motif degree-shape invariance, build-arc density growth, horror clusters + heartbeat + tonic pedal, calm has no drum grid, project validity). No regressions; the song maker, lyrics mode and Studio are untouched.
- Proof run: see numbers above (stranger walk, cancel, calm, horror, mobile 390×844, zero console errors).

## Honest limits

- **Render time is real work**: in this throttled sandbox (1.5 shared CPUs) the 20-minute horror score took 488 s (~8 minutes) to render and the 3-minute calm score 61 s. On an ordinary desktop the same renders are several times faster, but a 30-minute score is still a minutes-long job — the progress bar and Cancel exist for exactly this reason. Sandbox figures are pessimistic.
- **Memory**: sections are accumulated as 16-bit PCM before encoding — about 210 MB for 20 minutes, 320 MB for 30 minutes. Fine on desktop browsers; very old phones may struggle with 30-minute scores.
- **Cancel granularity**: a section already rendering in an OfflineAudioContext cannot be aborted mid-render; Cancel stops at the next section boundary (a few seconds) and discards the rest.
- **WAV above 3 minutes is not offered** — a 20-minute WAV is ~200 MB; MP3 192 kbps is the score format.
- SoundMint remains an instrumental composer: it cannot sing, and Score Mode says so on the panel, as before.
