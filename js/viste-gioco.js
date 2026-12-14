/* Viste dei giochi: Il cantiere e Il mattone mancante. */
(function (IMP) {
  'use strict';

  const U = IMP.U, ui = IMP.ui, mappa = IMP.mappa, Cantiere = IMP.Cantiere;
  IMP.viste = IMP.viste || {};

  function data(m) {
    return U.anno(m.anno, m.circa);
  }

  IMP.viste.mancante = function (el) {
    const mazzo = IMP.Quiz.mazzoMancante();
    const sbagliati = [];
    let fatte = 0, ripassati = 0, stacca = null;
    el.innerHTML = '<div class="sessione mancante"><div class="riga"><h1>Il mattone mancante</h1><span class="spazio"></span><a href="#/oggi" class="piccolo">Esci</a></div>' +
      '<div class="avanzamento"><span class="conteggio"></span><div class="barra"><span></span></div><span class="punteggio"></span></div>' +
      '<div class="area"></div></div>';
    const area = el.querySelector('.area');

    function nodo(mattone) {
      return '<div class="anello" style="--colore:' + mappa.colore(mattone.corsia) + '"><span class="piccolo tenue">' + U.esc(data(mattone)) +
        '</span><strong>' + U.esc(mattone.titolo) + '</strong></div>';
    }

    function punteggio() {
      const giuste = fatte - sbagliati.length;
      el.querySelector('.punteggio').textContent = giuste + ' ' + U.plurale(giuste, 'giusta', 'giuste');
      el.querySelector('.barra span').style.width = fatte / mazzo.length * 100 + '%';
    }

    function prossima() {
      window.scrollTo(0, 0);
      if (fatte === mazzo.length) return fine();
      const catena = mazzo[fatte];
      const domanda = IMP.Quiz.mancante(catena);
      const freccia = '<span class="freccia" aria-hidden="true">→</span>';
      const traccia = U.html('<div class="catena">' + nodo(catena.inizio) + freccia +
        '<div class="anello vuoto" role="img" aria-label="Mattone mancante">?</div>' + freccia + nodo(catena.fine) + '</div>');
      el.querySelector('.conteggio').textContent = 'Catena ' + (fatte + 1) + ' di ' + mazzo.length;
      stacca = IMP.Quiz.mostra(area, domanda, prossima, {
        intestazione: traccia,
        ultima: fatte === mazzo.length - 1,
        dopoScelta: function (giusta) {
          if (IMP.SRS.rispostaGioco(domanda.id, domanda.faccia, giusta)) ripassati += 1;
          if (!giusta) sbagliati.push(catena.centro);
          fatte += 1;
          traccia.querySelector('.vuoto').replaceWith(U.html(nodo(catena.centro)));
          punteggio();
          const esito = area.querySelector('.esito');
          const margine = document.querySelector('.testata').getBoundingClientRect().bottom + 12;
          const scarto = esito.getBoundingClientRect().top - margine;
          if (scarto < 0) {
            esito.tabIndex = -1;
            esito.focus({ preventScroll: true });
            window.scrollBy(0, scarto);
          }
        }
      });
    }

    function fine() {
      const giuste = fatte - sbagliati.length;
      area.innerHTML = '<div class="scheda centro"><h2>' + (!fatte ? 'Nessuna catena disponibile' : sbagliati.length ? 'Partita finita' : 'Tutte le catene complete!') + '</h2>' +
        (fatte ? '<div class="cifra">' + giuste + ' su ' + fatte + '</div>' : '') +
        (ripassati ? '<p class="tenue piccolo">Hai ripassato ' + ripassati + ' ' + U.plurale(ripassati, 'domanda', 'domande') + ' sul «perché».</p>' : '') +
        (sbagliati.length ? '<p>Da rivedere: ' + sbagliati.map(ui.linkMattone).join(', ') + '.</p>' : '') +
        '<p class="riga" style="justify-content:center">' + (fatte ? '<a class="btn" href="#/mancante">Gioca ancora</a>' : '') +
        '<a class="btn secondario" href="#/oggi">Torna a oggi</a></p></div>';
    }

    if (mazzo.length) punteggio();
    prossima();
    return function () { if (stacca) stacca(); };
  };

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
