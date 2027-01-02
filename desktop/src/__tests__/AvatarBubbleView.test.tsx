import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import AvatarBubbleView from '../renderer/components/AvatarBubbleView';

const setup = () => {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = {
    ipcRenderer: {
      on: (channel: string, callback: (...args: unknown[]) => void) => {
        listeners.set(channel, callback);
        return () => listeners.delete(channel);
      },
      sendMessage,
      invoke: jest.fn(),
    },
  };
  const { container } = render(<AvatarBubbleView />);
  const showBubble = (bubble: unknown, maxHeight = 600) =>
    act(() => listeners.get('avatar-bubble-state')?.({ bubble, maxHeight }));
  return { listeners, sendMessage, container, showBubble };
};

const stuckBubble = {
  status: 'stuck',
  phrase: 'Been on this for a bit',
  fadingOut: false,
  showHelpButton: true,
  observationId: 'obs-1',
};

describe('AvatarBubbleView', () => {
  it('draws the bubble main sends and reports its size', () => {
    const { sendMessage, showBubble } = setup();
    showBubble(stuckBubble);
    expect(screen.getByText('Been on this for a bit')).toBeInTheDocument();
    expect(sendMessage).toHaveBeenCalledWith(
      'avatar-bubble-size',
      expect.objectContaining({ width: expect.any(Number) }),
    );
  });

  it('sends clicks to the avatar renderer', () => {
    const { sendMessage, showBubble } = setup();
    showBubble(stuckBubble);
    fireEvent.click(screen.getByRole('button', { name: 'Help me with this' }));
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'help');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'dismiss');
  });

  it('keeps Explore later distinct from closing the tip', () => {
    const { sendMessage, showBubble } = setup();
    showBubble({status:'observing', phrase:'Want to make it yours?', fadingOut:false,
      runnerTutorial:{sessionId:'game', action:'customize'},
      guide:{label:'KEEP EXPLORING', secondaryAction:'show-around', secondaryActionLabel:'No, show me around', dismissible:true},
    });
    fireEvent.click(screen.getByRole('button', {name:'No, show me around'}));
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'secondary');
    expect(sendMessage).not.toHaveBeenCalledWith('avatar-bubble-event', 'dismiss');
  });

  it('ignores a hover left over from the last bubble until the mouse moves', () => {
    const { container, showBubble } = setup();
    const view = container.querySelector('.avatar-bubble-view')!;
    showBubble(stuckBubble);
    expect(view).not.toHaveClass('is-pointer-live');

    fireEvent.mouseMove(view, { screenX: 400, screenY: 300 });
    expect(view).toHaveClass('is-pointer-live');
    showBubble({ ...stuckBubble, fadingOut: true });
    expect(view).toHaveClass('is-pointer-live');

    showBubble(null);
    showBubble({ ...stuckBubble, observationId: 'obs-2' });
    expect(view).not.toHaveClass('is-pointer-live');
    // Chromium's mousemove for the new content under a resting cursor.
    fireEvent.mouseMove(view, { screenX: 400, screenY: 300 });
    expect(view).not.toHaveClass('is-pointer-live');
    fireEvent.mouseMove(view, { screenX: 404, screenY: 301 });
    expect(view).toHaveClass('is-pointer-live');
  });

  it('paces the task through pet messages and keeps the final prompt until the end', () => {
    const { sendMessage, showBubble } = setup();
    showBubble({ status: 'observing', phrase: '', fadingOut: false, gettingStarted: { articleId: null, phase: 'intro' } });
    fireEvent.click(screen.getByRole('button', { name: /Choose an article/i }));
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'chat');
    showBubble({ status: 'observing', phrase: '', fadingOut: false, gettingStarted: { articleId: 'ai-copilot', phase: 'reading' } });
    expect(screen.getByText(/Take your time with it/)).toBeInTheDocument();
    showBubble({ status: 'observing', phrase: '', fadingOut: false, gettingStarted: { articleId: 'ai-copilot', phase: 'first' } });
    expect(screen.getByText(/Article: AI as a thinking partner/)).toBeInTheDocument();
    expect(screen.getByText(/Why it works/)).toBeInTheDocument();
    expect(screen.queryByText(/Create a beautiful, responsive, animated HTML page/)).not.toBeInTheDocument();
    showBubble({ status: 'observing', phrase: '', fadingOut: false, gettingStarted: { articleId: 'ai-copilot', phase: 'create' } });
    expect(screen.getByText(/Create a beautiful, responsive, animated HTML page/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Go to Chat/i }));
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'chat');
  });

  it('catches the mouse only while it is over the card', () => {
    const { sendMessage, container, showBubble } = setup();
    showBubble(stuckBubble);
    const card = container.querySelector('.observation-bubble')!;
    fireEvent.mouseEnter(card);
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-pointer', {
      inside: true,
    });
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'enter');
    fireEvent.mouseLeave(card);
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-pointer', {
      inside: false,
    });
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-event', 'leave');
  });

  it("flips the tail when main places the bubble on Coco's right", () => {
    const { listeners, container, showBubble } = setup();
    showBubble(stuckBubble);
    expect(container.querySelector('.avatar-bubble-view')).toHaveClass(
      'is-left',
    );
    act(() => listeners.get('avatar-bubble-placement')?.({ side: 'right' }));
    expect(container.querySelector('.avatar-bubble-view')).toHaveClass(
      'is-right',
    );
  });

  it('limits a tall suggestion to the height main allows', () => {
    const { container, showBubble } = setup();
    showBubble(stuckBubble, 480);
    expect(
      (
        container.querySelector('.avatar-bubble-view') as HTMLElement
      ).style.getPropertyValue('--bubble-max-height'),
    ).toBe('480px');
  });

  it('clears the bubble when main sends none', () => {
    const { sendMessage, showBubble } = setup();
    showBubble(stuckBubble);
    showBubble(null);
    expect(
      screen.queryByText('Been on this for a bit'),
    ).not.toBeInTheDocument();
    expect(sendMessage).toHaveBeenLastCalledWith('avatar-bubble-pointer', {
      inside: false,
    });
  });
});

it('reports the painted observation ID when advice replaces a visible bubble', async () => {
  jest.useFakeTimers();
  try {
    const { sendMessage, showBubble } = setup();
    showBubble({ ...stuckBubble, observationId: undefined });
    showBubble(stuckBubble);
    expect(sendMessage).not.toHaveBeenCalledWith('avatar-bubble-painted', 'obs-1');
    await act(async () => { jest.advanceTimersByTime(64); });
    expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-painted', 'obs-1');
  } finally { jest.useRealTimers(); }
});
