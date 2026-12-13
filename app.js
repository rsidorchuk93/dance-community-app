(function () {
  'use strict';

  var TEACHER = '[ЕЁ ИМЯ]';
  var KEY = 'danceapp.v1';

  var CLASSES = [
    { id: 'c1', title: 'Плавная разминка', cat: 'dance', level: 'Начинающие', mins: 8 },
    { id: 'c2', title: 'Бёдра и изоляции', cat: 'dance', level: 'Начинающие', mins: 15 },
    { id: 'c3', title: 'Хореография, часть 1', cat: 'dance', level: 'Продолжающие', mins: 18 },
    { id: 'c4', title: 'Хореография, часть 2', cat: 'dance', level: 'Продолжающие', mins: 20 },
    { id: 's1', title: 'Мягкая вечерняя растяжка', cat: 'stretch', mins: 15 },
    { id: 's2', title: 'Бёдра и поясница', cat: 'stretch', mins: 12 },
    { id: 's3', title: 'Утренняя растяжка', cat: 'stretch', mins: 10 },
    { id: 'm1', title: 'Пять минут тишины', cat: 'meditate', mins: 5 },
    { id: 'm2', title: 'Сканирование тела перед сном', cat: 'meditate', mins: 12 },
    { id: 'm3', title: 'Дыхание для уверенности', cat: 'meditate', mins: 8 }
  ];
  var CAT_NAMES = { dance: 'Танцы', stretch: 'Растяжка', meditate: 'Медитация' };
  var CATS = [['dance', 'Танцы'], ['stretch', 'Растяжка'], ['meditate', 'Медитация'], ['saved', 'Избранное']];
  var LEVELS = ['Все', 'Начинающие', 'Продолжающие'];

  var TOPICS = [
    { id: 'intro', name: 'Знакомства', about: 'Поздоровайтесь и расскажите, что вас привело', dot: '#A81E55' },
    { id: 'dance', name: 'Танцевальная практика', about: 'Делитесь успехами и спрашивайте о занятиях', dot: '#2A1A2E' },
    { id: 'stretch', name: 'Растяжка и восстановление', about: 'Что помогает телу чувствовать себя хорошо', dot: '#1F6B5C' },
    { id: 'growth', name: 'Саморазвитие', about: 'Привычки, уверенность и маленькие шаги', dot: '#5B4A9E' }
  ];
  var ACC = { 'Мира': 'Миру', 'Аня': 'Аню' };
  var BASE_MSGS = {
    intro: [
      { id: 'i1', who: TEACHER, text: 'Добро пожаловать! Расскажите, как вас зовут, откуда вы и что хотите станцевать в этом месяце.' },
      { id: 'i2', who: 'Мира', text: 'Всем привет, я Мира. Возвращаюсь к танцам после долгого перерыва и немного волнуюсь.' },
      { id: 'i3', who: 'Аня', text: 'Мира, добро пожаловать! Начните с «Плавной разминки», она очень бережная.' }
    ],
    dance: [
      { id: 'd1', who: 'Аня', text: 'Наконец-то прошла «Хореографию, часть 1» без остановок.' },
      { id: 'd2', who: TEACHER, text: 'Это настоящая победа. Часть 2 уже ждёт вас на этой неделе.' }
    ],
    stretch: [
      { id: 's1', who: 'Мира', text: 'Какую растяжку вы делаете после занятия на бёдра?' },
      { id: 's2', who: 'Аня', text: 'Мягкую вечернюю растяжку, каждый раз.' }
    ],
    growth: [
      { id: 'g1', who: TEACHER, text: 'Одно маленькое обещание себе на эту неделю. Какое оно у вас?' },
      { id: 'g2', who: 'Мира', text: 'Десять минут движения до того, как возьму в руки телефон.' }
    ]
  };

  // Saved between visits on this device only; nothing is sent to a server.
  var state = { saved: { c2: true }, done: { c1: true }, mine: {}, reported: {}, blocked: {}, pay: 'card', emailOn: true };
  try {
    var stored = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (stored && typeof stored === 'object') { for (var k in state) { if (stored[k] !== undefined) { state[k] = stored[k]; } } }
  } catch (e) { /* private mode or bad data: start fresh */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }

  // View-only state, reset on reload.
  var ui = { updateOpen: false, cat: 'dance', level: 'Все', playing: false, rulesOpen: false, menuId: null, manageOpen: false, sent: false, needText: false };

  var view = document.getElementById('view');
  var nav = document.getElementById('nav');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function meta(x) { return CAT_NAMES[x.cat] + (x.level ? ' · ' + x.level : '') + ' · ' + x.mins + ' мин'; }
  function findClass(id) { for (var i = 0; i < CLASSES.length; i++) { if (CLASSES[i].id === id) { return CLASSES[i]; } } return null; }
  function findTopic(id) { for (var i = 0; i < TOPICS.length; i++) { if (TOPICS[i].id === id) { return TOPICS[i]; } } return null; }

  var I = {
    play: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg>',
    chev: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B5A70" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    dots: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="#6B5A70"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    send: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l16-8-6 16-3-6z"/></svg>',
    person: '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>'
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
    var tab = parts[0];
    var known = false;
    for (var i = 0; i < TABS.length; i++) { if (TABS[i][0] === tab) { known = true; } }
    return { tab: known ? tab : 'home', id: parts[1] || null };
  }

  // ---------- screens ----------

  function homeScreen() {
    var more = ui.updateOpen
      ? '<p><strong>Новое на этой неделе.</strong> [Занятия и практики, добавленные с прошлого выпуска.]</p>' +
        '<p><strong>Попробуйте.</strong> [Одна небольшая практика на ближайшие дни.]</p>' +
        '<p><strong>Из сообщества.</strong> [Момент из чатов, которым хочется поделиться.]</p>'
      : '';
    function row(id) {
      var c = findClass(id);
      return '<a href="#/classes/' + id + '"><span class="col"><span class="sb">' + esc(c.title) + '</span><span class="muted">' + esc(meta(c)) + '</span></span>' + I.chev + '</a>';
    }
    return '<header class="head row"><div class="serif it" style="font-size:24px">[НАЗВАНИЕ]</div><div class="muted">С возвращением</div></header>' +
      '<main class="scroll">' +
      '<section class="tint"><div class="kicker">НОВОСТИ НЕДЕЛИ · [ДАТА]</div><h1>[Заголовок этой недели]</h1>' +
      '<p>[Её слова на эту неделю: что нового, что попробовать и немного поддержки.]</p>' + more +
      '<button class="btn" data-act="update" aria-expanded="' + ui.updateOpen + '">' + (ui.updateOpen ? 'Свернуть' : 'Читать новости') + '</button></section>' +
      '<section class="sec"><h2>Продолжить занятие</h2>' +
      '<a class="card cont" href="#/classes/c2"><span class="thumb" style="width:76px;height:76px">' + I.play + '</span>' +
      '<span class="col"><span class="b">Бёдра и изоляции</span><span class="muted">Танцы · Начинающие · осталось 6 мин</span><span class="bar"><i></i></span></span></a></section>' +
      '<section class="sec"><h2>Новое на этой неделе</h2><div class="card rows">' + row('c4') + row('s1') + row('m1') + '</div></section>' +
      '<section class="dark"><div class="kicker">ТЕМА НЕДЕЛИ</div><div class="serif it" style="font-size:21px;line-height:1.25">[Её вопрос к группе на этой неделе]</div>' +
      '<a class="btn white" href="#/community">Перейти в чат</a></section>' +
      '</main>';
  }

  function classesScreen() {
    var cats = '', levels = '', items = '';
    CATS.forEach(function (c) { cats += '<button data-act="cat" data-id="' + c[0] + '" aria-pressed="' + (ui.cat === c[0]) + '">' + c[1] + '</button>'; });
    if (ui.cat === 'dance') {
      LEVELS.forEach(function (l) { levels += '<button data-act="level" data-id="' + l + '" aria-pressed="' + (ui.level === l) + '">' + l + '</button>'; });
      levels = '<div class="pills" role="group" aria-label="Уровень">' + levels + '</div>';
    }
    CLASSES.filter(function (x) {
      if (ui.cat === 'saved') { return !!state.saved[x.id]; }
      return x.cat === ui.cat && (ui.cat !== 'dance' || ui.level === 'Все' || x.level === ui.level);
    }).forEach(function (x) {
      var on = !!state.saved[x.id];
      items += '<div class="card item"><a href="#/classes/' + x.id + '"><span class="thumb ' + x.cat + '" style="width:60px;height:60px">' + I.play + '</span>' +
        '<span class="col"><span class="b">' + esc(x.title) + '</span><span class="muted">' + esc(meta(x)) + '</span>' + (state.done[x.id] ? '<span class="ok">Пройдено</span>' : '') + '</span></a>' +
        '<button class="icon" data-act="save" data-id="' + x.id + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Убрать из избранного: ' : 'Сохранить: ') + esc(x.title) + '">' + heart(on) + '</button></div>';
    });
    if (!items) { items = '<p class="muted" style="text-align:center;font-size:15px;margin-top:24px">Здесь пока пусто. Нажмите на сердечко у любого занятия, чтобы сохранить его.</p>'; }
    return '<header class="head"><h1>Занятия</h1><div class="seg" role="group" aria-label="Категория">' + cats + '</div>' + levels + '</header>' +
      '<main class="scroll tight">' + items + '</main>';
  }

  function classScreen(d) {
    var on = !!state.saved[d.id], done = !!state.done[d.id];
    return '<main class="scroll tight" style="padding:0 0 24px"><div style="padding:12px 12px 4px"><a class="back" href="#/classes">' + I.back + 'Все занятия</a></div>' +
      '<div class="video"><button class="play" data-act="play" aria-label="' + (ui.playing ? 'Пауза' : 'Смотреть') + '">' +
      '<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="#2A1A2E"><path d="' + (ui.playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z') + '"/></svg></button>' +
      '<div>' + (ui.playing ? 'Идёт занятие (здесь будет видео)' : 'Нажмите, чтобы начать') + '</div></div>' +
      '<div class="pad"><h1 style="font-size:26px;line-height:1.2">' + esc(d.title) + '</h1><div class="muted">' + esc(meta(d)) + '</div>' +
      '<p>[Пара строк от неё об этом занятии: над чем работаем и что подготовить.]</p>' +
      '<button class="btn wide" data-act="done" data-id="' + d.id + '" aria-pressed="' + done + '">' + (done ? 'Пройдено ✓' : 'Отметить пройденным') + '</button>' +
      '<button class="btn wide line" data-act="save" data-id="' + d.id + '" aria-pressed="' + on + '">' + (on ? 'В избранном' : 'Сохранить') + '</button>' +
      '<p class="muted">Это общие рекомендации по движению, а не медицинский совет. Остановитесь, если чувствуете боль.</p></div></main>';
  }

  function communityScreen() {
    var topics = '';
    TOPICS.forEach(function (t) {
      topics += '<a class="card topic" href="#/community/' + t.id + '"><span class="dot serif it" style="background:' + t.dot + '">' + t.name.charAt(0) + '</span>' +
        '<span class="col"><span class="b">' + t.name + '</span><span class="muted">' + t.about + '</span></span>' + I.chev + '</a>';
    });
    var rules = ui.rulesOpen
      ? '<ol><li>Будьте добры друг к другу. Спорьте, не переходя на личности.</li><li>То, чем делятся здесь, остаётся здесь. Без скриншотов.</li><li>Без продаж и рекламы.</li><li>Делитесь своим опытом, а не медицинскими или психологическими советами.</li></ol>'
      : '';
    return '<header class="head" style="gap:6px"><h1>Сообщество</h1><p class="muted">Только для женщин 18+. Модератор читает каждую жалобу.</p></header>' +
      '<main class="scroll tight"><h2 style="margin-top:4px">Чаты по темам</h2>' + topics +
      '<button class="rules" data-act="rules" aria-expanded="' + ui.rulesOpen + '">Правила сообщества<span class="sb" style="font-size:13px">' + (ui.rulesOpen ? 'Скрыть' : 'Читать') + '</span></button>' + rules + '</main>';
  }

  function threadScreen(t) {
    var list = BASE_MSGS[t.id].concat(state.mine[t.id] || []), out = '';
    list.forEach(function (m) {
      var mine = m.who === 'me', teacher = m.who === TEACHER, acc = ACC[m.who] || m.who;
      if (!mine && state.blocked[m.who]) {
        out += '<div class="msg"><div class="note">Вы заблокировали ' + esc(acc) + '.<button data-act="unblock" data-id="' + esc(m.who) + '">Отменить</button></div></div>';
        return;
      }
      if (state.reported[m.id]) {
        out += '<div class="msg"><div class="note">Вы пожаловались на это сообщение. Модератор его проверит.</div></div>';
        return;
      }
      var open = ui.menuId === m.id;
      out += '<div class="msg' + (mine ? ' mine' : '') + '"><div class="bub-row"><div class="bub">' +
        (mine ? '' : '<span class="who">' + esc(m.who) + (teacher ? ' · Преподаватель' : '') + '</span>') + '<span>' + esc(m.text) + '</span></div>' +
        (!mine && !teacher ? '<button class="icon" data-act="menu" data-id="' + m.id + '" aria-expanded="' + open + '" aria-label="Действия с сообщением: ' + esc(m.who) + '">' + I.dots + '</button>' : '') + '</div>' +
        (open ? '<div class="acts"><button data-act="report" data-id="' + m.id + '">Пожаловаться</button><button data-act="block" data-id="' + esc(m.who) + '">Заблокировать ' + esc(acc) + '</button></div>' : '') + '</div>';
    });
    return '<div class="bar-top"><a class="icon" href="#/community" aria-label="Все темы">' + I.back + '</a><h2>' + t.name + '</h2></div>' +
      '<div class="msgs" id="msgs">' + out + '</div>' +
      '<form class="composer" data-form="msg" data-id="' + t.id + '"><input type="text" name="text" aria-label="Напишите сообщение" placeholder="Напишите сообщение" autocomplete="off" maxlength="1000">' +
      '<button class="send" type="submit" aria-label="Отправить">' + I.send + '</button></form>';
  }

  function profileScreen() {
    var doneCount = 0, mins = 0, savedCount = 0;
    CLASSES.forEach(function (c) { if (state.done[c.id]) { doneCount++; mins += c.mins; } if (state.saved[c.id]) { savedCount++; } });
    var manage = ui.manageOpen
      ? '<fieldset class="card"><legend>Способ оплаты</legend>' +
        '<label class="opt"><input type="radio" name="pay" value="card"' + (state.pay === 'card' ? ' checked' : '') + '>Банковская карта</label>' +
        '<label class="opt"><input type="radio" name="pay" value="other"' + (state.pay === 'other' ? ' checked' : '') + '>[Способ оплаты для участниц из России]</label>' +
        '<button class="link" type="button">Отменить подписку</button></fieldset>'
      : '';
    var feedback = ui.sent
      ? '<div class="tint" style="border-radius:16px;padding:18px;gap:6px"><div class="b">Спасибо.</div><div>Ваше сообщение отправлено лично [ЕЁ ИМЯ].</div><button class="link" data-act="again">Написать ещё</button></div>'
      : '<form class="card" data-form="feedback" novalidate><label class="field">Тема<select name="about"><option>Занятия</option><option>Сообщество</option><option>Что-то не работает</option><option>Идея</option></select></label>' +
        '<label class="field">Ваше сообщение<textarea name="text" rows="4" placeholder="Что сделало бы приложение лучше для вас?"></textarea></label>' +
        (ui.needText ? '<div class="err" role="alert">Сначала напишите пару слов.</div>' : '') +
        '<button class="btn wide" type="submit">Отправить [ЕЁ ИМЯ]</button></form>';
    return '<header class="head who-row"><div class="avatar">' + I.person + '</div><div><h1 style="font-size:26px">[Имя участницы]</h1><div class="muted">[почта участницы]</div></div></header>' +
      '<main class="scroll">' +
      '<section class="sec"><h2>Ваш прогресс</h2><div class="tiles">' +
      '<div class="card"><span class="num">' + doneCount + '</span><span class="muted">пройдено занятий</span></div>' +
      '<div class="card"><span class="num">' + mins + '</span><span class="muted">минут в движении</span></div>' +
      '<div class="card"><span class="num">' + savedCount + '</span><span class="muted">в избранном</span></div></div></section>' +
      '<section class="sec"><h2>Подписка</h2><div class="dark" style="gap:6px"><div class="serif it" style="font-size:22px">[НАЗВАНИЕ ТАРИФА]</div>' +
      '<div style="font-size:14px;color:#F3DCE6">[ЦЕНА] в месяц · продление [ДАТА]</div>' +
      '<button class="btn white" style="margin-top:8px" data-act="manage" aria-expanded="' + ui.manageOpen + '">' + (ui.manageOpen ? 'Закрыть' : 'Управлять подпиской') + '</button></div>' + manage + '</section>' +
      '<section class="sec"><h2>Обратная связь</h2>' + feedback + '</section>' +
      '<section class="sec"><h2>Настройки</h2><div class="card rows">' +
      '<label class="switch sb">Новости недели на почту<input type="checkbox" name="email"' + (state.emailOn ? ' checked' : '') + '></label>' +
      '<button class="sb" type="button">Выйти</button></div></section></main>';
  }

  // ---------- render and events ----------

  var lastKey = '';
  function render(keepScroll) {
    var r = route(), html, key = r.tab + '/' + (r.id || '');
    var scroller = view.querySelector('.scroll, .msgs');
    var y = keepScroll && scroller && key === lastKey ? scroller.scrollTop : 0;
    if (r.tab === 'classes') { var c = r.id && findClass(r.id); html = c ? classScreen(c) : classesScreen(); }
    else if (r.tab === 'community') { var t = r.id && findTopic(r.id); html = t ? threadScreen(t) : communityScreen(); }
    else if (r.tab === 'profile') { html = profileScreen(); }
    else { html = homeScreen(); }
    view.innerHTML = html;
    var navHtml = '';
    TABS.forEach(function (tab) {
      navHtml += '<a href="#/' + tab[0] + '"' + (tab[0] === r.tab ? ' aria-current="page"' : '') + '><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + tab[2] + '</svg>' + tab[1] + '</a>';
    });
    nav.innerHTML = navHtml;
    scroller = view.querySelector('.scroll, .msgs');
    if (scroller) { scroller.scrollTop = scroller.id === 'msgs' && key !== lastKey ? scroller.scrollHeight : y; }
    lastKey = key;
  }

  function toggle(map, id) { if (map[id]) { delete map[id]; } else { map[id] = true; } save(); }

  view.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) { return; }
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (act === 'update') { ui.updateOpen = !ui.updateOpen; }
    else if (act === 'cat') { ui.cat = id; }
    else if (act === 'level') { ui.level = id; }
    else if (act === 'save') { toggle(state.saved, id); }
    else if (act === 'done') { toggle(state.done, id); }
    else if (act === 'play') { ui.playing = !ui.playing; }
    else if (act === 'rules') { ui.rulesOpen = !ui.rulesOpen; }
    else if (act === 'menu') { ui.menuId = ui.menuId === id ? null : id; }
    else if (act === 'report') { state.reported[id] = true; ui.menuId = null; save(); }
    else if (act === 'block') { state.blocked[id] = true; ui.menuId = null; save(); }
    else if (act === 'unblock') { delete state.blocked[id]; save(); }
    else if (act === 'manage') { ui.manageOpen = !ui.manageOpen; }
    else if (act === 'again') { ui.sent = false; }
    render(true);
    var again = view.querySelector('[data-act="' + act + '"]' + (id ? '[data-id="' + id.replace(/"/g, '\\"') + '"]' : ''));
    if (again) { again.focus(); }
  });

  view.addEventListener('submit', function (e) {
    var form = e.target.closest('[data-form]');
    if (!form) { return; }
    e.preventDefault();
    var text = form.elements.text.value.trim();
    if (form.getAttribute('data-form') === 'msg') {
      if (!text) { return; }
      var id = form.getAttribute('data-id');
      (state.mine[id] = state.mine[id] || []).push({ id: 'u' + Date.now(), who: 'me', text: text });
      save();
      render(false);
      var box = document.getElementById('msgs');
      box.scrollTop = box.scrollHeight;
      view.querySelector('.composer input').focus();
    } else {
      if (!text) { ui.needText = true; render(true); view.querySelector('textarea').focus(); return; }
      ui.needText = false; ui.sent = true;
      render(true);
    }
  });

  view.addEventListener('change', function (e) {
    if (e.target.name === 'pay') { state.pay = e.target.value; save(); }
    else if (e.target.name === 'email') { state.emailOn = e.target.checked; save(); }
  });

  window.addEventListener('hashchange', function () { ui.playing = false; ui.menuId = null; render(false); });
  render(false);
})();
