// A whole house with real light, made for phones: every room is its own piece with its own light switch, reflections and list of what can be seen from it.
import * as THREE from 'three';

const load = (url) => new Promise((ok, no) => new THREE.TextureLoader().load(url, ok, undefined, no));
const three = (a) => new THREE.Vector3(...a), LIN = THREE.LinearSRGBColorSpace;

/** lit.zones: [{ name, box: [[min],[max]] or null for outside, eye, env }]; mesh names say which light picture, userData.zone which room (24 to 26: outside, in three pieces) */
export async function lightHouse(model, base, lit, renderer, scene) {
  const pic = async (u, mip) => { const t = await load(base + u); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = !!mip; if (!mip) t.minFilter = THREE.LinearFilter; return t; };
  const Z = lit.zones, keys = Object.keys(lit.light);
  const [trees, lights, envs] = await Promise.all([pic(lit.trees.map, true), Promise.all(keys.map((k) => pic(lit.light[k], true))), Promise.all(Z.map((z) => pic(z.env)))]);
  const LM = {}; keys.forEach((k, i) => { const t = lights[i]; t.flipY = false; t.channel = 1; t.anisotropy = 4; LM[k] = t; });
  const night = { lamp: [1.12, .82, .53], garden: [1.35, .95, .58], moon: [.0055, .0095, .021], low: [.019, .034, .085], high: [.0025, .006, .024], leaf: [.0035, .006, .011], ...lit.night };

  // reflections: left half of a picture with lamps, right half daylight only. Made again when morning turns to night, the room you are in first.
  const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), eu = { a: { value: null }, lamp: { value: new THREE.Vector3() }, day: { value: new THREE.Vector3() } };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, uniforms: eu, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 u; uniform sampler2D a; uniform vec3 lamp, day; vec3 at(float x){ return pow(texture2D(a, vec2(x, u.y)).rgb, vec3(2.2)); } void main(){ float x = clamp(u.x * .5, .001, .499); vec3 d = at(x + .5), l = max(at(x) - d, 0.); gl_FragColor = vec4((d * day + l * lamp) * ${lit.max.toFixed(1)}, 1.); }` }));
  quad.frustumCulled = false; sc.add(quad); const pm = new THREE.PMREMGenerator(renderer), rts = {}, mir = Z.map(() => null), use = Z.map(() => []); let todo = [];
  function mirror(i, dark) {
    const e = envs[i], w = e.image.width / 2, h = e.image.height, rt = rts[w] ||= new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }), old = renderer.getRenderTarget(); rt.texture.mapping = THREE.EquirectangularReflectionMapping; rt.texture.colorSpace = LIN;
    eu.a.value = e; eu.day.value.set(...(dark ? night.moon : [1, 1, 1])); if (dark) eu.lamp.value.set(...night.lamp); else eu.lamp.value.setScalar(1);
    renderer.setRenderTarget(rt); renderer.render(sc, cam); const m = pm.fromEquirectangular(rt.texture, mir[i]); renderer.setRenderTarget(old); e.dispose();
    if (!mir[i]) { mir[i] = m; } for (const u of use[i]) u.envMap = m.texture;
  }
  Z.forEach((z, i) => mirror(i, false)); scene.environment = null;

  const shared = { litGarden: { value: new THREE.Vector3() }, litDay: { value: new THREE.Vector3(1, 1, 1) }, litLow: { value: new THREE.Vector3() }, litHigh: { value: new THREE.Vector3() }, litGrass: { value: new THREE.Vector3() }, litOut: { value: 1 } };
  const own = Z.map((z) => ({ litMin: { value: three(z.box ? z.box[0] : [0, 0, 0]) }, litMax: { value: three(z.box ? z.box[1] : [1, 1, 1]) }, litEye: { value: three(z.eye) }, litLamp: { value: three(lit.lamp) }, litOn: { value: 1 }, litTv: { value: new THREE.Vector4() }, litTvN: { value: new THREE.Vector3(1, 0, 0) } }));
  const patch = (m, kind, z) => {
    const dull = kind !== 'E' && m.roughness > .72 && m.metalness < .1, out = !z;      // walls, cloth: no reflection picture needed, most of the screen gets cheaper
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared, own[z]);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt;').replace('#include <project_vertex>', '#include <project_vertex>\nlitAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      const SKY = 'vec3 u = reflect(v, n); vec3 sky = mix(litGrass, mix(litLow, litHigh, clamp(u.y, 0., 1.)), smoothstep(-.12, .12, u.y)) * (1. - material.roughness * .85);';
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt; uniform vec3 litMin, litMax, litEye, litLamp, litGarden, litDay, litLow, litHigh, litGrass, litTvN; uniform vec4 litTv; uniform float litOut, litOn;')
        .replace('#include <color_fragment>', kind === 'V' ? '' : '#include <color_fragment>')
        .replace('#include <lights_fragment_maps>', `
          ${kind === 'V' ? 'vec4 litPic = pow(max(vColor, vec4(0.)), vec4(2.2));' : kind === 'E' ? '' : 'vec4 litPic = texture2D(lightMap, vLightMapUv); litPic = pow(vec4(litPic.rgb, max(0., (litPic.a * 255. - 64.) / 191.)), vec4(2.2));'}
          vec3 litHere = ${kind === 'E' ? 'litDay * 1.2' : `(litPic.rgb * litDay + litPic.a * ${out ? 'litGarden' : 'litLamp'}) * ${lit.max.toFixed(1)}`};
          ${out ? '' : 'if (litTv.w > 0.) { vec3 t = litTv.xyz - litAt; float d2 = dot(t, t); t /= sqrt(d2); litHere += vec3(.62, .82, 1.) * litTv.w * max(dot(inverseTransformDirection(geometryNormal, viewMatrix), t), 0.) * max(-dot(t, litTvN), 0.) / (d2 + .6); }'}      // glow of the TV
          irradiance += litHere * PI;
          #ifdef USE_ENVMAP
          {
            vec3 v = inverseTransformDirection(-geometryViewDir, viewMatrix), n = inverseTransformDirection(geometryNormal, viewMatrix);
            float shade = smoothstep(.0, .16, dot(litHere, vec3(.3, .6, .1))); ${kind === 'E' ? 'shade = 1.;' : 'shade = mix(shade, 1., metalness * .75);'}
            ${out ? `${SKY} vec3 far = sky;` : dull ? 'vec3 far = litHere * .8;' : `
            vec3 r = normalize(mix(reflect(v, n), n, material.roughness * material.roughness)), at = clamp(litAt, litMin + .01, litMax - .01), k = max((litMax - at) / r, (litMin - at) / r); r = at + r * min(min(k.x, k.y), k.z) - litEye;      // reflections stay where the walls are
            vec3 far = textureCubeUV(envMap, normalize(r), material.roughness).rgb * litOn;
            ${kind === 'E' ? `if (litOut > .5) { ${SKY} far = sky; }` : ''}`}
            radiance += far * shade;
          }
          #endif`);
      if (kind === 'E') s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (opacity < 1.) { float fr = .04 + .96 * pow(1. - abs(dot(normal, geometryViewDir)), 5.); gl_FragColor = vec4(radiance, clamp(fr, .03, .8)); }');
    };
    m.customProgramCacheKey = () => 'house' + kind + dull + out;
  };
  const glow = Z.map(() => []), made = new Map(), list = [], zmats = Z.map(() => ({})); model.traverse((o) => { if (o.isMesh) list.push(o); });
  const pieces = {}; let small = 0;
  for (const o of list) {
    const top = o.userData.zone === undefined ? o.parent : o, full = top.userData.zone ?? 0, z = full > 23 ? 0 : full, src = o.material, u = src.userData, k = z + src.uuid, name = src.name.replace(/^w_[A-Z]_/, '');
    if (!top.userData.act) (pieces[full] ||= []).push(o);
    let m = made.get(k);
    if (!m) {
      const kind = u.lm || 'E';
      if (u.emit) {
        const on = new THREE.Color().setRGB(...u.tint.map((c) => c * u.emit), LIN), off = new THREE.Color().setRGB(...u.tint.map((c) => c * .45), LIN); m = new THREE.MeshBasicMaterial({ color: on.clone() }); m.name = src.name; m.userData = u; glow[z].push([m.color, off, on, /gbulb/.test(name) || !z]);
      } else {
        m = src.clone(); if (u.tint) m.color.setRGB(...u.tint, LIN); if (m.map) m.map.anisotropy = /floor|rug|teak|oak|tile/.test(name) ? 8 : 4;
        m.envMap = mir[z].texture; m.envMapIntensity = 1; use[z].push(m); if (LM[kind]) m.lightMap = LM[kind];
        if (/frond/.test(name)) { m.transparent = false; m.depthWrite = true; m.alphaTest = .42; m.side = THREE.DoubleSide; }      // palm leaves: a picture with holes, drawn like a solid thing
        m.vertexColors = kind === 'V'; patch(m, kind === 'V' ? 'V' : kind === 'E' ? 'E' : 'L', z);
      }
      made.set(k, m); (zmats[z][name] ||= []).push(m); small++;
    }
    o.material = m; if ((u.lm || 'E') === 'E' && !u.emit) o.renderOrder = 2;
  }

  const far = new THREE.Group(), dusk = { value: 0 }, sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { dusk, low: { value: three(night.low) }, high: { value: three(night.high) } },
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 d; uniform float dusk; uniform vec3 low, high;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0., 1.); vec3 c = mix(vec3(.80,.90,1.), vec3(.26,.50,.92), sqrt(h)) * 3.2;
        if (dusk > 0.) {
          vec3 k = mix(low, high, pow(h, .6)), p = n * 95., i = floor(p); float s = hash(i);
          if (s > .985) k += vec3(.75, .85, 1.) * smoothstep(.34, .0, length(fract(p) - .5)) * (s - .985) * 60. * smoothstep(.12, .5, h);
          float m = dot(n, normalize(vec3(-.30, .52, .80))); k += vec3(1.1, 1.05, .92) * smoothstep(.99955, .99975, m) + vec3(.10, .14, .22) * pow(max(m, 0.), 180.);
          c = mix(c, k, dusk);
        }
        gl_FragColor = vec4(c, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
  sky.frustumCulled = false; sky.renderOrder = 50; far.add(sky);      // last, only where nothing covers it
  {                                                        // the trees all round: one curved picture
    const t = lit.trees, n = 96, V = [], U = [], I = [];
    for (let i = 0; i <= n; i++) { const a = -Math.PI + Math.PI * 2 * i / n; for (const [e, v] of [[t.low, 0], [t.high, 1]]) { V.push(t.at[0] + Math.cos(a) * t.r, t.at[1] + Math.tan(e * Math.PI / 180) * t.r, t.at[2] + Math.sin(a) * t.r); U.push(i / n, v); } if (i < n) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); const hi = Math.tan(t.high * Math.PI / 180), low = Math.tan(t.low * Math.PI / 180);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { t: { value: trees }, dusk, leaf: { value: three(night.leaf) } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform float dusk; uniform vec3 leaf; void main(){ float e = atan(mix(${low.toFixed(5)}, ${hi.toFixed(5)}, u.y)) * 57.29578; vec4 c = texture2D(t, vec2(u.x, (e - ${t.low.toFixed(1)}) / ${(t.high - t.low).toFixed(1)})); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)) * ${lit.max.toFixed(1)} * mix(vec3(1.), leaf + vec3(.024, .017, .007) * smoothstep(20., 2., e), dusk), c.a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
    m.renderOrder = -5; far.add(m);
  }
  scene.add(far); renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = lit.exposure || 1;

  // n: morning 0, night 1 (nto: where it is going); room[z]: lamps of a room k, to
  const tmp = new THREE.Vector3(), mix3 = (u, a, b, n) => u.value.set(...a).lerp(tmp.set(...b), n), room = Z.map(() => ({ k: 1, to: 1 })); let dark = false;
  const state = model.userData.lit = { n: 0, nto: 0, room, zmats, pieces, here: 0,
    zone(z) {                                              // lamps of one room
      const n = state.n, k = room[z].k, o = own[z]; mix3(o.litLamp, lit.lamp, night.lamp, n); o.litLamp.value.multiplyScalar(k); o.litOn.value = 1 - (1 - k) * (.4 + .57 * n);
      for (const [c, off, on, out] of glow[z]) { c.copy(off).multiplyScalar(1 - .97 * n).lerp(on, out ? n : k); if (n && (out || k)) { c.g *= 1 - .10 * n; c.b *= 1 - .26 * n; } }
    },
    tv(z, at, normal, w) { const o = own[z]; o.litTv.value.set(...at, w * (.4 + .6 * state.n)); o.litTvN.value.set(...normal); },
    set() {
      const n = state.n; shared.litGarden.value.set(...night.garden).multiplyScalar(n); mix3(shared.litDay, [1, 1, 1], night.moon, n); mix3(shared.litLow, [3.4, 3.7, 4], night.low, n); mix3(shared.litHigh, [1.6, 2.4, 3.8], night.high, n); mix3(shared.litGrass, [.5, .7, .3], [.012, .018, .012], n); dusk.value = n;
      Z.forEach((z, i) => state.zone(i));
      if (dark !== n > .5) { dark = n > .5; const c = state.here; todo = Z.map((z, i) => i).filter((i) => i !== c); mirror(c, dark); }
    },
    more() { if (!todo.length) return false; mirror(todo.shift(), dark); return true; },      // one room a frame
    outside(v) { shared.litOut.value = v ? 1 : 0; },
    show(mask) { for (const [z, L] of Object.entries(pieces)) { const v = mask === null || !!(mask & (1 << z)); if (L.shown !== v) { L.shown = v; for (const o of L) o.visible = v; } } },
  };
  // sky, trees and the ground beyond the compound: only for walking. From outside the house stands alone on the page's dark background
  const land = list.filter((o) => /_(road|farground)$/.test(o.material.name)), home = new THREE.Box3(); for (const o of list) if (!land.includes(o)) home.expandByObject(o);
  const around = (v) => { far.visible = v; for (const o of land) o.material.visible = v; };
  around(false); state.set(); return { sky, around, home };
}
