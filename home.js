// Home page: choose Desktop / Mobile layout, then launch the viewer.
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

  document.getElementById('launch').addEventListener('click', () => {
    document.body.classList.add('mode-' + mode);
    home.classList.add('hidden');
    window.dispatchEvent(new Event('resize'));
    if (mode === 'mobile') {
      const hint = document.getElementById('rotateHint');
      hint.classList.remove('hidden');
      setTimeout(() => hint.classList.add('hidden'), 4500);
    }
  });
})();
