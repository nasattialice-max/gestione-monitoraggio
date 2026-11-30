# App monitoraggio – Volley Mozzo

Ci sono due pagine:

- **index.html**: dashboard dell'allenatore (accesso con email e password).
- **atleta.html**: portale delle giocatrici (si apre dal QR; la giocatrice sceglie il suo nome e mette il PIN di 4 cifre, e il telefono se lo ricorda). Mostra anche gli impegni dei prossimi 7 giorni.

Ci sono due ruoli: l'**amministratore** (tu) vede e modifica tutto, gli **allenatori** inseriscono gli appuntamenti nel calendario e consultano dashboard e profili. Il ciclo resta visibile solo a te; puoi cambiarlo in `js/config.js` (`COACH_ACCESS`).

Perché la vecchia app non funzionava: i dati restavano salvati nel telefono di ogni giocatrice e non arrivavano mai a te. Qui invece finiscono tutti in un database online (Firebase, gratuito), e la dashboard li legge da lì.

---

## 1. Prova subito (5 minuti, senza Firebase)

Se `FIREBASE_CONFIG` in `js/config.js` resta `null`, l'app parte in **modalità prova**: funziona tutto, ma i dati restano nel browser che stai usando.

1. Carica la cartella su GitHub (punto 3) oppure aprila con un server locale.
2. Apri `index.html` e clicca **Entra subito con dati di esempio**. Dal menu Ruolo puoi provare anche la vista Allenatore.
3. Guarda la dashboard, i profili, il VBT e il ciclo. Apri `atleta.html` per vedere il portale delle giocatrici.

> Non aprire `index.html` con un doppio clic dal computer: i browser bloccano i moduli JavaScript da `file://`. Usa GitHub Pages oppure `python -m http.server` nella cartella.

## 2. Configura Firebase (una volta sola, circa 10 minuti)

1. Vai su <https://console.firebase.google.com>, clicca **Aggiungi progetto** e chiamalo per esempio `volley-mozzo`. Google Analytics non serve.
2. Nella pagina del progetto clicca l'icona **</>** (app web), dai un nome e **non** attivare Hosting. Firebase ti mostra un blocco `firebaseConfig = { … }`: copialo in `js/config.js` al posto di `null` (c'è un esempio nel file).
3. **Authentication → Inizia**:
   - nella scheda *Metodo di accesso* attiva **Email/password** e **Anonimo** (serve alle giocatrici, che non hanno account);
   - nella scheda *Utenti* clicca **Aggiungi utente** e inserisci la tua email e una password: sono le credenziali per entrare nella dashboard.
   - nella scheda *Impostazioni → Domini autorizzati* aggiungi `nasattialice-max.github.io`.
4. **Firestore Database → Crea database**: scegli la località `eur3 (europe-west)` e la *modalità produzione*.
5. Firestore, scheda **Regole**: cancella tutto, incolla il contenuto di `firestore.rules`, sostituisci `tua-email@gmail.com` con la tua email in minuscolo (la stessa del punto 3) e clicca **Pubblica**.
6. In `js/config.js` metti la stessa email anche in `ADMIN_EMAILS`.

Il piano gratuito (Spark) basta e avanza per una squadra.

## 3. Pubblica su GitHub Pages

1. Nel repository `gestione-monitoraggio`, prima scarica una copia di quello che c'è (Code → Download ZIP), così hai un backup della vecchia app.
2. Elimina i vecchi file e carica (Add file → Upload files) **tutto il contenuto** di questa cartella: `index.html`, `atleta.html`, le cartelle `css`, `js`, `lib`, `vald`, `.github` e i file `firestore.rules` e `LEGGIMI.md`. La cartella `.github` è nascosta: in Windows attiva "Elementi nascosti" in Esplora file per vederla.
3. Dopo un paio di minuti trovi:
   - dashboard: `https://nasattialice-max.github.io/gestione-monitoraggio/`
   - portale giocatrici: `https://nasattialice-max.github.io/gestione-monitoraggio/atleta.html`

## 4. Primo utilizzo

1. Entra nella dashboard, vai su **Giocatrici → + Nuova giocatrice**. Il PIN viene generato da solo e lo puoi cambiare.
2. **Stampa** il QR della squadra e attaccalo in palestra. Puoi anche stampare il QR personale di ogni giocatrice, che apre già il suo nome e riporta il PIN.
3. Comunica a ciascuna il suo PIN.

## Accesso per gli altri allenatori

1. Nella dashboard vai su **Giocatrici → Staff → + Aggiungi allenatore** e inserisci nome ed email.
2. L'allenatore apre la dashboard, scrive la sua email, sceglie una password e clicca **Primo accesso: crea la password**.
3. Da quel momento vede **Calendario** (aggiunge, modifica, ripete e copia gli impegni della settimana), la **Dashboard** e i profili. Non vede il ciclo e non può modificare rosa e dati.

## Salti delle pedane (VALD ForceDecks)

I salti finiscono nella scheda **Salti** di ogni giocatrice e nella colonna **CMJ** della dashboard. L'allarme scatta se il CMJ è almeno il 7% sotto la media delle sue ultime 6 sessioni. Ci sono due modi per farli arrivare.

**A. In automatico ogni lunedì sera** (richiede le API VALD):
1. Scrivi a support@vald.com chiedendo l'accesso alle *External APIs* e indica l'ID della tua organizzazione (lo trovi in VALD Hub). Ti mandano `client ID`, `client secret` e `tenant ID`.
2. Firebase → Impostazioni progetto → **Account di servizio** → **Genera nuova chiave privata**. Scarica un file JSON: tienilo segreto e non caricarlo nel repository.
3. Su GitHub, nel repository: Settings → Secrets and variables → Actions → **New repository secret**. Crea `VALD_CLIENT_ID`, `VALD_CLIENT_SECRET`, `VALD_TENANT_ID` e `FIREBASE_SERVICE_ACCOUNT` (in quest'ultimo incolla tutto il contenuto del JSON).
4. Carica anche le cartelle `.github` e `vald`. Il lavoro "Salti VALD → app" parte da solo ogni lunedì alle 21:00 (22:00 con l'ora legale) e scarica CMJ e SJ degli ultimi 8 giorni. Puoi lanciarlo a mano da **Actions → Salti VALD → app → Run workflow**.
5. Le giocatrici vengono abbinate per nome. Se in VALD Hub una compare con un nome diverso, scrivilo nella sua scheda (**Nome in VALD Hub**). Dopo il primo abbinamento l'app usa l'ID VALD.
6. Rilanciare il lavoro non crea doppioni. Nella pagina del lavoro su GitHub trovi il riepilogo con i nomi non abbinati.

> Attenzione: GitHub sospende i lavori programmati se il repository resta senza modifiche per 60 giorni e manda un'email per riattivarli. In quel caso basta cliccare "Enable workflow".

**B. A mano con un file**, finché l'automatico non è pronto: in VALD Hub esporti i test ForceDecks in CSV, poi in **Dati → Importa test** controlli gli abbinamenti e importi. Se lo stesso test arriva sia dal CSV sia da VALD, l'app tiene il valore più alto del giorno.

## GymAware e Vitruve (VBT)

Esporta la sessione in CSV o Excel e caricala in **Dati → Importa test**; puoi selezionare più file insieme. L'app riconosce da sola atleta, data, esercizio, carico e velocità media, e per ogni carico tiene la ripetizione più veloce. Le sedute finiscono nella scheda **VBT** (profilo carico-velocità e 1RM stimato) con la fonte indicata, accanto a quelle inserite dalle giocatrici. Se il nome del file contiene "gymaware" o "vitruve", la fonte viene riconosciuta in automatico; altrimenti la scegli prima di importare.

## Menu dell'amministratore

- **Profili**: una scheda per ogni giocatrice con stato (Disponibile, In recupero, Infortunata), CMJ medio e ultimo, 1RM stimato, carichi a 0,7 e 0,5 m/s e Hooper del giorno. Cliccandola si apre il profilo completo, con le schede Benessere, Carico, Salti, Squat F-V, Ciclo, Note e Dati inviati.
- **Test**: si sceglie il giorno e si inseriscono per tutta la squadra il CMJ (altezza, RSImod, peak power, peso) e il back squat nel formato `40@0.85 50@0.72 60@0.58`. Da qui si importano anche i file di VALD, GymAware e Vitruve.
- **Rosa**: anagrafica (data di nascita, altezza, peso, stato, infortunio), PIN, QR e staff.
- In **Dati inviati** di ogni giocatrice puoi correggere o cancellare qualsiasi invio.

Gli allenatori vedono tutto, ma modificano solo il calendario e possono scrivere **note** sulle giocatrici.

## Cose utili da sapere

- **Domande dei questionari**: si cambiano in `js/config.js` (sezione `QUESTIONNAIRES`). Puoi modificare testi e opzioni o aggiungere domande. Non rinominare le `key` usate nei calcoli: sono elencate nel file.
- **Soglie degli allarmi** (Hooper, sonno, dolore, ACWR, calo di velocità): sono in `js/config.js`, sezione `ALERTS`.
- **Senza rete in palestra**: l'invio viene salvato sul telefono e parte da solo quando torna la connessione. La giocatrice vede il messaggio "Salvato sul telefono".
- **Doppio invio**: se una giocatrice manda due volte lo stesso questionario nello stesso giorno, vale l'ultimo.
- **VBT**: per ogni serie la giocatrice inserisce il carico e la velocità media della ripetizione migliore. Con almeno 2 carichi diversi (meglio 3 o 4) l'app calcola il profilo carico-velocità e l'1RM stimato alla MVT (0,30 m/s di default, modificabile per ogni giocatrice).
- **Ciclo**: gli inizi del ciclo si ricavano dalla domanda del mattino "Hai il ciclo oggi?", oppure li inserisci a mano nel profilo. Le fasi sono una stima basata sul calendario.
- **Backup**: nel menu **Dati** puoi scaricare il backup JSON ed esportare un CSV da aprire in Excel. Fai un backup ogni tanto.
- **Sicurezza**: le giocatrici possono solo inviare dati e non possono leggere quelli delle altre. Tutto il resto lo vedi solo tu. Il PIN evita gli invii a nome di un'altra, ma è una protezione leggera, non una password bancaria.
