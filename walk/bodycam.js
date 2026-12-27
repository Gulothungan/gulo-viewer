// Body-camera look for Walk mode: wide curved lens, soft dark corners, colour fringe, motion blur,
// auto exposure, fine grain; and the movement of a camera worn by a walking person.
// Numbers measured on body-camera game footage: 1 stride (2 steps) a second, roll 1 to 2.5 deg a stride.
import * as THREE from 'three';

const HALF = THREE.MathUtils.degToRad(52), TALL = THREE.MathUtils.degToRad(57), CURVE = .13;     // centre to corner of the picture; how strongly the lens bends
const QUAD = new THREE.PlaneGeometry(2, 2), CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';

export function createLens(renderer, phone, hdr) {
  // Phones first: an 8-bit picture with a fixed number of pixels, one light pass, and smaller steps when frames come late.
  const size = new THREE.Vector2(), LEVEL = [1, .8, .64, .5], BUDGET = phone ? 620e3 : 2.6e6;
  let rt = null, level = 0, wait = 0, sum = 0, n = 0, light = 1;
  const scene = new THREE.Scene(), quad = new THREE.Mesh(QUAD); quad.frustumCulled = false; scene.add(quad);
  const U = { t: { value: null }, aspect: { value: 1 }, turn: { value: new THREE.Vector2() }, lag: { value: new THREE.Vector2() }, time: { value: 0 }, light: { value: 1 } };
  quad.material = new THREE.ShaderMaterial({
    uniforms: U, vertexShader: VERT, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D t; uniform float aspect, time, light; uniform vec2 turn, lag; varying vec2 u;
      void main(){
        vec2 d = vec2(aspect, 1.) / length(vec2(aspect, 1.)), q = (u * 2. - 1.) * d; float r2 = dot(q, q);
        vec2 p = q * ${(1 - CURVE).toFixed(3)} + q * r2 * ${CURVE.toFixed(3)}, f = q * r2 * .0035;      // gentle curve, 1 at the corner
        float n = fract(sin(dot(gl_FragCoord.xy + time * 61., vec2(12.9898, 78.233))) * 43758.5453);
        vec2 m = turn * (n * .33);
        vec3 a = texture2D(t, (p - f - turn * .5 + m) / d * .5 + .5).rgb, b = texture2D(t, (p - turn * .17 + m) / d * .5 + .5).rgb, c = texture2D(t, (p + f + turn * .17 + m) / d * .5 + .5).rgb;
        vec3 o = vec3(a.r * .6 + b.r * .4, a.g * .25 + b.g * .5 + c.g * .25, c.b * .6 + b.b * .4);
        o *= light;
        q += lag; o *= 1. - .85 * smoothstep(.78, 1.12, dot(q, q));
        gl_FragColor = vec4(o, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (n - .5) * .022;
      }`,
  });
  return {
    get level() { return level; }, get light() { return light; }, get size() { return rt ? [rt.width, rt.height] : null; },
    fov(w, h) { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h > w ? TALL : HALF) * h / Math.hypot(w, h))); },
    reset() { wait = 30; sum = n = 0; },
    late(dt) {                                             // real time between frames: 24 late frames make the picture one size smaller
      if (wait-- > 0 || dt > .25) return false;
      sum += dt; if (++n < 24) return false;
      const slow = sum / n > .024; sum = n = 0; if (!slow) return false;
      wait = 12; if (level < LEVEL.length - 1) { level++; return false; }
      return true;                                         // still late at the smallest size: the lens has to go
    },
    render(world, camera, dt, rate) {
      renderer.getDrawingBufferSize(size); const k = Math.min(phone ? 1 : 1.2, Math.sqrt(BUDGET / (size.x * size.y))) * LEVEL[level], w = Math.round(size.x * k), h = Math.round(size.y * k);
      if (!rt || rt.width !== w || rt.height !== h) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(w, h, { samples: phone ? 2 : 4 }); if (hdr) { rt.texture.type = THREE.HalfFloatType; rt.texture.format = THREE.RGBFormat; rt.texture.internalFormat = 'R11F_G11F_B10F'; } else rt.texture.colorSpace = THREE.SRGBColorSpace; }
      const c = THREE.MathUtils.clamp, f = 0.010 / HALF;     // shutter time: how far the view turns while it is open
      renderer.setRenderTarget(rt); renderer.render(world, camera); renderer.setRenderTarget(null);
      U.t.value = rt.texture; U.aspect.value = size.x / size.y; U.time.value = (U.time.value + dt) % 10; U.light.value = light;
      U.turn.value.set(c(rate.yaw * f, -.06, .06), c(-rate.pitch * f, -.06, .06));
      U.lag.value.x += (c(rate.yaw * .012, -.03, .03) - U.lag.value.x) * Math.min(1, dt * 8); U.lag.value.y += (c(-rate.pitch * .012, -.03, .03) - U.lag.value.y) * Math.min(1, dt * 8);
      renderer.render(scene, CAM);
    },
    eye(dark, dt) { light += ((dark ? 1.15 : 1) - light) * (1 - Math.exp(-dt * 1.8)); },      // eyes getting used to the shade under a roof
    free() { rt?.dispose(); rt = null; },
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
