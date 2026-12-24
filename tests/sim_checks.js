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

const holds = (value, what) => { if (!value) throw new Error(what); };

const focus = (id, more = {}) => ({ id, title: id, cost: 1, groups: [], mutually: [], available: '', bypass: '', reward: '', extra: [], ...more });
const event = (id, more = {}) => ({ id, type: 'country_event', title: id, desc: '', picture: '', isTriggeredOnly: true, fireOnlyOnce: false, options: [{ label: 'ok', effect: '' }], extra: [], ...more });
// A country with 50 % stability whose ruling party nobody supports, where political power grows by exactly 2 a day.
const madeOf = (focuses = [], { play = {}, events = [], history = '', more = {} } = {}) => ({
  play: {
    tag: 'AAA', hasGame: true, start: `capital = 1 set_stability = 0.5 set_war_support = 0.5 ${history || 'set_politics = { ruling_party = neutrality } set_popularities = { democratic = 100 }'}`, ideas: {}, effects: {}, triggers: {}, characters: {}, traits: {}, opinions: {}, dynamic: {},
    ideologies: {}, categories: {}, decisions: [], states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 4 } }],
    tags: ['AAA', 'BBB'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [], ...play,
  },
  head: '', focuses, events, start: '1936.1.1', ...more,
});
const start = (focuses, about = {}) => Sim.createGame(madeOf(focuses, about), { seed: 1, ...about.options }).reset();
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

check('what comes from outside the mod keeps its share of the luck, waits without a mistake, and leaves the quiet world quiet', () => {
  const often = (outside) => {
    const g = start([], { events: [event('mm.1', { options: [{ label: 'a', effect: 'add_to_variable = { n = 1 }' }] })], play: { extra: false, left: { events: outside }, onActions: [['on_daily', 'random_events = { 90 = g.1 10 = mm.1 }']] }, options: { calm: true, ai: true } });
    for (let i = 0; i < 400; i++) { g.day(); while (g.pending) g.answer(0); }
    return [g.view().variables.n || 0, g.skipped.get('g.1') || 0, g.problems.size];
  };
  const [mine, passed, wrong] = often(['g.1']);
  eq([mine > 15 && mine < 70, passed > 300, wrong], [true, true, 0]);
  eq(often([])[0], 400, 'an event that is nowhere takes no share');
  // A decision of the game, and an event of the game that was on its way when only the mod was left.
  const g = start([], { play: { extra: false, left: { events: [], decisions: ['gd'] } } });
  g.run('activate_decision = gd');
  eq([g.skipped.get('gd'), g.problems.size], [1, 0]);
  const before = start([], { events: [event('g.2')], play: { extra: true } });
  before.run('country_event = { id = g.2 days = 5 }');
  const after = start([], { play: { extra: false, left: { events: [] } } });
  after.load(before.save());
  after.play(8);
  eq([after.skipped.get('g.2'), after.problems.size], [1, 0]);
  // Great moments: only the mod's own open a window in the quiet world, unless more than the mod is in play.
  for (const [extra, shown] of [[false, 0], [true, 1], [undefined, 1]]) {
    const w = start([], { play: { extra }, options: { calm: true } });
    w.run('BBB = { declare_war_on = { target = AAA type = annex_everything } }');
    eq(w.log.filter(x => x.s).length > 0 ? 1 : 0, shown, String(extra));
  }
});

check('a condition that is computed does not count among those that the player answers', () => {
  const g = start([]);
  eq(['has_attache_from', 'num_volunteers', 'is_fully_decrypted', 'network_strength', 'has_naval_control', 'no_such_word'].map(k => g.grade('trigger', k)), ['full', 'full', 'full', 'full', 'asked', 'unknown']);
  g.run('add_history_entry = { key = done } ai_message = hello add_ace = { name = X }');
  eq([[...g.missing.keys()].join(' '), g.problems.size], ['add_ace', 0], 'what only concerns the display is no gap');
});

check('what is within reach holds the trees that a script here can load, not those of other countries', () => {
  const wood = (id) => ({ head: `id = ${id}`, focuses: [focus(`${id}_1`), focus(`${id}_2`)] });
  const g = start([focus('A', { reward: 'load_focus_tree = second' })], { more: { woods: { second: wood('second'), foreign: wood('foreign') } }, play: { loads: ['second'] } });
  eq(g.parts().filter(x => x.kind === 'focus').map(x => x.id), ['A', 'second_1', 'second_2']);
});

check('an event from outside the mod is named once and does not happen; an unknown one is a mistake', () => {
  const g = start([focus('A', { reward: 'country_event = base.1' })], { events: [event('own.1')], play: { left: { events: ['base.1'], copies: 0 } } });
  g.run('country_event = base.1 country_event = { id = base.1 days = 2 } country_event = own.1 country_event = none.1');
  for (let i = 0; i < 4; i++) { g.day(); while (g.pending) { eq(g.pending.id, 'own.1'); g.answer(0); } }
  eq([...g.skipped], [['base.1', 2]]);
  eq([g.log.filter(x => x.kind === 'skip').length, [...g.problems.keys()].map(x => /none\.1/.test(x))], [1, [true]]);
  g.reset();
  eq(g.skipped.size, 0);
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

check('trials play the same games again, follow the way they are given, and tell how the games ended', () => {
  const data = madeOf([focus('A', { reward: 'add_stability = 0.1 set_variable = { gold = 7 }' }), focus('B', { groups: [['A']], mutually: ['C'] }), focus('C', { groups: [['A']], mutually: ['B'], reward: 'add_ideas = calm_spirit' })], { play: { ideas: { calm_spirit: { cat: 'country', body: '' } } } });
  const about = { runs: 12, until: '1936.6.1', calm: true }, taken = (r) => r.focuses.map(f => f.n);
  const free = Sim.study(data, about);
  eq(Sim.study(data, about), free, 'the same twice');
  eq(taken(free)[1] > 0 && taken(free)[2] > 0, true, 'both ways are gone');
  eq([taken(Sim.study(data, { ...about, first: ['A', 'B'] })), taken(Sim.study(data, { ...about, first: ['A', 'C'] }))], [[12, 12, 0], [12, 0, 12]]);
  eq([Math.round(free.sums.stability / 12 * 100), free.sums['var:gold'] / 12, free.sums.civ / 12, free.ideas.calm_spirit], [60, 7, 4, taken(free)[2]]);
});

/* ----- government, economy, research, balances of power and windows of the mod */

const STATES = [{ id: 1, name: 'One', mp: 1000000, cat: 'megalopolis', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 6, arms_factory: 4 }, r: { steel: 10 } }];
const LAWS = {
  peace: { cat: 'economy', law: true, body: 'default = yes cost = 150 modifier = { consumer_goods_factor = 0.3 }' },
  total: { cat: 'economy', law: true, body: 'cost = 150 available = { has_war = yes } modifier = { consumer_goods_factor = 0.1 }' },
  works: { cat: 'industrial_concern', designer: true, body: 'cost = 100 research_bonus = { industry = 0.5 }' },
};
const PEOPLE = {
  anna: 'name = "Anna" advisor = { slot = political_advisor idea_token = anna_pol cost = 150 traits = { clever } } advisor = { slot = theorist idea_token = anna_theory cost = 50 allowed = { always = yes } available = { not_already_hired_except_as = theorist } }',
  bert: 'name = "Bert" advisor = { slot = political_advisor idea_token = bert_pol cost = 100 }',
};
const governed = (more = {}) => start([], { play: { states: STATES, ideas: LAWS, characters: PEOPLE, traits: { clever: 'political_power_factor = 0.5' }, ...more.play }, history: `recruit_character = anna recruit_character = bert ${more.history || ''}`, options: more.options });
const offer = (g, cat, id) => g.offers(cat).find(o => o.id === id);

check('an advisor costs political power, works while in office and can be dismissed', () => {
  const g = governed();
  eq(offer(g, 'political_advisor', 'anna_pol').state, 'poor');
  eq(g.appoint('anna_pol'), false, 'without power');
  g.run('add_political_power = 200');
  const daily = g.view().power.daily;
  g.appoint('anna_pol');
  eq([pp(g), g.view().power.daily - daily], [50, 1], 'cost and trait');
  eq([g.test('has_idea = anna_pol'), g.test('is_political_advisor_hired = yes') !== undefined], [true, true]);
  eq(offer(g, 'theorist', 'anna_theory').state, 'blocked', 'only one office');
  g.dismiss('anna_pol');
  eq([g.view().power.daily - daily, g.test('has_idea = anna_pol')], [0, false], 'dismissed');
});

check('a law replaces the one before it and waits for its conditions', () => {
  const g = governed();
  g.run('add_political_power = 200');
  eq([g.test('has_idea = peace'), offer(g, 'economy', 'total').state], [true, 'blocked'], 'the default law');
  g.setWar('BBB', true);
  g.appoint('total');
  eq([g.test('has_idea = total'), g.test('has_idea = peace'), pp(g)], [true, false, 50]);
});

check('consumer goods take civilian factories, the others build', () => {
  const g = governed();
  const e = g.economy();
  eq([e.goods.factories, e.spare], [3, 3], '30 % of ten factories');
  eq(g.order('industrial_complex', 1, 1), 1, 'added');
  // 10800 points at 3 factories with 5 points a day each
  eq(g.economy().queue[0].days, 720);
  g.play(720);
  eq([g.view().factories.civ, g.economy().queue.length], [7, 0], 'built');
});

check('a state has room only for as many buildings as its category allows', () => {
  const g = governed({ play: { states: [{ ...STATES[0], cat: 'rural' }] } });
  eq([g.sites('industrial_complex').length, g.order('industrial_complex', 1, 1), g.economy().queue.length], [0, 0, 0]);
});

const TECHS = {
  wheels: { cost: 1, year: 1936, folder: 'industry_folder', cats: ['industry'], to: ['engines'], mods: 'political_power_gain = 1' },
  engines: { cost: 1, year: 1937, folder: 'industry_folder', cats: ['industry'] },
};
check('research takes 100 days per cost, more when it is ahead of its time, and opens what follows', () => {
  const g = governed({ play: { techs: TECHS }, history: 'set_research_slots = 2' });
  eq(g.techOffers().map(t => [t.id, t.days]), [['wheels', 100]]);
  g.startResearch('wheels');
  g.play(99);
  eq(g.test('has_tech = wheels'), false);
  g.play(1);
  eq([g.test('has_tech = wheels'), g.techOffers().map(t => t.id)], [true, ['engines']]);
  if (!(g.techOffers()[0].days > 150)) throw new Error('1937 is not later than 1936');
  g.run('add_tech_bonus = { name = x bonus = 1 uses = 1 category = industry }');
  const { days } = g.techOffers()[0];
  g.startResearch('engines');
  eq([g.research().slots.find(s => s.id).days, g.research().bonuses.length], [days, 0], 'the bonus is used up');
});

const BALANCE = 'initial_value = 0 left_side = L right_side = R range = { id = even min = -0.5 max = 0.5 } side = { id = L range = { id = l_wins min = -1 max = -0.5 modifier = { political_power_gain = 1 } on_activate = { set_country_flag = left_won } } } side = { id = R range = { id = r_wins min = 0.5 max = 1 } }';
check('a balance of power moves between its ranges, which act on the country', () => {
  const g = governed({ play: { bops: { scale: BALANCE } }, history: 'set_power_balance = { id = scale }' });
  const { gain } = g.view().power;
  g.run('add_power_balance_value = { id = scale value = -0.6 }');
  eq([g.balances()[0].v, g.balances()[0].ranges.find(r => r.on).id, g.view().power.gain - gain], [-0.6, 'l_wins', 1]);
  eq([g.test('has_country_flag = left_won'), g.test('power_balance_value = { id = scale value < -0.5 }'), g.test('is_power_balance_in_range = { id = scale range = l_wins }')], [true, true, true]);
  g.run('add_power_balance_value = { id = scale value = -3 }');
  eq(g.balances()[0].v, -1, 'not beyond the end');
});

const PLAY = {
  guis: { bank: 'context_type = player_context window_name = "bank_window" visible = { has_country_flag = bank_open } effects = { bank_take_click = { add_to_variable = { gold = 10 } add_to_array = { bills = gold } } bank_take_shift_click = { add_to_variable = { gold = 100 } } bill_pay_click = { subtract_from_variable = { gold = bill } } } triggers = { bank_take_click_enabled = { check_variable = { gold < 25 } } bank_note_visible = { check_variable = { gold > 5 } } } dynamic_lists = { bank_bills = { array = bills value = bill entry_container = "bill_entry" } }' },
  windows: {
    bank_window: 'name = "bank_window" size = { width = 200 height = 100 } instantTextBoxType = { name = "bank_note" text = "Gold: [?gold]" } buttonType = { name = "bank_take" buttonText = "Take" } gridboxType = { name = "bank_bills" slotsize = { width = 200 height = 20 } }',
    bill_entry: 'name = "bill_entry" buttonType = { name = "bill_pay" buttonText = "Pay [?bill]" }',
  },
};
check('a window of the mod opens, shows its variables and its buttons work', () => {
  const g = governed({ play: PLAY });
  const parts = () => { const all = []; (function walk(n) { all.push(n); (n.kids || []).forEach(walk); })(g.window('bank').root); return all; };
  const click = (name, how) => g.clickWindow('bank', parts().filter(n => n.clicks && n.key.endsWith(name))[0].key, how);
  eq(g.windows().length, 0, 'closed');
  g.run('set_country_flag = bank_open');
  eq(g.windows().map(w => w.id), ['bank']);
  eq(parts().some(n => n.text && /^Gold/.test(n.text)), false, 'the note is hidden');
  click('bank_take'); click('bank_take');
  eq(g.view().variables.gold, 20);
  eq(parts().filter(n => n.text).map(n => n.text), ['Gold: 20', 'Take', 'Pay 10', 'Pay 20']);
  click('bill_pay');
  eq(g.view().variables.gold, 10, 'the first entry');
  click('bank_take', 'shift');
  eq([g.view().variables.gold, parts().find(n => n.key.endsWith('bank_take')).off], [110, true]);
  click('bank_take');
  eq(g.view().variables.gold, 110, 'a disabled button does nothing');
});

check('a saved game keeps its government, buildings, research and balances', () => {
  const make = () => governed({ play: { techs: TECHS, bops: { scale: BALANCE } }, history: 'set_research_slots = 2 set_power_balance = { id = scale set_value = 0.2 }' });
  const g = make();
  g.run('add_political_power = 500');
  g.appoint('anna_pol'); g.appoint('works'); g.order('arms_factory', 1, 2); g.startResearch('wheels'); g.play(40);
  const h = make();
  h.load(g.save());
  g.play(1000); h.play(1000);
  const plain = (x) => JSON.stringify({ ...JSON.parse(x.save()), logged: 0 });  // the log itself is not part of a saved game
  eq(plain(h) === plain(g), true);
  eq([h.view().factories.mil, h.test('has_tech = wheels')], [6, true]);
});

check('the computer appoints, builds and researches when it is told to', () => {
  const g = governed({ play: { techs: TECHS }, history: 'set_research_slots = 1' });
  g.run('add_political_power = 500');
  for (const what of ['gov', 'build', 'tech']) g.setAuto(what, true);
  g.play(120);
  eq([g.view().ideas.filter(i => i.job).length > 1, g.economy().queue.length > 0, g.test('has_tech = wheels')], [true, true, true]);
});

check('games of older versions go on, also when the mod has lost a building since', () => {
  const g = governed({ history: 'set_research_slots = 1' });
  g.run('add_political_power = 500');
  g.play(20);
  const old = JSON.parse(g.save());
  for (const t in old.c) for (const k of ['men', 'roles', 'que', 'lab', 'bon', 'res', 'bop']) delete old.c[t][k];
  Object.assign(old, { v: 2 });
  delete old.auto;
  const h = governed({ history: 'set_research_slots = 1' });
  h.load(JSON.stringify(old));
  h.play(1);
  eq([h.world.day - h.world.start, h.economy().queue.length], [21, 0]);
  const yard = { cost: 100, max: 5, shared: false }, own = (buildings) => governed({ play: { buildings } });
  const k = own({ mint: yard, arms_factory: { ...yard, shared: true } });
  k.order('mint', 1); k.order('arms_factory', 1);
  const l = own({ arms_factory: { ...yard, shared: true } });
  l.load(k.save());
  eq(l.economy().queue.map(q => q.b), ['arms_factory'], 'what is gone leaves the queue');
});

check('modifiers follow the variables and values that they are made of', () => {
  const dynamic = { mine: 'political_power_gain = my_gain', works: 'political_power_gain = num_of_civilian_factories' };
  const gain = (g) => g.view().power.gain;
  const g = start([], { play: { dynamic } });
  g.run('set_variable = { my_gain = 4 } add_dynamic_modifier = { modifier = mine }');
  eq(gain(g), 6);
  g.run('set_variable = { my_gain = stability }');
  eq(gain(g), 2.5, 'a value that asks for the modifiers itself');
  g.run('set_variable = { my_gain = 9 } clamp_variable = { var = my_gain max = not_set }');
  eq(gain(g), 2, 'clamped');
  const h = start([], { play: { dynamic } });
  h.run('add_dynamic_modifier = { modifier = works }');
  const before = gain(h);
  h.run('1 = { add_building_construction = { type = industrial_complex level = 1 instant_build = yes } }');
  h.day();
  eq(gain(h) - before, 1, 'one factory more');
});

check('a sub-technology is researched after its parent, not together with it', () => {
  const g = governed({ play: { techs: { plane: { cost: 1, subs: ['carrier_plane'] }, carrier_plane: { cost: 1 } } }, history: 'set_research_slots = 1' });
  eq(g.techOffers().map(t => t.id), ['plane']);
  g.startResearch('plane');
  g.play(100);
  eq([g.test('has_tech = plane'), g.test('has_tech = carrier_plane'), g.techOffers().map(t => t.id)], [true, false, ['carrier_plane']]);
});

check('an answer to an unknown condition of an advisor counts at once', () => {
  const g = governed({ play: { characters: { ...PEOPLE, cora: 'advisor = { slot = political_advisor idea_token = cora_pol allowed = { strange_trigger = 1 } cost = 10 }' } }, history: 'recruit_character = cora' });
  eq(Boolean(offer(g, 'political_advisor', 'cora_pol')), true);
  g.assume('AAA|strange_trigger = 1', false);
  eq(Boolean(offer(g, 'political_advisor', 'cora_pol')), false);
});

check('new traits of a sitting advisor act at once', () => {
  const g = governed({ play: { traits: { clever: 'political_power_gain = 1', wise: 'political_power_gain = 3' } } });
  const role = (trait, more = '') => g.run(`add_advisor_role = { character = anna advisor = { slot = theorist idea_token = anna_new cost = 1 traits = { ${trait} } } ${more} }`);
  const before = g.view().power.gain;
  role('clever', 'activate = yes');
  eq(g.view().power.gain - before, 1);
  role('wise');
  eq(g.view().power.gain - before, 3);
});

// A country with ten military factories, two dockyards and some steel.
const GEAR = {
  rifle: { arch: 1, cost: 0.5, res: { steel: 1 } }, rifle_1: { of: 'rifle', year: 1934, on: 1 }, rifle_2: { of: 'rifle', from: 'rifle_1', year: 1936, cost: 1, res: { steel: 2 } },
  gun: { arch: 1, cost: 4, res: { tungsten: 1 } }, gun_1: { of: 'gun', on: 1 }, ship: { arch: 1, cost: 500, sea: 1 }, ship_1: { of: 'ship', on: 1 },
};
const armed = ({ play = {}, history = '', b = {}, r = { steel: 40 } } = {}) => start([], {
  history: `set_politics = { ruling_party = neutrality } set_popularities = { democratic = 100 } add_manpower = 10000 ${history}`,
  play: {
    equipment: GEAR, techs: { better_rifle: { cost: 1, gives: ['rifle_2'] } }, units: { foot: { mp: 1000, days: 90, need: { rifle: 100 } } },
    states: [{ id: 1, name: 'STATE_1', mp: 9000000, cat: 'city', owner: 'AAA', cores: ['AAA'], r, b: { industrial_complex: 20, arms_factory: 10, dockyard: 2, ...b } }, { id: 2, name: 'STATE_2', mp: 5, cat: 'city', owner: 'BBB', cores: ['BBB'], r: { tungsten: 40 }, b: {} }], ...play,
  },
});
const TEMPLATE = 'division_template = { name = "Guard" regiments = { foot = { x = 0 y = 0 } foot = { x = 0 y = 1 } } }';

check('a production line makes more as its efficiency grows', () => {
  const g = armed();
  eq(g.gearOffers().map(o => o.id), ['gun_1', 'rifle_1', 'ship_1']);
  g.makeLine('rifle_1');
  let [l] = g.production().lines;
  eq([l.n, l.efficiency, l.weekly], [5, 0.1, 5 * 4.5 * 0.1 * 7 / 0.5]);
  g.play(100);
  [l] = g.production().lines;
  eq(Math.abs(l.efficiency - Math.sqrt(0.01 + 2 * 0.001 * 100 * 0.25)) < 0.005, true, `after 100 days: ${l.efficiency}`);
});

check('a line without its resources is slower until they are bought', () => {
  const g = armed();
  g.makeLine('gun_1');
  let [l] = g.production().lines;
  eq([l.lack.map(x => x.n), l.penalty], [[5], 0.05]);
  const spare = g.economy().spare;
  eq(g.trade('tungsten', 1), true);
  [l] = g.production().lines;
  eq([l.lack, l.penalty, spare - g.economy().spare], [[], 0, 1], 'one civilian factory buys eight');
  g.trade('tungsten', -1);
  eq(g.production().lines[0].penalty, 0.05, 'given back');
});

check('a new model is made once its technology is known, and old lines can move to it', () => {
  const g = armed();
  g.setAuto('arms', true);
  eq(g.production().lines.some(l => l.id === 'rifle_1'), true);
  g.run('set_technology = { better_rifle = 1 }');
  g.play(100);
  eq([g.production().lines.some(l => l.id === 'rifle_2'), g.production().lines.some(l => l.id === 'rifle_1')], [true, false]);
});

check('scripts add to the stockpile and ask about it', () => {
  const g = armed();
  g.run('add_equipment_to_stockpile = { type = rifle_1 amount = 300 } add_equipment_to_stockpile = { type = rifle_1 amount = -50 }');
  eq([g.production().stock.map(s => [s.id, s.n]), g.test('has_equipment = { rifle > 249 }'), g.test('has_equipment = { rifle > 250 }')], [[['rifle_1', 250]], true, false]);
});

check('a division trains with people and equipment, and joins when both are there', () => {
  const g = armed({ history: TEMPLATE });
  const free = g.army().manpower;
  g.run('add_equipment_to_stockpile = { type = rifle_1 amount = 150 }');
  g.train('Guard', 1);
  eq(free - g.army().manpower, 2000, 'people');
  g.play(120);
  eq([g.army().divisions, g.army().training[0].armed], [0, 0.75], 'fifty rifles are missing');
  g.run('add_equipment_to_stockpile = { type = rifle_1 amount = 50 }');
  g.play(2);
  eq([g.army().divisions, g.army().training.length, g.test('has_army_size = { size > 0 }')], [1, 0, true]);
});

check('a cancelled training gives people and equipment back', () => {
  const g = armed({ history: TEMPLATE }), free = g.army().manpower;
  g.run('add_equipment_to_stockpile = { type = rifle_1 amount = 150 }');
  g.train('Guard', 1);
  g.play(3);
  eq([g.production().stock.length, g.army().manpower], [0, free - 2000], 'while it trains');
  g.untrain(0);
  eq([g.production().stock.map(s => s.n), g.army().training.length, g.army().manpower], [[150], 0, free]);
});

check('equipment without a price is never made, and one the files do not have is not judged', () => {
  const g = armed({ play: { equipment: { ...GEAR, free_1: { of: 'free', on: 1 } } } });
  g.run('add_equipment_production = { equipment = { type = free_1 } requested_factories = 5 } add_equipment_to_stockpile = { type = tank_1 amount = 900 }');
  eq([g.production().lines.length, [...g.problems.keys()].length], [0, 1]);
  eq(['tank', 'rifle'].map(k => g.test(`has_equipment = { ${k} > 500 }`)), [null, false]);
});

check('a missing army file leaves the number of divisions open', () => {
  const g = armed({ history: 'oob = "AAA_1936"' });
  eq([g.test('has_army_size = { size > 10 }'), [...g.problems.keys()].length], [null, 1]);
});

check('efficiency stays below its limit, also when the limit falls', () => {
  const g = armed({ play: { ideas: { plan: { cat: 'country', body: 'modifier = { production_factory_max_efficiency_factor = 0.4 }' } } } });
  g.run('add_ideas = plan add_equipment_production = { equipment = { type = rifle_1 } requested_factories = 2 efficiency = 100 }');
  const seen = [g.production().lines[0].efficiency];
  g.run('remove_ideas = plan');
  eq([...seen, g.production().lines[0].efficiency], [0.9, 0.5]);
});

check('the computer plans anew when it is switched on, with one line for each kind', () => {
  const g = armed();
  g.setAuto('arms', true); g.setAuto('arms', false);
  while (g.production().lines.length) g.dropLine(0);
  g.setAuto('arms', true);
  eq(g.production().lines.length > 0, true);
  const h = armed();
  h.run('set_technology = { better_rifle = 1 }');
  h.makeLine('rifle_1'); h.sizeLine(0, 2); h.makeLine('rifle_2');
  h.setAuto('arms', true);
  eq(h.world.c.AAA.lines.filter(l => l.e.startsWith('rifle')).map(l => l.e), ['rifle_2']);
});

check('divisions are dismissed by template, and disbanded ones give back what they had', () => {
  const g = armed({ history: `${TEMPLATE} create_unit = { division = "name = \\"A\\" division_template = \\"Guard\\"" owner = AAA count = 3 }` }), men = g.army().manpower;
  g.run('delete_unit = { state = 2 disband = yes }');
  eq([g.army().divisions, g.missing.has('delete_unit')], [3, false]);  // none stands there
  g.run('delete_unit = { division_template = "Guard" disband = yes }');
  eq([g.army().divisions, g.army().manpower - men, g.production().stock.map(s => s.n)], [0, 6000, [600]]);
});

check('a new design changes the price at once', () => {
  const g = armed({ play: { equipment: { ...GEAR, sight: { mod: 1, cost: 40 } } } }), make = (m) => g.run(`create_equipment_variant = { name = "Mk" type = rifle_1 modules = { a = ${m} } }`);
  make('none'); g.makeLine('rifle_1#Mk');
  const before = g.production().lines[0].weekly;
  make('sight');
  eq(g.production().lines[0].weekly < before / 50, true);
});

check('a game saved before there was an army gets the one of the start', () => {
  const at = { history: 'oob = "AAA_1936"', play: { orders: { AAA_1936: { templates: ['name = "Guard" regiments = { foot = { x = 0 y = 0 } }'], divisions: { Guard: 12 }, run: '' } } } }, g = armed(at), W = JSON.parse(g.save()), c = W.c.AAA;
  W.v = 3;
  for (const k of ['tpl', 'div', 'stock', 'lines', 'trn', 'own', 'imp']) delete c[k];
  const h = armed(at);
  h.load(W);
  eq([h.army().divisions, h.test('has_army_size = { size > 10 }')], [12, true]);
});

check('divisions are counted by their type: what at least half of the battalions are', () => {
  const foot = { mp: 1, days: 1, need: {}, cat: ['category_light_infantry', 'infantry'] }, tank = { mp: 1, days: 1, need: {}, cat: ['armor'] };
  const g = armed({ history: 'oob = "A"', play: { units: { foot, tank }, orders: { A: { templates: ['name = "Foot" regiments = { foot = { x = 0 y = 0 } foot = { x = 0 y = 1 } tank = { x = 0 y = 2 } }', 'name = "Tank" regiments = { tank = { x = 0 y = 0 } foot = { x = 0 y = 1 } }'], divisions: { Foot: 7, Tank: 2 }, run: '' } } } });
  eq(['size > 8', 'size > 6 type = infantry', 'size > 9 type = infantry', 'size > 1 type = armor', 'size > 2 type = armor'].map(x => g.test(`has_army_size = { ${x} }`)), [true, true, false, true, false]);
});

check('production and the army survive saving', () => {
  const g = armed({ history: TEMPLATE });
  g.makeLine('rifle_1'); g.trade('tungsten', 1); g.train('Guard', 2); g.play(30);
  const s = g.save(), h = armed({ history: TEMPLATE });
  h.load(s);
  g.play(200); h.play(200);
  eq(h.save() === g.save(), true);
});

check('numbers from the defines of the mod replace the usual ones', () => {
  const g = armed({ play: { defines: { BASE_FACTORY_SPEED_MIL: 9, FOCUS_POINT_DAYS: 1 } } });
  g.makeLine('rifle_1');
  eq(g.production().lines[0].weekly, 5 * 9 * 0.1 * 7 / 0.5);
  const h = start([focus('A', { cost: 5 })], { play: { defines: { FOCUS_POINT_DAYS: 1 } } });
  h.begin('A');
  h.play(5);
  eq(status(h, 'A'), 'done');
});

check('plain numbers are not taken for states', () => {
  const g = start([focus('A', { available: 'num_of_controlled_states > 2', reward: 'set_variable = { state_count = 3 } set_variable = { var = state value = 1 }' })], {
    play: { states: [1, 2, 3].map(id => ({ id, name: `STATE_${id}`, mp: 1, cat: 'city', owner: 'AAA', cores: [], b: {} })) },
  });
  eq(g.statesOf('A'), []);
});

check('the states a focus speaks of are found, chances are not taken for states', () => {
  const g = start([focus('A', { reward: 'random_list = { 1 = { add_stability = 0.1 } } take = yes', available: 'controls_state = 3' }), focus('B', { reward: 'random_list = { 1 = { } }' })], {
    play: { effects: { take: 'transfer_state = 2' }, states: [1, 2, 3].map(id => ({ id, name: `STATE_${id}`, mp: 1, cat: 'city', owner: id === 1 ? 'AAA' : 'BBB', cores: [], b: {} })) },
  });
  eq([g.statesOf('A').sort(), g.statesOf('B')], [[2, 3], []]);
  const { moves } = g;
  g.run('take = yes');
  eq([g.ownerOf(2), g.moves > moves, g.stateView(2).mine], ['AAA', true, true]);
});

/* War. A row of states: AAA holds 1 to 3, BBB 4 to 6, CCC 7; the island 8 belongs to DDD. */
const GUARD = [['foot', 'foot', 'foot', 'foot', 'foot', 'foot'], []], FOOT = { mp: 1000, days: 90, need: { rifle: 100 }, w: { sp: 4, hp: 25, og: 60, mo: 0.3, wd: 2 } };
const ROW = { ids: [1, 2, 3, 4, 5, 6, 7, 8], near: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6], coast: [1, 0, 0, 0, 0, 0, 1, 1], x: [10, 20, 30, 40, 50, 60, 70, 40], y: [10, 10, 10, 10, 10, 10, 10, 40], w: 200, terrain: Array(8).fill('plains') };
const atWar = ({ mine = 6, theirs = 2, live = false, ground = ROW, options = {}, b = {}, gov = 'fascism', others = {}, play = {}, seed = 1 } = {}) => {
  const owner = { 1: 'AAA', 2: 'AAA', 3: 'AAA', 4: 'BBB', 5: 'BBB', 6: 'BBB', 7: 'CCC', 8: 'DDD' }, men = (list) => ({ at: Object.fromEntries(Object.entries(list).map(([id, n]) => [id, { Guard: n }])), t: { Guard: GUARD } });
  const orders = (n) => ({ templates: [`name = "Guard" regiments = { ${'foot = { x = 0 y = 0 } '.repeat(6)}}`], divisions: { Guard: n }, run: '', at: { 3: { Guard: n } } });
  const g = Sim.createGame({
    play: {
      tag: 'AAA', hasGame: true, start: 'capital = 1 set_stability = 0.5 set_war_support = 0.5 oob = "AAA_1936" set_politics = { ruling_party = democratic } set_popularities = { democratic = 100 } add_manpower = 200000', ideas: {}, effects: {}, triggers: {}, characters: {}, dynamic: {}, equipment: { rifle: { ...GEAR.rifle, w: { sa: 6, ha: 1, de: 22, br: 3 } }, rifle_1: GEAR.rifle_1 }, units: { foot: FOOT }, techs: {},
      ideologies: { democratic: '', fascism: '', communism: '', neutrality: '' }, categories: {}, decisions: [], tags: ['AAA', 'BBB', 'CCC', 'DDD'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [],
      states: ROW.ids.map(id => ({ id, name: `STATE_${id}`, mp: 3000000, cat: 'city', owner: owner[id], cores: [owner[id]], vp: id === 1 || id === 6 ? 20 : 5, b: { infrastructure: 5, industrial_complex: 5, arms_factory: 5, ...(ROW.coast[id - 1] ? { naval_base: 5 } : {}), ...(b[id] || {}) } })),
      orders: { AAA_1936: orders(mine) },
      nations: { BBB: [['', { cap: 6, oob: 'BBB', st: 0.6, ws: 0.6, gov, pop: { [gov]: 100 } }]], CCC: [['', { cap: 7, oob: 'CCC', st: 0.6, ws: 0.6, gov: 'democratic', pop: { democratic: 100 } }]], DDD: [['', { cap: 8, oob: 'DDD', st: 0.6, ws: 0.6, gov: 'democratic', pop: { democratic: 100 } }]] },
      armies: { BBB: men({ 4: theirs }), CCC: men({ 7: 2 }), DDD: men({ 8: 1 }), ...others }, ...play,
    },
    head: '', focuses: [], events: [], start: '1936.1.1', ...(ground ? { ground } : {}),
  }, { seed, live, ...options }).reset({ seed });
  g.takeStops();
  return g;
};
const until = (g, end, days = 900) => { let n = 0; while (n < days && !end(g)) { g.day(); n++; } return n; };

check('troops stand where the mod puts them, and march to a state next to it in a few days', () => {
  const g = atWar({ mine: 4 });
  eq([g.armySize(3), g.armySize(1), g.warView().divisions, g.warView().known], [4, 0, 4, true]);
  const days = g.sendTroops(3, 2, 3);
  eq([days > 0 && days < 8, g.armySize(3), g.groundView(2).coming.map(c => c.n)], [true, 1, [3]]);
  g.play(days);
  eq([g.armySize(2), g.armySize(3), g.groundView(2).stacks[0].manual], [3, 1, true]);
  eq(g.sendTroops(2, 5), 0, 'not into a foreign country at peace');
});

check('the stronger side wins the battle, takes the state and leaves it with its owner until the peace', () => {
  const g = atWar({ mine: 8, theirs: 1 });
  g.setHand(true);
  g.setWar('BBB', true);
  eq([g.relationTo('BBB'), g.groundView(4).enemy, g.groundView(4).odds > 1.5], ['enemy', true, true]);
  eq(g.attackState(4), true);
  until(g, () => g.holderOf(4) === 'AAA', 120);
  eq([g.holderOf(4), g.ownerOf(4), g.groundView(4).occupied], ['AAA', 'BBB', true]);
  eq(g.warView().enemies[0].lost > 0, true, 'counts towards giving up');
});

check('a few divisions do not break through many', () => {
  const g = atWar({ mine: 2, theirs: 9 });
  g.setHand(true);
  g.setWar('BBB', true);
  eq(g.groundView(4).odds < 0.6, true);
  g.play(60);
  eq(g.holderOf(4), 'BBB');
});

check('rough land and forts help who defends', () => {
  const odds = (o) => { const g = atWar({ mine: 6, theirs: 3, ...o }); g.setWar('BBB', true); return g.groundView(4).odds; };
  const flat = odds({}), hills = odds({ ground: { ...ROW, terrain: Array(8).fill('mountain') } }), fort = odds({ b: { 4: { bunker: 5 } } });
  eq([hills < flat, fort < flat], [true, true], `${flat} ${hills} ${fort}`);
});

check('a crowd in one state gets less supply than a few divisions', () => {
  const few = atWar({ mine: 4 }), many = atWar({ mine: 90 });
  for (const g of [few, many]) g.play(12);
  eq([few.groundView(3).stacks[0].food, many.groundView(3).stacks[0].food < 0.8], [1, true], String(many.groundView(3).stacks[0].food));
});

check('the generals win a war by themselves; the beaten country gives up and the peace waits for the player', () => {
  const g = atWar({ mine: 14, theirs: 2 });
  g.setWar('BBB', true);
  g.setStance('BBB', 'attack');
  until(g, () => g.world.deal || g.world.over);
  eq([Boolean(g.world.deal), g.world.deal && g.world.deal.l, g.takeStops().some(s => s.kind === 'peace')], [true, ['BBB'], true]);
  const v = g.peaceView();
  eq([v.points > 0, v.losers[0].states.map(s => s.id).sort()], [true, [4, 5, 6]]);
  eq(g.peaceCost({ BBB: { take: [4] } }), v.losers[0].states.find(s => s.id === 4).price);
  g.makePeace({ BBB: { take: [4], puppet: true } });
  eq([g.ownerOf(4), g.ownerOf(6), g.relationTo('BBB'), g.world.deal, g.view().wars], ['AAA', 'BBB', 'subject', null, []]);
  eq([5, 6].map(id => g.holderOf(id)), ['BBB', 'BBB'], 'the rest is given back');
});

check('nobody takes more at the peace table than the points allow', () => {
  const g = atWar({ mine: 14, theirs: 2 });
  g.setWar('BBB', true);
  until(g, () => g.world.deal);
  g.world.deal.w[0][1] = g.peaceView().losers[0].states.find(s => s.id === 4).price;
  g.makePeace({ BBB: { take: [4, 5, 6] } });
  eq([4, 5, 6].map(id => g.ownerOf(id)), ['AAA', 'BBB', 'BBB']);
});

check('a country without an army loses everything, and the game is over', () => {
  const g = atWar({ mine: 0, theirs: 12 });
  g.setWar('BBB', true);
  until(g, () => g.world.over);
  const { day } = g.world;
  eq([g.world.over > 0, g.ownerOf(1), g.takeStops().some(s => s.kind === 'over')], [true, 'BBB', true]);
  g.day();
  eq(g.world.day, day, 'time stands still');
});

check('troops that were sent by hand stay until they are given back to the generals', () => {
  const g = atWar({ mine: 6, theirs: 2 });
  g.setWar('BBB', true);
  g.play(g.sendTroops(3, 1, 2));
  g.play(40);
  eq(g.armySize(1) >= 2, true, `${g.armySize(1)} at 1`);
  g.releaseTroops(1);
  eq(g.groundView(1).stacks[0].manual, false);
});

check('an attack can be stopped', () => {
  const g = atWar({ mine: 6, theirs: 4 });
  g.setHand(true);
  g.setWar('BBB', true);
  g.attackState(4);
  g.play(2);
  eq(g.warView().battles.map(b => [b.id, b.mine]), [[4, 'a']]);
  g.haltAttack(4);
  eq(g.warView().battles, []);
});

check('without a map wars are fought too', () => {
  const g = atWar({ mine: 14, theirs: 1, ground: null });
  g.setWar('BBB', true);
  until(g, () => g.world.deal || g.world.over);
  eq([g.hasGround, Boolean(g.world.deal)], [false, true]);
});

check('a white peace gives everybody back what is theirs', () => {
  const g = atWar({ mine: 8, theirs: 1 });
  g.setWar('BBB', true);
  until(g, () => g.holderOf(4) === 'AAA', 120);
  g.setWar('BBB', false);
  eq([g.holderOf(4), g.view().wars, Object.keys(g.world.bat).length], ['BBB', [], 0]);
  g.play(5);
  eq(g.country('AAA').arm[4], undefined, 'nobody stays behind');
});

check('troops leave the land of an ally who is one no more', () => {
  const g = atWar({ mine: 6 });
  g.run('create_faction = FRIENDS add_to_faction = BBB');
  eq([g.relationTo('BBB'), g.sendTroops(3, 4, 4)], ['ally', 0], 'not in peace');
  g.setHand(true);
  g.setWar('CCC', true);
  g.play(g.sendTroops(3, 4, 4));
  eq(g.armySize(4), 4);
  g.run('leave_faction = yes');
  eq([g.relationTo('BBB'), g.armySize(4), g.armySize(1) + g.armySize(3)], ['other', 0, 6]);
});

check('troops that turn to another attack leave no empty battle behind', () => {
  const g = atWar({ mine: 8, theirs: 4 });
  g.setHand(true);
  g.setWar('BBB', true);
  g.play(g.sendTroops(3, 2, 2));
  g.attackState(4);
  g.sendTroops(3, 2);
  eq(Object.keys(g.world.bat), []);
});

check('diplomacy: a justified war, a pact that stands in its way, an ally who comes along', () => {
  const g = atWar({ mine: 6, theirs: 2 }), can = (t, id) => { const d = g.dealings(t).find(x => x.id === id); return d ? !d.stop : null; };
  eq([can('BBB', 'justify'), can('BBB', 'war')], [false, null], 'no power yet');
  g.run('add_political_power = 500');
  g.run('set_politics = { ruling_party = fascism }');
  eq([can('BBB', 'justify'), g.deal('BBB', 'justify'), g.justifying().on], [true, true, 'BBB']);
  until(g, () => !g.justifying(), 400);
  eq([can('BBB', 'war'), g.takeStops().some(s => s.kind === 'warn')], [true, true]);
  g.country('CCC').op.AAA = { n: 100 };
  g.country('CCC').gov = 'fascism';
  g.world.threat = 80;
  eq([g.dealings('CCC').find(d => d.id === 'join').answer.sum > 0, g.deal('CCC', 'join'), g.relationTo('CCC')], [true, true, 'ally']);
  g.deal('BBB', 'war');
  eq([g.relationTo('BBB'), g.country('CCC').wars], ['enemy', ['BBB']]);
  eq(g.dealings('BBB').map(d => d.id), ['peace']);
});

check('other countries only act on their own when they are let', () => {
  const threat = (live) => { const g = atWar({ live, theirs: 14, mine: 3 }); g.play(1400); return g.log.filter(l => l.kind === 'world' || l.kind === 'war').length; };
  eq([threat(false), threat(true) > 0], [0, true]);
});

check('a letter waits for its answer', () => {
  const g = atWar({ live: true });
  g.world.mail.push({ k: 'join', from: 'CCC', d: g.world.day });
  eq([g.letter.k, g.letter.name], ['join', 'CCC']);
  g.reply(false);
  eq([g.letter, g.relationTo('CCC')], [null, 'other']);
});

check('a war goes the same way again after saving and loading', () => {
  const play = (stops) => {
    const g = atWar({ mine: 9, theirs: 7, live: true, seed: 4 });
    g.setWar('BBB', true);
    for (let i = 0; i < 260; i++) { g.day(); if (stops && i % 13 === 0) g.load(g.save()); }
    return g.save();
  };
  eq(play(true) === play(false), true);
});

check('a game saved before wars were fought opens, with the armies of the mod', () => {
  const g = atWar({ mine: 5 }), W = JSON.parse(g.save());
  W.v = 4;
  for (const k of ['bat', 'just', 'mail', 'deal', 'over', 'dice', 'asked', 'live', 'hand']) delete W[k];
  for (const c of Object.values(W.c)) for (const k of ['arm', 'mov', 'on', 'pot', 'agg', 'out', 'sc', 'dead', 'at0', 'post']) delete c[k];
  const h = atWar({ mine: 5 });
  h.load(W);
  h.setWar('BBB', true);
  h.play(30);
  eq([h.warView().divisions >= 4, h.warView().enemies.length, h.warView().live], [true, 1, false]);
});

check('a study does not fight wars, so that it stays quick', () => {
  const reward = 'declare_war_on = { target = BBB type = annex_everything }', g = atWar({ mine: 1, theirs: 9 });
  eq(g.warKnown, true);
  const r = Sim.study({ play: { tag: 'AAA', hasGame: true, start: 'capital = 1', ideas: {}, effects: {}, triggers: {}, characters: {}, dynamic: {}, ideologies: {}, categories: {}, decisions: [], tags: ['AAA', 'BBB'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [], states: [{ id: 1, name: 'A', mp: 9, cat: 'city', owner: 'AAA', cores: [], b: {} }, { id: 2, name: 'B', mp: 9, cat: 'city', owner: 'BBB', cores: [], b: {} }] }, head: '', focuses: [focus('A', { reward }), focus('B', { groups: [['A']] })], events: [], start: '1936.1.1' }, { runs: 3, until: '1938.1.1' });
  eq(r.focuses.map(f => f.n), [3, 3]);
});

check('whoever gave up and was freed by a friend can fight and make peace again', () => {
  const g = atWar({ mine: 1, theirs: 9, others: { CCC: { at: { 7: { Guard: 60 } }, t: { Guard: GUARD } } } });
  g.run('create_faction = X add_to_faction = CCC');
  g.setWar('BBB', true); g.run('CCC = { declare_war_on = { target = BBB type = x } }');
  for (const id of [1, 2, 3]) g.run(`${id} = { set_state_controller_to = BBB }`);
  Object.assign(g.country('AAA'), { out: 1, arm: {}, mov: [], div: {} });
  until(g, () => !g.country('AAA').wars.length || g.world.over, 900);
  eq([g.world.over || 0, g.country('AAA').out, g.countryView('AAA').states > 0, g.country('AAA').wars.length], [0, 0, true, 0]);
});

check('a separate peace does not leave a beaten country at war for ever', () => {
  const g = atWar({ mine: 1, theirs: 9, others: { CCC: { at: { 7: { Guard: 1 } }, t: { Guard: GUARD } } } });
  g.setWar('BBB', true); g.setWar('CCC', true);
  g.country('BBB').out = 1;
  for (const id of [4, 5, 6]) g.run(`${id} = { set_state_controller_to = AAA }`);
  g.run('white_peace = CCC');
  eq([g.country('BBB').wars, Boolean(g.world.deal)], [['AAA'], true], 'the table for the one that gave up');
  g.makePeace({});
  eq([g.country('BBB').wars, g.country('BBB').out, g.world.deal], [[], 0, null]);
});

check('two enemies that give up on the same day get a table each', () => {
  const g = atWar({ mine: 14, theirs: 1 });
  g.setWar('BBB', true); g.setWar('CCC', true);
  for (const id of [4, 5, 6, 7]) g.run(`${id} = { set_state_controller_to = AAA }`);
  for (const t of ['BBB', 'CCC']) Object.assign(g.country(t), { out: 1, arm: {}, mov: [] });
  g.run('white_peace = DDD'); g.setWar('DDD', true); g.run('white_peace = DDD');
  const first = g.world.deal.l[0];
  g.makePeace({});
  eq([first, g.world.deal && g.world.deal.l[0]], ['BBB', 'CCC']);
  g.makePeace({});
  eq([g.country('AAA').wars, g.world.deal], [[], null]);
});

check('a script that makes a beaten country a puppet frees it from the war and the alliance', () => {
  const g = atWar({ mine: 14, theirs: 1 });
  g.run('BBB = { create_faction = Y add_to_faction = CCC }');
  g.setWar('BBB', true);
  g.country('BBB').out = 1;
  g.run('puppet = BBB');
  const c = g.country('BBB');
  eq([c.out, c.wars, c.lord, c.fac], [0, [], 'AAA', '']);
});

check('a country at war that loses its last state to a script is gone, with its letters', () => {
  const g = atWar({ mine: 6 });
  g.setWar('BBB', true);
  g.world.mail.push({ k: 'peace', from: 'BBB', d: g.world.day });
  for (const id of [4, 5, 6]) g.run(`CCC = { transfer_state = ${id} }`);
  eq([g.country('AAA').wars, g.country('BBB').gone, g.world.mail.length], [[], 1, 0]);
});

check('a new template counts at once, and the same after loading', () => {
  const odds = (reload) => {
    const g = atWar({ mine: 6, theirs: 3 });
    g.setHand(true); g.setWar('BBB', true); g.groundView(4);
    g.run(`division_template = { name = "Guard" regiments = { ${'foot = { x = 0 y = 0 } '.repeat(20)}} }`);
    if (reload) g.load(g.save());
    return g.groundView(4).odds;
  };
  const before = (() => { const g = atWar({ mine: 6, theirs: 3 }); g.setHand(true); g.setWar('BBB', true); return g.groundView(4).odds; })();
  eq([odds(false) === odds(true), odds(false) > before * 1.5], [true, true]);
});

check('troops in the land of a friend stay there in peace, also after loading', () => {
  const g = atWar({ mine: 6 });
  g.run('create_faction = X add_to_faction = CCC');
  g.country('AAA').arm = { 7: { d: { Guard: 6 }, o: 1, h: 1, g: 5 } };
  g.load(g.save());
  g.play(5); g.groundView(7);
  eq([g.armySize(7), g.armySize(1)], [6, 0]);
  g.load(g.save());
  eq(g.armySize(7), 6);
  g.run('DDD = { transfer_state = 7 }');
  eq([g.armySize(7), g.armySize(1)], [0, 6], 'not when the state is given to somebody else');
});

check('nobody marches on or stands in a foreign country after a peace', () => {
  const g = atWar({ mine: 2, theirs: 6 });
  g.setHand(true); g.setWar('BBB', true); g.play(2);
  const c = g.country('BBB');
  c.mov.push({ from: 4, to: 6, d: { Guard: 2 }, o: 1, h: 1, at: g.world.day + 3 });
  g.run('white_peace = BBB');
  eq([c.mov.length, Object.keys(c.arm).every(id => g.holderOf(Number(id)) === 'BBB')], [0, true]);
});

check('the member of an alliance decides itself once its leader has made peace', () => {
  const g = atWar({ mine: 6 });
  g.run('CCC = { create_faction = Y add_to_faction = BBB }');
  g.setWar('BBB', true); g.setWar('CCC', true);
  const stop = () => g.dealings('BBB').find(d => d.id === 'peace').stop;
  eq(stop(), 'İttifakının lideri karar verir');
  g.run('white_peace = CCC');
  eq(stop() === 'İttifakının lideri karar verir', false);
});

check('an army is built up again in peace', () => {
  const g = atWar({ mine: 14, theirs: 2 });
  g.setWar('BBB', true); until(g, () => g.world.deal); g.makePeace({ BBB: { take: [] } });
  const before = g.countryView('BBB').divisions;
  g.play(700);
  eq([before < 2, g.countryView('BBB').divisions > 4], [true, true]);
});

check('without equipment in the mod you have as many planes and ships as your enemy', () => {
  const g = atWar({ mine: 6, theirs: 6, play: { equipment: {} }, b: { 1: { dockyard: 5 }, 4: { dockyard: 5 } } });
  g.play(400);
  g.setWar('BBB', true);
  g.day();
  const a = g.airView(), s = g.seaView(), w = g.warView();
  holds(a.wing[0] > 100 && a.wing[0] === a.enemies[0].n[0], `${a.wing} against ${a.enemies[0].n}`);
  holds(s.navy[0] > 0 && Math.abs(w.sea) < 0.1 && Math.abs(w.air) < 0.1, `sea ${w.sea}, air ${w.air}`);
  g.play(60);
  holds(g.airView().wing.every(n => n > 0) && Math.abs(g.warView().air) < 0.3, `later ${g.airView().wing}, air ${g.warView().air}`);
});

check('land without an owner is no country', () => {
  const g = atWar({ mine: 6 });
  g.world.s[8] = { ...g.stateView(8), owner: '', cores: [], b: {}, res: {} };
  g.load(g.save());
  g.sendTroops(3, 8); g.setWar('BBB', true); g.play(3);
  eq(Boolean(g.world.c['']), false);
});

check('a misspelt command is told apart from one that is only not simulated', () => {
  const odd = (reward, play = {}) => start([focus('A', { reward })], { play }).strangeNames().map(x => [x.kind, x.key, x.real, x.misplaced, x.near, x.from[0]]);
  eq(odd('add_politcal_power = 5'), [['effect', 'add_politcal_power', false, false, 'add_political_power', 'focus:A']]);
  eq(odd('if = { limit = { has_waar = yes } add_stability = 0.1 }'), [['trigger', 'has_waar', false, false, 'has_war', 'focus:A']]);
  eq(odd('add_ace = { name = x }').map(x => x.slice(1, 3)), [['add_ace', true]], 'the game has it');
  eq(odd('has_war = yes').map(x => x.slice(1, 4)), [['has_war', false, true]], 'a condition among the effects');
  eq(odd('my_own_script = yes'), [['effect', 'my_own_script', false, false, '', 'focus:A']]);
  eq(odd('my_own_script = yes', { effects: { my_own_script: 'add_stability = 0.1' } }), [], 'a script of the mod');
  eq(odd('brand_new_effect = 1', { words: { effect: ['brand_new_effect'] } }).map(x => x[2]), [true], 'from the documentation of the game');
});

check('everything is tried once, each on the first day', () => {
  const mod = { play: { tag: 'AAA', start: 'capital = 1', ideas: {}, effects: {}, triggers: {}, scriptedTexts: {}, traits: {}, tech: {}, opinions: {}, characters: {}, ideologies: {}, categories: {}, decisions: [], states: [], tags: ['AAA'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [] },
    head: '', focuses: [focus('A', { reward: 'add_political_power = 10 country_event = nowhere.1' }), focus('B', { reward: 'add_stability = 0.1' })], events: [event('t.1', { options: [{ label: 'x', effect: 'add_ideas = no_such_idea' }] })], start: '1936.1.1' };
  const r = Sim.tryAll(mod), said = Object.fromEntries(r.wrong.map(x => [x.text, x.from]));
  eq(r.count >= 3, true, `${r.count} tried`);
  eq([said['Event bulunamadı: nowhere.1'], said['Milli ruh bulunamadı: no_such_idea']], [['focus:A'], ['event:t.1']]);
  const english = Sim.tryAll(mod, { words: { 'Event bulunamadı: {0}': 'No such event: {0}' } }).wrong.map(x => x.text);
  holds(english.includes('No such event: nowhere.1'), `in English: ${english}`);
});

check('what a command has changed is told in words', () => {
  const g = atWar(), told = (code, scope) => { const old = g.look(); g.run(code, scope); return g.changes(old).join(' | '); };
  holds(/Politik Güç: 0 → 50/.test(told('add_political_power = 50')), 'power');
  holds(/AAA.*→.*BBB|BBB/.test(told('BBB = { transfer_state = 2 }')), 'a state changes hands');
  holds(/x_flag/.test(told('set_country_flag = x_flag')), 'a flag');
  holds(/ateşkes: CCC/.test(told('set_truce = { target = CCC days = 30 }')), 'a truce');
  eq(told('if = { limit = { always = no } add_stability = 0.1 }'), '');
  holds(/Yeni ülke: .*, 1 eyalet, 3 tümen/.test(told('start_civil_war = { ideology = fascism size = 0.5 states = { 3 } }')), 'a new country in one line');
});

check('a truce, rules, compliance and the like are kept and asked for', () => {
  const g = atWar({ live: true });
  g.run('set_truce = { target = BBB days = 20 } set_rule = { can_create_factions = no } add_to_tech_sharing_group = club add_nuclear_bombs = 2 2 = { add_compliance = 30 add_resistance = 10 set_demilitarized_zone = yes set_building_level = { type = arms_factory level = 1 } }');
  g.load(g.save());
  eq(['has_truce_with = BBB', 'can_declare_war_on = BBB', 'has_rule = can_create_factions', 'has_rule = can_puppet', 'is_in_tech_sharing_group = club', 'num_of_nukes = 2', '2 = { compliance = 30 }', '2 = { resistance > 9 is_demilitarized_zone = yes }', '2 = { non_damaged_building_level = { building = arms_factory level < 2 } }'].map(c => g.test(c)),
    [true, false, false, null, true, true, true, true, true]);
  eq(g.test('state_population_k = 3000', 1), true);
  g.play(25);
  eq([g.test('has_truce_with = BBB'), g.test('can_declare_war_on = BBB')], [false, true], 'the truce has ended');
  eq([g.test('strength_ratio = { tag = BBB ratio > 1 }'), g.test('ic_ratio = { tag = BBB ratio < 1 }'), g.test('state_population_k > 3000', 1)], [true, true, true], 'and the people have become a few more');
});

check('whoever changes sides brings the troops home', () => {
  const g = atWar({ others: { CCC: { at: { 7: { Guard: 2 }, 8: { Guard: 1 } }, t: { Guard: GUARD } } } });
  g.run('puppet = CCC', 'DDD');
  g.setWar('BBB', true); g.play(2);
  g.run('set_autonomy = { target = CCC autonomy_state = autonomy_puppet }', 'AAA');
  for (const id in g.world.c.CCC.arm) holds(['CCC', 'AAA'].includes(g.holderOf(+id)), `CCC stands at ${id} of ${g.holderOf(+id)}`);
});

check('a civil war splits the lands, the army and the planes, and one side gets it all', () => {
  const g = atWar({ mine: 12 }), men = (t) => Object.values(g.world.c[t].arm).reduce((n, a) => n + Object.values(a.d).reduce((x, y) => x + y, 0), 0), before = men('AAA');
  g.run('start_civil_war = { ideology = communism size = 0.4 states = { 3 } }');
  const r = Object.keys(g.world.c).find(t => g.world.c[t].was === 'AAA');
  eq([g.stateView(3).owner, g.countryView(r).gov, g.test('has_civil_war = yes'), g.test('original_tag = AAA', r), g.test('is_dynamic_country = yes', r), g.test('has_war_with = AAA', r)], [r, 'communism', true, true, true, true]);
  eq(men('AAA') + men(r), before, 'nobody is lost');
  eq(men(r), Math.round(before * 0.4), 'two fifths go over');
  holds(!g.warView().enemies.length || g.world.c.AAA.wars.includes(r), 'they fight');
  const saved = g.save();
  g.run(`annex_country = { target = ${r} }`);
  eq([g.stateView(3).owner, g.world.c.AAA.wars, g.test('has_civil_war = yes'), g.world.over || 0], ['AAA', [], false, 0], 'the country wins');
  g.load(saved);
  g.run('annex_country = { target = AAA }', r);
  eq([g.stateView(1).owner, Boolean(g.world.over)], [r, true], 'the played country is lost');
});

check('elsewhere the winner of a civil war goes on as the country itself', () => {
  const g = atWar();
  g.run('start_civil_war = { ideology = democratic size = 0.5 states = { 6 } }', 'BBB');
  const r = Object.keys(g.world.c).find(t => g.world.c[t].was === 'BBB');
  eq([g.countryView('BBB').gov, g.stateView(6).owner], ['fascism', r]);
  g.run('annex_country = { target = BBB }', r);
  eq([g.countryView('BBB').gov, g.stateView(6).owner, g.stateView(4).owner, g.world.c.BBB.wars, Boolean(g.world.c[r].gone)], ['democratic', 'BBB', 'BBB', [], true]);
  eq([g.stateView(6).rule || null, g.world.c.BBB.wing !== g.world.c[r].wing || !g.world.c[r].wing], [null, true], 'at home, and nothing is shared');
  g.play(5);
});

// Two countries that both have a tree; nobody is played.
const world = (trees, { play = {}, events = [], options = {} } = {}) => Sim.createGame({
  play: {
    tag: Sim.OBSERVER || 'Z0Z', hasGame: true, start: '', ideas: {}, effects: {}, triggers: {}, characters: {}, traits: {}, opinions: {}, dynamic: {}, statics: {}, bops: {}, scriptedTexts: {}, ideologies: {}, categories: {}, decisions: [],
    states: [['AAA', 1], ['BBB', 2]].map(([owner, id]) => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner, cores: [owner], b: { industrial_complex: 4 } })), nations: { AAA: [['', { cap: 1, gov: 'neutrality' }]], BBB: [['', { cap: 2, gov: 'neutrality' }]] },
    tags: ['AAA', 'BBB'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [], ...play,
  },
  head: '', focuses: [], events, trees, start: '1936.1.1',
}, { seed: 1, live: true, ...options }).reset();
const flags = (g, t) => Object.keys(g.world.c[t].fl).sort();

check('nobody is played: every country takes its own focuses, events and decisions', () => {
  const g = world([
    { tag: 'AAA', head: '', focuses: [focus('A1', { reward: 'set_country_flag = first country_event = two.1' }), focus('A2', { groups: [['A1']], reward: 'set_country_flag = second BBB = { country_event = two.2 }' })] },
    { tag: 'BBB', head: '', focuses: [focus('B1', { reward: 'set_country_flag = other' })] },
  ], { events: [
    event('two.1', { options: [{ label: 'never', effect: 'set_country_flag = never', extra: ['ai_chance = { factor = 0 }'] }, { label: 'always', effect: 'set_country_flag = always', extra: ['ai_chance = { factor = 1 }'] }] }),
    event('two.2', { options: [{ label: 'ok', effect: 'set_country_flag = asked' }] }),
  ] });
  for (let i = 0; i < 40; i++) g.day();
  eq([flags(g, 'AAA'), flags(g, 'BBB')], [['always', 'first', 'second'], ['asked', 'other']]);
  eq([g.watched, g.pending, g.world.c.Z0Z === undefined || !g.exists('Z0Z')], [true, null, true]);
  eq([g.treeOf('AAA').focuses.length, g.statuses('AAA'), g.statuses('BBB')], [2, ['done', 'done'], ['done']]);
});

check('a super event of a mod is one for who watches, with its own words and picture', () => {
  const g = world([{ tag: 'AAA', head: '', focuses: [focus('A1', { reward: 'country_event = superevent.1' })] }], { events: [event('superevent.1', { title: 'The Great Day', desc: 'It has come.', picture: 'GFX_great' })] });
  for (let i = 0; i < 40; i++) g.day();
  const [s] = g.takeStops().filter(x => x.kind === 'super' && x.k === 'mod');
  eq([s && s.title, s && s.text, s && s.pic, s && s.a], ['The Great Day', 'It has come.', 'GFX_great', 'AAA']);
  eq(g.log.filter(x => x.s && x.s.k === 'mod').length, 1, 'in the diary');
});

check('who is not played knows its own political power, factories and experience', () => {
  const g = world([{ tag: 'AAA', head: '', focuses: [
    focus('rich', { available: 'has_political_power > 900', reward: 'set_country_flag = rich' }),
    focus('mills', { available: 'num_of_civilian_factories > 3 num_of_factories < 5 amount_research_slots > -1 has_army_experience < 1', reward: 'set_country_flag = mills' }),
  ] }]);
  for (let i = 0; i < 40; i++) g.day();
  eq(flags(g, 'AAA'), ['mills']);
  eq([g.test('has_political_power > 900', 'AAA'), g.test('has_political_power < 900', 'AAA'), g.test('command_power > 1', 'AAA') !== null], [false, true, true]);
});

check('a focus that cannot be cancelled waits for its conditions, also elsewhere', () => {
  const g = world([{ tag: 'AAA', head: '', focuses: [focus('wait', { available: 'NOT = { has_country_flag = stop }', extra: ['cancel_if_invalid = no'], reward: 'set_country_flag = done' })] }]);
  for (let i = 0; i < 9; i++) g.day();
  g.run('set_country_flag = stop', 'AAA');
  for (let i = 0; i < 40; i++) g.day();
  eq(flags(g, 'AAA'), ['stop'], 'not yet');
  g.run('clr_country_flag = stop', 'AAA');
  for (let i = 0; i < 8; i++) g.day();
  eq(flags(g, 'AAA'), ['done']);
});

check('event targets belong to the chain of events they were saved in', () => {
  const send = (who, name) => ({ tag: who, head: '', focuses: [focus(`${who}1`, { reward: `${name} = { save_event_target_as = friend } country_event = { id = t.1 days = 3 }` })] });
  const g = world([send('AAA', 'BBB'), send('BBB', 'AAA')], { events: [event('t.1', { options: [{ label: 'x', effect: 'event_target:friend = { set_country_flag = hit }' }] })] });
  for (let i = 0; i < 40; i++) g.day();
  eq([flags(g, 'AAA'), flags(g, 'BBB')], [['hit'], ['hit']]);
  // Those saved when the event came are there for the answer, days later and after loading.
  const h = start([], { events: [event('t.2', { options: [{ label: 'x', effect: 'event_target:me = { set_country_flag = asked }' }], extra: ['immediate = { ROOT = { save_event_target_as = me } }'] })] });
  h.fireEvent('t.2');
  h.load(h.save());
  h.answer(0);
  eq([h.test('has_country_flag = asked'), h.test('has_event_target = me')], [true, false]);
  h.run('ROOT = { save_global_event_target_as = all }');
  eq(h.test('has_event_target = all'), true);
});

check('a super event for every country is shown once, its title with the names filled in', () => {
  const g = world([{ tag: 'AAA', head: '', focuses: [focus('A1', { reward: 'every_country = { country_event = superevent.1 }' })] }], { events: [event('superevent.1', { title: '[ROOT.GetName] shakes the world', desc: 'x' })] });
  for (let i = 0; i < 40; i++) g.day();
  const seen = g.takeStops().filter(x => x.k === 'mod');
  eq([seen.length, seen[0] && seen[0].title.includes('[')], [1, false]);
});

check('taken land settles down or rises up, and gives accordingly', () => {
  const g = atWar({ mine: 8, theirs: 1 });
  const mood = (id) => { const v = g.stateView(id); return v.rule && [v.rule.cmp, v.rule.rst]; };
  eq(mood(2), null, 'own land');
  // Annexed, with nobody left to hope for: it goes along in time.
  g.run('transfer_state = 7', 'AAA');
  eq(mood(7), [0, 10], 'the first day');
  eq([g.test('7 = { compliance < 1 }'), g.test('7 = { resistance > 9 }')], [true, true]);
  g.play(300);
  const [along, against] = mood(7);
  eq([along > 25, against < 45], [true, true], 'after a year');
  eq(g.save(), (() => { const s = g.save(); g.load(s); return g.save(); })(), 'kept');
  // Its own people are not foreign.
  g.run('transfer_state = 7', 'CCC');
  eq(mood(7), null, 'back home');
});

check('land that is left without troops while its country fights on rises up', () => {
  const seen = { up: 0, calm: 0 };
  for (let seed = 1; seed <= 12; seed++) for (const guard of [false, true]) {
    const g = atWar({ mine: 4, theirs: 4, seed: seed * 123456789 });
    g.setWar('BBB', true);
    const { world } = g;
    // State 4 belongs to BBB and is held by AAA. BBB has no troops left that could take it back within a month.
    g.setHand(true);
    world.s[4] = { ...g.stateOf(4), con: 'AAA', cmp: 0, rst: 90 };
    g.country('AAA').arm = guard ? { 4: { d: { Guard: 2 }, o: 1, h: 1, g: 0 } } : { 1: { d: { Guard: 2 }, o: 1, h: 1, g: 0 } };
    g.country('BBB').arm = {};
    g.load(g.save());
    g.play(28);
    if (g.log.some(x => /^Ayaklanma: /.test(x.text) && !x.s)) seen[guard ? 'calm' : 'up']++;
  }
  eq([seen.up > 0 && seen.up < 12, seen.calm], [true, 0]);
});

check('land that rises up for a friend goes to the strongest of them, and its own people are named', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = atWar({ mine: 4, theirs: 4, seed: seed * 123456789 });
    // CCC has given up. AAA holds state 7; DDD was at war with AAA first, BBB is the stronger friend.
    g.run('create_faction = "West" add_to_faction = CCC add_to_faction = DDD', 'BBB');
    for (const t of ['DDD', 'BBB', 'CCC']) g.setWar(t, true);
    g.setHand(true);
    for (const t of ['AAA', 'BBB', 'CCC', 'DDD']) g.country(t).arm = {};
    g.country('CCC').out = 1;
    g.world.s[7] = { ...g.stateOf(7), con: 'AAA', cmp: 0, rst: 90 };
    g.load(g.save());
    g.play(28);
    const up = g.log.find(x => x.s && x.s.k === 'rising');
    if (!up) continue;
    eq([g.country('AAA').wars[0], g.holderOf(7), up.s.a], ['DDD', 'BBB', 'CCC']);
    return;
  }
  holds(false, 'nobody rose up');
});

check('a country that was weakened and then loses its land has no factories, not fewer than none', () => {
  const g = atWar({ mine: 8, theirs: 1 });
  g.load(g.save());
  for (let i = 0; i < 4; i++) g.meddle('less', 'CCC');
  g.run('transfer_state = 7', 'AAA');
  g.run('add_offsite_building = { type = industrial_complex level = -50 }', 'BBB');
  for (const t of ['BBB', 'CCC']) for (const k of ['civ', 'mil', 'nav', 'all']) eq(g.countryView(t).factories[k] >= 0, true, `${t} ${k}`);
});

check('who had a state on the first day of a later start is at home there', () => {
  const play = { states: ROW.ids.map(id => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner: id < 4 ? 'AAA' : 'BBB', cores: [id < 4 ? 'AAA' : 'BBB'], vp: 5, b: { industrial_complex: 5 }, later: id === 5 ? [['1939.1.1', 'owner = CCC']] : [] })) };
  const g = atWar({ play }), rule = () => (g.stateView(5).rule || null);
  const taken = () => { g.run('transfer_state = 5', 'DDD'); const there = Boolean(rule()); g.run('transfer_state = 5', 'CCC'); return [there, rule()]; };
  g.reset({ seed: 1, start: '1939.8.1' });
  eq([g.stateView(5).owner, rule()], ['CCC', null], 'the first day');
  eq(taken(), [true, null], 'back again');
  g.load(g.save());
  eq(taken(), [true, null], 'and in a game that was loaded');
  g.reset({ seed: 1, start: '1936.1.1' });
  g.run('transfer_state = 5', 'CCC');
  eq(Boolean(rule()), true, 'from the earlier start on it is foreign land');
});

check('who fights far from home takes land for the stronger friend that lives closer to it', () => {
  const men = (list) => ({ at: Object.fromEntries(Object.entries(list).map(([id, n]) => [id, { Guard: n }])), t: { Guard: GUARD } });
  // BBB lives in state 3 and has more factories, but no troops. CCC comes from state 7 and takes state 2 from DDD.
  const g = atWar({ others: { BBB: men({}), CCC: men({ 3: 9 }), DDD: men({ 8: 1 }) } });
  g.run('set_capital = { state = 3 } transfer_state = 3 create_faction = "West" add_to_faction = CCC', 'BBB');
  g.run('transfer_state = 2', 'DDD');
  for (const t of ['BBB', 'CCC']) g.run('declare_war_on = { target = DDD type = annex_everything }', t);
  g.load(g.save());
  until(g, () => g.holderOf(2) !== 'DDD', 60);
  eq([g.log.some(x => /: CCC$/.test(x.text)) || g.country('CCC').sc > 0, g.country('BBB').sc > 0, g.holderOf(2)], [true, false, 'BBB']);
});

check('a core makes taken land its own', () => {
  const g = atWar();
  g.run('transfer_state = 7', 'AAA');
  eq(Boolean(g.stateView(7).rule), true);
  g.run('7 = { add_core_of = AAA }');
  eq(g.stateView(7).rule || null, null);
});

check('guards who fall are lost once, and foreign land sends few men, whoever holds it', () => {
  const men = (g, t) => { let lo = 0, hi = 4e7; g.setLive(true); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g.test(`has_army_manpower = { size > ${m} }`, t)) lo = m; else hi = m; } g.setLive(false); return hi; };
  const g = atWar({ theirs: 1 });
  g.run('transfer_state = 7', 'BBB');
  const whole = men(g, 'BBB'), was = g.country('BBB').mp;
  g.world.s[7].rst = 100; g.world.s[7].cmp = 0;
  const before = g.country('BBB').dead || 0;
  g.play(28);
  const lost = g.country('BBB').dead - before;
  eq([lost > 0, g.country('BBB').mp], [true, was], 'counted once');
  g.run('7 = { add_core_of = BBB }');
  eq(men(g, 'BBB') > whole * 1.2, true, 'its own people come');
});

check('a country can be pushed from outside, and what was done can be taken back', () => {
  const g = atWar({ mine: 6, theirs: 6, play: { ideas: { draft: { cat: 'country', law: false, body: 'modifier = { conscription = 0.05 }' } } } });
  const was = g.save(), figures = () => { const c = g.countryView('BBB'); return [c.factories.all, c.divisions]; }, [works, troops] = figures();
  eq(g.meddle('more', 'BBB'), true);
  const [more, larger] = figures();
  eq([more > works, larger > troops], [true, true], 'stronger');
  g.load(was);
  eq(figures(), [works, troops], 'taken back');
  g.meddle('less', 'BBB');
  const [fewer, smaller] = figures();
  eq([fewer < works, smaller < troops], [true, true], 'weaker');
  // Its men are fewer too, also where nothing had been added to them before.
  g.load(was);
  g.run('add_ideas = draft', 'BBB');
  g.country('BBB').mp = 0;
  const men = g.nationView('BBB').manpower;
  g.meddle('less', 'BBB');
  eq([men > 0, g.nationView('BBB').manpower < men, g.nationView('BBB').manpower >= 0], [true, true, true], 'fewer men');
  // Who joins another alliance does not follow its overlord any more.
  g.load(was);
  g.run('puppet = CCC', 'BBB');
  g.run('create_faction = "East"', 'DDD');
  eq([g.country('CCC').lord, g.meddle('join', 'CCC', g.country('DDD').fac), g.country('CCC').lord, g.country('CCC').fac === g.country('DDD').fac], ['BBB', true, '', true], 'a free ally');
  g.load(was);
  const rule = g.meddling('BBB').rules[0][0];
  eq([g.meddle('rule', 'BBB', rule), g.country('BBB').gov, g.meddle('rule', 'BBB', rule)], [true, rule, false], 'another government');
  eq([g.meddle('war', 'BBB', 'CCC'), g.country('CCC').wars.includes('BBB'), g.meddle('war', 'BBB', 'CCC')], [true, true, false], 'a war');
  eq([g.meddle('peace', 'BBB'), g.country('BBB').wars.length, g.country('CCC').wars.length, g.country('BBB').v['truce@CCC'] > g.world.day], [true, 0, 0, true], 'and its end');
  eq([g.meddle('peace', 'BBB'), g.meddle('alone', 'BBB'), g.meddle('more', 'ZZZ'), g.meddle('dance', 'BBB')], [false, false, false, false], 'nothing to do');
});

check('a war is as old as its first day, whoever joins later', () => {
  const g = atWar({ mine: 4, theirs: 4 }), age = () => { const w = g.worldView().wars.find(x => [...x.a.in, ...x.b.in].includes('BBB')); return w && g.world.day - w.since; };
  g.setWar('BBB', true);
  const first = age();
  g.play(8);
  g.run('CCC = { declare_war_on = { target = AAA type = annex_everything } }');
  g.play(4);
  eq([first, age()], [0, 12]);
});

check('the life of the other countries can be stopped and started', () => {
  const g = start([]);
  g.setLive(true); g.play(5);
  eq(g.world.live, 1);
  g.setLive(false); g.play(5);
  eq(g.world.live, 0);
});


/* ----- states in detail */

const land = (more = {}) => ({ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 4 }, p: '11 12 13', sea: '12', tw: [['11', 5], ['12', 1]], ...more });
const plot = (state = {}, play = {}, more = {}) => start([], { play: { states: [land(state)], ...play }, ...more });
const lab = (g) => g.stateLab(1);
const work = (g, b) => lab(g).works.find(x => x.b === b);

check('a state has the places of its category, more from scripts, and the shares of modifiers', () => {
  const g = plot({}, { stateCats: { city: 'local_building_slots = 7 local_manpower = 0.5', town: 'local_building_slots = 3' }, ideas: { plan: { cat: 'country', law: false, body: 'modifier = { global_building_slots_factor = 0.2 }' } } });
  eq([lab(g).places.total, lab(g).places.used], [7, 4]);
  g.run('1 = { add_extra_state_shared_building_slots = 3 }');
  eq(lab(g).places.total, 10, 'three more');
  g.run('add_ideas = plan');
  eq([lab(g).places.total, lab(g).places.parts.map(x => x.f || x.n)], [12, [7, 3, 0.2]], 'a fifth more');
  g.run('1 = { set_state_category = town }');
  eq([lab(g).places.total, g.test('1 = { has_state_category = town }')], [7, true], 'a smaller category');
  g.run('1 = { add_extra_state_shared_building_slots = 90 }');
  eq(lab(g).places.total, 25, 'the limit of the game');
  g.run('1 = { set_state_category = moon }');
  eq([lab(g).cat, [...g.problems.keys()].length], ['town', 1], 'an unknown category');
});

check('the places are filled one by one: standing, damaged, under construction, free, locked', () => {
  const g = plot();
  g.run('1 = { damage_building = { type = industrial_complex damage = 1.5 } }');
  g.order('arms_factory', 1, 1);
  const n = lab(g).cells.reduce((o, c) => ({ ...o, [c.k]: (o[c.k] || 0) + 1 }), {});
  eq(n, { full: 2, hurt: 2, busy: 1, free: 1, shut: 19 });
});

check('without a free place nothing is built, and it is told', () => {
  const g = plot();
  g.run('1 = { add_building_construction = { type = arms_factory level = 5 instant_build = yes } }');
  eq([g.stateOf(1).b.arms_factory, [...g.problems.keys()].length], [2, 1], 'two places were left');
  g.run('1 = { add_extra_state_shared_building_slots = 1 add_building_construction = { type = arms_factory level = 1 instant_build = yes } }');
  eq([g.stateOf(1).b.arms_factory, g.problems.size], [3, 1]);
  eq([g.test('1 = { free_building_slots = { building = arms_factory size > 0 } }'), g.test('1 = { free_building_slots = { building = arms_factory size > 0 include_locked = yes } }')], [false, true], 'locked ones count when asked for');
});

check('without instant_build a building joins the queue', () => {
  const g = plot();
  g.run('1 = { add_building_construction = { type = arms_factory level = 1 } }');
  eq([g.stateOf(1).b.arms_factory || 0, lab(g).line.map(q => [q.b, q.n])], [0, [['arms_factory', 1]]]);
  g.setEasy('build', true);
  g.day();
  eq([g.stateOf(1).b.arms_factory, lab(g).line.length], [1, 0], 'at once in the laboratory');
});

check('a building in a province stands there: ports by the sea, forts where the script says', () => {
  const g = plot();
  g.run('1 = { add_building_construction = { type = bunker level = 3 province = 13 instant_build = yes } add_building_construction = { type = naval_base level = 2 instant_build = yes } }');
  eq(g.stateOf(1).pb, { 13: { bunker: 3 }, 12: { naval_base: 2 } });
  g.run('1 = { add_building_construction = { type = coastal_bunker level = 1 province = { all_provinces = yes limit_to_coastal = yes } instant_build = yes } }');
  eq(g.stateOf(1).pb[12], { naval_base: 2, coastal_bunker: 1 });
  eq([g.test('1 = { any_province_building_level = { province = { id = 13 } building = bunker level > 2 } }'), g.test('1 = { any_province_building_level = { province = { id = 11 } building = bunker level > 0 } }')], [true, false]);
  g.run('1 = { remove_building = { type = bunker level = 3 province = 13 } }');
  eq([g.stateOf(1).pb[13], g.stateOf(1).b.bunker], [undefined, undefined]);
});

check('a damaged building does not work until it is repaired', () => {
  const g = plot({ b: { industrial_complex: 6 } });
  eq(g.view().factories.civ, 6);
  g.run('1 = { damage_building = { type = industrial_complex damage = 2 } }');
  eq([g.view().factories.civ, g.test('1 = { non_damaged_building_level = { building = industrial_complex level < 5 } }'), g.test('has_damaged_buildings = yes')], [4, true, true]);
  const saved = g.save();
  let days = 0;
  while (g.stateOf(1).dm && days++ < 500) g.day();
  eq([g.view().factories.civ, days < 500, g.world.dmg], [6, true, {}], 'as good as new');
  g.load(saved);
  for (let i = 0; i < days; i++) g.day();
  eq(g.view().factories.civ, 6, 'the same after loading');
});

check('modifiers of a state are used where they belong and end on their day', () => {
  const g = plot({ r: { steel: 10 } }, { dynamic: { rich: 'enable = { always = yes } state_resource_steel = 4 local_manpower = 1' }, ideas: { draft: { cat: 'country', law: false, body: 'modifier = { conscription = 0.01 }' } } });
  g.run('add_ideas = draft');
  const men = g.view().manpower, steel = () => g.economy().resources.find(r => r.id === 'steel').n;
  g.run('1 = { add_dynamic_modifier = { modifier = rich days = 5 } }');
  eq([steel(), g.view().manpower, g.test('1 = { has_dynamic_modifier = { modifier = rich } }')], [14, men * 2, true]);
  g.run('1 = { add_state_modifier = { modifier = { local_resources_factor = 0.5 state_resource_steel = 6 } } }');
  eq([steel(), lab(g).mods.length], [30, 2]);
  g.play(6);
  eq([steel(), Math.round(g.view().manpower / men * 100), g.test('1 = { has_dynamic_modifier = { modifier = rich } }')], [24, 100, false], 'only the script is left');
  g.run('1 = { add_resource = { type = steel amount = 10 days = 3 } }');
  eq(steel(), 39);
  g.play(4);
  eq(steel(), 24);
});

check('the history script of a state runs on the first day', () => {
  const g = plot({ do: 'add_extra_state_shared_building_slots = 2 set_state_flag = old_town' });
  eq([lab(g).places.total, g.test('1 = { has_state_flag = old_town }')], [8, true]);
});

check('a civilian factory is turned into an arms factory and keeps its place', () => {
  const g = plot({ b: { industrial_complex: 6 } });
  eq([lab(g).places.used, g.convert('industrial_complex', 1, 1)], [6, 1]);
  for (let i = 0; i < 600 && lab(g).line.length; i++) g.day();
  eq([g.stateOf(1).b.industrial_complex, g.stateOf(1).b.arms_factory, lab(g).places.used], [5, 1, 6]);
});

check('a technology opens a building, and its next levels', () => {
  const g = plot({}, { techs: { radio: { cats: [], lv: { radar_station: 1 } }, radio2: { cats: [], lv: { radar_station: 3 } } } });
  eq([work(g, 'radar_station').tech, Boolean(work(g, 'radar_station').why), g.order('radar_station', 1, 2)], [0, true, 0]);
  g.run('set_technology = { radio = 1 }');
  eq(g.order('radar_station', 1, 2), 1);
  g.run('set_technology = { radio2 = 1 }');
  eq(g.order('radar_station', 1, 5), 2);
});

check('impassable land is no place to build', () => {
  const g = plot({ no: 1 });
  eq([g.test('1 = { impassable = yes }'), g.order('arms_factory', 1, 1), Boolean(work(g, 'arms_factory').why)], [true, 0, true]);
});

check('a changed state is told in words', () => {
  const g = plot(), was = g.look();
  g.run('1 = { set_building_level = { type = bunker level = 2 province = 13 } damage_building = { type = industrial_complex damage = 1 } add_resource = { type = oil amount = 3 } }');
  const said = g.changes(was).join(' | ');
  for (const word of ['13', '0 → 2', 'Hasar', '0 → 3']) holds(said.includes(word), `${word} in: ${said}`);
});

/* ----- the laboratory */

check('in the quiet world nothing happens by itself', () => {
  const nations = { BBB: [['', { capital: 2, politics: ['neutrality'] }]], CCC: [['', { capital: 3, wars: ['BBB'] }]] };
  const g = start([], { play: { nations, states: [land(), { ...land(), id: 2, owner: 'BBB', cores: ['BBB'] }, { ...land(), id: 3, owner: 'CCC', cores: ['CCC'] }], tags: ['AAA', 'BBB', 'CCC'] }, options: { calm: true, live: true } });
  eq([g.world.live, g.world.calm], [0, 1]);
  const was = g.look();
  g.play(400);
  eq(g.changes(was).filter(x => /BBB|CCC|STATE|Eyalet/.test(x)), []);
  eq(g.test('BBB = { has_stability > 0 }'), true, 'the others can be asked');
});

check('shortcuts of the laboratory: at once, without a price, without conditions', () => {
  const g = start([focus('A', { cost: 10, available: 'has_war = yes' })]);
  eq(status(g, 'A'), 'blocked');
  g.setEasy('checks', true);
  g.setEasy('focus', true);
  g.setEasy('free', true);
  eq([status(g, 'A'), pp(g) >= 1000, g.begin('A')], ['open', true, true]);
  g.day();
  eq(status(g, 'A'), 'done');
});

check('a scenario runs in a fresh world, and a wrong answer or an unknown command fails', () => {
  const data = (() => { const g = {}; g.play = { tag: 'AAA', hasGame: true, start: 'capital = 1 set_stability = 0.5', ideas: {}, effects: {}, triggers: {}, characters: {}, traits: {}, opinions: {}, dynamic: {}, statics: {}, bops: {}, ideologies: {}, categories: {}, decisions: [], states: [land()], tags: ['AAA', 'BBB'], bookmarks: [], onActions: [], events: [], loc: {}, sprites: [], flags: [] }; return { ...g, head: '', focuses: [focus('A', { cost: 1, reward: 'country_event = e.1' })], events: [event('e.1', { options: [{ label: 'x', effect: 'set_country_flag = one' }, { label: 'y', effect: 'set_country_flag = two' }] })], start: '1936.1.1' }; })();
  const run = (text) => Sim.runScenarios(data, { list: [{ id: 'x', name: 'x', text }] })[0], marks = (r) => r.steps.map(s => (s.ok ? 1 : 0)).join('');
  const good = run('# first\nbaşla A\ngün 10\nseç 2\n? has_country_flag = two\n?! has_country_flag = one\n1 = {\n  set_building_level = {\n type = arms_factory level = 2 }\n}\n? 1 = { arms_factory > 1 }\nbekle 40 has_political_power > 60');
  eq([good.ok, good.asked, marks(good)], [true, 4, '111111111'], 'all right');
  eq(marks(run('odak B\nadd_stabilty = 0.1\n? has_war = yes\nseç 1\n1 = { set_building_level = {')), '00000', 'all wrong');
  eq(marks(run('odak A\ngün 5\n? has_country_flag = one')), '111', 'the first choice where none is made');
});

/* ----- organizations, special projects, the agency, what a faction wants, and people ----- */

const RIFLE = { rifle: { arch: 1, no: 1, cost: 1, ty: 'infantry', w: { sa: 3, de: 20, br: 2 } }, rifle_1: { of: 'rifle', year: 1936, cost: 1, on: 1 }, gun: { arch: 1, no: 1, cost: 4, ty: 'artillery', w: { sa: 20, de: 10, br: 6 } }, gun_1: { of: 'gun', year: 1936, cost: 4, on: 1 } };
const WORKS = {
  equipment: RIFLE, techs: { better_rifles: { cost: 1, year: 1936, cats: ['infantry_weapons'] }, trucks: { cost: 1, year: 1936, cats: ['motorized'] } },
  states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 6, arms_factory: 5 } }],
  orgs: {
    smiths: `allowed = { original_tag = AAA } equipment_type = { rifle } research_categories = { infantry_weapons } task_capacity = 1
      initial_trait = { equipment_bonus = { soft_attack = 0.1 } production_bonus = { production_capacity_factor = 0.5 } }
      trait = { token = barrels position = { x = 1 y = 0 } equipment_bonus = { soft_attack = 0.2 build_cost_ic = -0.5 } }
      trait = { token = left any_parent = { barrels } mutually_exclusive = { right } relative_position_id = barrels position = { x = -1 y = 1 } on_complete = { set_mio_flag = done_left FROM = { add_political_power = 7 } } }
      trait = { token = right any_parent = { barrels } mutually_exclusive = { left } available = { FROM = { has_country_flag = may } } relative_position_id = barrels position = { x = 1 y = 1 } organization_modifier = { military_industrial_organization_task_capacity = 1 } }
      trait = { token = both all_parents = { left right } }`,
    foundry: 'include = smiths allowed = { original_tag = AAA } delete_included_values = { equipment_type } equipment_type = { gun } remove_trait = { left right both } override_trait = { token = barrels equipment_bonus = { soft_attack = 0.4 } } add_trait = { token = shifts parent = { traits = { barrels } } }',
    others: 'allowed = { original_tag = BBB } equipment_type = { rifle }',
  },
  orgPolicies: { school: 'cost = 30 cooldown = 50 organization_modifier = { military_industrial_organization_research_bonus = 0.4 } on_add = { add_mio_funds = 10 }' },
};
const smiths = (g) => g.orgView('smiths');

check('an organization belongs to the countries it is allowed for and can be made from another one', () => {
  const g = start([], { play: WORKS });
  eq(g.orgs().map(o => o.id), ['smiths', 'foundry']);
  eq(g.orgView('foundry').kinds.length, 1);
  eq(g.orgView('foundry').traits.map(t => `${t.id} ${t.x} ${t.y}`), ['barrels 1 0', 'shifts 0 0']);
  eq(smiths(g).traits.map(t => `${t.id} ${t.x} ${t.y}`), ['barrels 1 0', 'left 0 1', 'right 2 1', 'both 0 0']);
  g.run('mio:foundry = { complete_mio_trait = barrels }');
  eq(g.gearBoons().length, 0, 'nothing is made by it yet');
});

check('traits of an organization need size, parents, conditions and no rival', () => {
  const g = start([], { play: WORKS }), states = () => smiths(g).traits.map(t => t.state).join(' ');
  eq(states(), 'poor locked locked locked');
  eq(g.growOrg('smiths', 'barrels'), false);
  g.fundOrg('smiths');
  eq(smiths(g).size, 2); eq(smiths(g).points, 1); eq(states(), 'open locked locked locked');
  eq(g.growOrg('smiths', 'barrels'), true);
  eq(states(), 'done poor blocked locked');
  g.run('set_country_flag = may mio:smiths = { add_mio_size = 1 }');
  eq(states(), 'done open open locked');
  eq(g.growOrg('smiths', 'left'), true);
  eq(pp(g), 7); eq(states(), 'done done excluded locked');
  g.run('if = { limit = { mio:smiths = { has_mio_flag = done_left is_mio_trait_completed = barrels has_mio_number_of_completed_traits > 1 } } add_political_power = 1 }');
  eq(pp(g), 8);
});

check('an organization makes a line cheaper and faster, a design quicker, and both cost political power', () => {
  const g = start([], { play: WORKS });
  g.makeLine('rifle_1'); g.sizeLine(0, 2);
  const plain = g.production().lines[0].weekly, power = g.view().power.daily;
  eq(g.engage('line', 0, 'foundry'), false, 'guns only');
  eq(g.engage('line', 0, 'smiths'), true);
  eq(g.production().lines[0].weekly / plain, 1.5);
  eq(g.view().power.daily, power - 0.1);
  g.run('mio:smiths = { complete_mio_trait = barrels }');
  eq(g.production().lines[0].weekly / plain, 3, 'half the price');
  eq(g.gearBoons().map(b => b.from).length, 3);
  eq(g.startResearch('better_rifles', 0), true);
  eq(g.engage('lab', 0, 'smiths'), false, 'one task at a time');
  eq(g.engage('line', 0, ''), true);
  const days = g.research().slots[0].days;
  eq(g.engage('lab', 0, 'smiths'), true);
  holds(g.research().slots[0].days < days, 'the design team does not help');
  const funds = smiths(g).funds;
  for (let i = 0; i < 200 && g.research().slots[0].id; i++) g.day();
  holds(smiths(g).funds + smiths(g).size * 1e4 > funds + 1e4, 'no funds from research');
  eq(smiths(g).tasks, 0);
});

check('a policy costs political power, holds for a while and can be taken away', () => {
  const g = start([], { play: WORKS, history: 'add_political_power = 100 set_politics = { ruling_party = neutrality } set_popularities = { democratic = 100 }' }), before = smiths(g).bonus;
  eq(g.givePolicy('smiths', 'school'), true);
  eq(pp(g), 70); eq(smiths(g).bonus, before + 0.4); eq(smiths(g).funds, 10); eq(smiths(g).wait, 50);
  eq(g.givePolicy('smiths', ''), true);
  eq(smiths(g).bonus, before);
  eq(g.givePolicy('smiths', 'school'), false, 'too early');
});

const LAB = {
  buildings: { institute: 'base_cost = 100 level_cap = { state_max = 1 } specialization = wonders' }, specs: { wonders: '' },
  states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 6, institute: 1 } }], equipment: { ...RIFLE, wonder: { of: 'gun', year: 1950, cost: 9 } },
  characters: { doctor: 'name = Doctor scientist = { traits = { calm } skills = { wonders = 3 } }' }, traits: { calm: '' },
  projects: {
    first: `specialization = wonders prototype_time = 5 complexity = 25 allowed = { original_tag = AAA }
      unique_prototype_rewards = { find = { fire_only_once = yes threshold = { min = 0 max = 60 } weight = { base = 100000 } option = { token = a iteration_output = { country_effects = { add_political_power = 5 } } } option = { token = b default = yes iteration_output = { scientist_effects = { add_scientist_level = { level = 1 specialization = wonders } } } } } }
      project_output = { country_effects = { set_country_flag = finished_first } facility_state_effects = { set_state_flag = here_it_was } scientist_effects = { add_trait = proud } enable_equipments = { wonder } equipment_bonus = { gun = { soft_attack = 0.5 instant = yes } } }`,
    second: 'specialization = wonders special_project_parent = { first } breakthrough_cost = { wonders = 2 } prototype_time = 5 complexity = 50 allowed = { original_tag = AAA }',
  },
};
const withDoctor = { play: LAB, history: 'recruit_character = doctor set_politics = { ruling_party = neutrality } set_popularities = { democratic = 100 }' };

check('a special project needs its building and a scientist, goes through prototypes and brings its rewards', () => {
  const g = start([], withDoctor), one = (id) => g.projects().list.find(p => p.id === id);
  eq(one('first').state, 'open'); eq(one('second').state, 'locked');
  eq(g.gearOffers().some(x => x.id === 'wonder'), false);
  eq(g.startProject('second'), false); eq(g.startProject('first'), true); eq(g.startProject('first'), false);
  let asked = 0;
  for (let i = 0; i < 80 && one('first').state !== 'done'; i++) { g.day(); for (const a of g.projects().ask) { asked++; eq(a.options.map(o => o.id), ['a', 'b']); g.choosePrize(0, 'b'); } }
  eq(one('first').state, 'done'); eq(asked, 1);
  eq(g.projects().people[0].skills[0].n, 4); eq(g.projects().people[0].traits, ['proud', 'calm'].sort((a, b) => (a < b ? -1 : 1)));
  eq(g.gearOffers().some(x => x.id === 'wonder'), true);
  eq(g.gearBoons().length, 1);
  g.run('if = { limit = { has_country_flag = finished_first 1 = { has_state_flag = here_it_was } is_special_project_completed = sp:first } set_country_flag = all_true }');
  holds(g.world.c.AAA.fl.all_true, 'the output did not run where it should');
  eq(one('second').state, 'poor');
  g.run('add_breakthrough_points = { specialization = wonders value = 2 }');
  eq(one('second').state, 'open'); eq(g.startProject('second'), true); eq(g.projects().fields[0].points, 0);
});

check('a command finishes a special project without its building, and a stopped project keeps its progress', () => {
  const g = start([], withDoctor);
  g.startProject('first');
  for (let i = 0; i < 37; i++) { g.day(); if (g.projects().ask.length) g.choosePrize(0, 'b'); }
  const half = g.world.c.AAA.spj.on[0].i;
  holds(half > 0, 'no progress');
  g.stopProject('first'); eq(g.projects().list[0].kept, true);
  g.startProject('first'); eq(g.world.c.AAA.spj.on[0].i, half);
  const h = start([], { play: { ...LAB, characters: {}, states: WORKS.states } });
  eq(h.startProject('first'), false);
  h.run('complete_special_project = sp:first');
  eq(h.projects().list[0].state, 'done'); eq(h.gearOffers().some(x => x.id === 'wonder'), true);
});

const AGENCY = { agency: { branch: 'codes = { level = { modifier = { political_power_gain = 1 } } level = { modifier = { political_power_gain = 1 } complete_effect = { add_stability = 0.1 } } modifiers_during_progress = { civilian_factory_use = 2 } } watch = { available = { has_done_agency_upgrade = codes } level = { complete_effect = { set_country_flag = watched } } }' }, states: WORKS.states };

check('the agency is founded and grows step by step with civilian factories', () => {
  const g = start([], { play: AGENCY }), spare = g.economy().spare, up = () => g.agency().upgrades.map(u => `${u.n}/${u.top}`).join(' ');
  eq(g.agencyWork('codes'), false); eq(g.agencyWork(''), true); eq(g.agencyWork(''), false);
  eq(g.economy().spare, Math.max(0, spare - g.estimates.agencyWorks));
  for (let i = 0; i < g.estimates.agencyDays; i++) g.day();
  eq(g.agency().on, true); eq(g.economy().spare, spare); eq(g.agencyWork('watch'), false);
  const gain = g.view().power.gain;
  eq(g.agencyWork('codes'), true); eq(g.economy().spare, spare - 2);
  for (let i = 0; i < g.estimates.agencyDays; i++) g.day();
  eq(up(), '1/2 0/1'); eq(g.view().power.gain, gain + 1);
  g.run('upgrade_intelligence_agency = codes');
  eq(up(), '2/2 0/1'); eq(g.agency().upgrades[1].needs[0].ok, true);
  g.agencyNow('watch'); holds(g.world.c.AAA.fl.watched, 'the effect of the level did not run');
  g.run('if = { limit = { has_intelligence_agency = yes agency_upgrade_number > 2 has_done_agency_upgrade = watch } set_country_flag = all_true }');
  holds(g.world.c.AAA.fl.all_true, 'the conditions do not know the agency');
});

const SPIES = { play: { agency: AGENCY.agency, dynamic: {},
  operations: { peek: 'name = peek days = 5 network_strength = 10 operatives = 1 phases = { boat = 1 } awarded_tokens = { papers } outcome_execute = { add_political_power = 7 FROM = { set_country_flag = was_peeked } } outcome_extra_chance = 1 outcome_extra_execute = { set_country_flag = lucky }',
    strike: 'days = 3 operatives = 1 required_tokens = { papers } available = { has_war_with = FROM } risk_chance = 1 outcome_execute = { FROM = { add_stability = -0.1 } }' },
  phases: { boat: 'name = boat' }, tokens: { papers: 'intel_source = civilian intel_gain = 30' } } };
const spies = () => { const g = atWar(SPIES); g.agencyNow(''); return g; };

check('agents are recruited, build networks and run the operations of the mod', () => {
  const g = spies(), a = () => g.agents();
  eq([a().slots, a().list.length, g.plan('peek', 'CCC').why !== ''], [1, 0, true]);
  g.play(g.estimates.recruit);
  eq([a().list.length, g.test('num_of_operatives = 1'), g.test('num_free_operative_slots = 0')], [1, true, true]);
  const { id } = a().list[0];
  eq([g.orderAgent(id, 'build_intel_network', 'AAA'), g.orderAgent(id, 'no_such', 'CCC'), g.orderAgent(id, 'build_intel_network', 'CCC')], [false, false, true], 'not at home, and only what is known');
  g.play(25);
  holds(g.test('network_strength = { target = CCC value > 10 }') && g.test('network_national_coverage = { target = CCC value < 0.5 }'), 'the network grows');
  eq(g.test('any_operative_leader = { operative_leader_mission = build_intel_network is_operative = yes is_operative_captured = no }'), true);
  eq([g.startPlan('strike', 'CCC'), g.startPlan('peek', 'CCC'), g.startPlan('peek', 'CCC')], [false, true, false], 'the other one asks for a token and a war');
  eq(g.test('is_preparing_operation = { target = CCC operation = peek }'), true);
  g.play(6);
  eq([g.test('has_operation_token = { tag = CCC token = papers }'), g.test('num_finished_operations = { target = CCC operation = peek value > 0 }'), g.test('has_country_flag = lucky'), g.test('has_country_flag = was_peeked', 'CCC')], [true, true, true, true]);
  eq(g.test('intel_level_over = { target = CCC civilian_intel > 0.4 }'), true, 'the token tells of the country');
  g.load(g.save());
  eq(a().known[0].tokens, ['papers'], 'kept in a saved game');
  g.run('remove_operation_token = { tag = CCC token = papers }');
  eq(g.test('has_operation_token = { tag = CCC token = papers }'), false);
});

check('scripts make, catch, turn and free agents, and break ciphers', () => {
  const g = spies();
  g.run('create_operative_leader = { name = "Mira" bypass_recruitment = yes } create_operative_leader = { name = "Onur" bypass_recruitment = yes }');
  eq(g.agents().list.map(x => x.name), ['Mira', 'Onur']);
  g.run('random_operative = { limit = { is_operative = yes } capture_operative = { captured_by = CCC ignore_death_chance = yes } }');
  eq([g.test('has_captured_operative = yes', 'CCC'), g.test('has_captured_operative = AAA', 'CCC'), g.agents().list.filter(x => x.cap).length], [true, true, 1]);
  g.run('free_random_operative = { all = yes }');
  eq([g.test('has_captured_operative = yes', 'CCC'), g.agents().list.filter(x => x.hide).length], [false, 1]);
  g.run('every_operative = { harm_operative_leader = 40 }');
  eq(g.agents().list.map(x => x.hide >= 40), [true, true]);
  g.run('random_operative = { turn_operative = { turned_by = CCC } } random_operative = { kill_operative = yes }');
  eq([g.agents().list.length, g.test('num_of_operatives = 1', 'CCC')], [0, true]);
  eq(g.breakCipher('BBB'), true);
  g.run('add_decryption = { target = BBB ratio = 0.5 }');
  eq([g.test('decryption_progress = { target = BBB value > 0.4 }'), g.test('is_fully_decrypted = BBB'), g.test('is_decrypting = BBB')], [true, false, true]);
  g.run('add_decryption = { target = BBB ratio = 0.6 } add_intel = { target = BBB army_intel = 50 }');
  eq([g.test('is_fully_decrypted = BBB'), g.test('intel_level_over = { target = BBB army_intel > 0.5 }'), g.test('compare_intel_with = { target = BBB army_intel > 0 }'), g.breakCipher('BBB')], [true, true, true, false]);
});

check('volunteers fight for another country and come home, an attache learns', () => {
  const g = atWar({ mine: 60, play: { defines: { VOLUNTEERS_DIVISIONS_REQUIRED: 30, VOLUNTEERS_PER_TARGET_PROVINCE: 0.5 } } }), of = (t) => g.dealings(t).find(x => x.id === 'guests');
  eq(of('CCC'), undefined, 'only where there is a war');
  g.run('CCC = { declare_war_on = { target = BBB type = annex_everything } }');
  holds(!of('CCC').stop, of('CCC').stop);
  eq(g.deal('CCC', 'guests'), true);
  const n = g.warView().divisions;
  eq([60 - n, g.test('has_volunteers_amount_from = { tag = AAA count > 2 }', 'CCC'), g.test('has_volunteers = yes', 'CCC')], [3, true, true], 'a twentieth of the army');
  g.run('add_political_power = 200');
  eq([g.deal('CCC', 'attache'), g.test('has_attache_from = AAA', 'CCC'), g.test('has_attache = yes', 'CCC')], [true, true, true]);
  g.load(g.save()); g.play(2);
  g.run('recall_volunteers_from = CCC recall_attache = CCC');
  eq([g.warView().divisions, g.test('has_volunteers = yes', 'CCC'), g.test('has_attache = yes', 'CCC')], [60, false, false]);
  eq(g.deal('CCC', 'guests'), true);
  g.run('CCC = { white_peace = BBB }'); g.play(1);
  eq([g.warView().divisions, Object.keys(g.world.c.CCC.tpl).length], [60, 0], 'home when the war is over');
  g.run('CCC = { declare_war_on = { target = BBB type = annex_everything } }');
  eq(g.deal('CCC', 'guests'), true);
  g.run('BBB = { annex_country = { target = CCC } }'); g.play(1);
  eq([g.warView().divisions, g.world.vol || null], [60, null], 'and also when the country is gone');
});

const HELP = { VOLUNTEERS_DIVISIONS_REQUIRED: 30, VOLUNTEERS_PER_TARGET_PROVINCE: 0.5 };
const helped = (about = {}) => {  // five of a hundred divisions fight for CCC
  const g = atWar({ mine: 100, others: { CCC: { at: { 7: { Guard: 12 } }, t: { Guard: GUARD } } }, play: { defines: HELP }, ...about });
  g.run('CCC = { transfer_state = 6 add_state_core = 6 } CCC = { declare_war_on = { target = BBB type = annex_everything } }');
  eq([g.deal('CCC', 'guests'), g.warView().divisions], [true, 95]);
  return g;
};
const guard = (g, t) => Object.values(g.world.c[t].arm).reduce((n, a) => n + Object.values(a.d).reduce((x, y) => x + y, 0), 0);

check('volunteers are neither lost nor given away when their host falls, splits or hands its army over', () => {
  let g = helped();
  g.run('6 = { add_victory_points = { value = 80 } set_state_controller_to = BBB } BBB = { add_nuclear_bombs = 1 launch_nuke = { state = 7 } }'); g.play(2);
  eq([Boolean(g.world.c.CCC.out || g.world.c.CCC.gone), g.warView().divisions, g.world.vol || null], [true, 100, null], 'the host has given up');
  g = helped();
  g.run('CCC = { start_civil_war = { ideology = communism size = 0.5 } }');
  const rebels = Object.keys(g.world.c).find(t => g.world.c[t].was === 'CCC');
  eq([guard(g, rebels), Object.values(g.world.c[rebels].tpl).filter(x => x.by).length], [6, 0], 'half of the twelve, and nobody who came to help');
  g.load(g.save());
  g.run('recall_volunteers_from = CCC');
  eq(g.warView().divisions, 100, 'after a civil war');
  g = helped();
  g.run('CCC = { transfer_units_fraction = { target = DDD size = 0.5 } }');
  eq(Object.keys(g.world.c.DDD.tpl).filter(k => g.world.c.DDD.tpl[k].by), [], 'only its own are handed over');
  g.run('CCC = { white_peace = BBB }'); g.play(1);
  eq([g.warView().divisions, guard(g, 'CCC') + guard(g, 'DDD')], [100, 13]);
});

check('volunteers and attaches follow the rules when a scenario sends them, too', () => {
  const T = (s, ...a) => s.replace(/\{(\d)\}/g, (_, i) => a[i]), g = atWar({ mine: 100, play: { defines: HELP } }), say = (line) => Sim.carryOut(g, Sim.readLine(line), 'AAA', T);
  for (const line of ['gönüllü CCC 3', 'gönüllü AAA 3', 'ataşe AAA', 'ataşe CCC', 'gönüllü XYZ']) holds(say(line), line);
  eq([g.sendGuests('AAA', 3), g.warView().divisions, g.world.att || null], [0, 100, null], 'nobody helps itself');
  g.run('CCC = { declare_war_on = { target = BBB type = annex_everything } } add_political_power = 500');
  holds(say('gönüllü CCC 40'), 'more than there is room for');
  eq([say('gönüllü CCC 2'), g.warView().divisions, say('gönüllü CCC'), g.warView().divisions], [null, 98, null, 96], 'without a number as many as may go: a twentieth of what is left');
  const pp = g.view().pp;
  eq([say('ataşe CCC'), g.world.att, Math.round(pp - g.view().pp)], [null, [['AAA', 'CCC']], 100], 'at the price that the button takes');
  holds(say('ataşe CCC'), 'one is enough');
});

check('operations: a start for the trial needs nobody, the chosen state counts, old saves go on', () => {
  const g = atWar({ play: { agency: AGENCY.agency, dynamic: {}, operations: { crew: 'days = 3 operatives = 2 outcome_execute = { add_political_power = 7 }', now: 'days = 0 operatives = 0 outcome_execute = { add_political_power = 7 }', spot: 'days = 1 operatives = 0 selection_target_state = { always = yes } outcome_execute = { FROM.FROM = { set_state_flag = here } }' } } });
  g.agencyNow('');
  eq([g.startPlan('crew', 'BBB'), g.freePlan('crew', 'BBB')], [false, true]);
  g.play(1); eq(g.agents().jobs.length, 1, 'it goes on without agents');
  g.play(4); holds(g.test('num_finished_operations = { target = BBB operation = crew value > 0 }'));
  eq(g.startPlan('now', 'BBB'), true);
  eq(g.agents().jobs.map(x => [x.part, x.days]), [[1, 0]], 'no days, but a number');
  g.play(1);
  const spots = g.plan('spot', 'BBB').places.map(x => x.id), line = Sim.readLine(`operasyon spot BBB ${spots[1]}`);
  eq([spots.length, Sim.carryOut(g, line, 'AAA', s => s)], [3, null]);
  g.play(2);
  eq(spots.map(id => g.test(`${id} = { has_state_flag = here }`)), [false, true, false], 'the state that was named');
  g.freePlan('spot', 'BBB', spots[2]); g.play(2);
  eq(g.test(`${spots[2]} = { has_state_flag = here }`), true, 'also for the trial');
  const old = JSON.parse(g.save()); delete old.c.AAA.spy.net; delete old.c.AAA.spy.ops; g.load(JSON.stringify(old));
  eq([typeof g.plan('crew', 'BBB').why, g.startPlan('crew', 'BBB'), g.freePlan('crew', 'BBB')], ['string', false, true], 'a save from before there were networks');
});

check('a game knows what of the mod it has touched, and scenarios are written for the rest', () => {
  const mod = { events: [{ id: 'a.1', type: 'country_event', extra: ['is_triggered_only = yes'], options: [{ label: 'A', effect: 'add_political_power = 5' }, { label: 'B', effect: 'add_stability = 0.05' }] }], play: { decisions: [['cat', 'dig', 'cost = 0 complete_effect = { add_war_support = 0.1 }'], ['cat', 'theirs', 'allowed = { tag = CCC } complete_effect = { add_war_support = 0.1 }'], ['cat', 'hurry', 'available = { always = no } days_mission_timeout = 20 activation = { always = no } timeout_effect = { add_stability = -0.05 }']] } };
  const data = madeOf([], mod), g = Sim.createGame(data, { seed: 1 }).reset();
  const all = g.parts().map(x => x.key);
  for (const key of ['event:a.1:0', 'event:a.1:1', 'decision:dig', 'decision:hurry']) holds(all.includes(key), key);
  holds(!all.includes('decision:theirs'), 'what this country can never take is not counted');
  holds(!g.touched().some(x => all.includes(x)), 'nothing has happened yet');
  g.run('country_event = a.1'); g.day(); g.answer(1); g.run('activate_decision = dig activate_mission = hurry');
  eq(g.touched().filter(x => all.includes(x)).sort(), ['decision:dig', 'decision:hurry', 'event:a.1:1']);
  g.load(g.save());
  eq(g.touched().filter(x => all.includes(x)).length, 3, 'kept in a saved game');
  const items = g.parts().filter(x => x.kind !== 'focus'), list = Sim.writeScenario(data, { items });
  eq(list.map(x => x.id), items.map(x => x.key));
  const done = Sim.runScenarios(data, { list });
  eq(done.map(x => x.ok), items.map(() => true));
  const seen = new Set(done.flatMap(x => x.touched));
  eq(items.filter(x => !seen.has(x.key)).map(x => x.key), [], 'every one touches what it was written for');
});

check('written scenarios find the event, the option and the target that they are for', () => {
  const two = (first = '') => [{ label: 'A', effect: `${first}add_political_power = 5` }, { label: 'B', effect: 'add_stability = 0.05' }], ev = (id, extra, options) => event(id, { extra, options });
  const tried = (mod) => {
    const data = madeOf([], mod), items = Sim.createGame(data, { seed: 1 }).reset().parts().filter(x => x.kind !== 'focus'), list = Sim.writeScenario(data, { items }), done = Sim.runScenarios(data, { list });
    return Object.fromEntries(items.map((x, i) => [x.key, [done[i].ok, done[i].touched.includes(x.key)]]));
  };
  eq(tried({ events: [ev('a.1', ['immediate = { country_event = a.2 }'], two()), ev('a.2', [], two())] })['event:a.1:1'], [true, true], 'another event is asked first');
  eq(tried({ events: [ev('a.1', [], two('trigger = { tag = BBB } '))] }), { 'event:a.1:0': [true, false], 'event:a.1:1': [true, true] }, 'an option that is closed cannot be chosen');
  eq(tried({ events: [ev('a.1', ['hidden = yes'], two())] }), { 'event:a.1': [true, true] }, 'a hidden event has nothing to choose');
  const g = atWar({ play: { decisions: [['cat', 'dig', 'cost = 0 target_trigger = { FROM = { tag = CCC } } complete_effect = { FROM = { add_stability = 0.1 } }']], categories: { cat: '' } } });
  eq([g.hasDecision('dig'), g.aimedAt('dig'), Boolean(Sim.carryOut(g, Sim.readLine('karar dig'), 'AAA', s => s)), Sim.carryOut(g, Sim.readLine('karar dig@CCC'), 'AAA', s => s), g.touched()], [false, 'dig@CCC', true, null, ['decision:dig']]);
});

check('people are counted the same whoever takes a state, and every way of asking agrees', () => {
  const g = atWar({ mine: 40, options: {} });
  g.world.c.AAA.grow = 0.1;
  const heads = () => Math.round(g.stateView(4).mp / 1000), before = heads();
  g.run('BBB = { transfer_state = 4 } AAA = { transfer_state = 4 }');
  eq(heads(), before);
  g.run('4 = { set_variable = { THIS.k = state_population_k } }');
  eq([g.test('4 = { check_variable = { k > 2999 } }'), g.test('4 = { state_population_k > 2999 }'), g.test('4 = { check_variable = { k < 3001 } }')], [true, true, true]);
});

const PACT = { alliances: {
  want: 'category = short_term completed = { has_country_flag = we_did } complete_effect = { add_political_power = 11 } ratio_progress = { total_amount = 4 completed_amount = var:steps }', leave: 'category = short_term completed = { always = no } cancel = { has_country_flag = give_up } cancel_effect = { set_country_flag = gave_up }',
  great: 'category = manifest completed = { always = no }', hard: 'type = drills modifier = { political_power_gain = 1 }', soft: 'type = drills', mold: 'name = OUR_PACT manifest = great goals = { want leave } default_rules = { hard }',
} };

check('a faction from a template has goals and rules that count for its members', () => {
  const g = start([], { play: PACT }), gain = g.view().power.gain, goal = (id) => g.pact().goals.find(x => x.id === id);
  g.run('create_faction_from_template = { template = mold name = "Our pact" } set_variable = { steps = 1 }');
  eq(g.pact().name, 'Our pact'); eq(g.pact().manifest.id, 'great'); eq(goal('want').part, 0.25);
  eq(g.view().power.gain, gain + 1);
  g.run('set_faction_rule = soft'); eq(g.view().power.gain, gain);
  g.run('set_country_flag = we_did set_country_flag = give_up'); const before = pp(g), daily = g.view().power.daily;
  for (let i = 0; i < 7; i++) g.day();
  eq(goal('want').ok, true); eq(goal('leave').on, false); eq(pp(g), before + 11 + 7 * daily);
  holds(g.world.c.AAA.fl.gave_up, 'the cancel effect did not run');
  g.run('if = { limit = { has_completed_faction_goal = want NOT = { has_faction_goal = leave } has_active_rule = soft } set_country_flag = all_true }');
  holds(g.world.c.AAA.fl.all_true, 'the conditions do not know the faction');
});

check('a person can be the scope: traits, flags, variables and lists', () => {
  const g = start([], { ...withDoctor, play: { ...LAB, traits: { calm: '', brave: 'political_power_gain = 1' } } });
  g.run('doctor = { add_trait = brave remove_trait = calm set_character_flag = seen set_variable = { trips = 3 } injure_scientist_for_days = 5 }');
  g.run('random_character = { limit = { has_trait = brave NOT = { has_trait = calm } has_character_flag = seen is_scientist_injured = yes check_variable = { trips > 2 } } OWNER = { set_country_flag = right_one } }');
  holds(g.world.c.AAA.fl.right_one, 'not found by what it has');
  eq(g.startProject('first'), false, 'the only scientist is hurt');
  g.run('generate_scientist_character = { skills = { wonders = 2 } }');
  eq(g.projects().people.length, 2); eq(g.startProject('first'), true);
});

check('spirits and commands can make equipment better, for battles as well', () => {
  const g = start([], { play: { ...WORKS, ideas: { drill: { cat: 'country', body: 'equipment_bonus = { rifle = { soft_attack = 0.5 instant = yes } }' } } } });
  g.run('add_ideas = drill add_equipment_bonus = { name = gift bonus = { infantry = { build_cost_ic = -0.5 } } }');
  eq(g.gearBoons().map(b => b.t.replace(/[^%\d]/g, '')), ['%50', '%50']);
  g.makeLine('rifle_1'); eq(g.production().lines[0].cost, 0.5);
  g.run('remove_ideas = drill'); eq(g.gearBoons().length, 1);
});

check('what the new systems change is told, can be expected and is saved', () => {
  const g = start([], { ...withDoctor, play: { ...WORKS, ...LAB, ...AGENCY, ...PACT, states: LAB.states } }), old = g.look();
  g.run('mio:smiths = { complete_mio_trait = barrels } complete_special_project = sp:first create_intelligence_agency = yes upgrade_intelligence_agency = watch create_faction_from_template = mold');
  const told = g.changes(old).join('\n'), wanted = g.expect(old).join('\n');
  for (const x of ['barrels', 'first', 'watch', 'want']) { holds(told.includes(x), `not told: ${x}`); holds(wanted.includes(x), `not expected: ${x}`); }
  const h = start([], { ...withDoctor, play: { ...WORKS, ...LAB, ...AGENCY, ...PACT, states: LAB.states } });
  h.load(g.save());
  eq(h.save(), g.save());
  eq(h.orgView('smiths').traits[0].state, 'done');
});

check('load_focus_tree plants another tree: what was done, what goes on, and the way back', () => {
  const woods = { second: { head: 'id = second', focuses: [focus('A', { reward: 'add_political_power = 1000' }), focus('NEW', { groups: [['A']], cost: 5 })] } };
  const g = start([focus('A'), focus('B', { cost: 5 })], { more: { head: 'id = first', woods } });
  g.begin('A'); g.play(7); g.begin('B'); g.play(3);
  const kept = g.save();
  g.run('load_focus_tree = { tree = second keep_completed = yes }');
  eq([g.treeId(), g.focuses.map(f => f.id), status(g, 'A', 'NEW'), g.world.focus], ['second', ['A', 'NEW'], 'done open', null], 'kept');
  g.run('if = { limit = { has_focus_tree = second } set_country_flag = there }'); holds(g.world.c.AAA.fl.there, 'the condition does not know the tree');
  g.begin('NEW'); g.play(35); eq(status(g, 'NEW'), 'done');
  const later = g.save();
  g.load(kept); eq([g.treeId(), g.world.focus.id, status(g, 'A', 'B')], ['', 'B', 'done active'], 'taken back');
  g.load(later); eq([g.treeId(), status(g, 'A', 'NEW')], ['second', 'done done'], 'saved with the game');
  g.run('load_focus_tree = first'); eq([g.treeId(), status(g, 'A', 'B')], ['', 'open open'], 'without keep_completed it begins anew');
  g.run('load_focus_tree = nowhere'); eq(g.treeId(), ''); holds([...g.problems.keys()].join().includes('nowhere'), 'a tree that is not there is not told');
});

check('a focus is taken back with what hung on it', () => {
  const g = start([focus('A'), focus('B', { groups: [['A']] }), focus('C', { groups: [['B', 'D']] }), focus('D')]);
  for (const id of ['A', 'B', 'C', 'D']) g.complete(id);
  g.run('uncomplete_national_focus = { focus = A uncomplete_children = yes }');
  eq(status(g, 'A', 'B', 'C', 'D'), 'open locked done done');
});

check('technologies can be taken over, counted and asked for', () => {
  const g = start([], { play: { techs: { a: { cost: 1, year: 1936, path: [] }, b: { cost: 1, year: 1936, path: [] } } } });
  g.run('BBB = { set_technology = { a = 1 } } inherit_technology = BBB');
  g.run('if = { limit = { has_tech = a num_researched_technologies = 1 can_research = b NOT = { can_research = a } days_since_capitulated > 9999 } set_country_flag = right }');
  holds(g.world.c.AAA.fl.right, 'a condition was wrong');
});

check('resource rights, embargoes and victory points act on states', () => {
  const g = start([], { play: { resources: ['steel', 'oil'], states: [{ id: 1, name: 'A', owner: 'AAA', cores: ['AAA'], r: { steel: 8 }, b: {} }, { id: 2, name: 'B', owner: 'BBB', cores: ['BBB'], r: { steel: 20, oil: 6 }, b: {}, vp: 5, tw: [[7, 5]] }] } });
  const old = g.look();
  const own = (k) => (g.economy().resources.find(x => x.id === k) || { n: 0 }).n;
  const before = own('steel');
  g.run('BBB = { give_resource_rights = { receiver = AAA state = 2 resources = { steel } } }');
  eq([own('steel') - before, own('oil')], [20, 0], 'only what was named');
  g.run('BBB = { give_resource_rights = { receiver = AAA state = 2 } }'); eq(own('oil'), 6, 'all of it');
  const kept = g.save(); g.run('BBB = { remove_resource_rights = 2 }'); eq([own('steel'), own('oil')], [before, 0], 'taken back');
  g.load(kept); eq(own('oil'), 6, 'saved with the game');
  g.run('send_embargo = BBB'); eq([g.test('is_embargoing = BBB'), g.test('BBB = { is_embargoed_by = AAA }')], [true, true]);
  g.run('break_embargo = BBB'); eq(g.test('is_embargoing = BBB'), false);
  g.run('2 = { set_victory_points = { province = 7 value = 9 } set_victory_points = { province = 8 value = 3 } }'); eq(g.world.s[2].vp, 12);
  g.run('set_legitimacy = 40 add_legitimacy = 80 add_collaboration = { target = BBB value = 0.3 }');
  const told = g.changes(old).join('\n'); for (const x of ['5 → 12', '0 → 100', '%30', 'AAA']) holds(told.includes(x), `not told: ${x} in ${told}`);
  eq([g.test('has_legitimacy > 99'), g.test('has_collaboration = { target = BBB value > 0.25 }')], [true, true]);
});

check('whether a modifier of a state is in force may depend on what modifiers change', () => {
  for (const when of ['OWNER = { num_of_factories > 2 }', 'free_building_slots = { building = arms_factory size > 0 include_locked = no }', 'steel > 1', 'industrial_complex > 2', 'can_construct_building = arms_factory']) {
    const g = plot({ r: { steel: 10 } }, { dynamic: { grow: `enable = { ${when} } local_building_slots = 2 state_resource_steel = 4` } }), places = lab(g).places.total;
    g.run('1 = { add_dynamic_modifier = { modifier = grow } }');
    eq([lab(g).places.total - places, g.economy().resources.find(r => r.id === 'steel').n], [2, 14], when);
  }
});

check('a modifier of a state follows a flag on the same day, also in a loaded game', () => {
  const g = plot({}, { dynamic: { grow: 'enable = { OWNER = { has_country_flag = up } } local_building_slots = 5' } }), n = () => lab(g).places.total, places = n();
  g.run('1 = { add_dynamic_modifier = { modifier = grow } }');
  eq(n(), places); g.load(g.save());
  g.run('set_country_flag = up'); eq(n(), places + 5);
  g.run('clr_country_flag = up'); eq(n(), places);
});

check('what a state has lost stays lost in a saved game', () => {
  const g = start([], { play: { tags: ['AAA', 'BBB'], states: [{ id: 1, name: 'A', owner: 'AAA', cores: ['AAA'], b: {} }, { id: 2, name: 'B', owner: 'AAA', con: 'BBB', cores: ['AAA'], b: {} }] } });
  const holder = () => g.test('2 = { is_controlled_by = AAA }');
  eq(holder(), false); g.run('set_state_controller = 2'); eq(holder(), true);
  g.load(g.save()); eq(holder(), true, 'loaded');
});

check('decisions that this world does not know wait until they are known again', () => {
  const make = (decisions) => start([], { play: { decisions, categories: { c: '' } } }), one = [['c', 'theirs', 'cost = 0 days_remove = 30 remove_effect = { set_country_flag = over }']];
  const g = make(one); g.takeDecision('theirs'); g.play(3);
  holds(g.world.dec.theirs, 'the decision is not running');
  const calm = make([]); calm.load(g.save()); eq(calm.world.dec.theirs, undefined); calm.play(2);
  const back = make(one); back.load(calm.save()); holds(back.world.dec.theirs, 'lost'); eq(back.world.rest, undefined);
  back.play(40); holds(back.world.c.AAA.fl.over, 'it did not end');
});

check('what an organization and a project ask at the start holds for the whole game', () => {
  const g = start([], { play: { orgs: { yard: 'allowed = { NOT = { has_country_flag = later } }', shed: 'allowed = { has_country_flag = later }', works: 'allowed = { original_tag = BBB }' }, specs: { s: '' }, projects: { p: 'specialization = s allowed = { NOT = { has_country_flag = later } }' } } });
  const list = () => [g.orgs().map(o => o.id), g.projects().list.map(p => p.id)];
  eq(list(), [['yard'], ['p']]); g.run('set_country_flag = later'); eq(list(), [['yard'], ['p']]);
  g.load(g.save()); eq(list(), [['yard'], ['p']], 'loaded');
});

check('buildings are finished at once only where they still belong to the country', () => {
  const states = [{ id: 1, name: 'A', cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 2 } }, { id: 2, name: 'B', cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 1 } }];
  const g = start([], { play: { states } }); g.order('arms_factory', 2); g.run('BBB = { transfer_state = 2 }'); g.setEasy('build', true); g.day();
  eq([g.stateOf(2).b.arms_factory || 0, g.world.c.AAA.que.length], [0, 0]);
  const h = start([], { play: { states } }); h.convert('industrial_complex', 2, 1); h.run('2 = { remove_building = { type = industrial_complex level = 1 } }'); h.setEasy('build', true); h.day();
  eq([h.stateOf(2).b.industrial_complex || 0, h.stateOf(2).b.arms_factory || 0], [0, 0], 'nothing to convert');
});

check('odd values in the files of institutions stop nothing', () => {
  const g = start([], { play: { orgs: { odd: 'equipment_bonus = 5 initial_trait = { equipment_bonus = nope production_bonus = 3 } trait = { token = t equipment_bonus = 1 }' }, specs: { s: '' }, projects: { p: 'specialization = { nope = 1 } breakthrough_cost = nope' }, agency: { branch: 'empty = { }' } } });
  g.setEasy('free', true); g.orgs(); g.orgView('odd'); g.projects(); g.projectView('p'); g.run('create_intelligence_agency = yes upgrade_intelligence_agency = empty'); g.agency(); g.play(2); g.load(g.save());
});

check('a prototype reward without weight is never drawn', () => {
  for (let seed = 1; seed < 8; seed++) {
    const g = start([], { play: { ...LAB, specs: { wonders: '' }, projects: { first: 'specialization = wonders prototype_time = 1 complexity = 20 generic_prototype_rewards = { none some }' }, rewards: { none: 'weight = { base = 0 } option = { token = a iteration_output = { country_effects = { set_country_flag = wrong } } }', some: 'weight = { base = 1 } option = { token = b iteration_output = { country_effects = { set_country_flag = right } } }' } }, history: withDoctor.history, options: { seed } });
    g.startProject('first'); for (let i = 0; i < 90; i++) { g.day(); while (g.projects().ask.length) g.choosePrize(0); }
    eq(g.world.c.AAA.fl.wrong, undefined, `seed ${seed}`);
  }
});

check('every scenario tells the same mistake again, and only its own', () => {
  const d = madeOf([focus('A', { reward: 'if = { limit = { has_war = yes } add_stabilty = 1 } add_politcal_power = 5' }), focus('B', { reward: 'add_stability = 0.1' })]);
  const out = Sim.runScenarios(d, { list: ['odak A', 'odak A', 'odak B', 'kapalı\nif = { limit = { has_war = yes } add_mnpower = 5 }', 'load_focus_tree = nope', 'load_focus_tree = nope'].map((text, i) => ({ id: `${i}`, name: `${i}`, text })) });
  eq(out.map(r => r.ok), [false, false, true, false, false, false]);
  const lines = (i) => out[i].steps.flatMap(s => s.list || []).join(' '); holds(lines(1).includes('add_politcal_power'), 'the second one does not name it'); holds(!lines(2).includes('add_politcal_power'), 'told where it does not belong');
});

check('expectations written from a game hold in it, also with long fractions', () => {
  const g = start([]), before = g.look();
  g.run('set_variable = { third = 0.333333 } set_variable = { half = 0.5 } set_variable = { minus = -0.1234 }');
  const text = g.expect(before); holds(text.join('\n').includes('half = 0.5'), text.join('\n'));
  for (const line of text.filter(x => x.startsWith('?'))) eq(g.test(line.slice(1)), true, line);
});

check('a scenario can do what is done with a click', () => {
  const d = madeOf([focus('F', { cost: 5 })], { play: { ...WORKS, ...LAB, ...AGENCY, equipment: { ...WORKS.equipment, ...LAB.equipment }, states: LAB.states }, history: withDoctor.history });
  const run = (text) => { const r = Sim.runScenarios(d, { list: [{ id: 'x', name: 'x', text }] })[0]; return r.steps.map(s => (s.ok ? 1 : 0)).join('') + (r.ok ? '' : ` ${JSON.stringify(r.steps.filter(s => !s.ok))}`); };
  eq(run('başla F\nbırak\n?! has_completed_focus = F\nkolay bedava\nözellik smiths barrels\n? mio:smiths = { is_mio_trait_completed = barrels }\naraştır better_rifles\nekip 1 smiths\nkolay bedava kapat'), '111111111');
  eq(run('proje first 1 doctor\nproje dur first\nteşkilat\ntest_effect = yes\ntest has_war = no\nüret rifle_1').split(' ')[0], '111011', 'an unknown command is not taken for a question');
  eq(run('özellik smiths nope\nproje nope\ndoktrin nope\neğit 2 Nobody\nticaret nope 1\npencere a b\nödül 1 a').split(' ')[0], '0000000');
});

/* What scripts of mods lean on. */
const twoLands = (more = {}, b = {}) => ({ ids: [1, 2, 3, 4], ...more, states: [1, 2, 3, 4].map(id => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner: id < 3 ? 'AAA' : 'BBB', cores: id === 2 ? ['AAA', 'BBB'] : [id < 3 ? 'AAA' : 'BBB'], b: { industrial_complex: id }, ...(b[id] || {}) })) });
const flagsOf = (g, t = 'AAA') => Object.keys(g.world.c[t].fl).sort();

check('numbers can be worked out in place, with branches, limits and constants of the mod', () => {
  const g = start([], { play: twoLands({ constants: { 'gain.small': 5, 'gain.big': { a: 1 } } }) });
  const v = (x) => { g.run(`set_variable = { t = ${x} }`); return g.world.c.AAA.v.t; };
  eq(v('{ value = 10 add = 5 multiply = 2 subtract = 6 divide = 4 }'), 6);
  eq([v('{ value = 10 if = { limit = { value = 3 greater_than = 2 } add = 1 } else = { add = 100 } }'), v('{ value = 10 if = { limit = { value = 1 greater_than = 2 } add = 1 } else = { add = 100 } }')], [11, 110]);
  eq([v('{ value = 10 max = 7 }'), v('{ value = 10 min = 7 }')], [10, 7]);
  eq(v('constant:gain.small'), 5);
  g.run('set_temp_variable = { x = 3 } add_political_power = { value = x multiply = 2 }');
  eq(Math.round(pp(g)), 6);
});

check('a name can be the value of a variable', () => {
  const g = start([], { play: { ideas: { calm: 'modifier = { stability_factor = 0.1 }' } } });
  g.run('set_variable = { chosen = token:calm } add_ideas = var:chosen');
  eq([g.test('has_idea = calm'), g.test('has_idea = var:chosen'), g.test('check_variable = { chosen = token:calm }'), g.test('check_variable = { chosen = token:other }')], [true, true, true, false]);
});

check('a decision finds its targets among states and countries, each is a decision of its own', () => {
  const g = start([], { play: twoLands({ categories: { c: '' }, decisions: [
    ['c', 'cores', 'state_target = yes target_array = AAA.core_states target_trigger = { FROM = { is_owned_by = ROOT } } cost = 0 fire_only_once = yes complete_effect = { FROM = { set_state_flag = seen } }'],
    ['c', 'talk', 'target_trigger = { FROM = { has_war = no } } target_root_trigger = { has_country_flag = may } cost = 0 days_remove = 5 complete_effect = { FROM = { set_country_flag = asked } } remove_effect = { FROM = { set_country_flag = over } }'],
  ] }) });
  eq(g.decisionList().map(d => d.id), ['cores@1', 'cores@2'], 'no country before it may');
  eq(g.takeDecision('cores@2'), true);
  eq([g.decisionList().map(d => d.id), g.test('2 = { has_state_flag = seen }'), g.test('1 = { has_state_flag = seen }')], [['cores@1'], true, false]);
  g.run('set_country_flag = may');
  eq(g.decisionList().map(d => d.id), ['cores@1', 'talk@BBB']);
  g.takeDecision('talk@BBB');
  const saved = JSON.parse(JSON.stringify(g.save())), other = start([], { play: twoLands({ categories: { c: '' }, decisions: [['c', 'talk', 'target_trigger = { FROM = { has_war = no } } cost = 0 days_remove = 5 remove_effect = { FROM = { set_country_flag = over } }']] }) });
  g.play(6);
  eq(g.test('BBB = { has_country_flag = over }'), true);
  other.load(saved); other.play(6);
  eq(other.test('BBB = { has_country_flag = over }'), true, 'one under way goes on after loading');
  g.run('activate_targeted_decision = { target = 1 decision = cores }');
  eq(g.test('1 = { has_state_flag = seen }'), true, 'a script can take one');
});

check('scripts hear of war and peace once, with the right countries', () => {
  const tell = (name, more = '') => [name, `effect = { ROOT = { set_country_flag = ${name}_root } FROM = { set_country_flag = ${name}_from } ${more} }`];
  const g = start([], { play: twoLands({ onActions: ['on_war', 'on_peace', 'on_declare_war', 'on_generate_wargoal', 'on_wargoal_expire', 'on_faction_formed', 'on_offer_join_faction', 'on_leave_faction', 'on_guarantee', 'on_state_control_changed'].map(n => tell(n, n === 'on_war' ? 'add_to_variable = { wars = 1 }' : '')) }) });
  g.run('create_wargoal = { target = BBB type = annex_everything expire = 5 generator = { 3 } }');
  eq([flagsOf(g), flagsOf(g, 'BBB'), g.test('has_wargoal_against = BBB'), g.test('has_wargoal_against = { target = BBB type = annex_everything }'), g.test('has_wargoal_against = { target = BBB type = puppet }')], [['on_generate_wargoal_root'], ['on_generate_wargoal_from'], true, true, false]);
  g.play(6);
  eq([g.test('has_wargoal_against = BBB'), flagsOf(g, 'BBB').includes('on_wargoal_expire_root'), flagsOf(g).includes('on_wargoal_expire_from')], [false, true, true], 'a reason for war can run out');
  g.run('declare_war_on = { target = BBB type = annex_everything }');
  eq([g.world.c.AAA.v.wars, g.world.c.BBB.v.wars, flagsOf(g).includes('on_declare_war_root'), g.test('has_war_with = BBB')], [1, 1, true, true]);
  g.run('white_peace = BBB');
  eq([flagsOf(g).includes('on_peace_root'), flagsOf(g, 'BBB').includes('on_peace_root')], [true, true]);
  g.run('create_faction = "Us" add_to_faction = BBB BBB = { leave_faction = yes } give_guarantee = BBB transfer_state = 3');
  eq([flagsOf(g).filter(x => /faction|guar|state/.test(x)), flagsOf(g, 'BBB').filter(x => /faction|guar|state/.test(x))],
    [['on_faction_formed_from', 'on_faction_formed_root', 'on_guarantee_root', 'on_leave_faction_from', 'on_offer_join_faction_root', 'on_state_control_changed_root'], ['on_guarantee_from', 'on_leave_faction_root', 'on_offer_join_faction_from', 'on_state_control_changed_from']]);
});

check('a new government is told with the old one, a puppet gets the government of its overlord', () => {
  const g = start([], { play: twoLands({ ideologies: { democratic: '', fascism: '', communism: '', neutrality: '' }, nations: { BBB: [['', { cap: 3, gov: 'democratic', pop: { democratic: 100 } }]] }, onActions: [
    ['on_government_change', 'effect = { add_to_variable = { changes = 1 } }'],
    ['on_ruling_party_change', 'effect = { if = { limit = { check_variable = { old_ideology_token = token:neutrality } } set_country_flag = was_neutral } add_to_variable = { parties = 1 } }'],
    ['on_subject_autonomy_level_change', 'effect = { set_country_flag = level FROM = { set_country_flag = lord } }'], ['on_subject_free', 'effect = { set_country_flag = free }'],
  ] }) });
  g.run('set_politics = { ruling_party = fascism }');
  eq([g.world.c.AAA.v.changes, g.world.c.AAA.v.parties, flagsOf(g)], [1, 1, ['was_neutral']]);
  g.run('set_autonomy = { target = BBB autonomy_state = autonomy_puppet freedom_level = 0.4 }');
  eq([g.test('BBB = { has_government = fascism is_subject_of = AAA }'), g.world.c.BBB.v.changes || 0, g.world.c.BBB.v.parties], [true, 0, 1], 'an overlord does not make it a change of government');
  g.run('set_autonomy = { target = BBB autonomy_state = autonomy_dominion }');
  eq([flagsOf(g, 'BBB'), flagsOf(g).includes('lord')], [['level'], true]);
  g.run('end_puppet = BBB');
  eq([flagsOf(g, 'BBB'), g.test('BBB = { is_subject = no }')], [['free', 'level'], true]);
});

check('scripts that call each other without end are stopped and named', () => {
  const g = start([], { play: twoLands({ onActions: [['on_state_control_changed', 'effect = { if = { limit = { 3 = { is_owned_by = AAA } } BBB = { transfer_state = 3 } } else = { AAA = { transfer_state = 3 } } }']] }) });
  g.run('transfer_state = 3');
  g.play(2);
  holds([...g.problems.keys()].some(x => x.includes('on_state_control_changed')), 'not named');
});

check('ideas can last weeks and months, and a leader of another party can get a trait', () => {
  const g = start([], { play: { ideas: { calm: '' }, traits: { stern: '' }, ideologies: { democratic: 'types = { liberal = { } }', neutrality: 'types = { despot = { } }' } } });
  g.run('add_timed_idea = { idea = calm weeks = 2 days = 1 }');
  g.play(14);
  eq(g.test('has_idea = calm'), true, 'day 14');
  g.play(1);
  eq(g.test('has_idea = calm'), false, 'day 15');
  g.run('create_country_leader = { name = "One" ideology = liberal traits = { } } add_country_leader_trait = { trait = stern ideology = liberal }');
  eq(g.world.c.AAA.leads.democratic.traits, ['stern']);
});

const near = (a, b, what = '') => { if (Math.abs(a - b) > 1e-6) throw new Error(`${what} got ${a}, wanted ${b}`); };

check('stability and war support count the war, the kind of war, the ruling party and the tension', () => {
  const g = start([], { play: twoLands(), history: 'set_politics = { ruling_party = neutrality } set_popularities = { neutrality = 40 democratic = 60 } set_stability = 0.5 set_war_support = 0.3' });
  near(g.sums().stability, 0.5 + 0.4 * 0.15); near(g.sums().warSupport, 0.3);
  g.run('add_threat = 50'); g.world.threat = 50;
  near(g.sums().warSupport, 0.5);
  g.run('declare_war_on = { target = BBB type = annex_everything }');
  const calm = g.world.threat / 100 * 0.4;
  near(g.sums().stability, 0.56 - 0.2); near(g.sums().warSupport, 0.3 + calm - 0.2, 'who attacks');
  near(g.sums('BBB').warSupport - g.world.c.BBB.ws - calm, 0.2, 'who is attacked');
});

check('modifiers act on what war does to stability, and by the week', () => {
  const ideas = { steady: { cat: 'country', body: 'modifier = { war_stability_factor = 0.05 offensive_war_stability_factor = 0.05 defensive_war_stability_factor = 0.5 party_popularity_stability_factor = 0.05 }' }, growing: { cat: 'country', body: 'modifier = { stability_weekly = 0.01 stability_weekly_factor = 1 war_support_weekly = -0.01 weekly_manpower = 500 political_power_cost = 0.5 }' } };
  const g = start([], { play: twoLands({ ideas }), history: 'set_politics = { ruling_party = neutrality } set_popularities = { neutrality = 100 } set_stability = 0.5 set_war_support = 0.5' });
  g.run('add_ideas = steady'); near(g.sums().stability, 0.5 + 0.2);
  g.run('declare_war_on = { target = BBB type = annex_everything }'); near(g.sums().stability, 0.7 - 0.1);
  const h = start([], { play: twoLands({ ideas }), history: 'set_politics = { ruling_party = neutrality } set_popularities = { neutrality = 100 } set_stability = 0.5 set_war_support = 0.5' });
  const daily = () => { const at = h.world.c.AAA.pp; h.play(1); return h.world.c.AAA.pp - at; }, before = daily();
  h.run('add_ideas = growing');
  near(before - daily(), 0.5);
  const c = h.world.c.AAA, was = [c.st, c.ws, c.mp];
  h.play(7);
  near(c.st - was[0], 0.02); near(c.ws - was[1], -0.01); eq(c.mp - was[2], 500);
});

check('a spirit with do_effect counts only while its condition holds', () => {
  const g = start([], { play: { ideas: { bold: { cat: 'country', body: 'do_effect = { has_country_flag = go } modifier = { political_power_gain = 1 }' } } } }), gain = () => g.sums('AAA').mods.political_power_gain || 0;
  g.run('add_ideas = bold'); eq(gain(), 0);
  g.run('set_country_flag = go'); eq(gain(), 1);
  g.run('clr_country_flag = go'); g.play(1); eq(gain(), 0);
});

check('an ideology brings modifiers and rules, a spirit and a script overrule them', () => {
  const ideologies = { democratic: 'types = { liberalism = { } } rules = { can_create_factions = no can_guarantee_other_ideologies = no } modifiers = { generate_wargoal_tension = 1 join_faction_tension = 0.8 }', fascism: 'types = { nazism = { } } rules = { can_create_factions = yes }' };
  const g = start([], { play: twoLands({ ideologies, ideas: { league: { cat: 'country', body: 'rule = { can_create_factions = yes }' } } }), history: 'set_politics = { ruling_party = democratic } set_popularities = { democratic = 100 } add_political_power = 200' });
  const stop = (id) => (g.dealings('BBB').find(x => x.id === id) || {}).stop;
  eq([g.test('has_rule = can_create_factions'), g.sums('AAA').mods.generate_wargoal_tension], [false, 1]);
  eq([Boolean(stop('justify')), Boolean(stop('join'))], [true, true]);
  g.run('add_ideas = league'); eq(g.test('has_rule = can_create_factions'), true);
  g.run('set_rule = { can_create_factions = no }'); eq(g.test('has_rule = can_create_factions'), false);
  g.world.threat = 100; eq(stop('justify'), '');
  g.run('set_politics = { ruling_party = fascism }'); eq(g.sums('AAA').mods.generate_wargoal_tension || 0, 0);
});

check('a subject gives factories and men to its overlord, as its degree of freedom says', () => {
  const autonomy = { autonomy_puppet: 'min_freedom_level = 0.4 modifier = { cic_to_overlord_factor = 0.25 mic_to_overlord_factor = 0.5 autonomy_manpower_share = 0.5 conscription = 0.01 }' };
  const g = start([], { play: twoLands({ autonomy, ideas: { gift: { cat: 'country', body: 'targeted_modifier = { tag = AAA cic_to_target_factor = 0.5 }' } } }, Object.fromEntries([1, 2, 3, 4].map(id => [id, { b: { industrial_complex: 4, arms_factory: 2 } }]))) });
  const f = (t) => { const x = g.sums(t).factories; return [x.civ, x.mil]; };
  eq([f('AAA'), f('BBB')], [[8, 4], [8, 4]]);
  g.run('puppet = BBB');
  eq([f('AAA'), f('BBB')], [[10, 6], [6, 2]]);
  g.run('end_puppet = BBB'); eq([f('AAA'), f('BBB')], [[8, 4], [8, 4]]);
  g.run('BBB = { add_ideas = gift }'); eq([f('AAA'), f('BBB')], [[12, 4], [4, 4]]);
});

check('bonuses for a kind of battalion count for its part of the division', () => {
  const units = { foot: { mp: 1000, days: 90, need: { }, cat: ['category_all_infantry'], w: { og: 60 } }, gun: { mp: 500, days: 90, need: { }, cat: ['category_line_artillery'] }, elite: { mp: 1000, days: 90, need: { }, cat: ['category_all_infantry', 'category_special_forces'] } };
  const g = start([], { play: { units } });
  g.run('division_template = { name = "Mixed" regiments = { foot = { x = 0 y = 0 } gun = { x = 0 y = 1 } } }');
  const { by } = g.mightOf('AAA', 'Mixed');
  near(by.infantry[2], 0.5); near(by.artillery[2], 0.5); near(by.infantry[0] + by.artillery[0], 1);
  eq([Boolean(by.armor), Boolean(by.special_forces)], [false, false]);
});

check('only a part of the army may be special forces', () => {
  const units = { foot: { mp: 1000, days: 90, need: { } }, marine: { mp: 1000, days: 90, need: { }, cat: ['category_special_forces'] } };
  const g = armed({ play: { units, ideas: { more: { cat: 'country', body: 'modifier = { special_forces_cap_flat = 10 }' } } } });
  g.run('add_manpower = 10000000 division_template = { name = "Sea" regiments = { marine = { x = 0 y = 0 } marine = { x = 0 y = 1 } } }');
  eq(g.army().elite, { used: 0, cap: 24, left: 24 });
  eq([g.train('Sea', 13), g.train('Sea', 12), g.train('Sea', 1)], [false, true, false]);
  g.run('add_ideas = more'); eq([g.army().elite.left, g.train('Sea', 5)], [10, true]);
});

check('every modifier can be traced to where it comes from', () => {
  const ideas = { up: { cat: 'country', body: 'modifier = { stability_factor = 0.05 army_attack_factor = 0.1 cannot_use_abilities = 1 }' }, down: { cat: 'country', body: 'modifier = { stability_factor = -0.05 }' } };
  const g = start([], { play: { ideas, techs: { drill: { cost: 1, mods: 'army_attack_factor = 0.05' } } } });
  g.run('add_ideas = up add_ideas = down set_technology = { drill = 1 }');
  const of = (key) => g.ledger().find(x => x.key === key);
  eq(of('stability_factor').parts.map(x => x.name).sort(), ['down', 'up']);
  eq([of('army_attack_factor').parts.length, of('army_attack_factor').grade, of('cannot_use_abilities').grade], [2, 'near', 'none']);
  near(g.sums().stabilityParts.reduce((n, x) => n + x[1], 0), g.sums().stability);
  for (const x of g.ledger()) near(g.sums().mods[x.key] || 0, { stability_factor: 0, army_attack_factor: 0.15, cannot_use_abilities: 1 }[x.key], x.key);
});

check('what a subject builds counts for its overlord at once, as after loading', () => {
  const play = twoLands({ autonomy: { autonomy_puppet: 'min_freedom_level = 0.4 modifier = { cic_to_overlord_factor = 0.25 }' } }), g = start([], { play });
  g.run('puppet = BBB');
  const before = g.sums().factories.civ;
  g.run('3 = { add_extra_state_shared_building_slots = 12 add_building_construction = { type = industrial_complex level = 8 instant_build = yes } }');
  const now = g.sums().factories.civ, h = start([], { play });
  h.load(g.save());
  eq([now > before, h.sums().factories.civ], [true, now]);
  g.run('BBB = { set_autonomy = { target = BBB autonomy_state = autonomy_free } } end_puppet = BBB');
  eq(g.sums().factories.civ, 3, 'and no more once it is free');
});

check('a reason for war that ends leaves the others, and scripts may change them meanwhile', () => {
  const expire = ['on_wargoal_expire', 'effect = { FROM = { remove_wargoal = { target = BBB type = all } } }'];
  const g = start([], { play: twoLands() });
  g.world.c.AAA.v['wargoal@BBB'] = 1;  // justified: no kind, no end
  g.run('create_wargoal = { target = BBB type = annex_everything expire = 5 }'); g.play(7);
  eq(g.test('has_wargoal_against = BBB'), true);
  g.run('remove_wargoal = { target = BBB type = all }');
  eq(g.test('has_wargoal_against = BBB'), false);
  const h = start([], { play: twoLands({ onActions: [expire] }) });
  h.run('create_wargoal = { target = BBB type = annex_everything expire = 5 } create_wargoal = { target = BBB type = topple_government expire = 5 }'); h.play(7);
  eq(h.test('has_wargoal_against = BBB'), false);
});

check('scripts that call each other, and values made of themselves, come to an end', () => {
  const g = start([focus('A', { aiWillDo: 'base = mtth:a' })], { play: twoLands({ onActions: [['on_guarantee', 'effect = { give_guarantee = BBB give_guarantee = CCC }']], chances: { a: 'base = 1 modifier = { factor = mtth:a }' }, constants: { b: 'constant:b' } }) });
  const t = Date.now();
  g.run('give_guarantee = BBB');
  eq([Date.now() - t < 2000, [...g.problems.keys()].some(x => /on_guarantee/.test(x))], [true, true]);
  g.run('set_variable = { x = constant:b }');
  eq(g.statuses(), ['open']);
});

check('a country of the computer gives up a continuous focus that it may no longer have', () => {
  const g = world([{ tag: 'AAA', head: '', focuses: TEN }], { play: { palettes: ['id = p default = yes focus = { id = calm available = { NOT = { has_country_flag = shut } } modifier = { stability_factor = 0.2 } }'] }, options: { ai: true } });
  g.play(1);
  for (const f of TEN) g.world.c.AAA.done[f.id] = 1;
  g.play(15);
  eq(g.world.c.AAA.mind.steady, 'calm');
  g.run('AAA = { set_country_flag = shut }'); g.play(8);
  eq(g.world.c.AAA.mind.steady || '', '');
});

check('a spirit that counts only while a condition holds follows it day by day, also after loading', () => {
  const play = { ideas: { proud: { cat: 'country', body: 'do_effect = { check_variable = { x > 2 } } modifier = { political_power_gain = 5 }' } } }, g = start([], { play }), gain = (x) => { const before = pp(x); x.play(1); return Math.round(pp(x) - before); };
  g.run('add_ideas = proud'); eq([gain(g), gain(g)], [2, 2]);
  g.run('set_variable = { x = 3 }'); eq([gain(g), gain(g)], [7, 7]);
  const h = start([], { play }); h.load(g.save()); eq(gain(h), 7);
  g.run('set_variable = { x = 1 }'); eq(gain(g), 2);
});

check('command power can be raised above its usual limit', () => {
  const g = start([], { play: { ideas: { staff: { cat: 'country', body: 'modifier = { max_command_power = 100 }' } } } });
  g.run('add_command_power = 500');
  eq(g.view().command, 200);
  g.run('add_ideas = staff add_command_power = 500');
  eq(g.view().command, 300);
});

check('the best of a ranking stays in the variable that a script names', () => {
  const g = start([], { play: twoLands({ scorers: { s2: 'targets = { target_root_trigger = { always = yes } targets = { BBB } targets_dynamic = no score = { base = 5 } }' } }) });
  g.run('get_highest_scored_country = { scorer = s2 var = best }');
  eq(g.test('has_variable = best'), true);
  g.run('get_highest_scored_country_temp = { scorer = s2 var = other }');
  eq(g.test('has_variable = other'), false);
});

check('whoever only looks draws no numbers', () => {
  const g = start([focus('A', { available: 'set_temp_variable_to_random = { var = x min = 0 max = 10 } check_variable = { x > 5 }' })]), { seed } = g.world, first = g.statuses()[0];
  eq([...new Set([1, 2, 3, 4, 5].map(() => g.statuses()[0]))], [first]);
  eq(g.world.seed, seed);
  const days = new Set();
  for (let i = 0; i < 30; i++) { g.play(1); days.add(g.statuses()[0]); }
  eq(days.size, 2, 'another day, another number');
});

check('two people made on one day are two, and nobody is put on a list', () => {
  const g = start([]), n = Object.keys(g.world.c.AAA.men).length;
  g.run('generate_character = { name = "One" advisor = { slot = political_advisor idea_token = one } } generate_character = { name = "Two" advisor = { slot = political_advisor idea_token = two } }');
  eq(Object.keys(g.world.c.AAA.men).length - n, 2);
  g.run('add_to_array = { array = global.x value = FROM.FROM } add_to_array = { array = global.x value = 4 }');
  eq(g.world.gv['x^'], [4]);
});

const PALETTE = `id = common default = yes focus = { id = drill daily_cost = 2 modifier = { army_attack_factor = 0.1 } select_effect = { set_country_flag = drilling } cancel_effect = { clr_country_flag = drilling } }
  focus = { id = study available = { has_stability > 0.9 } modifier = { research_speed_factor = 0.1 } }`;
const TEN = Array.from({ length: 11 }, (_, i) => ({ id: `F${i}`, x: i, y: 0, cost: 1, prereqs: [], mutually: [], reward: '' }));

check('a continuous focus opens after ten others, costs power every day and ends when another focus begins', () => {
  const g = start(TEN, { play: { palettes: [PALETTE, 'id = other country = { factor = 0 modifier = { add = 5 tag = BBB } } focus = { id = theirs }'] }, history: 'set_stability = 0.5' });
  eq(g.steadyView().list.map(x => [x.id, x.cost, Boolean(x.stop)]), [['drill', 2, true], ['study', 1, true]]);
  for (let i = 0; i < 10; i++) g.complete(`F${i}`);
  eq(g.steadyView().list.map(x => [x.id, Boolean(x.stop)]), [['drill', false], ['study', true]]);
  g.run('add_political_power = 100');
  const day = () => { const at = pp(g); g.play(1); return pp(g) - at; }, free = day();
  eq([g.carryOn('study'), g.carryOn('drill'), g.sums().mods.army_attack_factor, flagsOf(g)], [false, true, 0.1, ['drilling']]);
  near(free - day(), 2);
  eq(g.begin('F10'), true);
  eq([g.steadyView().now, g.sums().mods.army_attack_factor || 0, flagsOf(g)], ['', 0, []]);
});

check('a focus that cannot be met is bypassed only if it says so, and some cannot be given up', () => {
  const f = (id, extra) => ({ id, x: 0, y: 0, cost: 1, prereqs: [], mutually: [], reward: '', available: 'has_war = yes', bypass: 'has_country_flag = skip', extra });
  const g = start([f('strict', []), f('open', ['bypass_if_unavailable = yes']), { ...f('fixed', ['cancelable = no']), available: '' }]);
  g.run('set_country_flag = skip'); g.play(1);
  eq(['strict', 'open', 'fixed'].map(id => g.status(g.byId.get(id))), ['blocked', 'bypassed', 'bypassed']);
  const h = start([{ ...f('fixed', ['cancelable = no']), available: '' }]);
  h.begin('fixed'); h.abandon();
  eq([h.canAbandon(), h.world.focus.id], [false, 'fixed']);
});

check('a joint focus is done for all that take part, each with its own reward', () => {
  const g = start([{ id: 'J', kind: 'joint_focus', x: 0, y: 0, cost: 1, prereqs: [], mutually: [], reward: 'set_country_flag = all', extra: ['joint_trigger = { is_in_faction_with = FROM }', 'completion_reward_joint_originator = { set_country_flag = first }', 'completion_reward_joint_member = { set_country_flag = member }'] }], { play: twoLands() });
  g.run('create_faction = pact add_to_faction = BBB');
  g.complete('J');
  eq([flagsOf(g), flagsOf(g, 'BBB'), Boolean(g.world.c.BBB.done.J)], [['all', 'first'], ['all', 'member'], true]);
});

check('great news reach only those that they are meant for', () => {
  const news = (id, extra) => ({ id, type: 'news_event', title: id, isTriggeredOnly: true, options: [{ label: 'ok', effect: '' }], extra: ['major = yes', ...extra] });
  const g = start([], { play: twoLands(), events: [news('n.1', []), news('n.2', ['show_major = { tag = CCC }']), news('n.3', ['show_major = { tag = AAA }']), news('n.4', ['fire_for_sender = no'])] });
  for (const id of ['n.1', 'n.2', 'n.3', 'n.4']) g.run(`BBB = { news_event = ${id} }`);
  g.run('news_event = n.4');
  const seen = [];
  while (g.pending) { seen.push(g.pending.id); g.answer(0); }
  eq(seen, ['n.1', 'n.3', 'n.4']);
});

check('what the engine says it simulates is in its code, and nothing of the game is unknown to it', () => {
  const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8'), names = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'script_names.json'), 'utf8'));
  let code = src;
  for (const [a, b] of [['const MODIFIER_NAMES = {', '\n    };'], ['const ACTING = new Set(`', '`.split'], ['const HEARD = new Set(`', '`.split'], ['const OTHER_EFFECTS', '`.split'], ['const OTHER_TRIGGERS', '`.split']]) { const i = code.indexOf(a), j = code.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`no ${a}`); code = code.slice(0, i) + code.slice(j); }
  const list = (name) => new RegExp(`const ${name} = new Set\\(\`([^\`]*)`).exec(src)[1].split(/\s+/);
  eq(list('ACTING').filter(m => !new RegExp(`(?:\\.|'|"|\`)${m}(?:@|\\b)`).test(code)), []);
  eq(list('HEARD').filter(m => !new RegExp(`['\`]${m}(?:['\`]|_\\$)`).test(code)), []);
  const g = start([]), lost = [];
  for (const [kind, part] of [['effect', names.effects], ['trigger', names.triggers]]) for (const words of Object.values(part)) for (const w of words.split(' ')) if (g.grade(kind, w) === 'unknown') lost.push(w);
  eq(lost, []);
  eq([g.grade('modifier', 'stability_factor'), g.grade('modifier', 'army_attack_factor'), g.grade('modifier', 'cannot_use_abilities'), g.grade('effect', 'add_political_power'), g.grade('effect', 'no_such_thing'), g.grade('moment', 'on_daily_GER')], ['full', 'near', 'none', 'full', 'unknown', 'full']);
});

// What a record says, short: [command, what it changed, [what stands in it]]
const told = (n) => [n.kind ? `${n.kind} ${n.id}` : n.k, n.n || [], n.kids.map(told)];
const followed = (focuses, about = {}, hooks = false) => { const g = start(focuses, about); g.follow('AAA', { hooks }); return g; };

check('the trace says what each line changed, which branch ran and why', () => {
  const g = followed([focus('A', { reward: 'add_political_power = 100 if = { limit = { has_war = yes } add_stability = 0.1 } else_if = { limit = { has_stability > 0.4 } set_variable = { gold = 7 } add_to_variable = { gold = 3 } } else = { add_political_power = 1 }' })]);
  g.complete('A');
  const [r] = g.trail.list;
  eq(g.trail.list.length, 1);
  eq([r.kind, r.id, r.day], ['focus', 'A', g.world.day]);
  eq(told(r)[2].map(k => k[0]), ['add_political_power', 'if']);
  eq(r.kids[0].n.length, 1);
  const branch = r.kids[1];
  eq(branch.arms.map(a => a.ok), [false, true]);
  eq(branch.arms[0].why.map(w => w.ok), [false]);
  eq(branch.kids.map(k => [k.k, k.n]), [['set_variable', ['gold: 0 → 7']], ['add_to_variable', ['gold: 7 → 10']]]);
});

check('the trace tells what did not work: no such scope, nothing that fits, a command that is unknown', () => {
  const g = followed([]);
  g.run('every_owned_state = { limit = { state = 99 } add_manpower = 5 } random_owned_state = { add_manpower = 5 } 999 = { add_manpower = 5 } add_stabilty = 0.1 set_temp_variable = { a = 4 }');
  const [every, one, gone, wrong, temp] = g.trail.list[0].kids;
  eq(every.hits, [0, 1, 0]);
  eq(one.hits, [1, 1, 1]);
  eq(one.kids.length, 1);
  eq([gone.lost || wrong.none, wrong.none], [1, 1]);
  eq(temp.n.length, 1);
});

check('a followed game goes on like any other', () => {
  const about = { play: { ...twoLands(), onActions: [['on_daily', 'effect = { random_list = { 50 = { add_political_power = 1 } 50 = { add_to_variable = { x = 1 } } } random_owned_state = { add_manpower = 1 } }'], ['on_monthly', 'effect = { random = { chance = 40 add_stability = 0.01 } }']] }, events: [event('e.1', { options: [{ label: 'a', effect: 'random_list = { 1 = { add_stability = 0.01 } 1 = { add_war_support = 0.01 } }' }] })] };
  const lives = [0, 1, 2, 3].map(how => {
    const g = start([focus('A', { reward: 'country_event = { id = e.1 days = 3 random_days = 5 }' })], about);
    if (how) g.follow('AAA', { hooks: how > 1 });
    if (how === 3) { g.watch(['x', 'stability', 'x > 5']); g.halt(['x > 9', 'e.1', 'A', 'stability']); }
    g.begin('A');
    for (let i = 0; i < 120; i++) { g.day(); while (g.pending) g.answer(0); }
    return g.save();
  });
  eq(lives.map(s => s === lives[0]), [true, true, true, true]);
});

check('an event knows what called it, and the trace why one did not happen', () => {
  const g = followed([focus('A', { reward: 'country_event = { id = e.1 days = 2 } country_event = e.2 country_event = e.3' })], { events: [event('e.1'), event('e.2', { extra: ['trigger = { has_war = yes }'] })] });
  g.complete('A');
  eq(g.trail.list[0].kids.flatMap(k => k.kids).map(k => [k.id, k.stayed, (k.why || []).length]), [['e.2', 'trigger', 1], ['e.3', 'missing', 0]]);
  g.play(3);
  eq([g.pending.id, g.calledBy.kind, g.calledBy.id], ['e.1', 'focus', 'A']);
  g.answer(0);
  const last = g.trail.list[g.trail.list.length - 1];
  eq([last.kind, last.id, last.i, last.by.id], ['option', 'e.1', 0, 'A']);
});

check('daily on_actions are written down only on request', () => {
  const about = { play: { onActions: [['on_daily', 'effect = { add_political_power = 1 }']] } };
  const quiet = followed([], about), all = followed([], about, true);
  quiet.play(5);
  all.play(5);
  eq([quiet.trail.list.length, all.trail.list.length], [0, 5]);
  all.play(200);
  if (all.trail.list.length > 60) throw new Error(`${all.trail.list.length} records`);
});

check('a watched value tells who changed it and when', () => {
  const g = followed([focus('A', { reward: 'add_to_variable = { gold = 5 }' })], { play: { onActions: [['on_monthly', 'effect = { add_to_variable = { gold = 1 } }']] } });
  g.watch(['gold', 'gold > 5']);
  g.complete('A');
  g.play(40);
  const [gold, more] = g.watchList();
  eq(gold.by.map(x => [x.a, x.b, x.kind, x.id]), [[0, 5, 'focus', 'A'], [5, 6, 'hook', 'on_monthly']]);
  eq([gold.now, gold.seen.map(x => x[1]), more.when, more.now], [6, [0, 5, 6], true, true]);
  g.watch(['gold > 5']);
  eq(g.watchList().map(w => w.name), ['gold > 5']);
});

check('halts stop the time once when a condition comes true, a value changes, or something named happens', () => {
  const g = followed([focus('A')], { events: [event('e.1')], play: { onActions: [['on_daily', 'effect = { add_to_variable = { x = 1 } }']] } });
  eq(g.halt(['x > 3', 'e.1', 'A', 'flagged']).map(h => h.k), ['when', 'event', 'focus', 'value']);
  const stopsOf = (days) => { const out = []; for (let i = 0; i < days; i++) { g.day(); out.push(...g.takeStops().filter(s => s.kind === 'halt').map(s => [i, s.id])); } return out; };
  eq(stopsOf(10), [[3, 'x > 3']]);
  g.run('country_event = e.1');
  g.complete('A');
  eq(g.takeStops().filter(s => s.kind === 'halt').map(s => s.id), ['e.1', 'A']);
  g.answer(0);
  g.run('set_variable = { flagged = 2 }');
  eq(stopsOf(2), [[0, 'flagged']]);
});

check('going back takes the trace and the watched values back', () => {
  const g = followed([focus('A', { reward: 'set_variable = { gold = 5 }' }), focus('B', { reward: 'set_variable = { gold = 9 }' })]);
  g.watch(['gold']);
  g.complete('A');
  g.play(2);
  const saved = g.save(), { no } = g.trail;
  g.play(1);
  g.complete('B');
  g.play(1);
  const all = g.followed();
  g.load(saved);
  g.unfollow(no, all);
  eq([g.trail.list.map(r => r.id), g.watchList()[0].now, g.watchList()[0].by.length], [['A'], 5, 1]);
  g.follow(null);
  g.complete('B');
  eq([g.trail.list, g.watchList()], [[], []]);
});

/* A followed game is the same game. Each of these scripts runs once with nobody looking and once with the trace, watched
   values and halts: the worlds that they leave behind have to be equal to the letter. */
check('following, watching and halting change nothing that a script can notice', () => {
  const lands = { ids: [1, 2, 3, 4], states: [1, 2, 3, 4].map(id => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner: id < 3 ? 'AAA' : 'BBB', cores: [id < 3 ? 'AAA' : 'BBB'], b: { industrial_complex: id } })) };
  const moods = {
    ideas: { calm: { cat: 'country', body: 'do_effect = { has_country_flag = rich } modifier = { stability_factor = 0.3 }' }, other: { cat: 'country', body: 'modifier = { political_power_gain = 1 }' } },
    dynamic: { dyn: 'enable = { has_country_flag = rich } stability_factor = 0.3' },
  };
  const rich = 'add_ideas = other set_country_flag = rich if = { limit = { has_stability > 0.7 } set_variable = { gold = 1 } }';
  for (const [what, before, script] of [
    ['a temporary variable in a limit', '', 'if = { limit = { add_to_temp_variable = { x = 1 } check_variable = { x > 0 } } set_variable = { gold = x } }'],
    ['taken from one', '', 'set_temp_variable = { n = 3 } if = { limit = { subtract_from_temp_variable = { n = 1 } check_variable = { n > 0 } } add_political_power = n }'],
    ['a loop that is not reached', '', 'add_to_array = { a = 5 } add_to_array = { a = 9 } if = { limit = { OR = { always = yes any_of = { array = a value = v check_variable = { v > 8 } } } } set_variable = { gold = v } }'],
    ['a question that is not reached', '', 'if = { limit = { OR = { always = yes ai_irrationality > 5 } } set_variable = { gold = 1 } }'],
    ['a spirit with a condition', 'add_ideas = calm', rich], ['a dynamic modifier with a condition', 'add_dynamic_modifier = { modifier = dyn }', rich],
  ]) {
    const play = (look) => {
      const g = start([], { play: { ...lands, ...moods } });
      if (look) { g.follow('AAA', { hooks: true }); g.watch(['stability', 'BBB.gold', 'CCC = { has_war = yes }', 'x']); g.halt(['DDD = { has_government = fascism }', 'EEE.gold', 'has_stability > 0.7']); }
      if (before) g.run(before);
      g.play(2); g.run(script); g.play(2);
      return [g.save(), [...g.unknown.keys()]];
    };
    eq(play(true), play(false), what);
  }
});

check('why a branch was taken is told as it was when the script asked', () => {
  const g = followed([focus('A', { reward: 'if = { limit = { add_to_temp_variable = { x = 1 } check_variable = { x = 1 } } add_political_power = 1 }' })]);
  g.complete('A');
  eq(g.trail.list[0].kids[0].arms[0].why.map(w => w.ok), [true, true]);
});

check('what is typed in to be watched says nothing about the mod', () => {
  const g = followed([focus('A')]), said = () => [g.unknown.size, g.problems.size, g.missing.size, g.strangeNames().length], before = said();
  g.watch(['mispelt = { x = y }', '777.gold', 'constant:foo', 'mispelt > 3', 'ai_irrationality > 5']); g.halt(['wrong = { a = b }', '778.gold']);
  g.watchList(); g.run('set_variable = { gold = 1 }'); g.play(3);
  eq(said(), before);
});

check('a halt keeps waiting while its list is looked at, and names the record that did it', () => {
  const g = followed([focus('A', { reward: 'set_variable = { gold = 9 }' })]);
  g.halt(['gold > 5', 'gold']);
  g.complete('A'); g.run('add_political_power = 1');
  g.haltList(); g.halt(['gold > 5', 'gold']);
  g.day();
  eq(g.takeStops().filter(s => s.kind === 'halt').map(s => [s.id, s.b, s.no]), [['gold > 5', true, g.trail.list[0].no], ['gold', 9, g.trail.list[0].no]]);
  g.day();
  eq(g.takeStops().filter(s => s.kind === 'halt'), []);
});

check('a value that is no number is no change every day', () => {
  const g = followed([]);
  g.watch(['gold']); g.halt(['gold']);
  g.run('set_variable = { name = token:abc } set_variable = { gold = 2 } multiply_variable = { gold = name }');
  g.day(); g.takeStops();
  const n = g.watchList()[0].seen.length;
  g.play(4);
  eq([g.takeStops().filter(s => s.kind === 'halt').length, g.watchList()[0].seen.length], [0, n]);
});

check('halts know the focuses of the followed country and decisions with their target', () => {
  const trees = ['AAA', 'BBB'].map(tag => ({ tag, head: '', focuses: [focus(`${tag}_1`)] }));
  const g = Sim.createGame({ ...madeOf([], { play: { tag: 'Z0Z', start: '', states: ['AAA', 'BBB'].map((owner, i) => ({ id: i + 1, name: `STATE_${i + 1}`, mp: 1000000, cat: 'city', owner, cores: [owner], b: { industrial_complex: 4 } })), nations: { AAA: [['', { cap: 1, gov: 'neutrality' }]], BBB: [['', { cap: 2, gov: 'neutrality' }]] } } }), trees }, { seed: 1, live: true }).reset();
  g.follow('AAA');
  eq(g.halt(['AAA_1', 'BBB_1']).map(h => h.k), ['focus', 'value']);
  const hits = [];
  for (let i = 0; i < 60; i++) { g.day(); hits.push(...g.takeStops().filter(s => s.kind === 'halt').map(s => s.id)); }
  eq(hits, ['AAA_1']);
  const d = followed([], { play: { ids: [1, 2], states: ['AAA', 'BBB'].map((owner, i) => ({ id: i + 1, name: `STATE_${i + 1}`, mp: 1000000, cat: 'city', owner, cores: [owner], b: {} })), categories: { cat: '' }, decisions: [['cat', 'buy', 'cost = 0 target_trigger = { FROM = { tag = BBB } } days_re_enable = 1 complete_effect = { add_stability = 0.01 }']] } });
  d.play(1);
  eq(d.halt(['buy@BBB', 'buy', 'buy@AAA']).map(h => h.k), ['decision', 'decision', 'decision']);
  d.takeStops(); d.takeDecision('buy@BBB');
  eq(d.takeStops().filter(s => s.kind === 'halt').map(s => [s.id, s.no]), [['buy@BBB', d.trail.no], ['buy', d.trail.no]]);
});

check('what called an event is known after the game was loaded', () => {
  const g = followed([focus('A', { reward: 'country_event = { id = e.1 days = 5 }' })], { events: [event('e.1')] });
  g.complete('A'); g.play(1); g.load(g.save()); g.play(6);
  eq([g.pending.id, g.calledBy.kind, g.calledBy.id], ['e.1', 'focus', 'A']);
  g.load(g.save());
  eq([g.calledBy.kind, g.calledBy.id], ['focus', 'A']);
});

check('going forward again brings back what was watched, and what was undone is gone', () => {
  const g = followed([]);
  g.watch(['gold']);
  g.play(2);
  const first = [g.save(), g.trail.no];
  g.run('set_variable = { gold = 5 }'); g.play(1); g.run('set_variable = { gold = 7 }'); g.play(1);
  const last = [g.save(), g.trail.no], all = g.followed(), at = () => { const [w] = g.watchList(); return [w.now, w.by.map(x => x.b), w.seen.map(x => x[1])]; };
  const then = at();
  g.load(first[0]); g.unfollow(first[1], all);
  eq(at(), [0, [], [0]]);
  g.load(last[0]); g.unfollow(last[1], all);
  eq(at(), then);
  // The same for a game that is made anew, as after a file was saved.
  const h = followed([]);
  h.watch(['gold']); h.load(last[0]); h.unfollow(all.no, all);
  eq([h.watchList()[0].by.length, h.trail.list.length, h.trail.no], [2, 2, last[1]]);
});

check('a value that is watched since a later day shows nothing of it after going back', () => {
  const g = followed([]);
  const first = [g.save(), g.trail.no];
  g.play(10); g.watch(['political_power', 'gold']); g.play(5);
  const last = [g.save(), g.trail.no], all = g.followed();
  for (const [save, no] of [first, last, first]) {
    g.load(save); g.unfollow(no, all);
    for (const w of g.watchList()) eq([w.seen.every(x => x[0] <= g.world.day), w.seen[w.seen.length - 1][1]], [true, w.now], w.name);
  }
});

check('a watched value changed by a script of another country has an author', () => {
  const g = Sim.createGame({ ...madeOf([], { play: { tag: 'Z0Z', start: '', onActions: [['on_monthly', 'effect = { if = { limit = { tag = BBB } AAA = { add_to_variable = { gold = 1 } } } }'], ['on_monthly_BBB', 'effect = { set_variable = { global.g = 7 } }']],
    states: ['AAA', 'BBB'].map((owner, i) => ({ id: i + 1, name: `STATE_${i + 1}`, mp: 1000000, cat: 'city', owner, cores: [owner], b: {} })), nations: { AAA: [['', { cap: 1, gov: 'neutrality' }]], BBB: [['', { cap: 2, gov: 'neutrality' }]] } } }), trees: [] }, { seed: 1, live: true }).reset();
  g.follow('AAA');
  g.watch(['gold', 'global.g']);
  for (let i = 0; i < 40; i++) g.day();
  for (const w of g.watchList()) eq([w.by.length > 0, w.by[0].kind, w.by[0].t, w.by[0].no], [true, 'hook', 'BBB', 0], w.name + JSON.stringify(w));
  eq(g.trail.list.length, 0, 'records of others');
});

check('events that a monthly on_action fires keep their record while something is watched', () => {
  for (const [hook, extra] of [['on_monthly', ['hidden = yes', 'immediate = { add_stability = 0.1 }']], ['on_weekly', ['trigger = { has_war = yes }']]]) {
    const run = (names) => { const g = followed([], { play: { onActions: [[hook, 'effect = { country_event = e.1 }']] }, events: [event('e.1', { options: [], extra })] }); g.watch(names); g.play(33); return g.trail.list.map(r => [r.kind, r.id, r.stayed || '', r.by.kind, r.by.id]); };
    eq(run(['stability']), run([]), hook);
    holds(run([]).length > 0, `nothing written down for ${hook}`);
  }
});

check('the trace names every kind of change, and says so when it has no name for one', () => {
  const g = followed([focus('A'), focus('B', { available: 'always = no' })], { play: {
    ids: [1, 2, 3], states: [1, 2, 3].map(id => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner: id < 3 ? 'AAA' : 'BBB', cores: [], b: {} })), ideas: { boom: { cat: 'country', body: 'modifier = { political_power_gain = 1 }' } },
    categories: { cat: '' }, decisions: [['cat', 'task', 'days_mission_timeout = 50 activation = { always = no } available = { always = no }']],
  } });
  const lines = (script) => { g.run(script); const r = g.trail.list[g.trail.list.length - 1]; return r.kids[r.kids.length - 1].n; };
  for (const [script, word] of [
    ['set_variable = { st = 3 } transfer_state = var:st', 'AAA'], ['activate_mission = task', 'task'], ['add_days_mission_timeout = { mission = task days = 7 }', '57'], ['remove_mission = task', '− '], ['unlock_national_focus = B', 'B'],
    ['save_global_event_target_as = foe', 'foe'], ['set_capital = { state = 2 }', 'Başkent'], ['set_country_flag = { flag = f value = 3 } modify_country_flag = { flag = f value = 3 }', '3 → 6'], ['add_timed_idea = { idea = boom days = 10 } add_timed_idea = { idea = boom days = 50 }', '50'],
    ['add_to_array = { global.list = 4 }', 'global.list'],
  ]) { const said = lines(script); holds(said.length > 0 && said.some(x => x.includes(word)), `${script}: ${JSON.stringify(said)}`); }
  eq(lines('set_variable = { gold = 0 } set_variable = { gold = 0 }'), []);
});

check('unknown commands with a block are flagged, and those that hold others are not', () => {
  const g = followed([]);
  g.run('add_timd_ideas = { idea = x days = 5 } remove_mines = { region = 1 } add_stabilty = 0.1 every_owned_state = { limit = { state = 99 } add_manpower = 1 } BBB = { set_country_flag = z } hidden_effect = { set_country_flag = y }');
  eq(g.trail.list[0].kids.map(k => [k.k, k.none || 0]), [['add_timd_ideas', 1], ['remove_mines', 1], ['add_stabilty', 1], ['every_owned_state', 0], ['BBB', 0], ['hidden_effect', 0]]);
});

check('after the last command that is written down the others leave no mark', () => {
  const g = followed([]);
  g.run(`${'add_to_variable = { gold = 1 } '.repeat(505)} overlord = { add_manpower = 5 } random_owned_state = { limit = { state = 99 } add_manpower = 1 }`);
  const [r] = g.trail.list;
  eq([r.cut, r.lost, r.hits, r.kids.length, g.country('AAA').v.gold], [1, undefined, undefined, 500, 505]);
});

check('a change is named once, by the command inside', () => {
  const g = followed([focus('A', { reward: 'country_event = e.1' }), focus('B', { reward: 'complete_national_focus = C' }), focus('C', { reward: 'add_to_variable = { gold = 5 }' })], { events: [event('e.1', { options: [], extra: ['hidden = yes', 'immediate = { set_variable = { gold = 5 } }'] })] });
  g.watch(['gold']);
  g.complete('A'); g.complete('B');
  eq(g.watchList()[0].by.map(x => [x.a, x.b, x.s]), [[0, 5, 'set_variable = { gold = 5 }'], [5, 10, 'add_to_variable = { gold = 5 }']]);
});

/* ----- words, rules and systems that larger mods use ----- */

check('capitals make no difference in the words of the game, only in names', () => {
  const g = start([], { play: { effects: { My_Reward: 'add_political_power = 7' }, triggers: { My_Test: 'always = yes' } } });
  g.run('IF = { LIMIT = { Has_War = yes } add_political_power = 100 } ELSE_IF = { limit = { Has_War = no My_Test = yes } Add_Political_Power = 10 } ELSE = { add_political_power = 1000 }');
  eq(pp(g), 10);
  g.run('My_Reward = yes');
  eq([pp(g), g.strangeNames().length], [17, 0]);
  eq([g.grade('effect', 'IF'), g.grade('trigger', 'ELSE'), g.grade('trigger', 'else_if'), g.grade('trigger', 'Has_War'), g.grade('effect', 'Add_Political_Powr')], ['full', 'full', 'full', 'full', 'unknown']);
});

check('var: leads to what another scope or the whole world keeps', () => {
  const g = start([], { play: { states: [1, 2].map(id => ({ id, name: `STATE_${id}`, mp: 1000000, cat: 'city', owner: id < 2 ? 'AAA' : 'BBB', cores: [], b: {} })) } });
  g.run('set_variable = { global.seat^0 = BBB } var:global.seat^0 = { set_country_flag = sits }');
  eq(g.test('BBB = { has_country_flag = sits }'), true, 'global');
  g.run('BBB = { set_variable = { friend = ROOT } } set_variable = { target = BBB } var:target = { var:ROOT.target = { set_country_flag = back } var:BBB.friend = { set_country_flag = friend } }');
  eq([g.test('BBB = { has_country_flag = back }'), g.test('has_country_flag = friend')], [true, true]);
  g.run('set_variable = { global.place = 2 } var:global.place.owner = { set_country_flag = landlord }');
  eq([g.test('BBB = { has_country_flag = landlord }'), g.strangeNames().length], [true, 0]);
});

check('what the engine does is not said to be shown only', () => {
  const g = start([]);
  for (const k of ['add_trait', 'add_breakthrough_points', 'create_intelligence_agency', 'add_intel', 'modify_tech_sharing_bonus', 'build_railway', 'add_mastery']) eq(g.grade('effect', k), 'full', k);
  eq([g.grade('effect', 'country_lock_all_division_template'), g.grade('effect', 'randomize_weather')], ['shown', 'full']);
});

const dug = (more) => ({ states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 4 }, r: { steel: 10 } }], resources: ['steel', 'oil'], ...more });
check('a country gets resources that lie in no state', () => {
  const g = start([], { play: dug({ dynamic: { works: 'country_resource_steel = found country_resource_oil = 3 country_resource_cost_steel = 2' }, ideas: { drill: { cat: 'country', body: 'modifier = { country_resource_oil = 4 }' } } }) });
  const have = () => ['steel', 'oil'].map((k) => { g.run(`set_variable = { have = resource@${k} }`); return g.country('AAA').v.have; });
  eq(have(), [10, 0]);
  g.run('set_variable = { found = 20 } add_dynamic_modifier = { modifier = works } add_ideas = drill');
  eq(have(), [28, 7]);
  g.run('set_variable = { found = -100 }');
  eq(have()[0], 0, 'never below nothing');
  eq(g.grade('modifier', 'country_resource_tungsten'), 'full');
});

check('the rules of a mod set the speed of its factories, its naval lines and the least that the people need', () => {
  const works = (defines, more = {}) => start([], { play: { defines, states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 10 } }], ...more } }).economy();
  eq([works({}).goods.factories, works({ MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_PERCENT: 0.3 }).goods.factories, works({ MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_VALUE: 2 }).goods.factories], [0, 3, 2]);
  const days = (defines) => { const g = start([], { play: { defines, buildings: {}, states: [{ id: 1, name: 'STATE_1', mp: 1000000, cat: 'city', slots: 20, owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 10 } }], stateCats: { city: 'local_building_slots = 20' } } }); g.order('industrial_complex', 1, 1); for (let n = 1; n < 2000; n++) { g.play(1); if (g.stateOf(1).b.industrial_complex > 10) return n; } return 0; };
  const slow = days({ BASE_FACTORY_SPEED: 5 }), fast = days({ BASE_FACTORY_SPEED: 4, POWERED_FACTORY_SPEED: 15 });
  holds(slow > 0 && Math.abs(slow / fast - 3) < 0.1, `${slow} and ${fast} days`);
});

const fiveStates = (more = {}, n = 5) => ({ ids: Array.from({ length: n }, (_, i) => i + 1), states: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `STATE_${i + 1}`, mp: 1000000, cat: 'city', owner: i < n - 1 ? 'AAA' : 'BBB', cores: [], b: {}, p: `${10 * (i + 1)} ${10 * (i + 1) + 1}` })), ...more });
check('a railway is laid through the states of its provinces, and only what is known to stand is said to stand', () => {
  const g = start([], { play: fiveStates() });
  const rails = () => [1, 2, 3, 4].map(id => g.stateOf(id).b.rail_way || 0);
  eq(g.test('has_railway_connection = { start_province = 10 target_province = 31 }'), null);
  g.run('build_railway = { path = { 10 11 21 20 31 } }');
  eq(rails(), [1, 1, 1, 0]);
  g.run('build_railway = { level = 3 path = { 30 40 } } build_railway = { level = 2 path = { 30 40 } }');
  eq(rails(), [1, 1, 3, 3]);
  eq([g.test('has_railway_level = { level = 3 state = 3 }'), g.test('has_railway_level = { level = 2 state = 1 }')], [true, null]);
  g.run('build_railway = { path = { 999 } }');
  eq(g.problems.size, 1);
});

const TOGETHER = { sharing: { club: 'id = club name = CLUB research_sharing_per_country_bonus = 0.1 categories = { industry } available = { has_government = neutrality }' }, techs: { tools: { cats: ['industry'], year: 1936, cost: 1 }, guns: { cats: ['weapons'], year: 1936, cost: 1 } } };
check('members of a group study quicker what another member knows', () => {
  const g = start([], { history: 'set_research_slots = 1 set_politics = { ruling_party = neutrality }', play: { ...TOGETHER, tags: ['AAA', 'BBB', 'CCC'] } });
  const days = (id) => g.techOffers().find(t => t.id === id).days;
  eq([days('tools'), days('guns')], [100, 100]);
  g.run('add_to_tech_sharing_group = club BBB = { set_technology = { tools = 1 guns = 1 } add_to_tech_sharing_group = club set_politics = { ruling_party = neutrality } } CCC = { set_technology = { tools = 1 } add_to_tech_sharing_group = club set_politics = { ruling_party = democratic } }');
  eq([days('tools'), days('guns')], [91, 100], 'one member, and the other is not of the right kind');
  g.run('modify_tech_sharing_bonus = { id = club bonus = 0.15 }');
  eq(days('tools'), 80);
  eq(g.research().clubs.map(c => [c.id, c.members.length, c.gain]), [['club', 2, 0.25]]);
  g.run('remove_from_tech_sharing_group = club');
  eq(days('tools'), 100);
});

check('better relations cost a little every day and grow every month', () => {
  const g = start([], { play: { ...fiveStates(), ideas: { charm: { cat: 'country', body: 'modifier = { opinion_gain_monthly = 10 opinion_gain_monthly_factor = 0.5 }' } } } });
  g.run('add_political_power = 100');
  holds(g.deal('BBB', 'improve'), 'begun');
  eq(Math.round(pp(g)), 90);
  g.play(30);
  const like = () => Math.round(g.countryView('BBB').opinion);
  eq(like(), 10);
  g.run('add_ideas = charm');
  g.play(30);
  eq(like(), 40);
  holds(g.deal('BBB', 'unimprove'), 'ended');
  g.play(30);
  eq(like(), 40);
});

check('the strategies of the mod and of scripts decide whom the computer likes and how large its army gets', () => {
  const g = start([], { play: { ...fiveStates(), strategies: { cap: 'enable = { has_country_flag = full } ai_strategy = { type = build_army id = infantry value = -1000 }', love: 'enable = { tag = BBB } ai_strategy = { type = alliance id = AAA value = 100 }' } } });
  eq([g.aims('AAA'), g.aims('BBB')], [{}, { 'alliance@AAA': 100 }]);
  g.run('set_country_flag = full add_ai_strategy = { type = antagonize id = BBB value = 50 }');
  g.play(8);
  eq(g.aims('AAA'), { 'build_army@infantry': -1000, 'antagonize@BBB': 50 });
  holds(g.dealings('BBB').find(x => x.id === 'join').answer.why.some(x => x[1] === 50), 'it wants an alliance');
});

check('a dependency gives its overlord a part of what the peace brings, and lets it build', () => {
  const play = fiveStates({ autonomy: { autonomy_ward: 'id = autonomy_ward modifier = { can_master_build_for_us = 1 }' }, stateCats: { city: 'local_building_slots = 6' } });
  const g = start([], { play });
  eq(g.stateView(5).sites, []);
  g.run('set_autonomy = { target = BBB autonomy_state = autonomy_ward }');
  holds(g.stateView(5).sites.some(x => x.b === 'infrastructure') && g.sites('infrastructure').some(x => x.id === 5), 'in the land of a dependency');
  eq(g.order('infrastructure', 5, 1), 1);
  g.play(1);
  eq([g.stateView(5).queue.length, g.stateView(5).mine], [1, false]);
});

check('a variable can be compared with a country, however that country is written', () => {
  const g = start([]);
  g.run('set_variable = { global.host = THIS } set_variable = { mine = ROOT } BBB = { set_variable = { other = PREV } }');
  const right = ['global.host = THIS', 'global.host = AAA', 'mine = ROOT', 'BBB.other = THIS', 'var = global.host value = THIS compare = equals'], wrong = ['global.host = BBB', 'mine = BBB', 'var = mine value = THIS compare = not_equals'];
  eq(right.map(x => g.test(`check_variable = { ${x} }`)), right.map(() => true));
  eq(wrong.map(x => g.test(`check_variable = { ${x} }`)), wrong.map(() => false));
  eq([g.test('BBB = { check_variable = { global.host = PREV } }'), g.test('BBB = { check_variable = { global.host = THIS } }')], [true, false], 'from another country');
});

const TABLE = {
  states: [{ id: 1, name: 'STATE_1', mp: 1000, cat: 'city', owner: 'AAA', cores: ['AAA'], b: {} }, { id: 2, name: 'STATE_2', mp: 1000, cat: 'city', owner: 'BBB', cores: ['BBB'], b: {} }, { id: 3, name: 'STATE_3', mp: 1000, cat: 'city', owner: 'BBB', cores: ['BBB'], b: {} }],
  loc: { STATE_1: 'Alpha', STATE_2: 'Beta', STATE_3: 'Gamma', AAA: 'Aland', BBB: 'Beland', who: '[This.GetFlag] [This.GetName]', nobody: 'Chosen: [?ROOT.chosen.GetName]' },
  guis: {
    ask: 'context_type = selected_country_context window_name = "ask_window" visible = { ROOT = { is_ai = no } NOT = { tag = ROOT } } effects = { ask_send_click = { set_variable = { ROOT.chosen = THIS } country_event = { id = t.1 } } } dynamic_lists = { lands = { array = owned_states value = land change_scope = yes entry_container = "land_entry" } }',
    mark: 'context_type = selected_state_context window_name = "mark_window" effects = { mark_it_click = { set_state_flag = marked ROOT = { set_country_flag = has_marked } } } triggers = { mark_it_click_enabled = { NOT = { is_owned_by = ROOT } } }',
    note: 'context_type = player_context window_name = "note_window" effects = { note_ok_click = { set_country_flag = read } }',
  },
  windows: {
    ask_window: 'name = "ask_window" gridboxType = { name = "lands" slotsize = { width = 100 height = 20 } } buttonType = { name = "ask_send" buttonText = "Ask" }',
    land_entry: 'name = "land_entry" instantTextBoxType = { name = "land_name" text = "[This.GetName]" }',
    mark_window: 'name = "mark_window" buttonType = { name = "mark_it" buttonText = "Mark" }',
    note_window: 'name = "note_window" instantTextBoxType = { name = "note_title" text = "who" } instantTextBoxType = { name = "note_text" text = "nobody" } buttonType = { name = "note_ok" buttonText = "Read" }',
  },
};
const windowTexts = (g, id, by) => { const out = []; (function walk(n) { if (n.text) out.push(n.text); (n.kids || []).forEach(walk); })(g.window(id, by).root); return out; };
check('windows of a country and of a state act on what was opened, and lists of the game fill them', () => {
  const g = start([], { play: TABLE, events: [event('t.1')] });
  eq([g.windows().map(w => w.id), g.windows('AAA', 'BBB').map(w => w.id), g.windows('AAA', 'AAA'), g.windows('AAA', 2).map(w => w.id)], [['note'], ['ask@BBB'], [], ['mark@2']]);
  eq([g.window('ask'), g.window('mark@99'), g.window('note@BBB')], [null, null, null], 'nothing without what it is about');
  eq(windowTexts(g, 'ask@BBB'), ['Beta', 'Gamma', 'Ask'], 'the states it owns');
  eq(windowTexts(g, 'note').slice(0, 2), ['@AAA Aland', 'Chosen: ?'], 'a flag, and a country that nobody chose yet');
  eq([g.plain('@AAA Aland'), g.windows()[0].name], ['Aland', 'Aland']);
  g.clickWindow('ask@BBB', 'ask_send');
  eq([windowTexts(g, 'note')[1], g.pending], ['Chosen: Beland', null], 'the computer answered for the other one');
  eq([g.clickWindow('mark@1', 'mark_it'), g.clickWindow('mark@2', 'mark_it')], [false, true]);
  eq([g.test('2 = { has_state_flag = marked }'), g.test('has_country_flag = has_marked')], [true, true]);
});

check('a person can play a second country: its events, decisions and windows are asked for', () => {
  const play = { ...TABLE, categories: { c: '' }, decisions: [['c', 'both', 'allowed = { is_ai = no } cost = 20 complete_effect = { set_country_flag = done }'], ['c', 'alone', 'visible = { any_other_country = { is_ai = no } } cost = 0 complete_effect = { }']] };
  const events = [event('t.1', { options: [{ label: 'yes', effect: 'FROM = { set_country_flag = agreed }' }, { label: 'no', effect: 'set_country_flag = refused' }] })], data = madeOf([], { play, events }), g = Sim.createGame(data, { seed: 1 }).reset();
  eq([g.players(), g.test('BBB = { is_ai = yes }'), g.decisionList().map(d => d.id)], [['AAA'], true, ['both']]);
  eq([g.setPlayer('BBB'), g.setPlayer('AAA'), g.setPlayer('XXX')], [true, false, false]);
  eq([g.players(), g.test('BBB = { is_ai = no }'), g.decisionList().map(d => d.id)], [['AAA', 'BBB'], true, ['both', 'alone']]);
  g.clickWindow('ask@BBB', 'ask_send');
  eq([g.pending.id, g.pending.to, g.pending.from], ['t.1', 'BBB', 'Aland'], 'it is asked');
  g.answer(1);
  eq([g.test('BBB = { has_country_flag = refused }'), g.test('has_country_flag = agreed')], [true, false]);
  eq([g.takeDecision('both', false, 'BBB'), g.decisionList('BBB').find(d => d.id === 'both').state], [false, 'blocked'], 'its own purse');
  g.run('BBB = { add_political_power = 100 }');
  eq([g.takeDecision('both', false, 'BBB'), g.test('BBB = { has_country_flag = done }'), g.test('has_country_flag = done')], [true, true, false]);
  g.clickWindow('note', 'note_ok', 'left', 'BBB');
  eq([g.test('BBB = { has_country_flag = read }'), g.test('has_country_flag = read')], [true, false]);
  const saved = g.save(), again = Sim.createGame(data, { seed: 1 }).reset();
  again.load(saved);
  eq(again.players(), ['AAA', 'BBB'], 'kept in a saved game');
  g.run('BBB = { country_event = t.1 }');
  g.setPlayer('BBB', false);
  eq([g.players(), g.pending, g.test('BBB = { is_ai = yes }')], [['AAA'], null, true], 'given back, and what it was asked is answered');
});

check('the days of a second player pass too, and a scenario can play it', () => {
  const play = { ...TABLE, categories: { c: '' }, decisions: [['c', 'gift', 'allowed = { tag = BBB } cost = 0 complete_effect = { set_country_flag = given }']], onActions: [['on_daily', 'effect = { add_to_variable = { days = 1 } }']] };
  const data = madeOf([], { play, events: [event('t.1', { options: [{ label: 'yes', effect: 'set_country_flag = agreed' }] })] }), g = Sim.createGame(data, { seed: 1 }).reset();
  g.setPlayer('BBB');
  g.play(5);
  eq([g.country('AAA').v.days, g.country('BBB').v.days, g.country('BBB').pp > 5], [5, 5, true]);
  const run = (text) => Sim.runScenarios(data, { list: [{ id: 'x', name: 'x', text }] })[0], ok = (text) => run(text).steps.map(s => s.ok);
  eq(ok('player BBB\ncountry BBB\ntake gift\n? has_country_flag = given\nwindow note note_ok\n? has_country_flag = read\ncountry AAA\n?! has_country_flag = read\nplayer BBB off\n? BBB = { is_ai = yes }').every(Boolean), true);
  eq(run('oyuncu XXX').ok, false, 'there is no such country');
});

check('the mod sets prices and wishes at the peace table', () => {
  const peace = (more) => { const g = atWar({ mine: 14, theirs: 2, play: more }); g.setWar('BBB', true); g.setStance('BBB', 'attack'); until(g, () => g.world.deal || g.world.over); return g; };
  const plain = peace({}).peaceView().losers[0], price = (v, id) => v.states.find(s => s.id === id).price;
  const g = peace({ peacePrices: {
    half: 'category = ideology peace_action_type = take_states enable = { ROOT = { tag = ROOT.FROM } ROOT.FROM.FROM = { tag = BBB } ROOT.FROM.FROM.FROM = { state = 4 } } cost_multiplier = 0.5',
    cheap: 'peace_action_type = { puppet liberate } enable = { ROOT = { tag = AAA } } cost_multiplier = 0.1', never: 'peace_action_type = force_government enable = { ROOT = { tag = BBB } } cost_multiplier = 9',
  } }), v = g.peaceView().losers[0];
  eq([price(v, 4), price(v, 5), v.puppet, v.change], [Math.max(1, Math.round(price(plain, 4) / 2)), price(plain, 5), Math.round(plain.puppet / 10), plain.change]);
  eq(g.peaceCost({ BBB: { take: [4] } }), price(v, 4), 'the cost of the terms');
  holds(g.peaceCost({ BBB: { take: [4], puppet: true } }) < g.peaceCost({ BBB: { take: [4], gov: true } }), 'the rest as a puppet is cheap');
  // The computer: AAA is played by it here.
  const alone = (wishes) => { const x = atWar({ mine: 14, theirs: 2, play: { peaceWishes: wishes }, options: { ai: true } }); x.setWar('BBB', true); until(x, () => !x.view().wars.length || x.world.over); return x; };
  const yoke = alone({ y: 'peace_action_type = { puppet } enable = { ROOT = { tag = AAA } } ai_desire = 90', n: 'peace_action_type = take_states enable = { always = yes } ai_desire = 10' });
  eq([yoke.relationTo('BBB'), [5, 6].map(id => yoke.ownerOf(id))], ['subject', ['BBB', 'BBB']], 'it would rather have a puppet');
  const none = alone({ y: 'peace_action_type = puppet enable = { always = yes } ai_desire = -200', n: 'peace_action_type = take_states enable = { always = yes } ai_desire = -200', g: 'peace_action_type = force_government enable = { always = yes } ai_desire = -200' });
  eq([none.relationTo('BBB') === 'subject', [4, 5, 6].map(id => none.ownerOf(id))], [false, ['BBB', 'BBB', 'BBB']], 'it wants nothing');
});

check('an ideology of the mod is played like the one it names', () => {
  const like = (key) => { const g = start([], { play: { ...fiveStates(), ideologies: { odd: `types = { oddest = { } } ${key} = yes`, neutrality: '' } }, history: 'set_politics = { ruling_party = odd } set_popularities = { odd = 100 }' }); g.run('add_political_power = 500 BBB = { set_politics = { ruling_party = odd } }'); return g; };
  const why = (g) => g.dealings('BBB').find(x => x.id === 'justify').stop;
  eq([why(like('ai_fascist')), why(like('ai_democratic')) !== ''], ['', true], 'democracies have to be provoked');
});

const MOTIONS = {
  gift: 'allowed = { always = yes } visible = { ROOT = { is_ai = no } NOT = { tag = ROOT } } selectable = { ROOT = { has_country_flag = rich } } requires_acceptance = no cost = 10 command_power = 5 complete_effect = { set_variable = { ROOT.to = THIS } add_political_power = 7 ROOT = { set_country_flag = given } }',
  deal: 'visible = { NOT = { tag = ROOT } } cost = 0 on_sent_effect = { ROOT = { set_country_flag = asked } } complete_effect = { set_country_flag = agreed } reject_effect = { set_country_flag = refused ROOT = { add_political_power = -1 } } ai_acceptance = { mood = { base = -5 modifier = { add = 20 has_country_flag = friendly } } } ai_desire = { base = -1000 }',
};
check('diplomatic actions of the mod are sent, answered and can be refused', () => {
  const loc = { GIFT_TITLE: 'A gift', GIFT_ACTION_DESC: 'For $friends$', mood: 'Mood', DEAL_REQUEST_DESC: 'Will you?' }, data = madeOf([], { play: { ...fiveStates(), motions: MOTIONS, loc } });
  const g = Sim.createGame(data, { seed: 1 }).reset(), way = (id) => g.dealings('BBB').find(x => x.id === `motion:${id}`);
  eq([way('gift').name, way('gift').stop !== '', way('gift').cost, way('gift').command, g.deal('BBB', 'motion:gift')], ['A gift', true, 10, 5, false]);
  g.run('set_country_flag = rich add_political_power = 50 add_command_power = 20');
  const before = [pp(g), g.country('AAA').cp, g.country('BBB').pp];
  eq([way('gift').stop, way('gift').answer, g.deal('BBB', 'motion:gift')], ['', null, true]);
  eq([before[0] - pp(g), before[1] - g.country('AAA').cp, g.country('BBB').pp - before[2]], [10, 5, 7], 'what it costs, and what it does to the other one');
  eq([g.test('has_country_flag = given'), g.test('check_variable = { to = BBB }')], [true, true]);
  // The computer answers by its reasons; a refusal has effects of its own.
  eq(way('deal').answer, { why: [['Mood', -5]], sum: -5 });
  g.deal('BBB', 'motion:deal');
  eq([g.test('has_country_flag = asked'), g.test('BBB = { has_country_flag = refused }'), g.test('BBB = { has_country_flag = agreed }')], [true, true, false]);
  g.run('BBB = { set_country_flag = friendly }');
  g.deal('BBB', 'motion:deal');
  eq(g.test('BBB = { has_country_flag = agreed }'), true);
  // A person is asked.
  g.setPlayer('BBB');
  g.run('BBB = { clr_country_flag = agreed }');
  g.deal('BBB', 'motion:deal');
  eq([g.pending.to, g.pending.desc, g.pending.options.length, g.test('BBB = { has_country_flag = agreed }')], ['BBB', 'Will you?', 2, false]);
  g.answer(0);
  eq([g.pending, g.test('BBB = { has_country_flag = agreed }')], [null, true]);
  // In a scenario, and among everything that a mod can do.
  const run = (text) => Sim.runScenarios(data, { list: [{ id: 'x', name: 'x', text }] })[0].steps.map(s => s.ok);
  eq(run('send gift BBB').every(Boolean), false, 'its conditions count');
  eq(run('set_country_flag = rich\nadd_political_power = 50\nadd_command_power = 20\nsend gift BBB\n? has_country_flag = given\ncountry BBB\nsend deal AAA').every(Boolean), true);
  eq(run('send nothing BBB').every(Boolean), false);
});

check('the computer sends an action of the mod when it wants to', () => {
  const g = start([], { play: { ...fiveStates(), motions: { hello: 'visible = { NOT = { tag = ROOT } } requires_acceptance = no complete_effect = { set_country_flag = greeted ROOT = { add_to_variable = { sent = 1 } } } ai_desire = { base = 5 modifier = { add = -10 has_country_flag = greeted } }' } } });
  g.setLive(true);
  g.play(65);
  eq([g.test('has_country_flag = greeted'), g.country('BBB').v.sent], [true, 1], 'once, then it does not want to any more');
});

check('ROOT.FROM.FROM is the same as FROM.FROM', () => {
  const back = 'if = { limit = { KEY = { tag = BBB } } set_country_flag = found } KEY = { set_country_flag = reached }';
  for (const key of ['FROM.FROM', 'ROOT.FROM.FROM', 'THIS.FROM.FROM']) {
    const calls = (id, effect) => event(id, { options: [{ label: 'x', effect }] });
    const g = start([], { play: { ...fiveStates(), tags: ['AAA', 'BBB', 'CCC'] }, events: [calls('a.0', 'AAA = { country_event = a.1 }'), calls('a.1', 'CCC = { country_event = a.2 }'), calls('a.2', back.replace(/KEY/g, key))] });
    g.run('BBB = { country_event = a.0 }');
    while (g.pending) g.answer(0);
    eq([g.test('CCC = { has_country_flag = found }'), g.test('BBB = { has_country_flag = reached }')], [true, true], key);
  }
});

check('buildings and resources can be counted for a whole country', () => {
  const states = [{ id: 1, name: 'A', mp: 1, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 4 }, r: { steel: 6 } }, { id: 2, name: 'B', mp: 1, cat: 'city', owner: 'AAA', cores: ['AAA'], b: { industrial_complex: 3 } }];
  const g = start([focus('A', { available: 'industrial_complex > 6' }), focus('B', { available: 'industrial_complex > 7' })], { play: { states, resources: ['steel'], buildings: { industrial_complex: 'max_level = 20' } } });
  eq([status(g, 'A', 'B'), g.test('1 = { industrial_complex > 3 }'), g.test('1 = { industrial_complex > 4 }')], ['open blocked', true, false]);
  eq([g.test('steel > 1'), g.test('steel > 900')], [true, false]);
});

check('songs and sounds that a script starts are told once, and not while it is only looked at', () => {
  const g = start([focus('A', { reward: 'play_song = "march" BBB = { play_song = march } sound_effect = bell' })]);
  g.describe('play_song = march sound_effect = bell');
  eq(g.takeStops().filter(s => s.kind === 'sound'), []);
  g.complete('A');
  eq(g.takeStops().filter(s => s.kind === 'sound').map(s => [s.of, s.id]), [['songs', 'march'], ['effects', 'bell']]);
});

let failed = 0;
for (const [name, fn] of checks) {
  let problem = '';
  try { fn(); } catch (e) { problem = e.message; failed++; }
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `\n       ${problem}` : ''}`);
}
process.exit(failed ? 1 : 0);
