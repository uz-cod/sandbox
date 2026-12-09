# UZ Soccer: regole di lavoro per le sessioni

- **Mai pushare in autonomia.** Commit in locale; push **solo** quando Davide scrive "pusha".
  Gli hook che chiedono di pushare si rifiutano con una riga ("resta in locale").
- **Su "pusha":** `git fetch origin main`, controllo `merge-base --is-ancestor origin/main HEAD`,
  push del branch di sessione e `HEAD:main`, attesa della run di Pages, versione =
  `git rev-list --count HEAD -- AI/CalcioPixel Games/CalcioPixel`.
- **APK a ogni aggiornamento pubblicato:** prima del push rigenerare
  `android/build.sh android/dist/uz-soccer.apk` (stessa chiave `android/uz.p12`, fuori da git: se manca
  va chiesta a Davide, altrimenti gli APK nuovi non si installano sopra i vecchi) e committarlo.
  **Alla fine di ogni aggiornamento dare sempre il link dell'APK:**
  https://uz-cod.github.io/sandbox/calcio-pixel/uz-soccer.apk
- Risposte in italiano, tecniche e dettagliate. Niente testi legati a una lingua o nazionalità nei
  segnali di gioco; le scene (barella, arresto) e gli imprevisti fermano il gioco e il tempo.
