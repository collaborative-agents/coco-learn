import { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AgentContextSnapshot,
  AgentContextUsage,
  ContextCategory,
} from '../../../shared/agent-context';
import { S } from './styles';
import './ContextViewer.css';
import ActionTooltip from './ActionTooltip';
import ContextViewerAccess from './ContextViewerAccess';
import ToolViewerAccess from './ToolViewerAccess';
import ContextComposition from './ContextComposition';

const number = (value: number) => Math.round(value).toLocaleString();

function Category({ category }: { category: ContextCategory }) {
  return (
    <details className="context-category">
      <summary>
        {category.label}
        <span>≈ {number(category.tokens)} tokens</span>
      </summary>
      {category.children?.map((child) => (
        <Category key={child.id} category={child} />
      ))}
      {category.entries?.map((entry, index) => (
        // Entries have no stable IDs; their order belongs to this snapshot.
        // eslint-disable-next-line react/no-array-index-key
        <div className="context-entry" key={index}>
          <div>
            {entry.breadcrumb.join(' › ')} · ≈ {number(entry.tokens)} tokens
          </div>
          <pre>{entry.text}</pre>
        </div>
      ))}
    </details>
  );
}

function ContextDialog({
  sessionId,
  onClose,
}: {
  sessionId: string | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot, setSnapshot] = useState<AgentContextSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setError('');
    async function readContext() {
      try {
        const value = await window.electron?.ipcRenderer.invoke(
          'get-agent-context',
          sessionId,
        );
        if (!disposed) setSnapshot(value ?? null);
      } catch (reason) {
        if (!disposed)
          setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        if (!disposed) setLoading(false);
      }
    }
    readContext();
    return () => {
      disposed = true;
    };
  }, [sessionId]);
  return createPortal(
    <dialog
      ref={dialog}
      className="context-dialog"
      aria-labelledby="context-view-title"
      onCancel={onClose}
      onClose={onClose}
    >
      <header>
        <h2 id="context-view-title">What Coco Has as Context</h2>
        <button type="button" onClick={onClose} aria-label="Close context">
          ×
        </button>
      </header>
      <div className="context-body" aria-busy={loading}>
        {error && <p role="alert">Could not load context: {error}</p>}
        {!error && loading && <p role="status">Reading context…</p>}
        {!error && !loading && snapshot && (
          <>
            <ContextComposition snapshot={snapshot} />
            {snapshot.categories.map((category) => (
              <Category key={category.id} category={category} />
            ))}
          </>
        )}
        {!error && !loading && !snapshot && (
          <p>Send a message in this session to view its context.</p>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

export default function ContextViewer({
  sessionId,
  sending = false,
}: {
  sending?: boolean;
  sessionId: string | null;
}) {
  const [usage, setUsage] = useState<AgentContextUsage | null>(null);
  const unknownCapacity = usage?.contextWindowSource === 'fallback';
  const percent =
    !unknownCapacity &&
    usage &&
    typeof usage.tokens === 'number' &&
    Number.isFinite(usage.tokens) &&
    usage.contextWindow > 0
      ? (100 * usage.tokens) / usage.contextWindow
      : null;
  const tokenLabel =
    usage?.tokens != null ? `≈ ${number(usage.tokens)} tokens` : null;
  const estimateLabel = usage?.estimated ? '≈ ' : '';
  useEffect(() => {
    setUsage(null);
    if (!sessionId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await window.electron?.ipcRenderer.invoke(
          'get-agent-context-usage',
          sessionId,
        );
        if (active) setUsage(result ?? null);
      } catch {
        if (active) setUsage(null);
      } finally {
        if (active && sending) timer = setTimeout(refresh, 3000);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [sending, sessionId]);
  const [open, setOpen] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const unlocked = useContext(ContextViewerAccess);
  const toolsUnlocked = useContext(ToolViewerAccess);
  const [questSessionId, setQuestSessionId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setQuestSessionId(null);
    if (sessionId && !unlocked) {
      window.electron?.ipcRenderer
        .invoke('context-chapter-session', sessionId)
        .then((value) => {
          if (active && value?.sessionId === sessionId)
            setQuestSessionId(sessionId);
          return undefined;
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [sessionId, unlocked]);
  const canInspect =
    unlocked || Boolean(sessionId && questSessionId === sessionId);
  useEffect(() => {
    const inspect = (event: Event) => {
      if (canInspect && (event as CustomEvent).detail === sessionId)
        setOpen(true);
    };
    window.addEventListener('coco:inspect-context', inspect);
    return () => window.removeEventListener('coco:inspect-context', inspect);
  }, [canInspect, sessionId]);
  const button = useRef<HTMLButtonElement>(null);
  if (!canInspect && !toolsUnlocked) return null;
  return (
    <>
      <ActionTooltip
        label={
          unknownCapacity
            ? 'Estimated context tokens; model capacity is unknown'
            : percent == null
              ? 'View conversation context'
              : `${estimateLabel}${Math.round(percent)}% of configured context capacity; usage may differ from the provider`
        }
      >
        <button
          ref={button}
          type="button"
          className="chat-composer-context"
          aria-label={
            unknownCapacity && tokenLabel
              ? `Context, ${tokenLabel}, model capacity unknown`
              : percent == null
                ? 'Context'
                : `Context, ${estimateLabel}${Math.round(percent)}% used`
          }
          style={{
            ...S.finishTaskBtn,
            background: 'var(--coco-color-surface-subtle)',
            color: 'var(--coco-color-text-secondary)',
          }}
          onClick={() => (canInspect ? setOpen(true) : setShowHint(true))}
          aria-haspopup="dialog"
        >
          {unknownCapacity && tokenLabel ? (
            <span className="composer-context-reading">{tokenLabel}</span>
          ) : percent != null ? (
            <span
              className="composer-context-reading"
              data-level={
                percent >= 85 ? 'high' : percent >= 70 ? 'warn' : 'normal'
              }
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  stroke="currentColor"
                  strokeOpacity=".2"
                  strokeWidth="2.5"
                />
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  pathLength="100"
                  strokeDasharray={`${Math.min(percent, 100)} 100`}
                  transform="rotate(-90 8 8)"
                />
              </svg>
              {estimateLabel}
              {Math.round(percent)}%
            </span>
          ) : (
            <>
              <svg
                className="chat-composer-context-icon"
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m12 3 9 5-9 5-9-5 9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5" />
              </svg>
              <span className="chat-composer-action-label">Context</span>
            </>
          )}
        </button>
      </ActionTooltip>
      {!canInspect && showHint && (
        <span className="context-viewer-locked-hint" role="status">
          Complete Chapter 2 · Context to unlock this viewer.
        </span>
      )}
      {canInspect && open && (
        <ContextDialog
          key={sessionId}
          sessionId={sessionId}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
