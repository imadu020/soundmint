/* SoundMint — scroll-reveal motion (Phase 2B), loaded on all pages.
   Reduced-motion safe by construction: the hidden start state exists
   only under html.motion-ok, and this script adds that class ONLY when
   the visitor has not asked for reduced motion and IntersectionObserver
   is available. Otherwise every [data-reveal] element is simply visible,
   exactly as if this file were not loaded. Reveals animate transform
   and opacity only, eased with the --ease token in style.css. */
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) return;
  var els = document.querySelectorAll('[data-reveal]');
  if (!els.length) return;
  document.documentElement.classList.add('motion-ok');
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        io.unobserve(e.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  els.forEach(function (el) { io.observe(el); });
})();

/* Service worker registration (Phase 2C) — separate snippet, appended
   after the motion IIFE so its early returns cannot skip registration. */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(function () {});
}
