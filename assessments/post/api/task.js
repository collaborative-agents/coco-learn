import {database,getSession,participantForSession,parseBody,noCache} from '../lib/server.js';

export default async function handler(req,res){
  noCache(res);
  if(req.method!=='POST')return res.status(405).json({ok:false});
  try{
    const body=parseBody(req)||{};
    if(!['pre','post'].includes(body.assessment)||!['status','start','finish'].includes(body.action))return res.status(400).json({ok:false,error:'Invalid task request.'});
    const db=await database(); const session=getSession(req);
    const user=await participantForSession(db,session);
    if(!user)return res.status(401).json({ok:false,error:'Sign in and change your password first.'});
    const tasks=db.collection('assessment_tasks');
    await tasks.createIndex({username:1,assessment:1},{unique:true});
    const key={username:user.username,assessment:body.assessment};
    let task;
    if(body.action==='start'){
      try { await tasks.updateOne(key,{$setOnInsert:{...key,startedAt:new Date()}},{upsert:true}); }
      catch(err){if(err.code!==11000)throw err;}
      task=await tasks.findOne(key);
    }else if(body.action==='finish'){
      task=await tasks.findOneAndUpdate({...key,endedAt:{$exists:false}},{$set:{endedAt:new Date()}},{returnDocument:'after'});
      if(!task)task=await tasks.findOne(key);
      if(!task)return res.status(409).json({ok:false,error:'Start the task first.'});
    }else task=await tasks.findOne(key);
    return res.status(200).json({ok:true,task:task ? {startedAt:task.startedAt,endedAt:task.endedAt||null} : null});
  }catch{return res.status(503).json({ok:false,error:'Task progress could not be saved. Please try again.'});}
}
