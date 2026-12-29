// Alineación entre fotos (corre en un worker).
// Busca, para cada foto, la semejanza (escala + giro + desplazamiento) que la lleva
// sobre la foto de referencia. Todo en unidades relativas al ancho de la imagen.

function mitad(im) {
  const w = im.w >> 1, h = im.h >> 1, o = new Float32Array(w * h), d = im.d, W = im.w;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * 2) * W + x * 2;
    o[y * w + x] = (d[i] + d[i + 1] + d[i + W] + d[i + W + 1]) * 0.25;
  }
  return { w, h, d: o };
}

function piramide(gris, w, h) {
  const base = { w, h, d: Float32Array.from(gris) };
  const p = [base];
  while (p[p.length - 1].w > 90) p.push(mitad(p[p.length - 1]));
  return p;
}

// S(p) = [a -b; b a](p - c) + c + t
const IDENT = [1, 0, 0, 0];
// aplica primero B y después A
const componer = (A, B) => [
  A[0] * B[0] - A[1] * B[1], A[1] * B[0] + A[0] * B[1],
  A[0] * B[2] - A[1] * B[3] + A[2], A[1] * B[2] + A[0] * B[3] + A[3]
];

function resolver4(A, b) {
  const M = A.map((f, i) => [...f, b[i]]);
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let j = i + 1; j < 4; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) return null;
    for (let j = 0; j < 4; j++) if (j !== i) {
      const f = M[j][i] / M[i][i];
      for (let k = i; k < 5; k++) M[j][k] -= f * M[i][k];
    }
  }
  return M.map((f, i) => f[4] / f[i]);
}

function pasoNivel(R, I, T, iter, paso) {
  // R: referencia, I: la que se mueve. Gauss-Newton con peso robusto y ganancia.
  const { w, h } = R, cx = w / 2, cy = h / 2;
  let [a, b, tx, ty] = [T[0], T[1], T[2] * w, T[3] * w];
  let sigma = 0, error = 0;
  for (let it = 0; it < iter; it++) {
    // ganancia y corrimiento de brillo
    let sr = 0, si = 0, n = 0, srr = 0, sii = 0, sri = 0;
    const H = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], g = [0,0,0,0];
    const m = Math.max(2, Math.round(w * 0.03));
    const val = (x, y) => {
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0, d = I.d;
      return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + w] * (1 - fx) + d[i + w + 1] * fx) * fy;
    };
    for (let y = m; y < h - m; y += paso * 2) for (let x = m; x < w - m; x += paso * 2) {
      const dx = x + .5 - cx, dy = y + .5 - cy;
      const u = a * dx - b * dy + cx + tx - .5, v = b * dx + a * dy + cy + ty - .5;
      if (u < 1 || v < 1 || u >= w - 2 || v >= h - 2) continue;
      const i = val(u, v), r = R.d[y * w + x];
      sr += r; si += i; srr += r * r; sii += i * i; sri += r * i; n++;
    }
    if (n < 40) return null;
    const mr = sr / n, mi = si / n;
    const k = Math.sqrt(Math.max(1e-6, srr / n - mr * mr) / Math.max(1e-6, sii / n - mi * mi));
    const kk = Math.min(2.5, Math.max(.4, k));
    let suma = 0, cu = 0;
    const s2 = sigma > 0 ? (2.5 * sigma) ** 2 : Infinity;
    for (let y = m; y < h - m; y += paso) for (let x = m; x < w - m; x += paso) {
      const dx = x + .5 - cx, dy = y + .5 - cy;
      const u = a * dx - b * dy + cx + tx - .5, v = b * dx + a * dy + cy + ty - .5;
      if (u < 2 || v < 2 || u >= w - 3 || v >= h - 3) continue;
      const j = y * w + x;
      // gradiente promedio de las dos fotos: equilibra el desenfoque distinto de cada una
      const gix = (val(u + 1, v) - val(u - 1, v)) * .5 * kk, giy = (val(u, v + 1) - val(u, v - 1)) * .5 * kk;
      const gx = (gix + (R.d[j + 1] - R.d[j - 1]) * .5) * .5, gy = (giy + (R.d[j + w] - R.d[j - w]) * .5) * .5;
      const e = (val(u, v) - mi) * kk - (R.d[j] - mr);
      const e2 = e * e; suma += Math.min(e2, s2); cu++;
      if (e2 > s2) continue;
      const q = 1 - e2 / s2, p = s2 === Infinity ? 1 : q * q;
      const J0 = (gx * dx + gy * dy) / w, J1 = (-gx * dy + gy * dx) / w;
      const J = [J0, J1, gx, gy];
      for (let r = 0; r < 4; r++) { g[r] += p * J[r] * e; for (let c = r; c < 4; c++) H[r][c] += p * J[r] * J[c]; }
    }
    if (cu < 40) return null;
    sigma = Math.sqrt(suma / cu); error = sigma;
    for (let r = 0; r < 4; r++) { for (let c = 0; c < r; c++) H[r][c] = H[c][r]; H[r][r] *= 1.0001; H[r][r] += 1e-6; }
    const d = resolver4(H, g);
    if (!d) return null;
    a -= d[0] / w; b -= d[1] / w; tx -= d[2]; ty -= d[3];
    if (Math.abs(d[0]) < .004 && Math.abs(d[1]) < .004 && Math.abs(d[2]) < .004 && Math.abs(d[3]) < .004) break;
  }
  return { T: [a, b, tx / w, ty / w], error };
}

function alinearPar(pr, pi, T0) {
  let mejor = null;
  // prueba con la estimación previa y también desde cero
  const top = pr.length - 1;
  for (const ini of [T0, IDENT]) {
    const r = pasoNivel(pr[top], pi[top], ini, 40, 1);
    if (r && (!mejor || r.error < mejor.error)) mejor = r;
  }
  if (!mejor) return null;
  let T = mejor.T, err = mejor.error;
  for (let l = top - 1; l >= 0; l--) {
    const r = pasoNivel(pr[l], pi[l], T, l ? 14 : 8, l ? 1 : 2);
    if (!r) return null;
    T = r.T; err = r.error;
  }
  const esc = Math.hypot(T[0], T[1]);
  if (!isFinite(esc) || esc < .8 || esc > 1.25 || Math.abs(T[2]) > .3 || Math.abs(T[3]) > .3) return null;
  return { T, err };
}

function ganancia(R, I, T) {
  const { w, h } = R; let sr = 0, si = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + .5 - w / 2, dy = y + .5 - h / 2;
    const u = Math.round(T[0] * dx - T[1] * dy + w / 2 + T[2] * w - .5), v = Math.round(T[1] * dx + T[0] * dy + h / 2 + T[3] * w - .5);
    if (u < 0 || v < 0 || u >= w || v >= h) continue;
    const a = R.d[y * w + x], b = I.d[v * w + u];
    if (a > 250 || b > 250) continue;
    sr += a; si += b;
  }
  return si > 0 && sr > 0 ? Math.min(2, Math.max(.5, sr / si)) : 1;
}

self.onmessage = ({ data }) => {
  const { fotos, w, h, id } = data, n = fotos.length, ref = n >> 1;
  const res = Array(n).fill(null), fallas = [];
  const pr = piramide(fotos[ref], w, h);
  res[ref] = { T: IDENT, g: 1 };
  let hechas = 1;
  for (const dir of [1, -1]) {
    let previa = pr, acum = IDENT, vel = IDENT;
    for (let i = ref + dir; i >= 0 && i < n; i += dir) {
      const p = piramide(fotos[i], w, h);
      const r = alinearPar(previa, p, vel);
      if (r) { vel = r.T; acum = componer(r.T, acum); } else { fallas.push(i); vel = IDENT; }
      const c = Math.min(2, p.length - 1);
      res[i] = { T: acum, g: ganancia(pr[c], p[c], acum) };
      if (r) previa = p;
      self.postMessage({ id, avance: ++hechas / n });
    }
  }
  self.postMessage({ id, listo: res, ref, fallas });
};
