// Body-camera look for Walk mode: wide curved lens, soft dark corners, crisp edges, auto exposure; and the movement of a camera worn by a walking person.
// Numbers measured on body-camera game footage: 1 stride (2 steps) a second, roll 1 to 2.5 deg a stride.
import * as THREE from 'three';

const HALF = THREE.MathUtils.degToRad(52), TALL = THREE.MathUtils.degToRad(57), CURVE = .13;     // centre to corner of the picture; how strongly the lens bends
const QUAD = new THREE.PlaneGeometry(2, 2), CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export function createLens(renderer, phone, hdr, small) {
  // Phones first: the picture starts at a size every phone can draw, grows while frames come on time, and shrinks for good when they come late.
  const size = new THREE.Vector2(), PIXELS = small ? [340e3, 460e3, 600e3, 760e3] : phone ? [430e3, 640e3, 820e3, 1050e3, 1300e3] : [1e6, 1.6e6, 2.6e6, 3.6e6], KEY = small ? 'guloWalkSizeS' : 'guloWalkSize2', today = Math.floor(Date.now() / 864e5);
  let top = PIXELS.length - 1, moving = null, full = null, last = null, before = 0, fixed = false, wait = 0, sum = 0, n = 0, slow = 0, good = 0, light = 1;
  try { const [s, day] = (localStorage.getItem(KEY) || '').split(':').map(Number); if (day === today) top = Math.min(top, s); } catch { /* private window */ }
  let level = Math.min(small ? 1 : 2, top);
  const scene = new THREE.Scene(), quad = new THREE.Mesh(QUAD); quad.frustumCulled = false; scene.add(quad);
  const U = { t: { value: null }, aspect: { value: 1 }, px: { value: new THREE.Vector2() }, lag: { value: new THREE.Vector2() }, time: { value: 0 }, light: { value: 1 } };
  quad.material = new THREE.ShaderMaterial({
    uniforms: U, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t; uniform float aspect, time, light; uniform vec2 lag, px; varying vec2 u;
      vec3 at(vec2 p){ vec3 c = texture2D(t, p).rgb; return c / (1. + max(c.r, max(c.g, c.b))); }
      void main(){
        vec2 d = vec2(aspect, 1.) / length(vec2(aspect, 1.)), q = (u * 2. - 1.) * d; float r2 = dot(q, q);
        vec2 p = (q * ${(1 - CURVE).toFixed(3)} + q * r2 * ${CURVE.toFixed(3)}) / d * .5 + .5;      // gentle curve, 1 at the corner
        // edges made crisp again after the curve; never brighter or darker than what is beside them
        vec3 e = at(p), a = at(p + vec2(px.x, 0.)), b = at(p - vec2(px.x, 0.)), c = at(p + vec2(0., px.y)), f = at(p - vec2(0., px.y));
        vec3 lo = min(e, min(min(a, b), min(c, f))), hi = max(e, max(max(a, b), max(c, f)));
        vec3 o = clamp(e + (e * 4. - a - b - c - f) * .22, lo, hi); o /= max(1. - max(o.r, max(o.g, o.b)), .004);
        o *= light;
        q += lag; o *= 1. - .6 * smoothstep(.82, 1.15, dot(q, q));
        gl_FragColor = vec4(o, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + time * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .006;      // only enough to hide bands
      }`,
  });
  return {
    get level() { return level; }, get light() { return light; }, get size() { return last ? [last.width, last.height] : null; },
    fov(w, h) { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h > w ? TALL : HALF) * h / Math.hypot(w, h))); },
    reset() { wait = 30; sum = n = slow = good = 0; },
    late(dt) {                                             // real time between frames, looked at 24 at a time
      if (fixed || wait-- > 0 || dt > .25) return false;
      sum += dt; if (dt > .0205) slow++; if (++n < 24) return false;
      const mean = sum / n, late = slow > 9; sum = n = slow = 0;      // one hiccup is not a slow phone
      if (late) {
        good = 0; wait = 12; if (before && mean > before * .93) { fixed = true; level++; try { localStorage.removeItem(KEY); } catch { /* private window */ } return false; }      // smaller did not help: the picture size is not what is slow (or the phone is set to 30 a second), so keep the good size
        if (!level) { try { localStorage.setItem('guloLite', Date.now()); } catch { /* private window */ } return true; }      // still late at the smallest size: the lens has to go, and the next visit gets the light pictures
        before = mean;
        top = --level; try { localStorage.setItem(KEY, top + ':' + today); } catch { /* private window */ } return false;
      }
      if (mean < .0178 && level < top && ++good > 4) { good = 0; level++; wait = 12; }
      return false;
    },
    render(world, camera, dt, rate, rest) {             // rest: standing still, one last picture with everything the screen can show
      renderer.getDrawingBufferSize(size); const k = Math.min(1.2, Math.sqrt((rest ? small ? 1.1e6 : phone ? 1.6e6 : 3.6e6 : PIXELS[level]) / (size.x * size.y))), w = Math.round(size.x * k), h = Math.round(size.y * k);
      let rt = rest ? full : moving;                       // two pictures kept side by side: changing between walking and standing costs nothing
      if (!rt || rt.width !== w || rt.height !== h || rt.samples !== (phone ? 2 : 4)) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(w, h, { samples: phone ? 2 : 4 }); wait = Math.max(wait, 6); if (rest) full = rt; else moving = rt; if (hdr) { rt.texture.type = THREE.HalfFloatType; rt.texture.format = THREE.RGBFormat; rt.texture.internalFormat = 'R11F_G11F_B10F'; } else rt.texture.colorSpace = THREE.SRGBColorSpace; }
      const c = THREE.MathUtils.clamp;
      renderer.setRenderTarget(rt); renderer.render(world, camera); renderer.setRenderTarget(null);
      last = rt; U.t.value = rt.texture; U.px.value.set(1 / w, 1 / h); U.aspect.value = size.x / size.y; U.time.value = (U.time.value + dt) % 10; U.light.value = light;
      U.lag.value.x += (c(rate.yaw * .012, -.03, .03) - U.lag.value.x) * Math.min(1, dt * 8); U.lag.value.y += (c(-rate.pitch * .012, -.03, .03) - U.lag.value.y) * Math.min(1, dt * 8);
      renderer.render(scene, CAM);
    },
    eye(dark, dt) { light += ((dark ? 1.15 : 1) - light) * (1 - Math.exp(-dt * 1.8)); },      // eyes getting used to the shade under a roof
    free() { moving?.dispose(); full?.dispose(); moving = full = null; },
  };
}

// The head and chest of a walking person. Angles in radians, distances in metres.
export function createBody(still) {
  const D = Math.PI / 180, MILD = .55, o = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0, step: 0 };
  let phase = 0, time = 0, amp = 0, lean = 0, dip = 0, dipV = 0, last = 0;
  const wander = (t, s) => Math.sin(t * 1.13 + s) * .5 + Math.sin(t * 2.71 + s * 2.3) * .3 + Math.sin(t * 5.3 + s * 4.1) * .2;
  return {
    out: o,
    move(dt, speed, yawRate, climb, calm) {
      time += dt; o.step = 0;
      const go = Math.min(speed / 1.7, 1.7); amp += (Math.min(go, 1.45) - amp) * (1 - Math.exp(-dt * 6));
      if (speed > .15) phase += dt * Math.sqrt(go) * 2 * Math.PI;            // one stride a second at walking speed
      const beat = Math.floor(phase / Math.PI); if (beat !== last) { last = beat; o.step = Math.max(.35, Math.min(go, 1.5)); dipV -= .16 * go; }
      dipV += (-dip * 260 - dipV * 17 + climb * 9) * dt; dip += dipV * dt;     // the knock of the heel, softened by the body
      const q = still ? 0 : 1, s = Math.sin(phase), s2 = Math.cos(phase * 2);
      lean += (THREE.MathUtils.clamp(yawRate * .028, -.075, .075) - lean) * (1 - Math.exp(-dt * 7));
      o.x = q * s * .02 * amp; o.y = q * (-s2 * .017 * amp + dip * .8 + Math.sin(time * 1.5) * .003 * calm);
      o.roll = q * (-s * 1.3 * D * amp + wander(time, 1) * calm * .45 * D * (1 + amp) + lean);
      o.yaw = q * (Math.sin(phase + .6) * .75 * D * amp + wander(time * .8, 7) * calm * .5 * D * (1 + amp * .6));
      o.pitch = q * (-Math.cos(phase * 2 + .5) * .5 * D * amp + dip * 1.1 + (wander(time * .9, 3) * .4 + Math.sin(time * 1.5) * .15) * calm * D);
      for (const k of ['x', 'y', 'roll', 'yaw', 'pitch']) o[k] *= MILD;      // much calmer than a real chest camera
      return o;
    },
  };
}

export function createSteps() {
  const l = []; let ctx = null, last = -1;
  return {
    on: true,
    async start() {
      if (ctx) { ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC();
      for (let i = 1; i <= 4; i++) fetch(new URL(`snd/bare_${i}.mp3`, import.meta.url)).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((a) => l.push(a)).catch(() => {});
    },
    stop() { ctx?.suspend(); },
    play(force) {                                         // bare feet, quiet
      if (!this.on || !ctx || !l.length) return;
      let i = Math.floor(Math.random() * l.length); if (i === last) i = (i + 1) % l.length; last = i;
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = l[i]; s.playbackRate.value = .94 + Math.random() * .12; g.gain.value = .16 * force * (.85 + Math.random() * .3);
      s.connect(g).connect(ctx.destination); s.start();
    },
  };
}
