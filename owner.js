(function () {
  'use strict';

  // The teacher's panel: invitations, members, complaints, feedback, weekly updates and class videos.
  // It works only when the site is served by server/server.js and uses the same sign-in as the app.
  var C = window.CONTENT;
  var KEY = 'danceapp.v2';
  var API = (C.api || '').replace(/\/+$/, '');
  var view = document.getElementById('view');
  var token = '';
  try { token = localStorage.getItem(KEY + '.token') || ''; } catch (e) { /* private mode */ }

  var me = null, data = null;
  var ui = { stage: 'loading', error: '', note: '', temp: null, busy: false, clear: '' };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function day(iso) { var d = new Date(iso); return isNaN(d) ? '' : ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear(); }
  function topicName(id) { for (var i = 0; i < C.topics.length; i++) { if (C.topics[i].id === id) { return C.topics[i].name; } } return id; }

  function api(method, path, body) {
    var headers = { Authorization: 'Bearer ' + token };
    if (body) { headers['Content-Type'] = 'application/json'; }
    return fetch((API ? API + '/' : '') + 'api' + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) {
        if (res.ok) { return d; }
        var err = new Error(d.error || 'Что-то пошло не так. Попробуйте ещё раз.');
        err.status = res.status;
        throw err;
      });
    }, function () { throw new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'); });
  }

  function load() {
    return api('GET', '/owner/overview').then(function (d) { data = d; ui.stage = 'panel'; render(); });
  }
  function fail(err) { ui.busy = false; ui.error = err.message; ui.note = ''; render(); }
  // Run a change, then reload everything so the lists always show what the server holds.
  function act(method, path, body, note, after) {
    if (ui.busy) { return; }
    ui.busy = true; ui.error = '';
    api(method, path, body).then(function (d) {
      if (typeof after === 'function') { after(d); } else if (after) { ui.clear = after; }
      ui.note = note || '';
      return load().then(function () { ui.busy = false; });
    }).catch(fail);
  }

  function shell(body) {
    return '<header class="head"><a class="link" href="./" style="display:inline-flex;align-items:center">← В приложение</a><h1>Панель преподавателя</h1></header><main class="scroll">' + body + '</main>';
  }
  function status() {
    return (ui.error ? '<div class="err" role="alert">' + esc(ui.error) + '</div>' : '') + (ui.note ? '<div class="ok" role="status" style="font-size:13px">' + esc(ui.note) + '</div>' : '');
  }

  function panel() {
    var d = data, open = d.invites.filter(function (i) { return !i.usedBy; });
    var reports = d.reports.length ? d.reports.map(function (r) {
      return '<div class="own-item"><div class="muted">' + esc(topicName(r.topic)) + ' · ' + esc(r.author) + ' · жалоб: ' + r.count + '</div><div>' + esc(r.text) + '</div>' +
        '<div class="acts"><button data-act="remove" data-id="' + r.messageId + '">Удалить сообщение</button><button data-act="dismiss" data-id="' + r.messageId + '">Оставить</button></div></div>';
    }).join('') : '<div class="own-item muted">Жалоб нет.</div>';
    var feedback = d.feedback.length ? d.feedback.map(function (f) {
      return '<div class="own-item"><div class="muted">' + esc(f.about) + ' · ' + esc(f.name || 'аккаунт удалён') + ' · ' + day(f.at) + '</div><div>' + esc(f.text) + '</div></div>';
    }).join('') : '<div class="own-item muted">Сообщений пока нет.</div>';
    var members = d.members.map(function (m) {
      var self = m.id === me.id;
      var temp = ui.temp && ui.temp.id === m.id ? '<div class="tint" style="border-radius:12px;padding:12px;gap:4px"><div class="muted">Временный пароль. Передайте его лично: он показан один раз.</div><div class="code">' + esc(ui.temp.password) + '</div></div>' : '';
      return '<div class="own-item"><div><span class="b">' + esc(m.name) + '</span>' + (m.role === 'owner' ? ' · преподаватель' : '') + (m.active ? '' : ' · <span class="err">отключена</span>') + '</div>' +
        '<div class="muted">' + esc(m.email) + ' · с ' + day(m.at) + '</div>' + temp +
        (self ? '' : '<div class="acts"><button data-act="' + (m.active ? 'off' : 'on') + '" data-id="' + m.id + '">' + (m.active ? 'Отключить' : 'Включить') + '</button><button data-act="reset" data-id="' + m.id + '">Сбросить пароль</button></div>') + '</div>';
    }).join('');
    var invites = open.length ? open.map(function (i) {
      return '<div class="own-item"><div class="code">' + esc(i.code) + '</div>' + (i.note ? '<div class="muted">' + esc(i.note) + '</div>' : '') + '</div>';
    }).join('') : '<div class="own-item muted">Свободных кодов нет.</div>';
    var used = d.invites.length - open.length;
    var videos = d.classes.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.title) + (d.content.videos[c.id] ? ' · видео есть' : '') + '</option>'; }).join('');
    var published = d.content.updates.length ? '<div class="muted">Опубликовано отсюда: ' + d.content.updates.map(function (u) { return '«' + esc(u.title) + '»'; }).join(', ') + '</div>' : '';
    return shell(status() +
      '<section class="sec"><h2>Жалобы на сообщения</h2><div class="card">' + reports + '</div></section>' +
      '<section class="sec"><h2>Обратная связь</h2><div class="card">' + feedback + '</div></section>' +
      '<section class="sec"><h2>Кто может зарегистрироваться</h2><div class="card" style="padding:4px 16px"><label class="opt"><input type="checkbox" name="inviteRequired"' + (d.inviteRequired ? ' checked' : '') + '>Только по коду приглашения</label></div>' +
      '<form class="card" data-form="invites"><label class="field">Сколько кодов создать<input type="number" name="count" min="1" max="50" value="5" inputmode="numeric"></label>' +
      '<label class="field">Пометка для себя (необязательно)<input type="text" name="note" maxlength="80" placeholder="Например: группа по вторникам"></label>' +
      '<button class="btn wide" type="submit">Создать коды</button></form>' +
      '<div class="card">' + invites + '</div><div class="muted">Каждый код действует один раз. Использовано: ' + used + '.</div></section>' +
      '<section class="sec"><h2>Участницы (' + d.members.length + ')</h2><div class="card">' + members + '</div></section>' +
      '<section class="sec"><h2>Новый выпуск «Новостей недели»</h2><form class="card" data-form="update">' +
      '<label class="field">Даты<input type="text" name="dates" maxlength="60" placeholder="14–20 декабря"></label>' +
      '<label class="field">Заголовок<input type="text" name="title" maxlength="120"></label>' +
      '<label class="field">Вступление<textarea name="lead" rows="3" maxlength="1000"></textarea></label>' +
      '<label class="field">Новое на этой неделе<textarea name="fresh" rows="2" maxlength="1000"></textarea></label>' +
      '<label class="field">Попробуйте<textarea name="tryIt" rows="2" maxlength="1000"></textarea></label>' +
      '<label class="field">Из сообщества<textarea name="community" rows="2" maxlength="1000"></textarea></label>' +
      '<label class="field">Вопрос недели<input type="text" name="question" maxlength="300"></label>' +
      '<button class="btn wide" type="submit">Опубликовать</button></form>' + published + '</section>' +
      '<section class="sec"><h2>Видео к занятию</h2><form class="card" data-form="video"><label class="field">Занятие<select name="classId">' + videos + '</select></label>' +
      '<label class="field">Ссылка на видео<input type="url" name="url" maxlength="500" placeholder="https://…"></label>' +
      '<div class="muted">Ссылка https на файл mp4 или webm, либо на плеер Rutube, VK Видео, YouTube или Vimeo. Пустое поле убирает видео, и занятие снова идёт по шагам с таймером.</div>' +
      '<button class="btn wide" type="submit">Сохранить</button></form></section>');
  }

  function render() {
    var keep = view.querySelector('.scroll'), y = keep ? keep.scrollTop : 0;
    if (ui.stage === 'loading') { view.innerHTML = shell('<p class="muted">Загрузка…</p>'); }
    else if (ui.stage === 'signin') { view.innerHTML = shell('<div class="card" style="padding:16px">Сначала войдите в приложение под своим аккаунтом, а затем вернитесь на эту страницу.</div><a class="btn wide" href="./">Открыть приложение</a>'); }
    else if (ui.stage === 'nosrv') { view.innerHTML = shell('<div class="card" style="padding:16px">Панель работает только на сайте с сервером. На этой версии сайта сервера нет.</div>'); }
    else if (ui.stage === 'claim') {
      view.innerHTML = shell('<form class="card" data-form="claim"><div>Вы вошли как <span class="b">' + esc(me.name) + '</span>. Чтобы стать преподавателем, один раз введите ключ владельца: его задаёт тот, кто запускал сервер.</div>' +
        '<label class="field">Ключ владельца<input type="password" name="key" autocomplete="off"></label>' + status() + '<button class="btn wide" type="submit">Подтвердить</button></form>');
    }
    else {
      // Keep what is typed in the forms across re-draws; only a form that was just saved starts empty again.
      var typed = {};
      Array.prototype.forEach.call(view.querySelectorAll('form[data-form]'), function (form) {
        var kind = form.getAttribute('data-form');
        if (kind === ui.clear) { return; }
        Array.prototype.forEach.call(form.elements, function (el) { if (el.name) { typed[kind + '/' + el.name] = el.value; } });
      });
      ui.clear = '';
      view.innerHTML = panel();
      Array.prototype.forEach.call(view.querySelectorAll('form[data-form]'), function (form) {
        var kind = form.getAttribute('data-form');
        Array.prototype.forEach.call(form.elements, function (el) { if (el.name && typed[kind + '/' + el.name] !== undefined) { el.value = typed[kind + '/' + el.name]; } });
      });
      view.querySelector('.scroll').scrollTop = y;
    }
  }

  view.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) { return; }
    var a = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    ui.temp = null;
    if (a === 'remove') { act('POST', '/owner/reports/' + id, { action: 'remove' }, 'Сообщение удалено.'); }
    else if (a === 'dismiss') { act('POST', '/owner/reports/' + id, { action: 'dismiss' }, 'Жалоба закрыта, сообщение оставлено.'); }
    else if (a === 'off') { act('POST', '/owner/members/' + id, { active: false }, 'Участница отключена и не сможет войти.'); }
    else if (a === 'on') { act('POST', '/owner/members/' + id, { active: true }, 'Участница снова может войти.'); }
    else if (a === 'reset') { act('POST', '/owner/members/' + id, { resetPassword: true }, 'Пароль сброшен.', function (d) { ui.temp = { id: Number(id), password: d.temporaryPassword }; }); }
  });

  view.addEventListener('change', function (e) {
    if (e.target.name === 'inviteRequired') {
      act('POST', '/owner/settings', { inviteRequired: e.target.checked }, e.target.checked ? 'Теперь регистрация только по коду.' : 'Теперь зарегистрироваться может любая, у кого есть ссылка.');
    }
  });

  view.addEventListener('submit', function (e) {
    var form = e.target.closest('[data-form]');
    if (!form) { return; }
    e.preventDefault();
    var kind = form.getAttribute('data-form'), f = form.elements;
    if (kind === 'claim') {
      if (ui.busy) { return; }
      ui.busy = true; ui.error = '';
      api('POST', '/owner/claim', { key: f.key.value }).then(function () { me.role = 'owner'; try { localStorage.setItem(KEY + '.me', JSON.stringify(me)); } catch (err) { /* ignore */ } return load(); })
        .then(function () { ui.busy = false; }).catch(fail);
    }
    else if (kind === 'invites') { act('POST', '/owner/invites', { count: Number(f.count.value) || 1, note: f.note.value }, 'Коды созданы. Отправьте по одному каждой участнице.', 'invites'); }
    else if (kind === 'update') {
      var u = {};
      ['dates', 'title', 'lead', 'fresh', 'tryIt', 'community', 'question'].forEach(function (k) { u[k] = f[k].value; });
      act('POST', '/owner/updates', u, 'Выпуск опубликован. Участницы увидят его на главной.', 'update');
    }
    else if (kind === 'video') { act('POST', '/owner/videos', { classId: f.classId.value, url: f.url.value }, f.url.value.trim() ? 'Видео сохранено.' : 'Видео убрано.', 'video'); }
  });

  render();
  fetch((API ? API + '/' : '') + 'api/health', { cache: 'no-store' }).then(function (res) { return res.ok ? res.json() : null; }, function () { return undefined; }).then(function (health) {
    if (health === undefined) { view.innerHTML = shell('<div class="err" role="alert">Нет связи с сервером. Проверьте интернет и обновите страницу.</div>'); return; }
    if (!health || health.ok !== true) { ui.stage = 'nosrv'; render(); return; }
    if (!token) { ui.stage = 'signin'; render(); return; }
    start();
  });
  function start() {
  api('GET', '/me').then(function (d) {
    me = d.member;
    if (me.role === 'owner') { return load(); }
    ui.stage = 'claim'; render();
  }).catch(function (err) {
    ui.stage = err.status === 401 ? 'signin' : (err.status === 404 || err.status === 405 ? 'nosrv' : 'loading');
    if (ui.stage === 'loading') { view.innerHTML = shell('<div class="err" role="alert">' + esc(err.message) + '</div>'); return; }
    render();
  });
  }
})();
