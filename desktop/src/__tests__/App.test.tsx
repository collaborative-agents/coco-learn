import { learningIntroduction } from '../shared/learning-introduction';
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import App from '../renderer/App';
import ObservationBubble, {
  type BubbleState,
} from '../renderer/components/ObservationBubble';

// The bubble most recently sent to the bubble window.
const lastBubbleState = (sendMessage: jest.Mock) =>
  sendMessage.mock.calls
    .filter(([channel]) => channel === 'avatar-bubble-state')
    .at(-1)?.[1]?.bubble;

const mistakeEvent = () => ({
  type: 'snapshot',
  observation: 'The user may have made an error.',
  status: 'mistake',
  ts: Date.now() / 1000,
});

describe('App', () => {
  it('should render', () => {
    expect(render(<App />)).toBeTruthy();
  });

  it('shows a calm bubble only when Coco moves into a calm status', () => {
    jest.useFakeTimers();
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const sendMessage = jest.fn();
    (window as any).electron = {
      ipcRenderer: {
        on: (channel: string, callback: (...args: unknown[]) => void) => {
          listeners.set(channel, callback);
          return () => listeners.delete(channel);
        },
        sendMessage,
        invoke: jest.fn().mockResolvedValue([]),
      },
    };
    render(<App />);
    const observe = (status: string) =>
      act(() => {
        listeners.get('observation-update')?.({
          type: 'snapshot',
          observation: 'The user is working on a report.',
          status,
          ts: Date.now() / 1000,
        });
      });
    const letBubbleFade = () =>
      act(() => {
        jest.advanceTimersByTime(30_000);
      });

    observe('progress');
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'progress' }),
    );
    letBubbleFade();
    expect(lastBubbleState(sendMessage)).toBeNull();

    observe('progress');
    expect(lastBubbleState(sendMessage)).toBeNull();
    // Only the fox follows a repeated calm status, and only for a while.
    const fox = document.getElementById('pet-image');
    expect(fox).not.toHaveClass('pet-image-awake');
    act(() => {
      jest.advanceTimersByTime(20_000);
    });
    expect(fox).toHaveClass('pet-image-awake');

    observe('observing');
    expect(lastBubbleState(sendMessage)).toBeNull();

    observe('stuck');
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'stuck' }),
    );
    observe('progress');
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'progress' }),
    );
    jest.useRealTimers();
  });

  it('clears an observation bubble when the system suspends', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    (window as any).electron = {
      ipcRenderer: {
        on: (channel: string, callback: (...args: unknown[]) => void) => {
          listeners.set(channel, callback);
          return () => listeners.delete(channel);
        },
        sendMessage: jest.fn(),
        invoke: jest.fn().mockResolvedValue([]),
      },
    };

    render(<App />);
    await waitFor(() => {
      expect(window.electron?.ipcRenderer.invoke).toHaveBeenCalledWith(
        'get-coco-sleep-mode',
      );
    });
    const { sendMessage } = window.electron!.ipcRenderer as any;
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'mistake' }),
    );

    act(() => listeners.get('system-suspend')?.());
    expect(lastBubbleState(sendMessage)).toBeNull();
  });

  it('clears proactive UI when the post-assessment starts', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    (window as any).electron = {
      ipcRenderer: {
        on: (channel: string, callback: (...args: unknown[]) => void) => {
          listeners.set(channel, callback);
          return () => listeners.delete(channel);
        },
        sendMessage: jest.fn(),
        invoke: jest.fn().mockResolvedValue([]),
      },
    };

    render(<App />);
    const { sendMessage } = window.electron!.ipcRenderer as any;
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'mistake' }),
    );

    act(() =>
      listeners.get('post-assessment-proactive-suppression')?.({
        active: true,
      }),
    );
    expect(lastBubbleState(sendMessage)).toBeNull();
  });

  const setupMenuIpc = (
    invoke: jest.Mock = jest.fn().mockResolvedValue({ sleeping: false }),
  ) => {
    const sendMessage = jest.fn();
    const listeners = new Map<string, (...args: unknown[]) => void>();
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(
          (channel: string, callback: (...args: unknown[]) => void) => {
            listeners.set(channel, callback);
            return () => listeners.delete(channel);
          },
        ),
        sendMessage,
        invoke,
      },
    };
    const chooseMenuItem = (action: string) =>
      act(() => listeners.get('avatar-menu-action')?.(action));
    return { sendMessage, listeners, chooseMenuItem };
  };

  it('keeps an explicitly started tutorial visible when proactive advice is suppressed or asleep', async()=>{
    const {listeners,sendMessage}=setupMenuIpc();render(<App/>);
    await act(async()=>listeners.get('runner-guide')?.({sessionId:'game',label:'LET’S PLAY',text:'A simple little game',action:'play',actionLabel:'Let’s play'}));
    await act(async()=>listeners.get('post-assessment-proactive-suppression')?.({active:true}));
    await act(async()=>listeners.get('coco-sleep-mode-changed')?.({sleeping:true}));
    expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({phrase:'A simple little game',runnerTutorial:{sessionId:'game',action:'play'}}));
  });

  it('shows working updates briefly and clears them as soon as the run ends', async () => {
    jest.useFakeTimers();
    try {
      const { listeners, sendMessage } = setupMenuIpc();
      render(<App />);
      const target = {
        sessionId: 's',
        requestId: 'r',
        text: 'Checking results.',
      };
      await act(async () => listeners.get('agent-working')?.(target));
      expect(lastBubbleState(sendMessage)).toEqual(
        expect.objectContaining({
          tutorMessage: 'Checking results.',
          agentWorking: { sessionId: 's', requestId: 'r' },
        }),
      );
      expect(screen.getByAltText('Desktop Pet')).not.toHaveClass(
        'pet-image-awake',
      );
      act(() => jest.advanceTimersByTime(6000));
      expect(lastBubbleState(sendMessage)).toBeNull();
      act(() => listeners.get('agent-working')?.(target));
      act(() => listeners.get('agent-work-ended')?.({ requestId: 'r' }));
      expect(lastBubbleState(sendMessage)).toBeNull();
      // Final cleanup must not remove the completion reminder.
      act(() => listeners.get('agent-reply-ready')?.(target));
      act(() => listeners.get('agent-work-ended')?.({ requestId: 'r' }));
      expect(lastBubbleState(sendMessage)?.agentReply).toEqual(target);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the completed reply while asleep and clears its reminder', async () => {
    const { listeners, sendMessage } = setupMenuIpc();
    render(<App />);
    const target = { sessionId: 'session-1', requestId: 'request-1' };
    await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: true }));
    await act(async () => listeners.get('agent-reply-ready')?.(target));
    await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: true }));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({
        agentReply: target,
        tutorMessage: 'Your reply is ready.',
        status: 'progress',
      }),
    );
    act(() => listeners.get('avatar-bubble-event')?.('view-conversation'));
    expect(sendMessage).toHaveBeenCalledWith('view-agent-reply', target);
    expect(lastBubbleState(sendMessage)).toBeNull();
  });

  it('expires ignored reply reminders without repeating or logging suggestion feedback', async () => {
    jest.useFakeTimers();
    try {
      const { listeners, sendMessage } = setupMenuIpc();
      render(<App />);
      await act(async () =>
        listeners.get('agent-reply-ready')?.({
          sessionId: 's',
          requestId: 'r',
        }),
      );
      act(() => listeners.get('avatar-bubble-event')?.('enter'));
      act(() => jest.advanceTimersByTime(3000));
      expect(screen.getByAltText('Desktop Pet')).not.toHaveClass(
        'pet-image-awake',
      );
      expect(lastBubbleState(sendMessage)).not.toBeNull();
      act(() => jest.advanceTimersByTime(5000));
      expect(screen.getByAltText('Desktop Pet')).toHaveClass('pet-image-awake');
      expect(lastBubbleState(sendMessage)).toBeNull();
      expect(sendMessage).not.toHaveBeenCalledWith(
        'training-feedback',
        expect.anything(),
      );
      act(() => jest.advanceTimersByTime(30000));
      expect(lastBubbleState(sendMessage)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('honors an explicit wake even when the avatar already thinks it is awake', async () => {
    const invoke = jest.fn(async () => ({ success: true, sleeping: false }));
    const { chooseMenuItem } = setupMenuIpc(invoke);
    await act(async () => { render(<App />); });
    await act(async () => chooseMenuItem('wake'));
    expect(invoke).toHaveBeenCalledWith('set-coco-sleep-mode', { sleeping: false });
    expect(invoke).not.toHaveBeenCalledWith('set-coco-sleep-mode', { sleeping: true });
  });

  it('dismisses reply reminders without negative suggestion feedback', async () => {
    jest.useFakeTimers();
    try {
      const { listeners, sendMessage } = setupMenuIpc();
      render(<App />);
      await act(async () =>
        listeners.get('agent-reply-ready')?.({
          sessionId: 's',
          requestId: 'r',
        }),
      );
      act(() => listeners.get('avatar-bubble-event')?.('dismiss'));
      act(() => jest.advanceTimersByTime(400));
      expect(lastBubbleState(sendMessage)).toBeNull();
      expect(sendMessage).not.toHaveBeenCalledWith(
        'training-feedback',
        expect.anything(),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends a new bubble to its own window without resizing the avatar', () => {
    const { listeners, sendMessage } = setupMenuIpc();
    const { invoke } = window.electron!.ipcRenderer as any;

    render(<App />);
    act(() => listeners.get('observation-update')?.(mistakeEvent()));

    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({
        status: 'mistake',
        phrase: expect.any(String),
      }),
    );
    expect(invoke).not.toHaveBeenCalledWith(
      'resize-avatar-window',
      expect.anything(),
    );
  });

  it('lets bubbles through again after sleeping with a suggestion open', async () => {
    const suggestion = {
      kind: 'content',
      title: 'Try a smaller example',
      body: 'Reduce the input first.',
      copyText: 'Reduce the input first.',
    };
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'get-instant-suggestion')
        return { status: 'ready', suggestion, scenario: 'everyday_support' };
      if (channel === 'set-coco-sleep-mode')
        return { success: true, sleeping: payload?.sleeping };
      return { sleeping: false };
    });
    const { listeners, sendMessage, chooseMenuItem } = setupMenuIpc(invoke);
    render(<App />);
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    // Reveal the suggestion, which pins the bubble.
    await act(async () => {
      listeners.get('avatar-bubble-event')?.('help');
    });
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ suggestion }),
    );

    await act(async () => chooseMenuItem('sleep'));
    expect(lastBubbleState(sendMessage)).toBeNull();
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    expect(lastBubbleState(sendMessage)).toBeNull();
    await act(async () => chooseMenuItem('wake'));

    act(() =>
      listeners.get('observation-update')?.({
        ...mistakeEvent(),
        observation: 'A new observation after waking.',
        status: 'stuck',
      }),
    );
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'stuck' }),
    );
  });

  it('hides the ••• trigger while Coco is dragged', () => {
    const { listeners } = setupMenuIpc();
    render(<App />);
    const trigger = screen.getByRole('button', { name: 'More actions' });
    const container = trigger.closest('.pet-container');
    expect(container).not.toHaveClass('is-dragging');

    act(() => listeners.get('avatar-dragging')?.({ dragging: true }));
    expect(container).toHaveClass('is-dragging');
    act(() => listeners.get('avatar-dragging')?.({ dragging: false }));
    expect(container).not.toHaveClass('is-dragging');
  });

  it('handles clicks and hovers from the bubble window', async () => {
    jest.useFakeTimers();
    const { listeners, sendMessage } = setupMenuIpc();
    render(<App />);
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    const bubbleEvent = (type: string) =>
      act(() => listeners.get('avatar-bubble-event')?.(type));

    // Hovering pauses the auto-hide.
    bubbleEvent('enter');
    act(() => jest.advanceTimersByTime(60_000));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ status: 'mistake', fadingOut: false }),
    );

    bubbleEvent('dismiss');
    expect(sendMessage).toHaveBeenCalledWith(
      'training-feedback',
      expect.objectContaining({ kind: 'dismiss', status: 'mistake' }),
    );
    act(() => jest.advanceTimersByTime(1_000));
    expect(lastBubbleState(sendMessage)).toBeNull();
    jest.useRealTimers();
  });

  it('keeps Coco asleep on avatar click and wakes it from the menu', async () => {
    const invoke = jest.fn(
      (channel: string, payload?: { sleeping?: boolean }) => {
        if (channel === 'get-coco-sleep-mode') {
          return Promise.resolve({ sleeping: false });
        }
        return Promise.resolve({ success: true, sleeping: payload?.sleeping });
      },
    );
    const { sendMessage, chooseMenuItem } = setupMenuIpc(invoke);

    render(<App />);
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('get-coco-sleep-mode');
    });
    chooseMenuItem('sleep');
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('set-coco-sleep-mode', {
        sleeping: true,
      });
    });

    // Let the sleep result settle before interacting again.
    await act(async () => {});
    fireEvent.click(screen.getByAltText('Desktop Pet'));
    expect(sendMessage).not.toHaveBeenCalledWith('open-main-window');
    expect(invoke).not.toHaveBeenCalledWith('set-coco-sleep-mode', {
      sleeping: false,
    });

    chooseMenuItem('wake');
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('set-coco-sleep-mode', {
        sleeping: false,
      });
    });
  });

  it('asks main to open the menu from the ••• button and a right-click', () => {
    const { sendMessage, listeners } = setupMenuIpc();

    render(<App />);
    expect(screen.getByText('Right-click for menu')).toBeInTheDocument();
    const trigger = screen.getByTitle('More actions');
    fireEvent.click(trigger);
    expect(sendMessage).toHaveBeenCalledWith('open-avatar-menu');

    sendMessage.mockClear();
    fireEvent.contextMenu(
      screen.getByAltText('Desktop Pet').closest('.pet-container')!,
    );
    expect(sendMessage).toHaveBeenCalledWith('open-avatar-menu');

    act(() => listeners.get('avatar-menu-visibility')?.({ open: true }));
    expect(trigger).toHaveClass('is-open');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    act(() => listeners.get('avatar-menu-visibility')?.({ open: false }));
    expect(trigger).not.toHaveClass('is-open');
  });

  it('runs the navigation and Quit items chosen in the menu window', () => {
    const { sendMessage, chooseMenuItem } = setupMenuIpc();

    render(<App />);
    chooseMenuItem('open-main-window');
    expect(sendMessage).toHaveBeenCalledWith('open-main-window');
    chooseMenuItem('open-training');
    expect(sendMessage).toHaveBeenCalledWith('open-training');
    chooseMenuItem('open-chat-settings');
    expect(sendMessage).toHaveBeenCalledWith('open-chat-settings');
    chooseMenuItem('quit');
    expect(sendMessage).toHaveBeenCalledWith('quit-from-avatar');
  });
});

// The invite bubble is drawn in the bubble window from the state App sends it;
// clicks come back as avatar-bubble-event.
const renderBubbleWindow = (bubble: BubbleState | null | undefined) =>
  render(<ObservationBubble bubble={bubble ?? null} />);

it('paces Getting Started through the avatar before Chat and the final prompt', async () => {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = {
    ipcRenderer: {
      on: (channel: string, callback: (...args: unknown[]) => void) => {
        listeners.set(channel, callback);
        return () => listeners.delete(channel);
      },
      sendMessage,
      invoke: jest.fn().mockResolvedValue({ sleeping: false }),
    },
  };
  await act(async () => { render(<App />); });
  act(() => listeners.get('getting-started-guide')?.({ articleId: null, phase: 'intro' }));
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: null, phase: 'intro' } }));
  act(() => listeners.get('avatar-bubble-event')?.('chat'));
  expect(sendMessage).toHaveBeenCalledWith('getting-started-open-article');
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: null, phase: 'choose' } }));
  act(() => listeners.get('getting-started-guide')?.({ articleId: 'ai-copilot', phase: 'reading' }));
  act(() => listeners.get('avatar-bubble-event')?.('chat'));
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: 'ai-copilot', phase: 'invite' } }));
  expect(sendMessage).toHaveBeenCalledWith('getting-started-chat-invite', { articleId: 'ai-copilot' });
  act(() => listeners.get('avatar-bubble-event')?.('chat'));
  expect(sendMessage).toHaveBeenCalledWith('getting-started-open-chat', { articleId: 'ai-copilot', phase: 'chat' });
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: 'ai-copilot', phase: 'first' } }));
  act(() => listeners.get('agent-reply-ready')?.({ sessionId: 'session-1', requestId: 'reply-1' }));
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: 'ai-copilot', phase: 'first' } }));
  act(() => listeners.get('getting-started-guide')?.({ articleId: 'ai-copilot', phase: 'first-done' }));
  act(() => listeners.get('avatar-bubble-event')?.('chat'));
  expect(lastBubbleState(sendMessage)).toEqual(expect.objectContaining({ gettingStarted: { articleId: 'ai-copilot', phase: 'create' } }));
  act(() => listeners.get('avatar-bubble-event')?.('chat'));
  expect(sendMessage).toHaveBeenCalledWith('getting-started-open-chat', { articleId: 'ai-copilot', phase: 'create' });
});

describe('session invite bubble', () => {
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
        invoke: jest.fn().mockResolvedValue([]),
      },
    };
    render(<App />);
    act(() => {
      listeners.get('session-invite')?.({
        inviteId: 'invite-1',
        taskLabel: 'Drafting a social media thread',
      });
    });
    const click = (type: string) =>
      act(() => listeners.get('avatar-bubble-event')?.(type));
    return { listeners, sendMessage, click };
  };

  it('shows the detected task and confirms it is on screen', () => {
    const { sendMessage } = setup();
    const bubble = lastBubbleState(sendMessage);
    expect(bubble).toEqual(
      expect.objectContaining({
        phrase: 'Drafting a social media thread',
        invite: { inviteId: 'invite-1', hasPreview: false },
      }),
    );
    expect(sendMessage).toHaveBeenCalledWith('session-invite-shown', {
      inviteId: 'invite-1',
    });

    const { getByText } = renderBubbleWindow(bubble);
    expect(getByText('Support available')).toBeInTheDocument();
    expect(getByText('Drafting a social media thread')).toBeInTheDocument();
  });

  it('starts the session from "Help me with this"', () => {
    const { sendMessage, click } = setup();
    click('help');
    expect(sendMessage).toHaveBeenCalledWith('session-invite-response', {
      inviteId: 'invite-1',
      outcome: 'accepted',
    });
    expect(lastBubbleState(sendMessage)).toBeNull();
  });

  it('reports a dismissal instead of training feedback', () => {
    const { sendMessage, click } = setup();
    click('dismiss');
    expect(sendMessage).toHaveBeenCalledWith('session-invite-response', {
      inviteId: 'invite-1',
      outcome: 'dismissed',
    });
    expect(
      sendMessage.mock.calls.some(
        ([channel]) => channel === 'training-feedback',
      ),
    ).toBe(false);
  });

  it('stays up through new observations until main clears it', () => {
    const { listeners, sendMessage } = setup();
    act(() => listeners.get('observation-update')?.(mistakeEvent()));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ invite: expect.anything() }),
    );

    act(() => listeners.get('session-invite-clear')?.({ inviteId: 'other' }));
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ invite: expect.anything() }),
    );
    act(() =>
      listeners.get('session-invite-clear')?.({ inviteId: 'invite-1' }),
    );
    expect(lastBubbleState(sendMessage)).toBeNull();
  });

  it('hands a second invite back to main while the bubble is pinned', () => {
    const { listeners, sendMessage } = setup();
    act(() => {
      listeners.get('session-invite')?.({
        inviteId: 'invite-2',
        taskLabel: 'Something else',
      });
    });
    expect(sendMessage).toHaveBeenCalledWith('session-invite-busy', {
      inviteId: 'invite-2',
    });
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({ phrase: 'Drafting a social media thread' }),
    );
  });
});

describe('session invite with a suggestion preview', () => {
  const suggestion = {
    kind: 'content',
    title: 'Draft social media thread',
    body: 'Open with the main result, then one post per idea.',
    copyText: 'Open with the main result, then one post per idea.',
  };

  it('opens the preview in place and starts the session from chat', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const sendMessage = jest.fn();
    const invoke = jest.fn(async (channel: string) =>
      channel === 'get-instant-suggestion'
        ? { status: 'ready', suggestion, scenario: 'everyday_support' }
        : [],
    );
    (window as any).electron = {
      ipcRenderer: {
        on: (channel: string, callback: (...args: unknown[]) => void) => {
          listeners.set(channel, callback);
          return () => listeners.delete(channel);
        },
        sendMessage,
        invoke,
      },
    };
    render(<App />);
    act(() => {
      listeners.get('session-invite')?.({
        inviteId: 'invite-1',
        taskLabel: 'Announcing a blog post',
        observationId: 'invite-obs-1',
        rawObservation: 'The user is finishing a blog post.',
        suggestionTitle: 'Draft social media thread',
      });
    });
    expect(lastBubbleState(sendMessage)).toEqual(
      expect.objectContaining({
        phrase: 'Draft social media thread',
        invite: { inviteId: 'invite-1', hasPreview: true },
      }),
    );

    await act(async () => listeners.get('avatar-bubble-event')?.('help'));
    await waitFor(() =>
      expect(lastBubbleState(sendMessage)).toEqual(
        expect.objectContaining({ suggestion }),
      ),
    );
    expect(invoke).toHaveBeenCalledWith('get-instant-suggestion', {
      observationId: 'invite-obs-1',
    });
    expect(sendMessage).toHaveBeenCalledWith('session-invite-revealed', {
      inviteId: 'invite-1',
    });
    expect(sendMessage).not.toHaveBeenCalledWith(
      'session-invite-response',
      expect.anything(),
    );

    act(() => listeners.get('avatar-bubble-event')?.('chat'));
    expect(sendMessage).toHaveBeenCalledWith(
      'chat-about-suggestion',
      expect.objectContaining({
        observationId: 'invite-obs-1',
        sessionInviteId: 'invite-1',
        suggestion,
      }),
    );
  });
});

it('keeps the Welcome to Coco walkthrough bubbles open until users continue', async () => {
  const listeners = new Map<string, (value: unknown) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = { ipcRenderer: {
    on: (channel: string, callback: (value: unknown) => void) => {
      listeners.set(channel, callback);
      return () => listeners.delete(channel);
    },
    sendMessage,
  } };
  await act(async () => { render(<App />); });
  for (const step of ['welcome', 'training', 'tool', 'tool-reading', 'tool-flow', 'side-quest', 'side-quest-intro', 'new'] as const) {
    act(() => listeners.get('runner-guide')?.(learningIntroduction('setup', step)));
    const bubble = lastBubbleState(sendMessage);
    expect(bubble.guide.dismissible).toBe(false);
    const view = render(<ObservationBubble bubble={bubble} onDismiss={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Close tip' })).not.toBeInTheDocument();
    view.unmount();
  }
});

it('uses the floating observation bubble for runner coaching and routes its real action',async()=>{
  const listeners=new Map<string,(value:unknown)=>void>();
  const sendMessage=jest.fn(),invoke=jest.fn(async()=>({}));
  (window as any).electron={ipcRenderer:{on:(channel:string,callback:any)=>{listeners.set(channel,callback);return()=>listeners.delete(channel)},sendMessage,invoke}};
  render(<App/>);
  const pages=[{title:'Delegation',text:'Choose the work.',example:'Ask Coco to build.'}];
  act(()=>listeners.get('runner-guide')?.({sessionId:'runner',label:'THE 4Ds',text:'While I build your game…',pages,action:'four-d-complete',actionLabel:'Got it'}));
  expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-state',expect.objectContaining({bubble:expect.objectContaining({guide:expect.objectContaining({pages})})}));
  await act(async()=>listeners.get('avatar-bubble-event')?.('dismiss'));
  expect(invoke).toHaveBeenCalledWith('runner-action',{sessionId:'runner',action:'four-d-complete'});
  expect(invoke).not.toHaveBeenCalledWith('runner-action',{sessionId:'runner',action:'dismiss'});
  act(()=>listeners.get('runner-guide')?.({sessionId:'runner',label:'KEEP EXPLORING',text:'Do you want to try modifying the game?',action:'customize',actionLabel:'Yes! I want to make it my own',secondaryAction:'show-around',secondaryActionLabel:'No, show me around'}));
  expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-state',expect.objectContaining({bubble:expect.objectContaining({runnerTutorial:{sessionId:'runner',action:'customize'}})}));
  expect(sendMessage).toHaveBeenCalledWith('avatar-bubble-state',expect.objectContaining({bubble:expect.objectContaining({guide:expect.objectContaining({secondaryActionLabel:'No, show me around'})})}));
  await act(async()=>listeners.get('avatar-bubble-event')?.('help'));
  expect(invoke).toHaveBeenCalledWith('runner-action',{sessionId:'runner',action:'customize'});
  await act(async()=>listeners.get('avatar-bubble-event')?.('secondary'));
  expect(invoke).toHaveBeenCalledWith('runner-action',{sessionId:'runner',action:'show-around'});
  act(()=>listeners.get('runner-guide')?.(learningIntroduction('runner', 'training')));
  expect(lastBubbleState(sendMessage)).toMatchObject({guide:{label:'TRAINING TASKS'}, runnerTutorial:{action:'show-around'}});
  expect(lastBubbleState(sendMessage).phrase).toContain('check-ins before and after');
  await act(async()=>listeners.get('avatar-bubble-event')?.('help'));
  expect(invoke).toHaveBeenLastCalledWith('runner-action',{sessionId:'runner',action:'show-around'});
  act(()=>listeners.get('runner-guide')?.(learningIntroduction('runner', 'agent101')));
  expect(lastBubbleState(sendMessage).phrase).toContain('Click Tool module');
  expect(lastBubbleState(sendMessage).guide.action).toBeUndefined();
  expect(lastBubbleState(sendMessage).guide.dismissible).toBe(false);
});

it('shows generated advice directly in Coco’s bubble and preserves its chat/run action', async () => {
  const listeners = new Map<string, (value: unknown) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = {ipcRenderer:{
    on:(channel:string,callback:any)=>{listeners.set(channel,callback);return()=>listeners.delete(channel)},
    sendMessage, invoke:jest.fn(async()=>({})),
  }};
  render(<App/>);
  const advice = {
    sessionId:'session',observationId:'automatic-1',status:'inefficient',rawObservation:'A game is open',scenario:'ai_upskilling',
    suggestion:{kind:'delegate',title:'Review your game',copyText:'Check the controls.',prompt:'Check the controls.',fourDDimension:'discernment'},
  };
  act(()=>listeners.get('automatic-suggestion')?.(advice));
  expect(lastBubbleState(sendMessage)).toMatchObject({suggestion:advice.suggestion,observationId:'automatic-1',scenario:'ai_upskilling'});
  expect(sendMessage).toHaveBeenCalledWith('automatic-suggestion-response',{observationId:'automatic-1',shown:true});
  act(()=>listeners.get('automatic-suggestion')?.({...advice,observationId:'automatic-2'}));
  expect(lastBubbleState(sendMessage)?.observationId).toBe('automatic-1');
  expect(sendMessage).toHaveBeenCalledWith('automatic-suggestion-response',expect.objectContaining({observationId:'automatic-2',shown:false,reason:'bubble_pinned'}));
  await act(async()=>listeners.get('avatar-bubble-event')?.('run'));
  expect(sendMessage).toHaveBeenCalledWith('chat-about-suggestion',expect.objectContaining({
    execute:true,surface:'bubble',observationId:'automatic-1',suggestion:advice.suggestion,
  }));
  expect(lastBubbleState(sendMessage)).toBeNull();
});

it('keeps the onboarding bubble when automatic advice arrives', () => {
  const listeners = new Map<string, (value: unknown) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = {ipcRenderer:{
    on:(channel:string,callback:any)=>{listeners.set(channel,callback);return()=>listeners.delete(channel)},
    sendMessage, invoke:jest.fn(async()=>({})),
  }};
  render(<App/>);
  act(()=>listeners.get('runner-guide')?.({sessionId:'runner',label:'THE 4Ds',text:'While I build your game…',action:'four-d-complete'}));
  const lesson = lastBubbleState(sendMessage);
  act(()=>listeners.get('automatic-suggestion')?.({
    observationId:'competing',status:'inefficient',suggestion:{kind:'content',title:'Other advice',copyText:'Other advice'},
  }));
  expect(lastBubbleState(sendMessage)).toEqual(lesson);
  expect(sendMessage).toHaveBeenCalledWith('automatic-suggestion-response',expect.objectContaining({observationId:'competing',shown:false,reason:'bubble_pinned'}));
});

it.each(['none', 'enter', 'leave'])('does not block later suggestions after dismissing a hovered bubble (late event: %s)', (lateEvent) => {
  jest.useFakeTimers();
  const listeners = new Map<string, (value: unknown) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = { ipcRenderer: {
    on: (channel: string, callback: any) => {
      listeners.set(channel, callback);
      return () => listeners.delete(channel);
    },
    sendMessage,
    invoke: jest.fn(async () => ({})),
  } };
  try {
    render(<App />);
    const advice = {
      observationId: 'first', status: 'progress',
      suggestion: { kind: 'content', title: 'Check the assumption', copyText: 'Verify the return rate.' },
    };
    act(() => listeners.get('automatic-suggestion')?.(advice));
    act(() => listeners.get('avatar-bubble-event')?.('enter'));
    act(() => listeners.get('avatar-bubble-event')?.('dismiss'));
    // A disappearing Electron window may never send mouseleave. Queued
    // pointer events must not cancel dismissal or leave an invisible blocker.
    if (lateEvent !== 'none') act(() => listeners.get('avatar-bubble-event')?.(lateEvent));
    act(() => jest.advanceTimersByTime(500));
    expect(lastBubbleState(sendMessage)).toBeNull();
    act(() => listeners.get('automatic-suggestion')?.({ ...advice, observationId: 'next' }));
    expect(lastBubbleState(sendMessage)?.observationId).toBe('next');
    expect(sendMessage).toHaveBeenCalledWith('automatic-suggestion-response', {
      observationId: 'next', shown: true,
    });
  } finally {
    jest.useRealTimers();
  }
});
