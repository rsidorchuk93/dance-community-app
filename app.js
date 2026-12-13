(function () {
  'use strict';

  var C = window.CONTENT;
  var KEY = 'danceapp.v2';
  var VERSION = '0.4';
  var CATS = [['dance', C.catNames.dance], ['stretch', C.catNames.stretch], ['meditate', C.catNames.meditate], ['programs', 'Программы'], ['saved', 'Избранное']];
  var EMBED_HOSTS = ['rutube.ru', 'vk.com', 'vkvideo.ru', 'www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'];
  var LEVELS = ['Все'].concat(C.levels);

  // Kept between visits on this device. With a server (see "server mode" below) the progress is also saved to the account.
  function freshState() { return { profile: null, saved: {}, done: {}, last: null, mine: {}, reported: {}, blocked: {}, feedback: [], pay: 'card', emailOn: true, sound: true, log: [] }; }
  var state = freshState();
  function store(key, value) { try { if (value === null) { localStorage.removeItem(key); } else { localStorage.setItem(key, value); } } catch (e) { /* private mode */ } }
  function stored(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function storedJson(key) { try { return JSON.parse(stored(key) || 'null'); } catch (e) { return null; } }
  (function () {
    var s = storedJson(KEY);
    if (s && typeof s === 'object') { Object.keys(state).forEach(function (k) { if (s[k] !== undefined) { state[k] = s[k]; } }); }
  })();
  function save() {
    store(KEY, JSON.stringify(state));
    if (mode === 'server' && token) { store(KEY + '.dirty', '1'); clearTimeout(syncTimer); syncTimer = setTimeout(pushState, 1500); }
  }

  // ---------- server mode ----------
  // When the site is served by server/server.js, accounts, progress, chat and feedback are real and shared.
  // On plain static hosting there is no api/health, and the app stays a single-device demo.
  var API = (C.api || '').replace(/\/+$/, '');
  var SYNCED = ['saved', 'done', 'last', 'log', 'blocked', 'reported', 'sound'];
  var mode = stored(KEY + '.mode');            // 'demo', 'server' or null while unknown
  var token = stored(KEY + '.token') || '';
  var me = storedJson(KEY + '.me');            // { id, name, email, role }
  var offline = false, inviteRequired = false, syncTimer = null;
  var baseUpdates = C.updates.slice(), baseVideos = {};
  C.classes.forEach(function (c) { baseVideos[c.id] = c.video || ''; });
  if (mode !== 'server') { token = ''; me = null; }
  if (mode === 'server' && !(token && me)) { token = ''; me = null; state = freshState(); }

  function api(method, path, body, keepalive) {
    var headers = {};
    if (body) { headers['Content-Type'] = 'application/json'; }
    if (token) { headers.Authorization = 'Bearer ' + token; }
    var sentWith = token;
    return fetch((API ? API + '/' : '') + 'api' + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', keepalive: !!keepalive }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok) { return data; }
        var err = new Error(data.error || 'Что-то пошло не так. Попробуйте ещё раз.');
        err.status = res.status;
        // The session ended or the account was switched off: back to the sign-in screen.
        if (res.status === 401 && sentWith && sentWith === token) { signOutLocal(); ui.joinMode = 'login'; render(false); }
        throw err;
      });
    }, function () {
      var err = new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.');
      err.status = 0;
      throw err;
    });
  }
  function pushState(keepalive) {
    clearTimeout(syncTimer); syncTimer = null;
    if (!token) { return; }
    var s = {};
    SYNCED.forEach(function (k) { s[k] = state[k]; });
    api('PUT', '/me/state', { state: s }, keepalive).then(function () { if (!syncTimer) { store(KEY + '.dirty', null); } }, function () { /* stays marked as unsent and goes with the next change or visit */ });
  }
  function applyAccount(member, serverState) {
    me = member;
    store(KEY + '.me', JSON.stringify(me));
    if (serverState) {
      var next = freshState();
      SYNCED.forEach(function (k) { if (serverState[k] !== undefined && serverState[k] !== null && typeof serverState[k] === typeof next[k]) { next[k] = serverState[k]; } });
      if (serverState.last && typeof serverState.last === 'object') { next.last = serverState.last; }
      if (!Array.isArray(next.log)) { next.log = []; }
      state = next;
    }
    state.profile = { name: me.name };
    store(KEY, JSON.stringify(state));
  }
  function signIn(data) {
    token = data.token;
    store(KEY + '.token', token);
    store(KEY + '.dirty', null);
    applyAccount(data.member, data.state || {});
  }
  function signOutLocal() {
    clearTimeout(syncTimer); syncTimer = null;
    token = ''; me = null; state = freshState();
    store(KEY + '.token', null); store(KEY + '.me', null); store(KEY + '.dirty', null); store(KEY, JSON.stringify(state));
    chatStop();
    ui.passOpen = false; ui.deleteOpen = false; ui.sent = false; ui.formError = ''; ui.formNote = '';
  }
  function applyContent(extra) {
    if (!extra || typeof extra !== 'object') { return; }
    C.updates = (Array.isArray(extra.updates) ? extra.updates : []).concat(baseUpdates);
    C.classes.forEach(function (c) { c.video = (extra.videos && extra.videos[c.id]) || baseVideos[c.id]; });
  }
  function banner() {
    var el = document.querySelector('.demo');
    if (!el) { return; }
    if (mode === 'server') { el.hidden = !offline; el.textContent = 'Нет связи с сервером. Занятия работают, а чат и вход появятся, когда вернётся интернет.'; }
    else { el.hidden = mode !== 'demo'; }
  }
  function setMode(next) { mode = next; store(KEY + '.mode', next); banner(); }
  function connect() {
    var timeout = new Promise(function (resolve, reject) { setTimeout(function () { reject(new Error('timeout')); }, 6000); });
    Promise.race([fetch((API ? API + '/' : '') + 'api/health', { cache: 'no-store' }), timeout]).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (health) {
      if (!health || health.ok !== true) {
        // Static hosting: no server behind the site.
        if (mode === 'server') { signOutLocal(); }
        setMode('demo'); render(false); return;
      }
      var wasDemo = mode !== 'server';
      if (wasDemo) { token = ''; me = null; state = freshState(); store(KEY, JSON.stringify(state)); }
      offline = false; inviteRequired = !!health.inviteRequired;
      setMode('server');
      api('GET', '/content').then(function (extra) { store(KEY + '.content', JSON.stringify(extra)); applyContent(extra); render(true); }, function () {});
      if (!token) { render(wasDemo ? false : true); return; }
      if (stored(KEY + '.dirty')) { pushState(); render(true); return; }
      api('GET', '/me').then(function (d) { applyAccount(d.member, d.state); render(true); }, function () {});
    }, function () {
      // No answer at all: keep what we knew. A first visit without a connection falls back to the demo.
      if (mode === 'server') { offline = true; banner(); render(true); }
      else { mode = mode || 'demo'; banner(); render(false); }
    });
  }

  // The open chat topic in server mode: messages are loaded from the server and refreshed every few seconds.
  var chat = { topic: null, list: [], last: 0, loaded: false, error: '', timer: null, busy: false };
  function chatStop() {
    if (chat.timer) { clearInterval(chat.timer); }
    chat = { topic: null, list: [], last: 0, loaded: false, error: '', timer: null, busy: false };
  }
  function chatOpen(id) {
    if (chat.topic === id) { return; }
    chatStop();
    chat.topic = id;
    chat.timer = setInterval(chatPoll, 5000);
    chatPoll();
  }
  function chatMerge(list) {
    list.forEach(function (m) { if (!byId(chat.list, m.id)) { chat.list.push(m); } });
    chat.list.sort(function (a, b) { return a.id - b.id; });
  }
  function chatPoll() {
    var c = chat;
    if (c.busy || document.hidden || !token || !c.topic) { return; }
    c.busy = true;
    api('GET', '/topics/' + c.topic + '/messages?after=' + c.last).then(function (d) {
      c.busy = false;
      if (c !== chat) { return; }
      var alive = {}, before = c.list.length;
      d.alive.forEach(function (id) { alive[id] = true; });
      c.list = c.list.filter(function (m) { return m.id < d.aliveFrom || alive[m.id]; });
      var known = c.list.length;
      chatMerge(d.messages);
      d.messages.forEach(function (m) { if (m.id > c.last) { c.last = m.id; } });
      var changed = !c.loaded || c.error || known !== before || c.list.length !== known;
      c.loaded = true; c.error = '';
      if (changed) { paintMessages(); }
    }, function (e) {
      c.busy = false;
      if (c === chat && !c.loaded && e.status !== 401) { c.error = e.message; paintMessages(); }
    });
  }
  function paintMessages() {
    var box = document.getElementById('msgs'), t = byId(C.topics, chat.topic);
    if (!box || !t) { return; }
    var atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = messagesHtml(t);
    if (atBottom) { box.scrollTop = box.scrollHeight; }
  }
  function when(iso) {
    var d = new Date(iso), now = new Date();
    if (isNaN(d)) { return ''; }
    var time = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    return dayKey(d) === dayKey(now) ? time : d.getDate() + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ' + time;
  }

  // View-only state, reset on reload.
  var ui = { updateOpen: false, cat: 'dance', level: 'Все', rulesOpen: false, menuId: null, manageOpen: false, sent: false, sentLink: '', needText: false, joinError: '', joinMode: 'register', busy: false, passOpen: false, deleteOpen: false, formError: '', formNote: '', chatError: '' };
  // The guided session that is open: class id, step index, seconds left, running, finished.
  var player = null, ticker = null, wakeLock = null, audio = null;

  var view = document.getElementById('view');
  var nav = document.getElementById('nav');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function meta(x) { return C.catNames[x.cat] + (x.level ? ' · ' + x.level : '') + ' · ' + x.mins + ' мин'; }
  function byId(list, id) { for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return list[i]; } } return null; }
  function clock(sec) { var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function whoName(who) { return who === 'teacher' ? C.app.teacher : who; }

  // Completions are logged by local calendar day so the profile can show this week and the streak.
  function dayKey(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function logDone(id) {
    state.done[id] = true;
    state.log.push({ id: id, day: dayKey(new Date()) });
    if (state.log.length > 2000) { state.log = state.log.slice(-2000); }
  }
  function unlogDone(id) {
    delete state.done[id];
    for (var i = state.log.length - 1; i >= 0; i--) { if (state.log[i].id === id) { state.log.splice(i, 1); break; } }
  }
  function stats() {
    var now = new Date(), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    var from = dayKey(monday), count = 0, mins = 0, days = {};
    state.log.forEach(function (e) {
      days[e.day] = true;
      var c = byId(C.classes, e.id);
      if (c && e.day >= from) { count++; mins += c.mins; }
    });
    var streak = 0, d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!days[dayKey(d)]) { d.setDate(d.getDate() - 1); }
    while (days[dayKey(d)]) { streak++; d.setDate(d.getDate() - 1); }
    return { count: count, mins: mins, streak: streak };
  }
  function programProgress(p) {
    var done = 0, next = -1;
    p.days.forEach(function (id, i) { if (state.done[id]) { done++; } else if (next < 0) { next = i; } });
    return { done: done, total: p.days.length, next: next };
  }
  // A class may carry a video: a file under videos/ or an https link to a file or to a known player page.
  function videoBlock(c) {
    var v = c.video || '';
    if (!/^(https:\/\/|videos\/)/.test(v)) { return ''; }
    if (/\.(mp4|webm|mov)(\?.*)?$/i.test(v)) { return '<video class="vid" controls playsinline preload="metadata" data-id="' + c.id + '" src="' + esc(v) + '"></video>'; }
    if (EMBED_HOSTS.indexOf(v.split('/')[2]) === -1) { return ''; }
    return '<iframe class="vid" src="' + esc(v) + '" title="' + esc(c.title) + '" allow="fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  }
  function contactLink(about, text) {
    var k = C.contact || {}, body = '[' + about + '] ' + text;
    if (/^[A-Za-z0-9_]{4,32}$/.test(k.telegram || '')) { return 'https://t.me/' + k.telegram + '?text=' + encodeURIComponent(body); }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k.email || '')) { return 'mailto:' + k.email + '?subject=' + encodeURIComponent(C.app.name + ': ' + about) + '&body=' + encodeURIComponent(text); }
    return '';
  }

  var I = {
    play: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg>',
    chev: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B5A70" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    dots: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="#6B5A70"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    send: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l16-8-6 16-3-6z"/></svg>',
    person: '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    prev: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
    next: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>'
  };
  function heart(on) {
    return '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="' + (on ? '#A81E55' : 'none') + '" stroke="#A81E55" stroke-width="2" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';
  }
  var TABS = [
    ['home', 'Главная', '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'],
    ['classes', 'Занятия', '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>'],
    ['community', 'Сообщество', '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>'],
    ['profile', 'Профиль', '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>']
  ];

  function route() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var known = TABS.some(function (t) { return t[0] === parts[0]; });
    return { tab: known ? parts[0] : 'home', id: parts[1] || null };
  }

  // ---------- guided session ----------

  function beep() {
    if (!state.sound) { return; }
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 660;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + 0.55);
    } catch (e) { /* no audio available */ }
  }
  function holdScreen(on) {
    try {
      if (on && navigator.wakeLock && !wakeLock) { navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }, function () {}); }
      if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) { /* not supported */ }
  }
  function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } holdScreen(false); }
  function openPlayer(c) {
    if (player && player.id === c.id) { return; }
    stopTicker();
    var at = state.last && state.last.id === c.id && state.last.step < c.steps.length ? state.last.step : 0;
    player = { id: c.id, step: at, left: c.steps[at][1], running: false, finished: false };
  }
  function goStep(c, i) {
    if (i >= c.steps.length) {
      player.finished = true; player.running = false; stopTicker();
      logDone(c.id); state.last = null; save(); beep();
      return;
    }
    player.finished = false;
    player.step = Math.max(0, i); player.left = c.steps[player.step][1];
    state.last = { id: c.id, step: player.step }; save();
  }
  function tick() {
    var c = byId(C.classes, player.id);
    player.left -= 1;
    if (player.left <= 0) { goStep(c, player.step + 1); if (!player.finished) { beep(); } render(true); return; }
    var el = document.getElementById('ptime');
    if (el) { el.textContent = clock(player.left); }
  }
  function setRunning(on) {
    player.running = on;
    stopTicker();
    if (on) { ticker = setInterval(tick, 1000); holdScreen(true); }
  }

  // ---------- screens ----------

  function joinScreen() {
    var rules = C.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
    var intro = '<main class="scroll"><section class="tint" style="margin-top:20px"><div class="kicker">ТАНЦЫ · РАСТЯЖКА · МЕДИТАЦИЯ</div>' +
      '<h1>Добро пожаловать в «' + esc(C.app.nameAccusative) + '»</h1>' +
      '<p>Занятия ' + esc(C.app.teacherGenitive) + ' в удобное время и тёплое сообщество женщин, которые танцуют для себя.</p></section>';
    if (mode === 'server') {
      var login = ui.joinMode === 'login';
      var error = ui.joinError ? '<div class="err" role="alert">' + esc(ui.joinError) + '</div>' : '';
      var tabs = '<div class="seg" role="group" aria-label="Регистрация или вход"><button type="button" data-act="joinmode" data-id="register" aria-pressed="' + !login + '">Регистрация</button>' +
        '<button type="button" data-act="joinmode" data-id="login" aria-pressed="' + login + '">Вход</button></div>';
      var email = '<label class="field">Почта<input type="email" name="email" maxlength="254" autocomplete="email" inputmode="email" placeholder="name@example.com"></label>';
      if (login) {
        return intro + '<form class="card" data-form="join" novalidate>' + tabs + email +
          '<label class="field">Пароль<input type="password" name="password" maxlength="200" autocomplete="current-password"></label>' + error +
          '<button class="btn wide" type="submit"' + (ui.busy ? ' disabled' : '') + '>Войти</button>' +
          '<p class="muted" style="font-size:13px">Забыли пароль? Напишите ' + esc(C.app.teacherDative) + ', и она выдаст временный.</p></form></main>';
      }
      return intro + '<form class="card" data-form="join" novalidate>' + tabs +
        '<label class="field">Как вас зовут?<input type="text" name="name" maxlength="40" autocomplete="given-name" placeholder="Имя"></label>' + email +
        '<label class="field">Пароль<input type="password" name="password" maxlength="200" autocomplete="new-password" placeholder="Не короче 8 символов"></label>' +
        (inviteRequired ? '<label class="field">Код приглашения<input type="text" name="invite" maxlength="20" autocomplete="off" autocapitalize="characters" placeholder="Код от ' + esc(C.app.teacherGenitive) + '"></label>' : '') +
        '<label class="opt"><input type="checkbox" name="adult">Мне есть 18 лет</label>' +
        '<label class="opt"><input type="checkbox" name="rules">Я принимаю правила сообщества</label>' +
        '<details><summary class="link" style="display:inline-flex;align-items:center">Читать правила</summary><ol>' + rules + '</ol></details>' + error +
        '<button class="btn wide" type="submit"' + (ui.busy ? ' disabled' : '') + '>Создать аккаунт</button></form></main>';
    }
    return intro +
      '<form class="card" data-form="join" novalidate>' +
      '<label class="field">Как вас зовут?<input type="text" name="name" maxlength="40" autocomplete="given-name" placeholder="Имя"></label>' +
      '<label class="opt"><input type="checkbox" name="adult">Мне есть 18 лет</label>' +
      '<label class="opt"><input type="checkbox" name="rules">Я принимаю правила сообщества</label>' +
      '<details><summary class="link" style="display:inline-flex;align-items:center">Читать правила</summary><ol>' + rules + '</ol></details>' +
      (ui.joinError ? '<div class="err" role="alert">' + esc(ui.joinError) + '</div>' : '') +
      '<button class="btn wide" type="submit">Начать</button></form></main>';
  }

  function classRow(id) {
    var c = byId(C.classes, id);
    return '<a href="#/classes/' + id + '"><span class="col"><span class="sb">' + esc(c.title) + '</span><span class="muted">' + esc(meta(c)) + '</span></span>' + I.chev + '</a>';
  }

  function homeScreen() {
    var u = C.updates[0];
    var more = ui.updateOpen
      ? '<p><strong>Новое на этой неделе.</strong> ' + esc(u.fresh) + '</p><p><strong>Попробуйте.</strong> ' + esc(u.tryIt) + '</p><p><strong>Из сообщества.</strong> ' + esc(u.community) + '</p>' +
        '<a class="link" style="display:inline-flex;align-items:center" href="#/home/updates">Прошлые выпуски</a>'
      : '';
    var last = state.last && byId(C.classes, state.last.id), cont;
    if (last) {
      cont = '<section class="sec"><h2>Продолжить занятие</h2><a class="card cont" href="#/classes/' + last.id + '"><span class="thumb ' + last.cat + '" style="width:76px;height:76px">' + I.play + '</span>' +
        '<span class="col"><span class="b">' + esc(last.title) + '</span><span class="muted">Шаг ' + (state.last.step + 1) + ' из ' + last.steps.length + '</span>' +
        '<span class="bar"><i style="width:' + Math.round(state.last.step / last.steps.length * 100) + '%"></i></span></span></a></section>';
    } else {
      var first = byId(C.classes, C.startWith);
      cont = '<section class="sec"><h2>Начните с этого</h2><a class="card cont" href="#/classes/' + first.id + '"><span class="thumb ' + first.cat + '" style="width:76px;height:76px">' + I.play + '</span>' +
        '<span class="col"><span class="b">' + esc(first.title) + '</span><span class="muted">' + esc(meta(first)) + '</span></span></a></section>';
    }
    return '<header class="head row"><div class="serif it" style="font-size:24px">' + esc(C.app.name) + '</div><div class="muted">Здравствуйте, ' + esc(state.profile.name) + '</div></header>' +
      '<main class="scroll">' +
      '<section class="tint"><div class="kicker">НОВОСТИ НЕДЕЛИ · ' + esc(u.dates.toUpperCase()) + '</div><h1>' + esc(u.title) + '</h1><p>' + esc(u.lead) + '</p>' + more +
      '<button class="btn" data-act="update" aria-expanded="' + ui.updateOpen + '">' + (ui.updateOpen ? 'Свернуть' : 'Читать новости') + '</button></section>' + cont +
      programCard() +
      '<section class="sec"><h2>Новое на этой неделе</h2><div class="card rows">' + C.newThisWeek.map(classRow).join('') + '</div></section>' +
      '<section class="dark"><div class="kicker">ТЕМА НЕДЕЛИ</div><div class="serif it" style="font-size:21px;line-height:1.25">' + esc(u.question) + '</div>' +
      '<a class="btn white" href="#/community/growth">Перейти в чат</a></section></main>';
  }

  function programCard() {
    var best = null, bestP = null;
    (C.programs || []).forEach(function (p) {
      var g = programProgress(p);
      if (g.next >= 0 && (!bestP || g.done > bestP.done)) { best = p; bestP = g; }
    });
    if (!best) { return ''; }
    return '<section class="sec"><h2>' + (bestP.done ? 'Ваша программа' : 'Попробуйте программу') + '</h2><a class="card cont" href="#/classes/' + best.id + '">' +
      '<span class="col"><span class="b">' + esc(best.title) + '</span><span class="muted">День ' + (bestP.next + 1) + ' из ' + bestP.total + '</span>' +
      '<span class="bar"><i style="width:' + Math.round(bestP.done / bestP.total * 100) + '%"></i></span></span>' + I.chev + '</a></section>';
  }

  function updatesScreen() {
    var list = C.updates.map(function (u, i) {
      return '<details class="card issue"' + (i === 0 ? ' open' : '') + '><summary><span class="col"><span class="kicker">' + esc(u.dates.toUpperCase()) + '</span><span class="b">' + esc(u.title) + '</span></span></summary>' +
        '<div class="issue-body"><p>' + esc(u.lead) + '</p><p><strong>Новое.</strong> ' + esc(u.fresh) + '</p><p><strong>Попробуйте.</strong> ' + esc(u.tryIt) + '</p><p><strong>Из сообщества.</strong> ' + esc(u.community) + '</p></div></details>';
    }).join('');
    return '<main class="scroll tight" style="padding-top:0"><div style="padding:12px 0 0;margin-left:-8px"><a class="back" href="#/home">' + I.back + 'Главная</a></div><h1 style="margin-bottom:6px">Новости недели</h1>' + list + '</main>';
  }

  function classesScreen() {
    var cats = CATS.map(function (c) { return '<button data-act="cat" data-id="' + c[0] + '" aria-pressed="' + (ui.cat === c[0]) + '">' + c[1] + '</button>'; }).join('');
    var levels = ui.cat !== 'dance' ? '' : '<div class="pills" role="group" aria-label="Уровень">' +
      LEVELS.map(function (l) { return '<button data-act="level" data-id="' + l + '" aria-pressed="' + (ui.level === l) + '">' + l + '</button>'; }).join('') + '</div>';
    var items = ui.cat === 'programs' ? (C.programs || []).map(function (p) {
      var g = programProgress(p);
      return '<a class="card cont" href="#/classes/' + p.id + '"><span class="col"><span class="b">' + esc(p.title) + '</span>' +
        '<span class="muted">' + g.total + ' дней · пройдено ' + g.done + '</span><span class="bar"><i style="width:' + Math.round(g.done / g.total * 100) + '%"></i></span></span>' + I.chev + '</a>';
    }).join('') : C.classes.filter(function (x) {
      if (ui.cat === 'saved') { return !!state.saved[x.id]; }
      return x.cat === ui.cat && (ui.cat !== 'dance' || ui.level === 'Все' || x.level === ui.level);
    }).map(function (x) {
      var on = !!state.saved[x.id];
      return '<div class="card item"><a href="#/classes/' + x.id + '"><span class="thumb ' + x.cat + '" style="width:60px;height:60px">' + I.play + '</span>' +
        '<span class="col"><span class="b">' + esc(x.title) + '</span><span class="muted">' + esc(meta(x)) + '</span>' + (state.done[x.id] ? '<span class="ok">Пройдено</span>' : '') + '</span></a>' +
        '<button class="icon" data-act="save" data-id="' + x.id + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Убрать из избранного: ' : 'Сохранить: ') + esc(x.title) + '">' + heart(on) + '</button></div>';
    }).join('');
    if (!items) { items = '<p class="muted" style="text-align:center;font-size:15px;margin-top:24px">Здесь пока пусто. Нажмите на сердечко у любого занятия, чтобы сохранить его.</p>'; }
    return '<header class="head"><h1>Занятия</h1><div class="seg" role="group" aria-label="Категория">' + cats + '</div>' + levels + '</header><main class="scroll tight">' + items + '</main>';
  }

  function programScreen(p) {
    var g = programProgress(p);
    var days = p.days.map(function (id, i) {
      var c = byId(C.classes, id), done = !!state.done[id];
      return '<a class="' + (i === g.next ? 'now' : '') + '" href="#/classes/' + id + '"><span class="col"><span class="kicker">ДЕНЬ ' + (i + 1) + '</span><span class="sb">' + esc(c.title) + '</span>' +
        '<span class="muted">' + esc(meta(c)) + '</span></span>' + (done ? '<span class="ok">Пройдено</span>' : I.chev) + '</a>';
    }).join('');
    var cta = g.next < 0 ? '<div class="tint" style="border-radius:16px;padding:16px"><div class="b">Программа пройдена.</div><div>Можно повторить любой день или выбрать следующую программу.</div></div>'
      : '<a class="btn wide" href="#/classes/' + p.days[g.next] + '">' + (g.done ? 'Продолжить: день ' : 'Начать: день ') + (g.next + 1) + '</a>';
    return '<main class="scroll tight" style="padding-top:0"><div style="padding:12px 0 0;margin-left:-8px"><a class="back" href="#/classes">' + I.back + 'Все занятия</a></div>' +
      '<h1>' + esc(p.title) + '</h1><p>' + esc(p.about) + '</p>' +
      '<div class="muted">Пройдено ' + g.done + ' из ' + g.total + '</div><div class="bar" style="margin:0 0 6px"><i style="width:' + Math.round(g.done / g.total * 100) + '%"></i></div>' +
      cta + '<div class="card rows prog">' + days + '</div></main>';
  }

  function classScreen(c) {
    openPlayer(c);
    var on = !!state.saved[c.id], done = !!state.done[c.id], p = player, n = c.steps.length;
    var stage = p.finished
      ? '<div class="p-step">Занятие завершено</div><div class="p-name">Спасибо себе за это время.</div>' +
        '<button class="btn white" data-act="restart" style="align-self:center">Пройти ещё раз</button>'
      : '<div class="p-step">Шаг ' + (p.step + 1) + ' из ' + n + '</div><div class="p-name">' + esc(c.steps[p.step][0]) + '</div>' +
        '<div class="p-time" id="ptime" aria-live="off">' + clock(p.left) + '</div>' +
        '<div class="p-ctl"><button class="p-btn" data-act="prev" aria-label="Предыдущий шаг">' + I.prev + '</button>' +
        '<button class="play" data-act="play" aria-label="' + (p.running ? 'Пауза' : 'Начать') + '"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="#2A1A2E"><path d="' + (p.running ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z') + '"/></svg></button>' +
        '<button class="p-btn" data-act="next" aria-label="Следующий шаг">' + I.next + '</button></div>';
    var vid = videoBlock(c);
    var steps = vid ? c.steps.map(function (s) {
      return '<li><span>' + esc(s[0]) + '</span><span class="muted">' + clock(s[1]) + '</span></li>';
    }).join('') : c.steps.map(function (s, i) {
      var cls = p.finished || i < p.step ? 'past' : (i === p.step ? 'now' : '');
      return '<li class="' + cls + '"><button data-act="step" data-id="' + i + '"><span>' + esc(s[0]) + '</span><span class="muted">' + clock(s[1]) + '</span></button></li>';
    }).join('');
    return '<main class="scroll tight" style="padding:0 0 24px"><div style="padding:12px 12px 4px"><a class="back" href="#/classes">' + I.back + 'Все занятия</a></div>' +
      (vid || '<div class="player ' + c.cat + '">' + stage + '</div>') +
      '<div class="pad"><h1 style="font-size:26px;line-height:1.2">' + esc(c.title) + '</h1><div class="muted">' + esc(meta(c)) + '</div>' +
      '<p>' + esc(c.about) + '</p><p class="muted" style="font-size:14px"><strong>Что понадобится.</strong> ' + esc(c.need) + '</p>' +
      (vid ? '' : '<label class="opt" style="min-height:44px"><input type="checkbox" name="sound"' + (state.sound ? ' checked' : '') + '>Звуковой сигнал при смене шага</label>') +
      '<h2>План занятия</h2><ol class="steps' + (vid ? ' plain' : '') + '">' + steps + '</ol>' +
      '<button class="btn wide" data-act="done" data-id="' + c.id + '" aria-pressed="' + done + '">' + (done ? 'Пройдено ✓' : 'Отметить пройденным') + '</button>' +
      '<button class="btn wide line" data-act="save" data-id="' + c.id + '" aria-pressed="' + on + '">' + (on ? 'В избранном' : 'Сохранить') + '</button>' +
      '<p class="muted">' + (vid ? '' : 'К этому занятию пока нет видео, поэтому оно идёт по шагам с таймером. ') + 'Это общие рекомендации по движению, а не медицинский совет. Остановитесь, если чувствуете боль.</p></div></main>';
  }

  function communityScreen() {
    var topics = C.topics.map(function (t) {
      return '<a class="card topic" href="#/community/' + t.id + '"><span class="dot serif it" style="background:' + t.dot + '">' + esc(t.name.charAt(0)) + '</span>' +
        '<span class="col"><span class="b">' + esc(t.name) + '</span><span class="muted">' + esc(t.about) + '</span></span>' + I.chev + '</a>';
    }).join('');
    var rules = ui.rulesOpen ? '<ol>' + C.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ol>' : '';
    return '<header class="head" style="gap:6px"><h1>Сообщество</h1><p class="muted">Только для женщин 18+. Модератор читает каждую жалобу.</p></header>' +
      '<main class="scroll tight">' + (/^https:\/\/t\.me\//.test((C.community || {}).telegramGroup || '') ? '<a class="btn wide" target="_blank" rel="noopener" href="' + esc(C.community.telegramGroup) + '">Общий чат в Telegram</a>' : '') +
      '<h2 style="margin-top:4px">Чаты по темам</h2>' + topics +
      '<button class="rules" data-act="rules" aria-expanded="' + ui.rulesOpen + '">Правила сообщества<span class="sb" style="font-size:13px">' + (ui.rulesOpen ? 'Скрыть' : 'Читать') + '</span></button>' + rules + '</main>';
  }

  function demoMessagesHtml(t) {
    return C.messages[t.id].concat(state.mine[t.id] || []).map(function (m) {
      var mine = m.who === 'me', teacher = m.who === 'teacher', name = whoName(m.who), acc = C.accusative[name] || name;
      if (!mine && state.blocked[m.who]) {
        return '<div class="msg"><div class="note">Вы заблокировали ' + esc(acc) + '.<button data-act="unblock" data-id="' + esc(m.who) + '">Отменить</button></div></div>';
      }
      if (state.reported[m.id]) { return '<div class="msg"><div class="note">Вы пожаловались на это сообщение. Модератор его проверит.</div></div>'; }
      var open = ui.menuId === m.id;
      return '<div class="msg' + (mine ? ' mine' : '') + '"><div class="bub-row"><div class="bub">' +
        (mine ? '' : '<span class="who">' + esc(name) + (teacher ? ' · Преподаватель' : '') + '</span>') + '<span>' + esc(m.text) + '</span></div>' +
        (!mine && !teacher ? '<button class="icon" data-act="menu" data-id="' + m.id + '" aria-expanded="' + open + '" aria-label="Действия с сообщением: ' + esc(name) + '">' + I.dots + '</button>' : '') + '</div>' +
        (open ? '<div class="acts"><button data-act="report" data-id="' + m.id + '">Пожаловаться</button><button data-act="block" data-id="' + esc(m.who) + '">Заблокировать ' + esc(acc) + '</button></div>' : '') + '</div>';
    }).join('');
  }
  function messagesHtml(t) {
    if (mode !== 'server') { return demoMessagesHtml(t); }
    if (chat.error) { return '<p class="muted" style="text-align:center;margin-top:24px">' + esc(chat.error) + '</p>'; }
    if (!chat.loaded) { return '<p class="muted" style="text-align:center;margin-top:24px">Загружаем сообщения…</p>'; }
    if (!chat.list.length) { return '<p class="muted" style="text-align:center;margin-top:24px">Здесь пока тихо. Напишите первое сообщение.</p>'; }
    var owner = me.role === 'owner';
    return chat.list.map(function (m) {
      var mine = m.memberId === me.id, id = String(m.id), who = String(m.memberId);
      if (!mine && state.blocked[who]) {
        return '<div class="msg"><div class="note">Сообщение скрыто: вы заблокировали эту участницу (' + esc(m.name) + ').<button data-act="unblock" data-id="' + who + '">Отменить</button></div></div>';
      }
      if (state.reported[id]) { return '<div class="msg"><div class="note">Вы пожаловались на это сообщение. Модератор его проверит.</div></div>'; }
      var open = ui.menuId === id, acts = '';
      if (mine || owner) { acts = '<button data-act="delmsg" data-id="' + id + '">Удалить сообщение</button>'; }
      else if (!m.teacher) { acts = '<button data-act="report" data-id="' + id + '">Пожаловаться</button><button data-act="block" data-id="' + who + '">Заблокировать участницу</button>'; }
      return '<div class="msg' + (mine ? ' mine' : '') + '"><div class="bub-row"><div class="bub">' +
        (mine ? '' : '<span class="who">' + esc(m.name) + (m.teacher ? ' · Преподаватель' : '') + '</span>') + '<span>' + esc(m.text) + '</span><span class="when">' + when(m.at) + '</span></div>' +
        (acts ? '<button class="icon" data-act="menu" data-id="' + id + '" aria-expanded="' + open + '" aria-label="Действия с сообщением: ' + esc(m.name) + '">' + I.dots + '</button>' : '') + '</div>' +
        (open ? '<div class="acts">' + acts + '</div>' : '') + '</div>';
    }).join('');
  }

  function threadScreen(t) {
    return '<div class="bar-top"><a class="icon" href="#/community" aria-label="Все темы">' + I.back + '</a><h2>' + esc(t.name) + '</h2></div>' +
      '<div class="msgs" id="msgs">' + messagesHtml(t) + '</div>' +
      (ui.chatError ? '<div class="err" role="alert" style="padding:6px 16px">' + esc(ui.chatError) + '</div>' : '') +
      '<form class="composer" data-form="msg" data-id="' + t.id + '"><input type="text" name="text" aria-label="Напишите сообщение" placeholder="Напишите сообщение" autocomplete="off" maxlength="1000">' +
      '<button class="send" type="submit" aria-label="Отправить">' + I.send + '</button></form>';
  }

  function profileScreen() {
    var st = stats();
    var manage = ui.manageOpen
      ? '<fieldset class="card"><legend>Способ оплаты</legend>' +
        '<label class="opt"><input type="radio" name="pay" value="card"' + (state.pay === 'card' ? ' checked' : '') + '>Банковская карта</label>' +
        '<label class="opt"><input type="radio" name="pay" value="other"' + (state.pay === 'other' ? ' checked' : '') + '>Оплата из России (способ уточняется)</label></fieldset>'
      : '';
    var server = mode === 'server';
    var feedback = ui.sent && server
      ? '<div class="tint" style="border-radius:16px;padding:18px;gap:6px"><div class="b">Спасибо, сообщение отправлено.</div><div>' + esc(C.app.teacher) + ' прочитает его лично.</div><button class="link" data-act="again">Написать ещё</button></div>'
      : ui.sent
      ? '<div class="tint" style="border-radius:16px;padding:18px;gap:6px"><div class="b">Спасибо.</div><div>' + (ui.sentLink ? 'Откроется готовое сообщение для ' + esc(C.app.teacherGenitive) + '. Осталось нажать «Отправить».' : 'В демо-версии сообщение сохранено только на этом устройстве.') + '</div>' +
        (ui.sentLink ? '<a class="btn" target="_blank" rel="noopener" href="' + esc(ui.sentLink) + '">Открыть сообщение</a>' : '') + '<button class="link" data-act="again">Написать ещё</button></div>'
      : '<form class="card" data-form="feedback" novalidate><label class="field">Тема<select name="about"><option>Занятия</option><option>Сообщество</option><option>Что-то не работает</option><option>Идея</option></select></label>' +
        '<label class="field">Ваше сообщение<textarea name="text" rows="4" maxlength="2000" placeholder="Что сделало бы приложение лучше для вас?"></textarea></label>' +
        (ui.needText ? '<div class="err" role="alert">' + esc(ui.formError || 'Сначала напишите пару слов.') + '</div>' : '') +
        '<button class="btn wide" type="submit"' + (ui.busy ? ' disabled' : '') + '>Отправить ' + esc(C.app.teacherDative) + '</button></form>';
    var plan = server
      ? '<section class="sec"><h2>Подписка</h2><div class="card" style="padding:16px;gap:4px"><div class="b">Сейчас доступ открыт</div><div class="muted">Все занятия и чаты доступны участницам без оплаты. Оплата в приложении появится позже, мы предупредим заранее.</div></div></section>'
      : '<section class="sec"><h2>Подписка</h2><div class="dark" style="gap:6px"><div class="serif it" style="font-size:22px">' + esc(C.plan.name) + '</div>' +
        '<div style="font-size:14px;color:#F3DCE6">' + esc(C.plan.price) + ' · ' + esc(C.plan.note) + '</div>' +
        '<button class="btn white" style="margin-top:8px" data-act="manage" aria-expanded="' + ui.manageOpen + '">' + (ui.manageOpen ? 'Закрыть' : 'Управлять подпиской') + '</button></div>' + manage + '</section>';
    var note = ui.formNote ? '<div class="ok" role="status" style="padding:0 4px">' + esc(ui.formNote) + '</div>' : '';
    var settings = !server
      ? '<label class="switch sb">Новости недели на почту<input type="checkbox" name="email"' + (state.emailOn ? ' checked' : '') + '></label><button class="sb" type="button" data-act="logout">Выйти</button>'
      : (me.role === 'owner' ? '<a class="sb" href="owner.html">Панель преподавателя' + I.chev + '</a>' : '') +
        '<button class="sb" type="button" data-act="passopen" aria-expanded="' + ui.passOpen + '">Сменить пароль</button>' +
        '<button class="sb" type="button" data-act="logout">Выйти</button>' +
        (me.role === 'owner' ? '' : '<button class="sb" type="button" data-act="delopen" aria-expanded="' + ui.deleteOpen + '">Удалить аккаунт</button>');
    var extra = !server ? '' : note +
      (ui.passOpen ? '<form class="card" data-form="pass" novalidate><label class="field">Текущий пароль<input type="password" name="current" maxlength="200" autocomplete="current-password"></label>' +
        '<label class="field">Новый пароль<input type="password" name="next" maxlength="200" autocomplete="new-password" placeholder="Не короче 8 символов"></label>' +
        (ui.formError && !ui.needText ? '<div class="err" role="alert">' + esc(ui.formError) + '</div>' : '') +
        '<button class="btn wide" type="submit"' + (ui.busy ? ' disabled' : '') + '>Сохранить пароль</button></form>' : '') +
      (ui.deleteOpen ? '<div class="card" style="padding:16px;gap:10px"><div class="b">Удалить аккаунт?</div><div class="muted">Исчезнут ваш профиль, прогресс и все ваши сообщения в чатах. Это нельзя отменить.</div>' +
        (ui.formError && !ui.needText ? '<div class="err" role="alert">' + esc(ui.formError) + '</div>' : '') +
        '<button class="btn wide" type="button" data-act="delyes">Да, удалить навсегда</button><button class="btn wide line" type="button" data-act="delopen">Оставить</button></div>' : '');
    return '<header class="head who-row"><div class="avatar">' + I.person + '</div><div><h1 style="font-size:26px">' + esc(state.profile.name) + '</h1><div class="muted">' + (server ? esc(me.email) + (me.role === 'owner' ? ' · Преподаватель' : '') : 'Демо-профиль на этом устройстве') + '</div></div></header>' +
      '<main class="scroll">' +
      '<section class="sec"><h2>Ваш прогресс</h2><div class="tiles">' +
      '<div class="card"><span class="num">' + st.count + '</span><span class="muted">занятий за неделю</span></div>' +
      '<div class="card"><span class="num">' + st.mins + '</span><span class="muted">минут за неделю</span></div>' +
      '<div class="card"><span class="num">' + st.streak + '</span><span class="muted">дней подряд</span></div></div></section>' +
      plan +
      '<section class="sec"><h2>Обратная связь</h2>' + feedback + '</section>' +
      '<section class="sec"><h2>Настройки</h2><div class="card rows">' + settings + '</div>' + extra + '</section>' +
      '<p class="muted" style="text-align:center">Версия ' + VERSION + '</p></main>';
  }

  // ---------- render and events ----------

  var lastKey = '';
  function render(keepScroll) {
    var r = route(), html, key = r.tab + '/' + (r.id || '');
    var scroller = view.querySelector('.scroll, .msgs');
    var y = keepScroll && scroller && key === lastKey ? scroller.scrollTop : 0;
    var inClass = false, thread = null;
    var draft = view.querySelector('.composer input');
    draft = draft && key === lastKey ? draft.value : '';
    if (!mode) { view.innerHTML = '<main class="scroll"><p class="muted" style="text-align:center;margin-top:40px">Загрузка…</p></main>'; nav.hidden = true; return; }
    if (!state.profile) { html = joinScreen(); key = 'join'; }
    else if (r.tab === 'classes') {
      var c = r.id && byId(C.classes, r.id), prog = r.id && byId(C.programs || [], r.id);
      inClass = !!c;
      html = c ? classScreen(c) : (prog ? programScreen(prog) : classesScreen());
    }
    else if (r.tab === 'community') {
      thread = r.id && byId(C.topics, r.id);
      if (thread && mode === 'server') { chatOpen(thread.id); }
      html = thread ? threadScreen(thread) : communityScreen();
    }
    else if (r.tab === 'profile') { html = profileScreen(); }
    else { html = r.id === 'updates' ? updatesScreen() : homeScreen(); }
    if (!inClass && player) { stopTicker(); player = null; }
    if (!(thread && state.profile) && chat.topic) { chatStop(); }
    view.innerHTML = html;
    if (draft && view.querySelector('.composer input')) { view.querySelector('.composer input').value = draft; }
    nav.hidden = !state.profile;
    nav.innerHTML = TABS.map(function (tab) {
      return '<a href="#/' + tab[0] + '"' + (tab[0] === r.tab ? ' aria-current="page"' : '') + '><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + tab[2] + '</svg>' + tab[1] + '</a>';
    }).join('');
    scroller = view.querySelector('.scroll, .msgs');
    if (scroller) { scroller.scrollTop = scroller.id === 'msgs' && key !== lastKey ? scroller.scrollHeight : y; }
    lastKey = key;
  }

  function toggle(map, id) { if (map[id]) { delete map[id]; } else { map[id] = true; } save(); }

  view.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) { return; }
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    var c = player && byId(C.classes, player.id);
    if (act === 'update') { ui.updateOpen = !ui.updateOpen; }
    else if (act === 'cat') { ui.cat = id; }
    else if (act === 'level') { ui.level = id; }
    else if (act === 'save') { toggle(state.saved, id); }
    else if (act === 'done') { if (state.done[id]) { unlogDone(id); } else { logDone(id); } save(); }
    else if (act === 'play' && c) { setRunning(!player.running); if (player.running) { beep(); } }
    else if (act === 'prev' && c) { goStep(c, player.step - 1); }
    else if (act === 'next' && c) { goStep(c, player.step + 1); }
    else if (act === 'step' && c) { goStep(c, Number(id)); }
    else if (act === 'restart' && c) { goStep(c, 0); }
    else if (act === 'rules') { ui.rulesOpen = !ui.rulesOpen; }
    else if (act === 'menu') { ui.menuId = ui.menuId === id ? null : id; }
    else if (act === 'report') { state.reported[id] = true; ui.menuId = null; save(); if (mode === 'server') { api('POST', '/messages/' + id + '/report').catch(function () {}); } }
    else if (act === 'delmsg') {
      ui.menuId = null;
      api('DELETE', '/messages/' + id).then(function () {
        chat.list = chat.list.filter(function (m) { return String(m.id) !== id; });
        paintMessages();
      }, function (err) { ui.chatError = err.message; render(true); });
    }
    else if (act === 'joinmode') { ui.joinMode = id; ui.joinError = ''; }
    else if (act === 'passopen') { ui.passOpen = !ui.passOpen; ui.deleteOpen = false; ui.formError = ''; ui.formNote = ''; ui.needText = false; }
    else if (act === 'delopen') { ui.deleteOpen = !ui.deleteOpen; ui.passOpen = false; ui.formError = ''; ui.formNote = ''; ui.needText = false; }
    else if (act === 'delyes') {
      api('DELETE', '/me').then(function () { signOutLocal(); location.hash = '#/home'; render(false); }, function (err) { ui.formError = err.message; render(true); });
      return;
    }
    else if (act === 'block') { state.blocked[id] = true; ui.menuId = null; save(); }
    else if (act === 'unblock') { delete state.blocked[id]; save(); }
    else if (act === 'manage') { ui.manageOpen = !ui.manageOpen; }
    else if (act === 'again') { ui.sent = false; }
    else if (act === 'logout' && mode === 'server') {
      // Send unsaved progress first, then end the session on the server and on this device.
      var bye = function () { api('POST', '/logout').catch(function () {}); signOutLocal(); ui.joinMode = 'login'; location.hash = '#/home'; render(false); };
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; var s = {}; SYNCED.forEach(function (k) { s[k] = state[k]; }); api('PUT', '/me/state', { state: s }).then(bye, bye); } else { bye(); }
      return;
    }
    else if (act === 'logout') { state.profile = null; save(); location.hash = '#/home'; }
    if ((act === 'save' || act === 'done') && el.classList.contains('wide')) {
      var onNow = act === 'save' ? !!state.saved[id] : !!state.done[id];
      el.setAttribute('aria-pressed', onNow);
      el.textContent = act === 'save' ? (onNow ? 'В избранном' : 'Сохранить') : (onNow ? 'Пройдено ✓' : 'Отметить пройденным');
      return;
    }
    render(true);
    var again = view.querySelector('[data-act="' + act + '"]' + (id ? '[data-id="' + id.replace(/"/g, '\\"') + '"]' : ''));
    if (again) { again.focus(); }
  });

  view.addEventListener('submit', function (e) {
    var form = e.target.closest('[data-form]');
    if (!form) { return; }
    e.preventDefault();
    var kind = form.getAttribute('data-form');
    if (ui.busy) { return; }
    // Re-draw the screen without losing what is typed in the form.
    var redraw = function () {
      var values = {};
      Array.prototype.forEach.call(form.elements, function (el) { if (el.name) { values[el.name] = el.type === 'checkbox' ? el.checked : el.value; } });
      render(true);
      var f = view.querySelector('[data-form=' + kind + ']');
      if (f) { Object.keys(values).forEach(function (n) { if (f.elements[n]) { if (f.elements[n].type === 'checkbox') { f.elements[n].checked = values[n]; } else { f.elements[n].value = values[n]; } } }); }
    };
    var el = form.elements;
    if (kind === 'join' && mode === 'server') {
      var login = ui.joinMode === 'login', mail = el.email.value.trim(), pass = el.password.value;
      ui.joinError = '';
      if (!login && !el.name.value.trim()) { ui.joinError = 'Напишите, как к вам обращаться.'; }
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { ui.joinError = 'Проверьте адрес почты.'; }
      else if (!login && pass.length < 8) { ui.joinError = 'Пароль должен быть не короче 8 символов.'; }
      else if (login && !pass) { ui.joinError = 'Введите пароль.'; }
      else if (!login && !el.adult.checked) { ui.joinError = 'Сообщество открыто только для женщин старше 18 лет.'; }
      else if (!login && !el.rules.checked) { ui.joinError = 'Чтобы продолжить, примите правила сообщества.'; }
      if (ui.joinError) { redraw(); return; }
      ui.busy = true; redraw();
      api('POST', login ? '/login' : '/register', login ? { email: mail, password: pass }
        : { name: el.name.value.trim(), email: mail, password: pass, adult: true, rules: true, invite: el.invite ? el.invite.value.trim() : '' }).then(function (d) {
        ui.busy = false; signIn(d); location.hash = '#/home'; render(false);
      }, function (err) { ui.busy = false; ui.joinError = err.message; redraw(); });
      return;
    }
    if (kind === 'pass') {
      ui.formError = ''; ui.formNote = ''; ui.needText = false;
      if (el.next.value.length < 8) { ui.formError = 'Новый пароль должен быть не короче 8 символов.'; redraw(); return; }
      ui.busy = true; redraw();
      api('POST', '/me/password', { current: el.current.value, next: el.next.value }).then(function () {
        ui.busy = false; ui.passOpen = false; ui.formNote = 'Пароль изменён. На других устройствах нужно войти заново.'; render(true);
      }, function (err) { ui.busy = false; ui.formError = err.message; redraw(); });
      return;
    }
    if (kind === 'join') {
      var name = form.elements.name.value.trim();
      if (!name) { ui.joinError = 'Напишите, как к вам обращаться.'; }
      else if (!form.elements.adult.checked) { ui.joinError = 'Сообщество открыто только для женщин старше 18 лет.'; }
      else if (!form.elements.rules.checked) { ui.joinError = 'Чтобы продолжить, примите правила сообщества.'; }
      else { ui.joinError = ''; state.profile = { name: name }; save(); render(false); return; }
      var keep = { name: form.elements.name.value, adult: form.elements.adult.checked, rules: form.elements.rules.checked };
      render(true);
      var f = view.querySelector('[data-form=join]');
      f.elements.name.value = keep.name; f.elements.adult.checked = keep.adult; f.elements.rules.checked = keep.rules;
      return;
    }
    var text = form.elements.text.value.trim();
    if (kind === 'msg') {
      if (!text) { return; }
      var id = form.getAttribute('data-id');
      if (mode === 'server') {
        ui.busy = true; ui.chatError = '';
        api('POST', '/topics/' + id + '/messages', { text: text }).then(function (d) {
          ui.busy = false;
          if (chat.topic === id) { chatMerge([d.message]); chat.loaded = true; }
          var input = view.querySelector('.composer input');
          if (input) { input.value = ''; }
          render(false);
          if (view.querySelector('.composer input')) { view.querySelector('.composer input').focus(); }
        }, function (err) { ui.busy = false; ui.chatError = err.message; render(true); });
        return;
      }
      (state.mine[id] = state.mine[id] || []).push({ id: 'u' + Date.now(), who: 'me', text: text });
      save();
      render(false);
      var box = document.getElementById('msgs');
      box.scrollTop = box.scrollHeight;
      view.querySelector('.composer input').focus();
    } else {
      ui.formError = '';
      if (!text) { ui.needText = true; render(true); view.querySelector('textarea').focus(); return; }
      var about = form.elements.about.value;
      if (mode === 'server') {
        ui.busy = true; ui.needText = false; redraw();
        api('POST', '/feedback', { about: about, text: text }).then(function () { ui.busy = false; ui.sent = true; render(true); },
          function (err) { ui.busy = false; ui.needText = true; ui.formError = err.message; redraw(); });
        return;
      }
      state.feedback.push({ about: about, text: text, at: new Date().toISOString() });
      save();
      ui.needText = false; ui.sent = true; ui.sentLink = contactLink(about, text);
      render(true);
      if (ui.sentLink) { window.open(ui.sentLink, '_blank', 'noopener'); }
    }
  });

  view.addEventListener('change', function (e) {
    if (e.target.name === 'pay') { state.pay = e.target.value; save(); }
    else if (e.target.name === 'email') { state.emailOn = e.target.checked; save(); }
    else if (e.target.name === 'sound') { state.sound = e.target.checked; save(); }
  });

  // Media events do not bubble, so listen in the capture phase.
  view.addEventListener('ended', function (e) {
    var id = e.target.getAttribute && e.target.getAttribute('data-id');
    if (!id || !byId(C.classes, id)) { return; }
    logDone(id); save();
    var btn = view.querySelector('[data-act=done]');
    if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.textContent = 'Пройдено ✓'; }
  }, true);

  window.addEventListener('hashchange', function () { ui.menuId = null; ui.chatError = ''; render(false); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && player && player.running) { setRunning(false); render(true); }
    if (document.hidden && syncTimer) { pushState(true); }
    if (!document.hidden) { chatPoll(); }
  });
  window.addEventListener('online', function () { if (mode === 'server' && offline) { connect(); } });
  if (mode === 'server') { applyContent(storedJson(KEY + '.content')); }
  banner();
  render(false);
  connect();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
  }
})();
