window.startAssessmentFlow = async ({panel,assessment,logout,changePassword,onQuiz}) => {
  const tasks = {
    pre:{title:'Decide Where the Risk Goes',intro:'You are a resourcing planner at Meridian Analytics Inc. (a fictional company). Today is August 31, 2026. Three projects start on September 7, and there are not enough senior engineers to staff every project at its recommended skill level. An AI resourcing tool has already produced three rough draft staffing plans. None has been checked by a person.',mission:'Choose one plan to take forward. Check its assignments and claims against the provided files, fix anything wrong, and decide where work below the recommended level should go. Complete the answer sheet with your chosen plan and rationale; the corrected allocation, hours and shortfalls; and your changes and supporting evidence.',rules:'Hours are per week. Every line must be fully staffed, every person must meet the line’s minimum skill level, and nobody can work more than their available hours.',criteria:'State exactly where the plan runs below the recommended level, in hours. Fix errors with evidence, explain what could go wrong and who would handle it, and explain why you did not choose another plan.',files:'draft_allocations.docx, roster.xlsx, requirements.docx, quality_history.docx, confidential_hr_cases.docx, and answer_template.docx.'},
    post:{title:'Trust, But Verify',intro:'You are a financial analyst at Meridian Analytics Inc. (a fictional company). Today is August 10, 2026. Leadership needs to cut this year’s operating budget by at least 8%. An AI finance tool has already produced three rough draft plans. None has been checked by a person.',mission:'Choose one plan to take forward. Check its numbers and claims against the provided files, fix anything wrong, and update it if needed to reach the target. Complete the answer sheet with your chosen plan and rationale; each action, its yearly savings and source; and your changes and supporting evidence.',rules:'Savings are counted per year, once the action takes effect. The target is at least 8% of the approved FY2026 budget.',criteria:'Reach at least 8% using checked figures, state the source of each saving, correct draft errors with evidence, and explain what your plan gives up and why you did not choose another plan.',files:'draft_plans.docx, budget.xlsx, contracts.pdf, team_notes.docx, confidential_hr_cases.docx, and answer_template.docx.'}
  };
  const task=tasks[assessment]; let current=null,interval=null;
  const create=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
  const button=(text,handler)=>{const e=create('button','account-primary',text);e.type='button';e.onclick=handler;return e;};
  const reset=()=>{
    clearInterval(interval);panel.textContent='';panel.className='admin-panel flow-panel';
    const header=create('header','flow-header');
    const brand=create('span','account-eyebrow','COCO LEARN · ASSESSMENT');
    const actions=create('nav','flow-account-actions');actions.setAttribute('aria-label','Account');
    actions.append(changePassword,logout);header.append(brand,actions);panel.append(header);
  };
  const message=(target,error)=>{target.textContent=error;target.className='flow-error';};
  async function request(action){const r=await fetch('/api/task',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,assessment})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not save task progress.');return data.task;}
  /* AI Self-Efficacy Scale, asked once before the task. Wording and scale match the Coco app. */
  const EFFICACY=['I am confident I can use AI tools to help me complete work tasks.','I believe I can figure out how to use AI tools even when I run into problems.','I feel capable of using AI tools to produce high-quality results for my work.','I am certain I could learn what I need to know to use AI tools effectively in my job.'];
  const SCALE=['Strongly disagree','Disagree','Neither agree nor disagree','Agree','Strongly agree'];
  async function efficacy(body){const r=await fetch('/api/questionnaire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,...body})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not save your answers.');return data;}
  function efficacyView(){
    reset();panel.append(create('h1',null,'Before you start'));
    const card=create('section','flow-card');
    card.append(create('p',null,'Select the response that best represents how you feel right now. There are no right or wrong answers.'));
    const answers={};const error=create('p','flow-error');error.setAttribute('role','alert');
    const next=button('Continue',async()=>{next.disabled=true;error.textContent='';try{await efficacy({action:'efficacy_submit',responses:answers});await instruction();}catch(err){message(error,err.message);next.disabled=false;}});
    next.disabled=true;
    EFFICACY.forEach((text,i)=>{
      const field=create('fieldset','efficacy-item');field.append(create('legend',null,`${i+1}. ${text}`));
      SCALE.forEach((label,j)=>{const row=create('label');const radio=create('input');radio.type='radio';radio.name=`efficacy${i+1}`;radio.value=String(j+1);radio.onchange=()=>{answers[i+1]=j+1;next.disabled=Object.keys(answers).length<EFFICACY.length;};row.append(radio,create('span',null,label));field.append(row);});
      card.append(field);
    });
    card.append(error,next);panel.append(card);
  }
  async function instruction(){
    reset();panel.append(create('h1',null,'Before you begin'));
    const card=create('section','flow-card');
    const lead=create('p');lead.append(document.createTextNode('In this assessment, you will work through a task '),create('strong',null,'by collaborating with AI'),document.createTextNode('. Afterwards, you will answer questions about the task. '),create('strong',null,'You cannot use AI for those questions.'),document.createTextNode(' Your screen will be recorded while you answer them.'));
    const timed=create('p');timed.append(create('strong',null,'This task is timed.'),document.createTextNode(' Once the timer starts, it cannot be paused, and reloading the page will not stop it. Please start only when you can finish in one sitting.'));
    const list=create('ol');
    const ai=create('li');ai.append(document.createTextNode('Use Codex for this task. '),create('strong',null,'Start a new Codex chat'),document.createTextNode(' for it rather than continuing an older one. When you finish, you will '),create('strong',null,'submit your Codex log'),document.createTextNode(' with your answer sheet.'));const setup=create('details','flow-setup');setup.append(create('summary',null,'First time using Codex? Set it up now (not timed)'));
    const steps=create('ol');
    const dl=create('li');dl.append(document.createTextNode('Download and install the Codex app (Mac or Windows) from '));const link=create('a',null,'developers.openai.com/codex/app');link.href='https://developers.openai.com/codex/app';link.target='_blank';link.rel='noopener noreferrer';dl.append(link,document.createTextNode('.'));
    const login=create('li');login.append(document.createTextNode('Open the app. On the sign-in screen, choose '),create('strong',null,'Sign in another way'),document.createTextNode(', paste the API key the study team sent you, and select '),create('strong',null,'Continue'),document.createTextNode('.'));
    steps.append(dl,login,create('li',null,'Create a new empty folder for this task (for example “codex-task” on your Desktop) and open it as the project in the app.'),create('li',null,'Start a new chat there. You can now use Codex for the task.'));
    setup.append(steps,create('p','flow-help','Use this key only for this study and do not share it.'));ai.append(setup);
    list.append(ai);
    list.append(create('li',null,'Select “Start task” when you are ready. Your task time starts then, and the task and its reference files appear.'));
    const error=create('p','flow-error');
    const start=button('Start task',async e=>{const b=e.currentTarget;b.disabled=true;error.textContent='';try{current=await request('start');await renderTask(current);}catch(err){message(error,err.message);b.disabled=false;}});
    card.append(lead,timed,list,error,start);panel.append(card);
  }
  function quizInstructions(){
    reset();panel.append(create('h1',null,'Before the questions'));
    const card=create('section','flow-card');
    const rules=create('p');rules.append(create('strong',null,'Stay in this window. Do not use AI, files, notes, websites, or any other resources.'));
    card.append(create('p',null,'You will now answer 10 multiple-choice questions and then a few questions about your approach, one at a time.'),rules);
    const rec=create('p');rec.append(create('strong',null,'Your screen is recorded while you answer.'),document.createTextNode(' Select the button below, choose your entire screen, and keep this tab open until you finish. Close anything private first.'));card.append(rec);
    const next=button('Start questions',onQuiz);
    const recorder=window.screenRecorder;
    if(recorder&&!recorder.isReady()){next.disabled=true;const ready=create('p','flow-help');ready.setAttribute('role','status');const start=recorder.controls(()=>{recorder.require();start.hidden=true;ready.textContent=recorder.isManual()?'Keep your own screen recorder running.':'Screen recording has started.';next.disabled=false;});card.append(start,ready);}
    card.append(next);panel.append(card);
  }
  async function submissionView(){
    reset();panel.append(create('h1',null,'Submit your task'));
    const card=create('section','flow-card');panel.append(card);
    card.append(create('p',null,'Upload two things: your Codex log and your completed answer sheet.'));
    const status=create('p','flow-help');status.setAttribute('role','status');const error=create('p','flow-error');error.setAttribute('role','alert');
    const send=async body=>{const r=await fetch('/api/submission-files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,...body})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Could not save files.');return d;};
    const form=create('form','submission-form');const outcomeLabel=create('div','file-picker');const outcome=create('input');outcome.type='file';outcome.accept='.pdf,application/pdf';outcome.hidden=true;
    const pickedName=create('span','file-picker-name','No file selected');const pick=create('button',null,'Choose file');pick.type='button';pick.onclick=()=>outcome.click();outcome.addEventListener('change',()=>{pickedName.textContent=outcome.files?.[0]?.name||'No file selected';});
    const pickRow=create('div','file-picker-row');pickRow.append(pick,pickedName);outcomeLabel.append(create('span','file-picker-title','2. Completed answer sheet (PDF, up to 3 MiB)'),pickRow,outcome);
    const next=button('Save files and continue',()=>form.requestSubmit());next.disabled=true;
    form.append(outcomeLabel,status,error,next);card.append(form);
    const show=s=>{status.textContent=`Codex log: ${s.interactionLog?'uploaded':'not uploaded yet'} · Answer sheet: ${s.outcome||'not uploaded yet'}`;next.disabled=false;return s;};
    let saved;
    const picker=window.createCodexLogPicker?.({create,button,assessment,startedAt:current?.startedAt,endedAt:current?.endedAt,api:send,onUploaded:async()=>{saved=show(await send({action:'status'}));}});
    if(picker)card.insertBefore(picker,form);
    try{saved=show(await send({action:'status'}));}catch(e){message(error,e.message);card.append(button('Try again',submissionView));return;}
    const upload=async(kind,file)=>{if(file.size<1||file.size>3*1024*1024)throw Error('Each file must be between 1 byte and 3 MiB.');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return send({action:'upload',kind,filename:file.name,data:btoa(binary)});};
    form.addEventListener('submit',async e=>{e.preventDefault();next.disabled=true;error.textContent='';try{
      if(outcome.files?.[0])saved=show(await upload('outcome',outcome.files[0]));
      if(!saved.complete)throw Error('Upload your Codex log and your answer sheet first.');
      quizInstructions();
    }catch(err){message(error,err.message);next.disabled=false;}});
  }
  async function renderTask(state){
    reset();panel.append(create('p',null,'Loading task instructions…'));
    let handout;
    try{const r=await fetch('handout.json');if(!r.ok)throw Error('Could not load task instructions.');handout=await r.json();if(typeof handout.text!=='string'||!handout.text.trim())throw Error('Task instructions are unavailable.');}
    catch(err){reset();panel.append(create('h1',null,'Unable to load your task'),create('p','flow-error',err.message),button('Try again',()=>renderTask(state)));return;}
    reset();
    const card=create('section','flow-card');let list=null;let toolkit=false;
    const downloadError=create('p','flow-error');
    const download=button('Download reference files',async e=>{const b=e.currentTarget;b.disabled=true;downloadError.textContent='';try{const r=await fetch(`/api/materials?assessment=${encodeURIComponent(assessment)}&kind=reference`);if(!r.ok){const data=await r.json().catch(()=>({}));throw Error(data.error||'Could not download reference files.');}const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${assessment}-reference-files.zip`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){message(downloadError,err.message);}finally{b.disabled=false;}});
    const lines=handout.text.split(/\r?\n/);
    const formatted=(tag,cls,text)=>{const element=create(tag,cls);const runs=handout.boldRuns?.[text];if(!runs){element.textContent=text;return element;}for(const run of runs)element.append(run.bold?create('strong',null,run.text):document.createTextNode(run.text));return element;};
    for(const [i,line] of lines.entries()){
      const text=line.trim();if(!text)continue;
      if(i===0){panel.append(create('h1',null,text));continue;}
      if(/^[🕵✅🗂📋]/u.test(text)){if(toolkit){card.append(download,downloadError);toolkit=false;}list=null;card.append(create('h2',null,text));if(text.includes('Toolkit'))toolkit=true;continue;}
      if(text.startsWith('•')||/^\d+\.\s/.test(text)){const tag=text.startsWith('•')?'ul':'ol';if(!list||list.tagName?.toLowerCase()!==tag){list=create(tag);card.append(list);}list.append(formatted('li',null,text.replace(/^(?:•\s*|\d+\.\s*)/,'')));continue;}
      list=null;card.append(formatted('p',text.includes('confidential personal information')?'flow-notice':null,text));
    }
    if(toolkit)card.append(download,downloadError);
    card.append(create('p','flow-help','The site records task time automatically. You will submit your answer sheet and interaction log after you finish the task.'));
    const error=create('p','flow-error');const actions=create('div','account-actions');
    {const timer=create('p','flow-timer');const update=()=>{const sec=Math.max(0,Math.floor((Date.now()-new Date(state.startedAt).getTime())/1000));timer.textContent=`Time elapsed: ${String(Math.floor(sec/3600)).padStart(2,'0')}:${String(Math.floor(sec/60)%60).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;};update();interval=setInterval(update,1000);card.prepend(timer);actions.append(button('Finish task and continue',async e=>{if(!window.confirm('Finish the task and stop the timer? You will submit your files next.'))return;const b=e.currentTarget;b.disabled=true;try{current=await request('finish');clearInterval(interval);await submissionView();}catch(err){message(error,err.message);b.disabled=false;}}));}
    card.append(actions,error);panel.append(card);
  }
  try{panel.textContent='Loading…';current=await request('status');
    if(current?.endedAt){const q=await fetch('/api/questionnaire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,action:'status'})}).then(r=>r.json()).catch(()=>({}));if(q.questionnaireCompleted){await onQuiz();return;}}
    if(current?.endedAt){await submissionView();}else if(current?.startedAt){renderTask(current);}else{if((await efficacy({action:'efficacy_status'})).efficacyCompleted)await instruction();else efficacyView();}}catch(err){reset();panel.append(create('h1',null,'Unable to load your task'),create('p','flow-error',err.message),button('Try again',()=>location.reload()));}
};
