// Things you can use in walk mode. A small dot in the middle of the picture points at them, a button appears: switch, open, move, colour.
import * as THREE from 'three';

const COL = {
  wall: [['White', 'F4F3EF'], ['Light grey', 'CFD2D3'], ['Sage', 'B9C6B0'], ['Sky', 'BBD0DC'], ['Peach', 'EBCDB8'], ['Sand', 'DCCBAA']],
  accent: [['Teal', '2F6B66'], ['Navy', '2E4560'], ['Terracotta', 'B5623F'], ['Mustard', 'CF9A3C'], ['Olive', '6C7449'], ['White', 'F4F3EF']],
  sofa: [['Stone', 'D6D2C9'], ['Teal', '3B8480'], ['Rust', 'C46A45'], ['Navy', '4A6484'], ['Mustard', 'DDA544'], ['Charcoal', '5A5E63']],
  floor: [['White marble', 'F1EEE8'], ['Oak boards', 'A98258', 2], ['Grey stone', '6E7174', 3], ['Pattern tile', 'D8C79C', 4], ['Terracotta', 'B0623F', 5]],
};
const NAME = { wall: 'Wall', accent: 'Feature wall', sofa: 'Sofa', floor: 'Floor' };
const lin = (h) => new THREE.Color().setStyle('#' + h);

export function createActs({ scene, model, data, camera, bvh, base, feet, wake }) {
  if (data.acts.y !== undefined) base = data.acts.y;      // floor of the rooms, when the walk starts lower down in the yard
  const lit = model.userData.lit, A = data.acts, ui = document.getElementById('walkAct'), nameEl = document.getElementById('walkActName'), go = document.getElementById('walkActGo'), alt = document.getElementById('walkActAlt'), row = document.getElementById('walkSwatches'), dot = document.getElementById('walkDot');
  const parts = {}, mats = {}, box = new THREE.Box3(), ray = new THREE.Ray(), ry = new THREE.Ray(), v = new THREE.Vector3(), inv = new THREE.Matrix4(), hit = new THREE.Vector3();
  model.updateWorldMatrix(true, true);
  model.traverse((o) => {
    const g = o.userData.act || o.parent?.userData.act; if (o.isMesh) { const n = (o.material.name || '').replace(/^w_[A-Z]_/, ''); (mats[n] ||= new Set()).add(o.material); if (n === 'sofa') (parts.sofa ||= { list: [] }).list.push(o); }
    if (o.userData.act) (parts[g] ||= { list: [] }).list.push(o);
  });
  for (const [n, p] of Object.entries(parts)) {
    if (n !== 'sofa') {                                  // one group per thing, turning round its own point
      const c = p.list[0].position.clone(); p.g = new THREE.Group(); p.g.position.copy(c); model.add(p.g); for (const o of p.list) { o.position.set(0, 0, 0); p.g.add(o); }
      p.home = c.clone();
    } else p.g = new THREE.Group();
    p.box = new THREE.Box3(); p.g.updateWorldMatrix(true, true); inv.copy(p.g.matrixWorld).invert();
    for (const o of p.list) o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); p.box.union(box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).applyMatrix4(inv)); } });
    p.box.expandByScalar(0.03); p.k = 0; p.to = 0;
  }
  const lamps = A.lights.map((b) => new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)));
  // ---------- what each thing does
  const KIND = {
    tv: { name: 'TV', far: 6.2, text: () => (tv.on ? 'Turn off' : 'Turn on'), use: () => tv.set(!tv.on) },
    fan: { name: 'Fan', far: 4, text: () => (parts.fan.to ? 'Turn off' : 'Turn on'), use: () => { parts.fan.to = parts.fan.to ? 0 : 1; } },
    door: { name: 'Door', far: 2.6, text: () => (parts.door.to ? 'Close' : 'Open'), use: () => { parts.door.to = parts.door.to ? 0 : 1; } },
    main: { name: 'Main door', far: 2.8, text: () => (parts.main.to ? 'Close' : 'Open'), use: () => { parts.main.to = parts.main.to ? 0 : 1; } },
    window: { name: 'Glass door', far: 3, text: () => (parts.window.to ? 'Close' : 'Open'), use: () => { parts.window.to = parts.window.to ? 0 : 1; } },
    lights: { name: 'Lights', far: 3.4, text: () => (lit.to ? 'Turn off' : 'Turn on'), use: () => { lit.to = lit.to ? 0 : 1; } },
    sofa: { name: 'Sofa', far: 3, text: () => 'Change colour', use: () => open('sofa') },
  };
  for (const [n, t] of Object.entries(A.move)) KIND[n] = { name: t.name, far: 2.8, r: t.r, text: () => 'Move', use: () => { held = n; turn = parts[n].g.rotation.y; } };
  for (const n of ['wall', 'accent', 'floor']) KIND[n] = { name: NAME[n], far: 4.5, text: () => 'Change colour', use: () => open(n) };

  // ---------- TV picture
  const tv = (() => {
    const o = []; parts.tv.g.traverse((m) => m.isMesh && o.push(m)); const m = o[0], off = m.material, c = document.createElement('canvas'); c.width = 768; c.height = 432; const x = c.getContext('2d'), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    const b = m.geometry.boundingBox, p = m.geometry.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = (b.max.z - p.getZ(i)) / (b.max.z - b.min.z); uv[i * 2 + 1] = (p.getY(i) - b.min.y) / (b.max.y - b.min.y); } m.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const on = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.15, 1.15, 1.15) }), pics = []; let t = 0, shown = -1;
    const draw = (i) => {
      const g = x.createLinearGradient(0, 0, 768, 432); g.addColorStop(0, '#16324a'); g.addColorStop(1, '#0c1826'); x.fillStyle = g; x.fillRect(0, 0, 768, 432); x.textAlign = 'center';
      const im = pics[i];
      if (i >= 0 && im?.complete && im.naturalWidth) { const s = Math.max(768 / im.naturalWidth, 432 / im.naturalHeight); x.drawImage(im, 384 - im.naturalWidth * s / 2, 216 - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); } else { x.fillStyle = '#ff8a2a'; x.font = '800 92px system-ui, sans-serif'; x.fillText('GULO', 384, 226); x.fillStyle = '#fff'; x.font = '500 28px system-ui, sans-serif'; x.fillText('3D VIEWER', 384, 274); }
      map.needsUpdate = true;
    };
    return { on: false, map, dim(n) { on.color.setScalar(1.15 * (1 - .55 * n)); }, set(s) { this.on = s; lit.tv = s ? 1.1 : 0; lit.set(lit.k); t = 0; shown = -2; if (s && !pics.length) for (const u of A.tv) { const im = new Image(); im.src = u; pics.push(im); } m.material = s ? on : off; if (s) this.tick(0); wake(); },
      tick(dt) { if (!this.on) return; t += dt; const i = t < 1.8 ? -1 : Math.floor((t - 1.8) / 4) % pics.length; if (i !== shown) { shown = i; draw(i); wake(); } } };
  })();

  // ---------- colours
  const pick = { wall: 0, accent: 0, sofa: 0, floor: 0 }, floors = {}; let shownRow = null;
  function open(n) {
    if (shownRow === n) { shut(); return; }
    shownRow = n; row.replaceChildren(...COL[n].map(([label, hex], i) => {
      const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', '#' + hex); b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', pick[n] === i); b.addEventListener('click', () => { paint(n, i); for (const q of row.children) q.setAttribute('aria-pressed', q === b); b.blur(); }); return b;
    })); row.classList.remove('hidden'); row.setAttribute('aria-label', NAME[n] + ' colours');
  }
  function shut() { shownRow = null; row.classList.add('hidden'); }
  async function paint(n, i) {
    pick[n] = i; const c = COL[n][i];
    if (n === 'floor') {
      const m0 = [...mats.floor][0]; floors[0] ||= { map: m0.map, color: m0.color.clone(), rough: m0.roughness };
      if (!floors[i]) { const t = await new THREE.TextureLoader().loadAsync(A.floor + c[2] + '.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; floors[i] = { map: t, color: new THREE.Color(1, 1, 1), rough: [0, .34, .16, .22, .42][i] }; }
      if (pick.floor !== i) return;
      for (const m of mats.floor) { m.map = floors[i].map; m.color.copy(floors[i].color); m.roughness = floors[i].rough; }
    } else for (const m of mats[n]) m.color.copy(lin(c[1]));
    wake();
  }

  // ---------- keep round things out of walls and each other
  let held = null, turn = 0, target = null, n = 0, glow = null; const good = new THREE.Vector3();
  const RIM = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vec3 d = normalize(normalMatrix * normal); p.xyz += d * .0032 * max(1., -p.z); gl_Position = projectionMatrix * p; }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.6, 1.05, .45, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  function rim(name) {                                    // thin bright line round the thing in front of you
    if (glow?.name === name) return; if (glow) for (const m of glow.list) m.removeFromParent(); glow = null; const p = parts[name]; if (!p) return;
    glow = { name, list: [] }; for (const o of p.list) o.traverse((m) => { if (m.isMesh && !glow.list.includes(m)) glow.list.push(m); }); glow.list = glow.list.map((m) => { const r = new THREE.Mesh(m.geometry, RIM); r.renderOrder = -1; m.add(r); return r; });
  }
  const shadows = {}; const st = new THREE.TextureLoader().load(A.shadow, () => wake());
  A.shadows.forEach((name, i) => {
    const g = new THREE.PlaneGeometry(1.6, 1.6); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / A.shadows.length);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: st } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ gl_FragColor = vec4(.02, .02, .03, texture2D(t, u).r * .8); }' }));
    m.position.y = 0.0145; m.renderOrder = 1; parts[name].g.add(m); shadows[name] = m;
  });

  let rest = 0;
  const free = (p, r, self) => {                          // true when nothing solid is inside the circle
    const s = new THREE.Box3(new THREE.Vector3(p.x - r, .06, p.z - r), new THREE.Vector3(p.x + r, .8, p.z + r)), a = new THREE.Vector3(), l = new THREE.Line3(new THREE.Vector3(p.x, .08, p.z), new THREE.Vector3(p.x, .78, p.z)), b = new THREE.Vector3();
    if (p.x < A.room[0] + r || p.x > A.room[2] - r || p.z < A.room[1] + r || p.z > A.room[3] - r) return false;
    if (bvh.shapecast({ intersectsBounds: (q) => q.intersectsBox(s), intersectsTriangle: (t) => t.closestPointToSegment(l, a, b) < r })) return false;
    return !Object.keys(A.move).some((o) => o !== self && Math.hypot(parts[o].g.position.x - p.x, parts[o].g.position.z - p.z) < r + A.move[o].r - .06);
  };
  function carry(dt) {
    const p = parts[held], r = A.move[held].r, e = 1 - Math.exp(-dt * 10); v.set(0, 0, -1).applyEuler(camera.rotation); const h = Math.hypot(v.x, v.z) || 1, y = camera.position.y - base; let d = v.y < -.05 ? y * h / -v.y : 9; ry.origin.set(camera.position.x, base + .4, camera.position.z); ry.direction.set(v.x / h, 0, v.z / h); const stop = bvh.raycastFirst(ry, THREE.DoubleSide);      // never past a sofa or wall
    d = Math.max(r + .5, Math.min(d, 2.7, stop ? stop.distance - r : 9));
    const x = camera.position.x + v.x / h * d, z = camera.position.z + v.z / h * d, g = p.g.position;
    for (const [ax, az] of [[1, 1], [1, 0], [0, 1]]) { good.set(g.x + (x - g.x) * e * ax, 0, g.z + (z - g.z) * e * az); if (free(good, r, held)) { if (Math.hypot(good.x - g.x, good.z - g.z) > 5e-4) wake(); g.x = good.x; g.z = good.z; break; } }
    const q = turn - p.g.rotation.y; if (Math.abs(q) > .002) { p.g.rotation.y += q * e; wake(); }
  }

  const ease = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  let spin = 0;
  function look() {
    ray.origin.copy(camera.position); ray.direction.set(0, 0, -1).applyEuler(camera.rotation);
    const wall = bvh.raycastFirst(ray, THREE.DoubleSide), far = wall ? wall.distance : 30; let best = null, bd = 1e9;
    const test = (name, b, m) => { const k = KIND[name]; ry.copy(ray); if (m) ry.applyMatrix4(inv.copy(m).invert()); const q = b.containsPoint(ry.origin) ? null : ry.intersectBox(b, hit); if (!q) return; const d = hit.distanceTo(ry.origin); if (d < k.far && d < far + .12 && d < bd) { bd = d; best = name; } };
    for (const [name, p] of Object.entries(parts)) if (KIND[name]) test(name, p.box, name === 'sofa' ? null : p.g.matrixWorld);
    for (const b of lamps) test('lights', b);
    if (!best && wall && far < 4.5) {
      const p = wall.point, [x0, z0, x1, z1] = A.room, inside = p.x > x0 - .1 && p.x < x1 + .1 && p.z > z0 - .02 && p.z < z1 + .1;
      if (inside && p.y < base + .006) best = 'floor'; else if (inside && Math.abs(p.z - z0) < .004) best = 'accent'; else if (inside && (Math.abs(p.x - x0) < .004 || Math.abs(p.x - x1) < .004 || Math.abs(p.z - z1) < .004)) best = 'wall';
    }
    return best;
  }
  function show() {
    const k = KIND[held || target]; dot.classList.toggle('hot', !!target || !!held); ui.classList.toggle('hidden', !k); alt.classList.toggle('hidden', !held);
    ui.classList.remove('rest'); clearTimeout(rest); if (k && !held) rest = setTimeout(() => ui.classList.add('rest'), 2600);
    if (k) { nameEl.textContent = k.name; go.textContent = held ? 'Place here' : k.text(); }
    rim(held || (target !== 'tv' && KIND[target] && parts[target] ? target : null));
  }
  function use() { if (held) { held = null; } else if (target) KIND[target].use(); show(); go.blur(); wake(); }
  function rotate() { if (held) { turn += Math.PI / 4; wake(); } alt.blur(); }
  const key = (e) => { if (e.code === 'KeyE' && !e.repeat) use(); if (e.code === 'KeyR' && !e.repeat) rotate(); };

  return {
    lit, tv, round: () => Object.entries(A.move).map(([k, t]) => [parts[k].g.position.x, parts[k].g.position.z, t.r]),
    warm(renderer, on) { rim(on ? Object.keys(A.move)[0] : null); if (on) { tv.set(true); renderer.initTexture(tv.map); renderer.initTexture(st); tv.set(false); } },
    parts, use, paint, rotate, get target() { return target; }, get held() { return held; }, free,
    start() { go.addEventListener('click', use); alt.addEventListener('click', rotate); window.addEventListener('keydown', key); dot.classList.remove('hidden'); },
    stop() { if (lit.n !== lit.nto || lit.k !== lit.to) { lit.n = lit.nto; lit.k = lit.to; lit.set(lit.k); tv.dim(lit.n); } held = target = null; show(); shut(); go.removeEventListener('click', use); alt.removeEventListener('click', rotate); window.removeEventListener('keydown', key); dot.classList.add('hidden'); },
    step(dt) {
      const D = parts.door, W = parts.window, F = parts.fan;
      for (const [p, s] of [[D, .95], [W, 1.15], [parts.main, 1.2]]) if (p && p.k !== p.to) { p.k = THREE.MathUtils.clamp(p.k + Math.sign(p.to - p.k) * dt / s, 0, 1); wake(); }
      D.g.rotation.y = -ease(D.k) * 1.62; if (parts.main) parts.main.g.rotation.y = -ease(parts.main.k) * 1.6; W.g.position.x = W.home.x + ease(W.k) * 1.29;
      if (F.k !== F.to) F.k = Math.abs(F.to - F.k) < .004 ? F.to : F.k + (F.to - F.k) * (1 - Math.exp(-dt * .9)); if (F.k) { spin = (spin + dt * F.k * 9.5) % (Math.PI * 2); F.g.rotation.y = spin; wake(); }
      if (lit.k !== lit.to) { lit.k = THREE.MathUtils.clamp(lit.k + Math.sign(lit.to - lit.k) * dt / .22, 0, 1); lit.set(lit.k); wake(); }
      if (lit.n !== lit.nto) { lit.n = THREE.MathUtils.clamp(lit.n + Math.sign(lit.nto - lit.n) * dt / 1.1, 0, 1); lit.set(lit.k); tv.dim(lit.n); wake(); }
      tv.tick(dt); if (held) carry(dt);
      if (++n % 5 === 0) { const t = held ? null : look(); if (t !== target) { target = t; if (shownRow && t !== shownRow && t) shut(); show(); wake(); } }
    },
    push() {                                              // the walker against moved things, the door leaf and the glass panel
      for (const [k, t] of Object.entries(A.move)) { const g = parts[k].g.position, dx = feet.x - g.x, dz = feet.z - g.z, d = Math.hypot(dx, dz), r = t.r + .2; if (d < r && d > 1e-4) { feet.x += dx / d * (r - d); feet.z += dz / d * (r - d); } }
      const seg = (x0, z0, x1, z1, r) => { const ux = x1 - x0, uz = z1 - z0, t = THREE.MathUtils.clamp(((feet.x - x0) * ux + (feet.z - z0) * uz) / (ux * ux + uz * uz), 0, 1), dx = feet.x - x0 - ux * t, dz = feet.z - z0 - uz * t, d = Math.hypot(dx, dz); if (d < r && d > 1e-5) { feet.x += dx / d * (r - d); feet.z += dz / d * (r - d); } };
      const D = parts.door, a = D.g.rotation.y, W = parts.window.g.position; seg(D.home.x, D.home.z, D.home.x - .955 * Math.cos(a), D.home.z + .955 * Math.sin(a), .25); seg(W.x - .7, W.z, W.x + .7, W.z, .25);
      const N = parts.main; if (N) { const q = N.g.rotation.y; seg(N.home.x, N.home.z, N.home.x - 1.09 * Math.cos(q), N.home.z + 1.09 * Math.sin(q), .25); }
    },
  };
}
