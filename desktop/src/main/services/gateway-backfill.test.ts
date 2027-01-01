/** @jest-environment node */
/* eslint-disable no-underscore-dangle -- Gateway documents are keyed by _id */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { StoredConversation } from '../conversation-store';
import backfillGatewayConversations from './gateway-backfill';
import { CocoGatewayClient } from './gateway-client';
import { createGatewayOutbox } from './gateway-outbox';

type Body = Record<string, any>;
const BASE = 'https://gateway.example';
const T0 = Date.parse('2026-11-01T09:00:00.000Z');

/** An in-memory Gateway with the session status endpoint. */
function fakeGateway(options: { statusEndpoint?: boolean } = {}) {
  const sessions = new Map<string, Body>();
  const messages = new Map<string, Body>();
  const state = { statusEndpoint: options.statusEndpoint !== false };
  const failMessages = new Set<string>();
  const reply = (status: number, body: Body = {}) => ({
    ok: status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const fetchImpl = jest.fn(
    async (url: string, init: { method: string; body?: string }) => {
      const route = url.replace(BASE, '');
      const body = init.body ? JSON.parse(init.body) : {};
      const status = route.match(/^\/api\/storage\/sessions\/(.+)\/status$/);
      if (init.method === 'GET' && status) {
        if (!state.statusEndpoint) return reply(404, { detail: 'Not Found' });
        const sid = decodeURIComponent(status[1]);
        return reply(200, {
          exists: sessions.has(sid),
          message_count: [...messages.values()].filter((m) => m.sid === sid)
            .length,
        });
      }
      if (route === '/api/storage/sessions') {
        if (!sessions.has(body._id)) sessions.set(body._id, body);
        return reply(201);
      }
      if (route === '/api/storage/messages') {
        if (!sessions.has(body.sid)) return reply(404);
        if (failMessages.has(body._id)) return reply(503);
        if (!messages.has(body._id)) messages.set(body._id, body);
        return reply(201);
      }
      return reply(404);
    },
  );
  const requests = (method: string, pattern: RegExp) =>
    fetchImpl.mock.calls.filter(
      ([url, init]) =>
        init.method === method && pattern.test(url.replace(BASE, '')),
    );
  const stored = (sid: string) =>
    [...messages.values()].filter((m) => m.sid === sid);
  return {
    fetchImpl,
    sessions,
    messages,
    state,
    failMessages,
    requests,
    stored,
  };
}

let userData: string;
beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-backfill-'));
});
afterEach(() => fs.rmSync(userData, { recursive: true, force: true }));

function setup(conversations: StoredConversation[], gateway = fakeGateway()) {
  const outbox = createGatewayOutbox(userData);
  const client = new CocoGatewayClient({
    gatewayUrl: BASE,
    fetchImpl: gateway.fetchImpl as unknown as typeof fetch,
    harnessVersionProvider: () => ({}),
    outbox,
  });
  client.setAuthSession('token', 'user-1');
  const logger = { info: jest.fn(), warn: jest.fn() };
  const run = () =>
    backfillGatewayConversations({
      gateway: client,
      userDataPath: userData,
      userId: 'user-1',
      currentUser: () => 'user-1',
      conversations: () => conversations,
      logger,
    });
  return { gateway, client, outbox, run, logger };
}

const conversation = (
  sessionId: string,
  messages: StoredConversation['messages'],
  problem = 'General help session',
): StoredConversation => ({
  sessionId,
  problem,
  createdAt: T0,
  updatedAt: T0 + 60_000,
  messages,
});

const chat = (sessionId: string) =>
  conversation(sessionId, [
    { role: 'user', text: 'How do I prompt?', id: 'u1', ts: T0 + 1000 },
    { role: 'tutor', text: 'Start with the goal.', id: 't1', ts: T0 + 2000 },
  ]);

it('uploads only conversations the Gateway has no messages for', async () => {
  const gateway = fakeGateway();
  gateway.sessions.set('reached', { _id: 'reached' });
  gateway.messages.set('live-1', { _id: 'live-1', sid: 'reached' });
  gateway.sessions.set('registered-empty', { _id: 'registered-empty' });
  const { run } = setup(
    [chat('reached'), chat('registered-empty'), chat('lost')],
    gateway,
  );

  await expect(run()).resolves.toBe('done');

  expect(gateway.stored('reached')).toEqual([
    { _id: 'live-1', sid: 'reached' },
  ]);
  expect(
    gateway
      .requests('POST', /./)
      .filter(([, init]) => String(init.body).includes('"reached"')),
  ).toEqual([]);
  expect(gateway.stored('registered-empty')).toHaveLength(2);
  expect(gateway.stored('lost')).toHaveLength(2);
});

it('writes messages in order with their roles, times and a backfill mark', async () => {
  const gateway = fakeGateway();
  const { run } = setup(
    [
      conversation('lost', [
        { role: 'user', text: 'First question', id: 'u1', ts: T0 + 1000 },
        { role: 'tutor', text: 'Failed', isError: true, ts: T0 + 1500 },
        { role: 'tutor', text: 'An answer without its own time' },
        { role: 'user', text: 'Follow-up', id: 'u2', ts: T0 + 5000 },
      ]),
    ],
    gateway,
  );

  await run();

  expect(gateway.sessions.get('lost')).toEqual({
    _id: 'lost',
    user_id: 'user-1',
    started_at: '2026-11-01T09:00:00.000Z',
    start_trigger: 'user_message',
  });
  expect(
    gateway
      .requests('POST', /^\/api\/storage\/messages$/)
      .map(([, init]) => JSON.parse(String(init.body))),
  ).toEqual([
    {
      _id: 'backfill:lost:u1',
      sid: 'lost',
      a: { type: 'user', id: 'user-1' },
      content: 'First question',
      ts: '2026-11-01T09:00:01.000Z',
      backfilled: true,
    },
    {
      _id: 'backfill:lost:#2',
      sid: 'lost',
      a: { type: 'AITutor', id: 'AITutor' },
      content: 'An answer without its own time',
      ts: '2026-11-01T09:00:01.500Z',
      backfilled: true,
    },
    {
      _id: 'backfill:lost:u2',
      sid: 'lost',
      a: { type: 'user', id: 'user-1' },
      content: 'Follow-up',
      ts: '2026-11-01T09:00:05.000Z',
      backfilled: true,
    },
  ]);
});

it('runs once per account', async () => {
  const gateway = fakeGateway();
  const { run } = setup([chat('lost')], gateway);

  await expect(run()).resolves.toBe('done');
  const calls = gateway.fetchImpl.mock.calls.length;
  await expect(run()).resolves.toBe('already-done');

  expect(gateway.fetchImpl.mock.calls.length).toBe(calls);
});

it('resumes an interrupted run without duplicating or re-checking', async () => {
  const gateway = fakeGateway();
  gateway.failMessages.add('backfill:second:t1');
  const { run, outbox } = setup(
    [chat('first'), chat('second'), chat('third')],
    gateway,
  );

  await expect(run()).resolves.toBe('deferred');
  expect(gateway.stored('first')).toHaveLength(2);
  expect(gateway.stored('second')).toHaveLength(1);
  expect(gateway.stored('third')).toHaveLength(0);
  expect(outbox.read('user-1').map((entry) => entry.id)).toEqual([
    'backfill:second:t1',
  ]);

  // The Gateway recovers; "second" now has one message but is resumed anyway.
  gateway.failMessages.clear();
  const statusChecks = gateway.requests('GET', /status$/).length;
  await expect(run()).resolves.toBe('done');

  expect(gateway.requests('GET', /status$/).length - statusChecks).toBe(1);
  expect(gateway.stored('second').map((m) => m._id)).toEqual([
    'backfill:second:u1',
    'backfill:second:t1',
  ]);
  expect(gateway.stored('third')).toHaveLength(2);
});

it('registers Agent 101 chapter chats with their chapter details', async () => {
  const gateway = fakeGateway();
  const { run } = setup(
    [
      conversation(
        'chapter',
        [
          { role: 'tutor', text: 'Choose a working folder.', id: 'intro' },
          { role: 'user', text: 'What can you see?', id: 'u1', ts: T0 + 3000 },
        ],
        'Chapter 2 · Context',
      ),
    ],
    gateway,
  );

  await run();

  expect(gateway.sessions.get('chapter')).toEqual({
    _id: 'chapter',
    user_id: 'user-1',
    started_at: '2026-11-01T09:00:00.000Z',
    session_kind: 'agent101_chapter',
    start_message: 'Chapter 2 · Context',
  });
  expect(gateway.stored('chapter')).toHaveLength(2);
});

it('skips conversations without a user message', async () => {
  const gateway = fakeGateway();
  const { run } = setup(
    [
      conversation('blank', []),
      conversation(
        'opened-only',
        [{ role: 'tutor', text: 'Let’s explore.', id: 'intro', ts: T0 }],
        'Chapter 3 · Token',
      ),
      conversation('whitespace', [{ role: 'user', text: '   ', ts: T0 }]),
    ],
    gateway,
  );

  await expect(run()).resolves.toBe('done');

  expect(gateway.fetchImpl).not.toHaveBeenCalled();
});

it('waits for a Gateway with the status endpoint before running', async () => {
  const gateway = fakeGateway({ statusEndpoint: false });
  const { run } = setup([chat('lost')], gateway);

  await expect(run()).resolves.toBe('deferred');
  expect(gateway.requests('POST', /./)).toEqual([]);

  gateway.state.statusEndpoint = true;
  await expect(run()).resolves.toBe('done');
  expect(gateway.stored('lost')).toHaveLength(2);
});

it('stops when the account changes', async () => {
  const gateway = fakeGateway();
  const { client } = setup([chat('lost')], gateway);

  await expect(
    backfillGatewayConversations({
      gateway: client,
      userDataPath: userData,
      userId: 'user-1',
      currentUser: () => 'user-2',
      conversations: () => [chat('lost')],
      logger: { info: jest.fn(), warn: jest.fn() },
    }),
  ).resolves.toBe('deferred');
  expect(gateway.requests('POST', /./)).toEqual([]);
});

it('uploads nothing on a machine another account has used', async () => {
  fs.writeFileSync(
    path.join(userData, 'learning-introduction-user-1.json'),
    '{}',
  );
  fs.writeFileSync(
    path.join(userData, 'pre-assessments.json'),
    JSON.stringify({ users: { 'user-2': {} } }),
  );
  const { gateway, run } = setup([chat('s-shared')]);

  await expect(run()).resolves.toBe('done');
  expect(gateway.requests('GET', /./)).toHaveLength(0);
  expect(gateway.requests('POST', /./)).toHaveLength(0);
  await expect(run()).resolves.toBe('already-done');
});

it('still uploads when only this account has used the machine', async () => {
  fs.writeFileSync(
    path.join(userData, 'learning-introduction-user-1.json'),
    '{}',
  );
  fs.writeFileSync(
    path.join(userData, 'pre-assessments.json'),
    JSON.stringify({ users: { 'USER-1': {} } }),
  );
  const { gateway, run } = setup([chat('s-own')]);

  await expect(run()).resolves.toBe('done');
  expect(gateway.stored('s-own')).toHaveLength(2);
});
