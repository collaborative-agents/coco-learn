import type WorkspacePermissions from './workspace-permissions';
import type CommandApprovalRules from './command-approval-rules';
import fs from 'fs';
import path from 'path';
import { loadPiRuntime } from './pi-runtime-loader';
import { mcpRevision } from './mcp-connections';
import runtimeSkills from './bundled-skills';
import { app } from 'electron';
import type { AgentContextSnapshot } from '../../shared/agent-context';
import PiEventTranslator from './pi-events';
import type { TutorStreamEvent } from './tutor-stream';
import ActiveRunClock from './active-run-clock';
import type { PermissionRequest } from '../../shared/agent-execution';
import AgentPermissions, { type ActionApproval } from './agent-permissions';

export interface SessionContextInput {
  model: string;
  scenario: string;
  problem: string;
  user_name: string;
  ai_tools: string[];
  memory: string;
  messages: { role: string; text: string }[];
}

interface AgentContext {
  model: string;
  instructions: string;
  profile: string;
  history: string[];
  tools: unknown[];
}
interface Runtime {
  getContextUsage(): { tokens: number | null; contextWindow: number } | undefined;
  getContextSnapshot(): AgentContextSnapshot | null;
  subscribe(listener: (event: unknown) => void): () => void;
  prompt(text: string, images: string[], context: AgentContext): Promise<void>;
  setHistoryLength(length: number): void;
  answerQuestion(toolCallId: string, response: unknown): void;
  abort(): Promise<void>;
  dispose(): Promise<void> | void;
}

export default class PiHarness {
  constructor(private readonly workspacePermissions?: WorkspacePermissions) {}

  private runtime?: Runtime;

  private autoModeSession?: string;

  private key = '';

  private workspaceGrant?: string;

  private workspaceDirectory?: string;

  private revokingWorkspace = false;

  hasWorkspaceAccess(directory: string) {
    try {
      return this.workspacePermissions
        ? this.workspacePermissions.hasWorkspace(directory)
        : this.workspaceGrant === fs.realpathSync(directory);
    } catch {
      return false;
    }
  }

  usesWorkspace(directory: string) {
    return this.workspaceDirectory === fs.realpathSync(directory);
  }

  async revokeWorkspaceAccess(directory = this.workspaceGrant) {
    if (directory) this.workspacePermissions?.revokeWorkspace(directory);
    this.revokingWorkspace = true;
    try {
      this.workspaceGrant = undefined;
      await this.dispose();
    } finally {
      this.revokingWorkspace = false;
    }
  }

  private active?: {
    sessionId: string;
    requestId: string;
    stopped: boolean;
    controller: AbortController;
    permissions: AgentPermissions;
    game?: { schema: object; designCharacter?: (description: string) => Promise<unknown>; inspectArtwork?: () => Promise<{contactSheet: string; scene: string; groundingCode: string; description?: string}>; updateTheme: (changes: unknown) => unknown };
    workspaceApproval?: Promise<boolean>;
  };

  getContextUsage() {
    return this.runtime?.getContextUsage() ?? null;
  }

  getContextSnapshot(sessionId: string) {
    if (!this.runtime || !this.key || JSON.parse(this.key)[0] !== sessionId)
      return null;
    return this.runtime.getContextSnapshot();
  }

  get busy() {
    return Boolean(this.active);
  }

  answerQuestion(toolCallId: string, response: unknown) {
    if (!this.active || this.active.stopped)
      throw new Error('This run is no longer active.');
    this.runtime?.answerQuestion(toolCallId, response);
  }

  answerPermission(id: string, allow: unknown) {
    if (!this.active || this.active.stopped)
      throw new Error('This run is no longer active.');
    this.active.permissions.answer(id, allow);
    if (allow === 'auto') this.autoModeSession = this.active.sessionId;
  }

  async abort(requestId?: string) {
    if (!this.active || (requestId && requestId !== this.active.requestId))
      return;
    this.autoModeSession = undefined;
    this.active.stopped = true;
    this.active.controller.abort();
    await this.runtime?.abort();
  }

  async dispose() {
    this.autoModeSession = undefined;
    this.workspaceGrant = undefined;
    this.workspaceDirectory = undefined;
    await this.abort();
    await this.runtime?.dispose();
    this.runtime = undefined;
    this.key = '';
  }

  async run(options: {
    instructions?: string;
    game?: { schema: object; designCharacter?: (description: string) => Promise<unknown>; inspectArtwork?: () => Promise<{contactSheet: string; scene: string; groundingCode: string; description?: string}>; updateTheme: (changes: unknown) => unknown };
    onPermission?: (request: PermissionRequest) => void;
    recordTurn?: boolean;
    requestId: string;
    sessionId: string;
    directory: string;
    tutorUrl: string;
    token: string;
    text: string;
    images: string[];
    audioData?: string;
    approvalRules?: CommandApprovalRules;
    curatedSkills?: { paths: string[]; revision: string };
    training?: {
      tools: 'none' | 'bash' | 'read' | 'game';
      instructions: string;
      persist?: boolean;
    };
    context: SessionContextInput;
    emit: (event: TutorStreamEvent) => void;
  }) {
    if (this.revokingWorkspace)
      throw new Error('Workspace access is changing. Please try again.');
    if (this.active)
      throw new Error('Coco is already working. Stop the current run first.');
    const translator = new PiEventTranslator(options.emit);
    const clock = new ActiveRunClock([{ after: 30 * 60_000, action: () => { void this.abort(options.requestId); } }]);
    if (this.autoModeSession !== options.sessionId) this.autoModeSession = undefined;
    const active = {
      sessionId: options.sessionId,      requestId: options.requestId,
      game: options.game,
      stopped: false,
      controller: new AbortController(),
      permissions: new AgentPermissions(
        (request) => { clock.permission(request.id, request.status === 'pending'); options.onPermission?.(request); translator.permission(request); },
        options.training ? undefined : options.approvalRules,
        this.workspacePermissions,
        this.autoModeSession === options.sessionId,
      ),
    };
    this.active = active;
    let unsubscribe: (() => void) | undefined;
    let usageModel = 'Unknown model';

    const request = async (route: string, body?: unknown) => {
      let response: Response;
      try {
        response = await fetch(`${options.tutorUrl}/agent/${route}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            Authorization: `Bearer ${options.token}`,
            'Content-Type': 'application/json',
            'X-Coco-Session': options.sessionId,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.any([
            active.controller.signal,
            AbortSignal.timeout(route === 'transcribe' ? 120_000 : 30_000),
          ]),
        });
      } catch (error) {
        if (error instanceof TypeError)
          throw new Error('Coco’s local tutor service is unavailable. Restart Coco and try again.');
        throw error;
      }
      if (!response.ok)
        throw new Error(
          `Coco's agent service is unavailable (HTTP ${response.status}).`,
        );
      return response.json();
    };
    try {
      const cwd = fs.realpathSync(options.directory);
      if (!fs.statSync(cwd).isDirectory())
        throw new Error('Choose an existing working folder.');
      this.workspaceDirectory = cwd;
      const context: AgentContext = await request(
        `sessions/${encodeURIComponent(options.sessionId)}`,
        options.context,
      );
      if (
        !context ||
        typeof context.model !== 'string' ||
        typeof context.instructions !== 'string' ||
        typeof context.profile !== 'string' ||
        !Array.isArray(context.history) ||
        !Array.isArray(context.tools)
      )
        throw new Error('Coco’s local tutor service returned incomplete agent context. Restart Coco and try again.');
      usageModel = context.model;
      if (options.training) {
        context.instructions = options.training.instructions;
        context.profile = '';
        context.history = [];
        context.tools = [];
      }
      if (options.instructions) context.instructions += `\n\n${options.instructions}`;
      let userText = options.text;
      if (options.audioData) {
        const transcription = await request('transcribe', {
          audio_data: options.audioData,
        });
        userText = transcription.text;
        options.emit({ type: 'transcription', text: userText });
      }
      const skills = options.training
        ? undefined
        : runtimeSkills(
            path.join(
              app.isPackaged ? process.resourcesPath : app.getAppPath(),
              'assets',
            ),
            options.curatedSkills,
          );
      const key = JSON.stringify([
        options.sessionId,
        cwd,
        context.model,
        context.instructions,
        context.tools,
        options.tutorUrl,
        options.training,
        skills,
        mcpRevision(app.getPath('userData')),
      ]);
      if (!this.runtime || key !== this.key) {
        await this.runtime?.dispose();
        this.runtime = undefined;
        const runtimePath = app.isPackaged
          ? path.join(app.getAppPath(), 'agent', 'pi-runtime.mjs')
          : path.join(
              app.getAppPath(),
              'release',
              'app',
              'agent',
              'pi-runtime.mjs',
            );
        const { createRuntime } = await loadPiRuntime(runtimePath);
        this.runtime = await createRuntime({
          cwd,
          sessionId: options.sessionId,
          dataDir: app.getPath('userData'),
          tutorUrl: options.tutorUrl,
          token: options.token,
          context,
          toolMode: options.training?.tools,
          gameSchema: options.game?.schema,
          designGameCharacter: (description: string) => { if (!this.active?.game?.designCharacter || this.active.stopped) throw Error('The character artist is unavailable.'); return this.active.game.designCharacter(description); },
          inspectGameArtwork: () => { if (!this.active?.game?.inspectArtwork || this.active.stopped) throw Error('Artwork preview is unavailable.'); return this.active.game.inspectArtwork(); },
          updateGameTheme: (changes: unknown) => { if (!this.active?.game || this.active.stopped) throw Error('This game run is no longer active.'); return this.active.game.updateTheme(changes); },
          skillPaths: skills?.paths ?? [],
          persistTraining: options.training?.persist,
          requestWorkspaceAccess: async (signal?: AbortSignal) => {
            const run = this.active;
            if (!run || run.stopped || signal?.aborted) return false;
            if (options.training?.tools === 'game') return true; // Explicitly selected app-owned game workspace only.
            if (this.hasWorkspaceAccess(cwd)) return true;
            const workspaceSignal = signal
              ? AbortSignal.any([signal, run.controller.signal])
              : run.controller.signal;
            // Concurrent file calls share one workspace prompt for this run.
            run.workspaceApproval ??= run.permissions
              .request({ kind: 'workspace', directory: cwd }, workspaceSignal)
              .then((allowed) => {
                if (
                  !allowed ||
                  this.active !== run ||
                  run.stopped ||
                  workspaceSignal.aborted
                )
                  return false;
                this.workspaceGrant = cwd;
                return true;
              });
            const allowed = await run.workspaceApproval;
            return (
              allowed && this.active === run && !run.stopped && !signal?.aborted
            );
          },
          requestApproval: async (
            action: ActionApproval,
            signal?: AbortSignal,
          ) => {
            // Runtime instances survive turns: always bind approval to the
            // currently active run, never the run that created the runtime.
            const run = this.active;
            if (!run || run.stopped) return false;
            const approvalSignal = signal
              ? AbortSignal.any([signal, run.controller.signal])
              : run.controller.signal;
            const allowed = await run.permissions.request(
              {
                kind: action.fileAccess ? 'path' : 'action',
                fileAccess: action.fileAccess,
                directory: action.directory,
                tool: action.tool,
                arguments: action.arguments,
              },
              approvalSignal,
            );
            return (
              allowed &&
              this.active === run &&
              !run.stopped &&
              !approvalSignal.aborted
            );
          },
        });
        this.key = key;
      }
      const runtime = this.runtime!;
      unsubscribe = runtime.subscribe((event) => translator.handle(event));
      if (!active.stopped)
        await runtime.prompt(userText, options.images, context);
      const guidance = translator.finish(active.stopped);
      const metadata = translator.metadata();
      if (!active.stopped && options.recordTurn !== false) {
        const recorded = await request('turn', {
          user_text: userText,
          text: guidance,
          metrics: translator.metrics(context.model),
          ...metadata,
        });
        runtime.setHistoryLength(recorded.history_length);
      }
      options.emit({
        type: 'done',
        guidance,
        ...metadata,
        stopped: active.stopped,
        tool_calls: [...translator.calls.values()],
        activity: translator.activity,
        llm_metrics: translator.metrics(usageModel),
      });
    } catch (error) {
      if (active.stopped) {
        options.emit({
          type: 'done',
          guidance: translator.finish(true),
          stopped: true,
          llm_metrics: translator.metrics(usageModel),
          tool_calls: [...translator.calls.values()],
          activity: translator.activity,
        });
      } else {
        // Retain progress/tool output so failures do not erase completed work.
        try {
          translator.finish(false);
        } catch {
          /* original error below */
        }
        if (error instanceof Error)
          Object.assign(error, { llm_metrics: translator.metrics(usageModel) });
        throw error;
      }
    } finally {
      active.permissions.cancel();
      clock.stop();
      unsubscribe?.();
      if (this.active === active) this.active = undefined;
    }
  }
}
