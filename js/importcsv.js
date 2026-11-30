// Import dei salti da un export CSV di VALD Hub (ForceDecks).
// Riconosce le colonne da sole; raggruppa per giocatrice + giorno + tipo di test
// e tiene la prova con il salto più alto.

export function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/)[0];
  const delim = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ""));
}

const num = v => { if (v == null || String(v).trim() === "") return null; const n = Number(String(v).trim().replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; };

export function parseDate(v) {
  v = String(v || "").trim(); let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) {
    let [_, a, b, y] = m; if (y.length === 2) y = "20" + y;
    // formato europeo gg/mm/aaaa; se il "mese" > 12 allora è americano mm/gg/aaaa
    let d = a, mo = b; if (Number(b) > 12) { d = b; mo = a; }
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  return null;
}

export function detectColumns(header) {
  const h = header.map(x => x.trim().toLowerCase());
  const find = (...res) => { for (const re of res) { const i = h.findIndex(x => re.test(x)); if (i >= 0) return i; } return -1; };
  return {
    name: find(/^name$/, /^athlete$/, /^nome$/, /^atleta$/, /full ?name/, /name/),
    date: find(/^date$/, /^data$/, /test date/, /date/, /data/),
    type: find(/test ?type/, /^type$/, /tipo/),
    jh: find(/jump height.*imp-?mom/, /jump height.*flight/, /jump height/, /altezza.*salto/),
    rsi: find(/rsi.?mod/),
    pp: find(/peak power ?\/ ?bm/, /peak power.*w\/kg/, /potenza.*kg/),
    bw: find(/body ?weight/, /bw \[kg\]/, /system weight/, /peso/)
  };
}

const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
export function matchAthlete(name, athletes) {
  const n = norm(name);
  return athletes.find(a => norm(a.valdName) === n) || athletes.find(a => norm(a.name) === n)
    || athletes.find(a => { const p = a.name.split(/\s+/); return p.length > 1 && norm(p.slice(1).join("") + p[0]) === n; }) || null;
}

export function buildJumps(rows, athletes) {
  const cols = detectColumns(rows[0]);
  if (cols.name < 0 || cols.date < 0 || cols.jh < 0)
    throw new Error("Non trovo le colonne Nome, Data o Jump Height nel file. Esporta da VALD Hub in CSV con questi campi.");
  const groups = new Map();
  for (const r of rows.slice(1)) {
    const date = parseDate(r[cols.date]); let jh = num(r[cols.jh]);
    if (jh && jh < 1.5) jh = Math.round(jh * 1000) / 10; // metri → cm
    if (!date || !jh) continue;
    const type = (cols.type >= 0 ? r[cols.type] : "CMJ").trim().toUpperCase() || "CMJ";
    const name = r[cols.name].trim(), k = `${norm(name)}|${date}|${type}`;
    const g = groups.get(k) || { name, date, testType: type, trials: 0, best: null };
    g.trials++;
    const rec = { jumpHeight: jh, rsiMod: cols.rsi >= 0 ? num(r[cols.rsi]) : null, ppBM: cols.pp >= 0 ? num(r[cols.pp]) : null, bodyweight: cols.bw >= 0 ? num(r[cols.bw]) : null };
    if (!g.best || rec.jumpHeight > g.best.jumpHeight) g.best = rec;
    groups.set(k, g);
  }
  return [...groups.values()].map(g => {
    const a = matchAthlete(g.name, athletes);
    return { name: g.name, athleteId: a?.id || null, date: g.date, testType: g.testType, trials: g.trials, ...g.best, source: "csv" };
  }).sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name));
}

// ======================= lettura file (CSV o Excel) =======================
export async function readTable(file) {
  let rows;
  if (/\.xlsx?$/i.test(file.name)) {
    if (!window.XLSX) throw new Error("Lettore Excel non caricato");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, dateNF: "yyyy-mm-dd", defval: "" })
      .map(r => r.map(c => String(c ?? "")));
  } else rows = parseCSV(await file.text());
  // la riga di intestazione è la prima (entro le prime 15) che contiene nome/data o carico/velocità
  const hi = rows.slice(0, 15).findIndex(r => {
    const t = r.join(" ").toLowerCase();
    return (/name|nome|athlete|atleta|usuario|user/.test(t) && /date|data|fecha/.test(t)) || (/velocit|velocity|velocidad/.test(t) && /load|weight|carico|peso|carga|kg/.test(t)) || /jump height/.test(t);
  });
  return hi > 0 ? rows.slice(hi) : rows;
}

export const sourceFromName = n => /gym ?aware/i.test(n) ? "gymaware" : /vitruve/i.test(n) ? "vitruve" : /vald|forcedecks/i.test(n) ? "vald" : "file";

// "jump" (pedane) oppure "vbt" (encoder: GymAware, Vitruve...)
export function detectKind(header) {
  const c = detectColumns(header);
  if (c.jh >= 0) return "jump";
  const v = vbtColumns(header);
  if (v.load >= 0 && v.vel >= 0) return "vbt";
  return null;
}

export function vbtColumns(header) {
  const h = header.map(x => String(x).trim().toLowerCase());
  const find = (res, not) => { for (const re of res) { const i = h.findIndex(x => re.test(x) && !(not && not.test(x))); if (i >= 0) return i; } return -1; };
  return {
    name: find([/^(athlete|atleta|name|nome|user|usuario|cliente|client)$/, /athlete name|full name|nome atleta|nombre/, /athlete|atleta|usuario|^name|nome/]),
    date: find([/^(date|data|fecha)$/, /date|data|fecha|timestamp|time stamp|recorded/], /update|modif/),
    ex: find([/^(exercise|esercizio|ejercicio|movement|movimento)$/, /exercise|esercizio|ejercicio|movement/]),
    load: find([/^(load|weight|carico|peso|carga)( ?\(?kg\)?)?$/, /load|weight|carico|carga|peso/], /body|corporeo|bw|velocity|velocit/),
    vel: find([/mean (concentric )?velocity|velocit[aà] media|velocidad media|avg\.? ?velocity|average velocity|mean vel|^mv( |$)|^vm( |$)/]),
    pv: find([/peak velocity|velocit[aà] (di )?picco|velocidad (m[aá]xima|pico)/]),
    pow: find([/mean (concentric )?power|potenza media|potencia media|avg\.? ?power/]),
    rep: find([/^rep|ripetizion|repetici/])
  };
}

// nomi esercizio uniformati (gli encoder possono esportare in inglese o spagnolo)
const EX_MAP = [[/front|frontal/i, "Front squat"], [/half|media|parcial|1\/2/i, "Half squat"], [/squat|sentadilla|accosciata/i, "Back squat"],
  [/bench|press de banca|panca/i, "Panca piana"], [/deadlift|peso muerto|stacco/i, "Stacco"], [/hip thrust/i, "Hip thrust"]];
const titleCase = s => { s = String(s || "").trim(); if (!s) return "Back squat";
  for (const [re, n] of EX_MAP) if (re.test(s)) return n; return s[0].toUpperCase() + s.slice(1).toLowerCase(); };

export function buildVbt(rows, athletes, source = "file", defaultExercise = "Back squat") {
  const c = vbtColumns(rows[0]);
  if (c.name < 0 || c.date < 0 || c.load < 0 || c.vel < 0)
    throw new Error("Non trovo le colonne Atleta, Data, Carico o Velocità media nel file.");
  const groups = new Map();
  for (const r of rows.slice(1)) {
    const date = parseDate(r[c.date]); const load = num(r[c.load]); let vel = num(r[c.vel]);
    if (!date || !load || !vel) continue;
    if (vel > 300) vel /= 1000; else if (vel > 3) vel /= 100; // mm/s o cm/s → m/s
    const name = String(r[c.name]).trim(), ex = c.ex >= 0 ? titleCase(r[c.ex]) : defaultExercise;
    const k = `${norm(name)}|${date}|${ex}`;
    const g = groups.get(k) || { name, date, exercise: ex, loads: new Map(), reps: 0 };
    g.reps++;
    const L = Math.round(load * 2) / 2, prev = g.loads.get(L);
    const pow = c.pow >= 0 ? num(r[c.pow]) : null, pv = c.pv >= 0 ? num(r[c.pv]) : null;
    if (!prev || vel > prev.vel) g.loads.set(L, { load: L, vel: Math.round(vel * 1000) / 1000, ...(pv ? { pv } : {}), ...(pow ? { pow } : {}), reps: (prev?.reps || 0) + 1 });
    else prev.reps++;
    groups.set(k, g);
  }
  return [...groups.values()].map(g => {
    const a = matchAthlete(g.name, athletes);
    return { name: g.name, athleteId: a?.id || null, date: g.date, exercise: g.exercise, reps: g.reps,
      sets: [...g.loads.values()].sort((x, y) => x.load - y.load), source };
  }).sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name));
}

// ======================= import anagrafica giocatrici =======================
export function rosterColumns(header) {
  const h = header.map(x => String(x).trim().toLowerCase());
  const find = (res, not) => { for (const re of res) { const i = h.findIndex(x => re.test(x) && !(not && not.test(x))); if (i >= 0) return i; } return -1; };
  return {
    full: find([/nome e cognome|cognome e nome|nominativo|giocatrice|atleta|full ?name/]),
    nome: find([/^nome$/, /first ?name/, /^name$/]),
    cognome: find([/^cognome$/, /cognome|surname|last ?name/]),
    nascita: find([/nascita|birth|data di nascita|nata il|^data$/]),
    eta: find([/^et[aà]( |$)|^age$|anni/]),
    ruolo: find([/ruolo|role|posizione/]),
    altezza: find([/altezza|height|statura/]),
    peso: find([/peso|weight|massa/])
  };
}
const cap = s => String(s || "").trim().toLowerCase().replace(/(^|[\s'-])\S/g, m => m.toUpperCase());
export function buildRoster(rows, athletes) {
  const c = rosterColumns(rows[0]);
  if (c.full < 0 && c.nome < 0) throw new Error("Non trovo la colonna Nome (o Nome e cognome) nel file.");
  return rows.slice(1).map(r => {
    const name = c.full >= 0 ? cap(r[c.full]) : cap(`${r[c.nome] || ""} ${c.cognome >= 0 ? r[c.cognome] || "" : ""}`);
    if (!name.trim()) return null;
    const nascita = c.nascita >= 0 ? parseDate(r[c.nascita]) : null;
    const eta = c.eta >= 0 ? num(r[c.eta]) : null;
    let alt = c.altezza >= 0 ? num(r[c.altezza]) : null; if (alt && alt < 3) alt = Math.round(alt * 100); // metri → cm
    const out = { name: name.replace(/\s+/g, " ").trim(), nascita, eta: nascita ? null : eta, ruolo: c.ruolo >= 0 ? String(r[c.ruolo] || "").trim() : "",
      altezza: alt || null, peso: c.peso >= 0 ? num(r[c.peso]) : null };
    out.match = matchAthlete(out.name, athletes) || null;
    return out;
  }).filter(Boolean);
}
