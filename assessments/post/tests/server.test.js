import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hashPassword, verifyPassword, createSession, getSession, isAdmin, validSubmission } from '../lib/server.js';

process.env.ADMIN_SESSION_SECRET = 'test-secret-that-is-at-least-32-characters';
test('passwords are salted and verified', () => {
  const hash = hashPassword('a secure test password');
  assert.notEqual(hash, hashPassword('a secure test password'));
  assert.equal(verifyPassword('a secure test password', hash), true);
  assert.equal(verifyPassword('wrong password', hash), false);
});
test('signed sessions cannot be forged or escalated', () => {
  const token = createSession('alice','participant');
  const req = {headers:{cookie:`assessment_admin=${token}`}};
  assert.equal(getSession(req).username,'alice');
  assert.equal(isAdmin(req),false);
  assert.equal(getSession({headers:{cookie:`assessment_admin=${token}x`}}),false);
  assert.equal(isAdmin({headers:{cookie:`assessment_admin=${createSession()}`}}),true);
});
test('only complete assessment responses are valid', () => {
  const item = {assessment:'pre',participantId:'alice',answers:Array(10).fill('A')};
  assert.equal(validSubmission(item),true);
  assert.equal(validSubmission({...item,answers:['A']}),false);
  assert.equal(validSubmission({...item,assessment:'unknown'}),false);
});
test('admin question content matches the participant assessments', async () => {
  const questions = JSON.parse(await readFile(new URL('../assessment-questions.json',import.meta.url),'utf8'));
  const html = await readFile(new URL('../index.html',import.meta.url),'utf8');
  const part = html.match(/const SLUG = "(pre|post)";/)?.[1];
  const match = html.match(/const DATA = (\[[^\n]*\]);/);
  assert.ok(part && match, 'missing assessment identifier or questions');
  assert.deepEqual(questions[part],JSON.parse(match[1]));
  assert.equal(questions.pre.length,10);
  assert.equal(questions.post.length,10);
});
