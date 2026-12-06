# Assessment site

Standalone task and questionnaire website. The companion `pre-assessment` and
`post-assessment` branches host the two assessment forms.

## Participant flow

- An administrator provisions an account using the participant's Prolific ID.
- The participant signs in and changes the initial password before proceeding.
- The site presents instructions and a task brief, records server-side start and
  finish timestamps, then presents ten multiple-choice questions and the six
  CoCo execution questionnaire items (five written responses and one scale).
- Question answers and task progress are stored in MongoDB. Administrators can
  view participant status and question text from either site's dashboard.

Reference ZIPs are provisioned in MongoDB for authenticated participants.
Evaluation ZIPs are stored separately and accessible only to administrators;
they are not yet used for grading. The site asks participants to confirm that
recording has started, but does not verify or perform the recording itself.
Answer sheets and external AI interaction logs are uploaded after the task and
stored in MongoDB, with administrator-only downloads. Each file is limited to
3 MiB. Participants who did not use AI can indicate that instead of a log.
After the questionnaire, a final page asks the participant to upload their screen
recording (.mp4, .mov, .m4v, .webm or .mkv, up to 10 GB). The browser uploads it
straight to Google Cloud Storage over a resumable upload session created by
`/api/recording`, so the video never passes through Vercel. Files land in
`gs://coco-workflow-agent/pre-assessment/` or `post-assessment/` as
`<participantId>_<timestamp>_<name>.<ext>`; completed uploads are listed in the
admin dashboard. Do not use the site for a real study until the remaining
protocol requirements are settled.

## Configuration and deployment

The site uses Vercel serverless functions and the Node.js MongoDB driver. Set
`MONGODB_URI`, `MONGODB_DB`, `ADMIN_SESSION_SECRET` and `ADMIN_PASSWORD_HASH`
as deployment environment variables. Also set `GCS_SERVICE_ACCOUNT_JSON` (a service account key as raw JSON or base64) and
optionally `GCS_BUCKET` (default `coco-workflow-agent`) for recording uploads. Never
commit their values or other secrets.

### Recording upload bucket setup

Grant the service account `Storage Object Creator` on the bucket (it needs no read
access), and allow browser uploads from both site origins:

```
gcloud storage buckets update gs://coco-workflow-agent --cors-file=gcs-cors.json
```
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
