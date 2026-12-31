import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ObservationBubble, {
  BubbleState,
} from '../renderer/components/ObservationBubble';

describe('ObservationBubble 4D suggestion pages', () => {
  const bubble: BubbleState = {
    status: 'inefficient',
    phrase: 'This task could be delegated.',
    fadingOut: false,
    scenario: 'ai_upskilling',
    suggestion: {
      kind: 'delegate',
      title: 'Description: give AI a precise task',
      prompt:
        'Stage: You are updating payroll.\nTask: Read the policy and update the spreadsheet.\nRules: Follow the rounding policy.',
      copyText:
        'Stage: You are updating payroll.\nTask: Read the policy and update the spreadsheet.\nRules: Follow the rounding policy.',
      targetTool: 'claude-cowork',
      availableTools: [
        { id: 'claude-cowork', label: 'Claude Cowork', category: 'agent' },
        { id: 'claude-code', label: 'Claude Code', category: 'agent' },
      ],
    },
  };

  it.each([
    ['Stage: Payroll Task: Check totals Rules: Round up', 3],
    ['Stage: Payroll Task: Check totals Rules:', 0],
    ['Please check the totals.', 0],
  ] as const)('handles prompt format %s', (prompt, count) => {
    const suggestion = { ...bubble.suggestion!, prompt };
    render(<ObservationBubble bubble={{ ...bubble, suggestion }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show me how →' }));
    expect(screen.queryAllByRole('term')).toHaveLength(count);
    if (!count) expect(screen.getByText(prompt)).toBeInTheDocument();
  });

  it('shows the concepts before the prompt and navigates in both directions', () => {
    render(<ObservationBubble bubble={bubble} />);

    expect(screen.getByText('Delegation')).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Claude Cowork.*Read the policy and update the spreadsheet/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/You are updating payroll.*Follow the rounding policy/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Stage: You are updating payroll/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Chat with Coco' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show me how →' }));

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Stage:', 'Task:', 'Rules:',
    ]);
    expect(
      screen.getAllByRole('definition').map((item) => item.textContent),
    ).toEqual([
      'You are updating payroll.',
      'Read the policy and update the spreadsheet.',
      'Follow the rounding policy.',
    ]);
    expect(
      screen.getByRole('button', { name: 'Chat with Coco' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Open Claude Cowork' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Open Claude Code' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Why' }));

    expect(screen.getByText('Delegation')).toBeInTheDocument();
  });
});

describe('ObservationBubble learning connections', () => {
  it('shows the AI-literacy connection before the action', () => {
    const why = "That's Diligence in practice: keeping approval with you gives you control over messages sent in your name.";
    render(<ObservationBubble bubble={{
      status: 'observing', phrase: 'Review sending permissions', fadingOut: false,
      scenario: 'ai_upskilling', suggestion: {
        kind: 'content', title: 'Choosing how messages get sent',
        body: 'You could keep draft-only mode until you have reviewed a few messages.',
        copyText: 'Keep draft-only mode.', fourDDimension: 'diligence',
        noticed: 'Your assistant is asking whether it can send automatically.',
        check: 'Choose which messages require your approval.', why,
      },
    }} />);
    expect(screen.getByText('Diligence')).toBeInTheDocument();
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(screen.queryByText(/You could keep draft-only/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show me how →' }));
    expect(screen.getByText(/You could keep draft-only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '← Why' }));
    expect(screen.getByText(why)).toBeInTheDocument();
  });

  it.each([
    ['delegation', 'Delegation'], ['description', 'Description'],
    ['discernment', 'Discernment'], ['diligence', 'Diligence'],
  ] as const)('respects the selected %s competency in the fallback overview', (dimension, label) => {
    render(<ObservationBubble bubble={{
      status: 'observing', phrase: 'A useful check', fadingOut: false,
      scenario: 'ai_upskilling', suggestion: {
        kind: 'content', title: 'A useful check', body: 'Compare the result with your requirements.',
        copyText: 'Compare the result.', fourDDimension: dimension,
      },
    }} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('keeps the learning connection when the observation summary is absent', () => {
    const why = 'Description connects the requested tone to the audience the draft needs to reach.';
    render(<ObservationBubble bubble={{
      status: 'observing', phrase: 'Clarify the audience', fadingOut: false,
      scenario: 'ai_upskilling', suggestion: {
        kind: 'delegate', title: 'Clarify the audience', prompt: 'Stage: ...\nTask: ...\nRules: ...',
        copyText: 'Stage: ...', fourDDimension: 'description', why,
      },
    }} />);
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText(why)).toBeInTheDocument();
  });
});

describe('ObservationBubble controls', () => {
  afterEach(() => {
    delete (window as any).electron;
  });

  it('shows only the dismiss control after a suggestion is revealed', () => {
    render(
      <ObservationBubble
        bubble={{
          status: 'progress',
          phrase: 'Preparing a summary',
          fadingOut: false,
          suggestion: {
            kind: 'content',
            title: 'Research summary',
            body: 'A copy-ready summary.',
            copyText: 'A copy-ready summary.',
          },
        }}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Why no suggestion?'),
    ).not.toBeInTheDocument();
  });

  it('offers View reply and dismiss on an execution completion reminder', () => {
    const onViewConversation = jest.fn();
    const onDismiss = jest.fn();
    render(
      <ObservationBubble
        bubble={{
          status: 'progress',
          phrase: '',
          fadingOut: false,
          tutorMessage: 'Your reply is ready.',
          agentReply: { sessionId: 'session', requestId: 'request' },
        }}
        onViewConversation={onViewConversation}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByText('Reply ready')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View reply →' }));
    expect(onViewConversation).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps passive help collapsed without an external tooltip', () => {
    render(
      <ObservationBubble
        bubble={{
          status: 'progress',
          phrase: 'Watching for useful moments',
          fadingOut: false,
        }}
      />,
    );

    expect(
      screen.getByLabelText('Why no suggestion?'),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens the help text inside the card and closes it for the next bubble', () => {
    const passive = (phrase: string): BubbleState => ({
      status: 'progress',
      phrase,
      fadingOut: false,
    });
    const { rerender } = render(
      <ObservationBubble bubble={passive('Watching for useful moments')} />,
    );
    const help = /No proactive suggestion right now/;
    expect(screen.queryByText(help)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Why no suggestion?' }),
    );
    expect(
      screen.getByText(help).closest('.observation-bubble'),
    ).not.toBeNull();

    rerender(<ObservationBubble bubble={passive('Making steady progress')} />);
    expect(screen.queryByText(help)).not.toBeInTheDocument();
  });

  it('allows an accidental suggestion rating to be corrected', () => {
    const sendMessage = jest.fn();
    (window as any).electron = { ipcRenderer: { sendMessage } };
    render(
      <ObservationBubble
        bubble={{
          observationId: 'obs-1',
          status: 'progress',
          phrase: 'Preparing a summary',
          fadingOut: false,
          suggestion: {
            kind: 'content',
            title: 'Research summary',
            body: 'A copy-ready summary.',
            copyText: 'A copy-ready summary.',
          },
        }}
      />,
    );

    const good = screen.getByRole('button', { name: 'Good suggestion' });
    const bad = screen.getByRole('button', { name: 'Not helpful' });
    fireEvent.click(good);
    expect(good).toHaveAttribute('aria-pressed', 'true');
    expect(bad).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(bad);
    expect(good).toHaveAttribute('aria-pressed', 'false');
    expect(bad).toHaveAttribute('aria-pressed', 'true');
    expect(sendMessage).toHaveBeenCalledWith(
      'training-feedback',
      expect.objectContaining({
        kind: 'thumbs_down',
        previous_kind: 'thumbs_up',
        observation_id: 'obs-1',
      }),
    );
  });

  it('offers Run with Coco for delegation without selected tools', () => {
    const onRun = jest.fn();
    render(
      <ObservationBubble
        onRunSuggestion={onRun}
        onChatAboutSuggestion={jest.fn()}
        bubble={{
          status: 'inefficient',
          phrase: 'Delegate this task',
          fadingOut: false,
          suggestion: {
            kind: 'delegate',
            title: 'Ask an AI tool',
            prompt: 'Explain this error.',
            copyText: 'Explain this error.',
            targetTool: 'coco',
            availableTools: [],
          },
        }}
      />,
    );

    const actions = screen
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(actions).toContain('Run with Coco');
    expect(actions).not.toContain('Chat with Coco');
    expect(actions).not.toContain('Copy prompt');
    expect(actions).not.toContain('Open ChatGPT');
    fireEvent.click(screen.getByRole('button', { name: 'Run with Coco' }));
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(actions).not.toContain('Open Claude');
    expect(actions).not.toContain('Open Coco Chat');
  });
});
