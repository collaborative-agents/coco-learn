import { splitReplyMetadata, visibleReplyText } from './reply-metadata';

const reply =
  'Check the totals before you send this.\n\n' +
  '<four_d_dimension>discernment</four_d_dimension>\n' +
  '<teaching_depth>introduce</teaching_depth>';

test('streams only the answer while tags arrive, and never takes text back', () => {
  let shown = '';
  for (let end = 1; end <= reply.length; end += 1) {
    const visible = visibleReplyText(reply.slice(0, end));
    expect(visible.startsWith(shown)).toBe(true);
    expect(visible).not.toMatch(/<(f|t)/);
    shown = visible;
  }
  expect(shown.trimEnd()).toBe('Check the totals before you send this.');
});

test('releases a "<" that turns out not to start a metadata tag', () => {
  expect(visibleReplyText('Use a <')).toBe('Use a ');
  expect(visibleReplyText('Use a <di')).toBe('Use a <di');
  expect(visibleReplyText('if a < b')).toBe('if a < b');
});

test('splits the finished reply into text and validated metadata', () => {
  expect(splitReplyMetadata(reply)).toEqual({
    text: 'Check the totals before you send this.',
    metadata: { four_d_dimension: 'discernment', teaching_depth: 'introduce' },
  });
  expect(
    splitReplyMetadata(
      'Done.\n<four_d_dimension> Diligence </four_d_dimension>',
    ).metadata,
  ).toEqual({ four_d_dimension: 'diligence' });
});

test('drops "none" and unknown values, and plain replies pass through', () => {
  expect(
    splitReplyMetadata(
      'Fixed.\n<four_d_dimension>none</four_d_dimension>\n<teaching_depth>not_applicable</teaching_depth>',
    ),
  ).toEqual({ text: 'Fixed.', metadata: { teaching_depth: 'not_applicable' } });
  expect(splitReplyMetadata('Plain answer.')).toEqual({
    text: 'Plain answer.',
    metadata: {},
  });
});

test('shows a reply that talks about the tags, and still reads its trailing block', () => {
  const talking =
    'This reply includes the trailing `<four_d_dimension>` and ' +
    '`<teaching_depth>` tags.\n\nFor example ' +
    '<four_d_dimension>discernment</four_d_dimension> marks a check.\n\n' +
    '### 2. Next\nMore text.\n\n' +
    '<four_d_dimension>diligence</four_d_dimension>\n' +
    '<teaching_depth>reinforce</teaching_depth>\n';
  let shown = '';
  for (let end = 1; end <= talking.length; end += 1) {
    const visible = visibleReplyText(talking.slice(0, end));
    expect(visible.startsWith(shown)).toBe(true);
    shown = visible;
  }
  const body = talking.slice(
    0,
    talking.indexOf('\n\n<four_d_dimension>diligence'),
  );
  expect(shown.trimEnd()).toBe(body);
  expect(splitReplyMetadata(talking)).toEqual({
    text: body,
    metadata: { four_d_dimension: 'diligence', teaching_depth: 'reinforce' },
  });
});

test('hides a tag the model left unfinished', () => {
  expect(splitReplyMetadata('Answer.\n<four_d_dimension>deleg').text).toBe(
    'Answer.',
  );
});
