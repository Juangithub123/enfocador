// PNG de 16 bits en escala de grises (para llevar la profundidad a Blender, Fusion, etc.)
let tabla;
function crc(b, c = 0xffffffff) {
  if (!tabla) tabla = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  for (let i = 0; i < b.length; i++) c = tabla[(c ^ b[i]) & 255] ^ (c >>> 8);
  return c;
}
function trozo(tipo, d) {
  const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer);
  v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = tipo.charCodeAt(i);
  o.set(d, 8); v.setUint32(8 + d.length, (crc(o.subarray(4, 8 + d.length)) ^ 0xffffffff) >>> 0); return o;
}
export async function png16(w, h, valor) {
  const bruto = new Uint8Array((w * 2 + 1) * h); let k = 0;
  for (let y = 0; y < h; y++) { bruto[k++] = 0; for (let x = 0; x < w; x++) { const n = Math.round(Math.min(1, Math.max(0, valor(y * w + x))) * 65535); bruto[k++] = n >> 8; bruto[k++] = n & 255; } }
  const z = new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const c = new Uint8Array(13), v = new DataView(c.buffer); v.setUint32(0, w); v.setUint32(4, h); c[8] = 16;
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', c), trozo('IDAT', z), trozo('IEND', new Uint8Array())], { type: 'image/png' });
}
