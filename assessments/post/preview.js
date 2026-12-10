/* Admin-only preview of the participant experience. Nothing is saved: the
   participant API is answered in the browser and progress lives in
   sessionStorage, so the admin can run the whole flow and start it again. */
(() => {
  const FLAG = 'assessment-preview', STATE = 'assessment-preview-state';
  const read = () => { try { return JSON.parse(sessionStorage.getItem(STATE)) || {}; } catch { return {}; } };
  const write = s => sessionStorage.setItem(STATE, JSON.stringify(s));
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const path = input => { try { return new URL(typeof input === 'string' ? input : input.url, location.href).pathname; } catch { return ''; } };
  const body = init => { try { return JSON.parse(init?.body || '{}'); } catch { return {}; } };

  function api(url, init) {
    const s = read(), b = body(init), save = change => write({ ...read(), ...change });
    switch (url) {
      case '/api/task': {
        if (b.action === 'start' && !s.task) save({ task: { startedAt: new Date().toISOString(), endedAt: null } });
        if (b.action === 'finish' && s.task && !s.task.endedAt) save({ task: { ...s.task, endedAt: new Date().toISOString() } });
        if (b.action === 'finish' && !s.task) return json({ ok: false, error: 'Start the task first.' }, 409);
        return json({ ok: true, task: read().task || null });
      }
      case '/api/questionnaire':
        if (b.action === 'efficacy_submit') save({ efficacy: true });
        if (b.action === 'efficacy_status' || b.action === 'efficacy_submit') return json({ ok: true, efficacyCompleted: !!read().efficacy });
        if (b.action === 'submit') save({ questionnaire: true });
        return json({ ok: true, mcqCompleted: !!read().mcq, questionnaireCompleted: !!read().questionnaire });
      case '/api/submit': save({ mcq: true }); return json({ ok: true });
      case '/api/submission-files': {
        if (b.action === 'upload') save({ files: { ...s.files, [b.kind === 'outcome' ? 'outcome' : 'log']: b.filename }, noAi: b.kind === 'interaction_log' ? false : s.noAi });
        if (b.action === 'log_complete') save({ files: { ...s.files, log: 'codex-logs.zip' }, noAi: false });
        if (b.action === 'no_ai') save({ noAi: true });
        if (b.action === 'log_start') return json({ ok: true, uploadUrl: '/__preview/upload', objectName: 'preview', contentType: 'application/zip' });
        const f = read();
        return json({ ok: true, outcome: f.files?.outcome || null, interactionLog: f.noAi ? null : f.files?.log || null, noAi: !!f.noAi, complete: !!f.files?.outcome && (!!f.files?.log || !!f.noAi) });
      }
      case '/api/recording':
        return json({ ok: true, complete: true, recordings: [{ filename: 'preview-recording.webm', size: 1.5 * 1024 ** 2 }] });
      case '/api/auth':
        if (b.action === 'logout') { exit(false); return json({ ok: true }); }
        return null;
      default: return null;
    }
  }

  class FakeXhr {
    constructor() { this.upload = {}; this.status = 0; }
    open(method, url) { this.url = url; }
    setRequestHeader() {}
    send(data) {
      const total = data?.size || data?.byteLength || 1;
      setTimeout(() => { this.upload.onprogress?.({ lengthComputable: true, loaded: total, total }); this.status = 200; this.onload?.(); }, 300);
    }
  }

  function exit(reload = true) { sessionStorage.removeItem(FLAG); sessionStorage.removeItem(STATE); if (reload) location.reload(); }

  function install() {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (new URL(typeof input === 'string' ? input : input.url, location.href).origin === location.origin) {
        const r = api(path(input), init); if (r) return Promise.resolve(r);
      }
      return real(input, init);
    };
    const RealXhr = window.XMLHttpRequest;
    window.XMLHttpRequest = FakeXhr; // only the Codex log upload uses XHR on these pages
    /* Screen sharing is offered for real so the picker can be tried, but nothing is recorded. */
    let ready = false;
    window.screenRecorder = {
      setup() {}, isReady: () => ready, isManual: () => false, require() {}, async finish() {},
      controls(onReady, label = 'Start screen recording') {
        const box = document.createElement('div'); box.className = 'guard-controls';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'account-primary'; button.textContent = `${label} (preview: nothing is recorded)`;
        const note = document.createElement('p'); note.className = 'flow-error'; note.setAttribute('role', 'alert');
        button.onclick = async () => {
          try { const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false, monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude' }); stream.getTracks().forEach(t => t.stop()); } catch {}
          ready = true; onReady();
        };
        box.append(button, note); return box;
      }
    };
    const banner = document.createElement('div'); banner.className = 'preview-banner'; banner.setAttribute('role', 'status');
    const text = document.createElement('strong'); text.textContent = 'PREVIEW — nothing is saved';
    const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Start over'; reset.onclick = () => { sessionStorage.removeItem(STATE); location.reload(); };
    const leave = document.createElement('button'); leave.type = 'button'; leave.textContent = 'Back to admin'; leave.onclick = () => exit();
    banner.append(text, reset, leave); document.body.append(banner);
    document.body.classList.add('previewing');
  }

  window.assessmentPreview = { active: () => sessionStorage.getItem(FLAG) === '1', start() { sessionStorage.removeItem(STATE); sessionStorage.setItem(FLAG, '1'); location.reload(); }, install, exit };
})();
