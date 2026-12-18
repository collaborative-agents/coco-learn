/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app } from 'electron';
import {
  readConversations,
  saveConversation,
  saveConversationDirectory,
  setConversationAccount,
} from '../main/conversation-store';

jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));
beforeEach(() => setConversationAccount(() => 'participant-1'));

it('upgrades a draft title after a seeded greeting and preserves it on later turns', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-title-'));
  (app.getPath as jest.Mock).mockReturnValue(directory);
  try {
    saveConversation({ sessionId: 'draft', problem: 'General help session', messages: [{ role: 'tutor', text: 'How can I help?' }] });
    saveConversation({ sessionId: 'draft', messages: [{ role: 'user', text: 'Review my pull request' }] });
    expect(readConversations()[0].title).toBe('Review my pull request');
    saveConversation({ sessionId: 'draft', messages: [{ role: 'user', text: 'Focus on the tests' }] });
    expect(readConversations()[0].title).toBe('Review my pull request');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('keeps empty chat tabs resumable without overwriting a seeded side quest', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-tabs-'));
  (app.getPath as jest.Mock).mockReturnValue(directory);
  try {
    saveConversation({ sessionId: 'blank', problem: 'General help session', messages: [] });
    saveConversation({ sessionId: 'quest', problem: 'Chapter 1 · Tool', messages: [{ role: 'tutor', text: 'Try a tool.' }] });
    saveConversation({ sessionId: 'quest', messages: [] });
    expect(readConversations().find(item => item.sessionId === 'blank')).toMatchObject({ messages: [] });
    expect(readConversations().find(item => item.sessionId === 'quest')?.messages).toHaveLength(1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('persists independent folders for drafts and keeps them through transcript saves', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-folders-'));
  (app.getPath as jest.Mock).mockReturnValue(directory);
  try {
    saveConversationDirectory('session-a', '/work/project');
    saveConversationDirectory('session-b', '/work/reports');
    saveConversation({
      sessionId: 'session-a',
      messages: [{ role: 'user', text: 'Analyze this project' }],
    });
    saveConversationDirectory('session-b', '/work/new-reports');
    saveConversation({
      sessionId: 'session-a',
      messages: [{ role: 'tutor', text: 'Here is the analysis' }],
    });
    const saved = readConversations();
    expect(saved.find((item) => item.sessionId === 'session-a')).toMatchObject({
      workingDirectory: '/work/project',
      title: 'Analyze this project',
      messages: [
        { role: 'user', text: 'Analyze this project' },
        { role: 'tutor', text: 'Here is the analysis' },
      ],
    });
    expect(saved.find((item) => item.sessionId === 'session-b')).toMatchObject({
      workingDirectory: '/work/new-reports',
      messages: [],
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it('retains token usage across saved snapshots and reopening a conversation', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-metrics-'));
  (app.getPath as jest.Mock).mockReturnValue(directory);
  const tutorMetrics = {
    prompt_tokens: 1234,
    completion_tokens: 321,
    total_tokens: 1555,
    duration_ms: 2300,
    model: 'test-model',
  };
  const observerMetrics = {
    input_tokens: 400,
    output_tokens: 0,
    duration_ms: 500,
  };
  try {
    saveConversation({
      sessionId: 'metrics',
      messages: [
        { role: 'tutor', text: 'Answer', tutorMetrics, observerMetrics },
      ],
    });
    const conversation = readConversations()[0];
    expect(conversation.messages[0]).toMatchObject({
      tutorMetrics,
      observerMetrics,
    });
    saveConversation(conversation);
    expect(readConversations()[0].messages[0]).toMatchObject({
      tutorMetrics,
      observerMetrics,
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
