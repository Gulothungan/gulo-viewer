// Gallery: coverflow photo carousel (10.png) + full-screen photo with download/share (11.png).
// viewer.js calls GuloGallery.setup(photos, base, title) after data.json loads.
window.GuloGallery = (function () {
  const $ = (id) => document.getElementById(id);
  const gallery = $('gallery'), stage = $('galStage'), dots = $('galDots');
  const photo = $('photo'), photoImg = $('photoImg');
  let photos = [], title = '', index = 0, slides = [];

  function setup(list, base, modelTitle) {
    photos = (Array.isArray(list) ? list : []).map((p) => new URL(base + p, location.href).href);
    title = modelTitle || 'Gulo 3D Viewer';
    $('btnGallery').classList.toggle('hidden', photos.length === 0);
    stage.innerHTML = ''; dots.innerHTML = '';
    slides = photos.map((src, i) => {
      const s = document.createElement('div');
      s.className = 'galSlide';
      const img = document.createElement('img');
      img.src = src; img.alt = ''; img.draggable = false; img.loading = i < 3 ? 'eager' : 'lazy';
      s.appendChild(img);
      stage.appendChild(s);
      const d = document.createElement('button');
      d.className = 'galDot'; d.setAttribute('aria-label', `Photo ${i + 1}`);
      d.addEventListener('click', () => go(i));
      dots.appendChild(d);
      return s;
    });
    index = 0;
    layout();
  }

  // ----- Carousel -----
  function go(i) { index = Math.max(0, Math.min(photos.length - 1, i)); layout(); }

  function layout(drag = 0) {
    slides.forEach((s, i) => {
      const off = i - index + drag, a = Math.abs(off);
      const x = Math.sign(off) * Math.min(a, 1) * 62 + Math.sign(off) * Math.max(a - 1, 0) * 30;
      const scale = Math.max(1 - 0.17 * Math.min(a, 1) - 0.12 * Math.max(a - 1, 0), 0.5);
      s.style.transform = `translate(-50%, -50%) translateX(${x}%) scale(${scale})`;
      s.style.zIndex = String(100 - Math.round(a * 10));
      s.style.opacity = a > 2.6 ? '0' : '1';
      s.classList.toggle('active', Math.round(off) === 0);
    });
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === index));
    $('galPrev').disabled = index === 0;
    $('galNext').disabled = index >= photos.length - 1;
  }

  // Swipe / drag, tap a side photo to bring it forward, double-tap the front photo to open it
  let startX = null, moved = 0, lastTap = 0;
  stage.addEventListener('pointerdown', (e) => { startX = e.clientX; moved = 0; stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); });
  stage.addEventListener('pointermove', (e) => {
    if (startX === null) return;
    moved = e.clientX - startX;
    layout(-moved / (stage.clientWidth * 0.45));
  });
  stage.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    stage.classList.remove('dragging');
    const steps = Math.round(-moved / (stage.clientWidth * 0.45));
    startX = null;
    if (Math.abs(moved) > 10) { go(index + (steps || -Math.sign(moved))); return; }
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList.contains('galSlide'));
    const i = slides.indexOf(hit);
    if (i < 0) { layout(); return; }
    if (i !== index) { go(i); return; }
    const now = performance.now();
    if (now - lastTap < 350) { lastTap = 0; openPhoto(index); } else lastTap = now;
    layout();
  });
  stage.addEventListener('pointercancel', () => { startX = null; stage.classList.remove('dragging'); layout(); });

  $('galPrev').addEventListener('click', () => go(index - 1));
  $('galNext').addEventListener('click', () => go(index + 1));
  $('btnGallery').addEventListener('click', () => { gallery.classList.remove('hidden'); layout(); });
  $('galBack').addEventListener('click', () => gallery.classList.add('hidden'));

  // ----- Full-screen photo -----
  function openPhoto(i) {
    photoImg.src = photos[i];
    $('photoBg').style.backgroundImage = `url("${photos[i]}")`;
    photo.classList.remove('hidden');
  }
  const closePhoto = () => photo.classList.add('hidden');
  $('photoBack').addEventListener('click', closePhoto);

  document.addEventListener('keydown', (e) => {
    if (!photo.classList.contains('hidden')) { if (e.key === 'Escape') closePhoto(); return; }
    if (gallery.classList.contains('hidden')) return;
    if (e.key === 'Escape') gallery.classList.add('hidden');
    else if (e.key === 'ArrowLeft') go(index - 1);
    else if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'Enter') openPhoto(index);
  });

  function toast(msg) {
    const t = $('photoToast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.add('hidden'), 2200);
  }

  const fileName = () => `${title.replace(/[^\w-]+/g, '_')}_${index + 1}${(photos[index].match(/\.\w+$/) || ['.jpg'])[0]}`;

  async function photoFile() {
    const blob = await (await fetch(photos[index])).blob();
    return new File([blob], fileName(), { type: blob.type || 'image/jpeg' });
  }

  async function download() {
    try {
      const f = await photoFile();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Photo downloaded');
    } catch { toast('Could not download the photo'); }
  }

  // Native share sheet with the image file (phones); falls back to sharing the link
  async function nativeShare() {
    try {
      const f = await photoFile();
      if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title }); return true; }
      if (navigator.share) { await navigator.share({ title, url: photos[index] }); return true; }
    } catch (e) { if (e.name === 'AbortError') return true; }
    return false;
  }

  $('photoDownload').addEventListener('click', download);
  $('photoShare').addEventListener('click', async () => {
    if (!(await nativeShare())) { await navigator.clipboard?.writeText(photos[index]).catch(() => {}); toast('Link copied'); }
  });

  $('shareBar').addEventListener('click', async (e) => {
    const net = e.target.closest('button')?.dataset.net;
    if (!net) return;
    const url = encodeURIComponent(photos[index]), text = encodeURIComponent(title);
    const links = {
      wa: `https://wa.me/?text=${text}%20${url}`,
      fb: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
      tg: `https://t.me/share/url?url=${url}&text=${text}`,
      x: `https://twitter.com/intent/tweet?url=${url}&text=${text}`,
    };
    if (links[net]) { window.open(links[net], '_blank', 'noopener'); return; }
    // Instagram has no web share link: use the phone's share sheet, else download for manual posting
    if (await nativeShare()) return;
    if (net === 'ig') { await download(); toast('Photo saved – post it from Instagram'); }
    else { await navigator.clipboard?.writeText(photos[index]).catch(() => {}); toast('Link copied'); }
  });

  return { setup };
})();
