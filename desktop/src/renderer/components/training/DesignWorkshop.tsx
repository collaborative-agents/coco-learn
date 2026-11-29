import { useLayoutEffect, useRef, useState } from 'react';
import { canOpenDesignDay } from '../../../shared/design-course';
import type { DailyReflection } from '../../../shared/study';
import TrainingProgress from './TrainingProgress';
import TrainingDialog from './TrainingDialog';
import DailyReflectionForm from './DailyReflectionForm';
import ReflectionCompleted from './ReflectionCompleted';
import tasks from './digital-design.json';
import { api } from './training-api';

type LessonPage = {
  title: string;
  goal?: string;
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

function renderLessonText(text: string) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    return <strong key={index}>{part.slice(2, -2)}</strong>;
  });
}

export type WorkshopState = {
  enrolled: boolean;
  generalSelected?: boolean;
  completed: number[];
  pending?: number[];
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
  const [description, setDescription] = useState('');
  const task = tasks[day - 1];
  const [pageIndex, setPageIndex] = useState(0);
  const pageIntro = useRef<HTMLParagraphElement>(null);
  const page: LessonPage = task.pages[pageIndex];
  const multiPage = task.pages.length > 1;
  const lastPage = pageIndex === task.pages.length - 1;
  useLayoutEffect(() => {
    if (lessonVisible && view === 'task' && multiPage)
      pageIntro.current?.focus();
  }, [view, pageIndex, multiPage, lessonVisible]);
  const done = state.completed.includes(day);
  function openDay(number: number) {
    setPageIndex(0);
    select(number);
    setError('');
    setView(state.pending?.includes(number) ? 'survey' : 'task');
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
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const close = () => setView('timeline');
  return (
    <>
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
          busy={busy}
          onClose={close}
        >
          {!multiPage && (
            <p className="design-day-context">
              Your film · Bring Attention Back to Everyday Life · Under one
              minute
            </p>
          )}
          {(multiPage || page.goal) && (
            <p className="design-day-goal" ref={pageIntro} tabIndex={multiPage ? -1 : undefined}>
              {multiPage && <strong>{page.title}</strong>}
              {multiPage && page.goal && ' '}
              {page.goal}
            </p>
          )}
          {page.brief && (
            <section
              className="design-project-brief"
              aria-label="Film project brief"
            >
              <h4>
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
                {page.brief.title}
              </h4>
              {page.brief.paragraphs.map((paragraph) => (
                <p key={paragraph}>
                  {renderLessonText(paragraph)}
                </p>
              ))}
              <div className="design-day-links">
                <span>Watch for inspiration</span>
                {page.brief.links.map((link) => (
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
            </section>
          )}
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
                  {step.prompt && <blockquote>“{step.prompt}”</blockquote>}
                </li>
              ))}
            </ol>
          )}
          {multiPage && (
            <nav className="design-page-navigation" aria-label={`Day ${day} pages`}>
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
          {lastPage && (
            <section
              className="training-task-submission design-day-handoff"
              aria-label="Submit your work"
            >
              {done && <h3>Day {day} complete</h3>}
              {!done && (
                <>
                  {day === 7 && (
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
                      disabled={busy || (day === 7 && !description.trim())}
                      onClick={() => save()}
                    >
                      {busy ? 'Saving…' : task.action}
                    </button>
                    <p className="training-submit-explanation">
                      <small>{task.handoff}</small>
                    </p>
                  </div>
                </>
              )}
              {done && (
                <button type="button" onClick={close}>
                  Back to timeline
                </button>
              )}
            </section>
          )}
        </TrainingDialog>
      )}
    </>
  );
}
