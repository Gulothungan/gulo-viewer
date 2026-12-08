// Gulo 3D Viewer (web). Loads m/<id>/data.json + model.glb published from the Gulo Viewer app.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = (id) => document.getElementById(id);
const status = $('status');
const id = new URLSearchParams(location.search).get('m');
if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
  status.textContent = 'Model link is not valid.';
  throw new Error('missing ?m=');
}
const base = `m/${id}/`;

// ---------- Renderer / scene ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  persp.aspect = w / h;
  persp.updateProjectionMatrix();
  updateOrtho();
}
window.addEventListener('resize', resize);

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
}

// ---------- Views ----------
function niceStep(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}

function defaultView() {
  // Front-left 3/4 view, matching the app (yaw 210, pitch 15)
  const c = bounds.getCenter(new THREE.Vector3());
  const vfov = THREE.MathUtils.degToRad(persp.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * persp.aspect);
  const dist = radius / Math.sin(Math.min(vfov, hfov) / 2) * 1.05;
  const dir = new THREE.Vector3(-0.483, 0.259, 0.837).normalize();
  return { position: c.clone().addScaledVector(dir, dist).toArray(), target: c.toArray(), fov: 60, ortho: false };
}

function goTo(v, animate = true) {
  persp.fov = v.fov || 60;
  persp.updateProjectionMatrix();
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
  tween.t = Math.min(1, tween.t + dt / 0.6);
  const k = 1 - Math.pow(1 - tween.t, 3);
  camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
  controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
  updateOrtho();
  if (tween.t >= 1) tween = null;
}
controls.addEventListener('start', () => { tween = null; });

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
  document.title = data.title ? `${data.title} – Gulo 3D Viewer` : 'Gulo 3D Viewer';
  fillInfo(data);
  window.GuloGallery?.setup(data.gallery, base, data.title);

  const gltf = await new GLTFLoader().loadAsync(base + (data.model || 'model.glb'), (e) => {
    if (e.total) status.textContent = `Loading model… ${Math.round((e.loaded / e.total) * 100)}%`;
  }).catch(() => null);
  if (!gltf) { status.textContent = 'Could not load the model.'; return; }
  model = gltf.scene;
  scene.add(model);
  bounds.setFromObject(model);
  radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.01);
  persp.near = ortho.near = radius * 0.002;
  persp.far = ortho.far = radius * 100;
  controls.minDistance = radius * 0.02;
  controls.maxDistance = radius * 20;

  const size = bounds.getSize(new THREE.Vector3()), c = bounds.getCenter(new THREE.Vector3());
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
  if (views.length) { goTo(views[0], false); setActive(0); }
  else goTo(defaultView(), false);
  status.classList.add('hidden');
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
    b.addEventListener('click', () => { goTo(v); setActive(i); });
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
  stepTween(dt);
  controls.update();
  if (camera.isOrthographicCamera) updateOrtho();
  updateMeasureVisuals();
  renderer.render(scene, camera);
});

resize();
load();
