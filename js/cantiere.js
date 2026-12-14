/*
 * Il cantiere: un gioco per collocare i mattoni nel tempo. Arriva un mattone alla volta e va posato
 * al posto giusto tra quelli già sul muro; più il muro cresce, più i vicini sono stretti.
 * Qui ci sono mazzo, regole e punteggio; la pagina è in js/viste-gioco.js.
 */
(function (IMP) {
  'use strict';

  const U = IMP.U, SRS = IMP.SRS, mappa = IMP.mappa;
  const VITE = 3;
  // Con meno mattoni studiati di così la partita durerebbe un attimo: si gioca con tutti.
  const MINIMO = 6;
  const GRADI = [[0, 'Manovale'], [4, 'Muratore'], [10, 'Capomastro'], [20, 'Architetto'], [35, 'Brunelleschi']];

  // Una data approssimativa non decide l'ordine con un vicino stretto: lì vanno bene tutti e due i posti.
  function incerti(a, b) {
    return (!a.chiediAnno || !b.chiediAnno) && Math.abs(a.anno - b.anno) < IMP.Quiz.scarto(a.anno, b.anno);
  }

  function nonDopo(a, b) {
    return a.anno <= b.anno || incerti(a, b);
  }

  function daRipassare(m) {
    const c = SRS.carta(m.id, 'quando');
    return !!c && c.scad <= U.oggi();
  }

  const Cantiere = {
    VITE: VITE,

    // Il posto «i» è quello tra muro[i - 1] e muro[i]; il muro è in ordine di tempo.
    postoGiusto: function (muro, m, i) {
      return (i === 0 || nonDopo(muro[i - 1], m)) && (i === muro.length || nonDopo(m, muro[i]));
    },

    // Una partita: un mattone già sul muro, gli altri nel mazzo. Di norma si gioca con i mattoni studiati.
    nuova: function (tutti) {
      const studiati = mappa.mattoni.filter(function (m) { return SRS.appreso(m.id); });
      const conTutti = !!tutti || studiati.length < MINIMO;
      const mazzo = U.mescola(conTutti ? mappa.mattoni : studiati);
      // Si parte da un punto fisso, che è un riferimento già noto.
      const primo = mazzo.splice(Math.max(0, mazzo.findIndex(function (m) { return m.fisso; })), 1)[0];
      // Due mattoni per scaldarsi, poi quelli da ripassare: con il muro meno vuoto la prova è più vera.
      const dovuti = mazzo.filter(daRipassare);
      const altri = mazzo.filter(function (m) { return !daRipassare(m); });
      return {
        tutti: conTutti, muro: [primo], mazzo: altri.slice(0, 2).concat(dovuti, altri.slice(2)),
        vite: VITE, posati: 0, ripassati: 0, sbagliati: []
      };
    },

    finita: function (p) {
      return p.vite <= 0 || !p.mazzo.length;
    },

    // Posa nel posto «i» il primo mattone del mazzo. Giusto o sbagliato, il mattone finisce sul muro dove deve stare.
    posa: function (p, i) {
      const m = p.mazzo.shift();
      const giusto = Cantiere.postoGiusto(p.muro, m, i);
      if (daRipassare(m)) {
        // Vale come una domanda sul «quando» del ripasso.
        SRS.voto(m.id, 'quando', giusto ? 2 : 0);
        p.ripassati += 1;
      } else {
        const g = IMP.Store.giorno(U.oggi());
        g.risposte += 1;
        if (giusto) g.giuste += 1;
      }
      if (giusto) p.posati += 1;
      else { p.vite -= 1; p.sbagliati.push(m); }
      p.muro.splice(p.muro.filter(function (o) { return o.anno <= m.anno; }).length, 0, m);
      const s = IMP.Store.get();
      s.cantiere.record = Math.max(s.cantiere.record, p.posati);
      IMP.Store.salva();
      return { mattone: m, giusto: giusto };
    },

    grado: function (posati) {
      return GRADI.filter(function (g) { return posati >= g[0]; }).pop()[1];
    }
  };

  IMP.Cantiere = Cantiere;
})(window.IMP);
