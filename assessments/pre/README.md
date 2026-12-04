# Pre-assessment — Task Understanding

A standalone ten-question quiz taken by participants **after** the staffing allocation task,
with no access to the task files. Answers are recorded; no score is shown, so that
this quiz cannot teach a participant before they sit the other assessment.

Plain static site: `index.html` plus `config.js`. No build step, no framework.

## Deploy to Vercel

1. Import this repository at <https://vercel.com/new>.
2. Framework preset: **Other**. Leave the build command and output directory empty.
3. Deploy.

Every push to `main` redeploys.

## Connect it to the response sheet

Until `config.js` has an endpoint the page runs in fallback mode: it works, but
instead of saving it shows participants an answer code to send on by hand.

1. Follow the setup steps at the top of `apps-script/Code.gs`.
2. Put the Web app URL in `config.js`:

   ```js
   window.ASSESSMENT_CONFIG = {
     endpoint: "https://script.google.com/macros/s/AKfyc.../exec"
   };
   ```

3. Commit and push. Open the site and check that the banner reads
   "Your answers will be saved when you submit."

Both assessments can share one Apps Script and one spreadsheet — the script
writes `pre` and `post` into separate tabs. Use the same URL in both repositories.

## Changing the backend later

`sendResponse()` near the top of the script block in `index.html` is the only
place that knows where answers go. It receives the payload below and resolves
`true` on success:

```json
{
  "assessment": "pre",
  "participantId": "P-014",
  "answers": ["A","B","C","D","A","B","C","D","A","B"],
  "submittedAt": "2026-12-04T10:21:33.000Z",
  "userAgent": "..."
}
```

To move to Supabase, or to the study portal API, replace that one function.
Nothing else in the page depends on the backend.

## Editing the questions

Questions live in the `DATA` array inside `index.html`. Each entry is
`{t: title, q: stem, o: [four options]}`, in display order. **The file holds no
answer key** — correct answers are kept outside the site, so a participant who
reads the page source learns nothing from it.

## Notes

- Answers in progress are kept in `localStorage`, so reloading mid-quiz does not
  lose them. They are cleared once a submission is saved.
- The page is `noindex, nofollow` and sends no referrer.
- Submit stays disabled until a participant ID is entered and all ten questions
  are answered.
