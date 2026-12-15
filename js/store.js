/* Salvataggio locale dei progressi dell'ospite e dei singoli account. */
(function (IMP) {
  'use strict';

  const CHIAVE = 'impalcatura.v1';
  // v2: con le notizie tradotte. La copia v1, solo in inglese, viene cancellata alla prima lettura.
  const CHIAVE_NOTIZIE = 'impalcatura.notizie.v2';
  const CHIAVE_NOTIZIE_VECCHIA = 'impalcatura.notizie.v1';

  function vuoto() {
    return {
      versione: 1,
      carte: {},          // "idMattone:faccia" -> stato della ripetizione spaziata
      appresi: {},        // idMattone -> data in cui è stato studiato la prima volta
      giorni: {},         // "AAAA-MM-GG" -> { nuovi, risposte, giuste }
      impostazioni: { nuoviAlGiorno: 3 },
      mieNotizie: [],     // notizie agganciate a mano: { id, data, titolo, url, mattone, nota }
      cantiere: { record: 0 }   // il gioco: mattoni posati nella partita migliore
    };
  }

  let stato = null;
  let chiave = CHIAVE;
  let sincronizzato = null;

  function eData(x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x); }
  function oggetto(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
  function stringa(x, max) { return typeof x === 'string' ? x.slice(0, max) : ''; }
  function numero(x, min, max, predefinito) {
    return typeof x === 'number' && isFinite(x) ? Math.min(max, Math.max(min, x)) : predefinito;
  }
  function conta(x) { return Math.round(numero(x, 0, 1e6, 0)); }

  /*
   * Ricostruisce lo stato campo per campo da quello che si legge dal browser o da un file importato.
   * Ciò che non ha la forma attesa si scarta: un file sbagliato o manomesso non può bloccare il sito
   * né infilare codice nelle pagine. Un campo nuovo dello stato va aggiunto anche qui.
   */
  function normalizza(letto) {
    const d = oggetto(letto), s = vuoto();
    const carte = oggetto(d.carte), appresi = oggetto(d.appresi), giorni = oggetto(d.giorni), imp = oggetto(d.impostazioni);
    Object.keys(carte).forEach(function (k) {
      const c = oggetto(carte[k]);
      if (!/^[a-z0-9-]+:[a-z]+$/.test(k) || !eData(c.scad)) return;
      s.carte[k] = {
        scad: c.scad, int: Math.round(numero(c.int, 0, 365, 0)), fac: numero(c.fac, 1.3, 10, 2.5),
        rip: conta(c.rip), err: conta(c.err), ult: eData(c.ult) ? c.ult : c.scad
      };
    });
    Object.keys(appresi).forEach(function (id) {
      if (/^[a-z0-9-]+$/.test(id) && eData(appresi[id])) s.appresi[id] = appresi[id];
    });
    Object.keys(giorni).forEach(function (g) {
      const n = oggetto(giorni[g]);
      if (eData(g)) s.giorni[g] = { nuovi: conta(n.nuovi), risposte: conta(n.risposte), giuste: conta(n.giuste) };
    });
    s.impostazioni.nuoviAlGiorno = Math.round(numero(imp.nuoviAlGiorno, 1, 20, s.impostazioni.nuoviAlGiorno));
    ['consiglioHomeVisto', 'consiglioIosVisto'].forEach(function (k) { if (imp[k] === true) s.impostazioni[k] = true; });
    s.mieNotizie = (Array.isArray(d.mieNotizie) ? d.mieNotizie : []).filter(function (n) {
      return n && typeof n === 'object' && typeof n.mattone === 'string';
    }).map(function (n, i) {
      return {
        id: stringa(n.id, 40) || 'n' + i, data: eData(n.data) ? n.data : IMP.U.oggi(), titolo: stringa(n.titolo, 300),
        url: stringa(n.url, 2000), mattone: n.mattone.slice(0, 80), nota: stringa(n.nota, 1000)
      };
    });
    s.cantiere.record = conta(oggetto(d.cantiere).record);
    return s;
  }

  function decodifica(testo) {
    let dati = null;
    try { dati = JSON.parse(testo); } catch (e) { /* non è nemmeno JSON */ }
    if (!dati || !dati.carte || typeof dati.carte !== 'object' || Array.isArray(dati.carte)) {
      throw new Error('Il file non sembra un salvataggio di Impalcatura.');
    }
    return normalizza(dati);
  }

  function scrivi() {
    try {
      const dati = chiave === CHIAVE ? stato : { ...stato, sincronizzato };
      localStorage.setItem(chiave, JSON.stringify(dati));
      return true;
    } catch (errore) {
      console.warn('Impossibile salvare i progressi.', errore);
      return false;
    }
  }

  const Store = {
    carica: function (uid) {
      chiave = uid ? CHIAVE + '.' + uid : CHIAVE;
      sincronizzato = null;
      try {
        const raw = localStorage.getItem(chiave);
        const dati = raw && JSON.parse(raw);
        if (uid && dati && typeof dati.sincronizzato === 'string') sincronizzato = dati.sincronizzato;
        stato = dati ? normalizza(dati) : vuoto();
      } catch (e) {
        console.warn('Impossibile leggere i progressi, riparto da zero.', e);
        stato = vuoto();
      }
      return stato;
    },
    get: function () { return stato || Store.carica(); },
    salva: function () {
      const salvato = scrivi();
      if (chiave !== CHIAVE && Store.alSalvataggio) Store.alSalvataggio(salvato);
    },
    decodifica: decodifica,
    perAccount: function (dati = Store.get()) {
      return JSON.stringify({ ...dati, impostazioni: { nuoviAlGiorno: dati.impostazioni.nuoviAlGiorno } });
    },
    vuoto: function () { return Store.perAccount(vuoto()); },
    ultimaCopia: function () { return sincronizzato; },
    allinea: function (contenuto, copia) {
      const dati = decodifica(contenuto);
      dati.impostazioni = { ...stato.impostazioni, ...dati.impostazioni };
      Object.assign(stato, dati);
      sincronizzato = copia;
      return scrivi();
    },
    rimuoviProfilo: function () {
      if (chiave !== CHIAVE) localStorage.removeItem(chiave);
    },
    giorno: function (data) {
      const s = Store.get();
      if (!s.giorni[data]) s.giorni[data] = { nuovi: 0, risposte: 0, giuste: 0 };
      return s.giorni[data];
    },
    esporta: function () {
      return JSON.stringify(Store.get(), null, 2);
    },
    importa: function (testo) {
      stato = decodifica(testo);
      Store.salva();
    },
    azzera: function () {
      stato = vuoto();
      Store.salva();
    },

    // Cache delle notizie, separata dai progressi
    leggiNotizie: function () {
      try { localStorage.removeItem(CHIAVE_NOTIZIE_VECCHIA); } catch (e) { /* niente da pulire */ }
      try { return JSON.parse(localStorage.getItem(CHIAVE_NOTIZIE) || 'null'); } catch (e) { return null; }
    },
    scriviNotizie: function (dati) {
      try { localStorage.setItem(CHIAVE_NOTIZIE, JSON.stringify(dati)); } catch (e) { /* cache piena: pazienza */ }
    }
  };

  IMP.Store = Store;
})(window.IMP);
