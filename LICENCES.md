# SoundMint — licences and credits

## MP3 encoder (assets/js/vendor/lame.min.js)
Score Mode's MP3 export uses **lamejs** 1.2.1, the JavaScript port of the
LAME MP3 encoder, used under the **LGPL** — https://github.com/zhuker/lamejs
It runs entirely on the visitor's device; no audio leaves the browser.

## Built-in backing loops (assets/loops/)
All tracks are 90-second loops cut from works by **Kevin MacLeod** (incompetech.com),
licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**
— https://creativecommons.org/licenses/by/4.0/
They are shared with the Playpocket fleet library, where the same attribution applies.

| File | Track |
|---|---|
| aces-high-loop.mp3 | "Aces High" — Kevin MacLeod |
| big-mojo-loop.mp3 | "Big Mojo" — Kevin MacLeod |
| bit-quest-loop.mp3 | "Bit Quest" — Kevin MacLeod |
| carefree-loop.mp3 | "Carefree" — Kevin MacLeod |
| ice-flow-loop.mp3 | "Ice Flow" — Kevin MacLeod |
| take-the-lead-loop.mp3 | "Take the Lead" — Kevin MacLeod |

If you publish a song that uses a built-in loop, keep the credit
("Music by Kevin MacLeod, CC BY 4.0") in your description.

## Sampled instruments (assets/samples/)
The piano, steel guitar, fingered bass, string ensemble and drum kit are
real recorded samples rendered from the **FluidR3** soundfont
(FluidR3_GM.sf2), © 2000–2002, 2008 **Frank Wen**, used under the **MIT
licence** below. The samples were rendered note-by-note with FluidSynth
and are rebuilt by `tools/build-samples.py`; only the notes SoundMint
ships are included. The MIT licence for FluidR3:

```
Copyright (c) 2000-2002, 2008 Frank Wen

Permission is hereby granted, free of charge, to any person obtaining a
copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be included
in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Everything else is synthesized or yours
- The chiptune voice is synthesized live by the Web Audio API (that is
  the sound of chiptune), and the synth voices remain as the fallback
  for any sampled note that has not loaded yet.
- Text-to-Audio voices belong to the user's own device/browser speech system.
- Recordings belong to the user who made them and never leave their device.

## SoundMint code
SoundMint's own source in this repository is the product of the WebMint fleet.
