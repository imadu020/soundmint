/* SoundMint — ad loader. Adsterra wired 5 Dec 2026 (site 6255141).
   page-top = 728x90 banner · in-content = 300x250 banner (studio/results
   area, below the Export card) · page-bottom = 300x250 banner + Native banner
   (below content). Empty slots remove themselves — nothing shows.
   No popunder, no social bar.
   Download pattern (7 Dec 2026): the site's real Smartlink — the same URL
   labelled "Sponsored" in every footer — opens once per session in a new
   tab when a genuine download button (Export WAV, or Export MIDI since
   the Beyond-Winners wave) is clicked. The download itself is never
   blocked or delayed. */
window.ADS_CONFIG = {
  smartlink: "https://araplhn.org/4/a900d2e56fe69ee354db199b00657ed5",
  slots: {
    "page-top": "<script>atOptions={'key':'fa82d2c1f2fb371206c29a282ff524b3','format':'iframe','height':90,'width':728,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script>",
    "in-content": "<script>atOptions={'key':'fa82d2c1f2fb371206c29a282ff524b3','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script>",
    "page-bottom": "<script>atOptions={'key':'fa82d2c1f2fb371206c29a282ff524b3','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script>",
    "native": "<script async fetchpriority=\"high\" data-cfasync=\"false\" src=\"https://bauval.org/21/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script><div id=\"container-fa82d2c1f2fb371206c29a282ff524b3\"></div>"
  }
};
/* 16 Dec ads fix: Native split out of page-bottom into its own "native"
   slot near the tool/result; sequential loader below. Existing keys only. */
/* Loader (16 Dec fix): slots load ONE AT A TIME. The banner units share the
   global `atOptions`; injecting them together let a later unit's config
   overwrite an earlier one before its script ran, so at most one banner
   could show. Sequential loading keeps each config with its script.
   - "Advertisement" label only when an ad actually fills (.filled).
   - A slot whose ad never fills removes itself after 20s (was 4.5s /
     never, which deleted slow ads or left labelled empty boxes).
   - A slot hidden by CSS at this width (728px leader on phones) is
     not loaded at all — no invisible impressions. */
(function () {
  var cfg = window.ADS_CONFIG;
  if (!cfg || !cfg.slots) return;
  function filled(el) {
    var ok = false;
    el.querySelectorAll("iframe").forEach(function (f) {
      if (f.offsetHeight > 0) ok = true;
    });
    if (!ok) {
      el.querySelectorAll("[id^='container-']").forEach(function (c) {
        if (c.childElementCount > 0 && c.offsetHeight > 0) ok = true;
      });
    }
    return ok;
  }
  function watch(el) {
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      if (filled(el)) { el.classList.add("filled"); clearInterval(t); }
      else if (tries >= 40) { clearInterval(t); el.remove(); } /* 20s */
    }, 500);
  }
  /* Download pattern: on a genuine Export WAV click, open the Smartlink
     once per session in a new tab. This listener only adds that open — it
     never prevents, blocks or delays the export/download itself. */
  function wireDownload() {
    var url = cfg.smartlink;
    if (!url) return;
    /* Export WAV and Export MIDI are both genuine downloads: the same
       once-per-session Smartlink open applies to either, and whichever
       is clicked first uses up the one open. Neither download is ever
       prevented, blocked or delayed. The Make-a-Song tab's Download WAV /
       Download MIDI buttons (mkDlWav / mkDlMidi) are genuine downloads of
       the same kind, so they share the same single once-per-session open. */
    ["btnExportWav", "btnExportMidi", "mkDlWav", "mkDlMidi"].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", function () {
        try {
          if (sessionStorage.getItem("soundmint-smartlink-opened")) return;
          sessionStorage.setItem("soundmint-smartlink-opened", "1");
        } catch (e) { /* storage unavailable: still open once per page load */ if (wireDownload.opened) return; wireDownload.opened = true; }
        window.open(url, "_blank", "noopener");
      });
    });
  }
  function run() {
    var queue = Array.prototype.slice.call(document.querySelectorAll(".ad-slot[data-slot]"));
    (function loadNext() {
      var el = queue.shift();
      if (!el) return;
      var code = cfg.slots[el.getAttribute("data-slot")];
      if (!code) { el.remove(); loadNext(); return; }
      if (getComputedStyle(el).display === "none") { loadNext(); return; }
      var label = document.createElement("div");
      label.className = "ad-label";
      label.textContent = "Advertisement";
      var body = document.createElement("div");
      body.className = "ad-body";
      body.innerHTML = code;
      el.appendChild(label);
      el.appendChild(body);
      watch(el);
      var scripts = Array.prototype.slice.call(body.querySelectorAll("script"));
      (function runScript() {
        var old = scripts.shift();
        if (!old) { loadNext(); return; }
        var s = document.createElement("script");
        for (var i = 0; i < old.attributes.length; i++) {
          s.setAttribute(old.attributes[i].name, old.attributes[i].value);
        }
        if (old.textContent) s.textContent = old.textContent;
        var advanced = false;
        function advance() { if (!advanced) { advanced = true; runScript(); } }
        if (s.src) {
          s.onload = advance;
          s.onerror = advance;
          setTimeout(advance, 4000); /* never stall the queue */
        }
        old.replaceWith(s);
        if (!s.src) advance();
      })();
    })();
    wireDownload();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else { run(); }
})();
