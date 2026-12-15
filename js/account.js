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
  let invioEmail = false, avviso = '';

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
    avviso = '';
    const uid = utente && !daVerificare(utente) ? utente.uid : null;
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
      errore = 'Accesso non disponibile. Puoi continuare su questo dispositivo.';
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

  function haMetodo(utente, metodo) {
    return !!utente?.providerData?.some(function (dati) { return dati.providerId === metodo; });
  }

  function daVerificare(utente) {
    return haMetodo(utente, 'password') && !utente.emailVerified;
  }

  function puoImpostarePassword(utente) {
    return !!utente?.email && utente.emailVerified && utente.uid === profilo?.uid &&
      haMetodo(utente, 'google.com') && !haMetodo(utente, 'password');
  }

  function erroreEmail(codice) {
    switch (codice) {
      case 'auth/requires-recent-login': return 'Esci e accedi di nuovo con Google prima di impostare la password.';
      case 'auth/invalid-email': return 'Controlla l’indirizzo email.';
      case 'auth/email-already-in-use': return 'Registrazione non riuscita. Se hai già un profilo, accedi o recupera la password.';
      case 'auth/weak-password':
      case 'auth/password-does-not-meet-requirements': return 'Scegli una password più sicura.';
      case 'auth/invalid-credential':
      case 'auth/user-not-found':
      case 'auth/wrong-password': return 'Email o password non corretta.';
      case 'auth/too-many-requests': return 'Troppi tentativi. Riprova più tardi.';
      case 'auth/network-request-failed': return 'Connessione non disponibile. Riprova quando sei online.';
      default: return 'Operazione non riuscita. Riprova.';
    }
  }

  async function conEmail(operazione) {
    if (!navigator.onLine) throw new Error('Sei offline. Riprova quando sei online.');
    if (!firebase || occupato || fineAttesa || invioEmail) throw new Error('Attendi e riprova.');
    invioEmail = true;
    avviso = '';
    if (!profilo) errore = '';
    notifica();
    try {
      avviso = await operazione(firebase.accesso, firebase.auth) || '';
    } catch (problema) {
      throw new Error(erroreEmail(problema.code));
    } finally {
      invioEmail = false;
      notifica();
    }
  }

  async function inviaVerifica(accesso, utente) {
    try {
      await accesso.sendEmailVerification(utente);
      return 'Email di verifica inviata. Controlla anche la posta indesiderata.';
    } catch (problema) {
      errore = problema.code === 'auth/too-many-requests' ? erroreEmail(problema.code) :
        'Invio non riuscito. Richiedi una nuova email di verifica.';
    }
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
      const utente = firebase?.auth.currentUser;
      return {
        connesso: !!profilo, email: utente?.email || '',
        puoImpostarePassword: puoImpostarePassword(utente),
        passwordCollegata: haMetodo(utente, 'password'),
        googleCollegato: haMetodo(utente, 'google.com'),
        verificaEmail: !profilo && !!utente,
        pronto: !!firebase, occupato: occupato || invioEmail, errore, avviso, offline: !navigator.onLine,
        attendeGoogle: !!fineAttesa,
        inCorso: !!profilo?.inCorso, inAttesa: !!inAttesa(), salvato: profilo?.salvato !== false,
        conflitto: profilo?.conflitto?.online,
        copiaOspite: profilo?.ospite && profilo.ospite !== Store.vuoto() &&
          Store.ultimaCopia() === Store.vuoto() && Store.perAccount() === Store.vuoto() ? profilo.ospite : null
      };
    },
    accedi: async function () {
      if (occupato || invioEmail || fineAttesa || !firebase || firebase.auth.currentUser || profilo || !navigator.onLine) return;
      occupato = true;
      errore = '';
      avviso = '';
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
    impostaPassword: function (password) {
      return conEmail(async function (accesso, auth) {
        if (!puoImpostarePassword(auth.currentUser)) throw new Error();
        await accesso.updatePassword(auth.currentUser, password);
        return 'Password impostata. Puoi usare entrambi i metodi di accesso.';
      });
    },
    accediEmail: function (email, password) {
      return conEmail(async function (accesso, auth) {
        if (auth.currentUser || profilo) throw new Error();
        annullato = false;
        await accesso.signInWithEmailAndPassword(auth, email.trim(), password);
      });
    },
    registra: function (email, password) {
      return conEmail(async function (accesso, auth) {
        if (auth.currentUser || profilo) throw new Error();
        annullato = false;
        const { user } = await accesso.createUserWithEmailAndPassword(auth, email.trim(), password);
        return inviaVerifica(accesso, user);
      });
    },
    recuperaPassword: function (email) {
      return conEmail(async function (accesso, auth) {
        try {
          await accesso.sendPasswordResetEmail(auth, email.trim());
        } catch (problema) {
          if (problema.code !== 'auth/user-not-found') throw problema;
        }
        return 'Se l’indirizzo è associato a un account, riceverai un link per reimpostare la password.';
      });
    },
    reinviaVerifica: function () {
      return conEmail(function (accesso, auth) {
        if (daVerificare(auth.currentUser)) return inviaVerifica(accesso, auth.currentUser);
      });
    },
    verificaEmail: function () {
      return conEmail(async function (accesso, auth) {
        const utente = auth.currentUser;
        if (!utente || profilo) return;
        await accesso.reload(utente);
        if (!utente.emailVerified) return 'Indirizzo non ancora verificato. Apri il link ricevuto via email.';
        await utente.getIdToken(true);
        if (utente === auth.currentUser && !profilo) sessione(utente);
      });
    },
    esci: async function () {
      if (!firebase || occupato || invioEmail || !firebase.auth.currentUser || profilo?.inCorso) return;
      if ((inAttesa() || profilo?.conflitto) && !confirm('Ci sono modifiche non sincronizzate. Uscendo perderai la copia locale. Esci comunque?')) return;
      occupato = true;
      errore = '';
      if (profilo) profilo.uscita = true;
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