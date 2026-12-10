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

Reference ZIPs are provisioned in MongoDB. A participant can download them only after starting the task, so the timer cannot be bypassed.
Evaluation ZIPs are stored separately and accessible only to administrators;
they are not yet used for grading. The task itself is not recorded (the Codex log covers it). From the start of the
questions until the questionnaire is submitted, the site records the participant's entire screen in the browser
(`session-guard.js`) and sends it to Cloud Storage in pieces while recording. A
participant whose browser cannot record may use their own recorder instead.
Switching to another tab or app during the questions shows a reminder.
Answer sheets are stored in MongoDB (3 MiB limit). For the Codex log the site gives
a prompt that has Codex collect the session files into one ZIP, which is uploaded
to Cloud Storage. Downloads through the site are administrator-only.
After the questionnaire, the final page finishes the in-browser recording, or, if none
was received, asks the participant to upload a screen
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

## Try as participant (admin preview)

Admin → "Try as participant" → "Start preview" runs the real participant pages (instructions, task, questions, questionnaire, uploads, completion screen) without saving anything. `preview.js` answers the participant API inside the browser and keeps progress in `sessionStorage`; "Start over" resets it and "Back to admin" leaves. Reference files still download from the real materials, screen sharing can be tried but nothing is recorded, and uploaded files are discarded.

## AI Self-Efficacy Scale

Before the task starts, participants answer the four statements from the Coco app (1–5, same wording) on both Pre and Post. Answers are stored once in `assessment_self_efficacy` and shown under each participant in the admin progress view.
