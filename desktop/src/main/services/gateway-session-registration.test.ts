/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { CocoGatewayClient } from './gateway-client';
import type { GatewaySessionRegistration } from './gateway-client';
import { createGatewayOutbox } from './gateway-outbox';
import gatewaySessionDetails from './gateway-session-details';

type Reply = { ok: boolean; status: number; text?: () => Promise<string> };
const ok: Reply = { ok: true, status: 201 };
const status = (code: number, detail = ''): Reply => ({
  ok: false,
  status: code,
  text: async () => detail,
});

let userData: string;
beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-outbox-'));
});
afterEach(() => fs.rmSync(userData, { recursive: true, force: true }));

function setup(
  options: {
    replies?: (Reply | Error)[];
    describeSession?: (id: string) => GatewaySessionRegistration | undefined;
    signedIn?: boolean;
    limit?: number;
  } = {},
) {
  const replies = [...(options.replies ?? [])];
  const fetchImpl = jest.fn(async () => {
    const next = replies.shift() ?? ok;
    if (next instanceof Error) throw next;
    return next;
  });
  const outbox = createGatewayOutbox(userData, { limit: options.limit });
  const client = new CocoGatewayClient({
    gatewayUrl: 'https://gateway.example',
    fetchImpl: fetchImpl as unknown as typeof fetch,
    harnessVersionProvider: () => ({}),
    outbox,
    describeSession: options.describeSession,
  });
  if (options.signedIn !== false) client.setAuthSession('token', 'user-1');
  const calls = () =>
    fetchImpl.mock.calls.map((call) => {
      const [url, init] = call as unknown as [string, { body: string }];
      return {
        path: url.replace('https://gateway.example', ''),
        body: JSON.parse(String(init.body)),
      };
    });
  return { client, fetchImpl, outbox, calls, replies };
}

describe('Gateway session registration', () => {
  it('registers an unknown session before writing its first message', async () => {
    const { client, calls } = setup();

    await client.addMessage('resumed-1', 'user', 'hello again');
    await client.addMessage('resumed-1', 'coco', 'welcome back');

    expect(calls().map((call) => call.path)).toEqual([
      '/api/storage/sessions',
      '/api/storage/messages',
      '/api/storage/messages',
    ]);
    expect(calls()[0].body).toEqual({
      _id: 'resumed-1',
      user_id: 'user-1',
      started_at: expect.any(String),
      start_trigger: 'user_message',
    });
  });

  it('does not claim a user-message start for a practice suggestion', async () => {
    const { client, calls } = setup();

    await client.addMessage('practice-1', 'user', '');
    await client.addMessage('practice-1', 'coco', 'Try this exercise');

    expect(calls()[0].body).not.toHaveProperty('start_trigger');
  });

  it('holds the first message until an in-flight session start lands', async () => {
    let finishStart: (reply: Reply) => void = () => {};
    const { client, fetchImpl, calls } = setup();
    fetchImpl.mockImplementationOnce(
      () =>
        new Promise<Reply>((resolve) => {
          finishStart = resolve;
        }),
    );

    const started = client.startSession('proactive-1', 'proactive_suggestion');
    const message = client.addMessage('proactive-1', 'coco', 'Try this');
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(calls().map((call) => call.path)).toEqual(['/api/storage/sessions']);

    finishStart(ok);
    await Promise.all([started, message]);
    expect(calls().map((call) => call.path)).toEqual([
      '/api/storage/sessions',
      '/api/storage/messages',
    ]);
  });

  it('retries a failed session start with its original trigger', async () => {
    const { client, calls } = setup({
      replies: [new TypeError('fetch failed')],
    });

    await client.startSession(
      'proactive-2',
      'proactive_suggestion',
      new Date('2026-12-01T10:00:00.000Z'),
      'Summarize this',
    );
    await client.addMessage('proactive-2', 'user', 'ok');

    expect(calls().map((call) => call.path)).toEqual([
      '/api/storage/sessions',
      '/api/storage/sessions',
      '/api/storage/messages',
    ]);
    expect(calls()[1].body).toMatchObject({
      _id: 'proactive-2',
      start_trigger: 'proactive_suggestion',
      start_message: 'Summarize this',
      started_at: '2026-12-01T10:00:00.000Z',
    });
  });

  it('registers the session and retries once when a message write is a 404', async () => {
    const { client, calls, outbox } = setup({
      replies: [ok, status(404), ok, ok],
    });

    await client.addMessage('lost-1', 'user', 'hello');

    expect(calls().map((call) => call.path)).toEqual([
      '/api/storage/sessions',
      '/api/storage/messages',
      '/api/storage/sessions',
      '/api/storage/messages',
    ]);
    expect(calls()[3].body).toEqual(calls()[1].body);
    expect(outbox.read('user-1')).toEqual([]);
  });

  it('drops other client errors without retrying or queueing', async () => {
    const { client, calls, outbox } = setup({ replies: [ok, status(422)] });

    await client.addMessage('session-1', 'user', 'hello');

    expect(calls()).toHaveLength(2);
    expect(outbox.read('user-1')).toEqual([]);
  });

  it('registers an unregistered session before ending it', async () => {
    const { client, calls } = setup();

    await client.endSession('ended-1', {
      endedAt: new Date(),
      recapCompletedAt: new Date(),
      quizSkipped: true,
      quizAnswered: false,
    });

    expect(calls().map((call) => call.path)).toEqual([
      '/api/storage/sessions',
      '/api/storage/sessions/ended-1/end',
    ]);
  });
});

describe('Gateway message outbox', () => {
  it('persists failed writes and replays them after the next sign-in', async () => {
    const first = setup({
      replies: [new TypeError('fetch failed'), new TypeError('fetch failed')],
    });
    await first.client.addMessage('offline-1', 'user', 'saved for later');
    const [queued] = first.outbox.read('user-1');
    expect(queued).toMatchObject({
      userId: 'user-1',
      session: { _id: 'offline-1', start_trigger: 'user_message' },
      message: { sid: 'offline-1', content: 'saved for later' },
    });

    // A later app run: the outbox is read back from userData.
    const second = setup({ signedIn: false });
    second.client.setAuthSession('token', 'user-1');
    await second.client.flushOutbox();

    expect(second.calls()).toEqual([
      { path: '/api/storage/sessions', body: queued.session },
      { path: '/api/storage/messages', body: queued.message },
    ]);
    expect(second.outbox.read('user-1')).toEqual([]);
  });

  it('queues writes rejected for an expired sign-in until the next sign-in', async () => {
    const { client, outbox, calls } = setup({
      replies: [status(401), status(401), status(401), status(401)],
    });
    await client.addMessage('session-1', 'user', 'typed while signed out');
    const [queued] = outbox.read('user-1');
    expect(queued.message).toMatchObject({ content: 'typed while signed out' });

    // A flush that still gets 401 keeps the entry.
    await client.flushOutbox();
    expect(outbox.read('user-1')).toHaveLength(1);

    client.setAuthSession('fresh-token', 'user-1');
    await client.flushOutbox();
    expect(outbox.read('user-1')).toEqual([]);
    expect(calls().slice(-2)).toEqual([
      { path: '/api/storage/sessions', body: queued.session },
      { path: '/api/storage/messages', body: queued.message },
    ]);
  });

  it('keeps queued writes while the Gateway still fails', async () => {
    const { client, outbox, replies } = setup({
      replies: [ok, status(503)],
    });
    await client.addMessage('session-1', 'user', 'one');
    expect(outbox.read('user-1')).toHaveLength(1);

    replies.push(status(502));
    await client.flushOutbox();
    expect(outbox.read('user-1')).toHaveLength(1);

    // A replay of a write that had landed: Mongo reports a duplicate _id.
    replies.push(status(500, '{"detail":"E11000 duplicate key error"}'));
    await client.flushOutbox();
    expect(outbox.read('user-1')).toEqual([]);
  });

  it('flushes after a later write succeeds', async () => {
    const { client, outbox } = setup({ replies: [ok, status(500)] });
    await client.addMessage('session-1', 'user', 'first');
    expect(outbox.read('user-1')).toHaveLength(1);

    await client.addMessage('session-1', 'user', 'second');
    await client.flushOutbox();
    expect(outbox.read('user-1')).toEqual([]);
  });

  it('bounds each account and keeps accounts apart', () => {
    const outbox = createGatewayOutbox(userData, { limit: 2 });
    const entry = (id: string, userId = 'user-1') => ({
      id,
      userId,
      queuedAt: Date.now(),
      session: { _id: 's' },
      message: { _id: id, sid: 's' },
    });
    outbox.add(entry('a'));
    outbox.add(entry('other', 'user-2'));
    outbox.add(entry('b'));
    outbox.add(entry('c'));

    expect(outbox.read('user-1').map((item) => item.id)).toEqual(['b', 'c']);
    expect(outbox.read('user-2').map((item) => item.id)).toEqual(['other']);
  });

  it('does not replay another account’s writes', async () => {
    const outbox = createGatewayOutbox(userData);
    outbox.add({
      id: 'm1',
      userId: 'user-2',
      queuedAt: Date.now(),
      session: { _id: 's' },
      message: { _id: 'm1', sid: 's' },
    });
    const { client, calls } = setup();

    await client.flushOutbox();

    expect(calls()).toEqual([]);
  });
});

describe('Agent 101 chapter sessions', () => {
  const chapter = {
    sessionId: 'chapter-1',
    problem: 'Chapter 2 · Context',
    createdAt: Date.parse('2026-12-01T09:00:00.000Z'),
  };

  it('registers chapter chats as Agent 101 sessions', async () => {
    const { client, calls } = setup({
      describeSession: (id) =>
        gatewaySessionDetails(id === chapter.sessionId ? chapter : undefined),
    });

    // Even if a chat turn falls back to a regular session start.
    await client.startSession('chapter-1', 'user_message');
    await client.addMessage('chapter-1', 'user', 'What can you see?');

    expect(calls()[0]).toEqual({
      path: '/api/storage/sessions',
      body: {
        _id: 'chapter-1',
        user_id: 'user-1',
        started_at: '2026-12-01T09:00:00.000Z',
        session_kind: 'agent101_chapter',
        start_message: 'Chapter 2 · Context',
      },
    });
    expect(calls()[1].path).toBe('/api/storage/messages');
  });

  it('recognizes chapter conversations by flag or legacy label only', () => {
    expect(
      gatewaySessionDetails({
        problem: 'Chapter 5 · Build your own skill',
        createdAt: 0,
      }),
    ).toMatchObject({ sessionKind: 'agent101_chapter' });
    expect(
      gatewaySessionDetails({
        problem: 'Renamed',
        createdAt: 0,
        agent101Quest: true,
      }),
    ).toMatchObject({ sessionKind: 'agent101_chapter' });
    expect(
      gatewaySessionDetails({ problem: 'General help session', createdAt: 0 }),
    ).toBeUndefined();
    expect(gatewaySessionDetails(undefined)).toBeUndefined();
  });
});

it('registers the first game once and ties its displayed suggestion and end to that ID', async () => {
  const { client, calls } = setup();
  const details = { sessionKind: 'first_game' as const, startedAt: new Date() };
  await client.ensureSessionRegistered('first', details);
  await client.ensureSessionRegistered('first', details);
  await client.addNotification({
    id: 'card', category: 'proactive_suggestion', notificationType: 'proactive-suggestion',
    message: 'Try this', sessionId: 'first', observationId: 'obs', shownAt: new Date(),
  });
  await client.endSession('first', { endedAt: new Date(), recapCompletedAt: new Date(), quizSkipped: true, quizAnswered: false });
  expect(calls()).toMatchObject([
    { path: '/api/storage/sessions', body: { _id: 'first', session_kind: 'first_game' } },
    { path: '/api/storage/notifications', body: { sid: 'first', observation_id: 'obs' } },
    { path: '/api/storage/sessions/first/end', body: { quiz_skipped: true, quiz_answered: false } },
  ]);
});
