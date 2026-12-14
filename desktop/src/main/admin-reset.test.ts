import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resetAdmin } from './admin-reset';

let root: string;
const file = (name: string) => path.join(root, name);
const put = (name: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(value));
};
const read = (name: string) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const hash = (name: string) => createHash('sha256').update(name).digest('hex');
const context = () => ({
  root,
  currentAdmin: jest.fn((): string | null => 'alice'),
  busy: jest.fn(() => false),
  gateway: {
    requestJson: jest.fn(
      async (route: string): Promise<Record<string, unknown>> => {
        if (route === '/api/study/me')
          return { user_id: 'alice', role: 'admin' };
        if (route === '/api/auth/logout') return { success: true };
        if (route === '/api/study/admin/reset-my-progress')
          return { success: true, user_id: 'alice', session_ids: ['online'] };
        throw Error('Unexpected request');
      },
    ),
  },
  confirm: jest.fn(async () => true),
  clearCaches: jest.fn(async () => {}),
  finish: jest.fn(),
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-reset-'));
  put('coco-profile.json', {
    participantId: 'alice',
    onboardingComplete: true,
  });
  for (const name of ['alice', 'bob']) {
    put(`learning-introduction-${name}.json`, {
      participantId: name,
      step: 'complete',
    });
    put(`getting-started-${name}.json`, { participantId: name });
    put(`runner-tutorial/${name}/state.json`, {
      user: name,
      sessionId: name,
      workspaceDirectory: file('workspace'),
    });
    put(`tool-chapter/${hash(name)}.json`, { completedAt: 123 });
    put(`design-workshops/${hash(name)}/joined`, true);
  }
  put('workspace/project.json', { keep: true });
  put('pre-assessments.json', { version: 1, users: { alice: {}, bob: {} } });
  put(
    'chat-conversations.json',
    ['online', 'alice', 'bob', 'unknown'].map((sessionId) => ({ sessionId })),
  );
});
afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

it('replays the profile and game on the next login while preserving saved work and chats', async () => {
  const c = context();
  await resetAdmin('replay', c);
  expect(c.confirm).toHaveBeenCalledWith('replay', 'alice');
  expect(c.clearCaches).toHaveBeenCalledTimes(1);
  expect(c.gateway.requestJson.mock.calls.map((call) => call[0])).toEqual([
    '/api/study/me',
    '/api/auth/logout',
  ]);
  for (const name of [
    'coco-profile.json',
    'learning-introduction-alice.json',
    'getting-started-alice.json',
    'runner-tutorial/alice',
  ])
    expect(fs.existsSync(file(name))).toBe(false);
  expect(read('chat-conversations.json')).toHaveLength(4);
  expect(read('pre-assessments.json').users.alice).toBeDefined();
  expect(read(`tool-chapter/${hash('alice')}.json`).completedAt).toBe(123);
  expect(read('runner-tutorial/bob/state.json').user).toBe('bob');
  expect(read('workspace/project.json').keep).toBe(true);
  expect(c.finish).toHaveBeenCalledTimes(1);
});

it('deletes only attributable account progress after cloud confirmation', async () => {
  const c = context();
  put('coco-profile.json', { participantId: 'bob' });
  put('learning-recaps.json', [{ userId: 'alice' }, { userId: 'bob' }]);
  put('training-reflections/alice/day-1.json', { user_id: 'alice' });
  put('training-reflections/alice/day-2.json', { user_id: 'bob' });
  put('training-screenshots/alice/day-1.png', 'shot');
  await resetAdmin('delete-progress', c);
  expect(c.gateway.requestJson).toHaveBeenCalledWith(
    '/api/study/admin/reset-my-progress',
    'POST',
    { confirm: 'DELETE MY PROGRESS' },
    60000,
  );
  expect(read('coco-profile.json').participantId).toBe('bob');
  expect(read('pre-assessments.json').users).toEqual({ bob: {} });
  expect(read('learning-recaps.json')).toEqual([{ userId: 'bob' }]);
  expect(read('chat-conversations.json')).toEqual([
    { sessionId: 'bob' },
    { sessionId: 'unknown' },
  ]);
  expect(fs.existsSync(file(`design-workshops/${hash('alice')}`))).toBe(false);
  expect(fs.existsSync(file('training-screenshots/alice/day-1.png'))).toBe(
    false,
  );
  expect(read('training-reflections/alice/day-2.json').user_id).toBe('bob');
  expect(read(`design-workshops/${hash('bob')}/joined`)).toBe(true);
  expect(read('workspace/project.json').keep).toBe(true);
  expect(c.finish).toHaveBeenCalledWith(undefined);
});

it.each([
  'cancel',
  'unauthorized',
  'busy',
  'changed',
  'invalid',
  'other-user',
  'participant',
  'missing-patch',
  'bad-response',
  'symlink',
])('leaves progress intact on %s', async (reason) => {
  const c = context();
  if (reason === 'cancel') c.confirm.mockResolvedValue(false);
  if (reason === 'unauthorized') c.currentAdmin.mockReturnValue(null);
  if (reason === 'busy') c.busy.mockReturnValue(true);
  if (reason === 'changed')
    c.currentAdmin
      .mockReturnValueOnce('alice')
      .mockReturnValueOnce('alice')
      .mockReturnValue('bob');
  if (reason === 'participant')
    c.gateway.requestJson.mockResolvedValueOnce({
      user_id: 'alice',
      role: 'participant',
    });
  if (reason === 'other-user')
    c.gateway.requestJson.mockResolvedValueOnce({
      user_id: 'bob',
      role: 'admin',
    });
  if (reason === 'missing-patch' || reason === 'bad-response') {
    c.gateway.requestJson.mockResolvedValueOnce({
      user_id: 'alice',
      role: 'super_admin',
    });
    if (reason === 'missing-patch')
      c.gateway.requestJson.mockRejectedValueOnce({ status: 404 });
    else
      c.gateway.requestJson.mockResolvedValueOnce({
        success: true,
        user_id: 'bob',
      });
  }
  if (reason === 'symlink')
    fs.symlinkSync(file('workspace'), file('workflow-chapter'), 'dir');
  const result = resetAdmin(
    reason === 'invalid' ? 'all' : 'delete-progress',
    c,
  );
  if (reason === 'cancel') await result;
  else await expect(result).rejects.toThrow();
  expect(c.finish).not.toHaveBeenCalled();
  expect(read('coco-profile.json').onboardingComplete).toBe(true);
  expect(read('learning-introduction-alice.json').step).toBe('complete');
  expect(read('workspace/project.json').keep).toBe(true);
  expect(c.gateway.requestJson).not.toHaveBeenCalledWith(
    '/api/auth/logout',
    'POST',
  );
});

it('warns about failed cloud logout while completing local sign-out', async () => {
  const c = context();
  c.gateway.requestJson
    .mockResolvedValueOnce({ user_id: 'alice', role: 'admin' })
    .mockRejectedValueOnce(Error('Offline'));
  await resetAdmin('replay', c);
  expect(c.finish).toHaveBeenCalledWith(
    expect.stringContaining('could not confirm cloud sign-out'),
  );
});

it('uses the original sign-in name locally and the normalized study ID for submissions', async () => {
  const c = context();
  c.currentAdmin.mockReturnValue('Alice');
  put('coco-profile.json', { participantId: 'Alice' });
  put('runner-tutorial/Alice/state.json', { user: 'Alice' });
  put('training-reflections/alice/day-1.json', { user_id: 'alice' });
  await resetAdmin('delete-progress', c);
  expect(c.finish).toHaveBeenCalledWith(undefined);
  expect(fs.existsSync(file('runner-tutorial/Alice'))).toBe(false);
  expect(fs.existsSync(file('training-reflections/alice/day-1.json'))).toBe(
    false,
  );
});
