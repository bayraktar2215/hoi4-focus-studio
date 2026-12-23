/* The map of states. The page loads this file twice, when the map is first opened:
   - as a worker, which unpacks the picture of the provinces, finds out which point belongs to which state,
     places the names of the countries, and paints where the graphics card cannot be used;
   - as a script, for MapPainter, which lets the graphics card draw. Its picture is made anew for every view,
     so borders are smooth at any size, and a state that changes hands costs one small number.

   A point is a number: 0 water, 1 to n a state, n + 1 land without a state. 32768 is added where a point beside
   it is another one. */
(function (root) {
  'use strict';
  const MIXED = 0x8000, STATE = 0x7fff, ROW = 256, SHORE = 4, KINDS = 24;

  /* ------------------------------------------------------------------ the graphics card */

  const CORNERS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;
  const SHARED = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
uniform usampler2D cells; uniform sampler2D look, shore, whole;
uniform vec2 size;
out vec4 color;
const vec3 DARK = vec3(.035, .043, .055);
uint at(ivec2 c) { return texelFetch(cells, clamp(c, ivec2(0), ivec2(size) - 1), 0).r; }
vec4 row(uint s, int part) { return texelFetch(look, ivec2(int(s % ${ROW}u), int(s / ${ROW}u) * 2 + part), 0); }
vec3 ground(uint s, vec2 p) { return s == 0u ? mix(vec3(.098, .141, .188), vec3(.196, .286, .353), smoothstep(.0, .62, texture(shore, p / size).r)) : row(s, 0).rgb; }
bool foreign(uint a, uint b) { return row(a, 1).xy != row(b, 1).xy; }
`;
  // The whole map at one point for each of its own, for views from far away.
  const FAR = `${SHARED}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uint s = at(c) & ${STATE}u, r = at(c + ivec2(1, 0)) & ${STATE}u, d = at(c + ivec2(0, 1)) & ${STATE}u;
  vec3 g = ground(s, gl_FragCoord.xy);
  color = vec4(r == s && d == s ? g : mix(g, DARK, foreign(s, r) || foreign(s, d) ? .72 : .2), 1.);
}`;
  // Of the nine points around, each state gets the weight of its own. The heaviest one wins, which rounds the
  // steps of the picture off, and the lead over the second tells how far away the border is.
  const NEAR = `${SHARED}
uniform vec4 view;  // left and top, points of the map for each pixel, height in pixels
uniform vec2 line;  // half the width of the lines between states and between countries
uniform uint pick, over; uniform bool far;
void main() {
  vec2 p = view.xy + vec2(gl_FragCoord.x, view.w - gl_FragCoord.y) * view.z;
  if (any(lessThan(p, vec2(0.))) || any(greaterThanEqual(p, size))) { color = vec4(.071, .102, .137, 1.); return; }
  ivec2 c = ivec2(p);
  uint v = at(c), a = v & ${STATE}u, b = a;
  vec3 g;
  float d = 1e3;
  if (far) g = texture(whole, p / size).rgb;
  else {
    if (v >= ${MIXED}u) {
      vec2 t = fract(p) - .5, l = .5 - t, r = .5 + t;
      vec3 x = vec3(.5 * l.x * l.x, .75 - t.x * t.x, .5 * r.x * r.x), y = vec3(.5 * l.y * l.y, .75 - t.y * t.y, .5 * r.y * r.y);
      uint s[9]; float w[9];
      for (int i = 0; i < 9; i++) { s[i] = at(c + ivec2(i % 3 - 1, i / 3 - 1)) & ${STATE}u; w[i] = x[i % 3] * y[i / 3]; }
      float first = -1., second = -1.;
      for (int i = 0; i < 9; i++) {
        float sum = 0.;
        for (int j = 0; j < 9; j++) if (s[j] == s[i]) sum += w[j];
        if (first < 0. || (s[i] != a && sum > first)) { if (first >= 0.) { second = first; b = a; } first = sum; a = s[i]; }
        else if (s[i] != a && sum > second) { second = sum; b = s[i]; }
      }
      if (second >= 0.) d = (first - second) / 1.5 / view.z;
    }
    g = ground(a, p);
  }
  if (over != 0u && a == over) g = mix(g, vec3(1.), .1);
  if (d < 50.) {
    bool chosen = pick != 0u && (a == pick || b == pick), other = foreign(a, b);
    float half_ = chosen ? line.y * 1.35 : other ? line.y : line.x;
    g = mix(chosen ? vec3(1., .96, .82) : mix(g, DARK, other ? .76 : .3), g, smoothstep(half_ - .6, half_ + .6, d));
  }
  color = vec4(g, 1.);
}`;

  class MapPainter {
    // Without a graphics card (a virtual machine, a blocked driver) this throws, and the worker paints.
    constructor(canvas) {
      const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: !MapPainter.anyDriver });
      if (!gl) throw new Error('no WebGL 2');
      // Some browsers let the processor play the graphics card and do not say so: the worker is faster then.
      const about = gl.getExtension('WEBGL_debug_renderer_info'), name = about ? String(gl.getParameter(about.UNMASKED_RENDERER_WEBGL)) : '';
      if (!MapPainter.anyDriver && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) throw new Error('no graphics card');
      this.canvas = canvas;
      this.far = this.program(FAR);
      this.near = this.program(NEAR);
      gl.bindVertexArray(gl.createVertexArray());
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    }
    get lost() { return this.gl.isContextLost(); }
    program(source) {
      const { gl } = this, program = gl.createProgram();
      for (const [kind, text] of [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, source]]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);  // the driver works on it while the picture is on its way
      return { program, at: null };
    }
    use(p) {
      const { gl } = this;
      if (!p.at) {
        if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p.program) || gl.getShaderInfoLog(gl.getAttachedShaders(p.program)[1]) || 'shader');
        p.at = {};
        for (let i = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(p.program, i); p.at[name] = gl.getUniformLocation(p.program, name); }
        gl.useProgram(p.program);
        ['cells', 'look', 'shore', 'whole'].forEach((name, unit) => gl.uniform1i(p.at[name] || null, unit));
        gl.uniform2f(p.at.size, this.w, this.h);
      } else gl.useProgram(p.program);
      return p.at;
    }
    texture(unit, near, inside, w, h, format, type, data) {
      const { gl } = this, t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, format, type, data);
      return t;
    }
    load({ w, h, n, cells, shore }) {
      const { gl } = this;
      if (Math.max(w, h) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('map too large');
      for (const t of this.textures || []) gl.deleteTexture(t);
      this.w = w; this.h = h;
      this.far.at = this.near.at = null;
      this.rows = Math.floor((n + 1) / ROW) + 1;
      this.looks = new Uint8Array(ROW * this.rows * 2 * 4);
      this.textures = [
        this.texture(0, true, gl.R16UI, w, h, gl.RED_INTEGER, gl.UNSIGNED_SHORT, cells),
        this.texture(1, true, gl.RGBA8, ROW, this.rows * 2, gl.RGBA, gl.UNSIGNED_BYTE, this.looks),
        this.texture(2, false, gl.R8, Math.floor(w / SHORE), Math.floor(h / SHORE), gl.RED, gl.UNSIGNED_BYTE, shore),
      ];
      this.whole = null;
    }
    // The colour and the owner of every state.
    look(fill, own) {
      const { gl, looks, rows } = this, colours = new Uint8Array(fill.buffer, fill.byteOffset, fill.length * 4);
      for (let r = 0; r < rows; r++) looks.set(colours.subarray(r * ROW * 4, (r + 1) * ROW * 4), r * 2 * ROW * 4);
      for (let s = 0; s < own.length; s++) { const i = ((Math.floor(s / ROW) * 2 + 1) * ROW + s % ROW) * 4; looks[i] = own[s] & 255; looks[i + 1] = own[s] >> 8; }
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows * 2, gl.RGBA, gl.UNSIGNED_BYTE, looks);
      this.stale = true;
    }
    paintFar() {
      const { gl, w, h } = this;
      if (!this.whole) {
        this.whole = this.texture(3, false, gl.RGBA8, w, h, gl.RGBA, gl.UNSIGNED_BYTE, null);
        this.textures.push(this.whole);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        this.frame = this.frame || gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.whole, 0);
      }
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, null);  // it cannot be read and written at once
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
      gl.viewport(0, 0, w, h);
      this.use(this.far);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, this.whole);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.stale = false;
    }
    // `scale`: pixels for each point of the map.
    draw({ x, y, scale, dpr, pick, over }) {
      const { gl, canvas } = this, far = scale < 1.3;
      if (far && this.stale !== false) this.paintFar();
      gl.viewport(0, 0, canvas.width, canvas.height);
      const at = this.use(this.near);
      gl.uniform4f(at.view, x, y, 1 / scale, canvas.height);
      gl.uniform2f(at.line, 0.42 * dpr, 0.85 * dpr);
      gl.uniform1ui(at.pick, pick);
      gl.uniform1ui(at.over, over);
      gl.uniform1i(at.far, far ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  if (typeof document !== 'undefined') { root.MapPainter = MapPainter; return; }

  /* ------------------------------------------------------------------ the worker */

  let map = null, newest = 0, paint = null, fine = null;
  const pause = () => new Promise(done => setTimeout(done));

  async function unpack(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status === 404 ? 'picture' : `HTTP ${res.status}`);
    return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }

  async function read({ url, states, towns }) {
    const file = await unpack(url), head = new DataView(file.buffer), w = head.getUint32(0, true), h = head.getUint32(4, true), listed = head.getUint32(8, true), n = states.length, WASTE = n + 1;
    if (n >= STATE) throw new Error('states');
    const place = new Map(), town = new Map(towns.map(([p], i) => [String(p), i]));
    states.forEach(([, provinces], i) => { for (const p of provinces.split(' ')) if (p) place.set(p, i + 1); });
    // The colour of a province -> its state, its town if it has one, its terrain, and whether it is the sea.
    const known = new Map(), terrains = [], coast = new Uint8Array(n + 2);
    for (const line of new TextDecoder('latin1').decode(file.subarray(12, 12 + listed)).split('\n')) {
      const c = line.split(';'), r = parseInt(c[1], 10), g = parseInt(c[2], 10), b = parseInt(c[3], 10);
      if (c.length < 5 || !(r >= 0 && g >= 0 && b >= 0)) continue;
      const state = place.get(c[0]) || (c[4].trim() === 'land' && c[0] !== '0' ? WASTE : 0), t = town.get(c[0]);
      const land = (c[6] || '').trim();
      let kind = terrains.indexOf(land);
      if (kind < 0 && terrains.length < KINDS) kind = terrains.push(land) - 1;
      if (state && (c[5] || '').trim() === 'true') coast[state] = 1;
      known.set(r << 16 | g << 8 | b, { state, town: t === undefined ? -1 : t, kind: Math.max(0, kind), sea: c[4].trim() === 'sea' });
    }
    const rows = file.subarray(12 + listed), wide = w * 3;
    for (let i = wide; i < rows.length; i++) rows[i] ^= rows[i - wide];
    const cells = new Uint16Array(w * h), size = n + 2;
    const x0 = new Uint16Array(size).fill(w), y0 = new Uint16Array(size).fill(h), x1 = new Uint16Array(size), y1 = new Uint16Array(size), area = new Float64Array(size), sx = new Float64Array(size), sy = new Float64Array(size);
    const tn = new Float64Array(towns.length), tx = new Float64Array(towns.length), ty = new Float64Array(towns.length), nothing = { state: 0, town: -1, kind: 0, sea: false }, spread = new Float64Array(size * KINDS);
    for (let y = 0; y < h; y++) {
      const blue = y * wide, green = blue + w, red = green + w, line = y * w;
      let beside = 0, wet = false;  // what lies to the left
      for (let x = 0; x < w;) {  // from one change of colour to the next
        const from = x, b = rows[blue + x], g = rows[green + x], r = rows[red + x];
        do x++; while (x < w && rows[green + x] === g && rows[blue + x] === b && rows[red + x] === r);
        const { state, town: t, kind, sea } = known.get(r << 16 | g << 8 | b) || nothing, long = x - from, middle = (from + x - 1) / 2 * long;
        if (t >= 0) { tn[t] += long; tx[t] += middle; ty[t] += y * long; }
        if (state ? wet : sea && beside) coast[state || beside] = 1;
        beside = state; wet = sea;
        if (!state) continue;
        spread[state * KINDS + kind] += long;
        cells.fill(state, line + from, line + x);
        area[state] += long; sx[state] += middle; sy[state] += y * long;
        if (from < x0[state]) x0[state] = from;
        if (x - 1 > x1[state]) x1[state] = x - 1;
        if (y < y0[state]) y0[state] = y;
        y1[state] = y;
      }
    }
    // Where a name goes: the middle, or the point of the state nearest to it.
    const cx = new Uint16Array(size), cy = new Uint16Array(size);
    for (let s = 1; s <= n; s++) {
      if (!area[s]) continue;
      const mx = cx[s] = Math.round(sx[s] / area[s]), my = cy[s] = Math.round(sy[s] / area[s]);
      if (cells[my * w + mx] === s) continue;
      let best = Infinity;
      for (let y = y0[s]; y <= y1[s]; y++) for (let x = x0[s]; x <= x1[s]; x++) {
        const d = (x - mx) ** 2 + (y - my) ** 2;
        if (d < best && cells[y * w + x] === s) { best = d; cx[s] = x; cy[s] = y; }
      }
    }
    const shore = shores(cells, w, h), near = new Set(), mixed = new Uint8Array(w * h);
    let last = 0;
    const meet = (a, b) => { if (!a || !b || a === WASTE || b === WASTE) return; const pair = a < b ? a * 65536 + b : b * 65536 + a; if (pair !== last) near.add(last = pair); };
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const c = cells[i];
        if (x + 1 < w && cells[i + 1] !== c) {
          meet(c, cells[i + 1]);
          mixed[i] = mixed[i + 1] = 1;
          if (y) mixed[i - w] = mixed[i - w + 1] = 1;
          if (y + 1 < h) mixed[i + w] = mixed[i + w + 1] = 1;
        }
        if (y + 1 < h && cells[i + w] !== c) {
          meet(c, cells[i + w]);
          mixed[i] = mixed[i + w] = 1;
          if (x) mixed[i - 1] = mixed[i + w - 1] = 1;
          if (x + 1 < w) mixed[i + 1] = mixed[i + w + 1] = 1;
        }
      }
    }
    for (let i = 0; i < mixed.length; i++) if (mixed[i]) cells[i] |= MIXED;
    paint = fine = null;  // they belong to the map before
    newest = 0;
    map = { w, h, n, cells, x0, y0, x1, y1, area, cx, cy, near: [...near].map(p => [Math.floor(p / 65536), p % 65536]) };
    // For the war: which states touch, the terrain of most of a state, and whether it has a coast.
    const terrain = [];
    for (let s = 1; s <= n; s++) { let best = 0; for (let k = 1; k < terrains.length; k++) if (spread[s * KINDS + k] > spread[s * KINDS + best]) best = k; terrain.push(terrains[best] || ''); }
    const copy = cells.slice(), found = towns.map((_, i) => (tn[i] ? [tx[i] / tn[i] + 0.5, ty[i] / tn[i] + 0.5] : null));
    return [{ w, h, n, cells: copy, shore, x0, y0, x1, y1, area, cx, cy, towns: found, near: Uint16Array.from(map.near.flat()), coast, terrain }, [copy.buffer, shore.buffer]];
  }

  // How near the coast is, for the colour of the water: land at a quarter of the size, washed out.
  function shores(cells, w, h) {
    const W = Math.floor(w / SHORE), H = Math.floor(h / SHORE);
    let a = new Float32Array(W * H), b = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = cells[(y * SHORE + 1) * w + x * SHORE + 1] ? 255 : 0;
    const wash = (from, to, lines, step, long, next, R = 3) => {
      for (let l = 0; l < lines; l++) {
        let sum = 0;
        const o = l * step, at = (i) => from[o + Math.max(0, Math.min(long - 1, i)) * next];
        for (let i = -R; i <= R; i++) sum += at(i);
        for (let i = 0; i < long; i++) { to[o + i * next] = sum / (2 * R + 1); sum += at(i + R + 1) - at(i - R); }
      }
    };
    for (let i = 0; i < 2; i++) { wash(a, b, H, W, W, 1); wash(b, a, W, 1, H, W); }
    return Uint8Array.from(a);
  }

  /* A name goes on the largest connected part of its country, on the line where most of it fits.
     `own`: the number of the owner of each state, 1 for none. `long`: width of each name for a height of 1. */
  function names({ own, long }) {
    const { w, h, n, cells, near, area, cx, cy } = map, root = Int32Array.from({ length: n + 2 }, (_, i) => i), top = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, sizes = new Float64Array(n + 2), best = new Map(), STEP = 3;
    for (const [a, b] of near) if (own[a] === own[b]) root[top(a)] = top(b);
    for (let i = 1; i <= n; i++) if (own[i] > 1) sizes[root[i] = top(i)] += area[i];
    for (let i = 1; i <= n; i++) if (own[i] > 1 && root[i] === i && sizes[i] && (!best.has(own[i]) || sizes[best.get(own[i])] < sizes[i])) best.set(own[i], i);
    const rows = Math.floor(h / STEP), runs = new Array(n + 2);
    for (const r of best.values()) runs[r] = new Int32Array(rows * 2);
    for (let q = 0; q < rows; q++) {  // the longest stretch of every part on every third line
      for (let x = 0, i = q * STEP * w; x < w;) {
        const c = cells[i] & STATE, part = c && c <= n ? root[c] : -1, from = x;
        let gap = 0;
        while (x < w) {  // a lake does not cut a name in two
          const d = cells[i] & STATE;
          if (d === c || (d && d <= n && root[d] === part)) gap = 0; else if (d || part < 0 || ++gap > 5) break;
          i++; x++;
        }
        if (gap) { i -= gap - 1; x -= gap - 1; if (gap > 5) gap = 0; }
        const run = part < 0 ? null : runs[part];
        if (run && x - from > run[q * 2 + 1] - run[q * 2]) { run[q * 2] = from; run[q * 2 + 1] = x - gap; }
      }
    }
    const out = [];
    for (const [no, part] of best) {
      const run = runs[part], wide1 = Math.max(1.5, long[no] || 1.5);
      let room = 0, x = cx[part], y = cy[part];
      for (let q = 0; q < rows; q++) {
        let a = run[q * 2], b = run[q * 2 + 1];
        if (b - a <= room) continue;
        for (let d = 0; b - a > room; d++) {  // line by line further up and down: a taller name is wider too
          const wide = Math.min(b - a, (2 * d + 1) * STEP * wide1);
          if (wide > room) { room = wide; x = (a + b) / 2; y = q * STEP; }
          if (q - d < 1 || q + d + 1 >= rows) break;
          a = Math.max(a, run[(q - d - 1) * 2], run[(q + d + 1) * 2]);
          b = Math.min(b, run[(q - d - 1) * 2 + 1], run[(q + d + 1) * 2 + 1]);
        }
      }
      out.push({ no, x, y, room: room * 0.86 });
    }
    return [out.sort((a, b) => b.room - a.room), []];
  }

  /* ----- painting without a graphics card */

  const WATER = 0xff41301f, dark = (c, t) => { const f = (s, d) => Math.round((c >> s & 255) * (1 - t) + d * t) << s; return (0xff000000 | f(0, 9) | f(8, 11) | f(16, 14)) >>> 0; };
  function dress({ fill, own }) {
    const { w, h, n, cells, x0, y0, x1, y1, area } = map, first = !paint;
    if (first) { const image = new ImageData(w, h); paint = { image, pixels: new Uint32Array(image.data.buffer), rim: new Uint32Array(n + 2), edge: new Uint32Array(n + 2) }; }
    const { pixels, rim, edge } = paint, changed = [];
    fill[0] = WATER;
    for (let s = 0; s < n + 2; s++) if (first || paint.fill[s] !== fill[s] || paint.own[s] !== own[s]) { changed.push(s); rim[s] = s ? dark(fill[s], 0.22) : WATER; edge[s] = s ? dark(fill[s], 0.74) : WATER; }
    paint.fill = fill; paint.own = own;
    const part = (a, b, c, d) => {
      for (let y = b; y < d; y++) for (let x = a, i = y * w + a; x < c; x++, i++) {
        const v = cells[i], s = v & STATE;
        if (v < MIXED) { pixels[i] = fill[s]; continue; }
        const r = x + 1 < w ? cells[i + 1] & STATE : s, u = y + 1 < h ? cells[i + w] & STATE : s;
        pixels[i] = r === s && u === s ? fill[s] : own[r] !== own[s] || own[u] !== own[s] ? edge[s] : rim[s];
      }
    };
    const box = (s) => [Math.max(0, x0[s] - 1), Math.max(0, y0[s] - 1), Math.min(w, x1[s] + 2), Math.min(h, y1[s] + 2)];
    if (first || changed.some(s => !s || s > n) || changed.reduce((sum, s) => { const [a, b, c, d] = box(s); return sum + (area[s] ? (c - a) * (d - b) : 0); }, 0) > w * h * 0.6) part(0, 0, w, h);
    else for (const s of changed) if (area[s]) part(...box(s));
  }
  async function base(look) { dress(look); const picture = await createImageBitmap(paint.image); return [{ picture, w: map.w, h: map.h }, [picture]]; }

  // The part in view at the sharpness of the screen, in short steps: a newer view makes this one pointless.
  async function sharp({ no, view }) {
    const { cells, w, h } = map, { x: left, y: above, scale, W, H, wide } = view, step = 1 / scale;
    if (!fine || fine.key !== `${left} ${above} ${scale} ${W} ${H}`) {
      const won = new Uint16Array(W * H), column = new Int32Array(W), across = new Float32Array(W * 3), down = new Float32Array(3), who = new Uint16Array(9), sum = new Float32Array(9);
      const weigh = (t, out, o) => { out[o] = 0.5 * (0.5 - t) ** 2; out[o + 1] = 0.75 - t * t; out[o + 2] = 0.5 * (0.5 + t) ** 2; };
      for (let x = 0; x < W; x++) { const fx = (x + 0.5) * step + left; column[x] = Math.floor(fx); weigh(fx - column[x] - 0.5, across, x * 3); }
      let end = performance.now() + 12;
      for (let y = 0; y < H; y++) {
        if (performance.now() > end) { await pause(); if (no !== newest) return [null, []]; end = performance.now() + 12; }
        const fy = (y + 0.5) * step + above, line = Math.floor(fy), o = y * W;
        if (line < 0 || line >= h) continue;
        weigh(fy - line - 0.5, down, 0);
        for (let x = 0; x < W; x++) {
          const c = column[x], i = line * w + c;
          if (c < 0 || c >= w) continue;
          if (cells[i] < MIXED || !line || line === h - 1 || !c || c === w - 1) { won[o + x] = cells[i] & STATE; continue; }
          let n = 0, best = 0;
          for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
            const s = cells[i + (dy - 1) * w + dx - 1] & STATE, v = down[dy] * across[x * 3 + dx];
            let j = 0;
            while (j < n && who[j] !== s) j++;
            if (j === n) { who[n] = s; sum[n++] = v; } else sum[j] += v;
            if (sum[j] > sum[best]) best = j;
          }
          won[o + x] = who[best];
        }
      }
      const image = new ImageData(W, H);
      fine = { key: `${left} ${above} ${scale} ${W} ${H}`, won, image, pixels: new Uint32Array(image.data.buffer) };
    }
    const { won, pixels } = fine, { fill, own, rim, edge } = paint;
    for (let y = 0, i = 0; y < H; y++) {
      const down = y + wide < H ? W * wide : 0, up = y >= wide ? W * wide : 0;
      for (let x = 0; x < W; x++, i++) {
        const s = won[i], r = x + wide < W ? won[i + wide] : s, d = won[i + down];
        if (r === s && d === s && (!s || (won[i - up] === s && (x < wide || won[i - wide] === s)))) { pixels[i] = fill[s]; continue; }
        const o = own[s], l = x >= wide ? won[i - wide] : s, u = won[i - up];
        pixels[i] = own[r] !== o || own[d] !== o || own[l] !== o || own[u] !== o ? edge[s] : r !== s || d !== s ? rim[s] : fill[s];
      }
    }
    const picture = await createImageBitmap(fine.image);
    return [{ picture, view }, [picture]];
  }

  const JOBS = { read, names, base, sharp };
  root.onmessage = async ({ data }) => {
    if (data.job === 'sharp') newest = data.no;
    if (data.job === 'rest') { newest = 0; fine = null; return; }
    try {
      const [answer, give] = await JOBS[data.job](data);
      root.postMessage({ no: data.no, answer }, give);
    } catch (e) { root.postMessage({ no: data.no, error: e.message || String(e) }); }
  };
})(typeof self !== 'undefined' ? self : this);
