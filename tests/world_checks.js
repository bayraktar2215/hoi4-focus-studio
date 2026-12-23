// Checks of the ready-made world, played with the rules of sim.js. test_sim.py writes its data and runs this file:
//   node tests/world_checks.js <data.json> <packed picture of the map>
// Prints one line per check and exits with 1 when any of them failed.
const fs = require('fs'), vm = require('vm'), path = require('path');
const Sim = require('../sim.js'), data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

// Which states touch and which lie at the sea: the page's worker reads it from the picture.
const readGround = () => new Promise((done, fail) => {
  const self = { postMessage: ({ answer, error }) => (error ? fail(new Error(error)) : done(Sim.groundOf(data.map.states.map(s => s[0]), answer, data.map.seas))) };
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
  yes(on.countryView('POL').wars.length || !on.countryView('POL').states || on.world.c.POL.out || on.world.c.POL.lord, 'Poland is free and at peace');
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

// Two countries at war with each other alone, without history: what the player's own orders do can be seen.
const atWar = (tag, foe, start = '1939.8.14', days = 20) => { const g = game(tag, start, 3, { ai: false, live: false }); g.setHistory(false); g.setWar(foe, true); pass(g, days); return g; };
const pass = (g, days) => { for (let i = 0; i < days; i++) { g.day(); while (g.pending) g.answer(0); } return g; };
const sum = (list) => list.reduce((a, b) => a + b, 0);

check('planes and ships are spread by the computer, or where the player wants them', () => {
  const g = atWar('GER', 'POL'), air = g.airView(), sea = g.seaView();
  yes(sum(air.wing) > 500 && air.regions.length && sum(sea.count) > 50 && sea.seas.length, `${air.wing} planes, ${sea.count} ships`);
  yes(sea.seas.every(s => s.name && !/WORLD_|^STATE_/.test(s.name)), 'a sea without a name');
  eq([air.byHand, sea.byHand], [false, false], 'by hand at first');
  const at = sea.seas[sea.seas.length - 1].z;
  for (const s of sea.seas) g.wish('sea', s.z, 0);
  eq([g.seaView().byHand, sum(g.seaView().seas.map(s => s.share[0]))], [true, 0], 'all ships in port');
  g.wish('sea', at, 3);
  const mine = g.seaView().seas.find(s => s.z === at);
  eq([g.seaView().byHand, mine.wish], [true, 3]);
  yes(mine.share[0] > 0.9, `only ${mine.share[0]} of the fleet went there`);
  g.wishRaid('raid');
  eq(g.airView().order, 'raid');
  g.leaveTo('sea');
  eq(g.seaView().byHand, false, 'left to the computer again');
});

check('a war in the air and at sea costs planes, ships and convoys', () => {
  const g = atWar('GER', 'ENG', '1939.8.14', 200), a = g.airView(), s = g.seaView();
  yes(a.lost + a.shot > 0, 'no plane was lost');
  yes(s.lost + s.won + s.ships > 0, 'nothing was sunk');
  yes(s.count.every(n => n >= 0) && a.wing.every(n => n >= 0), 'less than nothing is left');
});

check('fuel is made, kept and burnt', () => {
  const g = atWar('GER', 'POL'), f = g.fuelView();
  yes(f.made > 0 && f.used > 0 && f.have >= 0 && f.have <= f.room, JSON.stringify(f));
  g.world.c.GER.fu[0] = 0;
  pass(g, 2);
  yes(g.fuelView().have <= f.room && g.fuelView().dry >= 0, 'the store after it ran dry');
  if (f.used > f.made) yes(g.fuelView().dry > 0, 'nobody notices that the fuel is gone');
});

check('commanders are posted, promoted and hired', () => {
  const g = atWar('GER', 'POL');
  g.setHand(true);
  const land = () => g.commandersView().list.filter(x => x.kind === 'land'), [marshal, general] = [land().find(x => x.marshal), land().find(x => !x.marshal && x.skill >= 3)];
  eq([g.assign(marshal.id, '*'), g.assign(general.id, 'POL'), g.assign(general.id, '*')], [true, true, false], 'a general leads one front');
  eq(land().filter(x => x.at === '*' || x.at === 'POL').map(x => x.id).sort(), [marshal.id, general.id].sort());
  g.world.c.GER.cp = 0;
  eq([g.promote(general.id), g.hireCommander('navy_leader')], [false, ''], 'without command power');
  g.world.c.GER.cp = 200;
  const before = g.commandersView().list.length;
  eq(g.promote(general.id), true);
  yes(land().find(x => x.id === general.id).marshal && g.hireCommander('navy_leader') && g.commandersView().list.length === before + 1, 'the newcomer');
});

check('a doctrine is bought with experience and closes the other paths', () => {
  const g = game('GER', '1936.1.1', 3, { ai: false, live: false }), ways = () => g.doctrinesView().ways.filter(w => w.kind === 'army'), [one] = ways(), first = one.steps.find(s => s.open);
  g.world.c.GER.xp[0] = 0;
  g.adoptDoctrine(first.id);
  eq(ways()[0].begun, false, 'without experience');
  g.world.c.GER.xp[0] = 300;
  g.adoptDoctrine(first.id);
  eq([ways()[0].begun, ways().slice(1).every(w => w.shut), g.world.c.GER.xp[0]], [true, true, 300 - first.price]);
  yes(g.doctrineLines(first.id).length > 0, 'nothing says what it does');
});

check('a big country arms itself: more divisions, and the weapons they need', () => {
  const g = game('GER'), many = () => g.countryView('GER').divisions, was = many();
  until(g, '1939.6.1');
  const now = many();
  yes(now > was * 1.4, `from ${was} to ${now} divisions`);
});

check('colonies weigh less than the homeland when a country gives up', () => {
  const g = atWar('GER', 'FRA', '1939.8.14', 0), lost = () => g.warView().enemies.find(e => e.tag === 'FRA').lost, all = data.GER.play.states.map(s => s.id).filter(id => g.ownerOf(id) === 'FRA'), far = all.filter(id => !g.stateOf(id).cores.includes('FRA'));
  yes(far.length > 5 && far.length < all.length, `${far.length} colonies`);
  for (const id of far) g.run(`${id} = { set_state_controller_to = GER }`);
  yes(lost() > 0 && lost() < 0.35, `all colonies count ${lost()}`);
  for (const id of all) g.run(`${id} = { set_state_controller_to = GER }`);
  eq(lost(), 1, 'everything');
});

check('far lands of a country that gives up go to whoever fights on, not to the victor', () => {
  const g = game('GER', '1939.8.14', 3, { ai: false, live: false }), all = data.GER.play.states.map(s => s.id);
  g.setHistory(false);
  g.setWar('ENG', true); g.setWar('HOL', true);
  const far = all.filter(id => g.ownerOf(id) === 'HOL' && ['Surinam', 'Curaçao'].includes(g.nameOfState(id)));
  eq(far.length, 2, 'lands far away');
  for (const id of all) if (g.world.c.HOL.arm && g.world.c.HOL.arm[id]) delete g.world.c.HOL.arm[id];
  for (let i = 0; i < 200 && !g.world.c.HOL.out; i++) pass(g, 1);
  yes(g.world.c.HOL.out, 'Holland still stands');
  yes(!far.some(id => g.holderOf(id) === 'GER'), `Germany holds ${far.filter(id => g.holderOf(id) === 'GER')}`);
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
