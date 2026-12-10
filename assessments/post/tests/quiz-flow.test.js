import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('finished task shows submission and then the rules for the questions', async () => {
  class Element {
    constructor(tag) { this.tag=tag; this.children=[]; this.listeners={}; this.checked=false; this.disabled=false; }
    set textContent(value) { this.text=value; this.children=[]; }
    get textContent() { return this.text || ''; }
    append(...nodes) { this.children.push(...nodes); }
    insertBefore(node, ref) { const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, node); }
    setAttribute() {}
    addEventListener(event, fn) { this.listeners[event]=fn; }
    click() { if (!this.disabled && this.onclick) this.onclick({currentTarget:this}); }
  }
  const panel=new Element('main'); let quizOpened=false;
  const document={createElement:tag=>new Element(tag),createTextNode:text=>({textContent:text})};
  const window={};
  const source=await readFile(new URL('../task-flow.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{window,document,fetch:async url=>({ok:true,json:async()=>url==='/api/submission-files'?{ok:true,outcome:'answer.pdf',interactionLog:'chat.txt',complete:true}:{ok:true,task:{endedAt:'2026-01-01'}}}),clearInterval,setInterval,location:{}});
  await window.startAssessmentFlow({panel,assessment:'pre',logout:new Element('button'),changePassword:new Element('button'),onQuiz:()=>{quizOpened=true;}});
  const find=(node,predicate)=>predicate(node)?node:(node.children || []).map(child=>find(child,predicate)).find(Boolean);
  assert.ok(find(panel,n=>n.textContent==='Submit your task'));
  const submitForm=find(panel,n=>n.tag==='form');await submitForm.listeners.submit({preventDefault(){}});
  assert.ok(find(panel,n=>n.textContent==='Before the questions'));
  assert.ok(find(panel,n=>n.tag==='strong'&&n.textContent.includes('Stay in this window')));
  assert.equal(find(panel,n=>n.tag==='input'&&n.type==='checkbox'),undefined,'there is no way to opt out of the log');
  assert.equal(quizOpened,false);find(panel,n=>n.textContent==='Start questions').click();assert.equal(quizOpened,true);
});

test('task screen includes the full handout and a reference download button', async () => {
  class Element {
    constructor(tag){this.tag=tag;this.tagName=tag.toUpperCase();this.children=[];this.listeners={};}
    set textContent(value){this.text=value;this.children=[];}
    get textContent(){return (this.text||'')+this.children.map(n=>n.textContent||'').join('');}
    append(...nodes){this.children.push(...nodes);}
    prepend(...nodes){this.children.unshift(...nodes);}
    setAttribute(){}
    click(){if(this.onclick)return this.onclick({currentTarget:this});}
  }
  const panel=new Element('main');const document={createElement:t=>new Element(t),createTextNode:t=>({textContent:t})};const window={};
  const handout=JSON.parse(await readFile(new URL('../handout.json',import.meta.url),'utf8'));
  const source=await readFile(new URL('../task-flow.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{window,document,fetch:async (url,options)=>url==='handout.json'?{ok:true,json:async()=>handout}:{ok:true,json:async()=>({ok:true,efficacyCompleted:true,task:JSON.parse(options?.body||'{}').action==='start'?{startedAt:new Date().toISOString()}:null})},clearInterval,setInterval:()=>0,location:{}});
  await window.startAssessmentFlow({panel,assessment:'pre',logout:new Element('button'),changePassword:new Element('button'),onQuiz:()=>{}});
  const flatten=n=>[n,...(n.children||[]).flatMap(flatten)];
  assert.ok(flatten(panel).some(n=>n.tag==='strong'&&n.textContent==='Start a new Codex chat'));
  assert.ok(flatten(panel).some(n=>n.tag==='summary'&&/Set it up now/.test(n.textContent)));
  assert.ok(flatten(panel).some(n=>n.tag==='strong'&&n.textContent==='Sign in another way'));
  assert.ok(flatten(panel).some(n=>n.tag==='strong'&&n.textContent==='submit your Codex log'));
  for(const text of ['by collaborating with AI','You cannot use AI for those questions.'])assert.ok(flatten(panel).some(n=>n.tag==='strong'&&n.textContent===text),text);
  assert.ok(!flatten(panel).some(n=>n.textContent.includes('Record your screen')),'the task itself is not recorded');
  assert.ok(!flatten(panel).some(n=>n.textContent==='Download reference files'),'files wait for the timer');
  await flatten(panel).find(n=>n.textContent==='Start task').click();
  const rendered=flatten(panel).map(n=>n.textContent);
  for(const line of handout.text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))assert.ok(rendered.includes(line.replace(/^(?:•\s*|\d+\.\s*)/,'')),`missing: ${line}`);
  assert.ok(rendered.includes('Download reference files'));
  assert.ok(rendered.includes('Finish task and continue'));
  for(const runs of Object.values(handout.boldRuns))for(const run of runs.filter(r=>r.bold))assert.ok(flatten(panel).some(n=>n.tag==='strong'&&n.textContent===run.text),`missing bold: ${run.text}`);
});
