/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app } from 'electron';
import {
  latestConversation,
  readConversations,
  saveConversation,
  saveConversationDirectory,
  setConversationAccount,
  setConversationEnded,
  settleStoredReply,
} from '../main/conversation-store';

jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));

let directory: string;
let account: string | null;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-accounts-'));
  (app.getPath as jest.Mock).mockReturnValue(directory);
  account = null;
  setConversationAccount(() => account);
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

const ids = () => readConversations().map((item) => item.sessionId);

it('does not list or resume the previous account’s conversations after switching', () => {
  account = 'alice';
  saveConversation({
    sessionId: 'alice-session',
    problem: 'Alice task',
    messages: [{ role: 'user', text: 'Private question' }],
  });
  expect(ids()).toEqual(['alice-session']);

  account = 'bob';
  expect(readConversations()).toEqual([]);
  // What main uses to pick a chat to reopen and to resume one by id.
  expect(latestConversation(readConversations())).toBeNull();
  expect(
    readConversations().find((item) => item.sessionId === 'alice-session'),
  ).toBeUndefined();

  // Writes aimed at Alice's session from Bob's account change nothing of hers.
  settleStoredReply(
    'alice-session',
    'req',
    { text: 'Leaked' },
    'Private question',
  );
  setConversationEnded('alice-session', true);
  expect(readConversations()).toEqual([]);

  saveConversation({
    sessionId: 'bob-session',
    messages: [{ role: 'user', text: 'Bob question' }],
  });
  expect(ids()).toEqual(['bob-session']);

  account = 'alice';
  expect(ids()).toEqual(['alice-session']);
  expect(readConversations()[0].messages).toEqual([
    expect.objectContaining({ text: 'Private question' }),
  ]);
  expect(readConversations()[0].endedAt).toBeUndefined();
});

it('shows an account its own conversations again after a restart', () => {
  account = 'alice';
  saveConversation({
    sessionId: 'alice-session',
    messages: [{ role: 'user', text: 'Keep me' }],
  });
  saveConversationDirectory('alice-session', '/work/alice');

  // A restart loads a fresh module; only the files on disk carry over.
  jest.isolateModules(() => {
    /* eslint-disable global-require, @typescript-eslint/no-var-requires */
    const electron = require('electron');
    const store = require('../main/conversation-store');
    /* eslint-enable global-require, @typescript-eslint/no-var-requires */
    (electron.app.getPath as jest.Mock).mockReturnValue(directory);
    store.setConversationAccount(() => 'alice');
    expect(store.readConversations()).toEqual([
      expect.objectContaining({
        sessionId: 'alice-session',
        workingDirectory: '/work/alice',
        messages: [expect.objectContaining({ text: 'Keep me' })],
      }),
    ]);
    store.setConversationAccount(() => 'bob');
    expect(store.readConversations()).toEqual([]);
  });
});

it('reads and writes nothing while signed out', () => {
  saveConversation({
    sessionId: 'anonymous',
    messages: [{ role: 'user', text: 'Hello' }],
  });
  saveConversationDirectory('anonymous', '/work');
  expect(readConversations()).toEqual([]);
  expect(fs.readdirSync(directory)).toEqual([]);
});

it('gives the pre-account history to the first account that signs in, and only to it', () => {
  const legacyFile = path.join(directory, 'chat-conversations.json');
  fs.writeFileSync(
    legacyFile,
    JSON.stringify([
      {
        sessionId: 'legacy-session',
        problem: 'Earlier task',
        createdAt: 1,
        updatedAt: 1,
        messages: [{ role: 'user', text: 'Old question' }],
      },
    ]),
  );

  account = 'alice';
  expect(ids()).toEqual(['legacy-session']);
  saveConversation({
    sessionId: 'alice-session',
    messages: [{ role: 'user', text: 'New question' }],
  });
  expect(ids().sort()).toEqual(['alice-session', 'legacy-session']);
  expect(fs.existsSync(legacyFile)).toBe(false);

  account = 'bob';
  expect(ids()).toEqual([]);

  account = 'alice';
  expect(ids().sort()).toEqual(['alice-session', 'legacy-session']);
});

it('keeps accounts whose names differ only by case apart', () => {
  account = 'Alice';
  saveConversation({
    sessionId: 'upper',
    messages: [{ role: 'user', text: 'Hi' }],
  });
  account = 'alice';
  expect(readConversations()).toEqual([]);
});
