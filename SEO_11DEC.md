# SoundMint — Enhancement + SEO/Query Pass (11 Dec 2026)

Pre-Product-Hunt (Tue 15 Dec) pass. Live only: https://soundmint-b7t.pages.dev
(plain soundmint.pages.dev is unrelated — zero references in output, grep-verified).
Honest ceiling unchanged everywhere: instrumental composer, cannot sing.
`assets/js/ads.js` byte-untouched (md5 6c8a9194e86c2ac4192f02076bc55a2a before and after).

## 1. Keyword/query research (evidence, 11 Dec 2026)

Demand labels are relative, from SERP density/roundups — no invented volumes.

| Query cluster | Evidence | SoundMint answer |
|---|---|---|
| ai song maker free / free AI song maker no sign up | Roundups now lead with download/rights limits: "most free tiers ban commercial use"; Suno free = 50 credits/day, **no monthly downloads** since 3 Sep 2026, personal use, Suno keeps ownership; Udio downloads **disabled on every plan** since 29 Oct 2025 (UMG settlement) | Homepage already targets it; new comparison guide states the limits fairly, incl. where Suno wins (vocals) |
| background music generator | Competitor pages converge on: describe mood → set exact length → instrumental → MP3. Caps are short: RaoMusic 10–360 s, Seedaudio/Sonilo 1–360 s, Adobe Firefly 5 s–5 min; Mubert/SOUNDRAW commercial use is paid-plan | Score Mode's 1:00–30:00 single continuous piece is the differentiator — new `/background-music-generator/` landing |
| royalty free music for youtube | Every competitor promises "royalty-free / monetization OK"; careful ones add "platform checks can still occur". YouTube warns "free" tracks can still be Content-ID flagged; monetised = commercial use | Landing + guide carry the honest version: composed fresh on-device, no watermark/fee/credit, **no claim-proof guarantee**, check platform rules |
| score my video / background music exact length | Exact-length is the headline feature on RaoMusic/Seedaudio/Firefly pages, but capped at ≤6 min; longer = loop or generate multiple tracks | 30-minute exact-length single piece, one theme — headline of the landing page |
| how to add background music to YouTube video (video-lane how-to) | Top guides: own track under voice, music ~18–24 dB below speech (15–25% slider on phone editors), ducking, 0.5–1 s fades, −14 LUFS, keep licence proof | New `/guides/background-music-for-youtube/` with those numbers + checklist |

Sources: savozi.com/best-free-ai-music-generators-2026 · saastrials.com/guides/free-ai-music-generators ·
mubert.com/blog/suno-vs-udio-free-tier-downloads-licence (rival vendor — flagged as such on the page) ·
raomusic.com/music-generator/youtube · seedaudio-ai.net/background-music-generator ·
adobe.com Firefly music page · hellothematic.com / reap.video / scora.fm add-music guides.

Top how-to queries for the video lane (future videos, one per key tool):
"how to add background music to a YouTube video", "how to make background music for a
20 minute video without looping", "free AI song maker download MP3 no sign up",
"how to turn lyrics into a song free".

## 2. Enhancement shipped

- **Prompt-to-song MP3 download** (the ranked competitor gap): "Download MP3" is now the
  primary result action — 192 kbps, encoded on-device with the vendored lamejs Score Mode
  already uses, from the **same rendered buffer the player plays**. WAV (lossless) and MIDI
  unchanged. Copy updated everywhere it was stale: hero badge, meta/OG description, FAQ
  (visible + schema), featureList, steps, text-to-song guide.
  Note: ads.js wires the once-per-session Smartlink to mkDlWav/mkDlMidi only; byte-untouched
  rule means MP3 does not open it, and the disclosure now says "first WAV or MIDI download".
- **3 genuine pages** (HowTo + FAQPage + Breadcrumb schema, CTA deep-links to the real tool):
  `/background-music-generator/` (landing), `/guides/background-music-for-youtube/`,
  `/guides/ai-song-maker-free-downloads/` (Suno/Udio/SoundMint, dated, sources linked).

## 3. On-page audit — findings and fixes

- Homepage had **two H1s** (Score panel) → demoted to H2 (existing `.hero h2` style).
- Subpages lacked **Twitter cards** and **og:image dimensions** (1200×630 verified) → added sitewide.
- Internal linking: new pages linked from homepage guide list + every footer; guides cross-link.
- Sitemap was stale (9 Dec, 10 URLs) → exact: 13 indexable URLs, lastmod 2026-12-11 (404 excluded).
- robots.txt already correct (allow all + sitemap on -b7t host).
- Titles/descriptions unique across 14 pages; canonicals + og:url all on soundmint-b7t.pages.dev;
  all JSON-LD parses; all internal links resolve (scripted audit); brand img alt="" aria-hidden (decorative).
- Mobile 390px: no horizontal overflow on home/new pages (one long CTA caught by proof, shortened);
  buttons ≥44px on checked pages. (Topbar nav links scroll within the bar — pre-existing, contained.)
- Speed: no new blocking assets; MP3 encoder loads on demand only on MP3 click; SW bumped
  `soundmint-v5` + new pages precached.

## 4. Own-result verification (`tools/seo-proof-11dec.mjs`, 14/14)

Headless Chromium drove the real UI; downloads analysed with ffprobe/ffmpeg:
- Prompt "calm piano song for studying" → player WAV 69.933 s; **MP3 download 69.982 s,
  192 kbps stereo 44.1 kHz, correlation 0.9556 with the player WAV** (lag −1100 samples =
  MP3 encoder delay) — same performance, not a re-render.
- Score Mode 1:00 calm → **60.029 s MP3** (asked 60), player bytes == download length.
- New pages 200 / one H1 / -b7t canonical; mobile 390 no overflow; zero app errors.
- Unit suite: **83/83** (33+19+17+14), no regressions.

## 5. Deferrals (honest)

- Studio-tab MP3 export (maker + score have it; Studio WAV/MIDI unchanged this pass).
- Smartlink on the new MP3 button — needs an ads.js edit, excluded by the byte-untouched rule.
- Genre prompt pages (`/make/lofi-song/`…) — still phase-2; thin pSEO risk stands.
- Owner-device checks remain: real mic singing over a song, rendered-eye verdict, PH launch-day check.
