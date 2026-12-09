# SoundMint — Prompt-to-Song Front + Studio Tab (9 Dec 2026)

Owner's order (9 Dec ~12:22 PKT): the Studio is for experienced people —
keep it as a Studio tab, make it more professional and easier to
understand; the MAIN thing is a simple front for normal users: give a
prompt (or paste a script/lyrics) and the song becomes ready. Best
keywords + SEO, competitor analysis, masterpiece standard.

Live: https://soundmint-b7t.pages.dev (the plain soundmint.pages.dev is
an unrelated third party — zero references to it anywhere, grep-verified
again this pass). Brand #C51162. Repo state at start: commit 7c4cf0a,
tests 33/33.

## Phase 1 — Competitor analysis (web-grounded, live pages/pricing fetched)

| Tool | Flow | Free vs paid | Loudest complaint |
|---|---|---|---|
| Suno | Simple prompt box / Custom (lyrics box + style box, [Verse]/[Chorus] tags); 2 takes per generation; player cards; Remix/Extend/Cover/stems | Free: 50 credits/day, no monthly downloads, non-commercial forever; Pro $10/mo: 2,500 credits, 20 downloads/mo | Credits burn on failed generations; download caps; free songs can never become commercial |
| Udio | Prompt or Custom Lyrics; 2 versions; best-in-class Extend/Remix/Inpaint editing | Free: 10 credits/day, 100/mo | **Downloads switched OFF on every plan (29 Oct 2025, UMG settlement)** — output is personal-use only; Trustpilot ~1.5/5 |
| Beatoven | Free-text mood/scene description → instrumental; section emotion shaping | Free = preview only, zero downloads; paid metered by download-minutes | Formulaic output; reports say the consumer service was discontinued in 2026 |
| Mubert | Prompt / image / link / chat → Track/Jingle/Loop/Mix | Free: 25 tracks/mo, 5 MP3 downloads, audible watermark, attribution required; commercial only at Pro $39/mo | Watermark; "pay $14 and still not commercial" |
| SOUNDRAW | Chip-picker (genre+mood+tempo+length), block-timeline energy editor | No free tier for downloads | Repetitive four-chord output |
| AIVA | 250+ preset styles or MIDI influence → layered instrumental + piano-roll editor | Free: 3 downloads/mo ≤3 min, AIVA keeps copyright; ownership only on Pro €33/mo | Sound quality; intimidating editor |
| Chrome Music Lab / BeepBox | Note grids, no prompt, no AI | 100% free, no account; WAV/MIDI export | Sketchpads, not songs (no chords/bass/structure) |
| BandLab + SongStarter | Full DAW + generative starter ideas | Studio core free with account; SongStarter 15 tokens/mo; you don't own SongStarter output | Free tier increasingly gated |

**The converged UX pattern** (what users now expect): one big input at
the top → style chips for people who can't describe music → a separate
lyrics box → generate → **player-first result cards** (title, play,
duration, tags) → a fixed verb set: Play · Vary · Edit · Download ·
Share → a library. The paywall everywhere else sits on outputs
(downloads, WAV, rights). SoundMint matches the pattern and wins the
last step outright: no sign-up, no credits, no download cap, no
watermark — and Udio currently offers zero downloads at any price.

**The honest feasibility line** (printed on the site, in the maker form
itself and on every guide): SoundMint is an **AI composer** — it turns
words into a real, original, playable, downloadable **instrumental**
song in the browser (chords, melody fitted to your lyrics' syllables,
bass, drums, verse/chorus arrangement). It **cannot sing**: cloud
vocal-AI runs large neural models on servers; a browser synth has no
such model, and the site never claims Suno-style sung vocals. The
singer-shaped hole is answered honestly: record your own voice over
the song in the Studio (Record/Voice Studio), free.

## Phase 2 — The simple front ("Make a Song", now the homepage default)

- **One door:** tabs at the top — **Make a Song** (default) / **Studio**.
  The maker hero: prompt box ("Describe your song"), mood chips
  (Happy/Sad/Calm/Energetic/Romantic/Epic), style chips (Pop, Rock,
  Electronic, Hip-hop, Lo-fi, Jazz, Folk, Cinematic), a "Paste your
  lyrics instead" expander with a lyrics box (section tags
  [Verse]/[Chorus]/[Bridge], one line per phrase, up to 40 lines),
  plain-word Feel (Gentle/Balanced/Driving) and Length
  (Short/Normal/Long) controls, one big **Make my song** button, six
  tappable example prompts, and the honest note in the same viewport.
- **The composer** (`assets/js/composer.js`, pure/deterministic, imports
  only core.js): keyword intent parsing (mood/genre/occasion/name);
  mood→BPM ranges (sad 66–84 … energetic 122–140) with genre/feel
  tweaks; mood→scale (sad→minor, happy→major/pentatonic, epic→harmonic
  minor/cinematic…); progression pools per mode; per-genre drum
  templates; pad chords + bass from `degreeChord`; seeded melody walks
  on the scale-tone ladder; song forms (Short 8 bars, Normal 20,
  Long 24) with chorus reuse and a Verse-2 variation. Lyrics mode:
  section parsing, and **exactly one melody note per syllable**
  (repeated lines get the identical melody, like a real chorus).
  Deterministic per (words + choices): the same words remake the same
  song; "Another variation" bumps the seed.
- **The result is a song, not a settings dump:** editable auto-title,
  big player first, facts line (key · BPM · length · section names),
  section chips, and the verb set — Download WAV, Download MIDI,
  Another variation, Share (link), Save to My Projects, Open in
  Studio. Lyrics songs also show the words back by section with the
  syllable count. The player and the WAV download are the **same
  rendered bytes** (one offline render; byte-identity proven below).
- **Open in Studio** is safe by construction: the visitor's current
  studio work is first backed up to My Projects (unless it's the
  untouched starter), then the song becomes the work-in-progress and
  its title becomes the Studio's project name.

## Phase 3 — The Studio tab (kept, upgraded)

- Same engine, same sections, **no feature loss** — all 33 baseline
  tests untouched and green; the 8 Dec render proof still passes
  (starter render 8.921 s exact; the 2 non-passes are the known
  sandbox-proxy ERR_TUNNEL failures for external fonts/GA/ads, the
  same class recorded on 8 Dec).
- New **"New here? Start here"** card at the top: three plain steps
  (pick a starter → press Play → change one thing) and four starter
  templates — Pop / Rock / Chill (composed by the new composer) and
  Empty — each loading through the same backup-first hand-off, so
  exploring can never lose work.
- Plain-language labelling was already largely in place from the 8 Dec
  pass; the tab itself now says what it is: "Studio — for people who
  make music", vs "Make a Song — describe it, we compose it".
- Hash routing: `/#studio`, `/#transport`, `/#make`, `/#lyrics`
  deep-link the right tab (share links `#s=` still open the Studio
  with the shared-song banner, verified).

## Phase 4 — SEO + keywords (researched, not stuffed)

Keyword map from live SERP research (demand labels are relative
estimates from SERP density/roundups — no invented volumes):
- **Homepage `/`** retargeted to the song-maker cluster — title
  "Free AI Song Maker — Make a Song from Text or Lyrics | SoundMint",
  H1 "Make a Song from Text or Lyrics — Free, No Sign-Up", meta
  description per research, WebApplication schema
  (MusicApplication + featureList) and a FAQPage schema matching the
  visible FAQ (lyrics question answered in two honest halves, the
  "free AI song maker with no sign-up" question verbatim, downloads,
  privacy, length, use-rights with a careful non-guarantee line).
- **`/studio/`** (new landing, WaveSpeed-pattern): "online music
  maker / beat maker online / piano roll online" cluster, badge row,
  feature blocks, Start-here block linking `/#studio`, FAQ + schema.
- **Guides** (HowTo + FAQPage schema, CTAs deep-link the tool mode):
  `/guides/lyrics-to-song/` (highest-intent cluster; the craft method
  — one phrase per line, section tags, syllable counts — is literally
  what the composer does), `/guides/poem-to-song/` (original worked
  poem + rights note), `/guides/text-to-song/` (prompt formula +
  6 example teardowns + the honest text-to-song vs text-to-music box).
- Sitemap now lists 9 URLs (lastmod 2026-12-09); service worker bumped
  to `soundmint-v2` and precaches the new pages + composer/maker
  assets; ads unchanged (formats/placements byte-identical) except the
  Smartlink's once-per-session download wiring now also covers the
  maker's two genuine download buttons — disclosed under the result
  and in the privacy page, exactly like the Studio's exports.

## Verification (coordinator-run, not worker-reported)

- **Unit tests: 52/52** — 33 baseline (untouched) + 19 composer tests
  (determinism, mood truth, lyrics syllable equality incl. repeated-line
  melody identity, validity sweep over 8+ combos, titles, parsing).
- **Headless proof `tools/maker-proof.mjs`: 30/30** (Chromium, real UI):
  - Stranger walk desktop (1280) + mobile (390): prompt box above the
    fold, one sentence → playable song; ~12 s of interaction including
    render; no horizontal overflow; zero app console errors (only the
    known external-proxy tunnel failures, filtered as on 8 Dec).
  - Own-result matrix (6 prompt/chip cases through the real UI): sad →
    minor scale, ≤90 BPM; energetic → ≥118 BPM; epic → cinematic +
    minor/harmonic; romantic → major/mixolydian 70–104 BPM; chips-only
    energetic+electronic → electronic ≥118 BPM. Calm renders sparser
    than energetic (7.5 vs 12.8 notes/bar).
  - Lyrics truth: tagged paste — **41 syllables → exactly 41 lead
    melody notes**, verse+chorus detected; untagged 8-line poem →
    notes == syllables, 2 sections.
  - Download == player: downloaded WAV **byte-identical** (length +
    sampled FNV hash) to the player's rendered bytes; ffprobe: PCM
    44.1 kHz stereo, duration = song duration + 0.35 s tail exactly.
  - Hand-offs: Open in Studio (title carried, song is the WIP,
    previous work auto-backed-up), Chill template loads a ≤96 BPM
    full song, share link opens Studio + banner.
  - Screenshots eyeballed: desktop hero, mobile hero, result card
    (a wedding prompt → "Wedding Song", G major, 90 BPM, 0:53,
    Intro·Verse·Chorus·Verse 2·Chorus·Outro).
- **Studio regression:** `tools/render-proof.mjs` — all functional
  checks pass (boot, transport, starter render 8.921 s, voice preset,
  ffprobe); its 2 error-count checks trip only on the sandbox proxy's
  external-resource tunnel failures (recorded identically on 8 Dec).
  The proof's boot URL now uses `/#studio` (the tab's deep link).

## Honest deferrals / notes

- One composer spec point was mathematically impossible as written
  (bass folded to [48,55] has no representative for some pitch classes,
  e.g. a B-root chord); the composer folds safely so every bass note is
  in scale and inside the hard [48,72] bound — flagged by the worker,
  accepted by the coordinator, covered by the validity sweep.
- No MP3 export (WAV is the lossless truth; MIDI covers editability) —
  same position as 8 Dec. No genre prompt pages (`/make/lofi-song/`…)
  or Suno comparison page yet: phase-2 SEO, only if each carries a
  working pre-loaded prompt — thin pSEO is the niche's main risk.
- Real-microphone singing over a generated song, and the owner's
  rendered-eye verdict, remain owner-device checks — as before, the
  final acceptance test is Imad playing with it himself.
