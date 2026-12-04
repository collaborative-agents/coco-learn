/**
 * Meridian human-evaluation study — response collector.
 *
 * SETUP
 *  1. Create a Google Sheet to hold the responses.
 *  2. In that Sheet: Extensions -> Apps Script. Delete the placeholder code
 *     and paste this file in. (Creating the script from inside the Sheet is
 *     what makes getActiveSpreadsheet() below work.)
 *  3. Deploy -> New deployment -> type "Web app".
 *       Execute as:      Me
 *       Who has access:  Anyone
 *     Deploy, then copy the Web app URL. It ends in /exec.
 *  4. Paste that URL into config.js in BOTH site repositories and push.
 *
 * Both sites post here. Each assessment gets its own tab: "pre" and "post".
 *
 * NOTE ON ACCESS. "Anyone" means the URL accepts posts from anyone who has
 * it. That is normal for a study form and the URL is not published anywhere,
 * but it is not authentication: do not treat the sheet as tamper-proof.
 */

var HEADERS = [
  'receivedAt', 'assessment', 'participantId', 'submittedAt',
  'q1','q2','q3','q4','q5','q6','q7','q8','q9','q10',
  'userAgent'
];

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return json({ ok: false, error: 'empty body' });
    var body = JSON.parse(e.postData.contents);

    var slug = String(body.assessment || '').toLowerCase();
    if (slug !== 'pre' && slug !== 'post') return json({ ok: false, error: 'unknown assessment' });

    var answers = Array.isArray(body.answers) ? body.answers : [];
    if (answers.length !== 10) return json({ ok: false, error: 'expected 10 answers' });
    for (var i = 0; i < 10; i++) {
      if (['A','B','C','D'].indexOf(answers[i]) === -1) return json({ ok: false, error: 'bad answer at ' + (i + 1) });
    }

    var sheet = sheetFor(slug);
    var row = [new Date(), slug, String(body.participantId || ''), String(body.submittedAt || '')]
      .concat(answers)
      .concat([String(body.userAgent || '').slice(0, 300)]);
    sheet.appendRow(row);

    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json({ ok: true, service: 'meridian-assessment-collector' });
}

function sheetFor(slug) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(slug);
  if (!sheet) {
    sheet = ss.insertSheet(slug);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
