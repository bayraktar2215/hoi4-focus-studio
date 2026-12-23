/* The film of a world: who held what, played back on the map from the first day to today, and saved as a video.
   The page keeps the changes (see keepFilm in app.html) and gives this file what it needs of itself. */
(function (root) {
  const LENGTH = 36, GLOW = 1.1, SHOWN = 2.6;  // seconds: of the whole film, of the light on a state that changes hands, of a line of news
  const SPEEDS = [0.5, 1, 2, 4], NIGHT = [24, 30, 37], LIGHT = [255, 236, 190];

  root.FocusFilm = (host) => {
    const { T, view, atlas, film, news, dayText, escapeHtml, ic } = host, { tags, first, rows } = film;
    const from = film.from, to = Math.max(from + 1, host.today), n = first.length;
    const at = first.slice(), since = new Float32Array(n).fill(-1e9);
    let day = from, next = 0, playing = false, speed = 1, frame = 0, last = 0, lit = false, tape = null, counted = '', told = 0;
    const rate = () => (to - from) / LENGTH * SPEEDS[speed];  // days in a second

    const box = document.createElement('div');
    box.className = 'film';
    box.innerHTML = `<div class="film-top"><b></b><span></span></div><ol class="film-race" aria-label="${T('En çok eyaleti olanlar')}"></ol>
      <div class="film-bar" role="group" aria-label="${T('Dünya filmi')}">
        <button class="btn btn-icon" type="button" data-f="play"></button>
        <div class="film-line"><input type="range" min="${from}" max="${to}" step="1" value="${from}" aria-label="${T('Tarih')}" />${marks()}</div>
        <button class="btn" type="button" data-f="speed" title="${T('Filmin hızı')}"></button>
        <button class="btn" type="button" data-f="save" title="${T('Filmi bu görünümle video olarak kaydeder')}">${ic('camera')}<span>${T('Video')}</span></button>
        <button class="btn btn-icon" type="button" data-f="close" title="${T('Filmi kapat')}" aria-label="${T('Filmi kapat')}">${ic('close')}</button>
      </div>`;
    const [title, caption] = box.querySelector('.film-top').children, race = box.querySelector('.film-race'), line = box.querySelector('input'), button = (name) => box.querySelector(`[data-f="${name}"]`);

    function marks() {
      let end = -1;
      return news.map(x => [(x.day - from) / (to - from) * 100, x]).filter(([p]) => p >= 0 && p - end > 0.7 && (end = p) >= 0).map(([p, x]) => `<i style="left:${p.toFixed(2)}%" title="${dayText(x.day)} · ${escapeHtml(x.text)}"></i>`).join('');
    }

    /* the world on a day */
    function goTo(to) {
      if (to < day) { for (let i = 0; i < n; i++) at[i] = first[i]; since.fill(-1e9); next = 0; }
      day = to;
      for (; next < rows.length && rows[next][0] <= day; next++) {
        const row = rows[next];
        for (let i = 1; i < row.length; i += 2) { at[row[i]] = row[i + 1]; since[row[i]] = row[0]; }
      }
    }
    // The map shows this day; a state that has just changed hands is lit for a moment.
    function tint() {
      const m = atlas.data;
      if (!m || m.n !== n) return;
      const { fill, own, numbers } = m, long = rate() * GLOW, colours = tags.map(t => (t ? host.colour(t) : host.nobody));
      let changed = !m.dressed;
      lit = false;
      const set = (i, colour, owner) => { if (fill[i] !== colour || own[i] !== owner) { fill[i] = colour; own[i] = owner; changed = true; } };
      for (let i = 0; i < n; i++) {
        const tag = tags[at[i]], age = (day - since[i]) / long;
        if (!numbers.has(tag)) numbers.set(tag, numbers.size + 1);
        let c = colours[at[i]];
        if (age < 1 && playing) { lit = true; c = host.blend(c, LIGHT, 0.75 * (1 - age)); }
        set(i + 1, host.pack(c), numbers.get(tag));
      }
      set(n + 1, host.pack([54, 54, 52]), 65535);
      if (changed) host.dress(m);
    }
    const headline = () => { let found = null; for (const x of news) { if (x.day > day) break; found = x; } return found && day - found.day < rate() * SHOWN ? found.text : ''; };
    function ranks() {
      const count = new Map();
      for (const i of at) if (tags[i]) count.set(i, (count.get(i) || 0) + 1);
      return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 6).map(([i, held]) => ({ tag: tags[i], held }));
    }
    function draw(all = false) {
      tint();
      const text = dayText(Math.floor(day)), said = headline(), now = performance.now();
      if (title.textContent !== text) title.textContent = text;
      if (caption.textContent !== said) caption.textContent = said;
      line.value = day;
      line.setAttribute('aria-valuetext', text);
      if (!all && now - told < 160) return;
      told = now;
      const list = ranks(), sign = JSON.stringify(list);
      if (sign === counted) return;
      counted = sign;
      race.innerHTML = list.map(x => `<li><i style="background:rgb(${host.colour(x.tag).join(',')});width:${Math.max(4, x.held / list[0].held * 100).toFixed(1)}%"></i><span>${escapeHtml(host.nameOf(x.tag))}</span><b>${x.held}</b></li>`).join('');
    }
    function buttons() {
      const b = button('play'), name = playing ? T('Durdur') : T('Oynat');
      b.innerHTML = ic(playing ? 'pause' : 'play'); b.title = name; b.setAttribute('aria-label', name);
      button('speed').textContent = `${SPEEDS[speed]}×`;
      const save = button('save');
      save.classList.toggle('on', Boolean(tape));
      save.querySelector('span').textContent = tape ? T('Vazgeç') : T('Video');
      line.disabled = b.disabled = button('speed').disabled = Boolean(tape);
    }

    /* time */
    function tick(now) {
      frame = 0;
      const past = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!atlas.open) { close(); return; }
      if (playing) {
        goTo(Math.min(to, day + past * rate()));
        draw();
        if (day >= to) { playing = false; draw(true); buttons(); if (tape) tape.rest = 1.6; }
      } else if (lit) tint();
      if (tape) { host.drawNow(); compose(); if (!playing && (tape.rest -= past) <= 0) { finish(true); return; } }
      if (playing || tape) frame = requestAnimationFrame(tick);
    }
    function run(on) {
      if (on && day >= to) goTo(from);
      playing = on;
      last = performance.now();
      if (on && !frame) frame = requestAnimationFrame(tick);
      draw(true);
      buttons();
    }

    /* the video: what the map shows, with the date, the news and the largest countries written on it */
    const KINDS = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    function record() {
      const kind = root.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? KINDS.find(k => MediaRecorder.isTypeSupported(k)) : '';
      if (!kind) { host.toast(T('Bu tarayıcı video kaydedemiyor. Chrome, Edge veya Firefox ile dene.'), true); return; }
      const [gl, top] = host.canvases, s = Math.min(1, 1920 / Math.max(top.width, top.height)), canvas = document.createElement('canvas');
      canvas.width = Math.round(top.width * s / 2) * 2; canvas.height = Math.round(top.height * s / 2) * 2;  // the coders want even numbers
      const ctx = canvas.getContext('2d', { alpha: false });
      try {
        const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: kind, videoBitsPerSecond: 9e6 }), parts = [];
        tape = { recorder, parts, canvas, ctx, gl, top, kind, rest: 0 };
        recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        goTo(from);
        run(true);
        host.drawNow();
        compose();
        recorder.start(1000);
      } catch (e) { tape = null; run(false); host.toast(T('Video kaydedilemedi: {0}', e.message), true); return; }
      buttons();
    }
    function compose() {
      const { ctx, canvas: { width: W, height: H }, gl, top } = tape, u = Math.max(11, Math.min(W, H) / 38), font = (size, weight = 600) => { ctx.font = `${weight} ${Math.round(size)}px system-ui, sans-serif`; };
      ctx.fillStyle = `rgb(${NIGHT.join(',')})`;
      ctx.fillRect(0, 0, W, H);
      if (!gl.classList.contains('hidden')) ctx.drawImage(gl, 0, 0, W, H);
      ctx.drawImage(top, 0, 0, W, H);
      const write = (text, x, y, colour, align = 'left') => { ctx.textAlign = align; ctx.lineWidth = u * 0.28; ctx.strokeStyle = 'rgba(8,11,15,.8)'; ctx.strokeText(text, x, y); ctx.fillStyle = colour; ctx.fillText(text, x, y); };
      ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
      font(u * 2, 700); write(dayText(Math.floor(day)), W / 2, u * 2.6, '#ffe7a8', 'center');
      const said = headline();
      if (said) {
        let size = u * 1.25;
        font(size); while (size > u * 0.7 && ctx.measureText(said).width > W * 0.92) font(size *= 0.92);
        write(said, W / 2, u * 4.6, '#fff', 'center');
      }
      const list = ranks(), wide = Math.min(W * 0.34, u * 13);
      list.forEach((x, i) => {
        const y = H - u * (1.2 + (list.length - 1 - i) * 1.75), long = Math.max(u * 0.4, wide * x.held / list[0].held);
        ctx.fillStyle = `rgba(${host.colour(x.tag).join(',')},.92)`; ctx.fillRect(u, y - u * 1.15, long, u * 1.5);
        font(u * 0.95); write(`${host.nameOf(x.tag)}  ${x.held}`, u * 1.4, y, '#fff');
      });
      font(u * 0.8, 500); write('Focus Studio', W - u, H - u * 1.2, 'rgba(255,255,255,.75)', 'right');
      const done = Math.round((day - from) / (to - from) * 100);
      if (tape.done !== done) { tape.done = done; button('save').title = T('Kaydediliyor: %{0}', done); caption.dataset.tape = T('Kaydediliyor: %{0}', done); }
    }
    function finish(keep, shown = true) {
      const { recorder, parts, kind } = tape;
      tape = null;
      playing = false;
      delete caption.dataset.tape;
      recorder.onstop = () => {
        if (!keep || !parts.length) return;
        const [a, b] = [from, to].map(d => host.yearOf(d));
        host.save(new Blob(parts, { type: kind.split(';')[0] }), `focus-studio-${a}-${b}.${kind.includes('mp4') ? 'mp4' : 'webm'}`);
        host.toast(T('Video indirildi'));
      };
      if (recorder.state !== 'inactive') recorder.stop();
      if (!shown) return;
      draw(true);
      buttons();
    }
    // Behind another page nothing is drawn: the recording waits as well.
    const seen = () => { if (tape && tape.recorder.state !== 'inactive') { if (document.hidden) tape.recorder.pause(); else { last = performance.now(); tape.recorder.resume(); } } };

    function close() {
      if (atlas.film !== me) return;
      if (tape) finish(false, false);  // the game may be gone already: nothing is drawn any more
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', seen);
      atlas.film = null;
      box.remove();
      view.classList.remove('filming');
      host.closed();
    }
    const step = (days) => { if (tape) return; playing = false; goTo(Math.max(from, Math.min(to, Math.round(day) + days))); draw(true); buttons(); };
    // The keys of the film. True: this one was meant for it.
    function key(k) {
      if (k === ' ') { if (!tape) run(!playing); } else if (k === 'ArrowLeft' || k === 'ArrowRight') step(k === 'ArrowLeft' ? -30 : 30); else if (k === 'Home') step(from - to); else if (k === 'End') step(to - from); else return false;
      return true;
    }
    line.addEventListener('input', () => { playing = false; goTo(Number(line.value)); draw(true); buttons(); });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      const what = b.dataset.f;
      if (what === 'play') run(!playing);
      else if (what === 'speed') { speed = (speed + 1) % SPEEDS.length; buttons(); }
      else if (what === 'save') { if (tape) finish(false); else record(); }
      else close();
    });
    document.addEventListener('visibilitychange', seen);

    const me = { tint: () => draw(true), key, close, run, step, get day() { return day; }, get playing() { return playing; }, get taping() { return Boolean(tape); }, holder: (i) => tags[at[i]] };
    atlas.film = me;
    view.classList.add('filming');
    view.appendChild(box);
    buttons();
    run(true);
    return me;
  };
})(typeof self !== 'undefined' ? self : this);
