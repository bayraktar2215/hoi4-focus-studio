// The pictures and sounds of the great moments in a game. Everything is drawn and played by this file:
// there is no picture, no recording and nothing of another game in it. app.html loads it when the first moment comes.
(() => {
  'use strict';

  /* ----- drawing: silhouettes in front of a sky */

  const W = 1120, H = 490, INK = '#0b0d10';
  const css = ([r, g, b], a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const BLACK = [8, 9, 11], WHITE = [246, 240, 226];

  function painter(ctx, seed) {
    let s = Math.abs(seed | 0) % 2147483646 + 1;
    const rnd = (from = 0, to = 1) => { s = s * 48271 % 2147483647; return from + (to - from) * s / 2147483647; };
    const shape = (points, colour) => { ctx.beginPath(); points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); if (colour) ctx.fillStyle = colour; ctx.fill(); };
    const box = (x, y, w, h, colour) => { if (colour) ctx.fillStyle = colour; ctx.fillRect(x, y, w, h); };
    const dot = (x, y, r, colour) => { if (colour) ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
    const line = (points, wide, colour) => { ctx.beginPath(); points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineWidth = wide; if (colour) ctx.strokeStyle = colour; ctx.stroke(); };
    const p = {
      rnd, shape, box, dot, line,
      sky(...colours) {
        const g = ctx.createLinearGradient(0, 0, 0, H);
        colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), css(c)));
        box(0, 0, W, H, g);
      },
      glow(x, y, r, colour, a = 1) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, css(colour, a)); g.addColorStop(0.35, css(colour, a * 0.45)); g.addColorStop(1, css(colour, 0));
        ctx.globalCompositeOperation = 'lighter';
        box(x - r, y - r, r * 2, r * 2, g);
        ctx.globalCompositeOperation = 'source-over';
      },
      rays(x, y, colour, a = 0.16, n = 18, turn = 0) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(x, y, 0, x, y, W * 0.8);
        g.addColorStop(0, css(colour, a)); g.addColorStop(1, css(colour, 0));
        for (let i = 0; i < n; i++) { const b = turn + i / n * Math.PI * 2, w = Math.PI / n * 0.95; shape([[x, y], [x + Math.cos(b) * W, y + Math.sin(b) * W], [x + Math.cos(b + w) * W, y + Math.sin(b + w) * W]], g); }
        ctx.restore();
      },
      // A cloud of smoke: soft balls, each lit from below or from one side.
      smoke(x, y, w, h, colour, lit, n = 46) {
        for (let i = 0; i < n; i++) {
          const t = i / n, r = (0.16 + 0.34 * t) * w * rnd(0.7, 1.2), px = x + rnd(-0.5, 0.5) * w * (0.25 + t) + t * w * 0.35, py = y - t * h;
          const g = ctx.createRadialGradient(px - r * 0.2, py + r * 0.35, 0, px, py, r);
          g.addColorStop(0, css(mix(colour, lit, (1 - t) * 0.75), 0.34)); g.addColorStop(0.6, css(colour, 0.24)); g.addColorStop(1, css(colour, 0));
          box(px - r, py - r, r * 2, r * 2, g);
        }
      },
      hills(y, high, colour, step = 9) {
        const a = rnd(0, 9), b = rnd(0, 9), c = rnd(0, 9), top = (x) => y + Math.sin(x / 210 + a) * high * 0.6 + Math.sin(x / 83 + b) * high * 0.28 + Math.sin(x / 31 + c) * high * 0.1, line_ = [];
        for (let x = -step; x <= W + step; x += step) line_.push([x, top(x)]);
        shape([...line_, [W + 9, H + 9], [-9, H + 9]], css(colour));
        return top;
      },
      // Houses side by side. broken: 0 to 1, how many have lost their roof; lit: how many windows are bright.
      city(y, high, colour, { broken = 0, lit = 0, from = -20, to = W + 20, glow = [255, 196, 110] } = {}) {
        for (let x = from; x < to;) {
          const w = rnd(26, 74), h = high * rnd(0.35, 1), t = y - h, ruin = rnd() < broken, c = css(colour);
          if (ruin) {
            const pts = [[x, y]];
            for (let k = 0; k <= 6; k++) pts.push([x + w * k / 6, t + rnd(0, h * 0.55)]);
            shape([...pts, [x + w, y]], c);
          } else {
            box(x, t, w + 1, h, c);
            const roof = rnd();
            if (roof < 0.35) shape([[x - 3, t + 1], [x + w / 2, t - w * 0.42], [x + w + 3, t + 1]], c);
            else if (roof < 0.5) { box(x + w * 0.4, t - h * 0.24, w * 0.2, h * 0.24, c); shape([[x + w * 0.36, t - h * 0.24], [x + w * 0.5, t - h * 0.46], [x + w * 0.64, t - h * 0.24]], c); }
            else if (roof < 0.72) box(x + w * rnd(0.1, 0.7), t - 15, 7, 16, c);
          }
          for (let wy = t + 9; wy < y - 12; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 11) if (rnd() < lit && (!ruin || wy > t + h * 0.5)) box(wx, wy, 4.5, 6.5, css(glow, rnd(0.35, 0.95)));
          x += w + (rnd() < 0.25 ? rnd(3, 16) : 0);
        }
      },
      fire(x, y, size) {
        p.glow(x, y - size * 0.4, size * 2.6, [255, 110, 30], 0.42);
        for (let i = 0; i < 26; i++) {
          const w = size * rnd(0.08, 0.26), h = size * rnd(0.4, 1.35), px = x + rnd(-0.6, 0.6) * size, tone = [[255, 92, 24], [255, 150, 40], [255, 214, 110]][i % 3];
          ctx.fillStyle = css(tone, 0.5);
          ctx.beginPath(); ctx.moveTo(px - w, y); ctx.quadraticCurveTo(px - w * 1.1, y - h * 0.5, px + rnd(-w, w), y - h); ctx.quadraticCurveTo(px + w * 1.2, y - h * 0.4, px + w, y); ctx.fill();
        }
      },
      sparks(n, colour, from = 0, to = H) { for (let i = 0; i < n; i++) dot(rnd(0, W), rnd(from, to), rnd(0.5, 2), css(colour, rnd(0.25, 0.9))); },
      soldier(x, y, h, face = 1, { colour = INK, gun = 'march', flag = null } = {}) {
        const u = h / 100 * face, v = h / 100, q = (list) => shape(list.map(([a, b]) => [x + a * u, y - b * v]), colour);
        q([[-13, 0], [-5, 2], [1, 46], [-10, 46]]); q([[6, 0], [17, 1], [9, 47], [-1, 47]]);                       // legs
        q([[-12, 42], [-13, 74], [-6, 80], [7, 80], [13, 73], [11, 42]]);                                         // coat
        q([[-13, 76], [-23, 72], [-22, 52], [-12, 50]]);                                                          // pack
        ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x + 1.5 * u, y - 87 * v, 7 * v, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + 1 * u, y - 90 * v, 11 * v, 8.5 * v, 0, Math.PI, 0); ctx.fill(); q([[-12, 89], [15, 88], [13, 91.5], [-12, 92]]);  // helmet
        if (flag) { line([[x + 14 * u, y - 40 * v], [x + 22 * u, y - 190 * v]], 2.4 * v, colour); p.flag(x + 22 * u, y - 190 * v, 78 * v, 48 * v, flag, face); q([[8, 74], [18, 62], [16, 56], [6, 66]]); }
        else if (gun === 'aim') { q([[4, 74], [44, 78], [44, 75], [6, 66]]); line([[x + 8 * u, y - 77 * v], [x + 62 * u, y - 80 * v]], 3 * v, colour); }
        else if (gun === 'up') { q([[6, 76], [16, 104], [20, 103], [12, 70]]); line([[x + 4 * u, y - 100 * v], [x + 42 * u, y - 122 * v]], 3 * v, colour); }
        else if (gun === 'march') { line([[x - 4 * u, y - 52 * v], [x - 16 * u, y - 120 * v]], 3 * v, colour); q([[8, 74], [15, 58], [6, 50], [3, 56]]); }
        else q([[8, 76], [22, 96], [26, 94], [13, 68]]);                                                          // a raised arm
      },
      crowd(y, high, colour = INK, arms = 0) {
        for (let x = -10; x < W + 10; x += rnd(9, 17)) {
          const h = high * rnd(0.75, 1.1);
          dot(x, y - h, high * 0.1, colour); shape([[x - high * 0.16, y + 40], [x - high * 0.15, y - h * 0.82], [x + high * 0.15, y - h * 0.82], [x + high * 0.16, y + 40]], colour);
          if (rnd() < arms) line([[x + high * 0.1, y - h * 0.8], [x + high * rnd(0.12, 0.3), y - h * 1.35]], high * 0.07, colour);
        }
      },
      tank(x, y, w, face = 1, colour = INK) {
        const u = w / 100 * face, v = w / 100, q = (list) => shape(list.map(([a, b]) => [x + a * u, y - b * v]), colour);
        q([[-50, 12], [-44, 22], [40, 22], [52, 13], [44, 2], [-42, 2]]); q([[-40, 21], [-34, 31], [30, 31], [44, 21]]); q([[-20, 30], [-15, 44], [14, 44], [22, 38], [22, 30]]);
        q([[18, 39], [70, 42], [70, 38.6], [18, 35]]); q([[66, 43.4], [74, 43.6], [74, 37.4], [66, 37.4]]); q([[-9, 43], [-8, 49], [4, 49], [5, 43]]);
        for (let i = 0; i < 6; i++) { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x + (-35 + i * 14.5) * u, y - 8 * v, 7.6 * v, 0, 7); ctx.fill(); }
        line([[x - 14 * u, y - 44 * v], [x - 22 * u, y - 78 * v]], 0.8 * v, colour);
      },
      bomber(x, y, w, colour = INK, turn = 0) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(w / 100, w / 100); ctx.fillStyle = colour;
        shape([[-50, 3], [-48, -1], [-8, -5], [8, -5], [48, -1], [50, 3], [8, 6], [-8, 6]]); shape([[-3.4, -17], [0, -22], [3.4, -17], [3.8, 14], [1.6, 32], [-1.6, 32], [-3.8, 14]]); shape([[-14, 30], [0, 25], [14, 30], [13, 33], [-13, 33]]);
        for (const e of [-30, -16, 16, 30]) shape([[e - 2.2, 2], [e - 1.8, -9], [e + 1.8, -9], [e + 2.2, 2]]);
        ctx.restore();
      },
      // A flag in the wind, from its pole to the right (face 1) or left: the colour of the country with a band of a lighter tone.
      flag(x, y, w, h, colour, face = 1, wind = 1) {
        const n = 40, phase = rnd(0, 6), top = (t) => Math.sin(t * 5.2 + phase) * h * 0.09 * wind * (0.25 + t) + t * h * 0.05;
        for (let i = 0; i < n; i++) {
          const t = i / n, x0 = x + face * w * t, x1 = x + face * w * (i + 1.25) / n, a = top(t), b = top((i + 1) / n), light = Math.cos(t * 5.2 + phase) * 0.2 * wind;
          const tone = (c) => css(mix(c, light > 0 ? WHITE : BLACK, Math.abs(light) + (light < 0 ? 0.08 : 0)));
          shape([[x0, y + a], [x1, y + b], [x1, y + b + h], [x0, y + a + h]], tone(colour));
          shape([[x0, y + a + h * 0.4], [x1, y + b + h * 0.4], [x1, y + b + h * 0.6], [x0, y + a + h * 0.6]], tone(mix(colour, WHITE, 0.55)));
        }
      },
      pole(x, y, high, colour, face = 1, size = 1, ink = INK) { box(x - 2.5 * size, y - high, 5 * size, high, ink); dot(x, y - high, 5 * size, ink); p.flag(x + 2 * face, y - high + 8 * size, 118 * size, 72 * size, colour, face); },
      // A house of state: steps, columns, a gable and a dome.
      house(x, y, w, colour = INK) {
        const u = w / 100, q = (list) => shape(list.map(([a, b]) => [x + a * u, y - b * u]), colour);
        q([[-56, 0], [-52, 4], [52, 4], [56, 0]]); q([[-50, 4], [-47, 8], [47, 8], [50, 4]]); q([[-46, 30], [-46, 37], [46, 37], [46, 30]]); q([[-24, 37], [0, 49], [24, 37]]);
        for (let i = 0; i < 12; i++) q([[-44 + i * 7.7, 7], [-44 + i * 7.7, 31], [-40.4 + i * 7.7, 31], [-40.4 + i * 7.7, 7]]);
        q([[-44, 8], [-44, 31], [-38, 31], [-38, 8]]); q([[38, 8], [38, 31], [44, 31], [44, 8]]);
        q([[-14, 44], [-14, 54], [14, 54], [14, 44]]); ctx.fillStyle = colour; ctx.beginPath(); ctx.ellipse(x, y - 54 * u, 13 * u, 14 * u, 0, Math.PI, 0); ctx.fill(); q([[-1.4, 66], [-1.4, 74], [1.4, 74], [1.4, 66]]);
        return y - 74 * u;
      },
      // A rifle in the ground with a helmet on it: somebody lies here.
      grave(x, y, h, colour = INK) { line([[x, y], [x + h * 0.05, y - h]], h * 0.045, colour); shape([[x - h * 0.03, y - h * 0.1], [x + h * 0.09, y - h * 0.1], [x + h * 0.08, y - h * 0.42], [x, y - h * 0.42]], colour); ctx.beginPath(); ctx.ellipse(x + h * 0.05, y - h * 0.94, h * 0.17, h * 0.15, 0.06, Math.PI, 0); ctx.fill(); box(x - h * 0.15, y - h * 0.955, h * 0.4, h * 0.03, colour); },
      cross(x, y, h, colour) { box(x - h * 0.055, y - h, h * 0.11, h, colour); box(x - h * 0.3, y - h * 0.74, h * 0.6, h * 0.11, colour); },
      birds(n, x, y, spread, colour = INK) { for (let i = 0; i < n; i++) { const px = x + rnd(-1, 1) * spread, py = y + rnd(-0.4, 0.4) * spread, w = rnd(7, 17); ctx.lineWidth = 2; ctx.strokeStyle = colour; ctx.beginPath(); ctx.moveTo(px - w, py - w * 0.35); ctx.quadraticCurveTo(px - w * 0.4, py - w * 0.55, px, py); ctx.quadraticCurveTo(px + w * 0.4, py - w * 0.55, px + w, py - w * 0.35); ctx.stroke(); } },
      beam(x, y, turn, wide, a = 0.16, colour = [226, 232, 214]) {
        const long = 700, g = ctx.createLinearGradient(x, y, x + Math.cos(turn) * long, y + Math.sin(turn) * long);
        g.addColorStop(0, css(colour, a)); g.addColorStop(1, css(colour, 0));
        ctx.globalCompositeOperation = 'lighter'; shape([[x, y], [x + Math.cos(turn - wide) * long, y + Math.sin(turn - wide) * long], [x + Math.cos(turn + wide) * long, y + Math.sin(turn + wide) * long]], g); ctx.globalCompositeOperation = 'source-over';
      },
      globe(x, y, r, colour, ink) {
        const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.5, r * 0.1, x, y, r);
        g.addColorStop(0, css(mix(colour, WHITE, 0.3))); g.addColorStop(0.7, css(colour)); g.addColorStop(1, css(mix(colour, BLACK, 0.65)));
        dot(x, y, r, g);
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip(); ctx.strokeStyle = ink; ctx.lineWidth = 1.6;
        for (const t of [0.22, 0.55, 0.85]) { ctx.beginPath(); ctx.ellipse(x, y, r * t, r, 0.25, 0, 7); ctx.stroke(); }
        for (const t of [-0.66, -0.33, 0, 0.33, 0.66]) { ctx.beginPath(); ctx.ellipse(x + t * r * 0.25, y + t * r, r * Math.sqrt(1 - t * t), r * 0.13, 0.25, 0, 7); ctx.stroke(); }
        ctx.restore();
      },
    };
    return p;
  }

  // One scene for each kind of moment. a, b: the colours of the two countries; g: that of the new government.
  const SCENES = {
    war(p, { a, b }) {
      p.sky([28, 22, 34], [104, 40, 34], [226, 112, 48], [252, 190, 96]);
      p.glow(560, 372, 420, [255, 170, 70], 0.55);
      for (const [x, h] of [[210, 300], [470, 230], [760, 330], [960, 250]]) p.smoke(x, 372, 74, h, [34, 26, 30], [214, 96, 44]);
      p.hills(366, 26, [70, 34, 32]); p.city(386, 58, [40, 24, 26], { broken: 0.6, from: 330, to: 800 });
      p.fire(540, 384, 20); p.fire(690, 386, 15);
      p.hills(408, 22, [26, 18, 20]);
      p.pole(118, 430, 250, a, 1, 1.15); p.pole(1002, 430, 250, b, -1, 1.15);
      p.hills(442, 14, BLACK);
      p.tank(300, 446, 170, 1); p.tank(842, 446, 170, -1);
      for (let i = 0; i < 5; i++) { p.soldier(30 + i * 44, 474 + (i % 2) * 8, 104, 1, { gun: i % 2 ? 'aim' : 'march' }); p.soldier(1090 - i * 44, 474 + (i % 2) * 8, 104, -1, { gun: i % 2 ? 'aim' : 'march' }); }
      p.sparks(90, [255, 186, 96], 60, 400);
    },
    world(p, { a, b }) {
      p.sky([10, 14, 24], [28, 34, 52], [92, 44, 44], [214, 92, 44]);
      p.sparks(70, [220, 226, 240], 0, 160);
      p.glow(560, 330, 460, [255, 110, 50], 0.5);
      p.globe(560, 268, 176, [44, 62, 84], 'rgba(220,206,170,.28)');
      for (const [x, y, r] of [[500, 214, 60], [596, 196, 44], [646, 292, 54], [520, 330, 40]]) p.glow(x, y, r, [255, 120, 40], 0.9);
      p.smoke(612, 270, 60, 190, [26, 24, 30], [230, 100, 44], 40);
      p.beam(150, 440, -1.15, 0.045); p.beam(330, 450, -1.85, 0.05); p.beam(820, 450, -1.2, 0.05); p.beam(990, 440, -2.05, 0.045);
      for (let i = 0; i < 9; i++) { const k = i % 3, n = Math.floor(i / 3); p.bomber(196 + n * 300 + k * 62, 76 + (k === 1 ? -16 : 12) + n * 18, 76 - n * 6, '#0d1118', 0.18); }
      p.city(452, 96, [16, 16, 22], { broken: 0.35, lit: 0.05 });
      p.pole(84, 470, 236, a, 1, 1.05); p.pole(1036, 470, 236, b, -1, 1.05);
      p.hills(470, 8, BLACK);
      p.sparks(60, [255, 170, 84], 120, 440);
    },
    fall(p, { a, b }) {
      p.sky([52, 58, 66], [112, 112, 110], [178, 160, 132], [206, 180, 140]);
      p.smoke(260, 390, 100, 330, [48, 50, 56], [160, 120, 92]); p.smoke(820, 390, 120, 350, [44, 46, 52], [160, 120, 92]);
      p.city(404, 150, [92, 88, 86], { broken: 0.55 }); p.city(432, 104, [56, 54, 56], { broken: 0.8 });
      p.pole(930, 440, 330, b, -1, 1.5, '#17181b');
      p.hills(446, 14, [22, 23, 26]);
      p.pole(430, 462, 230, [232, 228, 216], 1, 1.25, '#17181b');
      p.shape([[214, 462], [226, 436], [300, 430], [352, 441], [368, 462]], '#17181b'); p.flag(238, 424, 96, 26, a, 1, 0.5);
      p.hills(470, 7, BLACK);
      for (let i = 0; i < 4; i++) p.soldier(520 + i * 54, 476, 92, -1, { gun: 'none' });
    },
    capital(p, { a, b }) {
      p.sky([16, 14, 22], [58, 26, 30], [168, 62, 34], [244, 138, 58]);
      p.glow(560, 400, 480, [255, 120, 44], 0.55);
      p.smoke(300, 400, 110, 380, [28, 22, 26], [220, 90, 40]); p.smoke(900, 400, 110, 360, [28, 22, 26], [220, 90, 40]);
      p.city(410, 120, [58, 28, 30], { broken: 0.5, lit: 0.05 });
      const top = p.house(560, 440, 380, '#140f12');
      p.box(557, top - 74, 6, 80, '#140f12'); p.flag(563, top - 72, 128, 70, b);
      p.fire(270, 430, 34); p.fire(820, 432, 40); p.fire(960, 430, 26);
      p.city(462, 60, [16, 13, 16], { broken: 0.85 });
      p.hills(466, 6, BLACK);
      for (let i = 0; i < 6; i++) p.soldier(90 + i * 58, 480, 86, 1, { gun: 'march' });
      p.shape([[760, 470], [774, 452], [880, 448], [900, 470]], '#0b0d10'); p.flag(776, 446, 92, 18, a, 1, 0.4);
      p.sparks(110, [255, 176, 84], 40, 430);
    },
    freed(p, { a }) {
      p.sky([84, 128, 168], [172, 190, 184], [250, 218, 150], [255, 232, 176]);
      p.rays(560, 330, [255, 236, 180], 0.3); p.glow(560, 330, 420, [255, 226, 150], 0.5);
      p.city(414, 120, [140, 128, 112], { broken: 0.25 });
      const top = p.house(560, 440, 380, '#2a2622');
      p.box(557, top - 84, 6, 90, '#2a2622'); p.flag(563, top - 82, 150, 84, a);
      p.birds(12, 560, 110, 330, '#4a4740');
      p.crowd(462, 62, '#1b1917', 0.4); p.crowd(486, 74, INK, 0.55);
      for (const x of [170, 360, 770, 950]) p.pole(x, 480, 170, a, 1, 0.72);
      for (let i = 0; i < 150; i++) { const c = [a, WHITE, [230, 176, 72]][i % 3]; p.box(p.rnd(0, W), p.rnd(20, 420), 4, 7, css(c, 0.85)); }
    },
    civil(p, { a, b }) {
      p.sky([24, 20, 26], [74, 34, 36], [150, 62, 44]);
      p.glow(560, 250, 380, [255, 130, 60], 0.45);
      // One flag, torn from top to bottom.
      const tear = []; for (let i = 0; i <= 12; i++) tear.push([560 + p.rnd(-20, 20), 40 + i * 24]);
      for (const [face, shift, tone] of [[-1, -14, a], [1, 14, mix(b, BLACK, 0.15)]]) {
        const edge = tear.map(([x, y]) => [x + shift, y + (face > 0 ? 10 : 0)]), far = 560 + face * 330;
        p.shape([[far, 52], ...edge, [far, 316]], css(tone)); p.shape([[far, 156], ...edge.slice(4, 9), [far, 212]], css(mix(tone, WHITE, 0.45)));
      }
      p.smoke(560, 420, 90, 380, [30, 24, 28], [240, 110, 50], 34);
      p.hills(400, 16, [40, 24, 26]); p.city(426, 70, [24, 17, 20], { broken: 0.7, from: 380, to: 750 }); p.fire(500, 424, 22); p.fire(640, 426, 26);
      p.hills(446, 10, BLACK);
      for (let i = 0; i < 7; i++) { p.soldier(60 + i * 60, 478 - (i % 2) * 8, 112, 1, { gun: 'aim' }); p.soldier(1060 - i * 60, 478 - (i % 2) * 8, 112, -1, { gun: 'aim' }); }
      p.sparks(80, [255, 170, 90], 60, 440);
    },
    peace(p, { a }) {
      p.sky([64, 92, 132], [168, 150, 150], [248, 188, 120], [255, 224, 160]);
      p.rays(690, 356, [255, 226, 160], 0.34, 16, 0.1); p.glow(690, 356, 420, [255, 220, 140], 0.75); p.dot(690, 356, 46, 'rgba(255,244,214,.95)');
      p.hills(372, 24, [150, 112, 88]); p.hills(404, 24, [92, 70, 60]);
      p.birds(15, 520, 130, 300, '#5b4a48');
      p.hills(440, 14, [30, 26, 26]);
      p.grave(330, 456, 200); p.pole(900, 462, 220, a, 1, 0.95);
      for (let i = 0; i < 260; i++) { const x = p.rnd(0, W), y = p.rnd(446, 490); p.line([[x, y], [x + p.rnd(-5, 7), y - p.rnd(10, 30)]], 1.4, '#17150f'); }
      for (let i = 0; i < 26; i++) p.dot(p.rnd(0, W), p.rnd(440, 480), p.rnd(2.4, 4.6), 'rgba(204,58,44,.9)');
    },
    dawn(p) {
      p.sky([58, 100, 152], [150, 176, 190], [252, 206, 136], [255, 236, 186]);
      p.rays(560, 366, [255, 236, 180], 0.42, 22); p.glow(560, 366, 520, [255, 226, 150], 0.85); p.dot(560, 366, 74, 'rgba(255,250,228,.98)');
      p.birds(26, 560, 140, 420, '#4d5560');
      p.city(398, 70, [168, 132, 106], { broken: 0.2 }); p.hills(410, 16, [112, 88, 72]);
      p.crowd(452, 58, '#2a2420', 0.35); p.crowd(484, 72, INK, 0.6);
    },
    bloc(p, { a, b }) {
      p.sky([22, 38, 60], [70, 98, 124], [198, 178, 132]);
      p.rays(560, 420, [255, 226, 170], 0.2, 20); p.glow(560, 420, 400, [255, 214, 140], 0.4);
      p.house(560, 446, 560, '#1a2029');
      const flags = [a, b, mix(a, WHITE, 0.4), mix(b, BLACK, 0.25), mix(a, b, 0.5)];
      [[560, 330], [390, 282], [730, 282], [230, 240], [890, 240]].forEach(([x, h], i) => p.pole(x, 460, h, flags[i], 1, i ? 1 : 1.3, '#0e1218'));
      p.hills(458, 4, BLACK); p.crowd(486, 58, INK, 0.12);
    },
    turn(p, { a, g }) {
      p.sky([16, 16, 24], [52, 36, 44], [128, 66, 44]);
      p.glow(560, 420, 460, [255, 150, 70], 0.42);
      p.beam(120, 470, -1.05, 0.05); p.beam(1000, 470, -2.09, 0.05);
      const top = p.house(560, 440, 470, '#15131a');
      for (const x of [428, 540, 652]) { p.box(x, 262, 40, 150, css(mix(g, BLACK, 0.12))); p.box(x, 318, 40, 26, css(mix(g, WHITE, 0.5))); p.shape([[x, 411], [x + 20, 398], [x + 40, 411]], '#15131a'); }
      p.box(557, top - 70, 6, 76, '#15131a'); p.flag(563, top - 70, 116, 64, a);
      p.crowd(464, 56, '#121017', 0.45); p.crowd(488, 70, INK, 0.5);
      for (let i = 0; i < 24; i++) { const x = p.rnd(20, W - 20), y = p.rnd(376, 420); p.line([[x, y], [x + 2, y + 44]], 3, INK); p.glow(x, y - 6, 34, [255, 150, 50], 0.7); p.dot(x, y - 5, 4, 'rgba(255,220,130,.95)'); }
    },
    annex(p, { a, b }) {
      p.sky([88, 100, 112], [150, 152, 146], [206, 192, 160]);
      p.hills(352, 30, [124, 122, 114]); p.hills(396, 20, [84, 82, 78]);
      p.house(860, 420, 250, '#4b4a48'); p.city(420, 60, [78, 76, 74], { from: 960 });
      p.hills(430, 8, [36, 36, 36]);
      p.pole(300, 452, 330, a, 1, 1.4); p.pole(620, 452, 150, mix(b, [120, 120, 120], 0.35), 1, 0.9);
      // The barrier at the border stands open.
      p.box(690, 402, 16, 54, INK); p.shape([[694, 412], [702, 404], [886, 254], [878, 246]], '#d8d2c2'); for (let i = 0; i < 6; i++) p.shape([[706 + i * 30, 396 - i * 24.4], [714 + i * 30, 402 - i * 24.4], [728 + i * 30, 391 - i * 24.4], [720 + i * 30, 384 - i * 24.4]], '#a43a30');
      p.hills(458, 4, BLACK);
      for (let i = 0; i < 12; i++) p.soldier(40 + i * 52, 482, 96, 1, { gun: 'march' });
      p.tank(760, 484, 150);
    },
    rising(p, { a, b }) {
      // Barricades in a street at night, the old flag above them, the other one on the ground.
      p.sky([22, 26, 38], [58, 44, 44], [168, 84, 44]);
      p.glow(560, 400, 430, [255, 140, 60], 0.5);
      p.city(430, 170, [38, 32, 34], { broken: 0.35, lit: 0.06 });
      p.smoke(210, 250, 240, 230, [54, 46, 46], [150, 82, 48]); p.smoke(900, 230, 260, 250, [54, 46, 46], [150, 82, 48]);
      for (let i = 0; i < 46; i++) { const x = p.rnd(150, 970), y = 462 - Math.max(0, 74 - Math.abs(x - 560) * 0.17) * p.rnd(0.2, 1), w = p.rnd(26, 74), t = p.rnd(-0.5, 0.5); p.line([[x - Math.cos(t) * w / 2, y - Math.sin(t) * w / 2], [x + Math.cos(t) * w / 2, y + Math.sin(t) * w / 2]], p.rnd(7, 15), i % 3 ? '#17130f' : '#241c15'); }
      p.fire(300, 446, 44); p.fire(838, 446, 52);
      p.pole(560, 404, 210, a, 1, 1.5);
      p.soldier(500, 410, 92, 1, { gun: 'march' }); p.soldier(626, 412, 88, -1, { gun: 'march' });
      p.crowd(476, 60, INK, 0.7); p.crowd(492, 70, '#0c0a0b', 0.5);
      p.flag(120, 452, 130, 44, b, 1, 0.3);
      p.sparks(90, [255, 170, 80], 60, 420);
    },
    pocket(p, { a, b }) {
      // A map on the table of a staff: lines of height, a ring that closes, arrows from all sides.
      p.sky([72, 66, 50], [96, 88, 66], [66, 60, 46]);
      for (let k = 0; k < 9; k++) { const cx = p.rnd(0, W), cy = p.rnd(0, H); for (let r = 1; r < 7; r++) { const pts = []; for (let t = 0; t <= 40; t++) { const w = t / 40 * Math.PI * 2, d = r * 26 * (1 + Math.sin(w * 3 + k) * 0.12 + Math.sin(w * 5 + k * 2) * 0.07); pts.push([cx + Math.cos(w) * d * 1.5, cy + Math.sin(w) * d]); } p.line(pts, 1.1, 'rgba(226,210,164,.14)'); } }
      for (let x = 0; x < W; x += 80) p.line([[x, 0], [x, H]], 1, 'rgba(20,18,12,.18)'); for (let y = 5; y < H; y += 80) p.line([[0, y], [W, y]], 1, 'rgba(20,18,12,.18)');
      p.glow(560, 245, 330, mix(b, WHITE, 0.2), 0.3);
      const ring = []; for (let t = 0; t <= 60; t++) { const w = t / 60 * Math.PI * 2, d = 1 + Math.sin(w * 4) * 0.05 + p.rnd(-0.02, 0.02); ring.push([560 + Math.cos(w) * 190 * d, 245 + Math.sin(w) * 128 * d]); }
      p.shape(ring, css(b, 0.35)); p.line([...ring, ring[1]], 9, '#12110c'); p.line([...ring, ring[1]], 5, css(mix(a, WHITE, 0.2)));
      for (let i = 0; i < 8; i++) {
        const w = i / 8 * Math.PI * 2 + 0.3, u = [Math.cos(w), Math.sin(w)], at = (d, s = 0) => [560 + u[0] * d * 1.42 - u[1] * s, 245 + u[1] * d + u[0] * s];
        p.shape([at(142, 0), at(176, 34), at(176, 15), at(262, 20), at(262, -20), at(176, -15), at(176, -34)], '#12110c'); p.shape([at(149, 0), at(173, 25), at(173, 10), at(258, 15), at(258, -15), at(173, -10), at(173, -25)], css(mix(a, WHITE, 0.12)));
      }
      for (let i = 0; i < 9; i++) { const x = 470 + i % 3 * 66, y = 190 + Math.floor(i / 3) * 42; p.box(x, y, 48, 30, '#12110c'); p.box(x + 2, y + 2, 44, 26, css(mix(b, WHITE, 0.15))); p.line([[x + 2, y + 2], [x + 46, y + 28]], 1.6, '#12110c'); p.line([[x + 46, y + 2], [x + 2, y + 28]], 1.6, '#12110c'); }
    },
    tense(p) {
      p.sky([14, 18, 26], [38, 44, 58], [112, 72, 48]);
      p.glow(560, 220, 420, [255, 176, 90], 0.35);
      p.dot(560, 216, 190, '#0c0f14'); p.dot(560, 216, 176, 'rgba(232,218,184,1)'); p.dot(560, 216, 168, 'rgba(216,200,162,1)');
      for (let i = 0; i < 60; i++) { const w = i / 60 * Math.PI * 2, long = i % 5 ? 7 : 24; p.line([[560 + Math.cos(w) * 160, 216 + Math.sin(w) * 160], [560 + Math.cos(w) * (160 - long), 216 + Math.sin(w) * (160 - long)]], i % 5 ? 2 : i % 15 ? 6 : 10, '#15140f'); }
      const hand = (turn, long, wide, colour) => { const u = [Math.cos(turn), Math.sin(turn)]; p.shape([[560 - u[0] * 26 - u[1] * wide, 216 - u[1] * 26 + u[0] * wide], [560 + u[0] * long, 216 + u[1] * long], [560 - u[0] * 26 + u[1] * wide, 216 - u[1] * 26 - u[0] * wide]], colour); };
      p.shape([[560, 216], ...[0, 1, 2, 3, 4].map(i => [560 + Math.cos(-Math.PI / 2 - 0.5 + i * 0.125) * 158, 216 + Math.sin(-Math.PI / 2 - 0.5 + i * 0.125) * 158])], 'rgba(178,44,34,.55)');
      hand(-Math.PI / 2 - 0.05, 98, 8, '#15140f'); hand(-Math.PI / 2 - 0.5, 146, 5, '#15140f'); p.dot(560, 216, 11, '#15140f');
      p.city(446, 84, [14, 16, 21], { lit: 0.16 }); p.hills(462, 4, BLACK);
      for (const [x, f] of [[210, 1], [272, 1], [850, -1], [916, -1]]) { p.shape([[x - 17, 482], [x - 13, 408], [x - 17, 384], [x, 376], [x + 17, 384], [x + 13, 408], [x + 17, 482]], INK); p.dot(x, 366, 9, INK); p.box(x - 14, 356, 28, 4, INK); p.box(x - 9, 344, 18, 14, INK); p.box(x + f * 14, 432, f * 24, 17, INK); }
    },
    dead(p) {
      p.sky([44, 48, 66], [112, 88, 92], [206, 130, 96], [240, 178, 120]);
      p.glow(300, 330, 400, [255, 176, 110], 0.6); p.dot(300, 330, 34, 'rgba(255,226,180,.95)');
      p.hills(340, 16, [104, 78, 76]);
      for (let row = 0; row < 7; row++) { const y = 352 + row * row * 2.9, h = 15 + row * row * 2.3, step = h * 1.45; p.hills(y - h * 0.05, 3, mix([92, 68, 66], [14, 13, 15], row / 6)); for (let x = (row % 2) * step / 2 - 20; x < W + 40; x += step) p.cross(x, y + 4, h, css(mix([80, 60, 60], [10, 10, 12], row / 6))); }
      for (let i = 0; i < 60; i++) { const y = p.rnd(430, 488), r = (y - 400) / 15; p.dot(p.rnd(0, W), y, r, css([204, 52, 40], p.rnd(0.7, 1))); }
      p.birds(8, 700, 120, 220, '#4b4048');
    },
    atom(p) {
      p.sky([44, 22, 30], [150, 52, 34], [250, 150, 62], [255, 236, 186]);
      p.glow(560, 400, 640, [255, 210, 130], 0.9); p.glow(560, 170, 380, [255, 150, 70], 0.6);
      const ball = (x, y, r, tone, lit) => { const g = { x, y, r }; p.glow(x, y + r * 0.2, r * 1.1, lit, 0.16); p.smoke(g.x, g.y + r * 0.4, r * 1.25, r * 0.7, tone, lit, 16); };
      for (let i = 0; i < 26; i++) { const t = i / 25; ball(560 + p.rnd(-14, 14), 420 - t * 220, 40 + (1 - t) * (1 - t) * 66, [120, 52, 40], [255, 190, 100]); }
      for (let i = 0; i < 34; i++) { const w = i / 34 * Math.PI * 2; ball(560 + Math.cos(w) * 160, 158 + Math.sin(w) * 46, 62, [104, 42, 38], [255, 170, 84]); }
      for (let i = 0; i < 16; i++) ball(560 + p.rnd(-110, 110), 104 + p.rnd(-26, 26), 74, [142, 60, 44], [255, 200, 120]);
      for (let i = 0; i < 26; i++) ball(120 + i * 35, 428 + p.rnd(-6, 6), 38, [130, 66, 48], [255, 206, 130]);
      p.city(452, 74, [34, 18, 20], { broken: 0.5 }); p.hills(462, 6, BLACK);
      p.sparks(120, [255, 220, 150], 30, 440);
    },
    empire(p, { a }) {
      p.sky([12, 14, 20], [40, 36, 40], [138, 98, 54]);
      p.rays(560, 236, mix(a, WHITE, 0.4), 0.26, 24); p.glow(560, 236, 430, mix(a, [255, 220, 150], 0.5), 0.45);
      p.globe(560, 236, 168, mix(a, BLACK, 0.12), 'rgba(246,236,206,.3)');
      p.box(556, 20, 8, 76, INK); p.flag(564, 22, 190, 104, a);
      for (const x of [110, 240, 880, 1010]) p.pole(x, 470, 250, a, 1, 0.95);
      p.crowd(488, 66, INK, 0.5);
    },
    mod(p, { a, b }) {
      p.sky([18, 20, 28], [52, 44, 50], [150, 104, 58]);
      p.rays(560, 400, [255, 214, 140], 0.24, 22); p.glow(560, 400, 460, [255, 190, 110], 0.5);
      p.city(446, 110, [22, 22, 28], { lit: 0.12 });
      p.pole(190, 466, 280, a, 1, 1.2); p.pole(930, 466, 280, b, -1, 1.2);
      p.crowd(484, 64, INK, 0.25);
    },
  };
  Object.assign(SCENES, { whole: SCENES.peace, joins: SCENES.bloc });

  // Paints a moment onto a canvas. grain: noise over the picture, so that it looks printed.
  let grain = null;
  function paint(canvas, { k, a = [120, 116, 104], b = [104, 60, 52], g = [160, 120, 60], seed = 1 }) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), p = painter(ctx, seed * 7919 + k.length);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    (SCENES[k] || SCENES.mod)(p, { a, b, g });
    if (!grain) {
      grain = document.createElement('canvas'); grain.width = grain.height = 160;
      const gx = grain.getContext('2d'), d = gx.createImageData(160, 160);
      for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 26; }
      gx.putImageData(d, 0, 0);
    }
    ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = ctx.createPattern(grain, 'repeat'); ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    const edge = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.5, W / 2, H / 2, W * 0.62);
    edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,.62)');
    ctx.fillStyle = edge; ctx.fillRect(0, 0, W, H);
  }

  /* ----- sound: drums, brass, strings, bells and noise, all made here */

  let audio = null, out = null, hall = null, noise = null, live = [];
  function wake() {
    if (audio) return audio;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return null;
    audio = new Audio();
    const press = audio.createDynamicsCompressor();
    out = audio.createGain();
    out.connect(press); press.connect(audio.destination);
    noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const n = noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    // The echo of a large hall.
    const room = audio.createBuffer(2, audio.sampleRate * 2.4, audio.sampleRate);
    for (const c of [0, 1]) { const d = room.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; }
    hall = audio.createConvolver(); hall.buffer = room;
    const wet = audio.createGain(); wet.gain.value = 0.32;
    hall.connect(wet); wet.connect(out);
    return audio;
  }
  // A voice: its loudness over time as [seconds, level] points, sent straight out and into the hall.
  function voice(at, points, send = 1) {
    const g = audio.createGain();
    g.gain.setValueAtTime(0.0001, at);
    for (const [t, v] of points) g.gain.linearRampToValueAtTime(Math.max(0.0001, v), at + t);
    g.connect(out); if (send) g.connect(hall);
    return g;
  }
  const run = (node, at, long) => { node.start(at); node.stop(at + long); live.push(node); node.onended = () => { live = live.filter(x => x !== node); }; };
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);  // the pitch of a note by its number
  const band = {
    drum(at, level = 0.9, low = 46) {
      const o = audio.createOscillator(), g = voice(at, [[0.004, level], [0.12, level * 0.5], [1.1, 0]]);
      o.frequency.setValueAtTime(low * 2.6, at); o.frequency.exponentialRampToValueAtTime(low, at + 0.09); o.connect(g); run(o, at, 1.2);
      band.hiss(at, 0.12, level * 0.35, 420);
    },
    hiss(at, long, level, cut, type = 'lowpass', points = null) {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = voice(at, points || [[0.004, level], [long, 0]], 0.6);
      s.buffer = noise; s.loop = true; f.type = type; f.frequency.value = cut; s.connect(f); f.connect(g); run(s, at, long + 0.1);
    },
    snare(at, level = 0.22) { band.hiss(at, 0.13, level, 1900, 'bandpass'); },
    roll(at, long, from = 0.03, to = 0.2) { for (let t = 0; t < long; t += 0.062) band.snare(at + t, from + (to - from) * t / long); },
    brass(at, notes, long, level = 0.12) {
      for (const n of notes) {
        const f = audio.createBiquadFilter(), g = voice(at, [[0.07, level], [long * 0.35, level * 0.7], [long * 0.8, level * 0.62], [long, 0]]);
        f.type = 'lowpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(260, at); f.frequency.linearRampToValueAtTime(1900, at + 0.12); f.frequency.linearRampToValueAtTime(760, at + long);
        for (const off of [-6, 5]) { const o = audio.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = off; o.connect(f); run(o, at, long + 0.05); }
        f.connect(g);
      }
    },
    strings(at, notes, long, level = 0.06, rise = 0.35) {
      for (const n of notes) {
        const f = audio.createBiquadFilter(), g = voice(at, [[long * rise, level], [long * 0.75, level * 0.9], [long, 0]]);
        f.type = 'lowpass'; f.frequency.value = 1500;
        for (const off of [-9, 0, 8]) { const o = audio.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = off; o.connect(f); run(o, at, long + 0.05); }
        f.connect(g);
      }
    },
    horn(at, n, long, level = 0.16) {
      const o = audio.createOscillator(), f = audio.createBiquadFilter(), g = voice(at, [[0.1, level], [long * 0.7, level * 0.8], [long, 0]]), sway = audio.createOscillator(), deep = audio.createGain();
      o.type = 'triangle'; o.frequency.value = hz(n); f.type = 'lowpass'; f.frequency.value = 1300; sway.frequency.value = 5; deep.gain.value = 2.2; sway.connect(deep); deep.connect(o.frequency); o.connect(f); f.connect(g); run(o, at, long + 0.05); run(sway, at, long + 0.05);
    },
    bell(at, n = 62, level = 0.16) { for (const [k, v, t] of [[0.5, 0.6, 3.4], [1, 1, 2.8], [1.19, 0.5, 2.2], [1.56, 0.35, 1.6], [2.0, 0.5, 1.8], [2.74, 0.2, 1]]) { const o = audio.createOscillator(), g = voice(at, [[0.004, level * v], [t * 0.3, level * v * 0.35], [t, 0]]); o.frequency.value = hz(n) * k; o.connect(g); run(o, at, t + 0.05); } },
    siren(at, long, level = 0.05) { const o = audio.createOscillator(), f = audio.createBiquadFilter(), g = voice(at, [[0.8, level], [long - 0.9, level], [long, 0]]); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 900; o.frequency.setValueAtTime(170, at); for (let t = 0; t < long; t += 2.4) { o.frequency.linearRampToValueAtTime(410, at + t + 1.2); o.frequency.linearRampToValueAtTime(230, at + t + 2.4); } o.connect(f); f.connect(g); run(o, at, long + 0.05); },
    tick(at, level = 0.14) { band.hiss(at, 0.03, level, 3200, 'bandpass'); },
  };
  // Short pieces written for this studio. t: when they start.
  const PIECES = {
    war(t) { band.roll(t, 0.8); for (const [d, v] of [[0.8, 1], [1.3, 0.6], [1.6, 0.8], [2.1, 1], [2.6, 0.6], [2.9, 0.8], [3.4, 1], [4.7, 1]]) band.drum(t + d, v); band.brass(t + 0.8, [38, 50, 57], 1.3); band.brass(t + 2.1, [39, 51, 58], 1.3); band.brass(t + 3.4, [38, 50, 57, 62], 1.3); band.brass(t + 4.7, [36, 48, 55, 60, 63], 2.2, 0.13); },
    world(t) { band.siren(t, 7.2); for (let i = 0; i < 14; i++) band.drum(t + 0.6 + i * 0.5, i % 4 ? 0.55 : 1, i % 4 ? 52 : 42); band.brass(t + 0.6, [34, 46, 53, 58], 2); band.brass(t + 2.6, [33, 45, 52, 57, 61], 2); band.brass(t + 4.6, [31, 43, 50, 55, 58, 62], 3.4, 0.13); band.roll(t + 3.8, 0.8); },
    fall(t) { band.bell(t, 50, 0.2); band.brass(t + 0.4, [45, 57, 60, 64], 1.5); band.brass(t + 1.9, [43, 55, 59, 62], 1.5); band.brass(t + 3.4, [41, 53, 57, 60], 1.6); band.strings(t + 4.8, [40, 52, 56, 59], 2.8, 0.07, 0.2); band.drum(t + 0.4, 0.8); band.drum(t + 3.4, 0.7); band.bell(t + 5, 45, 0.2); },
    capital(t) { for (const d of [0, 0.35, 1.4, 1.75, 2.8, 3.15, 4.2]) band.drum(t + d, 0.95, 40); band.hiss(t, 5.4, 0.1, 240, 'lowpass', [[0.6, 0.2], [4, 0.14], [5.4, 0]]); band.brass(t + 0.1, [38, 50, 53, 57], 1.4); band.brass(t + 1.5, [38, 50, 56, 59], 1.4); band.brass(t + 2.9, [37, 49, 52, 58], 1.4); band.brass(t + 4.3, [38, 50, 53, 57, 62], 2.4, 0.13); },
    civil(t) { band.strings(t, [50, 51], 2.4, 0.07, 0.7); band.drum(t + 2.2, 1, 40); band.brass(t + 2.2, [38, 44, 50], 1.2, 0.14); band.drum(t + 3.2, 0.7); band.drum(t + 3.5, 1); band.brass(t + 3.5, [39, 45, 51], 1.2, 0.14); band.brass(t + 4.8, [38, 50, 53, 56], 2.2); band.drum(t + 4.8, 1, 40); },
    peace(t) { band.strings(t, [48, 55, 60, 64], 2.4, 0.055); band.strings(t + 2, [53, 57, 60, 65], 2.4, 0.055, 0.2); band.strings(t + 4, [55, 59, 62, 67], 2, 0.055, 0.2); band.strings(t + 5.6, [48, 55, 60, 64, 72], 3, 0.06, 0.2); band.horn(t + 0.9, 67, 0.8); band.horn(t + 1.7, 72, 1.2); band.horn(t + 3, 69, 1); band.horn(t + 4, 71, 1); band.horn(t + 5.6, 72, 2.4); band.bell(t + 5.6, 72, 0.08); },
    dawn(t) { PIECES.peace(t); band.brass(t + 5.6, [36, 48, 55, 60, 64], 3, 0.09); band.roll(t + 4.7, 0.9, 0.01, 0.1); band.drum(t + 5.6, 0.7); for (let i = 0; i < 4; i++) band.bell(t + 5.8 + i * 0.6, [72, 67, 76, 72][i], 0.07); },
    bloc(t) { band.roll(t, 0.7, 0.02, 0.14); band.drum(t + 0.7, 0.8); band.brass(t + 0.7, [46, 58, 62, 65], 0.8, 0.1); band.brass(t + 1.5, [51, 58, 63, 67], 0.8, 0.1); band.brass(t + 2.3, [53, 60, 65, 69], 1, 0.1); band.brass(t + 3.4, [46, 58, 62, 65, 70], 2.4, 0.11); band.drum(t + 3.4, 0.9); band.drum(t + 2.3, 0.5); },
    turn(t) { band.roll(t, 1.1, 0.02, 0.18); for (const d of [1.1, 2.3, 3.5]) band.drum(t + d, 0.9); band.brass(t + 1.1, [43, 50, 55], 1.1); band.brass(t + 2.3, [44, 51, 56], 1.1); band.brass(t + 3.5, [43, 50, 55, 58, 62], 2.2); },
    annex(t) { for (let i = 0; i < 12; i++) band.snare(t + i * 0.36 + (i % 4 === 3 ? -0.09 : 0), i % 4 ? 0.1 : 0.2); band.brass(t + 0.2, [43, 50, 55], 1.4, 0.09); band.brass(t + 1.64, [41, 48, 56], 1.4, 0.09); band.brass(t + 3.1, [43, 50, 55, 58], 2, 0.1); },
    rising(t) { for (let i = 0; i < 12; i++) band.drum(t + i * 0.42, i % 4 ? 0.45 : 0.9, i % 4 ? 90 : 52); band.strings(t, [45, 52, 57], 5, 0.07, 0.5); [57, 60, 64, 69].forEach((n, i) => band.brass(t + 1.2 + i * 0.84, [n], 0.8, 0.12)); band.brass(t + 4.6, [57, 64, 69, 73], 2.2, 0.13); band.drum(t + 4.6, 1, 44); },
    pocket(t) { for (let i = 0; i < 16; i++) band.drum(t + i * 0.24, 0.35 + i * 0.035, 54); band.strings(t, [38, 45, 46], 4, 0.07, 0.9); band.brass(t + 3.9, [38, 45, 50, 57], 2, 0.13); band.drum(t + 3.9, 1, 40); },
    tense(t) { for (let i = 0; i < 12; i++) band.tick(t + i * 0.5, i % 2 ? 0.1 : 0.17); band.strings(t + 0.5, [38, 39, 45], 5.4, 0.07, 0.85); band.brass(t + 5.7, [38, 45, 51], 1.8, 0.12); band.drum(t + 5.7, 1, 40); },
    dead(t) { [[0.2, 57, 1], [1.2, 60, 0.7], [1.9, 59, 0.7], [2.6, 57, 1.2], [3.8, 55, 0.7], [4.5, 53, 0.7], [5.2, 52, 2.2]].forEach(([d, n, l]) => band.horn(t + d, n, l)); band.strings(t, [45, 52], 7.4, 0.035, 0.4); band.bell(t, 45, 0.14); band.bell(t + 5.2, 40, 0.14); },
    atom(t) { band.strings(t, [93], 1.4, 0.02, 0.9); band.hiss(t + 1.3, 7, 0.9, 130, 'lowpass', [[0.03, 1], [0.8, 0.7], [3.5, 0.35], [7, 0]]); band.drum(t + 1.3, 1, 30); band.drum(t + 1.36, 1, 36); band.hiss(t + 1.5, 6, 0.1, 700, 'lowpass', [[1.2, 0.16], [6, 0]]); band.strings(t + 3.4, [33, 40, 41], 5, 0.07, 0.5); band.horn(t + 5, 65, 2.4, 0.08); },
    empire(t) { band.roll(t, 0.6); for (const d of [0.6, 1.6, 2.6, 3.6]) band.drum(t + d, 0.9); band.brass(t + 0.6, [38, 50, 57, 62], 1); band.brass(t + 1.6, [41, 53, 57, 65], 1); band.brass(t + 2.6, [43, 55, 58, 67], 1); band.brass(t + 3.6, [45, 57, 61, 64, 69], 3, 0.12); },
    mod(t) { band.roll(t, 0.7); band.drum(t + 0.7, 1); band.brass(t + 0.7, [40, 52, 59], 1.3); band.brass(t + 2, [43, 55, 59, 64], 2.2); band.drum(t + 2, 0.8); },
  };
  Object.assign(PIECES, { freed: PIECES.dawn, whole: PIECES.peace, joins: PIECES.bloc });

  function hush() { for (const n of live) try { n.stop(); } catch (_) { /* has ended already */ } live = []; }
  function play(k, loud = 0.6) {
    if (!wake()) return;
    hush();
    if (audio.state === 'suspended') audio.resume();
    out.gain.setValueAtTime(loud, audio.currentTime);
    (PIECES[k] || PIECES.mod)(audio.currentTime + 0.06);
  }

  window.FocusSuper = { paint, play, hush, kinds: Object.keys(SCENES) };
})();
