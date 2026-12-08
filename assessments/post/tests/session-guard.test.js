import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const window={};
vm.runInNewContext(await readFile(new URL('../session-guard.js',import.meta.url),'utf8'),{window,Blob});
const {createUploader,closeInterrupted,CHUNK}=window.sessionGuardParts;

/* A stand-in for a Cloud Storage resumable session. */
function storage({fail=0,exposeRange=true}={}){
  const state={data:Buffer.alloc(0),done:false,ranges:[]};
  state.fetch=async(url,{headers,body})=>{
    const range=headers['Content-Range'];state.ranges.push(range);
    if(fail>0&&body){fail--;throw Error('offline');}
    const reply=status=>({status,headers:{get:n=>exposeRange&&n==='Range'&&state.data.length?`bytes=0-${state.data.length-1}`:null}});
    const [,from,total]=/^bytes (\*|\d+-\d+)\/(\*|\d+)$/.exec(range);
    if(from!=='*'){assert.equal(Number(from.split('-')[0]),state.data.length);state.data=Buffer.concat([state.data,Buffer.from(await body.arrayBuffer())]);}
    if(total!=='*'&&Number(total)===state.data.length)state.done=true;
    return reply(state.done?200:308);
  };
  return state;
}
const bytes=Buffer.alloc(CHUNK*2+1234).map((_,i)=>i%251);

test('a recording is sent in whole chunks and closed with its total length',async()=>{
  const gcs=storage();const up=createUploader({url:'u',fetcher:gcs.fetch});
  for(let i=0;i<bytes.length;i+=300000)await up.add(new Blob([bytes.subarray(i,i+300000)]));
  assert.equal(gcs.done,false);assert.equal(gcs.data.length,CHUNK*2);
  assert.equal(await up.finish(),bytes.length);
  assert.ok(gcs.done);assert.ok(gcs.data.equals(bytes));
});
test('a failed piece is kept and sent again',async()=>{
  const gcs=storage({fail:2,exposeRange:false});const up=createUploader({url:'u',fetcher:gcs.fetch});
  await up.add(new Blob([bytes]));await up.finish();
  assert.ok(gcs.done);assert.ok(gcs.data.equals(bytes));
});
test('an upload interrupted by a reload keeps what had arrived',async()=>{
  const gcs=storage();const up=createUploader({url:'u',fetcher:gcs.fetch});
  await up.add(new Blob([bytes]));
  assert.equal(await closeInterrupted({url:'u',offset:0},gcs.fetch),CHUNK*2);assert.ok(gcs.done);
  assert.equal(await closeInterrupted({url:'u',offset:0},storage().fetch),0);
});
