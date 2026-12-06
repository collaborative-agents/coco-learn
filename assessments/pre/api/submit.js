import { database, parseBody, validSubmission, noCache, getSession, participantForSession } from '../lib/server.js';
export default async function handler(request, response) {
  noCache(response);
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ok: false, error: 'Method not allowed'});
  }
  try {
    const session = getSession(request); const db = await database();
    const user = await participantForSession(db,session);
    if (!user) return response.status(401).json({ok:false,error:'Please sign in and change your password first'});
    const body = parseBody(request);
    if (body) body.participantId = session.username;
    if (!validSubmission(body)) return response.status(400).json({ok:false,error:'Invalid response'});
    const task=await db.collection('assessment_tasks').findOne({username:user.username,assessment:body.assessment});
    if(!task?.endedAt)return response.status(409).json({ok:false,error:'Finish the task before answering the questions.'});
    await db.collection('assessment_responses').insertOne({
      assessment: body.assessment, participantId: body.participantId,
      answers: body.answers, submittedAt: body.submittedAt || null, receivedAt: new Date()
    });
    return response.status(200).json({ok:true});
  } catch {
    return response.status(502).json({ok: false, error: 'Unable to save response'});
  }
}
