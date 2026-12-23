// Checks of the ready-made world, played with the rules of sim.js. test_sim.py writes its data and runs this file:
//   node tests/world_checks.js <data.json> <packed picture of the map>
// Prints one line per check and exits with 1 when any of them failed.
const fs = require('fs'), vm = require('vm'), path = require('path');
const Sim = require('../sim.js'), data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

// Which states touch and which lie at the sea: the page's worker reads it from the picture.
const readGround = () => new Promise((done, fail) => {
  const self = { postMessage: ({ answer, error }) => (error ? fail(new Error(error)) : done(Sim.groundOf(data.map.states.map(s => s[0]), answer))) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../map.js'), 'utf8'),
    { self, setTimeout, performance, Response, DecompressionStream, TextDecoder, ImageData: class {}, fetch: async () => new Response(fs.readFileSync(process.argv[3])) });
  self.onmessage({ data: { job: 'read', no: 1, url: 'x', states: data.map.states, towns: data.map.towns } });
});

const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const eq = (got, want, what = '') => { const [a, b] = [got, want].map(v => JSON.stringify(v)); if (a !== b) throw new Error(`${what} got ${a}, wanted ${b}`); };
const yes = (value, what) => { if (!value) throw new Error(what); };
const game = (tag, start = '1936.1.1', seed = 3, more = {}) => { const g = Sim.createGame(data[tag], { ai: true, live: true, ...more }); g.reset({ seed, start }); return g; };
const until = (g, date) => { const end = Sim.dayOf(date); while (g.world.day < end) g.day(); return g; };
const news = (g, tag) => g.log.filter(x => x.kind === 'news' && (!tag || x.text.includes(tag))).length;

check('all that the ready-made files say is understood', () => {
  for (const tag of ['TUR', 'GER', 'SWE']) {
    const g = until(game(tag), '1938.1.1');
    eq([[...g.missing.keys()], [...g.problems.keys()], [...g.unknown.keys()]], [[], [], []], tag);
  }
});

check('every focus can be taken and paid out', () => {
  for (const tag of ['TUR', 'GER', 'SWE']) {
    const g = game(tag);
    for (const f of data[tag].focuses) g.run(`complete_national_focus = ${f.id}`);
    eq([[...g.missing.keys()], [...g.problems.keys()]], [[], []], tag);
  }
});

check('every country has a government, a capital and people at both start dates', () => {
  for (const start of ['1936.1.1', '1939.8.14']) {
    const g = game('SWE', start), owners = new Set([...g.countries().map(c => c.tag), 'SWE']);
    for (const tag of data.tags) {
      if (!owners.has(tag)) continue;
      const c = g.countryView(tag);
      yes(c.gov && c.states > 0 && c.factories.all >= 0, `${tag} in ${start}`);
    }
  }
});

check('history takes its course, and only while it is on', () => {
  const on = until(game('SWE'), '1939.12.1');
  yes(news(on) > 15, `only ${news(on)} headlines`);
  yes(on.countryView('POL').wars.length || !on.countryView('POL').states || on.world.c.POL.out, 'Poland is at peace');
  const off = game('SWE');
  off.setHistory(false);
  eq(news(until(off, '1939.12.1')), 0, 'headlines without history');
});

check('the country you play makes its own history', () => {
  const g = Sim.createGame(data.GER, { live: true });
  g.reset({ seed: 3, start: '1936.1.1' });
  until(g, '1939.12.1');
  eq([g.countryView('GER').wars.length, g.world.focus || null], [0, null]);
});

check('a saved world goes on as if it had not been closed', () => {
  const a = until(game('SWE'), '1939.8.1'), saved = JSON.parse(JSON.stringify(a.save())), b = game('SWE', '1936.1.1', 9);
  b.load(saved);
  for (const g of [a, b]) until(g, '1940.7.1');
  const [was, is] = [a, b].map((g) => { const s = g.save(), o = typeof s === 'string' ? JSON.parse(s) : { ...s }; delete o.logged; return JSON.stringify(o); });
  yes(was === is, 'the two worlds differ');
});

check('a state number that the map does not have is reported', () => {
  const g = game('TUR');
  g.run('64 = { add_manpower = 1 }');
  eq([...g.problems.keys()], []);
  g.run('transfer_state = 912');
  eq([...g.problems.keys()].length, 1);
  yes([...g.problems.keys()][0].includes('912'), 'the number is named');
});

// What must hold for every country, whatever is done.
const flaw = (g) => {
  const { c, bat, fac } = g.world, sides = (a, b) => a === b || (c[a].fac && c[a].fac === (c[b] || {}).fac) || c[a].lord === b || (c[b] || {}).lord === a || (c[a].lord && c[a].lord === (c[b] || {}).lord);
  for (const t in c) for (const id in c[t].arm) {
    const { h, o } = c[t].arm[id], host = g.holderOf(Number(id));
    if (!(h > 0 && h <= 1.001 && o >= 0 && o <= 1.001)) return `${t} has worn-out troops at ${id}: ${h}, ${o}`;
    if (c[t].out) return `${t} has given up and still has troops`;
    if (!sides(t, host) || c[t].wars.includes(host)) return `${t} stands at ${id}, which ${host} holds`;
  }
  for (const id in bat) if (!Object.keys(bat[id].from).length) return `nobody fights for ${id}`;
  for (const n in fac) for (const t of fac[n].in) if (c[t].fac !== n) return `${t} is not in ${n}`;
  return '';
};

check('no order, war or peace leaves troops with the enemy or battles without sides', () => {
  const g = game('GER', '1939.8.14', 5, { ai: false }), day = (n) => { for (let i = 0; i < n && !g.world.deal; i++) { while (g.pending) g.answer(0); g.day(); const f = flaw(g); if (f) throw new Error(`${Sim.dateOf(g.world.day).join('.')}: ${f}`); } };
  for (let n = 1; n <= 45; n++) {
    const all = g.countries().filter(c => c.tag !== 'GER'), { tag } = all[n * 7 % all.length], { arm } = g.country('GER');
    if (g.world.deal) g.makePeace({});
    if (g.letter) g.reply(n % 2 === 0);
    if (n % 3 === 0) g.setWar(tag, true);
    if (n % 5 === 0) g.setWar(g.country('GER').wars[0], false);
    if (n % 4 === 0) { const from = Object.keys(arm)[n % 5], near = data.GER.play.states[n * 13 % 800].id; if (from) g.sendTroops(Number(from), near, 2); }
    if (n % 6 === 0) g.setHand(n % 12 === 0);
    const f = flaw(g);
    if (f) throw new Error(`step ${n}: ${f}`);
    day(12);
  }
});

(async () => {
  const ground = await readGround();
  for (const tag of ['TUR', 'GER', 'SWE']) data[tag].ground = ground;
  let failed = 0;
  for (const [name, fn] of checks) {
    let problem = '';
    try { fn(); } catch (e) { problem = e.message; failed++; }
    console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `\n       ${problem}` : ''}`);
  }
  process.exit(failed ? 1 : 0);
})();
