// Gulo 3D Viewer (web). Loads m/<id>/data.json + model.glb published from the Gulo Viewer app.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = (id) => document.getElementById(id);
const status = $('status');
const id = new URLSearchParams(location.search).get('m');
if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
  status.textContent = 'Model link is not valid.';
  throw new Error('missing ?m=');
}
const base = `${/^(hall|house)$/.test(id) ? '' : '../'}m/${id}/`;

// ---------- Renderer / scene ----------
const canvas = $('view');
// Phones: cap the pixel ratio lower (fill-rate is the main cause of lag/heat on mobile GPUs)
const COARSE = window.matchMedia('(pointer: coarse)').matches;
const FINE = COARSE && window.devicePixelRatio >= 1.8;      // dense phone screens: more pixels instead of smoothing every pixel twice
const BASE_PR = Math.min(window.devicePixelRatio || 1, FINE ? 1.8 : COARSE ? 1.5 : 2);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !FINE, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(BASE_PR);
// Render on demand: only draw when something changed (no constant 60 fps drain)
let dirty = true;
const invalidate = () => { dirty = true; };
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-3, 5, 4);
scene.add(sun);

const persp = new THREE.PerspectiveCamera(60, 1, 0.01, 1000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
let camera = persp;
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.addEventListener('change', invalidate);

// ---------- Floor grid (fades out radially, like the app) ----------
const grid = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { cell: { value: 1 }, fade: { value: 10 }, center: { value: new THREE.Vector2() }, color: { value: new THREE.Color(0x8c99bf) } },
    vertexShader: `varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform float cell; uniform float fade; uniform vec2 center; uniform vec3 color; varying vec3 w;
      void main(){ vec2 c = w.xz / cell; vec2 d = max(fwidth(c), 1e-5); vec2 g = abs(fract(c - .5) - .5) / d;
        float l = 1. - min(min(g.x, g.y), 1.); float r = clamp(length(w.xz - center) / fade, 0., 1.);
        float f = (1. - r) * (1. - r) * clamp(1.5 - max(d.x, d.y) * 4., 0., 1.);
        gl_FragColor = vec4(color, .35 * l * f); }`,
  }),
);
grid.rotation.x = -Math.PI / 2;
scene.add(grid);

// ---------- State ----------
let model = null, bounds = new THREE.Box3(), radius = 1;
let tween = null;
let activeView = -1;

// The view FOV applies to the SHORTER screen side, so the model keeps the same comfortable size
// when the phone rotates between portrait and landscape.
let litAround = null;
let baseFov = 60, litSet = null, viewExp = 1;
let walk = null;
function applyFov() {
  if (walk?.on) { walk.fit(); return; }
  const a = window.innerWidth / window.innerHeight;
  const half = THREE.MathUtils.degToRad(baseFov) / 2;
  persp.fov = a < 1 ? Math.min(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / a)), 110) : baseFov;
  persp.updateProjectionMatrix();
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  persp.aspect = w / h;
  applyFov();
  updateOrtho();
  invalidate();
}
window.addEventListener('resize', resize);
// Some phones report the new size a moment after rotating
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

function updateOrtho() {
  const d = ortho.position.distanceTo(controls.target) || 1;
  const halfH = d * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2);
  const aspect = window.innerWidth / window.innerHeight;
  ortho.left = -halfH * aspect; ortho.right = halfH * aspect; ortho.top = halfH; ortho.bottom = -halfH;
  ortho.updateProjectionMatrix();
}

function useCamera(isOrtho) {
  const next = isOrtho ? ortho : persp;
  if (next === camera) return;
  next.position.copy(camera.position);
  next.quaternion.copy(camera.quaternion);
  next.zoom = 1;
  camera = next;
  controls.object = camera;
  updateOrtho();
  invalidate();
}

// ---------- Views ----------
function niceStep(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}

function defaultView() {
  // Front-left 3/4 view, matching the app (yaw 210, pitch 15)
  const c = bounds.getCenter(new THREE.Vector3());
  // FOV 60 always applies to the shorter screen side (applyFov), so the fit distance is orientation-independent
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(60) / 2) * 1.05;
  const dir = new THREE.Vector3(-0.483, 0.259, 0.837).normalize();
  return { position: c.clone().addScaledVector(dir, dist).toArray(), target: c.toArray(), fov: 60, ortho: false };
}

// Camera presets, same yaw/pitch as the app toolbar (GuloToolbar.ViewAngles)
const PRESETS = [
  ['Front', 180, 0], ['Back', 0, 0], ['Left', 270, 0], ['Right', 90, 0],
  ['Top', 180, 89.5], ['Bottom', 180, -89.5], ['Isometric', 135, 35.264], ['Perspective', 210, 15],
];

function presetView(i) {
  const [name, yaw, pitch] = PRESETS[i];
  const y = THREE.MathUtils.degToRad(yaw), p = THREE.MathUtils.degToRad(pitch);
  const dir = new THREE.Vector3(Math.cos(p) * Math.sin(y), Math.sin(p), -Math.cos(p) * Math.cos(y)).normalize();
  const v = defaultView();
  const c = new THREE.Vector3().fromArray(v.target);
  const dist = new THREE.Vector3().fromArray(v.position).distanceTo(c);
  // Isometric is orthographic, Perspective is perspective, the rest keep the current projection
  const isOrtho = name === 'Isometric' ? true : name === 'Perspective' ? false : camera === ortho;
  return { position: c.clone().addScaledVector(dir, dist).toArray(), target: v.target, fov: 60, ortho: isOrtho };
}

function buildViewMenu() {
  const menu = $('viewMenu');
  PRESETS.forEach(([name], i) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => {
      goTo(presetView(i));
      setActive(-1);
      $('viewLabel').textContent = name;
      menu.classList.add('hidden');
    });
    menu.appendChild(b);
  });
  $('viewBtn').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.viewPick')) menu.classList.add('hidden'); });
}
buildViewMenu();

function goTo(v, animate = true) {
  baseFov = v.fov || 60;
  if (litSet) { viewExp = v.exposure || litSet.exposure || 1; renderer.toneMappingExposure = viewExp * (model?.userData.lit?.nto ? (viewExp < 1.2 ? 5 : 1.4) : 1); }      // outside views need less light
  applyFov();
  useCamera(!!v.ortho);
  const toPos = new THREE.Vector3().fromArray(v.position);
  const toTarget = new THREE.Vector3().fromArray(v.target);
  if (!animate) {
    camera.position.copy(toPos); controls.target.copy(toTarget); controls.update(); updateOrtho();
    return;
  }
  tween = { t: 0, fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget };
}

function stepTween(dt) {
  if (!tween) return;
  invalidate();
  tween.t = Math.min(1, tween.t + dt / 0.6);
  const k = 1 - Math.pow(1 - tween.t, 3);
  camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
  controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
  updateOrtho();
  if (tween.t >= 1) tween = null;
}
controls.addEventListener('start', () => { tween = null; });

// ---------- Phones with little memory: half-size pictures ----------
// Asked in this order: ?lite=1 / 0 in the link, trouble met here in the last 7 days, then what the browser tells about memory and graphics chip.
const LITE = 'guloLite', OPEN = 'guloOpen', put = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } }, get = (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
function weakPhone() {
  const ask = new URLSearchParams(location.search).get('lite'); if (ask) return ask === '1';
  if (Date.now() - get(OPEN) < 36e5) { put(OPEN, null); put(LITE, Date.now()); }      // the page never got to say goodbye: the phone closed it for lack of memory
  if (Date.now() - get(LITE) < 6048e5) return true;
  const gb = navigator.deviceMemory, gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), chip = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (gb) return gb <= 2 || (COARSE && gb <= 4 && /Adreno \(TM\) ([2-5]\d\d|61\d)|Mali-(4|T|G31|G51|G52)|PowerVR|IMG BXE/i.test(chip));
  return COARSE && /iPhone/.test(navigator.userAgent) && window.devicePixelRatio === 2 && Math.min(screen.width, screen.height) <= 375;      // iPhones do not tell their memory; these are the small older ones
}
function watchMemory() {
  const mark = () => put(OPEN, document.visibilityState === 'visible' ? Date.now() : null);
  mark(); document.addEventListener('visibilitychange', mark); window.addEventListener('pagehide', () => put(OPEN, null));
  setInterval(() => { if (document.visibilityState === 'visible') mark(); }, 6e4);
}

// ---------- Load ----------
async function load() {
  let data = {};
  try {
    const r = await fetch(base + 'data.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch (e) {
    status.textContent = 'Model not found.';
    return;
  }
  if (data.lite) {
    const lite = weakPhone(); watchMemory();
    if (lite) {
      const l = data.lit, to = (u) => data.lite + u; data.small = true; data.model = to(data.model || 'model.glb');
      if (l.zones) for (const z of l.zones) z.env = to(z.env); else { l.env = to(l.env); l.envDay = to(l.envDay); } for (const k in l.light) l.light[k] = to(l.light[k]); if (l.trees) l.trees.map = to(l.trees.map);
      if (data.acts?.floor) data.acts.floor = data.acts.floor.replace(/[^/]*$/, (f) => to(f));
    } else canvas.addEventListener('webglcontextlost', () => { if (document.visibilityState === 'visible') { put(LITE, Date.now()); location.reload(); } });
    document.documentElement.dataset.quality = lite ? 'lite' : 'full';
  }
  document.title = data.title ? `${data.title} – Gulo 3D Viewer` : 'Gulo 3D Viewer';
  fillInfo(data);
  window.GuloGallery?.setup(data.gallery, base, data.title);

  const gl = new GLTFLoader(); let boxes = null;
  if (data.solid) {                                        // a whole house: packed model, and a plain shape of it for walking against
    gl.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
    boxes = fetch(base + data.solid).then((r) => r.arrayBuffer()).then((b) => { const n = new DataView(b).getUint32(0, true), q = new Int16Array(b, 4, n * 9), pos = new Float32Array(n * 9); for (let i = 0; i < pos.length; i++) pos[i] = q[i] / 1000; return { pos, code: new Uint8Array(b, 4 + n * 18) }; });
  }
  const gltf = await gl.loadAsync(base + (data.model || 'model.glb'), (e) => {
    if (e.total) status.textContent = `Loading model… ${Math.round((e.loaded / e.total) * 100)}%`;
  }).catch(() => null);
  if (!gltf) { status.textContent = 'Could not load the model.'; return; }
  model = gltf.scene; if (boxes) data.solid = await boxes;
  let litSky = null, home = null; litAround = null; litSet = data.lit || null;
  if (data.lit) { status.textContent = 'Lighting the room…'; if (data.lit.zones) { const h = await (await import('./house.js?v=2')).lightHouse(model, base, data.lit, renderer, scene); litSky = h.sky; litAround = h.around; home = h.home; } else litSky = (await (await import('./lit.js?v=7')).lightRoom(model, base, data.lit, renderer, scene)).sky; sun.visible = false; grid.visible = !!home; }
  scene.add(model);
  bounds.setFromObject(model);
  radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.01);
  persp.near = ortho.near = radius * 0.002;
  persp.far = ortho.far = radius * 100;
  controls.minDistance = radius * 0.02;
  controls.maxDistance = radius * 20;

  const size = (home || bounds).getSize(new THREE.Vector3()), c = (home || bounds).getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 0.01);
  grid.position.set(c.x, bounds.min.y, c.z);
  grid.scale.set(span * 6, span * 6, 1);
  grid.material.uniforms.cell.value = niceStep(span / 4);
  grid.material.uniforms.fade.value = span * 3;
  grid.material.uniforms.center.value.set(c.x, c.z);
  $('infoSize').textContent = `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} m`;

  const views = Array.isArray(data.views) ? data.views : [];
  buildSaved(views);
  resize();
  if (views.length) { goTo(views[0], false); setActive(0); $('viewLabel').textContent = views[0].name || 'View 1'; }
  else goTo(defaultView(), false);
  if (data.lit) {                                          // everything walk mode needs is made ready now, so nothing stops when the visitor taps Walk
    status.textContent = 'Opening the doors…'; await new Promise((r) => setTimeout(r, 30));
    try { walk = (await import('./walk.js?v=22')).createWalk({ scene, camera: persp, canvas, model, bounds, renderer, data, onExit: leaveWalk }); litAround?.(true); walk.warm(); litAround?.(false); resize(); invalidate(); } catch (e) { console.warn('[Gulo] Walk not ready', e); walk = null; }
  }
  status.classList.add('hidden');
  if (data.walk !== false) { walkData = data; $('btnWalk').classList.remove('hidden'); }
  invalidate();
}

function fillInfo(d) {
  $('infoTitle').textContent = d.title || 'Untitled model';
  $('infoDesc').textContent = d.description || '';
  $('infoAuthor').textContent = d.author || '—';
  $('infoBuilders').textContent = d.builders || '—';
}

function buildSaved(views) {
  const list = $('savedList');
  list.innerHTML = '';
  views.forEach((v, i) => {
    const b = document.createElement('button');
    b.className = 'view';
    if (v.thumb) { const img = document.createElement('img'); img.src = base + v.thumb; img.alt = ''; b.appendChild(img); }
    const s = document.createElement('span'); s.textContent = v.name || `View ${i + 1}`; b.appendChild(s);
    b.addEventListener('click', () => { goTo(v); setActive(i); $('viewLabel').textContent = v.name || `View ${i + 1}`; });
    list.appendChild(b);
  });
  $('saved').classList.toggle('hidden', views.length === 0);
  $('btnViews').classList.toggle('on', views.length > 0);
  $('btnViews').dataset.count = views.length;
}

function setActive(i) {
  activeView = i;
  [...$('savedList').children].forEach((el, j) => el.classList.toggle('on', j === i));
}

// ---------- Toolbar ----------
$('btnFloor').addEventListener('click', (e) => {
  grid.visible = !grid.visible;
  e.currentTarget.classList.toggle('on', grid.visible);
  invalidate();
});
$('btnOptions').addEventListener('click', (e) => {
  const open = $('tools').classList.toggle('open');
  e.currentTarget.classList.toggle('on', open);
  e.currentTarget.setAttribute('aria-expanded', open);
});
$('btnViews').addEventListener('click', (e) => {
  if (!Number(e.currentTarget.dataset.count)) return;
  const hidden = $('saved').classList.toggle('hidden');
  e.currentTarget.classList.toggle('on', !hidden);
});
$('btnInfo').addEventListener('click', (e) => {
  const hidden = $('info').classList.toggle('hidden');
  e.currentTarget.classList.toggle('on', !hidden);
});
$('infoClose').addEventListener('click', () => { $('info').classList.add('hidden'); $('btnInfo').classList.remove('on'); });
$('btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});
document.addEventListener('fullscreenchange', () => $('btnFull').classList.toggle('on', !!document.fullscreenElement));

// ---------- Walk mode (code is fetched on the first tap) ----------
let walkData = null, walkBack = null;
$('btnWalk').addEventListener('click', async () => {
  if (walk?.on || !model) return;
  $('walkLabel').textContent = 'Opening…';
  try {
    if (!walk) walk = (await import('./walk.js?v=22')).createWalk({ scene, camera: persp, canvas, model, bounds, renderer, data: walkData, onExit: leaveWalk });
    if (measure.on) $('btnMeasure').click();
    walkBack = { position: camera.position.toArray(), target: controls.target.toArray(), fov: baseFov, ortho: camera === ortho, grid: grid.visible, exposure: viewExp };
    tween = null; useCamera(false); controls.enabled = false; grid.visible = false; litAround?.(true); walk.enter();
    $('walkLabel').textContent = 'Walk';
  } catch (e) { console.warn('[Gulo] Walk failed', e); $('walkLabel').textContent = 'No internet. Tap again'; }
});
function leaveWalk() {
  controls.enabled = true; litAround?.(false); grid.visible = walkBack.grid; goTo(walkBack, false); invalidate();
}

// ---------- Measure ----------
const measure = { on: false, points: [], markers: [], line: null };
const markerMat = new THREE.MeshBasicMaterial({ color: 0xff7a12, depthTest: false });
const lineMat = new THREE.LineBasicMaterial({ color: 0xff7a12, depthTest: false });
const raycaster = new THREE.Raycaster();
let downAt = null;

$('btnMeasure').addEventListener('click', (e) => {
  measure.on = !measure.on;
  e.currentTarget.classList.toggle('on', measure.on);
  $('measureHint').classList.toggle('hidden', !measure.on);
  $('measureHint').textContent = 'Tap two points on the model';
  clearMeasure();
});

function clearMeasure() {
  measure.points = [];
  measure.markers.forEach((m) => scene.remove(m));
  measure.markers = [];
  if (measure.line) scene.remove(measure.line);
  measure.line = null;
  $('measureLabel').classList.add('hidden');
  invalidate();
}

canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (!measure.on || !model || !downAt) return;
  if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(model, true)[0];
  if (!hit) return;
  if (measure.points.length >= 2) clearMeasure();
  measure.points.push(hit.point.clone());
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), markerMat);
  m.renderOrder = 10;
  m.position.copy(hit.point);
  scene.add(m);
  measure.markers.push(m);
  invalidate();
  if (measure.points.length === 2) {
    measure.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(measure.points), lineMat);
    measure.line.renderOrder = 10;
    scene.add(measure.line);
    const d = measure.points[0].distanceTo(measure.points[1]);
    const text = d >= 1 ? `${d.toFixed(2)} m` : d >= 0.01 ? `${(d * 100).toFixed(1)} cm` : `${(d * 1000).toFixed(1)} mm`;
    $('measureLabel').textContent = text;
    $('measureLabel').classList.remove('hidden');
    $('measureHint').textContent = `Distance: ${text}`;
  } else {
    $('measureHint').textContent = 'Tap the second point';
  }
});

function updateMeasureVisuals() {
  measure.markers.forEach((m) => {
    const s = camera.isOrthographicCamera ? (camera.top - camera.bottom) / camera.zoom * 0.009
      : camera.position.distanceTo(m.position) * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2) * 0.018;
    m.scale.setScalar(s);
  });
  if (measure.points.length === 2) {
    const mid = measure.points[0].clone().add(measure.points[1]).multiplyScalar(0.5).project(camera);
    const el = $('measureLabel');
    el.style.left = `${(mid.x * 0.5 + 0.5) * window.innerWidth}px`;
    el.style.top = `${(-mid.y * 0.5 + 0.5) * window.innerHeight}px`;
  }
}

// ---------- Loop ----------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (walk?.on) { if (walk.step(dt)) dirty = true; }
  else { stepTween(dt); controls.update(); } // fires 'change' (→ invalidate) while moving or damping
  if (!dirty) return;
  dirty = false;
  if (camera.isOrthographicCamera) updateOrtho();
  updateMeasureVisuals();
  if (walk?.on) walk.render(); else renderer.render(scene, camera);
});

// ---------- Snapshot ----------
const logoImg = new Image();
logoImg.src = '../assets/logo.png';
let shotUrl = null, shotBlob = null;

function shotName() {
  const t = ($('infoTitle').textContent || 'Gulo').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-') || 'Gulo';
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${t}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

async function snapshot() {
  if (!model) return;
  const btn = $('btnShot');
  btn.disabled = true;
  try {
    const w = window.innerWidth, h = window.innerHeight;
    // Render once at high resolution (long side ≈ 2400 px), then restore
    const pr = Math.min(2400 / Math.max(w, h), 3);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    updateMeasureVisuals();
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const g = out.getContext('2d');
    const bg = g.createRadialGradient(out.width / 2, out.height * .45, 0, out.width / 2, out.height * .45, Math.max(out.width, out.height) * .75);
    bg.addColorStop(0, '#2b3650'); bg.addColorStop(.5, '#121b2d'); bg.addColorStop(1, '#050b15');
    g.fillStyle = bg; g.fillRect(0, 0, out.width, out.height);
    g.drawImage(canvas, 0, 0); // same task as render(), so the WebGL buffer is still valid
    renderer.setPixelRatio(BASE_PR);
    renderer.setSize(w, h, false);
    invalidate();

    // Watermark: Gulo logo bottom-left
    try { await logoImg.decode(); } catch { /* logo missing: skip */ }
    if (logoImg.naturalWidth) {
      const lh = Math.round(out.height * 0.055), lw = lh * logoImg.naturalWidth / logoImg.naturalHeight, m = Math.round(lh * 0.5);
      g.globalAlpha = 0.9;
      g.drawImage(logoImg, m, out.height - lh - m, lw, lh);
      g.globalAlpha = 1;
    }
    shotBlob = await new Promise((res) => out.toBlob(res, 'image/png'));
    if (!shotBlob) throw new Error('capture failed');
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotUrl = URL.createObjectURL(shotBlob);
    const flash = $('shotFlash');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    $('shotImg').src = shotUrl;
    $('shot').classList.remove('hidden');
  } catch (e) {
    console.warn('[Gulo] Snapshot failed', e);
    renderer.setPixelRatio(BASE_PR);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    invalidate();
  } finally {
    btn.disabled = false;
  }
}

function saveShot() {
  if (!shotUrl) return;
  const a = document.createElement('a');
  a.href = shotUrl; a.download = shotName();
  document.body.appendChild(a); a.click(); a.remove();
}

async function shareShot() {
  if (!shotBlob) return;
  const file = new File([shotBlob], shotName(), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: document.title }); } catch { /* cancelled */ }
  } else saveShot();
}

function closeShot() {
  $('shot').classList.add('hidden');
  $('shotImg').removeAttribute('src');
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = null; shotBlob = null;
}

$('btnShot').addEventListener('click', snapshot);
$('shotSave').addEventListener('click', saveShot);
$('shotShare').addEventListener('click', shareShot);
$('shotClose').addEventListener('click', closeShot);
$('shot').addEventListener('click', (e) => { if (e.target.id === 'shot') closeShot(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('shot').classList.contains('hidden')) closeShot(); });

resize();
load();
