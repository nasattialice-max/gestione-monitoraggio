import { TEAM_NAME, DEFAULT_MVT, QUESTIONNAIRES, COACH_ACCESS, EVENT_TYPES, ATHLETE_STATUS, TARGET_VELOCITIES, MIN_PER_SET } from "./config.js?v=20261130c";
import { buildJumps, buildVbt, readTable, detectKind, sourceFromName, buildRoster } from "./importcsv.js?v=20261130c";
import { db, hashPin, newId } from "./db.js?v=20261130c";
import * as C from "./calc.js?v=20261130c";
import { esc, $, $$, toast, demoBanner, download, scaleColor, ask } from "./ui.js?v=20261130c";

const app = $("#app"), dlg = $("#dlg");
const S = { date: C.today(), user: null, athletes: [], roster: [], entries: [], cycles: [], events: [], jumps: [], vbt: [], notes: [], staff: [],
  view: "dash", aid: null, tab: "mon", period: 90, exercise: null, week: null };
const isAdmin = () => S.user?.role === "admin";
const canCiclo = () => isAdmin() || COACH_ACCESS.ciclo;
const canDash = () => isAdmin() || COACH_ACCESS.dashboard;
const canProfili = () => isAdmin() || COACH_ACCESS.profili;
// salti: pedane (VALD/CSV/inserimento test) + CMJ scritto dalle giocatrici nel questionario palestra
const playerJumps = id => S.entries.filter(e => e.athleteId === id && e.type === "palestra" && Number(e.data?.cmjAltezza) > 0).map(e => {
  const kg = Number(athlete(id)?.peso) || null, pp = e.data.cmjPower != null ? Number(e.data.cmjPower) : null;
  return { id: "p_" + e.id, athleteId: id, date: e.date, testType: "CMJ", jumpHeight: Number(e.data.cmjAltezza),
    rsiMod: e.data.cmjRsi != null ? Number(e.data.cmjRsi) : null, pp, ppBM: pp && kg ? pp / kg : null, source: "giocatrice" };
});
const jumpsOf = id => S.jumps.filter(j => j.athleteId === id).concat(playerJumps(id));
const notesOf = id => S.notes.filter(n => n.athleteId === id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
const SRC = { "vald-api": "VALD automatico", vald: "VALD", csv: "CSV", gymaware: "GymAware", vitruve: "Vitruve", manuale: "Inserito", file: "File", giocatrice: "Giocatrice" };
const ageOf = a => age(a.nascita) ?? (a.eta ?? null);
const age = d => { if (!d) return null; const b = C.parse(d), t = new Date(); let a = t.getFullYear() - b.getFullYear(); if (t < new Date(t.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
const statusPill = a => a.stato && a.stato !== "Disponibile" ? pill(a.stato, ATHLETE_STATUS[a.stato] || "info") : "";
const initials = n => n.split(/\s+/).map(x => x[0] || "").join("").slice(0, 2).toUpperCase();
const monday = d => C.addDays(d, -((C.parse(d).getDay() + 6) % 7));
const charts = [];
const portalUrl = id => { const u = new URL("atleta.html", location.href); if (id) u.searchParams.set("a", id); if (db.mode === "demo" && location.search.includes("demo")) u.searchParams.set("demo", ""); return u.href; };
const athlete = id => S.athletes.find(a => a.id === id);
// invii delle giocatrici + sedute VBT importate da GymAware/Vitruve (come "palestra")
const vbtAsEntry = v => ({ id: v.id, athleteId: v.athleteId, type: "palestra", date: v.date, createdAt: 0, source: v.source,
  data: { esercizio: v.exercise, sets: v.sets, reps: v.reps } });
const entriesOf = id => S.entries.filter(e => e.athleteId === id).concat(S.vbt.filter(v => v.athleteId === id).map(vbtAsEntry))
  .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
const manualCycles = id => S.cycles.filter(c => c.athleteId === id).map(c => c.start);
const active = () => S.athletes.filter(a => a.active !== false).sort((a, b) => a.name.localeCompare(b.name));
const pill = (txt, lvl = "info") => `<span class="pill p-${lvl}">${esc(txt)}</span>`;
const fmtN = (x, d = 1) => x == null ? "—" : String(C.round(x, d)).replace(".", ",");

// ------------------------------------------------------------------ avvio
async function start() {
  try { await db.init(); } catch (e) { app.innerHTML = `<div class="wrap"><div class="card"><h2>Impossibile collegarsi a Firebase</h2><p class="mut">${esc(e.message)}</p></div></div>`; return; }
  db.onAuth(async u => {
    S.user = u;
    if (!u) return loginView();
    if (!u.role) return noAccess(u.email);
    try { await loadAll(); } catch { return; }
    route();
  });
  window.addEventListener("hashchange", route);
}

async function loadAll() {
  app.innerHTML = `<p class="empty">Carico i dati…</p>`;
  try {
    const [ath, ros, ent, cyc, ev, ju, vb, no] = await Promise.all([db.listAthletes(), db.getRoster(), db.listEntries(),
      canCiclo() ? db.listCycles() : [], db.listEvents(), db.listJumps(), db.listVbt(), db.listNotes()]);
    S.athletes = ath; S.roster = ros; S.entries = C.latestEntries(ent); S.cycles = cyc; S.events = ev; S.jumps = ju; S.vbt = vb; S.notes = no;
    S.staff = isAdmin() ? await db.listStaff() : [];
  } catch (e) {
    app.innerHTML = `<div class="wrap"><div class="card"><h2>Errore nel caricamento</h2><p class="mut">${esc(e.message)}</p>
      <p class="small mut">Se dice "permission", controlla di aver messo la tua email nelle regole Firestore (vedi LEGGIMI).</p>
      <button id="lo">Esci</button></div></div>`;
    $("#lo").onclick = () => db.logout();
    throw e;
  }
}

function loginView() {
  app.innerHTML = `<main class="wrap narrow" style="padding-top:8vh">${db.mode === "demo" ? demoBanner() : ""}
    <div class="card"><h1>🔒 Accesso allenatore</h1><p class="mut">${esc(TEAM_NAME)} · monitoraggio squadra</p>
      <label class="f"><span>Email</span><input id="em" type="email" autocomplete="username"></label>
      <label class="f"><span>Password</span><input id="pw" type="password" autocomplete="current-password"></label>
      ${db.mode === "demo" ? `<label class="f"><span>Ruolo (solo modalità prova)</span><select id="rl"><option value="admin">Amministratore (tu)</option><option value="allenatore">Allenatore</option></select></label>` : ""}
      <div class="row"><button id="go">Entra</button><button class="ghost" id="fg">Password dimenticata?</button></div>
      ${db.mode === "demo" ? `<p style="margin-top:14px"><button class="ghost" id="dg">▶ Entra subito con dati di esempio</button></p>` : ""}
      <p class="small mut" id="msg">${db.mode === "demo" ? "In modalità prova va bene qualsiasi email/password." : ""}</p>
      ${db.mode === "demo" ? "" : `<hr style="border-color:var(--line);margin:16px 0"><p class="small mut">Sei un allenatore e ti hanno aggiunto allo staff? Scrivi la tua email, scegli una password e premi:</p><button class="ghost" id="rg">Primo accesso: crea la password</button>`}</div>
    <p class="center"><a href="atleta.html">Vai al portale giocatrice →</a></p></main>`;
  const go = async () => {
    try { await db.login($("#em").value.trim(), $("#pw").value, $("#rl")?.value); }
    catch (e) { $("#msg").textContent = "Accesso non riuscito: controlla email e password."; }
  };
  $("#go").onclick = go;
  const dg = $("#dg"); if (dg) dg.onclick = async () => {
    if (!(await db.listAthletes()).length) await seedDemo();
    await db.login("nicola@prova.it", "", $("#rl").value);
  }; $("#pw").onkeyup = e => e.key === "Enter" && go();
  const rg = $("#rg"); if (rg) rg.onclick = async () => {
    if ($("#pw").value.length < 6) return $("#msg").textContent = "La password deve avere almeno 6 caratteri.";
    try { await db.register($("#em").value.trim(), $("#pw").value); }
    catch (e) { $("#msg").textContent = e.code === "auth/email-already-in-use" ? "Questa email ha già un account: usa Entra (o Password dimenticata)." : "Registrazione non riuscita: " + e.message; }
  };
  $("#fg").onclick = async () => {
    try { await db.resetPassword($("#em").value.trim()); $("#msg").textContent = "Ti ho mandato un'email per reimpostare la password."; }
    catch (e) { $("#msg").textContent = e.message; }
  };
}

function noAccess(email) {
  app.innerHTML = `<main class="wrap narrow" style="padding-top:8vh"><div class="card"><h2>Accesso non ancora abilitato</h2>
    <p>Sei entrato come <b>${esc(email)}</b>, ma questa email non è nello staff.</p>
    <p class="mut">Chiedi all'amministratore di aggiungerti in Giocatrici → Staff, poi ricarica la pagina.</p>
    <button id="lo">Esci</button></div></main>`;
  $("#lo").onclick = () => db.logout();
}

function route() {
  const h = location.hash.slice(1);
  if (h.startsWith("atleta-")) { S.view = "atleta"; S.aid = h.slice(7); } else { S.view = h || "dash"; S.aid = null; }
  if (S.view === "atleta" && (!athlete(S.aid) || !canProfili())) S.view = "dash";
  if (["rosa", "dati", "test"].includes(S.view) && !isAdmin()) S.view = "dash";
  if (S.view === "profili" && !canProfili()) S.view = "dash";
  if (S.view === "dash" && !canDash()) S.view = "cal";
  render();
}

function shell(body) {
  charts.splice(0).forEach(c => c.destroy());
  app.innerHTML = `<header class="top"><div class="wrap">
      <span class="brand">🏐 ${esc(TEAM_NAME)}</span>
      ${canDash() ? `<a class="btn ${S.view === "dash" ? "" : "ghost"} sm" href="#dash">Dashboard</a>` : ""}
      ${canProfili() ? `<a class="btn ${S.view === "profili" || S.view === "atleta" ? "" : "ghost"} sm" href="#profili">Profili</a>` : ""}
      <a class="btn ${S.view === "cal" ? "" : "ghost"} sm" href="#cal">Calendario</a>
      ${isAdmin() ? `<a class="btn ${S.view === "test" ? "" : "ghost"} sm" href="#test">Test</a>
      <a class="btn ${S.view === "rosa" ? "" : "ghost"} sm" href="#rosa">Rosa</a>
      <a class="btn ${S.view === "dati" ? "" : "ghost"} sm" href="#dati">Dati</a>` : ""}
      <span class="small mut" title="${esc(S.user.email)}">${isAdmin() ? "👑" : "🧢"} ${esc(S.user.name || S.user.email)}</span>
      <input type="date" id="dt" value="${S.date}" style="width:auto">
      <button class="ghost sm" id="rf" title="Aggiorna">⟳</button>
      <button class="ghost sm" id="lo">Esci</button></div></header>
    <main class="wrap">${db.mode === "demo" ? demoBanner() : ""}${body}</main>`;
  $("#dt").onchange = e => { S.date = e.target.value || C.today(); render(); };
  $("#rf").onclick = async () => { await loadAll(); render(); toast("Dati aggiornati"); };
  $("#lo").onclick = () => db.logout();
}

function render() {
  if (S.view === "rosa") return rosaView();
  if (S.view === "dati") return datiView();
  if (S.view === "atleta") return profileView();
  if (S.view === "cal") return calView();
  if (S.view === "profili") return profiliView();
  if (S.view === "test") return testView();
  return dashView();
}

// ------------------------------------------------------------------ dashboard
function dashView() {
  const list = active();
  const reps = list.map(a => {
    const r = C.dayReport(a, entriesOf(a.id), S.date, manualCycles(a.id), jumpsOf(a.id));
    if (!canCiclo()) r.alerts = r.alerts.filter(x => x.kind !== "ciclo");
    return { a, r };
  });
  const wk = monday(S.date), wkEv = S.events.filter(e => e.date >= wk && e.date <= C.addDays(wk, 6)).sort((x, y) => (x.date + (x.start || "")).localeCompare(y.date + (y.start || "")));
  const done = reps.filter(x => x.r.m).length;
  const hs = reps.map(x => x.r.h).filter(v => v != null);
  const nAl = reps.reduce((s, x) => s + x.r.alerts.filter(a => a.lvl !== "info").length, 0);
  const teamLoad = reps.reduce((s, x) => s + x.r.loadYesterday, 0);
  const sev = { high: 0, mid: 1, info: 2 };
  const allAlerts = reps.flatMap(x => x.r.alerts.map(al => ({ ...al, a: x.a }))).sort((p, q) => sev[p.lvl] - sev[q.lvl]);

  shell(`
    <h1>Report del mattino · <span class="mut">${C.itDateLong(S.date)}</span></h1>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><div class="v">${done}/${list.length}</div><div class="l">Questionari mattina compilati</div></div>
      <div class="kpi"><div class="v">${hs.length ? fmtN(hs.reduce((s, x) => s + x, 0) / hs.length) : "—"}</div><div class="l">Hooper medio (/28)</div></div>
      <div class="kpi"><div class="v" style="color:${nAl ? "var(--warn)" : "var(--ok)"}">${nAl}</div><div class="l">Allarmi</div></div>
      <div class="kpi"><div class="v">${Math.round(teamLoad)}</div><div class="l">Carico squadra ieri (UA)</div></div>
    </div>
    ${!list.length ? `<div class="card empty">Nessuna giocatrice. <a href="#rosa">Aggiungi la rosa →</a></div>` : `
    <div class="card scroll"><table>
      <thead><tr><th>Giocatrice</th><th>Hooper</th><th>Sonno</th><th>DOMS</th><th>CMJ</th>${canCiclo() ? "<th>Fase ciclo</th>" : ""}<th>Carico ieri</th><th>ACWR</th><th>Ultimo squat</th><th>Allarmi</th></tr></thead>
      <tbody>${reps.map(({ a, r }) => {
        const top = r.alerts.filter(x => x.lvl !== "info");
        const ph = C.PHASES[r.phase.key];
        const bs = r.lastGym ? C.bestSet(r.lastGym.data.sets) : null;
        return `<tr class="click" data-id="${a.id}">
          <td><b>${esc(a.name)}</b> ${statusPill(a)}${a.ruolo ? `<div class="small mut">${esc(a.ruolo)}</div>` : ""}</td>
          <td>${r.h != null ? pill(r.h, r.h >= 20 ? "high" : r.h >= 15 ? "mid" : "ok") : pill("non compilato")}</td>
          <td>${r.m ? `${fmtN(r.m.data.oreSonno)} h · ${r.m.data.sonno}/7` : "—"}</td>
          <td>${r.m ? `<span class="pill" style="background:${scaleColor(r.m.data.doms)}">${r.m.data.doms}</span>${r.m.data.domsZone?.length ? `<div class="small mut">${esc(r.m.data.domsZone.join(", "))}</div>` : ""}` : "—"}</td>
          <td>${r.cmj ? `${fmtN(r.cmj.last.jumpHeight)} cm ${r.cmj.pct != null && r.cmj.n >= 3 ? pill((r.cmj.pct >= 0 ? "+" : "") + fmtN(r.cmj.pct, 0) + "%", r.cmj.pct <= -7 ? "mid" : "ok") : ""}<div class="small mut">${C.itDate(r.cmj.last.date)}</div>` : "—"}</td>
          ${canCiclo() ? `<td><span class="pill" style="background:${ph.color}33;color:${ph.color}">${ph.label}${r.phase.day ? ` · g${r.phase.day}` : ""}</span></td>` : ""}
          <td>${r.loadYesterday ? Math.round(r.loadYesterday) : "—"}</td>
          <td>${r.ac.ratio != null ? pill(fmtN(r.ac.ratio, 2), r.ac.ratio > 1.5 ? "mid" : r.ac.ratio < 0.8 ? "info" : "ok") : "—"}</td>
          <td>${bs ? `${fmtN(bs.load)} kg @ ${fmtN(bs.vel, 2)} <span class="small mut">${C.itDate(r.lastGym.date)}</span>` : "—"}</td>
          <td>${top.length ? top.map(x => pill(x.txt, x.lvl)).join(" ") : pill("ok", "ok")}</td></tr>`;
      }).join("")}</tbody></table></div>
    <div class="card"><h2>⚠️ Allarmi</h2>${allAlerts.length ? `<ul class="clean alerts">${allAlerts.map(x =>
      `<li>${pill(x.lvl === "high" ? "alto" : x.lvl === "mid" ? "attenzione" : "info", x.lvl)} <a href="#atleta-${x.a.id}">${esc(x.a.name)}</a> — ${esc(x.txt)}</li>`).join("")}</ul>` : `<p class="mut">Nessun allarme.</p>`}
      <p class="small mut">Gli allarmi si basano solo sui dati inseriti dalle giocatrici e sui salti delle pedane. Soglie modificabili in js/config.js.</p></div>`}
    <div class="card"><div class="row"><h2 style="margin:0;flex:1">📅 Impegni della settimana</h2><a class="btn ghost sm" href="#cal">Apri calendario</a></div>
      ${wkEv.length ? `<ul class="clean" style="margin-top:10px">${wkEv.map(evLine).join("")}</ul>` : `<p class="mut">Nessun impegno inserito per questa settimana.</p>`}</div>`);
  if (canProfili()) $$("tr[data-id]").forEach(r => r.onclick = () => location.hash = `#atleta-${r.dataset.id}`);
}
const evLine = e => `<li style="margin:6px 0"><span class="pill" style="background:${EVENT_TYPES[e.type] || "#64748b"}33;color:${EVENT_TYPES[e.type] || "#94a3b8"}">${esc(e.type)}</span>
  <b>${C.parse(e.date).toLocaleDateString("it-IT", { weekday: "short", day: "numeric" })}</b> ${e.start ? esc(e.start) + (e.end ? "–" + esc(e.end) : "") : ""} · ${esc(e.title)}${e.place ? ` <span class="mut">@ ${esc(e.place)}</span>` : ""}</li>`;

// ------------------------------------------------------------------ rosa
function rosaView() {
  const list = [...S.athletes].sort((a, b) => a.name.localeCompare(b.name));
  shell(`
    <div class="grid g2">
      <div class="card"><h2>📱 QR della squadra</h2>
        <p class="mut small">Stampalo e attaccalo in palestra: ogni giocatrice lo inquadra, sceglie il suo nome e mette il PIN (solo la prima volta).</p>
        <div class="row" style="align-items:flex-start"><div class="qr" id="qrTeam"></div>
        <div><p class="small" style="word-break:break-all">${esc(portalUrl())}</p>
        <button class="ghost sm" id="cp">Copia link</button> <button class="ghost sm" id="pr">Stampa</button></div></div></div>
      <div class="card"><h2>Rosa</h2><p class="mut">${list.filter(a => a.active !== false).length} giocatrici attive</p>
        <div class="row"><button id="new">+ Nuova giocatrice</button><label class="btn ghost" style="cursor:pointer">📥 Importa giocatrici (Excel/CSV)<input type="file" id="rimp" accept=".csv,.xlsx,.xls" hidden></label>
        <button class="ghost sm" id="rtpl">Scarica modello</button></div>
        <p class="small mut">Il file può avere le colonne: Nome, Cognome (o "Nome e cognome"), Data di nascita (o Età), Ruolo, Altezza, Peso. Le giocatrici già presenti vengono aggiornate, le nuove create con un PIN.</p></div>
    </div>
    <div class="card scroll"><table><thead><tr><th>Nome</th><th>Ruolo</th><th>PIN</th><th>Ultimo invio</th><th>Stato</th><th></th></tr></thead>
      <tbody>${list.map(a => {
        const last = entriesOf(a.id).slice(-1)[0];
        return `<tr><td><a href="#atleta-${a.id}"><b>${esc(a.name)}</b></a></td><td>${esc(a.ruolo || "")}</td>
          <td>${a.pin ? `<code>${esc(a.pin)}</code>` : pill("manca", "mid")}</td>
          <td>${last ? `${C.itDate(last.date)} · ${esc(QUESTIONNAIRES[last.type]?.title || last.type)}` : "—"}</td>
          <td>${a.active === false ? pill("non attiva") : pill("attiva", "ok")}</td>
          <td class="row"><button class="ghost sm" data-ed="${a.id}">Modifica</button><button class="ghost sm" data-qr="${a.id}">QR personale</button></td></tr>`;
      }).join("") || `<tr><td colspan="6" class="empty">Ancora nessuna giocatrice.</td></tr>`}</tbody></table></div>
    <div class="card"><div class="row"><h2 style="margin:0;flex:1">🧢 Staff (accessi allenatori)</h2><button class="sm" id="newst">+ Aggiungi allenatore</button></div>
      <p class="mut small">Gli allenatori entrano dalla stessa pagina con la loro email ("Primo accesso: crea la password").
      Vedono dashboard, profili e test; modificano solo il calendario e possono scrivere note sulle giocatrici. Non toccano rosa, test e dati.</p>
      <table><thead><tr><th>Nome</th><th>Email</th><th>Ruolo</th><th></th></tr></thead><tbody>
      ${S.staff.map(p => `<tr><td>${esc(p.name || "")}</td><td>${esc(p.email || p.id)}</td><td>${p.role === "admin" ? "Amministratore" : "Allenatore"}</td>
        <td><button class="danger sm" data-dst="${esc(p.email || p.id)}">Rimuovi</button></td></tr>`).join("") || `<tr><td colspan="4" class="mut">Nessun allenatore aggiunto.</td></tr>`}</tbody></table></div>`);
  $("#qrTeam").innerHTML = qrImg(portalUrl());
  $("#cp").onclick = () => navigator.clipboard.writeText(portalUrl()).then(() => toast("Link copiato"), () => toast(portalUrl(), 6000));
  $("#pr").onclick = () => printQr(portalUrl(), `${TEAM_NAME} – Monitoraggio`, "Inquadra, scegli il tuo nome, inserisci il PIN");
  $("#new").onclick = () => editAthlete(null);
  $("#rtpl").onclick = () => download("modello-giocatrici.csv", "\ufeffNome;Cognome;Data di nascita;Ruolo;Altezza (cm);Peso (kg)\nGiulia;Rossi;15/03/2007;Palleggiatrice;175;64\n", "text/csv");
  $("#rimp").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (f) importRoster(f); };
  $$("[data-ed]").forEach(b => b.onclick = () => editAthlete(b.dataset.ed));
  $("#newst").onclick = () => {
    dlg.innerHTML = `<h2>Nuovo allenatore</h2>
      <label class="f"><span>Nome</span><input id="s_n"></label>
      <label class="f"><span>Email (quella con cui entrerà)</span><input id="s_e" type="email"></label>
      <label class="f"><span>Ruolo</span><select id="s_r"><option value="allenatore">Allenatore (vede tutto, modifica calendario e note)</option><option value="admin">Amministratore (tutto)</option></select></label>
      <div class="row"><button id="s_ok">Aggiungi</button><button class="ghost" id="s_x">Annulla</button></div>`;
    dlg.showModal(); $("#s_x").onclick = () => dlg.close();
    $("#s_ok").onclick = async () => {
      const email = $("#s_e").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Email non valida");
      await db.saveStaff({ email, name: $("#s_n").value.trim(), role: $("#s_r").value });
      S.staff = await db.listStaff(); dlg.close(); render();
      toast("Aggiunto: ora può fare il primo accesso con questa email");
    };
  };
  $$("[data-dst]").forEach(b => b.onclick = async () => { if (!(await ask("Togliere l'accesso a " + b.dataset.dst + "?"))) return; await db.deleteStaff(b.dataset.dst); S.staff = await db.listStaff(); render(); });
  $$("[data-qr]").forEach(b => b.onclick = () => { const a = athlete(b.dataset.qr); printQr(portalUrl(a.id), a.name, a.pin ? `PIN: ${a.pin}` : ""); });
}

async function importRoster(file) {
  let list;
  try { list = buildRoster(await readTable(file), S.athletes); } catch (e) { return toast(e.message, 6000); }
  if (!list.length) return toast("Nessuna giocatrice trovata nel file");
  dlg.style.maxWidth = "860px";
  dlg.innerHTML = `<h2>Importa giocatrici (${list.length})</h2>
    <p class="small mut">Togli la spunta a chi non vuoi importare. "Aggiorna" = già presente: vengono aggiornati solo i campi compilati nel file.</p>
    <div class="scroll" style="max-height:55vh"><table><thead><tr><th></th><th>Nome</th><th>Nascita / età</th><th>Ruolo</th><th>Altezza</th><th>Peso</th><th></th></tr></thead><tbody>
    ${list.map((r, i) => `<tr><td><input type="checkbox" data-i="${i}" checked></td><td><b>${esc(r.name)}</b></td>
      <td>${r.nascita ? C.itDate(r.nascita) + " " + r.nascita.slice(0, 4) : r.eta ? r.eta + " anni" : "—"}</td><td>${esc(r.ruolo || "")}</td>
      <td>${r.altezza ?? "—"}</td><td>${r.peso ?? "—"}</td>
      <td>${r.match ? pill("Aggiorna " + r.match.name, "info") : pill("Nuova", "ok")}</td></tr>`).join("")}</tbody></table></div>
    <div class="row" style="margin-top:12px"><button id="ri_ok">Importa</button><button class="ghost" id="ri_x">Annulla</button></div>`;
  dlg.showModal();
  $("#ri_x").onclick = () => { dlg.close(); dlg.style.maxWidth = ""; };
  $("#ri_ok").onclick = async () => {
    const sel = $$("input[data-i]", dlg).filter(c => c.checked).map(c => list[c.dataset.i]);
    $("#ri_ok").disabled = true; $("#ri_ok").textContent = "Importo…";
    let roster = [...S.roster], created = 0, updated = 0;
    try {
      for (const r of sel) {
        const base = r.match || { id: newId(), pin: String(Math.floor(1000 + Math.random() * 9000)), mvt: DEFAULT_MVT, contraccezione: false, active: true, note: "", stato: "Disponibile" };
        const upd = { ...base, name: r.name };
        for (const k of ["nascita", "eta", "ruolo", "altezza", "peso"]) if (r[k] != null && r[k] !== "") upd[k] = r[k];
        const salt = newId();
        roster = [...roster.filter(x => x.id !== upd.id), { id: upd.id, name: upd.name, active: upd.active !== false, salt, pinHash: await hashPin(salt, upd.pin) }];
        await db.saveAthlete(upd, roster);
        S.athletes = [...S.athletes.filter(x => x.id !== upd.id), upd];
        r.match ? updated++ : created++;
      }
      S.roster = roster; dlg.close(); dlg.style.maxWidth = ""; render();
      toast(`Fatto: ${created} nuove, ${updated} aggiornate. I PIN sono nella tabella Rosa.`, 5000);
    } catch (e) { toast("Errore: " + e.message, 6000); $("#ri_ok").disabled = false; $("#ri_ok").textContent = "Importa"; }
  };
}

function qrImg(text) { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createImgTag(6, 8); }
function printQr(url, title, sub) {
  const w = window.open("", "_blank");
  w.document.write(`<html><head><title>${esc(title)}</title></head><body style="font-family:system-ui;text-align:center;padding:40px">
    <h1>${esc(title)}</h1>${qrImg(url).replace("<img", '<img style="width:320px;height:320px;image-rendering:pixelated"')}
    <h2>${esc(sub)}</h2><p style="color:#666">${esc(url)}</p><script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}

function editAthlete(id) {
  const a = id ? athlete(id) : { id: newId(), name: "", ruolo: "", pin: String(Math.floor(1000 + Math.random() * 9000)), mvt: DEFAULT_MVT, contraccezione: false, active: true, note: "" };
  dlg.innerHTML = `<h2>${id ? "Modifica giocatrice" : "Nuova giocatrice"}</h2>
    <label class="f"><span>Nome e cognome</span><input id="f_name" value="${esc(a.name)}"></label>
    <label class="f"><span>Ruolo (facoltativo)</span><input id="f_ruolo" value="${esc(a.ruolo || "")}" placeholder="Palleggiatrice, centrale…"></label>
    <div class="row"><label class="f" style="flex:1"><span>Data di nascita</span><input type="date" id="f_nas" value="${esc(a.nascita || "")}"></label>
      <label class="f" style="width:110px"><span>Altezza (cm)</span><input type="number" id="f_alt" value="${a.altezza ?? ""}"></label>
      <label class="f" style="width:110px"><span>Peso (kg)</span><input type="number" step="0.1" id="f_peso" value="${a.peso ?? ""}"></label></div>
    <label class="f"><span>Stato</span><select id="f_stato">${Object.keys(ATHLETE_STATUS).map(k => `<option ${k === (a.stato || "Disponibile") ? "selected" : ""}>${k}</option>`).join("")}</select></label>
    <label class="f"><span>Infortunio / note mediche (visibile allo staff)</span><textarea id="f_inf" rows="2">${esc(a.infortunio || "")}</textarea></label>
    <label class="f"><span>PIN portale (4 cifre)</span><div class="row"><input id="f_pin" value="${esc(a.pin || "")}" maxlength="4" inputmode="numeric" style="max-width:120px"><button class="ghost sm" id="rnd">Genera</button></div></label>
    <label class="f"><span>Nome in VALD / GymAware / Vitruve (se diverso, per collegare i test)</span><input id="f_vald" value="${esc(a.valdName || "")}" placeholder="es. Rossi Giulia"></label>
    <label class="f"><span>MVT squat per 1RM stimato (m/s)</span><input id="f_mvt" type="number" step="0.01" value="${a.mvt ?? DEFAULT_MVT}" style="max-width:120px"></label>
    <label class="row f"><input type="checkbox" id="f_cc" ${a.contraccezione ? "checked" : ""}> <span style="margin:0">Usa contraccezione ormonale (non stimare le fasi)</span></label>
    <label class="row f"><input type="checkbox" id="f_act" ${a.active !== false ? "checked" : ""}> <span style="margin:0">Attiva (compare nel portale e in dashboard)</span></label>
    <label class="f"><span>Note staff</span><textarea id="f_note" rows="2">${esc(a.note || "")}</textarea></label>
    <div class="row"><button id="sv">Salva</button><button class="ghost" id="cn">Annulla</button>${id ? `<span style="flex:1"></span><button class="danger" id="dl">Elimina</button>` : ""}</div>`;
  dlg.showModal();
  $("#rnd").onclick = () => $("#f_pin").value = String(Math.floor(1000 + Math.random() * 9000));
  $("#cn").onclick = () => dlg.close();
  $("#sv").onclick = async () => {
    const name = $("#f_name").value.trim(), pin = $("#f_pin").value.trim();
    if (!name) return toast("Manca il nome");
    if (!/^\d{4}$/.test(pin)) return toast("Il PIN deve avere 4 cifre");
    const upd = { ...a, name, ruolo: $("#f_ruolo").value.trim(), pin, mvt: Number($("#f_mvt").value) || DEFAULT_MVT,
      contraccezione: $("#f_cc").checked, valdName: $("#f_vald").value.trim(),
      nascita: $("#f_nas").value || null, eta: $("#f_nas").value ? null : (a.eta ?? null), altezza: Number($("#f_alt").value) || null, peso: Number($("#f_peso").value) || null,
      stato: $("#f_stato").value, infortunio: $("#f_inf").value.trim(), active: $("#f_act").checked, note: $("#f_note").value };
    const salt = newId();
    const pub = { id: a.id, name, active: upd.active, salt, pinHash: await hashPin(salt, pin) };
    const roster = [...S.roster.filter(r => r.id !== a.id), pub];
    try {
      await db.saveAthlete(upd, roster);
      S.roster = roster; S.athletes = [...S.athletes.filter(x => x.id !== a.id), upd];
      dlg.close(); render(); toast("Salvato");
    } catch (e) { toast("Errore: " + e.message, 5000); }
  };
  if (id) $("#dl").onclick = async () => {
    if (!(await ask(`Eliminare ${a.name}? I suoi dati inviati restano nel database ma non saranno più visibili.`))) return;
    const roster = S.roster.filter(r => r.id !== id);
    await db.deleteAthlete(id, roster);
    S.roster = roster; S.athletes = S.athletes.filter(x => x.id !== id);
    dlg.close(); location.hash = "#rosa"; render();
  };
}

// ------------------------------------------------------------------ profilo giocatrice
function profileView() {
  const a = athlete(S.aid), E = entriesOf(a.id);
  const r = C.dayReport(a, E, S.date, manualCycles(a.id), jumpsOf(a.id));
  if (!canCiclo()) r.alerts = r.alerts.filter(x => x.kind !== "ciclo");
  const palestre = C.byType(E, "palestra").filter(e => e.date <= S.date);
  const lastLV = palestre.length ? C.loadVelocity(palestre[palestre.length - 1].data.sets, a.mvt || DEFAULT_MVT) : null;
  const ph = C.PHASES[r.phase.key];
  const nN = notesOf(a.id).length;
  const tabs = [["mon", "Benessere"], ["load", "Carico"], ["jump", "Salti"], ["vbt", "Squat F-V"], ...(canCiclo() ? [["ciclo", "Ciclo"]] : []), ["note", `Note${nN ? " (" + nN + ")" : ""}`], ["raw", "Dati inviati"]];
  if (!tabs.some(t => t[0] === S.tab)) S.tab = "mon";
  shell(`
    <div class="row" style="margin-bottom:10px"><a href="#profili" class="btn ghost sm">← Profili</a>
      <div class="avatar">${esc(initials(a.name))}</div>
      <div style="flex:1"><h1 style="margin:0">${esc(a.name)} ${pill(a.stato || "Disponibile", ATHLETE_STATUS[a.stato || "Disponibile"])}</h1>
        <div class="small mut">${[a.ruolo, ageOf(a) != null ? ageOf(a) + " anni" : null, a.altezza ? a.altezza + " cm" : null, a.peso ? fmtN(a.peso) + " kg" : null].filter(Boolean).map(esc).join(" · ")}</div></div>
      ${isAdmin() ? `<a class="btn ghost sm" href="#test">+ Test</a><button class="ghost sm" id="ed">Modifica</button>` : ""}</div>
    ${a.infortunio ? `<div class="card" style="border-color:var(--bad)"><b>🩹 Infortunio / note mediche:</b> ${esc(a.infortunio)}</div>` : ""}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><div class="v">${r.h ?? "—"}<span class="small mut">/28</span></div><div class="l">Hooper oggi ${r.base.n >= 7 ? `· media ${fmtN(r.base.mean)}` : ""}</div></div>
      <div class="kpi"><div class="v">${r.ac.ratio != null ? fmtN(r.ac.ratio, 2) : "—"}</div><div class="l">ACWR (acuto ${Math.round(r.ac.acute)} / cronico ${Math.round(r.ac.chronicWeek)} UA)</div></div>
      <div class="kpi"><div class="v">${lastLV?.e1rm ? fmtN(lastLV.e1rm, 0) + " kg" : "—"}</div><div class="l">1RM stimato ultima seduta</div></div>
      ${canCiclo() ? `<div class="kpi"><div class="v" style="color:${ph.color}">${ph.label}</div><div class="l">${r.phase.day ? `Giorno ${r.phase.day} di ~${r.phase.length}` : "Fase ciclo"}</div></div>`
        : `<div class="kpi"><div class="v">${r.cmj ? fmtN(r.cmj.last.jumpHeight) + " cm" : "—"}</div><div class="l">Ultimo CMJ</div></div>`}
    </div>
    ${r.alerts.length ? `<div class="card">${r.alerts.map(x => pill(x.txt, x.lvl)).join(" ")}</div>` : ""}
    <nav class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? "on" : ""}">${l}</button>`).join("")}
      <span style="flex:1"></span>${[30, 90, 365, 0].map(p => `<button data-p="${p}" class="sm ${S.period === p ? "on" : ""}">${p ? (p === 365 ? "12M" : p + "g") : "Tutto"}</button>`).join("")}</nav>
    <div id="tab"></div>`);
  if (isAdmin()) $("#ed").onclick = () => editAthlete(a.id);
  $$("[data-tab]").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; profileView(); });
  $$("[data-p]").forEach(b => b.onclick = () => { S.period = Number(b.dataset.p); profileView(); });
  const from = S.period ? C.addDays(S.date, -S.period + 1) : "0000";
  const inP = e => e.date >= from && e.date <= S.date;
  ({ mon: tabMon, load: tabLoad, jump: tabJump, vbt: tabVbt, ciclo: tabCiclo, note: tabNote, raw: tabRaw })[S.tab](a, E, inP, from);
}

function chart(id, cfg) {
  const el = document.getElementById(id); if (!el) return;
  Chart.defaults.color = "#8a9bbd"; Chart.defaults.borderColor = "#22304d";
  cfg.options = { maintainAspectRatio: false, responsive: true, interaction: { mode: "index", intersect: false }, ...cfg.options };
  charts.push(new Chart(el, cfg));
}
const days = (from, to) => { const out = []; for (let d = from; d <= to; d = C.addDays(d, 1)) out.push(d); return out; };

function tabMon(a, E, inP, from) {
  const M = C.byType(E, "mattina").filter(inP);
  const T = $("#tab");
  if (!M.length) { T.innerHTML = `<div class="card empty">Nessun questionario del mattino nel periodo.</div>`; return; }
  T.innerHTML = `<div class="grid g2">
    <div class="card"><h3>Hooper (sonno, fatica, stress, DOMS)</h3><div class="chart"><canvas id="c1"></canvas></div></div>
    <div class="card"><h3>Ore di sonno</h3><div class="chart"><canvas id="c2"></canvas></div></div></div>
    <div class="card scroll"><h3>Ultimi questionari</h3><table><thead><tr><th>Data</th><th>Hooper</th><th>Sonno</th><th>Ore</th><th>Fatica</th><th>Stress</th><th>DOMS</th><th>Zone DOMS</th>${canCiclo() ? "<th>Ciclo</th>" : ""}<th>Note</th></tr></thead>
    <tbody>${[...M].reverse().slice(0, 30).map(e => `<tr><td>${C.itDate(e.date)}</td><td><b>${C.hooper(e.data) ?? "—"}</b></td>
      ${["sonno", "oreSonno", "fatica", "stress", "doms"].map(k => `<td>${e.data[k] ?? "—"}</td>`).join("")}
      <td class="small">${esc((e.data.domsZone || []).join(", "))}${e.data.domsNote ? `<div class="mut">${esc(e.data.domsNote)}</div>` : ""}</td>
      ${canCiclo() ? `<td>${e.data.ciclo ? `🩸 ${esc(e.data.flusso || "")} ${esc((e.data.sintomi || []).join(", "))}` : ""}</td>` : ""}<td class="small">${esc(e.data.note || "")}</td></tr>`).join("")}</tbody></table></div>`;
  const L = M.map(e => C.itDate(e.date));
  const ds = (k, l, c) => ({ type: "bar", label: l, data: M.map(e => e.data[k]), backgroundColor: c, stack: "h" });
  chart("c1", { data: { labels: L, datasets: [
    ds("sonno", "Sonno", "#38bdf8"), ds("fatica", "Fatica", "#f59e0b"), ds("stress", "Stress", "#a855f7"), ds("doms", "DOMS", "#ef4444")] },
    options: { scales: { x: { stacked: true }, y: { stacked: true, min: 0, max: 28 } } } });
  chart("c2", { type: "line", data: { labels: L, datasets: [{ label: "Ore", data: M.map(e => e.data.oreSonno), borderColor: "#38bdf8", tension: .15 }] },
    options: { scales: { y: { suggestedMin: 4, suggestedMax: 10 } } } });
}

function tabLoad(a, E, inP, from) {
  const loads = C.dailyLoads(E);
  const first = Object.keys(loads).sort()[0];
  const T = $("#tab");
  if (!first) { T.innerHTML = `<div class="card empty">Nessuna seduta registrata.</div>`; return; }
  const D = days(from > first ? from : first, S.date);
  const sess = E.filter(e => (e.type === "pallavolo" || e.type === "palestra") && inP(e));
  T.innerHTML = `<div class="card"><h3>Carico giornaliero (RPE × minuti; partite: set × ${MIN_PER_SET} min) e ACWR</h3><div class="chart" style="height:300px"><canvas id="c1"></canvas></div>
    <p class="small mut">ACWR = carico ultimi 7 giorni / media settimanale ultimi 28 giorni (calcolato dopo 21 giorni di dati). Fascia di riferimento 0,8–1,5.</p></div>
    <div class="card scroll"><h3>Sedute</h3><table><thead><tr><th>Data</th><th>Tipo</th><th>RPE</th><th>Min / set</th><th>Carico</th><th>Dolore</th><th>Note</th></tr></thead>
    <tbody>${[...sess].reverse().slice(0, 40).map(e => `<tr><td>${C.itDate(e.date)}</td><td>${QUESTIONNAIRES[e.type].icon} ${esc(e.data.tipo || e.data.esercizio || QUESTIONNAIRES[e.type].title)}</td>
      <td>${e.data.rpe ?? "—"}</td><td>${e.data.durata != null ? e.data.durata + " min" : e.data.set != null ? e.data.set + " set" : "—"}</td><td><b>${Math.round(C.sessionLoad(e.data))}</b></td>
      <td>${e.data.dolore ? pill(`${e.data.doloreInt ?? "?"}/10 ${(e.data.doloreZona || []).join(", ")}`, Number(e.data.doloreInt) >= 4 ? "high" : "mid") : ""}</td><td class="small">${esc(e.data.note || "")}</td></tr>`).join("")}</tbody></table></div>`;
  chart("c1", { data: { labels: D.map(C.itDate), datasets: [
    { type: "bar", label: "Carico (UA)", data: D.map(d => loads[d] || 0), backgroundColor: "#0ea5e9", yAxisID: "y" },
    { type: "line", label: "ACWR", data: D.map(d => { const r = C.acwr(loads, d).ratio; return r == null ? null : C.round(r, 2); }), borderColor: "#f59e0b", yAxisID: "y1", tension: .15, pointRadius: 0 }] },
    options: { scales: { y: { beginAtZero: true, title: { display: true, text: "UA" } }, y1: { position: "right", suggestedMin: 0.5, suggestedMax: 2, grid: { drawOnChartArea: false } } } } });
}

function tabVbt(a, E, inP) {
  const all = C.byType(E, "palestra").filter(inP);
  const T = $("#tab");
  if (!all.length) { T.innerHTML = `<div class="card empty">Nessuna seduta in palestra nel periodo.</div>`; return; }
  const exName = e => { const x = String(e.data.esercizio || "Squat").trim(); return x[0].toUpperCase() + x.slice(1).toLowerCase(); };
  const exs = [...new Set(all.map(exName))];
  if (!exs.includes(S.exercise)) S.exercise = exs[0];
  const P = all.filter(e => exName(e) === S.exercise);
  const mvt = a.mvt || DEFAULT_MVT;
  const rows = P.map(e => ({ e, lv: C.loadVelocity(e.data.sets, mvt) }));
  const last = rows[rows.length - 1];
  // carico più usato → andamento della velocità a quel carico
  const cnt = {}; P.forEach(e => C.cleanSets(e.data.sets).forEach(s => cnt[s.load] = (cnt[s.load] || 0) + 1));
  const refLoad = Number(Object.entries(cnt).sort((x, y) => y[1] - x[1])[0]?.[0]);
  T.innerHTML = `<div class="row" style="margin-bottom:10px">${exs.map(x => `<button class="sm ${x === S.exercise ? "" : "ghost"}" data-ex="${esc(x)}">${esc(x)}</button>`).join("")}
      <span class="mut small">MVT ${fmtN(mvt, 2)} m/s</span></div>
    <div class="grid g2">
      <div class="card"><h3>Profilo carico-velocità · ${C.itDate(last.e.date)}</h3><div class="chart"><canvas id="c1"></canvas></div>
        <p class="small mut">${last.lv.fit ? `v = ${fmtN(last.lv.fit.intercept, 3)} ${last.lv.fit.slope < 0 ? "−" : "+"} ${fmtN(Math.abs(last.lv.fit.slope), 4)}·kg · R² ${fmtN(last.lv.fit.r2, 2)}` : "Servono almeno 2 carichi diversi per il profilo."}</p></div>
      <div class="card"><h3>Profilo ultima seduta</h3>${last.lv.fit ? `<div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
          <div class="kpi"><div class="v">${last.lv.e1rm ? fmtN(last.lv.e1rm, 0) + " kg" : "—"}</div><div class="l">1RM stimato (MVT ${fmtN(mvt, 2)})</div></div>
          <div class="kpi"><div class="v">${fmtN(last.lv.v0, 2)} m/s</div><div class="l">v0 (velocità a carico zero)</div></div>
          ${TARGET_VELOCITIES.map(t => `<div class="kpi"><div class="v">${fmtN(last.lv.loadAt(t.v), 1)} kg</div><div class="l">Squat @ ${fmtN(t.v, 1)} m/s · ${esc(t.label)}</div></div>`).join("")}
        </div>` : `<p class="mut">Servono almeno 2 carichi diversi nella stessa seduta.</p>`}</div>
      <div class="card"><h3>1RM stimato nel tempo</h3><div class="chart"><canvas id="c2"></canvas></div></div>
      <div class="card"><h3>Velocità a ${fmtN(refLoad)} kg (carico più usato)</h3><div class="chart"><canvas id="c3"></canvas></div></div>
    </div>
    <div class="card scroll"><h3>Sedute</h3><table><thead><tr><th>Data</th><th>Serie (kg @ m/s)</th><th>1RM stim.</th><th>R²</th><th>RPE</th><th>Fonte</th><th></th></tr></thead>
    <tbody>${[...rows].reverse().map(({ e, lv }) => `<tr><td>${C.itDate(e.date)}</td>
      <td class="small">${C.cleanSets(e.data.sets).map(s => `${fmtN(s.load)}@${fmtN(s.vel, 2)}`).join(" · ")}</td>
      <td><b>${lv.e1rm ? fmtN(lv.e1rm, 0) + " kg" : "—"}</b></td><td>${lv.fit ? fmtN(lv.fit.r2, 2) : "—"}</td><td>${e.data.rpe ?? "—"}</td>
      <td class="small mut">${SRC[e.source] || "Giocatrice"}${isAdmin() && e.source ? ` <button class="danger sm" data-dv="${e.id}">✕</button>` : ""}</td>
      <td>${lv.fit && lv.fit.r2 < 0.9 ? pill("profilo poco affidabile", "info") : ""}</td></tr>`).join("")}</tbody></table>
    <p class="small mut">Seduta = per ogni carico la ripetizione più veloce. 1RM stimato = carico al quale la retta carico-velocità incontra la MVT. Affidabile con ≥3 carichi ben distanziati e R² ≥ 0,9.</p></div>`;
  $$("[data-ex]").forEach(b => b.onclick = () => { S.exercise = b.dataset.ex; profileView(); });
  $$("[data-dv]").forEach(b => b.onclick = async () => { if (!(await ask("Eliminare questa seduta importata?"))) return; await db.deleteVbt(b.dataset.dv); S.vbt = S.vbt.filter(v => v.id !== b.dataset.dv); profileView(); });
  const pts = last.lv.pts;
  const fitLine = last.lv.fit ? (() => { const xs = [Math.min(...pts.map(p => p.x)), last.lv.e1rm || Math.max(...pts.map(p => p.x))];
    return xs.map(x => ({ x, y: last.lv.fit.intercept + last.lv.fit.slope * x })); })() : [];
  chart("c1", { type: "scatter", data: { datasets: [
    { label: "Serie", data: pts, backgroundColor: "#38bdf8", pointRadius: 6 },
    { label: "Retta", data: fitLine, showLine: true, borderColor: "#f59e0b", pointRadius: 0, borderDash: [5, 4] }] },
    options: { interaction: { mode: "nearest" }, scales: { x: { title: { display: true, text: "kg" } }, y: { title: { display: true, text: "m/s" }, min: 0 } } } });
  const withE = rows.filter(x => x.lv.e1rm);
  chart("c2", { type: "line", data: { labels: withE.map(x => C.itDate(x.e.date)), datasets: [{ label: "1RM stimato (kg)", data: withE.map(x => C.round(x.lv.e1rm, 1)), borderColor: "#22c55e", tension: .15 }] } });
  const atRef = P.map(e => ({ d: e.date, v: Math.max(0, ...C.cleanSets(e.data.sets).filter(s => Math.abs(s.load - refLoad) <= 1).map(s => s.vel)) })).filter(x => x.v > 0);
  chart("c3", { type: "line", data: { labels: atRef.map(x => C.itDate(x.d)), datasets: [{ label: "m/s", data: atRef.map(x => x.v), borderColor: "#a855f7", tension: .15 }] } });
}

function tabCiclo(a, E, inP) {
  const M = C.byType(E, "mattina");
  const manual = S.cycles.filter(c => c.athleteId === a.id);
  const starts = C.cycleStarts(M, manual.map(c => c.start));
  const T = $("#tab");
  if (a.contraccezione) { T.innerHTML = `<div class="card">Contraccezione ormonale indicata nella scheda: le fasi non vengono stimate.</div>`; return; }
  // tabella per fase sul periodo selezionato
  const loads = C.dailyLoads(E);
  const acc = {};
  const mvt = a.mvt || DEFAULT_MVT;
  const dates = [...new Set(E.filter(inP).map(e => e.date))];
  for (const d of dates) {
    const k = C.cyclePhase(d, starts, a).key; if (k === "nd") continue;
    const o = acc[k] ||= { n: 0, h: [], doms: [], ore: [], load: [], e1: [] };
    o.n++;
    const m = C.onDate(E, d, "mattina");
    if (m) { const h = C.hooper(m.data); if (h != null) o.h.push(h); if (m.data.doms != null) o.doms.push(m.data.doms); if (m.data.oreSonno != null) o.ore.push(m.data.oreSonno); }
    if (loads[d]) o.load.push(loads[d]);
    const g = C.onDate(E, d, "palestra"); if (g) { const lv = C.loadVelocity(g.data.sets, mvt); if (lv.e1rm) o.e1.push(lv.e1rm); }
  }
  const avg = x => x.length ? x.reduce((s, y) => s + y, 0) / x.length : null;
  const order = ["mestruale", "follicolare", "ovulatoria", "luteale"];
  const ph = C.cyclePhase(S.date, starts, a);
  T.innerHTML = `<div class="grid g2">
    <div class="card"><h3>Oggi</h3><p style="font-size:1.3rem;color:${C.PHASES[ph.key].color}"><b>${C.PHASES[ph.key].label}</b> ${ph.day ? `· giorno ${ph.day}` : ""}</p>
      <p class="mut small">Durata media del ciclo: ${C.cycleLength(starts)} giorni${starts.length < 3 ? " (valore standard, servono almeno 3 cicli registrati)" : ""}.
      ${starts.length ? `Prossimo ciclo previsto: ${C.itDate(C.addDays(starts[starts.length - 1], C.cycleLength(starts)))}.` : ""}</p>
      <p class="small mut">Stima per calendario (non misura ormonale): da usare come indicazione, non per decisioni cliniche.</p></div>
    <div class="card"><h3>Inizi del ciclo</h3>
      ${isAdmin() ? `<div class="row" style="margin-bottom:10px"><input type="date" id="cs" style="max-width:180px"><button class="sm" id="addc">+ Aggiungi inizio</button></div>` : ""}
      <ul class="clean">${[...starts].reverse().map(s => {
        const man = manual.find(c => c.start === s);
        return `<li style="margin:4px 0">${C.itDateLong(s)} ${man ? (isAdmin() ? `<button class="ghost sm" data-dc="${man.id}">✕</button>` : "") : `<span class="small mut">(dal questionario)</span>`}</li>`;
      }).join("") || `<li class="mut">Nessuno: arrivano dal questionario del mattino ("Hai il ciclo oggi?") o puoi aggiungerli qui.</li>`}</ul></div></div>
    <div class="card scroll"><h3>Performance per fase (periodo selezionato)</h3><table><thead><tr><th>Fase</th><th>Giorni</th><th>Hooper medio</th><th>DOMS medio</th><th>Ore sonno</th><th>Carico medio/seduta-giorno</th><th>1RM stim. medio</th></tr></thead>
    <tbody>${order.map(k => { const o = acc[k]; return `<tr><td><span class="pill" style="background:${C.PHASES[k].color}33;color:${C.PHASES[k].color}">${C.PHASES[k].label}</span></td>
      ${o ? `<td>${o.n}</td><td>${fmtN(avg(o.h))}</td><td>${fmtN(avg(o.doms))}</td><td>${fmtN(avg(o.ore))}</td><td>${fmtN(avg(o.load), 0)}</td><td>${o.e1.length ? fmtN(avg(o.e1), 0) + " kg" : "—"}</td>` : `<td colspan="6" class="mut">nessun dato</td>`}</tr>`; }).join("")}</tbody></table></div>`;
  if ($("#addc")) $("#addc").onclick = async () => {
    const v = $("#cs").value; if (!v) return toast("Scegli una data");
    await db.addCycle({ athleteId: a.id, start: v, createdAt: Date.now() });
    S.cycles = await db.listCycles(); profileView();
  };
  $$("[data-dc]").forEach(b => b.onclick = async () => { await db.deleteCycle(b.dataset.dc); S.cycles = await db.listCycles(); profileView(); });
}

function tabRaw(a, E, inP) {
  const L = E.filter(inP).reverse();
  $("#tab").innerHTML = `<div class="card scroll"><h3>Tutti gli invii (${L.length})</h3><table><thead><tr><th>Data</th><th>Tipo</th><th>Inviato</th><th>Contenuto</th><th></th></tr></thead>
    <tbody>${L.map(e => `<tr><td>${C.itDate(e.date)}</td><td>${QUESTIONNAIRES[e.type]?.icon || ""} ${esc(QUESTIONNAIRES[e.type]?.title || e.type)}</td>
      <td class="small mut">${e.createdAt ? new Date(e.createdAt).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</td>
      <td class="small">${esc(Object.entries(e.data).filter(([k]) => canCiclo() || !["ciclo", "flusso", "sintomi"].includes(k)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.map(x => typeof x === "object" ? `${x.load}@${x.vel}` : x).join(", ") : v}`).join(" · "))}</td>
      <td class="row">${isAdmin() && !e.source ? `<button class="ghost sm" data-me="${e.id}">Modifica</button><button class="danger sm" data-del="${e.id}">Elimina</button>` : e.source ? `<span class="small mut">${esc(SRC[e.source] || "")}</span>` : ""}</td></tr>`).join("")}</tbody></table>
    <p class="small mut">Se una giocatrice invia due volte lo stesso questionario nello stesso giorno, vale l'ultimo.</p></div>`;
  $$("[data-me]").forEach(b => b.onclick = () => editEntry(S.entries.find(e => e.id === b.dataset.me)));
  $$("[data-del]").forEach(b => b.onclick = async () => {
    if (!(await ask("Eliminare definitivamente questo invio?"))) return;
    await db.deleteEntry(b.dataset.del); S.entries = S.entries.filter(e => e.id !== b.dataset.del); profileView();
  });
}

function tabJump(a, E, inP) {
  const J = jumpsOf(a.id).filter(inP);
  const T = $("#tab");
  if (!J.length) { T.innerHTML = `<div class="card empty">Nessun salto nel periodo.<br><span class="small">Arrivano dalle pedane VALD, dal menu Test o dal questionario palestra delle giocatrici.</span></div>`; return; }
  const types = [...new Set(J.map(j => (j.testType || "CMJ").toUpperCase()))];
  if (!types.includes(S.jtype)) S.jtype = types.includes("CMJ") ? "CMJ" : types[0];
  const L = C.jumpSeries(J, S.jtype);
  const st = C.jumpStatus(jumpsOf(a.id), S.date, S.jtype);
  T.innerHTML = `<div class="row" style="margin-bottom:10px">${types.map(t => `<button class="sm ${t === S.jtype ? "" : "ghost"}" data-jt="${esc(t)}">${esc(t)}</button>`).join("")}
      ${st ? `<span class="mut small">Ultimo ${fmtN(st.last.jumpHeight)} cm (${C.itDate(st.last.date)})${st.n >= 3 ? ` · media precedenti ${fmtN(st.base)} cm · ${st.pct >= 0 ? "+" : ""}${fmtN(st.pct, 1)}%` : ""}</span>` : ""}</div>
    <div class="grid g2">
      <div class="card"><h3>Altezza salto (cm)</h3><div class="chart"><canvas id="c1"></canvas></div></div>
      <div class="card"><h3>RSI modificato e potenza di picco / kg</h3><div class="chart"><canvas id="c2"></canvas></div></div></div>
    <div class="card scroll"><h3>Sessioni</h3><table><thead><tr><th>Data</th><th>Test</th><th>Altezza (cm)</th><th>RSImod</th><th>Peak power (W)</th><th>PP/kg (W/kg)</th><th>Peso (kg)</th><th>Prove</th><th>Fonte</th>${isAdmin() ? "<th></th>" : ""}</tr></thead>
    <tbody>${[...J].sort((x, y) => y.date.localeCompare(x.date)).map(j => `<tr><td>${C.itDate(j.date)}</td><td>${esc(j.testType || "CMJ")}</td><td><b>${fmtN(j.jumpHeight)}</b></td>
      <td>${fmtN(j.rsiMod, 2)}</td><td>${fmtN(j.pp ?? (j.ppBM && j.bodyweight ? j.ppBM * j.bodyweight : null), 0)}</td><td>${fmtN(j.ppBM, 1)}</td><td>${fmtN(j.bodyweight, 1)}</td><td>${j.trials ?? "—"}</td><td class="small mut">${esc(SRC[j.source] || j.source || "")}</td>
      ${isAdmin() ? `<td>${j.source === "giocatrice" ? "" : `<button class="danger sm" data-dj="${j.id}">✕</button>`}</td>` : ""}</tr>`).join("")}</tbody></table>
    <p class="small mut">Per ogni giorno si tiene la prova migliore (salto più alto). L'allarme scatta se il CMJ è ≥7% sotto la media delle 6 sessioni precedenti.</p></div>`;
  $$("[data-jt]").forEach(b => b.onclick = () => { S.jtype = b.dataset.jt; profileView(); });
  $$("[data-dj]").forEach(b => b.onclick = async () => { if (!(await ask("Eliminare questo salto?"))) return; await db.deleteJump(b.dataset.dj); S.jumps = S.jumps.filter(j => j.id !== b.dataset.dj); profileView(); });
  const lab = L.map(j => C.itDate(j.date));
  const roll = L.map((j, i) => { const p = L.slice(Math.max(0, i - 6), i).map(x => x.jumpHeight); return p.length >= 3 ? C.round(p.reduce((s, x) => s + x, 0) / p.length, 1) : null; });
  chart("c1", { type: "line", data: { labels: lab, datasets: [
    { label: "Altezza (cm)", data: L.map(j => j.jumpHeight), borderColor: "#38bdf8", tension: .15 },
    { label: "Media 6 precedenti", data: roll, borderColor: "#64748b", borderDash: [5, 4], pointRadius: 0 }] } });
  chart("c2", { type: "line", data: { labels: lab, datasets: [
    { label: "RSImod", data: L.map(j => j.rsiMod), borderColor: "#22c55e", yAxisID: "y", tension: .15 },
    { label: "PP/kg", data: L.map(j => j.ppBM), borderColor: "#f59e0b", yAxisID: "y1", tension: .15 }] },
    options: { scales: { y: { title: { display: true, text: "RSImod" } }, y1: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "W/kg" } } } } });
}

// ------------------------------------------------------------------ calendario
function calView() {
  S.week ||= monday(S.date);
  const days7 = Array.from({ length: 7 }, (_, i) => C.addDays(S.week, i));
  const ev = S.events.filter(e => e.date >= S.week && e.date <= days7[6]);
  const fmtD = d => C.parse(d).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "short" });
  shell(`
    <div class="row" style="margin-bottom:12px"><h1 style="margin:0;flex:1">📅 Calendario</h1>
      <button class="ghost sm" id="pw">← Settimana prima</button>
      <span><b>${C.itDate(S.week)} – ${C.itDate(days7[6])}</b></span>
      <button class="ghost sm" id="nw">Settimana dopo →</button>
      <button class="ghost sm" id="tw">Oggi</button>
      <button class="sm" id="ne">+ Nuovo impegno</button></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      ${days7.map(d => {
        const l = ev.filter(e => e.date === d).sort((x, y) => (x.start || "").localeCompare(y.start || ""));
        return `<div class="card" style="padding:12px;${d === C.today() ? "border-color:var(--acc)" : ""}">
          <div class="row" style="margin-bottom:8px"><b style="flex:1;text-transform:capitalize">${fmtD(d)}</b><button class="ghost sm" data-add="${d}" title="Aggiungi">+</button></div>
          ${l.map(e => `<div data-ev="${e.id}" style="cursor:pointer;border-left:4px solid ${EVENT_TYPES[e.type] || "#64748b"};background:var(--panel2);border-radius:8px;padding:6px 8px;margin-bottom:6px">
            <div class="small mut">${esc(e.start || "")}${e.end ? "–" + esc(e.end) : ""} ${esc(e.type)}</div><div><b>${esc(e.title)}</b></div>
            ${e.place ? `<div class="small mut">📍 ${esc(e.place)}</div>` : ""}${e.note ? `<div class="small">${esc(e.note)}</div>` : ""}
            ${e.createdBy ? `<div class="small mut">da ${esc(e.createdBy)}</div>` : ""}</div>`).join("") || `<div class="small mut">—</div>`}
        </div>`;
      }).join("")}
    </div>
    <div class="row"><button class="ghost sm" id="cp">Copia questa settimana nella successiva</button>
      <span class="small mut">Gli impegni sono visibili anche alle giocatrici nel loro portale.</span></div>`);
  const go = n => { S.week = C.addDays(S.week, n); calView(); };
  $("#pw").onclick = () => go(-7); $("#nw").onclick = () => go(7); $("#tw").onclick = () => { S.week = monday(C.today()); calView(); };
  $("#ne").onclick = () => editEvent({ date: C.today() >= S.week && C.today() <= days7[6] ? C.today() : S.week });
  $$("[data-add]").forEach(b => b.onclick = () => editEvent({ date: b.dataset.add }));
  $$("[data-ev]").forEach(b => b.onclick = () => editEvent(S.events.find(e => e.id === b.dataset.ev)));
  $("#cp").onclick = async () => {
    if (!ev.length) return toast("Questa settimana è vuota");
    if (!(await ask(`Copiare ${ev.length} impegni nella settimana successiva?`))) return;
    for (const e of ev) { const { id, ...rest } = e; await db.saveEvent({ ...rest, date: C.addDays(e.date, 7), createdBy: S.user.name || S.user.email }); }
    S.events = await db.listEvents(); go(7); toast("Settimana copiata");
  };
}

function editEvent(e) {
  const isNew = !e.id;
  dlg.innerHTML = `<h2>${isNew ? "Nuovo impegno" : "Modifica impegno"}</h2>
    <label class="f"><span>Titolo</span><input id="e_t" value="${esc(e.title || "")}" placeholder="es. Allenamento tecnico, Partita vs Brembate"></label>
    <label class="f"><span>Tipo</span><select id="e_ty">${Object.keys(EVENT_TYPES).map(t => `<option ${t === e.type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <div class="row"><label class="f" style="flex:1"><span>Giorno</span><input type="date" id="e_d" value="${e.date || ""}"></label>
      <label class="f"><span>Dalle</span><input type="time" id="e_s" value="${e.start || ""}"></label>
      <label class="f"><span>Alle</span><input type="time" id="e_e" value="${e.end || ""}"></label></div>
    <label class="f"><span>Luogo</span><input id="e_p" value="${esc(e.place || "")}" placeholder="Palestra, campo…"></label>
    <label class="f"><span>Note</span><textarea id="e_n" rows="2">${esc(e.note || "")}</textarea></label>
    ${isNew ? `<label class="row f"><input type="checkbox" id="e_r"> <span style="margin:0">Ripeti ogni settimana per</span> <input type="number" id="e_rn" value="4" min="2" max="20" style="width:70px"> <span style="margin:0">settimane</span></label>` : ""}
    <div class="row"><button id="e_ok">Salva</button><button class="ghost" id="e_x">Annulla</button>
      ${isNew ? "" : `<button class="ghost" id="e_dup">Duplica</button><span style="flex:1"></span><button class="danger" id="e_del">Elimina</button>`}</div>`;
  dlg.showModal();
  $("#e_x").onclick = () => dlg.close();
  const read = () => ({ title: $("#e_t").value.trim(), type: $("#e_ty").value, date: $("#e_d").value, start: $("#e_s").value, end: $("#e_e").value,
    place: $("#e_p").value.trim(), note: $("#e_n").value.trim(), createdBy: e.createdBy || S.user.name || S.user.email, updatedAt: Date.now() });
  $("#e_ok").onclick = async () => {
    const v = read(); if (!v.title || !v.date) return toast("Servono titolo e giorno");
    try {
      const n = isNew && $("#e_r").checked ? Math.min(20, Math.max(2, Number($("#e_rn").value) || 4)) : 1;
      for (let i = 0; i < n; i++) await db.saveEvent({ ...v, ...(isNew ? {} : { id: e.id }), date: C.addDays(v.date, 7 * i) });
      S.events = await db.listEvents(); dlg.close(); render(); toast("Salvato");
    } catch (err) { toast("Errore: " + err.message, 5000); }
  };
  if (!isNew) {
    $("#e_dup").onclick = () => { dlg.close(); const { id, ...rest } = read(); editEvent({ ...rest, createdBy: null }); };
    $("#e_del").onclick = async () => { if (!(await ask("Eliminare l'impegno?"))) return; await db.deleteEvent(e.id); S.events = await db.listEvents(); dlg.close(); render(); };
  }
}

function importDialog(file) {
  return readTable(file).then(rows => new Promise(done => {
    const kind = rows.length ? detectKind(rows[0]) : null;
    if (!kind) { toast(`${file.name}: formato non riconosciuto. Mandami il file e aggiungo il formato.`, 7000); return done(); }
    if (kind === "vbt") return importVbt(file, rows, done);
    let list;
    try { list = buildJumps(rows, S.athletes); } catch (e) { toast(e.message, 6000); return done(); }
    if (!list.length) { toast("Nessun salto trovato nel file"); return done(); }
    const opts = id => `<option value="">— non importare —</option>` + active().map(a => `<option value="${a.id}" ${a.id === id ? "selected" : ""}>${esc(a.name)}</option>`).join("");
    dlg.style.maxWidth = "820px";
    dlg.innerHTML = `<h2>Importa salti (${list.length})</h2>
      <p class="small mut">Controlla l'abbinamento dei nomi. Per i nomi non riconosciuti scegli la giocatrice: la prossima volta lo ricorderà.</p>
      <div class="scroll" style="max-height:55vh"><table><thead><tr><th>Nome nel file</th><th>Giocatrice</th><th>Data</th><th>Test</th><th>Altezza</th><th>RSImod</th><th>PP/kg</th></tr></thead>
      <tbody>${list.map((j, i) => `<tr><td>${esc(j.name)}</td><td><select data-i="${i}" style="min-width:160px">${opts(j.athleteId)}</select></td><td>${C.itDate(j.date)}</td><td>${esc(j.testType)}</td>
        <td>${fmtN(j.jumpHeight)}</td><td>${fmtN(j.rsiMod, 2)}</td><td>${fmtN(j.ppBM)}</td></tr>`).join("")}</tbody></table></div>
      <div class="row" style="margin-top:12px"><button id="j_ok">Importa</button><button class="ghost" id="j_x">Annulla</button></div>`;
    dlg.showModal();
    $("#j_x").onclick = () => { dlg.close(); dlg.style.maxWidth = ""; done(); };
    $("#j_ok").onclick = async () => {
      $$("select[data-i]", dlg).forEach(s => list[s.dataset.i].athleteId = s.value || null);
      const ok = list.filter(j => j.athleteId);
      // ricorda il nome VALD per le giocatrici abbinate a mano
      for (const j of ok) { const a = athlete(j.athleteId); if (a && !a.valdName && a.name.toLowerCase() !== j.name.toLowerCase()) { a.valdName = j.name; await db.saveAthlete(a, S.roster); } }
      await db.saveJumps(ok.map(({ name, ...j }) => ({ ...j, id: `csv_${j.athleteId}_${j.date}_${j.testType}`.replace(/[^\w-]/g, "_"), importedAt: Date.now() })));
      S.jumps = await db.listJumps(); dlg.close(); dlg.style.maxWidth = ""; toast(`Importati ${ok.length} salti`); done();
    };
  })).catch(e => toast(`${file.name}: ${e.message}`, 6000));
}

function importVbt(file, rows, done) {
  let list;
  try { list = buildVbt(rows, S.athletes, sourceFromName(file.name)); } catch (e) { toast(e.message, 6000); return done(); }
  if (!list.length) { toast("Nessuna serie trovata nel file"); return done(); }
  const opts = id => `<option value="">— non importare —</option>` + active().map(a => `<option value="${a.id}" ${a.id === id ? "selected" : ""}>${esc(a.name)}</option>`).join("");
  const srcs = { gymaware: "GymAware", vitruve: "Vitruve", file: "Altro encoder" };
  dlg.style.maxWidth = "860px";
  dlg.innerHTML = `<h2>Importa sedute VBT (${list.length})</h2>
    <div class="row small"><span class="mut">Fonte:</span><select id="v_src" style="width:auto">${Object.entries(srcs).map(([k, l]) => `<option value="${k}" ${k === list[0].source ? "selected" : ""}>${l}</option>`).join("")}</select>
      <span class="mut">Per ogni carico si tiene la ripetizione con la velocità media più alta.</span></div>
    <div class="scroll" style="max-height:55vh;margin-top:8px"><table><thead><tr><th>Nome nel file</th><th>Giocatrice</th><th>Data</th><th>Esercizio</th><th>Carichi (kg @ m/s)</th><th>Rip.</th></tr></thead>
    <tbody>${list.map((v, i) => `<tr><td>${esc(v.name)}</td><td><select data-i="${i}" style="min-width:160px">${opts(v.athleteId)}</select></td><td>${C.itDate(v.date)}</td><td>${esc(v.exercise)}</td>
      <td class="small">${v.sets.map(s => `${fmtN(s.load)}@${fmtN(s.vel, 2)}`).join(" · ")}</td><td>${v.reps}</td></tr>`).join("")}</tbody></table></div>
    <div class="row" style="margin-top:12px"><button id="v_ok">Importa</button><button class="ghost" id="v_x">Annulla</button></div>`;
  dlg.showModal();
  $("#v_x").onclick = () => { dlg.close(); dlg.style.maxWidth = ""; done(); };
  $("#v_ok").onclick = async () => {
    $$("select[data-i]", dlg).forEach(s => list[s.dataset.i].athleteId = s.value || null);
    const src = $("#v_src").value, ok = list.filter(v => v.athleteId);
    for (const v of ok) { const a = athlete(v.athleteId); if (a && !a.valdName && a.name.toLowerCase() !== v.name.toLowerCase()) { a.valdName = v.name; await db.saveAthlete(a, S.roster); } }
    await db.saveVbt(ok.map(({ name, ...v }) => ({ ...v, source: src, id: `${src}_${v.athleteId}_${v.date}_${v.exercise}`.replace(/[^\w-]/g, "_"), importedAt: Date.now() })));
    S.vbt = await db.listVbt(); dlg.close(); dlg.style.maxWidth = ""; toast(`Importate ${ok.length} sedute`); done();
  };
}

// ------------------------------------------------------------------ profili (tutte le giocatrici)
function profiliView() {
  const q = (S.pq || "").toLowerCase();
  const list = active().filter(a => !q || a.name.toLowerCase().includes(q) || (a.ruolo || "").toLowerCase().includes(q));
  const cards = list.map(a => {
    const E = entriesOf(a.id), J = C.jumpSeries(jumpsOf(a.id).filter(j => j.date <= S.date));
    const last6 = J.slice(-6).map(j => j.jumpHeight), cmjAvg = last6.length ? last6.reduce((s, x) => s + x, 0) / last6.length : null;
    const gym = C.byType(E, "palestra").filter(e => e.date <= S.date && C.cleanSets(e.data.sets).length >= 2);
    const lv = gym.length ? C.loadVelocity(gym[gym.length - 1].data.sets, a.mvt || DEFAULT_MVT) : null;
    const m = C.onDate(E, S.date, "mattina"), h = m ? C.hooper(m.data) : null;
    return `<a class="pcard" href="#atleta-${a.id}">
      <div class="row"><div class="avatar">${esc(initials(a.name))}</div><div style="flex:1"><b>${esc(a.name)}</b><div class="small mut">${esc(a.ruolo || "")}</div></div>
        ${pill(a.stato || "Disponibile", ATHLETE_STATUS[a.stato || "Disponibile"])}</div>
      ${a.infortunio ? `<div class="small" style="color:#fca5a5;margin-top:8px">🩹 ${esc(a.infortunio)}</div>` : ""}
      <div class="stats">
        <div><span class="mut">CMJ media</span><b>${cmjAvg ? fmtN(cmjAvg) + " cm" : "—"}</b></div>
        <div><span class="mut">Ultimo CMJ</span><b>${J.length ? fmtN(J[J.length - 1].jumpHeight) + " cm" : "—"}</b></div>
        <div><span class="mut">1RM squat stim.</span><b>${lv?.e1rm ? fmtN(lv.e1rm, 0) + " kg" : "—"}</b></div>
        <div><span class="mut">Hooper oggi</span><b>${h ?? "—"}</b></div>
        ${TARGET_VELOCITIES.map(t => `<div><span class="mut">Squat @ ${fmtN(t.v, 1)} m/s</span><b>${lv?.fit ? fmtN(lv.loadAt(t.v), 0) + " kg" : "—"}</b></div>`).join("")}
      </div></a>`;
  }).join("");
  shell(`<div class="row" style="margin-bottom:12px"><h1 style="margin:0;flex:1">Profili giocatrici</h1>
      <input id="pq" placeholder="Cerca per nome o ruolo" value="${esc(S.pq || "")}" style="max-width:260px"></div>
    ${list.length ? `<div class="pcards">${cards}</div>` : `<div class="card empty">Nessuna giocatrice.</div>`}`);
  const inp = $("#pq"); inp.oninput = () => { S.pq = inp.value; profiliView(); const n = $("#pq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
}

// ------------------------------------------------------------------ inserimento test (amministratore)
const parseSets = t => [...String(t || "").matchAll(/(\d+(?:[.,]\d+)?)\s*[@x×:\/]\s*(\d+(?:[.,]\d+)?)/g)]
  .map(m => ({ load: Number(m[1].replace(",", ".")), vel: Number(m[2].replace(",", ".")) })).filter(s => s.load > 0 && s.vel > 0 && s.vel < 3);
const setsText = sets => (sets || []).map(s => `${s.load}@${s.vel}`).join(" ");

function testView() {
  S.tdate ||= S.date;
  const L = active(), d = S.tdate;
  const jOn = id => S.jumps.find(j => j.athleteId === id && j.date === d && (j.testType || "CMJ") === "CMJ");
  const vOn = id => S.vbt.find(v => v.athleteId === id && v.date === d && /squat/i.test(v.exercise));
  shell(`
    <div class="row" style="margin-bottom:12px"><h1 style="margin:0;flex:1">🧪 Inserisci test</h1>
      <label class="row"><span class="mut">Giorno</span><input type="date" id="td" value="${d}" style="width:auto"></label></div>
    <div class="card"><h2>📥 Da file (VALD, GymAware, Vitruve)</h2><p class="mut small">Trascina gli export (CSV o Excel), anche più file insieme: l'app riconosce salti e serie carico-velocità e li abbina alle giocatrici.</p>
      <input type="file" id="jc" accept=".csv,.xlsx,.xls,text/csv" multiple></div>
    <div class="card scroll ttable"><div class="row"><h2 style="margin:0;flex:1">🦘 CMJ (pedane)</h2>
        <span class="mut small">Fonte</span><select id="jsrc" style="width:auto"><option value="vald">VALD</option><option value="manuale">Altro / manuale</option></select></div>
      <table style="margin-top:10px"><thead><tr><th>Giocatrice</th><th>Altezza (cm)</th><th>RSImod</th><th>Peak power (W)</th><th>Peso (kg)</th></tr></thead><tbody>
      ${L.map(a => { const j = jOn(a.id) || {}; return `<tr data-a="${a.id}"><td>${esc(a.name)}</td>
        <td><input type="number" step="0.1" data-j="jumpHeight" value="${j.jumpHeight ?? ""}"></td>
        <td><input type="number" step="0.01" data-j="rsiMod" value="${j.rsiMod ?? ""}"></td>
        <td><input type="number" step="1" data-j="pp" value="${j.pp ?? ""}"></td>
        <td><input type="number" step="0.1" data-j="bodyweight" value="${j.bodyweight ?? a.peso ?? ""}"></td></tr>`; }).join("")}</tbody></table></div>
    <div class="card scroll ttable"><div class="row"><h2 style="margin:0;flex:1">🏋️ Back squat (encoder)</h2>
        <span class="mut small">Fonte</span><select id="vsrc" style="width:auto"><option value="gymaware">GymAware</option><option value="vitruve">Vitruve</option><option value="manuale">Altro / manuale</option></select></div>
      <p class="mut small">Scrivi le serie come <b>carico@velocità</b> separate da spazi, es. <code>40@0.85 50@0.72 60@0.58</code>. Per ogni carico metti la velocità media migliore.</p>
      <table><thead><tr><th>Giocatrice</th><th style="width:55%">Serie</th><th>1RM stim.</th><th>@0,7</th><th>@0,5</th></tr></thead><tbody>
      ${L.map(a => `<tr data-a="${a.id}"><td>${esc(a.name)}</td><td><input data-v="sets" value="${esc(setsText(vOn(a.id)?.sets))}" placeholder="40@0.85 50@0.72"></td>
        <td data-o="e1"></td><td data-o="l7"></td><td data-o="l5"></td></tr>`).join("")}</tbody></table></div>
    <div class="sticky-bottom"><button id="tsv">Salva test del ${C.itDate(d)}</button></div>`);
  $("#td").onchange = e => { S.tdate = e.target.value || S.date; testView(); };
  $("#jc").onchange = async e => { const files = [...e.target.files]; e.target.value = ""; for (const f of files) await importDialog(f); testView(); };
  const preview = tr => {
    const a = athlete(tr.dataset.a), lv = C.loadVelocity(parseSets($("[data-v]", tr).value), a.mvt || DEFAULT_MVT);
    $("[data-o=e1]", tr).textContent = lv.e1rm ? fmtN(lv.e1rm, 0) + " kg" : "";
    $("[data-o=l7]", tr).textContent = lv.fit ? fmtN(lv.loadAt(0.7), 0) : "";
    $("[data-o=l5]", tr).textContent = lv.fit ? fmtN(lv.loadAt(0.5), 0) : "";
  };
  $$("tr[data-a]").forEach(tr => { const i = $("[data-v]", tr); if (i) { i.oninput = () => preview(tr); preview(tr); } });
  $("#tsv").onclick = async () => {
    const jsrc = $("#jsrc").value, vsrc = $("#vsrc").value, jumps = [], vbt = [];
    for (const tr of $$("tr[data-a]")) {
      const aid = tr.dataset.a;
      if ($("[data-j]", tr)) {
        const g = k => { const v = $(`[data-j=${k}]`, tr).value; return v === "" ? null : Number(v); };
        if (g("jumpHeight")) {
          const bw = g("bodyweight"), pp = g("pp");
          const ex = jOn(aid);
          if (ex && ex.jumpHeight === g("jumpHeight") && (ex.rsiMod ?? null) === g("rsiMod") && (ex.pp ?? null) === pp && (ex.bodyweight ?? null) === bw) continue;
          jumps.push({ ...(ex || {}), id: ex?.id || `man_${aid}_${d}_CMJ`, athleteId: aid, date: d, testType: "CMJ", jumpHeight: g("jumpHeight"), rsiMod: g("rsiMod"), pp, bodyweight: bw,
            ppBM: pp && bw ? C.round(pp / bw, 1) : null, source: jsrc, importedAt: Date.now() });
        }
      }
      if ($("[data-v]", tr)) {
        const sets = parseSets($("[data-v]", tr).value);
        const exv = vOn(aid);
        if (sets.length && !(exv && setsText(exv.sets) === setsText(sets))) vbt.push({ id: exv?.id || `${vsrc}_${aid}_${d}_Back_squat`, athleteId: aid, date: d, exercise: "Back squat", sets, reps: sets.length, source: vsrc, importedAt: Date.now() });
      }
    }
    if (!jumps.length && !vbt.length) return toast("Non hai inserito nessun valore");
    try {
      if (jumps.length) await db.saveJumps(jumps);
      if (vbt.length) await db.saveVbt(vbt);
      [S.jumps, S.vbt] = await Promise.all([db.listJumps(), db.listVbt()]);
      toast(`Salvati ${jumps.length} CMJ e ${vbt.length} profili squat`); testView();
    } catch (e) { toast("Errore: " + e.message, 5000); }
  };
}

// ------------------------------------------------------------------ modifica di un invio (amministratore)
function editEntry(e) {
  if (!e) return;
  const keys = Object.keys(e.data);
  const field = k => {
    const v = e.data[k];
    if (k === "sets") return `<input data-k="${k}" data-t="sets" value="${esc(setsText(v))}">`;
    if (typeof v === "boolean") return `<select data-k="${k}" data-t="bool"><option value="true" ${v ? "selected" : ""}>Sì</option><option value="false" ${!v ? "selected" : ""}>No</option></select>`;
    if (Array.isArray(v)) return `<input data-k="${k}" data-t="list" value="${esc(v.join(", "))}">`;
    if (typeof v === "number") return `<input type="number" step="any" data-k="${k}" data-t="num" value="${v}">`;
    return `<input data-k="${k}" data-t="str" value="${esc(v)}">`;
  };
  const lab = k => QUESTIONNAIRES[e.type]?.fields.find(f => f.key === k)?.label || k;
  dlg.innerHTML = `<h2>Modifica invio · ${esc(QUESTIONNAIRES[e.type]?.title || e.type)}</h2>
    <label class="f"><span>Giorno</span><input type="date" id="me_d" value="${e.date}"></label>
    ${keys.map(k => `<label class="f"><span>${esc(lab(k))}</span>${field(k)}</label>`).join("")}
    <div class="row"><button id="me_ok">Salva</button><button class="ghost" id="me_x">Annulla</button></div>`;
  dlg.showModal();
  $("#me_x").onclick = () => dlg.close();
  $("#me_ok").onclick = async () => {
    const data = {};
    for (const i of $$("[data-k]", dlg)) {
      const t = i.dataset.t, v = i.value;
      data[i.dataset.k] = t === "num" ? (v === "" ? null : Number(v)) : t === "bool" ? v === "true" : t === "list" ? v.split(",").map(x => x.trim()).filter(Boolean) : t === "sets" ? parseSets(v) : v;
    }
    const patch = { date: $("#me_d").value || e.date, data };
    try { await db.updateEntry(e.id, patch); Object.assign(e, patch); dlg.close(); profileView(); toast("Modificato"); }
    catch (err) { toast("Errore: " + err.message, 5000); }
  };
}

// ------------------------------------------------------------------ note dello staff
function tabNote(a) {
  const N = notesOf(a.id);
  $("#tab").innerHTML = `<div class="card"><h3>Nuova nota</h3>
      <textarea id="nt" rows="3" placeholder="Es. ha saltato l'allenamento per esame, riferisce fastidio alla spalla dx…"></textarea>
      <div class="row" style="margin-top:8px"><button id="nsv">Aggiungi nota</button><span class="small mut">Visibile a tutto lo staff, non alle giocatrici.</span></div></div>
    <div class="card"><h3>Note (${N.length})</h3>${N.length ? `<ul class="clean">${N.map(n => `<li style="padding:10px 0;border-bottom:1px solid var(--line)">
      <div class="small mut">${new Date(n.createdAt).toLocaleString("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · ${esc(n.author || n.authorEmail)}
        ${isAdmin() || n.authorEmail === S.user.email ? `<button class="ghost sm" data-dn="${n.id}" style="margin-left:6px">Elimina</button>` : ""}</div>
      <div style="white-space:pre-wrap">${esc(n.text)}</div></li>`).join("")}</ul>` : `<p class="mut">Nessuna nota.</p>`}</div>`;
  $("#nsv").onclick = async () => {
    const text = $("#nt").value.trim(); if (!text) return toast("Scrivi la nota");
    try {
      await db.addNote({ athleteId: a.id, text, author: S.user.name || S.user.email, authorEmail: S.user.email, createdAt: Date.now(), date: S.date });
      S.notes = await db.listNotes(); profileView(); toast("Nota salvata");
    } catch (e) { toast("Errore: " + e.message, 5000); }
  };
  $$("[data-dn]").forEach(b => b.onclick = async () => { if (!(await ask("Eliminare la nota?"))) return; await db.deleteNote(b.dataset.dn); S.notes = await db.listNotes(); profileView(); });
}

// ------------------------------------------------------------------ dati / backup
function datiView() {
  shell(`<div class="grid g2">
    <div class="card"><h2>💾 Backup</h2><p class="mut small">Scarica tutto (rosa, invii, cicli) in un file JSON da tenere al sicuro.</p>
      <div class="row"><button id="bk">Scarica backup</button><button class="ghost" id="csv">Esporta invii in CSV (Excel)</button></div></div>
    <div class="card"><h2>♻️ Ripristina</h2><p class="mut small">Carica un backup JSON. I dati con lo stesso identificativo vengono sovrascritti.</p>
      <input type="file" id="rs" accept=".json,application/json"></div>
    ${db.mode === "demo" ? `<div class="card"><h2>🧪 Dati di esempio</h2><p class="mut small">Crea 10 giocatrici e 8 settimane di dati finti per vedere come funziona. Solo modalità prova.</p>
      <div class="row"><button id="seed">Crea dati di esempio</button><button class="danger" id="wipe">Cancella tutto</button></div></div>` : ""}
  </div>`);
  $("#bk").onclick = async () => download(`backup-monitoraggio-${C.today()}.json`, JSON.stringify(await db.exportAll(), null, 1));
  $("#csv").onclick = () => {
    const keys = [...new Set(S.entries.flatMap(e => Object.keys(e.data)))];
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["data", "giocatrice", "tipo", ...keys, "carico_UA", "hooper"].join(";")];
    for (const e of S.entries) lines.push([e.date, athlete(e.athleteId)?.name || e.athleteName, e.type,
      ...keys.map(k => { const v = e.data[k]; return Array.isArray(v) ? v.map(x => typeof x === "object" ? `${x.load}@${x.vel}` : x).join(" | ") : v; }),
      e.type === "mattina" ? "" : C.sessionLoad(e.data), e.type === "mattina" ? C.hooper(e.data) : ""].map(q).join(";"));
    download(`invii-${C.today()}.csv`, "﻿" + lines.join("\n"), "text/csv");
  };
  $("#rs").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const data = JSON.parse(await f.text()); if (!(await ask("Ripristinare questo backup?"))) return;
      await db.importAll(data); await loadAll(); render(); toast("Backup ripristinato"); }
    catch (err) { toast("File non valido: " + err.message, 5000); }
  };
  if (db.mode === "demo") {
    $("#seed").onclick = async () => { await seedDemo(); await loadAll(); location.hash = "#dash"; render(); toast("Dati di esempio creati"); };
    $("#wipe").onclick = async () => { if (!(await ask("Cancellare tutti i dati di prova?"))) return; await db.importAll({}); await loadAll(); render(); };
  }
}

async function seedDemo() {
  const names = ["Giulia Rota", "Sara Locatelli", "Martina Pesenti", "Chiara Bonetti", "Elisa Carminati", "Alice Brembilla", "Francesca Gotti", "Anna Mazzoleni", "Laura Previtali", "Sofia Arnoldi"];
  const ruoli = ["Palleggiatrice", "Opposto", "Centrale", "Centrale", "Schiacciatrice", "Schiacciatrice", "Libero", "Schiacciatrice", "Centrale", "Palleggiatrice"];
  const rnd = (a, b) => a + Math.random() * (b - a), ri = (a, b) => Math.round(rnd(a, b)), cl = (x, a, b) => Math.max(a, Math.min(b, x));
  const data = { roster: [], athletes: {}, entries: {}, cycles: {}, jumps: {}, vbt: {}, notes: {}, events: {}, staff: {} };
  const end = C.today(), start = C.addDays(end, -56);
  for (let i = 0; i < names.length; i++) {
    const id = newId() + i, pin = String(1000 + ri(0, 8999)), salt = newId();
    data.athletes[id] = { id, name: names[i], ruolo: ruoli[i], pin, mvt: 0.30, contraccezione: i === 6, active: true, note: "",
      nascita: `${2004 + ri(0, 6)}-0${ri(1, 9)}-1${ri(0, 9)}`, altezza: ri(168, 188), peso: 0, stato: i === 3 ? "Infortunata" : i === 8 ? "In recupero" : "Disponibile",
      infortunio: i === 3 ? "Distorsione caviglia sx (16/11), rientro previsto metà dicembre" : i === 8 ? "Tendinopatia rotulea dx: carichi ridotti nei salti" : "" };
    data.roster.push({ id, name: names[i], active: true, salt, pinHash: await hashPin(salt, pin) });
    const base1rm = rnd(55, 90), cycL = ri(26, 31), baseJ = rnd(27, 38), bw = rnd(58, 74); let cyc0 = C.addDays(start, -ri(0, cycL));
    data.athletes[id].peso = C.round(bw, 1);
    let fatigue = 0;
    for (let d = start; d <= end; d = C.addDays(d, 1)) {
      const dow = C.parse(d).getDay();
      while (C.diffDays(d, cyc0) >= cycL) cyc0 = C.addDays(cyc0, cycL);
      const cday = C.diffDays(d, cyc0) + 1;
      const add = (type, dd) => { const eid = newId() + Math.random().toString(36).slice(2, 5); data.entries[eid] = { id: eid, athleteId: id, athleteName: names[i], type, date: d, createdAt: C.parse(d).getTime() + 3.6e7, data: dd }; };
      if (Math.random() < 0.88) {
        const f = fatigue + (cday <= 3 && i !== 6 ? 1 : 0);
        add("mattina", { sonno: cl(ri(2, 4) + (Math.random() < .1 ? 2 : 0), 1, 7), oreSonno: C.round(rnd(6, 9) * 2, 0) / 2, fatica: cl(ri(2, 4) + f, 1, 7), stress: cl(ri(2, 4), 1, 7), doms: cl(ri(1, 3) + f, 1, 7), ...(f ? { domsZone: [["Quadricipiti", "Polpacci", "Glutei"][ri(0, 2)]] } : {}),
          ciclo: i !== 6 && cday <= 5, ...(i !== 6 && cday <= 5 ? { flusso: ["Normale", "Abbondante", "Leggero"][ri(0, 2)], sintomi: cday <= 2 ? ["Crampi"] : [] } : {}) });
      }
      fatigue = 0;
      if ([1, 2, 3, 4].includes(dow) || (dow === 6 && Math.random() < .8)) {
        const match = dow === 6, rpe = match ? ri(7, 9) : ri(4, 7), dur = match ? ri(90, 120) : ri(90, 120);
        const pain = Math.random() < .06;
        add("pallavolo", { tipo: match ? "Partita campionato" : "Allenamento", rpe, ...(match ? { set: ri(2, 5) } : { durata: dur }), dolore: pain, ...(pain ? { doloreZona: [["Spalla dx", "Ginocchio dx", "Schiena", "Caviglia sx"][ri(0, 3)]], doloreInt: ri(2, 6) } : {}) });
        if (rpe >= 8) fatigue = 1;
      }
      if (dow === 1 && Math.random() < .92) {
        const tired = fatigue ? -1.5 : 0, jh = C.round(baseJ + C.diffDays(d, start) / 56 * 1.2 + rnd(-1.3, 1.3) + tired, 1);
        const jid = "demo_" + id + "_" + d;
        const ppbm = C.round(jh * 1.35 + rnd(-1, 1), 1), bwd = C.round(bw + rnd(-.5, .5), 1);
        data.jumps[jid] = { id: jid, athleteId: id, date: d, testType: "CMJ", jumpHeight: jh, rsiMod: C.round(jh / 100 * rnd(1.25, 1.45), 2), ppBM: ppbm, pp: Math.round(ppbm * bwd), bodyweight: bwd, trials: 3, source: "vald-api" };
      }
      if ((dow === 2 || dow === 4) && Math.random() < .9) {
        const prog = C.diffDays(d, start) / 56 * 4, rm = base1rm + prog + rnd(-2, 2);
        const loads = [0.5, 0.6, 0.7, 0.8].map(p => Math.round(rm * p / 2.5) * 2.5);
        add("palestra", { esercizio: "Back squat", sets: loads.map(l => ({ load: l, vel: C.round(0.30 + (1.75 - 0.30) * (1 - l / rm) * rnd(0.95, 1.05) * 0.68, 2) })), rpe: ri(5, 8), durata: ri(40, 60) });
      }
    }
  }
  const wk = monday(C.today());
  const evs = [[0, "17:30", "19:00", "Palestra", "Forza + test CMJ pedane", "Palestra N Personal Fit Life"], [2, "17:30", "18:30", "Palestra", "Forza squat VBT", "Palestra N Personal Fit Life"],
    [3, "20:30", "22:00", "Amichevole", "Amichevole vs Brembate", "Palazzetto Mozzo"], [5, "18:00", "20:00", "Partita campionato", "Campionato – trasferta", ""], [6, "09:00", "18:00", "Torneo", "Torneo di Natale", "Bergamo"]];
  for (const w of [0, 7]) for (const [d, st, en, ty, ti, pl] of evs) { const eid = newId() + d + w; data.events[eid] = { id: eid, date: C.addDays(wk, d + w), start: st, end: en, type: ty, title: ti, place: pl, createdBy: "Staff (prova)" }; }
  const a0 = Object.keys(data.athletes)[0];
  data.notes["n1"] = { id: "n1", athleteId: a0, text: "Riferisce fastidio alla spalla dx dopo la partita, monitorare in battuta.", author: "Allenatore prova", authorEmail: "allenatore@prova.it", createdAt: Date.now() - 864e5, date: C.addDays(end, -1) };
  data.staff["allenatore@prova.it"] = { id: "allenatore@prova.it", email: "allenatore@prova.it", name: "Allenatore prova", role: "allenatore" };
  await db.importAll(data);
}

start();
