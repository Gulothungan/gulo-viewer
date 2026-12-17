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
  if (mobile) direct();
  else {
    document.body.classList.add('mode-desktop');
    window.dispatchEvent(new Event('resize'));
  }

  // Phone layout without the choice: the first touch goes full screen, Back and Exit stay on screen
  function direct() {
    document.body.classList.add('mode-mobile', 'direct');
    window.dispatchEvent(new Event('resize'));
    const root = document.documentElement, $ = (id) => document.getElementById(id);
    const android = /Android/i.test(navigator.userAgent);
    const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
    const inFull = () => document.fullscreenElement || document.webkitFullscreenElement;
    const leave = () => { try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch (e) {} };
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
    $('navPair').classList.remove('hidden');
    if (canFull) {
      $('fullHint').classList.remove('hidden');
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
    const exit = () => {
      if (inFull()) leave();
      try { window.close(); } catch (e) {}       // works only for tabs opened by a script
      setTimeout(() => { if (!document.hidden) $('bye').classList.remove('hidden'); }, 300);
    };
    $('navBack').addEventListener('click', (e) => {
      e.stopPropagation();
      if (inFull()) leave();
      else if (history.length > 1) history.back();
      else exit();                              // opened from a message: nothing to go back to
    });
    $('navExit').addEventListener('click', (e) => { e.stopPropagation(); exit(); });
    $('byeOpen').addEventListener('click', () => {
      $('bye').classList.add('hidden');
      if (canFull) enter();
    });
  }
})();
