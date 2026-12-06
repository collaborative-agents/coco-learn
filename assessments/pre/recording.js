window.showRecordingUpload = async ({assessment}) => {
  const wrap=document.querySelector('.wrap');const bar=document.querySelector('#bar');
  wrap.hidden=false;if(bar)bar.hidden=true;wrap.textContent='';window.scrollTo(0,0);
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined&&text!==null)e.textContent=text;if(cls)e.className=cls;return e;};
  const api=async body=>{const res=await fetch('/api/recording',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment,...body})});const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok)throw Error(data.error||'Something went wrong. Please try again.');return data;};
  const MAX=10*1024**3;const fmt=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GB':(n/1024**2).toFixed(1)+' MB';
  let status;
  try{status=await api({action:'status'});}catch(e){wrap.append(make('h1','Unable to load your upload page'),make('p',e.message,'flow-error'));const retry=make('button','Try again','account-primary');retry.type='button';retry.addEventListener('click',()=>window.showRecordingUpload({assessment}));wrap.append(retry);return;}
  if(status.complete){
    const hero=make('section',null,'celebrate');hero.setAttribute('role','status');
    const confetti=make('div',null,'celebrate-confetti');confetti.setAttribute('aria-hidden','true');['🎉','🎊','✨','🎈','🥳','🎉','✨','🎊'].forEach((c,i)=>{const e=make('span',c);e.style.setProperty('--i',i);confetti.append(e);});
    hero.append(confetti,make('div','🏆','celebrate-trophy'),make('h1','Congratulations! 🎉'),make('p','You have completed the assessment!','celebrate-lead'),make('p','Your answers, questionnaire and screen recording have all been saved. Thank you so much for your time and effort — we really appreciate it. 🙏'),make('p','You may now close this page.'));
    wrap.append(hero);
    const card=make('section',null,'flow-card');card.append(make('h2','Your uploaded recording'));
    const list=make('ul');for(const r of status.recordings)list.append(make('li',`${r.filename} (${fmt(r.size)})`));card.append(list);
    const again=make('button','Upload a different recording','account-secondary');again.type='button';again.addEventListener('click',form);
    const actions=make('div',null,'account-actions');actions.append(again);card.append(actions);wrap.append(card);return;
  }
  form();
  function form(){
    wrap.textContent='';window.scrollTo(0,0);wrap.append(make('h1','Upload your screen recording'));
    const box=make('section',null,'flow-card');
    box.append(make('p','Your questionnaire has been saved. Now stop your screen recording and upload the video file here. This is the last step.'));
    const steps=make('ol');for(const t of ['Stop your screen recording and save the video file.','Choose the file below (.mp4, .mov, .m4v, .webm or .mkv, up to 10 GB).','Select Upload and keep this page open until it says the upload is complete. Large videos can take several minutes.'])steps.append(make('li',t));box.append(steps);
    const f=make('form',null,'submission-form');const label=make('div',null,'file-picker');label.append(make('span','Screen recording','file-picker-title'));const input=make('input');input.type='file';input.accept='video/*,.mp4,.mov,.m4v,.webm,.mkv';input.hidden=true;
    const pick=make('button','Choose file');pick.type='button';const picked=make('span','No file selected','file-picker-name');pick.addEventListener('click',()=>input.click());
    input.addEventListener('change',()=>{const f=input.files[0];picked.textContent=f?`${f.name} (${fmt(f.size)})`:'No file selected';});
    const pickRow=make('div',null,'file-picker-row');pickRow.append(pick,picked);label.append(pickRow,input);
    const progress=make('progress');progress.max=100;progress.value=0;progress.hidden=true;progress.className='recording-progress';
    const msg=make('p',null,'flow-help');msg.setAttribute('role','status');const error=make('p',null,'flow-error');error.setAttribute('role','alert');
    const submit=make('button','Upload recording','account-primary');submit.type='submit';f.append(label,progress,msg,submit,error);box.append(f);
    wrap.append(box);
    const guard=e=>{e.preventDefault();e.returnValue='';};
    f.addEventListener('submit',async e=>{
      e.preventDefault();error.textContent='';const file=input.files[0];
      if(!file){error.textContent='Choose your recording first.';return;}
      if(file.size<1||file.size>MAX){error.textContent='The recording must be larger than 0 bytes and no larger than 10 GB.';return;}
      submit.disabled=input.disabled=pick.disabled=true;progress.hidden=false;progress.value=0;msg.textContent='Preparing upload…';window.addEventListener('beforeunload',guard);
      try{
        const s=await api({action:'start',filename:file.name,size:file.size});
        await new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('PUT',s.uploadUrl);x.setRequestHeader('Content-Type',s.contentType);
          x.upload.onprogress=ev=>{if(ev.lengthComputable){progress.value=ev.loaded/ev.total*100;msg.textContent=`Uploading… ${Math.floor(ev.loaded/ev.total*100)}% (${fmt(ev.loaded)} of ${fmt(ev.total)})`;}};
          x.onload=()=>x.status>=200&&x.status<300?resolve():reject(Error('The upload was rejected. Please try again.'));x.onerror=()=>reject(Error('The connection was interrupted. Check your network and try again.'));x.send(file);});
        msg.textContent='Finishing…';await api({action:'complete',objectName:s.objectName});
        window.removeEventListener('beforeunload',guard);window.showRecordingUpload({assessment});
      }catch(err){window.removeEventListener('beforeunload',guard);error.textContent=err.message||'Upload failed. Please try again.';msg.textContent='';progress.hidden=true;submit.disabled=input.disabled=pick.disabled=false;}
    });
  }
};
