/*
 * Service worker: zorgt dat het dashboard snel en ook zonder internet opent
 * (alleen actief als de app via een webadres draait, zoals op de iPhone).
 *
 * Werking:
 *  - Alles komt eerst uit de bewaarde kopie: openen kost geen wachttijd op het netwerk.
 *  - Verhoog VERSION na elke wijziging (ook als alleen rooster.js, brightspace.js, studiegids.js
 *    of lesstof.js verandert). Dan haalt de app alles vers op en ververst ze de gegevens meteen.
 *  - Vergeten? Dan ververst de app rooster, Brightspace, studiegids en lesstof toch op de
 *    achtergrond: de volgende keer openen zie je de nieuwe gegevens.
 *  - deadlines.json komt altijd vers van het netwerk en wordt niet bewaard.
 */
'use strict';
var VERSION = 'studiedashboard-v14';
var FILES = [
  './',
  'index.html',
  'Studiedashboard.html',
  'manifest.webmanifest',
  'app/core.js',
  'app/app.js',
  'app/studiegids.js',
  'app/lesstof.js',
  'app/rooster.js',
  'app/brightspace.js',
  'app/styles.css',
  'app/icons/apple-touch-icon.png',
  'app/icons/icon-192.png',
  'app/icons/icon-512.png'
];
// Gegevens die de dagelijkse run bijwerkt: op de achtergrond verversen
var DATA = /\/app\/(rooster|brightspace|studiegids|lesstof)\.js$/;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    // cache: 'reload' = vers van de server, niet uit de HTTP-cache van de browser (GitHub Pages: max-age=600)
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  // Alleen oude versies van dit dashboard opruimen, niets anders op hetzelfde adres
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('studiedashboard-') === 0 && k !== VERSION; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // De deadlinelijst altijd vers ophalen en niet bewaren
  if (url.pathname.slice(-15) === '/deadlines.json') return;
  var nav = req.mode === 'navigate';
  // './' en 'index.html' sturen alleen door: geef meteen de app (scheelt een extra laadronde)
  var key = nav && /\/(index\.html)?$/.test(url.pathname) ? 'Studiedashboard.html' : req;

  // Achtergrondwerk na het antwoord laten afmaken (waitUntil kan in een oude browser te laat zijn)
  function later(p) { try { e.waitUntil(p); } catch (err) { /* loopt meestal toch door */ } }

  e.respondWith(caches.open(VERSION).then(function (c) {
    // fresh: langs de HTTP-cache van de browser heen (GitHub Pages bewaart bestanden 10 minuten)
    function fromNetwork(fresh) {
      return fetch(fresh ? new Request(req.url, { cache: 'no-cache' }) : req).then(function (res) {
        if (res.ok && !res.redirected && !url.search) {
          var copy = res.clone();
          later(c.put(req, copy).catch(function () {}));
        }
        return res;
      });
    }
    return c.match(key, { ignoreSearch: true }).then(function (hit) {
      if (hit) {
        if (DATA.test(url.pathname) && !url.search) later(fromNetwork(true).catch(function () {}));
        return hit;
      }
      return fromNetwork().catch(function () {
        return nav ? c.match('Studiedashboard.html') : Response.error();
      });
    });
  }));
});
