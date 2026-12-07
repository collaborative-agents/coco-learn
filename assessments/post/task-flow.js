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
  async function instruction(){
    reset();panel.append(create('h1',null,'Before you begin'));
    const card=create('section','flow-card'); card.append(create('p',null,'In this assessment, you will work through a task.'));
    const list=create('ol');list.append(create('li',null,'Review the task and download its reference files.'));
    const ai=create('li');ai.append(document.createTextNode('Use Codex for this task. '),create('strong',null,'Start a new Codex chat'),document.createTextNode(' for it rather than continuing an older one. Codex saves its logs on your computer automatically, and you will '),create('strong',null,'submit them'),document.createTextNode(' together with your answer sheet when you finish.'));list.append(ai);
    list.append(create('li',null,'Select “Start task” when you are ready. Your task time will be recorded until you finish.'));
    card.append(list,button('Continue to task',()=>renderTask(null)));panel.append(card);
  }
  function quizInstructions(){
    reset();panel.append(create('h1',null,'Before the questions'));
    const card=create('section','flow-card');
    const rules=create('p');rules.append(create('strong',null,'For both parts, stay in this window and answer without referring to any files, notes, websites, AI tools, or other resources.'));
    const recording=create('p');recording.append(create('strong',null,'Record your screen throughout both parts. You will need to upload the recording after completing the assessment.'));
    card.append(create('p',null,'You will now answer 10 multiple-choice questions followed by a questionnaire about the task.'),rules,recording);
    card.append(button('Continue',recordingConfirmation));panel.append(card);
  }
  function recordingConfirmation(){
    reset();panel.append(create('h1',null,'Confirm screen recording'));
    const card=create('section','flow-card');card.append(create('p',null,'Start your screen recording before continuing. Keep recording until you finish the multiple-choice questions and questionnaire.'));
    const label=create('label','flow-recording-confirm');const checkbox=create('input');checkbox.type='checkbox';label.append(checkbox,document.createTextNode(' I have started recording my screen.'));
    const next=button('Start questions',()=>{if(checkbox.checked)onQuiz();});next.disabled=true;checkbox.addEventListener('change',()=>{next.disabled=!checkbox.checked;});card.append(label,next);panel.append(card);
  }
  async function submissionView(){
    reset();panel.append(create('h1',null,'Submit your task'));
    const card=create('section','flow-card');panel.append(card);
    card.append(create('p',null,'Upload your completed answer sheet as a PDF and your Codex interaction log.'));
    card.append(create('p','flow-help','The answer sheet must be no larger than 3 MiB. For the Codex log, use the helper below to find and upload your sessions. If you cannot use it, you can upload a log file manually instead. If you did not use AI, select the option at the bottom.'));
    const status=create('p','flow-help');status.setAttribute('role','status');const error=create('p','flow-error');error.setAttribute('role','alert');
    const send=async body=>{const r=await fetch('/api/submission-files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,...body})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Could not save files.');return d;};
    const form=create('form','submission-form');const outcomeLabel=create('label',null,'Completed answer sheet (PDF)');const outcome=create('input');outcome.type='file';outcome.accept='.pdf,application/pdf';outcomeLabel.append(outcome);
    const logLabel=create('label',null,'Or upload a log file manually (PDF, TXT, Markdown, JSON, HTML or ZIP, up to 3 MiB)');const log=create('input');log.type='file';log.accept='.pdf,.txt,.md,.json,.html,.zip';logLabel.append(log);
    const noAiLabel=create('label','submission-no-ai');const noAi=create('input');noAi.type='checkbox';noAiLabel.append(noAi,document.createTextNode(' I did not use an AI tool for this task.'));noAi.addEventListener('change',()=>{log.disabled=noAi.checked;});
    const next=button('Save files and continue',()=>form.requestSubmit());next.disabled=true;
    form.append(outcomeLabel,logLabel,noAiLabel,status,error,next);card.append(form);
    let saved;
    const show=s=>{saved=s;status.textContent=`Answer sheet: ${s.outcome||'not uploaded'} · Interaction log: ${s.noAi?'AI not used':s.interactionLog||'not uploaded'}`;next.disabled=false;};
    const picker=window.createCodexLogPicker?.({create,button,startedAt:current?.startedAt,api:send,onUploaded:async()=>{noAi.checked=false;log.disabled=false;show(await send({action:'status'}));}});
    if(picker)card.insertBefore(picker,form);
    try{show(await send({action:'status'}));}catch(e){message(error,e.message);card.append(button('Try again',submissionView));return;}
    const upload=async(kind,file)=>{if(file.size<1||file.size>3*1024*1024)throw Error('Each file must be between 1 byte and 3 MiB.');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return send({action:'upload',kind,filename:file.name,data:btoa(binary)});};
    form.addEventListener('submit',async e=>{e.preventDefault();next.disabled=true;error.textContent='';try{
      if(outcome.files?.[0])show(await upload('outcome',outcome.files[0]));
      if(noAi.checked)show(await send({action:'no_ai'}));else if(log.files?.[0])show(await upload('interaction_log',log.files[0]));
      if(!saved.complete)throw Error('Upload your answer sheet and interaction log, or confirm that you did not use AI.');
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
    if(!state){actions.append(button('Start task',async e=>{const b=e.currentTarget;b.disabled=true;try{current=await request('start');renderTask(current);}catch(err){message(error,err.message);b.disabled=false;}}));}
    else {const timer=create('p','flow-timer');const update=()=>{const sec=Math.max(0,Math.floor((Date.now()-new Date(state.startedAt).getTime())/1000));timer.textContent=`Time elapsed: ${String(Math.floor(sec/3600)).padStart(2,'0')}:${String(Math.floor(sec/60)%60).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;};update();interval=setInterval(update,1000);card.prepend(timer);actions.append(button('Finish task and continue',async e=>{if(!window.confirm('Finish the task and stop the timer? You will submit your files next.'))return;const b=e.currentTarget;b.disabled=true;try{current=await request('finish');clearInterval(interval);await submissionView();}catch(err){message(error,err.message);b.disabled=false;}}));}
    card.append(actions,error);panel.append(card);
  }
  try{panel.textContent='Loading…';current=await request('status');if(current?.endedAt){await submissionView();}else if(current?.startedAt){renderTask(current);}else{await instruction();}}catch(err){reset();panel.append(create('h1',null,'Unable to load your task'),create('p','flow-error',err.message),button('Try again',()=>location.reload()));}
};
