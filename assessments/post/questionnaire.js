window.showAssessmentQuestionnaire = ({assessment,completed=false}) => {
  const wrap=document.querySelector('.wrap');const bar=document.querySelector('#bar');
  wrap.hidden=false;if(bar)bar.hidden=true;wrap.textContent='';
  const make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  if(completed){window.showRecordingUpload({assessment});return;}
  const intro=make('p','Stay in this window and do not consult other materials.');
  wrap.append(make('h1','Tell us about your approach'),intro);
  const questions=[['decision','Could you briefly explain the decision you presented in your final report?'],['reasoning','Could you briefly explain why you made that decision?'],['aiUse','Which parts did you use AI for, and which parts did you do on your own?'],['alternatives','Did you consider any other options? If so, briefly explain why you did not choose them.'],['challenge','What was the most challenging part of the task?']];
  const total=questions.length+1;
  const form=make('form');form.className='questionnaire-form';form.noValidate=true;
  const steps=[],answered=[];
  const step=title=>{const s=make('div');s.className='questionnaire-step';const number=make('div',`QUESTION ${steps.length+1} OF ${total}`);number.className='qnum';const heading=make('div',title);heading.className='qstem';s.append(number,heading);steps.push(s);form.append(s);return s;};
  const progress=make('progress');progress.className='progress';progress.max=total;form.append(progress);
  for(const [key,q] of questions){const s=step(q);const input=make('textarea');input.name=key;input.maxLength=5000;input.rows=7;input.setAttribute('aria-label',q);s.append(input);answered.push(()=>!!input.value.trim());}
  const q6='To what extent do you feel the final work is your own?';const item=step(q6);const field=make('fieldset');field.append(make('legend',q6));
  const scale=make('div');scale.className='questionnaire-scale';const radios=[];for(let i=1;i<=10;i++){const label=make('label');const radio=make('input');radio.type='radio';radio.name='ownership';radio.value=String(i);radios.push(radio);label.append(radio,document.createTextNode(` ${i}`));scale.append(label);}field.append(scale,make('p','1 = Not at all · 10 = Completely'));item.append(field);answered.push(()=>radios.some(r=>r.checked));
  const nav=make('div');nav.className='questionnaire-nav';
  const control=(text,cls,type)=>{const b=make('button',text);b.className=cls;b.type=type;nav.append(b);return b;};
  const back=control('Back','account-secondary','button');const next=control('Next','account-primary','button');const submit=control('Submit questionnaire','account-primary','submit');
  const error=make('p');error.className='flow-error';error.setAttribute('role','alert');form.append(nav,error);wrap.append(form);
  let current=0,sending=false;
  const refresh=()=>{const last=current===total-1;steps.forEach((s,i)=>{s.hidden=i!==current;});progress.value=current+1;back.disabled=sending||current===0;next.hidden=last;submit.hidden=!last;next.disabled=!answered[current]();submit.disabled=sending||!answered.every(f=>f());};
  const show=i=>{current=i;refresh();window.scrollTo(0,0);steps[i].querySelector?.('textarea')?.focus();};
  back.addEventListener('click',()=>show(current-1));next.addEventListener('click',()=>show(current+1));
  form.addEventListener('input',refresh);form.addEventListener('change',refresh);show(0);
  form.addEventListener('submit',async event=>{event.preventDefault();if(sending||!answered.every(f=>f()))return;sending=true;refresh();error.textContent='';const values=new FormData(form);const answers=Object.fromEntries(questions.map(([key])=>[key,values.get(key)]));answers.ownership=Number(values.get('ownership'));try{const res=await fetch('/api/questionnaire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,action:'submit',answers})});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'Could not save questionnaire.');window.focusGuard?.stop();window.showRecordingUpload({assessment});}catch(e){sending=false;refresh();error.textContent=e.message||'Could not save questionnaire.';}});
};
