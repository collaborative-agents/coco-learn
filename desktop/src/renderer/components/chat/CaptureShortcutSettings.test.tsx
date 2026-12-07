import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import CaptureShortcutSettings from './CaptureShortcutSettings';

const initial = {
  accelerator: 'Control+Shift+Space',
  registered: true,
  tested: false,
};
function setup(failure = false) {
  const listeners: Record<string, (value: unknown) => void> = {};
  const invoke = jest.fn(async (channel, body) => {
    if (channel === 'ask-onboarding-screenshot') return { answer: '## Setup\n\n- The **setup window** is open.' };
    if (channel === 'get-capture-shortcut') return initial;
    if (channel === 'set-capture-shortcut')
      return failure
        ? { success: false, error: 'This shortcut is unavailable.' }
        : {
            success: true,
            accelerator: body.accelerator,
            registered: true,
            tested: false,
          };
    return { success: true };
  });
  (window as any).electron = {
    platform: 'win32',
    ipcRenderer: {
      invoke,
      on: (channel: string, callback: (value: unknown) => void) => {
        listeners[channel] = callback;
        return () => {
          delete listeners[channel];
        };
      },
    },
  };
  return { invoke, listeners };
}

it('only unlocks onboarding after a native shortcut event, then requires practice again for a changed binding', async () => {
  const { invoke, listeners } = setup();
  const ready = jest.fn();
  render(<CaptureShortcutSettings onReady={ready} />);
  const change = await screen.findByRole('button', {
    name: 'Change screenshot shortcut',
  });
  expect(ready).toHaveBeenLastCalledWith(false);
  await act(async () => {
    listeners['capture-shortcut-tested']({ ...initial, tested: true, capture: { id: 'first', image: 'data:image/png;base64,test' }, canAsk: true });
  });
  expect(screen.getByRole('img', { name: 'Your captured screen' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('Ask Coco about this screenshot'), { target: { value: 'What is open?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask Coco' }));
  expect(await screen.findByRole('heading', { name: 'Setup', level: 2 })).toBeVisible();
  expect(screen.getByRole('listitem')).toContainElement(screen.getByText('setup window', { selector: 'strong' }));
  expect(invoke).toHaveBeenCalledWith('ask-onboarding-screenshot', 'first', 'What is open?');
  expect(ready).toHaveBeenLastCalledWith(true);
  await act(async () => {
    fireEvent.click(change);
  });
  expect(ready).toHaveBeenLastCalledWith(false);
  fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
  expect(screen.getByText('Ctrl + …')).toBeVisible();
  fireEvent.keyDown(window, {
    key: 'k',
    code: 'KeyK',
    ctrlKey: true,
    altKey: true,
  });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('set-capture-shortcut', {
      accelerator: 'Control+Alt+K',
    }),
  );
  expect(await screen.findByText('Ctrl + Alt + K')).toBeVisible();
  expect(ready).toHaveBeenLastCalledWith(false);
  await act(async () => {
    listeners['capture-shortcut-tested']({
      accelerator: 'Control+Alt+K',
      registered: true,
      tested: true,
    });
  });
  expect(ready).toHaveBeenLastCalledWith(true);
});

it('shows a conflict and preserves the old shortcut', async () => {
  setup(true);
  render(<CaptureShortcutSettings />);
  const change = await screen.findByRole('button', {
    name: 'Change screenshot shortcut',
  });
  await act(async () => {
    fireEvent.click(change);
  });
  fireEvent.keyDown(change, {
    key: 'k',
    code: 'KeyK',
    ctrlKey: true,
    altKey: true,
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('unavailable');
  expect(screen.getByText('Ctrl + Shift + Space')).toBeVisible();
});

it('cancels recording with Escape or window blur without changing the binding', async () => {
  const { invoke } = setup();
  render(<CaptureShortcutSettings />);
  const change = await screen.findByRole('button', {
    name: 'Change screenshot shortcut',
  });
  await act(async () => {
    fireEvent.click(change);
  });
  fireEvent.keyDown(change, { key: 'Escape', code: 'Escape' });
  expect(invoke).not.toHaveBeenCalledWith(
    'set-capture-shortcut',
    expect.anything(),
  );
  await act(async () => {
    fireEvent.click(change);
  });
  fireEvent.blur(window);
  expect(
    screen.getByRole('button', { name: 'Change screenshot shortcut' }),
  ).toBeVisible();
  expect(invoke).toHaveBeenCalledWith('set-capture-shortcut-recording', false);
});

it('handles the current shortcut consumed by Electron rather than DOM keydown', async () => {
  const { listeners, invoke } = setup();
  render(<CaptureShortcutSettings />);
  const change = await screen.findByRole('button', {
    name: 'Change screenshot shortcut',
  });
  await act(async () => {
    fireEvent.click(change);
  });
  await act(async () => {
    listeners['capture-shortcut-recorded'](initial.accelerator);
  });
  expect(invoke).toHaveBeenCalledWith('set-capture-shortcut', {
    accelerator: initial.accelerator,
  });
});
