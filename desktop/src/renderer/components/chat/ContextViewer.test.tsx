import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ContextViewer from './ContextViewer';
import ContextViewerAccess from './ContextViewerAccess';
import ContextComposition from './ContextComposition';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
});

test('shows estimated tokens instead of a percentage when capacity is unknown', async () => {
  const invoke = jest.fn().mockResolvedValue({
    tokens: 600000,
    contextWindow: 500000,
    contextWindowSource: 'fallback',
    estimated: true,
  });
  (window as any).electron = { ipcRenderer: { invoke } };
  render(<ContextViewer sessionId="router-alias" />);
  expect(
    await screen.findByRole('button', { name: /model capacity unknown/ }),
  ).toHaveTextContent('≈ 600,000 tokens');
  expect(screen.queryByText('120%')).not.toBeInTheDocument();
});

test('explains estimated usage above a known configured capacity', () => {
  render(
    <ContextComposition
      snapshot={{
        computedAt: '',
        estimatedTokens: 600000,
        categories: [],
        reported: {
          tokens: 600000,
          contextWindow: 500000,
          contextWindowSource: 'catalog',
          estimated: true,
        },
      }}
    />,
  );
  expect(screen.getByText(/≈ 600,000 tokens/)).toBeInTheDocument();
  expect(
    screen.getByText(
      /does not confirm that the provider's context limit was exceeded/,
    ),
  ).toBeInTheDocument();
});

test('never labels the fallback reference as model capacity in the detailed view', () => {
  render(
    <ContextComposition
      snapshot={{
        computedAt: '',
        estimatedTokens: 600000,
        categories: [],
        reported: {
          tokens: 600000,
          contextWindow: 500000,
          contextWindowSource: 'fallback',
          estimated: true,
        },
      }}
    />,
  );
  expect(screen.getByText(/Model capacity unknown/)).toBeInTheDocument();
  expect(screen.queryByText(/120.0%/)).not.toBeInTheDocument();
});

test('opens session-scoped analysis on demand and restores focus on close', async () => {
  const invoke = jest.fn().mockResolvedValue({
    estimatedTokens: 120,
    reported: { contextWindow: 64000 },
    categories: [
      {
        id: 'tools',
        label: 'Tools',
        tokens: 120,
        entries: [
          { breadcrumb: ['bash'], tokens: 120, text: 'Tool schema content' },
        ],
      },
    ],
  });
  (window as any).electron = { ipcRenderer: { invoke } };
  render(<ContextViewer sessionId="saved-session" />);
  expect(invoke).not.toHaveBeenCalledWith(
    'get-agent-context',
    expect.anything(),
  );
  const button = screen.getByRole('button', { name: 'Context' });
  fireEvent.click(button);
  expect(await screen.findByText('Tool schema content')).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('get-agent-context', 'saved-session');
  expect(screen.getByRole('dialog')).toHaveAttribute('open');
  expect(
    screen.getByText('Tool schema content').closest('details'),
  ).not.toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: 'Close context' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(button).toHaveFocus();
});

test('reads context again when reopened after a failed read', async () => {
  const invoke = jest
    .fn()
    .mockResolvedValueOnce({ tokens: 48000, contextWindow: 64000 })
    .mockRejectedValueOnce(new Error('Read failed'))
    .mockResolvedValueOnce(null);
  (window as any).electron = { ipcRenderer: { invoke } };
  render(<ContextViewer sessionId="archive" />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Context, 75% used' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Read failed');
  fireEvent.click(screen.getByRole('button', { name: 'Close context' }));
  fireEvent.click(screen.getByRole('button', { name: 'Context, 75% used' }));
  expect(
    await screen.findByText(/Send a message in this session/),
  ).toBeInTheDocument();
});

test('hints at Chapter 2 while locked and opens only after completion', async () => {
  const invoke = jest.fn().mockResolvedValue(null);
  (window as any).electron = { ipcRenderer: { invoke } };
  const { rerender } = render(
    <ContextViewerAccess.Provider value={false}>
      <ContextViewer sessionId="practice" />
    </ContextViewerAccess.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Context' }));
  expect(screen.getByRole('status')).toHaveTextContent('Complete Chapter 2');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith(
    'get-agent-context',
    expect.anything(),
  );
  rerender(
    <ContextViewerAccess.Provider value>
      <ContextViewer sessionId="practice" />
    </ContextViewerAccess.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Context' }));
  await screen.findByText(/Send a message in this session/);
  expect(invoke).toHaveBeenCalledWith('get-agent-context', 'practice');
});
