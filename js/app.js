import { Motor, SinMemoria } from './motor.js';
import { png16 } from './png16.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const movil = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 900;
const LADO_VISTA = movil ? 900 : 1400, ANCHO_ALIN = movil ? 640 : 800;
const INICIAL = { limpieza: 35, radio: 5, suavizado: 4 };

const E = {
  fotos: [], asp: 1, metodo: 'auto', ...INICIAL, brillo: true, recorte: true,
  zonas: [[0, 0]], extra: 1, invertir: false, fuerza: .6,
  trazos: { foco: [], copia: [] }, pf: '', origen: 'foto', tam: 35,
  vista: 'resultado', sel: 0, tab: 'fotos', verOrigen: false, ocupado: false
};
let motor, V = null; // V: texturas de la vista previa
const cam = { z: 1, x: 0, y: 0 };

// ---------------- avisos ----------------
let tAviso;
function aviso(t, ms = 5000) { const a = $('#aviso'); a.textContent = t; a.hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => a.hidden = true, ms); }
function avance(t, f) { const a = $('#avance'); a.hidden = t == null; if (t != null) { a.querySelector('span').textContent = t; a.querySelector('b').style.width = Math.round((f || 0) * 100) + '%'; } }
const respiro = () => new Promise(r => setTimeout(r, 0));

// ---------------- datos derivados ----------------
const activas = () => E.fotos.filter(f => f.on);
const lam = m => m === 'detalle' ? 0 : 6 * (E.limpieza / 100) ** 2;
function recorte() {
  let [x0, y0, x1, y1] = [0, 0, 1, E.asp];
  if (E.recorte) for (const f of activas()) {
    const [a, b, tx, ty] = f.T, d = a * a + b * b, cx = .5, cy = E.asp / 2;
    const inv = (x, y) => { x -= cx + tx; y -= cy + ty; return [(a * x + b * y) / d + cx, (-b * x + a * y) / d + cy]; };
    const [p, q, r, s] = [inv(0, 0), inv(1, 0), inv(0, E.asp), inv(1, E.asp)];
    x0 = Math.max(x0, p[0], r[0]); x1 = Math.min(x1, q[0], s[0]); y0 = Math.max(y0, p[1], q[1]); y1 = Math.min(y1, r[1], s[1]);
  }
  if (x1 - x0 < .3 || y1 - y0 < .3 * E.asp) return [0, 0, 1, E.asp];
  return [x0, y0, x1 - x0, y1 - y0];
}
const datos = () => ({ fotos: activas(), rec: V ? V.rec : recorte(), asp: E.asp, brillo: E.brillo, zonas: E.zonas, extra: E.extra, invertir: E.invertir, fuerza: E.fuerza });

// ---------------- carga ----------------
async function cargar(archivos) {
  if (E.ocupado) return;
  archivos = archivos.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif)$/i.test(f.name));
  archivos.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  if (archivos.length < 2) { aviso('Elegí al menos dos fotos de la misma escena, en JPG, PNG o WebP.'); return; }
  let sobran = 0; if (archivos.length > 64) { sobran = archivos.length - 64; archivos = archivos.slice(0, 64); }
  E.ocupado = true;
  try {
    avance('Abriendo fotos', 0);
    liberarVista(); E.fotos.forEach(f => URL.revokeObjectURL(f.mini));
    const fotos = [], grises = [], fuera = []; let W, H, ga, gh, cg;
    for (let i = 0; i < archivos.length; i++) {
      const file = archivos[i]; let b;
      try { b = await createImageBitmap(file); } catch { fuera.push(file.name); continue; }
      const asp = b.height / b.width;
      if (!fotos.length) {
        E.asp = asp; const n = archivos.length;
        const tope = Math.sqrt((movil ? 110e6 : 420e6) / 4 / n / (Math.min(asp, 1 / asp)));
        const e = Math.min(1, Math.min(LADO_VISTA, tope) / Math.max(b.width, b.height));
        W = Math.round(b.width * e); H = Math.round(b.height * e); motor.prepararSerie(W, H, n);
        ga = Math.min(ANCHO_ALIN, b.width); gh = Math.round(ga * asp); cg = Object.assign(document.createElement('canvas'), { width: ga, height: gh }).getContext('2d', { willReadFrequently: true });
      } else if (Math.abs(asp / E.asp - 1) > .01) { fuera.push(file.name); b.close(); continue; }
      const p = await createImageBitmap(b, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' });
      motor.subirCapa(fotos.length, p);
      cg.drawImage(p, 0, 0, ga, gh);
      const px = cg.getImageData(0, 0, ga, gh).data, g = new Uint8Array(ga * gh);
      for (let k = 0; k < g.length; k++) g[k] = (px[k * 4] * 77 + px[k * 4 + 1] * 150 + px[k * 4 + 2] * 29) >> 8;
      grises.push(g);
      const mc = Object.assign(document.createElement('canvas'), { width: 184, height: 138 }), c2 = mc.getContext('2d'), k = Math.max(184 / W, 138 / H);
      c2.drawImage(p, 92 - W * k / 2, 69 - H * k / 2, W * k, H * k);
      const mini = URL.createObjectURL(await new Promise(r => mc.toBlob(r, 'image/jpeg', .8)));
      fotos.push({ file, nombre: file.name, w: b.width, h: b.height, capa: fotos.length, on: true, T: [1, 0, 0, 0], g: 1, mini });
      p.close(); b.close(); avance('Abriendo fotos', (i + 1) / archivos.length * .6);
    }
    if (fotos.length < 2) throw new Error('No pude abrir al menos dos fotos del mismo tamaño.');
    const al = await alinear(grises, ga, gh);
    fotos.forEach((f, i) => { f.T = al.listo[i].T; f.g = al.listo[i].g; f.falla = al.fallas.includes(i); });
    E.fotos = fotos; E.zonas = [[0, fotos.length - 1]]; E.trazos = { foco: [], copia: [] }; E.sel = 0; E.invertir = false; cam.z = 1; cam.x = cam.y = 0;
    $('#zona2').setAttribute('aria-pressed', false); $('#inv').setAttribute('aria-pressed', false);
    document.body.classList.remove('vacio'); medir(); ponerTamanos(); pintarTiras(); pintarAnillo(); mostrarVista('resultado');
    avance('Apilando', .95); await respiro(); pedir(5); await new Promise(requestAnimationFrame); await respiro();
    const m = [];
    if (fuera.length) m.push(fuera.length === 1 ? `Dejé afuera ${fuera[0]}: no se pudo abrir o tiene otra proporción.` : `Dejé afuera ${fuera.length} fotos que no se pudieron abrir o tienen otra proporción.`);
    if (sobran) m.push(`Uso las primeras 64 fotos; quedaron ${sobran} afuera.`);
    if (al.fallas.length) m.push(`No pude alinear bien ${al.fallas.length === 1 ? 'la foto' : 'las fotos'} ${al.fallas.map(i => i + 1).join(', ')}. Revisalas en Fotos.`);
    if (m.length) aviso(m.join(' '), 9000);
  } catch (e) { falla(e); if (!E.fotos.length || !motor.arr) document.body.classList.add('vacio'); }
  finally { avance(null); E.ocupado = false; }
}
function alinear(fotos, w, h) {
  return new Promise((ok, mal) => {
    const k = new Worker(new URL('./alinear.js', import.meta.url), { type: 'module' });
    k.onmessage = ({ data }) => { if (data.listo) { k.terminate(); ok(data); } else avance('Alineando', .6 + data.avance * .33); };
    k.onerror = e => { k.terminate(); mal(new Error('Falló la alineación: ' + (e.message || 'no se pudo iniciar'))); };
    k.postMessage({ fotos, w, h }, fotos.map(f => f.buffer));
  });
}
function falla(e) {
  console.error(e);
  aviso(e instanceof SinMemoria || motor?.gl.isContextLost() ? 'No alcanzó la memoria de este dispositivo. Probá con un tamaño más chico, menos fotos o el método Superficies.' : (e.message || String(e)), 9000);
}

// ---------------- vista previa ----------------
function liberarVista() { if (!V) return; motor.borrarProf(V.prof); motor.borrarFusion(V.fus); motor.borrar(V.res, V.foto, V.ret, V.pinc, V.orig); V = null; }
function armarVista() {
  liberarVista(); const rec = recorte(), w = Math.round(motor.arr.w * rec[2]), h = Math.round(motor.arr.h * rec[3] / E.asp);
  V = { rec, w, h };
  V.prof = motor.crearProf(w, h); V.res = motor.crear(w, h, 'rgba8'); V.foto = motor.crear(w, h, 'rgba8');
  V.ret = motor.crear(w, h, 'rgba8'); V.pinc = motor.crear(w, h, 'rgba8');
  repetirTrazos('foco');
}
function fundir(metodo, dest) {
  const s = datos(); let r = V.fus;
  if (!r || r.metodo !== (metodo === 'mapa' ? 'mapa' : 'pir')) { motor.borrarFusion(V.fus); V.fus = null; r = V.fus = motor.crearFusion(V.w, V.h, metodo === 'mapa' ? 'mapa' : 'pir'); }
  motor.fusIniciar(r);
  s.fotos.forEach((f, i) => { motor.poner(f, r.foto, s); motor.fusFoto(r, i, V.prof.curva, lam(metodo)); });
  motor.fusCerrar(r, dest);
}
let nivel = 0, cuadro = 0;
// 1 pantalla · 2 fusión · 3 filtrar profundidad · 4 medir nitidez · 5 todo
function pedir(n) { nivel = Math.max(nivel, n); if (!cuadro) cuadro = requestAnimationFrame(calcular); }
function calcular() {
  cuadro = 0; const n = nivel; nivel = 0;
  if (!E.fotos.length || !motor.arr || motor.gl.isContextLost()) return;
  try {
    if (n >= 5 || !V) armarVista();
    const s = datos();
    if (n >= 4) { motor.profIniciar(V.prof); s.fotos.forEach((f, i) => { motor.poner(f, V.prof.foto, s); motor.profFoto(V.prof, i, E.radio); }); }
    if (n >= 3) motor.profCerrar(V.prof, s.fotos.length, E.suavizado);
    if (n >= 2) {
      motor.hacerCurva(V.prof, s, E.trazos.foco.length ? V.pinc : null);
      fundir(E.metodo, V.res); V.origM = null;
      if (E.trazos.copia.length && (n >= 5 || E.trazos.copia.some(t => t.src === 'mapa' || t.src === 'detalle'))) repetirTrazos('copia');
    }
    dibujar();
  } catch (e) { falla(e); }
}
function origenMetodo(m) {
  if (V.origM !== m) { V.orig ||= motor.crear(V.w, V.h, 'rgba8'); fundir(m, V.orig); V.origM = m; }
  return V.orig;
}
function dibujar(img, modo = 0) {
  if (!V) return; const n = activas().length; let t = img || V.res, hay = E.trazos.copia.length && !img ? 1 : 0;
  if (!img) {
    if (E.verOrigen && (E.origen === 'mapa' || E.origen === 'detalle')) { t = origenMetodo(E.origen); hay = 0; }
    else if (E.vista === 'foto' || E.verOrigen) { motor.poner(E.fotos[E.sel], V.foto, datos()); t = V.foto; hay = 0; }
    else if (E.vista === 'prof') { t = V.prof.prof; modo = 1; hay = 0; }
  }
  const c = motor.canvas, r = marco(), d = devicePixelRatio;
  motor.pasar('pantalla', null, { img: t, capa: V.ret, hay, modo, n, pant: [c.width, c.height], vista: [r.x * d, r.y * d, r.w * d, r.h * d], cursor: cursor ? [cursor[0] * d, cursor[1] * d, radioPx() * d, 1] : [0, 0, 0, 0] });
}

// ---------------- encuadre ----------------
let cw = 1, ch = 1, cursor = null;
function medir() { const r = $('#visor').getBoundingClientRect(), d = devicePixelRatio; cw = r.width; ch = r.height; const a = Math.max(1, Math.round(cw * d)), b = Math.max(1, Math.round(ch * d)); if (!grabando && (motor.canvas.width !== a || motor.canvas.height !== b)) { motor.canvas.width = a; motor.canvas.height = b; } }
function marco() {
  const a = V.w / V.h, e = Math.min(cw / a, ch), w = e * a * cam.z, h = e * cam.z;
  const lx = Math.max(0, (w - cw) / 2 + 40), ly = Math.max(0, (h - ch) / 2 + 40);
  if (cam.z <= 1) cam.x = cam.y = 0; else { cam.x = Math.min(lx, Math.max(-lx, cam.x)); cam.y = Math.min(ly, Math.max(-ly, cam.y)); }
  return { x: cw / 2 - w / 2 + cam.x, y: ch / 2 - h / 2 + cam.y, w, h };
}
const zoomReal = () => V.w / devicePixelRatio / Math.min(cw, ch * V.w / V.h);
function zoom(f, x, y) { const z0 = cam.z; cam.z = Math.min(Math.max(8, zoomReal() * 4), Math.max(1, cam.z * f)); const k = cam.z / z0; cam.x = (cam.x - (x - cw / 2)) * k + (x - cw / 2); cam.y = (cam.y - (y - ch / 2)) * k + (y - ch / 2); $('#encuadre').textContent = cam.z > 1.01 ? 'Entera' : 'Acercar'; pedir(1); }
const aImagen = (x, y) => { const r = marco(); return [V.rec[0] + (x - r.x) / r.w * V.rec[2], V.rec[1] + (y - r.y) / r.h * V.rec[3]]; };
const radioPx = () => 4 + (E.tam / 100) ** 2 * 140;
const pintando = () => E.vista !== 'foto' && !video && (E.tab === 'foco' ? !!E.pf : E.tab === 'retoque');

// ---------------- pincel ----------------
const modoDe = t => t.src === 'borra' ? 'borra' : t.que === 'foco' ? 'foco' : 'copia';
const colDe = t => t.src === 'nitido' ? [1, 0, 0] : [0, 0, 1];
function origenDe(t) {
  if (t.que === 'foco' || t.src === 'borra') return null;
  if (t.src !== 'foto') return origenMetodo(t.src);
  motor.poner(t.foto, V.foto, datos()); return V.foto;
}
function repetirTrazos(que) {
  const dest = que === 'foco' ? V.pinc : V.ret; motor.limpiar(dest); let ult = null, img = null;
  for (const t of E.trazos[que]) {
    const clave = t.src === 'foto' ? t.foto : t.src; if (clave !== ult) { img = origenDe(t); ult = clave; }
    for (const [a, b] of t.tramos) motor.trazo(dest, { modo: modoDe(t), col: colDe(t), a, b, r: t.r }, img, V);
  }
}
let trazo = null, trazoImg = null, tFoco = 0;
function trazoNuevo(p) {
  const que = E.tab === 'foco' ? 'foco' : 'copia';
  trazo = { que, src: que === 'foco' ? E.pf : E.origen, foto: E.fotos[E.sel], r: radioPx() / marco().w * V.rec[2], tramos: [], ult: p };
  trazoImg = origenDe(trazo); E.trazos[que].push(trazo); trazoSigue(p);
}
function trazoSigue(p) {
  const a = trazo.ult, d = Math.hypot(p[0] - a[0], p[1] - a[1]);
  if (trazo.tramos.length && d < trazo.r * .2) return;
  trazo.tramos.push([a, p]); trazo.ult = p;
  motor.trazo(trazo.que === 'foco' ? V.pinc : V.ret, { modo: modoDe(trazo), col: colDe(trazo), a, b: p, r: trazo.r }, trazoImg, V);
  if (trazo.que === 'foco') { if (performance.now() - tFoco > (movil ? 350 : 60)) { tFoco = performance.now(); pedir(2); } } else pedir(1);
}
function deshacer(que) { if (!E.trazos[que].length) return; E.trazos[que].pop(); repetirTrazos(que); pedir(que === 'foco' ? 2 : 1); }

// ---------------- gestos sobre la imagen ----------------
const dedos = new Map(); let gesto = null;
function eventos(c) {
  const pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('pointerdown', e => {
    if (!V || E.ocupado) return; c.setPointerCapture(e.pointerId); const p = pos(e); dedos.set(e.pointerId, p);
    if (dedos.size === 2) { if (trazo) { const q = trazo.que; trazo = null; if (performance.now() - gesto.t < 400) deshacer(q); else if (q === 'foco') pedir(2); } const [a, b] = [...dedos.values()]; gesto = { tipo: 'dos', d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    if (dedos.size > 2) return;
    gesto = { tipo: 'uno', p0: p, p, t: performance.now(), movio: false };
    if (pintando() && !e.button) { cursor = p; trazoNuevo(aImagen(...p)); }
  });
  c.addEventListener('pointermove', e => {
    if (!V) return; const p = pos(e);
    if (!dedos.has(e.pointerId)) { cursor = e.pointerType === 'mouse' && pintando() ? p : null; if (cursor || c.style.cursor === 'none') pedir(1); c.style.cursor = cursor ? 'none' : ''; return; }
    dedos.set(e.pointerId, p); if (!gesto) return;
    if (gesto.tipo === 'dos' && dedos.size === 2) { const [a, b] = [...dedos.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; cam.x += m[0] - gesto.m[0]; cam.y += m[1] - gesto.m[1]; zoom(d / gesto.d, ...m); gesto.d = d; gesto.m = m; return; }
    if (gesto.tipo !== 'uno') return;
    if (trazo) { cursor = p; trazoSigue(aImagen(...p)); return; }
    if (Math.hypot(p[0] - gesto.p0[0], p[1] - gesto.p0[1]) > 8) gesto.movio = true;
    if (gesto.movio) { cam.x += p[0] - gesto.p[0]; cam.y += p[1] - gesto.p[1]; pedir(1); } gesto.p = p;
  });
  const fin = e => {
    if (!dedos.delete(e.pointerId)) return;
    if (trazo) { const f = trazo.que === 'foco'; trazo = null; if (e.pointerType !== 'mouse') cursor = null; pedir(f ? 2 : 1); }
    else if (gesto?.tipo === 'uno' && !gesto.movio && e.type === 'pointerup' && E.tab === 'foco' && !E.pf && E.vista !== 'foto') tocarFoco(gesto.p0);
    gesto = dedos.size ? { tipo: 'nada' } : null;
  };
  c.addEventListener('pointerup', fin); c.addEventListener('pointercancel', fin);
  c.addEventListener('pointerleave', () => { if (cursor && !trazo) { cursor = null; pedir(1); } });
  c.addEventListener('wheel', e => { if (!V) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015), ...pos(e)); }, { passive: false });
}
function tocarFoco([x, y]) {
  const r = marco(), u = (x - r.x) / r.w, v = (y - r.y) / r.h; if (u < 0 || v < 0 || u >= 1 || v >= 1) return;
  const d = motor.leer(V.prof.prof, Math.floor(u * V.w), Math.floor(v * V.h), 1, 1)[0], n = activas().length - 1;
  const z = E.zonas[0], ancho = z[0] <= 0 && z[1] >= n ? Math.max(1.2, n * .16) : Math.max(.4, z[1] - z[0]);
  E.zonas[0] = [Math.max(0, d - ancho / 2), Math.min(n, d + ancho / 2)]; pintarAnillo(); pedir(2);
}

// ---------------- anillo de foco ----------------
function pintarAnillo() {
  const el = $('#anillo'), n = activas().length; el.replaceChildren(); if (n < 2) return;
  const pc = v => v / (n - 1) * 100 + '%', nuevo = (c, t = 'div') => { const d = document.createElement(t); d.className = c; el.append(d); return d; };
  nuevo('riel'); const salto = Math.max(1, Math.ceil(n / 14));
  for (let i = 0; i < n; i++) { const m = nuevo('marca'); m.style.left = pc(i); if (i % salto === 0) { const t = nuevo('num'); t.style.left = pc(i); t.textContent = E.fotos.indexOf(activas()[i]) + 1; } }
  const so = [nuevo('sombra'), nuevo('sombra'), nuevo('sombra')];
  const topes = E.zonas.flatMap((z, k) => [0, 1].map(j => {
    const b = nuevo('tope', 'button'); b.setAttribute('role', 'slider'); b.setAttribute('aria-label', `${k ? 'Segunda zona' : 'Zona en foco'}, ${j ? 'hasta' : 'desde'}`); b.setAttribute('aria-valuemin', 1); b.setAttribute('aria-valuemax', n);
    const poner = v => { const o = E.zonas[k][1 - j]; E.zonas[k][j] = j ? Math.max(o, Math.min(n - 1, v)) : Math.min(o, Math.max(0, v)); ubicar(); pedir(2); };
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); e.preventDefault(); b.focus({ preventScroll: true }); };
    b.onpointermove = e => { if (!b.hasPointerCapture(e.pointerId)) return; const r = el.getBoundingClientRect(); poner((e.clientX - r.left) / r.width * (n - 1)); };
    b.onkeydown = e => { const d = { ArrowLeft: -.25, ArrowRight: .25, ArrowDown: -.25, ArrowUp: .25 }[e.key]; if (d) { e.preventDefault(); poner(E.zonas[k][j] + d); } };
    return { b, k, j };
  }));
  function ubicar() {
    for (const { b, k, j } of topes) { b.style.left = pc(E.zonas[k][j]); b.setAttribute('aria-valuenow', (E.zonas[k][j] + 1).toFixed(1)); }
    const z = [...E.zonas].sort((a, b) => a[0] - b[0]), h = z.length > 1 ? [[0, z[0][0]], [z[0][1], z[1][0]], [z[1][1], n - 1]] : [[0, z[0][0]], [z[0][1], n - 1], [0, 0]];
    const osc = E.invertir ? [...z, [0, 0]].slice(0, 3) : h;
    so.forEach((s, i) => { const q = osc[i] || [0, 0], w = Math.max(0, q[1] - q[0]); s.style.left = pc(q[0]); s.style.width = pc(w); });
  }
  ubicar();
}

// ---------------- tiras de fotos ----------------
function pintarTiras() {
  for (const id of ['#tira', '#tira2']) {
    const t = $(id), x = t.scrollLeft; t.replaceChildren(...E.fotos.map((f, i) => {
      const d = document.createElement('div'); d.className = 'mini' + (i === E.sel ? ' ver' : '') + (f.on ? '' : ' fuera');
      const b = document.createElement('button'); b.title = f.nombre; b.setAttribute('aria-label', `Foto ${i + 1}, ${f.nombre}`); const im = new Image(); im.src = f.mini; im.alt = ''; b.append(im);
      b.onclick = () => { E.sel = i; $('#nfoto').textContent = i + 1; $$('.mini').forEach(m => m.classList.remove('ver')); $('#tira').children[i].classList.add('ver'); $('#tira2').children[i].classList.add('ver'); if (id === '#tira') mostrarVista('foto'); else pedir(1); };
      const s = document.createElement('span'); s.textContent = i + 1; d.append(b, s);
      if (id === '#tira') {
        const o = document.createElement('button'); o.className = 'sacar'; o.setAttribute('aria-label', `Usar la foto ${i + 1}`); o.setAttribute('aria-pressed', f.on);
        o.onclick = () => { if (f.on && activas().length <= 2) { aviso('Hacen falta al menos dos fotos.'); return; } f.on = !f.on; reindexar(); };
        d.append(o); if (f.falla) { const e = document.createElement('em'); e.textContent = 'Sin alinear'; d.append(e); }
      }
      return d;
    })); t.scrollLeft = x;
  }
}
function reindexar() { E.zonas = [[0, activas().length - 1]]; $('#zona2').setAttribute('aria-pressed', false); pintarTiras(); pintarAnillo(); ponerTamanos(); pedir(5); }

// ---------------- guardar ----------------
function ponerTamanos() {
  const r = recorte(), m = Math.min(...activas().map(f => f.w)), tope = Math.min(m, Math.floor(motor.maxTex / Math.max(1, E.asp)));
  const ops = [], mp = w => w * r[2] * w * r[3] / 1e6;
  for (const q of [2, 4, 8, 12]) { const w = Math.round(Math.sqrt(q * 1e6 / r[2] / r[3])); if (w < tope * .93) ops.push([w, `${q} MP`]); }
  ops.push([tope, `${mp(tope).toLocaleString('es', { maximumFractionDigits: 1 })} MP, tamaño original`]);
  const s = $('#tamano'); s.replaceChildren(...ops.map(([w, t]) => new Option(t, w)));
  s.selectedIndex = movil ? Math.min(ops.length - 1, 1) : ops.length - 1;
}
async function decodificar(f, W) {
  const H = Math.round(W * E.asp), b = await createImageBitmap(f.file, Math.abs(W - f.w) < 2 ? {} : { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' });
  try { return motor.subir2D(b); } finally { b.close(); }
}
async function renderGrande(W) {
  const s = datos(), n = s.fotos.length, w = Math.round(W * s.rec[2]), h = Math.round(W * s.rec[3]), vivos = new Set();
  const usa = o => (vivos.add(o), o), suelta = o => { if (o && vivos.delete(o)) o.niv || o.ac ? motor.borrarFusion(o) : o.piram ? motor.borrarProf(o) : motor.borrar(o); };
  const total = n * 2 + 1; let k = 0, prof = V.prof; const paso = async t => { avance(t, ++k / total); await respiro(); if (motor.gl.isContextLost()) throw new SinMemoria(); };
  try {
    // profundidad más fina que la de la vista previa (en PC)
    if (!movil && w > V.w * 1.25) {
      const e = Math.min(1, 2600 / Math.max(w, h)), W2 = Math.round(W * e); prof = usa(motor.crearProf(Math.round(w * e), Math.round(h * e))); motor.profIniciar(prof);
      for (let i = 0; i < n; i++) { await paso('Midiendo nitidez'); const t = usa(await decodificar(s.fotos[i], W2)); motor.poner(s.fotos[i], prof.foto, s, t); suelta(t); motor.profFoto(prof, i, E.radio); motor.gl.finish(); }
      motor.profCerrar(prof, n, E.suavizado); motor.hacerCurva(prof, s, E.trazos.foco.length ? V.pinc : null);
    } else k += n;
    const fundirG = async (m, texto) => {
      const r = usa(motor.crearFusion(w, h, m === 'mapa' ? 'mapa' : 'pir')); motor.fusIniciar(r);
      for (let i = 0; i < n; i++) { await paso(texto); const t = usa(await decodificar(s.fotos[i], W)); motor.poner(s.fotos[i], r.foto, s, t); suelta(t); motor.fusFoto(r, i, prof.curva, lam(m)); motor.gl.finish(); }
      const d = usa(motor.crear(w, h, 'rgba8')); motor.fusCerrar(r, d); suelta(r); return d;
    };
    let res = await fundirG(E.metodo, 'Fundiendo');
    if (E.trazos.copia.length) {
      const ret = usa(motor.crear(w, h, 'rgba8')); motor.limpiar(ret); let ult = null, img = null;
      for (const t of E.trazos.copia) {
        const clave = t.src === 'foto' ? t.foto : t.src;
        if (clave !== ult) {
          suelta(img); img = null; k = Math.min(k, total - 2); await paso('Aplicando retoques');
          if (t.src === 'foto') { const g = usa(await decodificar(t.foto, W)); img = usa(motor.crear(w, h, 'rgba8')); motor.poner(t.foto, img, s, g); suelta(g); }
          else if (t.src !== 'borra') { k = n; img = await fundirG(t.src, 'Aplicando retoques'); }
          ult = clave;
        }
        for (const [a, b] of t.tramos) motor.trazo(ret, { modo: modoDe(t), a, b, r: t.r }, img, V);
      }
      suelta(img); const d = usa(motor.crear(w, h, 'rgba8')); motor.pasar('unir', d, { img: res, capa: ret }); suelta(ret); suelta(res); res = d;
    }
    avance('Guardando', .98); await respiro();
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (!x) throw new SinMemoria();
    for (let y = 0; y < h; y += 512) { const q = Math.min(512, h - y); x.putImageData(new ImageData(motor.leer(res, 0, y, w, q), w, q), 0, y); }
    if (motor.gl.isContextLost()) throw new SinMemoria();
    return c;
  } finally { for (const o of [...vivos]) suelta(o); }
}
function bajar(blob, suf) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = E.fotos[0].nombre.replace(/\.[^.]+$/, '') + suf; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function ocupar(f) { if (E.ocupado || !V) return; E.ocupado = true; pararVideo(); try { if (nivel) { cancelAnimationFrame(cuadro); calcular(); } await f(); } catch (e) { falla(e); } finally { avance(null); E.ocupado = false; if (!motor.gl.isContextLost()) pedir(1); } }
const guardarImagen = () => ocupar(async () => {
  const c = await renderGrande(+$('#tamano').value), t = $('#formato').value;
  const b = await new Promise(r => c.toBlob(r, 'image/' + t, .95)); if (!b) throw new SinMemoria();
  bajar(b, '_enfocado.' + (t === 'png' ? 'png' : 'jpg')); aviso(`Imagen guardada: ${c.width} × ${c.height} px.`);
});
const guardarProf = () => ocupar(async () => {
  avance('Guardando', .5); await respiro(); const n = activas().length, d = motor.leer(V.prof.prof), inv = $('#blanco').value === 'cerca';
  bajar(await png16(V.w, V.h, i => { const t = d[i * 4] / (n - 1); return inv ? 1 - t : t; }), '_profundidad.png'); aviso(`Mapa guardado: ${V.w} × ${V.h} px, 16 bits.`);
});

// ---------------- video del foco ----------------
let video = 0, grabando = null;
function cuadroVideo(t) {
  const s = datos(), n = s.fotos.length, T = new Float32Array(256), g = new Float32Array(64).fill(1), capa = new Float32Array(64);
  s.fotos.forEach((f, i) => { T.set(f.T, i * 4); if (E.brillo) g[i] = f.g; capa[i] = f.capa; });
  motor.pasar('barrido', V.foto, { ...motor.geo(s), arr: motor.arr, prof: V.prof.prof, T, g, capa, n, centro: (n - 1) * (.5 - .5 * Math.cos(t * 2 * Math.PI)), ancho: +$('#ancho').value / 100 * (n - 1), extra: Math.max(E.extra, .0) });
}
function pararVideo() { if (!video) return; cancelAnimationFrame(video); video = 0; $('#v-ver').setAttribute('aria-pressed', false); $('#v-ver').textContent = 'Ver'; pedir(1); }
function verVideo() {
  if (video) return pararVideo(); if (!V || E.ocupado) return;
  const t0 = performance.now(), b = $('#v-ver'); b.setAttribute('aria-pressed', true); b.textContent = 'Parar';
  const paso = () => { cuadroVideo((performance.now() - t0) / 1000 / +$('#dur').value % 1); dibujar(V.foto); video = requestAnimationFrame(paso); }; video = requestAnimationFrame(paso);
}
const guardarVideo = () => ocupar(async () => {
  const tipos = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'], tipo = window.MediaRecorder && tipos.find(t => MediaRecorder.isTypeSupported(t));
  if (!tipo || !motor.canvas.captureStream) throw new Error('Este navegador no puede grabar video. Probá con Chrome.');
  const c = motor.canvas, w = V.w & ~1, h = V.h & ~1, dur = +$('#dur').value * 1000, partes = [];
  grabando = true; c.width = w; c.height = h; c.style.objectFit = 'contain';
  const cuadroA = t => { cuadroVideo(t); motor.pasar('pantalla', null, { img: V.foto, capa: V.ret, hay: 0, modo: 0, n: 2, pant: [w, h], vista: [0, 0, w, h], cursor: [0, 0, 0, 0] }); };
  try {
    cuadroA(0); const st = c.captureStream(30), rec = new MediaRecorder(st, { mimeType: tipo, videoBitsPerSecond: 14e6 }); rec.ondataavailable = e => e.data.size && partes.push(e.data);
    const fin = new Promise((r, m) => { rec.onstop = r; rec.onerror = () => m(new Error('No se pudo grabar el video.')); }); rec.start(250); const t0 = performance.now();
    $('#pista').hidden = false; $('#pista').textContent = 'Grabando';
    await new Promise(r => { const p = () => { const t = (performance.now() - t0) / dur; if (t >= 1) return r(); cuadroA(t); requestAnimationFrame(p); }; requestAnimationFrame(p); });
    rec.stop(); await fin; st.getTracks().forEach(t => t.stop());
    bajar(new Blob(partes, { type: tipo.split(';')[0] }), '_foco.' + (tipo.includes('mp4') ? 'mp4' : 'webm')); aviso(`Video guardado: ${w} × ${h} px.`);
  } finally { grabando = null; c.style.objectFit = ''; pista(); medir(); }
});

// ---------------- interfaz ----------------
function pista() {
  const p = $('#pista'); let t = '';
  if (E.vista === 'foto') t = E.fotos[E.sel]?.nombre || '';
  else if (E.tab === 'foco' && !E.pf) t = 'Tocá para enfocar ahí';
  p.textContent = t; p.hidden = !t;
}
function mostrarVista(v) { E.vista = v; $$('[data-vista]').forEach(b => b.setAttribute('aria-pressed', b.dataset.vista === v)); pararVideo(); pista(); pedir(1); }
function mostrarTab(t) { E.tab = t; $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); $$('[data-hoja]').forEach(h => h.hidden = h.dataset.hoja !== t); $('#hojas').scrollTop = 0; if ((t === 'retoque' || t === 'foco' || t === 'apilar') && E.vista === 'foto') mostrarVista('resultado'); if (t !== 'guardar') pararVideo(); cursor = null; pista(); if (t === 'foco') pintarAnillo(); pedir(1); }
const NOTAS = { auto: 'Usa el mapa de profundidad en las zonas lisas y rescata el detalle fino en los bordes. Es el mejor punto de partida.', mapa: 'Cada zona sale de una sola foto. Da el color y las superficies más limpios: ideal para productos.', detalle: 'Se queda con lo más nítido de cada foto, detalle por detalle. Para pelos, ramas y formas que se cruzan. Suma algo de ruido.' };
function mostrarValores() {
  const num = v => (+v).toLocaleString('es'); $('#limpieza').value = E.limpieza; $('#radio').value = E.radio; $('#suavizado').value = E.suavizado;
  $('#o-radio').textContent = num(E.radio); $('#o-suavizado').textContent = num(E.suavizado); $('#l-limpieza').hidden = E.metodo !== 'auto'; $('#nota-metodo').textContent = NOTAS[E.metodo];
  $('#o-extra').textContent = E.extra ? `${Math.round(E.extra * 100)} % extra` : 'el del lente'; $('#o-dur').textContent = $('#dur').value + ' s'; $('#o-ancho').textContent = $('#ancho').value + ' %'; $$('.tam').forEach(x => x.value = E.tam); $$('.o-pincel').forEach(o => o.textContent = E.tam);
}
const elegir = (sel, atr, v) => $$(sel).forEach(b => b.setAttribute('aria-pressed', b.dataset[atr] === v));
function conectar() {
  $$('[data-abrir]').forEach(b => b.onclick = () => $('#archivos').click());
  $('#archivos').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) cargar(f); };
  $('#ejemplo').onclick = async () => { try { avance('Bajando el ejemplo', .1); const f = await Promise.all(Array.from({ length: 12 }, async (_, i) => { const n = `serie_${String(i + 1).padStart(2, '0')}.jpg`, r = await fetch('demo/' + n); if (!r.ok) throw 0; return new File([await r.blob()], n, { type: 'image/jpeg' }); })); await cargar(f); } catch { avance(null); aviso('No se pudo bajar el ejemplo. Revisá la conexión.'); } };
  $$('[data-tab]').forEach(b => b.onclick = () => mostrarTab(b.dataset.tab));
  $$('[data-vista]').forEach(b => b.onclick = () => mostrarVista(b.dataset.vista));
  $('#encuadre').onclick = () => { if (!V) return; if (cam.z > 1.01) { cam.z = 1; zoom(1, cw / 2, ch / 2); } else zoom(Math.max(2, zoomReal()), cw / 2, ch / 2); };
  $('#invertir').onclick = () => { E.fotos.reverse(); E.sel = E.fotos.length - 1 - E.sel; $('#nfoto').textContent = E.sel + 1; reindexar(); };
  $('#brillo').onchange = e => { E.brillo = e.target.checked; pedir(5); }; $('#recorte').onchange = e => { E.recorte = e.target.checked; ponerTamanos(); pedir(5); };
  $$('[data-metodo]').forEach(b => b.onclick = () => { E.metodo = b.dataset.metodo; elegir('[data-metodo]', 'metodo', E.metodo); mostrarValores(); if (E.vista === 'foto') mostrarVista('resultado'); pedir(2); });
  for (const [id, n] of [['limpieza', 2], ['radio', 4], ['suavizado', 3]]) $('#' + id).oninput = e => { E[id] = +e.target.value; mostrarValores(); pedir(n); };
  $('#r-apilar').onclick = () => { Object.assign(E, INICIAL); mostrarValores(); pedir(4); };
  $('#extra').oninput = e => { E.extra = e.target.value / 100; mostrarValores(); pedir(2); };
  $('#todo').onclick = () => { E.zonas = [[0, activas().length - 1]]; E.invertir = false; $('#inv').setAttribute('aria-pressed', false); $('#zona2').setAttribute('aria-pressed', false); pintarAnillo(); pedir(2); };
  $('#zona2').onclick = e => { const n = activas().length - 1; if (E.zonas.length > 1) E.zonas.length = 1; else { if (E.zonas[0][0] <= 0 && E.zonas[0][1] >= n) E.zonas[0] = [0, n * .2]; const [a, b] = E.zonas[0]; E.zonas.push(n - b >= a ? [b + (n - b) * .65, n] : [0, a * .35]); } e.currentTarget.setAttribute('aria-pressed', E.zonas.length > 1); pintarAnillo(); pedir(2); };
  $('#inv').onclick = e => { E.invertir = !E.invertir; e.currentTarget.setAttribute('aria-pressed', E.invertir); pintarAnillo(); pedir(2); };
  $$('[data-pf]').forEach(b => b.onclick = () => { E.pf = b.dataset.pf; elegir('[data-pf]', 'pf', E.pf); pista(); });
  $$('[data-origen]').forEach(b => b.onclick = () => { E.origen = b.dataset.origen; elegir('[data-origen]', 'origen', E.origen); $('#tira2').hidden = E.origen !== 'foto'; $('#verorigen').disabled = E.origen === 'borra'; });
  $$('.tam').forEach(x => x.oninput = () => { E.tam = +x.value; mostrarValores(); });
  $$('[data-deshacer]').forEach(b => b.onclick = () => deshacer(b.dataset.deshacer));
  $$('[data-limpiar]').forEach(b => b.onclick = () => { const q = b.dataset.limpiar; E.trazos[q] = []; repetirTrazos(q); pedir(q === 'foco' ? 2 : 1); });
  const vo = $('#verorigen'), ver = x => { E.verOrigen = x; pedir(1); }; vo.onpointerdown = e => { vo.setPointerCapture(e.pointerId); ver(true); }; vo.onpointerup = vo.onpointercancel = () => ver(false); vo.oncontextmenu = e => e.preventDefault(); vo.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') ver(true); }; vo.onkeyup = () => ver(false);
  $('#dur').oninput = $('#ancho').oninput = mostrarValores; $('#g-imagen').onclick = guardarImagen; $('#g-prof').onclick = guardarProf; $('#v-ver').onclick = verVideo; $('#v-guardar').onclick = guardarVideo;
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && V) { e.preventDefault(); deshacer(E.tab === 'foco' ? 'foco' : 'copia'); } });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) cargar([...e.dataTransfer.files]); });
  new ResizeObserver(() => { medir(); if (V && !grabando) { cancelAnimationFrame(cuadro); cuadro = 0; pedir(1); } }).observe($('#visor'));
}
function iniciarMotor() {
  const c = $('#lienzo'); motor = new Motor(c); medir(); eventos(c);
  c.addEventListener('webglcontextlost', e => { e.preventDefault(); V = null; aviso('Se quedó sin memoria gráfica. Vuelvo a abrir la serie en vista previa; para guardar, probá un tamaño más chico.', 9000);
    setTimeout(() => { const n = c.cloneNode(); c.replaceWith(n); const f = E.fotos.map(x => x.file); E.ocupado = false; try { iniciarMotor(); if (f.length) cargar(f); } catch (x) { aviso(x.message, 9000); } }, 600); });
}
try { iniciarMotor(); conectar(); mostrarValores(); } catch (e) { $('#inicio').querySelectorAll('button').forEach(b => b.disabled = true); aviso(e.message, 60000); }

if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
// fotos que llegan desde "Compartir" en Android
if (new URLSearchParams(location.search).has('compartidas')) (async () => {
  history.replaceState(null, '', './'); const c = await caches.open('compartidas'), f = [];
  for (const k of await c.keys()) { const r = await c.match(k), b = await r.blob(); f.push(new File([b], decodeURIComponent(r.headers.get('x-nombre')), { type: b.type })); await c.delete(k); }
  if (f.length) cargar(f);
})();
window.enfocador = { E, get motor() { return motor; }, get V() { return V; }, cargar, pedir, calcular, renderGrande };
