import { database, isAdmin, noCache } from '../lib/server.js';
import { gradeAnswers } from '../lib/mcq.js';
export default async function handler(req, res) {
  noCache(res);
  if (req.method !== 'GET') return res.status(405).json({ok:false});
  try {
    if (!isAdmin(req)) return res.status(401).json({ok:false,error:'Please sign in'});
    const db = await database();
    const [rows, users, tasks, questionnaires, files, fileStatuses, recordings, efficacy, grades] = await Promise.all([
      db.collection('assessment_responses').find({}, {projection:{_id:0, assessment:1, participantId:1, answers:1, submittedAt:1, receivedAt:1}}).sort({receivedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_users').find({}, {projection:{_id:0, username:1, createdAt:1}}).sort({username:1}).limit(5001).toArray(),
      db.collection('assessment_tasks').find({}, {projection:{_id:0,username:1,assessment:1,startedAt:1,endedAt:1}}).sort({startedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_questionnaires').find({}, {projection:{_id:0,participantId:1,assessment:1,answers:1,receivedAt:1}}).sort({receivedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_submission_files').find({}, {projection:{_id:0,participantId:1,assessment:1,kind:1,filename:1,uploadedAt:1}}).sort({uploadedAt:-1}).limit(10001).toArray(),
      db.collection('assessment_file_status').find({}, {projection:{_id:0,participantId:1,assessment:1,noAi:1}}).limit(5001).toArray(),
      db.collection('assessment_recordings').find({status:'uploaded'}, {projection:{_id:0,participantId:1,assessment:1,objectName:1,filename:1,size:1,uploadedAt:1}}).sort({uploadedAt:-1}).limit(5001).toArray(),
      db.collection('assessment_self_efficacy').find({}, {projection:{_id:0,participantId:1,assessment:1,responses:1}}).limit(10001).toArray(),
      db.collection('assessment_grades').find({}, {projection:{_id:0,participantId:1,assessment:1,status:1,provisional:1,provisionalScore:1,updatedAt:1}}).sort({updatedAt:-1}).limit(5001).toArray(),
    ]);
    const graded=rows.map(r=>({...r,score:gradeAnswers(r.assessment,r.answers)}));
    return res.status(200).json({ok:true, selfEfficacy:efficacy, responses:graded.slice(0,5000), users:users.slice(0,5000),tasks:tasks.slice(0,5000),questionnaires:questionnaires.slice(0,5000),files:files.slice(0,10000),fileStatuses:fileStatuses.slice(0,5000),recordings:recordings.slice(0,5000),grades:grades.slice(0,5000),truncated:rows.length>5000 || users.length>5000 || tasks.length>5000 || questionnaires.length>5000 || files.length>10000 || fileStatuses.length>5000 || recordings.length>5000 || grades.length>5000});
  } catch { return res.status(503).json({ok:false,error:'Responses are unavailable'}); }
}
