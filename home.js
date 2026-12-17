// Home page: choose Desktop / Mobile layout, then launch the viewer.
// A link with &v=m (mobile) or &v=d (desktop) skips the choice and opens the viewer straight away.
(function () {
  const home = document.getElementById('home');
  const modes = home.querySelectorAll('.mode');
  const phone = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 768;
  let mode = phone ? 'mobile' : 'desktop';

  function select(m) {
    mode = m;
    modes.forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    document.getElementById('rotateTip').classList.toggle('hidden', m !== 'mobile');
  }
  modes.forEach(b => b.addEventListener('click', () => select(b.dataset.mode)));
  select(mode);

  function launch() {
    document.body.classList.add('mode-' + mode);
    home.classList.add('hidden');
    window.dispatchEvent(new Event('resize'));
    if (mode === 'mobile') {
      const hint = document.getElementById('rotateHint');
      hint.classList.remove('hidden');
      setTimeout(() => hint.classList.add('hidden'), 4500);
    }
  }
  document.getElementById('launch').addEventListener('click', launch);

  const v = new URLSearchParams(location.search).get('v');
  if (v === 'm' || v === 'd') {
    select(v === 'm' ? 'mobile' : 'desktop');
    if (v === 'm') direct();
    else launch();
  }

  // Mobile link: no choice, the first touch goes full screen (browsers allow it only on a touch)
  function direct() {
    document.body.classList.add('mode-mobile', 'direct');
    home.classList.add('hidden');
    window.dispatchEvent(new Event('resize'));
    const root = document.documentElement, $ = (id) => document.getElementById(id);
    const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen);
    const inFull = () => document.fullscreenElement || document.webkitFullscreenElement;
    const enter = () => (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen())?.catch?.(() => {});
    const leave = () => (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
    $('navPair').classList.remove('hidden');
    if (canFull) {
      $('fullHint').classList.remove('hidden');
      const first = (e) => {
        if (e.target.closest?.('#navPair')) return;      // Back / Exit keep their own meaning
        document.removeEventListener('pointerup', first, true);
        $('fullHint').classList.add('hidden');
        if (!inFull()) enter();
      };
      document.addEventListener('pointerup', first, true);
    }
    $('navBack').addEventListener('click', (e) => {
      e.stopPropagation();
      if (inFull()) leave();
      else if (history.length > 1) history.back();
    });
    $('navExit').addEventListener('click', (e) => {
      e.stopPropagation();
      if (inFull()) leave();
      window.close();                         // works only for tabs opened by a script
      setTimeout(() => { if (!document.hidden) $('bye').classList.remove('hidden'); }, 250);
    });
    $('byeOpen').addEventListener('click', () => {
      $('bye').classList.add('hidden');
      if (canFull) enter();
    });
  }
})();
