window.showAssessmentQuestionnaire = ({assessment,completed=false}) => {
  const wrap=document.querySelector('.wrap');const bar=document.querySelector('#bar');
  wrap.hidden=false;if(bar)bar.hidden=true;wrap.textContent='';
  const make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  if(completed){window.showRecordingUpload({assessment});return;}
  wrap.append(make('h1','Tell us about your approach'),make('p','Please answer every question. Keep recording your screen, stay in this window, and do not consult other materials.'));
  const questions=[['decision','Could you briefly explain the decision you presented in your final report?'],['reasoning','Could you briefly explain why you made that decision?'],['aiUse','Which parts did you use AI for, and which parts did you do on your own?'],['alternatives','Did you consider any other options? If so, briefly explain why you did not choose them.'],['challenge','What was the most challenging part of the task?']];
  const form=make('form');form.className='questionnaire-form';
  for(const [i,[key,q]] of questions.entries()){const label=make('label',`${i+1}. ${q}`);const input=make('textarea');input.name=key;input.required=true;input.maxLength=5000;input.rows=4;label.append(input);form.append(label);}
  const field=make('fieldset');field.append(make('legend','6. To what extent do you feel the final work is your own?'));
  const scale=make('div');scale.className='questionnaire-scale';for(let i=1;i<=10;i++){const label=make('label');const radio=make('input');radio.type='radio';radio.name='ownership';radio.value=String(i);radio.required=true;label.append(radio,document.createTextNode(` ${i}`));scale.append(label);}field.append(scale,make('p','1 = Not at all · 10 = Completely'));form.append(field);
  const submit=make('button','Submit questionnaire');submit.className='account-primary';submit.type='submit';const error=make('p');error.className='flow-error';error.setAttribute('role','alert');form.append(submit,error);wrap.append(form);window.scrollTo(0,0);
  form.addEventListener('submit',async event=>{event.preventDefault();if(!form.reportValidity())return;submit.disabled=true;error.textContent='';const values=new FormData(form);const answers=Object.fromEntries(questions.map(([key])=>[key,values.get(key)]));answers.ownership=Number(values.get('ownership'));try{const res=await fetch('/api/questionnaire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,action:'submit',answers})});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'Could not save questionnaire.');window.showRecordingUpload({assessment});}catch(e){error.textContent=e.message||'Could not save questionnaire.';submit.disabled=false;}});
};
