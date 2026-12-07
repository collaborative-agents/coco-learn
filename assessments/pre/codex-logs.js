/* Helps participants find their Codex session logs and upload them as one ZIP.
   Everything runs in the browser: the chosen folder is only read locally, and only
   the sessions the participant ticks are zipped and uploaded. */
(() => {
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  async function deflate(data) {
    if (typeof CompressionStream === 'undefined') return null;
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  }
  const dos = d => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });
  /* entries: [{name, data: Uint8Array, time: Date}] -> Blob (a standard ZIP, deflate when it helps) */
  async function buildZip(entries) {
    const parts = [], central = [], enc = new TextEncoder(); let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name), crc = crc32(e.data), comp = await deflate(e.data);
      const method = comp && comp.byteLength < e.data.byteLength ? 8 : 0, body = method ? comp : e.data, d = dos(e.time);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
      lh.setUint16(10, d.time, true); lh.setUint16(12, d.date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, body.byteLength, true); lh.setUint32(22, e.data.byteLength, true); lh.setUint16(26, name.byteLength, true);
      parts.push(lh.buffer, name, body);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
      ch.setUint16(12, d.time, true); ch.setUint16(14, d.date, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, body.byteLength, true); ch.setUint32(24, e.data.byteLength, true); ch.setUint16(28, name.byteLength, true); ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);
      offset += 30 + name.byteLength + body.byteLength;
    }
    const size = central.reduce((n, p) => n + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }
  const fmt = n => n >= 1024 ** 2 ? (n / 1024 ** 2).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const isSession = f => /(^|\/)rollout-[^/]*\.jsonl$/.test(f.webkitRelativePath || f.name);
  /* Best-effort one-line description of a session: its folder and first thing the user typed. */
  async function describe(file) {
    try {
      const lines = (await file.slice(0, 400000).text()).split('\n').slice(0, -1);
      let cwd = '', first = '';
      for (const line of lines) {
        let d; try { d = JSON.parse(line); } catch { continue; }
        const p = d.payload || {};
        if (d.type === 'session_meta' && p.cwd) cwd = p.cwd.split(/[\\/]/).filter(Boolean).pop() || '';
        if (!first && d.type === 'response_item' && p.role === 'user') {
          const text = (p.content || []).map(c => c.text || '').join(' ').trim();
          if (text && !text.startsWith('<')) first = text.replace(/\s+/g, ' ').slice(0, 70);
        }
        if (cwd && first) break;
      }
      return [cwd && `in “${cwd}”`, first && `“${first}${first.length >= 70 ? '…' : ''}”`].filter(Boolean).join(' · ');
    } catch { return ''; }
  }

  window.codexLogs = { buildZip, crc32 };
  window.createCodexLogPicker = ({ create, button, startedAt, api, onUploaded }) => {
    const root = create('section', 'codex-picker');
    root.append(create('h2', null, 'Codex interaction log'));
    root.append(create('p', null, 'Codex saves every session on your computer. Pick the session files you used for this task, and we will package and upload them for you.'));
    const win = /win/i.test(navigator.platform || navigator.userAgent || '');
    const path = win ? '%USERPROFILE%\\.codex\\sessions' : '~/.codex/sessions';
    const how = create('ol');
    const step2 = create('li'); step2.append(document.createTextNode('In the window that opens, '), create('strong', null, win ? 'click the address bar and paste the path below' : 'press Cmd + Shift + G and paste the path below'), document.createTextNode(', then press Enter. Codex keeps sessions in folders by date (year, month, day): open the folder for the day you did the task.'));
    const pathRow = create('p', 'codex-path'); const code = create('code', null, path);
    const copy = button('Copy path', () => { const done = () => { copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy path', 1800); }; try { navigator.clipboard.writeText(path).then(done, () => {}); } catch {} });
    copy.className = 'account-secondary'; pathRow.append(code, copy); step2.append(pathRow);
    how.append(create('li', null, 'Select “Choose Codex session files” below.'), step2, create('li', null, 'Select the rollout-….jsonl file(s) from your task (hold Cmd or Ctrl to select several), then press Open. If you worked on more than one day, repeat from step 1 and the files will be added to the list. Nothing is sent until you press “Upload selected sessions” on this page.'));
    root.append(how);
    const fileInput = create('input'); fileInput.type = 'file'; fileInput.hidden = true; fileInput.multiple = true; fileInput.accept = '.jsonl';
    const pickFiles = button('Choose Codex session files', () => fileInput.click());
    const input = create('input'); input.type = 'file'; input.hidden = true; input.multiple = true; input.setAttribute('webkitdirectory', '');
    const pick = button('Or choose the whole sessions folder', () => input.click()); pick.className = 'account-secondary';
    const list = create('div', 'codex-list'), msg = create('p', 'flow-help'), error = create('p', 'flow-error');
    msg.setAttribute('role', 'status'); error.setAttribute('role', 'alert');
    const progress = create('progress', 'recording-progress'); progress.max = 100; progress.hidden = true;
    const upload = button('Upload selected sessions', () => run()); upload.hidden = true;
    root.append(pickFiles, fileInput, pick, input, list, upload, progress, msg, error);

    const rows = [], picked = new Map(), ticked = new Map();
    const started = startedAt ? new Date(startedAt).getTime() : 0;
    const keyOf = f => `${f.name}|${f.size}|${f.lastModified}`;
    const refresh = () => { const chosen = rows.filter(r => r.box.checked); upload.disabled = !chosen.length; upload.textContent = chosen.length ? `Upload selected sessions (${chosen.length}, ${fmt(chosen.reduce((n, r) => n + r.file.size, 0))})` : 'Upload selected sessions'; };
    const render = () => {
      list.textContent = ''; rows.length = 0;
      const all = [...picked.values()].sort((a, b) => b.lastModified - a.lastModified);
      const recent = all.filter(f => f.lastModified >= started - 30 * 60 * 1000), others = all.filter(f => !recent.includes(f));
      const add = (f, parent) => {
        const k = keyOf(f), label = create('label', 'codex-row'), box = create('input'); box.type = 'checkbox';
        box.checked = ticked.has(k) ? ticked.get(k) : recent.includes(f); ticked.set(k, box.checked);
        box.addEventListener('change', () => { ticked.set(k, box.checked); refresh(); });
        const text = create('span'); text.textContent = `${new Date(f.lastModified).toLocaleString()} · ${fmt(f.size)}`;
        const detail = create('small'); label.append(box, text, detail); parent.append(label); rows.push({ file: f, box });
        describe(f).then(d => { detail.textContent = d; });
      };
      list.append(create('p', 'flow-help', recent.length ? 'Sessions active since you started the task are ticked. Untick anything that was not part of this task.' : 'No sessions were active since you started the task. Tick the ones you used.'));
      for (const f of recent) add(f, list);
      if (others.length) { const d = create('details'); if (!recent.length) d.open = true; d.append(create('summary', null, `Other sessions (${others.length})`)); list.append(d); for (const f of others.slice(0, 60)) add(f, d); }
      upload.hidden = !picked.size; refresh();
    };
    const onPick = inp => {
      error.textContent = ''; msg.textContent = '';
      const found = [...inp.files].filter(isSession);
      if (!found.length) { error.textContent = 'No Codex sessions were found. Pick the rollout-….jsonl files, or the “sessions” folder inside “.codex”.'; return; }
      for (const f of found) picked.set(keyOf(f), f);
      inp.value = ''; render();
    };
    input.addEventListener('change', () => onPick(input)); fileInput.addEventListener('change', () => onPick(fileInput));

    async function run() {
      const chosen = rows.filter(r => r.box.checked).map(r => r.file); if (!chosen.length) return;
      error.textContent = ''; pick.disabled = pickFiles.disabled = upload.disabled = true; progress.hidden = false; progress.value = 0;
      const guard = e => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', guard);
      try {
        const entries = []; let i = 0;
        for (const f of chosen) { msg.textContent = `Packaging ${++i} of ${chosen.length}…`; entries.push({ name: 'sessions/' + (f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(-4).join('/') : f.name), data: new Uint8Array(await f.arrayBuffer()), time: new Date(f.lastModified) }); }
        entries.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify({ taskStartedAt: startedAt || null, packagedAt: new Date().toISOString(), sessions: chosen.map(f => ({ file: f.name, lastModified: new Date(f.lastModified).toISOString(), size: f.size })) }, null, 2)), time: new Date() });
        const zip = await window.codexLogs.buildZip(entries);
        msg.textContent = 'Preparing upload…';
        const s = await api({ action: 'log_start', size: zip.size });
        await new Promise((resolve, reject) => {
          const x = new XMLHttpRequest(); x.open('PUT', s.uploadUrl); x.setRequestHeader('Content-Type', s.contentType);
          x.upload.onprogress = ev => { if (ev.lengthComputable) { progress.value = ev.loaded / ev.total * 100; msg.textContent = `Uploading… ${Math.floor(ev.loaded / ev.total * 100)}% (${fmt(ev.loaded)} of ${fmt(ev.total)})`; } };
          x.onload = () => x.status >= 200 && x.status < 300 ? resolve() : reject(Error('The upload was rejected. Please try again.'));
          x.onerror = () => reject(Error('The connection was interrupted. Check your network and try again.'));
          x.send(zip);
        });
        msg.textContent = 'Finishing…';
        await api({ action: 'log_complete', objectName: s.objectName });
        msg.textContent = `Uploaded ${chosen.length} Codex session${chosen.length === 1 ? '' : 's'}.`; progress.hidden = true;
        await onUploaded();
      } catch (err) { error.textContent = err.message || 'Upload failed. Please try again.'; msg.textContent = ''; progress.hidden = true; }
      finally { window.removeEventListener('beforeunload', guard); pick.disabled = pickFiles.disabled = false; refresh(); }
    }
    /* Called when the participant says they did not use AI: no log is needed, so the helper is switched off. */
    root.setSkipped = skipped => { pick.disabled = pickFiles.disabled = upload.disabled = copy.disabled = skipped; list.style.opacity = skipped ? '.45' : ''; if (!skipped) refresh(); };
    return root;
  };
})();
