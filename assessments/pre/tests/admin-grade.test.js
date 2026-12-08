import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
process.env.ADMIN_SESSION_SECRET='a-test-secret-that-is-at-least-32-characters';
const real=await import('../lib/server.js');
const db={collection(){return {async findOne(){return {assessment:'pre',participantId:'p1',provisionalScore:42,m1:{verdict:'not_evaluable'}};}};}};
mock.module('../lib/server.js',{namedExports:{...real,database:async()=>db}});
const handler=(await import('../api/admin-grade.js')).default;
async function request(cookie){const res={statusCode:200,setHeader(){},status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}};await handler({method:'GET',headers:{cookie},query:{assessment:'pre',participantId:'p1'}},res);return res;}
test('only an admin can see task-grading details',async()=>{
  assert.equal((await request('')).statusCode,401);
  assert.equal((await request('assessment_admin='+real.createSession('p1','participant'))).statusCode,401);
  const response=await request('assessment_admin='+real.createSession());assert.equal(response.statusCode,200);assert.equal(response.body.grade.provisionalScore,42);
});
