#!/usr/bin/env node
/*
 * Verifica dei dati di Impalcatura. Uso:
 *   node strumenti/verifica.mjs            controlli locali (dati, collegamenti, regole, domande)
 *   node strumenti/verifica.mjs --online   in più controlla che le voci di Wikipedia esistano
 * Esce con codice 1 se trova errori.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const radice = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errori = [];
const avvisi = [];
const errore = (m) => errori.push(m);
const avviso = (m) => avvisi.push(m);

// Carica gli script nello stesso ordine di index.html, in un contesto che simula il browser.
const memoria = {};
const ctx = {
  console,
  localStorage: {
    getItem: (k) => (k in memoria ? memoria[k] : null),
    setItem: (k, v) => { memoria[k] = String(v); },
    removeItem: (chiave) => { delete memoria[chiave]; }
  }
};
ctx.window = ctx;
vm.createContext(ctx);

const html = fs.readFileSync(path.join(radice, 'index.html'), 'utf8');
const script = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
// I moduli dell'interfaccia (viste, linea, invito all'installazione, router) servono solo nel browser.
const daCaricare = script.filter((s) => !/viste-|app\.js|linea\.js|ui\.js|installa\.js/.test(s));
for (const s of daCaricare) {
  const file = path.join(radice, s);
  if (!fs.existsSync(file)) { errore(`index.html carica un file che non esiste: ${s}`); continue; }
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: s });
}
for (const f of fs.readdirSync(path.join(radice, 'dati'))) {
  if (f.endsWith('.js') && !script.includes('dati/' + f)) errore(`dati/${f} non è caricato da index.html`);
}

const D = ctx.IMP_DATI;
const IMP = ctx.IMP;
const corsie = new Set(D.corsie.map((c) => c.id));
const tipi = new Set(Object.keys(D.tipiLink));
const byId = {};

/* ---------- Mattoni ---------- */
for (const m of D.mattoni) {
  const nome = m.id || '(senza id)';
  if (!m.id || !/^[a-z0-9-]+$/.test(m.id)) errore(`${nome}: id mancante o non valido (solo minuscole, cifre e trattini)`);
  if (byId[m.id]) errore(`${nome}: id duplicato`);
  byId[m.id] = m;
  for (const campo of ['titolo', 'corsia', 'evento', 'riassunto', 'perche']) {
    if (typeof m[campo] !== 'string' || !m[campo].trim()) errore(`${nome}: manca il campo «${campo}»`);
  }
  if (!corsie.has(m.corsia)) errore(`${nome}: corsia sconosciuta «${m.corsia}»`);
  if (![1, 2, 3].includes(m.livello)) errore(`${nome}: livello deve essere 1, 2 o 3`);
  if (!Number.isInteger(m.anno) || m.anno === 0) errore(`${nome}: anno deve essere un intero diverso da 0 (negativo = a.C.)`);
  if (m.anno > new Date().getFullYear()) errore(`${nome}: anno nel futuro`);
  if (m.inizio > m.fine) errore(`${nome}: inizio (${m.inizio}) dopo fine (${m.fine})`);
  if (m.anno < m.inizio || m.anno > m.fine) errore(`${nome}: anno (${m.anno}) fuori dal periodo ${m.inizio}–${m.fine}`);
  if (!m.gancio) avviso(`${nome}: manca il gancio per la memoria`);
  if (m.riassunto && m.riassunto.length > 700) avviso(`${nome}: riassunto lungo (${m.riassunto.length} caratteri), meglio restare sotto i 700`);
  if (!m.wiki || !m.wiki.it) errore(`${nome}: manca wiki.it (voce di Wikipedia in italiano)`);
  if (m.wiki && m.wiki.q && !/^Q\d+$/.test(m.wiki.q)) errore(`${nome}: wiki.q non è un identificativo Wikidata`);
  for (const d of m.domande || []) if (!d.d || !d.r) errore(`${nome}: domanda senza testo («d») o risposta («r»)`);
  if (m.evento && /^[A-Z]/.test(m.evento) && !/^[A-Z][a-z]+ /.test(m.evento)) avviso(`${nome}: «evento» viene inserito in «In che anno …?», controlla la maiuscola iniziale`);
}

/* ---------- Collegamenti ---------- */
const coppie = new Set();
for (const m of D.mattoni) {
  for (const l of m.link || []) {
    const t = byId[l.a];
    if (!t) { errore(`${m.id}: collegamento verso «${l.a}», che non esiste`); continue; }
    if (l.a === m.id) errore(`${m.id}: collegamento verso se stesso`);
    if (!tipi.has(l.tipo)) errore(`${m.id} → ${l.a}: tipo sconosciuto «${l.tipo}»`);
    if (!l.perche) errore(`${m.id} → ${l.a}: manca il «perche» del collegamento`);
    const k = [m.id, l.a].sort().join('|');
    if (coppie.has(k)) errore(`${m.id} ↔ ${l.a}: collegamento duplicato`);
    coppie.add(k);
    if (l.tipo !== 'confronto' && t.anno < m.anno) errore(`${m.id} (${m.anno}) → ${l.a} (${t.anno}): una causa o un'influenza non può venire dopo il suo effetto`);
  }
}
for (const m of D.mattoni) {
  const n = IMP.mappa.collegamenti(m.id).length;
  if (n === 0) avviso(`${m.id}: nessun collegamento, un mattone portante dovrebbe collegarsi ad altri`);
}

/* ---------- Percorso e punti fissi ---------- */
const visti = new Set();
for (const id of D.percorso) {
  if (!byId[id]) errore(`percorso: «${id}» non esiste`);
  if (visti.has(id)) errore(`percorso: «${id}» compare due volte`);
  visti.add(id);
}
for (const m of D.mattoni) if (!visti.has(m.id)) avviso(`percorso: «${m.id}» non è nel percorso, verrà proposto alla fine`);
const fissi = D.mattoni.filter((m) => m.fisso);
if (fissi.length < 5 || fissi.length > 9) avviso(`ci sono ${fissi.length} punti fissi: ne servono pochi (5–9)`);
D.percorso.slice(0, fissi.length).forEach((id) => {
  if (byId[id] && !byId[id].fisso) avviso(`percorso: «${id}» è tra i primi ma non è un punto fisso`);
});

/* ---------- Regole di attualità ---------- */
for (const m of D.mattoni) {
  for (const r of m.attualita || []) {
    if (!Array.isArray(r.temi) || !r.temi.length) errore(`${m.id}: regola di attualità senza «temi»`);
    if (!r.perche) errore(`${m.id}: regola di attualità senza «perche»`);
    for (const t of [...(r.temi || []), ...(r.anche || [])]) {
      if (t.startsWith('@') && !(D.gruppi && D.gruppi[t.slice(1)])) errore(`${m.id}: gruppo di parole sconosciuto «${t}»`);
      if (/\s$|^\s/.test(t)) errore(`${m.id}: la parola «${t}» ha spazi all'inizio o alla fine`);
    }
  }
}

// Casi di prova: titolo → mattoni attesi (e mattoni che NON devono comparire)
const prove = [
  ['Israeli airstrikes kill 30 people in Gaza City', ['israele-1948'], []],
  ['Russia launches a massive drone attack on Kyiv, Ukraine', ['fine-guerra-fredda'], []],
  ["Dazi, l'UE prepara la risposta agli Stati Uniti", ['crisi-1929', 'unione-europea'], []],
  ['Il centrodestra vince le elezioni regionali', ['rivoluzione-francese'], []],
  ['Il Papa incontra i giovani in piazza San Pietro', ['cristianesimo-impero'], []],
  ['Luiz Inácio Lula da Silva is re-elected President of Brazil', ['indipendenze-latinoamericane'], []],
  ['In the Serbian parliamentary election, the Student List wins a majority', ['fine-guerra-fredda'], []],
  ['Binance confirms that assets worth US$6.3 billion were stolen', ['internet'], []],
  ['Nuovo focolaio di Ebola nella Repubblica Democratica del Congo', ['peste-nera', 'decolonizzazione'], ['spartizione-africa']],
  ['M23 rebels capture a town on the border with Rwanda', ['spartizione-africa'], []],
  ['British actor Patrick Stewart dies at the age of 86', [], null],
  ['Un uomo è stato arrestato ai margini della manifestazione', [], null],
  ['Indiana Jones torna al cinema', [], null],
  ['Iran enriches uranium to 60% purity, says the IAEA', ['rivoluzione-iraniana', 'einstein'], []],
  ['India and Pakistan exchange fire along the Line of Control in Kashmir', ['partizione-india'], []],
  ['Lo sciopero generale blocca i treni', ['marx'], []],
  ["L'intelligenza artificiale e il lavoro: cosa cambia", ['internet'], []],
  ['At least one person is killed as Typhoon Champi swept near Taiwan', [], null, 'Disasters and accidents'],
  ["In golf, Japan's Yuri Yoshida wins her first LPGA Tour title", [], null, 'Sports'],
  ['Heatwave linked to climate change kills dozens in India', ['rivoluzione-industriale'], ['partizione-india'], 'Disasters and accidents'],
  ['The Ethiopian Orthodox Church reports that 60 Christians have been killed', [], ['decolonizzazione']],
  ['The IDF says it killed four Hamas and Palestinian Islamic Jihad members in Gaza', ['israele-1948'], ['islam']],
  ['Jio Platforms raises US$3.2 billion in the largest IPO on the Indian stock market', ['partizione-india'], ['crisi-1929']]
];
for (const [testo, attesi, vietati, categoria] of prove) {
  const trovati = IMP.Notizie.abbina(testo, [], categoria).map((a) => a.mattone.id);
  for (const a of attesi) if (!trovati.includes(a)) errore(`attualità: «${testo}» dovrebbe agganciarsi a ${a} (trovati: ${trovati.join(', ') || 'nessuno'})`);
  if (vietati === null && trovati.length) errore(`attualità: «${testo}» non dovrebbe agganciarsi a nulla (trovati: ${trovati.join(', ')})`);
  for (const v of vietati || []) if (trovati.includes(v)) errore(`attualità: «${testo}» non dovrebbe agganciarsi a ${v}`);
}

// Le notizie in primo piano non hanno categoria: la prendono dalle voci dei giorni sullo stesso articolo.
const primoPiano = (testo, articolo) => ({
  testo, contesto: [], categoria: 'In primo piano', link: [articolo],
  fonti: [{ nome: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(articolo.replace(/ /g, '_')) }]
});
const delGiorno = (testo, contesto, categoria, link) => ({ testo, contesto, categoria, link, fonti: [] });
const notizie = IMP.Notizie.deduciCategorie({
  itn: [
    primoPiano('Explosions at an explosives plant in Barič, Serbia, kill at least 13 people.', '2026 Barič explosions'),
    primoPiano('In the Serbian parliamentary election, the Student List wins a majority.', '2026 Serbian parliamentary election'),
    primoPiano('A ceasefire is signed in the Iran war.', '2026 Iran war'),
    primoPiano('A magnitude 7.1 earthquake strikes Japan.', '2026 Noto earthquake')
  ],
  giorni: [{ data: '2026-12-12', voci: [
    delGiorno('Serbia begins three days of national mourning.', ['2026 Barič explosion'], 'Disasters and accidents', ['Serbia']),
    delGiorno('Police arrest the director of the plant.', ['2026 Barič explosion'], 'Law and crime', ['Serbia']),
    delGiorno('The Student List wins the election in Serbia.', ['2026 Serbian parliamentary election'], 'Politics and elections', ['Serbia']),
    delGiorno('Iranian missiles hit Haifa.', ['Middle Eastern crisis', '2026 Iran war'], 'Armed conflicts and attacks', ['Haifa']),
    delGiorno('A tanker sinks after striking a mine laid during the war.', [], 'Disasters and accidents', ['2026 Iran war']),
    delGiorno('An earthquake strikes the Noto Peninsula in Japan.', [], 'Disasters and accidents', ['2026 Noto earthquake', 'Japan'])
  ] }]
});
[[], ['fine-guerra-fredda'], ['rivoluzione-iraniana'], []].forEach((attesi, i) => {
  const v = notizie.itn[i];
  const trovati = IMP.Notizie.abbinaVoce(v).map((a) => a.mattone.id);
  if (attesi.length ? !attesi.every((a) => trovati.includes(a)) : trovati.length) {
    errore(`attualità: in primo piano, «${v.testo}» dovrebbe agganciarsi a ${attesi.join(', ') || 'nulla'} (trovati: ${trovati.join(', ') || 'nessuno'})`);
  }
});

/* ---------- Generazione delle domande ---------- */
const tipiQuando = ['secolo', 'anno', 'primaDopo', 'ordina'];
const tipiPerche = ['perche', 'collegamento', 'domanda'];
const doppiPunti = new Set();
for (const scenario of ['vuoto', 'avanzato']) {
  if (scenario === 'avanzato') D.percorso.slice(0, 20).forEach((id) => IMP.SRS.impara(id));
  for (const m of D.mattoni) {
    for (let giro = 0; giro < 6; giro++) {
      for (const [faccia, preferenze] of [['quando', tipiQuando], ['perche', tipiPerche]]) {
        for (const pref of [undefined, ...preferenze]) {
          let q;
          try {
            q = IMP.Quiz.genera(m.id, faccia, pref);
          } catch (e) {
            errore(`domande: ${m.id}/${faccia}/${pref || 'casuale'} genera un errore: ${e.message}`);
            continue;
          }
          if (!q.testo) errore(`domande: ${m.id}/${faccia}/${pref}: testo vuoto`);
          // «… a.C..»: un'abbreviazione a fine frase porta già il suo punto
          const doppio = [q.testo, q.spiegazione, q.risposta].filter(Boolean).join(' ').replace(/<[^>]*>/g, ' ').match(/.{0,30}(?<!\.)\.\.(?!\.)/);
          if (doppio && !doppiPunti.has(doppio[0])) {
            doppiPunti.add(doppio[0]);
            errore(`domande: ${m.id}/${pref || 'casuale'}: due punti di fila («${doppio[0]}»)`);
          }
          if (q.tipo === 'scelta') {
            const giuste = q.opzioni.filter((o) => o.giusta).length;
            const etichette = new Set(q.opzioni.map((o) => o.etichetta));
            if (giuste !== 1) errore(`domande: ${m.id}/${pref}: ${giuste} risposte giuste invece di 1`);
            if (etichette.size !== q.opzioni.length) errore(`domande: ${m.id}/${pref}: opzioni duplicate (${[...etichette].join(' | ')})`);
            if (q.opzioni.length < 2) errore(`domande: ${m.id}/${pref}: meno di due opzioni`);
          } else if (q.tipo === 'ordina') {
            const anni = q.ordine.map((id) => byId[id].anno);
            if (new Set(anni).size !== anni.length) errore(`domande: ${m.id}/ordina: due eventi con lo stesso anno`);
          }
        }
      }
    }
  }
}

/* ---------- Progressi: esportare e importare ---------- */
IMP.SRS.voto('scrittura', 'quando', 2);
IMP.SRS.voto('scrittura', 'perche', 0);
IMP.SRS.voto('augusto', 'quando', 3);
IMP.Notizie.aggiungiMia({ titolo: 'Titolo di prova', mattone: 'scrittura', nota: 'Nota', url: 'https://example.org/' });
IMP.Store.get().impostazioni.nuoviAlGiorno = 5;
IMP.Store.get().cantiere.record = 7;
const esportato = IMP.Store.esporta();
IMP.Store.importa(esportato);
if (IMP.Store.esporta() !== esportato) errore('progressi: esportarli e reimportarli li cambia');

// Un file manomesso: passa solo ciò che ha la forma giusta, e i numeri restano numeri.
IMP.Store.importa('{"carte":{"scrittura:quando":{"scad":"2026-01-10","int":"7","fac":99,"rip":-3,"err":null,"ult":5},' +
  '"augusto:quando":{"scad":20260110},"__proto__":{"scad":"2026-01-10"}},' +
  '"appresi":{"scrittura":"2026-01-02","augusto":"<img src=x onerror=alert(1)>"},' +
  '"giorni":{"2026-01-03":{"nuovi":"<img src=x onerror=alert(1)>","risposte":4,"giuste":3},"ieri":{"nuovi":1}},' +
  '"impostazioni":{"nuoviAlGiorno":"tanti","altro":"<script>"},"cantiere":{"record":"<img src=x onerror=alert(1)>"},' +
  '"mieNotizie":[{"titolo":"Titolo","mattone":"scrittura","data":7},"non una notizia",{"titolo":"senza mattone"}]}');
const importato = IMP.Store.get();
const ripuliti = {
  carte: { 'scrittura:quando': { scad: '2026-01-10', int: 0, fac: 10, rip: 0, err: 0, ult: '2026-01-10' } },
  appresi: { scrittura: '2026-01-02' },
  giorni: { '2026-01-03': { nuovi: 0, risposte: 4, giuste: 3 } },
  impostazioni: { nuoviAlGiorno: 3 },
  cantiere: { record: 0 }
};
for (const [campo, atteso] of Object.entries(ripuliti)) {
  if (JSON.stringify(importato[campo]) !== JSON.stringify(atteso)) errore(`progressi: da un file manomesso passa «${campo}» = ${JSON.stringify(importato[campo])}`);
}
if (importato.mieNotizie.length !== 1 || importato.mieNotizie[0].data !== IMP.U.oggi()) errore('progressi: le notizie di un file manomesso non vengono ripulite');
for (const sbagliato of ['', 'ciao', '[]', '{"carte":null}']) {
  try {
    IMP.Store.importa(sbagliato);
    errore(`progressi: «${sbagliato}» non è un salvataggio, ma viene importato`);
  } catch (e) { /* giusto così */ }
}
IMP.Store.azzera();

/* ---------- Il cantiere ---------- */
{
  const C = IMP.Cantiere;
  // muro, mattone da posare, posto (0 = prima di tutti), giusto?
  const posti = [
    [['caduta-roma', 'colombo-1492'], 'carlo-magno', 1, true],
    [['caduta-roma', 'colombo-1492'], 'carlo-magno', 0, false],
    [['caduta-roma', 'colombo-1492'], 'carlo-magno', 2, false],
    [['onu-1945', 'israele-1948'], 'repubblica-italiana', 1, true],
    [['onu-1945', 'israele-1948'], 'repubblica-italiana', 2, false],
    [['dante'], 'impero-mali', 0, false],
    // Stesso anno: va bene da tutte e due le parti.
    [['guerra-fredda'], 'rivoluzione-cinese', 0, true],
    [['guerra-fredda'], 'rivoluzione-cinese', 1, true],
    // Data approssimativa e vicino stretto: va bene da tutte e due le parti, ma non oltre un vicino lontano.
    [['costantinopoli'], 'stampa', 0, true],
    [['colombo-1492', 'riforma-protestante'], 'rinascimento', 0, true],
    [['costantinopoli', 'colombo-1492'], 'rinascimento', 0, false]
  ];
  for (const [muro, id, posto, atteso] of posti) {
    if (C.postoGiusto(muro.map((x) => byId[x]), byId[id], posto) !== atteso) {
      errore(`cantiere: ${id} nel posto ${posto} di [${muro.join(', ')}] dovrebbe essere ${atteso ? 'giusto' : 'sbagliato'}`);
    }
  }

  // Una partita con 12 mattoni studiati, tre dei quali da ripassare, giocata senza errori.
  D.percorso.slice(0, 12).forEach((id) => IMP.SRS.impara(id));
  const oggi = IMP.U.oggi();
  const dovuti = ['prima-guerra-mondiale', 'islam', 'atene-democrazia'];
  for (const id of dovuti) IMP.Store.get().carte[id + ':quando'].scad = oggi;
  const altreScadenze = () => Object.entries(IMP.Store.get().carte).filter(([k]) => !dovuti.includes(k.split(':')[0])).map(([k, c]) => k + c.scad).join();
  const prima = altreScadenze();
  const inOrdine = (muro) => muro.every((m, i) => i === 0 || muro[i - 1].anno <= m.anno);
  const partita = C.nuova(false);
  if (partita.tutti || partita.muro.length !== 1 || !partita.muro[0].fisso || partita.mazzo.length !== 11) errore('cantiere: la partita non parte da un punto fisso con gli altri 11 mattoni studiati nel mazzo');
  if (partita.mazzo.slice(2, 5).map((m) => m.id).sort().join() !== [...dovuti].sort().join()) errore('cantiere: i mattoni da ripassare non arrivano subito dopo i primi due');
  while (!C.finita(partita)) {
    const m = partita.mazzo[0];
    const posto = partita.muro.findIndex((o) => o.anno > m.anno);
    if (!C.posa(partita, posto < 0 ? partita.muro.length : posto).giusto) errore(`cantiere: ${m.id}, posato al suo posto, risulta sbagliato`);
  }
  if (partita.posati !== 11 || partita.vite !== C.VITE || partita.muro.length !== 12 || !inOrdine(partita.muro)) errore('cantiere: una partita senza errori non finisce con tutti i mattoni sul muro, in ordine');
  if (partita.ripassati !== 3 || dovuti.some((id) => IMP.SRS.carta(id, 'quando').scad <= oggi)) errore('cantiere: i mattoni da ripassare, una volta posati, non risultano ripassati');
  if (altreScadenze() !== prima) errore('cantiere: la partita sposta le scadenze di mattoni che non erano da ripassare');
  const giorno = IMP.Store.giorno(oggi);
  if (giorno.risposte !== 11 || giorno.giuste !== 11) errore(`cantiere: 11 mattoni posati dovrebbero contare come 11 risposte giuste di oggi (sono ${giorno.giuste} su ${giorno.risposte})`);
  if (IMP.Store.get().cantiere.record !== 11) errore('cantiere: il record non viene salvato');

  // Tre errori chiudono il cantiere; anche i mattoni sbagliati finiscono al loro posto.
  const persa = C.nuova(false);
  while (!C.finita(persa)) {
    const posto = [...persa.muro.keys(), persa.muro.length].find((i) => !C.postoGiusto(persa.muro, persa.mazzo[0], i));
    C.posa(persa, posto);
  }
  if (persa.vite !== 0 || persa.posati !== 0 || persa.sbagliati.length !== 3 || persa.muro.length !== 4 || !inOrdine(persa.muro)) errore('cantiere: tre errori non chiudono la partita come dovrebbero');
  if (IMP.Store.get().cantiere.record !== 11) errore('cantiere: una partita peggiore cambia il record');

  // Con pochi mattoni studiati si gioca con tutti.
  IMP.Store.azzera();
  D.percorso.slice(0, 5).forEach((id) => IMP.SRS.impara(id));
  const libera = C.nuova(false);
  if (!libera.tutti || libera.mazzo.length !== D.mattoni.length - 1) errore('cantiere: con pochi mattoni studiati la partita dovrebbe usare tutti i mattoni');
  if (C.grado(0) !== 'Manovale' || C.grado(D.mattoni.length - 1) !== 'Brunelleschi') errore('cantiere: i gradi non vanno da Manovale a Brunelleschi');
  IMP.Store.azzera();
}

{
  const catene = IMP.mappa.catene();
  const esempio = catene.find(({ inizio, fine }) => inizio.id === 'rivoluzione-scientifica' && fine.id === 'rivoluzione-francese');
  if (esempio?.centro.id !== 'illuminismo') errore('mattone mancante: manca la catena che passa per l’Illuminismo');
  const uscenti = (mattone) => (mattone.link || []).filter((link) => link.tipo !== 'confronto');
  const estremi = new Set();
  for (const catena of catene) {
    const { inizio, centro, fine } = catena;
    const nome = `mattone mancante: ${inizio.id} → ${fine.id}`;
    const primi = uscenti(inizio);
    const intermedi = primi.filter((link) => byId[link.a] && uscenti(byId[link.a]).some((altro) => altro.a === fine.id));
    if (estremi.has(nome) || primi.some((link) => link.a === fine.id) || intermedi.length !== 1 || intermedi[0].a !== centro.id) {
      errore(`${nome}: catena duplicata, diretta o senza una soluzione univoca`);
    }
    estremi.add(nome);
    const domanda = IMP.Quiz.mancante(catena);
    const titoli = new Set(domanda.opzioni.map((opzione) => opzione.etichetta));
    const giuste = domanda.opzioni.filter((opzione) => opzione.giusta);
    if (domanda.opzioni.length !== 3 || titoli.size !== 3 || titoli.has(inizio.titolo) || titoli.has(fine.titolo) ||
        giuste.length !== 1 || giuste[0].etichetta !== centro.titolo) errore(`${nome}: opzioni non valide`);
    for (const link of [catena.primo, catena.secondo]) {
      if (!domanda.spiegazione.includes(IMP.U.esc(link.perche))) errore(`${nome}: manca la spiegazione di un passaggio`);
    }
  }

  const libera = IMP.Quiz.mazzoMancante();
  if (libera.length !== 5 || new Set(libera.map((catena) => catena.centro.id)).size !== 5) errore('mattone mancante: servono cinque soluzioni diverse anche senza mattoni studiati');
  const oggi = IMP.U.oggi();
  IMP.SRS.impara('illuminismo');
  const quando = IMP.SRS.carta('illuminismo', 'quando');
  const perche = IMP.SRS.carta('illuminismo', 'perche');
  quando.scad = perche.scad = oggi;
  const mazzo = IMP.Quiz.mazzoMancante();
  if (mazzo[0]?.centro.id !== 'illuminismo') errore('mattone mancante: manca la precedenza al «perché» da ripassare');
  const ripassi = mazzo.filter((catena, indice) => IMP.SRS.rispostaGioco(catena.centro.id, 'perche', indice !== 0));
  const giorno = IMP.Store.giorno(oggi);
  if (ripassi.length !== 1 || perche.err !== 1 || perche.scad !== IMP.U.piuGiorni(oggi, 1) || quando.scad !== oggi ||
      Object.keys(IMP.Store.get().carte).length !== 2) errore('mattone mancante: solo il «perché» dovuto deve cambiare');
  if (giorno.risposte !== 5 || giorno.giuste !== 4) errore('mattone mancante: conteggio delle risposte errato');
  IMP.Store.azzera();
}

{
  const { Store, SRS, Sincronizza } = IMP;
  const archivio = new Map();
  const firestore = {
    doc: (db, raccolta, uid) => `${raccolta}/${uid}`,
    runTransaction: (db, azione) => azione({
      get: async (id) => ({ exists: () => db.has(id), data: () => db.get(id) }),
      set: (id, dati) => db.set(id, dati)
    })
  };
  async function sincronizza(scelta) {
    const scambio = await Sincronizza.scambia(firestore, archivio, 'prova', scelta);
    if (scambio.risultato !== null) Store.allinea(scambio.risultato, scambio.risultato);
    return scambio;
  }
  SRS.impara('scrittura');
  IMP.Notizie.aggiungiMia({ titolo: 'Prova', mattone: 'scrittura', nota: 'Personale' });
  Store.get().impostazioni.consiglioHomeVisto = true;
  Store.salva();
  const ospite = Store.esporta();
  const dati = Store.perAccount();
  Store.carica('desktop');
  await sincronizza();
  if (archivio.size || Store.perAccount() !== Store.vuoto()) errore('account: i dati dell’ospite passano al profilo senza conferma');
  Store.importa(dati);
  await sincronizza();
  Store.carica('telefono');
  await sincronizza();
  if (Store.perAccount() !== dati || Store.get().impostazioni.consiglioHomeVisto || Store.esporta().includes('sincronizzato')) {
    errore('account: dati mancanti, preferenze locali trasferite o backup duplicato');
  }
  SRS.impara('augusto');
  SRS.voto('scrittura', 'quando', 2);
  Store.get().cantiere.record = 8;
  Store.salva();
  Store.carica('desktop');
  SRS.impara('illuminismo');
  SRS.voto('scrittura', 'perche', 0);
  await sincronizza();
  Store.carica('telefono');
  if (Store.ultimaCopia() !== dati || !SRS.appreso('augusto')) errore('account: alla riapertura manca il lavoro offline');
  await sincronizza();
  const riuniti = Store.perAccount();
  Store.carica('desktop');
  await sincronizza();
  await sincronizza();
  const giorno = Store.giorno(IMP.U.oggi());
  if (Store.perAccount() !== riuniti || !SRS.appreso('augusto') || !SRS.appreso('illuminismo') || Store.get().cantiere.record !== 8 ||
      giorno.nuovi !== 3 || giorno.risposte !== 2 || giorno.giuste !== 1 || SRS.carta('scrittura', 'perche').err !== 1) {
    errore('account: il lavoro dei due dispositivi viene perso o contato più volte');
  }
  SRS.voto('scrittura', 'quando', 0);
  await sincronizza();
  const sulServer = Store.perAccount();
  Store.carica('telefono');
  SRS.voto('scrittura', 'quando', 3);
  const conflitto = await sincronizza();
  if (conflitto.risultato !== null || archivio.get('progressi/prova')?.progressi !== sulServer) errore('account: conflitto sovrascritto');
  await sincronizza({ ...conflitto, usaLocale: false });
  if (Store.perAccount() !== sulServer) errore('account: la scelta della copia online non viene rispettata');
  Store.rimuoviProfilo();
  Store.carica('telefono');
  if (Store.perAccount() !== Store.vuoto() || Store.ultimaCopia() !== null) errore('account: profilo ancora presente dopo l’uscita');
  Store.carica();
  if (Store.esporta() !== ospite) errore('account: l’ospite ha perso i progressi');
  Store.azzera();
}

{
  const eventi = {}, timer = new Map(), popup = [];
  const ascolta = (nome, funzione) => { eventi[nome] = funzione; };
  const browser = {
    IMP: { ui: {}, firebaseConfig: { apiKey: 'demo', projectId: 'prova', authDomain: 'example.org', appId: 'demo' } },
    location: { protocol: 'https:', hostname: 'example.org' }, navigator: { onLine: true },
    document: { hidden: false, addEventListener: ascolta, querySelector: () => null }, addEventListener: ascolta,
    localStorage: ctx.localStorage,
    setTimeout: (funzione, ms) => { timer.set(ms, funzione); return ms; },
    clearTimeout: (id) => timer.delete(id)
  };
  browser.window = browser;
  for (const file of ['js/store.js', 'js/sincronizza.js', 'js/account.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(radice, file), 'utf8'), browser, { filename: file });
  }
  browser.IMP.app = { ridisegna() {} };
  const auth = { currentUser: null };
  let primaDiAccedere, sessione;
  const sdk = {
    initializeApp: () => ({}), getFirestore: () => ({}), getAuth: () => auth,
    beforeAuthStateChanged: (auth, controlla) => { primaDiAccedere = controlla; },
    onAuthStateChanged: (auth, avvisa) => { sessione = avvisa; avvisa(null); },
    GoogleAuthProvider: class { setCustomParameters() {} },
    signInWithPopup: () => new Promise((risolvi, rifiuta) => popup.push({ risolvi, rifiuta }))
  };
  const { Account, Store } = browser.IMP;
  Account.avvia();
  Store.get().cantiere.record = 8;
  const ospite = Store.esporta();
  await Account.prepara(() => sdk);
  const primo = Account.accedi();
  if (!Account.stato().attendeGoogle) errore('accesso: manca la possibilità di annullare');
  Account.annullaAccesso();
  await primo;
  if (Account.stato().occupato || timer.size) errore('accesso: annullamento bloccato');
  try {
    primaDiAccedere({ uid: 'annullato' });
    errore('accesso: conferma tardiva accettata dopo Annulla');
  } catch (problema) {
    if (problema.message !== 'Accesso annullato.') throw problema;
  }
  const secondo = Account.accedi();
  popup[0].rifiuta({ code: 'auth/popup-blocked' });
  browser.document.hidden = true;
  eventi.visibilitychange();
  if (timer.has(5000)) errore('accesso: controllo di rientro anche in background');
  browser.document.hidden = false;
  eventi.visibilitychange();
  if (!Account.stato().occupato) errore('accesso: attesa interrotta prima della conferma di Google');
  timer.get(5000)();
  await secondo;
  if (Account.stato().occupato || Account.stato().errore || timer.size) errore('accesso: rientro senza risposta bloccato');
  const terzo = Account.accedi();
  timer.get(120000)();
  await terzo;
  if (Account.stato().occupato || timer.size || Store.esporta() !== ospite) errore('accesso: attesa infinita o ospite cambiato');
  const ultimo = Account.accedi();
  eventi.focus();
  primaDiAccedere({ uid: 'scelto' });
  popup[3].risolvi();
  await ultimo;
  if (Account.stato().attendeGoogle || timer.size || Account.stato().errore) errore('accesso: nuovo tentativo non completato');

  const profilo = { uid: 'stesso-profilo', email: 'prova@example.org', emailVerified: true, providerData: [{ providerId: 'google.com' }] };
  const nuovo = { uid: 'altro-profilo', email: 'nuovo@example.org', emailVerified: false, providerData: [{ providerId: 'password' }] };
  const letture = [];
  let verifiche = 0, aggiornato = false;
  const entra = async (utente) => {
    primaDiAccedere(utente);
    auth.currentUser = utente;
    sessione(utente);
    await new Promise(setImmediate);
  };
  Object.assign(sdk, {
    doc: (db, raccolta, uid) => `${raccolta}/${uid}`,
    runTransaction: (db, esegui) => esegui({ get: async (chiave) => {
      letture.push(chiave);
      return { exists: () => false };
    } }),
    updatePassword: async (utente, password) => {
      if (utente !== profilo || !password) errore('account: password impostata sul profilo sbagliato');
      utente.providerData.push({ providerId: 'password' });
    },
    signOut: () => entra(null),
    signInWithEmailAndPassword: (auth, email) => entra(email === profilo.email ? profilo : nuovo),
    createUserWithEmailAndPassword: async () => { await entra(nuovo); return { user: nuovo }; },
    sendEmailVerification: async (utente) => { if (utente === nuovo) verifiche++; },
    reload: async () => {},
    sendPasswordResetEmail: async () => { throw { code: 'auth/user-not-found' }; }
  });
  await entra(profilo);
  if (!Account.stato().puoImpostarePassword) errore('account: manca Imposta password per Google');
  await Account.impostaPassword('solo-per-la-prova');
  if (!Account.stato().passwordCollegata || Account.stato().puoImpostarePassword) errore('account: password non collegata');
  await Account.esci();
  await Account.accediEmail(profilo.email, 'solo-per-la-prova');
  if (letture.join() !== 'progressi/stesso-profilo,progressi/stesso-profilo') errore('account: Google ed email non usano gli stessi progressi');
  await Account.esci();
  await Account.registra(nuovo.email, 'solo-per-la-prova');
  await Account.reinviaVerifica();
  await Account.verificaEmail();
  if (verifiche !== 2 || !Account.stato().verificaEmail || Account.stato().connesso || letture.length !== 2) {
    errore('account: la sincronizzazione deve attendere la verifica dell’email');
  }
  nuovo.getIdToken = async (forza) => { aggiornato = forza; };
  nuovo.emailVerified = true;
  await Account.verificaEmail();
  await new Promise(setImmediate);
  if (!aggiornato || !Account.stato().connesso || letture.at(-1) !== 'progressi/altro-profilo') errore('account: manca la sincronizzazione dopo la verifica');
  await Account.esci();
  await Account.recuperaPassword('assente@example.org');
  if (!Account.stato().avviso || JSON.stringify(memoria).includes('solo-per-la-prova')) errore('account: recupero non neutro o password salvata');
}

/* ---------- Wikipedia (facoltativo) ---------- */
async function controllaWiki() {
  async function interroga(lingua, titoli, conQ) {
    const esito = {};
    for (let i = 0; i < titoli.length; i += 50) {
      const lotto = titoli.slice(i, i + 50);
      const url = `https://${lingua}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1` +
        (conQ ? '&prop=pageprops&ppprop=wikibase_item' : '') + '&titles=' + encodeURIComponent(lotto.join('|'));
      const r = await fetch(url, { headers: { 'User-Agent': 'impalcatura-verifica/1.0 (progetto open source)' } });
      const j = await r.json();
      const mappa = {};
      for (const n of j.query.normalized || []) mappa[n.to] = n.from;
      const rinvii = {};
      for (const rd of j.query.redirects || []) rinvii[rd.to] = rinvii[rd.to] || rd.from;
      for (const p of j.query.pages) {
        let orig = p.title;
        if (rinvii[orig]) orig = rinvii[orig];
        if (mappa[orig]) orig = mappa[orig];
        esito[orig] = { manca: !!p.missing, titolo: p.title, rinvio: !!rinvii[p.title], q: p.pageprops && p.pageprops.wikibase_item };
      }
    }
    return esito;
  }
  const it = new Set(), en = new Set();
  for (const m of D.mattoni) {
    it.add(m.wiki.it);
    (m.fonti || []).forEach((f) => it.add(f));
    if (m.wiki.en) en.add(m.wiki.en);
  }
  const rIt = await interroga('it', [...it], true);
  const rEn = await interroga('en', [...en], false);
  for (const m of D.mattoni) {
    const p = rIt[m.wiki.it];
    if (!p || p.manca) errore(`${m.id}: la voce it.wikipedia «${m.wiki.it}» non esiste`);
    else {
      if (p.rinvio) avviso(`${m.id}: «${m.wiki.it}» è un rinvio a «${p.titolo}»`);
      if (m.wiki.q && p.q && p.q !== m.wiki.q) errore(`${m.id}: wiki.q è ${m.wiki.q} ma la voce italiana corrisponde a ${p.q}`);
    }
    for (const f of m.fonti || []) {
      const pf = rIt[f];
      if (!pf || pf.manca) errore(`${m.id}: la fonte it.wikipedia «${f}» non esiste`);
      else if (pf.rinvio) avviso(`${m.id}: la fonte «${f}» è un rinvio a «${pf.titolo}»`);
    }
    if (m.wiki.en) {
      const pe = rEn[m.wiki.en];
      if (!pe || pe.manca) errore(`${m.id}: la voce en.wikipedia «${m.wiki.en}» non esiste`);
      else if (pe.rinvio) avviso(`${m.id}: «${m.wiki.en}» (en) è un rinvio a «${pe.titolo}»`);
    }
  }
}

if (process.argv.includes('--online')) {
  try {
    await controllaWiki();
  } catch (e) {
    errore('controllo di Wikipedia non riuscito: ' + e.message);
  }
}

/* ---------- Esito ---------- */
const n = D.mattoni.length;
const perCorsia = {};
for (const m of D.mattoni) perCorsia[m.corsia] = (perCorsia[m.corsia] || 0) + 1;
const nonEuropei = D.mattoni.filter((m) => !['europa', 'idee', 'mondo'].includes(m.corsia)).length;
console.log(`Mattoni: ${n} · collegamenti: ${coppie.size} · punti fissi: ${fissi.length} · regole di attualità: ${D.mattoni.reduce((s, m) => s + (m.attualita || []).length, 0)}`);
console.log('Per area: ' + Object.entries(perCorsia).map(([k, v]) => `${k} ${v}`).join(', ') + ` · fuori dall'Europa: ${nonEuropei} (${Math.round(nonEuropei / n * 100)}%)`);
for (const a of avvisi) console.log('  avviso: ' + a);
for (const e of errori) console.log('  ERRORE: ' + e);
console.log(errori.length ? `\n${errori.length} errori.` : '\nNessun errore.');
process.exit(errori.length ? 1 : 0);
