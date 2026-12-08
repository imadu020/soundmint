/* SoundMint — homepage hero enhancements (Phase 2B).
   Turns the hero panel into a REAL loop preview player for the
   "Aces High" backing loop: a plain <audio> element playing
   assets/loops/aces-high-loop.mp3, with a Play/Pause toggle,
   an honest progress fill (currentTime / duration) overlaid on
   the waveform, and a live time readout. Pauses when the track
   ends or when the tab is hidden. Homepage only. */
(function () {
  var btn = document.getElementById('heroPlayBtn');
  var audio = document.getElementById('heroAudio');
  if (!btn || !audio) return;
  var timeEl = document.getElementById('heroTime');
  var bar = document.getElementById('heroProgress');
  var fill = document.getElementById('heroProgressFill');
  var waveFill = document.getElementById('heroWaveFill');
  var status = document.getElementById('heroStatus');
  var ico = btn.querySelector('.hp-ico');
  var label = btn.querySelector('.hp-label');

  function fmt(s) {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function render() {
    var dur = audio.duration || 0;
    var cur = audio.currentTime || 0;
    var pct = dur > 0 ? (cur / dur) * 100 : 0;
    if (fill) fill.style.width = pct + '%';
    if (waveFill) waveFill.style.width = pct + '%';
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(pct)));
    if (timeEl) timeEl.textContent = fmt(cur) + ' / ' + fmt(dur);
    var playing = !audio.paused && !audio.ended;
    if (ico) ico.textContent = playing ? '❚❚' : '▶';
    if (label) label.textContent = playing ? 'Pause preview' : 'Play preview';
    btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    btn.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' the Aces High loop preview');
  }
  btn.addEventListener('click', function () {
    if (status) status.textContent = '';
    if (audio.paused || audio.ended) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () {
        if (status) status.textContent = 'The preview could not play in this browser — the full loop is in the studio below.';
        render();
      });
    } else {
      audio.pause();
    }
    render();
  });
  audio.addEventListener('timeupdate', render);
  audio.addEventListener('loadedmetadata', render);
  audio.addEventListener('play', render);
  audio.addEventListener('pause', render);
  audio.addEventListener('ended', function () {
    audio.currentTime = 0;
    render();
  });
  audio.addEventListener('error', function () {
    if (status) status.textContent = 'The preview file could not load — the full loop is in the studio below.';
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && !audio.paused) audio.pause();
  });
  render();
})();
