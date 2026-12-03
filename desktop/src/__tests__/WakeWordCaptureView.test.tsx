import { act, render, waitFor } from '@testing-library/react';
import WakeWordCaptureView from '../renderer/components/WakeWordCaptureView';
import { WakeWordListener } from '../renderer/wake-word-listener';

jest.mock('../renderer/wake-word-listener', () => ({
  WakeWordListener: jest.fn().mockImplementation(() => ({
    start: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn().mockResolvedValue(undefined),
  })),
}));

it('keeps microphone capture active through sleep changes and honors explicit pause', async () => {
  const listeners = new Map<string, (value?: unknown) => void>();
  const sendMessage = jest.fn();
  (window as any).electron = { ipcRenderer: {
    invoke: jest.fn(async (channel: string) => channel === 'get-wake-word-settings'
      ? { enabled: true, capturePaused: false }
      : { sleeping: true, tutoringAllowed: true }),
    on: jest.fn((channel: string, callback: (value?: unknown) => void) => {
      listeners.set(channel, callback);
      return () => listeners.delete(channel);
    }),
    sendMessage,
  } };
  render(<WakeWordCaptureView />);
  await act(async () => listeners.get('wake-word-capture-window-ready')?.());
  const listener = (WakeWordListener as jest.Mock).mock.results[0].value;
  await waitFor(() => expect(listener.start).toHaveBeenCalledTimes(1));
  const stops = listener.stop.mock.calls.length;
  await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: false, tutoringAllowed: true }));
  await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: true, tutoringAllowed: true }));
  expect(listener.stop).toHaveBeenCalledTimes(stops);
  expect(listener.start).toHaveBeenCalledTimes(1);
  const frame = new Uint8Array([1, 2]);
  listener.start.mock.calls[0][0](frame);
  expect(sendMessage).toHaveBeenCalledWith('wake-word-audio-frame', frame);
  await act(async () => listeners.get('wake-word-capture-paused-changed')?.({ paused: true }));
  expect(listener.stop.mock.calls.length).toBeGreaterThan(stops);
  await act(async () => listeners.get('wake-word-capture-paused-changed')?.({ paused: false }));
  expect(listener.start).toHaveBeenCalledTimes(2);
  await act(async () => listeners.get('coco-sleep-mode-changed')?.({ sleeping: true, tutoringAllowed: false }));
  expect(listener.stop.mock.calls.length).toBeGreaterThan(stops + 1);
});
