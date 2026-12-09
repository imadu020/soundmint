# SoundMint realism upgrade — 9 Dec 2026 (queue 71)

Owner's order: "make better SoundMint by making full realistic world-like
music." This record is what changed, how it was verified by audio
analysis (not just code reading), and where the honest ceiling still is.

## What changed

**1. Real instruments (samples, not oscillators).** `assets/samples/`
ships 112 OGG files (4.1 MB, load-on-demand, never precached): grand
piano, steel guitar, fingered bass, string ensemble (looped sustain) and
a 15-hit acoustic drum kit — all rendered note-by-note from the FluidR3
soundfont with FluidSynth (`tools/build-samples.py` reproduces the
pack). Two velocity layers per melodic note. Chiptune stays synthesized
(that is the sound of chiptune); synth voices remain as the fallback for
any sample not yet decoded.

**2. Human performance.** A new deterministic performance layer
(`assets/js/performance.js`) sits between the score and the sound: the
project file, MIDI export and share links are untouched, but playback
and WAV export share one performed event list with velocity curves
(downbeat accents, phrase arcs), micro-timing (drums ±~3 ms, lead
±5.5 ms, feel profiles — laidback / driving / gentle), pad strumming,
bass locked to the kick's timing at the same step, ghost snares,
phrase-end fills (snare builds, tom descents, hat rolls) and a crash on
the bar line after a fill.

**3. Real arrangement.** The composer now puts the bass line on the
drum pattern's actual kick steps (walking to the fifth at bar ends),
adds chord extensions where the genre wants them (jazz/lo-fi 7ths,
cinematic add9), and writes a plucked countermelody against the lead in
verse/chorus for pop, rock, electronic, hip-hop, cinematic and jazz.

**4. Studio mix + mastering.** Five-bus mix (drums / bass / melody /
pads / chip) with per-bus EQ, compression on drums and bass, a seeded
convolution reverb and a tempo-style delay send; the export is
loudness-normalised with a K-weighted (BS.1770-style) measurement to
−14 LUFS with a −1 dBFS peak ceiling.

**Honesty kept:** the site still says, in plain words, that SoundMint is
an instrumental composer that cannot sing. The maker player plays the
rendered WAV itself, so what you hear is exactly what you download.

## Audio evidence (same seeds, rendered and measured)

`tools/analyze-audio.py` over WAVs rendered in headless Chromium —
OLD = the pre-upgrade product (old composer + old engine at 80b9de2),
OLDENGINE = today's arrangement through the old engine (isolates the
sound), NEW = the full upgrade:

| Song | Version | LUFS | Peak dBFS | Spectral centroid | Onsets |
|---|---|---|---|---|---|
| Pop (seed 7) | OLD | −5.3 | 0.0 (clipped) | 1,895 Hz | 146 |
| | OLDENGINE | −6.2 | 0.0 (clipped) | 2,010 Hz | 146 |
| | **NEW** | **−13.9** | **−2.3** | **2,880 Hz** | **150** |
| Rock (seed 9) | OLD | −5.4 | 0.0 (clipped) | 1,252 Hz | 165 |
| | OLDENGINE | −5.8 | 0.0 (clipped) | 1,346 Hz | 162 |
| | **NEW** | **−13.9** | **−2.8** | **2,608 Hz** | **169** |
| Lo-fi (seed 3) | OLD | −3.8 | 0.0 (clipped) | 746 Hz | 143 |
| | OLDENGINE | −3.9 | 0.0 (clipped) | 739 Hz | 143 |
| | **NEW** | **−14.0** | **−3.7** | **1,869 Hz** | **157** |

Reading: the old engine slammed everything to full scale (0.0 dBFS
peaks, −4 to −6 LUFS — harsh and clipped). The new engine lands on the
streaming loudness norm with clean headroom, roughly doubles the
spectral brightness (real instruments' harmonics), and the extra onsets
are the performance layer's ghost notes and fills — most audible in the
sparse lo-fi song (143 → 157).

`tools/realism-proof.mjs` (14/14): sample files are genuinely fetched
and decoded for renders; two renders of the same song agree to a max
difference of 0.0007–0.0009 (≈ −63 dBFS — Chromium's offline renderer
leaves float dust between identical renders; any real difference, like
a missing instrument, is orders of magnitude larger); sampled and
synth-only renders have identical length; mastered loudness measures
exactly −14.00 LUFS in the proof's own K-weighted meter.

Every sample was pitch-verified by FFT against its expected frequency
(fundamentals confirmed at exact pitch; no wrong-octave renders), and
all 112 files are non-silent and unclipped.

## Tests

- `npm test`: 33/33 + 19/19 + 17/17 (the new `tests/perf-tests.mjs`
  covers performance determinism/faithfulness, bass-on-kick,
  countermelody, jazz 7ths, loudness maths and the sample pack).
- `tools/realism-proof.mjs`: 14/14.
- `tools/maker-proof.mjs`: 30/30 (front door unchanged; player ==
  download).
- `tools/render-proof.mjs`: 12 passed, 2 failed — the 2 failures are
  `ERR_TUNNEL_CONNECTION_FAILED` console errors for external resources
  (analytics/ads/fonts) through the sandbox proxy; the pre-upgrade code
  shows the identical 2 failures in this environment.

## Licences (every shipped sound)

- **FluidR3_GM.sf2** — © 2000–2002, 2008 Frank Wen, **MIT licence**.
  Source of all sampled instruments and drum hits. Full MIT text in
  `LICENCES.md`. (GeneralUser GS was evaluated and rejected: its
  licence bars redistribution of portions of the font.)
- **Kevin MacLeod loops** — CC BY 4.0, unchanged, credited in
  `LICENCES.md` and on the loops page.
- Everything else is synthesized live (chiptune voice, fallback voices,
  the generated convolution impulse) or the user's own recordings.

## The honest ceiling

- The sample set is browser-sized: one piano, one guitar, one bass, one
  string ensemble, one drum kit, two velocity layers, notes every minor
  third (nearest-neighbour pitch shifting between them). A studio DAW
  library is gigabytes; this is 4.1 MB that loads on demand.
- No sung vocals — by design and by the site's own printed honesty
  line. No Suno-class claims are made anywhere on the site.
- Live Studio playback starts instantly on synth voices if samples are
  still decoding and swaps to the sampled band within a beat; exports
  always wait for the full band, so downloads are always the sampled
  performance.
- Two exports of the same song agree to ≈ −63 dBFS (browser float
  dust), not to the last bit — inaudible, and the player and the
  download are the same single render anyway.
