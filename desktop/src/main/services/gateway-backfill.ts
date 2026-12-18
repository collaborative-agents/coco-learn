import fs from 'fs';
import path from 'path';
import type { StoredConversation } from '../conversation-store';
import { GatewayHttpError } from './gateway-client';
import type {
  CocoGatewayClient,
  GatewayBackfillMessage,
  GatewaySessionRegistration,
} from './gateway-client';
import gatewaySessionDetails from './gateway-session-details';

/**
 * One-time upload of local conversations whose messages never reached the
 * Gateway (sessions that were never registered, so every write was a 404).
 * Runs once per account per machine; progress is recorded per session so an
 * interrupted run resumes without duplicating, and the account is marked done
 * only after a full pass.
 */

interface AccountProgress {
  done: boolean;
  /** Chosen for upload (no Gateway messages); re-sent in full on resume. */
  selected: string[];
  /** Uploaded, or found to already have messages on the Gateway. */
  completed: string[];
}

export type BackfillOutcome = 'done' | 'already-done' | 'deferred';

interface BackfillDependencies {
  gateway: Pick<CocoGatewayClient, 'sessionStatus' | 'backfillSession'>;
  userDataPath: string;
  userId: string;
  /** The signed-in account now; the run stops if it changes. */
  currentUser: () => string | null;
  conversations: () => StoredConversation[];
  logger: { info(message: string): void; warn(message: string): void };
}

const running = new Set<string>();

/**
 * Other accounts that have used this app on this machine, judged from the
 * per-account files it keeps. Before the upgrade every account on a machine
 * shared one conversation file, so on a shared machine the local history can't
 * be attributed to one person and is not uploaded.
 */
export function otherAccountsOnMachine(
  userDataPath: string,
  userId: string,
): string[] {
  const seen = new Set<string>();
  try {
    fs.readdirSync(userDataPath).forEach((name) => {
      const match = /^learning-introduction-(.+)\.json$/.exec(name);
      if (!match) return;
      try {
        seen.add(decodeURIComponent(match[1]));
      } catch {
        seen.add(match[1]);
      }
    });
  } catch {
    // No userData yet: nothing seen.
  }
  try {
    const store = JSON.parse(
      fs.readFileSync(path.join(userDataPath, 'pre-assessments.json'), 'utf8'),
    ) as { users?: Record<string, unknown> };
    Object.keys(store?.users ?? {}).forEach((id) => seen.add(id));
  } catch {
    // Missing or unreadable: nothing seen.
  }
  const self = userId.toLowerCase();
  return [...seen].filter((id) => id.toLowerCase() !== self);
}

function progressPath(userDataPath: string) {
  return path.join(userDataPath, 'gateway-backfill.json');
}

function readAll(userDataPath: string): Record<string, AccountProgress> {
  try {
    const value = JSON.parse(
      fs.readFileSync(progressPath(userDataPath), 'utf8'),
    ) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, AccountProgress>)
      : {};
  } catch {
    return {};
  }
}

function readProgress(userDataPath: string, userId: string): AccountProgress {
  const saved = readAll(userDataPath)[userId];
  const list = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  return {
    done: saved?.done === true,
    selected: list(saved?.selected),
    completed: list(saved?.completed),
  };
}

function saveProgress(
  userDataPath: string,
  userId: string,
  progress: AccountProgress,
) {
  const destination = progressPath(userDataPath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  fs.writeFileSync(
    temporary,
    `${JSON.stringify({ ...readAll(userDataPath), [userId]: progress })}\n`,
    'utf8',
  );
  fs.renameSync(temporary, destination);
}

/**
 * The saved messages worth uploading, oldest first. Messages without their own
 * time take the previous message's time (or the conversation's creation time).
 * Ids are derived from the session and the saved message so a repeat upload is
 * recognized as a duplicate by the Gateway.
 */
export function backfillMessages(
  conversation: StoredConversation,
): GatewayBackfillMessage[] {
  let last = conversation.createdAt;
  return conversation.messages.flatMap((message, index) => {
    const ts =
      typeof message.ts === 'number' && Number.isFinite(message.ts)
        ? message.ts
        : last;
    last = ts;
    if (message.isError || message.isStreaming || !message.text.trim())
      return [];
    return [
      {
        id: `backfill:${conversation.sessionId}:${message.id ?? `#${index}`}`,
        role: message.role === 'user' ? ('user' as const) : ('coco' as const),
        content: message.text,
        ts: new Date(ts),
      },
    ];
  });
}

function sessionDetails(
  conversation: StoredConversation,
  messages: GatewayBackfillMessage[],
): GatewaySessionRegistration {
  return (
    gatewaySessionDetails(conversation) ?? {
      startedAt: new Date(conversation.createdAt),
      ...(messages[0]?.role === 'user' ? { startTrigger: 'user_message' } : {}),
    }
  );
}

export default async function backfillGatewayConversations(
  deps: BackfillDependencies,
): Promise<BackfillOutcome> {
  const { userDataPath, userId, logger } = deps;
  const key = `${userDataPath}\n${userId}`;
  if (running.has(key)) return 'deferred';
  const progress = readProgress(userDataPath, userId);
  if (progress.done) return 'already-done';
  running.add(key);
  const record = (change: Partial<AccountProgress>) => {
    Object.assign(progress, change);
    saveProgress(userDataPath, userId, progress);
  };
  if (otherAccountsOnMachine(userDataPath, userId).length > 0) {
    logger.info(
      '[Backfill] Other accounts have used this machine; local history is not uploaded.',
    );
    record({ done: true });
    running.delete(key);
    return 'done';
  }
  // A conversation with no user turn (e.g. a chapter opened but never used)
  // holds nothing to recover.
  const candidates = deps
    .conversations()
    .filter((conversation) =>
      backfillMessages(conversation).some((message) => message.role === 'user'),
    );
  let uploaded = 0;

  const visit = async ([
    conversation,
    ...rest
  ]: StoredConversation[]): Promise<BackfillOutcome> => {
    if (!conversation) return 'done';
    if (deps.currentUser() !== userId) return 'deferred';
    const { sessionId } = conversation;
    if (progress.completed.includes(sessionId)) return visit(rest);
    if (!progress.selected.includes(sessionId)) {
      try {
        const status = await deps.gateway.sessionStatus(sessionId);
        if (status.messageCount > 0) {
          record({ completed: [...progress.completed, sessionId] });
          return visit(rest);
        }
      } catch (error) {
        logger.warn(
          error instanceof GatewayHttpError && error.status === 404
            ? '[Backfill] Gateway has no session status endpoint yet; deferring'
            : `[Backfill] session status failed; deferring: ${String(error)}`,
        );
        return 'deferred';
      }
      record({ selected: [...progress.selected, sessionId] });
    }
    const messages = backfillMessages(conversation);
    const delivered = await deps.gateway.backfillSession(
      sessionId,
      sessionDetails(conversation, messages),
      messages,
    );
    // The failed write is in the outbox; resume re-sends this session later.
    if (!delivered) return 'deferred';
    uploaded += 1;
    record({
      selected: progress.selected.filter((id) => id !== sessionId),
      completed: [...progress.completed, sessionId],
    });
    return visit(rest);
  };

  try {
    const outcome = await visit(candidates);
    if (outcome === 'done') {
      record({ done: true });
      logger.info(`[Backfill] uploaded ${uploaded} conversation(s)`);
    }
    return outcome;
  } catch (error) {
    logger.warn(`[Backfill] stopped: ${String(error)}`);
    return 'deferred';
  } finally {
    running.delete(key);
  }
}
