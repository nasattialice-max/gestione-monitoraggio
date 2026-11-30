import { QUESTIONNAIRES, RPE_LABELS, TEAM_NAME, EVENT_TYPES } from "./config.js?v=20261130c";
import { db, hashPin } from "./db.js?v=20261130c";
import { today, addDays, itDateLong } from "./calc.js?v=20261130c";
import { esc, $, $$, toast, demoBanner, scaleColor } from "./ui.js?v=20261130c";

const app = $("#app");
const LS_ME = "vm_atleta";
let roster = [], me = null, events = [];

const sentKey = () => `vm_sent_${me.id}`;
const getSent = () => { try { return JSON.parse(localStorage.getItem(sentKey())) || {}; } catch { return {}; } };
const markSent = (date, type) => { const s = getSent(); s[`${date}|${type}`] = Date.now(); localStorage.setItem(sentKey(), JSON.stringify(s)); };

async function start() {
  try {
    await db.init();
    await db.athleteSession();
    roster = (await db.getRoster()).filter(a => a.active !== false);
    try { events = await db.listEvents(); } catch { events = []; }
  } catch (e) {
    app.innerHTML = `<div class="card"><h2>Connessione non riuscita</h2><p class="mut">${esc(e.message)}</p><button onclick="location.reload()">Riprova</button></div>`;
    return;
  }
  const saved = localStorage.getItem(LS_ME);
  me = roster.find(a => a.id === saved) || null;
  me ? home() : login(new URLSearchParams(location.search).get("a"));
}

function header() {
  return `${db.mode === "demo" ? demoBanner() : ""}<div class="row" style="margin:6px 0 16px"><h1 style="margin:0;flex:1">${esc(TEAM_NAME)}</h1>
    ${me ? `<button class="ghost sm" id="out">Cambia giocatrice</button>` : ""}</div>`;
}

function login(preId) {
  let sel = roster.find(a => a.id === preId)?.id || null;
  if (!roster.length) {
    app.innerHTML = header() + `<div class="card empty">Nessuna giocatrice in elenco.<br>Chiedi all'allenatore di aggiungerti.</div>`;
    return;
  }
  const draw = () => {
    app.innerHTML = header() + `
      <div class="card"><h2>Chi sei?</h2>
        <div class="names">${roster.map(a => `<button data-id="${a.id}" class="${a.id === sel ? "on" : ""}">${esc(a.name)}</button>`).join("")}</div>
      </div>
      ${sel ? `<div class="card"><h2>PIN</h2>
        <input id="pin" class="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" placeholder="••••">
        <p class="mut small" id="pinmsg">Il PIN di 4 cifre te lo dà l'allenatore.</p>
        <button id="go" style="width:100%">Entra</button></div>` : ""}`;
    $$(".names button").forEach(b => b.onclick = () => { sel = b.dataset.id; draw(); $("#pin")?.focus(); });
    if (sel) {
      const go = async () => {
        const a = roster.find(x => x.id === sel), pin = $("#pin").value.trim();
        const fails = Number(sessionStorage.getItem("vm_fail") || 0);
        if (fails >= 5 && Date.now() - Number(sessionStorage.getItem("vm_failt")) < 60000) { $("#pinmsg").textContent = "Troppi tentativi, aspetta un minuto."; return; }
        if (!a.pinHash) { $("#pinmsg").textContent = "Non hai ancora un PIN: chiedilo all'allenatore."; return; }
        if (await hashPin(a.salt, pin) !== a.pinHash) {
          sessionStorage.setItem("vm_fail", fails + 1); sessionStorage.setItem("vm_failt", Date.now());
          $("#pinmsg").textContent = "PIN sbagliato."; $("#pin").value = ""; return;
        }
        sessionStorage.removeItem("vm_fail");
        me = a; localStorage.setItem(LS_ME, a.id); home();
      };
      $("#go").onclick = go;
      $("#pin").onkeyup = e => { if (e.target.value.length === 4) go(); };
    }
  };
  draw();
}

function bindOut() {
  const o = $("#out"); if (o) o.onclick = () => { localStorage.removeItem(LS_ME); me = null; login(); };
}

function home() {
  const sent = getSent(), d = today();
  app.innerHTML = header() + `
    <p>Ciao <b>${esc(me.name.split(" ")[0])}</b> 👋<br><span class="mut">${itDateLong(d)}</span></p>
    ${Object.entries(QUESTIONNAIRES).map(([k, q]) => {
      const done = sent[`${d}|${k}`];
      return `<button class="big ${done ? "done" : ""}" data-q="${k}">
        <div class="t">${q.icon} ${esc(q.title)} ${done ? "✅" : ""}</div>
        <div class="s">${done ? "Inviato oggi alle " + new Date(done).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) + " · tocca per reinviare" : esc(q.subtitle)}</div>
      </button>`;
    }).join("")}
    ${weekHtml(d)}`;
  bindOut();
  $$(".big").forEach(b => b.onclick = () => form(b.dataset.q));
}

function weekHtml(d) {
  const end = addDays(d, 6);
  const l = events.filter(e => e.date >= d && e.date <= end).sort((x, y) => (x.date + (x.start || "")).localeCompare(y.date + (y.start || "")));
  if (!l.length) return "";
  return `<div class="card"><h2>📅 Prossimi 7 giorni</h2><ul class="clean">${l.map(e => `<li style="margin:8px 0;border-left:4px solid ${EVENT_TYPES[e.type] || "#64748b"};padding-left:10px">
    <div class="small mut" style="text-transform:capitalize">${new Date(e.date + "T12:00").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "short" })} ${esc(e.start || "")}${e.end ? "–" + esc(e.end) : ""}</div>
    <b>${esc(e.title)}</b>${e.place ? ` <span class="mut small">📍 ${esc(e.place)}</span>` : ""}</li>`).join("")}</ul></div>`;
}

function visible(f, vals) {
  const c = f.showIf; if (!c) return true;
  const v = vals[c.key];
  if ("gte" in c) return v != null && Number(v) >= c.gte;
  if ("in" in c) return c.in.includes(v);
  return v === c.equals;
}

function form(type) {
  const q = QUESTIONNAIRES[type];
  const vals = {};
  for (const f of q.fields) if (f.default != null) vals[f.key] = f.default;
  if (q.fields.some(f => f.type === "sets")) vals.sets = [{ load: "", vel: "" }];
  let date = today();

  const fieldHtml = f => {
    const v = vals[f.key];
    let inner = "";
    if (f.type === "hidden") return "";
    if (f.type === "section") return `<h2 style="margin:22px 0 4px">${esc(f.label)}</h2>${f.text ? `<p class="mut small" style="margin:0 0 10px">${esc(f.text)}</p>` : ""}`;
    if (f.type === "scale" || f.type === "rpe") {
      const min = f.type === "rpe" ? 0 : f.min, max = f.type === "rpe" ? 10 : f.max;
      const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
      inner = `<div class="scale ${f.type === "rpe" ? "s11" : ""}">${nums.map(n =>
        `<button type="button" data-k="${f.key}" data-v="${n}" class="${v === n ? "on" : ""}" style="background:${scaleColor(n, min, max)}">${n}</button>`).join("")}</div>
        ${f.type === "rpe"
          ? `<div class="scale-l"><span>0 Riposo</span><span>${v != null ? esc(RPE_LABELS[v]) : ""}</span><span>10 Massimale</span></div>`
          : `<div class="scale-l"><span>${min} ${esc(f.labels?.[min] || "")}</span><span>${max} ${esc(f.labels?.[max] || "")}</span></div>`}`;
    } else if (f.type === "yesno") {
      inner = `<div class="chips">${[["Sì", true], ["No", false]].map(([l, b]) =>
        `<button type="button" data-k="${f.key}" data-b="${b}" class="${v === b ? "on" : ""}">${l}</button>`).join("")}</div>`;
    } else if (f.type === "choice" || f.type === "multi") {
      const arr = f.type === "multi" ? (v || []) : [v];
      inner = `<div class="chips">${f.options.map(o =>
        `<button type="button" data-k="${f.key}" data-o="${esc(o)}" data-m="${f.type === "multi"}" class="${arr.includes(o) ? "on" : ""}">${esc(o)}</button>`).join("")}</div>`;
    } else if (f.type === "number") {
      inner = `<div class="row"><input type="number" inputmode="decimal" data-k="${f.key}" min="${f.min ?? ""}" max="${f.max ?? ""}" step="${f.step ?? "any"}" value="${v ?? ""}" style="max-width:160px"> <span class="mut">${esc(f.unit || "")}</span></div>`;
    } else if (f.type === "text") {
      inner = `<textarea rows="2" data-k="${f.key}">${esc(v || "")}</textarea>`;
    } else if (f.type === "sets") {
      inner = `<div class="setrow mut small"><span>Carico (kg)</span><span>Velocità media (m/s)</span><span></span></div>
        ${vals.sets.map((s, i) => `<div class="setrow">
          <input type="number" inputmode="decimal" step="0.5" data-set="${i}" data-f="load" value="${s.load}" placeholder="kg">
          <input type="number" inputmode="decimal" step="0.01" data-set="${i}" data-f="vel" value="${s.vel}" placeholder="m/s">
          <button type="button" class="ghost sm" data-del="${i}" ${vals.sets.length < 2 ? "disabled" : ""}>✕</button></div>`).join("")}
        <button type="button" class="ghost sm" id="addset">+ Aggiungi serie</button>`;
    }
    return `<div class="q" id="q_${f.key}"><div class="lab">${esc(f.label)}${f.required ? "" : ""}</div>${inner}</div>`;
  };

  const draw = () => {
    const y = window.scrollY;
    app.innerHTML = header() + `
      <button class="ghost sm" id="back">← Indietro</button>
      <h2 style="margin-top:14px">${q.icon} ${esc(q.title)}</h2>
      <p class="mut small">${esc(q.subtitle)}</p>
      <div class="q"><div class="lab">Giorno</div><div class="chips">
        <button type="button" data-date="${today()}" class="${date === today() ? "on" : ""}">Oggi</button>
        <button type="button" data-date="${addDays(today(), -1)}" class="${date !== today() ? "on" : ""}">Ieri</button></div></div>
      ${q.fields.filter(f => visible(f, vals)).map(fieldHtml).join("")}
      <div class="sticky-bottom"><button id="send">Invia</button></div>`;
    window.scrollTo(0, y);
    bindOut();
    $("#back").onclick = home;
    $$("[data-date]").forEach(b => b.onclick = () => { date = b.dataset.date; draw(); });
    $$("[data-v]").forEach(b => b.onclick = () => { vals[b.dataset.k] = Number(b.dataset.v); draw(); });
    $$("[data-b]").forEach(b => b.onclick = () => { vals[b.dataset.k] = b.dataset.b === "true"; draw(); });
    $$("[data-o]").forEach(b => b.onclick = () => {
      const k = b.dataset.k, o = b.dataset.o;
      if (b.dataset.m === "true") { const a = vals[k] || []; vals[k] = a.includes(o) ? a.filter(x => x !== o) : [...a, o]; }
      else vals[k] = o;
      draw();
    });
    $$("input[data-k],textarea[data-k]").forEach(i => i.oninput = () => { vals[i.dataset.k] = i.type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value; });
    $$("input[data-set]").forEach(i => i.oninput = () => { vals.sets[i.dataset.set][i.dataset.f] = i.value; });
    $$("[data-del]").forEach(b => b.onclick = () => { vals.sets.splice(Number(b.dataset.del), 1); draw(); });
    const add = $("#addset"); if (add) add.onclick = () => { const last = vals.sets[vals.sets.length - 1]; vals.sets.push({ load: last?.load || "", vel: "" }); draw(); };
    $("#send").onclick = send;
  };

  const send = async () => {
    const shown = q.fields.filter(f => visible(f, vals));
    const missing = shown.filter(f => {
      if (!f.required) return false;
      if (f.type === "sets") return !vals.sets.some(s => Number(s.load) > 0 && Number(s.vel) > 0);
      const v = vals[f.key]; return v == null || v === "" || (Array.isArray(v) && !v.length);
    });
    $$(".q.err").forEach(e => e.classList.remove("err"));
    if (missing.length) {
      missing.forEach(f => $("#q_" + f.key)?.classList.add("err"));
      $("#q_" + missing[0].key)?.scrollIntoView({ behavior: "smooth", block: "center" });
      toast("Manca qualche risposta"); return;
    }
    for (const f of shown.filter(f => f.type === "number" && vals[f.key] != null)) {
      if ((f.min != null && vals[f.key] < f.min) || (f.max != null && vals[f.key] > f.max)) {
        $("#q_" + f.key).classList.add("err"); toast(`Valore non valido: ${f.label}`); return;
      }
    }
    const badVel = vals.sets?.find(s => Number(s.vel) >= 3);
    if (badVel) { toast("Velocità non realistica: usa i m/s (es. 0.75)"); return; }
    const data = {};
    for (const f of shown) {
      if (f.type === "section") continue;
      if (f.type === "sets") data.sets = vals.sets.filter(s => Number(s.load) > 0 && Number(s.vel) > 0).map(s => ({ load: Number(s.load), vel: Number(s.vel) }));
      else if (vals[f.key] != null && vals[f.key] !== "") data[f.key] = vals[f.key];
    }
    const btn = $("#send"); btn.disabled = true; btn.textContent = "Invio…";
    try {
      const r = await db.addEntry({ athleteId: me.id, athleteName: me.name, type, date, createdAt: Date.now(), data });
      markSent(date, type);
      app.innerHTML = header() + `<div class="card center" style="margin-top:30px">
        <div style="font-size:3rem">${r.queued ? "📶" : "✅"}</div>
        <h2>${r.queued ? "Salvato sul telefono" : "Inviato, grazie!"}</h2>
        <p class="mut">${r.queued ? "Ora non c'è rete: verrà inviato da solo appena torna la connessione. Non chiudere la pagina per qualche secondo quando torna il segnale." : "I dati sono arrivati all'allenatore."}</p>
        <button id="ok">Fatto</button></div>`;
      bindOut(); $("#ok").onclick = home;
    } catch (e) {
      btn.disabled = false; btn.textContent = "Invia";
      toast("Errore di invio: " + e.message, 5000);
    }
  };
  draw();
  window.scrollTo(0, 0);
}

start();
