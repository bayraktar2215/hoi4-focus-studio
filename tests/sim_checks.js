// Checks of the game rules in sim.js, without a browser. test_sim.py runs this file:
//   node tests/sim_checks.js
// Prints one line per check and exits with 1 when any of them failed.
const Sim = require('../sim.js');

const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const eq = (got, want, what = '') => {
  const [a, b] = [got, want].map(v => JSON.stringify(typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
  if (a !== b) throw new Error(`${what} got ${a}, wanted ${b}`);
};

const focus = (id, more = {}) => ({ id, title: id, cost: 1, groups: [], mutually: [], available: '', bypass: '', reward: '', extra: [], ...more });
const event = (id, more = {}) => ({ id, type: 'country_event', title: id, desc: '', picture: '', isTriggeredOnly: true, fireOnlyOnce: false, options: [{ label: 'ok', effect: '' }], extra: [], ...more });
// A country with 50 % stability whose ruling party nobody supports, where political power grows by exactly 2 a day.
const start = (focuses = [], { play = {}, events = [], options = {}, history = '' } = {}) => Sim.createGame({
  play: {
    tag: 'AAA', hasGame: true, start: `capital = 1 set_stability = 0.5 set_war_support = 0.5 ${history || 'set_politics = { ruling_party = neutrality } set_popularities = { democratic = 100 }'}`, ideas: {}, effects: {}, triggers: {}, characters: {}, traits: {}, opinions: {}, dynamic: {},
    ideologies: {}, categories: {}, decisions: [], states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 4 } }],
    tags: ['AAA', 'BBB'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [], ...play,
  },
  head: '', focuses, events, start: '1936.1.1',
}, { seed: 1, ...options }).reset();
const pp = (g) => g.view().pp;
const status = (g, ...ids) => ids.map(id => g.status(g.byId.get(id))).join(' ');

check('a focus takes seven days per cost and costs one political power a day', () => {
  const g = start([focus('A', { cost: 5, reward: 'add_political_power = 100' })]);
  g.play(10);
  eq(pp(g), 20, 'without a focus');
  g.begin('A');
  g.play(34);
  eq([status(g, 'A'), Math.round(pp(g))], ['active', 54], 'day 34');
  g.play(1);
  eq([status(g, 'A'), Math.round(pp(g))], ['done', 155], 'day 35');
});

check('prerequisites: every group is needed, one of a group is enough', () => {
  const g = start([focus('A'), focus('B'), focus('C'), focus('D', { groups: [['A', 'B'], ['C']] })]);
  eq(status(g, 'D'), 'locked');
  g.complete('B');
  eq(status(g, 'D'), 'locked', 'one group');
  g.complete('C');
  eq(status(g, 'D'), 'open', 'both groups');
});

check('a completed focus excludes its rivals', () => {
  const g = start([focus('A', { mutually: ['B'] }), focus('B', { mutually: ['A'] })]);
  g.complete('A');
  eq(status(g, 'A', 'B'), 'done excluded');
});

check('a bypassed focus gives no reward and opens what follows', () => {
  const g = start([focus('A', { bypass: 'has_country_flag = skip', reward: 'add_political_power = 100', extra: ['bypass_effect = { set_country_flag = skipped }'] }), focus('B', { groups: [['A']] })]);
  eq(status(g, 'A'), 'open');
  g.run('set_country_flag = skip');
  g.day();
  eq([status(g, 'A', 'B'), pp(g), g.test('has_country_flag = skipped')], ['bypassed open', 2, true]);
});

check('a focus is cancelled when its requirements stop being met, unless it says otherwise', () => {
  const need = { cost: 2, available: 'has_war = no' };
  const g = start([focus('A', need), focus('B', { ...need, extra: ['continue_if_invalid = yes', 'cancel_if_invalid = no'] }), focus('C', { ...need, extra: ['cancel_if_invalid = no'] })]);
  g.begin('A'); g.play(3); g.setWar('BBB', true); g.day();
  eq([g.world.focus, status(g, 'A')], [null, 'blocked'], 'cancelled');
  g.setWar('BBB', false); g.begin('B'); g.play(3); g.setWar('BBB', true); g.play(11);
  eq(status(g, 'B'), 'done', 'continued');
  g.setWar('BBB', false); g.begin('C'); g.play(3);
  const before = g.world.focus.p;
  g.setWar('BBB', true); g.play(5);
  eq(g.world.focus.p, before, 'paused');
  g.setWar('BBB', false); g.play(11);
  eq(status(g, 'C'), 'done', 'went on');
});

check('a hidden branch appears when the layout is refreshed', () => {
  const g = start([focus('A', { extra: ['allow_branch = { has_country_flag = shown }'] }), focus('B', { groups: [['A']] })]);
  eq(status(g, 'A', 'B'), 'hidden hidden');
  g.run('set_country_flag = shown');
  eq(status(g, 'A'), 'hidden', 'before the refresh');
  g.run('mark_focus_tree_layout_dirty = yes');
  eq(status(g, 'A', 'B'), 'open locked');
});

check('triggers combine as in the game', () => {
  const g = start([], { play: { triggers: { calm: 'has_war = no has_stability > 0.4' } } });
  const yes = ['always = yes', 'tag = AAA', 'NOT = { tag = BBB }', 'OR = { tag = BBB has_stability > 0.4 }', 'AND = { tag = AAA date < 1937.1.1 }', 'calm = yes', 'NOT = { calm = no }',
    'if = { limit = { tag = BBB } always = no } else = { tag = AAA }', 'hidden_trigger = { has_political_power < 1 }', 'num_of_civilian_factories = 4', 'BBB = { exists = no }', 'any_owned_state = { state = 1 }',
    'count_triggers = { amount = 1 tag = AAA tag = BBB }', 'custom_trigger_tooltip = { tooltip = x tag = AAA }', 'has_stability = 0.5'];
  const no = ['always = no', 'date > 1936.1.1', 'NOT = { tag = AAA tag = BBB }', 'OR = { tag = BBB has_war = yes }', 'has_completed_focus = X', 'calm = no', 'has_idea = X', 'all_owned_state = { NOT = { state = 1 } }'];
  for (const t of yes) eq(g.test(t), true, t);
  for (const t of no) eq(g.test(t), false, t);
});

check('effects: scopes, conditions, chance and scripted effects', () => {
  const g = start([], { play: { effects: { bonus: 'add_political_power = 7' } } });
  g.run('if = { limit = { tag = BBB } add_political_power = 1 } else_if = { limit = { tag = AAA } add_political_power = 10 } else = { add_political_power = 100 }');
  eq(pp(g), 10, 'if');
  g.run('bonus = yes hidden_effect = { add_political_power = 3 }');
  eq(pp(g), 20, 'scripted');
  g.run('BBB = { add_political_power = 99 } 1 = { add_manpower = 5 }');
  eq(pp(g), 20, 'another country');
  let hits = 0;
  for (let i = 0; i < 400; i++) { const was = pp(g); g.run('random_list = { 75 = { add_political_power = 0.01 } 25 = { } }'); if (pp(g) > was) hits++; }
  if (hits < 260 || hits > 340) throw new Error(`75 % happened ${hits} times in 400`);
});

check('variables and flags', () => {
  const g = start();
  g.run('set_variable = { gold = 5 } add_to_variable = { gold = 3 } multiply_variable = { gold = 2 } set_country_flag = { flag = brief days = 5 value = 1 } set_global_flag = world_flag');
  eq([g.test('check_variable = { gold = 16 }'), g.test('check_variable = { gold > 20 }'), g.test('has_country_flag = brief'), g.test('has_global_flag = world_flag')], [true, false, true, true]);
  g.run('add_political_power = gold');
  eq(pp(g), 16, 'a variable as value');
  g.play(6);
  eq(g.test('has_country_flag = brief'), false, 'expired flag');
});

check('spirits change the country, end in time and laws replace each other', () => {
  const law = (v) => ({ cat: 'economy', law: true, body: `modifier = { political_power_gain = ${v} }` });
  const g = start([], { play: { ideas: { calm: { cat: 'country', law: false, body: 'modifier = { stability_factor = 0.1 }' }, low: law(1), high: law(2) } } });
  g.run('add_timed_idea = { idea = calm days = 10 } add_ideas = low');
  eq(g.view().stability, 0.6, 'with the spirit');
  g.run('add_ideas = high');
  eq(g.view().ideas.map(i => i.id), ['calm', 'high']);
  g.play(11);
  eq([g.view().stability, g.view().ideas.map(i => i.id)], [0.5, ['high']], 'after it ended');
  g.run('swap_ideas = { remove_idea = high add_idea = low } add_ideas = nothing_like_this');
  eq([g.view().ideas.map(i => i.id), g.problems.size], [['low'], 1]);
});

check('events: delay, immediate, options with a condition, and what they do', () => {
  const g = start([], { events: [event('e.1', { extra: ['immediate = { set_country_flag = seen }'], options: [
    { label: 'no', effect: 'trigger = { tag = BBB } add_political_power = 1' }, { label: 'yes', effect: 'add_political_power = 50 country_event = { id = e.2 days = 2 }' }] }), event('e.2')] });
  g.run('country_event = { id = e.1 days = 3 }');
  g.play(2);
  eq(g.pending, null, 'too early');
  g.play(1);
  eq([g.pending.id, g.test('has_country_flag = seen'), g.pending.options.map(o => [o.label, o.open])], ['e.1', true, [['yes', true]]]);
  const was = pp(g);
  g.answer(g.pending.options[0].i);
  eq([g.pending, pp(g) - was], [null, 50]);
  g.play(2);
  eq(g.pending.id, 'e.2', 'the next event');
  g.run('country_event = e.404');
  eq(g.problems.size, 1, 'a missing event is reported');
});

check('events that fire by themselves wait for their trigger and fire once', () => {
  const g = start([], { events: [event('m.1', { isTriggeredOnly: false, fireOnlyOnce: true, extra: ['trigger = { has_country_flag = go }', 'mean_time_to_happen = { days = 1 }'] })] });
  g.play(100);
  eq(g.pending, null, 'without the trigger');
  g.run('set_country_flag = go');
  for (let i = 0; i < 60 && !g.pending; i++) g.day();
  eq(g.pending && g.pending.id, 'm.1');
  g.answer(0);
  g.play(200);
  eq(g.pending, null, 'only once');
});

check('decisions cost political power, last and come back', () => {
  const g = start([], { play: { categories: { cat: '' }, decisions: [['cat', 'talk', 'cost = 40 days_remove = 10 days_re_enable = 20 available = { has_war = no } complete_effect = { add_stability = 0.05 } remove_effect = { add_war_support = 0.1 } modifier = { political_power_gain = 1 }']] } });
  eq(g.takeDecision('talk'), false, 'too expensive');
  g.run('add_political_power = 40');
  eq([g.takeDecision('talk'), pp(g), g.view().stability], [true, 0, 0.55]);
  eq(g.view().power.gain, 3, 'its modifier');
  g.play(11);
  eq([g.view().warSupport, g.view().power.gain], [0.6, 2], 'after it ended');
  g.run('add_political_power = 100');
  eq(g.takeDecision('talk'), false, 'not again yet');
  g.play(21);
  eq(g.takeDecision('talk'), true, 'again');
});

check('a mission fails when its time is up and succeeds when its goal is met', () => {
  const mission = (id) => ['cat', id, `days_mission_timeout = 20 activation = { has_country_flag = ${id} } available = { has_stability > 0.7 } complete_effect = { set_country_flag = won } timeout_effect = { set_country_flag = lost }`];
  const make = () => start([], { play: { categories: { cat: '' }, decisions: [mission('m1')] } });
  const a = make(), b = make();
  for (const g of [a, b]) { g.run('set_country_flag = m1'); g.play(3); }
  b.run('add_stability = 0.4');
  for (const g of [a, b]) g.play(25);
  eq([a.test('has_country_flag = lost'), a.test('has_country_flag = won')], [true, false], 'failed');
  eq([b.test('has_country_flag = lost'), b.test('has_country_flag = won')], [false, true], 'won');
});

check('party support always adds up to 100 % and the government can change', () => {
  const g = start([], { history: 'set_politics = { ruling_party = democratic last_election = "1933.3.5" election_frequency = 48 elections_allowed = no } set_popularities = { democratic = 60 neutrality = 40 }' });
  g.run('add_popularity = { ideology = communism popularity = 0.3 }');
  eq(Object.values(g.view().pop).reduce((a, b) => a + b, 0), 100, 'sum');
  g.run('set_politics = { ruling_party = communism elections_allowed = no }');
  eq([g.view().gov, g.test('has_government = communism')], ['communism', true]);
});

check('a saved game goes on exactly as the original', () => {
  const focuses = Array.from({ length: 12 }, (_, i) => focus(`F${i}`, { groups: i ? [[`F${(i - 1) >> 1}`]] : [], reward: 'random_list = { 1 = { add_political_power = 5 } 1 = { add_stability = 0.01 } }' }));
  const g = start(focuses, { events: [event('m.1', { isTriggeredOnly: false, extra: ['mean_time_to_happen = { days = 40 }'], options: [{ label: 'a', effect: 'add_political_power = 1' }, { label: 'b', effect: '' }] })], options: { ai: true } });
  g.play(40);
  const saved = g.save();
  g.play(60);
  const first = g.save();
  g.load(saved);
  g.play(60);
  eq(g.save(), first);
});

check('what depends on the map is unknown until the player decides', () => {
  const g = start([focus('A', { available: 'controls_province = 77' })]);
  eq([status(g, 'A'), g.unknown.size], ['unsure', 1]);
  const id = [...g.unknown.keys()][0];
  g.assume(id, false);
  eq(status(g, 'A'), 'blocked');
  g.assume(id, true);
  eq(status(g, 'A'), 'open');
  g.run('spawn_the_fleet = yes');
  eq([...g.missing.keys()], ['spawn_the_fleet'], 'unknown commands are listed');
});

check('damaged code stops neither the game nor its descriptions', () => {
  const pieces = ['add_political_power = ', '= = {', 'if = { limit = { ', '} } }', 'random_list = { }', 'set_variable = { }', 'country_event = { }', 'add_ideas = { }', '"open', 'every_country = { limit = { } }', 'add_popularity = yes', '-5', '@x', 'date > soon', 'NOT = yes', 'OR = { }', 'set_politics = { }', 'PREV = { ROOT = { FROM = { } } }', 'division = { a = b }'];
  let seed = 5;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) {
    const code = Array.from({ length: 1 + next(5) }, () => pieces[next(pieces.length)]).join(' ');
    const g = start([focus('A', { available: code, reward: code, bypass: code })], { events: [event('e.1', { options: [{ label: 'a', effect: code }], extra: [`trigger = { ${code} }`] })] });
    try { g.describe(code); g.judge(code); g.complete('A'); g.fireEvent('e.1'); if (g.pending) g.answer(0); g.play(2); g.view(); } catch (e) { throw new Error(`${JSON.stringify(code)}: ${e.message}`); }
  }
});

check('a scripted effect that calls itself does not hang', () => {
  const g = start([], { play: { effects: { loop: 'add_political_power = 1 loop = yes loop = yes' }, triggers: { ring: 'ring = yes' } } });
  g.run('loop = yes');
  g.test('ring = yes');
  g.describe('loop = yes');
  g.judge('ring = yes');
  g.run('while_loop_effect = { limit = { always = yes } add_political_power = 1 }');
});

check('scopes: owner, PREV.PREV and FROM.FROM lead where the game leads', () => {
  const g = start([], { play: { states: [{ id: 1, name: 'STATE_1', mp: 1000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: {} }, { id: 2, name: 'STATE_2', mp: 1000, cat: 'city', owner: 'BBB', cores: ['BBB'], b: {} }] },
    events: [event('t.1', { options: [{ label: 'a', effect: 'BBB = { country_event = t.2 }' }] }), event('t.2', { options: [{ label: 'a', effect: 'FROM = { country_event = t.3 }' }] }), event('t.3', { options: [{ label: 'a', effect: 'FROM.FROM = { set_country_flag = far } FROM = { set_country_flag = near }' }] })] });
  g.run('1 = { owner = { add_political_power = 10 } }');
  eq(pp(g), 10, 'owner');
  g.run('BBB = { 2 = { transfer_state_to = PREV.PREV } }');
  eq(g.view().states, 2, 'PREV.PREV');
  g.run('country_event = t.1');
  g.answer(0);
  g.answer(0);
  eq([g.test('has_country_flag = far'), g.test('has_country_flag = near'), g.test('BBB = { has_country_flag = near }')], [true, false, true], 'FROM.FROM');
});

check('global variables belong to nobody, and a dynamic modifier follows its variable', () => {
  const g = start([], { play: { dynamic: { mood: 'icon = x political_power_gain = pp_var' } } });
  g.run('set_variable = { global.count = 1 } BBB = { add_to_variable = { global.count = 5 } } 1 = { set_variable = { size = 3 } clear_variable = size }');
  eq([g.test('check_variable = { global.count = 6 }'), g.test('has_variable = global.count'), g.test('1 = { has_variable = size }')], [true, true, false]);
  g.run('set_variable = { pp_var = 1 } add_dynamic_modifier = { modifier = mood }');
  eq(g.view().power.gain, 3);
  g.run('set_variable = { pp_var = 4 }');
  eq(g.view().power.gain, 6, 'after the change');
});

check('lists: adding, reading, looping and scripts written by scripts', () => {
  const g = start();
  g.run('add_to_array = { array = global.club value = AAA } add_to_array = { global.club = BBB } add_to_array = { nums = 4 } add_to_array = { nums = 6 }');
  eq([g.test('is_in_array = { array = global.club value = BBB }'), g.test('check_variable = { nums^num = 2 }'), g.test('check_variable = { nums^1 = 6 }')], [true, true, true]);
  g.run('for_each_loop = { array = nums value = n add_to_variable = { sum = n } } for_each_scope_loop = { array = global.club set_country_flag = member }');
  eq([g.view().variables.sum, g.test('BBB = { has_country_flag = member }')], [10, true]);
  g.run('for_loop_effect = { start = 1 end = 4 value = k add_to_variable = { steps = k } } meta_effect = { text = { set_country_flag = made_[WHAT] } WHAT = "[?nums^0]" }');
  eq([g.view().variables.steps, g.test('has_country_flag = made_4')], [6, true]);
  g.run('remove_from_array = { nums = 4 } resize_array = { array = nums value = 0 index = 3 }');
  eq(g.view().variables.nums, '[6, 0, 0]');
  g.load(g.save());
  eq(g.test('check_variable = { nums^num = 3 }'), true, 'saved');
});

check('events of other countries stay away, those that only mention one do not', () => {
  const own = (id, trigger, more = '') => event(id, { file: 'x', isTriggeredOnly: false, fireOnlyOnce: true, options: [], extra: [`trigger = { ${trigger} }`, `mean_time_to_happen = { days = 1 ${more} }`] });
  const g = start([], { events: [own('t.1', 'NOT = { tag = GER }'), own('t.2', 'has_war = no', 'modifier = { factor = 2 original_tag = GER }'), own('t.3', 'tag = GER')] });
  g.play(400);
  eq(['t.1', 't.2', 't.3'].map(id => Boolean(g.world.fired[id])), [true, true, false]);
});

check('chances of a random list can be raised by a modifier', () => {
  const g = start();
  for (let i = 0; i < 2000; i++) g.run('random_list = { 10 = { modifier = { add = 10 always = yes } add_to_variable = { hit = 1 } } 80 = { } }');
  const share = g.view().variables.hit / 2000;
  if (Math.abs(share - 0.2) > 0.03) throw new Error(`hit ${share}, wanted 0.2`);
});

check('what was wrong while loading is still reported in every new game', () => {
  const g = start([focus('A', { available: 'OR = yes', reward: 'random_list = 5' })]);
  eq(g.problems.size, 2);
  g.reset();
  eq(g.problems.size, 2, 'after a new game');
});

check('the trial plays many games and finds the focus that is never taken', () => {
  const r = Sim.study({ ...{ play: { tag: 'AAA', start: 'set_stability = 0.5', ideas: {}, effects: {}, triggers: {}, characters: {}, traits: {}, opinions: {}, dynamic: {}, ideologies: {}, categories: {}, decisions: [], states: [], tags: ['AAA'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [] } },
    head: '', events: [], start: '1936.1.1', focuses: [focus('A'), focus('B', { groups: [['A']], mutually: ['C'] }), focus('C', { groups: [['A']], mutually: ['B'], aiWillDo: 'factor = 0', extra: ['ai_will_do = { factor = 0 }'] })] }, { runs: 20, until: '1936.6.1' });
  eq(r.focuses.map(f => [f.id, f.n]), [['A', 20], ['B', 20], ['C', 0]]);
});

let failed = 0;
for (const [name, fn] of checks) {
  let problem = '';
  try { fn(); } catch (e) { problem = e.message; failed++; }
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `\n       ${problem}` : ''}`);
}
process.exit(failed ? 1 : 0);
