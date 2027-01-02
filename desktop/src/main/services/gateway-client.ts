import { randomUUID } from 'crypto';
import { readHarnessVersion } from './harness-version';
import type { HarnessVersion } from './harness-version';
import type { SessionStartTrigger } from '../../shared/session-start';
import type { GatewayOutbox, GatewayOutboxEntry } from './gateway-outbox';

export class GatewayHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'GatewayHttpError';
  }
}

function gatewayErrorMessage(detail: unknown, status: number): string {
  if (typeof detail === 'string' && detail.trim()) return detail;
  const issues = Array.isArray(detail) ? detail : [detail];
  const messages = issues.slice(0, 5).flatMap((issue) => {
    if (!issue || typeof issue !== 'object') return [];
    const item = issue as Record<string, unknown>;
    const message = item.msg ?? item.message;
    if (typeof message !== 'string') return [];
    const field = Array.isArray(item.loc)
      ? item.loc.filter((part) => part !== 'body').join('.')
      : '';
    return [(field ? `${field}: ${message}` : message).slice(0, 500)];
  });
  return messages.length
    ? `HTTP ${status}: ${messages.join('; ')}`
    : `HTTP ${status}`;
}

interface GatewayLogger {
  info(message: string): void;
  warn(message: string): void;
}

/** What the Gateway stores about a session when the desktop registers it. */
export interface GatewaySessionRegistration {
  startedAt?: Date;
  startTrigger?: SessionStartTrigger;
  startMessage?: string;
  /**
   * Origin of sessions that are not tutoring sessions, such as Agent 101
   * chapter chats. Sent as `session_kind` rather than `start_trigger`, which
   * the Gateway validates against the tutoring triggers (an unknown value is a
   * 422 and would lose the session). The Gateway ignores unknown fields until
   * it stores this one.
   */
  sessionKind?: 'agent101_chapter' | 'first_game';
}

interface CocoGatewayClientOptions {
  gatewayUrl: string;
  fetchImpl?: typeof fetch;
  logger?: GatewayLogger;
  harnessVersionProvider?: () => HarnessVersion;
  /** Persists message writes that failed with a network error or 5xx. */
  outbox?: GatewayOutbox;
  /** Registration details the app knows for a session (e.g. Agent 101). */
  describeSession?: (
    sessionId: string,
  ) => GatewaySessionRegistration | undefined;
}

export interface GatewaySessionStatus {
  exists: boolean;
  messageCount: number;
}

export interface GatewayBackfillMessage {
  id: string;
  role: 'user' | 'coco';
  content: string;
  ts: Date;
}

type GatewayWriteResult =
  | { ok: true }
  | { ok: false; status?: number; error: string };

// Network failures and server errors are worth replaying; other 4xx are not.
const isRetryable = (result: GatewayWriteResult) =>
  !result.ok && (result.status === undefined || result.status >= 500);

// A missing or expired sign-in is not the write's fault: keep it until the
// next sign-in, which flushes the outbox.
const shouldQueue = (result: GatewayWriteResult) =>
  isRetryable(result) || (!result.ok && result.status === 401);

export interface GatewaySessionCompletion {
  endedAt: Date;
  recapCompletedAt: Date;
  quizSkipped: boolean;
  quizAnswered: boolean;
  quizCorrect?: boolean;
  selectedIndex?: number;
}

export interface GatewayAssistantTurnTiming {
  requestStartedAt: Date;
  firstTokenAt?: Date;
  responseCompletedAt: Date;
  model?: string;
}

export type FourDDimension =
  | 'delegation'
  | 'description'
  | 'discernment'
  | 'diligence';

export interface GatewayTutorMessageMetadata {
  messageKind:
    | 'voice_input'
    | 'user_response'
    | 'voice_response'
    | 'practice_suggestion'
    | 'proactive_intervention';
  fourDDimension?: FourDDimension;
  triggerType?: string;
  teachingDepth?: 'introduce' | 'reinforce' | 'deepen' | 'not_applicable';
  interventionSource?: 'user' | 'judge' | 'observer';
  observationId?: string;
}

export interface GatewayNotification {
  id: string;
  category: string;
  notificationType: string;
  message: string;
  shownAt: Date;
  sessionId?: string;
  observationId?: string;
  actionLabel?: string;
  cancelLabel?: string;
  status?: string;
  fourDDimension?: FourDDimension;
  triggerType?: string;
}

export interface GatewayAuthCredentials {
  participantId: string;
  email?: string;
  password: string;
  keepSignedIn: boolean;
}

export interface GatewayAuthSession {
  participantId: string;
  token: string;
  expiresAt: string;
}

export interface GatewayRouterCredential {
  token: string;
  expiresAt: string;
}

const silentLogger: GatewayLogger = {
  info: () => {},
  warn: () => {},
};

/**
 * HTTP client matching the monorepo GatewayClient pattern: send validated
 * storage objects to the backend and let the backend persist them to MongoDB.
 */
export class CocoGatewayClient {
  private readonly gatewayUrl: string;

  private readonly fetchImpl: typeof fetch;

  private readonly logger: GatewayLogger;

  private readonly harnessVersionProvider: () => HarnessVersion;

  private userId: string | null;

  private authToken: string | null = null;

  private readonly outbox?: GatewayOutbox;

  private readonly describeSession?: CocoGatewayClientOptions['describeSession'];

  /** In-flight or successful session registrations, per account and session. */
  private readonly registrations = new Map<
    string,
    Promise<GatewayWriteResult>
  >();

  /** Explicit registration details, kept so a failed registration can retry. */
  private readonly sessionDetails = new Map<
    string,
    GatewaySessionRegistration
  >();

  private flushing: Promise<void> | null = null;

  constructor(options: CocoGatewayClientOptions) {
    this.gatewayUrl = options.gatewayUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? silentLogger;
    this.harnessVersionProvider =
      options.harnessVersionProvider ?? readHarnessVersion;
    this.outbox = options.outbox;
    this.describeSession = options.describeSession;
    this.userId = process.env.COCO_GATEWAY_USER_ID?.trim() || null;
  }

  static fromEnvironment(
    logger?: GatewayLogger,
    defaultGatewayUrl = '',
    options: Pick<CocoGatewayClientOptions, 'outbox' | 'describeSession'> = {},
  ): CocoGatewayClient | null {
    if (process.env.COCO_GATEWAY_ENABLED === '0') return null;
    const gatewayUrl = (
      process.env.COCO_GATEWAY_URL || defaultGatewayUrl
    ).trim();
    if (!gatewayUrl) {
      logger?.info('[Gateway] disabled; set COCO_GATEWAY_URL to enable');
      return null;
    }
    return new CocoGatewayClient({ gatewayUrl, logger, ...options });
  }

  setUserId(userId: string | null): void {
    this.userId = userId?.trim() || null;
  }

  setAuthSession(token: string, participantId: string): void {
    this.authToken = token;
    this.setUserId(participantId);
    void this.flushOutbox();
  }

  clearAuthSession(): void {
    this.authToken = null;
    this.userId = null;
  }

  async signUp(
    credentials: GatewayAuthCredentials,
  ): Promise<GatewayAuthSession> {
    const session = await this.authRequest('/api/auth/signup', 'POST', {
      participant_id: credentials.participantId,
      email: credentials.email,
      password: credentials.password,
      keep_signed_in: credentials.keepSignedIn,
    });
    return this.parseAuthSession(session);
  }

  async signIn(
    credentials: GatewayAuthCredentials,
  ): Promise<GatewayAuthSession> {
    const session = await this.authRequest('/api/auth/signin', 'POST', {
      participant_id: credentials.participantId,
      password: credentials.password,
      keep_signed_in: credentials.keepSignedIn,
    });
    return this.parseAuthSession(session);
  }

  async restoreAuthSession(token: string): Promise<{ participantId: string }> {
    this.authToken = token;
    try {
      const result = await this.authRequest('/api/auth/me', 'GET');
      const participantId = String(result.participant_id ?? '');
      if (!participantId) throw new Error('Invalid account response.');
      this.setUserId(participantId);
      void this.flushOutbox();
      return { participantId };
    } catch (error) {
      this.clearAuthSession();
      throw error;
    }
  }

  async issueRouterCredential(): Promise<GatewayRouterCredential> {
    if (!this.authToken) {
      throw new Error('Sign in before requesting model access.');
    }
    const result = await this.authRequest(
      '/api/auth/router-credential',
      'POST',
    );
    const credential = {
      token: String(result.token ?? ''),
      expiresAt: String(result.expires_at ?? ''),
    };
    if (!credential.token || !credential.expiresAt) {
      throw new Error('Invalid model-access response from Coco Gateway.');
    }
    return credential;
  }

  private parseAuthSession(
    result: Record<string, unknown>,
  ): GatewayAuthSession {
    const session = {
      participantId: String(result.participant_id ?? ''),
      token: String(result.token ?? ''),
      expiresAt: String(result.expires_at ?? ''),
    };
    if (!session.participantId || !session.token || !session.expiresAt) {
      throw new Error('Invalid authentication response from Coco Gateway.');
    }
    this.setAuthSession(session.token, session.participantId);
    return session;
  }

  async startSession(
    sessionId: string,
    startTrigger: SessionStartTrigger,
    startedAt = new Date(),
    startMessage?: string,
  ): Promise<void> {
    await this.ensureSessionRegistered(sessionId, {
      startTrigger,
      startedAt,
      startMessage,
    });
  }

  /**
   * Create the Gateway session once per account and session id. Message writes
   * await this, so a local conversation never assumes the Gateway has it. The
   * Gateway treats a duplicate `_id` as success, so re-registering is safe.
   */
  async ensureSessionRegistered(
    sessionId: string,
    details?: GatewaySessionRegistration,
  ): Promise<boolean> {
    if (details && !this.sessionDetails.has(sessionId))
      this.sessionDetails.set(sessionId, details);
    return (
      await this.registerSession(sessionId, () => this.sessionBody(sessionId))
    ).ok;
  }

  private registrationKey(sessionId: string): string {
    return `${this.userId ?? ''}\n${sessionId}`;
  }

  private sessionBody(
    sessionId: string,
    fallback: GatewaySessionRegistration = {},
  ): Record<string, unknown> {
    // What the app knows about the conversation (e.g. an Agent 101 chapter)
    // outranks how this particular write happened to start it.
    const details =
      this.describeSession?.(sessionId) ??
      this.sessionDetails.get(sessionId) ??
      fallback;
    const tutorModel = process.env.TUTOR_MODEL?.trim();
    const observerModel = process.env.OBSERVER_MODEL?.trim();
    const harness = this.harnessVersionProvider();
    const startMessage = details.startMessage?.trim();
    return {
      _id: sessionId,
      user_id: this.userId,
      started_at: (details.startedAt ?? new Date()).toISOString(),
      ...(details.startTrigger ? { start_trigger: details.startTrigger } : {}),
      ...(details.sessionKind ? { session_kind: details.sessionKind } : {}),
      ...(startMessage ? { start_message: startMessage } : {}),
      ...(tutorModel ? { tutor_model: tutorModel } : {}),
      ...(observerModel ? { observer_model: observerModel } : {}),
      ...(harness.gitCommitSha ? { git_commit_sha: harness.gitCommitSha } : {}),
      ...(harness.gitBranch ? { git_branch: harness.gitBranch } : {}),
      ...(harness.repository ? { repository: harness.repository } : {}),
      ...(harness.gitDirty !== undefined
        ? { git_dirty: harness.gitDirty }
        : {}),
    };
  }

  private registerSession(
    sessionId: string,
    body: () => Record<string, unknown>,
  ): Promise<GatewayWriteResult> {
    const key = this.registrationKey(sessionId);
    const existing = this.registrations.get(key);
    if (existing) return existing;
    const attempt = this.send('/api/storage/sessions', 'POST', body()).then(
      (result) => {
        if (!result.ok) {
          this.logger.warn(
            `[Gateway] POST /api/storage/sessions failed: ${result.error}`,
          );
          // Let the next write for this session try again.
          if (this.registrations.get(key) === attempt)
            this.registrations.delete(key);
        }
        return result;
      },
    );
    this.registrations.set(key, attempt);
    return attempt;
  }

  async endSession(
    sessionId: string,
    completion: GatewaySessionCompletion,
  ): Promise<void> {
    await this.ensureSessionRegistered(sessionId);
    await this.patch(`/api/storage/sessions/${sessionId}/end`, {
      ended_at: completion.endedAt.toISOString(),
      recap_completed_at: completion.recapCompletedAt.toISOString(),
      quiz_skipped: completion.quizSkipped,
      quiz_answered: completion.quizAnswered,
      ...(typeof completion.quizCorrect === 'boolean'
        ? { quiz_correct: completion.quizCorrect }
        : {}),
      ...(typeof completion.selectedIndex === 'number'
        ? { selected_index: completion.selectedIndex }
        : {}),
    });
  }

  async addMessage(
    sessionId: string,
    role: 'user' | 'coco',
    content: string,
    turnTiming?: GatewayAssistantTurnTiming,
    metadata?: GatewayTutorMessageMetadata,
  ): Promise<void> {
    const messageTimestamp =
      role === 'coco' && turnTiming
        ? turnTiming.responseCompletedAt
        : new Date();
    const id = randomUUID();
    const message = {
      _id: id,
      sid: sessionId,
      a: {
        type: role === 'user' ? 'user' : 'AITutor',
        id: role === 'user' ? this.userId || 'local-user' : 'AITutor',
      },
      content,
      ts: messageTimestamp.toISOString(),
      ...(role === 'coco' && turnTiming
        ? {
            request_started_at: turnTiming.requestStartedAt.toISOString(),
            ...(turnTiming.firstTokenAt
              ? { first_token_at: turnTiming.firstTokenAt.toISOString() }
              : {}),
            response_completed_at: turnTiming.responseCompletedAt.toISOString(),
            ...(turnTiming.model ? { model: turnTiming.model } : {}),
          }
        : {}),
      ...(metadata
        ? {
            message_kind: metadata.messageKind,
            ...(role === 'coco' && metadata.fourDDimension
              ? { four_d_dimension: metadata.fourDDimension }
              : {}),
            ...(role === 'coco' && metadata.triggerType
              ? { trigger_type: metadata.triggerType }
              : {}),
            ...(role === 'coco' && metadata.teachingDepth
              ? { teaching_depth: metadata.teachingDepth }
              : {}),
            ...(role === 'coco' && metadata.interventionSource
              ? { intervention_source: metadata.interventionSource }
              : {}),
            ...(role === 'coco' && metadata.observationId
              ? { observation_id: metadata.observationId }
              : {}),
          }
        : {}),
    };
    // A session first seen through a message write gets registered here; a
    // user's message is what started it unless the session says otherwise.
    const session = () =>
      this.sessionBody(sessionId, {
        startTrigger:
          role === 'user' && content.trim() ? 'user_message' : undefined,
      });
    const { userId } = this;
    const result = await this.deliverMessage(message, session);
    if (result.ok) {
      if (this.outbox) void this.flushOutbox();
      return;
    }
    this.logger.warn(
      `[Gateway] POST /api/storage/messages failed: ${result.error}`,
    );
    if (shouldQueue(result) && this.outbox && userId) {
      this.outbox.add({
        id,
        userId,
        queuedAt: Date.now(),
        session: session(),
        message,
      });
      this.logger.info(`[Gateway] queued message ${id} for retry`);
    }
  }

  /** Register the message's session first; on a 404, register and retry once. */
  private async deliverMessage(
    message: Record<string, unknown>,
    session: () => Record<string, unknown>,
  ): Promise<GatewayWriteResult> {
    const sessionId = String(message.sid);
    const registration = await this.registerSession(sessionId, session);
    if (!registration.ok && isRetryable(registration)) return registration;
    let result = await this.send('/api/storage/messages', 'POST', message);
    if (!result.ok && result.status === 404) {
      this.registrations.delete(this.registrationKey(sessionId));
      const retried = await this.registerSession(sessionId, session);
      if (!retried.ok) return retried;
      result = await this.send('/api/storage/messages', 'POST', message);
    }
    return result;
  }

  /** Replay this account's queued message writes, oldest first. */
  flushOutbox(): Promise<void> {
    const { outbox, userId } = this;
    if (!outbox || !userId || !this.authToken) return Promise.resolve();
    if (this.flushing) return this.flushing;
    const replay = async ([entry, ...rest]: GatewayOutboxEntry[]) => {
      if (!entry || this.userId !== userId) return;
      const result = await this.deliverMessage(
        entry.message,
        () => entry.session,
      );
      if (!result.ok && shouldQueue(result)) {
        this.logger.warn(
          `[Gateway] queued writes still failing: ${result.error}`,
        );
        return;
      }
      if (!result.ok)
        this.logger.warn(
          `[Gateway] dropping queued message ${entry.id}: ${result.error}`,
        );
      outbox.remove(userId, entry.id);
      await replay(rest);
    };
    this.flushing = replay(outbox.read(userId))
      .catch((error) =>
        this.logger.warn(`[Gateway] outbox flush failed: ${String(error)}`),
      )
      .finally(() => {
        this.flushing = null;
      });
    return this.flushing;
  }

  /** Periodically replay queued writes; returns a function that stops it. */
  startOutboxFlush(intervalMs = 60_000): () => void {
    const timer = setInterval(() => {
      void this.flushOutbox();
    }, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  /** Whether the Gateway has this session for the signed-in user, and its size. */
  async sessionStatus(sessionId: string): Promise<GatewaySessionStatus> {
    const result = await this.requestJson(
      `/api/storage/sessions/${encodeURIComponent(sessionId)}/status`,
      'GET',
    );
    const messageCount = result.message_count;
    if (typeof messageCount !== 'number' || !Number.isFinite(messageCount))
      throw new Error('Invalid session status from Coco Gateway.');
    return { exists: result.exists === true, messageCount };
  }

  /**
   * Upload a saved conversation the Gateway never received, oldest first, as
   * `backfilled` messages. Message ids are supplied by the caller and must be
   * deterministic so a repeated upload is a no-op on the Gateway. Returns false
   * after queueing the first write worth retrying, so the caller can stop.
   */
  async backfillSession(
    sessionId: string,
    details: GatewaySessionRegistration,
    messages: GatewayBackfillMessage[],
  ): Promise<boolean> {
    const session = () => this.sessionBody(sessionId, details);
    const { userId } = this;
    const upload = async ([
      next,
      ...rest
    ]: GatewayBackfillMessage[]): Promise<boolean> => {
      if (!next) return true;
      const message = {
        _id: next.id,
        sid: sessionId,
        a:
          next.role === 'user'
            ? { type: 'user', id: userId || 'local-user' }
            : { type: 'AITutor', id: 'AITutor' },
        content: next.content,
        ts: next.ts.toISOString(),
        backfilled: true,
      };
      const result = await this.deliverMessage(message, session);
      if (!result.ok) {
        this.logger.warn(
          `[Gateway] backfill of ${sessionId} message ${next.id} failed: ${result.error}`,
        );
        if (shouldQueue(result)) {
          if (this.outbox && userId)
            this.outbox.add({
              id: next.id,
              userId,
              queuedAt: Date.now(),
              session: session(),
              message,
            });
          return false;
        }
      }
      return upload(rest);
    };
    return upload(messages);
  }

  async addNotification(notification: GatewayNotification): Promise<void> {
    await this.post('/api/storage/notifications', {
      _id: notification.id,
      category: notification.category,
      notification_type: notification.notificationType,
      message: notification.message,
      shown_at: notification.shownAt.toISOString(),
      outcome: 'pending',
      ...(notification.sessionId ? { sid: notification.sessionId } : {}),
      ...(notification.observationId
        ? { observation_id: notification.observationId }
        : {}),
      ...(notification.actionLabel
        ? { action_label: notification.actionLabel }
        : {}),
      ...(notification.cancelLabel
        ? { cancel_label: notification.cancelLabel }
        : {}),
      ...(notification.status ? { status: notification.status } : {}),
      ...(notification.fourDDimension
        ? { four_d_dimension: notification.fourDDimension }
        : {}),
      ...(notification.triggerType
        ? { trigger_type: notification.triggerType }
        : {}),
    });
  }

  async resolveNotification(
    notificationId: string,
    outcome: 'accepted' | 'dismissed' | 'ignored',
    respondedAt = new Date(),
  ): Promise<void> {
    await this.patch(`/api/storage/notifications/${notificationId}/response`, {
      outcome,
      responded_at: respondedAt.toISOString(),
    });
  }

  private async post(path: string, body: object): Promise<void> {
    await this.request(path, 'POST', body);
  }

  private async patch(path: string, body: object): Promise<void> {
    await this.request(path, 'PATCH', body);
  }

  private async request(
    path: string,
    method: 'POST' | 'PATCH',
    body: object,
  ): Promise<void> {
    const result = await this.send(path, method, body);
    if (!result.ok)
      this.logger.warn(`[Gateway] ${method} ${path} failed: ${result.error}`);
  }

  private async send(
    path: string,
    method: 'POST' | 'PATCH',
    body: object,
  ): Promise<GatewayWriteResult> {
    try {
      const response = await this.fetchImpl(`${this.gatewayUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.authToken
            ? { Authorization: `Bearer ${this.authToken}` }
            : {}),
        },
        body: JSON.stringify(body),
      });
      if (response.ok) return { ok: true };
      let detail = '';
      try {
        detail = (await response.text?.()) ?? '';
      } catch {
        // The status alone is enough to decide what to do next.
      }
      // A replayed write that already landed: Mongo rejects the duplicate _id.
      if (response.status === 500 && /E11000|duplicate key/i.test(detail))
        return { ok: true };
      return {
        ok: false,
        status: response.status,
        error: `HTTP ${response.status}`,
      };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }

  async requestJson(
    path: string,
    method: 'GET' | 'POST' | 'PATCH',
    body?: object,
    timeoutMs = 15000,
  ): Promise<Record<string, unknown>> {
    if (!this.authToken) throw new Error('Please sign in to continue.');
    return this.authRequest(path, method, body, timeoutMs);
  }

  async submitDesignWork(
    day: number,
    submission: string,
    filename: string,
    media?: Blob,
  ) {
    if (!this.authToken) throw new Error('Please sign in to submit your work.');
    const route = `/api/study/design/days/${day}/submission/${submission}?filename=${encodeURIComponent(filename)}`;
    return this.authRequest(route, 'PUT', undefined, 10 * 60 * 1000, media);
  }

  private async authRequest(
    path: string,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    body?: object,
    timeoutMs = 15000,
    media?: Blob,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.gatewayUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type':
            method === 'PUT' ? 'application/octet-stream' : 'application/json',
          ...(this.authToken
            ? { Authorization: `Bearer ${this.authToken}` }
            : {}),
        },
        body: media ?? (body ? JSON.stringify(body) : undefined),
      }).catch((error: unknown) => {
        const host = new URL(this.gatewayUrl).origin;
        const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
        const code =
          typeof cause?.code === 'string' && /^[A-Z0-9_]+$/.test(cause.code)
            ? ` (${cause.code})`
            : '';
        const message = controller.signal.aborted
          ? `The Coco backend at ${host} took too long to respond. Please try again.`
          : `Could not connect to the Coco backend at ${host}${code}. Check your connection, VPN, and configured gateway URL, then try again.`;
        throw new Error(message, { cause: error });
      });
      let result: Record<string, unknown> = {};
      try {
        result = (await response.json()) as Record<string, unknown>;
      } catch {
        if (response.ok)
          throw new Error('The Coco backend returned an invalid response.');
      }
      if (!response.ok)
        throw new GatewayHttpError(
          response.status,
          gatewayErrorMessage(result.detail, response.status),
        );
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }
}
