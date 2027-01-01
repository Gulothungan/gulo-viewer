// YOLO26n in a worker, so the picture never freezes. Frames stay in this browser.
const V = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', S = 640;
let ort, ses, cx;
let got = 0, all = 1;
async function grab(u) {
  const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); const rd = r.body.getReader(), parts = [];
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; postMessage({ t: 'load', p: Math.min(99, Math.round(got / all * 100)) }); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
async function load() {
  let gpu = false; try { gpu = !!(self.navigator.gpu && await navigator.gpu.requestAdapter()); } catch (e) {}
  const wasm = { true: ['ort-wasm-simd-threaded.asyncify.wasm', 28747738], false: ['ort-wasm-simd-threaded.wasm', 14848852] }; all = 9890454 + wasm[gpu][1];
  const jobs = [grab('yolo26n.onnx'), grab(V + wasm[gpu][0])];
  const buf = await jobs[0];
  const make = async (g, bin) => {
    ort = await import(V + (g ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs')); ort.env.wasm.wasmPaths = V; ort.env.wasm.wasmBinary = bin; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
    const s = await ort.InferenceSession.create(buf, { executionProviders: [g ? 'webgpu' : 'wasm'] });
    await s.run({ pixel_values: new ort.Tensor('float32', new Float32Array(3 * S * S), [1, 3, S, S]) }); return s;
  };
  let kind = gpu ? 'GPU' : 'CPU'; const bin = await jobs[1]; postMessage({ t: 'load', p: 100 });
  if (gpu) try { ses = await Promise.race([make(true, bin), new Promise((_, no) => setTimeout(() => no(Error('slow GPU')), 30000))]); } catch (e) { kind = 'CPU'; ses = await make(false, await grab(V + wasm.false[0])); }
  else ses = await make(false, bin);
  cx = new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true });
  postMessage({ t: 'ready', kind });
}
onmessage = async ({ data }) => {
  if (data.t === 'init') { try { await load(); } catch (e) { postMessage({ t: 'fail', m: String(e.message || e) }); } return; }
  const { bmp, min } = data, k = S / Math.max(bmp.width, bmp.height), w = bmp.width * k, h = bmp.height * k, t0 = performance.now();
  try {
    cx.fillStyle = '#727272'; cx.fillRect(0, 0, S, S); cx.drawImage(bmp, 0, 0, w, h); bmp.close();
    const d = cx.getImageData(0, 0, S, S).data, N = S * S, x = new Float32Array(3 * N);
    for (let i = 0, j = 0; i < N; i++, j += 4) { x[i] = d[j] / 255; x[i + N] = d[j + 1] / 255; x[i + 2 * N] = d[j + 2] / 255; }
    const o = await ses.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, S, S]) }), L = o.logits.data, B = o.pred_boxes.data, out = [];
    for (let i = 0; i < 300; i++) {
      let c = 0, m = -99; for (let q = 0; q < 80; q++) if (L[i * 80 + q] > m) { m = L[i * 80 + q]; c = q; }
      const s = 1 / (1 + Math.exp(-m)); if (s < min) continue;
      const bw = B[i * 4 + 2] * S / w, bh = B[i * 4 + 3] * S / h; out.push({ c, s, x: B[i * 4] * S / w - bw / 2, y: B[i * 4 + 1] * S / h - bh / 2, w: bw, h: bh });   // 0..1 of the frame
    }
    postMessage({ t: 'res', out, ms: performance.now() - t0 });
  } catch (e) { postMessage({ t: 'res', out: [], ms: 0, err: String(e.message || e) }); }
};
