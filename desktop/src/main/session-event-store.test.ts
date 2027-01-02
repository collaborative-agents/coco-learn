/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app } from 'electron';
import { recordSessionStarted, recordSessionEnded, recordSuggestionEvent } from './session-event-store';

jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));
jest.mock('electron-log', () => ({ warn: jest.fn() }));

it('links confirmed advice to the first session and keeps ambient observations distinct', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-session-log-'));
  (app.getPath as jest.Mock).mockReturnValue(root);
  try {
    recordSessionStarted('game', 'alice', 'first_game', new Date(), 'First game');
    const fields = { user_id: 'alice', observation_id: 'obs1', guide_active: true };
    recordSuggestionEvent({ ...fields, session_id: 'game', outcome: 'shown', surface: 'bubble' });
    recordSessionEnded('game', 'alice', { quizSkipped: true, quizAnswered: false }, new Date(), 'game_validated');
    recordSuggestionEvent({ ...fields, observation_id: 'obs2', session_id: null, outcome: 'shown', surface: 'notification' });
    recordSuggestionEvent({ ...fields, observation_id: 'obs2', session_id: 'next', outcome: 'accepted_into_session' });
    const rows = fs.readFileSync(path.join(root, 'session-events.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(rows).toMatchObject([
      { event: 'session_started', session_kind: 'first_game', session_id: 'game' },
      { event: 'proactive_suggestion', observation_id: 'obs1', session_id: 'game', outcome: 'shown', guide_active: true },
      { event: 'session_ended', end_reason: 'game_validated', session_id: 'game' },
      { observation_id: 'obs2', session_id: null, outcome: 'shown' },
      { observation_id: 'obs2', session_id: 'next', outcome: 'accepted_into_session' },
    ]);
    expect(rows[2]).not.toHaveProperty('recap_completed_at');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
