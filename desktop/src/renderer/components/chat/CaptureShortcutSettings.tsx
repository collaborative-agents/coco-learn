/* eslint-disable react/require-default-props -- React 19 uses default function parameters. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  captureShortcutFromKey,
  captureShortcutLabel,
  type CaptureShortcutState,
} from '../../../shared/capture-shortcut';
import ScreenshotQuestion, { type PracticeCapture } from '../onboarding/ScreenshotQuestion';
import './CaptureShortcutSettings.css';

type PracticeSettings = CaptureShortcutState & { capture?: PracticeCapture; canAsk?: boolean };

export default function CaptureShortcutSettings({
  onReady,
}: {
  onReady?: (ready: boolean) => void;
}) {
  const [settings, setSettings] = useState<PracticeSettings | null>(null);
  const [recording, setRecording] = useState(false);
  const [heldKeys, setHeldKeys] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const recordingRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mac = window.electron?.platform === 'darwin';
  const ipc = window.electron?.ipcRenderer;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await ipc.invoke('get-capture-shortcut');
      if (typeof result?.accelerator !== 'string')
        throw new Error('Could not load the shortcut. Please retry.');
      setSettings(result);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not load the shortcut. Please retry.',
      );
    } finally {
      setLoading(false);
    }
  }, [ipc]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    onReady?.(
      Boolean(settings?.registered && settings.tested && !recording && !saving),
    );
  }, [settings, recording, saving, onReady]);

  const stopRecording = useCallback(() => {
    recordingRef.current = false;
    setRecording(false);
    setHeldKeys('');
    ipc.invoke('set-capture-shortcut-recording', false).catch(() => {});
  }, [ipc]);

  useEffect(() => {
    if (!recording) return undefined;
    window.addEventListener('blur', stopRecording);
    return () => window.removeEventListener('blur', stopRecording);
  }, [recording, stopRecording]);

  const save = useCallback(
    async (accelerator: string) => {
      stopRecording();
      setSaving(true);
      setError('');
      try {
        const result = await ipc.invoke('set-capture-shortcut', {
          accelerator,
        });
        if (!result?.success)
          throw new Error(result?.error || 'Could not save the shortcut.');
        setSettings(result);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not save the shortcut.',
        );
      } finally {
        setSaving(false);
      }
    },
    [ipc, stopRecording],
  );

  useEffect(() => {
    const changed = ipc.on?.('capture-shortcut-changed', (value) =>
      setSettings(value as CaptureShortcutState),
    );
    const tested = ipc.on?.('capture-shortcut-tested', (value) => {
      const result = value as PracticeSettings;
      setSettings(result);
      setError(result.error || '');
    });
    // Electron consumes an already registered shortcut before DOM keydown.
    const recorded = ipc.on?.('capture-shortcut-recorded', (value) => {
      if (recordingRef.current && typeof value === 'string') save(value);
    });
    return () => {
      changed?.();
      tested?.();
      recorded?.();
      ipc.invoke('set-capture-shortcut-recording', false).catch(() => {});
    };
  }, [ipc, save]);

  useEffect(() => {
    function updateModifiers(event: KeyboardEvent) {
      if (!recordingRef.current) return;
      setHeldKeys([
        event.ctrlKey && 'Ctrl',
        event.altKey && (mac ? 'Option' : 'Alt'),
        event.shiftKey && 'Shift',
        event.metaKey && (mac ? 'Cmd' : 'Win'),
      ].filter(Boolean).join(' + '));
    }

    function keyDown(event: KeyboardEvent) {
      if (!recordingRef.current) return;
      if (event.key === 'Escape' || (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey)) {
        stopRecording();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      updateModifiers(event);
      try {
        const accelerator = captureShortcutFromKey(event, mac);
        if (accelerator) save(accelerator);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Choose another shortcut.');
      }
    }

    function cancelOutside(event: PointerEvent) {
      if (recordingRef.current && !buttonRef.current?.contains(event.target as Node)) stopRecording();
    }
    window.addEventListener('keydown', keyDown, true);
    window.addEventListener('keyup', updateModifiers, true);
    window.addEventListener('pointerdown', cancelOutside, true);
    return () => {
      window.removeEventListener('keydown', keyDown, true);
      window.removeEventListener('keyup', updateModifiers, true);
      window.removeEventListener('pointerdown', cancelOutside, true);
    };
  }, [mac, save, stopRecording]);

  let recordLabel = 'Change shortcut';
  if (recording) recordLabel = 'Press your shortcut…';
  if (saving) recordLabel = 'Saving…';

  return (
    <div className="capture-shortcut-settings">
      <h3>Screenshot shortcut</h3>
      <p>
        Bring Coco into what you’re working on. Your shortcut captures the
        screen under your pointer and opens a preview to review or mark up
        before attaching it to chat.
      </p>
      {settings && (
        <div className="capture-shortcut-control">
          <kbd>{recording ? (heldKeys ? `${heldKeys} + …` : '…') : captureShortcutLabel(settings.accelerator, mac)}</kbd>
          <button
            ref={buttonRef}
            type="button"
            className="ob-btn ob-btn-secondary"
            disabled={saving || loading}
            aria-label={
              recording ? 'Press your shortcut' : 'Change screenshot shortcut'
            }
            aria-describedby="capture-shortcut-instructions"
            onClick={async () => {
              if (recording) {
                stopRecording();
                return;
              }
              recordingRef.current = true;
              setRecording(true);
              setError('');
              try {
                const result = await ipc.invoke(
                  'set-capture-shortcut-recording',
                  true,
                );
                if (!result?.success)
                  throw new Error(
                    'Could not record a shortcut. Please try again.',
                  );

              } catch (reason) {
                stopRecording();
                setError(
                  reason instanceof Error
                    ? reason.message
                    : 'Could not record a shortcut.',
                );
              }
            }}

          >
            {recordLabel}
          </button>
        </div>
      )}
      <p id="capture-shortcut-instructions" className="capture-shortcut-note">
        {recording
          ? 'Hold Ctrl, Command, Alt or the Windows key with another key. Esc cancels.'
          : 'Works across apps while Coco is running. Change it any time in Settings → General.'}
      </p>
      {loading && <p role="status">Loading shortcut…</p>}
      {!loading && settings && !settings.registered && (
        <p role="alert">
          {settings.error ||
            'This shortcut is unavailable. Choose another combination.'}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!settings && !loading && (
        <button type="button" onClick={load}>
          Retry shortcut settings
        </button>
      )}
      {onReady && settings?.registered && !recording && !saving && (
        settings.tested && settings.capture ? (
          <ScreenshotQuestion key={settings.capture.id} capture={settings.capture} canAsk={Boolean(settings.canAsk)} />
        ) : (
          <div className="capture-shortcut-practice" role="status">
            <strong>Give it a try: press {captureShortcutLabel(settings.accelerator, mac)}</strong>
            <p>Capture your screen, then ask Coco a question about it here.</p>
          </div>
        )
      )}
    </div>
  );
}
