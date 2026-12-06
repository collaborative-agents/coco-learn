import { Storage } from '@google-cloud/storage';

let storage;
export function bucketName() { return process.env.GCS_BUCKET || 'coco-workflow-agent'; }
function client() {
  if (storage) return storage;
  const raw = (process.env.GCS_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) throw new Error('Cloud Storage is not configured');
  const credentials = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  storage = new Storage({ projectId: credentials.project_id, credentials });
  return storage;
}
/* Starts a resumable upload and returns its session URL. The browser PUTs the
   recording straight to that URL, so the video never passes through Vercel
   (serverless request bodies are limited to 4.5 MB). The URL is a bearer
   secret for this one object name; the service account key never leaves the
   server. */
export async function createUploadSession({ objectName, contentType, origin }) {
  const file = client().bucket(bucketName()).file(objectName);
  const [uri] = await file.createResumableUpload({ origin, metadata: { contentType } });
  return uri;
}
