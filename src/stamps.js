// Draws every mark on the mountain in one go on the graphics card: dust, rings,
// blooms and characters. Characters are written once into textures and stamped
// from there. Two sheets hold all of them, small and medium; larger ones are
// written when first needed, a few each frame, into slots that get reused.

const SIDE = 4096, FLOATS = 12, SPEND = 4;               // SPEND: ms a frame for writing large characters
const LARGE = [160, 320, 640, 1280];
const DUST = 0, RING = 1, BLOOM = 2, GLYPH = 3;

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 box;      // centre, half size, kind
layout(location=2) in vec4 ink;      // colour and alpha
layout(location=3) in vec4 from;     // glyph: corner and size in its sheet, which sheet; ring: line width
uniform vec2 view; uniform float dpr;
out vec2 at; out vec2 uv; flat out vec4 colour; flat out vec4 how;
void main() {
  float half_ = box.z + (box.w > 2.5 ? 0. : box.w > .5 && box.w < 1.5 ? from.x : 0.) + (box.w > 2.5 ? 0. : 1. / dpr);
  at = corner * half_;
  uv = from.xy + (corner * .5 + .5) * from.z;
  colour = ink; how = vec4(box.z, box.w, from.x, from.w);
  vec2 p = (box.xy + at) / view * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; in vec2 uv; flat in vec4 colour; flat in vec4 how;
uniform sampler2D sheets[6]; uniform float dpr;
out vec4 result;
void main() {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float a, size = how.x;
  if (how.y < .5) { vec2 k = clamp((size - abs(at)) * dpr + .5, 0., 1.); a = k.x * k.y; }
  else if (how.y < 1.5) a = clamp((how.z * .5 - abs(length(at) - size)) * dpr + .5, 0., 1.);
  else if (how.y < 2.5) a = max(0., 1. - length(at) / size);
  else {
    int s = int(how.w + .5);
    if (s == 0) a = textureGrad(sheets[0], uv, dx, dy).r;
    else if (s == 1) a = textureGrad(sheets[1], uv, dx, dy).r;
    else if (s == 2) a = textureGrad(sheets[2], uv, dx, dy).r;
    else if (s == 3) a = textureGrad(sheets[3], uv, dx, dy).r;
    else if (s == 4) a = textureGrad(sheets[4], uv, dx, dy).r;
    else a = textureGrad(sheets[5], uv, dx, dy).r;
  }
  a *= colour.a;
  result = vec4(colour.rgb * a, a);
}`;

export class Stamps {
  constructor(canvas, onReady) {
    this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!this.gl) throw new Error('WebGL 2 is not available');
    this.data = new Float32Array(4096 * FLOATS); this.count = 0;
    this.pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    this.setup();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); this.write(this.texts, this.family); onReady(); });
  }

  setup() {
    const { gl } = this, program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(program); gl.useProgram(program);
    this.view = gl.getUniformLocation(program, 'view'); this.ratio = gl.getUniformLocation(program, 'dpr');
    gl.uniform1iv(gl.getUniformLocation(program, 'sheets'), [0, 1, 2, 3, 4, 5]);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (const i of [1, 2, 3]) {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, (i - 1) * 16); gl.vertexAttribDivisor(i, 1);
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.textures = Array.from({ length: 6 }, (_, i) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, i < 2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      return t;
    });
  }

  letter(x, text, cell, left, top) {
    x.font = `${cell < 40 ? 700 : 500} ${cell * .86}px ${this.family}`;
    x.fillText(text, left + cell * .5, top + cell * .54);
  }

  ground(x, w, h) {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  }

  // Everything starts again when the script changes.
  write(texts, family) {
    const { gl } = this, across = Math.ceil(Math.sqrt(texts.length));
    this.texts = texts; this.family = family; this.across = across;
    [26, 80].forEach((cell, i) => {
      const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
      c.width = c.height = across * cell;
      this.ground(x, c.width, c.height);
      texts.forEach((t, k) => this.letter(x, t, cell, k % across * cell, Math.floor(k / across) * cell));
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
    this.large = LARGE.map((cell, i) => ({ cell, unit: i + 2, across: Math.floor(SIDE / cell), slots: new Map(), made: false }));
  }

  begin(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr; this.count = 0; this.frame = (this.frame || 0) + 1;
    this.spent = 0; this.waiting = false;
  }

  // Finds the large copy of a character that is wide enough, writing it if there is
  // time. Call for the nearest first. Null means the medium sheet will have to do.
  prepare(i, wide) {
    if (wide <= 88) return null;
    let k = LARGE.findIndex(cell => cell * 1.1 >= wide);
    if (k < 0) k = LARGE.length - 1;
    const sheet = this.large[k], held = sheet.slots.get(i);
    if (held) { held.used = this.frame; return held; }
    if (this.spent < SPEND) {
      const slot = this.slot(sheet);
      if (slot) {
        const from = performance.now(), { gl, pen } = this, { cell } = sheet, c = pen.canvas;
        if (!sheet.made) { gl.activeTexture(gl.TEXTURE0 + sheet.unit); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, SIDE, SIDE); sheet.made = true; }
        if (c.width !== cell) c.width = c.height = cell;
        this.ground(pen, cell, cell); this.letter(pen, this.texts[i], cell, 0, 0);
        gl.activeTexture(gl.TEXTURE0 + sheet.unit);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, slot.x, slot.y, gl.RED, gl.UNSIGNED_BYTE, c);
        slot.used = this.frame; sheet.slots.set(i, slot);
        this.spent += performance.now() - from;
        return slot;
      }
    } else this.waiting = true;
    for (let j = LARGE.length - 1; j >= 0; j--) { const other = this.large[j].slots.get(i); if (other) { other.used = this.frame; return other; } }
    return null;
  }

  slot(sheet) {
    const n = sheet.slots.size, { across, cell, unit } = sheet;
    if (n < across * across) return { x: n % across * cell, y: Math.floor(n / across) * cell, cell, unit, used: 0 };
    let old = null, when = this.frame;
    for (const [i, s] of sheet.slots) if (s.used < when) { when = s.used; old = i; }
    if (old === null) return null;                       // all of them are on screen
    const s = sheet.slots.get(old); sheet.slots.delete(old);
    return s;
  }

  push(x, y, half, kind, n, alpha, a = 0, b = 0, c = 0, d = 0) {
    if (this.count * FLOATS === this.data.length) { const more = new Float32Array(this.data.length * 2); more.set(this.data); this.data = more; }
    const o = this.count++ * FLOATS, f = this.data, { rgb, tint } = n;
    f[o] = x; f[o + 1] = y; f[o + 2] = half; f[o + 3] = kind;
    f[o + 4] = (246 + (rgb[0] - 246) * tint) / 255; f[o + 5] = (246 + (rgb[1] - 246) * tint) / 255; f[o + 6] = (248 + (rgb[2] - 248) * tint) / 255; f[o + 7] = alpha;
    f[o + 8] = a; f[o + 9] = b; f[o + 10] = c; f[o + 11] = d;
  }

  dust(x, y, r, n, alpha) { this.push(x, y, r, DUST, n, alpha); }
  ring(x, y, r, width, n, alpha) { this.push(x, y, r, RING, n, alpha, width); }
  bloom(x, y, r, n, alpha) { this.push(x, y, r, BLOOM, n, alpha); }
  glyph(x, y, wide, n, alpha, large) {
    if (large) return this.push(x, y, wide / 2, GLYPH, n, alpha, large.x / SIDE, large.y / SIDE, large.cell / SIDE, large.unit);
    const k = 1 / this.across;
    this.push(x, y, wide / 2, GLYPH, n, alpha, n.i % this.across * k, Math.floor(n.i / this.across) * k, k, wide * this.dpr > 32 ? 1 : 0);
  }

  end() {
    const { gl } = this;
    if (this.lost) return;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.count) return;
    gl.uniform2f(this.view, this.w, this.h); gl.uniform1f(this.ratio, this.dpr);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * FLOATS), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
  }
}
