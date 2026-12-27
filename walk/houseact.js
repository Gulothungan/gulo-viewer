// Things you can use in a whole house: every door, fan, TV and lamp, the gas stove, the swing, chairs, and the colour of any wall, floor or sofa. A dot in the middle of the picture points at them.
import * as THREE from 'three';

const COL = {
  wall: [['White', 'F4F3EF'], ['Light grey', 'CFD2D3'], ['Sage', 'B9C6B0'], ['Sky', 'BBD0DC'], ['Peach', 'EBCDB8'], ['Sand', 'DCCBAA']],
  accent: [['As designed', null], ['Navy', '2E4560'], ['Terracotta', 'B5623F'], ['Mustard', 'CF9A3C'], ['Olive', '6C7449'], ['White', 'F4F3EF']],
  sofa: [['Stone', 'D6D2C9'], ['Teal', '3B8480'], ['Rust', 'C46A45'], ['Navy', '4A6484'], ['Mustard', 'DDA544'], ['Charcoal', '5A5E63']],
  floor: [['White marble', 'F1EEE8'], ['Oak boards', 'A98258', 2], ['Grey stone', '6E7174', 3], ['Pattern tile', 'D8C79C', 4], ['Terracotta', 'B0623F', 5]],
};
const NAME = { wall: 'Wall', accent: 'Feature wall', sofa: 'Sofa', floor: 'Floor' }, MATS = { wall: ['wall'], accent: ['accent', 'sandwall', 'sage', 'ochre', 'night'], sofa: ['sofa', 'sofag'], floor: ['floor'] };
const lin = (h) => new THREE.Color().setStyle('#' + h), ease = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

export function createHouseActs({ model, data, camera, bvh, solid, feet, wake }) {
  const lit = model.userData.lit, A = data.acts, Z = data.lit.zones, ui = document.getElementById('walkAct'), nameEl = document.getElementById('walkActName'), go = document.getElementById('walkActGo'), alt = document.getElementById('walkActAlt'), row = document.getElementById('walkSwatches'), dot = document.getElementById('walkDot');
  const box = new THREE.Box3(), ray = new THREE.Ray(), ry = new THREE.Ray(), v = new THREE.Vector3(), inv = new THREE.Matrix4(), hit = new THREE.Vector3(), parts = {};
  model.updateWorldMatrix(true, true);
  const tops = []; model.traverse((o) => { if (o.userData.act) tops.push(o); });
  for (const o of tops) (parts[o.userData.act] ||= { list: [], ...A.list.find((a) => a.id === o.userData.act) }).list.push(o);
  for (const p of Object.values(parts)) {                  // one group per thing, turning round its own point
    p.home = p.list[0].position.clone(); p.g = new THREE.Group(); p.g.position.copy(p.home); model.add(p.g); for (const o of p.list) { o.position.set(0, 0, 0); p.g.add(o); }
    p.box = new THREE.Box3(); p.g.updateWorldMatrix(true, true); inv.copy(p.g.matrixWorld).invert(); p.k = p.to = p.spin = 0;
    for (const o of p.list) o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); p.box.union(box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).applyMatrix4(inv)); } });
    p.box.expandByScalar(.03); if (p.kind === 'fan') { p.box.expandByVector(new THREE.Vector3(.1, .12, .1)); }
  }
  const all = Object.values(parts), doors = all.filter((p) => p.kind === 'door'), slides = all.filter((p) => p.kind === 'slide'), fans = all.filter((p) => p.kind === 'fan'), moves = all.filter((p) => p.kind === 'move'), swing = parts.swing, FAR = { door: 2.6, slide: 2.8, fan: 4, tv: 6.2, move: 2.8, swing: 3 };
  const near = (p) => Math.abs(feet.y - p.floor) < 1.6;

  // ---------- where am I, what can be seen
  const inBox = (b, x, y, z, e) => x > b[0][0] - e && x < b[1][0] + e && y > b[0][1] - .3 && y < b[1][1] + .1 && z > b[0][2] - e && z < b[1][2] + e;
  const size = (b) => (b[1][0] - b[0][0]) * (b[1][2] - b[0][2]), order = Z.map((z, i) => i).filter((i) => Z[i].box).sort((a, b) => size(Z[a].box) - size(Z[b].box));      // small rooms first: the lounge box runs round them
  const zoneAt = (x, y, z) => { for (const e of [0, .16]) for (const i of order) if (inBox(Z[i].box, x, y, z, e)) return i; return 0; };
  const S = A.step, see = A.see; let here = -1, mask = null;
  function visible() {
    const y = feet.y, stair = feet.x > 3.95 && feet.x < 6.3 && feet.z < -6.2; let L = y < 1.6 ? [0] : y < 4.9 ? [1] : [2]; if (stair) L = y < 1.7 ? [0, 3] : y < 3.3 ? [0, 3, 1] : y < 5 ? [1, 3, 4] : [1, 4, 2];
    let m = 0; const i = Math.floor(feet.x / S), j = Math.floor(-feet.z / S); for (const l of L) for (let a = -1; a < 3; a++) for (let b = -1; b < 3; b++) m |= see[`${l},${i + a},${j + b}`] || 0;      // from the 16 places round you: nothing pops in late
    return m ? m | (1 << (here > 0 ? here : 25)) : null;
  }

  // ---------- what each thing does
  const onoff = (p) => ({ name: p.name, far: FAR[p.kind], text: () => (p.to ? 'Turn off' : 'Turn on'), use: () => { p.to = p.to ? 0 : 1; } }), KIND = {};
  for (const [n, p] of Object.entries(parts)) {
    KIND[n] = p.kind === 'door' ? { name: p.name, far: FAR.door, text: () => (p.to ? 'Close' : 'Open'), use: () => { p.to = p.to ? 0 : 1; } }
      : p.kind === 'slide' ? { name: p.name, far: FAR.slide, text: () => (p.to ? 'Close' : 'Open'), use: () => { const t = p.to ? 0 : 1; for (const q of slides) if (q.floor === p.floor) q.to = t; } }
      : p.kind === 'tv' ? { name: p.name, far: FAR.tv, text: () => (p.on ? 'Turn off' : 'Turn on'), use: () => tv.put(p, !p.on) }
        : p.kind === 'move' ? { name: p.name, far: FAR.move, text: () => 'Move', use: () => { held = n; turn = p.g.rotation.y; } }
          : p.kind === 'swing' ? { name: p.name, far: FAR.swing, text: () => (p.to ? 'Stop' : 'Swing'), use: () => { p.to = p.to ? 0 : 1; } } : onoff(p);
  }
  let tz = 0;                                              // the room of the surface you point at
  KIND.lights = { name: 'Lights', far: 4.2, text: () => (lit.room[tz].to ? 'Turn off' : 'Turn on'), use: () => { const r = lit.room[tz]; r.to = r.to ? 0 : 1; } };
  for (const n of ['wall', 'accent', 'floor', 'sofa']) KIND[n] = { name: NAME[n], far: 4.5, text: () => 'Change colour', use: () => open(n) };

  // ---------- gas stove
  const gas = { on: false, g: new THREE.Group(), t: 0 };
  {
    const c = new THREE.ConeGeometry(.0065, .034, 5); c.translate(0, .017, 0); const im = new THREE.InstancedMesh(c, new THREE.MeshBasicMaterial({ color: new THREE.Color(.25, .75, 3.2), transparent: true, opacity: .85, depthWrite: false, blending: THREE.AdditiveBlending }), A.gas.length * 16), o = new THREE.Object3D(); let k = 0;
    for (const [x, y, z, r] of A.gas) for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; o.position.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r); o.rotation.set(Math.sin(a) * .5, 0, -Math.cos(a) * .5); o.updateMatrix(); im.setMatrixAt(k++, o.matrix); }
    im.frustumCulled = false; gas.g.add(im); gas.g.visible = false; model.add(gas.g); KIND.gas = { name: 'Gas stove', far: 2.6, text: () => (gas.on ? 'Turn off' : 'Turn on'), use: () => { gas.on = !gas.on; gas.g.visible = gas.on; } };
  }

  // ---------- TV pictures
  const tv = (() => {
    const c = document.createElement('canvas'); c.width = 768; c.height = 432; const x = c.getContext('2d'), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const on = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.15, 1.15, 1.15) }), pics = []; let t = 0, shown = -1;
    for (const p of all) if (p.kind === 'tv') {
      p.g.traverse((m) => { if (m.isMesh) p.m = m; }); p.off = p.m.material; const q = p.m.geometry.attributes.position, b = p.m.geometry.boundingBox, [nx, , nz] = p.n, uv = new Float32Array(q.count * 2), s = nx ? b.max.z - b.min.z : b.max.x - b.min.x;
      for (let i = 0; i < q.count; i++) { const u = nx ? (q.getZ(i) - b.min.z) / s : (q.getX(i) - b.min.x) / s; uv[i * 2] = nx ? (nx < 0 ? u : 1 - u) : (nz > 0 ? u : 1 - u); uv[i * 2 + 1] = (q.getY(i) - b.min.y) / (b.max.y - b.min.y); }
      p.uv = new THREE.BufferAttribute(uv, 2); p.m.geometry.setAttribute('uv', p.uv);
    }
    const draw = (i) => {
      const g = x.createLinearGradient(0, 0, 768, 432); g.addColorStop(0, '#16324a'); g.addColorStop(1, '#0c1826'); x.fillStyle = g; x.fillRect(0, 0, 768, 432); x.textAlign = 'center'; const im = pics[i];
      if (i >= 0 && im?.complete && im.naturalWidth) { const s = Math.max(768 / im.naturalWidth, 432 / im.naturalHeight); x.drawImage(im, 384 - im.naturalWidth * s / 2, 216 - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); } else { x.fillStyle = '#ff8a2a'; x.font = '800 92px system-ui, sans-serif'; x.fillText('GULO', 384, 226); x.fillStyle = '#fff'; x.font = '500 28px system-ui, sans-serif'; x.fillText('3D VIEWER', 384, 274); }
      map.needsUpdate = true;
    };
    const glow = (p) => lit.tv(p.zone, p.at, p.n, p.on ? (p.id === 'tv2' ? 2.2 : 1.1) : 0);
    return { map, set(s) { this.put(parts.tv, s); }, dim() { on.color.setScalar(1.15 * (1 - .55 * lit.n)); for (const p of all) if (p.kind === 'tv') glow(p); },
      put(p, s) { p.on = s; glow(p); if (s && !pics.length) for (const u of A.tv) { const im = new Image(); im.src = u; pics.push(im); } p.m.material = s ? on : p.off; t = 0; shown = -2; this.tick(0); wake(); },
      tick(dt) { if (!all.some((p) => p.on && near(p))) return; t += dt; const i = t < 1.8 ? -1 : Math.floor((t - 1.8) / 4) % Math.max(1, pics.length); if (i !== shown) { shown = i; draw(i); wake(); } } };
  })();

  // ---------- colours, room by room
  const pick = {}, first = new Map(), floors = {}; let shownRow = null, rowZone = 0;
  const matsOf = (n, z) => MATS[n].flatMap((k) => lit.zmats[z][k] || []);
  function open(n) {
    if (shownRow === n && rowZone === tz) { shut(); return; }
    shownRow = n; rowZone = tz; const z = tz, key = n + z, base = n === 'accent' ? matsOf(n, z)[0] : null; if (base && !first.has(base)) first.set(base, base.color.clone());
    row.replaceChildren(...COL[n].map(([label, hex], i) => {
      const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', hex ? '#' + hex : '#' + first.get(base).getHexString()); b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', (pick[key] || 0) === i); b.addEventListener('click', () => { paint(n, i, z); for (const q of row.children) q.setAttribute('aria-pressed', q === b); b.blur(); }); return b;
    })); row.classList.remove('hidden'); row.setAttribute('aria-label', NAME[n] + ' colours');
  }
  function shut() { shownRow = null; row.classList.add('hidden'); }
  async function paint(n, i, z = tz) {
    const key = n + z, c = COL[n][i], L = matsOf(n, z); pick[key] = i; for (const m of L) if (!first.has(m)) first.set(m, m.color.clone());
    if (n === 'floor') {
      const m0 = L[0]; if (!m0) return; floors[0] ||= { map: m0.map, color: m0.color.clone(), rough: m0.roughness };
      if (!floors[i]) { const t = await new THREE.TextureLoader().loadAsync(A.floor + c[2] + '.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; floors[i] = { map: t, color: new THREE.Color(1, 1, 1), rough: [0, .34, .16, .22, .42][i] }; }
      if (pick[key] !== i) return; for (const m of L) { m.map = floors[i].map; m.color.copy(floors[i].color); m.roughness = floors[i].rough; }
    } else for (const m of L) m.color.copy(c[1] ? lin(c[1]) : first.get(m));
    wake();
  }

  // ---------- keep round things out of walls and each other
  let held = null, turn = 0, target = null, n = 0, glow = null; const good = new THREE.Vector3();
  const RIM = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vec3 d = normalize(normalMatrix * normal); p.xyz += d * .0032 * max(1., -p.z); gl_Position = projectionMatrix * p; }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.6, 1.05, .45, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  function rim(name) {                                     // thin bright line round the thing in front of you
    if (glow?.name === name) return; if (glow) for (const m of glow.list) m.removeFromParent(); glow = null; const p = parts[name]; if (!p) return;
    glow = { name, list: [] }; for (const o of p.list) o.traverse((m) => { if (m.isMesh && !m.material.transparent && !glow.list.includes(m)) glow.list.push(m); }); glow.list = glow.list.map((m) => { const r = new THREE.Mesh(m.geometry, RIM); r.renderOrder = -1; m.add(r); return r; });
  }
  const st = new THREE.TextureLoader().load(A.shadow, () => wake());
  A.shadows.forEach((name, i) => {
    const g = new THREE.PlaneGeometry(1.6, 1.6); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / A.shadows.length);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: st } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ gl_FragColor = vec4(.02, .02, .03, texture2D(t, u).r * .8); }' }));
    m.position.y = .0145; m.renderOrder = 1; parts[name].g.add(m);
  });
  const R = A.room, free = (p, r, self) => {               // true when nothing solid is inside the circle
    if (p.x < R[0] + r || p.x > R[2] - r || p.z < R[1] + r || p.z > R[3] - r) return false;
    const s = new THREE.Box3(new THREE.Vector3(p.x - r, .06, p.z - r), new THREE.Vector3(p.x + r, .8, p.z + r)), a = new THREE.Vector3(), l = new THREE.Line3(new THREE.Vector3(p.x, .08, p.z), new THREE.Vector3(p.x, .78, p.z)), b = new THREE.Vector3();
    if (bvh.shapecast({ intersectsBounds: (q) => q.intersectsBox(s), intersectsTriangle: (t) => t.closestPointToSegment(l, a, b) < r })) return false;
    return !moves.some((o) => o.id !== self && Math.hypot(o.g.position.x - p.x, o.g.position.z - p.z) < r + o.r - .06);
  };
  function carry(dt) {
    const p = parts[held], r = p.r, e = 1 - Math.exp(-dt * 10); v.set(0, 0, -1).applyEuler(camera.rotation); const h = Math.hypot(v.x, v.z) || 1, y = camera.position.y; let d = v.y < -.05 ? y * h / -v.y : 9; ry.origin.set(camera.position.x, .4, camera.position.z); ry.direction.set(v.x / h, 0, v.z / h); const stop = bvh.raycastFirst(ry, THREE.DoubleSide);      // never past a sofa or wall
    d = Math.max(r + .5, Math.min(d, 2.7, stop ? stop.distance - r : 9)); const x = camera.position.x + v.x / h * d, z = camera.position.z + v.z / h * d, g = p.g.position;
    for (const [ax, az] of [[1, 1], [1, 0], [0, 1]]) { good.set(g.x + (x - g.x) * e * ax, 0, g.z + (z - g.z) * e * az); if (free(good, r, held)) { if (Math.hypot(good.x - g.x, good.z - g.z) > 5e-4) wake(); g.x = good.x; g.z = good.z; break; } }
    const q = turn - p.g.rotation.y; if (Math.abs(q) > .002) { p.g.rotation.y += q * e; wake(); }
  }

  let rest = 0;
  function look() {
    ray.origin.copy(camera.position); ray.direction.set(0, 0, -1).applyEuler(camera.rotation); const wall = bvh.raycastFirst(ray, THREE.DoubleSide), far = wall ? wall.distance : 30; let best = null, bd = 1e9;
    for (const [name, p] of Object.entries(parts)) {
      if (!near(p)) continue; const k = KIND[name]; ry.copy(ray).applyMatrix4(inv.copy(p.g.matrixWorld).invert()); const q = p.box.containsPoint(ry.origin) ? null : ry.intersectBox(p.box, hit); if (!q) continue;
      const d = hit.distanceTo(ry.origin); if (d < k.far && d < far + .12 && d < bd) { bd = d; best = name; }
    }
    if (!best && wall && far < 4.5) {
      const i = Math.floor(wall.face.a / 3), code = solid.code[i * 2], z = solid.code[i * 2 + 1], w = code === 5 ? 'lights' : code === 6 ? 'gas' : code === 1 ? 'wall' : code === 2 ? 'accent' : code === 3 ? 'floor' : code === 4 ? 'sofa' : null;
      if (w && z && far < KIND[w].far && (!MATS[w] || matsOf(w, z).length)) { best = w; if (z !== tz) { tz = z; if (shownRow) shut(); } }
    }
    return best;
  }
  function show() {
    const k = KIND[held || target]; dot.classList.toggle('hot', !!target || !!held); ui.classList.toggle('hidden', !k); alt.classList.toggle('hidden', !held); ui.classList.remove('rest'); clearTimeout(rest); if (k && !held) rest = setTimeout(() => ui.classList.add('rest'), 2600);
    if (k) { nameEl.textContent = k.name; go.textContent = held ? 'Place here' : k.text(); }
    rim(held || (parts[target] && parts[target].kind !== 'tv' ? target : null));
  }
  function use() { if (held) held = null; else if (target) KIND[target].use(); show(); go.blur(); wake(); }
  function rotate() { if (held) { turn += Math.PI / 4; wake(); } alt.blur(); }
  const key = (e) => { if (e.code === 'KeyE' && !e.repeat) use(); if (e.code === 'KeyR' && !e.repeat) rotate(); };
  const turnDoor = (p) => { p.g.rotation.y = p.sign * ease(p.k) * 1.55; };

  return {
    lit, tv, parts, use, paint, rotate, free, gas, zoneAt, get target() { return target; }, get held() { return held; }, get here() { return here; }, get mask() { return mask; },
    round: () => (feet.y < 1.6 ? moves.map((p) => [p.g.position.x, p.g.position.z, p.r]) : []),
    warm(renderer, on) { rim(on ? 'chair1' : null); gas.g.visible = on; if (on) { tv.set(true); renderer.initTexture(tv.map); renderer.initTexture(st); } else tv.set(false); },
    start() { here = -1; go.addEventListener('click', use); alt.addEventListener('click', rotate); window.addEventListener('keydown', key); dot.classList.remove('hidden'); },
    stop() {
      lit.n = lit.nto; for (const r of lit.room) r.k = r.to; lit.set(); while (lit.more()); tv.dim(); lit.show(null); lit.outside(true); for (const p of all) p.g.visible = true;
      held = target = null; show(); shut(); go.removeEventListener('click', use); alt.removeEventListener('click', rotate); window.removeEventListener('keydown', key); dot.classList.add('hidden');
    },
    step(dt) {
      if (n % 5 === 0 || here < 0) {
        const z = zoneAt(feet.x, feet.y + .5, feet.z), m = visible(); if (z !== here) { here = z; lit.here = z; lit.outside(!z); wake(); }
        if (m !== mask) { mask = m; lit.show(m); for (const p of all) p.g.visible = m === null || p.kind === 'door' || p.kind === 'slide' || p === swing || !!(m & (1 << p.zone)); wake(); }
      }
      for (const p of doors) if (p.k !== p.to) { p.k = THREE.MathUtils.clamp(p.k + Math.sign(p.to - p.k) * dt / (p.id === 'main' ? 1.2 : .95), 0, 1); turnDoor(p); wake(); }
      for (const p of slides) if (p.k !== p.to) { p.k = THREE.MathUtils.clamp(p.k + Math.sign(p.to - p.k) * dt / 1.3, 0, 1); p.g.position.x = p.home.x + p.dir * p.move * ease(p.k); wake(); }
      for (const p of fans) { if (p.k !== p.to) p.k = Math.abs(p.to - p.k) < .004 ? p.to : p.k + (p.to - p.k) * (1 - Math.exp(-dt * .9)); if (p.k && p.g.visible) { p.spin = (p.spin + dt * p.k * 9.5) % (Math.PI * 2); p.g.rotation.y = p.spin; wake(); } }
      if (swing && (swing.k || swing.to)) { swing.k = Math.abs(swing.to - swing.k) < .01 ? swing.to : swing.k + (swing.to - swing.k) * (1 - Math.exp(-dt * .8)); swing.spin += dt * swing.w; swing.g.rotation.x = Math.sin(swing.spin) * .15 * swing.k; if (near(swing)) wake(); }      // a pendulum as long as its ropes
      if (gas.on && here === A.gasZone) { gas.t += dt; if (gas.t > .07) { gas.t = 0; gas.g.children[0].scale.y = 1; gas.g.children[0].material.opacity = .7 + Math.random() * .25; wake(); } }
      lit.room.forEach((r, i) => { if (r.k !== r.to) { r.k = THREE.MathUtils.clamp(r.k + Math.sign(r.to - r.k) * dt / .22, 0, 1); lit.zone(i); wake(); } });
      if (lit.n !== lit.nto) { lit.n = THREE.MathUtils.clamp(lit.n + Math.sign(lit.nto - lit.n) * dt / 1.1, 0, 1); lit.set(); tv.dim(); wake(); }
      if (lit.more()) wake(); tv.tick(dt); if (held) carry(dt);
      if (++n % 5 === 0) { const z0 = tz, t = held ? null : look(); if (t !== target || (t && z0 !== tz)) { target = t; if (shownRow && t !== shownRow && t) shut(); show(); wake(); } }
    },
    push() {                                               // the walker against moved things, door leaves (a door that stands open never shuts you in) and the swing
      if (feet.y < 1) for (const p of moves) { const g = p.g.position, dx = feet.x - g.x, dz = feet.z - g.z, d = Math.hypot(dx, dz), r = p.r + .2; if (d < r && d > 1e-4) { feet.x += dx / d * (r - d); feet.z += dz / d * (r - d); } }
      const seg = (x0, z0, x1, z1, r) => { const ux = x1 - x0, uz = z1 - z0, t = THREE.MathUtils.clamp(((feet.x - x0) * ux + (feet.z - z0) * uz) / (ux * ux + uz * uz), 0, 1), dx = feet.x - x0 - ux * t, dz = feet.z - z0 - uz * t, d = Math.hypot(dx, dz); if (d < r && d > 1e-5) { feet.x += dx / d * (r - d); feet.z += dz / d * (r - d); } };
      for (const p of doors) { if (p.k > .9 || !near(p) || Math.abs(feet.x - p.home.x) + Math.abs(feet.z - p.home.z) > 3) continue; const a = p.g.rotation.y, c = Math.cos(a), s = Math.sin(a), [x, z] = p.dir; seg(p.home.x, p.home.z, p.home.x + (x * c + z * s) * p.len, p.home.z + (z * c - x * s) * p.len, .24); }
      for (const p of slides) if (near(p) && Math.abs(feet.z - p.home.z) < 1) { const x = p.g.position.x; seg(x - p.half, p.home.z, x + p.half, p.home.z, .25); }
      if (swing && near(swing)) seg(swing.home.x - .7, swing.home.z, swing.home.x + .7, swing.home.z, .42);
    },
  };
}
