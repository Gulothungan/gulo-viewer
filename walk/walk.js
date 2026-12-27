// Walk mode: go through the house like in a mobile game. Loaded only when the visitor taps Walk.
// Left thumb = joystick, any other drag = look. Computer: W A S D / arrow keys + mouse drag.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { createLens, createBody, createSteps } from './bodycam.js?v=11';
import { createActs } from './act.js?v=6';
import { createHouseActs } from './houseact.js?v=2';
import { createMap } from './map.js?v=3';

const EYE = 1.6, R = 0.22, STEP = 0.3, WALK = 1.25, RUN = 2.1, JUMP = 2.9;      // metres, metres per second; a jump goes about 40 cm high
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function solid(model) {
  let n = 0; const parts = [];
  model.updateWorldMatrix(true, true);
  model.traverse((o) => { if (o.isMesh && !o.userData.act && !o.parent.userData.act) { const c = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; parts.push([o, c]); n += c; } });
  const pos = new Float32Array(n * 3), v = new THREE.Vector3(); let k = 0;
  for (const [o, c] of parts) {
    const p = o.geometry.attributes.position, ix = o.geometry.index;
    for (let i = 0; i < c; i++) { v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(o.matrixWorld); pos[k++] = v.x; pos[k++] = v.y; pos[k++] = v.z; }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new MeshBVH(g);
}

function outdoors(y, c) {
  const g = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 d; uniform float bright; void main(){ float h = clamp(normalize(d).y, 0., 1.);
      vec3 c = pow(mix(vec3(.80,.88,.93), vec3(.27,.52,.80), pow(h, .55)), vec3(2.2));
      gl_FragColor = vec4(c * bright, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`, uniforms: { bright: { value: 1 } },
  }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(140, 64), new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `varying vec3 w;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ float r = distance(w.xz, cameraPosition.xz); float near = 1. - smoothstep(4., 22., r);
        float t = n(w.xz * .35) * .5 + n(w.xz * 1.7) * .3 + mix(.1, n(w.xz * 22.) * .2, near);
        vec3 g = mix(vec3(.27,.38,.17), vec3(.46,.56,.29), t);
        gl_FragColor = vec4(pow(mix(g, vec3(.80,.88,.93), smoothstep(18., 120., r)), vec3(2.2)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  lawn.rotation.x = -Math.PI / 2; lawn.position.set(c.x, y, c.z);
  g.add(sky, lawn); return g;
}

export function createWalk({ scene, camera, canvas, model, bounds, renderer, data, onExit }) {
  const phone = document.body.classList.contains('mode-mobile') || window.matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.deviceMemory <= 4) model.traverse((o) => {            // small phones: 4K pictures use too much memory
    const m = o.material?.map; if (!m?.image || m.image.width <= 2048) return;
    const c = document.createElement('canvas'); c.width = 2048; c.height = Math.round(2048 * m.image.height / m.image.width);
    c.getContext('2d').drawImage(m.image, 0, 0, c.width, c.height); m.dispose(); m.image.close?.(); m.source = new THREE.Source(c); m.needsUpdate = true;
  });
  const hs = data.solid, bvh = hs ? new MeshBVH(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(hs.pos, 3))) : solid(model), ui = document.getElementById('walkUi'), pad = document.getElementById('walkPad'), knob = document.getElementById('walkKnob'), hint = document.getElementById('walkHint');
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const drop = (x, y, z) => { ray.origin.set(x, y, z); return bvh.raycastFirst(ray, THREE.DoubleSide); };
  // Floor under the feet: second lowest of five rays, so a thin rail or bar is never taken for a step
  const ground = () => {
    const q = [[0, 0], [.06, 0], [-.06, 0], [0, .06], [0, -.06]].map(([i, j]) => { const h = drop(feet.x + i, feet.y + STEP, feet.z + j); return h ? Math.max(h.point.y, base) : base; });
    return q.sort((m, n) => m - n)[1];
  };
  const mid = bounds.getCenter(new THREE.Vector3());
  const edge = drop(mid.x, bounds.max.y + 1, bounds.max.z - 0.3);
  const base = data.lit ? (data.walk?.start?.[1] ?? 0) - 0.3 : edge && edge.point.y < bounds.min.y + 1.2 ? edge.point.y : bounds.min.y;
  const world = outdoors(base - 0.03, mid); if (data.lit) world.visible = false;     // a lit room brings its own garden and sky
  const w = data.walk || {}, start = w.start || [mid.x, base, bounds.max.z + 2];
  const feet = new THREE.Vector3(), seg = new THREE.Line3(), box = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const keys = new Set(), stick = { id: null, x: 0, y: 0 }, look = { id: null, x: 0, y: 0 };
  let yaw = 0, pitch = 0, air = false, up = 0, eyeY = 0, stride = 0, speed = 0, vx = 0, vz = 0, slow = 0, ratio = 0;
  const lens = createLens(renderer, phone, !!data.lit, data.small), body = createBody(still), steps = createSteps(), rate = { yaw: 0, pitch: 0 }, head = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
  const btnJump = document.getElementById('walkJump'), btnCam = document.getElementById('walkCam'), btnSnd = document.getElementById('walkSnd'); let cam = true, lastDt = 0.016, idle = 0, calm = 1, rest = false, beat = 0, seenYaw = 0, seenPitch = 0;
  const api = { on: false, jump: () => jump(), feet, step, render, steps, lens, enter, exit, fit, get yaw() { return yaw; }, set yaw(v) { yaw = v; }, get pitch() { return pitch; }, set pitch(v) { pitch = v; } };

  const acts = data.acts ? (hs ? createHouseActs : createActs)({ solid: hs, scene, model, data, camera, bvh, base: w.start?.[1] ?? base, feet, wake: () => { idle = 0; } }) : null, bright = data.lit?.exposure || renderer.toneMappingExposure; api.acts = acts;
  const plan = document.getElementById('walkMap'), light = [document.getElementById('walkDay'), document.getElementById('walkNight')], map = acts ? createMap({ model, canvas: plan, room: data.acts.plan || data.acts.room, skip: (o) => !!(o.userData.act || o.parent?.userData.act) || /^(V|W)$/.test(o.material.userData.lm) || o.material.vertexColors, moving: acts.round, out: data.acts.out, soup: hs?.pos, levels: data.acts.levels }) : null;
  hint.classList.toggle('byMap', !!acts); for (const e of [plan, light[0].parentElement]) e.classList.toggle('hidden', !acts);
  const h = data.lit?.house, tone = (n) => bright * ((hs ? acts.here < 1 : h ? feet.z > h[3] || feet.x < h[0] || feet.x > h[2] : feet.z > 0.25) ? data.lit.outside * (1 - n) + 2.5 * n : 1.4 * (1 - n) + 1.95 * n);
  function setLight(n) { const L = acts.lit; L.nto = n; L.to = 1; idle = 0; light.forEach((b, i) => { b.setAttribute('aria-pressed', i === n); b.blur(); }); }

  function fit() { camera.fov = cam ? lens.fov(window.innerWidth, window.innerHeight) : window.innerWidth < window.innerHeight ? 92 : 66; camera.updateProjectionMatrix(); }

  function push() {                                    // walls, railings, furniture: slide along, never through
    for (let i = 0; i < 3; i++) {
      seg.start.set(feet.x, feet.y + STEP + R, feet.z); seg.end.set(feet.x, feet.y + EYE, feet.z);
      box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(R);
      let hit = false;
      bvh.shapecast({
        intersectsBounds: (bb) => bb.intersectsBox(box),
        intersectsTriangle: (t) => {
          const d = t.closestPointToSegment(seg, a, b);
          if (d >= R) return;
          let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz);
          if (l < 1e-5) return;
          const m = (R - d) / l; dx *= m; dz *= m; hit = true;
          feet.x += dx; feet.z += dz; seg.start.x += dx; seg.end.x += dx; seg.start.z += dz; seg.end.z += dz;
        },
      });
      if (!hit) break;
    }
  }

  function move(dx, dz) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
    for (let i = 0; i < n; i++) {
      const x = feet.x, z = feet.z; feet.x += dx / n; feet.z += dz / n; acts?.push(); push();
      const y = ground();
      if (y > feet.y) feet.y = y;                       // up one step
      if (Math.hypot(feet.x - mid.x, feet.z - mid.z) > 45) { feet.x = x; feet.z = z; }
    }
  }

  function step(dt) {
    if (cam && idle < 1.9 && lens.late(dt)) setCam(false);
    if (!cam && dt > 0.026 && ++slow > 40 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(1); renderer.setSize(window.innerWidth, window.innerHeight, false); }
    dt = Math.min(dt, 0.05);
    const k = (...c) => c.some((x) => keys.has(x));
    let ix = stick.x + (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0), iy = stick.y + (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
    const len = Math.hypot(ix, iy); if (len > 1) { ix /= len; iy /= len; }
    const top = k('ShiftLeft', 'ShiftRight') || Math.hypot(stick.x, stick.y) > 0.97 ? RUN : WALK, s = Math.sin(yaw), c = Math.cos(yaw), e = 1 - Math.exp(-dt * 9);
    vx += ((ix * c - iy * s) * top - vx) * e; vz += ((-ix * s - iy * c) * top - vz) * e;
    const ox = feet.x, oz = feet.z;
    if (Math.hypot(vx, vz) > 0.02) move(vx * dt, vz * dt); else vx = vz = 0;
    const y = ground();
    if (!air && feet.y - y > 0.5) { air = true; up = 0; }      // off an edge
    if (air) {
      up -= 9.8 * dt; let d = up * dt;
      if (d > 0) { ray.direction.y = 1; const h = drop(feet.x, feet.y + EYE, feet.z); ray.direction.y = -1; if (h && h.distance < d + 0.18) { d = Math.max(0, h.distance - 0.18); up = 0; } }      // head under a ceiling or slab
      feet.y += d; if (up <= 0 && feet.y <= y) { feet.y = y; air = false; up = 0; }
    } else feet.y = y;
    eyeY += (feet.y - eyeY) * (1 - Math.exp(-dt * (air ? 40 : 11)));
    speed += (Math.hypot(feet.x - ox, feet.z - oz) / dt - speed) * e; stride += speed * dt * 4.4;
    if (cam) {
      // the camera hangs on the body: it follows the look with a little delay and a small overshoot
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
      for (let i = 0; i < n; i++) {
        if (still) { head.yaw = yaw; head.pitch = pitch; break; }
        head.vy += ((yaw - head.yaw) * 420 - head.vy * 30) * h; head.yaw += head.vy * h; head.vp += ((pitch - head.pitch) * 420 - head.vp * 30) * h; head.pitch += head.vp * h;
      }
      const o = body.move(dt, air ? 0 : speed, head.vy, air ? 0 : Math.max(0, feet.y - eyeY), calm), ry = head.yaw + o.yaw, rp = head.pitch + o.pitch;
      if (o.step) steps.play(o.step);
      if (!acts) { ray.direction.y = 1; lens.eye(!!drop(feet.x, eyeY + EYE + 0.1, feet.z), dt); ray.direction.y = -1; }
      camera.position.set(feet.x + o.x * c, eyeY + EYE + o.y, feet.z - o.x * s);
      rate.yaw = (ry - camera.rotation.y) / dt; rate.pitch = (rp - camera.rotation.x) / dt;
      camera.rotation.set(rp, ry, o.roll, 'YXZ');
    } else {
      const amp = still ? 0 : Math.min(speed / WALK, 1.3) * 0.016;
      camera.position.set(feet.x + Math.cos(stride / 2) * amp * 0.7 * c, eyeY + EYE + Math.sin(stride) * amp, feet.z - Math.cos(stride / 2) * amp * 0.7 * s);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
    }
    if (acts) {                                          // eyes: the garden is much brighter than the room
      acts.step(dt); const z = renderer.toneMappingExposure, t = tone(acts.lit.nto); if (Math.abs(t - z) > 0.004) { renderer.toneMappingExposure += (t - z) * (1 - Math.exp(-dt * 2.2)); idle = 0; }
      if (++beat % 5 === 0) map.step(feet.x, feet.z, yaw, hs ? data.acts.levels.reduce((k, y, i) => (feet.y > y - 1.2 ? i : k), 0) : 0);
    }
    lastDt = dt; world.children[0].position.copy(camera.position);
    // standing still: the movement fades out and drawing stops, so the phone stays cool
    const busy = len > 0 || speed > 0.03 || air || Math.abs(yaw - seenYaw) + Math.abs(pitch - seenPitch) > 1e-4 || Math.abs(eyeY - feet.y) > 0.002;
    seenYaw = yaw; seenPitch = pitch; idle = busy ? 0 : idle + dt; calm += ((idle > 0.8 ? 0 : 1) - calm) * (1 - Math.exp(-dt * 3));
    const was = rest; rest = idle >= 1.9; return !rest || !was;
  }

  function render() { if (cam) lens.render(scene, camera, lastDt, rate, rest); else renderer.render(scene, camera); }
  function setCam(v) {
    cam = v; idle = 0; btnCam.setAttribute('aria-pressed', v); world.children[0].material.uniforms.bright.value = v ? 1.25 : 1;
    head.yaw = yaw; head.pitch = pitch; head.vy = head.vp = 0; camera.rotation.set(pitch, yaw, 0, 'YXZ'); lens.reset(); fit();
  }

  // ---------- Input ----------
  const setStick = (e) => {
    const r = pad.getBoundingClientRect(), m = r.width / 2 - 18; let x = (e.clientX - r.left - r.width / 2) / m, y = (e.clientY - r.top - r.height / 2) / m;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    knob.style.transform = `translate(${x * m}px, ${y * m}px)`; stick.x = Math.abs(x) < 0.12 ? 0 : x; stick.y = Math.abs(y) < 0.12 ? 0 : -y;
  };
  const letGo = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  const jump = () => { if (!air) { air = true; up = JUMP; idle = 0; hint.classList.add('gone'); } };
  const EV = [
    [btnJump, 'pointerdown', (e) => { e.preventDefault(); jump(); }], [btnJump, 'click', (e) => { if (!e.detail) jump(); btnJump.blur(); }],
    [pad, 'pointerdown', (e) => { stick.id = e.pointerId; try { pad.setPointerCapture(e.pointerId); } catch { /* old browser */ } setStick(e); hint.classList.add('gone'); }],
    [pad, 'pointermove', (e) => { if (e.pointerId === stick.id) setStick(e); }],
    [pad, 'pointerup', letGo], [pad, 'pointercancel', letGo],
    [canvas, 'pointerdown', (e) => { if (look.id === null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch { /* old browser */ } } }],
    [canvas, 'pointermove', (e) => {
      if (e.pointerId !== look.id) return;
      const f = 0.0052 * Math.min(1.4, 700 / Math.min(window.innerWidth, window.innerHeight));
      yaw -= (e.clientX - look.x) * f; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - look.y) * f, -1.35, 1.35); look.x = e.clientX; look.y = e.clientY;
    }],
    [canvas, 'pointerup', (e) => { if (e.pointerId === look.id) look.id = null; }], [canvas, 'pointercancel', () => { look.id = null; }],
    [window, 'keydown', (e) => { if (e.code === 'Escape') { exit(); return; } if (e.code === 'Space' && !/^(BUTTON|INPUT)$/.test(e.target.tagName)) { e.preventDefault(); if (!e.repeat) jump(); return; } if (/^(Arrow|Key[WASD]|Shift)/.test(e.code)) { keys.add(e.code); hint.classList.add('gone'); if (e.code.startsWith('Arrow')) e.preventDefault(); } }],
    [window, 'keyup', (e) => keys.delete(e.code)], [window, 'blur', () => { keys.clear(); letGo(); }],
    [document.getElementById('walkExit'), 'click', exit],
    ...(acts ? [[light[0], 'click', () => setLight(0)], [light[1], 'click', () => setLight(1)], [window, 'resize', () => { map.resize(); idle = 0; }]] : []),
    [btnCam, 'click', () => { setCam(!cam); btnCam.blur(); }],
    [btnSnd, 'click', () => { steps.on = !steps.on; btnSnd.setAttribute('aria-pressed', steps.on); btnSnd.blur(); }],
  ];

  function enter() {
    api.on = true; ratio = renderer.getPixelRatio(); slow = 0; feet.fromArray(start); feet.y = drop(feet.x, start[1] + 1, feet.z)?.point.y ?? base; eyeY = feet.y; yaw = w.yaw ?? 0; pitch = 0; if (acts) renderer.toneMappingExposure = tone(acts.lit.nto); vx = vz = up = 0; air = false;
    scene.add(world); ui.classList.remove('hidden'); hint.classList.remove('gone'); document.body.classList.add('isWalk'); document.activeElement?.blur?.();
    hint.textContent = document.body.classList.contains('mode-mobile') ? acts ? 'Left thumb: walk. Drag: look. Point the dot at the TV, door, wall or chairs.' : 'Left thumb: walk. Drag anywhere else: look around.' : acts ? 'W A S D: walk. Space: jump. Drag: look. Point the dot at things, press E.' : 'W A S D: walk. Shift: faster. Space: jump. Drag: look around.';
    EV.forEach(([t, n, f]) => t.addEventListener(n, f)); setCam(cam); steps.start(); acts?.start(); setTimeout(() => hint.classList.add('gone'), 7000);
  }
  function warm() {                                      // one hidden picture: shaders, textures and buffers are ready before the first step
    const p = camera.position.clone(), q = camera.quaternion.clone(), f = camera.fov, z = renderer.toneMappingExposure, hid = [];
    model.traverse((o) => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; hid.push(o); } });
    camera.position.set(start[0], start[1] + EYE, start[2]); camera.updateMatrixWorld(); camera.rotation.set(0, w.yaw ?? 0, 0, 'YXZ'); fit(); acts?.warm(renderer, true);
    lens.render(scene, camera, 0.016, rate, true); lens.render(scene, camera, 0.016, rate, false);
    acts?.warm(renderer, false); for (const o of hid) o.frustumCulled = true; camera.position.copy(p); camera.quaternion.copy(q); camera.fov = f; camera.updateProjectionMatrix(); renderer.toneMappingExposure = z;
  }
  api.warm = warm;
  function exit() {
    if (!api.on) return;
    api.on = false; EV.forEach(([t, n, f]) => t.removeEventListener(n, f)); keys.clear(); letGo(); look.id = null; steps.stop(); acts?.stop(); renderer.toneMappingExposure = bright * (acts?.lit.nto ? 1.5 : 1); lens.free(); renderer.setRenderTarget(null);
    scene.remove(world); ui.classList.add('hidden'); document.body.classList.remove('isWalk');
    if (renderer.getPixelRatio() !== ratio) { renderer.setPixelRatio(ratio); renderer.setSize(window.innerWidth, window.innerHeight, false); }
    onExit();
  }
  return api;
}
