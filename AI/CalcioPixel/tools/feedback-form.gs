/**
 * UZ Soccer: fills in the testers' feedback form (Google Forms) with its questions.
 *
 * How to use (once):
 *   1. open https://script.google.com, New project, paste this file over the sample code;
 *   2. Run > buildFeedbackForm, and allow access to your forms when Google asks;
 *   3. the log prints the link to send; the game's menu row "TELL US WHAT YOU THINK" opens it.
 *
 * The form already exists (created in Drive with the id below; the game links to its published URL
 * https://docs.google.com/forms/d/e/1FAIpQLSds7uhNjF4mFjo6vbIlgyvww_qHhmTueQX5mP2a19ygvWIgYg/viewform), so the
 * link in the game does not change. Running it again rebuilds the questions from scratch.
 * The questions are in Italian: the first testers are Italian friends.
 */
const FORM_ID = '1FXwwUpbVIVN1ntRFGB3YAWNYZbD8Fk3tbON8DnhflUk';

function buildFeedbackForm() {
  const form = FormApp.openById(FORM_ID);
  form.getItems().forEach(item => form.deleteItem(item));

  form.setTitle('UZ Soccer - Dicci cosa ne pensi')
    .setDescription('Grazie per aver provato UZ Soccer! Due minuti, tutte le domande sono facoltative ' +
      'tranne la prima. Non chiediamo nome ne email.')
    .setCollectEmail(false)
    .setLimitOneResponsePerUser(false)
    .setAllowResponseEdits(false)
    .setProgressBar(false)
    .setConfirmationMessage('Grazie! Ogni risposta finisce davvero nel gioco.');

  form.addCheckboxItem().setTitle('Su cosa hai giocato?').setRequired(true)
    .setChoiceValues(['PC con tastiera', 'PC con gamepad', 'Telefono', 'Tablet']);

  form.addMultipleChoiceItem().setTitle('Quanti anni hai?')
    .setChoiceValues(['Meno di 14', '14-20', '21-35', '36-50', 'Piu di 50']);

  form.addMultipleChoiceItem().setTitle('Giocavi ai giochi di calcio degli anni 80/90?')
    .setChoiceValues(['Si, tantissimo', 'Qualche volta', 'No, mai']);

  form.addScaleItem().setTitle('Hai capito i comandi senza che nessuno te li spiegasse?')
    .setBounds(1, 5).setLabels('Per niente', 'Subito');

  form.addMultipleChoiceItem().setTitle('Quante partite hai giocato prima di smettere?')
    .setChoiceValues(['1', '2-3', '4-10', 'Piu di 10']);

  form.addScaleItem().setTitle('Quanto ti sei divertito?')
    .setBounds(1, 5).setLabels('Noia', 'Tantissimo');

  form.addMultipleChoiceItem().setTitle('La CPU e...')
    .setChoiceValues(['Troppo facile', 'Giusta', 'Troppo difficile']);

  form.addCheckboxItem().setTitle('Cosa hai provato?')
    .setChoiceValues(['Allenamento', '1 giocatore contro CPU', '2 giocatori', 'Meteo (pioggia, neve...)',
      'Campo lunghissimo', 'Buche nel campo', 'Palla di fuoco']);

  form.addParagraphTextItem().setTitle('Cosa ti ha fatto ridere?');
  form.addParagraphTextItem().setTitle('Cosa ti ha fatto arrabbiare o ti e sembrato ingiusto?');
  form.addParagraphTextItem().setTitle('Hai trovato errori o cose strane? Dove?')
    .setHelpText('Se puoi, scrivi anche la versione: e in basso a destra nel menu (es. V1.0.25).');

  form.addMultipleChoiceItem().setTitle('Pagheresti 1 euro, una volta sola, per la versione completa ' +
    'senza inviti a pagare e con le opzioni pazze sbloccate?')
    .setChoiceValues(['Si', 'Forse', 'No']);

  form.addParagraphTextItem().setTitle('Cosa aggiungeresti o cambieresti?');

  // Publish first: an unpublished form refuses setAcceptingResponses ("modulo non pubblicato").
  form.setPublished(true);
  form.setAcceptingResponses(true);

  Logger.log('Link da mandare ai tester: ' + form.getPublishedUrl());
  Logger.log('Risposte: ' + form.getEditUrl() + ' (scheda Risposte)');
}
