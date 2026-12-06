# Assessment site

Standalone task and questionnaire website. The companion `pre-assessment` and
`post-assessment` branches host the two assessment forms.

## Participant flow

- An administrator provisions an account using the participant's Prolific ID.
- The participant signs in and changes the initial password before proceeding.
- The site presents instructions and a task brief, records server-side start and
  finish timestamps, then presents ten multiple-choice questions.
- Question answers and task progress are stored in MongoDB. Administrators can
  view participant status and question text from either site's dashboard.

Reference-file downloads, answer-sheet and interaction-log uploads, and
screen-recording submission are not implemented. Do not use the site for a
real study until these requirements and the study protocol are settled.

## Configuration and deployment

The site uses Vercel serverless functions and the Node.js MongoDB driver. Set
`MONGODB_URI`, `MONGODB_DB`, `ADMIN_SESSION_SECRET` and `ADMIN_PASSWORD_HASH`
as deployment environment variables. Never commit their values or other secrets.
Use the same database for both sites. Each site maintains its own login cookie.
`ADMIN_PASSWORD_HASH` is a random hex salt, a colon, and a 64-byte scrypt hash
encoded as hex. Use a strong administrator password and a random session secret.

The site uses a shared initial participant password that must be changed on first
sign-in. It cannot prevent someone who knows a participant's ID from claiming
the account first. Resolve this risk before deploying to study participants.

Use `npm ci` and `npm test` with Node.js 22. Tests mock MongoDB and do not replace
testing the real deployment. When changing questions, keep the corresponding
section of `assessment-questions.json` in sync with `DATA` in `index.html`.

The legacy `apps-script` directory is retained for historical reference; current
submissions go through `/api/submit`, not Google Sheets. Earlier spreadsheet
responses are not automatically migrated to MongoDB.
