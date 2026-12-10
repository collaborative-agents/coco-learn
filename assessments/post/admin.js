window.renderAssessmentAdmin = async (panel, logout) => {
  const QUESTIONNAIRE_QUESTIONS=[['decision','1. Could you briefly explain the decision you presented in your final report?'],['reasoning','2. Could you briefly explain why you made that decision?'],['aiUse','3. Which parts did you use AI for, and which parts did you do on your own?'],['alternatives','4. Did you consider any other options? If so, briefly explain why you did not choose them.'],['challenge','5. What was the most challenging part of the task?'],['ownership','6. To what extent do you feel the final work is your own? (1 = Not at all, 10 = Completely)']];
  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
  panel.textContent = ''; panel.className = 'admin-panel';
  const header = el('header','admin-header');
  const heading = el('div'); heading.append(el('span','account-eyebrow','COCO LEARN · ADMIN'),el('h1',null,'Assessment dashboard'),el('p','account-description','Review the questions and follow each participant’s progress.'));
  header.append(heading,logout); panel.append(header);
  const nav = el('nav','admin-nav'); nav.setAttribute('aria-label','Admin pages');
  const progressButton = el('button','admin-tab','Participant progress'); progressButton.type = 'button';
  const questionsButton = el('button','admin-tab','Assessment questions'); questionsButton.type = 'button';
  const usersButton = el('button','admin-tab','Create participant'); usersButton.type = 'button';
  const previewButton = el('button','admin-tab','Try as participant'); previewButton.type = 'button';
  nav.append(progressButton,questionsButton,usersButton,previewButton); panel.append(nav);
  const content = el('section','admin-content'); content.setAttribute('aria-live','polite'); panel.append(content);
  const select = active => { for(const b of [progressButton,questionsButton,usersButton,previewButton]) b.setAttribute('aria-current',b===active?'page':'false'); };
  let activeView = 0;
  async function progress() {
    const view = ++activeView;
    select(progressButton); content.textContent = 'Loading participant progress…';
    try {
      const r=await fetch('/api/admin-responses'); const data=await r.json();
      if (view !== activeView) return;
      if (!r.ok || !data.ok) throw new Error(data.error || 'Could not load participant progress.');
      content.textContent=''; content.append(el('h2','admin-section-title','Participant progress'),el('p','admin-help','Task timing is recorded from Start task until Finish task. Questionnaires are marked Submitted after they are sent.'));
      if (data.truncated) content.append(el('p','admin-warning','Showing at most 5,000 users and 5,000 recent submissions.'));
      const people=new Map();
      for(const user of data.users || []) people.set(user.username,{username:user.username});
      for(const row of data.responses || []) { if(!row.participantId || !['pre','post'].includes(row.assessment)) continue; if(!people.has(row.participantId)) people.set(row.participantId,{username:row.participantId}); const p=people.get(row.participantId); if(!p[row.assessment]) p[row.assessment]=row; }
      for(const task of data.tasks || []){if(!task.username||!['pre','post'].includes(task.assessment))continue;if(!people.has(task.username))people.set(task.username,{username:task.username});people.get(task.username)[task.assessment+'Task']=task;}
      for(const q of data.questionnaires || []){if(!q.participantId||!['pre','post'].includes(q.assessment))continue;if(!people.has(q.participantId))people.set(q.participantId,{username:q.participantId});people.get(q.participantId)[q.assessment+'Questionnaire']=q;}
      for(const f of data.files || []){if(!f.participantId||!['pre','post'].includes(f.assessment))continue;if(!people.has(f.participantId))people.set(f.participantId,{username:f.participantId});const p=people.get(f.participantId);(p[f.assessment+'Files'] ||= []).push(f);}
      for(const s of data.fileStatuses || []){if(people.has(s.participantId)&&['pre','post'].includes(s.assessment))people.get(s.participantId)[s.assessment+'NoAi']=s.noAi;}
      for(const r of data.recordings || []){if(people.has(r.participantId)&&['pre','post'].includes(r.assessment))(people.get(r.participantId)[r.assessment+'Recordings'] ||= []).push(r);}
      for(const e of data.selfEfficacy || []){if(!['pre','post'].includes(e.assessment))continue;if(!people.has(e.participantId))people.set(e.participantId,{username:e.participantId});people.get(e.participantId)[e.assessment+'Efficacy']=e;}
      for(const g of data.grades || []){if(g.participantId&&['pre','post'].includes(g.assessment)){if(!people.has(g.participantId))people.set(g.participantId,{username:g.participantId});people.get(g.participantId)[g.assessment+'Grade']=g;}}
      if(!people.size){content.append(el('p','admin-empty','No participants yet.'));return;}
      const container=el('div','results-card'); const table=el('table','results-table');
      const head=el('tr'); for(const text of ['Username','Pre-assessment','Post-assessment','Answers']) head.append(el('th',null,text)); table.append(head);
      for(const p of [...people.values()].sort((a,b)=>a.username.localeCompare(b.username))){
        const tr=el('tr'); tr.append(el('td',null,p.username));
        for(const part of ['pre','post']) {const td=el('td');const t=p[part+'Task'];const status=p[part+'Questionnaire']?'Assessment complete':p[part]?'Questionnaire pending':t?.endedAt?'Task finished':t?.startedAt?'Task in progress':'Not started';td.append(el('span',p[part+'Questionnaire']?'status-badge complete':'status-badge pending',status));if(p[part]?.score)td.append(el('div','admin-date',`MCQ score: ${p[part].score.correct}/${p[part].score.total}`));if(t?.startedAt){const end=t.endedAt?new Date(t.endedAt):null;const minutes=end?Math.round((end-new Date(t.startedAt))/60000):null;td.append(el('div','admin-date',end?`Task time: ${minutes} min`:'Started '+new Date(t.startedAt).toLocaleString()));}tr.append(td);}
        const td=el('td'); const details=el('details'); details.append(el('summary',null,'View answers'));
        for(const part of ['pre','post']){const sc=p[part]?.score;const line=el('p','admin-answer');line.append(`${part.toUpperCase()}: `);if(!p[part]?.answers)line.append('Not submitted');else{p[part].answers.forEach((a,i)=>{if(i)line.append(', ');line.append(sc?el('span',sc.results[i]?'mcq-right':'mcq-wrong',`${i+1}${a}`):`${i+1}${a}`);});if(sc)line.append(` — ${sc.correct}/${sc.total}`);}details.append(line);} td.append(details); tr.append(td); table.append(tr);
        for(const part of ['pre','post']){const r=p[part+'Efficacy']?.responses;if(r){const values=[1,2,3,4].map(i=>r[i]);td.append(el('p','admin-answer',`${part.toUpperCase()} self-efficacy (1–5): ${values.map((v,i)=>`${i+1}=${v}`).join(', ')} · mean ${(values.reduce((a,b)=>a+b,0)/4).toFixed(2)}`));}}
        for(const part of ['pre','post']){const a=p[part+'Questionnaire']?.answers;if(a){const q=el('details');q.append(el('summary',null,`${part.toUpperCase()} questionnaire`));for(const [key,text] of QUESTIONNAIRE_QUESTIONS){const item=el('div','admin-qa');item.append(el('strong',null,text),el('p',null,String(a[key]??'')));q.append(item);}td.append(q);}}
        for(const part of ['pre','post']){const g=p[part+'Grade'];if(g){const section=el('details');const label=g.provisionalScore==null?g.status:`${g.provisionalScore}/100 · ${g.status} · provisional`;section.append(el('summary',null,`${part.toUpperCase()} task grading: ${label}`));const body=el('div',null,'Open to load grading details.');section.append(body);section.addEventListener('toggle',async()=>{if(!section.open||body.dataset.loaded)return;body.textContent='Loading…';try{const res=await fetch('/api/admin-grade?'+new URLSearchParams({assessment:part,participantId:p.username}));const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'Could not load grade.');const grade=data.grade;body.textContent='';for(const [heading,value] of [['Check 1',grade.m1],['Check 2',grade.m2],['Log evidence',grade.logReview],['Item scores',grade.items],['Grading report',grade.report],['Error',grade.error]])if(value){body.append(el('strong',null,heading));const p=el('pre',null,typeof value==='string'?value:JSON.stringify(value,null,2));p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';body.append(p);}body.dataset.loaded='true';}catch(e){body.textContent=e.message||'Could not load grade.';}});td.append(section);}}
        for(const part of ['pre','post']){const files=p[part+'Files']||[];if(files.length||p[part+'NoAi']){const section=el('details');section.append(el('summary',null,`${part.toUpperCase()} submitted files`));for(const f of files){if(f.kind==='interaction_log'&&p[part+'NoAi'])continue;const link=el('a',null,`${f.kind==='outcome'?'Answer sheet':'Interaction log'}: ${f.filename}`);link.href='/api/submission-files?'+new URLSearchParams({assessment:part,participantId:p.username,kind:f.kind});const row=el('p');row.append(link);section.append(row);}if(p[part+'NoAi'])section.append(el('p',null,'Participant reported not using AI.'));td.append(section);}}
        for(const part of ['pre','post']){const recs=p[part+'Recordings']||[];if(recs.length){const section=el('details');section.append(el('summary',null,`${part.toUpperCase()} screen recordings`));for(const r of recs)section.append(el('p',null,`gs://coco-workflow-agent/${r.objectName} (${(r.size/1024**2).toFixed(1)} MB)`));td.append(section);}}
      }
      container.append(table); content.append(container);
    }catch(err){if(view===activeView)content.textContent=err.message || 'Could not load participant progress.';}
  }
  function users(){
    ++activeView;select(usersButton);content.textContent='';content.append(el('h2','admin-section-title','Create participant'),el('p','admin-help','Create an account using the participant’s Prolific ID. They must change the initial password when they first sign in.'));
    const card=el('section','flow-card');const form=el('form');form.id='login-form';const label=el('label',null,'Prolific ID');const input=el('input');input.name='username';input.required=true;input.minLength=3;input.maxLength=64;input.placeholder='Participant Prolific ID';label.append(input);
    const button=el('button','account-primary','Create participant');button.type='submit';const feedback=el('p','flow-error');feedback.setAttribute('role','status');form.append(label,button,feedback);card.append(form);content.append(card);
    form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;feedback.textContent='';try{const r=await fetch('/api/admin-users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:input.value})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not create participant.');feedback.textContent=`Account created for ${data.username}. Initial password: upskilling.`;form.reset();}catch(err){feedback.textContent=err.message||'Could not create participant.';}finally{button.disabled=false;}});
  }
  function preview(){
    ++activeView;select(previewButton);content.textContent='';
    content.append(el('h2','admin-section-title','Try as participant'),el('p','admin-help','Go through the live participant experience yourself: instructions, task, questions, questionnaire and uploads. Nothing is saved, no account is needed, and you can start over at any time with “Start over” at the top of the page.'));
    const card=el('section','flow-card');const go=el('button','account-primary','Start preview');go.type='button';go.addEventListener('click',()=>window.assessmentPreview.start());
    card.append(el('p','flow-help','Screen sharing can be tried but nothing is recorded. Reference files download from the real materials. Uploaded files and answers are discarded.'),go);content.append(card);
  }
  async function questions(){
    const view = ++activeView;
    select(questionsButton); content.textContent='Loading assessment questions…';
    try{
      const r=await fetch('/assessment-questions.json'); if(!r.ok)throw new Error('Could not load questions.'); const data=await r.json();
      if (view !== activeView) return;
      content.textContent=''; content.append(el('h2','admin-section-title','Assessment questions'),el('p','admin-help','Review the questions and answer options shown to participants.'));
      const choices=el('div','question-switch'); const list=el('div','admin-questions');
      function showPart(part){
        list.textContent=''; for(const b of choices.children)b.setAttribute('aria-pressed',String(b.dataset.part===part));
        (data[part] || []).forEach((q,i)=>{const card=el('article','admin-question');card.append(el('span','admin-question-number',`QUESTION ${i+1}`),el('h3',null,q.t),el('p',null,q.q));const ol=el('ol');ol.type='A';for(const option of q.o || [])ol.append(el('li',null,option));card.append(ol);list.append(card);});
      }
      for(const part of ['pre','post']){const b=el('button','admin-tab',part==='pre'?'Pre-assessment':'Post-assessment');b.type='button';b.dataset.part=part;b.addEventListener('click',()=>showPart(part));choices.append(b);}
      content.append(choices,list); showPart('pre');
    }catch(err){if(view===activeView)content.textContent=err.message || 'Could not load questions.';}
  }
  progressButton.addEventListener('click',progress); questionsButton.addEventListener('click',questions); usersButton.addEventListener('click',users); previewButton.addEventListener('click',preview); await progress();
};
