import { MongoClient } from 'mongodb';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

let connection;
export async function database() {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) throw new Error('Database is not configured');
  if (!connection) connection = new MongoClient(process.env.MONGODB_URI).connect().catch(e => { connection = null; throw e; });
  return (await connection).db(process.env.MONGODB_DB);
}
export function validPassword(password) {
  const stored = process.env.ADMIN_PASSWORD_HASH || '';
  const [salt, expected] = stored.split(':');
  if (!salt || !/^[0-9a-f]{128}$/i.test(expected || '') || typeof password !== 'string' || password.length > 1024) return false;
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}
function signingKey() {
  const value = process.env.ADMIN_SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('Admin session secret is not configured');
  return value;
}
export function createSession(username = 'admin', role = 'admin', version = 0) {
  const payload = Buffer.from(JSON.stringify({ username, role, version, exp: Date.now() + 8 * 60 * 60 * 1000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
  const signature = createHmac('sha256', signingKey()).update(payload).digest('base64url');
  return payload + '.' + signature;
}
export function getSession(req) {
  const cookie = (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith('assessment_admin='));
  if (!cookie) return null;
  const [payload, signature, extra] = cookie.slice('assessment_admin='.length).split('.');
  if (!payload || !signature || extra) return false;
  const expected = createHmac('sha256', signingKey()).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
  try { const value = JSON.parse(Buffer.from(payload, 'base64url').toString()); return value.exp > Date.now() && typeof value.username === 'string' && ['admin','participant'].includes(value.role) ? value : null; } catch { return null; }
}
export function isAdmin(req) { return getSession(req)?.role === 'admin'; }
export async function participantForSession(db, session, allowPasswordChange = false) {
  if (!session || session.role !== 'participant') return null;
  const user = await db.collection('assessment_users').findOne({username:session.username});
  if (!user || (user.sessionVersion || 0) !== (session.version || 0) || (!allowPasswordChange && user.mustChangePassword)) return null;
  return user;
}
export function hashPassword(password) { const salt = randomBytes(16).toString('hex'); return salt + ':' + scryptSync(password, salt, 64).toString('hex'); }
export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !/^[0-9a-f]{128}$/i.test(hash || '') || typeof password !== 'string' || password.length > 128) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(hash, 'hex'));
}
export function parseBody(req) { return typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
export function validSubmission(body) {
  return body && ['pre','post'].includes(body.assessment) &&
    typeof body.participantId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.participantId) &&
    Array.isArray(body.answers) && body.answers.length === 10 && body.answers.every(a => ['A','B','C','D'].includes(a));
}
export function noCache(res) { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); }
