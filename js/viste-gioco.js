/* Il cantiere: la pagina del gioco. Mazzo, regole e punteggio sono in js/cantiere.js. */
(function (IMP) {
  'use strict';

  const U = IMP.U, ui = IMP.ui, mappa = IMP.mappa, Cantiere = IMP.Cantiere;
  IMP.viste = IMP.viste || {};

  function data(m) {
    return U.anno(m.anno, m.circa);
  }

  IMP.viste.cantiere = function (el, params) {
    const p = Cantiere.nuova(!!params.tutti);
    const inPalio = p.mazzo.length;
    const recordPrima = IMP.Store.get().cantiere.record;
    let ultimo = null;      // esito dell'ultima posa
    let fermo = false;      // dopo un errore si aspetta «Avanti»
    let ultimoTocco = 0;

    el.innerHTML = '<div class="sessione cantiere"><div class="avanzamento"><span>🏗️ Il cantiere</span><span class="spazio"></span><a href="#/oggi" class="piccolo">Esci</a></div>' +
      (p.tutti && !params.tutti ? '<p class="tenue piccolo">Hai studiato ancora pochi mattoni: per ora si gioca con tutti e ' + mappa.mattoni.length + '.</p>' : '') +
      '<div class="muro"></div><div class="in-mano" aria-live="polite"></div></div>';
    const radice = el.firstElementChild;
    const muro = radice.querySelector('.muro'), mano = radice.querySelector('.in-mano');

    function punti() {
      return '<span class="punti"><span class="caschi" role="img" aria-label="Puoi ancora sbagliare ' + p.vite + ' ' + U.plurale(p.vite, 'volta', 'volte') + '">' +
        '⛑️'.repeat(p.vite) + '<span class="persi">' + '⛑️'.repeat(Cantiere.VITE - p.vite) + '</span></span>' +
        '<span role="img" aria-label="Mattoni posati: ' + p.posati + ' su ' + inPalio + '">🧱 ' + p.posati + '/' + inPalio + '</span></span>';
    }

    function posto(i) {
      const prima = p.muro[i - 1], dopo = p.muro[i];
      const dove = !prima ? 'prima di «' + dopo.titolo + '»' : !dopo ? 'dopo «' + prima.titolo + '»' : 'tra «' + prima.titolo + '» e «' + dopo.titolo + '»';
      return '<button class="posto" data-posto="' + i + '" aria-label="' + U.esc('Posa qui, ' + dove) + '">＋ qui</button>';
    }

    function carta() {
      const m = p.mazzo[0];
      // L'evento dice a quale momento si riferisce la data; a volte è il titolo stesso.
      const evento = m.evento.toLowerCase() === m.titolo.toLowerCase() ? '' : m.evento.charAt(0).toUpperCase() + m.evento.slice(1) + '.';
      return '<div class="scheda" style="--colore:' + mappa.colore(m.corsia) + '">' +
        (ultimo && ultimo.giusto ? '<p class="bravo">✓ ' + U.esc(ultimo.mattone.titolo) + ': ' + U.esc(data(ultimo.mattone)) + '</p>' : '') +
        '<div class="riga">' + ui.pillolaCorsia(m.corsia) + punti() + '</div>' +
        '<p class="domanda">' + U.esc(m.titolo) + '</p>' +
        (evento ? '<p class="piccolo">' + U.esc(evento) + '</p>' : '') +
        (p.muro.length === 1 ? '<p class="tenue piccolo">Dove va? Tocca il punto giusto del muro.</p>' : '') + '</div>';
    }

    function errore() {
      const m = ultimo.mattone;
      return '<div class="scheda sbagliata"><div class="riga"><strong>Non lì ✗</strong>' + punti() + '</div>' +
        '<p><strong>' + U.esc(data(m)) + '</strong> · ' + U.esc(m.titolo) + '. Ora sul muro è al suo posto.</p>' +
        (m.gancio ? '<p class="piccolo">💡 ' + U.esc(m.gancio) + '</p>' : '') +
        '<p class="riga"><span class="spazio"></span><button class="btn" data-avanti>' + (Cantiere.finita(p) ? 'Com\'è andata?' : 'Avanti →') + '</button></p></div>';
    }

    function fine() {
      const record = IMP.Store.get().cantiere.record;
      const titolo = p.posati === inPalio ? 'Muro perfetto! 🎉' : p.vite > 0 ? 'Muro finito! 🎉' : 'Cantiere chiuso';
      return '<div class="scheda centro"><h2>' + titolo + '</h2><div class="cifra">' + p.posati + '</div>' +
        '<p>' + U.plurale(p.posati, 'mattone posato', 'mattoni posati') + ' su ' + inPalio + '. Oggi sei <strong>' + Cantiere.grado(p.posati) + '</strong>.</p>' +
        (p.posati > recordPrima ? '<p class="tenue">Nuovo record!' + (recordPrima ? ' Prima era ' + recordPrima + '.' : '') + '</p>' : record ? '<p class="tenue">Il tuo record è ' + record + '.</p>' : '') +
        (p.ripassati ? '<p class="tenue piccolo">Con questa partita hai ripassato ' + p.ripassati + ' ' + U.plurale(p.ripassati, 'domanda', 'domande') + ' sul «quando».</p>' : '') +
        (p.sbagliati.length ? '<p class="piccolo">Da rivedere: ' + p.sbagliati.map(ui.linkMattone).join(', ') + '.</p>' : '') +
        '<p class="riga" style="justify-content:center"><a class="btn" href="' + (params.tutti ? '#/cantiere/tutti' : '#/cantiere') + '">Gioca ancora</a>' +
        (p.tutti ? '' : '<a class="btn secondario" href="#/cantiere/tutti">Con tutti i ' + mappa.mattoni.length + ' mattoni</a>') +
        '<a class="btn secondario" href="#/oggi">Torna a oggi</a></p></div>';
    }

    function disegna() {
      const finita = !fermo && Cantiere.finita(p);
      const aperto = !fermo && !finita;
      radice.classList.toggle('finita', finita);

      let h = '';
      p.muro.forEach(function (m, i) {
        if (aperto) h += posto(i);
        h += '<div class="posato' + (p.sbagliati.indexOf(m) >= 0 ? ' sbagliato' : '') + (ultimo && ultimo.mattone === m ? ' nuovo' : '') +
          '" style="--colore:' + mappa.colore(m.corsia) + '"><b>' + U.esc(data(m)) + '</b><span>' + U.esc(m.titolo) + '</span></div>';
      });
      if (aperto) h += posto(p.muro.length);
      muro.innerHTML = h;
      mano.innerHTML = fermo ? errore() : finita ? fine() : carta();

      if (finita) { window.scrollTo(0, 0); return; }
      const nuovo = muro.querySelector('.nuovo');
      if (nuovo) nuovo.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const avanti = mano.querySelector('[data-avanti]');
      if (avanti) avanti.focus({ preventScroll: true });
    }

    radice.addEventListener('click', function (e) {
      const scelto = e.target.closest('[data-posto]');
      if (scelto) {
        // Un doppio tocco non deve posare anche il mattone successivo.
        if (Date.now() - ultimoTocco < 400) return;
        ultimoTocco = Date.now();
        ultimo = Cantiere.posa(p, parseInt(scelto.dataset.posto, 10));
        fermo = !ultimo.giusto;
        disegna();
      } else if (e.target.closest('[data-avanti]')) {
        fermo = false;
        ultimo = null;
        disegna();
      }
    });

    disegna();
  };
})(window.IMP);
