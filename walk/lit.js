// Rooms with real light: small repeating colour pictures x a light picture made in Blender, and reflections taken inside the room.
import * as THREE from 'three';

const load = (url) => new Promise((ok, no) => new THREE.TextureLoader().load(url, ok, undefined, no));

/** light pictures: daylight in the colours, lamps in the alpha. data.lit = { max, lamp: [r,g,b], light: {A, B, M}, env, envDay, box: [[min],[max]], eye: [x,y,z], trees: {map, at, r, low, high}, exposure } ; all in viewer axes, metres */
export async function lightRoom(model, base, lit, renderer, scene) {
  const pic = async (u, srgb) => { const t = await load(base + u); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = !srgb; return t; };
  const [A, B, M, env, envDay, trees] = await Promise.all([pic(lit.light.A), pic(lit.light.B), pic(lit.light.M), pic(lit.env), pic(lit.envDay), lit.trees ? pic(lit.trees.map) : null]);
  for (const t of [A, B, M]) { t.flipY = false; t.channel = 1; t.anisotropy = 4; }
  // the reflection picture is stored as (light / max) ^ (1 / 2.2): draw it once into a half float picture, then make its blurred versions
  const rt = new THREE.WebGLRenderTarget(env.image.width, env.image.height, { type: THREE.HalfFloatType, depthBuffer: false }), sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, uniforms: { t: { value: env } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 u; uniform sampler2D t; void main(){ gl_FragColor = vec4(pow(texture2D(t, u).rgb, vec3(2.2)) * ${lit.max.toFixed(1)}, 1.); }` }));
  q.frustumCulled = false; sc.add(q); renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null);
  rt.texture.mapping = THREE.EquirectangularReflectionMapping; rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer), room = pm.fromEquirectangular(rt.texture).texture;
  q.material.uniforms.t.value = envDay; renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null); const roomDay = pm.fromEquirectangular(rt.texture).texture; pm.dispose(); rt.dispose(); env.dispose(); envDay.dispose(); q.geometry.dispose(); q.material.dispose();
  scene.environment = null;

  const shared = { litMin: { value: new THREE.Vector3(...lit.box[0]) }, litMax: { value: new THREE.Vector3(...lit.box[1]) }, litEye: { value: new THREE.Vector3(...lit.eye) }, litLamp: { value: new THREE.Vector3(...lit.lamp) }, litLobby: { value: new THREE.Vector3(...lit.lamp) } }, glow = [], shiny = [];
  const patch = (m, kind) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt;').replace('#include <project_vertex>', '#include <project_vertex>\nlitAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 litAt; uniform vec3 litMin, litMax, litEye, litLamp, litLobby;')
        .replace('#include <color_fragment>', kind === 'V' ? '' : '#include <color_fragment>')
        .replace('#include <lights_fragment_maps>', `
          ${kind === 'V' ? 'vec4 litPic = vColor;' : kind === 'E' ? '' : 'vec4 litPic = texture2D(lightMap, vLightMapUv); litPic = pow(vec4(litPic.rgb, max(0., (litPic.a * 255. - 64.) / 191.)), vec4(2.2));'}
          vec3 litHere = ${kind === 'E' ? 'vec3(1.2)' : `(litPic.rgb + litPic.a * (litAt.z < litMin.z - .05 ? litLobby : litLamp)) * ${lit.max.toFixed(1)}`};
          irradiance += litHere * PI;
          #ifdef USE_ENVMAP
          {
            vec3 v = inverseTransformDirection(-geometryViewDir, viewMatrix), n = inverseTransformDirection(geometryNormal, viewMatrix), r = normalize(mix(reflect(v, n), n, material.roughness * material.roughness));
            vec3 at = clamp(litAt, litMin + .01, litMax - .01), k = max((litMax - at) / r, (litMin - at) / r); r = at + r * min(min(k.x, k.y), k.z) - litEye;   // reflections stay where the walls are
            float shade = smoothstep(.0, .16, dot(litHere, vec3(.3, .6, .1))); ${kind === 'E' ? 'shade = 1.;' : 'shade = mix(shade, 1., metalness * .75);'}
            vec3 far = textureCubeUV(envMap, normalize(r), material.roughness).rgb;
            if (litAt.z > litMax.z + .15) { vec3 u = reflect(v, n); far = mix(vec3(.5, .7, .3), mix(vec3(3.4, 3.7, 4.), vec3(1.6, 2.4, 3.8), clamp(u.y, 0., 1.)), smoothstep(-.12, .12, u.y)) * (1. - material.roughness * .85); }      // in the garden: grass and sky
            radiance += far * shade;
          }
          #endif`);
      if (kind === 'E') s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (opacity < 1.) { float fr = .04 + .96 * pow(1. - abs(dot(normal, geometryViewDir)), 5.); gl_FragColor = vec4(radiance, clamp(fr, .03, .8)); }');
    };
    m.customProgramCacheKey = () => 'lit' + kind;
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material, u = m.userData;
    if (u.tint) m.color.setRGB(...u.tint, THREE.LinearSRGBColorSpace);
    if (u.emit) { const on = new THREE.Color().setRGB(...u.tint.map((c) => c * u.emit), THREE.LinearSRGBColorSpace), off = new THREE.Color().setRGB(...u.tint.map((c) => c * .45), THREE.LinearSRGBColorSpace); o.material = new THREE.MeshBasicMaterial({ color: on.clone() }); glow.push([o.material.color, off, on]); return; }
    if (m.map) m.map.anisotropy = 4;
    m.envMap = room; m.envMapIntensity = 1; shiny.push(m);
    const kind = u.lm || 'E'; const pic1 = { A, B, M }[kind]; if (pic1) m.lightMap = pic1;
    if (kind === 'E') o.renderOrder = 2;
    m.vertexColors = kind === 'V'; patch(m, kind); m.needsUpdate = true;
  });

  const far = new THREE.Group(), sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: 'varying vec3 d; void main(){ float h = clamp(normalize(d).y, 0., 1.); gl_FragColor = vec4(mix(vec3(.80,.90,1.), vec3(.26,.50,.92), sqrt(h)) * 3.2, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
  sky.frustumCulled = false; sky.renderOrder = -10; far.add(sky);
  if (trees) {                                             // the trees behind the garden wall: one curved picture
    const t = lit.trees, n = 48, V = [], U = [], I = [];
    for (let i = 0; i <= n; i++) { const a = Math.PI * i / n; for (const [e, v] of [[t.low, 0], [t.high, 1]]) { V.push(t.at[0] + Math.cos(a) * t.r, t.at[1] + Math.tan(e * Math.PI / 180) * t.r, t.at[2] + Math.sin(a) * t.r); U.push(i / n, v); } if (i < n) { const k = i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    const rows = Math.tan(t.high * Math.PI / 180), low = Math.tan(t.low * Math.PI / 180);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { t: { value: trees } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; void main(){ float e = atan(mix(${low.toFixed(5)}, ${rows.toFixed(5)}, u.y)) * 57.29578; vec4 c = texture2D(t, vec2(u.x, (e - ${t.low.toFixed(1)}) / ${(t.high - t.low).toFixed(1)})); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)) * ${lit.max.toFixed(1)}, c.a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
    m.renderOrder = -5; far.add(m);
  }
  scene.add(far); renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = lit.exposure || 1;
  model.userData.lit = { k: 1, to: 1, set(k) { shared.litLamp.value.set(...lit.lamp).multiplyScalar(k); for (const [c, a, b] of glow) c.lerpColors(a, b, k); for (const m of shiny) m.envMap = k > .5 ? room : roomDay; } };
  return { sky };
}
