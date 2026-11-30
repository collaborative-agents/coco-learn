import { conversationTitle } from './conversation-title';

test('replaces a draft tab label as soon as the first user turn arrives', () => {
  const first = { role: 'user', text: 'Help me review this pull request' };
  for (const placeholder of [
    undefined,
    '',
    'New chat',
    'General help session',
  ]) {
    expect(
      conversationTitle('General help session', [first], placeholder),
    ).toBe('Help me review this pull request');
  }
  expect(conversationTitle('General help session', [], 'New chat')).toBe(
    'General help session',
  );
});

test('keeps a named topic stable as later turns and replies arrive', () => {
  expect(
    conversationTitle(
      'General help session',
      [{ role: 'user', text: 'A follow-up question' }],
      'Review a pull request',
    ),
  ).toBe('Review a pull request');
  expect(
    conversationTitle('Chapter 2 · Context', [{ role: 'user', text: 'Start' }]),
  ).toBe('Chapter 2 · Context');
});
