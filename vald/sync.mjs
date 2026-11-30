// Scarica i salti (ForceDecks) da VALD e li scrive in Firestore (collezione "jumps").
// Lo lancia GitHub Actions ogni lunedì sera (vedi .github/workflows/vald-sync.yml).
// Variabili (GitHub → Settings → Secrets and variables → Actions):
//   VALD_CLIENT_ID, VALD_CLIENT_SECRET, VALD_TENANT_ID   (dal supporto VALD)
//   FIREBASE_SERVICE_ACCOUNT                            (JSON della chiave di servizio Firebase)
//   facoltative: VALD_REGION (euw|use|aue, default euw), DAYS_BACK (default 8),
//                VALD_TEST_TYPES (default "CMJ,SJ"), VALD_AUDIENCE, VALD_PROFILES_URL
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const env = k => process.env[k]?.trim();
const need = k => { const v = env(k); if (!v) { console.error(`Manca la variabile ${k}`); process.exit(1); } return v; };
const REGION = env("VALD_REGION") || "euw";
const TENANT = need("VALD_TENANT_ID");
const DAYS = Number(env("DAYS_BACK") || 8);
const TYPES = (env("VALD_TEST_TYPES") || "CMJ,SJ").split(",").map(s => s.trim().toUpperCase());
const FD = `https://prd-${REGION}-api-extforcedecks.valdperformance.com`;
const PROFILES = env("VALD_PROFILES_URL") || `https://prd-${REGION}-api-externalprofile.valdperformance.com`;

// ---------- VALD ----------
async function token() {
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: need("VALD_CLIENT_ID"), client_secret: need("VALD_CLIENT_SECRET") });
  if (env("VALD_AUDIENCE")) body.set("audience", env("VALD_AUDIENCE"));
  const r = await fetch("https://auth.prd.vald.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  if (!r.ok) throw new Error(`Token VALD non ottenuto (${r.status}): ${await r.text()}`);
  return (await r.json()).access_token;
}
let TOKEN;
async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" } });
    if (r.status === 204) return null;
    if (r.status === 429) { await new Promise(s => setTimeout(s, 2000 * (attempt + 1))); continue; }
    if (!r.ok) throw new Error(`${r.status} su ${url}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  }
  throw new Error("Troppe richieste a VALD, riprova più tardi");
}

async function listTests(fromIso) {
  const out = new Map(); let from = fromIso;
  for (let page = 0; page < 50; page++) {
    const d = await get(`${FD}/tests?tenantId=${TENANT}&modifiedFromUtc=${encodeURIComponent(from)}`);
    const tests = d?.tests || [];
    if (!tests.length) break;
    let added = 0;
    for (const t of tests) if (!out.has(t.testId)) { out.set(t.testId, t); added++; }
    const last = tests[tests.length - 1].modifiedDateUtc;
    if (!added || last === from) break;
    from = last;
  }
  return [...out.values()];
}

async function listProfiles() {
  try {
    const d = await get(`${PROFILES}/profiles?tenantId=${TENANT}`);
    const arr = d?.profiles || d || [];
    return new Map(arr.map(p => [p.profileId || p.id, `${p.givenName || ""} ${p.familyName || ""}`.trim()]));
  } catch (e) { console.warn("Elenco profili VALD non disponibile:", e.message); return new Map(); }
}

const pick = (results, ...res) => {
  for (const re of res) {
    const r = results.find(x => re.test(x.definition?.result || x.resultIdString || "") && (x.limb || "Trial").toLowerCase() !== "left" && (x.limb || "Trial").toLowerCase() !== "right");
    if (r && r.value != null) return Number(r.value);
  }
  return null;
};

async function summarizeTest(t) {
  const trials = await get(`${FD}/v2019q3/teams/${TENANT}/tests/${t.testId}/trials`) || [];
  let best = null;
  for (const tr of trials) {
    const R = tr.results || [];
    let jh = pick(R, /^JUMP_HEIGHT_IMP_MOM$/, /^JUMP_HEIGHT$/, /JUMP_HEIGHT/);
    if (jh == null) continue;
    if (jh < 1.5) jh = jh * 100; // metri → cm
    const rec = {
      jumpHeight: Math.round(jh * 10) / 10,
      rsiMod: pick(R, /^RSI_MODIFIED$/, /RSI_MODIFIED/),
      ppBM: pick(R, /^BODYMASS_RELATIVE_TAKEOFF_POWER$/, /BODYMASS_RELATIVE.*POWER/, /PEAK.*POWER.*BM/),
      bodyweight: pick(R, /^BODY_WEIGHT$/, /BODYWEIGHT/) ?? (t.weight || null)
    };
    if (!best || rec.jumpHeight > best.jumpHeight) best = rec;
  }
  return best ? { ...best, trials: trials.length } : null;
}

const romeDate = iso => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date(iso));
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

// ---------- main ----------
const sa = JSON.parse(need("FIREBASE_SERVICE_ACCOUNT"));
initializeApp({ credential: cert(sa) });
const db = getFirestore();

TOKEN = await token();
const from = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10) + "T00:00:00.000Z";
const [tests, profiles, athSnap] = await Promise.all([listTests(from), listProfiles(), db.collection("athletes").get()]);
const athletes = athSnap.docs.map(d => ({ id: d.id, ...d.data() }));

function findAthlete(profileId) {
  let a = athletes.find(x => x.valdProfileId === profileId);
  if (a) return a;
  const n = norm(profiles.get(profileId));
  if (!n) return null;
  a = athletes.find(x => norm(x.valdName) === n) || athletes.find(x => norm(x.name) === n)
    || athletes.find(x => { const p = (x.name || "").split(/\s+/); return p.length > 1 && norm(p.slice(1).join("") + p[0]) === n; });
  return a || null;
}

const wanted = tests.filter(t => TYPES.includes(String(t.testType || "").toUpperCase()));
console.log(`Test trovati dal ${from.slice(0, 10)}: ${tests.length} (di cui ${wanted.length} ${TYPES.join("/")})`);
let saved = 0; const unmatched = new Set();
for (const t of wanted) {
  const a = findAthlete(t.profileId);
  if (!a) { unmatched.add(profiles.get(t.profileId) || t.profileId); continue; }
  const s = await summarizeTest(t);
  if (!s) continue;
  await db.collection("jumps").doc(`vald_${t.testId}`).set({
    athleteId: a.id, date: romeDate(t.recordedDateUtc), testType: String(t.testType).toUpperCase(), ...s,
    source: "vald-api", valdTestId: t.testId, valdProfileId: t.profileId, importedAt: Date.now()
  });
  if (!a.valdProfileId) { await db.collection("athletes").doc(a.id).update({ valdProfileId: t.profileId }); a.valdProfileId = t.profileId; }
  saved++;
}
console.log(`Salvati ${saved} test.`);
if (unmatched.size) console.log(`Non abbinati (metti il "Nome in VALD Hub" nella scheda della giocatrice): ${[...unmatched].join(", ")}`);
