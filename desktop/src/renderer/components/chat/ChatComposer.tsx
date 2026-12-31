/* eslint-disable react/require-default-props -- React 19 uses default function parameters. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type React from 'react';
import { S } from './styles';
import SkillPicker from './SkillPicker';
import ChatComposerActions from './ChatComposerActions';
import './ChatComposer.css';
import AgentWorkspace from './AgentWorkspace';
import { ScreenContextChip } from './ScreenContext';
import type { PendingSuggestion, SavedConversation } from './types';
import type { VoiceRecorderStatus } from '../../voice-recorder';
import {
  captureShortcutLabel,
  type CaptureShortcutState,
} from '../../../shared/capture-shortcut';

interface Props {
  modelPicker?: React.ReactNode;
  workspaceSessionId: string | null;
  agentRunning: boolean;
  stopAgent: () => Promise<void>;
  pendingContextLabel: string | null;
  pendingContextRef: React.RefObject<string | null>;
  setPendingContextLabel: React.Dispatch<React.SetStateAction<string | null>>;
  pendingSuggestion: PendingSuggestion | null;
  removeSuggestion: () => void;
  removeSuggestionScreen: () => void;
  /** Incremented to move the keyboard focus to the message box. */
  composerFocusRequest: number;
  /** Screen context to send with the next message, if any. */
  pendingScreenContext: string | null;
  clearPendingScreenContext: () => void;
  pendingImages: string[];
  openImagePreview: (imageDataUrl: string) => void;
  openImageAnnotator: (imageDataUrl: string) => void;
  pendingHotkeyImagesRef: React.RefObject<Set<string>>;
  setPendingImages: React.Dispatch<React.SetStateAction<string[]>>;
  understandingError: string;
  sending: boolean;
  voiceState: VoiceRecorderStatus | 'idle' | 'requesting';
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  voiceActive: boolean;
  startingNewSession: boolean;
  reviewing: SavedConversation | null;
  handleVoiceClick: (fromWakeWord?: boolean) => Promise<void>;
  profile: { scenario: string; aiTools: string[]; hideAvatar: boolean };
  checkingUnderstanding: boolean;
  handleCheckUnderstanding: () => Promise<void>;
  canSend: boolean;
  handleSend: () => void;
  voiceStatusText: string;
  voiceError: string;
  /** Element that accepts dropped files, such as the whole chat panel. Defaults to the composer box. */
  dropZone?: HTMLElement | null;
}

export default function ChatComposer({
  modelPicker,
  workspaceSessionId,
  agentRunning,
  stopAgent,
  pendingContextLabel,
  pendingContextRef,
  setPendingContextLabel,
  pendingSuggestion,
  removeSuggestion,
  removeSuggestionScreen,
  composerFocusRequest,
  pendingScreenContext,
  clearPendingScreenContext,
  pendingImages,
  openImagePreview,
  openImageAnnotator,
  pendingHotkeyImagesRef,
  setPendingImages,
  understandingError,
  sending,
  voiceState,
  input,
  setInput,
  onPaste,
  onKeyDown,
  voiceActive,
  startingNewSession,
  reviewing,
  handleVoiceClick,
  profile,
  checkingUnderstanding,
  handleCheckUnderstanding,
  canSend,
  handleSend,
  voiceStatusText,
  voiceError,
  dropZone,
}: Props) {
  const [shortcut, setShortcut] = useState<CaptureShortcutState | null>(null);
  useEffect(() => {
    let active = true;
    const update = (value: unknown) => {
      if (
        active &&
        typeof (value as CaptureShortcutState)?.accelerator === 'string'
      )
        setShortcut(value as CaptureShortcutState);
    };
    window.electron?.ipcRenderer
      .invoke('get-capture-shortcut')
      .then(update)
      .catch(() => {});
    const unsubscribe = window.electron?.ipcRenderer.on?.(
      'capture-shortcut-changed',
      update,
    );
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);
  const [attachmentError, setAttachmentError] = useState('');
  const attachmentDisabled =
    sending ||
    startingNewSession ||
    checkingUnderstanding ||
    voiceState !== 'idle';
  const attachPaths = (paths: string[]) => {
    const uniquePaths = [...new Set(paths.filter(Boolean))];
    if (!uniquePaths.length) return;
    setAttachmentError('');
    // Keep references in the prompt so they also survive conversation saves and retries.
    // JSON quoting preserves spaces, newlines, and Windows path separators.
    const references = uniquePaths.map((path) => `@${JSON.stringify(path)}`);
    setInput(
      (previous) =>
        `${previous}${previous && !previous.endsWith('\n') ? '\n' : ''}${references.join('\n')}\n`,
    );
  };
  const attachFiles = async () => {
    try {
      const result =
        await window.electron?.ipcRenderer.invoke('select-chat-files');
      if (result && !result.canceled) attachPaths(result.filePaths);
    } catch {
      setAttachmentError('Could not select files. Please try again.');
    }
  };
  const attachDroppedFiles = (fileList: FileList) => {
    try {
      const files = Array.from(fileList);
      // Read dropped images now, like a pasted image. A screenshot dragged
      // from the macOS thumbnail lives in a temp folder that is deleted right
      // after the drop, so a path to it would break before the message is sent.
      const isImage = (file: File) => file.type.startsWith('image/');
      files.filter(isImage).forEach((file) => {
        const reader = new FileReader();
        reader.onload = () =>
          setPendingImages((prev) => [...prev, String(reader.result)]);
        reader.onerror = () =>
          setAttachmentError(
            'Could not read a dropped image. Try pasting it instead.',
          );
        reader.readAsDataURL(file);
      });
      const paths = files
        .filter((file) => !isImage(file))
        .map((file) => window.electron?.webUtils.getPathForFile(file) || '');
      attachPaths(paths);
      if (paths.some((path) => !path)) {
        setAttachmentError(
          'Some files have no local path. Save them to your computer first.',
        );
      }
    } catch {
      setAttachmentError(
        'Could not attach files. Try the Attach files button.',
      );
    }
  };
  // Show a drop overlay while files are dragged over the drop zone.
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [surfaceEl, setSurfaceEl] = useState<HTMLDivElement | null>(null);
  const zone = dropZone ?? surfaceEl;
  // Native listeners are attached once per zone, so read the latest state here.
  const dropRef = useRef({ attachmentDisabled, attachDroppedFiles });
  dropRef.current = { attachmentDisabled, attachDroppedFiles };
  useEffect(() => {
    if (!zone) return undefined;
    // dragenter and dragleave also fire for every child, so count the depth.
    let depth = 0;
    const hasFiles = (event: DragEvent) =>
      Boolean(event.dataTransfer?.types.includes('Files'));
    const end = () => {
      depth = 0;
      setDraggingFiles(false);
    };
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDraggingFiles(true);
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = dropRef.current.attachmentDisabled
        ? 'none'
        : 'copy';
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDraggingFiles(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      end();
      if (!dropRef.current.attachmentDisabled)
        dropRef.current.attachDroppedFiles(event.dataTransfer.files);
    };
    zone.addEventListener('dragenter', onEnter);
    zone.addEventListener('dragover', onOver);
    zone.addEventListener('dragleave', onLeave);
    zone.addEventListener('drop', onDrop);
    // A drag cancelled with Esc or dropped elsewhere may skip our dragleave.
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      zone.removeEventListener('dragenter', onEnter);
      zone.removeEventListener('dragover', onOver);
      zone.removeEventListener('dragleave', onLeave);
      zone.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
      end();
    };
  }, [zone]);
  const dropOverlay = (
    <div
      className="chat-drop-overlay"
      data-disabled={attachmentDisabled ? 'true' : undefined}
      aria-hidden="true"
    >
      <svg
        width="32"
        height="32"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 16V4" />
        <path d="m7 9 5-5 5 5" />
        <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
      </svg>
      <span className="chat-drop-overlay-title">
        {attachmentDisabled
          ? 'Wait for Coco to finish before adding files'
          : 'Drop files to add them to your message'}
      </span>
    </div>
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (composerFocusRequest > 0) textareaRef.current?.focus();
  }, [composerFocusRequest]);

  return (
    <div style={S.composer}>
      <AgentWorkspace
        key={workspaceSessionId}
        sessionId={workspaceSessionId}
        disabled={sending || startingNewSession || checkingUnderstanding}
        running={agentRunning}
        onStop={stopAgent}
      />
      <div
        ref={setSurfaceEl}
        className="chat-composer-surface"
        style={S.composerSurface}
      >
        {draggingFiles && zone && createPortal(dropOverlay, zone)}
        {pendingSuggestion && (
          <ScreenContextChip
            key={pendingSuggestion.suggestion.observationId}
            suggestion={{
              title: pendingSuggestion.suggestion.title,
              execute: pendingSuggestion.execute,
            }}
            text={pendingSuggestion.seed}
            onRemove={removeSuggestion}
          />
        )}
        {pendingSuggestion?.screenContext && (
          <ScreenContextChip
            text={pendingSuggestion.screenContext}
            onRemove={removeSuggestionScreen}
          />
        )}
        {pendingContextLabel && (
          <div style={S.pendingContext}>
            <span style={S.pendingContextText}>
              Suggestion context attached: {pendingContextLabel}
            </span>
            <button
              type="button"
              style={S.pendingContextX}
              aria-label="Remove suggestion context"
              title="Remove suggestion context"
              onClick={() => {
                pendingContextRef.current = null;
                setPendingContextLabel(null);
              }}
            >
              ×
            </button>
          </div>
        )}
        {pendingScreenContext && (
          <ScreenContextChip
            text={pendingScreenContext}
            onRemove={clearPendingScreenContext}
          />
        )}
        {pendingImages.length > 0 && (
          <div style={S.pending}>
            {pendingImages.map((src, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i} style={S.pendingThumbWrap}>
                <button
                  type="button"
                  style={S.imagePreviewButton}
                  aria-label={`Preview attached image ${i + 1}`}
                  title="Preview image"
                  onClick={() => openImagePreview(src)}
                >
                  <img src={src} alt={`Attachment ${i + 1}`} style={S.thumb} />
                </button>
                {pendingHotkeyImagesRef.current.has(src) && (
                  <button
                    type="button"
                    style={S.pendingAnnotate}
                    aria-label={`Annotate hotkey screenshot ${i + 1}`}
                    onClick={() => openImageAnnotator(src)}
                  >
                    ✎ Edit
                  </button>
                )}
                <button
                  type="button"
                  style={S.pendingX}
                  aria-label={`Remove attached image ${i + 1}`}
                  title="Remove image"
                  onClick={() => {
                    pendingHotkeyImagesRef.current.delete(src);
                    setPendingImages((prev) => prev.filter((_, j) => j !== i));
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {understandingError && (
          <div role="alert" style={S.understandingError}>
            {understandingError}
          </div>
        )}
        {attachmentError && (
          <div role="alert" style={S.understandingError}>
            {attachmentError}
          </div>
        )}
        <textarea
          style={S.textarea}
          rows={2}
          aria-label="Message Coco"
          ref={textareaRef}
          placeholder={
            // eslint-disable-next-line no-nested-ternary
            voiceState !== 'idle'
              ? 'Listening to your voice…'
              : pendingSuggestion?.execute
                ? 'Add instructions or press Send to run…'
                : pendingSuggestion
                ? 'Ask about this suggestion…'
                : 'Ask Coco… (drop files or paste an image)'
          }
          value={input}
          disabled={voiceState !== 'idle'}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
        />
        <ChatComposerActions
          sending={sending}
          onAttachFiles={attachFiles}
          attachmentDisabled={attachmentDisabled}
          modelPicker={modelPicker}
          skillPicker={
            <SkillPicker
              key={`skills:${workspaceSessionId}`}
              disabled={attachmentDisabled}
              onSelect={(name) => {
                setInput(
                  (previous) =>
                    `/skill:${name} ${previous.replace(/^\/skill:[a-z0-9-]+\s*/, '')}`,
                );
                textareaRef.current?.focus();
              }}
            />
          }
          sessionId={workspaceSessionId}
          showUnderstandingCheck={profile.scenario === 'ai_upskilling'}
          checkingUnderstanding={checkingUnderstanding}
          understandingDisabled={Boolean(
            sending ||
              startingNewSession ||
              checkingUnderstanding ||
              voiceState !== 'idle',
          )}
          onCheckUnderstanding={handleCheckUnderstanding}
          voiceActive={voiceActive}
          voiceDisabled={
            sending ||
            startingNewSession ||
            checkingUnderstanding ||
            Boolean(reviewing) ||
            voiceState === 'requesting'
          }
          onVoiceClick={() => handleVoiceClick()}
          canSend={canSend}
          onSend={handleSend}
        />
      </div>
      {voiceState !== 'idle' && (
        <div style={S.voiceHint}>{voiceStatusText}</div>
      )}
      {voiceState === 'idle' && voiceError && (
        <div style={S.voiceError}>{voiceError}</div>
      )}
      {voiceState === 'idle' && !voiceError && shortcut?.registered && (
        <div style={S.hotkeyHint}>
          Press{' '}
          <span style={S.hotkeyKbd}>
            {captureShortcutLabel(
              shortcut.accelerator,
              window.electron?.platform === 'darwin',
            )}
          </span>{' '}
          anytime to grab a screenshot
        </div>
      )}
    </div>
  );
}
