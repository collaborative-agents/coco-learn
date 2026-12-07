import {database,getSession,isAdmin,participantForSession,parseBody,noCache} from '../lib/server.js';
import {createUploadSession,bucketName} from '../lib/gcs.js';

const MAX_LOG_BYTES=1024**3;
const stamp=()=>new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
function requestOrigin(req){const v=req.headers.origin||(req.headers.host?`https://${req.headers.host}`:'');try{const u=new URL(v);return u.protocol==='https:'||u.hostname==='localhost'?u.origin:undefined;}catch{return undefined;}}

const MAX_BYTES=3*1024*1024;
const kinds=new Set(['outcome','interaction_log']);
const extensions={outcome:['pdf'],interaction_log:['pdf','txt','md','json','html','zip']};
export default async function handler(req,res){
  noCache(res);
  try{
    const db=await database();
    if(req.method==='GET'){
      if(!isAdmin(req))return res.status(401).json({ok:false,error:'Admin sign-in required.'});
      const {assessment,participantId,kind}=req.query||{};
      if(!['pre','post'].includes(assessment)||typeof participantId!=='string'||!kinds.has(kind))return res.status(400).json({ok:false,error:'Invalid request.'});
      const file=await db.collection('assessment_submission_files').findOne({assessment,participantId,kind});
      if(!file)return res.status(404).json({ok:false,error:'File not found.'});
      if(file.gcsObject)return res.redirect(302,`https://storage.googleapis.com/${bucketName()}/${file.gcsObject.split('/').map(encodeURIComponent).join('/')}`);
      const bytes=Buffer.isBuffer(file.data)?file.data:Buffer.from(file.data.buffer);
      res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Disposition',`attachment; filename="${file.filename}"`);
      return res.status(200).send(bytes);
    }
    if(req.method!=='POST')return res.status(405).json({ok:false});
    const session=getSession(req), user=await participantForSession(db,session);
    if(!user)return res.status(401).json({ok:false,error:'Please sign in.'});
    const body=parseBody(req)||{};const {assessment,action,kind}=body;
    if(!['pre','post'].includes(assessment)||!['status','upload','no_ai','log_start','log_complete'].includes(action))return res.status(400).json({ok:false,error:'Invalid request.'});
    const participantId=user.username;const key={assessment,participantId};
    const task=await db.collection('assessment_tasks').findOne({assessment,username:participantId});
    if(!task?.endedAt)return res.status(409).json({ok:false,error:'Finish your task first.'});
    const files=db.collection('assessment_submission_files');const submissions=db.collection('assessment_file_status');
    await files.createIndex({assessment:1,participantId:1,kind:1},{unique:true});
    await submissions.createIndex({assessment:1,participantId:1},{unique:true});
    if(action==='log_start'){
      const size=body.size;
      if(!Number.isInteger(size)||size<1||size>MAX_LOG_BYTES)return res.status(400).json({ok:false,error:'The log archive must be larger than 0 bytes and no larger than 1 GB.'});
      const objectName=`${assessment}-assessment/codex-logs/${participantId}_${stamp()}_codex-logs.zip`;
      const uploadUrl=await createUploadSession({objectName,contentType:'application/zip',origin:requestOrigin(req)});
      await db.collection('assessment_log_uploads').insertOne({...key,objectName,size,status:'pending',createdAt:new Date()});
      return res.status(200).json({ok:true,uploadUrl,objectName,contentType:'application/zip'});
    }
    if(action==='log_complete'){
      const pending=typeof body.objectName==='string'?await db.collection('assessment_log_uploads').findOne({...key,objectName:body.objectName}):null;
      if(!pending)return res.status(404).json({ok:false,error:'Upload not found.'});
      await db.collection('assessment_log_uploads').updateOne({...key,objectName:body.objectName},{$set:{status:'uploaded',uploadedAt:new Date()}});
      await files.updateOne({...key,kind:'interaction_log'},{$set:{filename:'codex-logs.zip',size:pending.size,gcsObject:body.objectName,uploadedAt:new Date()},$unset:{data:''}},{upsert:true});
      await submissions.updateOne(key,{$set:{noAi:false}},{upsert:true});
    }
    if(action==='upload'){
      const filename=typeof body.filename==='string'?body.filename.split(/[\\/]/).pop().replace(/[^a-zA-Z0-9._-]/g,'_').slice(-120):'';
      const ext=filename.split('.').pop()?.toLowerCase();
      if(!kinds.has(kind)||!extensions[kind].includes(ext)||typeof body.data!=='string'||body.data.length>Math.ceil(MAX_BYTES/3)*4+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(body.data))return res.status(400).json({ok:false,error:'Invalid file or file type.'});
      const bytes=Buffer.from(body.data,'base64');
      if(!bytes.length||bytes.length>MAX_BYTES||(kind==='outcome'&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))))return res.status(400).json({ok:false,error:'Choose a valid file no larger than 3 MiB. The answer sheet must be a PDF.'});
      await files.updateOne({...key,kind},{$set:{filename,data:bytes,uploadedAt:new Date()},$unset:{gcsObject:''}},{upsert:true});
      if(kind==='interaction_log')await submissions.updateOne(key,{$set:{noAi:false}},{upsert:true});
    }
    if(action==='no_ai')await submissions.updateOne(key,{$set:{noAi:true,updatedAt:new Date()}},{upsert:true});
    const [outcome,log,status]=await Promise.all([files.findOne({...key,kind:'outcome'},{projection:{filename:1}}),files.findOne({...key,kind:'interaction_log'},{projection:{filename:1}}),submissions.findOne(key)]);
    return res.status(200).json({ok:true,outcome:outcome?.filename||null,interactionLog:status?.noAi?null:log?.filename||null,noAi:!!status?.noAi,complete:!!outcome&&(!!log||!!status?.noAi)});
  }catch{return res.status(503).json({ok:false,error:'Could not save or load files. Please try again.'});}
}
