/*
 * Servizio in background: fa funzionare Impalcatura anche senza rete.
 * Con la rete si legge sempre la versione pubblicata, e intanto se ne tiene una copia;
 * la copia si usa solo quando la rete non risponde. Wikipedia non passa di qui.
 */
const COPIA = 'impalcatura';

function delSito(url) {
  return url.indexOf(self.registration.scope) === 0;
}

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  const r = e.request;
  if (r.method !== 'GET' || !delSito(r.url)) return;
  const rete = fetch(r);
  // Ogni risposta buona aggiorna la copia...
  e.waitUntil(rete.then(function (risposta) {
    if (!risposta.ok || risposta.redirected) return;
    const doppione = risposta.clone();
    return caches.open(COPIA).then(function (c) { return c.put(r, doppione); });
  }).catch(function () { /* senza rete o senza spazio resta la copia di prima */ }));
  // ...che si usa solo se la rete non risponde.
  e.respondWith(rete.catch(function () {
    return caches.match(r, { cacheName: COPIA }).then(function (salvata) {
      // Con qualunque indirizzo si apra il sito, la pagina è sempre la stessa.
      return salvata || (r.mode === 'navigate' ? caches.match(self.registration.scope, { cacheName: COPIA }) : undefined);
    }).then(function (salvata) { return salvata || Response.error(); });
  }));
});

// Alla prima visita la pagina è arrivata prima di questo servizio: è lei a elencare i file da copiare.
self.addEventListener('message', function (e) {
  const file = [self.registration.scope].concat((e.data && e.data.copia) || []).filter(function (u) {
    return typeof u === 'string' && delSito(u);
  });
  e.waitUntil(caches.open(COPIA).then(function (c) {
    return Promise.all(file.map(function (u) { return c.add(u).catch(function () { /* ci riprova la prossima visita */ }); }));
  }));
});
