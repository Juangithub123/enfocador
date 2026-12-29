// Motor de apilado de foco en WebGL2.
// Procesa las fotos de a una: la memoria no depende de cuántas haya en la serie
// (solo la vista previa guarda toda la serie, achicada).

const VS = `#version 300 es
out vec2 v; void main(){ v=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(v*2.-1.,0,1); }`;
const CAB = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
in vec2 v; out vec4 o;
float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
`;

// --- lectura de una foto ya alineada, recortada y con el brillo emparejado
const LEER = `
uniform vec4 rec; uniform float asp;
vec2 aFoto(vec2 u, vec4 T){ vec2 p=rec.xy+u*rec.zw, c=vec2(.5,asp*.5), d=p-c;
  vec2 q=vec2(T.x*d.x-T.y*d.y, T.y*d.x+T.x*d.y)+c+T.zw; return q/vec2(1.,asp); }
float dentro(vec2 u){ vec2 e=step(vec2(0.),u)*step(u,vec2(1.)); return e.x*e.y; }
`;
const CATMULL = `
vec4 catmull(vec2 uv, vec2 n){ // bicúbica en 9 lecturas: conserva mejor el detalle que la bilineal
  vec2 s=uv*n, t=floor(s-.5)+.5, f=s-t;
  vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f);
  vec2 w12=w1+w2, p0=(t-1.)/n, p3=(t+2.)/n, p12=(t+w2/w12)/n;
  return (LEE(vec2(p0.x,p0.y))*w0.x+LEE(vec2(p12.x,p0.y))*w12.x+LEE(vec2(p3.x,p0.y))*w3.x)*w0.y
       + (LEE(vec2(p0.x,p12.y))*w0.x+LEE(p12)*w12.x+LEE(vec2(p3.x,p12.y))*w3.x)*w12.y
       + (LEE(vec2(p0.x,p3.y))*w0.x+LEE(vec2(p12.x,p3.y))*w12.x+LEE(vec2(p3.x,p3.y))*w3.x)*w3.y; }
`;
const FS = {
  fotoArr: LEER + `uniform sampler2DArray arr; uniform float capa; uniform vec4 T; uniform float g; uniform vec2 tam;
#define LEE(p) textureLod(arr, vec3(p,capa), 0.)
` + CATMULL + `void main(){ vec2 u=aFoto(v,T); o=vec4(clamp(catmull(u,tam).rgb*g,0.,1.), dentro(u)); }`,
  foto2D: LEER + `uniform sampler2D img; uniform vec4 T; uniform float g; uniform vec2 tam;
#define LEE(p) textureLod(img, p, 0.)
` + CATMULL + `void main(){ vec2 u=aFoto(v,T); o=vec4(clamp(catmull(u,tam).rgb*g,0.,1.), dentro(u)); }`,

  // nitidez local: laplaciano modificado en dos escalas
  nitidez: `uniform sampler2D img; uniform vec2 px;
vec3 L(vec2 d){ return texture(img, v+d*px).rgb; }
void main(){ vec4 c=texture(img,v); vec3 l=2.*c.rgb; // en color: distingue verde sobre marrón aunque tengan el mismo brillo
  float a=.577*(length(l-L(vec2(1,0))-L(vec2(-1,0)))+length(l-L(vec2(0,1))-L(vec2(0,-1))));
  float b=.577*(length(l-L(vec2(2,0))-L(vec2(-2,0)))+length(l-L(vec2(0,2))-L(vec2(0,-2))));
  o=vec4((a+.5*b)*c.a,0,0,1); }`,
  gauss: `uniform sampler2D img; uniform vec2 dir; uniform float s;
void main(){ int n=int(ceil(s*2.5)); vec4 a=texture(img,v); float w=1.;
  for(int i=1;i<=n;i++){ float k=exp(-float(i*i)/(2.*s*s)); a+=k*(texture(img,v+dir*float(i))+texture(img,v-dir*float(i))); w+=2.*k; }
  o=a/w; }`,
  elegir: `uniform sampler2D img; uniform float i;
void main(){ float e=texture(img,v).r; o=vec4(i,e,0,1); gl_FragDepth=clamp((log2(e+1e-5)+17.)/20.,.0001,1.); }`,
  // además del máximo, junta el centro de gravedad: da profundidades intermedias entre dos fotos
  juntar: `uniform sampler2D img; uniform float i;
void main(){ float e=texture(img,v).r, w=e*8.; w*=w; w*=w; o=vec4(e,w,w*i,1); }`,

  // confianza + mediana: separa lo que de verdad tiene textura de lo que es ruido
  confianza: `uniform sampler2D sel, suma; uniform vec2 px; uniform float n;
#define S(a,b) t=a; a=min(a,b); b=max(t,b);
void main(){ float q[9]; int k=0; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) q[k++]=texture(sel,v+vec2(x,y)*px).r;
  float t; S(q[1],q[2])S(q[4],q[5])S(q[7],q[8])S(q[0],q[1])S(q[3],q[4])S(q[6],q[7])S(q[1],q[2])S(q[4],q[5])S(q[7],q[8])
  S(q[0],q[3])S(q[5],q[8])S(q[4],q[7])S(q[3],q[6])S(q[1],q[4])S(q[2],q[5])S(q[4],q[7])S(q[4],q[2])S(q[6],q[4])S(q[4],q[2])
  vec3 j=texture(suma,v).rgb; float e=texture(sel,v).g, m=j.r/n, cen=j.b/max(j.g,1e-6);
  float d=mix(q[4],cen,1.-smoothstep(.7,1.6,abs(cen-q[4])));
  float c=smoothstep(1.2,2.,e/max(m,1e-5))*smoothstep(.004,.03,e)*(e/(e+.06));
  if(n<2.5) c=smoothstep(.004,.03,e);
  o=vec4(d*c,c,0,1); }`,
  bajar: `uniform sampler2D img; uniform vec2 px;
void main(){ vec4 a=texture(img,v)*.140625*1.0; 
  a+=(texture(img,v+vec2(1.2,0)*px)+texture(img,v-vec2(1.2,0)*px)+texture(img,v+vec2(0,1.2)*px)+texture(img,v-vec2(0,1.2)*px))*.1171875;
  a+=(texture(img,v+vec2(1.2,1.2)*px)+texture(img,v-vec2(1.2,1.2)*px)+texture(img,v+vec2(1.2,-1.2)*px)+texture(img,v+vec2(-1.2,1.2)*px))*.09765625;
  o=a; }`,
  // rellena las zonas sin textura con la profundidad de sus vecinas
  rellenar: `uniform sampler2D propio, arriba; uniform float tope;
void main(){ vec2 p=texture(propio,v).rg; float own=p.g>1e-6?p.r/p.g:0.; float c=clamp(p.g*4.,0.,1.);
  if(tope>.5){ o=vec4(own,1,0,1); return; }
  o=vec4(mix(texture(arriba,v).r, own, c), max(c,.05),0,1); }`,
  suavizar: `uniform sampler2D prof, conf; uniform vec2 dir; uniform float s;
void main(){ int n=int(ceil(s*2.2)); float a=0.,w=0.; float d0=texture(prof,v).r;
  for(int i=-n;i<=n;i++){ vec2 u=v+dir*float(i); float d=texture(prof,u).r, dd=d-d0;
    float k=exp(-float(i*i)/(2.*s*s))*(texture(conf,u).g+.03)/(1.+.35*dd*dd); a+=k*d; w+=k; }
  o=vec4(a/w,0,0,1); }`,

  // curva de foco: a qué foto apunta cada píxel según zonas y pincel
  curva: `uniform sampler2D prof, pinc; uniform vec4 z; uniform float nz, extra, inv, n, hay, fuerza;
float borde(float d){ vec2 e=vec2(abs(d-z.x)<abs(d-z.y)?z.x:z.y, 0.);
  if(nz>1.5){ float f=abs(d-z.z)<abs(d-z.w)?z.z:z.w; if(abs(d-f)<abs(d-e.x)) e.x=f; } return e.x; }
void main(){ float d=clamp(texture(prof,v).r,0.,n-1.), t=d;
  bool en=(d>=z.x&&d<=z.y)||(nz>1.5&&d>=z.z&&d<=z.w);
  bool toda=z.x<=.001&&z.y>=n-1.001;
  if(!toda && en==(inv>.5)){ float e=borde(d); t=e-extra*(d-e); }
  if(toda&&inv>.5) t=d<(n-1.)*.5? n-1.:0.;
  if(hay>.5){ vec4 p=texture(pinc,v); float lejos=d<(n-1.)*.5? min(n-1.,d+fuerza*(n-1.)) : max(0.,d-fuerza*(n-1.));
    t=mix(t,lejos,p.b); t=mix(t,d,p.r); }
  t=clamp(t,0.,n-1.); o=vec4(t, smoothstep(.15,.6,abs(t-d)), d, 1); }`,

  mezclaB: `uniform sampler2D img, curva; uniform float i;
void main(){ float x=clamp(1.-abs(texture(curva,v).r-i),0.,1.); float w=x*x*(3.-2.*x); o=vec4(texture(img,v).rgb*w,w); }`,
  dividir: `uniform sampler2D img; void main(){ vec4 c=texture(img,v); o=vec4(c.rgb/max(c.a,1e-4),1); }`,

  lap: `uniform sampler2D g0,g1; uniform vec2 px;
vec4 sube(vec2 u){ return .25*(texture(g1,u+px*vec2(.5,.5))+texture(g1,u+px*vec2(-.5,.5))+texture(g1,u+px*vec2(.5,-.5))+texture(g1,u-px*.5)); }
void main(){ vec4 a=texture(g0,v); vec3 d=a.rgb-sube(v).rgb; o=vec4(d, length(d)*.577*a.a); }`,
  elegirLap: `uniform sampler2D img, curva; uniform vec2 px; uniform float i, lam, lod, piso;
void main(){ vec4 c=texture(img,v); float r=1.4;
  float e=c.a*.25+(texture(img,v+vec2(r,0)*px).a+texture(img,v-vec2(r,0)*px).a+texture(img,v+vec2(0,r)*px).a+texture(img,v-vec2(0,r)*px).a)*.125
   +(texture(img,v+vec2(r,r)*px).a+texture(img,v-vec2(r,r)*px).a+texture(img,v+vec2(r,-r)*px).a+texture(img,v+vec2(-r,r)*px).a)*.0625;
  vec4 t=textureLod(curva,v,lod); float x=i-t.r;
  // lam es un tope: una foto lejana puede ganar si tiene mucho más detalle (un pelo sobre el fondo)
  float s=log2(e+piso)*(1.-t.g*.9)-mix(lam*(1.-exp(-x*x*.22)),3.*x*x,t.g);
  o=vec4(c.rgb,1); gl_FragDepth=clamp((s+44.)/46.,.0001,1.); }`,
  base: `uniform sampler2D img, curva; uniform float i, lam, lod;
void main(){ vec4 t=textureLod(curva,v,lod); float x=i-t.r; vec4 c=texture(img,v); float w=(exp(-mix(min(lam,1.)*.35,2.,t.g)*x*x)+2e-3)*(c.a+1e-3); o=vec4(c.rgb*w,w); }`,
  sumar: `uniform sampler2D det, g1; uniform vec2 px; uniform float esBase;
vec4 sube(vec2 u){ return .25*(texture(g1,u+px*vec2(.5,.5))+texture(g1,u+px*vec2(-.5,.5))+texture(g1,u+px*vec2(.5,-.5))+texture(g1,u-px*.5)); }
void main(){ o=vec4(texture(det,v).rgb+sube(v).rgb,1); }`,

  // barrido de foco en una sola pasada (video)
  barrido: LEER + `uniform sampler2DArray arr; uniform sampler2D prof; uniform vec4 T[64]; uniform float g[64], capa[64]; uniform float n, centro, ancho, extra;
vec3 F(int i){ return texture(arr, vec3(aFoto(v,T[i]),capa[i])).rgb*g[i]; }
void main(){ float d=clamp(texture(prof,v).r,0.,n-1.), e=clamp(d,centro-ancho,centro+ancho), t=clamp(e-extra*(d-e),0.,n-1.);
  int a=int(floor(t)), b=min(a+1,int(n)-1); float f=smoothstep(0.,1.,t-float(a)); o=vec4(mix(F(a),F(b),f),1); }`,

  // pincel: un tramo de trazo con borde suave
  pincel: `uniform sampler2D img; uniform vec2 a,b; uniform float r, asp, modo; uniform vec3 col;
void main(){ vec2 k=vec2(1.,asp), p=v*k, A=a*k, B=b*k, ab=B-A; float h=clamp(dot(p-A,ab)/max(dot(ab,ab),1e-9),0.,1.);
  float d=length(p-A-ab*h)/r; float m=1.-smoothstep(.45,1.,d); if(m<=0.) discard;
  o=vec4(modo>.5? col : texture(img,v).rgb, m); }`,

  pantalla: `uniform sampler2D img, capa; uniform vec4 vista; uniform float modo, n, hay; uniform vec2 pant; uniform vec4 cursor; uniform vec4 zz; uniform float vz;
vec3 rampa(float t){ vec3 a=vec3(1.,.42,.22), b=vec3(.93,.86,.74), c=vec3(.16,.45,.62); return t<.5? mix(a,b,t*2.) : mix(b,c,t*2.-1.); }
void main(){ vec2 s=vec2(v.x,1.-v.y)*pant; vec2 u=(s-vista.xy)/vista.zw; vec3 f=vec3(.082);
  if(u.x>=0.&&u.y>=0.&&u.x<=1.&&u.y<=1.){ vec4 c=texture(img,u);
    if(modo>.5&&modo<1.5){ float d=c.r; f=rampa(d/max(n-1.,1.)); }
    else { f=c.rgb; if(hay>.5){ vec4 r=texture(capa,u); f=mix(f,r.rgb/max(r.a,1e-4),r.a); } }
  }
  if(cursor.z>0.){ float d=abs(length(s-cursor.xy)-cursor.z); f=mix(f,vec3(1.),.9*(1.-smoothstep(.6,1.6,d))); f=mix(f,vec3(0.),.5*smoothstep(.6,1.6,d)*(1.-smoothstep(1.6,2.8,d))); }
  o=vec4(f,1); }`,
  unir: `uniform sampler2D img, capa; void main(){ vec4 c=texture(img,v), r=texture(capa,v); o=vec4(mix(c.rgb, r.rgb/max(r.a,1e-4), r.a),1); }`,
};

export class SinMemoria extends Error {}

export class Motor {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Este navegador no tiene WebGL2. Probá con Chrome actualizado.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
      throw new Error('La placa gráfica de este dispositivo no alcanza para apilar fotos.');
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.progs = {}; this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.maxCapas = gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS);
    this.arr = null; this.vacia = this.crear(2, 2, 'rgba8');
    this.limpiar(this.vacia);
  }

  // ---------- utilidades ----------
  prog(n) {
    if (this.progs[n]) return this.progs[n];
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, CAB + FS[n]]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(n + ': ' + gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(n + ': ' + gl.getProgramInfoLog(p));
    const u = {}, k = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < k; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = { l: gl.getUniformLocation(p, a.name), t: a.type, s: a.size }; }
    return this.progs[n] = { p, u };
  }

  crear(w, h, tipo, { prof = false, mips = false, cerca = false } = {}) {
    const gl = this.gl, F = {
      rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba16: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
      rg16: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], r16: [gl.R16F, gl.RED, gl.HALF_FLOAT]
    }[tipo];
    while (gl.getError()) { if (gl.isContextLost()) throw new SinMemoria(); }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, F[0], w, h);
    const f = cerca ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let rb = null;
    if (prof) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    const e = gl.getError(), ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (e || !ok) { this.borrar({ t, fb, rb }); throw new SinMemoria('sin memoria'); }
    return { t, fb, rb, w, h, tipo };
  }
  borrar(...os) { const gl = this.gl; for (const o of os.flat()) if (o) { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.fb); if (o.rb) gl.deleteRenderbuffer(o.rb); } }
  limpiar(o) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb); gl.clearColor(0, 0, 0, 0); gl.clearDepth(0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | (o.rb ? gl.DEPTH_BUFFER_BIT : 0)); }

  // dibuja un programa en un destino. mezcla: '' | 'max' (gana el de mayor puntaje) | 'suma' | 'pincel' | 'borra'
  pasar(n, dest, unis, mezcla = '') {
    const gl = this.gl, { p, u } = this.prog(n); gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest ? dest.fb : null);
    gl.viewport(0, 0, dest ? dest.w : this.canvas.width, dest ? dest.h : this.canvas.height);
    let tu = 0;
    for (const k in unis) {
      const d = u[k]; if (!d) continue; const x = unis[k];
      if (d.t === gl.SAMPLER_2D || d.t === gl.SAMPLER_2D_ARRAY) { gl.activeTexture(gl.TEXTURE0 + tu); gl.bindTexture(d.t === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY, x.t); gl.uniform1i(d.l, tu++); }
      else if (d.t === gl.FLOAT) d.s > 1 ? gl.uniform1fv(d.l, x) : gl.uniform1f(d.l, x);
      else if (d.t === gl.FLOAT_VEC2) gl.uniform2fv(d.l, x);
      else if (d.t === gl.FLOAT_VEC3) gl.uniform3fv(d.l, x);
      else if (d.t === gl.FLOAT_VEC4) gl.uniform4fv(d.l, x);
    }
    mezcla === 'max' ? (gl.enable(gl.DEPTH_TEST), gl.depthFunc(gl.GREATER), gl.depthMask(true)) : gl.disable(gl.DEPTH_TEST);
    if (mezcla === 'suma') { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
    else if (mezcla === 'pincel') { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    else if (mezcla === 'borra') { gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); }
    else gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  }

  // ---------- serie de vista previa ----------
  prepararSerie(w, h, n) {
    const gl = this.gl; if (this.arr) gl.deleteTexture(this.arr.t);
    while (gl.getError()) if (gl.isContextLost()) break;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.CLAMP_TO_EDGE);
    if (gl.getError()) { this.arr = null; throw new SinMemoria('sin memoria'); }
    this.arr = { t, w, h, n };
  }
  subirCapa(i, bmp) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.arr.t); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, bmp.width, bmp.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp); }
  subir2D(bmp) {
    const gl = this.gl, o = this.crear(bmp.width, bmp.height, 'rgba8'); gl.bindTexture(gl.TEXTURE_2D, o.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bmp); return o;
  }

  geo(s) { return { rec: s.rec, asp: s.asp }; }
  // deja la foto f alineada en dest; tex = textura suelta (tamaño grande) o null para usar la serie
  poner(f, dest, s, tex) {
    const c = { ...this.geo(s), T: f.T, g: s.brillo ? f.g : 1 };
    tex ? this.pasar('foto2D', dest, { ...c, img: tex, tam: [tex.w, tex.h] })
        : this.pasar('fotoArr', dest, { ...c, arr: this.arr, capa: f.capa, tam: [this.arr.w, this.arr.h] });
  }

  // ---------- etapa 1: ¿en qué foto está más nítido cada píxel? ----------
  crearProf(w, h) {
    const r = { w, h, foto: this.crear(w, h, 'rgba8'), n1: this.crear(w, h, 'r16'), n2: this.crear(w, h, 'r16'),
      sel: this.crear(w, h, 'rg16', { prof: true, cerca: true }), suma: this.crear(w, h, 'rgba16'), conf: this.crear(w, h, 'rg16'),
      prof: this.crear(w, h, 'rg16'), aux: this.crear(w, h, 'rg16'), curva: this.crear(w, h, 'rg16', { mips: true }), piram: [] };
    let a = w, b = h;
    while (Math.min(a, b) > 3) { a = Math.ceil(a / 2); b = Math.ceil(b / 2); r.piram.push([this.crear(a, b, 'rg16'), this.crear(a, b, 'rg16')]); }
    return r;
  }
  borrarProf(r) { if (r) this.borrar(r.foto, r.n1, r.n2, r.sel, r.suma, r.conf, r.prof, r.aux, r.curva, r.piram); }
  profIniciar(r) { this.limpiar(r.sel); this.limpiar(r.suma); }
  profFoto(r, i, radio) {
    const px = [1 / r.w, 1 / r.h], s = Math.max(.6, radio * Math.max(r.w, r.h) / 1000);
    this.pasar('nitidez', r.n1, { img: r.foto, px });
    this.pasar('gauss', r.n2, { img: r.n1, dir: [px[0], 0], s });
    this.pasar('gauss', r.n1, { img: r.n2, dir: [0, px[1]], s });
    this.pasar('elegir', r.sel, { img: r.n1, i }, 'max');
    this.pasar('juntar', r.suma, { img: r.n1, i }, 'suma');
  }
  profCerrar(r, n, suav) {
    const px = [1 / r.w, 1 / r.h], P = r.piram;
    this.pasar('confianza', r.conf, { sel: r.sel, suma: r.suma, px, n });
    let a = r.conf; for (const [b] of P) { this.pasar('bajar', b, { img: a, px: [1 / a.w, 1 / a.h] }); a = b; }
    for (let l = P.length - 1; l >= 0; l--) this.pasar('rellenar', P[l][1], { propio: P[l][0], arriba: l < P.length - 1 ? P[l + 1][1] : this.vacia, tope: l === P.length - 1 ? 1 : 0 });
    this.pasar('rellenar', r.prof, { propio: r.conf, arriba: P[0][1], tope: 0 });
    const s = suav * Math.max(r.w, r.h) / 1000;
    if (s > .3) {
      this.pasar('suavizar', r.aux, { prof: r.prof, conf: r.conf, dir: [px[0], 0], s });
      this.pasar('suavizar', r.prof, { prof: r.aux, conf: r.conf, dir: [0, px[1]], s });
    }
  }
  hacerCurva(r, s, pinc) {
    const n = s.fotos.length, z = s.zonas;
    this.pasar('curva', r.curva, { prof: r.prof, pinc: pinc || this.vacia, hay: pinc ? 1 : 0, z: [z[0][0], z[0][1], ...(z[1] || [0, 0])], nz: z.length, extra: s.extra, inv: s.invertir ? 1 : 0, n, fuerza: s.fuerza });
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, r.curva.t); gl.generateMipmap(gl.TEXTURE_2D);
  }

  // ---------- etapa 2: fusión ----------
  crearFusion(w, h, metodo) {
    const r = { w, h, metodo, foto: this.crear(w, h, 'rgba8'), niv: [], res: null };
    if (metodo === 'mapa') { r.ac = this.crear(w, h, 'rgba16'); return r; }
    let a = w, b = h, k = 0;
    do {
      r.niv.push({ g: k ? this.crear(a, b, 'rgba16') : r.foto, lap: this.crear(a, b, 'rgba16'), ac: this.crear(a, b, 'rgba16', { prof: true }), rec: k ? this.crear(a, b, 'rgba16') : null });
      a = Math.ceil(a / 2); b = Math.ceil(b / 2); k++;
    } while (Math.min(a, b) > 10);
    r.bg = this.crear(a, b, 'rgba16'); r.bac = this.crear(a, b, 'rgba16'); r.brec = this.crear(a, b, 'rgba16');
    return r;
  }
  borrarFusion(r) { if (!r) return; this.borrar(r.foto, r.ac, r.bg, r.bac, r.brec); r.niv.forEach((n, i) => this.borrar(i ? n.g : null, n.lap, n.ac, n.rec)); }
  fusIniciar(r) { if (r.metodo === 'mapa') this.limpiar(r.ac); else { r.niv.forEach(n => this.limpiar(n.ac)); this.limpiar(r.bac); } }
  fusFoto(r, i, curva, lam) {
    if (r.metodo === 'mapa') return this.pasar('mezclaB', r.ac, { img: r.foto, curva, i }, 'suma');
    const N = r.niv, L = N.length, px = o => [1 / o.w, 1 / o.h];
    for (let l = 0; l < L; l++) {
      const sig = l < L - 1 ? N[l + 1].g : r.bg;
      this.pasar('bajar', sig, { img: N[l].g, px: px(N[l].g) });
      this.pasar('lap', N[l].lap, { g0: N[l].g, g1: sig, px: px(sig) });
      this.pasar('elegirLap', N[l].ac, { img: N[l].lap, curva, px: px(N[l].lap), i, lam, piso: .0015, lod: Math.max(0, Math.log2(curva.w / N[l].lap.w)) }, 'max');
    }
    this.pasar('base', r.bac, { img: r.bg, curva, i, lam, lod: Math.log2(curva.w / r.bg.w) }, 'suma');
  }
  fusCerrar(r, dest) {
    if (r.metodo === 'mapa') return this.pasar('dividir', dest, { img: r.ac });
    this.pasar('dividir', r.brec, { img: r.bac });
    let a = r.brec;
    for (let l = r.niv.length - 1; l >= 0; l--) { const d = l ? r.niv[l].rec : dest; this.pasar('sumar', d, { det: r.niv[l].ac, g1: a, px: [1 / a.w, 1 / a.h] }); a = d; }
  }

  // ---------- pincel ----------
  // t: {modo:'foco'|'copia'|'borra', col, a, b, r}   coordenadas relativas al recorte
  trazo(dest, t, img, s) {
    const u = p => [(p[0] - s.rec[0]) / s.rec[2], (p[1] - s.rec[1]) / s.rec[3]];
    this.pasar('pincel', dest, { img: img || this.vacia, a: u(t.a), b: u(t.b), r: t.r / s.rec[2], asp: s.rec[3] / s.rec[2], modo: t.modo === 'foco' ? 1 : 0, col: t.col || [0, 0, 0] }, t.modo === 'borra' ? 'borra' : 'pincel');
  }

  leer(o, x = 0, y = 0, w = o.w, h = o.h) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
    const flot = o.tipo !== 'rgba8', a = flot ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, flot ? gl.FLOAT : gl.UNSIGNED_BYTE, flot ? a : new Uint8Array(a.buffer)); return a;
  }
}
