import { database, isAdmin, noCache } from '../lib/server.js';
export default async function handler(req, res) {
  noCache(res);
  if (req.method !== 'GET') return res.status(405).json({ok:false});
  try {
    if (!isAdmin(req)) return res.status(401).json({ok:false,error:'Please sign in'});
    const db = await database();
    const [rows, users, tasks, questionnaires] = await Promise.all([
      db.collection('assessment_responses').find({}, {projection:{_id:0, assessment:1, participantId:1, answers:1, submittedAt:1, receivedAt:1}}).sort({receivedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_users').find({}, {projection:{_id:0, username:1, createdAt:1}}).sort({username:1}).limit(5001).toArray(),
      db.collection('assessment_tasks').find({}, {projection:{_id:0,username:1,assessment:1,startedAt:1,endedAt:1}}).sort({startedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_questionnaires').find({}, {projection:{_id:0,participantId:1,assessment:1,answers:1,receivedAt:1}}).sort({receivedAt:-1}).limit(5001).toArray(),
    ]);
    return res.status(200).json({ok:true, responses:rows.slice(0,5000), users:users.slice(0,5000),tasks:tasks.slice(0,5000),questionnaires:questionnaires.slice(0,5000),truncated:rows.length>5000 || users.length>5000 || tasks.length>5000 || questionnaires.length>5000});
  } catch { return res.status(503).json({ok:false,error:'Responses are unavailable'}); }
}
