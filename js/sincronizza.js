(function (IMP) {
  'use strict';

  const Store = IMP.Store;

  function unisci(base, locale, online) {
    if (locale === online || locale === base) return online;
    if (online === base) return locale;
    if (locale === Store.vuoto() || online === Store.vuoto()) return null;

    const prima = Store.decodifica(base);
    const qui = Store.decodifica(locale);
    const insieme = Store.decodifica(online);
    for (const campo of ['appresi', 'carte', 'impostazioni']) {
      const chiavi = new Set([...Object.keys(prima[campo]), ...Object.keys(qui[campo])]);
      for (const chiave of chiavi) {
        const vecchio = JSON.stringify(prima[campo][chiave]);
        if (JSON.stringify(qui[campo][chiave]) === vecchio) continue;
        if (JSON.stringify(insieme[campo][chiave]) !== vecchio || !(chiave in qui[campo])) return null;
        insieme[campo][chiave] = qui[campo][chiave];
      }
      if (Object.keys(prima[campo]).some(function (chiave) { return !(chiave in insieme[campo]); })) return null;
    }

    const zero = { nuovi: 0, risposte: 0, giuste: 0 };
    for (const data of new Set([...Object.keys(prima.giorni), ...Object.keys(qui.giorni)])) {
      const iniziale = prima.giorni[data] || zero;
      const giorno = insieme.giorni[data] || { ...zero };
      const attuale = qui.giorni[data] || zero;
      for (const campo of Object.keys(zero)) {
        if (attuale[campo] < iniziale[campo] || giorno[campo] < iniziale[campo]) return null;
        giorno[campo] += attuale[campo] - iniziale[campo];
      }
      insieme.giorni[data] = giorno;
    }
    if (Math.min(qui.cantiere.record, insieme.cantiere.record) < prima.cantiere.record) return null;
    insieme.cantiere.record = Math.max(qui.cantiere.record, insieme.cantiere.record);
    const notiziePrima = JSON.stringify(prima.mieNotizie);
    if (JSON.stringify(qui.mieNotizie) !== notiziePrima) {
      if (JSON.stringify(insieme.mieNotizie) !== notiziePrima) return null;
      insieme.mieNotizie = qui.mieNotizie;
    }
    return Store.perAccount(insieme);
  }

  async function scambia(firestore, db, uid, scelta) {
    const riferimento = firestore.doc(db, 'progressi', uid);
    const locale = Store.perAccount();
    const base = Store.ultimaCopia() || Store.vuoto();
    return firestore.runTransaction(db, async function (transazione) {
      const documento = await transazione.get(riferimento);
      let online = Store.vuoto();
      if (documento.exists()) {
        const dati = documento.data();
        if (dati.versione !== 1) throw new Error('Versione dei progressi non supportata.');
        online = Store.perAccount(Store.decodifica(dati.progressi));
      }
      let risultato = unisci(base, locale, online);
      if (scelta && scelta.online === online && scelta.locale === locale) {
        risultato = scelta.usaLocale ? locale : online;
      }
      if (risultato !== null && risultato !== online) {
        transazione.set(riferimento, { versione: 1, progressi: risultato });
      }
      return { locale, online, risultato };
    });
  }

  IMP.Sincronizza = { unisci, scambia };
})(window.IMP);