import { useLayoutEffect, useRef, useState } from 'react';
import { canOpenDesignDay } from '../../../shared/design-course';
import type { DailyReflection } from '../../../shared/study';
import TrainingProgress from './TrainingProgress';
import TrainingDialog from './TrainingDialog';
import DailyReflectionForm from './DailyReflectionForm';
import ReflectionCompleted from './ReflectionCompleted';
import tasks from './digital-design.json';
import { api } from './training-api';

type PromptOptions = {
  defaultOption: string;
  options: { label: string; note?: string; prompt: string }[];
};

type LessonPage = {
  title: string;
  goal?: string;
  intro?: string;
  content?: (string | { heading: string } | { prompt: string } | { promptOptions: PromptOptions } | { links: { label: string; url: string }[] })[];
  brief?: {
    title: string;
    paragraphs: string[];
    links: { label: string; url: string }[];
  };
  steps: {
    title: string;
    body: string | (string | { label: string; destination: string })[];
    links?: { label: string; url: string }[];
    prompt?: string;
  }[];
};

const introduction: LessonPage = tasks[0].pages[0];

function renderLessonText(text: string) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g).map((part, index) => {
    if (index % 2 === 0) return part;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link)
      return <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    if (part.startsWith('`'))
      return <code key={index}>{part.slice(1, -1)}</code>;
    return <strong key={index}>{part.slice(2, -2)}</strong>;
  });
}

function CopyablePrompt({ text }: { text: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
  };
  return (
    <div className="design-copyable-prompt">
      <blockquote>{text}</blockquote>
      <button
        type="button"
        className="design-prompt-copy"
        aria-label={status === 'copied' ? 'Prompt copied' : 'Copy prompt'}
        title={status === 'copied' ? 'Copied!' : 'Copy prompt'}
        onClick={() => void copy()}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {status === 'copied' ? <path d="m5 12 4 4L19 6" /> : <>
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
          </>}
        </svg>
      </button>
      {status === 'error' && <span role="alert">Could not copy. Select the prompt and copy it manually.</span>}
    </div>
  );
}

function EditorPrompt({ defaultOption, options }: PromptOptions) {
  const [selected, setSelected] = useState(defaultOption);
  const option = options.find(item => item.label === selected) ?? options[0];
  return (
    <div className="design-editor-prompt">
      <div className="design-editor-prompt-heading">
        <span>If you use</span>
        <div className="design-editor-toggle" role="group" aria-label="Video editor">
          {options.map(item => (
            <button key={item.label} type="button" aria-pressed={item.label === option.label} onClick={() => setSelected(item.label)}>
              {item.label}
              {item.note && <span className="design-editor-note">{item.note}</span>}
            </button>
          ))}
        </div>
        <span>try this prompt:</span>
      </div>
      <CopyablePrompt key={option.label} text={option.prompt} />
    </div>
  );
}

function ProjectBrief({
  brief,
  collapsible = false,
}: {
  brief: NonNullable<LessonPage['brief']>;
  collapsible?: boolean;
}) {
  const title = (
    <>
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4" />
      </svg>
      {brief.title}
    </>
  );
  const content = (
    <>
      {brief.paragraphs.map((paragraph) => (
        <p key={paragraph}>{renderLessonText(paragraph)}</p>
      ))}
      <div className="design-day-links">
        <span>Watch for inspiration</span>
        {brief.links.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
            {link.label}
          </a>
        ))}
      </div>
    </>
  );
  if (collapsible)
    return (
      <details className="design-project-brief design-project-reminder">
        <summary>{title}</summary>
        {content}
      </details>
    );
  return (
    <section className="design-project-brief" aria-label="Film project brief">
      <h4>{title}</h4>
      {content}
    </section>
  );
}

export type WorkshopState = {
  enrolled: boolean;
  generalSelected?: boolean;
  syncFailed?: boolean;
  completed: number[];
  pending?: number[];
  retryUploads?: number[];
};

export default function DesignWorkshop({
  state,
  update,
  lessonVisible,
  adminMode,
  onOpenConnections,
  onOpenTool,
}: {
  lessonVisible: boolean;
  adminMode: boolean;
  onOpenConnections?: () => void;
  onOpenTool: () => void;
  state: WorkshopState;
  update: (s: WorkshopState) => void;
}) {
  const [day, select] = useState(1);
  const [view, setView] = useState<'timeline' | 'task' | 'survey' | 'complete'>(
    'timeline',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const retryUpload = Boolean(state.retryUploads?.includes(day));
  const [description, setDescription] = useState('');
  const task = tasks[day - 1];
  const [pageIndex, setPageIndex] = useState(0);
  const pageIntro = useRef<HTMLParagraphElement>(null);
  const page: LessonPage = task.pages[pageIndex];
  const reminder = page.brief ?? introduction.brief;
  const multiPage = task.pages.length > 1;
  const lastPage = pageIndex === task.pages.length - 1;
  useLayoutEffect(() => {
    if (lessonVisible && view === 'task' && multiPage)
      pageIntro.current?.focus();
  }, [view, pageIndex, multiPage, lessonVisible]);
  const done = state.completed.includes(day);
  function openDay(number: number) {
    const retry = state.retryUploads?.includes(number);
    setPageIndex(retry ? tasks[number - 1].pages.length - 1 : 0);
    select(number);
    setError('');
    setView(state.pending?.includes(number) && !retry ? 'survey' : 'task');
  }
  async function save(answers?: DailyReflection) {
    setBusy(true);
    setError('');
    try {
      const next: WorkshopState = answers
        ? await api('design-course-reflect', day, answers)
        : await api('design-course-finish', day, description);
      update(next);
      if (next.completed.includes(day)) setView('complete');
      else if (next.pending?.includes(day)) setView('survey');
    } catch (e) {
      setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:\w+Error|Error): /, ''));
      if (!answers && day >= 6) {
        const next = await api('design-course-state').catch(() => null);
        if (next?.enrolled) update(next);
      }
    } finally {
      setBusy(false);
    }
  }
  const close = () => setView('timeline');
  return (
    <>
      {state.syncFailed && <p role="status">
        Showing progress saved on this computer. Reopen Training when connected to see completed days from other computers.
      </p>}
      <TrainingProgress
        steps={tasks.map((item, i) => ({
          id: 'day-' + (i + 1),
          label: String(i + 1),
          accessibleLabel: `Day ${i + 1} — ${item.title}`,
          complete: state.completed.includes(i + 1),
          available: canOpenDesignDay(i + 1, state.completed, adminMode),
          onClick: () => openDay(i + 1),
        }))}
      />
      {view === 'survey' && (
        <DailyReflectionForm
          day={day}
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={save}
        />
      )}
      {view === 'complete' && (
        <ReflectionCompleted localWorkshop day={day} onClose={close} />
      )}
      {view === 'task' && lessonVisible && (
        <TrainingDialog
          open
          className="design-day-dialog"
          title={`Day ${day} — ${task.title}`}
          headerAction={
            done && <span className="agentic-quest-completed">Completed</span>
          }
          busy={busy}
          onClose={close}
        >
          {day > 1 && pageIndex === 0 && reminder && (
            <ProjectBrief brief={reminder} collapsible />
          )}
          {page.intro && <p className="design-day-intro">{page.intro}</p>}
          {(multiPage || page.goal) && (
            <p
              className="design-day-goal"
              ref={pageIntro}
              tabIndex={multiPage ? -1 : undefined}
            >
              {multiPage && <strong>{page.title}</strong>}
              {multiPage && page.goal && ' '}
              {page.goal}
            </p>
          )}
          {day === 1 && page.brief && <ProjectBrief brief={page.brief} />}
          {page.content && <div className="design-section-content">
            {page.content.map(part => {
              if (typeof part === 'string') return <p key={part}>{renderLessonText(part)}</p>;
              if ('heading' in part) return <h3 key={part.heading}>{part.heading}</h3>;
              if ('prompt' in part) return <CopyablePrompt key={part.prompt} text={part.prompt} />;
              if ('promptOptions' in part) return <EditorPrompt key="editor-prompt" {...part.promptOptions} />;
              return <ul key="links">{part.links.map(link => <li key={link.url}>
                <a href={link.url} target="_blank" rel="noreferrer">{link.label}</a>
              </li>)}</ul>;
            })}
          </div>}
          {page.steps.length > 0 && (
            <ol className="design-day-steps">
              {page.steps.map((step) => (
                <li key={step.title}>
                  <h3>{step.title}</h3>
                  <p>
                    {typeof step.body === 'string'
                      ? renderLessonText(step.body)
                      : step.body.map((part) =>
                          typeof part === 'string' ? (
                            renderLessonText(part)
                          ) : (
                            <button
                              key={part.destination}
                              className="design-jump"
                              type="button"
                              onClick={
                                part.destination === 'connections'
                                  ? onOpenConnections
                                  : onOpenTool
                              }
                            >
                              {part.label}
                              <span aria-hidden="true"> ↗</span>
                            </button>
                          ),
                        )}
                  </p>
                  {step.links && (
                    <div className="design-day-links">
                      {step.links.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {link.label}
                        </a>
                      ))}
                    </div>
                  )}
                  {step.prompt && <CopyablePrompt key={step.prompt} text={step.prompt} />}
                </li>
              ))}
            </ol>
          )}
          {multiPage && (
            <nav
              className="design-page-navigation"
              aria-label={`Day ${day} pages`}
            >
              {pageIndex > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Previous page"
                  onClick={() => setPageIndex(pageIndex - 1)}
                >
                  <span aria-hidden="true">←</span>
                </button>
              )}
              {!lastPage && (
                <button
                  type="button"
                  className="training-primary"
                  aria-label="Next page"
                  onClick={() => setPageIndex(pageIndex + 1)}
                >
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </nav>
          )}
          {lastPage && !done && (
            <section
              className="training-task-submission design-day-handoff"
              aria-label="Submit your work"
            >
              {day === 7 && !retryUpload && (
                <label>
                  Film title, description and credits
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              )}
              {error && (
                <p className="training-error" role="alert">
                  {error}
                </p>
              )}
              <div className="training-task-actions">
                <button
                  type="button"
                  className="training-primary"
                  disabled={busy || (day === 7 && !retryUpload && !description.trim())}
                  onClick={() => save()}
                >
                  {busy ? (day >= 6 ? 'Uploading video…' : 'Saving…') : retryUpload ? 'Retry video upload' : task.action}
                </button>
                <p className="training-submit-explanation">
                  <small>{task.handoff} Your facilitator can review your submission and reflection.</small>
                </p>
              </div>
            </section>
          )}
        </TrainingDialog>
      )}
    </>
  );
}
