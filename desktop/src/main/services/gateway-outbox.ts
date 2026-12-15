import fs from 'fs';
import path from 'path';

/**
 * Gateway message writes that failed with a network error or a 5xx response.
 * Each entry carries its session registration so a later flush (possibly in a
 * later app run) can create the session before replaying the message.
 */
export interface GatewayOutboxEntry {
  id: string;
  userId: string;
  queuedAt: number;
  session: Record<string, unknown>;
  message: Record<string, unknown>;
}

export interface GatewayOutbox {
  read(userId: string): GatewayOutboxEntry[];
  add(entry: GatewayOutboxEntry): void;
  remove(userId: string, id: string): void;
}

const MAX_ENTRIES_PER_ACCOUNT = 500;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function isEntry(value: unknown): value is GatewayOutboxEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<GatewayOutboxEntry>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.userId === 'string' &&
    typeof entry.queuedAt === 'number' &&
    !!entry.session &&
    typeof entry.session === 'object' &&
    !!entry.message &&
    typeof entry.message === 'object'
  );
}

/** A small per-account JSON outbox under the app's userData directory. */
export function createGatewayOutbox(
  userDataPath: string,
  options: {
    limit?: number;
    maxAgeMs?: number;
    now?: () => number;
    warn?: (message: string) => void;
  } = {},
): GatewayOutbox {
  const destination = path.join(userDataPath, 'gateway-outbox.json');
  const limit = options.limit ?? MAX_ENTRIES_PER_ACCOUNT;
  const maxAgeMs = options.maxAgeMs ?? MAX_AGE_MS;
  const now = options.now ?? Date.now;

  const readAll = (): GatewayOutboxEntry[] => {
    try {
      const value = JSON.parse(fs.readFileSync(destination, 'utf8')) as unknown;
      const cutoff = now() - maxAgeMs;
      return Array.isArray(value)
        ? value.filter(isEntry).filter((entry) => entry.queuedAt >= cutoff)
        : [];
    } catch {
      return [];
    }
  };
  const writeAll = (entries: GatewayOutboxEntry[]) => {
    try {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const temporary = `${destination}.tmp`;
      fs.writeFileSync(temporary, `${JSON.stringify(entries)}\n`, 'utf8');
      fs.renameSync(temporary, destination);
    } catch (error) {
      options.warn?.(`[Gateway] outbox write failed: ${String(error)}`);
    }
  };

  return {
    read: (userId) => readAll().filter((entry) => entry.userId === userId),
    add: (entry) => {
      const entries = readAll().filter((item) => item.id !== entry.id);
      const account = [
        ...entries.filter((item) => item.userId === entry.userId),
        entry,
      ];
      const dropped = account.length - limit;
      if (dropped > 0)
        options.warn?.(
          `[Gateway] outbox full; dropping ${dropped} oldest queued write(s)`,
        );
      writeAll([
        ...entries.filter((item) => item.userId !== entry.userId),
        ...account.slice(Math.max(0, dropped)),
      ]);
    },
    remove: (userId, id) => {
      const entries = readAll();
      const next = entries.filter(
        (entry) => !(entry.userId === userId && entry.id === id),
      );
      if (next.length !== entries.length) writeAll(next);
    },
  };
}
