# AppDellaDieta

App per la dieta, essenziale e un po' assillante: imposti periodo e obiettivo, registri cosa mangi,
e lei ti chiede a intervalli regolari se sei stato ligio. Ogni tanto ti chiede anche di pesarti.

Blazor WebAssembly standalone (.NET 10), nessun backend: i dati restano nel browser (localStorage).
Pubblicata su GitHub Pages: https://uz-cod.github.io/sandbox/app-della-dieta/

## Funzioni

| Scheda | Cosa fa |
|---|---|
| **Oggi** | Anello delle calorie, macro, giudizio del "coach" sulla giornata, andamento del peso, giorni ligi di fila, foto, recap |
| **Diario** | Pasti del giorno (colazione, spuntino, pranzo, merenda, cena, fuori pasto); ricerca tra ~60 alimenti italiani, alimenti personalizzati, foto |
| **Peso** | Curva del peso (mattino / sera) rispetto al percorso previsto, registrazione e storico |
| **Impostazioni** | Utente, piano, controlli, extra della sera, peso in home, pesate, orari, notifiche, export/import, abbandono |

- **Login fittizia**: al primo avvio chiede solo il nome, salvato in localStorage. "Esci" dimentica il nome, i dati restano.
- **Foto del piatto**: l'app "indovina" le calorie dai colori della foto (canvas 64×64 nel browser, classificazione
  HSV: verde = verdura, beige = carboidrati, marrone = carne/fritto/dolci, rosso = sugo/carne, bianco = piatto).
  Volutamente non scientifico: la stima si corregge con uno slider e finisce nel diario come "stima" con la miniatura.
- **Recap serale**: il controllo prima di dormire riepiloga il diario e propone gli extra fuori pasto con un tocco
  (default: biscotti, cracker, merendina, frutta; modificabili nelle impostazioni).
- **Peso in home**: "Solo andamento" (default, discreto: freccia ▼ verde / ▲ rossa con la differenza dall'inizio)
  oppure "Mostra peso" (peso → obiettivo, più la freccia).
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
