// Checks of the page in a real browser. test_ui.py starts the server and runs this file:
//   node tests/ui_checks.js <url with token> <the same for a server that runs without a mod>
// Prints one line per check and exits with 1 when any of them failed.
const { chromium } = require('playwright');

const [, , url, bareUrl] = process.argv;
const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const eq = (got, want, what = '') => {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
  if (a !== b) throw new Error(`${what} got ${a}, wanted ${b}`);
};

const node = (n, x, y, more = {}) => ({
  id: `TST_${n}`, title: `Focus ${n}`, note: '', x, y, cost: 5, cat: 'pol1', icon: '', leaderTag: '', prereqs: [], mutually: [], ...more,
});
// Replaces the draft that is open with the given focuses.
const useDraft = (p, nodes, tag = 'TST') => p.evaluate(([nodes, tag]) => {
  state.draftTag = tag;
  state.drafts[tag] = { updatedAt: Date.now(), format: 2, nodes };
  state.undoStack = []; state.redoStack = [];
  switchTab('edit', { fit: true });
}, [nodes, tag]);
const at = (p, id) => p.evaluate((id) => { const n = getActiveNodes().find(x => x.id === id); return n && [n.x, n.y]; }, id);
const centre = (p, id) => p.evaluate((id) => {
  const r = document.querySelector(`.focus-card[data-id="${id}"]`).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, id);

check('typing can be undone without losing earlier steps', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0)]);
  await p.evaluate(() => { openEditDrawer('TST_1'); document.querySelector('[data-cost="10"]').click(); });
  await p.fill('#ed-title', 'Renamed');
  await p.evaluate(() => { document.activeElement.blur(); popUndo(); });
  eq(await p.evaluate(() => { const n = getActiveNodes()[0]; return [n.title, n.cost]; }), ['Focus 1', 10]);
});

check('"move the branch too" stays off after a move', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 4, 1, { prereqs: ['TST_1'] })]);
  await p.evaluate(() => {
    openEditDrawer('TST_1');
    document.getElementById('ed-shift-branch').click();
    document.getElementById('nudge-right').click();
    document.getElementById('nudge-right').click();
  });
  eq([await at(p, 'TST_1'), await at(p, 'TST_2')], [[6, 0], [4, 1]]);
});

check('a group cannot be moved outside the grid or onto other focuses', async (p) => {
  await useDraft(p, [node(1, 0, 0), node(2, 4, 0)]);
  await p.evaluate(() => { state.multiIds = new Set(['TST_1']); document.getElementById('mb-left').click(); });
  eq(await at(p, 'TST_1'), [0, 0], 'left edge');
  for (let i = 0; i < 4; i++) await p.evaluate(() => document.getElementById('mb-right').click());
  eq(await at(p, 'TST_1'), [2, 0], 'next to TST_2');
});

check('dragging one selected focus moves the whole selection', async (p) => {
  await useDraft(p, [node(1, 4, 1), node(2, 8, 1), node(3, 14, 1)]);
  await p.evaluate(() => { state.multiIds = new Set(['TST_1', 'TST_2']); renderCardsHighlight(); });
  const [x, y] = await centre(p, 'TST_1');
  const step = await p.evaluate(() => CELL_Y * state.scale);
  await p.mouse.move(x, y); await p.mouse.down();
  await p.mouse.move(x, y + step / 2, { steps: 4 }); await p.mouse.move(x, y + step, { steps: 4 });
  await p.mouse.up();
  eq([await at(p, 'TST_1'), await at(p, 'TST_2'), await at(p, 'TST_3')], [[4, 2], [8, 2], [14, 1]]);
});

check('a selection does not follow into another country', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate(() => { state.multiIds = new Set(['TST_1']); renderCardsHighlight(); openFocus('edit', 'OTH'); });
  eq(await p.evaluate(() => getComputedStyle(document.getElementById('multi-bar')).display), 'none');
});

check('a focus cannot be linked to its own descendant', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 4, 1, { prereqs: ['TST_1'] })]);
  await p.evaluate(() => togglePrereq('TST_2', 'TST_1'));
  eq(await p.evaluate(() => getActiveNodes()[0].prereqs), []);
});

check('renaming an ID also renames it in conditions', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0, { available: 'has_completed_focus = TST_1\nhas_completed_focus = TST_10' })]);
  await p.evaluate(() => openEditDrawer('TST_1'));
  await p.fill('#ed-id', 'TST_start');
  await p.press('#ed-id', 'Enter');
  eq(await p.evaluate(() => getActiveNodes()[1].available), 'has_completed_focus = TST_start\nhas_completed_focus = TST_10');
});

check('a sideways scroll does not zoom', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  const before = await p.evaluate(() => state.scale);
  await p.mouse.move(600, 500);
  await p.mouse.wheel(120, 0);
  await p.waitForTimeout(60);
  eq(await p.evaluate(() => state.scale), before);
});

check('the code preview follows the conditions', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate(() => openEditDrawer('TST_1'));
  await p.evaluate(() => {
    const el = document.getElementById('ed-available');
    el.value = 'has_war = yes';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  eq(await p.evaluate(() => document.getElementById('ed-hoi4-preview').value.includes('has_war = yes')), true);
});

check('a slow answer for an earlier branch does not replace the current one', async (p) => {
  await p.route('**/api/trees?*', async (route) => {
    const ref = new URL(route.request().url()).searchParams.get('ref');
    if (ref === 'slow') await new Promise(r => setTimeout(r, 300));
    await route.fulfill({ json: { trees: { [ref === 'slow' ? 'SLO' : 'FST']: { tag: 'X', label: 'X', head: '', focuses: [] } }, goalIcons: [], leaders: [], assetVersion: '' } });
  });
  await p.evaluate(() => Promise.allSettled([loadRefTrees('slow'), loadRefTrees('fast')]));
  eq(await p.evaluate(() => Object.keys(state.refData.trees)), ['FST']);
});

check('the event list follows the chosen branch', async (p) => {
  await p.evaluate(async () => { switchTab('events'); document.getElementById('ev-sub-ref').click(); });
  await p.waitForSelector('[data-ev-clone]');
  await p.route('**/api/events?*', (route) => route.fulfill({ json: { events: [] } }));
  await p.evaluate(() => loadRefTrees(state.ref));
  await p.waitForTimeout(150);
  eq(await p.locator('[data-ev-clone]').count(), 0);
});

check('a file dropped beside a card does not leave the page', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  eq(await p.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['x'], 'x.png', { type: 'image/png' }));
    return ['dragover', 'drop'].map(type => !document.getElementById('viewport')
      .dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer })));
  }), [true, true]);
});

check('exported events declare every namespace they use', async (p) => {
  const txt = await p.evaluate(() => buildEventsTxt('TST', [{ id: 'other.4', options: [] }, { id: 'TST_events.1', options: [] }]));
  eq((txt.match(/add_namespace = .*/g) || []).sort(), ['add_namespace = TST_events', 'add_namespace = other']);
});

check('an event of a tag with digits goes to that country', async (p) => {
  await p.route('**/api/events?*', (route) => route.fulfill({ json: { events: [{ id: 'D01_events.1', tag: 'D01', type: 'country_event', title: 'T', desc: '', options: [] }] } }));
  await p.evaluate(() => { switchTab('events'); document.getElementById('ev-sub-ref').click(); });
  await p.click('[data-ev-clone]');
  eq(await p.evaluate(() => state.evTag), 'D01');
});

check('two events cannot share an ID', async (p) => {
  await p.evaluate(() => {
    state.evTag = 'TST'; state.evSub = 'draft';
    state.evDrafts.TST = { events: [{ id: 'TST_events.1', options: [] }, { id: 'TST_events.2', options: [] }] };
    switchTab('events');
  });
  await p.waitForSelector('[data-ev-id="1"]');
  await p.fill('[data-ev-id="1"]', 'TST_events.1');
  await p.evaluate(() => document.activeElement.blur());
  eq(await p.evaluate(() => state.evDrafts.TST.events.map(e => e.id)), ['TST_events.1', 'TST_events.2']);
});

check('news headlines are not capitalised by Turkish rules', async (p) => {
  await p.evaluate(() => { switchTab('events'); document.getElementById('ev-sub-ref').click(); });
  await p.waitForSelector('.hoi4-ev-news .hoi4-ev-hdr');
  eq(await p.evaluate(() => document.querySelector('.hoi4-ev-news .hoi4-ev-hdr').innerText), 'A New Era in the Demo Republic');
});

check('the side panel leaves the toolbar free', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate(() => openEditDrawer('TST_1'));
  await p.waitForTimeout(250);
  const covered = await p.evaluate(() => [...document.querySelectorAll('.topbar button, .topbar select, .topbar input')].filter(el => {
    const r = el.getBoundingClientRect();
    return r.width && !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }).map(el => el.id));
  eq(covered, []);
});

check('no Turkish is left in the English page', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate(() => openEditDrawer('TST_1'));
  const texts = await p.evaluate(() => {
    state.evTag = 'TST'; state.evSub = 'draft'; state.evDrafts.TST = { events: [] };
    const found = [document.getElementById('ed-ai').placeholder];
    switchTab('events');
    return [...found, document.getElementById('ev-list').innerText];
  });
  eq(texts.filter(t => /\b(oyun|veya|henüz)\b/i.test(t)), []);
});

check('a box drawn with Shift selects the focuses in it', async (p) => {
  await useDraft(p, [node(1, 4, 1), node(2, 8, 1), node(3, 8, 4)]);
  const [a, b] = [await centre(p, 'TST_1'), await centre(p, 'TST_2')];
  await p.keyboard.down('Shift');
  await p.mouse.move(a[0] - 100, a[1] - 60); await p.mouse.down();
  await p.mouse.move(b[0], b[1] + 5, { steps: 4 }); await p.mouse.up();
  await p.keyboard.up('Shift');
  eq(await p.evaluate(() => [...state.multiIds].sort()), ['TST_1', 'TST_2']);
});

check('a card dropped onto another one goes back', async (p) => {
  await useDraft(p, [node(1, 4, 1), node(2, 8, 1)]);
  const [a, b] = [await centre(p, 'TST_1'), await centre(p, 'TST_2')];
  await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...b, { steps: 5 }); await p.mouse.up();
  eq(await at(p, 'TST_1'), [4, 1]);
  eq((await centre(p, 'TST_1')).map(Math.round), a.map(Math.round), 'card on the screen');
});

check('Escape while dragging puts the card back', async (p) => {
  await useDraft(p, [node(1, 4, 1)]);
  const [x, y] = await centre(p, 'TST_1');
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 200, y + 100, { steps: 5 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  eq([await at(p, 'TST_1'), (await centre(p, 'TST_1')).map(Math.round)], [[4, 1], [x, y].map(Math.round)]);
});

check('a double click on a free place adds a focus there', async (p) => {
  await useDraft(p, [node(1, 4, 1)]);
  const [x, y] = await centre(p, 'TST_1');
  const step = await p.evaluate(() => CELL_Y * state.scale);
  await p.mouse.dblclick(x, y + step);
  eq(await p.evaluate(() => getActiveNodes().map(n => [n.x, n.y])), [[4, 1], [4, 2]]);
});

check('the link tool makes OR groups and shows what it waits for', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0), node(3, 6, 1)]);
  await p.click('#tool-link');
  await p.click('#link-or-toggle');
  for (const id of ['TST_1', 'TST_3', 'TST_2', 'TST_3']) await p.mouse.click(...await centre(p, id));
  eq(await p.evaluate(() => getPrereqGroups(getActiveNodes()[2])), [['TST_1', 'TST_2']]);
});

check('the health check repairs overlapping focuses and broken links', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 5, 0, { mutually: ['TST_1'] }), node(3, 4, 1, { prereqs: ['TST_1', 'TST_9'] })]);
  await p.click('#stats-btn');
  for (let i = 0; i < 3; i++) await p.click('[data-fix]');
  eq(await p.locator('[data-fix]').count(), 0);
  eq(await p.evaluate(() => getActiveNodes().map(n => [n.x, getPrereqGroups(n).flat(), n.mutually])), [[4, [], ['TST_2']], [6, [], ['TST_1']], [4, ['TST_1'], []]]);
});

check('the health check finds focuses that wait for each other', async (p) => {
  await useDraft(p, [node(1, 4, 0, { prereqs: ['TST_3'] }), node(2, 4, 1, { prereqs: ['TST_1'] }), node(3, 4, 2, { prereqs: ['TST_2'] }), node(4, 4, 3, { prereqs: ['TST_3'] })]);
  eq(await p.evaluate(() => focusesInLoops(getActiveNodes(), n => getPrereqGroups(n).flat()).map(n => n.id)), ['TST_1', 'TST_2', 'TST_3']);
});

check('an icon is chosen for the focus that asked for it', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0)]);
  await p.evaluate(() => openEditDrawer('TST_2'));
  await p.click('#pick-custom-icon-btn');
  await p.click('.gallery-card');
  eq(await p.evaluate(() => [state.tab, state.selectedId, getActiveNodes().map(n => Boolean(n.icon))]), ['edit', 'TST_2', [false, true]]);
});

check('searching icons leaves the search of the tree alone', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.fill('#search-input', 'focus');
  await p.click('#tab-icons');
  await p.fill('#search-input', 'gear');
  eq(await p.locator('.gallery-card').count(), 1);
  await p.click('#tab-edit');
  eq(await p.inputValue('#search-input'), 'focus');
});

check('copies of shared focuses belong to the tree and are exported, the shared ones stay in their file', async (p) => {
  const from = 'common/national_focus/a_shared.txt', shared = { kind: 'shared_focus', from };
  await useDraft(p, [node(1, 7, 0), node(2, 11, 0), node(3, 11, 1, shared), node(4, 0, 2, shared), node(5, 15, 0, { kind: 'shared_focus' })]);
  const out = await p.evaluate(async () => {
    const draft = getActiveDraftObj(), find = (id) => getActiveNodes().find(n => n.id === id);
    draft.head = 'id = t\nshared_focus = TST_3\nshared_focus = TST_5\n'; draft.shift = [7, 0];
    duplicateFocus(find('TST_3'));
    const copy = getActiveNodes().at(-1), kept = [renameFocus(find('TST_3'), 'TST_x'), renameFocus(find('TST_5'), 'TST_mine')];
    const { txt } = await prepareExport();
    return { copy: [copy.from, copy.kind], kept, head: draft.head, ids: [...txt.matchAll(/^\t*id = (TST_\w+)[^]*?\bx = (\d+)/gm)].map(m => [m[1], Number(m[2])]), named: [...txt.matchAll(/shared_focus = (\w+)/g)].map(m => m[1]), id: copy.id };
  });
  eq([out.copy, out.kept], [[null, null], [false, true]]);
  eq(out.head, 'id = t\nshared_focus = TST_3\nshared_focus = TST_mine\n');
  eq(out.ids, [['TST_1', 0], ['TST_2', 4], [out.id, 6], ['TST_mine', 8]]);
  eq(out.named, ['TST_3', 'TST_mine']);
  // From a file: what the open mod does not have in that place becomes the tree's own.
  eq(await p.evaluate(() => { importJson(JSON.stringify({ format: 2, head: 'id = t', nodes: getActiveNodes() }), 'replace'); return getActiveNodes().filter(n => n.from).length; }), 0);
});

check('a dropped draft file is imported after a question', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate((focus) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([JSON.stringify([focus])], 'tree.json'));
    document.getElementById('viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, node(7, 9, 0));
  await p.click('#ask-modal .btn-primary');
  await p.waitForFunction(() => getActiveNodes()[0].id === 'TST_7');
  await p.evaluate(() => popUndo());
  eq(await p.evaluate(() => getActiveNodes().map(n => n.id)), ['TST_1']);
});

check('the arrow keys move the selection and Delete removes it', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0), node(3, 14, 0)]);
  await p.evaluate(() => { state.multiIds = new Set(['TST_1', 'TST_2']); renderCardsHighlight(); });
  await p.keyboard.press('ArrowDown');
  eq([await at(p, 'TST_1'), await at(p, 'TST_2'), await at(p, 'TST_3')], [[4, 1], [8, 1], [14, 0]]);
  await p.keyboard.press('Delete');
  eq(await p.evaluate(() => getActiveNodes().map(n => n.id)), ['TST_3']);
  await p.keyboard.press('Control+z');
  eq(await p.evaluate(() => getActiveNodes().length), 3);
});

check('typing in a field does not press shortcuts', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.evaluate(() => openEditDrawer('TST_1'));
  await p.click('#ed-title');
  await p.keyboard.press('End');
  await p.keyboard.type(' 1 n?');
  eq(await p.evaluate(() => [state.tab, getActiveNodes().map(n => n.title)]), ['edit', ['Focus 1 1 n?']]);
});

check('quick find opens a focus of another tab', async (p) => {
  await useDraft(p, [node(1, 4, 0)]);
  await p.keyboard.press('Control+k');
  await p.keyboard.type('national guard');
  await p.keyboard.press('Enter');
  eq(await p.evaluate(() => [state.tab, getActiveNodes().find(n => n.id === state.selectedId).title]), ['ref', 'National Guard']);
});

check('a tree that cannot be read can be tried again', async (p) => {
  await p.evaluate(() => switchTab('ref'));
  await p.route('**/api/trees?*', (route) => route.fulfill({ status: 500, json: { error: 'broken' } }));
  await p.evaluate(() => loadMod());
  eq(await p.evaluate(() => document.getElementById('empty-state').innerText.includes('broken')), true);
  await p.unroute('**/api/trees?*');
  await p.click('#empty-btn');
  await p.waitForSelector('.focus-card');
});

check('a new event keeps its own number and its texts are exported', async (p) => {
  await p.evaluate(() => { state.evTag = 'TST'; state.evDrafts.TST = { events: [{ id: 'TST_events.4', options: [] }] }; switchTab('events'); });
  await p.click('#ev-new-news-btn');
  await p.fill('[data-ev-title="0"]', 'Big news');
  await p.fill('[data-ev-op-lbl="0:0"]', 'Good');
  const [txt, yml] = await p.evaluate(() => { const l = getEvDraft('TST').events; return [buildEventsTxt('TST', l), buildEventsYml(l)]; });
  eq([txt.includes('news_event = {'), txt.includes('id = TST_events.5'), yml.includes('Big news'), yml.includes('Good')], [true, true, true, true]);
});

check('a phone selects with a long press and pinches to zoom', async (p) => {
  await useDraft(p, [node(1, 4, 0), node(2, 8, 0)]);
  const [x, y] = await centre(p, 'TST_1'), [x2, y2] = await centre(p, 'TST_2');
  const touch = await p.context().newCDPSession(p);
  const send = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([px, py], id) => ({ x: px, y: py, id })) });
  await send('touchStart', [x, y]); await p.waitForTimeout(550); await send('touchEnd');
  await send('touchStart', [x2, y2]); await send('touchEnd');
  eq(await p.evaluate(() => [...state.multiIds]), ['TST_1', 'TST_2']);
  const before = await p.evaluate(() => state.scale);
  await send('touchStart', [100, 500], [200, 500]);
  for (const d of [20, 40, 60]) await send('touchMove', [100 - d, 500], [200 + d, 500]);
  await send('touchEnd');
  eq(await p.evaluate((b) => state.scale > b * 1.3, before), true, 'zoomed in');
});

// Opens the play tab with the demo tree of the mod, time standing still.
const playMod = async (p) => {
  await p.click('#tab-play');
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting);
  await p.evaluate(() => { play.speed = 0; });
};
const game = (p, fn) => p.evaluate(`((g) => (${fn})(g))(play.game)`);

check('the play tab runs a focus, pays its reward and asks what its event wants', async (p) => {
  await playMod(p);
  const [x, y] = await centre(p, 'DMO_new_constitution');
  await p.mouse.dblclick(x, y);
  eq(await game(p, g => g.world.focus.id), 'DMO_new_constitution', 'double click');
  await p.click('#play-skip');
  eq(await p.evaluate(() => [play.game.world.day - play.game.world.start, document.querySelector('[data-id="DMO_new_constitution"]').dataset.play]), [35, 'done']);
  const before = await game(p, g => g.view().pp);
  await p.click('#play-skip');
  await p.waitForSelector('#play-event .hoi4-ev-opt-btn');
  eq(await p.evaluate(() => [Boolean(play.clock), play.game.pending.id]), [false, 'DMO_events.1'], 'the event stops time');
  await p.keyboard.press('2');
  eq(await p.evaluate(() => document.getElementById('play-event').classList.contains('hidden')), true, 'answered with a key');
  eq(await game(p, g => g.view().pp) > before + 50, true, 'effect of the option');
});

check('the played game can be rewound and is still there after a reload', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS.begin('DMO_new_constitution'); stopHere(); });
  await p.keyboard.press('ArrowRight');
  const day = await game(p, g => g.world.day);
  await p.keyboard.press('ArrowLeft');
  eq(await game(p, g => [g.world.day < g.world.start + 35, g.log.length <= 1]), [true, true], 'rewound');
  await p.evaluate(() => goTo(play.points.length - 1));
  eq(await game(p, g => g.world.day), day, 'and forward');
  await p.click('#tab-ref');
  await p.reload();
  await p.waitForFunction(() => Object.keys(state.refData.trees).length > 0);
  await p.keyboard.press('Escape');
  await playMod(p);
  eq(await game(p, g => [g.world.day, g.log.length > 1]), [day, true], 'after a reload');
});

check('the play tab follows changes of the draft and plays up to a focus', async (p) => {
  await useDraft(p, [node(1, 4, 0, { cost: 1 }), node(2, 4, 1, { cost: 1, prereqs: ['TST_1'] }), node(3, 8, 0, { cost: 9 }), node(4, 6, 2, { cost: 1, prereqGroups: [['TST_2', 'TST_3']] })]);
  await playMod(p);
  eq(await p.evaluate(() => [play.src, play.tag]), ['draft', 'TST']);
  await p.evaluate(() => { PLAY_ACTIONS.plan('TST_4'); stopHere(); });
  eq(await p.evaluate(() => [...play.plan].sort()), ['TST_1', 'TST_2', 'TST_4'], 'the shortest way');
  await p.click('#tab-edit');
  await p.evaluate(() => { getActiveNodes().find(n => n.id === 'TST_1').reward = 'add_political_power = 500'; persistDraft('TST'); });
  await playMod(p);
  eq(await game(p, g => g.world.focus && g.world.focus.id), 'TST_1', 'the focus goes on');
  await p.keyboard.press('ArrowRight');
  eq(await game(p, g => g.view().pp > 490), true, 'with its new reward');
});

check('going back to a day keeps what was done before it, and a failed reload keeps the game', async (p) => {
  await playMod(p);
  await p.evaluate(() => { stopHere(); PLAY_ACTIONS.begin(play.game.focuses.find(f => isOpen(play.game.status(f))).id); stopHere(); goToDay(play.game.world.start + 20); goToDay(play.game.world.start + 9); });
  eq(await p.evaluate(() => [play.game.world.day - play.game.world.start, Boolean(play.game.world.focus)]), [9, true]);
  await p.route('**/api/play?*', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
  await p.evaluate(() => { play.sign = ''; return openPlay(); });
  eq(await p.evaluate(() => [Boolean(play.game), play.error]), [false, 'x']);
  await p.unroute('**/api/play?*');
  await p.evaluate(() => openPlay());
  eq(await p.evaluate(() => [play.game.world.day - play.game.world.start, Boolean(play.game.world.focus), play.points.every(q => q.day <= play.game.world.day)]), [9, true, true]);
});

check('panels of the play tab: a decision, the world and code of your own', async (p) => {
  await playMod(p);
  await p.click('#play-lab');
  await p.click('#drawer [data-p="go"][data-v="tools"]');
  await p.fill('#drawer textarea', 'add_political_power = 200\nadd_ideas = no_such_spirit\nmake_it_rain = yes');
  await p.click('[data-p="run"]');
  eq(await game(p, g => [g.view().pp, g.problems.size, [...g.missing.keys()]]), [200, 1, ['make_it_rain']]);
  await p.click('#play-decisions');
  await p.click('#drawer [data-p="decide"][data-v="DMO_town_meetings"]');
  eq(await game(p, g => g.view().pp), 160, 'the decision costs 40');
  await p.click('#play-report');
  eq(await p.evaluate(() => /no_such_spirit/.test(document.getElementById('drawer').innerText)), true, 'the report names it');
});

check('advisors are hired, factories built and technologies researched from their panels', async (p) => {
  await playMod(p);
  await p.evaluate(() => { play.game.run('add_political_power = 200'); drawPlay(true); });
  await p.click('#play-gov');
  await p.click('.seat.vacant[data-v="seat:political_advisor"]');
  await p.click('[data-p="hire"][data-v="DMO_selin_moor"]');
  eq(await game(p, g => [g.view().pp, g.test('has_idea = DMO_selin_moor')]), [50, true], 'hired');
  await p.waitForFunction(() => [...document.querySelectorAll('.seat img.face')].some(i => i.naturalWidth > 0));
  await p.click('[data-p="dismiss"][data-v="DMO_selin_moor"]');
  eq(await game(p, g => g.test('has_idea = DMO_selin_moor')), false, 'dismissed');
  await p.click('#play-economy');
  await p.selectOption('[data-keep="building"]', 'infrastructure');
  await p.click('[data-p="build"][data-v="1"]');
  eq(await game(p, g => g.economy().queue.map(q => [q.b, q.n])), [['infrastructure', 1]], 'ordered');
  await p.click('[data-p="go"][data-v="research"]');
  await p.click('[data-p="unfold"][data-v="slot:1"]');
  await p.click('[data-p="learn"][data-v="DMO_field_radios"]');
  eq(await game(p, g => g.research().slots.map(s => s.id)), ['', 'DMO_field_radios', ''], 'in the slot that was opened');
  await p.click('[data-auto="tech"]');
  eq(await game(p, g => g.world.auto.tech), true);
  await p.evaluate(() => { stopHere(); goTo(0); });
  eq(await game(p, g => [g.research().slots.some(s => s.id), g.economy().queue.length]), [false, 0], 'rewound');
});

check('a window of the mod opens with its decision, and its buttons work', async (p) => {
  await playMod(p);
  await p.click('#play-decisions');
  await p.click('#drawer [data-p="decide"][data-v="DMO_open_treasury"]');
  const press = (name) => p.click(`#play-screen button[data-w$="${name}"]`);
  await press('DMO_treasury_loan'); await press('DMO_treasury_loan');
  eq(await game(p, g => [g.view().variables.DMO_treasury, document.querySelectorAll('[data-w$="DMO_loan_repay"]').length]), [360, 2], 'two loans');
  await press('DMO_treasury_factory');
  await press('DMO_loan_repay');
  eq(await game(p, g => [g.view().variables.DMO_treasury, g.view().factories.civ]), [110, 8]);
  await p.click('#play-screen button[data-w$="DMO_treasury_factory"]', { force: true });
  eq(await p.evaluate(() => [play.game.view().variables.DMO_treasury, document.querySelector('.screen-tip').textContent.includes('\u2717')]), [110, true], 'switched off, and it says why');
  await p.keyboard.press('Escape');
  eq(await p.evaluate(() => [document.getElementById('play-screen').classList.contains('hidden'), play.game.windows().length]), [true, 1], 'hidden, still open in the game');
  await p.click('#play-screens');
  const hold = async (selector, change, seen) => {  // time goes on while the button is held down
    const at = await p.locator(selector).boundingBox();
    await p.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await p.mouse.down();
    await p.evaluate(change);
    await p.mouse.up();
    eq(await p.evaluate(seen), true, `${selector} pressed while it changes`);
  };
  await hold('#play-screen button[data-w$="DMO_treasury_loan"]', () => { stopHere(); play.game.run('set_variable = { DMO_treasury = 5 }'); drawPlay(true); }, () => play.game.view().variables.DMO_treasury === 105);
  await p.evaluate(() => { closeScreen(); PLAY_ACTIONS.auto(); stopHere(); });
  await hold('#play-now [data-p="focus"]', () => { play.game.day(); drawPlay(true); }, () => play.panel.startsWith('focus:'));
  await p.click('#play-screens');
  await press('DMO_treasury_close');
  eq(await game(p, g => g.windows().length), 0, 'closed by its own button');
});

check('two countries are played in one game: invitation, answer and the windows of both', async (p) => {
  await playMod(p);
  await p.evaluate(() => openPanel('nation:DMN'));
  await p.click('#drawer [data-p="player"]');
  eq(await game(p, g => g.players()), ['DMO', 'DMN']);
  await p.click('#drawer [data-p="screen"]');
  await p.click('#play-screen button[data-w$="DMO_dice_ask"]');
  eq(await p.evaluate(() => [play.game.pending.to, document.querySelector('#play-event .ev-to').textContent.endsWith('For Northern Kingdom')]), ['DMN', true]);
  await p.click('#play-event [data-p="answer"]');
  const seen = () => p.evaluate(() => [play.screen, document.querySelector('#play-screen .seats .on').dataset.v, document.querySelector('#play-screen [data-w$="DMO_dice_throw"]').classList.contains('off')]);
  eq(await seen(), ['DMO_dice', 'DMO', false], 'the host begins');
  await p.click('#play-screen button[data-w$="DMO_dice_throw"]');
  await p.click('#play-screen .seats [data-v="DMN"]');
  eq(await seen(), ['DMO_dice', 'DMN', false], 'then the guest');
  await p.click('#play-screen button[data-w$="DMO_dice_throw"]');
  eq(await seen(), ['DMO_dice', 'DMN', true]);
  eq(await game(p, g => [g.country('DMO').v.DMO_dice_points > 0, g.country('DMN').v.DMO_dice_points > 0]), [true, true]);
  eq(await p.evaluate(() => document.querySelectorAll('#play-screen .flag-in').length), 2, 'flags in a text');
  // What was done runs again as a scenario.
  const text = await p.evaluate(() => typedText()), done = await p.evaluate((text) => { const g = play.game, r = FocusSim.runScenarios(forWorker(), { list: [{ id: 'x', name: 'x', text, start: g.start, seed: play.seed }] })[0]; return r.steps.filter(s => !s.ok).length; }, text);
  eq([text.split('\n').slice(0, 2), text.includes('country DMN\nwindow DMO_dice DMO_dice_throw\ncountry DMO'), done], [['player DMN', 'window DMO_dice_invite@DMN DMO_dice_ask'], true, 0], text);
  // All windows at once, where they stand in the game.
  await p.evaluate(() => { play.game.run('set_country_flag = DMO_treasury_open'); PLAY_ACTIONS.seat('DMO'); PLAY_ACTIONS.screen('*'); });
  await p.click('#play-screen [data-screen="DMO_treasury"] button[data-w$="DMO_treasury_close"]', { force: true });
  eq(await game(p, g => g.windows().map(w => w.id)), ['DMO_dice'], 'closed in the view of all');
  await p.evaluate(() => closeScreen());
  await p.click('#drawer [data-p="player"]');
  eq(await p.evaluate(() => [play.game.players(), seat()]), [['DMO'], 'DMO'], 'given back');
});

check('the mod adds to diplomacy and to the peace table, and its songs are heard', async (p) => {
  await playMod(p);
  await p.evaluate(() => { play.game.run('add_political_power = 200'); openPanel('nation:DMN'); });
  const card = (name) => p.evaluate((name) => { const c = [...document.querySelectorAll('#drawer .play-card')].find(c => c.querySelector('b').textContent === name); return c ? [c.classList.contains('can'), [...c.querySelectorAll('.top small')].map(x => x.textContent)] : null; }, name);
  const press = (id) => p.click(`#drawer [data-p="deal"][data-v="DMN:motion:${id}"]`);
  eq(await card('Send Smoked Fish'), [true, ['A barrel from the harbour. It makes the next question easier.', '15 Political Power']]);
  eq(await card('Open the Ferry'), [true, ['Asks for a ferry between the two shores.', '25 Political Power']], 'also when it will be refused');
  await press('DMO_send_smoked_fish');
  eq((await card('Send Smoked Fish'))[0], false, 'one barrel at a time');
  // Two people play: the other one is asked.
  await p.evaluate(() => play.game.setPlayer('DMN'));
  await press('DMO_open_the_ferry');
  eq(await p.evaluate(() => [play.game.pending.to, document.querySelectorAll('#play-event .hoi4-ev-opt-btn').length, document.getElementById('play-event').textContent.includes('twice a day')]), ['DMN', 2, true]);
  await p.click('#play-event [data-p="answer"]');
  eq([await game(p, g => g.test('DMN = { has_country_flag = DMO_ferry_runs }')), await card('Open the Ferry')], [true, null]);
  eq(await p.evaluate(() => typedText().split('\n').filter(l => l.startsWith('send'))), ['send DMO_send_smoked_fish DMN', 'send DMO_open_the_ferry DMN']);
  // A song goes on until it is hushed.
  await p.evaluate(() => act('x', g => g.run('play_song = DMO_lake_song sound_effect = DMO_dice_cup')));
  await p.waitForFunction(() => play.song && !play.song.paused && play.song.currentTime > 0);
  eq(await p.evaluate(() => document.getElementById('toast').textContent.includes('DMO_lake_song')), true);
  await p.click('#toast button');
  eq(await p.evaluate(() => play.song), null);
});

check('the look over the files ends quietly when another country is opened meanwhile', async (p) => {
  await playMod(p);
  eq(await p.evaluate(async () => {
    const { data } = play;
    Object.assign(play, { checkOf: '', trialOf: null });
    const over = lookOver();
    play.data = null;
    try { await over; return play.trialOf; } catch (e) { return e.message; } finally { play.data = data; }
  }), null);
});

check('a phone shows the government, the economy and the windows of the mod', async (p) => {
  await playMod(p);
  for (const name of ['gov', 'economy']) {
    await p.tap(`#play-${name}`);
    eq(await p.evaluate(() => { const d = document.getElementById('drawer-body'); return [d.scrollWidth <= d.clientWidth, d.innerText.length > 100]; }), [true, true], name);
    await p.tap('#close-drawer-btn');
  }
  await p.evaluate(() => PLAY_ACTIONS.decide('DMO_open_treasury'));
  await p.waitForSelector('.screen-stage > div > *');
  eq(await p.evaluate(() => { const r = document.querySelector('.screen-stage > div > *').getBoundingClientRect(), d = document.getElementById('play-dock').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.bottom <= d.top, r.width > 300]; }), [true, true, true, true], 'fits above the controls');
  await p.tap('#play-screen button[data-w$="DMO_treasury_loan"]');
  eq(await game(p, g => g.view().variables.DMO_treasury), 260);
});

check('what changes under a finger is drawn once it is lifted', async (p) => {
  await playMod(p);
  await p.click('#play-gov');
  await p.evaluate(() => {
    document.getElementById('drawer').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    PLAY_ACTIONS.decide('DMO_open_treasury');
  });
  eq(await p.evaluate(() => document.querySelector('.screen-stage > div').children.length), 0, 'while it is down');
  await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup')));
  await p.waitForSelector('.screen-stage > div > *');
  eq(await p.evaluate(() => {
    const r = document.querySelector('.screen-stage > div > *').getBoundingClientRect(), s = document.querySelector('.screen-stage').getBoundingClientRect();
    return [r.left >= s.left - 1, r.right <= s.right + 1, Math.abs((r.left + r.right) / 2 - (s.left + s.right) / 2) < 3];
  }), [true, true, true], 'fits, in the middle');
});

check('the AI trial shows on every card how often a focus is taken', async (p) => {
  await playMod(p);
  await p.click('#play-report');
  await p.click('[data-p="study"]');
  await p.waitForFunction(() => play.study, null, { timeout: 20000 });
  const shares = await p.evaluate(() => [...document.querySelectorAll('.focus-card .fc-share')].map(e => parseInt(e.textContent, 10)));
  eq([shares.length, shares.filter(n => n === 100).length, shares.filter(n => n > 0 && n < 100).length], [5, 3, 2]);
});

check('two trials are laid side by side: along two paths, and before and after a change to the mod', async (p) => {
  await playMod(p);
  await p.click('#play-report');
  const run = async (path) => {
    await p.fill('[data-keep="studyPath"]', path);
    await p.evaluate(() => { play.study = null; });
    await p.click('[data-p="study"]');
    await p.waitForFunction(() => play.study, null, { timeout: 20000 });
  };
  const taken = () => p.evaluate(() => Object.fromEntries(play.study.focuses.map(f => [f.id, f.n / play.study.runs])));
  const compared = () => p.evaluate(() => [...document.querySelectorAll('.diff-row')].slice(1).map(r => [...r.children].map(x => x.textContent.trim())));
  await run('DMO_state_industry');
  eq([(await taken()).DMO_state_industry, (await taken()).DMO_free_market], [1, 0]);
  eq(await compared(), [], 'nothing to compare with yet');
  await p.click('[data-p="study-keep"]');
  await run('DMO_free_market');
  const rows = await compared();
  eq(rows.filter(([name]) => /State Industry|Free Market/.test(name)), [['State Industry', '100%', '0%'], ['Free Market', '0%', '100%']]);
  // The kept one outlives the page, and the same games end the same.
  await p.reload();
  await p.waitForFunction(() => !state.loading && play.game);
  await p.evaluate(() => { if (play.panel !== 'report') openPanel('report'); });
  await run('DMO_state_industry');
  eq([await compared(), await p.evaluate(() => /no difference/i.test(document.getElementById('drawer').textContent))], [[], true]);
  // A focus that the mod no longer has, and a path that is not there.
  await p.evaluate(() => { const x = keptStudy('DMO'); keepStudy('DMO', { ...x, focuses: [...x.focuses, { id: 'DMO_gone', n: 5, average: 706700 }] }); drawPanel(true); });
  eq((await compared()).filter(([name]) => name === 'DMO_gone').length, 1);
  await p.fill('[data-keep="studyPath"]', 'nowhere');
  await p.click('[data-p="study"]');
  eq(await p.evaluate(() => play.workers.length), 0);
  await p.click('[data-p="study-forget"]');
  eq(await p.evaluate(() => [keptStudy('DMO'), localStorage.getItem(keptKey('DMO'))]), [null, null]);
});

check('time stops when the play tab is left, and its page is fully translated', async (p) => {
  await playMod(p);
  await p.keyboard.press(' ');
  eq(await p.evaluate(() => Boolean(play.clock)), true, 'space starts time');
  await p.click('#play-log');
  await p.evaluate(() => { stopHere(); PLAY_ACTIONS.decide('DMO_open_treasury'); });
  const seen = [];
  for (const name of ['gov', 'economy', 'research', 'decisions', 'log']) seen.push(await p.evaluate((name) => { play.panel = ''; openPanel(name); if (name === 'gov') PLAY_ACTIONS.unfold('seat:political_advisor'); if (name === 'research') PLAY_ACTIONS.unfold('slot:0'); return document.body.innerText; }, name));
  eq(seen.join('\n').match(/.*[\u00e7\u011f\u0131\u015f\u0130\u011e\u015e].*/g) || [], [], 'Turkish text in the panels');
  eq(await p.evaluate(() => (document.body.innerText.match(/.*[\u00e7\u011f\u0131\u015f\u0130\u011e\u015e].*/g) || [])), [], 'Turkish text');
  await p.click('#tab-ref');
  eq(await p.evaluate(() => [Boolean(play.clock), document.getElementById('hud').offsetHeight]), [false, 0]);
});

check('a phone can play: the sheet makes room for time and events', async (p) => {
  await playMod(p);
  await p.evaluate(() => { document.querySelector('[data-id="DMO_new_constitution"]').scrollIntoView(); });
  const [x, y] = await centre(p, 'DMO_new_constitution');
  await p.touchscreen.tap(x, y);
  await p.tap('#drawer [data-p="begin"]');
  eq(await p.evaluate(() => [document.getElementById('drawer').classList.contains('hidden'), play.game.world.focus.id]), [true, 'DMO_new_constitution']);
  const box = await p.evaluate(() => { const r = document.getElementById('play-dock').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.bottom <= innerHeight]; });
  eq(box, [true, true, true], 'the controls fit');
  await p.evaluate(() => { stopHere(); play.game.fireEvent('DMO_events.1'); drawPlay(true); });
  await p.tap('#play-event .hoi4-ev-opt-btn');
  eq(await game(p, g => g.pending), null);
});

// The point of the page over the middle of a state.
const onMap = (p, id) => p.evaluate((id) => {
  const m = atlas.data, i = m.at.get(id), r = document.querySelector('.map-stage').getBoundingClientRect();
  return [r.x + (m.cx[i] - atlas.x) * atlas.k, r.y + (m.cy[i] - atlas.y) * atlas.k];
}, id);
const openMapOf = async (p) => {
  await playMod(p);
  await p.keyboard.press('m');
  await p.waitForFunction(() => atlas.data && atlas.data.dressed && !atlas.fly);
};
// The colour on the screen over a point of the page, from whichever canvas shows it.
const seen = async (p, [x, y]) => {
  const shot = await p.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return p.evaluate(async (b64) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = document.createElement('canvas').getContext('2d');
    c.drawImage(picture, 0, 0);
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, shot.toString('base64'));
};
const alike = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 14);
const rgbOf = (n) => [n & 255, n >> 8 & 255, n >> 16 & 255];
const tint = (p, id) => p.evaluate((id) => atlas.data.fill[atlas.data.at.get(id)], id);

check('the map shows who owns a state, and follows the game', async (p) => {
  await openMapOf(p);
  const [home, foreign] = [await tint(p, 901), await tint(p, 903)];
  await p.mouse.click(...await onMap(p, 901));
  eq(await p.evaluate(() => [document.getElementById('drawer-title').textContent, atlas.pick]), ['Capital Region', 901]);
  eq(home === foreign, false, 'two countries have one colour');
  await p.evaluate(() => { play.game.run('transfer_state = 903'); drawPlay(true); });
  await p.waitForTimeout(50);
  eq(await tint(p, 903), home, 'after the state changed hands');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  eq(await p.evaluate(() => atlas.open), false);
});

check('the graphics card and the worker draw the same map', async (p) => {
  // The browser of the checks has no graphics card; the processor may play it for once.
  await p.addInitScript(() => { let c; Object.defineProperty(window, 'MapPainter', { configurable: true, get: () => c, set: (v) => { c = v; c.anyDriver = true; } }); });
  await p.reload();
  await p.waitForFunction(() => Object.keys(state.refData.trees).length > 0);
  await p.keyboard.press('Escape');
  await openMapOf(p);
  eq(await p.evaluate(() => Boolean(atlas.painter)), true, 'WebGL 2 in this browser');
  const place = async () => { const [x, y] = await onMap(p, 904); return [x + 12, y + 18]; };
  const look = async () => { await p.waitForTimeout(350); return seen(p, await place()); };
  eq(alike(await look(), rgbOf(await tint(p, 904))), true, 'drawn by the graphics card');
  await p.evaluate(() => { play.game.run('transfer_state = 904'); drawPlay(true); });
  eq(alike(await look(), rgbOf(await tint(p, 901))), true, 'after the state changed hands');
  await p.keyboard.press('m');
  await p.evaluate(() => atlas.painter.gl.getExtension('WEBGL_lose_context').loseContext());
  await p.waitForFunction(() => !atlas.painter);
  await p.keyboard.press('m');
  await p.waitForFunction(() => atlas.data.base && !atlas.fly);
  eq(alike(await look(), rgbOf(await tint(p, 901))), true, 'the worker takes over');
});

check('the map asks the server for nothing while it is used', async (p) => {
  await openMapOf(p);
  await p.waitForFunction(() => play.trial && play.check);  // the mod is checked in the background; that is not the map
  const asked = [];
  p.on('request', (r) => { if (!r.url().includes('/api/version')) asked.push(r.url()); });  // whether a file was saved is asked now and then, map or not
  await p.mouse.move(640, 400);
  for (const d of [-300, -300, 200]) await p.mouse.wheel(0, d);
  await p.keyboard.press('d');
  await p.evaluate(() => { play.game.play(30); drawPlay(true); });
  for (const mode of ['relation', 'ideology', 'core', 'industry', 'resources', 'people', 'owner']) await p.click(`[data-p="map-mode"][data-v="${mode}"]`);
  await p.keyboard.press('m');
  await p.keyboard.press('m');
  await p.waitForTimeout(200);
  eq([asked, await p.evaluate(() => atlas.open)], [[], true]);
});

check('a state, a country and a town can be found on the map', async (p) => {
  await openMapOf(p);
  const find = async (text) => { await p.keyboard.press('Control+f'); await p.keyboard.type(text); return p.evaluate(() => [...document.querySelectorAll('#map-find button b')].map(b => b.textContent)); };
  eq(await find('hillf'), ['Hillford']);
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !atlas.fly);
  const town = await p.evaluate(() => { const t = atlas.data.towns.find(t => t.name === 'Hillford'), s = document.querySelector('.map-stage'); return [(t.x - atlas.x) * atlas.k / s.clientWidth, (t.y - atlas.y) * atlas.k / s.clientHeight]; });
  eq(town.map(v => v > 0.1 && v < 0.9), [true, true], 'the town is in view');
  eq((await find('903')).length, 1, 'by its number');
  await p.keyboard.press('Enter');
  eq(await p.evaluate(() => [atlas.pick, document.getElementById('map-find').classList.contains('hidden')]), [903, true]);
  await p.waitForFunction(() => !atlas.fly);
  await p.click('.owner-go');
  await p.waitForFunction(() => atlas.fly);
  eq(await find('zzz'), []);
  await p.keyboard.press('Escape');
  eq(await p.evaluate(() => [atlas.open, document.getElementById('map-find').classList.contains('hidden')]), [true, true], 'Esc closes the search first');
});

// The map in its war view, at war with the neighbour, with the given number of divisions in the capital.
const openWar = async (p, divisions) => {
  await openMapOf(p);
  await p.evaluate((n) => {
    const g = play.game, c = g.country(g.tag), [name] = Object.keys(c.arm[901].d);
    c.div[name] += n - c.arm[901].d[name]; c.arm[901].d[name] = n;
    act('test', g => g.setWar('DMN', true));
    g.takeStops();
    PLAY_ACTIONS['map-mode']('war');
  }, divisions);
  await p.waitForFunction(() => atlas.data && atlas.mode === 'war' && play.game.hasGround && !atlas.fly);
};

check('an order on the war map: pick the troops, then the state they attack', async (p) => {
  await openWar(p, 14);
  eq(await tint(p, 901) === await tint(p, 904), false, 'friend and enemy');
  await p.mouse.click(...await onMap(p, 901));
  eq(await p.evaluate(() => [atlas.pick, atlas.troops.size]), [901, 1]);
  await p.click('#drawer [data-p="aim"]');
  await p.mouse.click(...await onMap(p, 904));
  eq(await p.evaluate(() => [atlas.aim, Object.keys(play.game.world.bat)]), [false, ['904']], 'the attack');
  await p.click('#play-world');
  eq(await p.evaluate(() => [play.panel, /14|15/.test(document.getElementById('drawer-body').textContent)]), ['war', true]);
  await p.evaluate(() => PLAY_ACTIONS.halt(904));
  eq(await p.evaluate(() => Object.keys(play.game.world.bat)), []);
  await p.evaluate(() => { atlas.pick = 0; });
  await p.mouse.click(...await onMap(p, 901));
  await p.mouse.click(...await onMap(p, 902), { button: 'right' });
  eq(await p.evaluate(() => play.game.country('DMO').mov.map(m => m.to)), [902], 'the right button sends them');
});

check('a won war ends at the peace table', async (p) => {
  await openWar(p, 14);
  await p.evaluate(() => { const g = play.game; for (let i = 0; i < 400 && !g.world.deal; i++) { g.day(); handleStops(); while (g.pending) g.answer(0); } drawPlay(true); });
  eq(await p.evaluate(() => [Boolean(play.game.world.deal), play.panel]), [true, 'peace']);
  await p.keyboard.press(' ');
  eq(await p.evaluate(() => Boolean(play.clock)), false, 'time waits for the peace');
  const taken = () => p.evaluate(() => (play.terms.DMN || {}).take || []);
  if ((await taken()).includes(904)) await p.click('#drawer [data-p="claim"][data-v$="904"]');
  eq((await taken()).includes(904), false, 'left to the other side');
  await p.evaluate(() => closeDrawer());
  await p.keyboard.press(' ');
  eq([await p.evaluate(() => play.panel), (await taken()).includes(904)], ['peace', false], 'the terms are kept while the table is left');
  await p.click('#drawer [data-p="sign"], #drawer-foot [data-p="sign"]');
  eq(await p.evaluate(() => [play.game.world.deal, play.game.ownerOf(904), play.game.ownerOf(903), play.game.view().wars]), [null, 'DMN', 'DMO', []]);
});

check('a lost war can be taken back', async (p) => {
  await openWar(p, 1);
  const before = await p.evaluate(() => play.game.world.day);
  await p.evaluate(() => { const g = play.game; for (const id in g.country('DMO').arm) delete g.country('DMO').arm[id]; g.country('DMO').div = {}; for (let i = 0; i < 700 && !g.world.over; i++) { g.day(); handleStops(); while (g.pending) g.answer(0); } drawPlay(true); });
  eq(await p.evaluate(() => play.game.world.over > 0), true);
  eq(await p.evaluate(() => { mark('late in the war'); mark(''); return play.points.length > 1; }), true, 'one step back would still be in the war');
  await p.click('#play-event [data-p="before-war"]');
  eq(await p.evaluate((d) => [play.game.world.over, play.game.world.day <= d, play.game.view().wars, play.game.ownerOf(901)], before), [0, true, [], 'DMO']);
});

check('a letter waits for an answer', async (p) => {
  await playMod(p);
  await p.evaluate(() => { const g = play.game; g.setWar('DMN', true); g.world.mail.push({ k: 'peace', from: 'DMN', d: g.world.day }); g.takeStops(); drawPlay(true); });
  await p.waitForSelector('#play-event [data-p="reply"]');
  await p.keyboard.press(' ');
  eq(await p.evaluate(() => Boolean(play.clock)), false, 'time waits');
  await p.click('#play-event [data-p="reply"][data-v="1"], #play-event [data-p="reply"][data-v="yes"]');
  eq(await p.evaluate(() => [play.game.letter, play.game.view().wars]), [null, []]);
});

check('a country page tells what it thinks, and why something cannot be done', async (p) => {
  await playMod(p);
  await p.click('#play-world');
  await p.click('#drawer [data-p="go"][data-v="world"]');
  await p.click('#drawer [data-v="nation:DMN"]');
  const deals = await p.evaluate(() => [...document.querySelectorAll('#drawer [data-p="deal"]')].map(b => [b.dataset.v.split('|').pop().split(':').pop(), b.disabled]));
  eq(deals.length > 1, true, JSON.stringify(deals));
  await p.evaluate(() => { play.game.run('add_political_power = 900 set_politics = { ruling_party = fascism }'); drawPlay(true); });
  await p.click('#drawer [data-p="deal"][data-v*="justify"]');
  eq(await p.evaluate(() => play.game.justifying().on), 'DMN');
});

check('a phone gives orders and signs a peace', async (p) => {
  await openWar(p, 14);
  await p.touchscreen.tap(...await onMap(p, 901));
  await p.tap('#drawer [data-p="aim"]');
  await p.waitForFunction(() => atlas.aim && !atlas.fly);
  eq(await p.evaluate(() => document.getElementById('drawer').classList.contains('open')), false, 'the sheet makes room');
  await p.evaluate(() => { showStates([901, 904], false, 1); });
  await p.waitForFunction(() => !atlas.fly);
  await p.touchscreen.tap(...await onMap(p, 904));
  eq(await p.evaluate(() => Object.keys(play.game.world.bat)), ['904']);
  await p.evaluate(() => { const g = play.game; for (let i = 0; i < 400 && !g.world.deal; i++) { g.day(); handleStops(); while (g.pending) g.answer(0); } drawPlay(true); });
  await p.waitForSelector('[data-p="sign"]');
  await p.tap('[data-p="sign"]');
  eq(await p.evaluate(() => play.game.world.deal), null);
});

check('the map follows relations, and the name of a country', async (p) => {
  await openMapOf(p);
  await p.click('[data-p="map-mode"][data-v="relation"]');
  const before = await tint(p, 904);
  eq(await tint(p, 901) === before, false);
  await p.evaluate(() => { const t = play.game.ownerOf(904); play.game.run(`declare_war_on = { target = ${t} type = annex_everything }`); drawPlay(true); });
  eq(await tint(p, 904) === before, false, 'at war');
  await p.waitForFunction(() => atlas.data.names.length > 0);
  await p.evaluate(() => { play.game.countryName = (t) => `The ${t}`; drawPlay(true); });
  await p.waitForFunction(() => atlas.data.names.some(n => n.text === 'The DMO'));
});

check('a building can be ordered on the map', async (p) => {
  await openMapOf(p);
  await p.mouse.click(...await onMap(p, 901));
  await p.click('[data-p="build-at"][data-v="industrial_complex:901"]');
  eq(await game(p, g => g.economy().queue.map(q => [q.id || q.b, q.state])), [['industrial_complex', 'Capital Region']]);
});

check('a focus leads to its states on the map', async (p) => {
  await playMod(p);
  await p.click('.focus-card[data-id="DMO_border_forts"]');
  await p.click('[data-p="places"]');
  await p.waitForFunction(() => atlas.data && !atlas.fly);
  eq(await p.evaluate(() => [atlas.focus, document.querySelector('.map-key').innerText.includes('Border Forts')]), ['DMO_border_forts', true]);
});

check('production, trade and training work by hand', async (p) => {
  await playMod(p);
  await p.evaluate(() => openPanel('production'));
  await p.click('[data-p="unfold"][data-v="gear"]');
  await p.click('[data-p="make"][data-v="DMO_mountain_gun_equipment"]');
  const lack = () => game(p, g => Object.keys(g.production().lines.find(l => l.id === 'DMO_mountain_gun_equipment').lack).length);
  eq(await lack(), 1, 'tungsten is missing');
  await p.click('[data-p="trade"][data-v="tungsten:1"]');
  eq(await lack(), 0, 'tungsten is bought');
  await p.click('[data-p="go"][data-v="army"]');
  await p.click('[data-p="train"]');
  eq(await game(p, g => g.army().training.map(t => t.name || t.t)), ['Republican Guard']);
});

check('cards of a large tree are made when they come into view', async (p) => {
  await useDraft(p, Array.from({ length: 400 }, (_, i) => node(i, (i % 40) * 2, Math.floor(i / 40))));
  await p.evaluate(() => { state.scale = 1; state.tx = state.ty = 0; applyTransform(); });
  const cards = () => p.evaluate(() => document.querySelectorAll('.focus-card').length);
  eq(await cards() < 200, true, 'at first');
  await p.evaluate(() => { showFocus(getActiveNodes()[399]); });
  await p.waitForSelector('.focus-card[data-id="TST_399"]');
  // A card outside the view follows when its group is moved.
  await p.evaluate(() => { state.multiIds = new Set(getActiveNodes().map(n => n.id)); document.getElementById('mb-down').click(); state.scale = 0.1; state.tx = state.ty = 0; applyTransform(); });
  eq([await cards(), await at(p, 'TST_0'), await p.evaluate(() => { const [a, b] = ['TST_0', 'TST_39'].map(id => document.querySelector(`[data-id="${id}"]`).style.top); return a === b; })], [400, [0, 1], true]);
});

check('a phone shows the map and the state that was tapped', async (p) => {
  await playMod(p);
  await p.tap('#play-map');
  await p.waitForFunction(() => atlas.data && !atlas.fly);
  await p.touchscreen.tap(...await onMap(p, 902));
  await p.waitForFunction(() => !atlas.fly);
  eq(await p.evaluate(() => atlas.pick), 902);
  const [, y] = await onMap(p, 902);
  eq(await p.evaluate((y) => y < document.getElementById('drawer').getBoundingClientRect().top, y), true, 'the state is above the sheet');
});

// ----- the studio's own world, without a mod and without the game

const chosen = async (p, tag) => { await p.click(`.pick-card[data-tag="${tag}"]`); await p.waitForFunction((tag) => play.game && play.tag === tag && !play.loading && !play.waiting, tag, { timeout: 15000 }); };

check('without a mod: a country is chosen, played and found again', async (p) => {
  await p.waitForSelector('.pick-card[data-tag="TUR"]');
  eq(await p.evaluate(() => [state.tab, document.querySelectorAll('.pick-card').length > 70, $('pick-close').checkVisibility()]), ['play', true, false]);
  await p.fill('#pick-find', 'turk');
  eq(await p.evaluate(() => [...document.querySelectorAll('.pick-card')].map(c => c.dataset.tag)), ['TUR'], 'search');
  await chosen(p, 'TUR');
  eq(await p.evaluate(() => [play.src, play.nodes.length > 30, document.querySelectorAll('.focus-card').length > 5, play.game.hasGround, play.game.world.hist]), ['world', true, true, true, true]);
  await p.evaluate(() => { play.game.begin(play.nodes.find(n => play.game.status(play.game.byId.get(n.id)) === 'open').id); advance(play.game.world.day + 90, false); saveGame(); });
  const was = await p.evaluate(() => [play.game.world.day, Object.keys(play.game.world.done || {}).length]);
  await p.click('#play-map');
  await p.waitForFunction(() => atlas.data && atlas.data.ids.length > 800);
  await p.reload();
  await p.waitForFunction(() => play.game && !play.loading);
  eq(await p.evaluate(() => [play.game.world.day, play.tag, $('play-pick').classList.contains('hidden')]), [was[0], 'TUR', true]);
});

check('without a mod: the headlines pass by, and history can be turned off', async (p) => {
  await p.click('#pick-world [data-calm=""]');
  await chosen(p, 'SWE');
  await p.evaluate(() => { play.game.begin(play.nodes.find(n => play.game.status(play.game.byId.get(n.id)) === 'open').id); while (!play.game.log.some(x => x.kind === 'news')) play.game.day(); drawPlay(true); });
  eq(await p.evaluate(() => [$('play-news').classList.contains('on'), $('play-news').textContent.length > 12]), [true, true]);
  await p.click('#play-world');
  await p.click('#drawer [data-auto="history"]');
  eq(await p.evaluate(() => play.game.world.hist), false);
  await p.click('#play-new');
  await p.uncheck('#pick-history');
  await p.click('[data-date^="1939"]');
  eq(await p.evaluate(() => [...document.querySelectorAll('.pick-card')].some(c => c.dataset.tag === 'AUS')), false, 'Austria in 1939');
  await chosen(p, 'POL');
  eq(await p.evaluate(() => [play.game.world.hist, FocusSim.dateOf(play.game.world.day)[0]]), [false, 1939]);
});

check('without a mod: a game that was left can be continued or begun again', async (p) => {
  await chosen(p, 'SWE');
  await p.evaluate(() => { advance(play.game.world.day + 20, false); });
  const day = await p.evaluate(() => play.game.world.day);
  await p.click('#play-new');
  await chosen(p, 'NOR');
  for (const [answer, want] of [['old', day], ['new', day - 20]]) {
    if (await p.evaluate(() => $('play-pick').classList.contains('hidden'))) await p.click('#play-new');
    await p.click('.pick-card[data-tag="SWE"]');
    await p.click(`#ask-modal button:text-is("${answer === 'old' ? 'Continue' : 'Start over'}")`);
    await p.waitForFunction(() => play.game && play.tag === 'SWE' && !play.loading && !play.waiting && $('play-pick').classList.contains('hidden'));
    eq(await p.evaluate(() => play.game.world.day), want, answer);
  }
});

// Germany in 1939, at war with Poland, with the ground known.
const atWar = async (p) => {
  await p.waitForSelector('.pick-card');
  await p.click('[data-date^="1939"]');
  await chosen(p, 'GER');
  await p.evaluate(() => { play.game.setHistory(false); play.game.setWar('POL', true); for (let i = 0; i < 12; i++) { play.game.day(); while (play.game.pending) play.game.answer(0); } play.game.takeStops(); drawPlay(true); });
};
const openPage = async (p, button, page) => { if (await p.evaluate((b) => !$('drawer').querySelector(`[data-p="go"][data-v="${b}"]`), page)) await p.click(button); await p.click(`#drawer [data-p="go"][data-v="${page}"]`); };

check('without a mod: planes and ships are spread by hand, and given back', async (p) => {
  await atWar(p);
  await openPage(p, '#play-world', 'air');
  eq(await p.evaluate(() => [play.game.airView().byHand, document.querySelectorAll('#drawer .zone').length > 0]), [false, true]);
  await p.click('#drawer [data-auto="share:air"]');
  await p.click('#drawer .zone:first-child [data-p="weigh"][data-v$=":3"]');
  eq(await p.evaluate(() => [play.game.airView().byHand, document.querySelector('#drawer .zone [data-p="weigh"][data-v$=":3"]').getAttribute('aria-pressed')]), [true, 'true']);
  await p.click('#drawer [data-p="raid"][data-v="raid"]');
  eq(await p.evaluate(() => play.game.airView().order), 'raid');
  await openPage(p, '#play-world', 'sea');
  await p.click('#drawer [data-auto="share:sea"]');
  await p.waitForSelector('#drawer [data-p="weigh"]');
  const none = '#drawer [data-p="weigh"][data-v$=":0"][aria-pressed="false"]';
  for (let n = 0; n < 20; n++) {
    const v = await p.evaluate((q) => (document.querySelector(q) || { dataset: {} }).dataset.v, none);
    if (!v) break;
    await p.click(`#drawer [data-p="weigh"][data-v="${v}"]`);
    await p.waitForFunction((v) => !document.querySelector(`#drawer [data-v="${v}"][aria-pressed="false"]`), v);
  }
  eq(await p.evaluate(() => [play.game.seaView().byHand, play.game.seaView().seas.some(s => s.share[0])]), [true, false], 'all ships in port');
  await p.click('#drawer [data-auto="share:sea"]');
  eq(await p.evaluate(() => [play.game.seaView().byHand, play.game.seaView().seas.some(s => s.share[0])]), [false, true]);
});

check('without a mod: a commander gets a front, a doctrine is adopted', async (p) => {
  await atWar(p);
  await openPage(p, '#play-world', 'commanders');
  eq(await p.evaluate(() => [...document.querySelectorAll('#drawer [data-assign]')].every(s => s.disabled)), true, 'the generals choose');
  await p.click('#drawer [data-auto="generals"]');
  const id = await p.evaluate(() => play.game.commandersView().list.find(g => g.kind === 'land' && !g.marshal).id);
  await p.selectOption(`#drawer [data-assign="${id}"]`, 'POL');
  eq(await p.evaluate((id) => play.game.commandersView().list.find(g => g.id === id).at, id), 'POL');
  await openPage(p, '#play-economy', 'doctrines');
  await p.evaluate(() => { play.game.world.c.GER.xp[0] = 400; drawPlay(true); });
  await p.click('#drawer .play-card .top');
  await p.click('#drawer [data-p="adopt"]');
  eq(await p.evaluate(() => [play.game.doctrinesView().ways.filter(w => w.begun).length, play.game.world.c.GER.xp[0] < 400]), [1, true]);
  // The way that has begun is open until it is folded.
  const folds = [];
  for (let n = 0; n < 3; n++) {
    await p.click('#drawer .play-card.hot .top');
    folds.push(await p.getAttribute('#drawer .play-card.hot .top', 'aria-expanded'));
  }
  eq(folds, ['false', 'true', 'false']);
});

check('without a mod: the map shows who rules the sky and the sea', async (p) => {
  await atWar(p);
  await p.click('#play-map');
  await p.waitForFunction(() => atlas.data && atlas.data.ids.length > 800);
  for (const mode of ['sky', 'sea']) {
    await p.click(`[data-p="map-mode"][data-v="${mode}"]`);
    eq(await p.evaluate((what) => { const at = play.game.whose(what); return play.game.world.s && [...atlas.data.ids].some(id => Math.abs(at(id)) > 0.15); }, mode === 'sky' ? 'sky' : 'wet'), true, mode);
  }
});

// The answer of a route, with something changed in it.
const changed = (p, path, change) => p.route((u) => u.pathname === path, async (route) => {
  try {
    const res = await route.fetch(), json = await res.json();
    change(json);
    await route.fulfill({ json });
  } catch (e) { if (!/disposed|closed/.test(e.message)) throw e; }  // the check was over before the answer came
});
const misspelt = (json) => { const f = Object.values(json.trees).flatMap(t => t.focuses).find(x => /add_political_power/.test(x.reward)); f.reward = f.reward.replace('add_political_power', 'add_politcal_power'); };
const typed = async (p, line) => {
  await p.fill('#play-line', line);
  await p.press('#play-line', 'Enter');
  return p.evaluate(() => { const { list, bad } = play.typed[play.typed.length - 1]; return [list.join(' | '), bad]; });
};

check('the report names the mistakes in the files of the mod and the misspelt commands', async (p) => {
  await changed(p, '/api/trees', misspelt);
  await changed(p, '/api/check', (json) => { json.issues.unshift(['bad', 'unknown', 'events/DMO_events.txt', 12, 'focus', 'DMO_nowhere', 'DMO_somewhere']); });
  await p.reload();
  await p.waitForFunction(() => !state.loading && Object.keys(state.refData.trees).length > 0);
  await p.keyboard.press('Escape');
  await playMod(p);
  await p.click('#play-report');
  await p.waitForFunction(() => play.trial && play.check && !$('drawer-body').textContent.includes('Reading'));
  const text = await p.innerText('#drawer-body');
  for (const part of ['events/DMO_events.txt', 'Line 12', 'DMO_nowhere', 'Did you mean DMO_somewhere?', 'add_politcal_power', 'Did you mean add_political_power?']) eq(text.includes(part), true, part);
  eq(await p.evaluate(() => Number(($('play-report').querySelector('.badge, .count') || {}).textContent) >= 2), true, 'the badge of the button');
});

check('the command line runs a line, tells what changed and says what is wrong with it', async (p) => {
  await playMod(p);
  await p.click('#play-world');
  await p.evaluate(() => PLAY_ACTIONS.go('tools'));
  const start = await game(p, g => g.world.day);
  eq(/Political Power: \d+ → \d+/.test((await typed(p, 'add_political_power = 50'))[0]), true, 'an effect');
  eq(await typed(p, 'add_politcal_power = 50'), ['add_politcal_power is not recognised. Did you mean add_political_power?', true]);
  eq(await typed(p, '? has_war = yes'), ['False', true]);
  eq((await typed(p, 'day 3'))[1], false);
  eq(await game(p, g => g.world.day) - start, 3, 'days');
  eq((await typed(p, 'event nowhere.1'))[1], true);
  eq((await typed(p, 'focus DMO_new_constitution'))[1], false);
  eq(await game(p, g => g.status(g.byId.get('DMO_new_constitution'))), 'done');
  await p.press('#play-line', 'ArrowUp');
  eq(await p.inputValue('#play-line'), 'focus DMO_new_constitution', 'the line before');
});

check('a file saved in an editor reaches the running game', async (p) => {
  await playMod(p);
  await game(p, (g) => { g.play(40); while (g.pending) g.answer(0); });
  const day = await game(p, g => g.world.day);
  await changed(p, '/api/version', (json) => { json.version += '-new'; });
  await changed(p, '/api/trees', (json) => { json.version += '-new'; misspelt(json); });
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await p.waitForFunction(() => play.game && !play.waiting && play.data.focuses.some(f => /add_politcal_power/.test(f.reward)));
  eq(await game(p, g => g.world.day), day, 'the day');
  await p.waitForFunction(() => play.trial && play.trial.strange.some(x => x.key === 'add_politcal_power'));
});

check('a saved file is noticed while the page stays in view, and time runs on', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS.begin('DMO_new_constitution'); stopHere(); play.speed = 0; startClock(); });
  eq(await p.evaluate(() => play.clock > 0), true, 'time runs');
  await changed(p, '/api/version', (json) => { json.version += '-new'; });
  await changed(p, '/api/trees', (json) => { json.version += '-new'; misspelt(json); });
  await p.waitForFunction(() => play.game && play.data.focuses.some(f => /add_politcal_power/.test(f.reward)), null, { timeout: 12000 });
  await p.waitForFunction(() => play.clock > 0 && !play.waiting);
});

check('without a mod: a continuous focus opens after ten others and can be begun and ended', async (p) => {
  await p.waitForSelector('.pick-card');
  await chosen(p, 'TUR');
  await p.click('#play-now [data-v="steady"]');
  eq(await p.$$eval('#drawer-body .play-card [data-p="steady"]', list => list.map(b => b.disabled)), Array(6).fill(true));
  await p.evaluate(() => { for (const f of [...play.game.byId.values()].slice(0, 10)) play.game.complete(f.id); while (play.game.pending) play.game.answer(0); drawPlay(true); });
  await p.click('#drawer-body [data-v="WORLD_steady_drill"]');
  eq(await game(p, (g) => [g.world.steady, g.sums().mods.training_time_factor]), ['WORLD_steady_drill', -0.15]);
  await p.waitForFunction(() => /Months of Drill/.test(document.querySelector('#play-now').innerText));
  await p.click('#drawer-body .play-card.can [data-p="steady"]');
  eq(await game(p, (g) => g.world.steady), '');
});

check('without a mod: a civil war is on the map and in the headlines', async (p) => {
  await p.waitForSelector('.pick-card');
  await chosen(p, 'SPR');
  await p.click('#play-world');
  await p.evaluate(() => PLAY_ACTIONS.go('tools'));
  await p.fill('#play-line', 'civil war communism 0.4');
  await p.press('#play-line', 'Enter');
  const [name, wars] = await game(p, (g) => { const r = Object.keys(g.world.c).find(t => g.world.c[t].was); return [g.countryName(r), g.world.c[r].wars]; });
  eq([name, wars], ['Spain (Communism)', ['SPR']]);
  await p.evaluate(() => PLAY_ACTIONS.go('war'));
  eq((await p.innerText('#drawer-body')).includes('Spain (Communism)'), true, 'in the war room');
  await p.evaluate(() => { for (let i = 0; i < 30; i++) { play.game.day(); while (play.game.pending) play.game.answer(0); } drawPlay(true); });
});

// Observer mode: nobody is played.
const watchAll = async (p) => {
  await p.waitForSelector('.pick-card');
  await p.click('.pick-watch');
  await p.waitForFunction(() => play.game && play.src === 'watch' && !play.loading && !play.waiting && atlas.data, null, { timeout: 15000 });
};
// Goes on to a day as fast as the computer can.
const rushTo = async (p, date) => { await p.evaluate((date) => rush(FocusSim.dayOf(date)), date); await p.waitForFunction(() => !play.clock, null, { timeout: 40000 }); };

check('without a mod: in observer mode the world plays itself on the map', async (p) => {
  await watchAll(p);
  eq(await p.evaluate(() => [play.game.watched, atlas.open, /\d+ countries/.test($('hud').innerText), $('play-gov') ? $('play-gov').checkVisibility() : false]), [true, true, true, false]);
  await rushTo(p, '1937.6.1');
  eq(await p.evaluate(() => [FocusSim.dateOf(play.game.world.day).join('.'), play.game.pending, play.game.nationView('GER').done.length > 3, play.game.nationView('SWE').done.length > 3]), ['1937.6.1', null, true, true]);
  // Nothing can be ordered, not even from a page that was open before.
  await p.evaluate(() => PLAY_ACTIONS.go('tools'));
  eq(await p.evaluate(() => [play.panel, $('drawer').querySelector('[data-p="adjust"]')]), ['powers', null]);
  await p.evaluate(() => hidePanel());
  // The powers, a country and its tree.
  await p.evaluate(() => PLAY_ACTIONS.go('powers'));
  eq(await p.evaluate(() => [document.querySelectorAll('#drawer svg path').length > 4, document.querySelectorAll('#drawer [data-p="look"]').length > 20]), [true, true], 'the chart and the list');
  await p.click('#drawer [data-p="look"][data-v="GER"]');
  eq((await p.innerText('#drawer')).includes('Germany'), true, 'the country');
  await p.click('#drawer [data-p="tree"]');
  eq(await p.evaluate(() => [atlas.open, play.eye, play.nodes.length > 30, document.querySelectorAll('.focus-card').length > 0]), [false, 'GER', true, true], 'the tree');
  // Nothing can be ordered: a focus of another country only shows itself.
  const day = await p.evaluate(() => JSON.stringify(play.game.focusOf('GER')));
  await p.waitForTimeout(800);  // the tree glides to the focus under way
  await p.evaluate(() => { const r = $('viewport').getBoundingClientRect(); const card = [...document.querySelectorAll('.focus-card')].find(c => { const b = c.getBoundingClientRect(); return b.left > r.left && b.right < r.right && b.top > r.top && b.bottom < r.bottom; }); card.dataset.pick = '1'; });
  await p.click('.focus-card[data-pick]', { timeout: 3000 });
  eq(await p.evaluate(() => [Boolean($('drawer').querySelector('[data-p="begin"]')), JSON.stringify(play.game.focusOf('GER'))]), [false, day]);
});

check('without a mod: an observed world is found again after the page is closed', async (p) => {
  await watchAll(p);
  await rushTo(p, '1936.9.1');
  await p.evaluate(() => { play.eye = 'TUR'; return saveGame(); });
  const was = await p.evaluate(() => [play.game.world.day, JSON.stringify(play.game.world.c.GER.done || {}).length]);
  await p.reload();
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting);
  eq(await p.evaluate(() => [play.src, play.game.watched, play.game.world.day, JSON.stringify(play.game.world.c.GER.done || {}).length]), ['watch', true, ...was]);
  // And one can go back in time.
  await p.click('#play-back');
  eq(await p.evaluate((day) => play.game.world.day < day, was[0]), true, 'earlier');
});

check('without a mod: a great moment stops the clock, shows its window and goes on', async (p) => {
  await watchAll(p);
  await p.evaluate(() => { play.show.level = 'all'; play.speed = 4; startClock(); });
  await p.waitForSelector('#play-super:not(.hidden) canvas', { timeout: 20000 });
  await p.waitForFunction(() => window.FocusSuper);
  const day = await p.evaluate(() => play.game.world.day);
  eq(await p.evaluate(() => [play.clock, Boolean(play.moment.title && play.moment.text), $('play-super').innerText.includes(play.moment.title)]), [0, true, true]);
  // The picture is drawn: more than one colour.
  await p.waitForFunction(() => { const c = $('play-super').querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < d.length; i += 4000) seen.add(`${d[i]} ${d[i + 1]} ${d[i + 2]}`); return seen.size > 12; });
  await p.click('#play-super [data-p="sound"]');
  eq(await p.evaluate(() => play.show.sound), false, 'without sound');
  await p.keyboard.press('Space');
  await p.waitForFunction((day) => $('play-super').classList.contains('hidden') || play.game.world.day > day, day);
  await p.waitForFunction((day) => play.game.world.day > day, day, { timeout: 20000 });
  // All of them are kept on their own page and can be opened again.
  await p.evaluate(() => { play.show.level = 'off'; closeMoments(); pauseClock(); PLAY_ACTIONS.go('supers'); });
  await p.locator('#drawer .moment, #drawer [data-p="moment"]').first().click();
  eq(await p.evaluate(() => Boolean(play.moment && play.moment.title)), true, 'opened again');
  await p.keyboard.press('Escape');
  eq(await p.evaluate(() => [play.moment, $('play-super').classList.contains('hidden')]), [null, true]);
});

// Two moments that nobody has to wait for; the bar of their window runs out in a third of a second.
const showMoments = (p, go = true) => p.evaluate((go) => {
  play.show.level = 'off';
  for (const [k, title] of [['fall', 'First'], ['bloc', 'Second']]) play.moments.push({ k, a: 'GER', b: 'ENG', title, text: 'x', day: play.game.world.day });
  openMoment(go);
  const bar = $('play-super').querySelector('.super-bar');
  if (bar) bar.style.setProperty('--t', '0.3s');
}, go);
const momentOf = (p) => p.evaluate(() => (play.moment ? play.moment.title : null));

check('without a mod: the window of a great moment has the keys to itself, waits behind other windows and ends with Esc', async (p) => {
  await watchAll(p);
  await rushTo(p, '1936.5.10');
  await p.mouse.move(5, 5);
  // The clock would go on by itself; behind the help it waits.
  await p.evaluate(() => openModal('help-modal'));
  await showMoments(p);
  await p.waitForTimeout(700);
  eq([await momentOf(p), await p.evaluate(() => play.clock)], ['First', 0], 'behind the help');
  await p.evaluate(() => closeModals());
  await p.waitForFunction(() => play.moment && play.moment.title === 'Second', null, { timeout: 3000 });
  const day = await p.evaluate(() => play.game.world.day);
  for (const key of ['ArrowLeft', 'm', '1']) await p.keyboard.press(key);
  eq([await momentOf(p), await p.evaluate(() => [play.game.world.day, atlas.open])], ['Second', [day, true]], 'keys');
  await p.keyboard.press('Escape');
  eq([await momentOf(p), await p.evaluate(() => play.clock)], [null, 0]);
  // One Esc closes them all.
  await showMoments(p);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  eq([await momentOf(p), await p.evaluate(() => [play.moments.length, play.clock, play.game.world.day])], [null, [0, 0, day]], 'all of them');
  // Whoever has just moved the map keeps the place.
  await p.evaluate(() => { atlas.touched = performance.now(); atlas.fly = null; });
  await showMoments(p);
  eq(await p.evaluate(() => Boolean(atlas.fly)), false, 'the view stays');
  // The sound button does not hold the bar.
  await p.click('#play-super [data-p="sound"]');
  await p.mouse.move(5, 5);
  await p.waitForFunction(() => !play.moment || play.moment.title === 'Second', null, { timeout: 3000 });
  await p.evaluate(() => { closeMoments(); pauseClock(); });
  // The arrow goes back a month, not to the start.
  const now = await p.evaluate(() => { drawPlay(true); return play.game.world.day; });
  await p.keyboard.press('ArrowLeft');
  const back = await p.evaluate(() => play.game.world.day);
  eq([back < now, now - back < 32], [true, true], 'a month');
  // A new game leaves nothing of the old one open.
  await showMoments(p);
  await p.evaluate(() => restart({ start: '1936.1.1' }));
  eq(await momentOf(p), null, 'a new game');
});

check('without a mod: a great moment passes without animations too, and time goes on after an answer', async (p) => {
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await watchAll(p);
  await p.mouse.move(5, 5);
  await showMoments(p);
  await p.waitForFunction(() => !play.moment || play.moment.title === 'Second', null, { timeout: 3000 });
  await p.evaluate(() => { closeMoments(); pauseClock(); });
  await showMoments(p, false);
  await p.evaluate(() => { startClock(); nextMoment(); nextMoment(); });
  eq(await p.evaluate(() => [play.moment, play.clock > 0]), [null, true]);
  // A long diary loses its first days, but none of its great moments.
  eq(await p.evaluate(() => {
    pauseClock();
    const { log, world } = play.game, line = (i) => ({ day: world.day, kind: 'news', text: String(i) });
    log.length = 0; log.push({ ...line(0), s: { k: 'fall' } }, ...Array.from({ length: 3000 }, (x, i) => line(i)));
    const kept = packGame().log;
    return [kept.length, Boolean(kept[0].s), packGame(true).log.length];
  }), [1501, true, 3001]);
});

check('without a mod: the film shows the world of every day, also after going back, and is saved as a video', async (p) => {
  await watchAll(p);
  await p.keyboard.press('f');
  await p.waitForFunction(() => /changed hands/.test((document.querySelector('.toast') || {}).textContent || ''));
  await rushTo(p, '1938.8.1');
  // What was written down day by day is the world of today, and it is small.
  const right = () => p.evaluate(() => { const { film, game } = play; return [film.rows.length > 5, film.ids.every((id, i) => film.tags[film.now[i]] === game.holderOf(id)), film.rows.every((r, i) => !i || r[0] > film.rows[i - 1][0])]; });
  eq(await right(), [true, true, true]);
  await p.evaluate(() => { const i = play.points.findIndex(x => x.day > FocusSim.dayOf('1937.3.1')); goTo(i); rush(FocusSim.dayOf('1937.12.1')); });
  await p.waitForFunction(() => !play.clock);
  eq(await right(), [true, true, true], 'after going back');
  await p.keyboard.press('f');
  await p.waitForFunction(() => atlas.film && atlas.film.day > play.film.from + 20);
  eq(await p.evaluate(() => [document.querySelectorAll('.film-race li').length, atlas.film.playing, $('map-film').getAttribute('aria-pressed')]), [6, true, 'true']);
  // By hand: the first day and the last one, from the keyboard.
  await p.keyboard.press('Space');
  await p.keyboard.press('End');
  eq(await p.evaluate(() => [atlas.film.playing, atlas.film.day === play.game.world.day, play.film.ids.every((id, i) => atlas.film.holder(i) === play.game.holderOf(id))]), [false, true, true], 'the last day');
  await p.keyboard.press('Home');
  eq(await p.evaluate(() => [atlas.film.day === play.film.from, play.film.first.every((no, i) => atlas.film.holder(i) === play.film.tags[no])]), [true, true], 'the first day');
  await p.keyboard.press('ArrowRight');
  eq(await p.evaluate(() => atlas.film.day - play.film.from), 30);
  // The video.
  await p.evaluate(() => { for (let i = 0; i < 2; i++) document.querySelector('.film [data-f="speed"]').click(); });
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('.film [data-f="save"]')]);
  eq([/^focus-studio-1936-1937\.(mp4|webm)$/.test(file.suggestedFilename()), require('fs').statSync(await file.path()).size > 20000], [true, true], 'video');
  await p.keyboard.press('Escape');
  eq(await p.evaluate(() => [atlas.film, atlas.open, document.querySelector('.film')]), [null, true, null], 'closed');
  // It is still there after the page was closed; and time ends it.
  await p.evaluate(() => saveGame());
  await p.reload();
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting && atlas.data);
  eq(await right(), [true, true, true], 'found again');
  await p.evaluate(() => { play.show.level = 'off'; return openFilm(); });
  await p.waitForFunction(() => atlas.film);
  await p.evaluate(() => startClock());
  eq(await p.evaluate(() => [atlas.film, play.clock > 0]), [null, true]);
});

// Whether the film fits the world: today it shows who holds what, its days follow each other, and none is later than today.
const filmFits = (p) => p.evaluate(() => { const { film, game } = play, { day } = game.world; return [film.ids.every((id, i) => film.tags[film.now[i]] === game.holderOf(id)), film.rows.every((r, i) => !i || r[0] > film.rows[i - 1][0]), film.rows.every(r => r[0] <= day), film.from <= day]; });
const FITS = [true, true, true, true];
const readAgain = async (p) => { await p.reload(); await p.waitForFunction(() => play.game && !play.loading && !play.waiting && atlas.data); };

check('without a mod: the film survives going back, a page that is closed early, and a save without it', async (p) => {
  await watchAll(p);
  await p.evaluate(() => { play.show.level = 'off'; });
  await rushTo(p, '1938.9.1');
  const shape = () => p.evaluate(() => { const { from, rows, tags, first } = packFilm(play.film, play.game.world.day); return JSON.stringify([from, rows, tags, first]); });
  // Back, closed, opened again: what came after that day was another story.
  await p.evaluate(() => goTo(play.points.findIndex(x => x.day > FocusSim.dayOf('1937.10.1'))));
  await readAgain(p);
  eq(await filmFits(p), FITS, 'gone back and opened again');
  await rushTo(p, '1938.6.1');
  eq(await filmFits(p), FITS, 'played on');
  // Closed again before the map was there: nothing is lost.
  await p.evaluate(() => saveGame());
  const had = await shape();
  let let_go;
  const held = new Promise(r => { let_go = r; });
  await p.route('**/api/map?*', async (route) => { await held; await route.continue().catch(() => {}); });
  await p.reload();
  await p.waitForFunction(() => play.game && play.waiting && !play.film);
  await p.evaluate(() => saveGame());
  let_go();
  await p.unroute('**/api/map?*');
  await readAgain(p);
  eq(await shape() === had, true, 'closed before the map was read');
  // One of another map with as many states does not fit.
  eq(await p.evaluate(() => { const kept = packFilm(play.film, play.game.world.day), { ids } = play.film; startFilm([ids[1], ids[0], ...ids.slice(2)], kept); const n = play.film.rows.length; startFilm(ids, kept); return [kept.rows.length > 0, n, play.film.rows.length === kept.rows.length]; }), [true, 0, true], 'another map');
  // A save without a film: it begins on the day of the save, or on an earlier one that is gone back to.
  await p.evaluate(() => { play.film = null; startFilm(atlas.data.ids); });
  eq(await p.evaluate(() => [play.film.from === play.game.world.day, play.film.rows.length]), [true, 0]);
  await p.evaluate(() => goTo(play.points.findIndex(x => x.day > FocusSim.dayOf('1937.3.1'))));
  await rushTo(p, '1937.12.1');
  eq(await filmFits(p), FITS, 'back before its first day');
});

check('without a mod: while the film is shown nothing else happens to the world', async (p) => {
  await watchAll(p);
  await p.evaluate(() => { play.show.level = 'off'; });
  await rushTo(p, '1937.12.1');
  // What was done today is in it.
  await p.evaluate(() => act('x', g => g.meddle('split', 'SOV')));
  await p.evaluate(() => { const ready = openFilm(); startClock(); return ready; });  // the clock was started while the film was on its way
  eq(await p.evaluate(() => { atlas.film.run(false); atlas.film.step(1e6); return [play.clock, play.film.ids.every((id, i) => (atlas.film.holder(i) || '') === (play.game.holderOf(id) || ''))]; }), [0, true], 'today');
  // A click on its line leaves the keys to the film.
  const line = await p.locator('.film-line input').boundingBox();
  await p.mouse.click(line.x + line.width * 0.4, line.y + line.height / 2);
  const at = await p.evaluate(() => atlas.film.day);
  await p.keyboard.press('ArrowRight');
  eq(await p.evaluate((at) => [Math.round(atlas.film.day - at), Math.round(Number(document.querySelector('.film-line input').value) - atlas.film.day), atlas.film.playing], at), [30, 0, false], 'a month on');
  await p.keyboard.press('Space');
  eq(await p.evaluate(() => atlas.film.playing), true, 'space');
  await p.keyboard.press('Space');
  // The search of the map stays closed; an order, another day or a chosen state end the film.
  await p.keyboard.press('Control+f');
  eq(await p.evaluate(() => [Boolean(atlas.film), $('map-find').checkVisibility()]), [true, false], 'no search');
  const ends = async (what, run) => { await p.evaluate(() => atlas.film || openFilm()); await p.waitForFunction(() => atlas.film); await p.evaluate(run); eq(await p.evaluate(() => atlas.film), null, what); };
  await ends('a state', () => pickState(play.film.ids[0]));
  await ends('a push', () => act('x', g => g.meddle('more', 'SWE')));
  await ends('a day', () => advance(play.game.world.day + 1, false));
});

check('without a mod: another world may be chosen while the film is being recorded', async (p) => {
  await watchAll(p);
  await p.evaluate(() => { play.show.level = 'off'; });
  await rushTo(p, '1938.4.1');
  await p.keyboard.press('f');
  await p.waitForFunction(() => atlas.film);
  await p.click('.film [data-f="save"]');
  await p.waitForFunction(() => atlas.film.taping && play.film.rows.some(r => atlas.film.day - r[0] > 1 && atlas.film.day - r[0] < 25), null, { polling: 'raf', timeout: 20000 });
  await p.evaluate(() => { choosePlay('world', 'TUR'); switchTab('play'); });
  await p.waitForFunction(() => play.game && play.tag === 'TUR' && !play.loading && !play.waiting, null, { timeout: 15000 });
  eq(await p.evaluate(() => [atlas.film, document.querySelector('.film')]), [null, null]);
});

check('without a mod: who watches can push a country and take it back', async (p) => {
  await watchAll(p);
  await rushTo(p, '1936.4.10');
  await p.evaluate(() => { place.sections.meddle = true; openPanel('nation:SWE'); });
  const sweden = () => p.evaluate(() => { const c = play.game.nationView('SWE'); return [c.factories.all, c.divisions]; }), was = await sweden();
  await p.click('#drawer [data-p="meddle"][data-v^="more:SWE"]');
  const now = await sweden();
  eq([now[0] > was[0], now[1] > was[1]], [true, true], 'stronger');
  await p.selectOption('#drawer [data-keep="meddle-foe"]', 'NOR');
  await p.click('#drawer [data-p="meddle"][data-v^="war:SWE"]');
  eq(await p.evaluate(() => play.game.country('SWE').wars.includes('NOR')), true, 'at war');
  await p.evaluate(() => closeMoments());
  await p.click('#play-back');
  eq(await p.evaluate(() => play.game.country('SWE').wars.length), 0, 'the war is taken back');
  await p.click('#play-back');
  eq(await sweden(), was, 'and the help');
});

check('without a mod: a state may be chosen on the map while another world is being fetched', async (p) => {
  await p.waitForSelector('.pick-card');
  await chosen(p, 'TUR');
  await p.evaluate(() => { if (!atlas.open) openMap(); });
  await p.waitForFunction(() => atlas.data);
  eq(await p.evaluate(() => {
    pickState(play.game.ownedBy ? play.game.ownedBy('TUR')[0] : Number(Object.keys(play.game.world.s)[0] || 1));
    const had = atlas.pick;
    document.getElementById('play-src-watch').click();
    const gone = !play.game;
    pickState(had);
    switchTab('draft'); switchTab('play');
    return [had > 0, gone, atlas.pick];
  }), [true, true, 0]);
  await p.waitForFunction(() => play.game && play.game.watched && !play.loading && !play.waiting);
});

check('without a mod: with full AI the others play their trees and the own country is yours', async (p) => {
  await p.click('#pick-world [data-calm=""]');
  await p.check('#pick-full');
  await chosen(p, 'TUR');
  for (const way of ['calm', 'live']) { await p.click(`#play-mode-${way}`); await p.waitForFunction((way) => !play.loading && !play.waiting && play.game && play.calm === (way === 'calm'), way, { timeout: 15000 }); }
  await p.evaluate(() => { for (let i = 0; i < 200; i++) { play.game.day(); while (play.game.pending) play.game.answer(0); } drawPlay(true); });
  eq(await p.evaluate(() => [play.src, play.full, play.game.watched, Object.keys(play.game.world.c.TUR.done).length, play.game.nationView('GER').done.length > 1, play.nodes.length > 30]), ['world', true, false, 0, true, true]);
});

check('the countries of a mod can be observed, with its drafts and its own super events', async (p) => {
  await changed(p, '/api/play', (json) => { const e = json.events.find(x => x.id === 'DMO_events.1'); e.title = 'SUPEREVENT: The Republic Stands'; e.picture = 'GFX_super_event_republic'; });
  await p.click('#tab-play');
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting);
  await p.click('#play-src-watch');
  await p.waitForFunction(() => play.src === 'watch' && play.game && play.game.watched && !play.loading && !play.waiting);
  await rushTo(p, '1937.1.1');
  eq(await p.evaluate(() => [play.game.nationView('DMO').done.length >= 2, play.game.log.filter(x => x.s && x.s.k === 'mod').map(x => x.s.title)[0]]), [true, 'SUPEREVENT: The Republic Stands']);
  await p.click('#play-report');
  await p.waitForFunction(() => play.check && !$('drawer-body').textContent.includes('Reading'));
  // Back to playing: the mod's country is asked again.
  await p.click('#play-src-mod');
  await p.waitForFunction(() => play.src === 'mod' && play.game && !play.game.watched && !play.loading && !play.waiting);
  eq(await p.evaluate(() => [play.tag, play.game.tag]), ['DMO', 'DMO']);
});

check('a phone fits every page of the observer and the window of a great moment', async (p) => {
  await playMod(p);
  await p.evaluate(() => { choosePlay('watch', OBSERVER); switchTab('play'); });
  await p.waitForFunction(() => play.game && play.game.watched && !play.loading && !play.waiting);
  await rushTo(p, '1937.1.1');
  for (const page of ['powers', 'wars', 'blocs', 'log', 'supers', 'nation:DMO']) {
    await p.evaluate((v) => PLAY_ACTIONS.go(v), page);
    eq(await p.evaluate(() => { const b = $('drawer-body'); return [b.scrollWidth <= b.clientWidth + 1, b.textContent.length > 20]; }), [true, true], page);
  }
  await p.evaluate(() => { play.show = { level: 'all', sound: false }; play.moments = [{ day: play.game.world.day, k: 'war', title: 'War: Demo Republic - Northern Kingdom', text: 'x '.repeat(90), a: 'DMO', b: 'DMN' }]; openMoment(false); });
  eq(await p.evaluate(() => { const r = $('play-super').firstElementChild.getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight + 1]; }), [true, true, true, true], 'the window');
  await p.tap('#play-super [data-p="moment-next"]');
  eq(await p.evaluate(() => play.moment), null);
});

check('a phone fits every page of the war and the economy', async (p) => {
  await playMod(p);
  await p.evaluate(() => play.game.setWar('DMN', true));
  for (const [button, pages] of [['#play-world', ['war', 'air', 'sea', 'commanders', 'world']], ['#play-economy', ['economy', 'production', 'army', 'research', 'doctrines']]]) for (const page of pages) {
    await p.evaluate(([b, v]) => PLAY_ACTIONS.go(v), [button, page]);
    eq(await p.evaluate(() => { const b = $('drawer-body'); return [play.panel, b.scrollWidth <= b.clientWidth + 1, b.textContent.length > 20]; }), [page, true, true], page);
  }
});

/* ----- trying a mod: the quiet world, the laboratory of a state, scenarios */

const lot = (p) => p.evaluate(() => ['full', 'hurt', 'busy', 'free'].map(k => document.querySelectorAll(`#drawer .lot.${k}`).length));
check('the laboratory fills, damages and empties the places of a state, and every step can be taken back', async (p) => {
  await playMod(p);
  await p.keyboard.press('t');
  await p.waitForSelector('#drawer .lots');
  eq(await lot(p), [7, 0, 0, 3], 'as the state begins');
  await p.click('#drawer .lot.free');
  await p.click('#drawer [data-p="lab"][data-v*="type = arms_factory level = 1 instant_build"]');
  eq(await lot(p), [8, 0, 0, 2], 'one more');
  await p.click('#drawer .lot.full[data-v="arms_factory"]');
  await p.click('#drawer [data-p="lab"][data-v="damage_building = { type = arms_factory damage = 1 }"]');
  eq(await lot(p), [7, 1, 0, 2], 'one is damaged');
  await p.click('#drawer [data-p="lab"][data-v="add_building_construction = { type = arms_factory level = 1 }"]');
  eq(await lot(p), [7, 1, 1, 1], 'one is being built');
  await p.click('#drawer [data-p="hurry-all"]');
  await p.click('#drawer [data-p="mend"]');
  eq(await lot(p), [9, 0, 0, 1], 'finished and repaired');
  await p.fill('#drawer [data-level="arms_factory"]', '0');
  await p.press('#drawer [data-level="arms_factory"]', 'Enter');
  eq((await lot(p))[0], 5, 'a number is typed');
  for (let i = 0; i < 3; i++) await p.click('#drawer [data-p="undo"]');
  eq(await lot(p), [7, 1, 1, 1], 'three steps back');
  eq(await p.evaluate(() => [doneLines().length, play.did.length]), [3, 6], 'what was taken back does not count');
  await p.selectOption('#drawer [data-cat]', 'town');
  eq(await p.evaluate(() => play.game.stateLab(901).cat), 'town');
});

check('the laboratory finds a state, and its modifiers, flags and owner can be changed', async (p) => {
  await playMod(p);
  await p.evaluate(() => openPanel('slots'));
  await p.fill('#drawer [data-keep="stateFind"]', '903');
  await p.click('#drawer [data-p="lab-state"]');
  eq(await p.evaluate(() => [play.panel, play.game.stateLab(903).places.total]), ['slots:903', await p.evaluate(() => play.game.stateLab(903).places.total)]);
  const before = await p.evaluate(() => play.game.stateLab(903).places.total);
  await p.evaluate(() => { document.querySelectorAll('#drawer [data-sec]').forEach(d => { d.open = true; }); });
  await p.fill('#drawer [data-keep="ownMod"]', 'local_building_slots = 2');
  await p.click('#drawer [data-p="add-mod"]');
  eq(await p.evaluate(() => play.game.stateLab(903).places.total), before + 2, 'a modifier of my own');
  await p.fill('#drawer [data-keep="labFlag"]', 'my_flag');
  await p.click('#drawer [data-p="add-flag"]');
  eq(await p.evaluate(() => play.game.stateLab(903).flags), ['my_flag']);
  await p.selectOption('#drawer [data-keep="labTag"]', 'DMO');
  await p.click('#drawer [data-p="lab-tag"][data-v="give"]');
  eq(await p.evaluate(() => play.game.ownerOf(903)), 'DMO');
});

check('a scenario is written from what was done and from a focus, runs in a worker and tells what went wrong', async (p) => {
  await playMod(p);
  await p.evaluate(() => { openPanel('slots:901'); labRun('add_building_construction = { type = arms_factory level = 1 instant_build = yes }'); });
  await p.click('#drawer [data-p="state-test"]');
  await p.waitForFunction(() => !play.testing && [...play.tests.values()].some(r => r.ok && r.asked > 1));
  eq(await p.evaluate(() => scenarios().map(x => /\? 901 = \{ arms_factory > 2 \}/.test(x.text))), [true], 'what was built is asked for');
  await p.fill('#drawer [data-keep="testFocus"]', 'DMO_state_industry');
  await p.click('#drawer [data-p="test-focus"]');
  await p.waitForFunction(() => !play.testing && play.tests.size === 2);
  eq(await p.evaluate(() => [...play.tests.values()].map(r => r.ok)), [true, true]);
  await p.fill('#drawer [data-test]', 'focus DMO_state_industry\n? has_idea = DMO_not_there');
  await p.click('#drawer .btn-primary[data-p="test"][data-v]:not([data-v=""])');
  await p.waitForSelector('#drawer .step-line.no');
  eq(await p.textContent('#play-lab .badge'), '1');
  await p.click('#drawer [data-p="test-all"]');
  await p.waitForFunction(() => !play.testing && play.tests.size === 6);
  eq(await p.evaluate(() => [...play.tests.values()].filter(r => !r.ok).length), 1, 'one for every other focus, and all of them hold');
});

check('the quiet world leaves everything to the mod and me; the living one goes on from there', async (p) => {
  await playMod(p);
  eq(await p.evaluate(() => [play.calm, play.game.world.live, play.game.world.calm, $('play-mode-calm').classList.contains('on')]), [true, 0, 1, true]);
  await p.evaluate(() => { play.game.run('add_political_power = 77'); });
  const pp = await p.evaluate(() => play.game.view().pp);
  await p.click('#play-mode-live');
  await p.waitForFunction(() => !play.loading && play.game && !play.game.world.calm);
  eq(await p.evaluate(() => [play.calm, play.game.world.live, play.game.view().pp]), [false, 1, pp], 'the same game');
  await p.evaluate(() => saveGame());
  await p.reload();
  await p.waitForFunction(() => !state.loading && Object.keys(state.refData.trees).length > 0);
  await p.keyboard.press('Escape');
  await playMod(p);
  eq(await p.evaluate(() => play.calm), false, 'a saved game keeps its world');
});

check('with a mod only the mod plays, whatever the world; the rest comes on demand and can go again', async (p) => {
  await playMod(p);
  const seen = () => p.evaluate(() => [play.extra, play.data.play.extra, Boolean(play.data.play.left), (play.data.play.history || []).length, Boolean(play.data.play.tree)]);
  const ready = (on) => p.waitForFunction((on) => !play.loading && !play.waiting && play.game && play.data.play.extra === on, on);
  eq(await seen(), [false, false, true, 0, false]);
  await p.click('#play-mode-live');
  await p.waitForFunction(() => !play.loading && !play.waiting && play.game && !play.game.world.calm);
  eq(await seen(), [false, false, true, 0, false], 'the living world brings nothing of its own along either');
  await p.click('#play-report');
  await p.click('[data-p="extra"]');
  await ready(true);
  eq(await seen(), [true, true, false, 0, true]);
  await p.evaluate(() => saveGame());
  await p.evaluate(() => { play.game.run('add_political_power = 33'); });
  const pp = await p.evaluate(() => play.game.view().pp);
  await p.click('[data-p="extra"]');
  await ready(false);
  eq(await p.evaluate(() => play.game.view().pp), pp, 'the same game goes on');
  // A whole file of events is switched off, and stays so.
  await p.evaluate(() => { play.inputs['open:play-files'] = true; openPanel('report'); });
  const n = await p.evaluate(() => play.data.events.length), file = 'events/DMO_events.txt';
  await p.evaluate((file) => PLAY_ACTIONS['event-file'](file), file);
  await p.waitForFunction((n) => !play.loading && play.game && play.data.events.length < n, n);
  eq(await p.evaluate(() => { const id = play.data.play.left.events.find(x => play.off.has(x)); play.game.run(`country_event = ${id}`); return [play.data.events.length, play.game.pending, play.game.skipped.get(id), play.game.problems.size, [...closedFiles()]]; }), [0, null, 1, 0, [file]]);
  await p.evaluate((file) => PLAY_ACTIONS['event-file'](file), file);
  await p.waitForFunction((n) => !play.loading && play.game && play.data.events.length === n, n);
  // A game from before there was a quiet world, kept in the living one, goes on with the mod alone.
  await p.evaluate(() => { play.calm = false; saveGame(); const k = PLAY_STORE + playKey(), old = JSON.parse(localStorage.getItem(k)); delete old.calm; delete old.extra; localStorage.setItem(k, JSON.stringify(old)); play.game = null; });
  await p.reload();
  await p.waitForFunction(() => !state.loading && Object.keys(state.refData.trees).length > 0);
  await p.keyboard.press('Escape');
  await playMod(p);
  eq(await p.evaluate(() => [play.calm, play.game.world.calm, play.extra, play.game.view().pp]), [true, 1, false, pp]);
});

check('a country without a tree in the mod is played without one, until the ready-made is asked for', async (p) => {
  await playMod(p);
  await p.click('#play-new');
  await p.waitForSelector('#play-pick:not(.hidden) .pick-card');
  eq(await p.evaluate(() => [$('pick-extra').checked, $('pick-history').closest('label').hidden, Boolean(document.querySelector('#play-pick .pick-card[data-src="world"] em'))]), [false, true, false]);
  await p.click('#play-pick .pick-card[data-src="world"][data-tag="DMN"]');
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting && play.src === 'world');
  eq(await p.evaluate(() => [play.game.tag, play.game.focuses.length, $('empty-state').style.display, $('play-src-world').hidden]), ['DMN', 0, 'flex', false]);
  await p.click('#empty-btn');
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting && play.extra);
  eq(await p.evaluate(() => [play.game.focuses.length > 10, $('empty-state').style.display]), [true, 'none']);
});

check('the switch for more than the mod goes with its game, and closed files with their mod', async (p) => {
  await playMod(p);
  const how = () => p.evaluate(() => [play.tag, play.src, play.calm, play.extra]);
  const settled = () => p.waitForFunction(() => play.game && !play.loading && !play.waiting);
  await p.evaluate(() => setExtra(true));
  await settled();
  await p.click('#play-mode-live');
  await settled();
  eq(await how(), ['DMO', 'mod', false, true]);
  // Another country begins without it; the first one still has it when it comes back.
  await p.evaluate(() => { choosePlay(sourceFor('DMN'), 'DMN'); switchTab('play'); });
  await settled();
  eq((await how()).slice(2), [true, false]);
  await p.evaluate(() => { choosePlay('mod', 'DMO'); switchTab('play'); });
  await settled();
  eq(await how(), ['DMO', 'mod', false, true]);
  // The ready-made tree of the same country is part of what was switched on.
  await p.click('#play-src-world');
  await settled();
  eq([(await how()).slice(1, 4), await p.evaluate(() => play.nodes.length > 0)], [['world', true, true], true]);
  await p.evaluate(() => { closeFiles(['events/DMO_events.txt'], true); });
  await settled();
  eq(await p.evaluate(() => [Object.keys(localStorage).filter(k => k.endsWith('closed-files')).length, CLOSED_FILES.includes(CFG.modKey), /[/\\\\]/.test(CFG.modKey)]), [1, true, false]);
  await p.evaluate(() => { closeFiles(['events/DMO_events.txt'], false); });
});

check('scenarios that are being written stay with their country when another one is opened', async (p) => {
  await playMod(p);
  // The answer comes when no game stands, then when another country is open.
  await p.evaluate(() => { writeTests(); choosePlay(sourceFor('DMN'), 'DMN'); play.game = null; play.testing.onmessage({ data: { result: [{ id: 'DMO_a', name: 'a', text: '# a' }] } }); });
  eq(await p.evaluate(() => [state.scenarios.DMO.tests.map(x => x.of), (state.scenarios.DMN || { tests: [] }).tests.length, play.testing]), [['DMO_a'], 0, null]);
  await p.evaluate(() => { switchTab('play'); });
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting && play.game.tag === 'DMN');
  await p.evaluate(() => { choosePlay('mod', 'DMO'); switchTab('play'); });
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting && play.game.tag === 'DMO');
  await p.evaluate(() => { state.scenarios.DMO.tests = []; scenarioStore.touch('DMO'); return scenarioStore.saveNow(); });
});

check('a phone fits every page of the laboratory', async (p) => {
  await playMod(p);
  for (const page of ['slots', 'tests', 'tools']) {
    await p.evaluate((v) => { PLAY_ACTIONS.go(v); document.querySelectorAll('#drawer [data-sec]').forEach(d => { d.open = true; }); }, page);
    eq(await p.evaluate(() => { const b = $('drawer-body'); return [b.scrollWidth <= b.clientWidth + 1, b.textContent.length > 100]; }), [true, true], page);
  }
});

// What was done, written as a scenario and run in a world of its own, leads to the same place.
const repeats = async (p, ...asked) => {
  const [text, wrong] = await p.evaluate((asked) => {
    const text = `${typedText()}\n${asked.map(x => `? ${x}`).join('\n')}`;
    const [r] = FocusSim.runScenarios(forWorker(text), { list: [{ id: 'x', name: 'x', text, start: startText(), seed: play.seed }] });
    return [text, r.steps.filter(s => !s.ok).map(s => `${s.text}: ${(s.list || []).join(' ')}`)];
  }, asked);
  eq(wrong, [], text);
  return text;
};
check('an organization grows, takes its traits and works on a production line', async (p) => {
  await playMod(p);
  await p.click('#play-inst');
  await p.click('[data-v="orgs:DMO_harbour_works_organization"]');
  await p.click('.mio-tree [data-v="trait:DMO_better_barrels"]');
  eq(await p.isDisabled('[data-p="org-grow"]'), true, 'the size is missing');
  await p.click('[data-p="org-fund"]');
  await p.click('[data-p="org-grow"]');
  eq(await p.locator('.mio-tree .done').count(), 1);
  eq(await p.locator('.mio-tree .excluded, .mio-tree .poor').count() > 0, true, 'the next ones ask for another size');
  await p.click('.mio-tree [data-v="trait:DMO_open_workshop"]');
  await p.click('[data-p="org-give"]');
  eq(await p.evaluate(() => play.game.orgView('DMO_harbour_works_organization').room), 3, 'a trait that is given to try works at once');
  await p.click('[data-p="org-task"]');
  eq(await p.evaluate(() => play.game.production().lines[0].org), 'DMO_harbour_works_organization');
  await p.evaluate(() => openPanel('production'));
  await p.selectOption('[data-engage="line:0"]', '');
  eq(await p.evaluate(() => play.game.production().lines[0].org || ''), '', 'the line can be taken away from it');
const mine = 'DMO_harbour_works_organization';
  eq(await p.evaluate(() => doneLines().map(x => x.line)), [`mio:${mine} = { add_mio_funds = 500 }`, `trait ${mine} DMO_better_barrels`, `mio:${mine} = { complete_mio_trait = DMO_open_workshop }`, `maker 1 ${mine}`, 'maker 1'], 'a scenario can repeat it');
  await repeats(p, `mio:${mine} = { is_mio_trait_completed = DMO_open_workshop }`, `mio:${mine} = { is_mio_trait_completed = DMO_better_barrels }`);
  for (let i = 0; i < 6; i++) await p.evaluate(() => PLAY_ACTIONS.undo());
  eq(await p.evaluate(() => play.game.orgView('DMO_harbour_works_organization').size), 1, 'every step was taken back');
});

check('the scenarios page shows what of the mod nobody has tried, and writes scenarios for it', async (p) => {
  await playMod(p);
  await p.evaluate(() => { state.scenarios[play.game.tag] = { tests: [] }; play.tests.clear(); play.study = null; openPanel('tests'); });
  const left = () => p.evaluate(() => reach().left.length), before = await left();
  eq([before > 3, await p.locator('[data-sec="lab-reach"] .list-row').count() >= 2], [true, true], `parts are counted: ${before}`);
  await p.click('[data-p="reach-write"]');
  await p.waitForFunction(() => !play.testing && play.tests.size > 3, null, { timeout: 15000 });
  const boxes = await p.evaluate(() => [...document.querySelectorAll('[data-sec="lab-reach"] .chip')].slice(0, 2).map(x => x.getBoundingClientRect()).map(r => [r.left, r.right, r.top]));
  if (boxes.length === 2 && boxes[0][2] === boxes[1][2]) eq(boxes[1][0] - boxes[0][1] > 2, true, 'the boxes do not touch');
  const after = await left();
  eq(after < before / 2, true, `most of it is touched now: ${after} of ${before} left`);
});

check('a special project asks what its prototype shall bring, the agency grows and a faction has goals', async (p) => {
  await playMod(p);
  await p.evaluate(() => play.game.reset({ start: startText(), seed: play.seed = 3 }));  // what a prototype brings is left to chance
  await p.evaluate(() => openPanel('projects'));
  await p.click('[data-v="project:DMO_storm_signals"]');
  await p.click('[data-p="project-start"]');
  eq(await p.evaluate(() => play.game.projects().list.find(x => x.id === 'DMO_storm_signals').state), 'active');
  await p.evaluate(() => { for (let i = 0; i < 20 && !play.game.projects().ask.length; i++) advance(play.game.world.day + 20, false); });
  await p.click('[data-p="prize"]');
  eq(await p.evaluate(() => play.game.projects().ask.length), 0);
  if (await p.locator('[data-p="project-end"]').count() === 0) await p.click('[data-v="project:DMO_storm_signals"]');
  await p.click('[data-p="project-end"]');
  eq(await p.evaluate(() => play.game.projects().list.map(x => x.state)), ['done', 'poor'], 'the next one needs a breakthrough');
  await p.click('[data-p="field-point"]');
  eq(await p.evaluate(() => play.game.projects().list[1].state), 'open');
  await p.click('[data-p="go"][data-v="agency"]');
  await p.click('[data-p="spy-now"]');
  await p.click('[data-v="spy:DMO_code_room"]');
  await p.click('[data-p="spy"]');
  await p.evaluate(() => advance(play.game.world.day + 31, false));
  eq(await p.evaluate(() => play.game.agency().upgrades.map(u => u.n)), [1, 0]);
  // Agents: one is made for the trial, sent out, and carries out an operation of the mod.
  await p.click('[data-p="new-agent"]');
  await p.click('[data-v^="agent:operative_"]');
  await p.selectOption('[data-keep^="where:"]', 'DMN');
  await p.click('[data-p="agent"]');
  eq(await p.evaluate(() => play.game.agents().list.map(x => [x.m, x.at])[0]), ['build_intel_network', 'DMN']);
  await p.click('[data-v="plan:DMO_read_the_ledgers"]');
  await p.selectOption('[data-keep="target:DMO_read_the_ledgers"]', 'DMN');
  eq(await p.isDisabled('[data-p="operate"]'), true, 'the network is not there yet');
  await p.click('[data-p="operate-now"]');
  eq(await p.evaluate(() => play.game.agents().jobs.length), 1);
  await p.evaluate(() => advance(play.game.world.day + 25, false));
  eq(await p.evaluate(() => play.game.agents().known.find(x => x.tag === 'DMN').tokens.length), 1);
  await p.click('[data-p="go"][data-v="pact"]');
  await p.click('[data-p="mold"]');
  eq(await p.evaluate(() => play.game.pact().name !== ''), true);
  await p.click('[data-v="goal:DMO_goal_strong_lakes"]');
  await p.click('[data-p="goal-end"]');
  eq(await p.evaluate(() => play.game.pact().goals[0].ok), true);
  const text = await repeats(p, 'is_special_project_completed = sp:DMO_storm_signals', 'agency_upgrade_number = 1', 'has_intelligence_agency = yes');
  for (const x of [/^project DMO_storm_signals/m, /^prize 1/m, /scientist = /, /^create_intelligence_agency = yes$/m, /^agency DMO_code_room$/m]) eq(x.test(text), true, `${x} in ${text}`);
});

check('the trace shows what a focus did, who called an event, and goes back with the game', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS.finish('DMO_new_constitution'); openPanel('log'); });
  await p.click('#drawer .to-trace');
  eq(await p.evaluate(() => { const c = document.querySelector('#drawer .trace [aria-expanded="true"]').parentNode; return [c.textContent.includes('A New Constitution'), [...c.querySelectorAll('code')].map(x => x.textContent)]; }), [true, ['add_political_power = 120', 'country_event = { id = DMO_events.1 days = 3 }']]);
  await p.evaluate(() => advance(play.game.world.day + 10, false));
  eq(await p.evaluate(() => [play.game.pending.id, $('play-event').textContent.includes('Called by: Focus: A New Constitution')]), ['DMO_events.1', true]);
  await p.evaluate(() => { PLAY_ACTIONS.answer('0'); if (play.panel !== 'trace') openPanel('trace'); });
  await p.fill('#drawer [data-keep="traceFind"]', 'add_stability');
  eq(await p.$$eval('#drawer .trace', e => e.length), 1);
  await p.fill('#drawer [data-keep="traceFind"]', '');
  const all = await p.evaluate(() => play.game.trail.list.length);
  await p.evaluate(() => goTo(1));
  eq(await p.evaluate((n) => play.game.trail.list.length < n, all), true);
  await p.evaluate(() => goTo(play.points.length - 1));
  eq(await p.evaluate(() => play.game.trail.list.length), all);
  // a kept game that is opened again, and goes back to its start: nothing of a later day stays
  await p.reload();
  await p.waitForFunction(() => play.game && !play.loading && !play.waiting);
  await p.evaluate(() => { PLAY_ACTIONS.finish('DMO_state_industry'); goTo(0); });
  eq(await p.evaluate(() => play.game.trail.list.filter(r => r.day > play.game.world.day || r.kind === 'focus').length), 0);
});

check('a watched variable shows its changes, a stop halts the time, and both are kept', async (p) => {
  await playMod(p);
  await p.evaluate(() => { play.show.level = 'off'; openPanel('watch'); });
  await p.fill('#play-watch', 'DMO_treasury');
  await p.press('#play-watch', 'Enter');
  await p.fill('#play-watch', 'DMO_treasury > 200');
  await p.click('#drawer [data-p="halt-add"]');
  await p.evaluate(() => advance(play.game.world.day + 300, false));
  const at = await p.evaluate(() => [play.game.world.day - play.game.world.start < 200, play.halted.id, play.game.watchList()[0].by.length > 0]);
  eq(at, [true, 'DMO_treasury > 200', true]);
  eq(await p.evaluate(() => $('drawer-body').textContent.includes('on_monthly_DMO')), true);
  await p.click('#drawer [data-halt="DMO_treasury > 200"]');
  const day = await p.evaluate(() => play.game.world.day);
  await p.evaluate(() => advance(play.game.world.day + 100, false));
  eq(await p.evaluate((d) => play.game.world.day - d, day), 100, 'a stop that is off does not halt');
  eq(await p.evaluate(() => { const d = keptDebug(); return [d.watch, d.halts]; }), [['DMO_treasury'], [{ v: 'DMO_treasury > 200', off: true }]]);
});

check('a halt fires while its page is open, and its trace is the one that did it', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS['halt-add']('zz_gold > 5'); openPanel('watch'); runLine('set_variable = { zz_gold = 9 }'); runLine('add_political_power = 1'); drawPanel(true); drawPanel(true); advance(play.game.world.day + 10, false); });
  const [id, first] = await p.evaluate(() => [play.halted && play.halted.id, play.halted && play.halted.no === play.game.trail.list.find(r => r.id.includes('zz_gold')).no]);
  eq([id, first], ['zz_gold > 5', true]);
});

check('a switch of a halt that is no longer there does nothing, and halts are taken away by name', async (p) => {
  await playMod(p);
  await p.evaluate(() => { for (const v of ['a > 1', 'b > 1', 'c > 1']) PLAY_ACTIONS['halt-add'](v); openPanel('watch'); });
  eq(await p.evaluate(() => {
    const old = document.querySelector('#drawer [data-halt="b > 1"]');
    play.debug.halts = play.debug.halts.filter(h => h.v !== 'b > 1');  // another game came, the page still shows the list before
    old.checked = false; old.dispatchEvent(new Event('input', { bubbles: true }));
    PLAY_ACTIONS.unhalt('c > 1');
    return [play.debug.halts, play.game.haltList().map(h => h.v)];
  }), [[{ v: 'a > 1' }], ['a > 1']]);
});

check('a game that is made anew from changed files keeps its trace, and going back shows nothing of later days', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS['watch-add']('zz_gold'); for (let i = 1; i < 5; i++) { runLine(`set_variable = { zz_gold = ${i} }`); mark(`step ${i}`); advance(play.game.world.day + 2, false); } });
  const before = await p.evaluate(() => play.game.trail.list.map(r => r.no));
  await p.evaluate(() => { window.oldGame = play.game; play.mod = null; openPlay(); });
  await p.waitForFunction(() => play.game && play.game !== window.oldGame && !play.loading && !play.waiting);
  eq(await p.evaluate(() => [play.game.trail.list.map(r => r.no), play.game.watchList()[0].by.length]), [before, 4]);
  await p.evaluate(() => { runLine('set_variable = { zz_gold = 9 }'); advance(play.game.world.day + 2, false); });
  const seen = await p.evaluate(() => play.points.map((_, i) => { goTo(i); const { day } = play.game.world, [w] = play.game.watchList(), last = w.by[w.by.length - 1]; return [play.game.trail.list.every(r => r.day <= day), w.by.every(x => x.day <= day), (last ? last.b : 0) === w.now]; }).flat().every(Boolean));
  eq(seen, true);
});

check('who only watches follows the country that is looked at, with what was asked for', async (p) => {
  await playMod(p);
  await p.evaluate(() => { play.debug.hooks = true; setDebug(true); choosePlay('watch', play.tag); switchTab('play'); });
  await p.waitForFunction(() => play.game && watching() && !play.loading && !play.waiting);
  const now = () => p.evaluate(() => [play.eye !== '', play.game.trail.who === play.eye, play.game.trail.hooks]);
  eq(await now(), [true, true, true]);
  await p.evaluate(() => lookAt(play.game.worldView().countries.find(c => c.tag !== play.eye).tag));
  eq(await now(), [true, true, true]);
});

check('a phone fits the pages of the debugger, and a name leads to its lines in the mod', async (p) => {
  await playMod(p);
  await p.evaluate(() => { PLAY_ACTIONS.finish('DMO_state_industry'); PLAY_ACTIONS['watch-add']('DMO_treasury'); PLAY_ACTIONS['halt-add']('stability'); advance(play.game.world.day + 40, false); });
  await p.evaluate(() => PLAY_ACTIONS.where('DMO_treasury'));
  await p.waitForSelector('#drawer mark');
  eq(await p.evaluate(() => [...new Set([...document.querySelectorAll('#drawer mark')].map(m => m.textContent))]), ['DMO_treasury']);
  for (const page of ['log', 'trace', 'watch', 'where']) {
    await p.evaluate((v) => { if (play.panel !== v) openPanel(v); document.querySelectorAll('#drawer .trace [aria-expanded="false"]').forEach(b => PLAY_ACTIONS['trace-open'](b.dataset.v)); }, page);
    eq(await p.evaluate(() => { const b = $('drawer-body'); return [b.scrollWidth <= b.clientWidth + 1, b.textContent.length > 100]; }), [true, true], page);
  }
});

check('what the player gives up or cannot be repeated is written down, and a state finds its own steps', async (p) => {
  await playMod(p);
  const [one, two] = await p.evaluate(() => play.nodes.filter(n => play.game.status(play.game.byId.get(n.id)) === 'open').map(n => n.id));
  await p.evaluate(([one, two]) => { PLAY_ACTIONS.begin(one); advance(play.game.world.day + 3, false); PLAY_ACTIONS.begin(two || one); act('Something else', () => {}); runLine('DMN = { set_state_controller = 901 }'); runLine('903 = { set_state_flag = other }'); }, [one, two]);
  eq(await p.evaluate(() => typedText().split('\n')), [`begin ${one}`, 'day 3', 'abandon', `begin ${two || one}`, '# Something else (a scenario cannot repeat this)', 'DMN = { set_state_controller = 901 }', '903 = { set_state_flag = other }']);
  eq(await p.evaluate(() => typedText('901').split('\n').filter(x => !/^days? /.test(x))), ['DMN = { set_state_controller = 901 }']);
  await repeats(p);
});

check('names from a mod are shown as text and never run', async (p) => {
  const bad = '<img src=x onerror="window.pwned = 1">" onmouseover="window.pwned = 2';
  await changed(p, '/api/play', (json) => {
    json.techs.DMO_steel_frames.lv = { arms_factory: 3 }; json.techs.DMO_steel_frames.name = bad;
    for (const k of ['DMO_steel_frames', 'DMO_institute', 'STATE_901', 'DMO_harbour_works_organization', 'DMO_storm_signals', 'DMO_code_room', 'DMO_better_barrels']) json.loc[k] = bad;
  });
  await playMod(p);
  for (const page of ['slots:901', 'orgs', 'orgs:DMO_harbour_works_organization', 'projects', 'agency', 'pact', 'tests', 'tools', 'economy', 'research', 'production']) {
    await p.evaluate((v) => { openPanel(v); document.querySelectorAll('#drawer [data-sec]').forEach(d => { d.open = true; }); }, page);
    if (page === 'slots:901') { await p.click('#drawer .lot.free'); eq(await p.evaluate(() => $('drawer-body').textContent.includes('<img src=x')), true, 'the name is there'); }
    eq(await p.evaluate(() => [document.querySelectorAll('#drawer img[src="x"], #drawer [onmouseover], #drawer [onerror]').length, window.pwned]), [0, undefined], page);
  }
});

check('a tree that is loaded while playing takes the place of the old one, and goes with the way back', async (p) => {
  await playMod(p);
  const ids = () => p.evaluate(() => [play.game.treeId(), play.nodes.map(n => n.id).slice(0, 2).join(), document.querySelectorAll('.focus-card').length > 0]), before = await ids();
  await p.evaluate(() => {
    const nodes = [0, 1].map(i => ({ ...state.refData.trees.DMO.focuses[0], id: `NEW_${i}`, title: `New ${i}`, x: i * 2, y: i, prereqs: i ? [['NEW_0']] : [], mutually: [], available: '', bypass: '', extra: [], reward: 'add_political_power = 5' }));
    play.data.woods.second = { head: 'id = second', tree: { focuses: nodes }, get focuses() { return nodes.map(costed); } };
    act('x', g => g.run('load_focus_tree = second'));
  });
  eq(await ids(), ['second', 'NEW_0,NEW_1', true]);
  await p.evaluate(() => PLAY_ACTIONS.begin('NEW_0'));
  await p.evaluate(() => advance(play.game.world.day + 400, false));
  eq(await p.evaluate(() => play.game.status(play.game.byId.get('NEW_0'))), 'done');
  eq(await p.evaluate(() => forWorker('NEW').woods.second === undefined && Boolean(forWorker('load second').woods.second.focuses[1].groups.length)), true, 'a worker gets only the trees it needs');
  await p.evaluate(() => { while (play.points.length > 1 && play.game.treeId()) PLAY_ACTIONS.undo(); });
  eq(await ids(), before);
});

check('a phone fits every page of the institutions', async (p) => {
  await playMod(p);
  eq(await p.isVisible('#play-inst'), true);
  for (const [page, open] of [['orgs', ''], ['orgs:DMO_harbour_works_organization', 'trait:DMO_fine_steel'], ['projects', 'project:DMO_storm_signals'], ['agency', 'spy:DMO_code_room'], ['pact', 'goal:DMO_goal_strong_lakes']]) {
    await p.evaluate(([v, w]) => { PLAY_ACTIONS.go(v); if (w) PLAY_ACTIONS.unfold(w); }, [page, open]);
    eq(await p.evaluate(() => { const b = $('drawer-body'); return [b.scrollWidth <= b.clientWidth + 1, b.textContent.length > 100]; }), [true, true], page);
  }
});

// Answers of the server for the window of GitHub and updates.
const github = async (p, link, update) => {
  const sent = [];
  await p.route(/\/api\/(link|update|sync)/, (route) => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() === 'POST') { sent.push([path, req.postDataJSON()]); return route.fulfill({ json: { ok: true, error: path === '/api/link/connect' ? 'No such repository' : undefined } }); }
    return route.fulfill({ json: path === '/api/update' ? update : link });
  });
  await p.click('#link-btn');
  await p.waitForFunction(() => link.state && link.update);
  return sent;
};
const LINKED = { repo: 'ada/mod', branch: 'main', auto: true, hasKey: true, checked: 1, job: null, connected: true, git: true, branches: ['main', 'al<b>pha'], head: { commit: 'abc1234', date: '2026-01-02T03:04:05Z', subject: 'New <i>focus</i>' } };
const CURRENT = { how: 'git', now: 'a'.repeat(40), new: '', changes: [], failed: false, last: {} };

check('a mod on GitHub is connected with its address and key', async (p) => {
  const sent = await github(p, { repo: '', branch: '', auto: true, hasKey: false, checked: 0, job: null, connected: false, git: true }, CURRENT);
  await p.fill('#link-repo', 'https://github.com/ada/mod');
  await p.fill('#link-key', 'ghp_secret');
  await p.click('#link-connect');
  await p.waitForSelector('#toast.err');
  eq(sent, [['/api/link/connect', { repo: 'https://github.com/ada/mod', key: 'ghp_secret', auto: true }]]);
  eq(await p.isVisible('#link-form'), true, 'the form stays after a refusal');
});

check('the connected repository shows its state and can be updated and changed', async (p) => {
  const sent = await github(p, LINKED, CURRENT);
  eq(await p.evaluate(() => [$('link-form').hidden, $('link-now').querySelectorAll('i, b').length, [...$('link-branch').options].map(o => o.text), $('update-btn').hidden]), [true, 0, ['main', 'al<b>pha'], true]);
  await p.click('#link-pull');
  await p.waitForFunction(() => !link.busy && $('toast').textContent.includes('up to date'));
  await p.selectOption('#link-branch', 'al<b>pha');
  await p.click('label:has(#link-auto)');
  await p.waitForFunction(() => link.state);
  eq(sent.map(s => s[0]), ['/api/sync', '/api/link/connect', '/api/link/auto']);
  eq(sent[1][1], { repo: 'ada/mod', branch: 'al<b>pha', auto: true });
  await p.click('#link-other');
  eq(await p.isVisible('#link-key'), true);
});

check('a new version of the studio shows a button, one that did not start does not', async (p) => {
  await github(p, LINKED, { ...CURRENT, new: 'b'.repeat(40), changes: ['Better <b>maps</b>'] });
  eq(await p.evaluate(() => [$('update-btn').hidden, $('update-now').querySelector('li').textContent, Boolean($('update-go')), $('lang-select').getBoundingClientRect().width > 40]), [false, 'Better <b>maps</b>', true, true]);
  await p.evaluate((u) => { link.update = u; renderUpdate(); }, { ...CURRENT, new: 'b'.repeat(40), failed: true, last: { ok: false, to: 'b'.repeat(40), why: '<script>', at: 1 } });
  eq(await p.evaluate(() => [$('update-btn').hidden, Boolean($('update-go')), $('update-now').querySelector('.why').textContent]), [true, false, '<script>']);
});

check('a phone fits the window of GitHub and its buttons', async (p) => {
  await github(p, LINKED, { ...CURRENT, new: 'b'.repeat(40), changes: ['x'.repeat(90)] });
  eq(await p.evaluate(() => { const c = document.querySelector('#link-modal .modal-card'); return [c.scrollWidth <= c.clientWidth, document.documentElement.scrollWidth]; }), [true, 390]);
  await p.keyboard.press('Escape');
  await p.click('#tab-play');
  const shown = () => p.evaluate(() => ['link-btn', 'update-btn'].map(id => { const r = $(id).getBoundingClientRect(); return r.width > 20 && r.right <= 390; }));
  eq(await shown(), [false, true], 'both open the same window');
  await p.evaluate(() => { $('update-btn').hidden = true; });
  eq(await shown(), [true, false]);
});

check('without a mod: the ready-made world has no institutions and shows no button for them', async (p) => {
  await p.waitForSelector('.pick-card[data-tag="TUR"]');
  await chosen(p, 'TUR');
  eq(await p.isVisible('#play-inst'), false);
});

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  // Each check gets its own browser profile, so that they can run side by side.
  const run = async ([name, fn]) => {
    const phone = name.startsWith('a phone');
    const ctx = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, isMobile: phone, hasTouch: phone,
      locale: name.includes('Turkish rules') ? 'tr-TR' : 'en-US', serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The checks share one server: their saves must not meet each other's drafts.
    await page.route(/\/api\/((event_)?drafts|scenarios)/, (route) => route.fulfill(
      { json: route.request().method() === 'GET' ? { drafts: {}, versions: {}, snapshots: [] } : { ok: true, version: String(Math.random()) } }));
    let problem = '';
    try {
      const bare = name.startsWith('without a mod');
      await page.goto(bare ? bareUrl : url);
      await page.waitForFunction((bare) => !state.loading && (bare || Object.keys(state.refData.trees).length > 0), bare);
      if (!bare) await page.keyboard.press('Escape');
      if (!name.includes('great moment')) await page.evaluate(() => { play.show.level = 'off'; });  // their windows would cover the others' buttons
      await fn(page);
      if (errors.length) problem = `page error: ${errors.join('; ')}`;
    } catch (e) { problem = e.message.split('\n')[0]; }
    await ctx.close();
    return [name, problem];
  };
  const results = [];
  for (let i = 0; i < checks.length; i += 6) results.push(...await Promise.all(checks.slice(i, i + 6).map(run)));
  await browser.close();
  for (const [name, problem] of results) console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `\n       ${problem}` : ''}`);
  process.exit(results.some(r => r[1]) ? 1 : 0);
})();
