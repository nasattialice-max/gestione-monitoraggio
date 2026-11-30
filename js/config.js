// =====================================================================
//  CONFIGURAZIONE — l'unico file che devi modificare
// =====================================================================

// 1) Incolla qui la configurazione del tuo progetto Firebase
//    (Console Firebase → Impostazioni progetto → Le tue app → Config).
//    Se lasci null l'app parte in MODALITÀ PROVA: i dati restano solo
//    nel browser di quel dispositivo (utile per provarla, NON per la squadra).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCGE7KU1lyuGx0VYYFUWUHMAQuEGmkGjtU",
  authDomain: "volley-mozzo.firebaseapp.com",
  projectId: "volley-mozzo",
  storageBucket: "volley-mozzo.firebasestorage.app",
  messagingSenderId: "773594497969",
  appId: "1:773594497969:web:bf7e84fa017a545e2ff390"
};
/* Esempio:
export const FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "volley-mozzo.firebaseapp.com",
  projectId: "volley-mozzo",
  storageBucket: "volley-mozzo.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef"
};
*/

export const TEAM_NAME = "Volley Mozzo";

// 2) Amministratore: la tua email. Vede e modifica tutto, gestisce rosa, test e staff.
//    Gli altri allenatori li aggiungi dall'app (Giocatrici → Staff): vedono tutto,
//    modificano solo il calendario e possono scrivere note sulle giocatrici.
//    Le stesse email vanno in firestore.rules.
export const ADMIN_EMAILS = ["nasattialice@gmail.com"];

// Cosa vedono gli allenatori (non amministratori)
export const COACH_ACCESS = {
  dashboard: true,     // report del mattino e allarmi
  profili: true,       // profilo delle giocatrici (benessere, carico, VBT, salti)
  ciclo: true          // fase del ciclo e scheda Ciclo
};

// Tipi di appuntamento del calendario (nome: colore)
export const EVENT_TYPES = {
  "Partita campionato": "#ef4444",
  "Torneo": "#f97316",
  "Amichevole": "#ec4899",
  "Test": "#eab308",
  "Palestra": "#22c55e",
  "Altro": "#64748b"
};

// Stato della giocatrice (scheda anagrafica)
export const ATHLETE_STATUS = { "Disponibile": "ok", "In recupero": "mid", "Infortunata": "high" };

// Partite: minuti stimati per set, per calcolare il carico (RPE × minuti)
export const MIN_PER_SET = 25;

// Velocità minima (MVT) di default per stimare l'1RM nello squat (m/s).
// Si può cambiare per singola giocatrice nella sua scheda.
export const DEFAULT_MVT = 0.30;

// Velocità obiettivo per i carichi di allenamento nel profilo squat
export const TARGET_VELOCITIES = [{ v: 0.7, label: "Obiettivo velocità" }, { v: 0.5, label: "Obiettivo forza" }];

// Soglie degli allarmi in dashboard
export const ALERTS = {
  hooperAbs: 20,        // Hooper totale ≥ 20 → allarme
  hooperItem: 6,        // singola voce Hooper ≥ 6 → allarme
  hooperZ: 1.0,         // Hooper sopra media personale + 1 DS (servono ≥7 giorni)
  sleepHoursMin: 6,     // ore di sonno < 6 → allarme
  painMin: 4,           // dolore ≥ 4/10 → allarme
  acwrHigh: 1.5,        // rapporto carico acuto/cronico
  acwrLow: 0.8,
  velDropPct: 10,       // calo velocità squat ≥ 10% allo stesso carico
  cmjDropPct: 7         // CMJ ≥ 7% sotto la media delle ultime 6 sessioni
};

// =====================================================================
//  QUESTIONARI DELLE GIOCATRICI
//  Puoi cambiare testi, aggiungere o togliere domande.
//  ATTENZIONE: le "key" usate nei calcoli non vanno rinominate:
//   mattina:   sonno, fatica, stress, doms (Hooper), domsZone, oreSonno, ciclo
//   pallavolo: tipo, rpe, durata, set, dolore, doloreInt
//   palestra:  sets, cmjAltezza, cmjRsi, cmjPower, rpe, durata
//  Tipi: scale | rpe | number | yesno | choice | multi | text | sets | section | hidden
//  showIf: { key, equals } oppure { key, gte: 3 } oppure { key, in: [...] }
// =====================================================================
const hooperLabels = (best, worst) => ({ 1: best, 4: "Normale", 7: worst });
const MATCH_TYPES = ["Partita campionato", "Torneo", "Amichevole"];

export const QUESTIONNAIRES = {
  mattina: {
    title: "Mattina",
    icon: "☀️",
    subtitle: "Appena sveglia, prima di colazione",
    fields: [
      { key: "sonno", label: "Qualità del sonno", type: "scale", min: 1, max: 7,
        labels: hooperLabels("Ottima", "Pessima"), required: true },
      { key: "oreSonno", label: "Quante ore hai dormito?", type: "number",
        min: 0, max: 14, step: 0.5, unit: "ore", required: true },
      { key: "fatica", label: "Fatica", type: "scale", min: 1, max: 7,
        labels: hooperLabels("Nessuna", "Estrema"), required: true },
      { key: "stress", label: "Stress", type: "scale", min: 1, max: 7,
        labels: hooperLabels("Nessuno", "Altissimo"), required: true },
      { key: "doms", label: "Indolenzimento muscolare (DOMS)", type: "scale", min: 1, max: 7,
        labels: hooperLabels("Nessuno", "Fortissimo"), required: true },
      { key: "domsZone", label: "Dove senti indolenzimento o dolore?", type: "multi", required: true,
        options: ["Polpacci", "Quadricipiti", "Femorali", "Glutei", "Adduttori", "Schiena",
                  "Spalle", "Braccia", "Ginocchia", "Caviglie", "Altro"],
        showIf: { key: "doms", gte: 3 } },
      { key: "domsNote", label: "Descrivi meglio (facoltativo)", type: "text", showIf: { key: "doms", gte: 3 } },
      { key: "ciclo", label: "Hai il ciclo oggi?", type: "yesno", required: true },
      { key: "flusso", label: "Flusso", type: "choice",
        options: ["Leggero", "Normale", "Abbondante"], showIf: { key: "ciclo", equals: true } },
      { key: "sintomi", label: "Sintomi", type: "multi",
        options: ["Crampi", "Mal di testa", "Gonfiore", "Stanchezza", "Mal di schiena", "Umore basso"],
        showIf: { key: "ciclo", equals: true } },
      { key: "note", label: "Note (facoltative)", type: "text" }
    ]
  },
  pallavolo: {
    title: "Dopo pallavolo",
    icon: "🏐",
    subtitle: "Entro 30 minuti dalla fine dell'allenamento o della partita",
    fields: [
      { key: "tipo", label: "Che cosa hai fatto?", type: "choice",
        options: ["Allenamento", ...MATCH_TYPES], required: true },
      { key: "rpe", label: "Quanto è stato duro? (RPE)", type: "rpe", required: true },
      { key: "durata", label: "Durata effettiva", type: "number", min: 0, max: 300, step: 5,
        unit: "min", required: true, showIf: { key: "tipo", equals: "Allenamento" } },
      { key: "set", label: "Set giocati (in campo)", type: "number", min: 0, max: 30, step: 1,
        unit: "set", required: true, showIf: { key: "tipo", in: MATCH_TYPES } },
      { key: "dolore", label: "Hai dolore da qualche parte?", type: "yesno", required: true },
      { key: "doloreZona", label: "Dove?", type: "multi",
        options: ["Spalla dx", "Spalla sx", "Schiena", "Anca", "Ginocchio dx", "Ginocchio sx",
                  "Caviglia dx", "Caviglia sx", "Altro"], showIf: { key: "dolore", equals: true } },
      { key: "doloreInt", label: "Intensità del dolore (0-10)", type: "number", min: 0, max: 10,
        step: 1, showIf: { key: "dolore", equals: true } },
      { key: "note", label: "Note (facoltative)", type: "text" }
    ]
  },
  palestra: {
    title: "Dopo palestra",
    icon: "🏋️",
    subtitle: "Back squat (carico e velocità) e CMJ",
    fields: [
      { key: "esercizio", type: "hidden", default: "Back squat" },
      { key: "s1", label: "🏋️ Back squat", type: "section", text: "Per ogni serie: carico e velocità media della ripetizione migliore" },
      { key: "sets", label: "Serie (carico + velocità)", type: "sets", required: true },
      { key: "s2", label: "🦘 CMJ", type: "section", text: "Il salto migliore (se oggi l'hai fatto)" },
      { key: "cmjAltezza", label: "Altezza", type: "number", min: 5, max: 80, step: 0.1, unit: "cm" },
      { key: "cmjRsi", label: "RSI modificato", type: "number", min: 0, max: 2, step: 0.01, unit: "m/s" },
      { key: "cmjPower", label: "Peak power", type: "number", min: 0, max: 8000, step: 1, unit: "W" },
      { key: "s3", label: "Seduta", type: "section" },
      { key: "rpe", label: "Quanto è stata dura la seduta? (RPE)", type: "rpe", required: true },
      { key: "durata", label: "Durata seduta", type: "number", min: 0, max: 240, step: 5,
        unit: "min", required: true },
      { key: "note", label: "Note (facoltative)", type: "text" }
    ]
  }
};

export const RPE_LABELS = {
  0: "Riposo", 1: "Molto, molto facile", 2: "Facile", 3: "Moderato", 4: "Un po' duro",
  5: "Duro", 6: "Duro+", 7: "Molto duro", 8: "Molto duro+", 9: "Quasi massimale", 10: "Massimale"
};
