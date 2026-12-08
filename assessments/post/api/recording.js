import { database, getSession, participantForSession, parseBody, noCache } from '../lib/server.js';
import { createUploadSession } from '../lib/gcs.js';

const MAX_BYTES = 10 * 1024 ** 3;
const types = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', mkv: 'video/x-matroska' };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
function requestOrigin(req) {
  const value = req.headers.origin || (req.headers.host ? `https://${req.headers.host}` : '');
  try { const u = new URL(value); return u.protocol === 'https:' || u.hostname === 'localhost' ? u.origin : undefined; } catch { return undefined; }
}
export default async function handler(req, res) {
  noCache(res);
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  try {
    const body = parseBody(req) || {};
    const { assessment, action } = body;
    if (!['pre', 'post'].includes(assessment) || !['status', 'start', 'complete', 'live_start', 'live_complete'].includes(action)) return res.status(400).json({ ok: false, error: 'Invalid request.' });
    const db = await database();
    const user = await participantForSession(db, getSession(req));
    if (!user) return res.status(401).json({ ok: false, error: 'Please sign in.' });
    const key = { assessment, participantId: user.username };
    const recordings = db.collection('assessment_recordings');
    // The in-browser recording runs from the start of the task, so it is accepted before the questionnaire.
    if (action === 'live_start') {
      const ext = { 'video/webm': 'webm', 'video/mp4': 'mp4' }[body.contentType];
      if (!ext) return res.status(400).json({ ok: false, error: 'This browser records in an unsupported format.' });
      const objectName = `${assessment}-assessment/${user.username}_${stamp()}_screen.${ext}`;
      const uploadUrl = await createUploadSession({ objectName, contentType: body.contentType, origin: requestOrigin(req) });
      await recordings.insertOne({ ...key, objectName, filename: `screen-recording.${ext}`, size: 0, live: true, status: 'pending', createdAt: new Date() });
      return res.status(200).json({ ok: true, uploadUrl, objectName });
    }
    if (action === 'live_complete') {
      const found = typeof body.objectName === 'string' ? await recordings.findOne({ ...key, objectName: body.objectName, live: true }) : null;
      if (!found) return res.status(404).json({ ok: false, error: 'Upload not found.' });
      if (!Number.isInteger(body.size) || body.size < 1) return res.status(400).json({ ok: false, error: 'Invalid recording size.' });
      await recordings.updateOne({ ...key, objectName: body.objectName }, { $set: { status: 'uploaded', size: body.size, uploadedAt: new Date() } });
      return res.status(200).json({ ok: true });
    }
    if (!await db.collection('assessment_questionnaires').findOne(key)) return res.status(409).json({ ok: false, error: 'Complete the questionnaire first.' });
    if (action === 'status') {
      const done = await recordings.find({ ...key, status: 'uploaded' }).toArray();
      return res.status(200).json({ ok: true, complete: done.length > 0, recordings: done.map(r => ({ filename: r.filename, size: r.size, uploadedAt: r.uploadedAt })) });
    }
    if (action === 'start') {
      const original = typeof body.filename === 'string' ? body.filename.split(/[\\/]/).pop() : '';
      const ext = original.includes('.') ? original.split('.').pop().toLowerCase() : '';
      const size = body.size;
      if (!types[ext]) return res.status(400).json({ ok: false, error: 'Choose a video file (.mp4, .mov, .m4v, .webm or .mkv).' });
      if (!Number.isInteger(size) || size < 1 || size > MAX_BYTES) return res.status(400).json({ ok: false, error: 'The recording must be larger than 0 bytes and no larger than 10 GB.' });
      const base = original.slice(0, -(ext.length + 1)).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'recording';
      const objectName = `${assessment}-assessment/${user.username}_${stamp()}_${base}.${ext}`;
      const uploadUrl = await createUploadSession({ objectName, contentType: types[ext], origin: requestOrigin(req) });
      await recordings.insertOne({ ...key, objectName, filename: original.slice(-200), size, status: 'pending', createdAt: new Date() });
      return res.status(200).json({ ok: true, uploadUrl, objectName, contentType: types[ext] });
    }
    const pending = typeof body.objectName === 'string' ? await recordings.findOne({ ...key, objectName: body.objectName }) : null;
    if (!pending) return res.status(404).json({ ok: false, error: 'Upload not found.' });
    await recordings.updateOne({ ...key, objectName: body.objectName }, { $set: { status: 'uploaded', uploadedAt: new Date() } });
    return res.status(200).json({ ok: true });
  } catch { return res.status(503).json({ ok: false, error: 'Could not prepare the upload. Please try again.' }); }
}
