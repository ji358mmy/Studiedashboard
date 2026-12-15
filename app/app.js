/*
 * Studiedashboard - schermen en bediening
 * ----------------------------------------------------------------
 * Gebruikt de kernlogica uit core.js (window.SD). Alle tekst van de
 * gebruiker wordt via textContent in de pagina gezet, nooit als HTML,
 * zodat een vreemd back-upbestand geen code kan uitvoeren.
 */
(function () {
  'use strict';

  var SD = window.SD;

  /* ---------------- Opslag kiezen ---------------- */

  // Valt terug op tijdelijk geheugen als de browser opslag blokkeert.
  function pickStorage() {
    try {
      var s = window.localStorage;
      var k = '__studiedashboard_test__';
      s.getItem(SD.STORAGE_KEY);
      try { s.setItem(k, '1'); s.removeItem(k); } catch (q) {
        // Opslag vol is niet hetzelfde als geblokkeerd: je bestaande gegevens blijven leesbaar
        if (!(q && (q.name === 'QuotaExceededError' || q.code === 22))) throw q;
      }
      return { storage: s, persistent: true };
    } catch (e) {
      var mem = {};
      return {
        persistent: false,
        storage: {
          getItem: function (key) { return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null; },
          setItem: function (key, v) { mem[key] = String(v); },
          removeItem: function (key) { delete mem[key]; }
        }
      };
    }
  }

  var picked = pickStorage();
  var storage = picked.storage;

  var state = {
    data: null,
    view: 'overzicht',
    taskFilter: { show: 'open', courseId: '', query: '', sort: 'deadline' },
    noteFilter: { courseId: '', query: '' },
    weekOffset: 0,
    saveError: null
  };

  /* ---------------- DOM-hulp ---------------- */

  /**
   * Maakt een element. attrs: gewone attributen, plus
   *  - text: tekstinhoud (veilig)
   *  - on: { click: fn }
   *  - style: object met CSS-variabelen/eigenschappen
   */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { el.addEventListener(ev, v[ev]); });
      else if (k === 'style') Object.keys(v).forEach(function (p) { el.style.setProperty(p, v[p]); });
      else if (k === 'class') el.className = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, child) {
    // Meer dan één onderdeel meegegeven: allemaal toevoegen
    if (arguments.length > 2) { for (var j = 1; j < arguments.length; j++) append(el, arguments[j]); return; }
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(el, c); }); return; }
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  function $(id) { return document.getElementById(id); }

  function now() { return new Date(); }

  function courseById(id) {
    if (!id) return null;
    for (var i = 0; i < state.data.courses.length; i++) if (state.data.courses[i].id === id) return state.data.courses[i];
    return null;
  }

  /* ---------------- Opslaan ---------------- */

  function commit(message, undoSnapshot) {
    var r = SD.saveData(storage, state.data);
    state.saveError = r.ok ? null : r.error;
    render();
    if (message) toast(message, undoSnapshot);
  }

  function snapshot() { return JSON.parse(JSON.stringify(state.data)); }

  /* ---------------- Meldingen ---------------- */

  var toastTimer = null;
  function toast(message, undoSnapshot) {
    var t = $('toast');
    t.textContent = '';
    append(t, h('span', { text: message }));
    if (undoSnapshot) {
      append(t, h('button', {
        type: 'button', text: 'Ongedaan maken',
        on: { click: function () { state.data = undoSnapshot; t.hidden = true; commit('Hersteld'); } }
      }));
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, undoSnapshot ? 7000 : 2600);
  }

  var startupNotice = null;
  var feedPending = false;
  var FEED_CHECK_KEY = 'studiedashboard.feedCheck';
  /** 'Niet bijgewerkt'-melding pas tonen na het ophalen, tenzij de lijst de vorige keer ook al oud was (dan meteen). */
  function holdStaleTip() {
    if (!feedPending || navigator.onLine === false) return false;
    try { return storage.getItem(FEED_CHECK_KEY) !== 'oud'; } catch (e) { return false; }
  }
  var fileTipClosed = false;
  var iosTipClosed = false;
  var staleTipClosed = false;
  /** iPhone/iPad in een gewoon Safari-tabblad (niet via het beginscherm-icoon). */
  function isIosBrowserTab() {
    var ua = navigator.userAgent || '';
    var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var standalone = navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return ios && !standalone && location.protocol === 'https:';
  }
  var WEB_URL = 'https://ji358mmy.github.io/Studiedashboard/';

  function renderBanner() {
    var b = $('banner');
    b.textContent = '';
    b.className = 'banner';
    var msg = null, isError = false, actions = [];
    if (state.saveError) {
      msg = state.saveError; isError = true;
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Back-up maken', on: { click: exportBackup } }));
    } else if (!picked.persistent) {
      msg = 'Je browser staat opslaan hier niet toe (bijvoorbeeld in een privévenster). Wijzigingen verdwijnen als je dit venster sluit.';
      isError = true;
    } else if (startupNotice) {
      msg = startupNotice;
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Sluiten', on: { click: function () { startupNotice = null; renderBanner(); } } }));
    } else if (location.protocol === 'file:' && !fileTipClosed) {
      msg = 'Tip: gebruik de webversie. Safari bewaart de gegevens van een los bestand niet altijd, en alleen in de webversie komen je deadlines automatisch binnen.';
      actions.push(h('a', { class: 'btn small', href: WEB_URL, text: 'Open webversie' }));
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Sluiten', on: { click: function () { fileTipClosed = true; renderBanner(); } } }));
    } else if (isIosBrowserTab() && !iosTipClosed) {
      msg = 'Je opent het dashboard nu in Safari. Gebruik liever het icoon op je beginscherm: Safari en het icoon bewaren hun gegevens apart.';
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Sluiten', on: { click: function () { iosTipClosed = true; renderBanner(); } } }));
    } else if (!staleTipClosed && state.view !== 'overzicht' && !holdStaleTip() && SD.feedStaleDays(state.data.settings, now())) {
      msg = 'Let op: je deadlinelijst uit Brightspace is ' + SD.feedStaleDays(state.data.settings, now()) + ' dagen niet bijgewerkt (laatst: ' + formatStamp(state.data.settings.feedUpdatedAt) + '). Kijk voor nieuwe of gewijzigde opdrachten ook zelf in Brightspace.';
      actions.push(h('a', { class: 'btn small', href: 'https://brightspace.avans.nl/', target: '_blank', rel: 'noopener', text: 'Open Brightspace' }));
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Sluiten', on: { click: function () { staleTipClosed = true; renderBanner(); } } }));
    } else if (SD.backupDue(state.data.settings, now())) {
      msg = 'Tijd voor een back-up van je gegevens.';
      actions.push(h('button', { type: 'button', class: 'btn small', text: 'Back-up maken', on: { click: exportBackup } }));
    }
    if (!msg) { b.hidden = true; return; }
    if (isError) b.classList.add('error');
    append(b, [h('span', { text: msg }), h('span', { class: 'actions' }, actions)]);
    b.hidden = false;
  }

  /* ---------------- Thema ---------------- */

  var THEME_LABEL = { auto: 'Weergave: automatisch', licht: 'Weergave: licht', donker: 'Weergave: donker' };
  function applyTheme() {
    var t = state.data.settings.theme;
    document.documentElement.setAttribute('data-theme', t);
    try { storage.setItem('studiedashboard.theme', t); } catch (e) { /* negeren */ }
    $('theme-label').textContent = THEME_LABEL[t] || THEME_LABEL.auto;
  }

  /* ---------------- Gedeelde onderdelen ---------------- */

  var STATUS_LABEL = { 'te-laat': 'Te laat', urgent: 'Urgent', binnenkort: 'Binnenkort', later: '', af: 'Af', 'geen-datum': '' };


  /** De uitleg begint vaak met '## Wat moet je maken?': dat staat al in de knop erboven. */
  function stripInstrHead(text) { return String(text || '').replace(/^## Wat moet je (maken|doen)\?\s*\n/, ''); }

  /** Delen (iPhone: deelmenu, bijv. naar WhatsApp), anders kopiëren. */
  function shareText(text) {
    if (navigator.share) {
      navigator.share({ text: text }).catch(function (err) { if (!err || err.name !== 'AbortError') copyText(text); });
      return;
    }
    copyText(text);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Gekopieerd. Plak het in je groepsapp.'); }, function () { alertDialog('Kopieer dit bericht', text); });
    } else {
      alertDialog('Kopieer dit bericht', text);
    }
  }

  function isTouch() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }

  /** Uitleg van een opdracht (uit de deadlinelijst): regels, '- ' wordt een lijst, '## ' een kopje. */
  function instructionsBlock(text) {
    var out = [], list = null;
    text.split('\n').forEach(function (line) {
      var l = line.trim();
      if (!l) { list = null; return; }
      if (/^- /.test(l)) {
        if (!list) { list = h('ul'); out.push(list); }
        append(list, h('li', null, mdInline(l.slice(2))));
        return;
      }
      list = null;
      if (/^## /.test(l)) out.push(h('h4', null, mdInline(l.slice(3))));
      else out.push(h('p', null, mdInline(l)));
    });
    return h('div', { class: 'task-instr-body' }, out);
  }

  function taskItem(task, opts) {
    opts = opts || {};
    var n = now();
    var st = SD.taskStatus(task, n, state.data.settings.urgentDays);
    var course = courseById(task.courseId);
    var check = h('input', {
      type: 'checkbox', class: 'check', checked: task.done,
      'aria-label': (task.done ? 'Markeer als niet af: ' : 'Markeer als af: ') + task.title,
      on: { change: function () { toggleTask(task.id); } }
    });

    var meta = h('div', { class: 'task-meta' },
      STATUS_LABEL[st] ? h('span', { class: 'pill ' + st, text: STATUS_LABEL[st] }) : null,
      task.due ? h('span', { text: SD.formatDue(task.due) + (task.done ? '' : ' · ' + SD.relativeDue(task.due, n)) }) : h('span', { text: 'Geen deadline' }),
      course ? h('span', { style: { '--course-color': course.color } }, h('span', { class: 'dot' }), ' ', course.name) : null,
      task.priority === 'hoog' && !task.done ? h('span', { class: 'pill prio-hoog', text: 'Hoge prioriteit' }) : null,
      task.example ? h('span', { class: 'pill example', text: 'Voorbeeld' }) : null,
      task.source === 'brightspace' ? h('span', { class: 'pill example src', title: 'Automatisch toegevoegd uit Brightspace', text: 'Brightspace' }) : null
    );

    var actions = h('div', { class: 'task-actions' },
      task.url ? h('a', { class: 'icon-btn', href: task.url, target: '_blank', rel: 'noopener noreferrer', title: 'Open in Brightspace', 'aria-label': 'Open ' + task.title + ' in Brightspace', text: '↗' }) : null,
      h('button', { type: 'button', class: 'icon-btn', title: 'Bewerken', 'aria-label': 'Bewerk ' + task.title, text: '✎', on: { click: function () { openTaskDialog(task); } } }),
      opts.compact ? null : h('button', { type: 'button', class: 'icon-btn del', title: 'Verwijderen', 'aria-label': 'Verwijder ' + task.title, text: '🗑', on: { click: function () { deleteTask(task.id); } } })
    );

    return h('li', { class: 'task' + (task.done ? ' done' : ''), style: course ? { '--course-color': course.color } : null },
      check,
      h('div', { class: 'task-main' }, h('div', { class: 'task-title', text: task.title }), meta),
      actions,
      task.feed && task.feed.instructions && !task.done && !opts.compact
        ? h('details', { class: 'task-instr', 'data-key': 'instr:' + task.id }, h('summary', { text: 'Wat moet je maken?' }), instructionsBlock(stripInstrHead(task.feed.instructions)))
        : null
    );
  }

  function emptyBox(title, text, button) {
    return h('div', { class: 'empty' }, h('strong', { text: title }), h('span', { text: text }), button ? h('div', { style: { 'margin-top': '10px' } }, button) : null);
  }

  function pageHead(title, sub, actions) {
    return h('div', { class: 'page-head' },
      h('div', null, h('h1', { text: title }), sub ? h('p', { text: sub }) : null),
      actions ? h('div', { class: 'actions' }, actions) : null
    );
  }

  function courseSelect(value, includeAll, allLabel) {
    var sel = h('select', { class: 'input', name: 'courseId' });
    append(sel, h('option', { value: '', text: includeAll ? (allLabel || 'Alle vakken') : 'Geen vak' }));
    state.data.courses.forEach(function (c) {
      append(sel, h('option', { value: c.id, text: c.name, selected: c.id === value }));
    });
    return sel;
  }

  /* ---------------- Overzicht (startpagina) — prototype ---------------- */

  function greeting() {
    var hr = now().getHours();
    if (hr < 6) return 'Goedenacht';
    if (hr < 12) return 'Goedemorgen';
    if (hr < 18) return 'Goedemiddag';
    return 'Goedenavond';
  }

  /** Blokkalender (weken, vakanties, toetsweek): uit app/studiegids.js, anders de standaard in core.js. */
  function blk() { return SD.cleanBlock(window.SD_STUDIEGIDS && window.SD_STUDIEGIDS.block); }
  function blockNow(date) { return SD.blockWeek(date || now(), blk()); }

  var guideCache = { src: null, week: null, value: null };
  /** Studiegids van een blokweek, in stukken per vak (uit app/studiegids.js, altijd geladen). */
  function guideFor(week) {
    var G = window.SD_STUDIEGIDS;
    if (!G || !G.weeks || !week) return null;
    if (guideCache.src === G && guideCache.week === week) return guideCache.value;
    var w = G.weeks.filter(function (x) { return x.id === 'studiegids-week-' + week; })[0];
    var value = w ? { id: w.id, week: week, sections: SD.parseGuide(w.markdown) } : null;
    guideCache = { src: G, week: week, value: value };
    return value;
  }

  /** Naar Lesstof, op de tab van die week; met vak klapt dat deel van de studiegids open. */
  function openLesstof(id, vak) {
    var m = /(\d+)$/.exec(id || '');
    state.lesstofTab = m ? 'wk' + m[1] : 'naslag';
    state.lesstofOpen = vak ? { id: id, vak: vak } : null;
    if (location.hash === '#lesstof') route(); else location.hash = '#lesstof';
  }

  function shortDay(d) { return SD.DAYS_LONG[d.getDay()].slice(0, 2) + ' ' + d.getDate() + ' ' + SD.MONTHS[d.getMonth()]; }

  /* 1. Blokbalk: week 6 van 8, vakantie, toetsweek */
  function blockStrip(n, bw) {
    var B = blk();
    var bar = h('div', { class: 'blk-bar', 'aria-hidden': 'true' });
    B.weeks.forEach(function (start, i) {
      var nr = i + 1;
      if (i > 0 && B.breaks.some(function (b) { return b.from > B.weeks[i - 1] && b.to < start; })) append(bar, h('span', { class: 'blk-gap', text: '❄' }));
      append(bar, h('span', { class: 'blk-seg' + (nr < bw.week || (nr === bw.week && bw.phase === 'vakantie') ? ' past' : '') + (nr === bw.week && bw.phase !== 'vakantie' ? ' now' : '') + (nr === B.examWeek ? ' exam' : ''), text: nr === B.examWeek ? 'T' : String(nr) }));
    });
    var sub;
    var nextStart = B.weeks[bw.week]; // maandag van de week na de vakantie (bestaat niet na het blok)
    if (bw.phase === 'vakantie') sub = bw.brk.name + ' t/m ' + shortDay(SD.parseDue(bw.brk.to)) + '.' + (nextStart ? ' Week ' + (bw.week + 1) + ' begint ' + shortDay(SD.parseDue(nextStart)) + '.' : '');
    else if (bw.phase === 'toets') sub = B.examNote || 'Toetsweek. Check je tijdsloten in AvansOne.';
    else if (bw.phase === 'na') sub = 'Blok afgerond.';
    else if (bw.nextBreak && bw.nextBreak.from < (B.weeks[B.examWeek - 1] || '') && SD.parseDue(bw.nextBreak.from) - n < 7 * 86400000) sub = 'Vrij vanaf ' + shortDay(SD.parseDue(bw.nextBreak.from)) + '. Daarna nog ' + (bw.schoolDaysToExam - countSchool(n, bw.nextBreak.from)) + ' lesdagen tot de toetsweek.';
    else sub = 'Nog ' + bw.schoolDaysToExam + ' lesdagen tot de toetsweek.';
    var dayName = SD.DAYS_LONG[n.getDay()];
    return h('section', { class: 'blk', 'aria-label': 'Blokweek' },
      h('div', { class: 'blk-top' },
        h('div', null,
          h('div', { class: 'blk-date', text: dayName.charAt(0).toUpperCase() + dayName.slice(1) + ' ' + n.getDate() + ' ' + SD.MONTHS[n.getMonth()] }),
          h('h1', { class: 'blk-title', text: bw.phase === 'vakantie' ? bw.brk.name : bw.phase === 'na' ? B.name + ' afgerond' : bw.week ? 'Week ' + bw.week + ' van ' + bw.of : B.name })),
        h('button', { type: 'button', class: 'btn primary round', 'aria-label': 'Nieuwe taak', text: '+', on: { click: function () { openTaskDialog(null); } } })),
      bar,
      h('p', { class: 'blk-sub', text: sub }));
  }
  function countSchool(n, untilKey) {
    var c = 0, d = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    while (SD.toLocalDate(d) < untilKey) { if (d.getDay() % 6) c++; d.setDate(d.getDate() + 1); }
    return c;
  }

  /* 2. Verouderde gegevens: één regel, alleen als het nodig is */
  function freshnessLine(n, bw) {
    var d = state.data, R = window.SD_ROOSTER, msgs = [];
    var feedAge = SD.feedStaleDays(d.settings, n, 2);
    if (feedAge) msgs.push('deadlines ' + feedAge + ' dagen oud');
    var last = SD.roosterLastDate(R);
    if (!last) msgs.push('geen rooster');
    else if (bw.phase !== 'na' && SD.parseDue(SD.nextSchoolDay(last, blk())) - n < 3 * 86400000) msgs.push('rooster t/m ' + shortDay(SD.parseDue(last)));
    if (!msgs.length) return null;
    return h('button', { type: 'button', class: 'fresh', on: { click: function () {
      alertDialog('Gegevens niet actueel', 'Controleer zelf in Brightspace en AvansOne: ' + msgs.join(', ') + '. De ochtendcheck werkt dit normaal elke dag bij.');
    } } }, h('span', { 'aria-hidden': 'true', text: '⚠ ' }), 'Let op: ' + msgs.join(' · '));
  }

  /* 3. Lessen vandaag (of morgen als de dag voorbij is) */
  function todayCard(n, bw) {
    var R = window.SD_ROOSTER;
    var day = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    var lessons = SD.lessonsOn(R, SD.toLocalDate(day));
    var label = 'Vandaag';
    var allDone = lessons.length && lessons.every(function (l) { return SD.lessonState(l, n) === 'klaar'; });
    if (!lessons.length || allDone) {
      // Volgende lesdag binnen 7 dagen
      for (var i = 1; i <= 7; i++) {
        var nd = new Date(n.getFullYear(), n.getMonth(), n.getDate() + i);
        var ls = SD.lessonsOn(R, SD.toLocalDate(nd));
        if (ls.length) { day = nd; lessons = ls; label = i === 1 ? 'Morgen' : SD.DAYS_LONG[nd.getDay()].charAt(0).toUpperCase() + SD.DAYS_LONG[nd.getDay()].slice(1) + ' ' + nd.getDate() + ' ' + SD.MONTHS[nd.getMonth()]; break; }
        lessons = [];
      }
    }
    var g = guideFor(blockNow(day).week); // de week van de getoonde lessen (vrijdag: alvast volgende week)
    var card = h('section', { class: 'card today', 'aria-labelledby': 'today-h' },
      h('div', { class: 'section-title' }, h('h2', { id: 'today-h', text: label + (lessons.length ? ' · ' + lessons.length + (lessons.length === 1 ? ' les' : ' lessen') : '') }),
        h('a', { href: '#week', class: 'small', text: 'Week' })));
    if (!lessons.length) {
      var brkSoon = bw.nextBreak && SD.parseDue(bw.nextBreak.from) - n < 7 * 86400000;
      append(card, h('p', { class: 'muted small', text: bw.phase === 'vakantie' ? 'Geen lessen: het is vakantie.'
        : brkSoon ? 'Geen lessen meer tot na de ' + bw.nextBreak.name.toLowerCase() + '.'
        : 'Geen lessen in de komende dagen in je rooster. Kijk in AvansOne.' }));
      return card;
    }
    var isToday = label === 'Vandaag';
    var seen = {};
    append(card, h('ol', { class: 'lessons' }, lessons.map(function (l) {
      var st = isToday ? SD.lessonState(l, n) : 'straks';
      var vak = SD.KIND_TO_VAK[l.kind];
      var sec = g && vak && !seen[vak] ? g.sections.filter(function (s) { return s.vak === vak; })[0] : null;
      if (sec && st !== 'klaar') seen[vak] = true;
      var mins = isToday && st === 'straks' ? Math.round((SD.parseDue(l.date + 'T' + l.start) - n) / 60000) : null;
      return h('li', { class: 'lesson-row ' + st },
        h('div', { class: 'l-time', text: l.start + '–' + (l.end || '') }),
        h('div', { class: 'l-main' },
          h('div', { class: 'l-title' }, h('span', { text: String(l.title).replace(/^Y2\s+/, '') }),
            h('span', { class: 'l-room', text: l.location || '' }),
            st === 'nu' ? h('span', { class: 'pill urgent', text: 'Nu' }) : null,
            mins !== null && mins <= 90 ? h('span', { class: 'pill binnenkort', 'data-lesson-start': l.date + 'T' + l.start, text: 'over ' + mins + ' min' }) : null),
          sec && st !== 'klaar' ? h('button', { type: 'button', class: 'l-prep', on: { click: function () { openLesstof(g.id, sec.vak); } } }, sec.focus) : null));
    })));
    return card;
  }

  /* 4. Eerstvolgende deadline met aftellen + te laat zonder inlever-info */
  function deadlineCard(n) {
    var d = state.data, days = d.settings.urgentDays;
    var overdue = d.tasks.filter(function (t) { return SD.taskStatus(t, n, days) === 'te-laat'; });
    overdue = SD.sortTasks(overdue).reverse();
    var next = SD.sortTasks(d.tasks.filter(function (t) { var s = SD.taskStatus(t, n, days); return s === 'urgent' || s === 'binnenkort' || s === 'later'; }));
    var card = h('section', { class: 'card focus-card', 'aria-labelledby': 'dl-h' },
      h('div', { class: 'section-title' }, h('h2', { id: 'dl-h', text: 'Eerstvolgende deadline' }), h('a', { href: '#taken', class: 'small', text: 'Alle taken' })));
    if (overdue.length) {
      append(card, h('div', { class: 'overdue' },
        h('p', { class: 'small', text: overdue.length === 1 ? 'Deadline voorbij. Ingeleverd? Vink af.' : overdue.length + ' deadlines voorbij. Ingeleverd? Vink af.' }),
        h('ul', { class: 'rows' }, overdue.slice(0, 3).map(function (t) {
          return h('li', { class: 'od-item' },
            h('div', { class: 'od-main' }, h('div', { class: 'od-title', text: t.title }), h('div', { class: 'small muted', text: SD.formatDue(t.due).replace(/ \d{4}/, '') + ' · ' + SD.relativeDue(t.due, n) })),
            h('button', { type: 'button', class: 'btn small ok', text: '✓ Af', 'aria-label': 'Ingeleverd, vink af: ' + t.title, on: { click: function () { toggleTask(t.id); } } }));
        }))));
    }
    var t = next[0];
    if (!t) { append(card, h('p', { class: 'muted small', text: 'Geen deadlines meer gepland.' })); return card; }
    var c = courseById(t.courseId);
    var same = next.filter(function (x) { return x !== t && x.due === t.due; }).length;
    append(card, h('div', { class: 'hero', style: c ? { '--course-color': c.color } : null },
      h('div', { class: 'hero-count', 'data-countdown': SD.dueUncertain(t) ? null : t.due, text: SD.dueUncertain(t) ? 'Week ' + blockNow(SD.parseDue(t.due)).week + ' · datum onzeker' : SD.countdown(t.due, n) }),
      h('div', { class: 'hero-title', text: t.title }),
      h('div', { class: 'task-meta' },
        h('span', { text: SD.formatDue(t.due).replace(/ \d{4}/, '') }),
        c ? h('span', null, h('span', { class: 'dot' }), ' ', c.name) : null,
        SD.dueUncertain(t) ? h('span', { class: 'pill binnenkort', text: 'Datum onzeker' }) : null,
        same ? h('span', { text: '+' + same + ' op hetzelfde moment' }) : null),
      h('div', { class: 'hero-actions' },
        t.url ? h('a', { class: 'btn primary', href: t.url, target: '_blank', rel: 'noopener noreferrer', text: /\/dropbox\//.test(t.url) ? 'Inleveren ↗' : 'Open in Brightspace ↗' }) : null,
        h('button', { type: 'button', class: 'btn', text: '✓ Af', on: { click: function () { toggleTask(t.id); } } })),
      t.feed && t.feed.instructions ? h('details', { class: 'task-instr', 'data-key': 'hero:' + t.id }, h('summary', { text: 'Wat moet je maken?' }), instructionsBlock(stripInstrHead(t.feed.instructions))) : null));
    return card;
  }

  /** Sleutel van een afgevinkte stap: blok, week, vak en de tekst (zo schuift een vinkje niet mee als stappen veranderen). */
  function guideKey(week, vak, text) {
    var x = 5381, t = String(text);
    for (var i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0;
    return blk().weeks[0] + '|' + week + '|' + vak + '|' + (x >>> 0).toString(36);
  }

  /* 5. Deze week uit de studiegids, afvinkbaar */
  function guideCard(bw) {
    if (bw.phase === 'na') return null;
    var wk = bw.phase === 'vakantie' ? bw.week + 1 : bw.week;
    var g = guideFor(wk);
    if (!g) return null;
    var done = state.data.settings.guideDone || {};
    var total = 0, ok = 0;
    function item(key, a) {
      return h('li', { class: done[key] ? 'done' : '' },
        h('label', null,
          h('input', { type: 'checkbox', class: 'check', checked: !!done[key], on: { change: function () {
            var gd = state.data.settings.guideDone = state.data.settings.guideDone || {};
            if (gd[key]) delete gd[key]; else gd[key] = true;
            var prefix = blk().weeks[0] + '|';
            Object.keys(gd).forEach(function (k) { if (k.indexOf(prefix) !== 0) delete gd[k]; }); // vinkjes van oude blokken weg
            commit();
          } } }),
          h('span', null, mdInline(a))));
    }
    var blocks = g.sections.map(function (s) {
      var keys = s.acties.map(function (a) { return guideKey(wk, s.vak, a); });
      var open = [], rest = [];
      keys.forEach(function (k, i) { total++; if (done[k]) ok++; (open.length || done[k] ? rest : open).push(item(k, s.acties[i])); });
      var left = keys.filter(function (k) { return !done[k]; }).length;
      return h('div', { class: 'g-vak' },
        h('div', { class: 'g-head' }, h('strong', { text: s.vak }), h('span', { class: 'muted small', text: s.thema }), h('span', { class: 'g-count', text: left ? left + ' open' : 'klaar ✓' })),
        open.length ? h('ul', { class: 'g-list' }, open) : null,
        rest.length ? h('details', { class: 'g-more', 'data-key': 'g:' + g.id + ':' + s.vak }, h('summary', { text: 'Alle ' + keys.length + ' stappen' }), h('ul', { class: 'g-list' }, rest)) : null,
        s.vak === 'Project' && s.acties.length ? h('button', { type: 'button', class: 'linkish small share', text: 'Deel met je groep', on: { click: function () { shareText(SD.groupMessage(blk().name, wk, s, state.data.tasks, now())); } } }) : null);
    });
    return h('section', { class: 'card', 'aria-labelledby': 'g-h' },
      h('div', { class: 'section-title' },
        h('h2', { id: 'g-h', text: (bw.phase === 'vakantie' ? 'Na de vakantie: week ' : 'Deze week: week ') + wk }),
        h('span', { class: 'muted small', text: ok + '/' + total + ' gedaan' })),
      blocks,
      h('button', { type: 'button', class: 'linkish small', text: 'Hele studiegids week ' + wk + ' ›', on: { click: function () { openLesstof(g.id); } } }));
  }

  /* 6. Daarna: compacte regels, met kopjes voor vakantie en toetsweek */
  function laterCard(n, bw) {
    var d = state.data, days = d.settings.urgentDays;
    var list = SD.sortTasks(d.tasks.filter(function (t) { var s = SD.taskStatus(t, n, days); return s === 'urgent' || s === 'binnenkort' || s === 'later'; })).slice(1, 7);
    var noDate = d.tasks.filter(function (t) { return !t.done && !t.due; });
    var card = h('section', { class: 'card', 'aria-labelledby': 'later-h' }, h('div', { class: 'section-title' }, h('h2', { id: 'later-h', text: 'Daarna' }), h('a', { href: '#taken', class: 'small', text: 'Alle taken' })));
    var ul = h('ul', { class: 'rows' }), lastHead = '';
    list.forEach(function (t) {
      var b = blockNow(SD.parseDue(t.due));
      var day = t.due.slice(0, 10), todayKey = SD.toLocalDate(n);
      // Laatste vakantie voor deze deadline die nu nog niet voorbij is
      var before = blk().breaks.filter(function (x) { return x.to < day && x.to >= todayKey; }).pop();
      var head = b.phase === 'toets' ? 'Toetsweek (week ' + b.week + ')'
        : b.phase === 'na' ? 'Na het blok'
        : b.phase === 'vakantie' ? 'In de ' + b.brk.name.toLowerCase()
        : before ? 'Na de ' + before.name.toLowerCase() : '';
      if (head && head !== lastHead) { append(ul, h('li', { class: 'row-head', text: head })); lastHead = head; }
      var c = courseById(t.courseId);
      append(ul, h('li', { class: 'row-item', style: c ? { '--course-color': c.color } : null },
        h('span', { class: 'r-date', text: shortDay(SD.parseDue(t.due)) }),
        h('button', { type: 'button', class: 'r-title linkish', text: t.title, on: { click: function () { openTaskDialog(t); } } }),
        SD.dueUncertain(t) ? h('span', { class: 'r-flag', title: 'Datum onzeker: check AvansOne', text: '?' }) : null));
    });
    noDate.forEach(function (t) {
      if (lastHead !== 'Zonder datum') { append(ul, h('li', { class: 'row-head', text: 'Zonder datum' })); lastHead = 'Zonder datum'; }
      append(ul, h('li', { class: 'row-item' }, h('span', { class: 'r-date', text: '—' }), h('button', { type: 'button', class: 'r-title linkish', text: t.title, on: { click: function () { openTaskDialog(t); } } })));
    });
    append(card, ul);
    return card;
  }

  /* 7. Snelle links */
  function quickLinks(bw) {
    var B = window.SD_BRIGHTSPACE || {};
    function link(title) { return (Array.isArray(B.links) ? B.links : []).filter(function (l) { return l && String(l.title || '').indexOf(title) === 0 && SD.safeUrl(l.url); })[0]; }
    var items = [
      { t: 'Inleveren', l: link('Inleveren') },
      { t: 'Rooster', l: link('AvansOne') },
      { t: 'Aankondigingen', l: link('Aankondigingen') }
    ];
    var g = guideFor(bw.phase === 'vakantie' ? bw.week + 1 : bw.week);
    return h('nav', { class: 'quick', 'aria-label': 'Snel naar' },
      items.map(function (it) { return it.l ? h('a', { class: 'btn', href: SD.safeUrl(it.l.url), target: '_blank', rel: 'noopener noreferrer', text: it.t + ' ↗' }) : null; }),
      g ? h('button', { type: 'button', class: 'btn', text: 'Lesstof wk ' + g.id.replace('studiegids-week-', ''), on: { click: function () { openLesstof(g.id); } } }) : null);
  }

  function viewOverview() {
    var n = now();
    var bw = blockNow(n);
    var root = h('div', { class: 'ov' });
    append(root, blockStrip(n, bw));
    append(root, freshnessLine(n, bw));
    var brk = bw.brk || (bw.nextBreak && SD.parseDue(bw.nextBreak.from) - n < 7 * 86400000 ? bw.nextBreak : null);
    var after = SD.afterBreakTasks(state.data.tasks, brk);
    if (after.length) append(root, h('div', { class: 'fresh warn-after' },
      h('strong', { text: 'Direct na de vakantie: ' }), after.length + (after.length === 1 ? ' deadline op ' : ' deadlines op ') + SD.formatDue(after[0].due).replace(/ \d{4}/, '') + ' (' + after.map(function (t) { return t.title; }).join(', ') + ').'));
    var nextT = SD.sortTasks(state.data.tasks.filter(function (t) { return !t.done && t.due && SD.parseDue(t.due) > n; }))[0];
    var soon = nextT && SD.parseDue(nextT.due) - n < 12 * 3600000;
    var today = bw.phase === 'vakantie' ? null : todayCard(n, bw);
    if (soon) { append(root, deadlineCard(n)); append(root, today); }
    else { append(root, today); append(root, deadlineCard(n)); }
    append(root, guideCard(bw));
    append(root, laterCard(n, bw));
    append(root, quickLinks(bw));
    var pinned = state.data.notes.filter(function (x) { return x.pinned; }).slice(0, 3);
    if (pinned.length) append(root, h('section', { class: 'card' }, h('div', { class: 'section-title' }, h('h2', { text: 'Vastgepind' })),
      pinned.map(function (nt) { return h('button', { type: 'button', class: 'mini-task', on: { click: function () { openNoteDialog(nt); } } }, h('strong', { text: nt.title }), h('span', { class: 'time', text: nt.body.slice(0, 90) })); })));
    return root;
  }

  /* ---------------- Taken ---------------- */

  function viewTasks() {
    var d = state.data, f = state.taskFilter, n = now();
    var list = SD.sortTasks(SD.filterTasks(d.tasks, f, n, d.settings.urgentDays), f.sort);

    var root = h('div');
    append(root, pageHead('Taken', 'Deadlines en opdrachten, gesorteerd op wat het eerst moet.',
      [h('button', { type: 'button', class: 'btn primary', text: '+ Nieuwe taak', on: { click: function () { openTaskDialog(null); } } })]));

    var seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Toon' });
    [['open', 'Open'], ['urgent', 'Urgent'], ['af', 'Af'], ['alle', 'Alle']].forEach(function (o) {
      append(seg, h('button', {
        type: 'button', class: f.show === o[0] ? 'active' : '', 'aria-pressed': String(f.show === o[0]), text: o[1],
        on: { click: function () { f.show = o[0]; render(); } }
      }));
    });
    var courseSel = courseSelect(f.courseId, true);
    courseSel.setAttribute('aria-label', 'Filter op vak');
    courseSel.addEventListener('change', function () { f.courseId = courseSel.value; render(); });

    var sortSel = h('select', { class: 'input', 'aria-label': 'Sorteren' },
      h('option', { value: 'deadline', text: 'Sorteer: deadline', selected: f.sort === 'deadline' }),
      h('option', { value: 'prioriteit', text: 'Sorteer: prioriteit', selected: f.sort === 'prioriteit' }),
      h('option', { value: 'titel', text: 'Sorteer: naam', selected: f.sort === 'titel' })
    );
    sortSel.addEventListener('change', function () { f.sort = sortSel.value; render(); });

    var search = h('input', { type: 'search', class: 'input search', placeholder: 'Zoeken…', value: f.query, 'aria-label': 'Zoek in taken' });
    search.addEventListener('compositionend', function () { search.dispatchEvent(new Event('input')); });
    search.addEventListener('input', function (e) {
      if (e.isComposing) return;
      f.query = search.value;
      var pos = search.selectionStart;
      render();
      var s2 = document.querySelector('.search');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { /* negeren */ } }
    });

    append(root, h('div', { class: 'filters' }, seg, courseSel, sortSel, search));

    if (!list.length) {
      var msg = d.tasks.length ? 'Geen taken die bij dit filter passen.' : 'Voeg je eerste deadline of opdracht toe.';
      append(root, emptyBox(d.tasks.length ? 'Niets gevonden' : 'Nog geen taken', msg,
        d.tasks.length ? null : h('button', { type: 'button', class: 'btn primary', text: '+ Nieuwe taak', on: { click: function () { openTaskDialog(null); } } })));
    } else {
      append(root, h('ul', { class: 'task-list' }, list.map(function (t) { return taskItem(t); })));
      var doneCount = d.tasks.filter(function (t) { return t.done; }).length;
      if (f.show === 'af' && doneCount) {
        append(root, h('div', { style: { 'margin-top': '12px' } },
          h('button', { type: 'button', class: 'btn danger small', text: 'Verwijder alle afgeronde taken', on: { click: clearDone } })));
      }
    }
    return root;
  }

  function toggleTask(id) {
    var t = state.data.tasks.find(function (x) { return x.id === id; });
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? new Date().toISOString() : null;
    commit(t.done ? 'Taak afgevinkt' : 'Taak weer open');
  }

  function deleteTask(id) {
    var before = snapshot();
    var t = state.data.tasks.find(function (x) { return x.id === id; });
    SD.rememberDismissed(state.data, t);
    state.data.tasks = state.data.tasks.filter(function (x) { return x.id !== id; });
    commit('Taak verwijderd', before);
  }

  function clearDone() {
    confirmDialog('Afgeronde taken verwijderen?', 'Alle taken die af zijn worden verwijderd. Je kunt dit direct daarna nog ongedaan maken.', 'Verwijderen', function () {
      var before = snapshot();
      state.data.tasks.forEach(function (t) { if (t.done) SD.rememberDismissed(state.data, t); });
      state.data.tasks = state.data.tasks.filter(function (t) { return !t.done; });
      commit('Afgeronde taken verwijderd', before);
    });
  }

  /* ---------------- Week ---------------- */

  // Lessen uit app/rooster.js (window.SD_ROOSTER), gesorteerd op begintijd.
  function roosterOnDay(key) {
    var R = window.SD_ROOSTER;
    if (!R || !R.lessons) return [];
    return R.lessons.filter(function (l) { return l && l.date === key && l.title; })
      .sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
  }

  function viewWeek() {
    var d = state.data, n = now();
    var ref = new Date(n.getFullYear(), n.getMonth(), n.getDate() + state.weekOffset * 7);
    var days = SD.weekDays(ref);
    var todayKey = SD.toLocalDate(n);
    var first = days[0], last = days[6];

    var root = h('div');
    var bwk = blockNow(first); // de getoonde week, niet vandaag
    var weekTitle = bwk.phase === 'vakantie' ? bwk.brk.name : (bwk.phase === 'les' || bwk.phase === 'toets') ? 'Week ' + bwk.week + ' van ' + bwk.of : 'Week ' + SD.isoWeek(ref);
    append(root, pageHead(weekTitle,
      first.getDate() + ' ' + SD.MONTHS[first.getMonth()] + ' – ' + last.getDate() + ' ' + SD.MONTHS[last.getMonth()] + ' ' + last.getFullYear() + ' · kalenderweek ' + SD.isoWeek(ref),
      [
        h('button', { type: 'button', class: 'btn', text: '‹ Vorige', on: { click: function () { state.weekOffset--; render(); } } }),
        h('button', { type: 'button', class: 'btn', text: 'Deze week', disabled: state.weekOffset === 0, on: { click: function () { state.weekOffset = 0; render(); } } }),
        h('button', { type: 'button', class: 'btn', text: 'Volgende ›', on: { click: function () { state.weekOffset++; render(); } } })
      ]));

    var grid = h('div', { class: 'week' });
    days.forEach(function (day, i) {
      var key = SD.toLocalDate(day);
      var tasks = SD.tasksOnDay(d.tasks, day);
      var col = h('div', { class: 'day' + (key === todayKey ? ' today' : '') + (i >= 5 ? ' weekend' : '') },
        h('div', { class: 'day-head' }, h('strong', { text: SD.DAYS_LONG[day.getDay()] }), h('span', { text: day.getDate() + ' ' + SD.MONTHS[day.getMonth()] })),
        roosterOnDay(key).map(function (l) {
          return h('div', { class: 'lesson', title: l.title + (l.location ? ' · ' + l.location : '') },
            h('span', { class: 'time', text: l.start + (l.end ? '–' + l.end : '') + (l.location ? ' · ' + l.location : '') }), l.title);
        }),
        tasks.map(function (t) {
          var c = courseById(t.courseId);
          var time = t.due.slice(11, 16);
          return h('button', {
            type: 'button', class: 'mini-task' + (t.done ? ' done' : ''), style: c ? { '--course-color': c.color } : null,
            title: t.title, on: { click: function () { openTaskDialog(t); } }
          }, h('span', { class: 'time', text: time === '23:59' ? (c ? c.name : 'Hele dag') : time + (c ? ' · ' + c.name : '') }), t.title);
        }),
        h('button', { type: 'button', class: 'add-day', 'aria-label': 'Taak toevoegen op ' + key, text: '+', on: { click: function () { openTaskDialog(null, key + 'T09:00'); } } })
      );
      append(grid, col);
    });
    append(root, grid);
    var R = window.SD_ROOSTER;
    var hasRooster = R && R.lessons && R.lessons.length;
    var lastLesson = hasRooster ? R.lessons.reduce(function (m, l) { return l && l.date > m ? l.date : m; }, '') : '';
    var beyond = hasRooster && SD.toLocalDate(first) > lastLesson;
    append(root, h('p', { class: 'ls-foot', text: !hasRooster
      ? 'Je rooster uit AvansOne komt hier zodra het is ingelezen.'
      : bwk.phase === 'vakantie' && blockNow(last).phase === 'vakantie'
        ? bwk.brk.name + ': geen lessen.'
        : beyond
        ? 'Voor deze week staat je rooster nog niet in de app (ingelezen t/m ' + SD.formatDue(lastLesson) + '). Kijk in AvansOne voor je lessen.'
        : 'Lessen uit je AvansOne-rooster (grijs), bijgewerkt: ' + R.updatedAt + '. Kijk bij wijzigingen altijd in AvansOne.' }));

    var noDate = d.tasks.filter(function (t) { return !t.due && !t.done; });
    if (noDate.length) {
      append(root, h('section', { class: 'card', style: { 'margin-top': '16px' } },
        h('h2', { text: 'Zonder deadline' }),
        h('ul', { class: 'task-list' }, SD.sortTasks(noDate).map(function (t) { return taskItem(t, { compact: true }); }))));
    }
    return root;
  }

  /* ---------------- Vakken & cijfers ---------------- */

  function viewCourses() {
    var d = state.data;
    var ects = SD.ectsSummary(d);
    var avg = SD.weightedAverage(d.courses);
    var root = h('div');
    append(root, pageHead('Vakken & cijfers', "Voortgang, cijfers en studiepunten (EC's) per vak.",
      [h('button', { type: 'button', class: 'btn primary', text: '+ Nieuw vak', on: { click: function () { openCourseDialog(null); } } })]));

    append(root, h('div', { class: 'stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'label', text: "EC's behaald" }), h('div', { class: 'value', text: SD.formatNumber(ects.earned) })),
      h('div', { class: 'card stat' }, h('div', { class: 'label', text: "EC's nog te halen" }), h('div', { class: 'value', text: SD.formatNumber(ects.remaining) })),
      h('div', { class: 'card stat' }, h('div', { class: 'label', text: 'Gewogen gemiddelde' }), h('div', { class: 'value', text: avg === null ? '–' : SD.formatGrade(avg) })),
      h('div', { class: 'card stat' }, h('div', { class: 'label', text: 'Vakken' }), h('div', { class: 'value', text: String(d.courses.length) }))
    ));

    if (!d.courses.length) {
      append(root, emptyBox('Nog geen vakken', 'Voeg een vak toe met het aantal EC\'s. Zodra je een cijfer invult, telt het mee.',
        h('button', { type: 'button', class: 'btn primary', text: '+ Nieuw vak', on: { click: function () { openCourseDialog(null); } } })));
      return root;
    }

    var cards = h('div', { class: 'course-cards' });
    d.courses.forEach(function (c) {
      var p = SD.courseProgress(d, c.id);
      var passed = SD.isCoursePassed(c, d.settings.passGrade);
      var gradeClass = typeof c.grade === 'number' ? (c.grade >= d.settings.passGrade ? 'pass' : 'fail') : '';
      var noteCount = d.notes.filter(function (x) { return x.courseId === c.id; }).length;
      append(cards, h('article', { class: 'card course-card', style: { '--course-color': c.color } },
        h('div', null,
          h('h3', { text: c.name }),
          h('div', { class: 'task-meta' },
            c.code ? h('span', { text: c.code }) : null,
            c.period ? h('span', { text: c.period }) : null,
            passed ? h('span', { class: 'pill af', text: 'Gehaald' }) : null,
            c.example ? h('span', { class: 'pill example', text: 'Voorbeeld' }) : null)
        ),
        h('div', { class: 'course-facts' },
          h('div', { class: 'fact' }, h('div', { class: 'label', text: 'Cijfer' }), h('div', { class: 'value ' + gradeClass, text: SD.formatGrade(c.grade) })),
          h('div', { class: 'fact' }, h('div', { class: 'label', text: "EC's" }), h('div', { class: 'value', text: SD.formatNumber(c.ects) })),
          h('div', { class: 'fact' }, h('div', { class: 'label', text: 'Taken af' }), h('div', { class: 'value', text: p.total ? p.done + '/' + p.total : '–' }))
        ),
        h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(p.pct), 'aria-label': 'Taken af voor ' + c.name },
          h('span', { style: { width: p.pct + '%' } })),
        h('div', { class: 'foot' },
          h('span', { class: 'muted small' },
            h('a', { href: '#taken', text: p.open + ' open', on: { click: function () { state.taskFilter.courseId = c.id; state.taskFilter.show = 'open'; } } }),
            ' · ',
            h('a', { href: '#aantekeningen', text: noteCount + (noteCount === 1 ? ' aantekening' : ' aantekeningen'), on: { click: function () { state.noteFilter.courseId = c.id; } } })),
          h('span', null,
            h('button', { type: 'button', class: 'btn small ghost', text: '+ Taak', on: { click: function () { openTaskDialog({ courseId: c.id }); } } }),
            h('button', { type: 'button', class: 'btn small', text: 'Bewerken', on: { click: function () { openCourseDialog(c); } } }))
        )
      ));
    });
    append(root, cards);
    append(root, h('p', { class: 'muted small', style: { 'margin-top': '16px' }, text:
      "Een vak telt als gehaald bij een cijfer van " + SD.formatGrade(d.settings.passGrade) + " of hoger. Het gemiddelde is gewogen naar EC's. Bij vakken zonder cijfer (bijvoorbeeld 'voldaan') kun je 'gehaald' handmatig aanzetten." }));
    return root;
  }

  /* ---------------- Aantekeningen ---------------- */

  function viewNotes() {
    var d = state.data, f = state.noteFilter;
    var q = f.query.toLowerCase().trim();
    var list = d.notes.filter(function (n) {
      if (f.courseId && n.courseId !== f.courseId) return false;
      if (q && (n.title + ' ' + n.body).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    var root = h('div');
    append(root, pageHead('Aantekeningen', 'Afspraken, feedback en ideeën, per vak.',
      [h('button', { type: 'button', class: 'btn primary', text: '+ Nieuwe aantekening', on: { click: function () { openNoteDialog(null); } } })]));

    var sel = courseSelect(f.courseId, true);
    sel.setAttribute('aria-label', 'Filter op vak');
    sel.addEventListener('change', function () { f.courseId = sel.value; render(); });
    var search = h('input', { type: 'search', class: 'input search', placeholder: 'Zoeken…', value: f.query, 'aria-label': 'Zoek in aantekeningen' });
    search.addEventListener('compositionend', function () { search.dispatchEvent(new Event('input')); });
    search.addEventListener('input', function (e) {
      if (e.isComposing) return;
      f.query = search.value; var pos = search.selectionStart; render();
      var s2 = document.querySelector('.search'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { /* negeren */ } }
    });
    append(root, h('div', { class: 'filters' }, sel, search));

    if (!list.length) {
      append(root, emptyBox(d.notes.length ? 'Niets gevonden' : 'Nog geen aantekeningen', d.notes.length ? 'Probeer een ander filter.' : 'Schrijf je eerste aantekening.'));
      return root;
    }
    append(root, h('div', { class: 'notes' }, list.map(function (n) {
      var c = courseById(n.courseId);
      return h('button', { type: 'button', class: 'card note', style: c ? { '--course-color': c.color } : null, on: { click: function () { openNoteDialog(n); } } },
        h('h3', { text: (n.pinned ? '📌 ' : '') + n.title }),
        n.body ? h('p', { text: n.body.length > 400 ? n.body.slice(0, 400) + '…' : n.body }) : null,
        h('div', { class: 'task-meta' },
          c ? h('span', null, h('span', { class: 'dot' }), ' ', c.name) : null,
          h('span', { text: 'Bijgewerkt ' + SD.formatDue(SD.toLocalDateTime(new Date(n.updatedAt))) }),
          n.example ? h('span', { class: 'pill example', text: 'Voorbeeld' }) : null)
      );
    })));
    return root;
  }

  /* ---------------- Instellingen ---------------- */

  function viewSettings() {
    var d = state.data, s = d.settings;
    // Altijd de actuele instellingen aanpassen: de gegevens kunnen intussen
    // vervangen zijn (bijvoorbeeld door nieuwe deadlines die binnenkwamen).
    function live() { return state.data.settings; }
    var root = h('div');
    // Telefoon: de tabbalk heeft 5 knoppen, de andere schermen staan hier
    append(root, h('nav', { class: 'more-menu', 'aria-label': 'Meer schermen' },
      [['vakken', '◎', 'Vakken & cijfers'], ['aantekeningen', '✎', 'Aantekeningen'], ['brightspace', '↗', 'Brightspace']].map(function (m) {
        return h('a', { class: 'more-item', href: '#' + m[0] }, h('span', { class: 'ico', 'aria-hidden': 'true', text: m[1] }), h('span', { text: m[2] }), h('span', { class: 'more-arrow', 'aria-hidden': 'true', text: '›' }));
      })));
    append(root, pageHead('Instellingen', 'Weergave, back-ups en je gegevens.'));

    var themeSel = h('select', { class: 'input', 'aria-label': 'Weergave' },
      h('option', { value: 'auto', text: 'Automatisch (volgt je apparaat)', selected: s.theme === 'auto' }),
      h('option', { value: 'licht', text: 'Licht', selected: s.theme === 'licht' }),
      h('option', { value: 'donker', text: 'Donker', selected: s.theme === 'donker' }));
    themeSel.addEventListener('change', function () { live().theme = themeSel.value; applyTheme(); commit('Weergave aangepast'); });

    var urgentSel = h('select', { class: 'input', 'aria-label': 'Urgent binnen' });
    [1, 2, 3, 5, 7, 14].forEach(function (n) { append(urgentSel, h('option', { value: String(n), text: n + (n === 1 ? ' dag' : ' dagen'), selected: s.urgentDays === n })); });
    urgentSel.addEventListener('change', function () { live().urgentDays = parseInt(urgentSel.value, 10); commit('Opgeslagen'); });

    var passInput = h('input', { class: 'input', style: { width: '80px' }, value: SD.formatGrade(s.passGrade), 'aria-label': 'Voldoende vanaf', inputmode: 'decimal' });
    passInput.addEventListener('change', function () {
      var g = SD.parseGrade(passInput.value);
      if (!g.ok || g.value === null) { toast(g.error || 'Vul een cijfer in.'); passInput.value = SD.formatGrade(s.passGrade); return; }
      live().passGrade = g.value; commit('Opgeslagen');
    });

    var remindSel = h('select', { class: 'input', 'aria-label': 'Back-upherinnering' });
    [[0, 'Uit'], [7, 'Elke week'], [14, 'Elke 2 weken'], [30, 'Elke maand']].forEach(function (o) {
      append(remindSel, h('option', { value: String(o[0]), text: o[1], selected: s.backupReminderDays === o[0] }));
    });
    remindSel.addEventListener('change', function () { live().backupReminderDays = parseInt(remindSel.value, 10); commit('Opgeslagen'); });

    var autoSel = h('select', { class: 'input', 'aria-label': 'Automatisch ophalen', disabled: !online() },
      h('option', { value: 'aan', text: 'Aan', selected: s.autoImport }),
      h('option', { value: 'uit', text: 'Uit', selected: !s.autoImport }));
    autoSel.addEventListener('change', function () { live().autoImport = autoSel.value === 'aan'; commit('Opgeslagen'); if (live().autoImport) fetchFeed(false); });

    append(root, h('div', { class: 'settings' },
      h('section', { class: 'card' },
        h('h2', { text: 'Weergave' }),
        row('Licht of donker', 'Automatisch volgt de instelling van je iPhone of Mac.', themeSel),
        row('Urgent bij deadline binnen', 'Deze taken staan bovenaan op de startpagina.', urgentSel),
        row('Voldoende vanaf', "Vanaf dit cijfer telt een vak als gehaald en tellen de EC's mee.", passInput)
      ),
      h('section', { class: 'card' },
        h('h2', { text: 'Automatische deadlines' }),
        h('p', { class: 'muted small', style: { 'margin-top': '0' }, text: online()
          ? 'Nieuwe deadlines uit Brightspace komen vanzelf binnen als je de app opent. Afgevinkte taken en je eigen notities blijven van jou. Een taak die je verwijdert, komt niet terug.'
          : 'Werkt alleen als je de app via het webadres opent (zie de uitleg in README.md). In het bestand op je Mac werkt dit niet.' }),
        row('Automatisch ophalen', s.feedUpdatedAt ? 'Laatste lijst van: ' + formatStamp(s.feedUpdatedAt) : 'Nog geen lijst opgehaald.', autoSel),
        online() ? row('Nu ophalen', 'Haal direct de nieuwste deadlines op.', h('button', { type: 'button', class: 'btn', text: 'Ophalen', on: { click: function () { fetchFeed(true); } } })) : null
      ),
      h('section', { class: 'card' },
        h('h2', { text: 'Back-up' }),
        h('p', { class: 'muted small', style: { 'margin-top': '0' }, text:
          'Je gegevens worden automatisch bewaard in deze browser op dit apparaat. Een back-up is een los bestand dat je zelf bewaart, bijvoorbeeld in iCloud Drive of OneDrive. Daarmee zet je alles terug op een andere browser of computer.' }),
        row('Back-up maken', s.lastBackup ? 'Laatste back-up: ' + SD.formatDue(SD.toLocalDateTime(new Date(s.lastBackup))) : 'Nog geen back-up gemaakt.',
          h('button', { type: 'button', class: 'btn primary', text: 'Download back-up', on: { click: exportBackup } })),
        row('Back-up terugzetten', 'Vervangt alle huidige gegevens door die uit het bestand.',
          h('button', { type: 'button', class: 'btn', text: 'Bestand kiezen…', on: { click: importBackup } })),
        row('Herinnering', 'Toon een melding als het tijd is voor een nieuwe back-up.', remindSel)
      ),
      h('section', { class: 'card' },
        h('h2', { text: 'Gegevens' }),
        row('Voorbeeldgegevens', SD.countExamples(d) ? SD.countExamples(d) + ' voorbeeld-items staan nog in je dashboard.' : 'Er staan geen voorbeelden meer in je dashboard.',
          SD.countExamples(d)
            ? h('button', { type: 'button', class: 'btn', text: 'Verwijder voorbeelden', on: { click: removeExamples } })
            : h('button', { type: 'button', class: 'btn', text: 'Voorbeelden terugzetten', on: { click: addExamples } })),
        row('Alles wissen', 'Begin helemaal opnieuw met een leeg dashboard.',
          h('button', { type: 'button', class: 'btn danger', text: 'Alles wissen…', on: { click: wipeAll } }))
      ),
      h('p', { class: 'muted small', text: 'Studiedashboard is een persoonlijk hulpmiddel en geen officiële app van Avans Hogeschool. Controleer deadlines altijd in Brightspace.' })
    ));
    return root;

    function row(title, text, control) {
      return h('div', { class: 'setting-row' }, h('div', null, h('strong', { text: title }), h('p', { text: text })), control);
    }
  }

  function online() {
    return location.protocol === 'https:' || location.hostname === 'localhost';
  }

  function formatStamp(iso) {
    var t = Date.parse(iso);
    return isNaN(t) ? iso : SD.formatDue(SD.toLocalDateTime(new Date(t)));
  }

  /**
   * Haalt deadlines.json op (staat naast de app op het webadres) en voegt
   * nieuwe of gewijzigde deadlines toe. Faalt stil als er geen internet is.
   */
  function fetchFeed(manual) {
    if (!online() || !window.fetch) return;
    feedPending = true;
    fetch('deadlines.json', { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json();
    }).then(function (feed) {
      var held = holdStaleTip();
      feedPending = false;
      var r = SD.mergeFeed(state.data, feed);
      if (!r.ok) { if (manual) toast(r.error); renderBanner(); return; }
      try { storage.setItem(FEED_CHECK_KEY, SD.feedStaleDays(r.data.settings, now()) ? 'oud' : 'vers'); } catch (e) { /* negeren */ }
      var changed = r.added + r.updated;
      // Niets nieuws: niet opslaan en niet alles opnieuw tekenen
      if (!changed && JSON.stringify(r.data) === JSON.stringify(state.data)) {
        if (held) renderBanner();
        if (manual) toast('Alles is al bijgewerkt');
        return;
      }
      var before = snapshot();
      state.data = r.data;
      if (changed) {
        var parts = [];
        if (r.added) parts.push(r.added + (r.added === 1 ? ' nieuwe deadline' : ' nieuwe deadlines'));
        if (r.updated) parts.push(r.updated + ' bijgewerkt');
        if (manual && r.skipped) parts.push(r.skipped + ' overgeslagen');
        commit(parts.join(', ') + ' uit Brightspace', before);
      } else {
        commit(manual ? 'Alles is al bijgewerkt' : null);
      }
    }).catch(function () {
      if (feedPending) { var held = holdStaleTip(); feedPending = false; if (held) renderBanner(); }
      if (manual) toast('Ophalen lukte niet. Heb je internet?');
    });
  }

  function exportBackup() {
    try {
      var n = now();
      var text = SD.exportData(state.data, n);
      var name = 'studiedashboard-backup-' + SD.toLocalDate(n) + '.json';

      // Op iPhone/iPad: deelmenu, zodat je kunt kiezen voor 'Bewaar in Bestanden' (iCloud Drive)
      var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (touch && typeof File === 'function' && navigator.canShare) {
        var file = new File([text], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: 'Studiedashboard back-up' }).then(function () {
            state.data.settings.lastBackup = new Date().toISOString();
            commit('Back-up gedeeld');
          }).catch(function (err) {
            if (!err || err.name !== 'AbortError') toast('Delen lukte niet. Probeer het nog eens.');
          });
          return;
        }
      }

      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = h('a', { href: url, download: name });
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
      state.data.settings.lastBackup = n.toISOString();
      commit('Back-up gedownload naar je map Downloads');
    } catch (e) {
      toast('Back-up maken is mislukt.');
    }
  }

  function importBackup() {
    var input = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    // iOS Safari stuurt 'change' soms niet als de kiezer niet in de pagina staat
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      if (input.parentNode) input.parentNode.removeChild(input);
      var file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 20 * 1024 * 1024) { toast('Dit bestand is te groot voor een back-up.'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var r = SD.importData(String(reader.result || ''));
        if (!r.ok) { alertDialog('Terugzetten lukt niet', r.error); return; }
        var summary = r.data.tasks.length + ' taken, ' + r.data.courses.length + ' vakken en ' + r.data.notes.length + ' aantekeningen' +
          (r.dropped ? ' (' + r.dropped + ' onleesbare onderdelen overgeslagen)' : '') + '.';
        confirmDialog('Back-up terugzetten?', 'Het bestand bevat ' + summary + ' Je huidige gegevens worden vervangen.', 'Terugzetten', function () {
          var before = snapshot();
          state.data = r.data;
          applyTheme();
          commit('Back-up teruggezet', before);
        });
      };
      reader.onerror = function () { toast('Het bestand kon niet worden gelezen.'); };
      reader.readAsText(file);
    });
    input.click();
  }

  function removeExamples() {
    var before = snapshot();
    state.data = SD.removeExamples(state.data);
    commit('Voorbeelden verwijderd', before);
  }

  function addExamples() {
    var ex = SD.exampleData();
    var d = state.data;
    ex.courses.forEach(function (c) { if (!courseById(c.id)) d.courses.push(c); });
    ex.tasks.forEach(function (t) { if (!d.tasks.some(function (x) { return x.id === t.id; })) d.tasks.push(t); });
    ex.notes.forEach(function (n) { if (!d.notes.some(function (x) { return x.id === n.id; })) d.notes.push(n); });
    commit('Voorbeelden toegevoegd');
  }

  function wipeAll() {
    confirmDialog('Alles wissen?', 'Alle taken, vakken en aantekeningen worden verwijderd. Maak eerst een back-up als je twijfelt.', 'Alles wissen', function () {
      var before = snapshot();
      var settings = state.data.settings;
      state.data = SD.emptyData();
      state.data.settings = settings;
      commit('Alles gewist', before);
    });
  }

  /* ---------------- Dialogen ---------------- */

  var dialog = $('dialog');
  var hasDialog = typeof dialog.showModal === 'function';

  function openDialog(content) {
    dialog.textContent = '';
    append(dialog, content);
    if (hasDialog) { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
    var first = dialog.querySelector('[autofocus], input, textarea, select');
    if (first) first.focus();
  }
  // Alleen sluiten als je óók op de achtergrond begon te klikken (niet na tekst selecteren)
  var downOnBackdrop = false;
  dialog.addEventListener('pointerdown', function (e) { downOnBackdrop = e.target === dialog; });
  function closeDialog() {
    if (hasDialog && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }
  dialog.addEventListener('click', function (e) { if (e.target === dialog && downOnBackdrop) closeDialog(); downOnBackdrop = false; });

  function field(label, control, opts) {
    opts = opts || {};
    var id = 'f-' + control.name;
    control.id = id;
    return h('div', { class: 'field', 'data-field': control.name },
      h('label', { for: id, text: label }),
      control,
      opts.hint ? h('span', { class: 'hint', text: opts.hint }) : null,
      h('span', { class: 'error', hidden: true })
    );
  }

  function showErrors(form, errors) {
    form.querySelectorAll('.field').forEach(function (f) {
      var err = errors[f.getAttribute('data-field')];
      var el = f.querySelector('.error');
      if (!el) return;
      f.classList.toggle('invalid', !!err);
      el.textContent = err || '';
      el.hidden = !err;
    });
    var firstBad = form.querySelector('.field.invalid .input');
    if (firstBad) firstBad.focus();
  }

  function dialogShell(title, body, footerLeft, submitLabel, focusTitle) {
    return h('form', { method: 'dialog', novalidate: true },
      // focusTitle: focus op de kop, zodat het toetsenbord van de iPhone niet meteen opent
      h('header', null, h('h2', { id: 'dialog-title', text: title, tabindex: focusTitle ? '-1' : null, autofocus: !!focusTitle })),
      h('div', { class: 'body' }, body),
      h('footer', null, footerLeft || null,
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', text: 'Annuleren', on: { click: closeDialog } }),
          h('button', { type: 'submit', class: 'btn primary', text: submitLabel || 'Opslaan' })))
    );
  }

  function openTaskDialog(task, presetDue) {
    var existing = task && task.id ? task : null;
    var t = existing || { title: '', courseId: (task && task.courseId) || '', due: presetDue || '', priority: 'normaal', notes: '' };
    var dueDate = t.due ? t.due.slice(0, 10) : '';
    var dueTime = t.due && t.due.slice(11, 16) !== '23:59' ? t.due.slice(11, 16) : '';

    var readFirst = !!existing && isTouch();
    var title = h('input', { class: 'input', name: 'title', value: t.title, maxlength: '200', autofocus: !readFirst, placeholder: 'Bijv. Verslag hoofdstuk 2 inleveren' });
    var date = h('input', { class: 'input', type: 'date', name: 'due', value: dueDate });
    var time = h('input', { class: 'input', type: 'time', name: 'time', value: dueTime });
    var course = courseSelect(t.courseId);
    var prio = h('select', { class: 'input', name: 'priority' },
      ['laag', 'normaal', 'hoog'].map(function (p) { return h('option', { value: p, text: p.charAt(0).toUpperCase() + p.slice(1), selected: t.priority === p }); }));
    var notes = h('textarea', { class: 'input', name: 'notes', placeholder: 'Wat moet je doen, waar staat de opdracht?' });
    notes.value = t.notes || '';

    var hasInstr = existing && existing.feed && existing.feed.instructions;
    var form = dialogShell(existing ? 'Taak bewerken' : 'Nieuwe taak',
      [
        // Eerst wat je moet maken en waar je inlevert, daarna pas de velden om te bewerken
        hasInstr
          ? h('div', { class: 'task-instr open' }, h('strong', { text: 'Wat moet je maken? (uit Brightspace)' }), instructionsBlock(stripInstrHead(existing.feed.instructions)))
          : null,
        existing && existing.url
          ? h('div', null, h('a', { class: 'btn primary', href: existing.url, target: '_blank', rel: 'noopener noreferrer', text: /\/dropbox\//.test(existing.url) ? 'Inleveren in Brightspace ↗' : 'Open in Brightspace ↗' }))
          : null,
        field('Naam', title),
        h('div', { class: 'row' }, field('Deadline (datum)', date, { hint: 'Leeg laten mag.' }), field('Tijd', time, { hint: 'Leeg = einde van de dag.' })),
        h('div', { class: 'row' }, field('Vak', course), field('Prioriteit', prio)),
        field('Notities', notes)
      ],
      existing ? h('button', { type: 'button', class: 'btn danger', text: 'Verwijderen', on: { click: function () { closeDialog(); deleteTask(existing.id); } } }) : null,
      null, readFirst
    );

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      // Half ingetypte datum of tijd: de browser geeft dan een lege waarde, dus eerst melden
      if ((date.validity && date.validity.badInput) || (time.validity && time.validity.badInput)) {
        showErrors(form, { due: 'Vul de datum (en tijd) helemaal in.' }); return;
      }
      var due = date.value ? date.value + (time.value ? 'T' + time.value : '') : '';
      if (!date.value && time.value) { showErrors(form, { due: 'Kies ook een datum bij deze tijd.' }); return; }
      var input = {
        id: existing ? existing.id : undefined,
        title: title.value, due: due, courseId: course.value, priority: prio.value, notes: notes.value,
        done: existing ? existing.done : false, doneAt: existing ? existing.doneAt : null,
        createdAt: existing ? existing.createdAt : undefined, example: existing ? existing.example : false,
        source: existing ? existing.source : null, externalId: existing ? existing.externalId : null, url: existing ? existing.url : null,
        feed: existing ? existing.feed : null
      };
      var r = SD.validateTask(input, state.data.courses);
      if (!r.ok) { showErrors(form, r.errors); return; }
      SD.upsert(state.data.tasks, r.value);
      closeDialog();
      commit(existing ? 'Taak bijgewerkt' : 'Taak toegevoegd');
    });
    openDialog(form);
  }

  function openCourseDialog(course) {
    var c = course || { name: '', code: '', period: '', ects: '', grade: null, passed: 'auto', color: SD.COURSE_COLORS[state.data.courses.length % SD.COURSE_COLORS.length] };
    var name = h('input', { class: 'input', name: 'name', value: c.name, maxlength: '200', autofocus: true, placeholder: 'Bijv. Marketing Management' });
    var code = h('input', { class: 'input', name: 'code', value: c.code, maxlength: '40', placeholder: 'Bijv. MM2' });
    var period = h('input', { class: 'input', name: 'period', value: c.period, maxlength: '60', placeholder: 'Bijv. Jaar 2, blok 3' });
    var ects = h('input', { class: 'input', name: 'ects', value: c.ects === '' ? '' : SD.formatNumber(c.ects), inputmode: 'decimal', placeholder: 'Bijv. 5' });
    var grade = h('input', { class: 'input', name: 'grade', value: typeof c.grade === 'number' ? SD.formatGrade(c.grade) : '', inputmode: 'decimal', placeholder: 'Leeg als je nog geen cijfer hebt' });
    var passed = h('select', { class: 'input', name: 'passed' },
      h('option', { value: 'auto', text: 'Automatisch (op basis van cijfer)', selected: c.passed === 'auto' }),
      h('option', { value: 'ja', text: 'Gehaald (ook zonder cijfer)', selected: c.passed === 'ja' }),
      h('option', { value: 'nee', text: 'Nog niet gehaald', selected: c.passed === 'nee' }));

    var colors = h('div', { class: 'color-choices', role: 'radiogroup', 'aria-label': 'Kleur' });
    SD.COURSE_COLORS.forEach(function (col, i) {
      append(colors, h('label', { title: 'Kleur ' + (i + 1) },
        h('input', { type: 'radio', name: 'color', value: col, checked: col === c.color, 'aria-label': 'Kleur ' + (i + 1) }),
        h('span', { style: { background: col } })));
    });

    var form = dialogShell(course ? 'Vak bewerken' : 'Nieuw vak',
      [
        field('Naam', name),
        h('div', { class: 'row' }, field('Code of groep', code), field('Periode', period)),
        h('div', { class: 'row' }, field("EC's", ects), field('Cijfer', grade, { hint: 'Schaal 1 tot 10, bijv. 7,5' })),
        field('Gehaald', passed),
        h('div', { class: 'field' }, h('label', { text: 'Kleur' }), colors)
      ],
      course ? h('button', { type: 'button', class: 'btn danger', text: 'Verwijderen', on: { click: function () { closeDialog(); deleteCourseConfirm(course); } } }) : null
    );

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var chosen = form.querySelector('input[name="color"]:checked');
      var r = SD.validateCourse({
        id: course ? course.id : undefined, name: name.value, code: code.value, period: period.value,
        ects: ects.value, grade: grade.value, passed: passed.value, color: chosen ? chosen.value : c.color,
        example: course ? course.example : false
      }, state.data.courses);
      if (!r.ok) { showErrors(form, r.errors); return; }
      SD.upsert(state.data.courses, r.value);
      closeDialog();
      commit(course ? 'Vak bijgewerkt' : 'Vak toegevoegd');
    });
    openDialog(form);
  }

  function deleteCourseConfirm(course) {
    var p = SD.courseProgress(state.data, course.id);
    confirmDialog('Vak verwijderen?', '"' + course.name + '" wordt verwijderd. ' + (p.total ? 'De ' + p.total + ' taken van dit vak blijven bestaan, zonder vak.' : ''), 'Verwijderen', function () {
      var before = snapshot();
      SD.rememberDismissed(state.data, course);
      SD.deleteCourse(state.data, course.id);
      if (state.taskFilter.courseId === course.id) state.taskFilter.courseId = '';
      if (state.noteFilter.courseId === course.id) state.noteFilter.courseId = '';
      commit('Vak verwijderd', before);
    });
  }

  function openNoteDialog(note) {
    var n = note || { title: '', body: '', courseId: state.noteFilter.courseId || '', pinned: false };
    var title = h('input', { class: 'input', name: 'title', value: n.title, maxlength: '200', autofocus: true, placeholder: 'Titel' });
    var body = h('textarea', { class: 'input tall', name: 'body', placeholder: 'Schrijf hier je aantekening…' });
    body.value = n.body;
    var course = courseSelect(n.courseId);
    var pinned = h('input', { type: 'checkbox', name: 'pinned', checked: n.pinned });

    var form = dialogShell(note ? 'Aantekening' : 'Nieuwe aantekening',
      [
        field('Titel', title),
        field('Tekst', body),
        h('div', { class: 'row' }, field('Vak', course),
          h('div', { class: 'field' }, h('label', { text: 'Op startpagina' }), h('label', { class: 'checkbox-line' }, pinned, 'Vastpinnen')))
      ],
      note ? h('button', { type: 'button', class: 'btn danger', text: 'Verwijderen', on: { click: function () {
        closeDialog();
        var before = snapshot();
        state.data.notes = state.data.notes.filter(function (x) { return x.id !== note.id; });
        commit('Aantekening verwijderd', before);
      } } }) : null
    );
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var r = SD.validateNote({
        id: note ? note.id : undefined, title: title.value, body: body.value, courseId: course.value,
        pinned: pinned.checked, example: note ? note.example : false, updatedAt: new Date().toISOString()
      }, state.data.courses);
      if (!r.ok) { showErrors(form, r.errors); return; }
      SD.upsert(state.data.notes, r.value);
      closeDialog();
      commit(note ? 'Aantekening bijgewerkt' : 'Aantekening toegevoegd');
    });
    openDialog(form);
  }

  function confirmDialog(title, text, okLabel, onOk) {
    var form = dialogShell(title, h('p', { style: { margin: '0' }, text: text }), null, okLabel);
    form.querySelector('button[type="submit"]').className = 'btn danger solid';
    form.addEventListener('submit', function (e) { e.preventDefault(); closeDialog(); onOk(); });
    openDialog(form);
  }

  function alertDialog(title, text) {
    var form = h('form', { method: 'dialog' },
      h('header', null, h('h2', { id: 'dialog-title', text: title })),
      h('div', { class: 'body' }, h('p', { style: { margin: '0' }, text: text })),
      h('footer', null, h('div', { class: 'right' }, h('button', { type: 'submit', class: 'btn primary', text: 'OK', autofocus: true }))));
    form.addEventListener('submit', function (e) { e.preventDefault(); closeDialog(); });
    openDialog(form);
  }


  /* ---------------- Lesstof ---------------- */

  /** Zet *schuin* en **vet** om in elementen (alleen textContent, geen HTML). */
  function mdInline(text) {
    var out = [], re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g, last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push(m[1] !== undefined ? h('strong', { text: m[1] }) : h('em', { text: m[2] }));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  function mdCells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }

  /** Eenvoudige Markdown: ### kop, alinea's, lijsten (- en 1.) en tabellen. */
  function mdBlocks(md) {
    var lines = md.split('\n'), out = [], i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }
      if (/^\|/.test(line)) {
        var rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
        var head = mdCells(rows[0]), body = rows.slice(/^\|[\s\-:|]+\|?$/.test(rows[1] || '') ? 2 : 1);
        out.push(h('div', { class: 'ls-table' }, h('table', null,
          h('thead', null, h('tr', null, head.map(function (c) { return h('th', null, mdInline(c)); }))),
          h('tbody', null, body.map(function (r) { return h('tr', null, mdCells(r).map(function (c) { return h('td', null, mdInline(c)); })); })))));
        continue;
      }
      var ul = /^- /.test(line), ol = /^(\d+)\. /.exec(line);
      if (ul || ol) {
        var items = [];
        while (i < lines.length && (ul ? /^- /.test(lines[i]) : /^\d+\. /.test(lines[i]))) {
          items.push(h('li', null, mdInline(lines[i].replace(/^(- |\d+\. )/, '')))); i++;
        }
        out.push(h(ul ? 'ul' : 'ol', ol && ol[1] !== '1' ? { start: ol[1] } : null, items));
        continue;
      }
      out.push(h('p', null, mdInline(line)));
      i++;
    }
    return out;
  }

  // app/lesstof.js is groot (samenvattingen): pas laden als je het Lesstof-scherm opent
  var lesstof = { busy: false, failed: false };
  function loadLesstof() {
    if (lesstof.busy || window.SD_LESSTOF) return;
    lesstof.busy = true;
    lesstof.failed = false;
    var s = document.createElement('script');
    s.src = 'app/lesstof.js';
    s.onload = s.onerror = function (e) {
      lesstof.busy = false;
      lesstof.failed = e.type === 'error' || !window.SD_LESSTOF;
      if (s.parentNode) s.parentNode.removeChild(s);
      if (state.view === 'lesstof') render();
    };
    document.head.appendChild(s);
  }

  /** Tabs: Wk 1 t/m de laatste blokweek, en Naslag. */
  function lesstofTabs() {
    var tabs = [];
    for (var n = 1; n <= blk().weeks.length; n++) tabs.push({ id: 'wk' + n, label: 'Wk ' + n, week: n });
    tabs.push({ id: 'naslag', label: 'Naslag', week: 0 });
    return tabs;
  }

  /** Wat er op een tab staat: eerst de studiegids van die week, dan de samenvattingen uit lesstof.js. */
  function lesstofEntries(tab) {
    var G = window.SD_STUDIEGIDS, L = window.SD_LESSTOF;
    var max = blk().weeks.length;
    function list(x) { return x && Array.isArray(x.weeks) ? x.weeks : []; }
    function valid(w) { return w && typeof w.title === 'string' && typeof w.markdown === 'string'; }
    // Samenvatting hoort bij blokweek Math.floor(order); kleiner dan 1 (of na het blok) = Naslag
    function weekOf(w) { var o = Number(w.order); return o >= 1 && o < max + 1 ? Math.floor(o) : 0; }
    var guide = list(G).filter(function (w) {
      var m = /^studiegids-week-(\d+)$/.exec(w && w.id || '');
      var wk = m && +m[1] >= 1 && +m[1] <= max ? +m[1] : 0;
      return valid(w) && wk === tab.week;
    });
    var sums = list(L).filter(function (w) { return valid(w) && weekOf(w) === tab.week; })
      .sort(function (a, b) { return (Number(b.order) || 0) - (Number(a.order) || 0); });
    return guide.concat(sums);
  }

  /** Splitst een stuk lesstof in vakken (### koppen); elk vak wordt een uitklapblok. */
  function lesstofWeek(entry, first) {
    var parts = entry.markdown.split(/^### /m);
    var intro = parts.shift();
    var titles = parts.map(function (part) { var nl = part.indexOf('\n'); return (nl < 0 ? part : part.slice(0, nl)).trim(); });
    // Vanaf de startpagina: dat vak openklappen en erheen scrollen
    var want = state.lesstofOpen && state.lesstofOpen.id === entry.id ? String(state.lesstofOpen.vak).toLowerCase() : '';
    var hit = -1;
    if (want) titles.some(function (t, i) { if (t.toLowerCase().indexOf(want) === 0) { hit = i; return true; } return false; });
    var el = h('div', { class: 'ls-week' },
      intro.trim() ? h('div', { class: 'ls-intro' }, mdBlocks(intro)) : null,
      parts.map(function (part, idx) {
        var nl = part.indexOf('\n');
        return h('details', { class: 'card ls-section', 'data-key': 'ls:' + entry.id + ':' + idx, 'data-focus': idx === hit || null,
            open: hit >= 0 ? idx === hit : first && idx === 0 },
          h('summary', null, h('span', { text: titles[idx] })),
          h('div', { class: 'ls-body' }, mdBlocks(nl < 0 ? '' : part.slice(nl + 1))));
      }));
    return { el: el, found: hit >= 0 };
  }

  function viewLesstof() {
    var root = h('div');
    append(root, pageHead('Lesstof', 'Per week de studiegids (wat je moet doen) en samenvattingen van de lessen, uitgelegd zoals een docent het zou doen.'));
    var tabs = lesstofTabs();
    var bw = blockNow();
    var last = tabs.length - 1;
    var nowWeek = bw.phase === 'les' || bw.phase === 'toets' ? bw.week : 0;
    if (!tabs.some(function (t) { return t.id === state.lesstofTab; })) {
      // Standaard: deze week; in de vakantie de week erna; na het blok de laatste week
      var wk = bw.phase === 'vakantie' ? bw.week + 1 : bw.phase === 'voor' ? 1 : bw.phase === 'na' ? last : bw.week;
      state.lesstofTab = 'wk' + Math.max(1, Math.min(wk, last));
    }
    var tl = h('div', { class: 'segmented ls-tabs', role: 'tablist', 'aria-label': 'Kies een week' }, tabs.map(function (t) {
      var on = t.id === state.lesstofTab;
      var isNow = t.week && t.week === nowWeek;
      return h('button', { type: 'button', class: [on ? 'active' : '', isNow ? 'now' : ''].join(' ').trim() || null, role: 'tab',
        'aria-selected': on ? 'true' : 'false', 'aria-label': isNow ? t.label + ' (deze week)' : null, text: t.label,
        on: { click: function () { state.lesstofTab = t.id; state.lesstofOpen = null; render(); } } });
    }));
    append(root, tl);
    // Telefoon: de tabs schuiven opzij; zet de gekozen week in beeld
    setTimeout(function () {
      var a = tl.querySelector('.active');
      if (a && tl.scrollWidth > tl.clientWidth) tl.scrollLeft = a.offsetLeft - (tl.clientWidth - a.offsetWidth) / 2;
    }, 0);

    var tab = tabs.filter(function (t) { return t.id === state.lesstofTab; })[0];
    if (!window.SD_LESSTOF && !lesstof.failed) loadLesstof();
    var entries = lesstofEntries(tab);
    var found = false;
    entries.forEach(function (e, i) {
      append(root, h('h2', { class: 'ls-title', text: e.title }));
      var r = lesstofWeek(e, i === 0);
      if (r.found) found = true;
      append(root, r.el);
    });
    if (found || window.SD_LESSTOF) state.lesstofOpen = null; // maar één keer openklappen
    if (!window.SD_LESSTOF) {
      append(root, lesstof.failed
        ? h('p', { class: 'muted small ls-load' }, 'De samenvattingen konden niet laden. Heb je internet? ',
            h('button', { type: 'button', class: 'linkish small', text: 'Opnieuw proberen', on: { click: function () { lesstof.failed = false; render(); } } }))
        : h('p', { class: 'muted small ls-load', text: 'Samenvattingen laden…' }));
    } else if (!entries.length) {
      append(root, emptyBox('Nog geen lesstof voor ' + (tab.week ? 'week ' + tab.week : 'naslag'), 'De samenvattingen worden per week toegevoegd.'));
    }
    var G = window.SD_STUDIEGIDS, L = window.SD_LESSTOF;
    var upd = [G && G.updatedAt, L && L.updatedAt].filter(function (x) { return typeof x === 'string'; }).sort().pop();
    if (upd && entries.length) append(root, h('p', { class: 'ls-foot', text: 'Bijgewerkt: ' + upd + '. Controleer bij twijfel altijd de dia\'s in Brightspace.' }));
    return root;
  }

  /* ---------------- Brightspace ---------------- */

  function bsItem(it, extra) {
    var url = SD.safeUrl(it.url);
    var title = url
      ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: it.title + ' ↗' })
      : h('span', { text: it.title });
    var meta = [it.time ? SD.formatDue(SD.toLocalDate(new Date(it.time))) : null, it.course || null].filter(Boolean).join(' · ');
    return h('li', { class: 'bs-item' },
      h('div', { class: 'bs-item-head' }, title, it.isNew ? h('span', { class: 'pill urgent', text: 'Nieuw' }) : null, extra || null),
      meta ? h('div', { class: 'muted small', text: meta }) : null,
      it.text ? h('div', { class: 'bs-text', text: it.text }) : null);
  }

  function bsListCard(title, items, emptyText, extraFn) {
    return h('section', { class: 'card bs-card' },
      h('h2', { text: title }),
      items.length
        ? h('ul', { class: 'bs-list' }, items.slice(0, 8).map(function (it) { return bsItem(it, extraFn ? extraFn(it) : null); }))
        : h('p', { class: 'muted small', text: emptyText }));
  }

  function viewBrightspace() {
    var B = window.SD_BRIGHTSPACE || {};
    var root = h('div');
    append(root, pageHead('Brightspace', 'Snel naar de juiste plek in Brightspace, en wat er nieuw is. Links openen in Safari; je logt daar zelf in.',
      h('a', { class: 'btn primary', href: 'https://brightspace.avans.nl/d2l/home/310600', target: '_blank', rel: 'noopener noreferrer', text: 'Open Brightspace ↗' })));

    // Binnenkort inleveren: open taken met een Brightspace-link (uit je eigen takenlijst)
    var days = state.data.settings.urgentDays;
    var due = SD.sortTasks(state.data.tasks.filter(function (t) {
      var st = SD.taskStatus(t, now(), days);
      return t.url && (st === 'te-laat' || st === 'urgent' || st === 'binnenkort');
    })).slice(0, 6);
    append(root, h('section', { class: 'card bs-card' },
      h('div', { class: 'section-title' }, h('h2', { text: 'Binnenkort inleveren' }), h('a', { href: '#taken', class: 'small', text: 'Alle taken' })),
      due.length ? h('ul', { class: 'task-list' }, due.map(function (t) { return taskItem(t, { compact: true }); }))
        : h('p', { class: 'muted small', text: 'Geen open opdrachten met een inlevermap in de komende 2 weken.' })));

    var news = SD.brightspaceList(B.news, now(), 7);
    var feedback = SD.brightspaceList(B.feedback, now(), 7);
    var files = SD.brightspaceList(B.files, now(), 7);
    var waiting = 'Wordt gevuld door de ochtendcheck van Brightspace.';
    append(root, h('div', { class: 'grid grid-2 bs-grid' },
      bsListCard('Aankondigingen', news, waiting),
      bsListCard('Feedback', feedback, waiting, function (it) {
        return it.status ? h('span', { class: 'pill af', text: it.status }) : null;
      })));
    append(root, bsListCard('Nieuw in Inhoud (dia\'s en bestanden)', files, waiting));

    // Vaste links, per groep
    var groups = [];
    (B.links || []).forEach(function (l) {
      if (!l || !l.title || !SD.safeUrl(l.url)) return;
      var g = groups.filter(function (x) { return x.name === (l.group || 'Overig'); })[0];
      if (!g) { g = { name: l.group || 'Overig', links: [] }; groups.push(g); }
      g.links.push(l);
    });
    groups.forEach(function (g) {
      append(root, h('section', { class: 'card bs-card' },
        h('h2', { text: g.name }),
        h('ul', { class: 'bs-links' }, g.links.map(function (l) {
          return h('li', null,
            h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, h('span', { text: l.title }), h('span', { class: 'bs-arrow', 'aria-hidden': 'true', text: '↗' })),
            l.note ? h('div', { class: 'muted small', text: l.note }) : null);
        }))));
    });

    append(root, h('p', { class: 'ls-foot', text: (B.updatedAt ? 'Overzicht bijgewerkt: ' + B.updatedAt + '. ' : 'Het overzicht is nog niet bijgewerkt door de ochtendcheck. ') +
      'Brightspace zelf kan niet in de app worden getoond (inloggen met MFA), daarom openen de links in Safari.' }));
    return root;
  }

  /* ---------------- Navigatie en render ---------------- */

  var VIEWS = { overzicht: viewOverview, taken: viewTasks, week: viewWeek, vakken: viewCourses, aantekeningen: viewNotes, lesstof: viewLesstof, brightspace: viewBrightspace, instellingen: viewSettings };

  /** Alles wat alleen door de tijd verandert: datum, uur (groet), status per taak, back-upmelding. */
  function timeKey() {
    var n = now(), d = state.data;
    var lessons = SD.lessonsOn(window.SD_ROOSTER, SD.toLocalDate(n)).map(function (l) {
      var st = SD.lessonState(l, n);
      return st === 'straks' && SD.parseDue(l.date + 'T' + l.start) - n <= 90 * 60000 ? 'bijna' : st;
    }).join();
    return SD.toLocalDate(n) + ' ' + n.getHours() + ' ' + lessons + ' ' + SD.backupDue(d.settings, n) + ' ' +
      d.tasks.map(function (t) { return SD.taskStatus(t, n, d.settings.urgentDays); }).join();
  }
  var lastTimeKey = '';

  /** Niet aan het typen en geen venster open: dan mag het scherm opnieuw getekend of herladen worden. */
  function idle() {
    var a = document.activeElement;
    return !(hasDialog && dialog.open) && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName));
  }

  function render() {
    var view = $('view');
    // Uitgeklapte blokken (lesstof, 'Wat moet je maken?') blijven open na opnieuw tekenen
    var openState = {};
    view.querySelectorAll('details[data-key]').forEach(function (d) { openState[d.getAttribute('data-key')] = d.open; });
    view.textContent = '';
    try {
      append(view, (VIEWS[state.view] || viewOverview)());
    } catch (e) {
      // Laatste vangnet: toon een melding in plaats van een leeg scherm
      console.error(e);
      append(view, emptyBox('Er ging iets mis bij het tonen van dit scherm', 'Je gegevens zijn niet aangepast. Ga naar Instellingen om een back-up te maken.'));
    }
    view.querySelectorAll('details[data-key]').forEach(function (d) {
      var k = d.getAttribute('data-key');
      if (d.hasAttribute('data-focus')) return; // net vanaf de startpagina geopend
      if (Object.prototype.hasOwnProperty.call(openState, k)) d.open = openState[k];
    });
    lastTimeKey = timeKey();
    var underMore = { vakken: 1, aantekeningen: 1, brightspace: 1 }; // telefoon: via 'Meer'
    document.querySelectorAll('#nav a').forEach(function (a) {
      var v = a.getAttribute('data-view');
      var active = v === state.view;
      a.classList.toggle('active', active);
      a.classList.toggle('more-active', v === 'instellingen' && !!underMore[state.view]);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var count = SD.urgentTasks(state.data, now()).length;
    var badge = $('nav-badge');
    badge.hidden = !count;
    badge.textContent = String(count);
    renderBanner();
    document.title = (count ? '(' + count + ') ' : '') + 'Studiedashboard';
  }

  function route() {
    var v = (location.hash || '#overzicht').slice(1);
    state.view = VIEWS[v] ? v : 'overzicht';
    render();
    var focus = $('view').querySelector('[data-focus]');
    if (focus && focus.scrollIntoView) focus.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
  }

  /* ---------------- Start ---------------- */

  function start() {
    var loaded = SD.loadData(storage);
    if (loaded.status === 'nieuw' && online()) {
      // Via het webadres komen je echte deadlines vanzelf binnen: geen voorbeelden nodig
      state.data = SD.emptyData();
      SD.saveData(storage, state.data);
      startupNotice = 'Welkom! Je deadlines uit Brightspace worden automatisch toegevoegd. Vakken, cijfers en aantekeningen voeg je zelf toe.';
    } else if (loaded.status === 'nieuw') {
      state.data = SD.exampleData();
      SD.saveData(storage, state.data);
      startupNotice = 'Welkom! Er staan een paar voorbeelden (blauw label "Voorbeeld") in je dashboard. Verwijder ze via Instellingen zodra je ze niet meer nodig hebt.';
    } else {
      state.data = loaded.data;
      if (loaded.message) startupNotice = loaded.message;
      if (loaded.status === 'reservekopie' || loaded.status === 'hersteld') SD.saveData(storage, state.data);
    }

    // Vraag de browser om de gegevens niet zelf op te ruimen (waar ondersteund)
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* negeren */ }

    applyTheme();
    $('theme-toggle').addEventListener('click', function () {
      var order = ['auto', 'licht', 'donker'];
      var s = state.data.settings;
      s.theme = order[(order.indexOf(s.theme) + 1) % order.length];
      applyTheme();
      commit();
    });

    // Gegevens gewijzigd in een ander tabblad: opnieuw laden
    window.addEventListener('storage', function (e) {
      if (e.key !== SD.STORAGE_KEY) return;
      var r = SD.loadData(storage);
      if (r.data) { state.data = r.data; applyTheme(); render(); }
    });

    window.addEventListener('hashchange', route);
    // Elke minuut kijken of 'urgent', 'te laat' of de datum veranderd is. Alleen dan opnieuw tekenen.
    function refreshIfTimeChanged() {
      if (document.hidden || !idle()) return;
      if (timeKey() !== lastTimeKey) { render(); return; }
      // Alleen de aftelling ('nog 2 u 5 min') bijwerken: niets springt of klapt dicht
      $('view').querySelectorAll('[data-countdown]').forEach(function (el) {
        var t = SD.countdown(el.getAttribute('data-countdown'), now());
        if (t && el.textContent !== t) el.textContent = t;
      });
      $('view').querySelectorAll('[data-lesson-start]').forEach(function (el) {
        var m = Math.round((SD.parseDue(el.getAttribute('data-lesson-start')) - now()) / 60000);
        if (m >= 0 && el.textContent !== 'over ' + m + ' min') el.textContent = 'over ' + m + ' min';
      });
    }
    setInterval(refreshIfTimeChanged, 60000);

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(tag) || (hasDialog && dialog.open)) return;
      if (e.key === 'n') { e.preventDefault(); openTaskDialog(null); }
    });

    // Nieuwe deadlines ophalen bij openen (al voor het eerste tekenen), en als je de app terughaalt na een tijdje
    if (state.data.settings.autoImport) fetchFeed(false);
    route();
    var lastFetch = Date.now();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refreshIfTimeChanged(); // iPhone: app hervat zonder herladen
      if (document.visibilityState === 'visible' && state.data.settings.autoImport && Date.now() - lastFetch > 30 * 60000) {
        lastFetch = Date.now();
        fetchFeed(false);
      }
    });

    // Offline werken als de app via een webadres draait (bijv. op de iPhone)
    if ('serviceWorker' in navigator && online()) {
      var hadController = !!navigator.serviceWorker.controller;
      var reloadUntil = 0; // tot dit moment mag een nieuwe versie de app herladen
      var codeStale = false; // nieuwe versie actief, maar deze pagina draait nog de oude code
      // De iPhone hervat de app vaak zonder herladen: laad de nieuwe code zodra je de app wegzet of terughaalt
      document.addEventListener('visibilitychange', function () {
        if (codeStale && idle()) { codeStale = false; location.reload(); }
      });
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
          var lastCheck = Date.now(), hiddenAt = 0;
          // iPhone hervat de app zonder te herladen: dan zelf naar een nieuwe versie vragen.
          // Meer dan 6 uur weg geweest? Dan mag een nieuwe versie de app meteen herladen.
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
            var longAway = hiddenAt && Date.now() - hiddenAt > 6 * 3600000;
            if (longAway || Date.now() - lastCheck > 30 * 60000) {
              lastCheck = Date.now();
              if (longAway) reloadUntil = Date.now() + 20000;
              reg.update().catch(function () {});
            }
          });
        }).catch(function () { /* app werkt ook zonder */ });
      });
      // Nieuwe versie actief (dagelijkse run): rooster, Brightspace, studiegids en lesstof meteen opnieuw inlezen, zonder herladen.
      // Nieuwe code (app.js, core.js, html) geldt vanaf de volgende keer openen.
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController) { hadController = true; return; } // eerste installatie: alles is al vers
        if (Date.now() < reloadUntil && idle()) {
          location.reload(); // net terug na lange tijd: meteen de nieuwe versie, ook nieuwe code
          return;
        }
        codeStale = true;
        var files = ['app/rooster.js', 'app/brightspace.js', 'app/studiegids.js'];
        if (window.SD_LESSTOF) files.push('app/lesstof.js');
        files.forEach(function (f) {
          var s = document.createElement('script');
          s.src = f + '?v=' + Date.now(); // ?v= omzeilt de geheugencache van de browser; sw.js negeert de ?v=
          s.onload = function () {
            s.parentNode.removeChild(s);
            if (idle()) render(); else lastTimeKey = ''; // aan het typen: de minuutcheck tekent straks opnieuw
          };
          s.onerror = function () { s.parentNode.removeChild(s); };
          document.head.appendChild(s);
        });
      });
    }
  }

  try {
    start();
  } catch (e) {
    console.error(e);
    var v = document.getElementById('view');
    if (v) v.textContent = 'Het dashboard kon niet starten. Kijk in README.md bij "Problemen oplossen".';
  }
})();
