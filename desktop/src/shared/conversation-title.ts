/** Labels reserved for a chat that has not acquired a topic yet. */
export function isPlaceholderTitle(title?: string): boolean {
  return (
    typeof title !== 'string' ||
    !title.trim() ||
    ['general help session', 'new chat', '[voice message]'].includes(
      title.trim().toLowerCase(),
    )
  );
}

export function deriveConversationTitle(
  problem: string,
  messages: { role: string; text: string }[],
): string {
  const normalizedProblem = problem.replace(/\s+/g, ' ').trim();
  const firstUserMessage =
    messages.find((message) => message.role === 'user' && message.text.trim())
      ?.text ?? '';
  const candidate =
    normalizedProblem && !isPlaceholderTitle(normalizedProblem)
      ? normalizedProblem
      : firstUserMessage;
  const cleaned = candidate
    .replace(/[`#>*_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'General help session';
  if (cleaned.length <= 72) return cleaned;
  const shortened = cleaned.slice(0, 72);
  const lastSpace = shortened.lastIndexOf(' ');
  return `${shortened.slice(0, lastSpace >= 48 ? lastSpace : 72).trim()}…`;
}

/** Preserve named topics while upgrading draft labels from the first user turn. */
export function conversationTitle(
  problem: string,
  messages: { role: string; text: string }[],
  existing?: string,
): string {
  return isPlaceholderTitle(existing)
    ? deriveConversationTitle(problem, messages)
    : existing!;
}
