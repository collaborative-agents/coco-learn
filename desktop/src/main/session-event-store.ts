/**
 * Append-only local audit trail for the small set of session milestones used
 * by the Activity/usage analysis. Keeping events as JSONL means a crash can, at
 * worst, damage the final line without losing earlier sessions.
 */
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import log from 'electron-log';
import type { SessionStartTrigger } from '../shared/session-start';

export interface SuggestionEvent {
  event: 'proactive_suggestion';
  observation_id: string;
  session_id: string | null;
  user_id: string;
  timestamp: string;
  outcome: 'shown' | 'accepted_into_session' | 'busy' | 'superseded' | 'unavailable' | 'abstained' | 'generation_failed' | 'missing_input' | 'display_failed' | 'interacting';
  surface?: 'bubble' | 'notification';
  guide_active: boolean;
}

export function recordSuggestionEvent(event: Omit<SuggestionEvent, 'event' | 'timestamp'>) {
  appendSessionEvent({ ...event, event: 'proactive_suggestion', timestamp: new Date().toISOString() });
}

export type SessionEvent =
  | SuggestionEvent
  | {
      event: 'session_started';
      session_id: string;
      started_at: string;
      start_trigger: SessionStartTrigger | 'first_game';
      start_message?: string;
      session_kind?: 'first_game';
      user_id?: string;
    }
  | {
      event: 'session_ended';
      session_id: string;
      ended_at: string;
      recap_completed_at?: string;
      end_reason?: 'game_validated';
      quiz_skipped: boolean;
      quiz_answered: boolean;
      quiz_correct?: boolean;
      selected_index?: number;
      user_id?: string;
    }
  | {
      // A "Check my understanding" quiz taken mid-session. The session keeps
      // going; only the end-of-session recap gives the session-level result.
      event: 'understanding_checked';
      session_id: string;
      checked_at: string;
      quiz_skipped: boolean;
      quiz_answered: boolean;
      quiz_correct?: boolean;
      selected_index?: number;
      user_id?: string;
    };

export interface RecapQuizResult {
  quizSkipped: boolean;
  quizAnswered: boolean;
  quizCorrect?: boolean;
  selectedIndex?: number;
}

function quizFields(result: RecapQuizResult) {
  return {
    quiz_skipped: result.quizSkipped,
    quiz_answered: result.quizAnswered,
    ...(typeof result.quizCorrect === 'boolean'
      ? { quiz_correct: result.quizCorrect }
      : {}),
    ...(typeof result.selectedIndex === 'number'
      ? { selected_index: result.selectedIndex }
      : {}),
  };
}

function eventPath(): string {
  return path.join(app.getPath('userData'), 'session-events.jsonl');
}

function appendSessionEvent(event: SessionEvent): void {
  try {
    fs.appendFileSync(eventPath(), `${JSON.stringify(event)}\n`);
  } catch (error) {
    log.warn('[session-event-store] append failed:', error);
  }
}

export function recordSessionStarted(
  sessionId: string,
  userId: string | null,
  startTrigger: SessionStartTrigger | 'first_game',
  now = new Date(),
  startMessage?: string,
): void {
  appendSessionEvent({
    event: 'session_started',
    session_id: sessionId,
    started_at: now.toISOString(),
    start_trigger: startTrigger,
    ...(startTrigger === 'first_game' ? { session_kind: startTrigger } : {}),
    ...(startMessage?.trim() ? { start_message: startMessage.trim() } : {}),
    ...(userId ? { user_id: userId } : {}),
  });
}

export function recordSessionEnded(
  sessionId: string,
  userId: string | null,
  result: RecapQuizResult,
  now = new Date(),
  reason?: 'game_validated',
): void {
  const endedAt = now.toISOString();
  appendSessionEvent({
    event: 'session_ended',
    session_id: sessionId,
    ended_at: endedAt,
    ...(reason ? { end_reason: reason } : { recap_completed_at: endedAt }),
    ...quizFields(result),
    ...(userId ? { user_id: userId } : {}),
  });
}

export function recordUnderstandingChecked(
  sessionId: string,
  userId: string | null,
  result: RecapQuizResult,
  now = new Date(),
): void {
  appendSessionEvent({
    event: 'understanding_checked',
    session_id: sessionId,
    checked_at: now.toISOString(),
    ...quizFields(result),
    ...(userId ? { user_id: userId } : {}),
  });
}
