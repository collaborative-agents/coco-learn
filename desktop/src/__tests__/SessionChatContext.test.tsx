import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import SessionChatView from '../renderer/components/SessionChatView';
// Existing tutor behavior tests run as an authorized study participant.
// Fail-closed policy behavior has its own useStudyAccess tests.
jest.mock('../renderer/useStudyAccess', () => ({
  __esModule: true,
  default: () => true,
}));
// Training's data and assessment flows are covered by TrainingView.test.tsx.
jest.mock('../renderer/components/TrainingView', () => ({
  __esModule: true,
  default: () => <div>Training task content</div>,
}));

function renderChat() {
  const result = render(<SessionChatView />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  return result;
}

describe('deferred suggestion context', () => {
  it('closes tabs without deleting sessions, keeps background replies closed, and restores drafts from history', async () => {
    const listeners = new Map<string, (value: any) => void>();
    const saved = new Map<string, any>();
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'save-chat-conversation') { saved.set(payload.sessionId, {...payload,createdAt:1,updatedAt:1}); return {success:true}; }
      if (channel === 'get-chat-conversations') return [...saved.values()];
      if (channel === 'resume-chat-conversation') return {success:true,conversation:saved.get(payload.sessionId)};
      return null;
    });
    (window as any).electron = {ipcRenderer:{invoke,sendMessage:jest.fn(),on:(channel:string,fn:any)=>{listeners.set(channel,fn);return()=>{};}}};
    render(<SessionChatView />);
    await act(async()=>listeners.get('session-init')?.({sessionId:'quest',problemStatement:'Chapter 1 · Tool · With tools'}));
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/),{target:{value:'Keep this quest draft'}});
    await act(async()=>listeners.get('session-init')?.({sessionId:'project',problemStatement:'My project'}));
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Close Tool side quest tab'})));
    expect(screen.queryByRole('tab',{name:'Tool side quest'})).not.toBeInTheDocument();
    expect(screen.getByRole('tab',{name:'My project'})).toHaveAttribute('aria-selected','true');
    expect(saved.has('quest')).toBe(true);
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Close My project tab'})));
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByText('Your chats are saved in history.')).toBeVisible();
    await act(async()=>listeners.get('chat-stream-event')?.({sessionId:'project',requestId:'background',type:'done',guidance:'Finished'}));
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    fireEvent.mouseEnter(screen.getByRole('button',{name:'Chat'}));
    const history = await screen.findByRole('region',{name:'Conversation history'});
    const quest = await within(history).findByText('Chapter 1 · Tool · With tools');
    await act(async()=>fireEvent.click(quest));
    expect(screen.getByRole('tab',{name:'Tool side quest'})).toHaveAttribute('aria-selected','true');
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('Keep this quest draft');
    await act(async()=>listeners.get('session-init')?.({sessionId:'other',problemStatement:'Another project'}));
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Close Another project tab'})));
    expect(screen.getByRole('tab',{name:'Tool side quest'})).toHaveAttribute('aria-selected','true');
    expect(saved.has('other')).toBe(true);
    expect(invoke).toHaveBeenCalledWith('get-chat-conversations',{includeQuests:true,includeEmpty:true});
    expect(invoke.mock.calls.some(([channel])=> /delete|remove/.test(channel))).toBe(false);
  });
  it('keeps the playable game in chat after onboarding ends', async () => {
    const listeners = new Map<string, (value: any) => void>();
    let state = { sessionId: 'game', version: 'v1', tour: 'active', phase: 'play', starterBuild: 'ready', introAcknowledged: true, hasChanges: false, canUndo: false, error: null };
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'runner-state') return state;
      if (channel === 'runner-preview') return { state, html: '<html><body>My game</body></html>' };
      if (channel === 'get-chat-conversations') return [{ sessionId: 'game', problem: 'My game', createdAt: 1, updatedAt: 1, messages: [{ id: 'onboarding-game', role: 'tutor', text: 'Your game is ready.' }] }];
      return null;
    });
    (window as any).electron = { ipcRenderer: { invoke, sendMessage: jest.fn(), on: (channel: string, fn: any) => { listeners.set(channel, fn); return () => {}; } } };
    render(<SessionChatView />);
    await act(async () => listeners.get('session-init')?.({ sessionId: 'game', problemStatement: 'My game' }));
    expect(await screen.findByTitle('Your playable game')).toBeVisible();
    state = { ...state, tour: 'finished', phase: 'review', hasChanges: true };
    await act(async () => listeners.get('runner-state-changed')?.(state));
    expect(screen.getByTitle('Your playable game')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Welcome to Coco/)).not.toBeInTheDocument();
  });
  it('starts on Training, then keeps side quests and new chats in separate tabs with their own drafts', async () => {
    const listeners = new Map<string, (value: any) => void>();
    const saved = new Map<string, any>();
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'save-chat-conversation') { saved.set(payload.sessionId, { ...payload, createdAt: 1, updatedAt: 1 }); return { success: true }; }
      if (channel === 'get-chat-conversations') return [...saved.values()];
      if (channel === 'start-new-chat-session') {
        listeners.get('session-init')?.({ sessionId: 'new-chat', problemStatement: 'General help session' });
        return { success: true, sessionId: 'new-chat' };
      }
      if (channel === 'resume-chat-conversation') return { success: true, conversation: saved.get(payload.sessionId) };
      return null;
    });
    (window as any).electron = { ipcRenderer: { invoke, sendMessage: jest.fn(), on: (channel: string, fn: any) => { listeners.set(channel, fn); return () => {}; } } };
    render(<SessionChatView />);
    expect(screen.getByText('Training task content')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Training tasks' })).toHaveAttribute('aria-current', 'page');
    await act(async () => listeners.get('session-init')?.({ sessionId: 'initial', problemStatement: 'General help session', initialPage: 'tasks' }));
    expect(screen.getByText('Training task content')).toBeVisible();
    await act(async () => listeners.get('session-init')?.({ sessionId: 'quest', problemStatement: 'Chapter 1 · Tool · With tools' }));
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'My side quest draft' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start a new session' })));
    expect(screen.getByRole('tab', { name: 'Tool side quest' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'New chat' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('');
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'My new idea' } });
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: 'Tool side quest' })));
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('My side quest draft');
    expect(screen.getByRole('tab', { name: 'Tool side quest' })).toHaveAttribute('aria-selected', 'true');
    await act(async () => fireEvent.keyDown(screen.getByRole('tab', { name: 'Tool side quest' }), { key: 'ArrowRight' }));
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('My new idea');
    expect(invoke).toHaveBeenCalledWith('resume-chat-conversation', { sessionId: 'new-chat' });
  });
  it('reports which conversation is visible so the avatar does not offer to return to the current chat',async()=>{
    const listeners=new Map<string,(value:any)=>void>();const sendMessage=jest.fn();
    (window as any).electron={ipcRenderer:{invoke:jest.fn(async()=>null),sendMessage,on:(channel:string,callback:any)=>{listeners.set(channel,callback);return()=>{};}}};
    renderChat();
    await act(async()=>listeners.get('session-init')?.({sessionId:'game',problemStatement:'Your game'}));
    await waitFor(()=>expect(sendMessage).toHaveBeenCalledWith('runner-chat-view',{sessionId:'game',inChat:true}));
    fireEvent.click(screen.getByRole('button',{name:'Training tasks'}));
    expect(sendMessage).toHaveBeenLastCalledWith('runner-chat-view',{sessionId:'game',inChat:false});
    fireEvent.click(screen.getByRole('button',{name:'Chat'}));
    expect(sendMessage).toHaveBeenLastCalledWith('runner-chat-view',{sessionId:'game',inChat:true});
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    expect(sendMessage).toHaveBeenCalledWith('runner-chat-view',{sessionId:'game',inChat:false});
  });
  it('restores tutorial failure and retry when initial state preceded sign-in', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    let signedIn = false;
    const invoke = jest.fn(async (channel: string) => {
      if (!['runner-state', 'runner-preview'].includes(channel)) return null;
      if (!signedIn) throw Error('Open Coco and sign in to play.');
      const state = {sessionId:'restored-game',version:'v1',phase:'writing',error:'Coco closed before finishing. I kept your previous game and your request.',lastRequest:'Make the game daylight',hasChanges:false,canUndo:false};
      return channel === 'runner-preview' ? {state, html:'<!doctype html><title>Your saved game</title>'} : state;
    });
    (window as any).electron = {ipcRenderer:{invoke,on:jest.fn((channel:string,callback:(data:unknown)=>void)=>{listeners.set(channel,callback);return jest.fn();}),sendMessage:jest.fn()}};
    renderChat();
    await waitFor(()=>expect(invoke).toHaveBeenCalledWith('runner-state'));
    signedIn = true;
    await act(async()=>{
      listeners.get('session-init')?.({sessionId:'restored-game',problemStatement:'Make your own game with Coco'});
      listeners.get('runner-focus-composer')?.({sessionId:'restored-game'});
    });
    expect(await screen.findByText('Coco closed before finishing. I kept your previous game and your request.', {}, {timeout:4000})).toBeVisible();
    expect(screen.getByRole('button',{name:'Try again'})).toBeEnabled();
  });
  it('does not display the task banner for the active chat', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke: jest.fn(async () => null),
      },
    };

    renderChat();
    await act(async () => {
      listeners.get('session-init')?.({
        sessionId: 'general-help',
        problemStatement: 'General help session',
      });
    });

    expect(screen.queryByText(/^Task:/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask Coco/)).toBeInTheDocument();
  });

  it('shows only missing macOS permissions in Coco Health', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-system-permissions') {
        return {
          missing: [
            {
              target: 'accessibility',
              label: 'Accessibility',
              actionLabel: 'Open Accessibility',
              explanation: 'Accessibility is needed for activity detection.',
            },
          ],
        };
      }
      if (channel === 'open-system-permissions') return { success: true };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));

    fireEvent.click(screen.getByRole('button', { name: 'Health' }));
    expect(await screen.findByText('Coco Health')).toBeVisible();
    expect(
      await screen.findByText('Accessibility permission required'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Screen Recording permission required'),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open Accessibility' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'open-system-permissions',
        'accessibility',
      );
    });
  });

  it('hides permission health when no system permissions are missing', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-system-permissions') return { missing: [] };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('get-system-permissions');
    });
    expect(screen.queryByText(/permission required/i)).toBeNull();
  });

  it('keeps the unlocked model picker in chat and organizes settings by category', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile')
        return { participantId: 'alex.user', userName: 'Alex' };
      if (channel === 'model-chapter-progress')
        return { completedAt: '2026-11-01T00:00:00Z' };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('get-model-configuration'),
    );
    expect(
      screen.getByRole('combobox', { name: 'Tutor model' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Settings'));

    expect(await screen.findByText('alex.user')).toBeInTheDocument();
    expect(screen.getByLabelText('What should Coco call you?')).toHaveValue(
      'Alex',
    );
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Account', 'Screen, voice & desktop avatar']);
    fireEvent.click(screen.getByRole('button', { name: 'Memory' }));
    expect(screen.getByRole('heading', { name: 'Memory' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Health' }));
    expect(screen.getByRole('heading', { name: 'Coco Health' })).toBeVisible();
    [
      'Models & providers',
      'Agent mode',
      'AI Chatbots',
      'AI Agents',
      'Messages with participants',
    ].forEach((label) => {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    });
    expect(
      screen.queryByTestId('composer-model-selector'),
    ).not.toBeInTheDocument();
  });

  it('scales chat content without scaling the header', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-chat-content-zoom-factor') return 1;
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('get-chat-content-zoom-factor');
    });
    await act(async () => {
      listeners.get('chat-content-zoom-factor')?.(2);
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-scalable-content')).toHaveStyle({
        transform: 'scale(2)',
        width: '50%',
        height: '50%',
      });
    });
    expect(screen.getByRole('group', { name: 'Chat actions' })).not.toHaveStyle({
      transform: 'scale(2)',
    });
  });

  it('shows sensing and tutor health independently and allows a refresh', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-coco-sleep-mode') return { sleeping: false };
      if (channel === 'get-service-health') {
        return {
          checkedAt: 1753200000000,
          sensing: {
            connected: true,
            status: 'healthy',
            totalActions: 12,
            modelAssessment: {
              status: 'verified',
              detail: 'Connected — text and image input accepted.',
            },
          },
          tutor: {
            connected: false,
            status: 'unavailable',
            detail: 'Service is not running.',
            modelAssessment: {
              status: 'failed',
              detail: 'The tutor model rejected the API key.',
            },
          },
        };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Health' }));

    expect(
      await screen.findByLabelText(
        'Sensing server: Connected (service); Connected (model)',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        'Tutor agent: Not connected (service); Not connected (model)',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/actions processed/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/text and image input accepted/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Service is not running/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('retry-services'));
    await waitFor(() => {
      expect(
        invoke.mock.calls.filter(
          ([channel]) => channel === 'get-service-health',
        ),
      ).toHaveLength(2);
      expect(invoke).toHaveBeenLastCalledWith('get-service-health', {
        forceModelTest: true,
      });
    });
  });

  it('keeps a newer healthy result when an older connection check finishes late',async()=>{
    let finishOld:(value:unknown)=>void=()=>{};
    const old=new Promise(resolve=>{finishOld=resolve;});
    const service={connected:true,status:'healthy',modelAssessment:{status:'verified',detail:'Connected.'}};
    let healthCalls=0;
    const invoke=jest.fn(async(channel:string)=>{
      if(channel==='get-coco-sleep-mode')return {sleeping:false};
      if(channel==='get-service-health'){
        healthCalls+=1;
        return healthCalls===1?old:{checkedAt:2,sensing:service,tutor:service};
      }
      return null;
    });
    (window as any).electron={ipcRenderer:{invoke,on:jest.fn(()=>jest.fn()),sendMessage:jest.fn()}};
    renderChat();
    await waitFor(()=>expect(healthCalls).toBe(1));
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('button',{name:'Health'}));
    await screen.findByLabelText('Tutor agent: Connected (service); Connected (model)');
    await act(async()=>finishOld({checkedAt:1,sensing:{...service,connected:false,detail:'Service is not running.'},tutor:{...service,connected:false,modelAssessment:{status:'failed',detail:'Old timeout.'}}}));
    expect(screen.getByLabelText('Tutor agent: Connected (service); Connected (model)')).toBeVisible();
    expect(screen.queryByText(/Old timeout/)).not.toBeInTheDocument();
  });

  it('shows sign-in connection progress and automatically checks again when the router becomes ready',async()=>{
    jest.useFakeTimers();
    try{
      let stage=0;
      const invoke=jest.fn(async(channel:string)=>{
        if(channel==='get-coco-sleep-mode')return {sleeping:false};
        if(channel==='get-service-health'){
          const service=stage===2?{connected:true,status:'healthy',modelAssessment:{status:'verified',detail:'Connected.'}}
            :stage===1?{connected:false,status:'unavailable',detail:'Service is starting.',modelAssessment:{status:'verified',detail:'Connected.'}}
            :{connected:false,status:'starting',detail:'Coco’s local service will start when sign-in finishes.',modelAssessment:{status:'connecting',detail:'Coco is connecting your account to its model service.'}};
          return {checkedAt:1,sensing:service,tutor:service};
        }
        return null;
      });
      (window as any).electron={ipcRenderer:{invoke,on:jest.fn(()=>jest.fn()),sendMessage:jest.fn()}};
      renderChat();
      fireEvent.click(screen.getByRole('button',{name:'Settings'}));fireEvent.click(screen.getByRole('button',{name:'Health'}));
      await screen.findByLabelText('Sensing server: Starting… (service); Connecting… (model)');
      expect(screen.getByRole('button',{name:'Connecting…'})).toBeDisabled();
      expect(screen.queryByText(/requires an API key/)).not.toBeInTheDocument();
      stage=1;
      await act(async()=>jest.advanceTimersByTime(2100));
      expect(screen.getByLabelText('Sensing server: Not connected (service); Connected (model)')).toBeVisible();
      stage=2;
      await act(async()=>jest.advanceTimersByTime(2100));
      expect(screen.getByLabelText('Sensing server: Connected (service); Connected (model)')).toBeVisible();
      expect(screen.getByRole('button',{name:'Retry'})).toBeEnabled();
    }finally{jest.useRealTimers();}
  });

  it('shows sleep state without checking intentionally stopped services', async () => {
    const listeners = new Map<string, (...args: any[]) => void>();
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-coco-sleep-mode') return { sleeping: true };
      if (channel === 'get-service-health') {
        const service = {
          connected: true,
          status: 'healthy',
          modelAssessment: { status: 'verified', detail: 'Connected.' },
        };
        return { checkedAt: Date.now(), sensing: service, tutor: service };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (...args: any[]) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();

    fireEvent.click(screen.getByTitle('Settings'));
    expect(
      await screen.findByText(
        'Sleep pauses observation and proactive suggestions. Chat and running tasks remain available.',
      ),
    ).toBeInTheDocument();
    expect(
      invoke.mock.calls.filter(([channel]) => channel === 'get-service-health'),
    ).toHaveLength(0);

    await act(async () => {
      listeners.get('coco-sleep-mode-changed')?.({ sleeping: false });
    });
    await waitFor(() => {
      expect(
        invoke.mock.calls.filter(
          ([channel]) => channel === 'get-service-health',
        ),
      ).toHaveLength(1);
    });
  });

  it('shows missing model configuration in Settings', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-coco-sleep-mode') return { sleeping: false };
      if (channel === 'get-service-health') {
        const modelAssessment = {
          status: 'not_configured',
          detail: 'No model configuration was found.',
        };
        return {
          checkedAt: 1753200000000,
          sensing: { connected: true, status: 'healthy', modelAssessment },
          tutor: { connected: true, status: 'healthy', modelAssessment },
        };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));
    expect(screen.getByText('Coco Health')).toBeInTheDocument();
    expect(
      await screen.findAllByText(/No model configuration was found/),
    ).toHaveLength(2);
  });

  it('shows a failed real model check in the chat header', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-coco-sleep-mode') return { sleeping: false };
      if (channel === 'get-service-health') {
        return {
          checkedAt: 1753200000000,
          sensing: {
            connected: true,
            status: 'healthy',
            modelAssessment: {
              status: 'verified',
              detail: 'Connected — text and image input accepted.',
            },
          },
          tutor: {
            connected: true,
            status: 'healthy',
            modelAssessment: {
              status: 'failed',
              detail: 'The API key was rejected.',
            },
          },
        };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));
    expect(
      await screen.findByText(/The API key was rejected/),
    ).toBeInTheDocument();
  });

  it('applies desktop avatar visibility immediately', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return {
          tutorScenario: 'everyday_support',
          aiTools: [],
          hideAvatar: false,
        };
      }
      if (channel === 'update-avatar-visibility') {
        return { success: true };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(screen.getByTitle('Settings'));
    const checkbox = screen.getByRole('switch', {
      name: 'Desktop avatar',
    });
    fireEvent.click(checkbox);

    expect(checkbox).not.toBeChecked();
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('update-avatar-visibility', {
        hideAvatar: true,
      });
      expect(
        screen.queryByRole('button', { name: 'Save changes' }),
      ).not.toBeInTheDocument();
    });
  });

  it('opens the settings panel from the tray event', async () => {
    const listeners = new Map<string, (data?: unknown) => void>();
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data?: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke: jest.fn(async () => null),
      },
    };

    renderChat();
    expect(screen.queryByText('Models & providers')).not.toBeInTheDocument();

    await act(async () => {
      listeners.get('open-chat-settings')?.();
    });

    expect(
      screen.getByRole('heading', { name: 'Account' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Coco Health')).toBeInTheDocument();
  });

  it('opens and resumes a past conversation from the hover sidebar', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-chat-conversations') {
        return [
          {
            sessionId: 'past-session',
            title: 'Launch checklist',
            problem: 'Plan the launch',
            createdAt: 1753200000000,
            updatedAt: 1753203600000,
            messages: [
              { role: 'user', text: 'What should I do first?' },
              { role: 'tutor', text: 'Start by naming the launch owner.' },
            ],
          },
        ];
      }
      if (channel === 'resume-chat-conversation') {
        return { success: true };
      }
      if (channel === 'send-chat-message') {
        return { guidance: 'Continue by setting a launch date.' };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Chat' }));

    expect(await screen.findByText('Launch checklist')).toBeInTheDocument();
    expect(screen.getByText('What should I do first?')).toBeInTheDocument();

    await act(async () => fireEvent.click(screen.getByText('Launch checklist')));
    expect(
      screen.getByText('Start by naming the launch owner.'),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask Coco/)).toBeInTheDocument();
    expect(
      screen.queryByText('Viewing a past conversation'),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('get-agent-workspace', {
        sessionId: 'past-session',
      }),
    );
    expect(
      screen.getByRole('button', { name: 'Choose working folder' }),
    ).toBeEnabled();

    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'What should I do next?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('resume-chat-conversation', {
        sessionId: 'past-session',
      });
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({ userText: 'What should I do next?' }),
      );
    });
    expect(screen.getByText('What should I do first?')).toBeInTheDocument();
    expect(screen.getByText('What should I do next?')).toBeInTheDocument();
    expect(
      screen.queryByText('Viewing a past conversation'),
    ).not.toBeInTheDocument();
  });

  it('carries pending suggestion context, screenshots, and text into a new conversation', async () => {
    const listeners = new Map<string, (data: any) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'start-new-chat-session') {
        listeners.get('session-init')?.({ sessionId: 'new', preserveDraft: true });
        return { success: true };
      }
      if (channel === 'send-chat-message') return { guidance: 'Done.' };
      return null;
    });
    (window as any).electron = { ipcRenderer: {
      on: jest.fn((channel: string, callback: (data: any) => void) => {
        listeners.set(channel, callback); return jest.fn();
      }), sendMessage: jest.fn(), invoke,
    } };
    renderChat();
    await act(async () => listeners.get('session-init')?.({ sessionId: 'old' }));
    const imageDataUrl = 'data:image/png;base64,cHJldmlldw==';
    act(() => {
      listeners.get('help-request')?.({ rawObservation: 'Compare the latest draft.', screenObservation: 'The draft is open in the editor.', phrase: 'Review draft', deferUntilUserMessage: true });
      listeners.get('hotkey-capture')?.({ imageDataUrl });
    });
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'Use @"/tmp/report.csv"' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start a new session' })));
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('Use @"/tmp/report.csv"');
    expect(screen.getByText('Suggestion context attached: Review draft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview attached image 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('send-chat-message', expect.objectContaining({
      userText: expect.stringContaining('Compare the latest draft.'),
      images: [imageDataUrl], hotkeyImages: [imageDataUrl],
      screenContext: 'The draft is open in the editor.',
    })));
  });

  it('keeps concurrent manual runs available during sleep and ignores background completion', async () => {
    const listeners = new Map<string, (data: any) => void>();
    const pending = new Map<string, (result: unknown) => void>();
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'start-new-chat-session') {
        listeners.get('session-init')?.({ sessionId: 'b', preserveDraft: true });
        return { success: true };
      }
      if (channel === 'send-chat-message') return new Promise((resolve) => pending.set(payload.sessionId, resolve));
      return null;
    });
    (window as any).electron = { ipcRenderer: {
      on: jest.fn((channel: string, callback: (data: any) => void) => {
        listeners.set(channel, callback); return jest.fn();
      }), sendMessage: jest.fn(), invoke,
    } };
    renderChat();
    await act(async () => listeners.get('session-init')?.({ sessionId: 'a' }));
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'Task A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(pending.has('a')).toBe(true));
    await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: true }));
    expect(screen.getByRole('button', { name: 'Start a new session' })).toBeEnabled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start a new session' })));
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'Task B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(pending.has('b')).toBe(true));
    const requests = invoke.mock.calls.filter(([channel]) => channel === 'send-chat-message').map(([, payload]) => payload);
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), { target: { value: 'Follow-up' } });
    await act(async () => {
      listeners.get('chat-stream-event')?.({ sessionId: 'a', requestId: requests[0].requestId, type: 'done', guidance: 'A finished' });
      pending.get('a')?.({ streamed: true });
    });
    expect(screen.queryByText('A finished')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await act(async () => {
      listeners.get('chat-stream-event')?.({ sessionId: 'b', requestId: requests[1].requestId, type: 'done', guidance: 'B finished' });
      pending.get('b')?.({ streamed: true });
    });
    expect(screen.getByText('B finished')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('starts a fresh chat session from the header', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async () => ({ success: true }));

    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();

    act(() => {
      listeners.get('session-init')?.({
        sessionId: 'old-session',
        problemStatement: 'Draft a project plan',
      });
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Start a new session' }),
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('start-new-chat-session', {});
    });
  });

  it('keeps only chat and training navigation plus bottom settings in the rail', () => {
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke: jest.fn(async () => null),
      },
    };

    renderChat();
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    const actions = [
      screen.getByRole('button', { name: 'Start a new session' }),
      screen.getByRole('button', { name: 'Collapse' }),
      screen.getByRole('button', { name: 'Close' }),
    ];

    actions.forEach((action) =>
      expect(action).toHaveStyle({
        display: 'inline-flex',
        alignItems: 'center',
      }),
    );
    const rail = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(rail).getAllByRole('button')).toHaveLength(3);
    expect(
      within(rail).getByRole('button', { name: 'Chat' }),
    ).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Settings' })).toHaveClass(
      'workspace-settings-button',
    );
    expect(
      screen
        .getByRole('button', { name: 'Training tasks' })
        .querySelector('[data-header-icon="todo"]'),
    ).toBeInTheDocument();
  });

  it('restores the active transcript after a renderer reload', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const writeText = jest.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const savedConversation = {
      sessionId: 'active-session',
      problem: 'Review prior literature',
      createdAt: 1753200000000,
      updatedAt: 1753203600000,
      messages: [
        { role: 'user', text: 'What does previous work fall short of?' },
        {
          role: 'tutor',
          text:
            'Prior work often assumes memory is already available.\n\n' +
            '```python\nfrom huggingface_hub import snapshot_download\n```\n',
        },
      ],
    };
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-chat-conversations') return [savedConversation];
      return null;
    });

    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    act(() => {
      listeners.get('session-init')?.({
        sessionId: 'active-session',
        problemStatement: 'Review prior literature',
      });
    });

    expect(
      await screen.findByText('What does previous work fall short of?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Prior work often assumes memory is already available.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('from huggingface_hub import snapshot_download'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy tutor message' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        savedConversation.messages[1].text.trim(),
      );
      expect(screen.getByText('Copied ✓')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Copy user message' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith(
        savedConversation.messages[0].text,
      );
    });
  });

  it('waits for the user to send a message before calling the tutor', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'send-chat-message') {
        return { guidance: 'Let’s discuss it.' };
      }
      return null;
    });

    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();

    act(() => {
      listeners.get('help-request')?.({
        phrase: 'Try a smaller example',
        label: 'Suggestion',
        rawObservation:
          'Suggestion: reduce the input.\n\nObservation: the full workflow is failing.',
        deferUntilUserMessage: true,
      });
    });

    expect(
      screen.getByText('Suggestion context attached: Try a smaller example'),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue('');
    expect(invoke).not.toHaveBeenCalledWith(
      'send-chat-message',
      expect.anything(),
    );

    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'Why would that help?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({
          userText: expect.stringContaining('Suggestion: reduce the input.'),
        }),
      );
    });
    const tutorPayload = invoke.mock.calls.find(
      ([channel]) => channel === 'send-chat-message',
    )?.[1] as { userText: string };
    expect(tutorPayload.userText).toContain(
      'Observation: the full workflow is failing.',
    );
    expect(tutorPayload.userText).toContain(
      'The user now says:\nWhy would that help?',
    );
    expect(screen.getByText('Why would that help?')).toBeInTheDocument();
    expect(
      screen.queryByText(/Suggestion context attached/),
    ).not.toBeInTheDocument();
  });

  it.each([true, false])('moves a staged task across chats and supports cancellation (cancel=%s)', async (cancel) => {
    const listeners = new Map<string, (value: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'start-new-chat-session') {
        listeners.get('session-init')?.({ sessionId: 'new', preserveDraft: false });
        return { success: true };
      }
      if (channel === 'send-chat-message') return { guidance: 'Done.' };
      return null;
    });
    (window as any).electron = { ipcRenderer: {
      invoke, sendMessage: jest.fn(),
      on: (channel: string, fn: (value: unknown) => void) => {
        listeners.set(channel, fn);
        return jest.fn();
      },
    } };
    renderChat();
    const open = async (sessionId: string) =>
      act(async () => listeners.get('session-init')?.({ sessionId }));
    await open('original');
    const composer = () => screen.getByLabelText('Message Coco');
    fireEvent.change(composer(), { target: { value: 'Unrelated draft' } });
    act(() => listeners.get('help-request')?.({
      execute: true, deferUntilUserMessage: true,
      rawObservation: 'Run the report.', screenObservation: 'Report on screen.',
      suggestion: { kind: 'delegate', title: 'Review totals', prompt: 'Run the report.' },
    }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start a new session' })));
    expect(composer()).toHaveValue('');
    expect(screen.getByText('Review totals')).toBeVisible();
    await open('another');
    expect(screen.getByText('Report on screen.')).toBeVisible();
    expect(invoke).not.toHaveBeenCalledWith('send-chat-message', expect.anything());
    if (cancel) {
      fireEvent.change(composer(), { target: { value: 'Only this' } });
      fireEvent.click(screen.getByRole('button', { name: 'Remove suggestion context' }));
      expect(screen.queryByText('Report on screen.')).toBeNull();
      expect(composer()).toHaveValue('Only this');
    }
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
    expect(invoke).toHaveBeenCalledWith('send-chat-message', expect.objectContaining({
      sessionId: 'another',
      userText: cancel ? 'Only this' : 'Run the report.',
      screenContext: cancel ? undefined : 'Report on screen.',
    }));
    await open('original');
    expect(composer()).toHaveValue('Unrelated draft');
    expect(screen.queryByText('Review totals')).toBeNull();
  });

  it('continues from the suggestion the user chose to chat about', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'send-chat-message') {
        return { guidance: 'It keeps you in charge of the claims.' };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    expect(listeners.has('chat-suggestion')).toBe(false);
    expect(listeners.has('reveal-chat-suggestion')).toBe(false);
    act(() => {
      listeners.get('help-request')?.({
        phrase: 'Verify the claims before you paste',
        label: 'suggestion',
        rawObservation:
          'I’d like to chat about this suggestion:\n\n**Verify the claims before you paste**',
        deferUntilUserMessage: true,
        suggestion: {
          observationId: 'obs-1',
          kind: 'content',
          title: 'Verify the claims before you paste',
          body: 'Run through three quick checks.',
          copyText: 'Run through three quick checks.',
        },
        screenObservation:
          'In Screenshot 1, the user is on an OpenReview form. The Questions field is empty.',
      });
    });

    expect(
      screen.getByText('Verify the claims before you paste'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Suggestion context attached/),
    ).not.toBeInTheDocument();
    const box = screen.getByPlaceholderText('Ask about this suggestion…');
    expect(box).toHaveFocus();
    expect(
      screen.getByText('In Screenshot 1, the user is on an OpenReview form.'),
    ).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith(
      'send-chat-message',
      expect.anything(),
    );

    expect(screen.queryByRole('button', { name: 'Run with Coco' })).toBeNull();
    fireEvent.change(box, { target: { value: 'Why does this help?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({
          userText: expect.stringContaining(
            'The user now says:\nWhy does this help?',
          ),
        }),
      );
    });
    const tutorPayload = invoke.mock.calls.find(
      ([channel]) => channel === 'send-chat-message',
    )?.[1] as { userText: string };
    expect(tutorPayload.userText).toContain(
      '**Verify the claims before you paste**',
    );
    // The observation goes along as screen context, not in the message.
    expect(tutorPayload.userText).not.toContain('OpenReview');
    expect(invoke).toHaveBeenCalledWith(
      'send-chat-message',
      expect.objectContaining({
        screenContext:
          'In Screenshot 1, the user is on an OpenReview form. The Questions field is empty.',
      }),
    );
    expect(
      screen.queryByRole('button', { name: 'Remove screen context' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Screen context/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Why does this help?' }),
    ).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask Coco/)).toBeInTheDocument();
  });

  it('sends invite screen context with the staged draft', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'ai_upskilling', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['ai_upskilling'];
      if (channel === 'send-chat-message') return { guidance: 'On it.' };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };
    renderChat();
    act(() => {
      listeners.get('help-request')?.({
        phrase: '',
        label: 'Reviewing a paper',
        rawObservation: '',
        screenObservation: 'The user is reviewing PRISM on OpenReview.',
        deferUntilUserMessage: true,
        draft: "I'm working on: Reviewing a paper. Help me with this.",
      });
    });
    expect(
      screen.getByText('The user is reviewing PRISM on OpenReview.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Suggestion context attached/),
    ).not.toBeInTheDocument();

    expect(screen.getByRole('textbox', { name: 'Message Coco' })).toHaveValue(
      "I'm working on: Reviewing a paper. Help me with this.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({
          userText: "I'm working on: Reviewing a paper. Help me with this.",
          screenContext: 'The user is reviewing PRISM on OpenReview.',
        }),
      ),
    );
  });

  it('leaves a request that arrives mid-reply in the message box', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) =>
      channel === 'send-chat-message' ? { streamed: true } : null,
    );
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'Summarize the spec PDF.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.anything(),
      ),
    );

    act(() => {
      listeners.get('help-request')?.({
        phrase: 'Tough moment. Take your time.',
        label: 'Stuck?',
        rawObservation: 'Help me with this.',
        screenObservation: 'The user has been idle on the spec PDF.',
      });
    });
    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue(
      'Help me with this.',
    );
    expect(
      screen.queryByText(/Suggestion context attached/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('The user has been idle on the spec PDF.'),
    ).toBeInTheDocument();
  });

  it('lets the user remove screen context before sending', async () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async (channel: string, _payload?: unknown) =>
      channel === 'send-chat-message' ? { guidance: 'Sure.' } : null,
    );
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };
    renderChat();
    act(() => {
      listeners.get('help-request')?.({
        phrase: '',
        label: 'stuck',
        rawObservation: '',
        screenObservation: 'The user is chatting privately in WeChat.',
        deferUntilUserMessage: true,
      });
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove screen context' }),
    );
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'What should I do next?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({ userText: 'What should I do next?' }),
      ),
    );
    const payload = invoke.mock.calls.find(
      ([channel]) => channel === 'send-chat-message',
    )?.[1] as { screenContext?: string };
    expect(payload.screenContext).toBeUndefined();
    expect(
      screen.queryByRole('button', { name: /Screen context/ }),
    ).not.toBeInTheDocument();
  });

  it('prefills an editable draft alongside the attached context', () => {
    const listeners = new Map<string, (data: unknown) => void>();
    const invoke = jest.fn(async () => null);
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: unknown) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    act(() => {
      listeners.get('help-request')?.({
        phrase: 'What Coco noticed',
        label: 'Drafting a social media thread',
        rawObservation: 'The user is drafting a thread in a notes app.',
        deferUntilUserMessage: true,
        draft:
          "I'm working on: Drafting a social media thread. Help me with this.",
      });
    });

    expect(screen.getByPlaceholderText(/Ask Coco/)).toHaveValue(
      "I'm working on: Drafting a social media thread. Help me with this.",
    );
    expect(
      screen.getByText('Suggestion context attached: What Coco noticed'),
    ).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith(
      'send-chat-message',
      expect.anything(),
    );
  });

  it('renders streamed text and tool-call lifecycle events in one reply', async () => {
    const listeners = new Map<string, (data: any) => void>();
    let requestId = '';
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'tool-chapter-progress') return { approved: true, denied: true, externalInformation: true, completedAt: '2026-10-26T00:00:00Z' };
      if (channel === 'send-chat-message') {
        requestId = payload.requestId;
        return { streamed: true };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: any) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };
    renderChat();

    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'What was I working on?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(requestId).not.toBe(''));

    act(() => {
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'tool_call_started',
        call: {
          id: 'tool-1',
          name: 'get_user_context',
          arguments: { query: 'roadmap', limit: 3, evidence_limit: 1 },
          status: 'running',
        },
      });
    });
    expect(screen.getByText('Searching…')).toBeInTheDocument();
    expect(screen.queryByText('Coco is thinking…')).not.toBeInTheDocument();

    act(() => {
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'tool_call_completed',
        call: {
          id: 'tool-1',
          name: 'get_user_context',
          arguments: { query: 'roadmap', limit: 3, evidence_limit: 1 },
          status: 'completed',
          result: { count: 1, results: [] },
        },
      });
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'text_delta',
        text: 'Your roadmap ',
      });
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'text_delta',
        text: 'was open.',
      });
    });
    expect(screen.getByText('1 found')).toBeInTheDocument();
    expect(screen.getByText('Your roadmap was open.')).toBeInTheDocument();

    act(() => {
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'done',
        guidance: 'Your roadmap was open.',
        llm_metrics: { total_tokens: 12 },
        tool_calls: [],
      });
    });
    expect(screen.queryByText('Coco is thinking…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Helpful' })).toBeInTheDocument();
  });

  it('lets AI Fluency Upskilling users manually open the session recap', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'ai_upskilling', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['ai_upskilling'];
      if (channel === 'check-understanding') return { success: true };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    const checkUnderstanding = await screen.findByRole('button', {
      name: 'Check my understanding',
    });
    fireEvent.mouseEnter(checkUnderstanding.parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Check my understanding');
    expect(checkUnderstanding.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    fireEvent.click(checkUnderstanding);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('check-understanding', {
        sessionId: null,
      });
    });
  });

  it.each([true, false])(
    'checks the selected tab without switching conversations again (check succeeds: %s)',
    async (success) => {
      let finishRestore: (result: unknown) => void = () => {};
      const restore = new Promise((resolve) => {
        finishRestore = resolve;
      });
      const invoke = jest.fn(async (channel: string) => {
        if (channel === 'get-profile')
          return { tutorScenario: 'ai_upskilling', aiTools: [] };
        if (channel === 'get-supported-modes') return ['ai_upskilling'];
        if (channel === 'get-chat-conversations')
          return [
            {
              sessionId: 'past-quiz-session',
              title: 'Past lesson',
              problem: 'Practice context',
              createdAt: 1,
              updatedAt: 2,
              messages: [
                { role: 'user', text: 'Help with context' },
                { role: 'tutor', text: 'Describe your constraints.' },
              ],
            },
          ];
        if (channel === 'check-understanding') return restore;
        if (channel === 'resume-chat-conversation') return { success: true };
        return null;
      });
      (window as any).electron = {
        ipcRenderer: {
          on: jest.fn(() => jest.fn()),
          sendMessage: jest.fn(),
          invoke,
        },
      };
      renderChat();
      await screen.findByRole('button', { name: 'Check my understanding' });
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Chat' }));
      const pastLesson = await screen.findByText('Past lesson');
      await act(async () => fireEvent.click(pastLesson));
      expect(
        screen.getByText('Describe your constraints.'),
      ).toBeInTheDocument();
      invoke.mockClear();
      fireEvent.click(
        screen.getByRole('button', { name: 'Check my understanding' }),
      );
      expect(invoke).toHaveBeenCalledWith('check-understanding', {
        sessionId: 'past-quiz-session',
      });
      const preparing = screen.getByRole('button', { name: 'Preparing understanding check' });
      expect(preparing).toBeDisabled();
      expect(preparing).toHaveAttribute('aria-busy', 'true');
      expect(within(preparing).getByRole('status')).toHaveTextContent('Preparing check…');
      expect(preparing.querySelector('.chat-understanding-spinner')).toBeInTheDocument();
      fireEvent.click(preparing);
      expect(
        invoke.mock.calls.some(
          ([channel]) => channel === 'resume-chat-conversation',
        ),
      ).toBe(false);
      await act(async () => {
        finishRestore({
          success,
          error: success ? undefined : 'Could not open quiz.',
        });
      });
      expect(
        invoke.mock.calls.filter(
          ([channel]) => channel === 'check-understanding',
        ),
      ).toHaveLength(1);
      expect(Boolean(screen.queryByText('Could not open quiz.'))).toBe(
        !success,
      );
      expect(screen.getByRole('button', { name: 'Check my understanding' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Preparing understanding check' })).not.toBeInTheDocument();
    },
  );

  it('allows an understanding check without discarding an unsent draft', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'ai_upskilling', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['ai_upskilling'];
      if (channel === 'check-understanding') return { success: true };
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    const finish = await screen.findByRole('button', {
      name: 'Check my understanding',
    });
    const inputBox = screen.getByPlaceholderText(/Ask Coco/);

    fireEvent.change(inputBox, { target: { value: 'Help with this draft' } });
    expect(finish).toBeEnabled();
    fireEvent.click(finish);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('check-understanding', {
        sessionId: null,
      }),
    );
    expect(inputBox).toHaveValue('Help with this draft');

    fireEvent.change(inputBox, { target: { value: '' } });
    expect(finish).toBeEnabled();
  });

  it('shows a highlighted screen prompt and two secondary suggestions', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'ai_upskilling', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['ai_upskilling'];
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();

    const starter = await screen.findByRole('button', {
      name: 'Help me with the current task on my screen',
    });
    expect(starter).toHaveStyle({ fontWeight: 700 });
    expect(
      screen.queryByRole('button', {
        name: 'Show me how to ask AI for a useful first draft.',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Review my recent work activity to find one part that AI could handle.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Suggest something useful to learn.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Suggest tasks for me/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Or try an example')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Find something useful to do or learn/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '✓ Finish' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    'Help me with the current task on my screen',
    'Review my recent work activity to find one part that AI could handle.',
    'Suggest something useful to learn.',
  ])('sends the prompt "%s" as an ordinary chat request', async (prompt) => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'ai_upskilling', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['ai_upskilling'];
      if (channel === 'send-chat-message') {
        return { guidance: 'Let’s look at your current task.' };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: prompt }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({
          userText: prompt,
          requestKind: 'chat',
        }),
      );
    });
    expect(screen.getByText(prompt)).toBeInTheDocument();
  });

  it('does not show the manual recap control in other modes', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-profile') {
        return { tutorScenario: 'everyday_support', aiTools: [] };
      }
      if (channel === 'get-supported-modes') return ['everyday_support'];
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
        sendMessage: jest.fn(),
        invoke,
      },
    };

    renderChat();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('get-profile'));
    expect(
      screen.queryByRole('button', { name: 'Check my understanding' }),
    ).not.toBeInTheDocument();
  });

  it('opens desktop previews for pending and sent image attachments', async () => {
    const listeners = new Map<string, (data: any) => void>();
    const sendMessage = jest.fn();
    const healthyService = {
      connected: true,
      status: 'healthy',
      modelAssessment: { status: 'verified', detail: 'Connected.' },
    };
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'get-model-configuration') {
        return {
          sensing: {
            id: 'sensing',
            label: 'Sensing',
            provider: 'gemini',
            model: 'gemini/vision',
          },
          tutors: [
            {
              id: 'primary',
              label: 'Primary',
              provider: 'anthropic',
              model: 'anthropic/tutor',
            },
          ],
          defaultTutorId: 'primary',
        };
      }
      if (channel === 'get-service-health') {
        return {
          checkedAt: Date.now(),
          sensing: healthyService,
          tutor: healthyService,
        };
      }
      if (channel === 'send-chat-message') {
        return { guidance: 'I can see the attachment.' };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: any) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage,
        invoke,
      },
    };
    renderChat();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('get-model-configuration'),
    );

    const imageDataUrl = 'data:image/png;base64,cHJldmlldw==';
    act(() => {
      listeners.get('hotkey-capture')?.({ imageDataUrl });
    });
    sendMessage.mockClear();

    fireEvent.click(
      screen.getByRole('button', { name: 'Preview attached image 1' }),
    );
    expect(sendMessage).toHaveBeenCalledWith('open-image-preview', {
      imageDataUrl,
    });
    sendMessage.mockClear();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Annotate hotkey screenshot 1',
      }),
    );
    expect(sendMessage).toHaveBeenCalledWith('open-image-preview', {
      imageDataUrl,
      editable: true,
    });

    const annotatedImageDataUrl = 'data:image/png;base64,YW5ub3RhdGVk';
    act(() => {
      listeners.get('image-annotation-saved')?.({
        originalImageDataUrl: imageDataUrl,
        imageDataUrl: annotatedImageDataUrl,
      });
    });
    expect(screen.getByAltText('Attachment 1')).toHaveAttribute(
      'src',
      annotatedImageDataUrl,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith(
        'send-chat-message',
        expect.objectContaining({
          images: [annotatedImageDataUrl],
          hotkeyImages: [annotatedImageDataUrl],
        }),
      );
    });
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Preview message attachment 1',
      }),
    );
    expect(sendMessage).toHaveBeenCalledWith('open-image-preview', {
      imageDataUrl: annotatedImageDataUrl,
    });
  });
  it('lets the user scroll up while a reply streams and jump back to it', async () => {
    const listeners = new Map<string, (data: any) => void>();
    let requestId = '';
    const invoke = jest.fn(async (channel: string, payload?: any) => {
      if (channel === 'send-chat-message') {
        requestId = payload.requestId;
        return { streamed: true };
      }
      return null;
    });
    (window as any).electron = {
      ipcRenderer: {
        on: jest.fn((channel: string, callback: (data: any) => void) => {
          listeners.set(channel, callback);
          return jest.fn();
        }),
        sendMessage: jest.fn(),
        invoke,
      },
    };
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/Ask Coco/), {
      target: { value: 'Explain the method section.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(requestId).not.toBe(''));

    const progress = screen.getByRole('button', {
      name: 'Coco is still writing…',
    });
    const list = progress.parentElement!;
    Object.defineProperty(list, 'scrollHeight', {
      configurable: true,
      value: 2000,
    });
    Object.defineProperty(list, 'clientHeight', {
      configurable: true,
      value: 500,
    });
    // Let the jump to the user's own message finish first.
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    // The user scrolls up to reread the start of the reply.
    list.scrollTop = 200;
    fireEvent.scroll(list);
    expect(
      screen.getByRole('button', {
        name: 'Coco is still writing… Jump to latest',
      }),
    ).toBeInTheDocument();

    act(() => {
      listeners.get('chat-stream-event')?.({
        requestId,
        type: 'text_delta',
        delta: 'The method has three parts.',
      });
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(list.scrollTop).toBe(200);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Coco is still writing… Jump to latest',
      }),
    );
    await waitFor(() => expect(list.scrollTop).toBe(2000));
    expect(
      screen.getByRole('button', { name: 'Coco is still writing…' }),
    ).toBeInTheDocument();
  });


});

it('opens the normal understanding check and preserves the unsent game idea',async()=>{
  const listeners=new Map<string,(value:any)=>void>();
  const sendMessage=jest.fn();
  const invoke=jest.fn(async(channel:string)=>{
    if(channel==='get-profile')return {tutorScenario:'ai_upskilling',aiTools:[]};
    if(channel==='get-supported-modes')return ['ai_upskilling'];
    if(channel==='check-understanding')return {success:true,kind:'quiz'};
    if(channel==='runner-state')return {sessionId:'runner',phase:'writing'};
    return null;
  });
  (window as any).electron={ipcRenderer:{on:jest.fn((channel,callback)=>{listeners.set(channel,callback);return ()=>listeners.delete(channel)}),invoke,sendMessage}};
  renderChat();
  await act(async()=>{listeners.get('session-init')?.({sessionId:'runner',problemStatement:'Make your own game with Coco'});listeners.get('runner-open-composer')?.({sessionId:'runner'});});
  const input=screen.getByPlaceholderText(/Ask Coco/);
  expect(input).toHaveValue('');
  const idea='Make a cute pink fox jump over crystals in space';
  fireEvent.change(input,{target:{value:idea}});
  await waitFor(()=>expect(sendMessage).toHaveBeenCalledWith('runner-draft',{sessionId:'runner',draft:idea}),{timeout:2500});
  fireEvent.click(screen.getByRole('button',{name:'Check my understanding'}));
  await waitFor(()=>expect(invoke).toHaveBeenCalledWith('check-understanding',{sessionId:'runner'}));
  expect(input).toHaveValue(idea);
  expect(screen.queryByRole('dialog', {name:'Check your understanding'})).not.toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('runner-action',{sessionId:'runner',action:'idea-check-suggestion'});
  expect(screen.queryByText('Check before you send.')).not.toBeInTheDocument();
  fireEvent.change(input,{target:{value:'Make the fox blue instead'}});
  expect(screen.queryByText('A pink fox jumping over crystals in space—is that right?')).not.toBeInTheDocument();
  expect(invoke.mock.calls.some(([channel])=>channel==='send-chat-message')).toBe(false);
});

it.each([
  {success:false,error:'Coco’s local tutor isn’t responding. Open Settings → Health and choose Retry.'},
  {success:false,error:'Couldn’t load your understanding check. Please try again.'},
])('allows an empty composer and shows quiz failures without losing the draft: %j',async response=>{
  const listeners=new Map<string,(value:any)=>void>();
  const invoke=jest.fn(async(channel:string)=>{
    if(channel==='get-profile')return {tutorScenario:'ai_upskilling',aiTools:[]};
    if(channel==='runner-state')return {sessionId:'runner',phase:'writing'};
    if(channel==='check-understanding')return response;
    return null;
  });
  (window as any).electron={ipcRenderer:{on:(channel:string,callback:any)=>{listeners.set(channel,callback);return()=>{};},invoke,sendMessage:jest.fn()}};
  renderChat();
  await act(async()=>{listeners.get('session-init')?.({sessionId:'runner',problemStatement:'Your game'});listeners.get('runner-open-composer')?.({sessionId:'runner'});});
  const button=screen.getByRole('button',{name:'Check my understanding'});
  fireEvent.click(button);
  await waitFor(()=>expect(invoke).toHaveBeenCalledWith('check-understanding',{sessionId:'runner'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(response.error);
  const input=screen.getByPlaceholderText(/Ask Coco/);
  fireEvent.change(input,{target:{value:'Make a snowy cat world'}});
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(response.error);
  expect(input).toHaveValue('Make a snowy cat world');
  expect(screen.queryByText('Did Coco get your idea?')).not.toBeInTheDocument();
});

it('keeps the published game visible and offers retry when the next change fails', async () => {
  const callbacks = new Map<string, Set<(value: unknown) => void>>();
  let state = {sessionId:'runner', version:'v1', phase:'review', hasChanges:true, error:null as string | null, lastRequest:'make it sunny'};
  const html = '<!doctype html><title>Last published game</title>';
  const invoke = jest.fn(async (channel: string) => {
    if (channel === 'runner-state') return state;
    if (channel === 'runner-preview') return {state, html};
    return null;
  });
  (window as any).electron = {ipcRenderer:{invoke, sendMessage:jest.fn(), on:(channel:string, callback:(value:unknown)=>void) => {
    if (!callbacks.has(channel)) callbacks.set(channel, new Set());
    callbacks.get(channel)!.add(callback);
    return () => callbacks.get(channel)?.delete(callback);
  }}};
  renderChat();
  await act(async () => callbacks.get('session-init')?.forEach(callback => callback({sessionId:'runner', problemStatement:'Game'})));
  expect(await screen.findByTitle('Your playable game', {}, {timeout:4000})).toHaveAttribute('srcdoc', html);
  expect(screen.queryByRole('button', {name:'Try again'})).toBeNull();
  state = {...state, phase:'writing', error:'The model connection failed.'};
  await act(async () => callbacks.get('runner-state-changed')?.forEach(callback => callback(state)));
  expect(screen.getByTitle('Your playable game')).toHaveAttribute('srcdoc', html);
  expect(screen.getByText('The model connection failed.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name:'Try again'}));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('runner-action', {sessionId:'runner', action:'retry'}));
});


it('clears a button highlight on click and does not restore a consumed instruction', async () => {
  const listeners = new Map<string, (value: unknown) => void>();
  const invoke = jest.fn(async () => null);
  const sendMessage = jest.fn();
  (window as any).electron = { ipcRenderer: {
    invoke, sendMessage,
    on: (channel: string, callback: (value: unknown) => void) => {
      listeners.set(channel, callback);
      return () => listeners.delete(channel);
    },
  }};
  const { container } = renderChat();
  const workspace = container.querySelector('.desktop-workspace');
  const instruction = {sessionId:'coco-setup', instructionId:'training-intro', highlight:'training'};
  await act(async () => listeners.get('runner-guide-highlight')?.(instruction));
  expect(workspace).toHaveAttribute('data-coaching-target', 'training');
  expect(screen.getByRole('button', {name:'Chat'})).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', {name:'Training tasks'}));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  expect(sendMessage).toHaveBeenCalledWith('runner-guide-control-used', {instructionId:'training-intro', target:'training'});
  await act(async () => listeners.get('runner-guide-highlight')?.(instruction));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  await act(async () => listeners.get('runner-guide-highlight')?.({sessionId:'coco-setup', instructionId:'tool-intro', highlight:'tool'}));
  expect(workspace).toHaveAttribute('data-coaching-target', 'tool');
  await act(async () => listeners.get('runner-guide-highlight')?.(null));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  expect(invoke).not.toHaveBeenCalledWith('runner-start');
  const trainingGuide = {sessionId:'coco-setup', instructionId:'anchored-training', highlight:'training',
    guide:{sessionId:'coco-setup', learningStep:'training', highlight:'training', label:'TRAINING TASKS', text:'Explore training.', action:'show-around', actionLabel:'Got it'}};
  await act(async () => listeners.get('runner-guide-highlight')?.(trainingGuide));
  fireEvent.click(screen.getByRole('button', {name:'Training tasks'}));
  // Opening Training must leave its explanatory tip available until Got it.
  expect(workspace).toHaveAttribute('data-coaching-target', 'training');
  expect(sendMessage).not.toHaveBeenCalledWith('runner-guide-control-used', {instructionId:'anchored-training', target:'training'});
});

it('highlights Workspace only while awaiting a folder and scopes quiz guidance to its conversation', async () => {
  const callbacks = new Map<string, Set<(value: unknown) => void>>();
  const listeners = { get: (channel: string) => (value: unknown) => callbacks.get(channel)?.forEach(callback => callback(value)) };
  const state = {sessionId:'runner', tour:'meet', phase:'play', starterBuild:'waiting'};
  (window as any).electron = { ipcRenderer: {
    invoke: jest.fn(async (channel: string) => {
      if (channel === 'get-profile') return {tutorScenario:'ai_upskilling', aiTools:[]};
      return channel === 'runner-state' ? state : null;
    }),
    sendMessage: jest.fn(),
    on: (channel: string, callback: (value: unknown) => void) => {
      if (!callbacks.has(channel)) callbacks.set(channel, new Set());
      callbacks.get(channel)!.add(callback);
      return () => callbacks.get(channel)?.delete(callback);
    },
  }};
  const { container } = renderChat();
  await act(async () => listeners.get('session-init')?.({sessionId:'runner', problemStatement:'Game'}));
  const workspace = container.querySelector('.desktop-workspace');
  await waitFor(() => expect(workspace).toHaveAttribute('data-coaching-target', 'workspace'));
  const folder = screen.getByRole('button', {name:'Choose working folder'});
  expect(folder).toHaveAttribute('data-coaching-control', 'workspace');
  await act(async () => fireEvent.click(folder));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  // Canceling the picker and a duplicate state update must not relight it.
  await act(async () => listeners.get('runner-state-changed')?.({...state}));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  await act(async () => listeners.get('runner-state-changed')?.({...state, selectedStarterDirectory:'/chosen'}));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  await act(async () => listeners.get('runner-guide-highlight')?.({sessionId:'another-conversation', highlight:'understanding'}));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  await act(async () => listeners.get('runner-guide-highlight')?.({sessionId:'runner', highlight:'understanding'}));
  expect(workspace).toHaveAttribute('data-coaching-target', 'understanding');
  const check = screen.getByRole('button', {name:'Check my understanding'});
  expect(check).toHaveAttribute('data-coaching-control', 'understanding');
  await act(async () => fireEvent.click(check));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
  await act(async () => listeners.get('runner-guide-highlight')?.(null));
  expect(workspace).not.toHaveAttribute('data-coaching-target');
});
