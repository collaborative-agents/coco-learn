import { createHash } from 'node:crypto';
import { database, getSession, isAdmin, noCache, parseBody, participantForSession } from '../lib/server.js';

const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = new Set(['reference', 'evaluation']);
const PARTS = new Set(['pre', 'post']);

export default async function handler(req, res) {
  noCache(res);
  try {
    if (req.method === 'POST') {
      if (!isAdmin(req)) return res.status(401).json({ok:false,error:'Admin sign-in required.'});
      const body = parseBody(req) || {};
      if (!PARTS.has(body.assessment) || !TYPES.has(body.kind) || typeof body.data !== 'string' || body.data.length > Math.ceil(MAX_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)) return res.status(400).json({ok:false,error:'Invalid material.'});
      const bytes = Buffer.from(body.data, 'base64');
      if (bytes.length < 4 || bytes.length > MAX_BYTES || !bytes.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]))) return res.status(400).json({ok:false,error:'Upload a ZIP file no larger than 3 MiB.'});
      const digest = createHash('sha256').update(bytes).digest('hex');
      const db = await database();
      await db.collection('assessment_materials').insertOne({assessment:body.assessment,kind:body.kind,data:bytes,sha256:digest,uploadedAt:new Date()});
      return res.status(201).json({ok:true,sha256:digest,size:bytes.length});
    }
    if (req.method !== 'GET') return res.status(405).json({ok:false});
    const {assessment,kind} = req.query || {};
    if (!PARTS.has(assessment) || !TYPES.has(kind)) return res.status(400).json({ok:false,error:'Invalid material request.'});
    const admin = isAdmin(req);
    if (kind === 'evaluation' && !admin) return res.status(403).json({ok:false,error:'Admin access required.'});
    const db = await database();
    if (!admin) {
      const user = await participantForSession(db,getSession(req));
      if (!user) return res.status(401).json({ok:false,error:'Please sign in first.'});
      const started = await db.collection('assessment_tasks').findOne({username:user.username,assessment});
      if (!started?.startedAt) return res.status(403).json({ok:false,error:'Start the task to download the reference files.'});
    }
    const item = await db.collection('assessment_materials').findOne({assessment,kind},{sort:{uploadedAt:-1}});
    if (!item) return res.status(404).json({ok:false,error:'These materials are not available yet.'});
    const bytes = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data.buffer);
    res.setHeader('Content-Type','application/zip');
    res.setHeader('Content-Disposition',`attachment; filename="${assessment}-${kind}-files.zip"`);
    return res.status(200).send(bytes);
  } catch {
    return res.status(503).json({ok:false,error:'Materials are temporarily unavailable.'});
  }
}
