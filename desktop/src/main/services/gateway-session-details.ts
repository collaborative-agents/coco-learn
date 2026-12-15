import isQuestConversation from '../../shared/quest-conversations';
import type { GatewaySessionRegistration } from './gateway-client';

/**
 * How a saved conversation should be registered on the Gateway when its first
 * message write finds no registered session. Agent 101 chapter chats are kept
 * separable from tutoring sessions; other conversations use the defaults.
 */
export default function gatewaySessionDetails(
  conversation:
    | { problem: string; createdAt: number; agent101Quest?: boolean }
    | undefined,
): GatewaySessionRegistration | undefined {
  if (!conversation || !isQuestConversation(conversation)) return undefined;
  return {
    sessionKind: 'agent101_chapter',
    startMessage: conversation.problem,
    startedAt: new Date(conversation.createdAt),
  };
}
