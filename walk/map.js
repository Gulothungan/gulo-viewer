// Small see-through plan in walk mode: the model cut at chest height, with a marker where you stand. Made from the model itself, so it fits every house.
import * as THREE from 'three';

/** room: [x0, z0, x1, z1] always in view; skip(mesh): true for things that do not belong on a plan; moving(): [[x, z, r], ...] */
export function createMap({ model, canvas, room, skip, moving, out = 5, soup, levels = [0] }) {
  const pad = 0.35, W = room[2] - room[0] + pad * 2, H = room[3] - room[1] + pad * 2, v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], all = levels.map((y) => [[y + 1.15, []], [y + 0.42, []]]); let cuts = all[0], lv = 0;
  if (soup) for (let i = 0; i < soup.length; i += 9) {
    const y0 = Math.min(soup[i + 1], soup[i + 4], soup[i + 7]), y1 = Math.max(soup[i + 1], soup[i + 4], soup[i + 7]);
    for (const L of all) for (const [y, l] of L) if (y0 <= y && y1 > y) { const q = []; for (let k = 0; k < 9; k += 3) { const a = i + k, b = i + (k + 3) % 9; if ((soup[a + 1] > y) !== (soup[b + 1] > y)) { const t = (y - soup[a + 1]) / (soup[b + 1] - soup[a + 1]); q.push(soup[a] + (soup[b] - soup[a]) * t, soup[a + 2] + (soup[b + 2] - soup[a + 2]) * t); } } if (q.length === 4 && Math.abs(q[0] - q[2]) + Math.abs(q[1] - q[3]) > 0.004) l.push(q); }
  } else {
  model.updateWorldMatrix(true, true);
  model.traverse((o) => {
    if (!o.isMesh || skip(o)) return; const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      for (const [y, L] of cuts) {
        const q = []; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if ((a.y > y) !== (b.y > y)) { const t = (y - a.y) / (b.y - a.y); q.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); } }
        if (q.length === 4 && Math.abs(q[0] - q[2]) + Math.abs(q[1] - q[3]) > 0.004) L.push(q);
      }
    }
  });
  }
  const g = canvas.getContext('2d'), plan = document.createElement('canvas');      // out: metres drawn round the house, for the garden
  let s = 0, px = 1, was = '';
  function draw() {
    px = Math.min(3, window.devicePixelRatio || 1); const w = canvas.clientWidth; if (!w) return false; s = w / W; canvas.width = Math.round(w * px); canvas.height = Math.round(H * s * px); canvas.style.height = H * s + 'px';
    plan.width = Math.round((W + out * 2) * s * px); plan.height = Math.round((H + out * 2) * s * px); const c = plan.getContext('2d'); c.scale(s * px, s * px); c.translate(out + pad - room[0], out + pad - room[1]); c.lineCap = 'round';
    for (const [k, col, wd] of [[1, 'rgba(255,255,255,.42)', 0.9], [0, 'rgba(255,255,255,.95)', 1.9]]) { c.strokeStyle = col; c.lineWidth = wd / s; c.beginPath(); for (const q of cuts[k][1]) { c.moveTo(q[0], q[1]); c.lineTo(q[2], q[3]); } c.stroke(); }
    return true;
  }
  return {
    resize() { s = 0; was = ''; },
    step(x, z, yaw, floor = 0) {
      if (floor !== lv) { lv = floor; cuts = all[lv]; s = 0; was = ''; }
      const m = moving(), key = [x, z, yaw, ...m.flat()].map((n) => n.toFixed(2)).join(); if (key === was) return; if (!s && !draw()) return; was = key;
      const keep = 0.75, ox = Math.min(0, x - room[0] - keep + pad) + Math.max(0, x - room[2] + keep - pad), oz = Math.min(0, z - room[1] - keep + pad) + Math.max(0, z - room[3] + keep - pad);      // in the garden the plan slides along
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(plan, -(out + ox) * s * px, -(out + oz) * s * px);
      g.scale(s * px, s * px); g.translate(pad - room[0] - ox, pad - room[1] - oz); g.lineWidth = 0.9 / s; g.strokeStyle = 'rgba(255,255,255,.5)'; for (const [a, b, r] of m) { g.beginPath(); g.arc(a, b, r, 0, 7); g.stroke(); }
      g.translate(x, z); g.rotate(-yaw); const u = 1 / s;
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 26 * u); f.addColorStop(0, 'rgba(255,150,60,.75)'); f.addColorStop(1, 'rgba(255,150,60,0)'); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26 * u, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.fill();
      g.beginPath(); g.arc(0, 0, 4 * u, 0, 7); g.fillStyle = '#ff7a1a'; g.fill(); g.lineWidth = 1.5 * u; g.strokeStyle = '#fff'; g.stroke();
    },
  };
}
