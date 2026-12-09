import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function setup() {
  const store = new Map();
  const real = async () => new Response('{"real":true}');
  const created = [];
  const el = () => ({ append(...n) { created.push(...n); }, classList: { add() {} }, setAttribute() {}, set onclick(f) {} });
  globalThis.window = { fetch: real, XMLHttpRequest: class {} };
  globalThis.sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  globalThis.location = { href: 'https://example.test/', origin: 'https://example.test', reload() {} };
  globalThis.document = { createElement: el, body: el() };
  new Function(fs.readFileSync(new URL('../preview.js', import.meta.url), 'utf8'))();
  return window;
}
const call = (w, url, body) => w.fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());

test('preview answers the participant API in the browser and can start over', async () => {
  const w = setup();
  assert.equal(w.assessmentPreview.active(), false);
  w.assessmentPreview.start();
  assert.equal(w.assessmentPreview.active(), true);
  w.assessmentPreview.install();
  assert.equal((await call(w, '/api/task', { action: 'status' })).task, null);
  assert.ok((await call(w, '/api/task', { action: 'start' })).task.startedAt);
  assert.ok((await call(w, '/api/task', { action: 'finish' })).task.endedAt);
  let files = await call(w, '/api/submission-files', { action: 'upload', kind: 'outcome', filename: 'a.pdf' });
  assert.equal(files.complete, false);
  files = await call(w, '/api/submission-files', { action: 'no_ai' });
  assert.equal(files.complete, true);
  assert.equal((await call(w, '/api/questionnaire', { action: 'status' })).mcqCompleted, false);
  await call(w, '/api/submit', {});
  assert.equal((await call(w, '/api/questionnaire', { action: 'status' })).mcqCompleted, true);
  assert.equal((await call(w, '/api/submission-files', { action: 'log_start' })).uploadUrl, '/__preview/upload');
  assert.deepEqual(await (await w.fetch('/handout.json')).json(), { real: true });
  assert.equal((await call(w, '/api/auth', { action: 'logout' })).ok, true);
  assert.equal(w.assessmentPreview.active(), false);
});
