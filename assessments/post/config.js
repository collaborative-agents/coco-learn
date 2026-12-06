/* Where this site sends answers.
   Paste the Google Apps Script Web App URL between the quotes, commit, and
   Vercel redeploys. Leaving it empty puts the page in fallback mode: it still
   works, but participants get an answer code to send manually instead. */
window.ASSESSMENT_CONFIG = {
  endpoint: "/api/submit"
};
