/* In-browser screen recording and the "you left this window" reminder.
   The recording is sent to Cloud Storage in pieces while it is being made, so a
   long task does not pile up in memory and a closed tab loses only the last piece. */
(() => {
  const CHUNK = 1024 * 1024; // Cloud Storage requires multiples of 256 KiB.

  /* One resumable upload of unknown total length. */
  function createUploader({ url, offset = 0, fetcher, onProgress = () => {} }) {
    let buffer = new Blob([]), chain = Promise.resolve(), done = false;
    const persisted = (res, fallback) => { const m = /bytes=0-(\d+)/.exec(res.headers?.get?.('Range') || ''); return m ? Number(m[1]) + 1 : fallback; };
    const put = (range, body) => fetcher(url, { method: 'PUT', headers: { 'Content-Range': range }, body });
    async function send(size, total) {
      const part = buffer.slice(0, size);
      const range = size ? `bytes ${offset}-${offset + size - 1}/${total ?? '*'}` : `bytes */${total}`;
      const res = await put(range, size ? part : undefined);
      if (res.status !== 200 && res.status !== 201 && res.status !== 308) throw Error('The recording upload was interrupted.');
      const next = res.status === 308 ? persisted(res, offset + size) : offset + size;
      if (res.status === 308 && total !== undefined && next >= total) throw Error('The recording upload was not finished.');
      buffer = buffer.slice(next - offset); offset = next; done = res.status !== 308;
      onProgress(offset);
    }
    async function flush() { while (!done && buffer.size >= CHUNK) await send(Math.min(8, Math.floor(buffer.size / CHUNK)) * CHUNK); }
    const queue = work => { const result = chain.then(work); chain = result.catch(() => {}); return result; };
    return {
      add(blob) { buffer = new Blob([buffer, blob]); return queue(flush).catch(() => {}); },
      finish() { return queue(async () => { for (let tries = 0; !done; tries++) { try { await send(buffer.size, offset + buffer.size); } catch (e) { if (tries >= 3) throw e; } } return offset; }); },
      get offset() { return offset; }
    };
  }

  /* Closes an upload left open by a reload or a closed tab, keeping what had arrived. */
  async function closeInterrupted({ url, offset }, fetcher) {
    const ask = await fetcher(url, { method: 'PUT', headers: { 'Content-Range': 'bytes */*' } });
    if (ask.status === 200 || ask.status === 201) return offset;
    if (ask.status !== 308) return 0;
    const m = /bytes=0-(\d+)/.exec(ask.headers?.get?.('Range') || '');
    const size = m ? Number(m[1]) + 1 : offset;
    if (!size) return 0;
    const res = await fetcher(url, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` } });
    if (res.status !== 200 && res.status !== 201) throw Error('The earlier recording could not be saved.');
    return size;
  }

  window.sessionGuardParts = { createUploader, closeInterrupted, CHUNK };
  if (typeof document === 'undefined' || !document.body) return;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const modal = (title, ...nodes) => {
    const dialog = el('dialog', 'guard-dialog'); dialog.append(el('h2', null, title), ...nodes);
    dialog.addEventListener('cancel', e => e.preventDefault());
    document.body.append(dialog); dialog.showModal();
    return { dialog, close: () => { dialog.close(); dialog.remove(); } };
  };

  let assessment = '', storeKey = '', required = false, current = null, starting = false, prompt = null;
  const listeners = new Set();
  const indicator = el('div', 'guard-recording', '● Recording screen'); indicator.hidden = true; document.body.append(indicator);
  const load = () => { try { return JSON.parse(localStorage.getItem(storeKey)) || {}; } catch { return {}; } };
  const save = change => { const state = { ...load(), ...change }; try { localStorage.setItem(storeKey, JSON.stringify(state)); } catch {} };
  const forget = objectName => save({ open: (load().open || []).filter(s => s.objectName !== objectName) });
  const remember = segment => save({ open: [...(load().open || []).filter(s => s.objectName !== segment.objectName), segment] });
  const api = async body => { const r = await fetch('/api/recording', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assessment, ...body }) }); const d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) throw Error(d.error || 'Could not start the recording.'); return d; };
  const supported = () => !!(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder);
  const manual = () => !!load().manual;
  const unload = e => { e.preventDefault(); e.returnValue = ''; };
  const changed = () => { indicator.hidden = !current; for (const f of listeners) f(); };

  async function start() {
    if (current || starting) return;
    if (!supported()) throw Error('This browser cannot record the screen. Use Chrome or Edge on a computer.');
    starting = true;
    let stream;
    try {
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor', frameRate: { ideal: 8, max: 10 }, width: { max: 1920 } }, audio: false, monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude' }); }
      catch { throw Error('Screen sharing was not allowed. Select the button again and share your entire screen. On a Mac, you may first need to allow your browser under System Settings → Privacy & Security → Screen & System Audio Recording.'); }
      const track = stream.getVideoTracks()[0];
      const surface = track.getSettings?.().displaySurface;
      if (surface && surface !== 'monitor') throw Error('Please share your entire screen, not a single window or tab, so that your work in Codex is recorded.');
      const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
      const s = await api({ action: 'live_start', contentType: type.split(';')[0] });
      const segment = { url: s.uploadUrl, objectName: s.objectName, offset: 0 };
      remember(segment);
      const uploader = createUploader({ url: s.uploadUrl, fetcher: (u, o) => fetch(u, o), onProgress: offset => remember({ ...segment, offset }) });
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 800000 });
      let stopped;
      const finished = new Promise(resolve => { stopped = resolve; });
      recorder.ondataavailable = e => { if (e.data.size) uploader.add(e.data); };
      recorder.onstop = () => stopped();
      const run = { recorder, stream, finished, uploader, objectName: s.objectName, closing: null };
      run.close = () => run.closing ||= (async () => {
        if (recorder.state !== 'inactive') recorder.stop();
        stream.getTracks().forEach(t => t.stop());
        await finished;
        const size = await uploader.finish();
        if (size) await api({ action: 'live_complete', objectName: run.objectName, size });
        forget(run.objectName);
      })();
      track.addEventListener('ended', () => {
        if (current !== run) return;
        current = null; window.removeEventListener('beforeunload', unload);
        run.close().catch(() => {}); changed(); remind();
      });
      recorder.start(4000);
      current = run; save({ manual: false }); window.addEventListener('beforeunload', unload);
      changed();
    } catch (e) { stream?.getTracks().forEach(t => t.stop()); throw e; }
    finally { starting = false; }
  }

  /* Button, error text and, only after a failure, the way out for a computer that cannot record here. */
  function controls(onReady, label = 'Start screen recording') {
    const box = el('div', 'guard-controls');
    const button = el('button', 'account-primary', label); button.type = 'button';
    const error = el('p', 'flow-error'); error.setAttribute('role', 'alert');
    const other = el('button', 'guard-link', 'Recording still not working? Use your own screen recorder and upload the video at the end.'); other.type = 'button'; other.hidden = true;
    button.onclick = async () => {
      button.disabled = true; error.textContent = '';
      try { await start(); onReady(); } catch (e) { error.textContent = e.message; other.hidden = false; button.disabled = false; }
    };
    other.onclick = () => { if (!window.confirm('Start your own screen recorder now and keep it running. You will have to upload the video at the end. Continue?')) return; save({ manual: true }); changed(); onReady(); };
    box.append(button, error, other);
    return box;
  }
  /* Blocks the page whenever a recording is required and none is running (reload, "Stop sharing"). */
  function remind() {
    if (!required || current || manual() || prompt) return;
    prompt = modal('Screen recording is off', el('p', null, 'Please turn it on again to continue. When your browser asks, choose your entire screen.'));
    prompt.dialog.append(controls(() => { prompt.close(); prompt = null; }, 'Resume screen recording'));
  }

  window.screenRecorder = {
    setup(options) { assessment = options.assessment; storeKey = `coco-recording:${options.assessment}:${options.username}`; },
    isReady: () => !!current || manual(),
    isManual: manual,
    controls,
    require() { required = true; remind(); },
    /* Stops recording and finishes every upload, including ones interrupted earlier. */
    async finish() {
      required = false; if (prompt) { prompt.close(); prompt = null; }
      const run = current; current = null; window.removeEventListener('beforeunload', unload); changed();
      if (run) await run.close();
      for (const segment of load().open || []) {
        const size = await closeInterrupted(segment, (u, o) => fetch(u, o));
        if (size) await api({ action: 'live_complete', objectName: segment.objectName, size });
        forget(segment.objectName);
      }
    }
  };

  /* Reminder shown when the participant switches to another tab or app during the questions. */
  let watching = false, away = false, notice = null;
  const left = () => { if (watching && !prompt) away = true; };
  const back = () => {
    if (!watching || !away || notice || document.visibilityState !== 'visible') return;
    away = false;
    const ok = el('button', 'account-primary', 'Return to the questions'); ok.type = 'button';
    notice = modal('Please stay in this window', el('p', null, 'You switched to another tab or app. Answer without referring to any files, notes, websites, AI tools, or other resources.'), ok);
    ok.onclick = () => { notice.close(); notice = null; };
  };
  window.addEventListener('blur', left);
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') left(); else back(); });
  window.focusGuard = {
    start() { watching = true; away = false; },
    stop() { watching = false; away = false; if (notice) { notice.close(); notice = null; } }
  };
})();
