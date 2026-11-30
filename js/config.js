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

// 2) Amministratore: la tua email. Vede e modifica tutto, gestisce rosa e staff.
//    Gli altri allenatori li aggiungi dall'app (Rosa → Staff): vedono dashboard e
//    calendario e possono inserire gli appuntamenti. Le stesse email vanno in firestore.rules.
export const ADMIN_EMAILS = ["nasattialice@gmail.com"];

// Cosa vedono gli allenatori (non amministratori)
export const COACH_ACCESS = {
  dashboard: true,     // report del mattino e allarmi
  profili: true,       // profilo delle giocatrici (benessere, carico, VBT, salti)
  ciclo: false         // fase del ciclo e scheda Ciclo
};

// Tipi di appuntamento del calendario
export const EVENT_TYPES = {
  "Allenamento": "#0ea5e9",
  "Palestra": "#22c55e",
  "Partita": "#ef4444",
  "Test": "#eab308",
  "Riunione": "#a855f7",
  "Altro": "#64748b"
};

// Velocità minima (MVT) di default per stimare l'1RM nello squat (m/s).
// Si può cambiare per singola giocatrice nella sua scheda.
export const DEFAULT_MVT = 0.30;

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
//   mattina:   sonno, fatica, stress, doms (Hooper), oreSonno, ciclo
//   pallavolo: rpe, durata, dolore, doloreInt
//   palestra:  sets, rpe, durata
//  Tipi: scale | rpe | number | yesno | choice | multi | text | sets
//  showIf: { key: "ciclo", equals: true } mostra la domanda solo se...
// =====================================================================
const hooperLabels = (best, worst) => ({ 1: best, 4: "Normale", 7: worst });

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
        options: ["Allenamento", "Partita", "Amichevole"], required: true },
      { key: "rpe", label: "Quanto è stato duro? (RPE)", type: "rpe", required: true },
      { key: "durata", label: "Durata", type: "number", min: 0, max: 300, step: 5,
        unit: "min", required: true },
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
    subtitle: "Inserisci carico e velocità media della ripetizione migliore di ogni serie",
    fields: [
      { key: "esercizio", label: "Esercizio", type: "choice",
        options: ["Back squat", "Front squat", "Half squat"], required: true, default: "Back squat" },
      { key: "sets", label: "Serie (carico + velocità)", type: "sets", required: true },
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
