// Opens the viewer in the layout that suits the device: phone and tablet layout (first touch goes
// full screen, Back and Exit on screen) or desktop layout. No question is asked.
// Old links with &v=m / &v=d still force a layout.
(function () {
  const ua = navigator.userAgent || '';
  function touchDevice() {
    if (navigator.userAgentData && navigator.userAgentData.mobile) return true;
    if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle|Opera Mini|IEMobile|webOS|BlackBerry/i.test(ua)) return true;
    if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return true;          // iPad that says it is a Mac
    return window.matchMedia('(pointer: coarse) and (hover: none)').matches;
  }
  const v = new URLSearchParams(location.search).get('v');
  const mobile = v === 'm' || (v !== 'd' && touchDevice());

  const root = document.documentElement, $ = (id) => document.getElementById(id);
  const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
  const inFull = () => document.fullscreenElement || document.webkitFullscreenElement;
  const leave = () => { try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch (e) {} };

  // Full screen (phone or computer) shows only the model and two tiny buttons at the bottom: Back and Exit
  const sync = () => {
    document.body.classList.toggle('isFull', !!inFull());
    window.dispatchEvent(new Event('resize'));
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  $('navBack').addEventListener('click', (e) => { e.stopPropagation(); leave(); });
  $('navExit').addEventListener('click', (e) => {
    e.stopPropagation();
    leave();
    try { window.close(); } catch (err) {}      // works only for tabs opened by a script
    setTimeout(() => { if (!document.hidden) $('bye').classList.remove('hidden'); }, 300);
  });

  // Phone layout: the first touch goes full screen (no hint on screen)
  function direct() {
    document.body.classList.add('mode-mobile', 'direct');
    window.dispatchEvent(new Event('resize'));
    const android = /Android/i.test(navigator.userAgent);
    // In-app browsers (WhatsApp, Instagram, Telegram...) often refuse full screen: offer Chrome instead
    const chrome = () => {
      if (!android) return;
      const u = location.href.replace(/^https?:\/\//, '');
      $('fullHint').innerHTML = 'Full screen works in Chrome: <b>tap to open</b>';
      $('fullHint').classList.remove('hidden');
      $('fullHint').onclick = () => { location.href = `intent://${u}#Intent;scheme=https;package=com.android.chrome;end`; };
    };
    const enter = () => {
      let p;
      try { p = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen(); } catch (e) { chrome(); return; }
      p?.catch?.(chrome);
      setTimeout(() => { if (!inFull()) chrome(); }, 900);
    };
    if (canFull) {
      // Browsers allow full screen only after a touch, so the first touch (any touch) turns it on, without a hint
      const first = (e) => {
        if (e.target.closest?.('#navPair, #fullHint')) return;      // these keep their own meaning
        document.removeEventListener('pointerup', first, true);
        document.removeEventListener('touchend', first, true);
        $('fullHint').classList.add('hidden');
        if (!inFull()) enter();
      };
      document.addEventListener('pointerup', first, true);
      document.addEventListener('touchend', first, true);
    } else chrome();
    $('byeOpen').addEventListener('click', () => {
      $('bye').classList.add('hidden');
      if (canFull) enter();
    });
  }
  if (mobile) direct();
  else {
    document.body.classList.add('mode-desktop');
    window.dispatchEvent(new Event('resize'));
    $('byeOpen').addEventListener('click', () => $('bye').classList.add('hidden'));
  }
})();
