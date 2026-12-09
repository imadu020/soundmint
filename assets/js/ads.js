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
    "page-bottom": "<script>atOptions={'key':'fa82d2c1f2fb371206c29a282ff524b3','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script><script async fetchpriority=\"high\" data-cfasync=\"false\" src=\"https://bauval.org/21/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script><div id=\"container-fa82d2c1f2fb371206c29a282ff524b3\"></div>"
  }
};
(function () {
  var cfg = window.ADS_CONFIG || { slots: {} };
  function fill(slot) {
    var code = cfg.slots[slot.getAttribute("data-slot")];
    if (!code) return false;
    var label = document.createElement("div");
    label.className = "ad-label";
    label.textContent = "Advertisement";
    slot.appendChild(label);
    var box = document.createElement("div");
    box.innerHTML = code;
    slot.appendChild(box);
    /* Adsterra codes are script tags — re-run them so they execute */
    box.querySelectorAll("script").forEach(function (old) {
      var s = document.createElement("script");
      for (var i = 0; i < old.attributes.length; i++) {
        s.setAttribute(old.attributes[i].name, old.attributes[i].value);
      }
      s.textContent = old.textContent;
      old.replaceWith(s);
    });
    slot.classList.add("filled");
    return true;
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
    document.querySelectorAll(".ad-slot[data-slot]").forEach(function (slot) {
      if (!fill(slot)) {
        /* No code yet: remove the empty slot so no blank box ever shows */
        setTimeout(function () { slot.remove(); }, 4500);
      }
    });
    wireDownload();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else { run(); }
})();
