// Calcoli: date, Hooper, carico (sRPE, ACWR), VBT (profilo carico-velocità, 1RM), ciclo.
import { ALERTS, DEFAULT_MVT, MIN_PER_SET } from "./config.js?v=20261130c";

// ---------- date (stringhe YYYY-MM-DD, ora locale) ----------
const z = n => String(n).padStart(2, "0");
export const fmt = d => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = () => fmt(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
export const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
export const itDate = s => s ? parse(s).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) : "—";
export const itDateLong = s => parse(s).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
export const round = (x, d = 1) => x == null || isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d;

// Tiene, per ogni (atleta, data, tipo), solo l'ultimo invio (evita doppioni da re-invio).
export function latestEntries(entries) {
  const map = new Map();
  for (const e of entries) {
    const k = `${e.athleteId}|${e.date}|${e.type}`;
    const prev = map.get(k);
    if (!prev || (e.createdAt || 0) > (prev.createdAt || 0)) map.set(k, e);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
}
export const byType = (entries, type) => entries.filter(e => e.type === type);
export const onDate = (entries, date, type) => entries.find(e => e.date === date && e.type === type) || null;

// ---------- Hooper ----------
const HK = ["sonno", "fatica", "stress", "doms"];
export function hooper(d) {
  if (!d || HK.some(k => d[k] == null || d[k] === "")) return null;
  return HK.reduce((s, k) => s + Number(d[k]), 0);
}
export function hooperBaseline(mattine, beforeDate, days = 28) {
  const vals = mattine.filter(e => e.date < beforeDate && diffDays(beforeDate, e.date) <= days)
    .map(e => hooper(e.data)).filter(v => v != null);
  return { n: vals.length, mean: mean(vals), sd: sd(vals) };
}

// ---------- carico interno ----------
// minuti della seduta: durata, oppure (partite) set giocati × minuti per set
export function sessionMinutes(d) {
  if (d?.durata != null && d.durata !== "") return Number(d.durata);
  if (d?.set != null && d.set !== "") return Number(d.set) * MIN_PER_SET;
  return null;
}
export function sessionLoad(d) {
  const r = Number(d?.rpe), m = sessionMinutes(d);
  return isFinite(r) && m != null && isFinite(m) ? r * m : 0;
}
export function dailyLoads(entries) {
  const map = {};
  for (const e of entries) if (e.type === "pallavolo" || e.type === "palestra")
    map[e.date] = (map[e.date] || 0) + sessionLoad(e.data);
  return map;
}
export function acwr(loads, date) {
  let acute = 0, chronic = 0;
  for (let i = 0; i < 28; i++) { const v = loads[addDays(date, -i)] || 0; chronic += v; if (i < 7) acute += v; }
  const dates = Object.keys(loads).filter(d => d <= date).sort();
  const span = dates.length ? diffDays(date, dates[0]) + 1 : 0;
  const chronicWeek = chronic / 4;
  return { acute, chronicWeek, ratio: span >= 21 && chronicWeek > 0 ? acute / chronicWeek : null, span };
}

// ---------- VBT ----------
export function linreg(pts) {
  const n = pts.length; if (n < 2) return null;
  const mx = mean(pts.map(p => p.x)), my = mean(pts.map(p => p.y));
  let sxy = 0, sxx = 0, syy = 0;
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2, n };
}
export function cleanSets(sets) {
  return (sets || []).map(s => ({ load: Number(s.load), vel: Number(s.vel) }))
    .filter(s => s.load > 0 && s.vel > 0 && s.vel < 3);
}
// Per ogni carico tiene la velocità migliore, poi regressione lineare velocità ~ carico.
export function loadVelocity(sets, mvt = DEFAULT_MVT) {
  const best = {};
  for (const s of cleanSets(sets)) best[s.load] = Math.max(best[s.load] || 0, s.vel);
  const pts = Object.entries(best).map(([x, y]) => ({ x: Number(x), y })).sort((a, b) => a.x - b.x);
  const fit = pts.length >= 2 ? linreg(pts) : null;
  let e1rm = null;
  if (fit && fit.slope < 0) { e1rm = (mvt - fit.intercept) / fit.slope; if (e1rm <= 0 || e1rm > 400) e1rm = null; }
  const v0 = fit && fit.slope < 0 ? fit.intercept : null;
  const loadAt = v => fit && fit.slope < 0 ? Math.max(0, (v - fit.intercept) / fit.slope) : null;
  return { pts, fit, e1rm, mvt, v0, loadAt };
}
// Calo di velocità rispetto alla migliore allo stesso carico (±1 kg) nei 60 giorni precedenti.
export function velocityDrop(palestre, entry) {
  let worst = null;
  for (const s of cleanSets(entry.data?.sets)) {
    const prev = palestre.filter(e => e.date < entry.date && diffDays(entry.date, e.date) <= 60)
      .flatMap(e => cleanSets(e.data?.sets)).filter(p => Math.abs(p.load - s.load) <= 1).map(p => p.vel);
    if (!prev.length) continue;
    const ref = Math.max(...prev), pct = (ref - s.vel) / ref * 100;
    if (!worst || pct > worst.pct) worst = { pct, load: s.load, vel: s.vel, ref };
  }
  return worst;
}
export function bestSet(sets) {
  const c = cleanSets(sets); if (!c.length) return null;
  return c.reduce((a, b) => (b.load > a.load || (b.load === a.load && b.vel > a.vel)) ? b : a);
}

// ---------- ciclo mestruale ----------
// Inizi ciclo = inizi inseriti dallo staff + giorni "ciclo: sì" non preceduti da "sì" nei 10 giorni prima.
export function cycleStarts(mattine, manual = []) {
  const yes = mattine.filter(e => e.data?.ciclo === true).map(e => e.date).sort();
  const derived = yes.filter(d => !yes.some(o => o < d && diffDays(d, o) <= 10));
  const all = [...new Set([...manual, ...derived])].sort();
  const out = [];
  for (const d of all) if (!out.length || diffDays(d, out[out.length - 1]) > 10) out.push(d);
  // inizio "incerto": ricavato dal questionario ma il giorno prima non è stato compilato
  // (potrebbe non essere il vero giorno 1) → escluso dal calcolo della durata media.
  const filled = new Set(mattine.map(e => e.date));
  out.uncertain = new Set(out.filter(d => !manual.includes(d) && !filled.has(addDays(d, -1))));
  return out;
}
export function cycleLength(starts) {
  const L = [];
  const unc = starts.uncertain || new Set();
  for (let i = 1; i < starts.length; i++) {
    if (unc.has(starts[i]) || unc.has(starts[i - 1])) continue;
    const l = diffDays(starts[i], starts[i - 1]); if (l >= 21 && l <= 40) L.push(l);
  }
  return L.length ? Math.round(mean(L.slice(-6))) : 28;
}
export const PHASES = {
  mestruale: { label: "Mestruale", color: "#ef4444" },
  follicolare: { label: "Follicolare", color: "#22c55e" },
  ovulatoria: { label: "Ovulatoria", color: "#eab308" },
  luteale: { label: "Luteale", color: "#a855f7" },
  nd: { label: "n.d.", color: "#64748b" },
  ormonale: { label: "Contracc. ormonale", color: "#64748b" }
};
export function cyclePhase(date, starts, athlete = {}) {
  if (athlete.contraccezione) return { key: "ormonale", day: null };
  const prev = starts.filter(s => s <= date); if (!prev.length) return { key: "nd", day: null };
  const L = cycleLength(starts), day = diffDays(date, prev[prev.length - 1]) + 1;
  if (day > L + 10) return { key: "nd", day, overdue: true };
  const ov = L - 14;
  const key = day <= 5 ? "mestruale" : day < ov - 1 ? "follicolare" : day <= ov + 1 ? "ovulatoria" : "luteale";
  return { key, day, length: L };
}

// ---------- salti (pedane VALD) ----------
// jump: { athleteId, date, testType: "CMJ"|"SJ"|..., jumpHeight (cm), rsiMod, ppBM (W/kg), bodyweight, source }
export function jumpSeries(jumps, type = "CMJ") {
  // un valore per giorno: la prova migliore (es. se lo stesso test arriva sia da VALD sia da CSV)
  const best = new Map();
  for (const j of jumps) if ((j.testType || "CMJ").toUpperCase() === type && j.jumpHeight > 0) {
    const b = best.get(j.date); if (!b || j.jumpHeight > b.jumpHeight) best.set(j.date, j);
  }
  return [...best.values()].sort((a, b) => a.date.localeCompare(b.date));
}
export function jumpStatus(jumps, date, type = "CMJ") {
  const S = jumpSeries(jumps, type).filter(j => j.date <= date);
  if (!S.length) return null;
  const last = S[S.length - 1], prev = S.slice(-7, -1).map(j => j.jumpHeight);
  const base = mean(prev);
  return { last, base, n: prev.length, pct: base ? (last.jumpHeight - base) / base * 100 : null, age: diffDays(date, last.date) };
}

// ---------- report del mattino e allarmi per una giocatrice in un giorno ----------
export function dayReport(athlete, entries, date, manualCycles = [], jumps = []) {
  const mattine = byType(entries, "mattina"), palestre = byType(entries, "palestra");
  const m = onDate(entries, date, "mattina");
  const yesterday = addDays(date, -1);
  const loads = dailyLoads(entries);
  const ac = acwr(loads, date);
  const lastGym = palestre.filter(e => e.date <= date).slice(-1)[0] || null;
  const starts = cycleStarts(mattine, manualCycles);
  const phase = cyclePhase(date, starts, athlete);
  const pall = onDate(entries, date, "pallavolo") || onDate(entries, yesterday, "pallavolo");
  const h = m ? hooper(m.data) : null;
  const base = hooperBaseline(mattine, date);
  const alerts = [];
  if (!m) alerts.push({ lvl: "info", txt: "Questionario del mattino non compilato" });
  if (h != null) {
    if (h >= ALERTS.hooperAbs) alerts.push({ lvl: "high", txt: `Hooper alto (${h}/28)` });
    else if (base.n >= 7 && base.sd && h > base.mean + ALERTS.hooperZ * base.sd)
      alerts.push({ lvl: "mid", txt: `Hooper sopra il suo solito (${h} vs media ${String(round(base.mean)).replace('.', ',')})` });
    const lab = { sonno: "Sonno", fatica: "Fatica", stress: "Stress", doms: "DOMS" };
    for (const k of Object.keys(lab)) if (Number(m.data[k]) >= ALERTS.hooperItem)
      alerts.push({ lvl: "mid", txt: `${lab[k]} ${m.data[k]}/7` });
  }
  if (m && m.data.oreSonno != null && Number(m.data.oreSonno) < ALERTS.sleepHoursMin)
    alerts.push({ lvl: "mid", txt: `Ha dormito ${m.data.oreSonno} h` });
  if (pall?.data?.dolore && Number(pall.data.doloreInt || 0) >= ALERTS.painMin)
    alerts.push({ lvl: "high", txt: `Dolore ${pall.data.doloreInt}/10: ${(pall.data.doloreZona || []).join(", ") || "zona n.d."}` });
  if (ac.ratio != null && ac.ratio > ALERTS.acwrHigh) alerts.push({ lvl: "mid", txt: `ACWR alto (${String(round(ac.ratio, 2)).replace('.', ',')})` });
  if (ac.ratio != null && ac.ratio < ALERTS.acwrLow) alerts.push({ lvl: "info", txt: `ACWR basso (${String(round(ac.ratio, 2)).replace('.', ',')})` });
  let drop = null;
  if (lastGym && diffDays(date, lastGym.date) <= 2) {
    drop = velocityDrop(palestre, lastGym);
    if (drop && drop.pct >= ALERTS.velDropPct)
      alerts.push({ lvl: "mid", txt: `Velocità squat −${round(drop.pct, 0)}% a ${drop.load} kg` });
  }
  const cmj = jumpStatus(jumps, date);
  if (cmj && cmj.age <= 7 && cmj.n >= 3 && cmj.pct != null && cmj.pct <= -ALERTS.cmjDropPct)
    alerts.push({ lvl: "mid", txt: `CMJ −${round(-cmj.pct, 0)}% rispetto alla sua media`, kind: "cmj" });
  if (phase.overdue) alerts.push({ lvl: "info", txt: "Ciclo in ritardo o dati mancanti", kind: "ciclo" });
  return { cmj, m, h, base, loadYesterday: loads[yesterday] || 0, loadToday: loads[date] || 0, ac, lastGym, drop, phase, pall, alerts };
}
