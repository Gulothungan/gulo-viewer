// Body-camera look for Walk mode: wide curved lens, soft dark corners, colour fringe, motion blur,
// auto exposure, fine grain; and the movement of a camera worn by a walking person.
// Numbers measured on body-camera game footage: 1 stride (2 steps) a second, roll 1 to 2.5 deg a stride.
import * as THREE from 'three';

const HALF = THREE.MathUtils.degToRad(57);               // centre to corner of the picture
const QUAD = new THREE.PlaneGeometry(2, 2), CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export function createLens(renderer) {
  const size = new THREE.Vector2(), opt = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  let rt = null, eye = [new THREE.WebGLRenderTarget(1, 1, opt), new THREE.WebGLRenderTarget(1, 1, opt)], fresh = true;
  const scene = new THREE.Scene(), quad = new THREE.Mesh(QUAD); quad.frustumCulled = false; scene.add(quad);
  const meter = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, old: { value: null }, k: { value: 1 } }, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t, old; uniform float k; void main(){ float s = 0.;
      for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) { vec3 c = texture2D(t, .2 + .6 * (vec2(i, j) + .5) / 6.).rgb; s += log(max(dot(min(c, 1.2), vec3(.21, .72, .07)), .004)); }
      gl_FragColor = vec4(mix(texture2D(old, vec2(.5)).r, s / 36., k), 0., 0., 1.); }`,
  });
  const look = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, lum: { value: null }, aspect: { value: 1 }, px: { value: new THREE.Vector2() }, turn: { value: new THREE.Vector2() }, lag: { value: new THREE.Vector2() }, time: { value: 0 }, half0: { value: HALF } },
    vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t, lum; uniform float aspect, time, half0; uniform vec2 px, turn, lag; varying vec2 u;
      float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec2 bend(vec2 q){ float r = length(q); return q * (r < 1e-4 ? half0 / tan(half0) : tan(min(r * half0, 1.45)) / (r * tan(half0))); }
      void main(){
        vec2 d = vec2(aspect, 1.) / length(vec2(aspect, 1.)), q = (u * 2. - 1.) * d; float r = length(q), edge = smoothstep(.45, 1., r);
        float n = rnd(gl_FragCoord.xy + fract(time) * 61.); vec3 sum = vec3(0.), w = vec3(0.);
        for (int i = 0; i < 9; i++) {
          float a = (float(i) + n) / 9., m = fract(a * 4. + float(i) * .618) - .5;
          vec2 s = bend(q * (1. + (a - .5) * (.004 + .022 * edge)) + turn * m) / d * .5 + .5;
          vec3 k = max(vec3(1. - a * 2., 1. - abs(a * 2. - 1.), a * 2. - 1.), .06);
          sum += texture2D(t, clamp(s, .001, .999)).rgb * k; w += k;
        }
        vec3 c = sum / w; vec2 s = bend(q) / d * .5 + .5;
        vec3 near = .25 * (texture2D(t, s + px * vec2(1.6, 0.)).rgb + texture2D(t, s - px * vec2(1.6, 0.)).rgb + texture2D(t, s + px * vec2(0., 1.6)).rgb + texture2D(t, s - px * vec2(0., 1.6)).rgb);
        c = max(c + (texture2D(t, s).rgb - near) * .55 * (1. - edge) * (1. - min(length(turn) * 40., 1.)), 0.);
        c *= clamp(pow(.30 / exp(texture2D(lum, vec2(.5)).r), .55), .72, 1.7);
        float v = length(q + lag); c *= vec3(1. - smoothstep(.87, 1.0, v * .985), 1. - smoothstep(.87, 1.0, v), 1. - smoothstep(.87, 1.0, v * 1.015)) * (1. - .22 * v * v);
        c = mix(vec3(dot(c, vec3(.21, .72, .07))), c, .93);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (rnd(gl_FragCoord.xy * .5 + fract(time * 7.) * 91.) - .5) * .035;
      }`,
  });
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(scene, CAM); };
  return {
    fov(w, h) { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(HALF) * h / Math.hypot(w, h))); },
    reset() { fresh = true; },
    render(world, camera, dt, rate) {
      renderer.getDrawingBufferSize(size); const w = Math.round(size.x * 1.2), h = Math.round(size.y * 1.2);
      if (!rt || rt.width !== w || rt.height !== h) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }); }
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(world, camera);
      meter.uniforms.t.value = rt.texture; meter.uniforms.old.value = eye[0].texture; meter.uniforms.k.value = fresh ? 1 : 1 - Math.exp(-dt * 2.6); fresh = false;
      pass(meter, eye[1]); eye.reverse();
      const U = look.uniforms, f = 0.012 / HALF;           // shutter time in seconds: how far the view turns while it is open
      U.t.value = rt.texture; U.lum.value = eye[0].texture; U.aspect.value = size.x / size.y; U.px.value.set(1 / w, 1 / h); U.time.value = (U.time.value + dt) % 10;
      U.turn.value.set(THREE.MathUtils.clamp(rate.yaw * f, -.09, .09), THREE.MathUtils.clamp(-rate.pitch * f, -.09, .09));
      U.lag.value.x += (THREE.MathUtils.clamp(rate.yaw * .018, -.05, .05) - U.lag.value.x) * Math.min(1, dt * 8); U.lag.value.y += (THREE.MathUtils.clamp(-rate.pitch * .018, -.05, .05) - U.lag.value.y) * Math.min(1, dt * 8);
      pass(look, null);
    },
    free() { rt?.dispose(); rt = null; },
  };
}

// The head and chest of a walking person. Angles in radians, distances in metres.
export function createBody(still) {
  const D = Math.PI / 180, o = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0, step: 0 };
  let phase = 0, time = 0, amp = 0, lean = 0, dip = 0, dipV = 0, last = 0;
  const wander = (t, s) => Math.sin(t * 1.13 + s) * .5 + Math.sin(t * 2.71 + s * 2.3) * .3 + Math.sin(t * 5.3 + s * 4.1) * .2;
  return {
    out: o,
    move(dt, speed, yawRate, climb) {
      time += dt; o.step = 0;
      const go = Math.min(speed / 1.7, 1.7); amp += (Math.min(go, 1.45) - amp) * (1 - Math.exp(-dt * 6));
      if (speed > .15) phase += dt * Math.sqrt(go) * 2 * Math.PI;            // one stride a second at walking speed
      const beat = Math.floor(phase / Math.PI); if (beat !== last) { last = beat; o.step = Math.max(.35, Math.min(go, 1.5)); dipV -= .16 * go; }
      dipV += (-dip * 260 - dipV * 17 + climb * 9) * dt; dip += dipV * dt;     // the knock of the heel, softened by the body
      const q = still ? 0 : 1, s = Math.sin(phase), s2 = Math.cos(phase * 2);
      lean += (THREE.MathUtils.clamp(yawRate * .028, -.075, .075) - lean) * (1 - Math.exp(-dt * 7));
      o.x = q * s * .02 * amp; o.y = q * (-s2 * .017 * amp + dip * .8 + Math.sin(time * 1.5) * .003);
      o.roll = q * (-s * 1.3 * D * amp + wander(time, 1) * .45 * D * (1 + amp) + lean);
      o.yaw = q * (Math.sin(phase + .6) * .75 * D * amp + wander(time * .8, 7) * .5 * D * (1 + amp * .6));
      o.pitch = q * (-Math.cos(phase * 2 + .5) * .5 * D * amp + dip * 1.1 + wander(time * .9, 3) * .4 * D + Math.sin(time * 1.5) * .15 * D);
      return o;
    },
  };
}

export function createSteps() {
  const box = { tile: [], grass: [] }; let ctx = null, last = -1;
  return {
    on: true,
    async start() {
      if (ctx) { ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC();
      for (const [k, n] of [['tile', 5], ['grass', 4]]) for (let i = 1; i <= n; i++) fetch(new URL(`snd/${k}_${i}.mp3`, import.meta.url)).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((a) => box[k].push(a)).catch(() => {});
    },
    stop() { ctx?.suspend(); },
    play(kind, force) {
      const l = box[kind]; if (!this.on || !ctx || !l.length) return;
      let i = Math.floor(Math.random() * l.length); if (i === last) i = (i + 1) % l.length; last = i;
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = l[i]; s.playbackRate.value = .94 + Math.random() * .12; g.gain.value = .3 * force * (.85 + Math.random() * .3);
      s.connect(g).connect(ctx.destination); s.start();
    },
  };
}
