// Checks of the worker in map.js, without a browser. test_sim.py runs this file:
//   node tests/map_checks.js
// Prints one line per check and exits with 1 when any of them failed.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const eq = (got, want, what = '') => {
  const [a, b] = [got, want].map(v => JSON.stringify(ArrayBuffer.isView(v) ? [...v] : v));
  if (a !== b) throw new Error(`${what} got ${a}, wanted ${b}`);
};
const source = fs.readFileSync(path.join(__dirname, '..', 'map.js'), 'utf8');

// A picture as the server packs it: every row as the difference to the one above, its blues, greens and reds apart.
const packed = (rows, table) => {
  const list = Buffer.from(table, 'latin1'), head = Buffer.alloc(12), w = rows[0].length;
  [w, rows.length, list.length].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  const lines = rows.map(row => Buffer.from([2, 1, 0].flatMap(channel => row.map(rgb => rgb[channel]))));
  return zlib.gzipSync(Buffer.concat([head, list, ...lines.map((line, y) => (y ? line.map((v, i) => v ^ lines[y - 1][i]) : line))]));
};
// The worker, and a function that gives it a job.
const worker = (...pictures) => {
  const waiting = new Map(), self = { postMessage: ({ no, answer, error }) => { const [done, fail] = waiting.get(no); if (error) fail(new Error(error)); else done(answer); } };
  class ImageData { constructor(width, height) { this.data = new Uint8ClampedArray(width * height * 4); this.width = width; this.height = height; } }
  vm.runInNewContext(source, {
    self, setTimeout, performance, Response, DecompressionStream, TextDecoder, ImageData,
    createImageBitmap: async (image) => ({ points: [...new Uint32Array(image.data.buffer)], width: image.width }),
    fetch: async () => { const picture = pictures.shift(); return picture ? new Response(picture) : new Response('', { status: 404 }); },
  });
  let no = 0;
  return (job, data) => new Promise((done, fail) => { waiting.set(++no, [done, fail]); self.onmessage({ data: { job, no, ...data } }); });
};

const COLOURS = { '.': [0, 0, 9], a: [10, 0, 0], b: [0, 20, 0], c: [0, 0, 30], x: [40, 40, 40], '?': [1, 2, 3] };
const TABLE = '0;0;0;0;land;false;unknown;0\r\n1;0;0;9;sea;true;ocean;0\r\n2;10;0;0;land;false;hills;1\r\nnot a line\r\n3;0;20;0;land;false;hills;1\r\n4;0;0;30;land;false;hills;1\r\n5;40;40;40;land;false;hills;1\r\n';
const drawn = (...rows) => rows.map(row => [...row].map(c => COLOURS[c]));
const STATES = [[7, '2 3'], [9, '4']];
const read = (rows, { states = STATES, towns = [] } = {}) => { const ask = worker(packed(rows, TABLE)); return ask('read', { url: '', states, towns }).then(map => [map, ask]); };

check('provinces become states, land without a state and water', async () => {
  const [map] = await read(drawn('.ab', 'ccx', '??.'));
  eq([map.w, map.h, map.n], [3, 3, 2]);
  eq(map.cells.map(c => c & 0x7fff), [0, 1, 1, 2, 2, 3, 0, 0, 0]);
});

check('a point beside another state is marked, on the slant too', async () => {
  const [map] = await read(drawn('aaaaa', 'aaaaa', 'aaaaa', 'aaaac'));
  eq(map.cells.map(c => c >> 15), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1]);
  // Two provinces of one state are no border.
  const [one] = await read(drawn('aabb', 'aabb'));
  eq(one.cells.some(c => c >> 15), false);
});

check('the middle of a state lies inside it', async () => {
  const [map] = await read(drawn('aaaaa', 'a...a', 'a...a', 'a...a'));
  eq(map.cells[map.cy[1] * map.w + map.cx[1]] & 0x7fff, 1);
  eq([map.x0[1], map.y0[1], map.x1[1], map.y1[1], map.area[1]], [0, 0, 4, 3, 11]);
});

check('a town lies in the middle of its province', async () => {
  const [map] = await read(drawn('.aaa', '.aaa', '.aaa'), { towns: [[2, 10, 'Town'], [99, 1, 'Nowhere']] });
  eq(map.towns, [[2.5, 1.5], null]);
});

check('a picture that is missing says so', async () => {
  let said = '';
  try { await worker(null)('read', { url: '', states: STATES, towns: [] }); } catch (e) { said = e.message; }
  eq(said, 'picture');
});

check('a name lies on its country and is not wider than it', async () => {
  const wide = 60, high = 24, rows = Array.from({ length: high }, (_, y) => (y < 12 ? 'a'.repeat(wide) : '.'.repeat(40) + 'c'.repeat(20)));
  const [map, ask] = await read(drawn(...rows));
  const names = await ask('names', { own: Uint16Array.from([0, 2, 3, 65535]), long: Float32Array.from([0, 0, 5, 3]) });
  eq(names.map(n => n.no), [2, 3], 'the largest first');
  for (const n of names) {
    eq(map.cells[Math.round(n.y) * wide + Math.round(n.x)] & 0x7fff, n.no - 1, 'where it lies');
    eq(n.room <= (n.no === 2 ? 60 : 20), true, 'its width');
  }
  // One country takes the other: one name is left.
  eq((await ask('names', { own: Uint16Array.from([0, 2, 2, 65535]), long: Float32Array.from([0, 0, 5]) })).length, 1);
  eq((await ask('names', { own: Uint16Array.from([0, 1, 1, 65535]), long: Float32Array.from([0, 0]) })).length, 0, 'land of nobody');
});

check('a war learns which states touch, which have a coast and what the land is like', async () => {
  const table = TABLE.replace('3;0;20;0;land;false;hills;1', '3;0;20;0;land;false;forest;1').replace('4;0;0;30;land;false;hills;1', '4;0;0;30;land;false;plains;1');
  const ask = worker(packed(drawn('..aabbcc', '..aabbcc', '..aabbcc'), table)), map = await ask('read', { url: '', states: [[7, '2'], [8, '3'], [9, '4']], towns: [] });
  eq(Array.from(map.near), [1, 2, 2, 3]);
  eq(Array.from(map.coast.subarray(1, 4)).map(Boolean), [true, false, false]);
  eq(map.terrain, ['hills', 'forest', 'plains']);
});

check('without a graphics card only what changed is painted again, with the same result', async () => {
  const rows = drawn('aaaacccc', 'aaaacccc', 'aabbcccc', '..bbccxx'), [red, blue, grey] = [0xff0000ff, 0xffff0000, 0xff333333];
  const looks = { before: { fill: [0, red, blue, grey], own: [0, 2, 3, 65535] }, after: { fill: [0, red, red, grey], own: [0, 2, 2, 65535] } };
  const paint = async (ask, { fill, own }) => (await ask('base', { fill: Uint32Array.from(fill), own: Uint16Array.from(own) })).picture.points;
  const [, twice] = await read(rows), [, once] = await read(rows), before = await paint(twice, looks.before);
  eq([before[0], before[7]], [red, blue]);
  eq(before[3] !== red, true, 'the border');
  eq(await paint(twice, looks.after), await paint(once, looks.after));
});

check('another map takes the place of the one before', async () => {
  const ask = worker(packed(drawn('aacc', 'aacc'), TABLE), packed(drawn('cccaaa', 'cccaaa', 'cccaaa'), TABLE)), red = 0xff0000ff, blue = 0xffff0000;
  const view = { x: 0, y: 0, k: 10, scale: 10, W: 40, H: 20, wide: 1 }, look = () => ({ fill: Uint32Array.from([0, red, blue, 0]), own: Uint16Array.from([0, 2, 3, 65535]) });
  for (const [size, first] of [[8, red], [18, blue]]) {
    await ask('read', { url: '', states: STATES, towns: [] });
    const { points } = (await ask('base', look())).picture;
    eq([points.length, points[0]], [size, first]);
    eq((await ask('sharp', { view })).picture.points[0], first, 'the sharp view');
  }
});

check('a view is painted sharp, and a newer one replaces it', async () => {
  const [, ask] = await read(drawn('aaaacccc', 'aaaacccc', 'aaaacccc', 'aaaacccc')), red = 0xff0000ff, blue = 0xffff0000;
  await ask('base', { fill: Uint32Array.from([0, red, blue, 0]), own: Uint16Array.from([0, 2, 3, 65535]) });
  const view = { x: 0, y: 0, k: 100, scale: 100, W: 800, H: 400, wide: 1 }, first = ask('sharp', { view }), second = ask('sharp', { view: { ...view, x: 1 } });
  eq(await first, null, 'the older view');
  const { picture } = await second;
  eq([picture.width, picture.points[0], picture.points[299 + 800 * 200] !== red, picture.points[600]], [800, red, true, blue]);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of checks) {
    try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n       ${e.message}`); }
  }
  process.exit(failed ? 1 : 0);
})();
