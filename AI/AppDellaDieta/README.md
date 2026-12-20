# AppDellaDieta

App per la dieta, essenziale e un po' assillante: imposti periodo e obiettivo, registri cosa mangi,
e lei ti chiede a intervalli regolari se sei stato ligio. Ogni tanto ti chiede anche di pesarti.

Blazor WebAssembly standalone (.NET 10), nessun backend: i dati restano nel browser (localStorage).
Pubblicata su GitHub Pages: https://uz-cod.github.io/sandbox/app-della-dieta/

## Funzioni

| Scheda | Cosa fa |
|---|---|
| **Oggi** | Slancio 🔥, anello delle calorie, macro, giudizio del "coach" sulla giornata, andamento del peso, foto, recap |
| **Diario** | Pasti del giorno (colazione, spuntino, pranzo, merenda, cena, fuori pasto); ricerca tra ~70 alimenti italiani (anche panettone, pandoro, torrone, cotechino, zampone…), alimenti personalizzati, foto |
| **Peso** | Curva del peso (mattino / sera) rispetto al percorso previsto, registrazione e storico |
| **Impostazioni** | Utente, piano, controlli, extra della sera, peso in home, pesate, orari, notifiche, export/import, abbandono |

- **Slancio 🔥** (come su Duolingo): i giorni di fila "in riga", calcolati dall'app dal diario, non autodichiarati.
  - Un giorno è in riga se le calorie stanno entro l'obiettivo più un margine e se nel diario c'è almeno metà
    dell'obiettivo (un diario vuoto non è un giorno buono). Il giorno si chiude a mezzanotte; correggendo il diario
    di un giorno passato, lo slancio si ricalcola (nulla viene salvato: si rigioca tutto dal primo giorno del piano).
  - **Congelamenti 🧊**: si parte con 1, se ne guadagna 1 ogni 7 giorni in riga; coprono da soli uno sgarro o un
    diario vuoto: lo slancio resta vivo ma non sale.
  - **Severità** = tono del coach, senza impostazioni nuove: Gentile +15% e max 3 congelamenti, Deciso +10% e 2,
    Implacabile +5% e 1.
  - **Missione recupero 🩹**: se lo slancio si spegne, il giorno dopo restando sotto il 90% dell'obiettivo (mai sotto il
    minimo sicuro) torna com'era. Si può rifiutare ("ricomincio da 1").
  - Traguardi 3, 7, 14, 30, 50, 100 (la fiamma diventa blu), record personale.
  - In home: card con fiamma, numero, congelamenti, settimana e "puoi ancora mangiare X kcal" con obiettivo e limite;
    al mattino una notizia su ieri (congelamento usato, slancio spento, traguardo). Toccando la card: pagina con
    calendario del mese (fascia arancio continua sui giorni di slancio), traguardi e cronologia.
  - "Sei stato ligio?" resta, ma il verdetto lo calcola l'app ("In riga: 1.520 su 1.786 kcal") e si aggiorna mentre
    aggiungi gli extra; la risposta registrata è quella del diario.
  - Notifiche (se attive): diario vuoto alle 17, limite vicino o superato la sera, missione a rischio, notizie del
    mattino. Al massimo 2 al giorno, mai di notte, mai se va tutto bene.
- **Login fittizia**: al primo avvio chiede solo il nome, salvato in localStorage. "Esci" dimentica il nome, i dati restano.
- **Foto del piatto**: riconoscimento sul dispositivo, senza backend, con due modelli ONNX nel browser
  (onnxruntime-web, WebAssembly):
  1. ConvNeXt-Tiny addestrato su Food-101 (101 piatti, INT8, 34 MB, Apache-2.0): 84% al primo tentativo, 97% tra i
     primi cinque su 1000 foto di validazione.
  2. TinyCLIP ViT-40M (MIT, 40 MB), zero-shot, per i cibi di tutti i giorni che Food-101 non conosce (60):
     frutta, yogurt, pane, grissini, cracker, cornetto, verdure, pasta al pomodoro / al pesto / in bianco, riso in bianco,
     trancio di pizza, hamburger al piatto, bastoncini di pesce, formaggio, mozzarella, latte, caffellatte, tè,
     bibite gassate, biscotti, merendine e i dolci di Natale: panettone, pandoro, torrone, struffoli,
     panforte, cantucci, ricciarelli, mostaccioli, tronchetto, frutta secca; per Capodanno lenticchie, ceci,
     cotechino o zampone, cotechino con lenticchie. (Pizza, risotto, hamburger, lasagne, carbonara, ragù… li fa già il primo.)
     CLIP prende il posto del primo modello solo se è sicuro (> 70%) che sia uno di questi.
     Misurato su foto reali: pane 84%, frutta 96%, latticini 88%; piatti Food-101 presi per errore ~1%.
  Mostra i 3 più probabili con la percentuale (sotto il 50% dice che non è sicuro), la porzione
  (piccola ×0,7 / normale / abbondante ×1,4), le calorie tipiche (correggibili) e un tasto **"+ condimento"**
  (olio, burro, sugo: +90 kcal su pasta, riso, insalate e verdure, +45 su secondi e pizza), perché la foto non lo vede.
  ~0,4 s a foto. I modelli (~80 MB) si scaricano alla prima foto e restano in cache (Cache API). Se non sono
  disponibili (offline al primo uso) si torna alla stima a occhio dai colori.
- **Correggere a mano**, quando il modello sbaglia:
  - "🔎 Non è questo?" apre la ricerca tra tutti i 161 piatti conosciuti (senza accenti, "te" trova "Tè"), con i
    piatti **usati di recente** come scorciatoie; se non c'è, "lo scrivo io" passa a nome e calorie a mano;
  - le calorie si correggono con −50 / −10 / +10 / +50 o scrivendo il numero;
  - l'app **ricorda le correzioni**: se correggi "Alette di pollo" in "Bastoncini di pesce", la prossima volta che
    il modello dice "Alette di pollo" propone per primi i bastoncini ("↺ tua correzione"); se scegli il piatto del
    modello, la correzione si dimentica;
  - nel **diario** tocchi una voce e la correggi anche dopo: nome (o un altro piatto), calorie o grammi, pasto.
- **Recap serale**: il controllo prima di dormire riepiloga il diario e propone gli extra fuori pasto con un tocco
  (default: biscotti, cracker, merendina, frutta; modificabili nelle impostazioni).
- **Peso in home**: "Solo andamento" (default, discreto: freccia ▼ verde / ▲ rossa con la differenza dall'inizio)
  oppure "Mostra peso" (peso → obiettivo, più la freccia).
- **Versione**: in fondo alle impostazioni e nella schermata di login, `v1.0.<commit della cartella>` · data di build.
- **Export/Import JSON**: tutti i dati in un file leggibile (`appdelladieta-AAAA-MM-GG.json`), reimportabile.

- **Piano**: data di inizio e di fine scelte dall'utente, peso di partenza (obbligatorio, pesandosi prima di iniziare) e peso obiettivo.
- **Target calorico adattivo**: BMR Mifflin-St Jeor × fattore di attività (TDEE), meno il deficit necessario
  a coprire il peso rimanente nei giorni rimanenti, ricalcolato a ogni pesata. Limiti di sicurezza:
  deficit massimo 1000 kcal/giorno, surplus massimo 500, minimo 1200 kcal (donna) / 1500 (uomo).
  In fase di impostazione avvisa se il ritmo supera l'1% del peso a settimana, se l'obiettivo è sotto BMI 18,5
  e, se l'obiettivo non è raggiungibile in sicurezza, propone una data di fine.
- **Controlli ("sei stato ligio?")**: ogni N ore dal risveglio (1-6, default 4) più un bilancio mezz'ora prima di dormire.
  Tono configurabile: *Gentile*, *Deciso*, *Implacabile*. Il giudizio tiene conto del diario reale e dell'ora del giorno,
  e non premia mai il mangiare troppo poco. "Più tardi" rimanda di 30 minuti.
- **Pesate**: ogni N giorni (default 3, mai ogni giorno), al risveglio (entro 3 ore) e/o prima di dormire, più una pesata finale l'ultimo giorno.
- **Abbandono**: "Non ce la faccio più…" apre un messaggio con un fiore appassito sotto la pioggia (e un piccolo germoglio).
  Si può riprovare, riprovare con meno pressione (tono gentile, controlli più radi) o abbandonare: i promemoria si fermano
  e la schermata di congedo invita a riprovare. "Riprovo" riparte da oggi, con il peso attuale.

### Notifiche
I controlli compaiono come pannello nell'app; con le notifiche del browser attive arrivano anche quando la scheda è in
background. Senza un server di push funzionano **solo finché l'app è aperta** (anche in un'altra scheda o installata come PWA).

## Struttura

```
AppDellaDieta.Core   logica pura, senza dipendenze: nutrizione, piano, promemoria, coach, alimenti, stato (JSON source-generated)
AppDellaDieta.Web    Blazor WebAssembly: componenti in Components/, Store (localStorage + JS interop), wwwroot
                     wwwroot/models: modelli Food-101 e TinyCLIP (vedi README lì), wwwroot/lib/ort: onnxruntime-web 1.22.0
AppDellaDieta.Tests  xUnit sul Core
```

## Comandi

```bash
dotnet test AI/AppDellaDieta/AppDellaDieta.Tests
dotnet run --project AI/AppDellaDieta/AppDellaDieta.Web
dotnet publish AI/AppDellaDieta/AppDellaDieta.Web -c Release -o build/app-della-dieta
```

I valori nutrizionali sono approssimativi (tabelle di composizione pubbliche): adatti a un diario, non a un uso clinico.
L'app non sostituisce il parere di un medico o di un nutrizionista.
