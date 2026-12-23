// The rules behind the play tab: runs a focus tree, its events and decisions day by day.
// It knows nothing about the page, so the same file runs in the page, in a worker and in the tests.
//
// Scripts are compiled once into functions; a day then costs microseconds. Conditions have three
// answers: true, false and null for "cannot be known here" (the war of two other countries, say).
// Commands that are not simulated are collected in `missing`, never skipped silently.
(function (root) {
  'use strict';

  /* ---------------------------------------------------------------- scripts */

  const TOKEN = /#[^\n]*|"((?:[^"\\]|\\.)*)"|[{}]|[<>!=]=?|[^\s{}"=<>!#]+/g;
  const parsed = new Map();

  // `else` may stand inside its `if` or beside it. It is always kept inside.
  function joinElse(list) {
    let last = null;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (last && (e.k === 'else' || e.k === 'else_if')) { last.v.push(e); list.splice(i--, 1); }
      else last = e.k === 'if' && Array.isArray(e.v) ? e : null;
    }
  }

  // A script becomes a list of { k: key, op, v: word or list }; a bare word in a list has no key.
  function parse(text) {
    text = String(text || '');
    const known = parsed.get(text);
    if (known) return known;
    const top = [], stack = [];
    let list = top, key = null, op = '', m;
    TOKEN.lastIndex = 0;
    const bare = () => { if (key !== null) list.push({ k: '', op: '', v: key }); key = null; op = ''; };
    while ((m = TOKEN.exec(text))) {
      const t = m[0], c = t.charCodeAt(0);
      if (c === 35) continue;
      if (c === 123) {
        const kids = [];
        list.push({ k: key === null ? '' : key, op: op || '=', v: kids });
        stack.push(list); list = kids; key = null; op = '';
      } else if (c === 125) {
        bare();
        joinElse(list);
        if (stack.length) list = stack.pop();
      } else if (c === 60 || c === 61 || c === 62 || c === 33) {
        op = t === '==' ? '=' : t;
      } else {
        const word = m[1] === undefined ? t : m[1].replace(/\\(["\\])/g, '$1');
        if (op) { list.push({ k: key === null ? '' : key, op, v: word }); key = null; op = ''; }
        else { bare(); key = word; }
      }
    }
    bare();
    joinElse(list);
    while (stack.length) joinElse(stack.pop());  // a bracket is missing
    if (parsed.size > 20000) parsed.clear();
    parsed.set(text, top);
    return top;
  }

  const isList = Array.isArray;
  const find = (ast, k) => { if (isList(ast)) for (const e of ast) if (e.k === k) return e; return undefined; };
  const get = (ast, k, or) => { const e = find(ast, k); return e === undefined ? or : e.v; };
  const all = (ast, k) => (isList(ast) ? ast.filter(e => e.k === k) : []);
  const words = (v) => (isList(v) ? v.map(e => e.v).filter(w => !isList(w)) : [v]);
  const without = (ast, ...keys) => ast.filter(e => !keys.includes(e.k));
  const isNumber = (v) => typeof v === 'string' && /^-?(\d+\.?\d*|\.\d+)$/.test(v);
  function source(e) {
    const v = isList(e.v) ? `{ ${e.v.map(source).join(' ')} }` : /[\s{}#]/.test(e.v) || e.v === '' ? `"${e.v}"` : e.v;
    return e.k ? `${e.k} ${e.op} ${v}` : v;
  }

  // The game's calendar has no leap years.
  const MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const isDate = (v) => typeof v === 'string' && /^\d+\.\d+(\.\d+){0,2}$/.test(v) && !isNumber(v);
  const dayOf = (text) => { const [y, m = 1, d = 1] = String(text).split('.').map(Number); return y * 365 + MONTH[Math.min(12, Math.max(1, m)) - 1] + d - 1; };
  const dateOf = (day) => {
    const y = Math.floor(day / 365), rest = day - y * 365;
    let m = 11;
    while (MONTH[m] > rest) m--;
    return [y, m + 1, rest - MONTH[m] + 1];
  };

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const TAG = /^[A-Z][A-Z0-9]{2}$/;
  const NOT_TAGS = new Set(['AND', 'NOT']);
  const isTag = (k) => TAG.test(k) && !NOT_TAGS.has(k);
  const COMPARE = {
    '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b,
    '=': (a, b) => a === b, '!=': (a, b) => a !== b,
    greater_than: (a, b) => a > b, less_than: (a, b) => a < b, greater_than_or_equals: (a, b) => a >= b,
    less_than_or_equals: (a, b) => a <= b, equals: (a, b) => a === b, not_equals: (a, b) => a !== b,
  };
  const SLOTS = {
    wasteland: 0, enclave: 0, tiny_island: 0, small_island: 1, pastoral: 1, rural: 2, town: 4, large_town: 5,
    city: 6, large_city: 8, metropolis: 10, megalopolis: 12,
  };
  const FACTORIES = { industrial_complex: 'civ', arms_factory: 'mil', dockyard: 'nav' };
  const yes = () => true, never = () => null, nothing = () => {};

  const NONE = [];
  class Ctx {
    // s: THIS, r: ROOT, f: FROM, p: the context PREV leads to, more: FROM.FROM and further, t: temporary variables
    constructor(s, r, f, p, more) { this.s = s; this.r = r; this.f = f; this.p = p; this.more = more || (p ? p.more : NONE); this.t = p ? p.t : {}; }
  }
  const into = (c, s) => new Ctx(s, c.r, c.f, c);

  /* ------------------------------------------------------------------- game */

  // data: { play: answer of /api/play, focuses, events, countries: {TAG: name}, start: '1936.1.1' }
  // options: { T: translator, ai: the computer plays, seed }
  function createGame(data, options = {}) {
    const { play } = data;
    const T = options.T || ((key, ...args) => key.replace(/\{(\d+)[^}]*\}/g, (m, i) => (i < args.length ? args[i] : m)));
    const tag = play.tag, loc = play.loc || {};
    // The numbers of the rules: from common/defines where the game or the mod has them, else the usual ones.
    const RULE = (name, usual) => (Number.isFinite((play.defines || {})[name]) ? play.defines[name] : usual);
    const baseStates = new Map();
    const statesKnown = (play.states || []).some(s => s.owner === tag);
    if (statesKnown) for (const s of play.states) baseStates.set(s.id, { ...s, slots: SLOTS[s.cat] ?? 0, fl: {} });
    else baseStates.set(0, { id: 0, name: '', owner: tag, cores: [tag], mp: 0, b: {}, slots: 25, fl: {}, made: true });

    const typeGroup = {};  // sub-ideology -> ideology
    for (const [group, body] of Object.entries(play.ideologies || {})) {
      typeGroup[group] = group;
      for (const e of get(parse(body), 'types', []) || []) if (e.k || e.v) typeGroup[e.k || e.v] = group;
    }
    const FOCUS_DAYS = RULE('FOCUS_POINT_DAYS', 7), FOCUS_POWER = RULE('FOCUS_PROGRESS_PP', 1), DAILY_POWER = RULE('BASE_POLITICAL_POWER_INCREASE', 2);
    const FOUR = ['democratic', 'communism', 'fascism', 'neutrality'];
    const ideologies = Object.keys(play.ideologies || {}).length ? Object.keys(play.ideologies) : FOUR;
    const groupOf = (name) => typeGroup[name] || name;

    let W = null;             // the whole state of the game: plain data, so it can be saved and rewound
    let owned = null;         // tag -> state ids
    let moves = 0;            // grows whenever a state changes hands, so that the map knows when to look
    let modifiers = new Map();
    let factories = new Map();
    let stops = [];           // what happened since the page last looked
    let depth = 0, steps = 0;
    const unknown = new Map(); // conditions that need an answer from the player
    const missing = new Map(); // commands without a simulation: key -> { key, sample, count }
    const problems = new Map(); // mistakes in the mod that showed up while playing
    const log = [];

    const miss = (e) => {
      const seen = missing.get(e.k);
      if (seen) seen.count++;
      else missing.set(e.k, { key: e.k, sample: source(e).slice(0, 300), count: 1 });
    };
    const flaws = [];          // found while the scripts are compiled, which happens once: they stay for every game
    const flaw = (map, key, value) => { flaws.push([map, key, value]); map.set(key, value); };
    const damaged = (e) => flaw(problems, T('Bu kod okunamadı: {0}', source(e).slice(0, 200)), 0);
    const problem = (text) => { if (!problems.has(text)) problems.set(text, W ? W.day : 0); };
    const note = (kind, text, extra) => {
      if (W.quiet) return;
      log.push({ day: W.day, kind, text, ...extra });
      W.logged = log.length;
    };

    /* ----- countries and states */

    // men: characters in the country, roles: advisor roles given by scripts, que: buildings under construction, lab: research slots,
    // bon: research bonuses, res: resources from scripts, bop: balances of power, lines: production, stock: equipment, imp: civilian
    // factories that pay for imports, own: designs of the country, tpl: division templates, div: divisions by template, trn: divisions in training
    const newFields = () => ({ men: {}, roles: {}, que: [], lab: [], bon: [], res: {}, bop: {}, lines: [], stock: {}, imp: {}, own: {}, tpl: {}, div: {}, trn: [] });
    function country(t) {
      let c = W.c[t];
      if (!c) {
        c = W.c[t] = {
          pp: 0, st: 0.5, ws: 0.5, mp: 0, xp: [0, 0, 0], cp: 0, slots: 2, gov: (play.rulers || {})[t] || '', pop: {}, leads: {},
          ideas: {}, fl: {}, v: {}, tech: {}, done: {}, op: {}, wars: [], offs: {}, dyn: {}, fac: '', lord: '', cos: '', cap: 0, ...newFields(),
        };
      }
      return c;
    }
    const peek = (t) => W.c[t];
    const stateOf = (id) => W.s[id] || baseStates.get(id);
    function writeState(id) {
      let s = W.s[id];
      if (!s) {
        const b = baseStates.get(id);
        if (!b) return null;
        s = W.s[id] = { ...b, b: { ...b.b }, cores: [...b.cores], fl: { ...b.fl } };
      }
      factories.clear();
      riches.clear();
      return s;
    }
    function ownedBy(t) {
      if (!owned) {
        owned = new Map();
        for (const id of baseStates.keys()) {
          const o = stateOf(id).owner;
          if (owned.has(o)) owned.get(o).push(id); else owned.set(o, [id]);
        }
      }
      return owned.get(t) || [];
    }
    const held = new Map();  // who holds the seats of the played country, by seat
    const riches = new Map();  // resources of a country, until a state or a modifier changes
    const touch = (t) => { modifiers.delete(t); riches.delete(t); };
    // What the known technologies give together; only a new technology changes it.
    const techSums = new Map();
    let techFrontier = null;  // technologies whose predecessors are known, in the order of the files
    const touchTech = (t) => { techSums.delete(t); if (t === tag) techFrontier = onOffer = null; touch(t); };
    function countTech(all, id) {  // the factors of consumer goods multiply, so they stay apart
      for (const e of techNumbers(id)) if (e[0] === 'consumer_goods_factor') all.goods.push(e); else all.sum.set(e[0], (all.sum.get(e[0]) || 0) + e[1]);
    }
    function techSum(t) {
      let all = techSums.get(t);
      if (!all) {
        techSums.set(t, all = { goods: [], sum: new Map() });
        for (const id in country(t).tech) countTech(all, id);
      }
      return all;
    }
    const landlord = (c) => (typeof c.s === 'string' ? c.s : (stateOf(c.s) || {}).owner);
    const here = (c) => country(landlord(c));
    // Only the country being played is simulated; numbers of the others are not known.
    const mine = (c, read) => (landlord(c) === tag ? read(country(tag)) : null);

    function exists(t) {
      if (t === tag) return true;
      const c = peek(t);
      if (c && c.gone) return false;
      if (c && c.born) return true;
      return statesKnown ? ownedBy(t).length > 0 : null;
    }

    function factoriesOf(t) {
      let f = factories.get(t);
      if (f) return f;
      f = { civ: 0, mil: 0, nav: 0 };
      for (const id of ownedBy(t)) {
        const b = stateOf(id).b;
        for (const k in FACTORIES) f[FACTORIES[k]] += b[k] || 0;
      }
      const c = peek(t);
      if (c) for (const k in FACTORIES) f[FACTORIES[k]] += c.offs[k] || 0;
      f.all = f.civ + f.mil + f.nav;
      factories.set(t, f);
      return f;
    }

    const numbers = (body) => (body || []).filter(e => !isList(e.v) && Number.isFinite(Number(e.v))).map(e => [e.k, Number(e.v)]);
    const inBlocks = (ast) => [...all(ast, 'modifier').flatMap(e => numbers(e.v)), ...all(ast, 'research_bonus').flatMap(e => numbers(e.v).map(([k, n]) => [`research@${k}`, n]))];
    const once = (read) => { const known = new Map(); return (id) => { let v = known.get(id); if (!v) known.set(id, v = read(id)); return v; }; };
    const traitNumbers = once(id => numbers(parse(play.traits[id])));
    const techNumbers = once(id => (techs.has(id) ? numbers(parse(techs.get(id).mods)) : []));
    // Some dynamic modifiers take their numbers from variables: then a change of a variable changes the modifiers.
    const moving = Object.values(play.dynamic || {}).some(body => parse(body).some(e => !isList(e.v) && !isNumber(e.v) && !['yes', 'no'].includes(e.v) && !['icon', 'name', 'desc'].includes(e.k)));
    // Those that read the game itself (num_of_civilian_factories) are added up anew every day.
    const alive = once(id => parse(play.dynamic[id]).some(e => { if (isList(e.v) || isNumber(e.v)) return false; const { key } = place(e.v); return key in READ || key.includes('@'); }));
    const dynamicNumbers = once(id => parse(play.dynamic[id]).filter(e => !isList(e.v) && e.v !== 'yes' && e.v !== 'no' && !['icon', 'name', 'desc'].includes(e.k)).map(e => [e.k, number(e.v)]));

    function modifiersOf(t) {
      let sum = modifiers.get(t);
      if (sum) return sum;
      sum = {};
      let goods = 1;
      const add = (list) => { for (const [k, n] of list) { sum[k] = (sum[k] || 0) + n; if (k === 'consumer_goods_factor') goods *= 1 + n; } };
      const c = country(t);
      modifiers.set(t, sum);  // now already: a value may be a variable that asks for a modifier
      for (const id in c.ideas) { const idea = ideaOf(id); if (idea) add(idea.numbers); }
      const known = techSum(t);
      add(known.goods); add(known.sum);
      for (const id in c.bop) {
        const b = c.bop[id], range = rangeOf(id, b.v);
        if (range) add(range.numbers);
        for (const m in b.m) add(staticNumbers(m));
      }
      for (const id of (leaderOf(t) || {}).traits || []) add(traitNumbers(id));
      for (const id in c.dyn) add(dynamicNumbers(id).map(([k, n]) => [k, typeof n === 'function' ? Number(n(self(t))) || 0 : n]));
      if (t === tag) for (const id in W.dec) { const d = decisions.get(id); if (d) add(d.numbers); }
      sum.goods = goods;  // the factors of consumer goods multiply
      return sum;
    }
    const mod = (t, key) => modifiersOf(t)[key] || 0;
    const leaderOf = (t) => { const c = country(t); return c.leads[c.gov] || null; };

    const stability = (t) => {
      const c = country(t);
      return clamp(c.st + mod(t, 'stability_factor') + (c.pop[c.gov] || 0) * 0.0015 - (c.wars.length ? 0.2 : 0), 0, 1);
    };
    const warSupport = (t) => clamp(country(t).ws + mod(t, 'war_support_factor'), 0, 1);
    function politicalPower(t) {
      const s = stability(t), effect = s < 0.5 ? (s - 0.5) : (s - 0.5) * 0.4;
      const gain = DAILY_POWER + mod(t, 'political_power_gain'), factor = mod(t, 'political_power_factor');
      const focus = t === tag && W.focus ? FOCUS_POWER : 0;
      return { gain, factor, stability: effect, focus, daily: gain * Math.max(0, 1 + factor + effect) - focus };
    }
    function manpower(t) {
      let people = 0;
      for (const id of ownedBy(t)) people += stateOf(id).mp || 0;
      return Math.max(0, Math.round(people * mod(t, 'conscription') * (1 + mod(t, 'conscription_factor')) + country(t).mp));
    }

    /* ----- names and texts */

    const ideaName = (id) => { const i = ideaOf(id); return text(id) || (i && i.name) || id; };
    function countryName(t) {
      const c = W && peek(t), gov = c && c.gov;
      if (c && c.cos) { const n = loc[`${c.cos}_${gov}`] || loc[c.cos]; if (n) return text(`${c.cos}_${gov}`) || text(c.cos); }
      return (gov && loc[`${t}_${gov}`] && text(`${t}_${gov}`)) || (data.countries || {})[t] || text(t) || t;
    }
    const seatName = (id) => text(id) || SEAT_NAMES[id] || id.replace(/_/g, ' ');
    const SEAT_NAMES = {
      laws: T('Yasalar'), mobilization_laws: T('Askere alma yasası'), economy: T('Ekonomi yasası'), trade_laws: T('Ticaret yasası'), political_advisor: T('Siyasi danışman'), military_staff: T('Askeri kadro'), theorist: T('Kuramcı'), army_chief: T('Kara kuvvetleri komutanı'),
      navy_chief: T('Deniz kuvvetleri komutanı'), air_chief: T('Hava kuvvetleri komutanı'), high_command: T('Yüksek komuta'), research_production: T('Tasarımcılar ve sanayi'), tank_manufacturer: T('Tank tasarımcısı'), naval_manufacturer: T('Gemi tasarımcısı'),
      aircraft_manufacturer: T('Uçak tasarımcısı'), materiel_manufacturer: T('Teçhizat tasarımcısı'), industrial_concern: T('Sanayi kuruluşu'),
    };
    const RESOURCES = { oil: T('Petrol'), aluminium: T('Alüminyum'), rubber: T('Kauçuk'), tungsten: T('Tungsten'), steel: T('Çelik'), chromium: T('Krom'), coal: T('Kömür') };
    const resourceName = (id) => plain(text(`PRODUCTION_MATERIALS_${id.toUpperCase()}`) || text(`state_resource_${id}`)) || RESOURCES[id] || id;
    const FOUR_NAMES = { democratic: T('Demokratik'), communism: T('Komünist'), fascism: T('Faşist'), neutrality: T('Tarafsız') };
    const FOUR_COLOURS = { democratic: [62, 108, 184], communism: [166, 56, 48], fascism: [132, 96, 58], neutrality: [116, 124, 134] };
    const ideologyName = (g) => text(g) || FOUR_NAMES[g] || g;
    const stateName = (id) => { const s = stateOf(id); return !s ? T('Eyalet {0}', id) : s.made ? T('Bir eyalet') : s.label || text(s.name) || T('Eyalet {0}', id); };
    const scopeName = (s) => (typeof s === 'string' ? countryName(s) : stateName(s));
    const BUILDINGS = {
      industrial_complex: T('Sivil fabrika'), arms_factory: T('Askeri fabrika'), dockyard: T('Tersane'), infrastructure: T('Altyapı'),
      air_base: T('Hava üssü'), naval_base: T('Deniz üssü'), bunker: T('Kara tahkimatı'), coastal_bunker: T('Kıyı tahkimatı'),
      anti_air_building: T('Hava savunması'), radar_station: T('Radar'), synthetic_refinery: T('Sentetik rafineri'),
      fuel_silo: T('Yakıt deposu'), nuclear_reactor: T('Nükleer reaktör'), rail_way: T('Demiryolu'), supply_node: T('İkmal merkezi'),
    };
    const buildingName = (b) => text(b) || BUILDINGS[b] || b;
    const focusName = (id) => { const f = byId.get(id); return (f && f.title) || text(id) || id; };
    const eventName = (id) => { const e = events.get(id); return (e && e.title && plain(e.title)) || id; };

    // Colours (§Y...§!) stay in: the page draws them.
    function text(key, c, level = 0) {
      const raw = loc[key];
      return raw === undefined ? '' : fill(raw, c, level);
    }
    function fill(raw, c, level = 0) {
      if (!/[$[£]/.test(raw)) return raw;
      return raw
        .replace(/\$([\w.\-]+)(?:\|[^$]*)?\$/g, (m, k) => (level < 4 && loc[k] !== undefined ? text(k, c, level + 1) : m))
        .replace(/£[\w]+\s?/g, '')
        .replace(/\[([^\][]+)\]/g, (m, code) => {
          if (!W) return m;
          const at = c || new Ctx(tag, tag, tag, null);
          if (code[0] === '!') return tipOf(code.slice(1), at);
          if (code[0] === '?') {
            const [name, form = ''] = code.slice(1).split('|'), ask = /^(.+)\.(Get\w+)$/.exec(name);
            const n = valueOf(asReader(ask ? ask[1] : name), at);
            if (!ask) return n === null || n === undefined ? '?' : typeof n === 'number' ? figure(n, form) : text(n) || n;
            return /^GetToken/.test(ask[2]) ? text(n) || String(n) : named(ask[2], n, m, at, level);
          }
          const parts = code.split('.'), what = parts.pop();
          let s = at.s;
          if (parts.length) { const to = scopeKey(parts.join('.')); s = to ? to(at) : undefined; }
          return named(what, s, m, at, level);
        });
    }
    // What a scope is called: [ROOT.GetName], or a text that the mod chooses by script, [ROOT.GetMyText].
    function named(what, s, m, at, level) {
          if (what in (play.scriptedTexts || {})) {
            const c = s === undefined || s === null || s === at.s ? at : into(at, s), pick = level < 6 && chosen(what).find(o => !o.when || o.when(c) === true);
            return pick ? text(pick.key, c, level + 1) || (loc[pick.key] === undefined ? pick.key : '') : '';
          }
          if (/^GetDate/.test(what)) return showDate(W.day);
          if (s === undefined || s === null || s === 0) return m;
          const own = typeof s === 'string' ? s : (stateOf(s) || {}).owner;
          if (/^GetName/.test(what)) return scopeName(s);
          if (what === 'GetTag') return own || m;
          if (/^GetAdjective/.test(what)) return text(`${own}_ADJ`) || countryName(own);
          if (/^GetLeader/.test(what)) return (leaderOf(own) || {}).name || T('Lider');
          if (/^GetRulingParty|^GetRulingIdeology/.test(what)) return ideologyName(country(own).gov);
          if (/^GetFactionName/.test(what)) return country(own).fac || m;
          if (/^GetYear/.test(what)) return String(dateOf(W.day)[0]);
          return m;
    }
    const chosen = once(id => all(parse(play.scriptedTexts[id]), 'text').map(e => ({ when: find(e.v, 'trigger') ? conditions(get(e.v, 'trigger')) : null, key: get(e.v, 'localization_key', get(e.v, 'localisation_key', '')) })));
    // A number as the text wants it: |2 decimals, |% a share, |+ green above zero, |- red above zero, |= with its sign, |* in thousands, |Y a colour.
    function figure(n, form) {
      const digits = /\d/.exec(form), part = form.includes('%') && !form.includes('%%');
      let v = part ? n * 100 : n, end = form.includes('%') ? '%' : '';
      if (form.includes('*')) for (const [size, letter] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (Math.abs(v) >= size) { v /= size; end = letter + end; break; }
      const good = form.includes('+') ? n > 0 : form.includes('-') ? n < 0 : null, colour = good === null ? (/[A-Z]/.exec(form) || [''])[0] : n === 0 ? 'Y' : good ? 'G' : 'R';
      const s = `${n > 0 && /[+=-]/.test(form) ? '+' : ''}${digits ? v.toFixed(Number(digits[0])) : Math.round(v * 100) / 100}${end}`;
      return colour ? `\u00a7${colour}${s}\u00a7!` : s;
    }
    const plain = (s) => String(s || '').replace(/§./g, '');

    /* ----- scopes, numbers and variables */

    function scopeKey(key) {
      if (key.includes('.')) {
        const names = key.toUpperCase().split('.');
        let senders = 0;
        while (names[senders] === 'FROM') senders++;
        const steps = key.split('.').slice(senders).map(scopeKey);
        if (steps.some(s => !s)) return null;
        return (c) => {
          let at = c, s;
          if (senders) { s = senders === 1 ? c.f : c.more[senders - 2]; if (s === undefined) return s; at = into(c, s); }
          for (let i = 0; i < steps.length; i++) {
            s = steps[i](at);
            if (s === undefined || s === null) return s;
            at = names[senders + i] === 'PREV' && at.p ? at.p : into(at, s);
          }
          return s;
        };
      }
      switch (key.toUpperCase()) {
        case 'ROOT': return c => c.r;
        case 'THIS': return c => c.s;
        case 'PREV': return c => (c.p ? c.p.s : c.s);
        case 'FROM': return c => c.f;
        case 'OWNER': case 'CONTROLLER': return landlord;
        case 'CAPITAL': case 'CAPITAL_SCOPE': return c => { const t = landlord(c), cap = country(t).cap; return stateOf(cap) ? cap : ownedBy(t)[0]; };
        case 'OVERLORD': return c => here(c).lord || undefined;
        case 'FACTION_LEADER': return c => { const f = W.fac[here(c).fac]; return f ? f.lead : undefined; };
        default:
      }
      if (key.startsWith('event_target:')) { const n = key.slice(13); return () => W.tgt[n]; }
      if (key.startsWith('var:')) { const v = number(key.slice(4)); return typeof v === 'function' ? (c) => { const s = v(c); return s === null ? undefined : s; } : () => v; }
      if (isTag(key)) return () => key;
      if (/^\d+$/.test(key)) { const id = Number(key); return () => id; }
      return null;
    }

    const READ = {
      political_power: c => mine(c, x => x.pp), stability: c => mine(c, () => stability(tag)), war_support: c => mine(c, () => warSupport(tag)),
      manpower: c => mine(c, () => manpower(tag)), num_of_factories: c => mine(c, () => factoriesOf(tag).all),
      num_of_civilian_factories: c => mine(c, () => factoriesOf(tag).civ), num_of_military_factories: c => mine(c, () => factoriesOf(tag).mil),
      num_of_naval_factories: c => mine(c, () => factoriesOf(tag).nav), threat: () => W.threat / 100,
      num_owned_controlled_states: c => (statesKnown ? ownedBy(landlord(c)).length : null),
      command_power: c => mine(c, x => x.cp), date: () => W.day,
    };
    const READ_AT = {
      modifier: (c, k) => mod(landlord(c), k), party_popularity: (c, k) => (here(c).pop[groupOf(k)] || 0) / 100,
      building_level: (c, k) => { const s = typeof c.s === 'number' ? stateOf(c.s) : null; return s ? s.b[k] || 0 : null; },
      resource: (c, k) => (statesKnown ? resourcesOf(landlord(c))[k] || 0 : null), resource_produced: (c, k) => READ_AT.resource(c, k),
    };
    READ_AT.non_damaged_building_level = READ_AT.building_level;
    // Where a variable is kept: with a country or state, with the whole world (global.x) or only in this script.
    function place(name) {
      let key = String(name).replace(/^var:/, '').replace(/\?.*$/, ''), at = null, world = false;
      const dot = key.lastIndexOf('.');
      if (dot > 0) {
        if (/^global$/i.test(key.slice(0, dot))) { world = true; key = key.slice(dot + 1); }
        else if ((at = scopeKey(key.slice(0, dot)))) key = key.slice(dot + 1);
      }
      const context = (c) => (at ? into(c, at(c)) : c);
      return {
        key, at, world, context,
        read(c) {
          if (world) return W.gv;
          if (!at && (key in c.t || `${key}^` in c.t)) return c.t;
          const { s } = context(c);
          return typeof s === 'string' ? country(s).v : (stateOf(s) || {}).v || NONE;
        },
        write(c) {  // the sums of modifiers are thrown away here: read what the new value needs before
          if (world) { if (moving) modifiers.clear(); return W.gv; }
          const { s } = context(c);
          if (typeof s === 'string') { if (moving) touch(s); return country(s).v; }
          const x = writeState(s);
          return x ? x.v || (x.v = {}) : {};
        },
      };
    }
    // A constant stays a number; a name becomes a function that reads it.
    function number(v) {
      if (typeof v === 'number') return v;
      if (isNumber(v)) return Number(v);
      if (isList(v)) return never;
      const cut = v.indexOf('^');
      if (cut > 0) {  // an element of a list, or its length
        const list = place(v.slice(0, cut)), index = v.slice(cut + 1), n = index === 'num' ? null : number(index);
        return (c) => { const items = list.read(c)[`${list.key}^`] || NONE; return n === null ? items.length : items[valueOf(n, c)] ?? 0; };
      }
      const { key, at, world, read: box, context } = place(v), or = /\?(-?[\d.]+)$/.exec(v), read = READ[key], sign = key.indexOf('@');
      const special = sign > 0 ? READ_AT[key.slice(0, sign)] : null, part = key.slice(sign + 1);
      return (c) => {
        const x = at ? context(c) : c;
        if (!world && (x.s === undefined || x.s === null)) return null;
        const b = box(c);
        if (key in b) return b[key];
        if (special) return special(x, part);
        if (read && !world) return read(x);
        return world ? Number(or ? or[1] : 0) : mod(landlord(x), key) || Number(or ? or[1] : 0);
      };
    }
    const valueOf = (n, c) => (typeof n === 'function' ? n(c) : n);
    const check = (op, read, v) => {
      const f = COMPARE[op] || COMPARE['='], n = number(v);
      return (c) => { const a = read(c), b = valueOf(n, c); return a === null || a === undefined || b === null ? null : f(a, b); };
    };
    const yesNo = (v, read) => { const want = v !== 'no'; return (c) => { const a = read(c); return a === null || a === undefined ? null : a === want; }; };

    // `v` names a country: a tag or a scope such as FROM.
    const who = (v) => (isList(v) ? null : scopeKey(v)) || (() => undefined);
    const toTag = (v) => { const s = who(v); return (c) => { const x = s(c); return typeof x === 'number' ? (stateOf(x) || {}).owner : x; }; };

    /* ----- conditions */

    const flagOn = (box, v) => {
      if (!isList(v)) { return c => { const f = box(c)[v]; return Boolean(f) && (!f.u || f.u > W.day); }; }
      const name = get(v, 'flag', ''), val = find(v, 'value'), days = find(v, 'days'), date = find(v, 'date');
      return (c) => {
        const f = box(c)[name];
        if (!f || (f.u && f.u <= W.day)) return false;
        if (val && !COMPARE[val.op](f.v, Number(val.v))) return false;
        if (days && !COMPARE[days.op](W.day - f.d, Number(days.v))) return false;
        return !date || COMPARE[date.op](f.d, dayOf(date.v));
      };
    };
    const stateBox = (c) => (stateOf(c.s) || { fl: {} }).fl;
    const atWar = (a, b) => { const x = peek(a), y = peek(b); return Boolean((x && x.wars.includes(b)) || (y && y.wars.includes(a))); };
    const wars = (c) => { const t = landlord(c), x = peek(t); return x && x.wars.length ? true : t === tag ? false : null; };
    const inFaction = (c) => { const t = landlord(c), x = peek(t); return x && x.fac ? true : t === tag ? false : null; };
    const subject = (c) => { const t = landlord(c), x = peek(t); return x && x.lord ? true : t === tag ? false : null; };
    const variableTest = (v) => {
      const name = get(v, 'var');
      if (name !== undefined) {
        const e = find(v, 'value') || { v: '0', op: '=' };
        return check(COMPARE[get(v, 'compare')] ? get(v, 'compare') : e.op === '=' ? '>=' : e.op, asReader(name), e.v);
      }
      const tests = (isList(v) ? v : []).filter(e => e.k && e.k !== 'tooltip').map(e => check(e.op, asReader(e.k), e.v));
      return c => tests.every(t => t(c));
    };
    const scopesInList = (v, any, plainValues) => {
      const at = place(get(v, 'array', '')), value = get(v, 'value', 'v'), index = get(v, 'index', 'i'), test = conditions(without(v, 'array', 'value', 'index', 'tooltip'));
      return (c) => { let i = 0; for (const s of items(at, c)) { c.t[index] = i++; if (plainValues) c.t[value] = s; if ((test(plainValues ? c : into(c, s)) === true) === any) return any; } return !any; };
    };
    const asReader = (name) => { const n = number(name); return c => valueOf(n, c); };

    const COUNTRY_LISTS = {
      country: () => everyCountry(), other_country: c => everyCountry().filter(t => t !== landlord(c)), possible_country: () => play.tags || [],
      enemy_country: c => here(c).wars, subject_country: c => Object.keys(W.c).filter(t => W.c[t].lord === landlord(c)),
      allied_country: c => { const f = W.fac[here(c).fac]; return f ? f.in.filter(t => t !== landlord(c)) : []; },
      faction_member: c => { const f = W.fac[here(c).fac]; return f ? f.in : []; },
      neighbor_country: never, occupied_country: never,
    };
    const STATE_LISTS = {
      owned_state: c => ownedBy(landlord(c)), controlled_state: c => ownedBy(landlord(c)), owned_controlled_state: c => ownedBy(landlord(c)),
      core_state: c => { const t = landlord(c); return [...baseStates.keys()].filter(id => stateOf(id).cores.includes(t)); },
      state: () => (statesKnown ? [...baseStates.keys()] : null), neighbor_state: never,
    };
    const LISTS = { ...COUNTRY_LISTS, ...STATE_LISTS };
    const everyCountry = () => { ownedBy(tag); const out = new Set(owned.keys()); for (const t in W.c) if (exists(t) === true) out.add(t); out.delete(''); return [...out]; };
    const listKey = (key, starts) => {
      for (const s of starts) if (key.startsWith(s)) { const list = LISTS[key.slice(s.length)]; if (list) return [s, list]; }
      return null;
    };

    const BUILDING_KEYS = new Set([...Object.keys(BUILDINGS)]);
    const TRIGGERS = {
      always: v => { const r = v !== 'no'; return () => r; },
      AND: v => conditions(v), hidden_trigger: v => conditions(v), custom_trigger_tooltip: v => conditions(without(v, 'tooltip')),
      custom_override_tooltip: v => conditions(without(v, 'tooltip')),
      OR: (v) => {
        const tests = v.map(condition);
        return (c) => { let r = false; for (const t of tests) { const x = t(c); if (x) return true; if (x === null) r = null; } return r; };
      },
      NOT: (v) => {  // true when none of them holds
        const tests = v.map(condition);
        return (c) => { let r = true; for (const t of tests) { const x = t(c); if (x) return false; if (x === null) r = null; } return r; };
      },
      count_triggers: (v) => {
        const need = Number(get(v, 'amount', '1')), tests = without(v, 'amount').map(condition);
        return (c) => { let n = 0, maybe = 0; for (const t of tests) { const x = t(c); if (x) n++; else if (x === null) maybe++; } return n >= need ? true : n + maybe >= need ? null : false; };
      },
      tag: v => { const t = toTag(v); return c => landlord(c) === t(c); },
      original_tag: v => { const t = toTag(v); return c => landlord(c) === t(c); },
      is_ai: v => yesNo(v, c => landlord(c) !== tag || Boolean(W.ai)),
      date: (v, op) => { const d = dayOf(v), f = COMPARE[op]; return () => f(W.day, d); },
      has_start_date: (v, op) => { const d = dayOf(v), f = COMPARE[op]; return () => f(W.start, d); },
      threat: (v, op) => check(op, () => W.threat / 100, v),
      has_completed_focus: v => c => (landlord(c) === tag ? byId.has(v) || play.loc[v] ? Boolean(country(tag).done[v]) : false : peek(landlord(c)) && peek(landlord(c)).done[v] ? true : null),
      has_focus_tree: v => { const id = get(parse(data.head || ''), 'id'); return c => (landlord(c) === tag ? !id || id === v : null); },
      focus_progress: v => { const p = find(v, 'progress') || { op: '>', v: '0' }, id = get(v, 'focus'); return c => mine(c, x => (x.done[id] ? COMPARE[p.op](1, Number(p.v)) : COMPARE[p.op](W.focus && W.focus.id === id ? W.focus.p / W.focus.need : 0, Number(p.v)))); },
      has_government: v => { const g = groupOf(v), t = isTag(v) || scopeKey(v) ? toTag(v) : null; return (c) => { const a = here(c).gov; if (!a) return null; return t ? a === country(t(c)).gov : a === g; }; },
      has_idea: v => { const list = words(v); return c => { const x = here(c).ideas; const r = list.every(i => i in x); return r || landlord(c) === tag ? r : null; }; },
      has_country_flag: v => flagOn(c => here(c).fl, v), has_global_flag: v => flagOn(() => W.gf, v), has_state_flag: v => flagOn(stateBox, v),
      has_war: v => yesNo(v, wars), has_offensive_war: v => yesNo(v, c => (wars(c) ? null : wars(c))), has_defensive_war: v => yesNo(v, c => (wars(c) ? null : wars(c))),
      has_war_with: v => { const t = toTag(v); return (c) => { const a = landlord(c), b = t(c); return atWar(a, b) ? true : a === tag || b === tag ? false : null; }; },
      has_war_together_with: v => { const t = toTag(v); return c => { const x = here(c), y = peek(t(c)); return Boolean(y) && x.wars.some(w => y.wars.includes(w)); }; },
      is_in_faction: v => yesNo(v, inFaction),
      is_in_faction_with: v => { const t = toTag(v); return (c) => { const x = here(c), y = peek(t(c)); return x.fac && y && y.fac === x.fac ? true : landlord(c) === tag || t(c) === tag ? false : null; }; },
      is_faction_leader: v => yesNo(v, (c) => { const f = W.fac[here(c).fac]; return f ? f.lead === landlord(c) : inFaction(c); }),
      is_subject: v => yesNo(v, subject), is_puppet: v => yesNo(v, subject),
      is_subject_of: v => { const t = toTag(v); return c => (subject(c) === null ? null : here(c).lord === t(c)); },
      is_puppet_of: v => TRIGGERS.is_subject_of(v),
      has_subject: v => { const t = toTag(v); return c => { const x = peek(t(c)); return x && x.lord === landlord(c) ? true : landlord(c) === tag ? false : null; }; },
      exists: v => yesNo(v, c => exists(landlord(c))), country_exists: v => { const t = toTag(v); return c => exists(t(c)); },
      has_stability: (v, op) => check(op, READ.stability, v), has_war_support: (v, op) => check(op, READ.war_support, v),
      has_political_power: (v, op) => check(op, READ.political_power, v), has_command_power: (v, op) => check(op, READ.command_power, v), command_power: (v, op) => check(op, READ.command_power, v),
      political_power_daily: (v, op) => check(op, c => mine(c, () => politicalPower(tag).daily), v),
      has_manpower: (v, op) => check(op, READ.manpower, v),
      has_army_experience: (v, op) => check(op, c => mine(c, x => x.xp[0]), v), has_navy_experience: (v, op) => check(op, c => mine(c, x => x.xp[1]), v), has_air_experience: (v, op) => check(op, c => mine(c, x => x.xp[2]), v),
      has_equipment: v => { const list = (v || []).filter(e => e.k).map(e => check(e.op, c => (kinds.has(e.k) ? mine(c, x => inStock(x, e.k)) : null), e.v)); return c => { let sure = true; for (const f of list) { const r = f(c); if (r === false) return false; if (r === null) sure = false; } return sure ? true : null; }; },
      has_army_size: v => { const e = find(v, 'size') || { op: '>', v: '0' }; return find(v, 'type') ? () => null : check(e.op, armySize, e.v); },
      num_divisions: (v, op) => check(op, armySize, v),
      num_of_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).all : null), v),
      num_of_civilian_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).civ : null), v),
      num_of_military_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).mil : null), v),
      num_of_naval_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).nav : null), v),
      num_of_controlled_states: (v, op) => check(op, READ.num_owned_controlled_states, v),
      amount_research_slots: (v, op) => check(op, c => mine(c, x => x.slots), v),
      not_already_hired_except_as: v => () => !person || !Object.keys(country(tag).ideas).some(id => { const i = ideaOf(id); return i && i.person === person && i.cat !== v; }),
      has_idea_with_trait: v => c => mine(c, x => Object.keys(x.ideas).some(id => ((ideaOf(id) || {}).traits || NONE).includes(v))),
      amount_taken_ideas: v => { const e = find(v, 'amount') || { op: '>', v: '0' }, cats = [...all(v, 'slots'), ...all(v, 'categories')].flatMap(x => words(x.v)); return check(e.op, c => mine(c, x => Object.keys(x.ideas).filter(id => { const i = ideaOf(id); return i && i.job && (!cats.length || cats.includes(i.cat) || cats.includes((seats.get(i.cat) || {}).group)); }).length), e.v); },
      num_of_available_civilian_factories: (v, op) => check(op, c => (statesKnown && landlord(c) === tag ? spareFactories(tag) : null), v), num_of_civilian_factories_available_for_projects: (v, op) => TRIGGERS.num_of_available_civilian_factories(v, op),
      has_resources_in_country: v => { const e = find(v, 'amount') || { op: '>', v: '0' }; return check(e.op, c => (statesKnown ? resourcesOf(landlord(c))[get(v, 'resource', '')] || 0 : null), e.v); },
      is_researching_technology: v => c => mine(c, x => x.lab.some(l => l.t === v)),
      has_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return c => id in here(c).bop; },
      power_balance_value: v => { const e = find(v, 'value') || { op: '>', v: '0' }; return check(e.op, (c) => { const b = here(c).bop[get(v, 'id', '')]; return b ? b.v : 0; }, e.v); },
      is_power_balance_in_range: v => {
        const id = get(v, 'id', ''), e = find(v, 'range') || { op: '=', v: '' };
        return (c) => { const b = here(c).bop[id], { ranges = NONE } = bops.get(id) || {}; return Boolean(b) && COMPARE[e.op](ranges.indexOf(rangeOf(id, b.v)), ranges.findIndex(r => r.id === e.v)); };
      },
      is_power_balance_side_active: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; return Boolean(b) && [b.l, b.r].includes(get(v, 'side', '')); },
      has_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; return Boolean(b) && get(v, 'modifier', '') in b.m; },
      has_tech: v => c => { const r = words(v).every(t => here(c).tech[t]); return r ? true : landlord(c) === tag && play.start ? false : null; },
      has_dlc: () => () => W.dlc, is_historical_focus_on: v => yesNo(v, () => W.hist), is_ironman: v => yesNo(v, () => false), is_debug: v => yesNo(v, () => false),
      is_tutorial: v => yesNo(v, () => false), difficulty: (v, op) => check(op, () => 2, v), game_rules_allow_achievements: v => yesNo(v, () => false),
      has_capitulated: v => yesNo(v, c => mine(c, () => false)), surrender_progress: (v, op) => check(op, c => mine(c, () => 0), v),
      is_dynamic_country: v => yesNo(v, () => false), is_exiled: v => yesNo(v, c => mine(c, () => false)), is_government_in_exile: v => yesNo(v, c => mine(c, () => false)),
      has_civil_war: v => yesNo(v, c => mine(c, () => false)), is_justifying_wargoal_against: () => () => false,
      has_country_leader: (v) => {
        const wants = (isList(v) ? v : [{ k: 'character', v }]).filter(e => ['name', 'character', 'ideology', 'id'].includes(e.k));
        return (c) => { const l = leaderOf(landlord(c)); if (!l) return landlord(c) === tag && play.start ? false : null; return wants.every(e => (e.k === 'ideology' ? l.ideology === e.v || groupOf(e.v) === groupOf(l.ideology || '') : l.name === e.v || l.id === e.v)); };
      },
      has_country_leader_with_trait: v => c => { const l = leaderOf(landlord(c)); return l ? (l.traits || []).includes(v) : null; },
      has_character: v => c => (landlord(c) === tag ? Boolean(country(tag).men[v]) || (play.characters[v] === undefined ? null : false) : null),
      has_elections: v => yesNo(v, c => mine(c, x => Boolean(x.elections))),
      owns_state: v => { const id = who(v); return c => (statesKnown ? (stateOf(id(c)) || {}).owner === landlord(c) : null); },
      controls_state: v => TRIGGERS.owns_state(v), has_full_control_of_state: v => TRIGGERS.owns_state(v),
      is_owned_by: v => { const t = toTag(v); return c => ((stateOf(c.s) || {}).made ? null : (stateOf(c.s) || {}).owner === t(c)); },
      is_controlled_by: v => TRIGGERS.is_owned_by(v), is_owned_and_controlled_by: v => TRIGGERS.is_owned_by(v), is_fully_controlled_by: v => TRIGGERS.is_owned_by(v),
      is_core_of: v => { const t = toTag(v); return c => (stateOf(c.s) || { cores: [] }).cores.includes(t(c)); },
      is_capital: v => yesNo(v, c => { const o = landlord(c); return country(o).cap === c.s; }),
      state: v => { const id = Number(v); return c => (statesKnown ? c.s === id : null); },
      is_coastal: never, is_on_continent: never, region: never,
      is_controlled_by_ROOT_or_ally: never,
      free_building_slots: (v) => {
        const size = find(v, 'size') || { op: '>', v: '0' };
        return (c) => { const s = stateOf(c.s); if (!s) return null; let used = 0; for (const k in FACTORIES) used += s.b[k] || 0; return COMPARE[size.op](Math.max(0, s.slots - used), Number(size.v)); };
      },
      building_count_trigger: v => conditions(v),
      has_opinion: v => { const t = toTag(get(v, 'target', '')), e = find(v, 'value') || { op: '>', v: '0' }; return (c) => { const o = here(c).op[t(c)]; return o === undefined ? null : COMPARE[e.op](o.n, Number(e.v)); }; },
      has_opinion_modifier: v => c => Object.values(here(c).op).some(o => o.by.includes(v)),
      has_wargoal_against: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return c => (landlord(c) === tag ? Boolean(country(tag).v[`wargoal@${t(c)}`]) : null); },
      check_variable: v => variableTest(v), has_variable: v => { const at = place(isList(v) ? get(v, 'which', '') : v); return c => at.key in at.read(c); },
      has_decision: v => () => Object.keys(W.dec).some(id => id.split('@')[0] === v), has_active_mission: v => () => Object.keys(W.mis).some(id => id.split('@')[0] === v),
      has_cosmetic_tag: v => c => here(c).cos === v,
      has_dynamic_modifier: v => c => (get(v, 'modifier', '') in here(c).dyn),
      has_event_target: v => () => v in W.tgt, has_guaranteed: v => { const t = toTag(v); return c => mine(c, x => Boolean(x.v[`guarantee@${t(c)}`])); },
      is_in_array: v => { const [name, value] = listAndValue(v), at = place(name || ''), n = value === undefined ? c => c.s : scoped(value); return c => items(at, c).includes(valueOf(n, c)); },
      any_of_scopes: v => scopesInList(v, true), all_of_scopes: v => scopesInList(v, false), any_of: v => scopesInList(v, true, true), all_of: v => scopesInList(v, false, true),
      meta_trigger: v => c => nested(() => conditions(meta(v, c))(c), null),
      has_non_aggression_pact_with: v => { const t = toTag(v); return c => mine(c, x => Boolean(x.v[`pact@${t(c)}`])); },
      is_major: v => yesNo(v, c => { const f = here(c).v.major; return f === undefined ? null : Boolean(f); }),
      num_faction_members: (v, op) => check(op, c => { const f = W.fac[here(c).fac]; return f ? f.in.length : mine(c, () => 0); }, v),
      num_subjects: (v, op) => check(op, c => COUNTRY_LISTS.subject_country(c).length, v),
      has_autonomy_state: v => c => (here(c).lord ? here(c).aut === v : landlord(c) === tag ? false : null),
      if: (v) => {
        const arms = armsOf(v).map(a => [conditions(a.limit), conditions(a.body)]);
        return (c) => { for (const [when, then] of arms) { const x = when(c); if (x === null) return null; if (x) return then(c); } return true; };
      },
      set_temp_variable: v => { const f = effect({ k: 'set_temp_variable', op: '=', v }); return (c) => { f(c); return true; }; },
      log: () => yes,
    };
    for (const g of ideologies) TRIGGERS[g] = (v, op) => check(op, (c) => { const x = here(c); return Object.keys(x.pop).length ? (x.pop[g] || 0) / 100 : null; }, v);

    // The branches of an `if`: its own, then every else_if and else.
    const armsOf = (v, limit = get(v, 'limit', [])) => [{ limit, body: without(v, 'limit', 'else', 'else_if') },
      ...v.filter(e => isList(e.v) && (e.k === 'else_if' || e.k === 'else')).flatMap(e => armsOf(e.v, e.k === 'else' ? [] : undefined))];

    // Scripted effects and triggers may call each other, also in circles.
    function nested(run, or) {
      if (!depth) steps = 0;
      if (depth > 40 || ++steps > 20000) return or;
      depth++;
      try { return run(); } finally { depth--; }
    }

    const conditionCache = new Map();
    function condition(e) {
      const known = conditionCache.get(e);
      if (known) return known;
      let f = null, asks = false;
      const { k, v, op } = e;
      if (TRIGGERS[k]) { try { f = TRIGGERS[k](v, op, e); } catch (_) { damaged(e); f = yes; } asks = !['AND', 'OR', 'NOT', 'if', 'count_triggers', 'hidden_trigger', 'custom_trigger_tooltip'].includes(k); }
      else if (BUILDING_KEYS.has(k)) f = check(op, c => { const s = typeof c.s === 'number' ? stateOf(c.s) : null; return s && !s.made ? s.b[k] || 0 : null; }, v);
      else {
        const list = isList(v) && listKey(k, ['any_', 'all_']);
        const to = isList(v) && scopeKey(k);
        if (list) {
          const inner = conditions(v), any = list[0] === 'any_';
          f = (c) => {
            const items = list[1](c);
            if (!items) return null;
            let r = !any;
            for (const s of items) { const x = inner(into(c, s)); if (x === any) return any; if (x === null) r = null; }
            return r;
          };
        } else if (to) {
          const inner = conditions(v);
          f = (c) => { const s = to(c); return s === undefined || s === null || (typeof s === 'number' && !stateOf(s)) ? null : inner(into(c, s)); };
        } else if (play.triggers[k] !== undefined) {
          let body = null;
          const want = v !== 'no';
          f = (c) => {
            if (!body) body = conditions(parse(play.triggers[k]));
            const r = nested(() => body(c), null);
            return r === null ? null : r === want;
          };
        }
      }
      if (!f) { f = never; asks = true; }
      const base = f, name = source(e);
      let scope, id;
      if (asks) f = (c) => {
        const r = base(c);
        if (r !== null) return r;
        if (c.s !== scope) { scope = c.s; id = `${scope}|${name}`; }
        if (id in W.as) return W.as[id];
        if (!unknown.has(id)) unknown.set(id, { id, scope: c.s, entry: e });
        return null;
      };
      conditionCache.set(e, f);
      return f;
    }
    const conditionsCache = new Map();
    function conditions(ast) {
      if (!isList(ast) || !ast.length) return yes;
      let f = conditionsCache.get(ast);
      if (f) return f;
      const tests = ast.filter(e => e.k && e.k !== 'tooltip').map(condition);
      f = tests.length === 1 ? tests[0] : (c) => { let r = true; for (const t of tests) { const x = t(c); if (x === false) return false; if (x === null) r = null; } return r; };
      conditionsCache.set(ast, f);
      return f;
    }

    // `ai_will_do`, `ai_chance` and mean times: a base and the changes whose conditions hold.
    function weight(ast, or = 1) {
      if (!isList(ast)) { const n = ast === undefined ? or : number(ast); return c => valueOf(n, c); }
      const steps = [];
      let base = null;
      for (const e of ast) {
        if ((e.k === 'base' || e.k === 'factor' || e.k === 'days') && base === null) base = number(e.v);
        else if (e.k === 'months') base = Number(e.v) * 30;
        else if (e.k === 'years') base = Number(e.v) * 365;
        else if (e.k === 'factor') { const n = number(e.v); steps.push((w, c) => w * valueOf(n, c)); }
        else if (e.k === 'add') { const n = number(e.v); steps.push((w, c) => w + valueOf(n, c)); }
        else if (e.k === 'modifier' && isList(e.v)) {
          const when = conditions(without(e.v, 'factor', 'add'));
          const by = find(e.v, 'factor'), plus = find(e.v, 'add');
          const f = by && number(by.v), a = plus && number(plus.v);
          steps.push((w, c) => (when(c) === true ? (w + (plus ? valueOf(a, c) || 0 : 0)) * (by ? valueOf(f, c) ?? 1 : 1) : w));
        }
      }
      const start = base === null ? or : base;
      return (c) => { let w = valueOf(start, c) || 0; for (const s of steps) w = s(w, c); return w; };
    }

    /* ----- effects */

    function random() {
      let t = (W.seed = (W.seed + 0x6D2B79F5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function pick(weights) {
      let sum = 0;
      for (const w of weights) sum += Math.max(0, w);
      if (sum <= 0) return -1;
      let at = random() * sum;
      for (let i = 0; i < weights.length; i++) { at -= Math.max(0, weights[i]); if (at < 0) return i; }
      return weights.length - 1;
    }

    const amount = (apply) => (v) => { const n = number(v); return (c) => { const x = valueOf(n, c); if (x !== null) apply(here(c), x, landlord(c)); }; };
    const setFlag = (box, v) => {
      const name = isList(v) ? get(v, 'flag', '') : v, days = isList(v) ? number(get(v, 'days', '0')) : 0, val = isList(v) ? number(get(v, 'value', '1')) : 1;
      return (c) => { const d = valueOf(days, c); box(c)[name] = { d: W.day, v: valueOf(val, c), ...(d > 0 ? { u: W.day + d } : {}) }; };
    };
    const writable = (c) => (writeState(c.s) || { fl: {} }).fl;
    const clearFlag = (box, v) => (c) => { delete box(c)[isList(v) ? get(v, 'flag', '') : v]; };
    const changeFlag = (box, v) => { const name = get(v, 'flag', ''), n = number(get(v, 'value', '1')); return (c) => { const f = box(c)[name] || (box(c)[name] = { d: W.day, v: 0 }); f.v += valueOf(n, c); }; };

    function addIdea(t, id, days = 0) {
      const c = country(t), idea = ideaOf(id);
      if (!idea) {
        problem(T('Milli ruh bulunamadı: {0}', id));
        if (play.hasGame) return;  // without the game's files it may be one of the game's own
      }
      if (idea && idea.law) for (const other of heldIn(c, idea.cat)) if (other !== id) dropIdea(t, other);
      const isNew = !(id in c.ideas);
      c.ideas[id] = days > 0 ? W.day + days : 0;
      if (isNew) held.clear();
      if (days > 0) W.due = Math.min(W.due, W.day + days);
      touch(t);
      if (isNew && idea) idea.start(self(t));
    }
    function dropIdea(t, id) {
      const c = country(t);
      if (!(id in c.ideas)) return;
      delete c.ideas[id];
      held.clear();
      touch(t);
      const idea = ideaOf(id);
      if (idea) idea.end(self(t));
    }
    function shiftSupport(c, group, points) {
      const now = c.pop[group] || 0, next = clamp(now + points, 0, 100), rest = 100 - now;
      for (const g of ideologies) if (g !== group && c.pop[g]) c.pop[g] = rest > 0 ? c.pop[g] * (100 - next) / rest : 0;
      if (rest <= 0 && next < 100) { const other = ideologies.find(g => g !== group); if (other) c.pop[other] = 100 - next; }
      c.pop[group] = next;
    }
    function setRuler(t, group) {
      const c = country(t);
      if (c.gov === group) return;
      c.gov = group;
      touch(t);
      if (t === tag && W.running) { note('gov', T('Yönetim değişti: {0}', ideologyName(group))); onAction('on_government_change'); onAction('on_ruling_party_change'); }
    }
    function war(a, b) {
      if (!a || !b || a === b || atWar(a, b)) return;
      country(a).wars.push(b); country(b).wars.push(a);
      note('war', T('Savaş: {0} - {1}', countryName(a), countryName(b)));
    }
    function peace(a, b) {
      for (const [x, y] of [[a, b], [b, a]]) { const c = peek(x); if (c) c.wars = c.wars.filter(t => t !== y); }
    }
    function join(t, name, lead) {
      const c = country(t);
      leave(t);
      const f = W.fac[name] || (W.fac[name] = { lead: lead || t, in: [] });
      f.in.push(t);
      c.fac = name;
    }
    function leave(t) {
      const c = country(t), f = W.fac[c.fac];
      if (f) { f.in = f.in.filter(x => x !== t); if (!f.in.length) delete W.fac[c.fac]; else if (f.lead === t) f.lead = f.in[0]; }
      c.fac = '';
    }
    function giveState(id, t) { const s = writeState(id); if (s && t && s.owner !== t) { s.owner = t; owned = null; moves++; } }
    function annex(by, t) {
      if (!t || t === by) return;
      for (const id of [...ownedBy(t)]) giveState(id, by);
      const c = country(t);
      for (const w of [...c.wars]) peace(t, w);
      leave(t);
      Object.assign(c, { gone: 1, born: 0, lord: '' });
      note('map', T('{0}, {1} ülkesini ilhak etti', countryName(by), countryName(t)));
    }
    function build(c, v, sign = 1) {
      const type = get(v, 'type', ''), level = number(get(v, 'level', '1'));
      const s = writeState(typeof c.s === 'number' ? c.s : ownedBy(c.s)[0]);
      if (s && !isList(type)) s.b[type] = Math.max(0, (s.b[type] || 0) + sign * (valueOf(level, c) || 0));
    }
    function leaderFrom(id, role) {
      const who = parse(play.characters[id] || '');
      const portraits = get(who, 'portraits', []), set = get(portraits, 'civilian', get(portraits, 'army', []));
      return {
        id, name: text(get(who, 'name', id)) || get(who, 'name', id), ideology: get(role, 'ideology', ''), pic: get(set, 'large', ''),
        traits: words(get(role, 'traits', [])), desc: get(role, 'desc', ''),
      };
    }
    function employ(t, id, always, wanted) {
      const c = country(t);
      c.men[id] = 1;
      if (play.characters[id] === undefined) return;
      for (const role of all(parse(play.characters[id]), 'country_leader')) {
        const group = groupOf(get(role.v, 'ideology', ''));
        if (wanted && wanted !== group && wanted !== get(role.v, 'ideology')) continue;
        if (always || !c.leads[group]) c.leads[group] = leaderFrom(id, role.v);
      }
      touch(t);
    }
    // A value that may also be a country or a state.
    const scoped = (value) => (!isList(value) && !isNumber(value) && scopeKey(value)) || number(value);
    // `{ array = x value = y }` or `{ x = y }`
    const listAndValue = (v) => (find(v, 'array') ? [get(v, 'array'), get(v, 'value')] : [(v[0] || {}).k || '', (v[0] || {}).v]);
    const items = (at, c, write, temp) => { const box = temp || `${at.key}^` in c.t ? c.t : write ? at.write(c) : at.read(c); return box[`${at.key}^`] || (write ? (box[`${at.key}^`] = []) : NONE); };
    const listEffect = (temp, change) => (v) => {
      const [name, value] = isList(v) ? listAndValue(v) : [v], at = place(name || ''), n = value === undefined ? c => c.s : scoped(value), index = isList(v) && find(v, 'index') ? number(get(v, 'index')) : null;
      return (c) => change(items(at, c, true, temp), valueOf(n, c), index === null ? null : valueOf(index, c));
    };
    const LIST_EFFECTS = {
      add_to: (list, x, i) => { if (i === null) list.push(x); else list.splice(i, 0, x); }, clear: (list) => { list.length = 0; },
      remove_from: (list, x, i) => { const n = i === null ? list.indexOf(x) : i; if (n >= 0 && n < list.length) list.splice(n, 1); },
      resize: (list, x, i) => { const size = clamp(Math.round(i ?? x) || 0, 0, 5000); while (list.length < size) list.push(0); list.length = size; },
    };
    // `for_each_loop` and its relatives: the value and its place are temporary variables of the body.
    const LOOP_KEYS = ['array', 'value', 'index', 'break', 'limit', 'start', 'end', 'compare', 'add', 'tooltip'];
    const loop = (v, scope) => {
      const at = place(get(v, 'array', '')), value = get(v, 'value', 'v'), index = get(v, 'index', 'i'), stop = get(v, 'break', 'break'), when = conditions(get(v, 'limit', [])), run = effects(without(v, ...LOOP_KEYS));
      return (c) => {
        const list = [...items(at, c)];
        for (let i = 0; i < list.length && i < 1000; i++) {
          const x = scope ? into(c, list[i]) : c;
          c.t[index] = i;
          if (!scope) c.t[value] = list[i];
          if (when(x) === false) continue;
          run(x);
          if (c.t[stop]) { delete c.t[stop]; break; }
        }
      };
    };
    // Script written by a script: every [NAME] in the text is filled in, then it runs.
    const meta = (v, c) => {
      if (!isList(v)) return [];
      const code = get(v, 'text', []);
      const words = new Map(v.filter(e => e.k !== 'text' && e.k !== 'debug' && !isList(e.v)).map(e => [e.k, plain(fill(e.v.replace(/^"|"$/g, ''), c))]));
      return parse((isList(code) ? code.map(source).join(' ') : code).replace(/\[([\w.]+)\]/g, (m, k) => words.get(k) ?? m).replace(/"([\w.@^:]+)"/g, '$1'));
    };
    const rolesOf = (c, who, slot) => [...people.values(), ...Object.keys(c.roles).filter(id => c.roles[id] && !people.has(id)).map(ideaOf)].filter(i => i.person === who && (!slot || i.cat === slot));
    // An advisor by idea token or by character.
    const advisor = (v, c) => { const id = isList(v) ? get(v, 'character', get(v, 'idea_token', '')) : v, i = ideaOf(id); return i && i.job ? i : rolesOf(here(c), id, isList(v) ? get(v, 'slot', '') : '')[0]; };
    const setVariable = (combine, temp) => (v) => {
      const pairs = get(v, 'var') !== undefined ? [[get(v, 'var'), get(v, 'value', '0')]] : without(v, 'tooltip').filter(e => e.k).map(e => [e.k, e.v]);
      const jobs = pairs.map(([name, value]) => {
        const at = place(name), n = scoped(value), cut = at.key.indexOf('^');
        if (cut > 0) {
          const list = `${at.key.slice(0, cut)}^`, index = number(at.key.slice(cut + 1));
          return (c) => { const i = valueOf(index, c), by = valueOf(n, c) ?? 0, box = temp || list in c.t ? c.t : at.write(c), items = box[list] || (box[list] = []); items[i] = combine(items[i] || 0, by); };
        }
        return (c) => { const by = valueOf(n, c) ?? 0, box = temp ? c.t : at.write(c); box[at.key] = combine(box[at.key] || 0, by); };
      });
      return (c) => { for (const j of jobs) j(c); };
    };
    const VARIABLE = {
      set: (a, b) => b, add_to: (a, b) => a + b, subtract_from: (a, b) => a - b, multiply: (a, b) => a * b, divide: (a, b) => (b ? a / b : a),
      multiply_temp: (a, b) => a * b, divide_temp: (a, b) => (b ? a / b : a), modulo: (a, b) => (b ? a % b : a),
    };

    // Happens in the game, but nothing that is simulated depends on it.
    const SILENT = new Set(['custom_effect_tooltip', 'effect_tooltip', 'log', 'show_ideas_tooltip', 'unlock_decision_tooltip',
      'unlock_decision_category_tooltip', 'custom_override_tooltip', 'tooltip', 'show_mio_tooltip', 'play_song',
      'reset_state_name', 'set_keyed_oob', 'set_convoys', 'goto_province', 'goto_state', 'hidden_trigger',
      'save_global_event_target_as_tooltip', 'major']);
    // Real changes that are shown and logged, but have no numbers here to act on.
    const NOTED = new Set(['add_doctrine_cost_reduction', 'army_leader_xp', 'create_corps_commander', 'create_field_marshal', 'create_navy_leader', 'add_mines',
      'add_ai_strategy', 'add_daily_mastery', 'add_mastery_bonus', 'diplomatic_relation', 'give_market_access',
      'add_relation_modifier', 'set_rule', 'set_party_name', 'add_fuel', 'add_trait', 'generate_scientist_character',
      'add_breakthrough_progress', 'add_breakthrough_points', 'set_equipment_fraction', 'add_nuclear_bombs', 'give_military_access',
      'launch_nuke', 'add_intel', 'create_intelligence_agency', 'upgrade_intelligence_agency', 'add_operation_token', 'set_fuel_ratio', 'modify_tech_sharing_bonus']);

    const EFFECTS = {
      add_equipment_to_stockpile: v => { const id = get(v, 'type', ''), n = number(get(v, 'amount', '0')); return (c) => putStock(here(c), id, Math.round(valueOf(n, c) || 0)); },
      send_equipment: v => { const id = get(v, 'type', get(v, 'equipment', '')), n = number(get(v, 'amount', '0')), t = toTag(get(v, 'target', '')); return (c) => { const x = t(c), some = takeStock(here(c), id, Math.round(valueOf(n, c) || 0)); if (x && some) putStock(country(x), id, some); }; },
      add_equipment_production: v => (c) => {
        const what = get(v, 'equipment', []), type = get(what, 'type', ''), named = `${type}#${get(what, 'version_name', '')}`;
        if (landlord(c) === tag) makeLine(country(tag).own[named] ? named : type, Number(get(v, 'requested_factories', '1')) || 1, clamp((Number(get(v, 'efficiency', '0')) || 0) / 100, 0, 1));
      },
      create_equipment_variant: v => (c) => design(v, c), division_template: v => (c) => template(v, c),
      create_unit: v => { const m = /division_template\s*=\s*\\?"([^"\\]+)/.exec(get(v, 'division', '')), t = toTag(get(v, 'owner', 'THIS')), n = Math.max(1, Number(get(v, 'count', '1')) || 1); return (c) => { const x = country(t(c) || landlord(c)); if (m) x.div[m[1]] = (x.div[m[1]] || 0) + n; }; },
      delete_unit: v => {
        const t = isList(v) ? get(v, 'division_template') : '', back = isList(v) && get(v, 'disband') === 'yes';
        if (!t && isList(v) && (find(v, 'state') || find(v, 'id'))) { const e = { k: 'delete_unit', op: '=', v }; return () => miss(e); }  // where a division stands is not simulated
        return (c) => disband(here(c), t, back);
      },
      delete_units: v => EFFECTS.delete_unit(v),
      delete_unit_template_and_units: v => { const t = get(v, 'division_template', ''), back = get(v, 'disband') === 'yes'; return (c) => { const x = here(c); disband(x, t, back); delete x.tpl[t]; }; },
      ...Object.fromEntries(['oob', 'set_oob', 'set_naval_oob', 'set_air_oob'].map(k => [k, v => (c) => { const x = here(c); (x.oob || (x.oob = {}))[k === 'oob' ? 'set_oob' : k] = v; }])),
      load_oob: v => (c) => { if (landlord(c) === tag) deploy(v); },
      add_political_power: amount((x, n) => { x.pp += n; }), set_political_power: amount((x, n) => { x.pp = n; }),
      add_stability: amount((x, n) => { x.st = clamp(x.st + n, 0, 1); }), set_stability: amount((x, n) => { x.st = n; }),
      add_war_support: amount((x, n) => { x.ws = clamp(x.ws + n, 0, 1); }), set_war_support: amount((x, n) => { x.ws = n; }),
      add_manpower: amount((x, n) => { x.mp += n; }), add_command_power: amount((x, n) => { x.cp = clamp(x.cp + n, 0, 200); }),
      army_experience: amount((x, n) => { x.xp[0] = clamp(x.xp[0] + n, 0, 500); }), navy_experience: amount((x, n) => { x.xp[1] = clamp(x.xp[1] + n, 0, 500); }), air_experience: amount((x, n) => { x.xp[2] = clamp(x.xp[2] + n, 0, 500); }),
      set_army_experience: amount((x, n) => { x.xp[0] = n; }), set_navy_experience: amount((x, n) => { x.xp[1] = n; }), set_air_experience: amount((x, n) => { x.xp[2] = n; }),
      add_research_slot: amount((x, n) => { x.slots += n; }), set_research_slots: amount((x, n) => { x.slots = n; }),
      add_threat: v => { const n = number(v); return (c) => { W.threat = clamp(W.threat + valueOf(n, c), 0, 100); }; },
      add_named_threat: v => EFFECTS.add_threat(get(v, 'threat', '0')),
      add_ideas: v => { const list = words(v); return (c) => { for (const id of list) addIdea(landlord(c), id); }; },
      add_idea: v => EFFECTS.add_ideas(v), remove_idea: v => EFFECTS.remove_ideas(v),
      remove_ideas: v => { const list = words(v); return (c) => { for (const id of list) dropIdea(landlord(c), id); }; },
      swap_ideas: v => { const a = get(v, 'remove_idea', ''), b = get(v, 'add_idea', ''); return (c) => { const t = landlord(c); if (a) dropIdea(t, a); if (b) addIdea(t, b); }; },
      add_timed_idea: v => { const id = get(v, 'idea', ''), n = number(get(v, 'days', '0')); return (c) => addIdea(landlord(c), id, valueOf(n, c)); },
      modify_timed_idea: v => { const id = get(v, 'idea', ''), n = number(get(v, 'days', '0')); return (c) => { const x = here(c).ideas; if (x[id]) { x[id] += valueOf(n, c); W.due = 0; } }; },
      set_country_flag: v => setFlag(c => here(c).fl, v), clr_country_flag: v => clearFlag(c => here(c).fl, v), modify_country_flag: v => changeFlag(c => here(c).fl, v),
      set_global_flag: v => setFlag(() => W.gf, v), clr_global_flag: v => clearFlag(() => W.gf, v), modify_global_flag: v => changeFlag(() => W.gf, v),
      set_state_flag: v => setFlag(writable, v), clr_state_flag: v => clearFlag(writable, v), modify_state_flag: v => changeFlag(writable, v),
      country_event: v => fireLater(v), news_event: v => fireLater(v), state_event: v => fireLater(v),
      hidden_effect: v => effects(v),
      random: v => { const n = number(get(v, 'chance', '100')), f = effects(without(v, 'chance')); return (c) => { if (random() * 100 < valueOf(n, c)) f(c); }; },
      random_list: (v) => {
        const items = v.filter(e => isList(e.v) && e.k).map(e => ({ w: weight([{ k: 'base', op: '=', v: e.k }, ...all(e.v, 'modifier')]), f: effects(without(e.v, 'modifier')) }));
        return (c) => { const i = pick(items.map(x => x.w(c) || 0)); if (i >= 0) items[i].f(c); };
      },
      set_politics: v => (c) => { const t = landlord(c), x = country(t), g = get(v, 'ruling_party'); if (g) setRuler(t, groupOf(g)); const e = get(v, 'elections_allowed'); if (e) x.elections = e === 'yes'; const f = get(v, 'election_frequency'); if (f) x.every = Number(f); const l = get(v, 'last_election'); if (l) x.voted = dayOf(l); },
      set_popularities: v => (c) => { const x = here(c); x.pop = {}; for (const e of v) if (e.k) x.pop[groupOf(e.k)] = Number(e.v) || 0; },
      add_popularity: v => { const g = get(v, 'ideology', ''), n = number(get(v, 'popularity', '0')); const s = scopeKey(g); return (c) => shiftSupport(here(c), s ? here(into(c, s(c))).gov : g === 'ROOT' ? country(c.r).gov : groupOf(g), (valueOf(n, c) || 0) * 100); },
      hold_election: () => (c) => { const x = here(c); let best = x.gov; for (const g in x.pop) if (x.pop[g] > (x.pop[best] || 0)) best = g; setRuler(landlord(c), best); },
      set_party_rule: () => nothing,
      create_country_leader: v => (c) => { const x = here(c), ideology = get(v, 'ideology', ''), pic = get(v, 'picture', ''); x.leads[groupOf(ideology)] = { name: text(get(v, 'name', '')) || get(v, 'name', ''), ideology, pic: pic && !/[/\\]|^GFX_/.test(pic) ? `gfx/leaders/${landlord(c)}/${pic}` : pic, traits: words(get(v, 'traits', [])), desc: get(v, 'desc', '') }; touch(landlord(c)); },
      recruit_character: v => (c) => employ(landlord(c), v, false),
      promote_character: v => (c) => employ(landlord(c), isList(v) ? get(v, 'character', '') : v, true, isList(v) ? get(v, 'ideology') : undefined),
      add_country_leader_role: v => (c) => { const id = get(v, 'character', ''), role = get(v, 'country_leader', []); if (get(v, 'promote_leader') !== 'yes') return; here(c).leads[groupOf(get(role, 'ideology', ''))] = leaderFrom(id, role); touch(landlord(c)); },
      retire_country_leader: () => (c) => { const x = here(c); delete x.leads[x.gov]; touch(landlord(c)); }, kill_country_leader: v => EFFECTS.retire_country_leader(v),
      retire_character: v => (c) => { const t = landlord(c), x = here(c); delete x.men[v]; for (const g in x.leads) if (x.leads[g].id === v) delete x.leads[g]; for (const id in x.ideas) if ((ideaOf(id) || {}).person === v) dropIdea(t, id); touch(t); },
      add_country_leader_trait: v => (c) => { const l = leaderOf(landlord(c)), id = isList(v) ? get(v, 'trait', '') : v; if (l) { l.traits = [...(l.traits || []), id]; touch(landlord(c)); } },
      remove_country_leader_trait: v => (c) => { const l = leaderOf(landlord(c)); if (l) { l.traits = (l.traits || []).filter(t => t !== v); touch(landlord(c)); } },
      set_country_leader_ideology: v => (c) => { const l = leaderOf(landlord(c)); if (l) l.ideology = v; },
      set_cosmetic_tag: v => (c) => { here(c).cos = v; }, drop_cosmetic_tag: () => (c) => { here(c).cos = ''; },
      set_capital: v => (c) => { here(c).cap = Number(isList(v) ? get(v, 'state', '0') : v); }, capital: v => EFFECTS.set_capital(v),
      set_technology: v => (c) => { for (const e of v) if (e.k && e.k !== 'popup') { if (e.v === '0') delete here(c).tech[e.k]; else here(c).tech[e.k] = 1; } touchTech(landlord(c)); },
      add_tech_bonus: v => (c) => { here(c).bon.push({ name: get(v, 'name', ''), n: Number(get(v, 'uses', '1')) || 1, b: valueOf(number(get(v, 'bonus', '0')), c) || 0, a: valueOf(number(get(v, 'ahead_reduction', '0')), c) || 0, cats: all(v, 'category').flatMap(e => words(e.v)), techs: all(v, 'technology').flatMap(e => words(e.v)) }); },
      add_resource: v => { const type = get(v, 'type', ''), n = number(get(v, 'amount', '0')), at = find(v, 'state') ? who(get(v, 'state')) : null; return (c) => { const id = at ? at(c) : c.s, s = typeof id === 'number' ? writeState(id) : null; if (s) (s.r = { ...s.r })[type] = Math.max(0, (s.r[type] || 0) + (valueOf(n, c) || 0)); else here(c).res[type] = (here(c).res[type] || 0) + (valueOf(n, c) || 0); }; },
      add_advisor_role: v => { const id = get(v, 'character', ''), role = get(v, 'advisor', []), text = role.map(source).join(' '), token = get(role, 'idea_token', `${id}_${get(role, 'slot', '')}`); return (c) => { const x = here(c); x.men[id] = 1; x.roles[token] = [id, text]; held.clear(); touch(landlord(c)); if (get(v, 'activate') === 'yes') addIdea(landlord(c), token); }; },
      remove_advisor_role: v => { const id = get(v, 'character', ''), slot = get(v, 'slot', ''); return (c) => { const x = here(c); for (const i of rolesOf(x, id, slot)) { dropIdea(landlord(c), i.id); x.roles[i.id] = 0; } }; },
      activate_advisor: v => (c) => { const i = advisor(v, c); if (i) { here(c).men[i.person] = 1; addIdea(landlord(c), i.id); } else problem(T('Danışman bulunamadı: {0}', isList(v) ? get(v, 'character', '') : v)); },
      deactivate_advisor: v => (c) => { const i = advisor(v, c); if (i) dropIdea(landlord(c), i.id); },
      set_power_balance: v => (c) => {
        const id = get(v, 'id', ''), b = bops.get(id);
        if (!b) { problem(T('Güç dengesi bulunamadı: {0}', id)); return; }
        const old = here(c).bop[id], at = find(v, 'set_value') ? valueOf(number(get(v, 'set_value')), c) || 0 : old && get(v, 'set_default') !== 'yes' ? old.v : b.start;
        here(c).bop[id] = { v: clamp(at, -1, 1), l: get(v, 'left_side', old ? old.l : b.left), r: get(v, 'right_side', old ? old.r : b.right), m: old ? old.m : {} };
        touch(landlord(c));
      },
      remove_power_balance: v => (c) => { delete here(c).bop[isList(v) ? get(v, 'id', '') : v]; touch(landlord(c)); },
      add_power_balance_value: v => { const id = get(v, 'id', ''), n = number(get(v, 'value', '0')); return (c) => { const b = here(c).bop[id]; if (b) setBalance(landlord(c), id, b.v + (valueOf(n, c) || 0)); }; },
      add_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; if (b) { b.m[get(v, 'modifier', '')] = 1; touch(landlord(c)); } },
      remove_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; if (b) { delete b.m[get(v, 'modifier', '')]; touch(landlord(c)); } },
      remove_all_power_balance_modifiers: v => (c) => { const b = here(c).bop[isList(v) ? get(v, 'id', '') : v]; if (b) { b.m = {}; touch(landlord(c)); } },
      add_building_construction: v => c => build(c, v), remove_building: v => c => build(c, v, -1),
      add_offsite_building: v => (c) => { const x = here(c), type = get(v, 'type', ''); x.offs[type] = (x.offs[type] || 0) + Number(get(v, 'level', '1')); factories.clear(); },
      add_extra_state_shared_building_slots: v => { const n = number(v); return (c) => { const s = writeState(typeof c.s === 'number' ? c.s : ownedBy(c.s)[0]); if (s) s.slots += valueOf(n, c); }; },
      set_state_category: v => (c) => { const s = writeState(c.s); if (s && v in SLOTS) { s.slots += SLOTS[v] - (SLOTS[s.cat] || 0); s.cat = v; } },
      set_state_name: v => (c) => { const s = writeState(c.s); if (s) s.label = text(isList(v) ? '' : v) || (isList(v) ? s.label : v); },
      add_core_of: v => { const t = toTag(v); return (c) => { const s = writeState(c.s); if (s && !s.cores.includes(t(c))) s.cores.push(t(c)); }; },
      remove_core_of: v => { const t = toTag(v); return (c) => { const s = writeState(c.s); if (s) s.cores = s.cores.filter(x => x !== t(c)); }; },
      add_state_core: v => { const id = who(v); return (c) => { const s = writeState(id(c)); if (s && !s.cores.includes(landlord(c))) s.cores.push(landlord(c)); }; },
      remove_state_core: v => { const id = who(v); return (c) => { const s = writeState(id(c)); if (s) s.cores = s.cores.filter(x => x !== landlord(c)); }; },
      add_claim_by: () => nothing, remove_claim_by: () => nothing, add_state_claim: () => nothing, remove_state_claim: () => nothing,
      owner: v => { const t = toTag(v); return c => { if (typeof c.s === 'number') giveState(c.s, t(c)); }; }, controller: () => nothing, victory_points: () => nothing, buildings: v => (c) => { const s = writeState(c.s); if (s) for (const e of v) if (!isList(e.v)) s.b[e.k] = Number(e.v); },
      transfer_state: v => { const id = who(v); return c => giveState(id(c), landlord(c)); },
      transfer_state_to: v => { const t = toTag(v); return c => giveState(c.s, t(c)); }, set_state_owner_to: v => EFFECTS.transfer_state_to(v), set_state_controller_to: () => nothing,
      set_state_owner: v => EFFECTS.transfer_state(v), set_state_controller: () => nothing,
      declare_war_on: v => { const t = toTag(get(v, 'target', '')); return c => war(landlord(c), t(c)); },
      white_peace: v => { const t = toTag(isList(v) ? get(v, 'tag', '') : v); return c => peace(landlord(c), t(c)); },
      create_wargoal: v => { const t = toTag(get(v, 'target', '')); return (c) => { here(c).v[`wargoal@${t(c)}`] = 1; }; },
      remove_wargoal: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return (c) => { delete here(c).v[`wargoal@${t(c)}`]; }; },
      annex_country: v => { const t = toTag(get(v, 'target', '')); return c => annex(landlord(c), t(c)); },
      puppet: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return (c) => { const x = country(t(c)); x.lord = landlord(c); x.aut = 'autonomy_puppet'; peace(landlord(c), t(c)); }; },
      set_autonomy: v => { const t = toTag(get(v, 'target', '')), a = get(v, 'autonomy_state', get(v, 'autonomous_state', '')); return (c) => { const x = country(t(c)); x.lord = a === 'autonomy_free' ? '' : landlord(c); x.aut = a; }; },
      end_puppet: v => { const t = toTag(v); return (c) => { country(t(c)).lord = ''; }; },
      release: v => { const t = toTag(v); return (c) => { const n = t(c); if (!n) return; const x = country(n); x.gone = 0; x.born = 1; for (const id of [...ownedBy(landlord(c))]) if (stateOf(id).cores.includes(n) && !stateOf(id).cores.includes(landlord(c))) giveState(id, n); note('map', T('Bağımsız oldu: {0}', countryName(n))); }; },
      release_puppet: v => { const go = EFFECTS.release(v), sub = EFFECTS.puppet(v); return (c) => { go(c); sub(c); }; },
      create_faction: v => { const name = isList(v) ? get(v, 'name', '') : v; return c => join(landlord(c), text(name) || name, landlord(c)); },
      create_faction_from_template: v => EFFECTS.create_faction(isList(v) ? get(v, 'name', get(v, 'template', '')) : v),
      add_to_faction: v => { const t = toTag(v); return (c) => { const x = here(c); if (!x.fac) join(landlord(c), T('{0} İttifakı', countryName(landlord(c)))); join(t(c), x.fac); }; },
      remove_from_faction: v => { const t = toTag(v); return c => leave(t(c)); }, leave_faction: () => c => leave(landlord(c)),
      dismantle_faction: () => (c) => { const f = W.fac[here(c).fac]; if (f) for (const t of [...f.in]) leave(t); },
      give_guarantee: v => { const t = toTag(v); return (c) => { here(c).v[`guarantee@${t(c)}`] = 1; }; },
      add_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const n = Number(get(parse(play.opinions[id] || ''), 'value', '0')); return (c) => { const o = here(c).op, x = t(c); const r = o[x] || (o[x] = { n: 0, by: [] }); r.n += n; r.by.push(id); }; },
      remove_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const n = Number(get(parse(play.opinions[id] || ''), 'value', '0')); return (c) => { const r = here(c).op[t(c)]; if (r && r.by.includes(id)) { r.n -= n; r.by.splice(r.by.indexOf(id), 1); } }; },
      reverse_add_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const f = c => effect({ k: 'add_opinion_modifier', op: '=', v: [{ k: 'target', op: '=', v: landlord(c) }, { k: 'modifier', op: '=', v: id }] }); return c => { const x = t(c); if (x) f(c)(into(c, x)); }; },
      complete_national_focus: v => (c) => { if (landlord(c) === tag) finish(byId.get(isList(v) ? get(v, 'focus', '') : v), 'done'); else here(c).done[v] = W.day; },
      unlock_national_focus: v => (c) => { if (landlord(c) === tag) { const f = byId.get(v); if (f) { W.open[f.id] = 1; frontier = null; } } },
      uncomplete_national_focus: v => (c) => { delete here(c).done[isList(v) ? get(v, 'focus', '') : v]; frontier = null; },
      mark_focus_tree_layout_dirty: () => () => findHidden(), load_focus_tree: v => () => problem(T('Ağaç değişimi oynatılmıyor: {0}', isList(v) ? get(v, 'tree', '') : v)),
      activate_decision: v => () => takeDecision(v, true), remove_decision: v => () => endDecision(v, false), activate_mission: v => () => startMission(v),
      remove_mission: v => () => { delete W.mis[v]; touch(tag); }, activate_targeted_decision: v => c => { const t = toTag(get(v, 'target', '')); takeDecision(`${get(v, 'decision', '')}@${t(c)}`, true); },
      unlock_decision: () => nothing, activate_decision_category: () => nothing, unlock_decision_category: () => nothing,
      add_days_remove: v => () => { const id = get(v, 'decision', ''); if (W.dec[id]) W.dec[id] += Number(get(v, 'days', '0')); },
      add_days_mission_timeout: v => () => { const id = get(v, 'mission', ''); if (W.mis[id]) W.mis[id] += Number(get(v, 'days', '0')); },
      add_dynamic_modifier: v => { const id = get(v, 'modifier', ''), d = Number(get(v, 'days', '0')); return (c) => { here(c).dyn[id] = d ? W.day + d : 0; if (d) W.due = Math.min(W.due, W.day + d); touch(landlord(c)); }; },
      force_update_dynamic_modifier: () => (c) => { touch(landlord(c)); },
      remove_dynamic_modifier: v => (c) => { delete here(c).dyn[isList(v) ? get(v, 'modifier', '') : v]; touch(landlord(c)); },
      save_event_target_as: v => (c) => { W.tgt[v] = c.s; }, save_global_event_target_as: v => EFFECTS.save_event_target_as(v), clear_global_event_target: v => () => { delete W.tgt[v]; },
      set_major: v => (c) => { here(c).v.major = v === 'yes' ? 1 : 0; },
      clear_variable: v => { const at = place(v); return (c) => { const x = at.write(c); delete x[at.key]; delete x[`${at.key}^`]; }; },
      round_variable: v => { const at = place(v); return (c) => { const x = at.write(c); x[at.key] = Math.round(x[at.key] || 0); }; }, round_temp_variable: v => (c) => { c.t[v] = Math.round(c.t[v] || 0); },
      clamp_variable: v => { const at = place(get(v, 'var', '')), lo = number(get(v, 'min', '-2147483')), hi = number(get(v, 'max', '2147483')); return (c) => { const least = valueOf(lo, c), most = valueOf(hi, c), x = at.write(c); x[at.key] = clamp(x[at.key] || 0, least, most); }; },
      clamp_temp_variable: v => { const n = get(v, 'var', ''), lo = number(get(v, 'min', '-2147483')), hi = number(get(v, 'max', '2147483')); return (c) => { c.t[n] = clamp(c.t[n] || 0, valueOf(lo, c), valueOf(hi, c)); }; },
      randomize_variable: v => { const at = place(get(v, 'var', '')), lo = Number(get(v, 'min', '0')), hi = Number(get(v, 'max', '1')); return (c) => { at.write(c)[at.key] = lo + random() * (hi - lo); }; },
      for_each_loop: v => loop(v), for_each_scope_loop: v => loop(v, true),
      for_loop_effect: v => {
        const [from, to, by] = [['start', '0'], ['end', '0'], ['add', '1']].map(([k, or]) => number(get(v, k, or))), value = get(v, 'value', 'v'), stop = get(v, 'break', 'break'), test = COMPARE[get(v, 'compare', 'less_than')] || COMPARE['<'], run = effects(without(v, ...LOOP_KEYS));
        return (c) => { const end = valueOf(to, c), step = valueOf(by, c) || 1; let n = 0; for (let i = valueOf(from, c); test(i, end) && n < 1000; i += step, n++) { c.t[value] = i; run(c); if (c.t[stop]) { delete c.t[stop]; break; } } };
      },
      while_loop_effect: v => { const when = conditions(get(v, 'limit', [])), run = effects(without(v, 'limit')), stop = get(v, 'break', 'break'); return (c) => { for (let n = 0; n < 1000 && when(c) === true; n++) { run(c); if (c.t[stop]) { delete c.t[stop]; break; } } }; },
      random_scope_in_array: v => { const at = place(get(v, 'array', '')), when = conditions(get(v, 'limit', [])), run = effects(without(v, 'array', 'limit', 'break')); return (c) => { const list = items(at, c).map(s => into(c, s)).filter(x => when(x) !== false); if (list.length) run(list[Math.floor(random() * list.length)]); }; },
      meta_effect: v => c => nested(() => effects(meta(v, c))(c)),
      set_temp_variable: setVariable(VARIABLE.set, true), add_to_temp_variable: setVariable(VARIABLE.add_to, true), subtract_from_temp_variable: setVariable(VARIABLE.subtract_from, true),
      multiply_temp_variable: setVariable(VARIABLE.multiply, true), divide_temp_variable: setVariable(VARIABLE.divide, true),
    };
    for (const k of ['set', 'add_to', 'subtract_from', 'multiply', 'divide', 'modulo']) EFFECTS[`${k}_variable`] = setVariable(VARIABLE[k], false);
    for (const [k, change] of Object.entries(LIST_EFFECTS)) { EFFECTS[`${k}_array`] = listEffect(false, change); EFFECTS[`${k}_temp_array`] = listEffect(true, change); }

    const effectCache = new Map();
    function effect(e) {
      const known = effectCache.get(e);
      if (known) return known;
      const { k, v } = e;
      let f = null;
      if (EFFECTS[k] && !(isList(v) && (k === 'owner' || k === 'controller'))) try { f = EFFECTS[k](v, e); } catch (_) { damaged(e); f = nothing; }
      else if (SILENT.has(k)) f = nothing;
      else {
        const list = isList(v) && listKey(k, ['every_', 'random_']);
        const to = isList(v) && scopeKey(k);
        if (list) {
          const when = conditions(get(v, 'limit', [])), run = effects(without(v, 'limit', 'prioritize', 'tooltip', 'random_select_amount', 'include_invisible')), one = list[0] === 'random_';
          const count = Number(get(v, 'random_select_amount', '1'));
          f = (c) => {
            let items = (list[1](c) || []).map(s => into(c, s)).filter(x => when(x) !== false);
            if (one) { const some = []; while (some.length < count && items.length) some.push(items.splice(Math.floor(random() * items.length), 1)[0]); items = some; }
            for (const x of items) run(x);
          };
        } else if (to) {
          const run = effects(v);
          f = (c) => { const s = to(c); if (s !== undefined && s !== null && (typeof s === 'string' || stateOf(s))) run(into(c, s)); };
        } else if (play.effects[k] !== undefined) {
          let body = null;
          f = v === 'no' ? nothing : (c) => {
            if (!body) body = effects(parse(play.effects[k]));
            nested(() => body(c));
          };
        } else if (NOTED.has(k)) f = nothing;
        else f = () => { if (W.running) miss(e); };
      }
      effectCache.set(e, f);
      return f;
    }
    const effectsCache = new Map();
    function effects(ast) {
      if (!isList(ast) || !ast.length) return nothing;
      const known = effectsCache.get(ast);
      if (known) return known;
      const steps = [];
      for (let i = 0; i < ast.length; i++) {
        const e = ast[i];
        if (!e.k || e.k === 'limit') continue;
        if (e.k === 'else' || e.k === 'else_if') continue;
        if (e.k !== 'if') { steps.push(effect(e)); continue; }
        const arms = isList(e.v) ? armsOf(e.v).map(a => [conditions(a.limit), effects(a.body)]) : [];
        steps.push((c) => { for (const [when, run] of arms) if (when(c) === true) { run(c); return; } });
      }
      const f = steps.length === 1 ? steps[0] : (c) => { for (const s of steps) s(c); };
      effectsCache.set(ast, f);
      return f;
    }

    /* ----- events */

    const events = new Map();
    for (const ev of data.events || []) events.set(ev.id, ev);
    const eventCache = new Map();
    function eventOf(id) {
      let e = eventCache.get(id);
      if (e !== undefined) return e;
      const ev = events.get(id);
      if (!ev) { eventCache.set(id, null); return null; }
      const ast = parse((ev.extra || []).join('\n'));
      e = {
        id, type: ev.type, title: ev.title || '', desc: ev.desc || '', picture: ev.picture || '', once: Boolean(ev.fireOnlyOnce),
        when: conditions(get(ast, 'trigger', [])), now: effects(get(ast, 'immediate', [])), after: effects(get(ast, 'after', [])),
        hidden: get(ast, 'hidden') === 'yes', major: get(ast, 'major') === 'yes',
        titles: all(ast, 'title'), descs: all(ast, 'desc'),
        mean: ev.isTriggeredOnly ? null : weight(get(ast, 'mean_time_to_happen', undefined), 1),
        options: (ev.options || []).map((o) => {
          const body = parse(o.effect);
          return {
            label: o.label || (o.key ? text(o.key) || o.key : ''), names: all(body, 'name'), when: conditions(get(body, 'trigger', [])),
            ai: weight(get(body, 'ai_chance', undefined), 1), ast: without(body, 'ai_chance', 'trigger', 'name', 'original_recipient_only', 'highlight'),
          };
        }),
      };
      for (const o of e.options) o.run = effects(o.ast);
      eventCache.set(id, e);
      return e;
    }
    const natural = [...events.keys()].filter(id => { const ev = events.get(id); return !ev.isTriggeredOnly && (!ev.file || meantForUs(ev)); });
    function meantForUs(ev) {
      const e = find(parse((ev.extra || []).join(' ')), 'trigger'), text = e ? source(e) : '';
      const named = /\bNOT\b/.test(text) ? [] : [...text.matchAll(/\b(?:original_)?tag = ([A-Z][A-Z0-9]{2})\b/g)].map(m => m[1]);
      return !named.length || named.includes(tag);
    }
    const variant = (list, or, c) => {
      for (const e of list) {
        if (!isList(e.v)) return text(e.v, c) || e.v;
        if (conditions(get(e.v, 'trigger', []))(c) === true) return text(get(e.v, 'text', ''), c) || get(e.v, 'text', '');
      }
      return or;
    };

    function fireLater(v) {
      const id = isList(v) ? get(v, 'id', '') : v;
      const n = (k) => (isList(v) ? number(get(v, k, '0')) : 0);
      const days = n('days'), hours = n('hours'), rd = n('random_days'), rh = n('random_hours'), rand = n('random');
      return (c) => {
        const wait = (valueOf(days, c) || 0) * 24 + (valueOf(hours, c) || 0)
          + Math.floor(random() * ((valueOf(rd, c) || 0) * 24 + (valueOf(rh, c) || 0) + (valueOf(rand, c) || 0) + (rd || rh || rand ? 1 : 0)));
        const job = { id, to: landlord(c), from: c.r, ...(c.f !== c.r || c.more.length ? { more: [c.f, ...c.more].slice(0, 4) } : {}), at: W.day * 24 + W.hour + wait };
        if (wait <= 0) { fire(job); return; }
        let i = W.q.length;
        while (i > 0 && W.q[i - 1].at > job.at) i--;
        W.q.splice(i, 0, job);
      };
    }
    const eventContext = (job) => new Ctx(job.to, job.to, job.from, null, job.more);
    function fire(job) {
      const { id, to } = job;
      const e = eventOf(id);
      if (!e) { problem(T('Event bulunamadı: {0}', id)); return; }
      if (e.once && W.fired[id]) return;
      const c = eventContext(job);
      if (e.when(c) === false) return;
      W.fired[id] = W.day;
      nested(() => {
        e.now(c);
        if (e.hidden || !e.options.length) return;
        if (to === tag || (e.major && e.type === 'news_event')) {
          if (W.ai) choose(job, -1);
          else { W.ask.push({ id, to, from: job.from, ...(job.more ? { more: job.more } : {}) }); stops.push({ kind: 'event', id }); }
        } else {
          const i = answer(e, c);
          if (i >= 0) { note('other', `${countryName(to)}: ${plain(variant(e.titles, e.title, c)) || id} → ${plain(e.options[i].label)}`); e.options[i].run(c); e.after(c); }
        }
      });
    }
    const answer = (e, c) => pick(e.options.map(o => (o.when(c) === false ? 0 : Math.max(0, o.ai(c)))));
    function choose(job, index) {
      const e = eventOf(job.id), c = eventContext(job);
      const i = index < 0 ? answer(e, c) : index, o = e.options[i];
      if (!o) return;
      note('event', `${plain(variant(e.titles, e.title, c)) || job.id}: ${plain(variant(o.names, o.label, c))}`, { id: job.id });
      W.hist2.push([W.day, 'e', job.id, i]);
      o.run(c);
      e.after(c);
    }
    // What the event window shows.
    function eventView(job) {
      const e = eventOf(job.id), c = eventContext(job);
      return {
        id: job.id, type: e.type, title: fill(variant(e.titles, e.title, c), c) || job.id, desc: fill(variant(e.descs, e.desc, c), c), picture: e.picture,
        from: job.from !== job.to ? scopeName(job.from) : '',
        options: e.options.map((o, i) => ({ i, label: fill(variant(o.names, o.label, c), c) || T('Tamam'), open: o.when(c) !== false, unsure: o.when(c) === null, lines: describe(o.ast, c) })).filter(o => o.open),
      };
    }

    /* ----- the tree */

    const byId = new Map();
    const focuses = (data.focuses || []).map((f, i) => {
      const extra = parse((f.extra || []).join('\n'));
      const allow = find(extra, 'allow_branch'), select = find(extra, 'select_effect'), skip = find(extra, 'bypass_effect');
      const item = {
        i, id: f.id, title: f.title || f.id, cost: Number(f.cost), days: Math.max(1, Math.floor(Number(f.cost ?? 10) * FOCUS_DAYS + 1e-6)),
        groups: (f.groups || []).map(g => [...g]), mutually: f.mutually || [],
        ready: (f.available || '').trim() ? conditions(parse(f.available)) : yes,
        bypass: (f.bypass || '').trim() ? conditions(parse(f.bypass)) : null, autoBypass: get(extra, 'enable_automatic_bypass') !== 'no',
        allow: allow ? conditions(allow.v) : null,
        ai: (f.ai || '').trim() ? weight(parse(f.ai), 1) : weight(f.aiWillDo === undefined || f.aiWillDo === '' ? undefined : String(f.aiWillDo), 1),
        reward: effects(parse(f.reward)), select: select ? effects(select.v) : nothing, skipped: skip ? effects(skip.v) : nothing,
        children: [], cancels: get(extra, 'cancel_if_invalid') !== 'no', goesOn: get(extra, 'continue_if_invalid') === 'yes', source: f, extra,
      };
      if (!byId.has(f.id)) byId.set(f.id, item);
      return item;
    });
    for (const f of focuses) {
      f.parents = f.groups.map(g => g.map(id => byId.get(id)).filter(Boolean)).filter(g => g.length);
      f.rivals = f.mutually.map(id => byId.get(id)).filter(Boolean);
      for (const p of f.parents.flat()) p.children.push(f);
    }
    for (const f of focuses) for (const r of f.rivals) if (!r.rivals.includes(f)) r.rivals.push(f);  // the game reads one-sided ones like this too
    // The states that a focus speaks of. The numbers in a random_list are chances, not states.
    const NAMES_STATE = /(^|_)state(_core|_claim|_owner|_controller)?$|^capital$/;  // not num_of_states or state_count
    function statesOf(f) {
      if (f.states) return f.states;
      const found = new Set(), seen = new Set(), body = (x) => (Array.isArray(x) ? x : parse(String(x || '')));
      const walk = (list, chances) => {
        for (const e of list) {
          const key = Number(e.k), value = isList(e.v) ? NaN : Number(e.v);
          if (!chances && isList(e.v) && baseStates.has(key)) found.add(key);
          if (/_variable$/.test(e.k)) continue;
          if (e.op === '=' && NAMES_STATE.test(e.k) && baseStates.has(value)) found.add(value);
          const script = (play.effects || {})[e.k] || (play.triggers || {})[e.k];
          if (script && !seen.has(e.k)) { seen.add(e.k); walk(parse(script), false); }
          if (isList(e.v)) walk(e.v, e.k === 'random_list');
        }
      };
      for (const x of [f.source.reward, f.source.available, f.source.bypass, f.extra]) walk(body(x), false);
      return (f.states = [...found].filter(Boolean));
    }
    const skippable = focuses.some(f => f.bypass && f.autoBypass);
    const branches = focuses.filter(f => f.allow);

    function findHidden() {
      W.hid = {};
      frontier = null;
      if (!branches.length) return;
      const c = self();
      for (const f of branches) if (f.allow(c) === false) W.hid[f.id] = 1;
      let more = true;
      while (more) {  // what hangs below a hidden focus is hidden with it
        more = false;
        for (const f of focuses) if (!W.hid[f.id] && f.parents.some(g => g.every(p => W.hid[p.id]))) { W.hid[f.id] = 1; more = true; }
      }
    }
    const self = (t = tag) => new Ctx(t, t, t, null);
    // Focuses that could be started or skipped now, conditions aside. Most days nothing changes here.
    let frontier = null;
    function reachable() {
      if (!frontier) { const { done } = country(tag); frontier = focuses.filter(f => startable(f, done)); }
      return frontier;
    }
    const startable = (f, done) => !done[f.id] && !W.hid[f.id] && parentsDone(f, done) && !excluded(f, done);
    // After a focus only what hangs below it can be new.
    function advanceFrontier(f) {
      if (!frontier) return;
      const { done } = country(tag);
      frontier = [...new Set([...frontier, ...f.children])].filter(x => startable(x, done)).sort((a, b) => a.i - b.i);
    }
    const parentsDone = (f, done) => f.parents.every(g => g.some(p => done[p.id])) || Boolean(W.open[f.id]);
    const excluded = (f, done) => f.rivals.some(r => done[r.id]);

    // done, bypassed, active, open, unsure (a condition cannot be known), blocked, locked, excluded, hidden
    function status(f, c = self()) {
      const done = country(tag).done;
      if (done[f.id]) return W.byp[f.id] ? 'bypassed' : 'done';
      if (W.focus && W.focus.id === f.id) return 'active';
      if (W.hid[f.id]) return 'hidden';
      if (excluded(f, done)) return 'excluded';
      if (!parentsDone(f, done)) return 'locked';
      const r = f.ready(c);
      return r === true ? 'open' : r === null ? 'unsure' : 'blocked';
    }
    function statuses() {
      const c = self(), out = focuses.map(f => status(f, c));
      let more = true;
      while (more) {  // a branch that can no longer be reached is shown as closed
        more = false;
        for (const f of focuses) if (out[f.i] === 'locked' && f.parents.some(g => g.every(p => out[p.i] === 'excluded'))) { out[f.i] = 'excluded'; more = true; }
      }
      return out;
    }
    function begin(id) {
      const f = byId.get(id);
      if (!f || W.focus) return false;
      const s = status(f);
      if (s !== 'open' && s !== 'unsure') return false;
      W.focus = { id, p: 0, need: f.days };
      W.hist2.push([W.day, 'f', id]);
      note('start', T('Odak başladı: {0}', plain(f.title)), { id });
      f.select(self());
      return true;
    }
    function abandon() { if (W.focus) { note('cancel', T('Odak bırakıldı: {0}', plain(focusName(W.focus.id)))); W.focus = null; } }
    function finish(f, how) {
      const c = country(tag);
      if (!f || c.done[f.id]) return;
      if (W.focus && W.focus.id === f.id) W.focus = null;
      if (how === 'bypassed') { W.byp[f.id] = 1; f.skipped(self()); } else f.reward(self());
      c.done[f.id] = W.day || 1;
      advanceFrontier(f);
      W.last = f.id;
      note(how, how === 'bypassed' ? T('Odak atlandı: {0}', plain(f.title)) : T('Odak bitti: {0}', plain(f.title)), { id: f.id });
      stops.push({ kind: 'focus', id: f.id, how });
    }
    function chooseFocus() {
      const c = self();
      let best = null, top = 0;
      for (const f of reachable()) {
        if (f.ready(c) === false) continue;
        let w = f.ai(c);
        if (W.last && f.parents.some(g => g.some(p => p.id === W.last))) w *= 1.5;
        const roll = random() * w;
        if (roll > top) { top = roll; best = f; }
      }
      return best;
    }

    /* ----- decisions */

    const decisions = new Map();
    for (const [cat, id, body] of play.decisions || []) {
      const ast = parse(body), days = (k) => { const e = find(ast, k); return e ? number(e.v) : null; };
      const targets = find(ast, 'targets'), part = parse((play.categories || {})[cat] || '');
      const base = {
        cat, ast, numbers: inBlocks(ast), allowed: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'available', [])), goal: Boolean(find(ast, 'available')),
        catAllowed: conditions(get(part, 'allowed', [])), catShown: conditions(get(part, 'visible', [])),
        cost: number(get(ast, 'cost', '0')), pays: find(ast, 'custom_cost_trigger') ? conditions(get(ast, 'custom_cost_trigger', [])) : null, costText: get(ast, 'custom_cost_text', ''),
        once: get(ast, 'fire_only_once') === 'yes', lasts: days('days_remove'), again: days('days_re_enable'), limit: days('days_mission_timeout'),
        starts: find(ast, 'activation') ? conditions(get(ast, 'activation', [])) : null, selectable: get(ast, 'selectable_mission') === 'yes',
        run: effects(get(ast, 'complete_effect', [])), end: effects(get(ast, 'remove_effect', [])), fail: effects(get(ast, 'timeout_effect', [])), stop: effects(get(ast, 'cancel_effect', [])),
        endsWhen: find(ast, 'remove_trigger') ? conditions(get(ast, 'remove_trigger', [])) : null, cancelsWhen: find(ast, 'cancel_trigger') ? conditions(get(ast, 'cancel_trigger', [])) : null,
        targetReady: conditions([...get(ast, 'target_trigger', []), ...get(ast, 'target_root_trigger', [])]),
        ai: weight(get(ast, 'ai_will_do', undefined), 1), good: get(ast, 'is_good') === 'yes', icon: isList(get(ast, 'icon', '')) ? '' : get(ast, 'icon', ''),
      };
      if (targets) for (const t of words(targets.v)) decisions.set(`${id}@${t}`, { ...base, id: `${id}@${t}`, key: id, target: t });
      else if (find(ast, 'target_array') || find(ast, 'state_target')) flaw(missing, id, { key: id, sample: T('Hedefli karar'), count: 1 });
      else decisions.set(id, { ...base, id, key: id, target: '' });
    }
    const starters = [...decisions.values()].filter(d => d.limit !== null && d.starts);
    const at = (d) => new Ctx(tag, tag, d.target ? (/^\d+$/.test(d.target) ? Number(d.target) : d.target) : tag, null);
    let usable = null;  // `allowed` is read once, when the game starts
    function usableDecisions() {
      if (!usable) usable = [...decisions.values()].filter(d => d.allowed(at(d)) !== false && d.catAllowed(at(d)) !== false);
      return usable;
    }
    const isMission = (d) => d.limit !== null;
    function decisionState(d) {
      if (W.dec[d.id] !== undefined) return 'running';
      if (W.mis[d.id] !== undefined) return 'mission';
      if ((d.once && W.taken[d.id]) || (W.wait[d.id] || 0) > W.day) return 'waiting';
      const c = at(d);
      if (d.catShown(c) === false || d.shown(c) === false || d.targetReady(c) === false) return 'hidden';
      if (isMission(d) && !d.selectable) return 'hidden';
      const r = d.ready(c);
      return r === false || !affordable(d, c) ? 'blocked' : r === null || d.shown(c) === null ? 'unsure' : 'open';
    }
    const affordable = (d, c) => (d.pays ? d.pays(c) !== false : country(tag).pp >= (valueOf(d.cost, c) || 0));
    function takeDecision(id, free = false) {
      const d = decisions.get(id);
      if (!d) { if (free) problem(T('Karar bulunamadı: {0}', id)); return false; }
      const c = at(d);
      if (!free) {
        const s = decisionState(d);
        if (s !== 'open' && s !== 'unsure') return false;
        if (!d.pays) country(tag).pp -= valueOf(d.cost, c) || 0;
        W.hist2.push([W.day, 'd', id]);
      }
      if (isMission(d)) { startMission(id); return true; }
      W.taken[id] = (W.taken[id] || 0) + 1;
      note('decision', T('Karar: {0}', plain(decisionName(d))), { id });
      const days = d.lasts === null ? 0 : valueOf(d.lasts, c);
      if (d.lasts !== null) { W.dec[id] = days < 0 ? 1e9 : W.day + days; if (d.numbers.length) touch(tag); }
      d.run(c);
      if (d.lasts === null) rest(d);
      return true;
    }
    function rest(d) { if (d.again !== null && !d.once) W.wait[d.id] = W.day + (valueOf(d.again, at(d)) || 0); else if (d.once) W.wait[d.id] = 1e9; }
    function endDecision(id, normally = true) {
      const d = decisions.get(id);
      if (!d || W.dec[id] === undefined) return;
      delete W.dec[id];
      if (d.numbers.length) touch(tag);
      rest(d);
      if (normally) { note('decision', T('Karar bitti: {0}', plain(decisionName(d)))); d.end(at(d)); }
    }
    function startMission(id) {
      const d = decisions.get(id);
      if (!d || W.mis[id] !== undefined) return;
      W.mis[id] = W.day + (valueOf(d.limit, at(d)) || 0);
      note('mission', T('Görev başladı: {0}', plain(decisionName(d))), { id });
      stops.push({ kind: 'mission', id });
    }
    const decisionName = (d) => fill(loc[d.key] || d.key, at(d));

    /* ----- laws, advisors and designers */

    // The places of a government. The mod's own list of categories changes or extends these.
    const seats = new Map();
    const seat = (id, group) => { let s = seats.get(id); if (!s) seats.set(id, s = { id, group, n: 0, cost: 150, removal: 0 }); return s; };
    for (const id of ['mobilization_laws', 'economy', 'trade_laws']) Object.assign(seat(id, 'laws'), { n: 1, removal: -1 });
    for (const [group, ...ids] of [['political_advisor', 'political_advisor', 'political_advisor', 'political_advisor'], ['military_staff', 'theorist', 'army_chief', 'navy_chief', 'air_chief', 'high_command', 'high_command', 'high_command'],
      ['research_production', 'tank_manufacturer', 'naval_manufacturer', 'aircraft_manufacturer', 'materiel_manufacturer', 'industrial_concern']]) for (const id of ids) seat(id, group).n++;
    for (const [group, body] of Object.entries(play.ideaTags || {})) {
      const ast = parse(body), named = [...all(ast, 'slot'), ...all(ast, 'character_slot')].map(e => e.v);
      for (const id of new Set(named)) {
        const s = Object.assign(seat(id, group), { group, n: named.filter(x => x === id).length });
        if (find(ast, 'cost')) s.cost = Number(get(ast, 'cost')) || 0;
        if (find(ast, 'removal_cost')) s.removal = Number(get(ast, 'removal_cost')) || 0;
        if (get(ast, 'hidden') === 'yes') s.hidden = true;
      }
    }

    const personName = (id) => { const n = get(parse(play.characters[id] || ''), 'name', id); return text(n) || n; };
    // Everything a country can have as an idea: spirits, laws, designers and people in office.
    function makeIdea(id, cat, ast, more = {}) {
      const place = seats.get(cat), traits = words(get(ast, 'traits', [])).filter(t => typeof t === 'string');
      const job = Boolean(place) || Boolean(more.law) || Boolean(more.designer);
      if (job && !place) seat(cat, more.law ? 'laws' : 'research_production').n = 1;
      return {
        id, cat, ast, traits, job, law: false, person: '', ...more,
        numbers: [...inBlocks(ast), ...traits.flatMap(t => (play.traits[t] === undefined ? [] : traitNumbers(t)))],
        start: effects(get(ast, 'on_add', [])), end: effects(get(ast, 'on_remove', [])), leaves: find(ast, 'cancel') ? conditions(get(ast, 'cancel', [])) : null,
        ...(job ? {
          allowed: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'available', [])), ai: weight(get(ast, 'ai_will_do', undefined), 1),
          cost: number(get(ast, 'cost', String(seats.get(cat).cost))), removal: Number(get(ast, 'removal_cost', String(seats.get(cat).removal))) || 0, stays: get(ast, 'can_be_fired') === 'no',
        } : {}),
      };
    }
    const ideas = new Map(), people = new Map();
    for (const [id, i] of Object.entries(play.ideas || {})) ideas.set(id, makeIdea(id, i.cat, parse(i.body), { law: i.law, ...(i.designer ? { designer: true } : {}) }));
    const roleOf = (person, ast) => makeIdea(get(ast, 'idea_token', `${person}_${get(ast, 'slot', '')}`), get(ast, 'slot', 'political_advisor'), ast, { person, name: personName(person), role: true });
    for (const [person, body] of Object.entries(play.characters || {})) for (const e of all(parse(body), 'advisor')) {
      const i = roleOf(person, e.v);
      ideas.set(i.id, i);
      people.set(i.id, i);
    }
    const jobs = [...ideas.values()].filter(i => i.job);
    // Roles that a script gave somebody are part of the saved game, so they are found by their text.
    const given = new Map();
    function ideaOf(id) {
      const known = ideas.get(id);
      if (known) return known;
      for (const t in W ? W.c : {}) {
        const r = W.c[t].roles[id];
        if (!r) continue;
        const key = `${r[0]}|${r[1]}`;
        if (!given.has(key)) given.set(key, roleOf(r[0], parse(r[1])));
        return given.get(key);
      }
      return undefined;
    }
    const holders = (c, cat) => Object.keys(c.ideas).filter(id => { const i = ideaOf(id); return i && i.job && i.cat === cat; });
    function heldIn(c, cat) {
      if (c !== W.c[tag]) return holders(c, cat);
      let list = held.get(cat);
      if (!list) held.set(cat, list = holders(c, cat));
      return list;
    }
    const inCountry = (c, i) => !i.role || (c.men[i.person] === 1 && c.roles[i.id] !== 0);
    // `allowed` is read once, when the game starts.
    let allowedJobs = null;
    function candidates(cat) {
      const c = country(tag);
      if (!allowedJobs) {
        const x = self();
        allowedJobs = new Map();
        for (const i of jobs) if (i.allowed(x) !== false) (allowedJobs.get(i.cat) || allowedJobs.set(i.cat, []).get(i.cat)).push(i);
      }
      const list = (allowedJobs.get(cat) || NONE).filter(i => inCountry(c, i));
      for (const id in c.roles) if (c.roles[id] && !ideas.has(id)) { const i = ideaOf(id); if (i.cat === cat) list.push(i); }
      return list;
    }
    let person = '';  // whose requirements are being read
    const about = (i, read, x) => { const old = person; person = i.person; try { return read(x); } finally { person = old; } };
    const jobCost = (i, x = self()) => Math.max(0, Math.round((valueOf(i.cost, x) || 0) * Math.max(0, 1 + mod(tag, `${i.cat}_cost_factor`) + (i.role ? mod(tag, `${get(i.ast, 'ledger', 'civilian')}_advisor_cost_factor`) : 0))));
    // held, hidden, open, unsure, blocked (a requirement), poor (too little political power)
    function jobState(i, x = self()) {
      const c = country(tag);
      if (i.id in c.ideas) return 'held';
      if (about(i, i.shown, x) === false) return 'hidden';
      const r = about(i, i.ready, x);
      return r === false ? 'blocked' : jobCost(i, x) > c.pp ? 'poor' : r === null ? 'unsure' : 'open';
    }
    function appoint(id, instead) {
      const i = ideaOf(id), c = country(tag);
      if (!i || !i.job || !['open', 'unsure'].includes(jobState(i))) return false;
      const held = heldIn(c, i.cat), out = i.law ? null : held.length >= (seats.get(i.cat) || { n: 1 }).n ? instead : null;
      if (out === undefined || (out && (!held.includes(out) || !dismiss(out)))) return false;
      c.pp -= jobCost(i);
      W.hist2.push([W.day, 'i', id]);
      addIdea(tag, id);
      note('hire', i.law ? T('Yasa değişti: {0}', plain(ideaName(id))) : T('Göreve geldi: {0}', plain(ideaName(id))), { idea: id });
      return true;
    }
    const canLeave = (i) => !i.law && !i.stays && i.removal >= 0 && i.removal <= country(tag).pp;
    function dismiss(id) {
      const i = ideaOf(id), c = country(tag);
      if (!i || !(id in c.ideas) || !canLeave(i)) return false;
      c.pp -= i.removal;
      dropIdea(tag, id);
      note('hire', T('Görevden ayrıldı: {0}', plain(ideaName(id))), { idea: id });
      return true;
    }
    function startLaws() {
      const x = self(), c = country(tag);
      for (const cat of new Set(jobs.filter(i => i.law).map(i => i.cat))) {
        if (heldIn(c, cat).length) continue;
        const first = candidates(cat).find(i => get(i.ast, 'default') === 'yes' && i.ready(x) !== false);
        if (first) addIdea(tag, first.id);
      }
    }
    // Once a week the computer looks for the best law or person it can pay.
    function govern() {
      const c = country(tag), x = self();
      let best = null, top = 0;
      for (const [cat, s] of seats) {
        if (s.hidden) continue;
        const held = heldIn(c, cat), law = held.length && ideaOf(held[0]).law;
        if (!law && held.length >= s.n) continue;
        const now = law ? ideaOf(held[0]).ai(x) : 0;
        for (const i of candidates(cat)) {
          if (jobCost(i, x) > c.pp || jobState(i, x) !== 'open') continue;  // the price first: conditions take longer
          const w = i.ai(x);
          if (w <= now) continue;
          const roll = random() * w;
          if (roll > top) { top = roll; best = i; }
        }
      }
      if (best) appoint(best.id);
    }

    /* ----- economy: consumer goods, construction, resources */

    // Used where the game's own files are not there to be read. cost: production needed for one level, max: levels in a state
    const YARD = {
      industrial_complex: { cost: 10800, shared: 1, fast: 1 }, arms_factory: { cost: 7200, shared: 1, fast: 1 }, dockyard: { cost: 6400, shared: 1, fast: 1 }, synthetic_refinery: { cost: 14500, shared: 1, max: 3, fast: 1 }, fuel_silo: { cost: 5000, shared: 1, fast: 1 },
      infrastructure: { cost: 6000, max: 5 }, air_base: { cost: 1250, max: 10, fast: 1 }, anti_air_building: { cost: 2500, max: 5, fast: 1 }, radar_station: { cost: 3375, max: 6, fast: 1 }, nuclear_reactor: { cost: 30000, max: 1, fast: 1 },
    };
    const yards = new Map(Object.entries(YARD));
    for (const [id, body] of Object.entries(play.buildings || {})) {
      const ast = parse(body), cap = get(ast, 'level_cap', []), cost = Number(get(ast, 'base_cost', '0'));
      if (!cost) continue;
      const province = Boolean(find(cap, 'province_max')) || get(ast, 'provincial') === 'yes';
      if (province) { yards.delete(id); continue; }  // a place on the map is needed
      yards.set(id, {
        cost, more: Number(get(ast, 'per_level_extra_cost', '0')) || 0, shared: get(cap, 'shares_slots', get(ast, 'shares_slots')) === 'yes' ? 1 : 0,
        max: Number(get(cap, 'state_max', get(ast, 'max_level', '0'))) || 0, fast: get(ast, 'infrastructure_construction_effect') === 'yes' ? 1 : 0,
      });
    }
    const PER_FACTORY = RULE('BASE_FACTORY_SPEED', 5), PER_PROJECT = RULE('MAX_CIV_FACTORIES_PER_LINE', 15);  // production of a civilian factory in a day, factories on one building

    const PER_ROAD = RULE('INFRA_MAX_CONSTRUCTION_COST_EFFECT', 1) / 5;

    // Newer laws set a share that factors change; older ones and most mods add up the factors themselves.
    function consumerGoods(t) {
      const m = modifiersOf(t), f = factoriesOf(t), base = m.consumer_goods_expected_value || 0;
      const part = clamp(base ? base * m.goods : m.consumer_goods_factor || 0, 0, 1);
      return { share: part, factories: Math.min(f.civ, Math.floor((f.civ + f.mil) * part + 1e-9)) };
    }
    const spareFactories = (t) => Math.max(0, factoriesOf(t).civ - consumerGoods(t).factories - (t === tag ? imports() : 0));
    const slotsOf = (s) => Math.floor(s.slots * (1 + mod(tag, 'global_building_slots_factor')) + mod(tag, 'global_building_slots'));
    const usedSlots = (s) => { let n = 0; for (const [k, y] of yards) if (y.shared) n += s.b[k] || 0; return n; };
    const queued = (id, b, shared) => { let n = 0; for (const q of country(tag).que) if (q.s === id && (shared ? (yards.get(q.b) || {}).shared : q.b === b)) n += q.n; return n; };
    // How many more levels of a building fit into a state, with what is already in the queue.
    function room(b, id) {
      const y = yards.get(b), s = stateOf(id);
      if (!y || !s || s.owner !== tag) return 0;
      const own = y.max ? y.max - (s.b[b] || 0) - queued(id, b) : 99;
      return Math.max(0, Math.min(own, y.shared ? slotsOf(s) - usedSlots(s) - queued(id, b, true) : 99));
    }
    const buildCost = (b, id) => { const y = yards.get(b), s = stateOf(id); return y.cost + (y.more || 0) * ((s && s.b[b]) || 0); };
    const buildSpeed = (b, id) => PER_FACTORY * Math.max(0.1, 1 + mod(tag, 'production_speed_buildings_factor') + mod(tag, `production_speed_${b}_factor`)) * (1 + (yards.get(b).fast ? PER_ROAD * ((stateOf(id) || { b: {} }).b.infrastructure || 0) : 0));
    function order(b, id, n = 1) {
      const fits = Math.min(n, room(b, id)), { que } = country(tag), last = que.find(q => q.b === b && q.s === id);
      if (fits <= 0) return 0;
      if (last) last.n += fits; else que.push({ b, s: id, n: fits, p: 0 });
      return fits;
    }
    function construct(c) {
      let left = spareFactories(tag);
      for (let i = 0; i < c.que.length && left > 0; i++) {
        const q = c.que[i], n = Math.min(left, PER_PROJECT), s = stateOf(q.s);
        if (!s || s.owner !== tag || !yards.has(q.b)) { c.que.splice(i--, 1); continue; }
        left -= n;
        q.p += n * buildSpeed(q.b, q.s);
        const cost = buildCost(q.b, q.s);
        if (q.p < cost) continue;
        q.p -= cost;
        const w = writeState(q.s);
        w.b[q.b] = (w.b[q.b] || 0) + 1;
        note('build', T('Yapıldı: {0} ({1})', buildingName(q.b), plain(stateName(q.s))));
        if (--q.n <= 0) c.que.splice(i--, 1);
      }
    }
    // Civilian factories first, arms from 1938 on or in a war; roads where nothing else fits.
    function planBuilding() {
      const c = country(tag), own = ownedBy(tag);
      if (c.que.length >= Math.ceil(spareFactories(tag) / PER_PROJECT) || !own.length) return;
      const wanted = [W.day >= ARMS_FROM || c.wars.length ? 'arms_factory' : 'industrial_complex', 'infrastructure'];
      for (const b of wanted) {
        let best = null, top = -1;
        for (const id of own) {
          if (room(b, id) < 1) continue;
          const s = stateOf(id), score = (s.cores.includes(tag) ? 100 : 0) + (b === 'infrastructure' ? -(s.b.infrastructure || 0) * 10 + s.slots : (s.b.infrastructure || 0) * 10 + Math.min(9, slotsOf(s) - usedSlots(s)));
          if (score > top) { top = score; best = id; }
        }
        if (best !== null) { order(b, best); return; }
      }
    }
    const ARMS_FROM = dayOf('1938.1.1');

    const resourceNames = [...new Set([...(play.resources || []), ...(play.states || []).flatMap(s => Object.keys(s.r || {}))])];
    function resourcesOf(t) {
      const known = riches.get(t);
      if (known) return known;
      const sum = {}, c = country(t), m = 1 + mod(t, 'local_resources_factor');
      for (const id of ownedBy(t)) { const { r } = stateOf(id); for (const k in r) sum[k] = (sum[k] || 0) + r[k]; }
      for (const k in sum) sum[k] = Math.floor(sum[k] * Math.max(0, m + mod(t, `local_resources_${k}_factor`)));
      for (const k in c.res) sum[k] = (sum[k] || 0) + c.res[k];
      riches.set(t, sum);
      return sum;
    }
    // Every civilian factory that is given for trade brings this much of a resource. What the others sell is not
    // simulated: it is taken to be half of what lies in their states, which is what the usual trade law gives.
    const PER_TRADE = 8, SOLD = 0.5;
    const imports = (c = country(tag)) => { let n = 0; for (const k in c.imp) n += c.imp[k]; return n; };
    function market(resource) {
      let n = 0;
      for (const id of baseStates.keys()) { const s = stateOf(id); if (s.r && s.r[resource] && s.owner !== tag && !country(tag).wars.includes(s.owner)) n += s.r[resource]; }
      return Math.floor(n * SOLD);
    }
    function trade(resource, step) {
      const c = country(tag), now = c.imp[resource] || 0, n = now + step;
      if (n < 0 || (step > 0 && (spareFactories(tag) < step || (n - 1) * PER_TRADE >= market(resource)))) return false;
      if (n) c.imp[resource] = n; else delete c.imp[resource];
      worked = null;
      return true;
    }
    // What the factories can use: the trade law sends a part abroad.
    function supplies() {
      const all = { ...resourcesOf(tag) }, kept = 1 - clamp(mod(tag, 'min_export'), 0, 1), { imp } = country(tag);
      for (const k in all) all[k] = Math.floor(all[k] * kept + 1e-9);
      for (const k in imp) all[k] = (all[k] || 0) + Math.min(imp[k] * PER_TRADE, market(k));
      return all;
    }

    /* ----- production: equipment and what is in stock */

    const LINE_SPEED = { mil: RULE('BASE_FACTORY_SPEED_MIL', 4.5), nav: RULE('BASE_FACTORY_SPEED_NAV', 2.5) };
    const LINE_MAX = { mil: RULE('MAX_MIL_FACTORIES_PER_LINE', 150), nav: RULE('MAX_NAV_FACTORIES_PER_LINE', 15) };
    const LINE_START = RULE('BASE_FACTORY_START_EFFICIENCY_FACTOR', 10) / 100, LINE_TOP = RULE('BASE_FACTORY_MAX_EFFICIENCY_FACTOR', 50) / 100;
    const LINE_GAIN = RULE('BASE_FACTORY_EFFICIENCY_GAIN', 1), LACK = Math.abs(RULE('PRODUCTION_RESOURCE_LACK_PENALTY', -0.05));
    const parts = new Map(), gear = new Map();  // modules of designs; every kind of equipment
    for (const [id, e] of Object.entries(play.equipment || {})) if (e.mod) parts.set(id, e);
    // A model has what it does not say itself from the one before it, and at last from its archetype.
    function inherited(id, key) {
      for (let e = play.equipment[id], n = 0; e && n < 12; e = play.equipment[e.from || (e.of !== id ? e.of : '')], n++) if (e[key] !== undefined) return e[key];
      return undefined;
    }
    for (const [id, e] of Object.entries(play.equipment || {})) {
      if (e.mod) continue;
      let of = e.of;
      for (let at = e.from, n = 0; !of && at && n < 12; n++) { of = (play.equipment[at] || {}).of; at = (play.equipment[at] || {}).from; }
      gear.set(id, { id, of: of || id, year: e.year || 0, cost: inherited(id, 'cost') || 0, res: inherited(id, 'res') || {}, kind: inherited(id, 'sea') ? 'nav' : 'mil', made: !e.arch && !e.no, on: Boolean(e.on), like: e.like || id, when: e.if || '', design: Boolean(inherited(id, 'parts')) });
    }
    const kinds = new Set([...gear.values()].flatMap(g => [g.id, g.of]));  // what a script can ask for
    // Designs of the country are kept with the game: type#name.
    function gearOf(id) {
      const g = gear.get(id);
      if (g) return g;
      const own = country(tag).own[id], base = own && gear.get(own.of);
      return base ? { ...base, id, cost: own.cost, res: own.res, name: own.name, base: own.of } : null;
    }
    const gearName = (id) => { const g = gearOf(id); return g && g.name ? g.name : plain(text(`${tag}_${id}`) || text(id)) || id.replace(/_/g, ' '); };
    const givers = new Map();
    for (const [id, t] of Object.entries(play.techs || {})) for (const g of t.gives || []) (givers.get(g) || givers.set(g, []).get(g)).push(id);
    const canMake = once(id => conditions(parse(gear.get(id).when)));
    let onOffer = null;  // models that the technologies allow
    function makeable() {
      const { tech, own } = country(tag);
      if (!onOffer) {
        const known = (g) => g.made && g.cost > 0 && (g.on || (givers.get(g.id) || givers.get(g.like) || NONE).some(t => tech[t]));
        const bases = new Set(Object.values(own).map(o => o.of));
        onOffer = [...gear.values()].filter(g => known(g) && !bases.has(g.id)).map(g => g.id);
        for (const id in own) if (gear.has(own[id].of) && own[id].cost > 0 && (own[id].free || known(gear.get(own[id].of)))) onOffer.push(id);
      }
      const x = self();
      return onOffer.map(gearOf).filter(g => g && (!g.when || canMake(g.base || g.id)(x) !== false));
    }
    // An amount of a model or of all models of an archetype.
    const isKind = (id, kind) => { if (id === kind) return true; const g = gearOf(id); return Boolean(g) && (g.of === kind || g.base === kind); };
    const inStock = (c, kind) => { let n = 0; for (const id in c.stock) if (isKind(id, kind)) n += c.stock[id]; return n; };
    function takeStock(c, kind, n) {
      let left = n;
      for (const id of Object.keys(c.stock).filter(k => isKind(k, kind)).sort((a, b) => ((gearOf(b) || {}).year || 0) - ((gearOf(a) || {}).year || 0))) {
        const some = Math.min(left, c.stock[id]);
        c.stock[id] -= some; left -= some;
        if (!c.stock[id]) delete c.stock[id];
        if (left <= 0) break;
      }
      return n - left;
    }
    function putStock(c, id, n) { if (n < 0) takeStock(c, id, -n); else if (n > 0) c.stock[id] = (c.stock[id] || 0) + n; }

    // What each line does today: how many of its factories exist, what it lacks and how much it makes.
    // It is worked out again only when the factories, the resources, the modifiers or the lines have changed.
    let worked = null;
    function lineWork(c = country(tag)) {
      const f = factoriesOf(tag), all = resourcesOf(tag), m = modifiersOf(tag);
      if (!worked || worked.f !== f || worked.all !== all || worked.m !== m || worked.wars !== c.wars.length) worked = { f, all, m, wars: c.wars.length, lines: shareOut(c, f, m) };
      const { lines } = worked;
      for (let i = 0; i < lines.length; i++) lines[i].ic = lines[i].rate * (lines[i].g.kind === 'nav' ? 1 : c.lines[i].f);
      return lines;
    }
    function shareOut(c, f, m) {
      const left = { mil: f.mil, nav: f.nav }, have = supplies(), top = topEfficiency();
      for (const l of c.lines) if (l.f > top) l.f = top;  // what raised the limit may be gone
      const more = { mil: Math.max(0, 1 + (m.industrial_capacity_factory || 0)), nav: Math.max(0, 1 + (m.industrial_capacity_dockyard || 0)) };
      return c.lines.map((l) => {
        const g = gearOf(l.e), n = Math.min(l.n, left[g.kind]), lack = {};
        let short = 0;
        left[g.kind] -= n;
        for (const r in g.res) {
          const want = g.res[r] * n, got = Math.min(want, Math.max(0, have[r] || 0));
          have[r] = (have[r] || 0) - got;
          if (want > got) { lack[r] = want - got; short += want - got; }
        }
        const penalty = n ? clamp(short / n * LACK * (1 + (m.production_lack_of_resource_penalty_factor || 0)), 0, 1) : 0;
        return { g, n, lack, penalty, rate: n * LINE_SPEED[g.kind] * more[g.kind] * (1 - penalty), ic: 0 };
      });
    }
    const topEfficiency = () => clamp(LINE_TOP + mod(tag, 'production_factory_max_efficiency_factor'), 0.1, 1);
    const firstEfficiency = () => clamp(LINE_START + mod(tag, 'production_factory_start_efficiency_factor'), 0.01, topEfficiency());
    function makeDay(c) {
      const work = lineWork(c), top = topEfficiency(), gain = LINE_GAIN * Math.max(0, 1 + mod(tag, 'production_factory_efficiency_gain_factor'));
      for (let i = 0; i < work.length; i++) {
        const l = c.lines[i], { g, n, ic } = work[i];
        l.p += ic;
        const made = Math.floor(l.p / g.cost + 1e-9);
        if (made > 0) {
          l.p -= made * g.cost;
          c.stock[l.e] = (c.stock[l.e] || 0) + made;
          if (g.cost >= 100) note('build', T('Yapıldı: {0}', `${gearName(l.e)}${made > 1 ? ` ×${made}` : ''}`));
        }
        if (n && g.kind === 'mil' && l.f < top) l.f = Math.min(top, l.f + 0.001 * gain * top * top / l.f);
      }
    }
    const busyLines = (kind) => { let n = 0; for (const l of country(tag).lines) if (gearOf(l.e).kind === kind) n += l.n; return n; };
    function makeLine(id, n = 1, at = 0) {
      const c = country(tag), g = gearOf(id);
      if (!g || !(g.cost > 0)) { problem(T('Maliyeti bilinmediği için üretilemiyor: {0}', id)); return false; }
      const same = c.lines.find(l => l.e === id);
      if (same) return sizeLine(c.lines.indexOf(same), same.n + n);
      c.lines.push({ e: id, n: Math.max(0, n), f: at ? Math.min(at, topEfficiency()) : firstEfficiency(), p: 0 });
      worked = null;
      return true;
    }
    // New factories on a line begin with little efficiency, which lowers the average.
    function sizeLine(i, n) {
      const l = country(tag).lines[i];
      if (!l) return false;
      const now = clamp(n, 0, LINE_MAX[gearOf(l.e).kind]);
      if (now > l.n) l.f = (l.f * l.n + firstEfficiency() * (now - l.n)) / now;
      l.n = now;
      worked = null;
      return true;
    }
    // The newest model of each kind, most factories where the divisions need it.
    function planMaking() {
      const c = country(tag), f = factoriesOf(tag), offer = makeable(), sign = `${f.mil} ${f.nav} ${offer.length} ${Math.floor(W.day / 90)}`;
      if ((!f.mil && !f.nav) || c.planned === sign) return;  // every change of a line costs efficiency
      c.planned = sign;
      worked = null;
      const newest = new Map(), need = {};
      for (const g of offer) { const best = newest.get(g.of); if (!best || g.year > best.year || (g.year === best.year && g.name)) newest.set(g.of, g); }
      for (const name in c.tpl) { const x = needOf(name); for (const kind in x.gear) need[kind] = (need[kind] || 0) + x.gear[kind]; }
      for (const kind in need) need[kind] *= ((gearOf(kind) || {}).cost || 1) / (1 + inStock(c, kind) / need[kind] / 2);  // what is short comes first
      for (const kind of ['mil', 'nav']) {
        const all = [...newest.values()].filter(g => g.kind === kind).map((g, i) => ({ g, w: need[g.of] || (kind === 'nav' || i === 0 ? 0.001 : 0) })).filter(x => x.w).sort((a, b) => b.w - a.w).slice(0, kind === 'nav' ? 2 : 8);
        const sum = all.reduce((n, x) => n + x.w, 0);
        let left = f[kind];
        for (const [i, x] of all.entries()) { x.n = clamp(i === all.length - 1 ? left : Math.round(f[kind] * x.w / sum), 1, Math.min(LINE_MAX[kind], Math.max(1, left - (all.length - 1 - i)))); if (x.n > left) x.n = left; left -= x.n; }
        for (const x of all) {
          const same = c.lines.findIndex(l => l.e === x.g.id), at = same < 0 ? c.lines.findIndex(l => gearOf(l.e).of === x.g.of) : same;
          if (at < 0) { if (x.n) makeLine(x.g.id, x.n); continue; }
          if (c.lines[at].e !== x.g.id) c.lines[at] = { e: x.g.id, n: c.lines[at].n, f: firstEfficiency(), p: 0 };
          if (c.lines[at].n !== x.n) sizeLine(at, x.n);
        }
        c.lines = c.lines.filter(l => gearOf(l.e).kind !== kind || all.some(x => x.g.id === l.e && x.n));
      }
    }
    function design(v, x) {  // a design from a script: its modules change the price
      const of = get(v, 'type', ''), name = get(v, 'name', '') || of, base = gear.get(of), c = here(x);
      if (!base || c !== country(tag)) return;
      let { cost } = base, times = 1;
      const res = { ...base.res };
      for (const e of get(v, 'modules', []) || []) {
        const p = parts.get(e.v);
        if (!p) continue;
        cost += p.cost || 0; times += p.times || 0;
        for (const r in p.res) res[r] = (res[r] || 0) + p.res[r];
      }
      c.own[`${of}#${name}`] = { of, name: plain(text(name) || name), cost: Math.max(0.01, cost * times), res, free: get(v, 'allow_without_tech') === 'yes' ? 1 : 0 };
      onOffer = worked = null;
    }

    /* ----- the army: templates, divisions and training */

    const units = play.units || {}, orders = play.orders || {};
    const armyKnown = Object.keys(units).length > 0 || Object.keys(orders).length > 0;
    const count = (list) => { const n = {}; for (const e of list || []) if (e.k) n[e.k] = (n[e.k] || 0) + 1; return n; };
    function template(v, x) { const name = get(v, 'name', ''); if (name) here(x).tpl[name] = { r: count(get(v, 'regiments', [])), s: count(get(v, 'support', [])) }; }
    function needOf(name, c = country(tag)) {
      const t = c.tpl[name] || { r: {}, s: {} }, out = { mp: 0, days: 0, gear: {} };
      for (const list of [t.r, t.s]) for (const id in list) {
        const u = units[id];
        if (!u) continue;
        out.mp += (u.mp || 0) * list[id];
        out.days = Math.max(out.days, u.days || 0);
        for (const k in u.need) out.gear[k] = (out.gear[k] || 0) + u.need[k] * list[id];
      }
      return out;
    }
    const divisions = (c = country(tag)) => { let n = 0; for (const k in c.div) n += c.div[k]; return n; };
    const armySize = (c) => (armyKnown ? mine(c, x => (x.lost ? null : divisions(x))) : null);
    function deploy(name) {  // the units of a file in history/units
      const o = orders[name];
      if (!o) { problem(T('Ordu dosyası bulunamadı: {0}', name)); return false; }
      const x = self(), c = country(tag);
      for (const body of o.templates) template(parse(body), x);
      for (const t in o.divisions) c.div[t] = (c.div[t] || 0) + o.divisions[t];
      if (o.run) effects(parse(o.run))(x);
      return true;
    }
    // The army of the start: without its file the number of divisions stays unknown.
    function firstArmy(c, list) { for (const kind in list) if (deploy(list[kind]) === false && kind === 'set_oob') c.lost = 1; }
    // Divisions that are dismissed, those in training too. Disbanded ones give back their men and weapons.
    function disband(c, name, back) {
      for (const t in c.div) {
        if (name && t !== name) continue;
        const need = back ? needOf(t, c) : { mp: 0, gear: {} };
        c.mp += need.mp * c.div[t];
        for (const k in need.gear) putStock(c, k, need.gear[k] * c.div[t]);
        delete c.div[t];
      }
      for (const t of c.trn) if (back && (!name || t.t === name)) { c.mp += needOf(t.t, c).mp * t.n; for (const id in t.got) putStock(c, id, t.got[id]); }
      c.trn = c.trn.filter(t => name && t.t !== name);
      if (!name) delete c.lost;
    }
    const trainingDays = (need) => Math.max(1, Math.round((need.days || 90) * Math.max(0.1, 1 + mod(tag, 'training_time_factor') + mod(tag, 'training_time_army_factor'))));
    function train(name, n = 1) {
      const c = country(tag), need = needOf(name);
      if (!c.tpl[name] || n < 1 || manpower(tag) < need.mp * n) return false;
      c.mp -= need.mp * n;
      const same = c.trn.find(t => t.t === name && !t.d);
      if (same) same.n += n; else c.trn.push({ t: name, n, d: 0, got: {} });
      return true;
    }
    function untrain(i) {
      const c = country(tag), [t] = c.trn.splice(i, 1);
      if (!t) return;
      c.mp += needOf(t.t).mp * t.n;
      for (const id in t.got) putStock(c, id, t.got[id]);
    }
    // Recruits wait for their weapons, and join the army when they have them and their days are over.
    function trainDay(c) {
      for (let i = 0; i < c.trn.length; i++) {
        const t = c.trn[i], need = needOf(t.t), days = trainingDays(need);
        let ready = true;
        for (const k in need.gear) {
          let have = 0;
          for (const id in t.got) if (isKind(id, k)) have += t.got[id];
          let want = need.gear[k] * t.n - have;
          for (const id of want > 0 ? Object.keys(c.stock) : NONE) {
            if (!isKind(id, k)) continue;
            const some = Math.min(want, c.stock[id]);
            t.got[id] = (t.got[id] || 0) + some; want -= some;
            if (!(c.stock[id] -= some)) delete c.stock[id];
          }
          if (want > 0) ready = false;
        }
        if (t.d < days) t.d++;
        if (t.d < days || !ready) continue;
        c.trn.splice(i--, 1);
        c.div[t.t] = (c.div[t.t] || 0) + t.n;
        note('army', T('Göreve hazır: {0}', `${t.t}${t.n > 1 ? ` ×${t.n}` : ''}`));
      }
    }
    function planArmy() {
      const c = country(tag), names = Object.keys(c.tpl);
      if (c.trn.length || !names.length) return;
      const name = names.reduce((a, b) => ((c.div[b] || 0) > (c.div[a] || 0) ? b : a)), need = needOf(name);
      if (need.mp && manpower(tag) > need.mp * 2 && Object.keys(need.gear).every(k => inStock(c, k) >= need.gear[k] / 2)) train(name);
    }

    /* ----- research */

    const TECH_DAYS = RULE('BASE_TECH_COST', 100), SAVED_DAYS = RULE('BASE_RESEARCH_POINTS_SAVED', 30), AHEAD = RULE('BASE_YEAR_AHEAD_PENALTY_FACTOR', 2);  // days for a cost of 1 at normal speed; days an empty slot saves
    const techs = new Map(Object.entries(play.techs || {}));
    const before = new Map();
    for (const [id, t] of techs) for (const to of [...(t.to || []), ...(t.subs || [])]) (before.get(to) || before.set(to, []).get(to)).push(id);
    const techAllowed = once(id => { const t = techs.get(id); return conditions([...parse(t.allow || ''), ...parse(t.allow_branch || '')]); });
    const yearNow = () => W.day / 365;
    const techAhead = (t) => Math.max(0, (t.year || 0) - yearNow());
    const techList = [...techs].map(([id, t], at) => ({ id, at, from: before.get(id) || null, needs: t.needs || NONE, xor: t.xor || NONE })), techAt = new Map(techList.map(t => [t.id, t]));
    const waiting = new Map();  // technology -> those that wait for it
    for (const t of techList) for (const p of new Set([...(t.from || []), ...t.needs])) (waiting.get(p) || waiting.set(p, []).get(p)).push(t);
    const within = (t, tech) => !tech[t.id] && (!t.from || t.from.some(p => tech[p])) && t.needs.every(p => tech[p]) && !t.xor.some(p => tech[p]);
    // One more is known: only what waited for it can be new.
    function addTech(t, id) {
      const { tech } = country(t);
      if (tech[id]) return;
      tech[id] = 1;
      if (techSums.has(t)) countTech(techSums.get(t), id);
      touch(t);
      if (t !== tag) return;
      onOffer = null;
      if (!techFrontier) return;
      const next = new Set(techFrontier);
      for (const w of waiting.get(id) || NONE) next.add(w.id);
      techFrontier = [...next].map(k => techAt.get(k)).filter(w => within(w, tech)).sort((a, b) => a.at - b.at).map(w => w.id);
    }
    function researchable(x = self()) {
      const { tech, lab } = country(tag);
      if (!techFrontier) techFrontier = techList.filter(t => within(t, tech)).map(t => t.id);
      return techFrontier.filter(id => !lab.some(l => l.t === id) && techAllowed(id)(x) !== false);
    }
    const bonusFor = (id) => {
      if (!country(tag).bon.length) return null;
      const t = techs.get(id), cats = t.cats || [];
      let best = null;
      for (const b of country(tag).bon) if ((b.techs.includes(id) || b.cats.some(x => cats.includes(x) || x === t.folder)) && (!best || b.b + b.a > best.b + best.a)) best = b;
      return best;
    };
    const techKeys = new Map([...techs.values()].map(t => [t, (t.cats || []).map(x => `research@${x}`)]));
    const speeds = new Map();
    let speedsOf = null;
    function techSpeed(t, bonus = 0) {
      const m = modifiersOf(tag);
      if (m !== speedsOf) { speedsOf = m; speeds.clear(); }  // new modifiers are a new object
      let base = speeds.get(t);
      if (base === undefined) {
        base = 0;
        for (const k of techKeys.get(t)) base += m[k] || 0;
        speeds.set(t, base += 1 + (m.research_speed_factor || 0));
      }
      return Math.max(0.1, base + bonus);
    }
    const techNeed = (t) => (t.cost || 1) * TECH_DAYS;
    // Every year ahead of its time makes a technology 200 % slower; the penalty shrinks as time goes by.
    const techStep = (t, slot) => techSpeed(t, slot.b) / (1 + AHEAD * Math.max(0, techAhead(t) - (slot.a || 0)));
    // Counting stops at `enough` days.
    function techDays(id, slot = {}, enough = 5000) {
      const t = techs.get(id);
      let left = techNeed(t) - (slot.p || 0) - (slot.f || 0), days = 0, ahead = Math.max(0, techAhead(t) - (slot.a || 0));
      const speed = techSpeed(t, slot.b || 0);
      while (left > 0 && days < enough) {
        if (ahead <= 0) return days + Math.ceil(left / speed - 1e-9);
        left -= speed / (1 + AHEAD * ahead); ahead -= 1 / 365; days++;
      }
      return days;
    }
    function fillLab() { const c = country(tag); while (c.lab.length < c.slots) c.lab.push({ t: '', f: 0 }); if (c.lab.length > c.slots) c.lab.length = Math.max(0, c.slots); return c.lab; }
    function research(id, at) {
      const lab = fillLab(), slot = at === undefined ? lab.find(l => !l.t) : lab[at];
      if (!slot || !techs.has(id) || !researchable().includes(id)) return false;
      const b = bonusFor(id), { bon } = country(tag);
      if (slot.t) stopResearch(lab.indexOf(slot));
      const free = lab[lab.indexOf(slot)].f || 0;
      if (b && --b.n <= 0) bon.splice(bon.indexOf(b), 1);
      lab[lab.indexOf(slot)] = { t: id, p: free * techSpeed(techs.get(id), b ? b.b : 0), b: b ? b.b : 0, a: b ? b.a : 0, f: 0 };
      return true;
    }
    function stopResearch(at) { const { lab } = country(tag); if (lab[at]) lab[at] = { t: '', f: 0 }; }
    function learn(t, id) {
      const x = techs.get(id);
      addTech(t, id);
      if (x && x.on_research_complete) effects(parse(x.on_research_complete))(self(t));
    }
    function studyDay() {
      for (const [i, slot] of fillLab().entries()) {
        if (!slot.t) { slot.f = Math.min(SAVED_DAYS, (slot.f || 0) + 1); continue; }
        const t = techs.get(slot.t);
        slot.p += techStep(t, slot);
        if (slot.p < techNeed(t) - 1e-9) continue;
        country(tag).lab[i] = { t: '', f: 0 };
        learn(tag, slot.t);
        note('tech', T('Araştırıldı: {0}', plain(text(slot.t) || slot.t)));
        stops.push({ kind: 'tech', id: slot.t });
      }
    }
    function planResearch() {
      for (const slot of fillLab()) {
        if (slot.t) continue;
        const open = researchable();
        if (!open.length) return;
        let best = '', top = Infinity;
        for (const id of open) { const b = bonusFor(id), luck = 0.8 + 0.4 * random(), days = techDays(id, b ? { b: b.b, a: b.a } : {}, Math.min(5000, top / luck + 1)) * luck; if (days < top) { top = days; best = id; } }
        research(best);
      }
    }

    /* ----- balance of power */

    const staticNumbers = once(id => numbers(parse((play.statics || {})[id] || '')));
    const bops = new Map();
    for (const [id, body] of Object.entries(play.bops || {})) {
      const ast = parse(body);
      const range = (side) => (e) => ({ id: get(e.v, 'id', ''), side, min: Number(get(e.v, 'min', '0')), max: Number(get(e.v, 'max', '0')), numbers: inBlocks(e.v), ast: e.v, on: effects(get(e.v, 'on_activate', [])), off: effects(get(e.v, 'on_deactivate', [])) });
      bops.set(id, {
        id, start: Number(get(ast, 'initial_value', '0')) || 0, left: get(ast, 'left_side', ''), right: get(ast, 'right_side', ''), cat: get(ast, 'decision_category', ''),
        sides: Object.fromEntries(all(ast, 'side').map(e => [get(e.v, 'id', ''), get(e.v, 'icon', '')])),
        ranges: [...all(ast, 'range').map(range('')), ...all(ast, 'side').flatMap(s => all(s.v, 'range').map(range(get(s.v, 'id', ''))))].sort((a, b) => a.min - b.min),
      });
    }
    const rangeOf = (id, v) => { const b = bops.get(id); return b && (b.ranges.find(r => v >= r.min && v < r.max) || (v >= 1 ? b.ranges[b.ranges.length - 1] : b.ranges[0])); };
    function setBalance(t, id, v) {
      const c = country(t), b = c.bop[id];
      if (!b) return;
      const old = rangeOf(id, b.v), now = rangeOf(id, v);
      b.v = clamp(v, -1, 1);
      if (old === now) return;
      touch(t);
      if (old) old.off(self(t));
      if (now) { now.on(self(t)); if (t === tag) note('bop', T('Güç dengesi: {0}', plain(text(now.id) || now.id))); }
    }

    /* ----- windows that the mod adds itself (scripted GUI) */

    // Interface files write their keys in any case.
    const field = (ast, ...names) => { if (isList(ast)) for (const e of ast) if (names.includes(e.k.toLowerCase())) return e.v; return undefined; };
    // A length as [share of the parent in percent, pixels].
    function measure(v, size) {
      if (typeof v !== 'string') return null;
      if (v.includes('%')) return [parseFloat(v) || 0, 0];
      const n = parseFloat(v) || 0;
      return size && n < 0 ? [100, n] : [0, n];
    }
    const PARTS = { containerwindowtype: 'box', windowtype: 'box', icontype: 'icon', background: 'icon', instanttextboxtype: 'text', textboxtype: 'text', buttontype: 'button', guibuttontype: 'button', checkboxtype: 'button', gridboxtype: 'grid', listboxtype: 'grid', smoothlistboxtype: 'grid' };
    const CLICKS = { left: ['click'], right: ['right_click'], shift: ['shift_click', 'click'], control: ['control_click', 'click'], alt: ['alt_click', 'click'] };
    const isBar = (v) => /scrollbar/.test(v);
    const pictures = play.pictures || {};

    function makePart(kind, ast, g, level = 0) {
      const name = field(ast, 'name') || '', at = field(ast, 'position'), size = field(ast, 'size');
      const node = {
        kind, name, x: measure(field(at, 'x')), y: measure(field(at, 'y')), w: measure(field(size, 'width', 'x') ?? field(ast, 'maxwidth'), true), h: measure(field(size, 'height', 'y') ?? field(ast, 'maxheight'), true),
        at: String(field(ast, 'orientation') || 'upper_left').toLowerCase(), origo: String(field(ast, 'origo') || 'upper_left').toLowerCase(), middle: field(ast, 'centerposition') === 'yes', scale: Number(field(ast, 'scale')) || 1,
        sprite: field(ast, 'spritetype', 'quadtexturesprite'), frame: Number(field(ast, 'frame')) || 1, text: field(ast, 'text', 'buttontext'), font: field(ast, 'font', 'buttonfont') || '', align: String(field(ast, 'format') || '').toLowerCase(), valign: String(field(ast, 'vertical_alignment') || '').toLowerCase(),
        tip: field(ast, 'pdx_tooltip') || '', clip: field(ast, 'clipping') === 'yes', kids: [], shown: name ? g.test(`${name}_visible`) : null, ready: null, clicks: null, list: null, set: name ? g.properties[name] : undefined,
      };
      if (kind === 'button' || (name && g.effects[`${name}_click`])) {
        node.ready = g.test(`${name}_click_enabled`);
        node.clicks = Object.keys(CLICKS).filter(c => g.effects[`${name}_${CLICKS[c][0]}`]);
      }
      if (kind === 'grid') {
        const l = g.lists[name], slot = field(ast, 'slotsize', 'slot_size'), wide = field(slot, 'width', 'x'), high = field(slot, 'height', 'y'), across = Number(field(ast, 'max_slots_horizontal'));
        node.slot = [parseFloat(wide) || 0, parseFloat(high) || 0];
        node.across = across || (node.w && node.w[1] && node.slot[0] ? Math.max(1, Math.floor(node.w[1] / node.slot[0])) : 1);
        if (l && level < 4) {
          const entry = (play.windows || {})[get(l, 'entry_container', '')];
          node.list = { items: get(l, 'array', ''), value: get(l, 'value', 'v'), index: get(l, 'index', 'i'), into: get(l, 'change_scope') === 'yes', entry: entry === undefined ? null : makePart('box', parse(entry), g, level + 1) };
          if (!node.list.entry) problem(T('Liste penceresi bulunamadı: {0}', get(l, 'entry_container', '')));
        }
      }
      if (isList(ast)) for (const e of ast) {
        const k = e.k.toLowerCase();
        if (!isList(e.v)) continue;
        if (PARTS[k]) node.kids.push(makePart(PARTS[k], e.v, g, level));
        else if (k.endsWith('type') && !isBar(k)) g.skipped.add(e.k);
        if (k === 'background') Object.assign(node.kids[node.kids.length - 1], { back: true });
      }
      return node;
    }
    const guis = new Map();
    for (const [id, body] of Object.entries(play.guis || {})) {
      const ast = parse(body), blocks = (k) => Object.fromEntries((get(ast, k, []) || []).filter(e => e.k && isList(e.v)).map(e => [e.k, e.v]));
      const tests = blocks('triggers'), g = {
        id, ast, window: get(ast, 'window_name', ''), context: get(ast, 'context_type', ''), shown: conditions(get(ast, 'visible', [])), tests, effects: blocks('effects'), properties: blocks('properties'), lists: blocks('dynamic_lists'), skipped: new Set(), root: null,
        test: once(name => (tests[name] ? conditions(tests[name]) : null)),
      };
      guis.set(id, g);
    }
    const guiRoot = (g) => { if (!g.root) g.root = makePart('box', parse(play.windows[g.window]), g); return g.root; };
    let live = null;  // the window being drawn: { g, parts: key -> [part, scope] }
    const tipOf = (name, c) => {
      const g = live && live.g;
      if (!g) return '';
      const flat = (list, level = 0) => list.flatMap(x => [`${'  '.repeat(level)}${x.t}`, ...flat(x.kids || [], level + 1)]);
      if (g.effects[name]) return flat(describe(g.effects[name], c)).join('\n');
      return g.tests[name] ? judge(g.tests[name], c).map(x => `${x.ok === false ? '\u2717' : x.ok ? '\u2713' : '?'} ${x.t}`).join('\n') : '';
    };
    const words2 = (key, c) => (key === undefined ? '' : loc[key] === undefined ? fill(String(key), c) : text(key, c));

    function drawPart(node, c, path) {
      if (node.shown && node.shown(c) === false) return null;
      const key = `${path}/${node.name}`, out = { key, kind: node.kind, x: node.x, y: node.y, w: node.w, h: node.h, at: node.at, origo: node.origo, middle: node.middle, scale: node.scale, back: node.back, clip: node.clip };
      let { sprite, frame } = node;
      if (node.set) {
        const s = node.set, own = (k) => { const v = get(s, k); return v === undefined ? undefined : valueOf(number(v), c) ?? undefined; };
        const image = get(s, 'image');
        if (image !== undefined) sprite = plain(fill(image, c)) || sprite;
        frame = own('frame') ?? frame;
        if (find(s, 'x')) out.x = [0, own('x') || 0];
        if (find(s, 'y')) out.y = [0, own('y') || 0];
      }
      if (sprite) { out.pic = pictures[sprite] || null; out.sprite = sprite; out.frame = frame; }
      const said = words2(node.text, c);
      if (said) { out.text = said; out.font = node.font; out.align = node.align; out.valign = node.valign; }
      if (node.clicks) { out.clicks = node.clicks; out.off = Boolean(node.ready && node.ready(c) === false); }
      if (node.clicks || node.tip) { live.parts.set(key, [node, c]); out.tip = Boolean(node.tip) || Boolean(node.ready); }
      if (node.list && node.list.entry) {
        const l = node.list, at = place(l.items), items = at.read(c)[`${at.key}^`] || NONE;
        Object.assign(out, { slot: node.slot, across: node.across });
        out.kids = items.slice(0, 300).map((x, i) => {
          const inner = l.into && scopeOf(x) !== undefined ? into(c, scopeOf(x)) : new Ctx(c.s, c.r, c.f, c.p, c.more);
          inner.t = { ...c.t, [l.value]: x, [l.index]: i };
          return drawPart(l.entry, inner, `${key}#${i}`);
        }).filter(Boolean);
        return out;
      }
      if (node.kids.length) out.kids = node.kids.map((k, i) => drawPart(k, c, k.name ? key : `${key}.${i}`)).filter(Boolean);
      return out;
    }
    const scopeOf = (x) => (typeof x === 'number' ? (stateOf(x) ? x : undefined) : typeof x === 'string' && isTag(x) ? x : undefined);
    function drawWindow(id) {
      const g = guis.get(id);
      if (!g || (play.windows || {})[g.window] === undefined || g.shown(self()) === false) return null;
      live = { g, parts: new Map() };
      return { id, root: drawPart(guiRoot(g), self(), ''), skipped: [...g.skipped] };
    }
    function clickWindow(id, key, how = 'left') {
      if (!drawWindow(id)) return false;
      const [node, c] = live.parts.get(key) || [], name = node && (CLICKS[how] || CLICKS.left).map(x => `${node.name}_${x}`).find(n => live.g.effects[n]);
      if (!name || (node.ready && node.ready(c) === false)) return false;
      W.hist2.push([W.day, 'w', `${id}|${key}`]);
      effects(live.g.effects[name])(c);
      return true;
    }
    // A window has no name of its own: its heading, or else the name of its script.
    function windowName(g) {
      let head;
      const look = (n) => { if (head === undefined && n.kind === 'text' && n.text && /title|header|heading|caption/i.test(n.name)) head = n.text; if (head === undefined) n.kids.forEach(look); };
      look(guiRoot(g));
      return plain(words2(head, self())) || text(g.id) || g.id.replace(/_/g, ' ');
    }

    /* ----- a day */

    const drifts = ideologies.map(g => [g, `${g}_drift`]);
    const calls = new Map();
    for (const [name, body] of play.onActions || []) { if (!calls.has(name)) calls.set(name, []); calls.get(name).push(body); }
    function onAction(name) {
      const list = calls.get(name);
      if (!list) return;
      for (const body of list) for (const e of parse(body)) {
        if (e.k === 'effect') effects(e.v)(self());
        else if (e.k === 'random_events' && isList(e.v)) {
          const items = e.v.filter(x => x.k && !isList(x.v)), i = pick(items.map(x => (x.v === '0' ? Number(x.k) : (eventOf(x.v) && eventOf(x.v).when(self()) !== false ? Number(x.k) : 0))));
          if (i >= 0 && items[i].v !== '0') fire({ id: items[i].v, to: tag, from: tag });
        }
      }
    }

    const [daily, weekly, monthly] = ['daily', 'weekly', 'monthly'].map(k => [`on_${k}`, `on_${k}_${tag}`]);

    const anyAlive = Object.keys(play.dynamic || {}).some(alive);
    function day() {
      const me = country(tag);
      W.day++;
      W.hour = 0;
      if (anyAlive) for (const t in W.c) for (const id in W.c[t].dyn) if (alive(id)) { touch(t); break; }
      const end = W.day * 24 + 24;
      while (W.q.length && W.q[0].at < end) { const job = W.q.shift(); W.hour = Math.max(0, job.at - W.day * 24); fire(job); }
      W.hour = 0;
      me.pp = clamp(me.pp + politicalPower(tag).daily, -1000, 2000);
      me.cp = clamp(me.cp + mod(tag, 'command_power_gain'), 0, 200);
      const drift = modifiersOf(tag);
      for (const [g, key] of drifts) if (drift[key]) shiftSupport(me, g, drift[key]);
      if (W.day % 7 === 0) { me.st = clamp(me.st + (drift.stability_weekly || 0), 0, 1); me.ws = clamp(me.ws + (drift.war_support_weekly || 0), 0, 1); }
      if (W.day >= W.due) expire();
      if (me.que.length) construct(me);
      if (techs.size) studyDay();
      if (me.lines.length) makeDay(me);
      if (me.trn.length) trainDay(me);
      for (const id in me.bop) { const step = (drift.power_balance_daily || 0) + (drift.power_balance_weekly || 0) / 7; if (step) setBalance(tag, id, me.bop[id].v + step); }
      if (W.day % 7 === 3) {
        for (const id in me.ideas) { const i = ideaOf(id); if (i && i.leaves && i.leaves(self()) === true) dropIdea(tag, id); }
        if (W.ai || W.auto.gov) govern();
        if (W.ai || W.auto.build) planBuilding();
        if (gear.size && (W.auto.arms || (W.ai && !options.unarmed))) planMaking();
        if (armyKnown && (W.auto.army || (W.ai && !options.unarmed))) planArmy();
      }
      if (techs.size && (W.ai || W.auto.tech)) planResearch();

      if (W.focus) {
        const f = byId.get(W.focus.id), ok = f.ready === yes || f.ready(self()) !== false;
        if (!ok && f.cancels && !f.goesOn) { note('cancel', T('Koşul bozuldu, odak iptal: {0}', plain(f.title)), { id: f.id }); W.focus = null; stops.push({ kind: 'cancel', id: f.id }); }
        else if (ok || f.goesOn) { if (++W.focus.p >= W.focus.need) finish(f, 'done'); }
      }
      if (skippable) { const c = self(); for (const f of reachable()) if (f.bypass && f.autoBypass && f.bypass(c) === true) finish(f, 'bypassed'); }

      for (const id in W.dec) {
        const d = decisions.get(id), c = at(d);
        if (d.cancelsWhen && d.cancelsWhen(c) === true) { endDecision(id, false); d.stop(c); }
        else if (W.day >= W.dec[id] || (d.endsWhen && d.endsWhen(c) === true)) endDecision(id);
      }
      for (const id in W.mis) {
        const d = decisions.get(id), c = at(d), over = () => { delete W.mis[id]; };
        if (d.cancelsWhen && d.cancelsWhen(c) === true) { over(); d.stop(c); }
        else if (!d.selectable && d.goal && d.ready(c) === true) { over(); W.taken[id] = 1; rest(d); note('mission', T('Görev tamamlandı: {0}', plain(decisionName(d)))); d.run(c); }
        else if (W.day >= W.mis[id]) { over(); W.taken[id] = 1; rest(d); note('fail', T('Görev başarısız: {0}', plain(decisionName(d)))); d.fail(c); stops.push({ kind: 'fail', id }); }
      }
      for (const d of starters) {
        if (W.mis[d.id] !== undefined || (d.once && W.taken[d.id]) || (W.wait[d.id] || 0) > W.day) continue;
        const c = at(d);
        if (d.starts(c) === true && d.shown(c) !== false && d.allowed(c) !== false && d.catAllowed(c) !== false && d.catShown(c) !== false) startMission(d.id);
      }

      onAction(daily[0]); onAction(daily[1]);
      if (W.day % 7 === 0) { onAction(weekly[0]); onAction(weekly[1]); }
      if (dateOf(W.day)[2] === 1) {
        onAction(monthly[0]); onAction(monthly[1]);
        if (branches.length) findHidden();
        if (me.elections && me.every && me.voted !== undefined && W.day - me.voted >= me.every * 30.4) { me.voted = W.day; note('gov', T('Seçim zamanı')); onAction('on_new_term_election'); }
      }
      if (W.day % 20 === 0 && natural.length) for (const id of natural) {
        const e = eventOf(id);
        if ((e.once && W.fired[id]) || !e.mean) continue;
        const c = self();
        if (e.when(c) !== true) continue;
        const mean = Math.max(1, e.mean(c));
        if (random() < 1 - Math.pow(2, -20 / mean)) fire({ id, to: tag, from: tag });
      }

      if (W.ai) {
        if (!W.focus) { const f = chooseFocus(); if (f) begin(f.id); }
        let best = null, top = 0;
        for (const d of usableDecisions()) {
          if ((isMission(d) && !d.selectable) || W.dec[d.id] !== undefined || (typeof d.cost === 'number' && !d.pays && d.cost > me.pp) || decisionState(d) !== 'open') continue;
          const roll = random() * d.ai(at(d));
          if (roll > top) { top = roll; best = d; }
        }
        if (best) takeDecision(best.id);
      } else if (!W.focus && !W.idle && focuses.length) { W.idle = 1; stops.push({ kind: 'idle' }); }
      if (W.focus) W.idle = 0;
    }
    function expire() {
      W.due = 1e9;
      for (const t in W.c) {
        const c = W.c[t];
        for (const id in c.ideas) if (c.ideas[id]) { if (c.ideas[id] <= W.day) { dropIdea(t, id); if (t === tag) note('idea', T('Süresi doldu: {0}', plain(ideaName(id)))); } else W.due = Math.min(W.due, c.ideas[id]); }
        for (const id in c.dyn) if (c.dyn[id]) { if (c.dyn[id] <= W.day) { delete c.dyn[id]; touch(t); } else W.due = Math.min(W.due, c.dyn[id]); }
      }
    }

    /* ----- start, save, rewind */

    function reset(o = {}) {
      const start = dayOf(o.start || data.start || '1936.1.1');
      W = {
        v: 4, tag, day: start, start, hour: 0, gv: {}, seed: (o.seed ?? options.seed ?? 1) | 0, c: {}, s: {}, gf: {}, q: [], fired: {}, ask: [], threat: 0, focus: null, fac: {}, tgt: {},
        dec: {}, mis: {}, wait: {}, taken: {}, hid: {}, byp: {}, open: {}, as: { ...(o.assume || {}) }, dlc: true, hist: true, ai: Boolean(options.ai), due: 1e9, idle: 0, last: '',
        logged: 0, hist2: [], running: false, quiet: true, auto: { ...(o.auto || {}) },
      };
      log.length = 0; owned = null; usable = null; allowedJobs = null; frontier = null; techFrontier = null; onOffer = null; worked = null; moves++; stops = [];
      modifiers.clear(); riches.clear(); held.clear(); techSums.clear(); factories.clear(); unknown.clear(); problems.clear(); missing.clear();
      for (const [map, key, value] of flaws) map.set(key, value);
      const me = country(tag);
      const later = [];
      for (const s of baseStates.values()) for (const [date, body] of s.later || []) if (dayOf(date) <= start) later.push([dayOf(date), body, s.id]);
      for (const [, body, id] of later.sort((a, b) => a[0] - b[0])) effects(parse(body))(new Ctx(id, id, id, null));
      const now = [], dated = [];
      for (const e of parse(play.start)) if (isDate(e.k) || /^\d+\.\d+\.\d+/.test(e.k)) { if (dayOf(e.k) <= start) dated.push(e); } else now.push(e);
      effects(now)(self());
      for (const e of dated.sort((a, b) => dayOf(a.k) - dayOf(b.k))) effects(e.v)(self());
      firstArmy(me, me.oob);
      delete me.oob;
      if (!me.gov) me.gov = ideologies.includes('neutrality') ? 'neutrality' : ideologies[0];
      if (!Object.keys(me.pop).length) me.pop[me.gov] = 100;
      startLaws();
      W.running = true; W.quiet = Boolean(options.quiet);
      findHidden();
      onAction('on_startup');
      stops = [];
      for (const _ of W.ask) stops.push({ kind: 'event' });
      return api;
    }
    const save = () => JSON.stringify(W);
    function load(saved) {
      W = typeof saved === 'string' ? JSON.parse(saved) : saved;
      // The mod may have changed since: what it no longer contains cannot go on.
      if (W.focus && !byId.has(W.focus.id)) W.focus = null;
      for (const list of [W.dec, W.mis]) for (const id in list) if (!decisions.has(id)) delete list[id];
      const old = W.v < 4;
      if (old) {  // saved before there were advisors, buildings and research, or before production and the army
        Object.assign(W, { v: 4, gv: W.gv || {}, auto: W.auto || {} });
        for (const t in W.c) {
          const c = W.c[t] = { ...newFields(), ...W.c[t] };
          for (const k in c.v) if (k.startsWith('character@')) { c.men[k.slice(10)] = 1; delete c.v[k]; }
        }
      }
      W.ask = W.ask.filter(job => events.has(job.id));
      owned = null; usable = null; allowedJobs = null; frontier = null; techFrontier = null; onOffer = null; worked = null; moves++; riches.clear(); modifiers.clear(); held.clear(); techSums.clear(); factories.clear(); unknown.clear(); stops = [];
      if (old) {
        const list = {}, all = parse(play.start || ''), from = dayOf(data.start || '1936.1.1');
        for (const e of [...all, ...all.filter(x => isList(x.v) && isDate(x.k) && dayOf(x.k) <= from).flatMap(x => x.v)]) if (/^(set_)?(naval_|air_)?oob$/.test(e.k)) list[e.k === 'oob' ? 'set_oob' : e.k] = e.v;
        firstArmy(country(tag), list);
      }
      for (const slot of country(tag).lab) if (slot.t && !techs.has(slot.t)) Object.assign(slot, { t: '', p: 0 });
      for (const id in country(tag).bop) if (!bops.has(id)) delete country(tag).bop[id];
      country(tag).que = country(tag).que.filter(q => yards.has(q.b) && stateOf(q.s));
      country(tag).lines = country(tag).lines.filter(l => (gearOf(l.e) || {}).cost > 0 && l.p >= 0);
      if (log.length > W.logged) log.length = W.logged;
      return api;
    }

    /* ----- explaining scripts */

    const num = (n, digits = 2) => (typeof n === 'number' ? (options.format || String)(Math.round(n * 10 ** digits) / 10 ** digits) : isList(n) ? source({ k: '', v: n }) : String(n));
    const signed = (n) => (typeof n === 'number' ? `${n < 0 ? '−' : n > 0 ? '+' : ''}${num(Math.abs(n))}` : num(n));
    const share = (n) => `${n < 0 ? '−' : '+'}${T('%{0}', num(Math.abs(n) * 100, 1))}`;
    const tone = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
    const big = (n) => `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')}`;
    const PLUS = {
      add_political_power: [T('Politik Güç'), signed], add_stability: [T('İstikrar'), share], add_war_support: [T('Savaş Desteği'), share],
      add_manpower: [T('İnsan Gücü'), big], add_command_power: [T('Komuta gücü'), signed], army_experience: [T('Kara Tecrübesi'), signed],
      navy_experience: [T('Deniz Tecrübesi'), signed], air_experience: [T('Hava Tecrübesi'), signed], add_research_slot: [T('Araştırma Slotu'), signed],
      add_threat: [T('Dünya gerginliği'), signed], add_extra_state_shared_building_slots: [T('Yapı alanı'), signed],
      set_political_power: [T('Politik Güç'), num], set_stability: [T('İstikrar'), n => T('%{0}', num(n * 100, 1))], set_war_support: [T('Savaş Desteği'), n => T('%{0}', num(n * 100, 1))],
      set_research_slots: [T('Araştırma Slotu'), num],
    };
    const constant = (v, c) => { const n = number(v); const x = typeof n === 'function' ? (W ? n(c || self()) : null) : n; return x === null ? v : x; };
    const nameOf = (v, c) => { if (isList(v)) return '?'; const s = scopeKey(v); if (!s) return v; const x = c ? s(c) : isTag(v) ? v : undefined; return x === undefined || x === null ? v : scopeName(x); };
    const line = (t, kind = '', kids) => (kids ? { t, tone: kind, kids } : { t, tone: kind });

    const MODIFIER_NAMES = {
      political_power_gain: T('Günlük Politik Güç'), political_power_factor: T('Politik Güç kazancı'), stability_factor: T('İstikrar'), stability_weekly: T('Haftalık istikrar'),
      war_support_factor: T('Savaş Desteği'), war_support_weekly: T('Haftalık savaş desteği'), conscription: T('Askere alınabilir nüfus'), conscription_factor: T('Askere alma çarpanı'),
      production_speed_buildings_factor: T('İnşaat hızı'), industrial_capacity_factory: T('Fabrika üretimi'), industrial_capacity_dockyard: T('Tersane üretimi'),
      consumer_goods_factor: T('Tüketim malları'), consumer_goods_expected_value: T('Tüketim malları'), min_export: T('Pazara çıkan kaynak'), global_building_slots_factor: T('Yapı alanı'), political_advisor_cost_factor: T('Siyasi danışman bedeli'), power_balance_daily: T('Günlük güç dengesi'), power_balance_weekly: T('Haftalık güç dengesi'), research_speed_factor: T('Araştırma hızı'), army_attack_factor: T('Ordu saldırısı'), army_defence_factor: T('Ordu savunması'),
      army_core_attack_factor: T('Kendi topraklarında saldırı'), army_core_defence_factor: T('Kendi topraklarında savunma'), army_morale_factor: T('Moral'), army_org_factor: T('Organizasyon'),
      training_time_factor: T('Eğitim süresi'), monthly_population: T('Aylık nüfus artışı'), command_power_gain: T('Günlük komuta gücü'), command_power_gain_mult: T('Komuta gücü kazancı'),
      production_factory_max_efficiency_factor: T('Üretim verimliliği üst sınırı'), local_resources_factor: T('Kaynak kazancı'), justify_war_goal_time: T('Savaş gerekçesi süresi'),
      ai_focus_defense_factor: '', experience_gain_army_factor: T('Kara tecrübesi kazancı'), army_speed_factor: T('Ordu hızı'), dig_in_speed_factor: T('Siper kazma hızı'),
    };
    // Some numbers are better when they fall.
    const LOWER = /consumer_goods|_time|cost|justify|attrition|penalty/, NEUTRAL = /_drift$|^power_balance_|^min_export$/;
    function describeModifiers(body) {
      const out = [];
      for (const e of body || []) {
        if (isList(e.v)) continue;
        const n = Number(e.v);
        if (!Number.isFinite(n)) continue;
        const name = MODIFIER_NAMES[e.k] !== undefined ? MODIFIER_NAMES[e.k] : plain(text(`MODIFIER_${e.k.toUpperCase()}`) || text(e.k))
          || (/^production_speed_\w+_factor$/.test(e.k) && BUILDING_KEYS.has(e.k.slice(17, -7)) ? T('{0} yapım hızı', buildingName(e.k.slice(17, -7))) : /_drift$/.test(e.k) ? T('Günlük {0} desteği', ideologyName(e.k.slice(0, -6))) : e.k.replace(/_/g, ' '));
        if (!name) continue;
        const flat = /_gain$|_drift$|^max_|_slot|_range$/.test(e.k) || Math.abs(n) >= 5;
        out.push(line(`${name}: ${flat ? signed(n) : share(n)}`, NEUTRAL.test(e.k) ? '' : tone(LOWER.test(e.k) ? -n : n)));
      }
      return out;
    }
    const describeTraits = (traits) => (traits || []).map(t => line(text(t) || t, '', play.traits[t] === undefined ? undefined : describeModifiers(parse(play.traits[t]))));
    const describeResearch = (ast) => all(ast, 'research_bonus').flatMap(e => numbers(e.v)).map(([k, n]) => line(`${T('Araştırma')}, ${text(k) || k.replace(/_/g, ' ')}: ${share(n)}`, tone(n)));
    const describeIdea = (id) => { const i = ideaOf(id); return i ? [...describeTraits(i.traits), ...all(i.ast, 'modifier').flatMap(e => describeModifiers(e.v)), ...describeResearch(i.ast)] : []; };
    const ideaLine = (label, id, kind) => { const kids = describeIdea(id); return line(`${label}: ${ideaName(id)}`, kind, kids.length ? kids : undefined); };
    const listNames = {
      every_: { state: T('Uyan her eyalet'), country: T('Uyan her ülke') }, random_: { state: T('Rastgele bir eyalet'), country: T('Rastgele bir ülke') },
      any_: { state: T('Herhangi bir eyalet'), country: T('Herhangi bir ülke') }, all_: { state: T('Bütün eyaletler'), country: T('Bütün ülkeler') },
    };
    const listName = (start, key) => listNames[start][/state$/.test(key) ? 'state' : 'country'];
    const EXPLAIN = {
      add_ideas: v => words(v).map(id => ideaLine(T('Milli Ruh'), id, 'good')), remove_ideas: v => words(v).map(id => line(`${T('Milli Ruh Kaldır')}: ${ideaName(id)}`, '')),
      swap_ideas: v => [ideaLine(T('{0} yerine', ideaName(get(v, 'remove_idea', ''))), get(v, 'add_idea', ''), '')],
      add_timed_idea: v => [ideaLine(T('{0} gün süreyle', get(v, 'days', '?')), get(v, 'idea', ''), 'good')],
      country_event: v => [explainEvent(v)], news_event: v => [explainEvent(v)], state_event: v => [explainEvent(v)],
      add_popularity: v => { const n = constant(get(v, 'popularity', '0')); return [line(`${T('{0} desteği', ideologyName(groupOf(get(v, 'ideology', ''))))}: ${typeof n === 'number' ? share(n) : n}`, '')]; },
      set_politics: v => (get(v, 'ruling_party') ? [line(T('Yönetim: {0}', ideologyName(groupOf(get(v, 'ruling_party')))), '')] : []),
      set_popularities: v => [line(T('Parti desteği: {0}', v.filter(e => e.k).map(e => `${ideologyName(groupOf(e.k))} ${T('%{0}', e.v)}`).join(', ')), '')],
      add_building_construction: v => [line(`${buildingName(get(v, 'type', ''))}: ${signed(Number(constant(get(v, 'level', '1'))) || 0)}`, 'good')],
      add_offsite_building: v => [line(`${T('Harita dışı')} ${buildingName(get(v, 'type', ''))}: ${signed(Number(get(v, 'level', '1')) || 0)}`, 'good')],
      remove_building: v => [line(`${buildingName(get(v, 'type', ''))}: -${get(v, 'level', '1')}`, 'bad')],
      set_country_flag: () => [], clr_country_flag: () => [], set_global_flag: () => [], clr_global_flag: () => [], modify_country_flag: () => [], modify_global_flag: () => [], set_state_flag: () => [],
      hidden_effect: () => [], log: () => [], custom_effect_tooltip: (v, c) => { const k = isList(v) ? get(v, 'localization_key', '') : v; const s = text(k, c) || k; return s.trim() ? s.split('\n').map(x => line(x)) : []; }, effect_tooltip: (v, c) => describe(v, c),
      declare_war_on: (v, c) => [line(T('Savaş ilanı: {0}', nameOf(get(v, 'target', ''), c)), 'bad')], create_wargoal: (v, c) => [line(T('Savaş gerekçesi: {0}', nameOf(get(v, 'target', ''), c)), 'good')],
      annex_country: (v, c) => [line(T('İlhak: {0}', nameOf(get(v, 'target', ''), c)), 'good')], puppet: (v, c) => [line(T('Kukla olur: {0}', nameOf(isList(v) ? get(v, 'target', '') : v, c)), 'good')],
      transfer_state: (v, c) => [line(T('Eyalet alınır: {0}', nameOf(v, c)), 'good')], add_state_core: (v, c) => [line(T('Ulusal toprak olur: {0}', nameOf(v, c)), 'good')],
      create_faction: v => [line(T('İttifak kurulur: {0}', text(isList(v) ? get(v, 'name', '') : v) || (isList(v) ? get(v, 'name', '') : v)), 'good')], add_to_faction: (v, c) => [line(T('İttifaka katılır: {0}', nameOf(v, c)), 'good')], leave_faction: () => [line(T('İttifaktan ayrılır'))],
      white_peace: (v, c) => [line(T('Barış: {0}', nameOf(isList(v) ? get(v, 'tag', '') : v, c)))], release: (v, c) => [line(T('Bağımsız olur: {0}', nameOf(v, c)))],
      create_country_leader: v => [line(T('Yeni lider: {0}', text(get(v, 'name', '')) || get(v, 'name', '')))], promote_character: v => { const id = isList(v) ? get(v, 'character', '') : v; return [line(T('Yeni lider: {0}', text(get(parse(play.characters[id] || ''), 'name', id)) || id))]; },
      complete_national_focus: v => [line(T('Odak hemen biter: {0}', focusName(isList(v) ? get(v, 'focus', '') : v)), 'good')], unlock_national_focus: v => [line(T('Odak açılır: {0}', focusName(v)), 'good')],
      set_technology: v => v.filter(e => e.k && e.k !== 'popup').map(e => line(T('Teknoloji: {0}', text(e.k) || e.k), 'good')),
      add_tech_bonus: v => [line(`${T('Araştırma')}: ${text(get(v, 'name', '')) || words(get(v, 'category', '')).join(', ')} ${find(v, 'bonus') ? share(Number(get(v, 'bonus', '0'))) : ''} ×${get(v, 'uses', '1')}`, 'good')],
      add_resource: v => { const n = constant(get(v, 'amount', '0')); return [line(`${resourceName(get(v, 'type', ''))}: ${signed(typeof n === 'number' ? n : 0)}`, typeof n === 'number' ? tone(n) : '')]; },
      activate_advisor: (v, c) => { const i = advisor(v, c || self()), id = isList(v) ? get(v, 'character', '') : v; return [line(T('Göreve gelir: {0}', i ? ideaName(i.id) : text(id) || id), 'good', i ? describeIdea(i.id) : undefined)]; },
      deactivate_advisor: (v, c) => { const i = advisor(v, c || self()), id = isList(v) ? get(v, 'character', '') : v; return [line(T('Görevden ayrılır: {0}', i ? ideaName(i.id) : text(id) || id))]; },
      add_advisor_role: v => { const role = get(v, 'advisor', []), slot = get(role, 'slot', ''); return [line(T('{0} artık danışman olabilir: {1}', personName(get(v, 'character', '')), seatName(slot)), 'good', describeTraits(words(get(role, 'traits', []))))]; },
      remove_advisor_role: v => [line(T('{0} artık danışman olamaz', personName(get(v, 'character', ''))))],
      set_power_balance: v => [line(T('Güç dengesi başlar: {0}', text(get(v, 'id', '')) || get(v, 'id', '')))], remove_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return [line(T('Güç dengesi biter: {0}', text(id) || id))]; },
      add_power_balance_value: v => { const n = constant(get(v, 'value', '0')), id = get(v, 'id', ''), b = country(tag).bop[id] || {}, d = bops.get(id) || {}, side = get(v, 'tooltip_side', n < 0 ? b.l || d.left : b.r || d.right) || id; return [line(`${text(side) || side}: ${typeof n === 'number' ? share(Math.abs(n)) : n}`)]; },
      add_equipment_to_stockpile: v => { const n = Number(get(v, 'amount', '0')); return [line(`${T('Teçhizat')}: ${big(n)} ${gearName(get(v, 'type', ''))}`, tone(n))]; },
      send_equipment: (v, c) => [line(`${nameOf(get(v, 'target', ''), c)}: ${get(v, 'amount', '')} ${gearName(get(v, 'type', get(v, 'equipment', '')))}`)],
      add_equipment_production: v => [line(T('Üretim hattı: {0}', gearName(get(get(v, 'equipment', []), 'type', ''))), 'good')],
      create_equipment_variant: v => [line(T('Yeni tasarım: {0}', plain(text(get(v, 'name', '')) || get(v, 'name', ''))), 'good')],
      division_template: v => [line(T('Yeni tümen şablonu: {0}', get(v, 'name', '')), 'good')],
      create_unit: v => { const m = /division_template\s*=\s*\\?"([^"\\]+)/.exec(get(v, 'division', '')); return [line(T('Yeni birlik: {0}', `${m ? m[1] : ''}${Number(get(v, 'count', '1')) > 1 ? ` ×${get(v, 'count')}` : ''}`), 'good')]; },
      load_oob: () => [line(T('Yeni birlikler gelir'), 'good')],
      add_opinion_modifier: (v, c) => [line(T('{0} ile ilişki: {1}', nameOf(get(v, 'target', ''), c), text(get(v, 'modifier', '')) || get(v, 'modifier', '')))],
      add_named_threat: v => [line(`${T('Dünya gerginliği')}: ${signed(Number(get(v, 'threat', '0')))}`, 'bad')], set_cosmetic_tag: v => [line(T('Yeni ülke adı: {0}', text(`${v}_${W ? country(tag).gov : ''}`) || text(v) || v))],
      random: (v, c) => [line(T('%{0} ihtimalle:', get(v, 'chance', '100')), '', describe(without(v, 'chance'), c))],
      random_list: (v, c) => { const items = v.filter(e => isList(e.v) && e.k), sum = items.reduce((s, e) => s + (Number(e.k) || 0), 0) || 1; return items.map(e => { const kids = describe(without(e.v, 'modifier'), c); return line(T('%{0} ihtimalle:', num((Number(e.k) || 0) / sum * 100, 0)), '', kids.length ? kids : [line(T('Bir şey olmaz'))]); }); },
      activate_decision: v => [line(T('Karar: {0}', text(v) || v))], activate_mission: v => [line(T('Görev: {0}', text(v) || v))], unlock_decision_tooltip: v => [line(T('Yeni karar açılır: {0}', text(isList(v) ? get(v, 'decision', '') : v) || v))], unlock_decision_category_tooltip: v => [line(T('Yeni kararlar açılır: {0}', text(v) || v))],
      show_ideas_tooltip: v => words(v).map(id => ideaLine(T('Milli Ruh'), id, '')), set_temp_variable: () => [], mark_focus_tree_layout_dirty: () => [], save_event_target_as: () => [], recruit_character: () => [],
    };
    function explainEvent(v) {
      const id = isList(v) ? get(v, 'id', '') : v, d = isList(v) ? get(v, 'days') : undefined, h = isList(v) ? get(v, 'hours') : undefined;
      return line(`Event: ${eventName(id)}${d ? ` (${T('{0} gün sonra', d)})` : h ? ` (${T('{0} saat sonra', h)})` : ''}`, events.has(id) ? '' : 'bad');
    }

    const UNREADABLE = /\bNaN\b|\bundefined\b|\[object /;  // the code is not what the game expects: show the code itself

    // A script as lines a person can read: [{ t, tone, kids }]
    function describe(ast, c) {
      const out = [];
      if (isList(ast)) for (const e of ast) {
        const size = out.length;
        let readable = true;
        try { nested(() => describeOne(e, c, out)); } catch (_) { readable = false; }
        if (!readable || out.slice(size).some(l => UNREADABLE.test(l.t))) { out.length = size; out.push({ t: source(e), tone: '', raw: true }); }
      }
      return out;
    }
    function describeOne(e, c, out) {
      const { k, v } = e;
      if (!k || k === 'limit' || k === 'tooltip') return;
      if (PLUS[k]) { const n = constant(v, c); out.push(line(`${PLUS[k][0]}: ${typeof n === 'number' ? PLUS[k][1](n) : num(n)}`, k.startsWith('set_') ? '' : k === 'add_threat' ? tone(-n) : tone(n))); return; }
      if (EXPLAIN[k]) { out.push(...EXPLAIN[k](v, c)); return; }
      if (!isList(v)) {
        if (play.effects[k] !== undefined) { if (v !== 'no') out.push(...describe(parse(play.effects[k]), c)); }
        else if (!/variable$/.test(k) && !SILENT.has(k)) out.push({ t: source(e), tone: '', raw: true });
        return;
      }
      if (k === 'if' || k === 'else_if' || k === 'else') {
        const kids = describe(without(v, 'limit', 'else', 'else_if'), c), limit = get(v, 'limit', []);
        if (kids.length) out.push(line(k === 'else' ? T('Yoksa:') : T('Şu koşulla: {0}', limit.map(x => explain(x, c)).join(', ') || '-'), '', kids));
        for (const x of v) if (x.k === 'else' || x.k === 'else_if') out.push(...describe([x], c));
        return;
      }
      const list = listKey(k, ['every_', 'random_']), to = scopeKey(k);
      if (list || to) {
        const s = to && c ? to(c) : undefined;
        const inside = s !== undefined && s !== null && (typeof s === 'string' || stateOf(s)) ? into(c, s) : null;
        const kids = describe(v, inside || c);
        if (kids.length) out.push(line(`${list ? listName(list[0], k) : inside ? scopeName(s) : /^\d+$/.test(k) ? stateName(Number(k)) : isTag(k) ? countryName(k) : k}:`, '', kids));
        return;
      }
      if (/variable$|_flag$/.test(k) || SILENT.has(k)) return;
      out.push({ t: source(e), tone: '', raw: true });
    }

    const YES_NO = {
      has_war: [T('Savaşta'), T('Savaşta değil')], is_in_faction: [T('İttifakta'), T('İttifakta değil')], is_faction_leader: [T('İttifak lideri'), T('İttifak lideri değil')],
      is_subject: [T('Bağımlı ülke'), T('Bağımsız ülke')], is_puppet: [T('Bağımlı ülke'), T('Bağımsız ülke')], is_ai: [T('Yapay zeka yönetiyor'), T('Oyuncu yönetiyor')], exists: [T('Ülke var'), T('Ülke yok')],
      always: [T('Her zaman'), T('Hiçbir zaman')], has_capitulated: [T('Teslim olmuş'), T('Teslim olmamış')], is_historical_focus_on: [T('Tarihi odaklar açık'), T('Tarihi odaklar kapalı')], has_civil_war: [T('İç savaş var'), T('İç savaş yok')], is_major: [T('Büyük güç'), T('Büyük güç değil')],
    };
    const LEVEL = {
      has_stability: [T('İstikrar'), 100], has_war_support: [T('Savaş Desteği'), 100], threat: [T('Dünya gerginliği'), 100], has_political_power: [T('Politik Güç'), 1], has_manpower: [T('İnsan Gücü'), 1],
      num_of_factories: [T('Fabrika sayısı'), 1], num_of_civilian_factories: [T('Sivil fabrika'), 1], num_of_military_factories: [T('Askeri fabrika'), 1], num_of_naval_factories: [T('Tersane'), 1],
      amount_research_slots: [T('Araştırma Slotu'), 1], has_army_experience: [T('Kara Tecrübesi'), 1], has_navy_experience: [T('Deniz Tecrübesi'), 1], has_air_experience: [T('Hava Tecrübesi'), 1], command_power: [T('Komuta gücü'), 1],
    };
    const SIGN = { '>': '>', '<': '<', '>=': '≥', '<=': '≤', '=': '=', '!=': '≠' };
    const showDate = (d) => (options.date ? options.date(...dateOf(d)) : dateOf(d).join('.'));
    const SAY = {
      date: (v, c, op) => (op === '<' || op === '<=' ? T('{0} öncesi', showDate(dayOf(v))) : T('{0} sonrası', showDate(dayOf(v)))),
      has_completed_focus: v => T('Biten odak: {0}', plain(focusName(v))), has_government: (v, c) => T('Yönetim: {0}', scopeKey(v) ? nameOf(v, c) : ideologyName(groupOf(v))), has_idea: v => `${T('Milli Ruh')}: ${words(v).map(ideaName).join(', ')}`,
      has_war_with: (v, c) => T('Savaştığı ülke: {0}', nameOf(v, c)), is_in_faction_with: (v, c) => T('Aynı ittifakta: {0}', nameOf(v, c)), country_exists: (v, c) => T('Ülke var: {0}', nameOf(v, c)), is_subject_of: (v, c) => T('Bağlı olduğu ülke: {0}', nameOf(v, c)), is_puppet_of: (v, c) => T('Bağlı olduğu ülke: {0}', nameOf(v, c)),
      tag: (v, c) => T('Ülke: {0}', nameOf(v, c)), original_tag: (v, c) => T('Ülke: {0}', nameOf(v, c)), owns_state: (v, c) => T('Sahip olduğu eyalet: {0}', nameOf(v, c)), controls_state: (v, c) => T('Kontrol ettiği eyalet: {0}', nameOf(v, c)), has_full_control_of_state: (v, c) => T('Kontrol ettiği eyalet: {0}', nameOf(v, c)),
      has_country_flag: v => `flag ${isList(v) ? get(v, 'flag', '') : v}`, has_global_flag: v => `global flag ${isList(v) ? get(v, 'flag', '') : v}`, has_tech: v => T('Teknoloji: {0}', words(v).map(x => text(x) || x).join(', ')), has_dlc: v => `DLC: ${v}`,
      has_country_leader: v => T('Lider: {0}', isList(v) ? words([v.find(e => ['name', 'character', 'ideology'].includes(e.k)) || { v: '?' }])[0] : v), custom_trigger_tooltip: (v, c) => text(get(v, 'tooltip', ''), c) || get(v, 'tooltip', ''),
      power_balance_value: v => `${text(get(v, 'id', '')) || get(v, 'id', '')} ${SIGN[(find(v, 'value') || {}).op] || ''} ${T('%{0}', num(Number(get(v, 'value', '0')) * 100, 0))}`,
      is_power_balance_in_range: v => `${text(get(v, 'id', '')) || get(v, 'id', '')} ${SIGN[(find(v, 'range') || {}).op] || ''} ${text(get(v, 'range', '')) || get(v, 'range', '')}`, has_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return text(id) || id; },
      has_equipment: (v, c) => `${T('Stok')}: ${(v || []).filter(e => e.k).map(e => `${gearName(e.k)} ${SIGN[e.op] || e.op} ${e.v}`).join(', ')}`,
      has_army_size: v => `${T('Tümen')} ${SIGN[(find(v, 'size') || {}).op] || ''} ${get(v, 'size', '')}`, num_divisions: (v, c, op) => `${T('Tümen')} ${SIGN[op] || op} ${v}`,
      not_already_hired_except_as: () => T('Başka bir görevi yok'), num_of_available_civilian_factories: (v, c, op) => `${T('Boş sivil fabrika')} ${SIGN[op] || op} ${v}`,
      has_opinion: (v, c) => T('{0} ile ilişki: {1}', nameOf(get(v, 'target', ''), c), `${SIGN[(find(v, 'value') || {}).op] || ''} ${get(v, 'value', '')}`), has_decision: v => T('Karar: {0}', text(v) || v),
    };
    // One condition in words.
    function explain(e, c) {
      try { const t = explained(e, c); return UNREADABLE.test(t) ? source(e) : t; } catch (_) { return source(e); }
    }
    function explained(e, c) {
      const { k, v, op } = e;
      if (k === 'check_variable' && isList(v)) {
        const named2 = (x) => String(x).replace(/\^num$/, ` (${T('adet')})`), whole = get(v, 'var'), tests = whole === undefined ? v.filter(x => x.k && x.k !== 'tooltip') : [{ k: whole, op: SIGN[get(v, 'compare')] ? get(v, 'compare') : '>=', v: get(v, 'value', '0') }];
        return tests.map(x => { const n = constant(x.v, c); return `${text(x.k) || named2(x.k)} ${SIGN[x.op] || x.op} ${typeof n === 'number' ? num(n) : named2(x.v)}`; }).join(', ');
      }
      if (YES_NO[k]) return YES_NO[k][v === 'no' ? 1 : 0];
      if (LEVEL[k]) { const n = constant(v, c); return `${LEVEL[k][0]} ${SIGN[op] || op} ${typeof n === 'number' ? (LEVEL[k][1] === 100 ? T('%{0}', num(n * 100, 1)) : num(n)) : num(n)}`; }
      if (SAY[k]) return SAY[k](v, c, op);
      if (ideologies.includes(k)) return `${T('{0} desteği', ideologyName(k))} ${SIGN[op] || op} ${T('%{0}', num(Number(v) * 100, 1))}`;
      if (BUILDING_KEYS.has(k) && !isList(v)) return `${buildingName(k)} ${SIGN[op] || op} ${v}`;
      if (k === 'NOT') return T('Değil: {0}', v.map(x => explain(x, c)).join(', '));
      if (k === 'OR') return v.map(x => explain(x, c)).join(T(' VEYA '));
      if (k === 'AND') return v.map(x => explain(x, c)).join(', ');
      if (isList(v) && scopeKey(k)) return `${nameOf(k, c)}: ${v.map(x => explain(x, c)).join(', ')}`;
      if (play.triggers[k] !== undefined) return text(k) || k.replace(/_/g, ' ');
      return source(e);
    }
    // Conditions with their answer now: [{ t, ok, kids, id }]; `id` names an answer the player can give.
    function judge(ast, c = self()) {
      const out = [];
      for (const e of ast || []) {
        if (!e.k || e.k === 'tooltip') continue;
        const { k, v } = e, ok = condition(e)(c);
        const group = { OR: T('En az biri:'), AND: T('Hepsi:'), NOT: T('Hiçbiri olmamalı:'), hidden_trigger: '' }[k];
        if (k === 'hidden_trigger') continue;
        if (k === 'if' && isList(v)) {
          const arm = armsOf(v).find(a => conditions(a.limit)(c) !== false);
          if (arm && arm.limit.length) out.push({ t: T('Şu koşulla: {0}', arm.limit.map(x => explain(x, c)).join(', ')), ok, kids: judge(conditions(arm.limit)(c) === null ? arm.limit : arm.body, c) });
          else if (arm) out.push(...judge(arm.body, c));
          continue;
        }
        if (group && isList(v)) {
          if (k === 'NOT' && v.length === 1 && !isList(v[0].v)) { out.push({ t: T('Değil: {0}', explain(v[0], c)), ok, id: unknown.has(`${c.s}|${source(v[0])}`) || `${c.s}|${source(v[0])}` in W.as ? `${c.s}|${source(v[0])}` : undefined, flip: true }); continue; }
          out.push({ t: group, ok, kids: judge(v, c), none: k === 'NOT' });
          continue;
        }
        const to = isList(v) && !TRIGGERS[k] && scopeKey(k), s = to ? to(c) : undefined;
        if (to && s !== undefined && s !== null && (typeof s === 'string' || stateOf(s))) { out.push({ t: `${scopeName(s)}:`, ok, kids: judge(v, into(c, s)) }); continue; }
        const list = isList(v) && listKey(k, ['any_', 'all_']);
        if (list) { out.push({ t: `${listName(list[0], k)}: ${v.map(x => explain(x, c)).join(', ')}`, ok }); continue; }
        const id = `${c.s}|${source(e)}`;
        out.push({ t: explain(e, c), ok, id: ok === null || id in W.as ? id : undefined });
      }
      return out;
    }

    /* ----- what the page uses */

    const portrait = (id) => { const p = get(parse(play.characters[id] || ''), 'portraits', []), set = [get(p, 'civilian', []), get(p, 'army', []), get(p, 'navy', [])]; for (const s of set) for (const size of ['small', 'large']) { const x = get(s, size); if (x) return x; } return ''; };
    function jobView(i) {
      const s = jobState(i);
      return {
        id: i.id, name: ideaName(i.id), desc: text(`${i.id}_desc`), cost: jobCost(i), state: s, law: i.law, person: i.person, picture: get(i.ast, 'picture', i.id), portrait: i.person ? portrait(i.person) : '', until: country(tag).ideas[i.id] || 0,
        traits: i.traits.map(t => text(t) || t), lines: describeIdea(i.id), removal: i.removal, fixed: i.law || i.stays || i.removal < 0,
      };
    }
    function resourceList(all = resourcesOf(tag)) {
      const c = country(tag), free = supplies();
      for (const w of lineWork(c)) for (const r in w.g.res) free[r] = (free[r] || 0) - w.g.res[r] * w.n;
      return [...new Set([...resourceNames, ...Object.keys(all), ...Object.keys(free)])].map(id => ({ id, name: resourceName(id), n: all[id] || 0, free: free[id] || 0, imports: c.imp[id] || 0, more: spareFactories(tag) > 0 && (c.imp[id] || 0) * PER_TRADE < market(id) }));
    }
    // How long a building takes with the factories that are free; null when there are none.
    const buildDays = (b, id) => { const n = Math.min(PER_PROJECT, spareFactories(tag)); return n > 0 ? Math.ceil(buildCost(b, id) / (n * buildSpeed(b, id))) : null; };
    const priceOf = (g) => Object.entries(g.res).map(([r, n]) => ({ name: resourceName(r), n }));
    const api = {
      tag, focuses, byId, decisions, log, unknown, missing, problems, ideologies, statesKnown,
      get world() { return W; },
      reset, save, load, day, status, statuses, begin, abandon, chooseFocus,
      takeStops() { const s = stops; stops = []; return s; },
      complete(id) { finish(byId.get(id), 'done'); },
      answer(i) { if (W.ask.length && i < eventOf(W.ask[0].id).options.length) choose(W.ask.shift(), i); },
      get pending() { return W.ask.length ? eventView(W.ask[0]) : null; },
      fireEvent(id) { fire({ id, to: tag, from: tag }); return events.has(id); },
      run(script, scope = tag) { effects(parse(script))(new Ctx(scope, tag, tag, null)); },
      test(script, scope = tag) { return conditions(parse(script))(new Ctx(scope, tag, tag, null)); },
      assume(id, value) { if (value === null) delete W.as[id]; else W.as[id] = value; unknown.delete(id); usable = null; allowedJobs = null; findHidden(); },
      get assumptions() { return W.as; },
      explainAssumption(id) { const bar = id.indexOf('|'), s = id.slice(0, bar), scope = /^\d+$/.test(s) ? Number(s) : s; return { scope: scopeName(scope), t: explain(parse(id.slice(bar + 1))[0] || { k: '', v: '' }, new Ctx(scope, tag, tag, null)) }; },
      view() {
        const c = country(tag), pp = politicalPower(tag);
        return {
          day: W.day, date: dateOf(W.day), pp: c.pp, power: pp, stability: stability(tag), warSupport: warSupport(tag), manpower: manpower(tag), xp: c.xp, command: c.cp, slots: c.slots,
          factories: factoriesOf(tag), gov: c.gov, pop: c.pop, leader: leaderOf(tag), name: countryName(tag), wars: c.wars, faction: c.fac, lord: c.lord, threat: W.threat,
          idle: { civ: W.auto.build || W.ai ? 0 : Math.max(0, spareFactories(tag) - c.que.length * PER_PROJECT), lab: techs.size && !W.auto.tech && !W.ai ? c.slots - c.lab.reduce((n, l) => n + (l.t ? 1 : 0), 0) : 0 },
          ideas: Object.keys(c.ideas).map(id => { const i = ideaOf(id); return { id, until: c.ideas[id], job: Boolean(i && i.job), cat: i ? i.cat : '', picture: i ? get(i.ast, 'picture', id) : id }; }).filter(x => !/^hidden/.test(x.cat)),
          focus: W.focus, flags: c.fl, globals: W.gf, variables: Object.fromEntries(Object.entries({ ...c.v, ...Object.fromEntries(Object.entries(W.gv).map(([k, x]) => [`global.${k}`, x])) }).map(([k, x]) => (isList(x) ? [k.slice(0, -1), `[${x.join(', ')}]`] : [k, x]))), states: ownedBy(tag).length,
        };
      },
      decisionList() {
        const out = [];
        for (const d of usableDecisions()) {
          const s = decisionState(d);
          if (s === 'hidden' || s === 'waiting') continue;
          const c = at(d);
          out.push({ id: d.id, state: s, cat: d.cat, name: decisionName(d), desc: fill(loc[`${d.key}_desc`] || '', c), cost: d.pays ? null : valueOf(d.cost, c) || 0, costText: d.costText ? text(d.costText, c) : '', icon: d.icon, until: W.dec[d.id] ?? W.mis[d.id], good: d.good, mission: isMission(d), lasts: d.lasts === null ? null : valueOf(d.lasts, c) });
        }
        return out;
      },
      decisionDetails(id) { const d = decisions.get(id), c = at(d); return { needs: judge(get(d.ast, 'available', []), c), effects: describe(get(d.ast, 'complete_effect', []), c), after: describe(get(d.ast, 'remove_effect', []), c), fail: describe(get(d.ast, 'timeout_effect', []), c), modifiers: all(d.ast, 'modifier').flatMap(e => describeModifiers(e.v)) }; },
      // The government: every group of places with who holds them. `offers` lists who could take one.
      government() {
        const c = country(tag), groups = new Map();
        for (const s of seats.values()) {
          if (s.hidden) continue;
          const held = heldIn(c, s.id).map(id => jobView(ideaOf(id)));
          if (!held.length && !candidates(s.id).length) continue;
          (groups.get(s.group) || groups.set(s.group, []).get(s.group)).push({ id: s.id, name: seatName(s.id), n: Math.max(s.n, held.length), held });
        }
        return [...groups].map(([id, list]) => ({ id, name: seatName(id), seats: list }));
      },
      offers(cat) {
        const order = { held: 0, open: 1, unsure: 1, poor: 2, blocked: 3 };
        return candidates(cat).map(jobView).filter(i => i.state !== 'hidden').sort((a, b) => (order[a.state] - order[b.state]) || a.cost - b.cost);
      },
      jobNeeds: (id) => { const i = ideaOf(id); return i && i.job ? about(i, x => judge(get(i.ast, 'available', []), x), self()) : []; },
      appoint, dismiss,
      economy() {
        const c = country(tag), f = factoriesOf(tag), goods = consumerGoods(tag), spare = spareFactories(tag), exported = clamp(mod(tag, 'min_export'), 0, 1);
        let left = spare;
        const all = resourcesOf(tag);
        return {
          ...f, goods, spare, busy: Math.min(spare, c.que.length * PER_PROJECT), auto: Boolean(W.auto.build), exported,
          queue: c.que.map((q, i) => {
            const n = Math.min(left, PER_PROJECT), cost = buildCost(q.b, q.s), rate = n * buildSpeed(q.b, q.s);
            left -= n;
            return { i, b: q.b, name: buildingName(q.b), state: stateName(q.s), n: q.n, share: clamp(q.p / cost, 0, 1), factories: n, days: rate ? Math.ceil((cost - q.p) / rate) : null };
          }),
          trade: imports(c),
          resources: resourceList(all),
          speed: 1 + mod(tag, 'production_speed_buildings_factor'),
        };
      },
      buildings: () => [...yards].map(([id, y]) => ({ id, name: buildingName(id), cost: y.cost })),
      sites: (b) => ownedBy(tag).map(id => ({ id, name: stateName(id), room: room(b, id), level: stateOf(id).b[b] || 0, days: buildDays(b, id) })).filter(s => s.room > 0).sort((a, b2) => a.days - b2.days || b2.room - a.room),
      order, unorder(i) { country(tag).que.splice(i, 1); }, hurry(i) { const { que } = country(tag); if (que[i]) que.unshift(...que.splice(i, 1)); },
      setAuto(what, on) { W.auto[what] = on; country(tag).planned = ''; if (!on) return; if (what === 'arms' && gear.size) planMaking(); if (what === 'army' && armyKnown) planArmy(); if (what === 'build') planBuilding(); if (what === 'tech' && techs.size) planResearch(); if (what === 'gov') govern(); },
      hasGear: gear.size > 0, hasArmy: armyKnown, perTrade: PER_TRADE, trade,
      production() {
        const c = country(tag), f = factoriesOf(tag), work = lineWork(c);
        return {
          mil: f.mil, nav: f.nav, busy: { mil: Math.min(f.mil, busyLines('mil')), nav: Math.min(f.nav, busyLines('nav')) }, top: topEfficiency(), auto: Boolean(W.auto.arms),
          lines: c.lines.map((l, i) => { const w = work[i]; return { i, id: l.e, name: gearName(l.e), kind: w.g.kind, want: l.n, n: w.n, efficiency: w.g.kind === 'nav' ? null : l.f, share: clamp(l.p / w.g.cost, 0, 1), weekly: w.ic * 7 / w.g.cost, days: w.ic ? (w.g.cost - l.p) / w.ic : null, lack: Object.entries(w.lack).map(([r, n]) => ({ name: resourceName(r), n })), penalty: w.penalty, res: priceOf(w.g) }; }),
          resources: resourceList(),
          stock: Object.keys(c.stock).map(id => ({ id, name: gearName(id), n: c.stock[id], kind: (gearOf(id) || {}).kind || 'mil' })).sort((a, b) => b.n - a.n),
        };
      },
      gearOffers: () => { const made = new Set(country(tag).lines.map(l => l.e)); return makeable().filter(g => !made.has(g.id)).map(g => ({ id: g.id, name: gearName(g.id), of: gearName(g.of), kind: g.kind, year: g.year, cost: g.cost, res: priceOf(g) })).sort((a, b) => a.kind.localeCompare(b.kind) || a.of.localeCompare(b.of) || b.year - a.year); },
      makeLine(id) { const g = gearOf(id); return Boolean(g) && makeLine(id, clamp(factoriesOf(tag)[g.kind] - busyLines(g.kind), 0, 5)); },
      sizeLine(i, step) { const l = country(tag).lines[i]; if (!l) return false; const { kind } = gearOf(l.e); return step > 0 && busyLines(kind) >= factoriesOf(tag)[kind] ? false : sizeLine(i, l.n + step); },
      dropLine(i) { country(tag).lines.splice(i, 1); worked = null; },
      army() {
        const c = country(tag), free = manpower(tag);
        return {
          divisions: divisions(c), manpower: free, auto: Boolean(W.auto.army), names: Object.fromEntries(Object.keys(c.tpl).map(k => [k, c.div[k] || 0])), others: Object.entries(c.div).filter(([k]) => !c.tpl[k]).map(([name, n]) => ({ name, n })),
          templates: Object.keys(c.tpl).map((name) => {
            const need = needOf(name), t = c.tpl[name], say = (list) => Object.entries(list).map(([id, n]) => `${n} ${plain(text(id)) || id.replace(/_/g, ' ')}`).join(', ');
            return { name, n: c.div[name] || 0, made: [say(t.r), say(t.s)].filter(Boolean).join(' + '), mp: need.mp, days: trainingDays(need), can: need.mp ? Math.floor(free / need.mp) : 99, needs: Object.entries(need.gear).map(([k, n]) => ({ name: gearName(k), n, have: inStock(c, k) })) };
          }),
          training: c.trn.map((t, i) => {
            const need = needOf(t.t), days = trainingDays(need);
            let have = 0, all = 0;
            for (const k in need.gear) { all += need.gear[k] * t.n; for (const id in t.got) if (isKind(id, k)) have += t.got[id]; }
            return { i, name: t.t, n: t.n, days: Math.max(0, days - t.d), share: clamp(t.d / days, 0, 1), armed: all ? clamp(have / all, 0, 1) : 1 };
          }),
        };
      },
      train, untrain,
      // The map: who owns a state, and a number that grows when one changes hands.
      get moves() { return moves; },
      ownerOf: (id) => (stateOf(id) || {}).owner || '', stateOf, nameOfState: stateName,
      stateView(id) {
        const s = stateOf(id);
        if (!s) return null;
        const own = s.owner === tag, used = usedSlots(s);
        return {
          id, name: stateName(id), owner: s.owner, ownerName: s.owner ? countryName(s.owner) : '', mine: own, cores: s.cores.map(t => ({ tag: t, name: countryName(t) })), manpower: s.mp || 0, category: plain(text(s.cat) || s.cat.replace(/_/g, ' ')), slots: own ? slotsOf(s) : s.slots, used,
          buildings: Object.entries(s.b).filter(([, n]) => n).map(([b, n]) => ({ id: b, name: buildingName(b), n })), resources: Object.entries(s.r || {}).filter(([, n]) => n).map(([r, n]) => ({ id: r, name: resourceName(r), n })),
          sites: own ? [...yards.keys()].map(b => ({ b, name: buildingName(b), room: room(b, id), days: buildDays(b, id) })).filter(x => x.room > 0) : [],
          queue: own ? country(tag).que.filter(q => q.s === id).map(q => ({ name: buildingName(q.b), n: q.n })) : [], focuses: focuses.filter(f => statesOf(f).includes(id)).map(f => ({ id: f.id, title: f.title, status: status(f) })),
        };
      },
      statesOf: (id) => (byId.has(id) ? statesOf(byId.get(id)) : NONE),
      hasResearch: techs.size > 0,
      research() {
        const lab = fillLab(), c = country(tag);
        return {
          auto: Boolean(W.auto.tech), known: Object.keys(c.tech).filter(id => techs.has(id)).length, total: techs.size, speed: 1 + mod(tag, 'research_speed_factor'),
          slots: lab.map((l, i) => (l.t ? { i, id: l.t, name: text(l.t) || l.t, share: clamp(l.p / techNeed(techs.get(l.t)), 0, 1), days: techDays(l.t, l) } : { i, id: '', saved: l.f || 0 })),
          bonuses: c.bon.map(b => ({ name: plain(text(b.name)) || [...b.cats, ...b.techs].map(x => text(x) || x).join(', '), n: b.n, share: b.b, ahead: b.a })),
        };
      },
      techOffers: () => researchable().map((id) => {
        const t = techs.get(id), b = bonusFor(id);
        return { id, name: text(id) || id, folder: text(t.folder || '') || (t.folder || '').replace(/_/g, ' '), year: t.year || 0, days: techDays(id, b ? { b: b.b, a: b.a } : {}), ahead: techAhead(t) > 0, bonus: b ? b.b : 0 };
      }).sort((a, b) => a.folder.localeCompare(b.folder) || a.year - b.year || a.days - b.days),
      techLines: (id) => { const t = techs.get(id) || {}; return [...describeModifiers(parse(t.mods || '')), ...((t.gives || []).length ? [line(T('Açar: {0}', t.gives.map(g => text(g) || g).join(', ')), 'good')] : []), ...describe(parse(t.on_research_complete || ''), self())]; },
      startResearch: research, stopResearch,
      windows() {
        const x = self(), out = [];
        for (const g of guis.values()) if ((play.windows || {})[g.window] !== undefined && g.shown(x) !== false) out.push({ id: g.id, name: windowName(g), context: g.context });
        return out;
      },
      hasWindows: guis.size > 0, lostWindows: [...guis.values()].filter(g => (play.windows || {})[g.window] === undefined).map(g => g.window || g.id),
      window: drawWindow, clickWindow,
      windowTip(id, key) {
        if (!drawWindow(id)) return [];
        const [node, c] = live.parts.get(key) || [];
        if (!node) return [];
        const said = words2(node.tip || undefined, c), needs = live.g.tests[`${node.name}_click_enabled`];
        // Why a button is off is always told, also where the mod's own tooltip keeps quiet about it.
        const why = needs && !/[\u2713\u2717]/.test(said) && (!said || (node.ready && node.ready(c) === false)) ? judge(needs, c) : [];
        return [...(said ? said.split(/\\n|\n/).map(t => ({ t })) : []), ...why];
      },
      windowOf: (cat) => get(parse((play.categories || {})[cat] || ''), 'scripted_gui', ''),
      balances() {
        const c = country(tag), m = modifiersOf(tag);
        return Object.keys(c.bop).filter(id => bops.has(id)).map((id) => {
          const b = c.bop[id], d = bops.get(id), now = rangeOf(id, b.v), side = (x) => ({ id: x, name: text(x) || x, icon: d.sides[x] || '' });
          return {
            id, name: text(id) || id, desc: text(`${id}_desc`), v: b.v, left: side(b.l), right: side(b.r), weekly: (m.power_balance_daily || 0) * 7 + (m.power_balance_weekly || 0), cat: d.cat,
            ranges: d.ranges.map(r => ({ id: r.id, name: text(r.id) || r.id, min: r.min, max: r.max, on: r === now, lines: [...all(r.ast, 'modifier').flatMap(e => describeModifiers(e.v)), ...describe(get(r.ast, 'on_activate', []), self())] })),
            extra: Object.keys(b.m).map(x => line(text(x) || x, '', describeModifiers(parse((play.statics || {})[x] || '')))),
          };
        });
      },
      takeDecision, judge: (script) => judge(parse(script)), describe: (script) => describe(parse(script), self()), describeIdea, leaderTraits: (l) => ((l && l.traits) || []).map(t => ({ name: text(t) || t, lines: play.traits[t] ? describeModifiers(parse(play.traits[t])) : [] })),
      // For the map: how another country stands to this one, who rules it, and the colour of an ideology.
      relationTo(t) { const me = country(tag), x = peek(t); return t === tag ? 'mine' : me.wars.includes(t) ? 'enemy' : x && x.lord === tag ? 'subject' : me.lord && me.lord === t ? 'lord' : me.fac && x && x.fac === me.fac ? 'ally' : 'other'; },
      rulerOf: (t) => (peek(t) || {}).gov || (play.rulers || {})[t] || '',
      ideologyColour: once((g) => { const m = /\bcolor\s*=\s*(?:rgb\s*)?\{([^}]*)\}/i.exec((play.ideologies || {})[g] || ''), c = m ? m[1].trim().split(/\s+/).map(Number) : []; return c.length === 3 && c.every(n => n >= 0) ? c : FOUR_COLOURS[g] || [110, 104, 128]; }),
      text, plain, ideaName, countryName, ideologyName, focusName, eventName, scopeName, exists, country,
      categoryName: (cat) => text(cat) || cat, categoryIcon: (cat) => { const i = get(parse((play.categories || {})[cat] || ''), 'icon', ''); return isList(i) ? '' : i; },
      setWar(t, on) { if (on) war(tag, t); else peace(tag, t); }, dateOf, dayOf,
      eventIds: () => [...events.keys()],
      // Days until the end without the page: the computer plays. `each` may stop it.
      play(days) { for (let i = 0; i < days; i++) day(); },
    };
    return api;
  }

  /* ------------------------------------------------------------------ study */

  // Lets the computer play the tree many times: how often and when each focus is finished.
  function study(data, { runs = 50, until = '1945.1.1', seed = 1, assume = {}, progress = null } = {}) {
    // Production and training cost time, and matter to a tree only where its scripts ask for them.
    const armed = /has_equipment|has_army_size|num_divisions|has_manpower/.test(JSON.stringify([data.focuses, data.events, ...['decisions', 'triggers', 'effects', 'onActions', 'ideas', 'guis', 'characters', 'bops', 'techs'].map(k => data.play[k])]));
    const game = createGame(data, { ai: true, quiet: true, unarmed: !armed });
    const done = {}, events = {}, rulers = {};
    const end = dayOf(until), idle = [];
    for (let r = 0; r < runs; r++) {
      game.reset({ seed: seed + r * 7919, assume });
      const W = game.world;
      let waited = 0;
      while (W.day < end) { game.day(); if (!W.focus) waited++; }
      game.takeStops();
      idle.push(waited);
      const c = game.country(game.tag);
      for (const id in c.done) { const x = done[id] || (done[id] = { n: 0, sum: 0, first: 1e9, last: 0 }); x.n++; x.sum += c.done[id]; x.first = Math.min(x.first, c.done[id]); x.last = Math.max(x.last, c.done[id]); }
      for (const id in W.fired) events[id] = (events[id] || 0) + 1;
      rulers[c.gov] = (rulers[c.gov] || 0) + 1;
      if (progress) progress(r + 1, runs);
    }
    return {
      runs, until, rulers, events, idle: idle.reduce((a, b) => a + b, 0) / Math.max(1, runs), missing: [...game.missing.values()], problems: [...game.problems.keys()],
      focuses: game.focuses.map(f => ({ id: f.id, n: (done[f.id] || {}).n || 0, average: done[f.id] ? Math.round(done[f.id].sum / done[f.id].n) : 0, first: (done[f.id] || {}).first || 0, last: (done[f.id] || {}).last || 0 })),
    };
  }

  const lib = { createGame, study, parse, dayOf, dateOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = lib;
  else root.FocusSim = lib;

  // As a worker: one study per message.
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    root.onmessage = ({ data: job }) => {
      try {
        const result = study(job.data, { ...job.options, progress: (n, of) => { if (n % 5 === 0) root.postMessage({ progress: n / of }); } });
        root.postMessage({ result });
      } catch (e) { root.postMessage({ error: String((e && e.message) || e) }); }
    };
  }
})(typeof self !== 'undefined' ? self : globalThis);
