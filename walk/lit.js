// Rooms with real light: small repeating colour pictures x a light picture made in Blender, and reflections taken inside the room.
import * as THREE from 'three';

const load = (url) => new Promise((ok, no) => new THREE.TextureLoader().load(url, ok, undefined, no));

/** light pictures: daylight in the colours, lamps in the alpha. data.lit = { max, lamp: [r,g,b], light: {A, B, M}, env, envDay, box: [[min],[max]], eye: [x,y,z], trees: {map, at, r, low, high}, exposure } ; all in viewer axes, metres */
export async function lightRoom(model, base, lit, renderer, scene) {
  const pic = async (u, srgb) => { const t = await load(base + u); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = !srgb; return t; };
  const hall = lit.foyer, h = lit.house;      // foyer: a second room with its own reflections; house: [x0, z0, x1, z1, y1], outside of it is garden light
  const [A, B, M, env, envDay, trees, X, foyer, foyerDay] = await Promise.all([pic(lit.light.A), pic(lit.light.B), pic(lit.light.M), pic(lit.env), pic(lit.envDay), lit.trees ? pic(lit.trees.map) : null, lit.light.X ? pic(lit.light.X) : null, hall ? pic(hall.env) : null, hall ? pic(hall.envDay) : null]);
  for (const t of [A, B, M, X]) if (t) { t.flipY = false; t.channel = 1; t.anisotropy = 4; }
  // reflections: lamps and daylight in different shares, drawn into a half float picture, then its blurred versions. Made again when morning turns to night.
  const night = { lamp: [1.12, .82, .53], garden: [1.35, .95, .58], moon: [.0055, .0095, .021], low: [.019, .034, .085], high: [.0025, .006, .024], leaf: [.0035, .006, .011], ...lit.night }, three = (a) => new THREE.Vector3(...a);
  const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), eu = { a: { value: env }, b: { value: envDay }, lamp: { value: new THREE.Vector3() }, day: { value: new THREE.Vector3() } };
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, uniforms: eu, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 u; uniform sampler2D a, b; uniform vec3 lamp, day; void main(){ vec3 d = pow(texture2D(b, u).rgb, vec3(2.2)), l = max(pow(texture2D(a, u).rgb, vec3(2.2)) - d, 0.); gl_FragColor = vec4((d * day + l * lamp) * ${lit.max.toFixed(1)}, 1.); }` }));
  q.frustumCulled = false; sc.add(q); let blurred = [], second = null;
  function mirrors(dark) {                                 // [lamps on, lamps off]
    for (const r of blurred) r.dispose();
    const rt = new THREE.WebGLRenderTarget(env.image.width, env.image.height, { type: THREE.HalfFloatType, depthBuffer: false }), pm = new THREE.PMREMGenerator(renderer), old = renderer.getRenderTarget(); rt.texture.mapping = THREE.EquirectangularReflectionMapping; rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    eu.day.value.set(...(dark ? night.moon : [1, 1, 1]));
    blurred = [1, 0].map((on) => { if (dark) eu.lamp.value.set(...night.lamp).multiplyScalar(on); else eu.lamp.value.setScalar(on); renderer.setRenderTarget(rt); renderer.render(sc, cam); return pm.fromEquirectangular(rt.texture); });
    if (hall) { second?.dispose(); eu.a.value = foyer; eu.b.value = foyerDay; if (dark) eu.lamp.value.set(...night.lamp); else eu.lamp.value.setScalar(1); renderer.setRenderTarget(rt); renderer.render(sc, cam); second = pm.fromEquirectangular(rt.texture); eu.a.value = env; eu.b.value = envDay; foyer.dispose(); foyerDay.dispose(); }
    renderer.setRenderTarget(old); pm.dispose(); rt.dispose(); env.dispose(); envDay.dispose();
  }
  mirrors(false);
  scene.environment = null;

  const shared = { litMin: { value: new THREE.Vector3(...lit.box[0]) }, litMax: { value: new THREE.Vector3(...lit.box[1]) }, litEye: { value: new THREE.Vector3(...lit.eye) }, litLamp: { value: new THREE.Vector3(...lit.lamp) }, litLobby: { value: new THREE.Vector3(...lit.lamp) }, litGarden: { value: new THREE.Vector3() }, litDay: { value: new THREE.Vector3(1, 1, 1) }, litLow: { value: new THREE.Vector3() }, litHigh: { value: new THREE.Vector3() }, litGrass: { value: new THREE.Vector3() }, litTv: { value: new THREE.Vector4(...(lit.tv || [0, 0, 0]), 0) } }, glow = [], shiny = [];
  if (hall) Object.assign(shared, { litEnv2: { value: second.texture }, litMin2: { value: new THREE.Vector3(...hall.box[0]) }, litMax2: { value: new THREE.Vector3(...hall.box[1]) }, litEye2: { value: new THREE.Vector3(...hall.eye) } });
  const f1 = (n) => n.toFixed(2), OUT = h ? `(litAt.z > ${f1(h[3])} || litAt.x < ${f1(h[0])} || litAt.x > ${f1(h[2])} || litAt.y > ${f1(h[4])})` : '(litAt.z > litMax.z + .15)', FOYER = hall ? '(litAt.x > litMax.x + .06)' : 'false';
  const patch = (m, kind) => {
    const dull = kind !== 'E' && m.roughness > .72 && m.metalness < .1;      // walls, cloth: no mirror picture needed, most of the screen gets cheaper
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt;').replace('#include <project_vertex>', '#include <project_vertex>\nlitAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt; uniform vec3 litMin, litMax, litEye, litLamp, litLobby, litGarden, litDay, litLow, litHigh, litGrass; uniform vec4 litTv;' + (hall ? ' uniform sampler2D litEnv2; uniform vec3 litMin2, litMax2, litEye2;' : ''))
        .replace('#include <color_fragment>', kind === 'V' ? '' : '#include <color_fragment>')
        .replace('#include <lights_fragment_maps>', `
          ${kind === 'V' ? 'vec4 litPic = vColor;' : kind === 'E' ? '' : 'vec4 litPic = texture2D(lightMap, vLightMapUv); litPic = pow(vec4(litPic.rgb, max(0., (litPic.a * 255. - 64.) / 191.)), vec4(2.2));'}
          vec3 litHere = ${kind === 'E' ? 'litDay * 1.2' : `(litPic.rgb * litDay + litPic.a * (${OUT} ? litGarden : litAt.z < litMin.z - .05 || ${FOYER} ? litLobby : litLamp)) * ${lit.max.toFixed(1)}`};
          if (litTv.w > 0. && litAt.z > litMin.z && litAt.z < litMax.z && litAt.x < litMax.x + .1) { vec3 t = litTv.xyz - litAt; float d2 = dot(t, t); t /= sqrt(d2); litHere += vec3(.62, .82, 1.) * litTv.w * max(dot(inverseTransformDirection(geometryNormal, viewMatrix), t), 0.) * max(-t.x, 0.) / (d2 + .6); }      // glow of the TV
          irradiance += litHere * PI;
          #ifdef USE_ENVMAP
          {
            vec3 v = inverseTransformDirection(-geometryViewDir, viewMatrix), n = inverseTransformDirection(geometryNormal, viewMatrix), r = normalize(mix(reflect(v, n), n, material.roughness * material.roughness));
            vec3 at = clamp(litAt, litMin + .01, litMax - .01), k = max((litMax - at) / r, (litMin - at) / r); r = at + r * min(min(k.x, k.y), k.z) - litEye;   // reflections stay where the walls are
            float shade = smoothstep(.0, .16, dot(litHere, vec3(.3, .6, .1))); ${kind === 'E' ? 'shade = 1.;' : 'shade = mix(shade, 1., metalness * .75);'}
            vec3 far = ${dull ? 'litHere * .8' : 'textureCubeUV(envMap, normalize(r), material.roughness).rgb'};
            ${hall && !dull ? `if (${FOYER} && !${OUT}) { vec3 r2 = normalize(mix(reflect(v, n), n, material.roughness * material.roughness)), a2 = clamp(litAt, litMin2 + .01, litMax2 - .01), k2 = max((litMax2 - a2) / r2, (litMin2 - a2) / r2); far = textureCubeUV(litEnv2, normalize(a2 + r2 * min(min(k2.x, k2.y), k2.z) - litEye2), material.roughness).rgb; }` : ''}
            if (${OUT}) { vec3 u = reflect(v, n); far = mix(litGrass, mix(litLow, litHigh, clamp(u.y, 0., 1.)), smoothstep(-.12, .12, u.y)) * (1. - material.roughness * .85); }      // in the garden: grass and sky
            radiance += far * shade;
          }
          #endif`);
      if (kind === 'E') s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (opacity < 1.) { float fr = .04 + .96 * pow(1. - abs(dot(normal, geometryViewDir)), 5.); gl_FragColor = vec4(radiance, clamp(fr, .03, .8)); }');
    };
    m.customProgramCacheKey = () => 'lit' + kind + dull;
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material, u = m.userData;
    if (u.tint) m.color.setRGB(...u.tint, THREE.LinearSRGBColorSpace);
    if (u.emit) { const on = new THREE.Color().setRGB(...u.tint.map((c) => c * u.emit), THREE.LinearSRGBColorSpace), off = new THREE.Color().setRGB(...u.tint.map((c) => c * .45), THREE.LinearSRGBColorSpace); o.material = new THREE.MeshBasicMaterial({ color: on.clone() }); glow.push([o.material.color, off, on, /gbulb/.test(m.name)]); return; }
    if (m.map) m.map.anisotropy = /floor|rug|teak|oak/.test(m.name) ? 8 : 4;
    m.envMap = blurred[0].texture; m.envMapIntensity = 1; shiny.push(m);
    const kind = u.lm || 'E'; const pic1 = { A, B, M, X }[kind]; if (pic1) m.lightMap = pic1;
    if (kind === 'E') o.renderOrder = 2;
    if (/frond/.test(m.name)) { m.transparent = false; m.depthWrite = true; m.alphaTest = .42; m.side = THREE.DoubleSide; }      // palm leaves: a picture with holes, drawn like a solid thing
    m.vertexColors = kind === 'V'; patch(m, kind); m.needsUpdate = true;
  });

  // plants in the garden and in the room apart, so those behind you are not drawn
  const green = []; model.traverse((o) => { if (o.isMesh && o.material.vertexColors && !o.userData.act && !o.parent.userData.act) green.push(o); });
  for (const o of green) {
    const g = o.geometry, p = g.attributes.position, ix = g.index.array, L = [[], []]; for (let i = 0; i < ix.length; i += 3) L[p.getZ(ix[i]) > .1 ? 1 : 0].push(ix[i], ix[i + 1], ix[i + 2]);
    if (!L[0].length || !L[1].length) continue;
    L.forEach((l, k) => { const n = new THREE.BufferGeometry(), b = new THREE.Box3(), v = new THREE.Vector3(); for (const [a, c] of Object.entries(g.attributes)) n.setAttribute(a, c); n.setIndex(new THREE.BufferAttribute(new ix.constructor(l), 1)); for (const i of l) b.expandByPoint(v.fromBufferAttribute(p, i)); n.boundingBox = b; n.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); if (k) { const m = o.clone(); m.geometry = n; o.parent.add(m); } else o.geometry = n; });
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
  sky.frustumCulled = false; sky.renderOrder = 50;      // last, only where nothing covers it
  far.add(sky);
  if (trees) {                                             // the trees behind the garden wall: one curved picture
    const t = lit.trees, n = t.full ? 96 : 48, from = t.full ? -Math.PI : 0, turn = t.full ? Math.PI * 2 : Math.PI, V = [], U = [], I = [];
    for (let i = 0; i <= n; i++) { const a = from + turn * i / n; for (const [e, v] of [[t.low, 0], [t.high, 1]]) { V.push(t.at[0] + Math.cos(a) * t.r, t.at[1] + Math.tan(e * Math.PI / 180) * t.r, t.at[2] + Math.sin(a) * t.r); U.push(i / n, v); } if (i < n) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    const rows = Math.tan(t.high * Math.PI / 180), low = Math.tan(t.low * Math.PI / 180);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { t: { value: trees }, dusk, leaf: { value: three(night.leaf) } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform float dusk; uniform vec3 leaf; void main(){ float e = atan(mix(${low.toFixed(5)}, ${rows.toFixed(5)}, u.y)) * 57.29578; vec4 c = texture2D(t, vec2(u.x, (e - ${t.low.toFixed(1)}) / ${(t.high - t.low).toFixed(1)})); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)) * ${lit.max.toFixed(1)} * mix(vec3(1.), leaf + vec3(.024, .017, .007) * smoothstep(20., 2., e), dusk), c.a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
    m.renderOrder = -5; far.add(m);
  }
  scene.add(far); renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = lit.exposure || 1;
  // k: room lamps 0..1, n: morning 0, night 1 (to, nto: where they are going)
  const mix3 = (u, a, b, n) => u.value.set(...a).lerp(tmp.set(...b), n), tmp = new THREE.Vector3(); let dark = false;
  const state = model.userData.lit = { k: 1, to: 1, n: 0, nto: 0, glare: 1, tv: 0,
    set(k) {
      const n = state.n; mix3(shared.litLobby, lit.lamp, night.lamp, n); shared.litLamp.value.copy(shared.litLobby.value).multiplyScalar(k); shared.litGarden.value.set(...night.garden).multiplyScalar(n);
      mix3(shared.litDay, [1, 1, 1], night.moon, n); mix3(shared.litLow, [3.4, 3.7, 4], night.low, n); mix3(shared.litHigh, [1.6, 2.4, 3.8], night.high, n); mix3(shared.litGrass, [.5, .7, .3], [.012, .018, .012], n); dusk.value = n; shared.litTv.value.w = state.tv * (.4 + .6 * n);
      for (const [c, off, on, out] of glow) { c.copy(off).multiplyScalar(1 - .97 * n).lerp(on, out ? n : k); if (n && (out || k)) { c.g *= 1 - .10 * n; c.b *= 1 - .26 * n; } }
      if (dark !== n > .5) { dark = n > .5; mirrors(dark); if (hall) shared.litEnv2.value = second.texture; }
      for (const m of shiny) m.envMap = blurred[k > .5 ? 0 : 1].texture;
    } };
  state.set(1);
  return { sky };
}
