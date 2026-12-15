(function (IMP) {
  'use strict';

  const Store = IMP.Store, config = IMP.firebaseConfig;
  const chiave = 'impalcatura.profilo.' + config.projectId;
  const cdn = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const hostLocale = ['localhost', '127.0.0.1'].includes(window.location?.hostname);
  const ATTESA_GOOGLE = 120000;
  const ATTESA_RIENTRO = 5000;
  let profilo = null, firebase = null, timer = null;
  let occupato = false, errore = '';
  let fineAttesa = null, timerRientro = null, annullato = false;

  function notifica() {
    if (IMP.ui.account) IMP.ui.account();
  }

  function cambiaProfilo(uid) {
    clearTimeout(timer);
    if (profilo && (profilo.uscita || !inAttesa())) {
      try { Store.rimuoviProfilo(); } catch (problema) { console.warn('Copia locale non rimossa.', problema); }
    }
    const ospite = !profilo && uid ? Store.perAccount() : null;
    profilo = uid ? { uid, ospite, conflitto: null, inCorso: false, salvato: true } : null;
    Store.carica(uid ? config.projectId + '.' + uid : null);
    errore = '';
  }

  function inAttesa() {
    return profilo && Store.perAccount() !== (Store.ultimaCopia() || Store.vuoto());
  }

  function programma(salvato) {
    profilo.salvato = salvato;
    clearTimeout(timer);
    if (!profilo.conflitto && inAttesa()) timer = setTimeout(sincronizza, 600);
    notifica();
  }

  async function sincronizza(scelta) {
    const attivo = profilo;
    if (!attivo || attivo.inCorso || (attivo.conflitto && !scelta) || !navigator.onLine ||
        !firebase || firebase.auth.currentUser?.uid !== attivo.uid) return;
    clearTimeout(timer);
    attivo.inCorso = true;
    errore = '';
    notifica();
    try {
      const scambio = await IMP.Sincronizza.scambia(firebase.firestore, firebase.db, attivo.uid, scelta);
      if (attivo !== profilo) return;
      const locale = Store.perAccount();
      const risultato = scambio.risultato;
      const aggiornato = risultato === null ? null : IMP.Sincronizza.unisci(scambio.locale, locale, risultato);
      if (aggiornato === null) {
        attivo.conflitto = { locale, online: risultato ?? scambio.online };
        return;
      }
      attivo.conflitto = null;
      attivo.salvato = Store.allinea(aggiornato, risultato);
      if (aggiornato !== Store.vuoto()) attivo.ospite = null;
      if (inAttesa()) programma(attivo.salvato);
      if (locale !== aggiornato && !document.querySelector('.sessione, [data-form]')) IMP.app.ridisegna();
    } catch (problema) {
      if (attivo !== profilo) return;
      errore = problema.code === 'permission-denied' ? 'Accesso ai progressi negato. Controlla le regole di Firestore.' :
        'Sincronizzazione non riuscita. Riprova quando sei online.';
    } finally {
      attivo.inCorso = false;
      if (attivo === profilo) notifica();
    }
  }

  function sessione(utente) {
    if (fineAttesa) fineAttesa();
    occupato = false;
    const uid = utente ? utente.uid : null;
    if (uid !== (profilo && profilo.uid)) {
      cambiaProfilo(uid);
      try {
        if (uid) localStorage.setItem(chiave, uid);
        else localStorage.removeItem(chiave);
      } catch (problema) {
        if (profilo) profilo.salvato = false;
      }
      IMP.app.ridisegna();
    }
    notifica();
    if (uid) sincronizza();
  }

  function moduloFirebase(nome) {
    return import(cdn + 'firebase-' + nome + '.js');
  }

  async function prepara(carica = moduloFirebase) {
    if (!Account.disponibile || firebase || occupato || !navigator.onLine) return;
    occupato = true;
    errore = '';
    notifica();
    try {
      const [app, accesso, firestore] = await Promise.all(['app', 'auth', 'firestore-lite'].map(carica));
      const progetto = app.initializeApp(config, 'impalcatura');
      const auth = accesso.getAuth(progetto);
      const db = firestore.getFirestore(progetto);
      if (hostLocale && config.projectId.startsWith('demo-')) {
        accesso.connectAuthEmulator(auth, 'http://127.0.0.1:9099');
        firestore.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      }
      auth.languageCode = 'it';
      firebase = { accesso, auth, firestore, db };
      accesso.beforeAuthStateChanged(auth, function (utente) {
        if (utente && annullato) throw new Error('Accesso annullato.');
      });
      accesso.onAuthStateChanged(auth, sessione);
    } catch (problema) {
      occupato = false;
      errore = 'Accesso Google non disponibile. Puoi continuare su questo dispositivo.';
      notifica();
    }
  }

  function riprendi() {
    if (!firebase && (profilo || location.hash === '#/progressi')) prepara();
    else if (profilo) sincronizza();
    notifica();
  }

  function annullaAccesso() {
    if (!fineAttesa || firebase.auth.currentUser) return;
    annullato = true;
    fineAttesa();
  }

  function rientro() {
    if (!fineAttesa) return;
    clearTimeout(timerRientro);
    if (!document.hidden) timerRientro = setTimeout(fineAttesa, ATTESA_RIENTRO);
  }

  const Account = {
    disponibile: false,
    avvia: function () {
      Store.carica();
      if (!config.apiKey || !config.projectId || !config.authDomain || !config.appId ||
          (!hostLocale && (location.protocol !== 'https:' || config.projectId.startsWith('demo-')))) return;
      Account.disponibile = true;
      Store.alSalvataggio = programma;
      try {
        const uid = localStorage.getItem(chiave);
        if (uid) cambiaProfilo(uid);
      } catch (problema) { /* browser senza archivio persistente */ }
      window.addEventListener('online', riprendi);
      window.addEventListener('offline', notifica);
      window.addEventListener('focus', rientro);
      window.addEventListener('pageshow', rientro);
      document.addEventListener('visibilitychange', function () {
        rientro();
        if (!document.hidden && profilo) riprendi();
      });
      if (profilo) prepara();
    },
    prepara: prepara,
    annullaAccesso: annullaAccesso,
    stato: function () {
      return {
        connesso: !!profilo, email: firebase?.auth.currentUser?.email || '',
        pronto: !!firebase, occupato, errore, offline: !navigator.onLine,
        attendeGoogle: !!fineAttesa,
        inCorso: !!profilo?.inCorso, inAttesa: !!inAttesa(), salvato: profilo?.salvato !== false,
        conflitto: profilo?.conflitto?.online,
        copiaOspite: profilo?.ospite && profilo.ospite !== Store.vuoto() &&
          Store.ultimaCopia() === Store.vuoto() && Store.perAccount() === Store.vuoto() ? profilo.ospite : null
      };
    },
    accedi: async function () {
      if (occupato || fineAttesa || !firebase || profilo || !navigator.onLine) return;
      occupato = true;
      errore = '';
      annullato = false;
      const interruzione = new Promise(function (risolvi) { fineAttesa = risolvi; });
      const scadenza = setTimeout(fineAttesa, ATTESA_GOOGLE);
      notifica();
      try {
        const provider = new firebase.accesso.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await Promise.race([firebase.accesso.signInWithPopup(firebase.auth, provider), interruzione]);
      } catch (problema) {
        if (problema.code === 'auth/popup-blocked') errore = 'Il browser ha bloccato la finestra di Google. Consenti i popup per questo sito.';
        else if (problema.code === 'auth/unauthorized-domain') errore = 'Dominio non autorizzato in Firebase Authentication.';
        else if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(problema.code)) errore = 'Accesso non riuscito. Riprova.';
      } finally {
        clearTimeout(scadenza);
        clearTimeout(timerRientro);
        fineAttesa = null;
        occupato = false;
        notifica();
      }
    },
    esci: async function () {
      if (!firebase || occupato || !profilo || profilo.inCorso) return;
      if ((inAttesa() || profilo.conflitto) && !confirm('Ci sono modifiche non sincronizzate. Uscendo perderai la copia locale. Esci comunque?')) return;
      occupato = true;
      profilo.uscita = true;
      clearTimeout(timer);
      notifica();
      try {
        await firebase.accesso.signOut(firebase.auth);
      } catch (problema) {
        if (profilo) profilo.uscita = false;
        errore = 'Disconnessione non riuscita. Riprova.';
      } finally {
        occupato = false;
        notifica();
      }
    },
    copiaOspite: function () {
      if (!Account.stato().copiaOspite) return;
      if (!confirm('Copiare i progressi dell’ospite, comprese le notizie personali e le note, nel tuo account? La copia dell’ospite resterà qui.')) return;
      Store.importa(profilo.ospite);
      profilo.ospite = null;
      IMP.app.ridisegna();
    },
    sincronizza: function () { return sincronizza(); },
    scegli: function (usaLocale) {
      if (!profilo?.conflitto) return;
      const destinazione = usaLocale ? 'quelli online con quelli del dispositivo' : 'quelli del dispositivo con quelli online';
      if (confirm('Sostituire ' + destinazione + '? I progressi sostituiti andranno persi.')) {
        return sincronizza({ ...profilo.conflitto, usaLocale });
      }
    }
  };

  IMP.Account = Account;
})(window.IMP);