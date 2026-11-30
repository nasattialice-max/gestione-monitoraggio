// Livello dati: Firebase (Firestore + Auth) se configurato, altrimenti modalità prova (localStorage).
import { FIREBASE_CONFIG, ADMIN_EMAILS } from "./config.js?v=20261130c";

const V = "10.12.2";
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isAdminEmail = e => ADMIN_EMAILS.map(x => x.toLowerCase()).includes((e || "").toLowerCase());
const COLS = ["athletes", "entries", "cycles", "events", "jumps", "vbt", "notes", "staff"];

export async function hashPin(salt, pin) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// ----------------------------------------------------------------------------
class DemoDB {
  mode = "demo";
  _k = "vm_demo_v1";
  _load() { try { return JSON.parse(localStorage.getItem(this._k)) || {}; } catch { return {}; } }
  _save(s) { try { localStorage.setItem(this._k, JSON.stringify(s)); } catch (e) { console.warn(e); } }
  _all(col) { return Object.values(this._load()[col] || {}); }
  _set(col, id, val) { const s = this._load(); (s[col] ||= {})[id] = val; this._save(s); }
  _del(col, id) { const s = this._load(); if (s[col]) delete s[col][id]; this._save(s); }
  async init() {}
  _user() { try { return JSON.parse(sessionStorage.getItem("vm_demo_coach")); } catch { return null; } }
  onAuth(cb) { this._cb = cb; cb(this._user()); }
  async login(email, pw, demoRole = "admin") {
    const u = { email: email || "demo@prova.it", role: demoRole, name: demoRole === "admin" ? "Amministratore" : "Allenatore (prova)" };
    sessionStorage.setItem("vm_demo_coach", JSON.stringify(u)); this._cb?.(u);
  }
  async register(email, pw) { return this.login(email, pw, "allenatore"); }
  async logout() { sessionStorage.removeItem("vm_demo_coach"); this._cb?.(null); }
  async resetPassword() { throw new Error("Non disponibile in modalità prova"); }
  async athleteSession() {}
  async getRoster() { return this._load().roster || []; }
  async listAthletes() { return this._all("athletes"); }
  async saveAthlete(a, roster) { this._set("athletes", a.id, a); const s = this._load(); s.roster = roster; this._save(s); }
  async deleteAthlete(id, roster) { this._del("athletes", id); const s = this._load(); s.roster = roster; this._save(s); }
  async addEntry(e) { const id = uid(); this._set("entries", id, { ...e, id }); return { queued: false }; }
  async listEntries() { return this._all("entries"); }
  async deleteEntry(id) { this._del("entries", id); }
  async updateEntry(id, patch) { const s = this._load(); if (s.entries?.[id]) { Object.assign(s.entries[id], patch); this._save(s); } }
  async listNotes() { return this._all("notes"); }
  async addNote(n) { const id = uid(); this._set("notes", id, { ...n, id }); }
  async deleteNote(id) { this._del("notes", id); }
  async listCycles() { return this._all("cycles"); }
  async addCycle(c) { const id = uid(); this._set("cycles", id, { ...c, id }); }
  async deleteCycle(id) { this._del("cycles", id); }
  async listEvents() { return this._all("events"); }
  async saveEvent(e) { const id = e.id || uid(); this._set("events", id, { ...e, id }); return id; }
  async deleteEvent(id) { this._del("events", id); }
  async listJumps() { return this._all("jumps"); }
  async saveJumps(list) { const s = this._load(); s.jumps ||= {}; for (const j of list) { const id = j.id || uid(); s.jumps[id] = { ...j, id }; } this._save(s); }
  async deleteJump(id) { this._del("jumps", id); }
  async listVbt() { return this._all("vbt"); }
  async saveVbt(list) { const s = this._load(); s.vbt ||= {}; for (const v of list) { const id = v.id || uid(); s.vbt[id] = { ...v, id }; } this._save(s); }
  async deleteVbt(id) { this._del("vbt", id); }
  async listStaff() { return this._all("staff"); }
  async saveStaff(p) { this._set("staff", p.email.toLowerCase(), { ...p, id: p.email.toLowerCase() }); }
  async deleteStaff(email) { this._del("staff", email.toLowerCase()); }
  async exportAll() { return this._load(); }
  async importAll(data) { this._save(data); }
}

// ----------------------------------------------------------------------------
class FireDB {
  mode = "firebase";
  async init() {
    const app = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
    this.A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
    const F = this.F = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
    const a = app.initializeApp(FIREBASE_CONFIG);
    this.auth = this.A.getAuth(a);
    // cache persistente: se in palestra manca la rete, l'invio parte appena torna.
    try { this.db = F.initializeFirestore(a, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
    catch { this.db = F.getFirestore(a); }
  }
  // Ruolo: admin se l'email è in ADMIN_EMAILS, altrimenti quello scritto in staff/{email}.
  onAuth(cb) {
    this.A.onAuthStateChanged(this.auth, async u => {
      if (!u || u.isAnonymous) return cb(null);
      const email = u.email.toLowerCase();
      let role = isAdminEmail(email) ? "admin" : null, name = u.email;
      try {
        const s = await this.F.getDoc(this.F.doc(this.db, "staff", email));
        if (s.exists()) { role ||= s.data().role; name = s.data().name || name; }
      } catch {}
      cb(role ? { email, role, name } : { email, role: null });
    });
  }
  async login(email, pw) { await this.A.signInWithEmailAndPassword(this.auth, email, pw); }
  async register(email, pw) { await this.A.createUserWithEmailAndPassword(this.auth, email, pw); }
  async logout() { await this.A.signOut(this.auth); }
  async resetPassword(email) { await this.A.sendPasswordResetEmail(this.auth, email); }
  async athleteSession() {
    await new Promise(r => { const off = this.A.onAuthStateChanged(this.auth, () => { off(); r(); }); });
    if (!this.auth.currentUser) await this.A.signInAnonymously(this.auth);
  }
  _c(n) { return this.F.collection(this.db, n); }
  async _all(n) { const s = await this.F.getDocs(this._c(n)); return s.docs.map(d => ({ ...d.data(), id: d.id })); }
  async getRoster() {
    const s = await this.F.getDoc(this.F.doc(this.db, "public", "roster"));
    return s.exists() ? (s.data().athletes || []) : [];
  }
  async listAthletes() { return this._all("athletes"); }
  async saveAthlete(a, roster) {
    const b = this.F.writeBatch(this.db);
    b.set(this.F.doc(this.db, "athletes", a.id), a);
    b.set(this.F.doc(this.db, "public", "roster"), { athletes: roster });
    await b.commit();
  }
  async deleteAthlete(id, roster) {
    const b = this.F.writeBatch(this.db);
    b.delete(this.F.doc(this.db, "athletes", id));
    b.set(this.F.doc(this.db, "public", "roster"), { athletes: roster });
    await b.commit();
  }
  // Ritorna subito anche senza rete: Firestore mette in coda e invia dopo.
  async addEntry(e) {
    const ref = this.F.doc(this._c("entries"));
    const p = this.F.setDoc(ref, e);
    const r = await Promise.race([p.then(() => "ok"), new Promise(res => setTimeout(() => res("queued"), 5000))]);
    return { queued: r === "queued" };
  }
  async listEntries() { return this._all("entries"); }
  async deleteEntry(id) { await this.F.deleteDoc(this.F.doc(this.db, "entries", id)); }
  async updateEntry(id, patch) { await this.F.updateDoc(this.F.doc(this.db, "entries", id), patch); }
  async listNotes() { return this._all("notes"); }
  async addNote(n) { await this.F.setDoc(this.F.doc(this._c("notes")), n); }
  async deleteNote(id) { await this.F.deleteDoc(this.F.doc(this.db, "notes", id)); }
  async listCycles() { return this._all("cycles"); }
  async addCycle(c) { await this.F.setDoc(this.F.doc(this._c("cycles")), c); }
  async deleteCycle(id) { await this.F.deleteDoc(this.F.doc(this.db, "cycles", id)); }
  async listEvents() { return this._all("events"); }
  async saveEvent(e) { const { id, ...rest } = e; const ref = id ? this.F.doc(this.db, "events", id) : this.F.doc(this._c("events")); await this.F.setDoc(ref, rest); return ref.id; }
  async deleteEvent(id) { await this.F.deleteDoc(this.F.doc(this.db, "events", id)); }
  async listJumps() { return this._all("jumps"); }
  async saveJumps(list) {
    for (let i = 0; i < list.length; i += 400) {
      const b = this.F.writeBatch(this.db);
      for (const j of list.slice(i, i + 400)) { const { id, ...rest } = j; b.set(id ? this.F.doc(this.db, "jumps", id) : this.F.doc(this._c("jumps")), rest); }
      await b.commit();
    }
  }
  async deleteJump(id) { await this.F.deleteDoc(this.F.doc(this.db, "jumps", id)); }
  async listVbt() { return this._all("vbt"); }
  async saveVbt(list) {
    for (let i = 0; i < list.length; i += 400) {
      const b = this.F.writeBatch(this.db);
      for (const v of list.slice(i, i + 400)) { const { id, ...rest } = v; b.set(id ? this.F.doc(this.db, "vbt", id) : this.F.doc(this._c("vbt")), rest); }
      await b.commit();
    }
  }
  async deleteVbt(id) { await this.F.deleteDoc(this.F.doc(this.db, "vbt", id)); }
  async listStaff() { return this._all("staff"); }
  async saveStaff(p) { const id = p.email.toLowerCase(); const { id: _, ...rest } = p; await this.F.setDoc(this.F.doc(this.db, "staff", id), { ...rest, email: id }); }
  async deleteStaff(email) { await this.F.deleteDoc(this.F.doc(this.db, "staff", email.toLowerCase())); }
  async exportAll() {
    const out = { roster: await this.getRoster() };
    for (const c of COLS) { const l = await this._all(c); out[c] = Object.fromEntries(l.map(x => [x.id, x])); }
    return out;
  }
  async importAll(data) {
    const items = [["public", "roster", { athletes: data.roster || [] }]];
    for (const col of COLS)
      for (const [id, v] of Object.entries(data[col] || {})) { const { id: _, ...rest } = v; items.push([col, id, rest]); }
    for (let i = 0; i < items.length; i += 400) {
      const b = this.F.writeBatch(this.db);
      for (const [c, id, v] of items.slice(i, i + 400)) b.set(this.F.doc(this.db, c, id), v);
      await b.commit();
    }
  }
}

// ?demo nell'indirizzo = modalità prova anche se Firebase è configurato (dati solo su questo dispositivo)
const FORCE_DEMO = new URLSearchParams(location.search).has("demo");
export const db = FIREBASE_CONFIG && !FORCE_DEMO ? new FireDB() : new DemoDB();
export const newId = uid;
