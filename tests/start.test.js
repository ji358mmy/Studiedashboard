/*
 * Tests voor de startpagina (blokweek, lessen, studiegids) en de nieuwe regels uit versie 14.
 * Draai ze met: node tests/run-tests.js, of open tests/tests.html.
 */
(function (root) {
  'use strict';
  var SD = typeof require === 'function' && typeof module === 'object' ? require('../app/core.js') : root.SD;
  var TR = typeof require === 'function' && typeof module === 'object' ? require('./test-runner.js') : root.TR;
  var test = TR.test, assert = TR.assert;

  function task(over) {
    var base = { title: 'Taak', due: null, done: false, priority: 'normaal' };
    Object.keys(over || {}).forEach(function (k) { base[k] = over[k]; });
    var r = SD.validateTask(base, []);
    if (!r.ok) throw new Error('Testtaak ongeldig: ' + JSON.stringify(r.errors));
    return r.value;
  }
  function feed(tasks, courses) {
    return { app: 'studiedashboard-feed', updatedAt: '2026-12-15T07:39', courses: courses || [], tasks: tasks };
  }
  var BLOCK = {
    name: 'Partner Selection',
    weeks: ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2027-01-04', '2027-01-11'],
    breaks: [{ from: '2026-12-19', to: '2027-01-03', name: 'Kerstvakantie' }],
    examWeek: 8,
    examNote: 'Toetsweek'
  };

  /* ---------- Blokkalender ---------- */

  test('blockWeek: lesweek, vakantie, toetsweek, voor en na het blok', function () {
    var B = SD.cleanBlock(BLOCK);
    var w6 = SD.blockWeek(new Date(2026, 11, 15, 8, 15), B);
    assert.equal(w6.week, 6);
    assert.equal(w6.phase, 'les');
    assert.equal(w6.nextBreak.name, 'Kerstvakantie');
    var kerst = SD.blockWeek(new Date(2026, 11, 24, 12, 0), B);
    assert.equal(kerst.phase, 'vakantie');
    assert.equal(kerst.week, 6);
    assert.equal(SD.blockWeek(new Date(2027, 0, 4, 9, 0), B).week, 7);
    var toets = SD.blockWeek(new Date(2027, 0, 11, 9, 0), B);
    assert.equal(toets.week, 8);
    assert.equal(toets.phase, 'toets');
    assert.equal(SD.blockWeek(new Date(2026, 10, 1), B).phase, 'voor');
    assert.equal(SD.blockWeek(new Date(2027, 0, 20), B).phase, 'na');
  });
  test('blockWeek: lesdagen tot de toetsweek tellen de vakantie niet mee', function () {
    var B = SD.cleanBlock(BLOCK);
    // di 15 dec t/m vr 18 dec = 4, plus week 7 (5 dagen) = 9
    assert.equal(SD.blockWeek(new Date(2026, 11, 15, 8, 0), B).schoolDaysToExam, 9);
  });
  test('cleanBlock: ongeldige kalender geeft de standaard, geldige wordt overgenomen', function () {
    var std = SD.cleanBlock(null);
    assert.equal(std.weeks.length, 8);
    assert.equal(SD.cleanBlock({ weeks: ['2026-13-01'] }), std);
    assert.equal(SD.cleanBlock({ weeks: ['2026-11-16', '2026-11-09'] }), std, 'weken moeten oplopen');
    assert.equal(SD.cleanBlock({ weeks: [] }), std);
    var b = SD.cleanBlock({ name: 'Blok 3', weeks: ['2027-02-01', '2027-02-08'], examWeek: 9, breaks: [{ from: 'x', to: 'y' }, { from: '2027-02-15', to: '2027-02-19' }] });
    assert.equal(b.name, 'Blok 3');
    assert.equal(b.examWeek, 2, 'toetsweek buiten het blok wordt de laatste week');
    assert.equal(b.breaks.length, 1);
    assert.equal(b.breaks[0].name, 'Vakantie');
    var src = { weeks: ['2027-02-01'] };
    assert.ok(SD.cleanBlock(src) === SD.cleanBlock(src), 'zelfde invoer, zelfde uitkomst (snel)');
  });
  test('nextSchoolDay: slaat weekend en vakantie over', function () {
    var B = SD.cleanBlock(BLOCK);
    assert.equal(SD.nextSchoolDay('2026-12-18', B), '2027-01-04');
    assert.equal(SD.nextSchoolDay('2026-12-11', B), '2026-12-14');
    assert.equal(SD.nextSchoolDay('2026-12-15', B), '2026-12-16');
    assert.equal(SD.nextSchoolDay('geen datum', B), null);
  });

  /* ---------- Lessen en aftellen ---------- */

  test('lessonsOn en lessonState: gesorteerd, nu en klaar', function () {
    var R = { lessons: [
      { date: '2026-12-15', start: '13:00', end: '15:00', title: 'Spaans' },
      { date: '2026-12-15', start: '08:45', end: '10:15', title: 'Project' },
      { date: '2026-12-16', start: '09:00', end: '10:00', title: 'PPD' },
      { date: '2026-12-15', start: '11:00', end: '12:00' }
    ] };
    var ls = SD.lessonsOn(R, '2026-12-15');
    assert.equal(ls.length, 2, 'les zonder titel telt niet');
    assert.equal(ls[0].title, 'Project');
    assert.equal(SD.lessonState(ls[0], new Date(2026, 11, 15, 9, 0)), 'nu');
    assert.equal(SD.lessonState(ls[0], new Date(2026, 11, 15, 10, 15)), 'klaar');
    assert.equal(SD.lessonState(ls[1], new Date(2026, 11, 15, 9, 0)), 'straks');
    assert.equal(SD.roosterLastDate(R), '2026-12-16');
    assert.equal(SD.lessonsOn(null, '2026-12-15').length, 0);
  });
  test('countdown: minuten, uren, daarna gewone tekst', function () {
    var n = new Date(2026, 11, 15, 8, 15);
    assert.equal(SD.countdown('2026-12-15T09:00', n), 'nog 45 min');
    assert.equal(SD.countdown('2026-12-15T11:00', n), 'nog 2 u 45 min');
    assert.equal(SD.countdown('2026-12-15T10:15', n), 'nog 2 u');
    assert.ok(SD.countdown('2026-12-18T09:00', n).length > 0);
    assert.equal(SD.countdown('onzin', n), '');
  });

  /* ---------- Studiegids ---------- */

  test('parseGuide: vakken, thema, focus en stappen', function () {
    var md = 'Intro\n\n### Project: Stap 6\n\n**Focus:** Verbeterplan maken.\n\n**Wat moet je doen**\n\n1. Lees de feedback.\n2. Maak de tabel.\n\n### Spaans: Les 6\n\n**Wat moet je doen**\n\n1. Oefen.';
    var g = SD.parseGuide(md);
    assert.equal(g.length, 2);
    assert.equal(g[0].vak, 'Project');
    assert.equal(g[0].thema, 'Stap 6');
    assert.equal(g[0].acties.length, 2);
    assert.equal(g[1].acties[0], 'Oefen.');
  });
  test('studiegids: elke week heeft vakken met stappen, en een geldige blokkalender', function () {
    if (typeof require !== 'function') return; // alleen in Node
    var w = {};
    var prev = global.window;
    global.window = w;
    try { require('../app/studiegids.js'); } finally { global.window = prev; }
    var G = w.SD_STUDIEGIDS;
    assert.ok(G && Array.isArray(G.weeks), 'SD_STUDIEGIDS bestaat');
    var B = SD.cleanBlock(G.block);
    assert.ok(B !== SD.cleanBlock(null) || G.block === undefined, 'blokkalender is geldig');
    assert.equal(B.weeks.length, 8);
    for (var i = 1; i <= 8; i++) {
      var wk = G.weeks.filter(function (x) { return x.id === 'studiegids-week-' + i; })[0];
      assert.ok(wk, 'week ' + i + ' bestaat');
      var secs = SD.parseGuide(wk.markdown);
      assert.ok(secs.length >= 2, 'week ' + i + ' heeft vakken');
      secs.forEach(function (s) { assert.ok(s.acties.length >= 1, 'week ' + i + ' ' + s.vak + ' heeft stappen'); });
    }
  });
  test('lesstof: elke samenvatting heeft id, titel, tekst en een getal als order', function () {
    if (typeof require !== 'function') return;
    var w = {};
    var prev = global.window;
    global.window = w;
    try { require('../app/lesstof.js'); } finally { global.window = prev; }
    var ids = {};
    w.SD_LESSTOF.weeks.forEach(function (x) {
      assert.ok(typeof x.id === 'string' && !ids[x.id], 'unieke id ' + x.id);
      ids[x.id] = true;
      assert.ok(typeof x.title === 'string' && typeof x.markdown === 'string', x.id);
      assert.ok(typeof x.order === 'number', x.id + ' heeft order');
      assert.ok(!/^studiegids-/.test(x.id), 'studiegids staat in studiegids.js: ' + x.id);
    });
  });
  test('instellingen: afgevinkte studiegids-stappen blijven bewaard', function () {
    var st = TR.memoryStorage();
    var d = SD.emptyData();
    d.settings.guideDone = { 'studiegids-week-6|Project|0': true, 'x': 'ja' };
    SD.saveData(st, d);
    var back = SD.loadData(st).data.settings.guideDone;
    assert.equal(back['studiegids-week-6|Project|0'], true);
    assert.equal(back.x, undefined, 'alleen true wordt bewaard');
  });

  /* ---------- Na de vakantie, groepsbericht ---------- */

  test('afterBreakTasks: deadlines op de eerste lesdag na de vakantie', function () {
    var b = BLOCK.breaks[0];
    var list = SD.afterBreakTasks([
      task({ title: 'Ma 4 jan', due: '2027-01-04T09:00' }),
      task({ title: 'Di 5 jan', due: '2027-01-05T09:00' }),
      task({ title: 'Af', due: '2027-01-04T09:00', done: true })
    ], b);
    assert.equal(list.length, 1);
    assert.equal(list[0].title, 'Ma 4 jan');
    assert.equal(SD.afterBreakTasks([], null).length, 0);
  });
  test('groupMessage: week, thema, stappen zonder sterretjes', function () {
    var msg = SD.groupMessage('Partner Selection', 6, { vak: 'Project', thema: 'Verbeterplan', acties: ['Lees **feedback**', 'Maak tabel'] }, [], new Date(2026, 11, 15));
    assert.ok(msg.indexOf('Partner Selection - week 6: Verbeterplan') === 0);
    assert.ok(msg.indexOf('1. Lees feedback') > 0);
    assert.ok(msg.indexOf('**') < 0);
  });

  /* ---------- Versie 14: datums, urgent, vakken ---------- */

  test('parseDue: tijd met seconden en met tijdzone', function () {
    assert.equal(SD.normalizeDue('2027-01-22T09:00:00'), '2027-01-22T09:00');
    assert.equal(SD.normalizeDue('2027-01-22 09:00'), '2027-01-22T09:00');
    var z = SD.parseDue('2027-01-22T08:00:00Z');
    assert.ok(z instanceof Date && z.getTime() === Date.UTC(2027, 0, 22, 8, 0), 'Z = UTC');
    var off = SD.parseDue('2027-01-22T09:00+01:00');
    assert.equal(off.getTime(), Date.UTC(2027, 0, 22, 8, 0));
    assert.equal(SD.parseDue('2027-01-22T09:00:00Zx'), null);
  });
  test('taskStatus: urgent telt in kalenderdagen, niet in uren', function () {
    var n = new Date(2026, 11, 15, 10, 0); // di 15 dec 10:00
    assert.equal(SD.taskStatus(task({ due: '2026-12-18T23:59' }), n, 3), 'urgent', 'vr = 3 dagen');
    assert.equal(SD.taskStatus(task({ due: '2026-12-19T00:30' }), n, 3), 'binnenkort', 'za = 4 dagen');
    assert.equal(SD.taskStatus(task({ due: '2026-12-15T09:00' }), n, 3), 'te-laat');
    assert.equal(SD.taskStatus(task({ due: '2026-12-15T10:30' }), n, 3), 'urgent', 'vandaag');
    assert.equal(SD.taskStatus(task({ due: '2026-12-29T23:59' }), n, 3), 'binnenkort', '14 dagen');
    assert.equal(SD.taskStatus(task({ due: '2026-12-30T00:01' }), n, 3), 'later');
  });
  test('feed: vak hernoemd in Brightspace met dezelfde code wordt geen dubbel vak', function () {
    var d = SD.mergeFeed(SD.emptyData(), feed([{ id: 'a', title: 'A', course: 'Partner Selection (LO1)' }],
      [{ name: 'Partner Selection (LO1)', code: 'LO1' }])).data;
    var r = SD.mergeFeed(d, feed([{ id: 'a', title: 'A', course: 'Partner Selection 2026 (LO1)' }, { id: 'b', title: 'B', course: 'Partner Selection 2026 (LO1)' }],
      [{ name: 'Partner Selection 2026 (LO1)', code: 'LO1' }]));
    assert.equal(r.data.courses.length, 1);
    assert.equal(r.data.tasks.length, 2);
    assert.equal(r.data.tasks[1].courseId, d.courses[0].id);
  });
  test('feed: twee vakken met dezelfde code blijven twee vakken', function () {
    var d = SD.mergeFeed(SD.emptyData(), feed([], [{ name: 'Vak A', code: 'X1' }])).data;
    var r = SD.mergeFeed(d, feed([], [{ name: 'Vak A', code: 'X1' }, { name: 'Vak B', code: 'X1' }]));
    assert.equal(r.data.courses.length, 2);
    assert.equal(r.data.courses[0].feedName, 'Vak A');
  });
})(typeof self !== 'undefined' ? self : this);
