import type {
  AgentActivity,
  PermissionRequest,
} from '../../shared/agent-execution';
import type { TutorToolCall } from '../../renderer/components/observation-types';
import type { TutorStreamEvent } from './tutor-stream';
import {
  splitReplyMetadata,
  visibleReplyText,
  type ReplyMetadata,
} from './reply-metadata';

/** Converts pi's multi-message turn into Coco's ordered activity + final reply. */
export default class PiEventTranslator {
  /** The reply as shown to the user: 4D metadata tags are held back. */
  text = '';

  private raw = '';

  activity: AgentActivity[] = [];

  calls = new Map<string, TutorToolCall>();

  error?: string;

  private readonly startedAt = Date.now();

  private inputTokens = 0;

  private outputTokens = 0;

  private usageSeen = false;

  private usageMissing = false;

  metrics(model: string) {
    return {
      model,
      operation: 'pi_agent',
      success: !this.error,
      ...(this.usageSeen && !this.usageMissing
        ? {
            prompt_tokens: this.inputTokens,
            completion_tokens: this.outputTokens,
            total_tokens: this.inputTokens + this.outputTokens,
          }
        : {}),
      duration_ms: Date.now() - this.startedAt,
    };
  }

  private readonly emit: (event: TutorStreamEvent) => void;

  constructor(emit: (event: TutorStreamEvent) => void) {
    this.emit = emit;
  }

  private publish() {
    this.emit({
      type: 'agent_activity',
      activity: [...this.activity],
      text: this.text,
    });
  }

  permission(request: PermissionRequest) {
    const index = this.activity.findIndex(
      (item) => item.kind === 'permission' && item.request.id === request.id,
    );
    const item: AgentActivity = { kind: 'permission', request };
    if (index < 0) this.activity.push(item);
    else this.activity[index] = item;
    this.publish();
  }

  handle(event: any) {
    if (
      event.type === 'message_update' &&
      event.assistantMessageEvent?.type === 'text_delta'
    ) {
      this.raw += event.assistantMessageEvent.delta;
      const visible = visibleReplyText(this.raw);
      const text = visible.slice(this.text.length);
      this.text = visible;
      if (text) this.emit({ type: 'text_delta', text });
    } else if (
      event.type === 'message_end' &&
      event.message?.role === 'assistant'
    ) {
      const { usage } = event.message;
      this.usageSeen = true;
      if (
        !usage ||
        !Number.isFinite(usage.input) ||
        !Number.isFinite(usage.output)
      )
        this.usageMissing = true;
      this.inputTokens +=
        (usage?.input ?? 0) +
        (usage?.cacheRead ?? 0) +
        (usage?.cacheWrite ?? 0);
      this.outputTokens += usage?.output ?? 0;
      if (event.message.stopReason === 'length') {
        this.error = 'The model reached its response limit before finishing. Your idea is still here; retry the run or choose another model.';
      } else if (event.message.stopReason === 'error') {
        this.error =
          event.message.errorMessage ||
          'The agent could not complete this request.';
      }
    } else if (event.type === 'auto_retry_start') {
      this.error = undefined;
      this.activity.push({
        kind: 'message',
        text: `Retrying the model (${event.attempt}/${event.maxAttempts})…`,
      });
      this.publish();
    } else if (event.type === 'compaction_start') {
      this.activity.push({
        kind: 'message',
        text: 'Condensing earlier context so I can keep working…',
      });
      this.publish();
    } else if (event.type.startsWith('tool_execution_')) {
      if (event.type === 'tool_execution_start') {
        if (this.text.trim())
          this.activity.push({ kind: 'message', text: this.text });
        this.text = '';
        this.raw = '';
      }
      const previous = this.calls.get(event.toolCallId);
      const rawResult = event.result ?? event.partialResult;
      const output = rawResult?.content
        ?.filter((part: any) => part.type === 'text')
        .map((part: any) => part.text)
        .join('\n');
      const call: TutorToolCall = {
        id: event.toolCallId,
        name: event.toolName,
        arguments: event.args ?? previous?.arguments ?? {},
        status: event.type === 'tool_execution_end' ? 'completed' : 'running',
        ...(rawResult
          ? {
              result: {
                ...rawResult.details,
                output: output?.slice(-24000),
                ...(event.isError ? { error: output || 'Tool failed' } : {}),
              },
            }
          : {}),
      };
      if (event.isError) call.status = 'error';
      this.calls.set(call.id, call);
      const index = this.activity.findIndex(
        (item) => item.kind === 'tool' && item.call.id === call.id,
      );
      if (index < 0) this.activity.push({ kind: 'tool', call });
      else this.activity[index] = { kind: 'tool', call };
      this.publish();
    }
  }

  finish(stopped: boolean) {
    this.activity = this.activity.map((item) => {
      if (item.kind !== 'tool' || item.call.status !== 'running') return item;
      const call: TutorToolCall = {
        ...item.call,
        status: 'error',
        result: { error: stopped ? 'Stopped' : 'Interrupted' },
      };
      this.calls.set(call.id, call);
      return { kind: 'tool', call };
    });
    const reply = splitReplyMetadata(this.raw);
    this.text = reply.text;
    this.replyMetadata = reply.metadata;
    this.publish();
    if (this.error && !stopped) throw new Error(this.error);
    return this.text || (stopped ? 'Stopped.' : 'Done.');
  }

  private replyMetadata: ReplyMetadata = {};

  /** 4D metadata the agent appended to its reply, once the turn finished. */
  metadata(): ReplyMetadata {
    return this.replyMetadata;
  }
}
