import {database,isAdmin,noCache} from '../lib/server.js';
export default async function handler(req,res){
  noCache(res);
  if(req.method!=='GET')return res.status(405).json({ok:false});
  if(!isAdmin(req))return res.status(401).json({ok:false,error:'Admin sign-in required.'});
  const {assessment,participantId}=req.query||{};
  if(!['pre','post'].includes(assessment)||typeof participantId!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(participantId))return res.status(400).json({ok:false,error:'Invalid request.'});
  try{const db=await database();const grade=await db.collection('assessment_grades').findOne({assessment,participantId},{projection:{_id:0}});return grade?res.status(200).json({ok:true,grade}):res.status(404).json({ok:false,error:'Grade not found.'});}
  catch{return res.status(503).json({ok:false,error:'Grade unavailable.'});}
}
