(() => {
  const wrap = document.querySelector('.wrap');
  const bar = document.querySelector('#bar');
  const pid = document.querySelector('#pid');
  wrap.hidden = true; bar.hidden = true;
  const panel = document.createElement('main');
  panel.className = 'account-panel';
  panel.innerHTML = '<div class="account-card"><span class="account-eyebrow">COCO LEARN · ASSESSMENT</span><h1>Welcome to your assessment</h1><p class="account-description">Sign in using the participant ID and password provided by the study team.</p><form id="login-form"><label>Participant ID<input name="username" autocomplete="username" required minlength="3" maxlength="64" placeholder="Your Prolific ID"></label><label>Password<input name="password" type="password" autocomplete="current-password" required minlength="8" maxlength="128"></label><div class="account-actions"><button class="account-primary" type="submit">Sign in</button></div><p id="login-error" role="alert"></p></form></div>';
  document.body.prepend(panel);
  const error = panel.querySelector('#login-error');
  function logoutButton() {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'Log out';
    button.className = 'account-logout';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const response = await fetch('/api/auth', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});
        if (!response.ok) throw new Error('Sign-out failed');
        location.reload();
      } catch {
        button.disabled = false;
        alert('Could not log out. Please try again.');
      }
    });
    return button;
  }
  function changePasswordView(required) {
    if(!panel.isConnected)document.body.prepend(panel);wrap.hidden=true;bar.hidden=true;
    panel.textContent='';panel.className='account-panel';
    const card=document.createElement('div');card.className='account-card';
    card.innerHTML='<span class="account-eyebrow">COCO LEARN · ACCOUNT</span><h1>Change your password</h1><p class="account-description"></p><form id="password-form"><label>Current password<input type="password" name="current" autocomplete="current-password" required></label><label>New password<input type="password" name="next" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>Confirm new password<input type="password" name="confirm" autocomplete="new-password" minlength="8" maxlength="128" required></label><div class="account-actions"><button type="submit" class="account-primary">Save password</button></div><p id="password-error" role="alert"></p></form>';
    card.querySelector('.account-description').textContent=required?'Please replace the initial password before continuing.':'Choose a new password for your account.';
    card.append(logoutButton());panel.append(card);
    card.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const err=card.querySelector('#password-error');err.textContent='';if(f.get('next')!==f.get('confirm')){err.textContent='The new passwords do not match.';return;}try{const r=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'change_password',currentPassword:f.get('current'),newPassword:f.get('next')})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not change password.');location.reload();}catch(ex){err.textContent=ex.message||'Could not change password.';}});
  }
  async function show(session) {
    if (!session) return;
    if (session.role === 'admin') {
      await window.renderAssessmentAdmin(panel, logoutButton());
      return;
    }
    if(session.mustChangePassword){changePasswordView(true);return;}
    const change=document.createElement('button');change.type='button';change.className='account-logout';change.textContent='Change password';change.addEventListener('click',()=>changePasswordView(false));
    const onQuiz=async()=>{try{const r=await fetch('/api/questionnaire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assessment:SLUG,action:'status'})});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not load progress.');panel.remove();if(data.mcqCompleted){if(!data.questionnaireCompleted){window.screenRecorder?.require();window.focusGuard?.start();}window.showAssessmentQuestionnaire({assessment:SLUG,completed:data.questionnaireCompleted});return;}wrap.hidden=false;bar.hidden=false;wrap.prepend(logoutButton(),change);window.dispatchEvent(new CustomEvent('assessment-login',{detail:session}));pid.value=session.username;pid.readOnly=true;pid.dispatchEvent(new Event('input'));window.screenRecorder?.require();window.focusGuard?.start();}catch(e){alert(e.message||'Could not load progress. Please try again.');}};
    window.screenRecorder?.setup({assessment:SLUG,username:session.username});
    await window.startAssessmentFlow({panel,assessment:SLUG,logout:logoutButton(),changePassword:change,onQuiz});
  }
  async function submit(action) {
    error.textContent = '';
    try {
      const form = panel.querySelector('form');
      if (!form.reportValidity()) return;
      const fd = new FormData(form);
      const res = await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,username:fd.get('username'),password:fd.get('password')})});
      const data = await res.json(); if (!data.ok) { error.textContent = data.error || 'Please try again.'; return; }
      await show(data);
    } catch { error.textContent = 'Connection failed. Please try again.'; }
  }
  panel.querySelector('form').addEventListener('submit',e=>{e.preventDefault();submit('signin');});
  fetch('/api/auth').then(r=>r.json()).then(data=>{if(data.session?.role==='admin'&&window.assessmentPreview?.active()){window.assessmentPreview.install();return show({username:'preview',role:'participant',mustChangePassword:false});}if(window.assessmentPreview?.active())window.assessmentPreview.exit(false);return show(data.session);}).catch(()=>{error.textContent='Connection failed. Please try again.';});
})();
