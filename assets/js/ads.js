/* SoundMint — ad loader (20 Dec 2026, Imad ads order / ChatGPT Batch 9).
   Exactly ONE Native ad per page, near the tool/result. Existing Native
   key preserved (Adsterra site 6255141, wired 5 Dec 2026).
   Removed 20 Dec: 728/300 banners, footer Sponsored link, and the
   download-tab pattern — downloads now just save the file.
   No popunder, no social bar. Privacy + 404 carry no ads at all
   (no slot, this script not loaded there).
   - "Advertisement" label only when the ad actually fills (.filled).
   - An unfilled slot removes itself after 20s of being visible —
     no labelled empty box, no layout hole left behind. */
window.ADS_CONFIG = {
  slots: {
    "native": "<script async data-cfasync=\"false\" src=\"https://bauval.org/21/fa82d2c1f2fb371206c29a282ff524b3/invoke.js\"></script><div id=\"container-fa82d2c1f2fb371206c29a282ff524b3\"></div>"
  }
};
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
    var visibleTries = 0;
    var t = setInterval(function () {
      if (filled(el)) { el.classList.add("filled"); clearInterval(t); return; }
      /* Slot inside a hidden tab panel (homepage Studio/Score tabs):
         don't count that time against it — it can still fill when
         the visitor returns to the Make-a-Song tab. */
      if (el.offsetParent === null && getComputedStyle(el).position !== "fixed") return;
      visibleTries++;
      if (visibleTries >= 40) { clearInterval(t); el.remove(); } /* 20s visible */
    }, 500);
  }
  function run() {
    document.querySelectorAll(".ad-slot[data-slot]").forEach(function (el) {
      var code = cfg.slots[el.getAttribute("data-slot")];
      if (!code) { el.remove(); return; }
      var label = document.createElement("div");
      label.className = "ad-label";
      label.textContent = "Advertisement";
      var body = document.createElement("div");
      body.className = "ad-body";
      body.innerHTML = code;
      el.appendChild(label);
      el.appendChild(body);
      watch(el);
      body.querySelectorAll("script").forEach(function (old) {
        var s = document.createElement("script");
        for (var i = 0; i < old.attributes.length; i++) {
          s.setAttribute(old.attributes[i].name, old.attributes[i].value);
        }
        if (old.textContent) s.textContent = old.textContent;
        old.replaceWith(s);
      });
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else { run(); }
})();
