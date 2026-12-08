import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
process.env.ADMIN_SESSION_SECRET='a-test-secret-that-is-at-least-32-characters';
const real=await import('../lib/server.js');
const stores=new Map();
const match=(d,q)=>Object.entries(q).every(([k,v])=>d[k]===v);
function collection(name){
  if(!stores.has(name))stores.set(name,{docs:[],async findOne(q){const d=this.docs.find(x=>match(x,q));return d?{...d}:null;},find(q){const out=this.docs.filter(x=>match(x,q)).map(x=>({...x}));return {toArray:async()=>out};},async insertOne(d){this.docs.push({...d});},async updateOne(q,u){const d=this.docs.find(x=>match(x,q));if(d)Object.assign(d,u.$set);}});
  return stores.get(name);
}
const sessions=[];
mock.module('../lib/server.js',{namedExports:{...real,database:async()=>({collection}),participantForSession:async(db,s)=>s?.role==='participant'?{username:s.username}:null}});
mock.module('../lib/gcs.js',{namedExports:{createUploadSession:async o=>{sessions.push(o);return 'https://storage.googleapis.com/upload/session-1';}}});
const recording=(await import('../api/recording.js')).default;
async function call(body,cookie,headers={}){const res={statusCode:200,headers:{},setHeader(){},status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;}};await recording({method:'POST',headers:{cookie:cookie||'',origin:'https://coco-post-assessment.vercel.app',...headers},body},res);return res;}
const user='assessment_admin='+real.createSession('prolific123','participant',0);
test('recording upload requires sign-in and a finished questionnaire',async()=>{
  assert.equal((await call({assessment:'post',action:'status'},'')).statusCode,401);
  assert.equal((await call({assessment:'post',action:'status'},user)).statusCode,409);
  assert.equal((await call({assessment:'other',action:'status'},user)).statusCode,400);
});
test('participants start and complete uploads under the assessment folder',async()=>{
  collection('assessment_questionnaires').docs.push({assessment:'post',participantId:'prolific123'});
  assert.deepEqual((await call({assessment:'post',action:'status'},user)).body,{ok:true,complete:false,recordings:[]});
  assert.equal((await call({assessment:'post',action:'start',filename:'notes.pdf',size:10},user)).statusCode,400);
  assert.equal((await call({assessment:'post',action:'start',filename:'a.mp4',size:0},user)).statusCode,400);
  assert.equal((await call({assessment:'post',action:'start',filename:'a.mp4',size:11*1024**3},user)).statusCode,400);
  const start=await call({assessment:'post',action:'start',filename:'../my screen.MP4',size:1234},user);
  assert.equal(start.statusCode,200);assert.equal(start.body.uploadUrl,'https://storage.googleapis.com/upload/session-1');
  assert.match(start.body.objectName,/^post-assessment\/prolific123_\d{8}T\d{6}Z_my_screen\.mp4$/);
  assert.equal(sessions[0].contentType,'video/mp4');assert.equal(sessions[0].origin,'https://coco-post-assessment.vercel.app');
  assert.equal((await call({assessment:'post',action:'status'},user)).body.complete,false);
  assert.equal((await call({assessment:'post',action:'complete',objectName:'post-assessment/someone_else.mp4'},user)).statusCode,404);
  assert.equal((await call({assessment:'pre',action:'complete',objectName:start.body.objectName},user)).statusCode,409);
  assert.equal((await call({assessment:'post',action:'complete',objectName:start.body.objectName},user)).statusCode,200);
  const status=(await call({assessment:'post',action:'status'},user)).body;
  assert.equal(status.complete,true);assert.equal(status.recordings[0].filename,'my screen.MP4');
});

test('the in-browser recording can start before the questionnaire and is completed with its size',async()=>{
  assert.equal((await call({assessment:'post',action:'live_start',contentType:'video/webm'},'')).statusCode,401);
  assert.equal((await call({assessment:'post',action:'live_start',contentType:'text/html'},user)).statusCode,400);
  const start=await call({assessment:'post',action:'live_start',contentType:'video/webm'},user);
  assert.match(start.body.objectName,/^post-assessment\/prolific123_\d{8}T\d{6}Z_screen\.webm$/);
  assert.equal((await call({assessment:'post',action:'live_complete',objectName:start.body.objectName,size:0},user)).statusCode,400);
  assert.equal((await call({assessment:'pre',action:'live_complete',objectName:start.body.objectName,size:5},user)).statusCode,404);
  assert.equal((await call({assessment:'post',action:'live_complete',objectName:start.body.objectName,size:5},user)).statusCode,200);
  const saved=collection('assessment_recordings').docs.find(d=>d.objectName===start.body.objectName);
  assert.equal(saved.status,'uploaded');assert.equal(saved.size,5);
});
