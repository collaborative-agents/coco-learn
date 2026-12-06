import {database,getSession,participantForSession,parseBody,noCache} from '../lib/server.js';

const keys=['decision','reasoning','aiUse','alternatives','challenge'];
export default async function handler(req,res){
  noCache(res);
  if(req.method!=='POST')return res.status(405).json({ok:false});
  try{
    const body=parseBody(req)||{};
    if(!['pre','post'].includes(body.assessment)||!['status','submit'].includes(body.action))return res.status(400).json({ok:false,error:'Invalid request.'});
    const db=await database();const session=getSession(req);const user=await participantForSession(db,session);
    if(!user)return res.status(401).json({ok:false,error:'Please sign in.'});
    const key={assessment:body.assessment,participantId:user.username};
    const mcq=await db.collection('assessment_responses').findOne(key);
    const existing=await db.collection('assessment_questionnaires').findOne(key);
    if(body.action==='status')return res.status(200).json({ok:true,mcqCompleted:!!mcq,questionnaireCompleted:!!existing});
    if(!mcq)return res.status(409).json({ok:false,error:'Complete the multiple-choice questions first.'});
    const a=body.answers||{};
    if(!keys.every(k=>typeof a[k]==='string'&&a[k].trim().length>0&&a[k].length<=5000)||!Number.isInteger(a.ownership)||a.ownership<1||a.ownership>10)return res.status(400).json({ok:false,error:'Please answer every question.'});
    await db.collection('assessment_questionnaires').updateOne(key,{$setOnInsert:{...key,answers:Object.fromEntries([...keys.map(k=>[k,a[k].trim()]),['ownership',a.ownership]]),receivedAt:new Date()}},{upsert:true});
    return res.status(200).json({ok:true});
  }catch{return res.status(503).json({ok:false,error:'Could not save questionnaire. Please try again.'});}
}
