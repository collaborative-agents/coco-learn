import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
process.env.ADMIN_SESSION_SECRET='a-test-secret-that-is-at-least-32-characters';
const real=await import('../lib/server.js');
const collections=new Map();let sequence=0;
function matches(doc,query){return Object.entries(query).every(([key,value])=>value&&typeof value==='object'&&'$exists' in value?((key in doc)===value.$exists):doc[key]===value);}
function collection(name){
  if(collections.has(name))return collections.get(name);
  const docs=[];const copy=x=>x?{...x}:null;
  const c={docs,async createIndex(){},async findOne(q){return copy(docs.find(d=>matches(d,q)));},async insertOne(doc){if(name==='assessment_users'&&docs.some(d=>d.username===doc.username)){const e=new Error('duplicate');e.code=11000;throw e;}docs.push({...doc,_id:++sequence});return {insertedId:sequence};},async updateOne(q,u,o={}){let d=docs.find(x=>matches(x,q));if(!d&&o.upsert){d={...q,_id:++sequence,...u.$setOnInsert};docs.push(d);return {modifiedCount:0,upsertedCount:1};}if(!d)return {modifiedCount:0};Object.assign(d,u.$set||{});return {modifiedCount:1};},async findOneAndUpdate(q,u,o={}){let d=docs.find(x=>matches(x,q));if(!d&&o.upsert){d={...q,_id:++sequence,...u.$setOnInsert};docs.push(d);}if(!d)return null;for(const [k,v] of Object.entries(u.$inc||{}))d[k]=(d[k]||0)+v;Object.assign(d,u.$set||{});return copy(d);}};
  collections.set(name,c);return c;
}
const db={collection};
mock.module('../lib/server.js',{namedExports:{...real,database:async()=>db}});
const auth=(await import('../api/auth.js')).default;
const adminUsers=(await import('../api/admin-users.js')).default;
const task=(await import('../api/task.js')).default;
const submit=(await import('../api/submit.js')).default;
async function call(handler,body,cookie){const response={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;}};await handler({method:'POST',headers:{cookie:cookie||''},body},response);return response;}
const cookie=res=>(res.headers['Set-Cookie']||'').split(';')[0];
test('admin-provisioned participant flow persists start and finish and protects answers',async()=>{
  const admin='assessment_admin='+real.createSession();
  assert.equal((await call(adminUsers,{username:'prolific123'},'')).statusCode,401);
  assert.equal((await call(adminUsers,{username:'prolific123'},admin)).statusCode,201);
  assert.equal((await call(adminUsers,{username:'prolific123'},admin)).statusCode,409);
  assert.equal((await call(auth,{action:'signup',username:'otherperson',password:'upskilling'})).statusCode,400);
  const signed=await call(auth,{action:'signin',username:'prolific123',password:'upskilling'});assert.equal(signed.body.mustChangePassword,true);
  const initial=cookie(signed);
  assert.equal((await call(task,{assessment:'pre',action:'start'},initial)).statusCode,401);
  const changed=await call(auth,{action:'change_password',currentPassword:'upskilling',newPassword:'another secure pass'},initial);assert.equal(changed.body.ok,true);
  const user=cookie(changed);
  assert.equal((await call(task,{assessment:'pre',action:'start'},initial)).statusCode,401);
  const start=await call(task,{assessment:'pre',action:'start'},user);assert.ok(start.body.task.startedAt);
  const repeat=await call(task,{assessment:'pre',action:'start'},user);assert.deepEqual(repeat.body.task.startedAt,start.body.task.startedAt);
  const answer={assessment:'pre',participantId:'somebodyelse',answers:Array(10).fill('A')};
  assert.equal((await call(submit,answer,user)).statusCode,409);
  const finish=await call(task,{assessment:'pre',action:'finish'},user);assert.ok(finish.body.task.endedAt);
  const status=await call(task,{assessment:'pre',action:'status'},user);assert.deepEqual(status.body.task,finish.body.task);
  assert.equal((await call(submit,{...answer},user)).statusCode,200);
  assert.equal(collection('assessment_responses').docs[0].participantId,'prolific123');
});
