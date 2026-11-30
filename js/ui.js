export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export function toast(msg, ms = 2600) {
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
export const demoBanner = () => `<div class="banner">⚠️ <b>Modalità prova</b>: Firebase non è configurato, i dati restano solo su questo dispositivo. Per usarla con la squadra segui il file LEGGIMI.</div>`;
// colore 1 (verde) → 7 (rosso)
export function scaleColor(v, min = 1, max = 7) {
  const t = (v - min) / (max - min);
  const hue = 130 - 130 * t;
  return `hsl(${hue} 65% 32%)`;
}
export function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Conferma con finestra della pagina (window.confirm è bloccato in alcune anteprime).
export function ask(msg, ok = "Conferma") {
  return new Promise(res => {
    const d = document.createElement("dialog");
    d.innerHTML = `<p style="margin-top:0">${esc(msg)}</p><div class="row"><button data-ok>${esc(ok)}</button><button class="ghost" data-no>Annulla</button></div>`;
    document.body.appendChild(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector("[data-ok]").onclick = () => done(true);
    d.querySelector("[data-no]").onclick = () => done(false);
    d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
    d.showModal();
  });
}
