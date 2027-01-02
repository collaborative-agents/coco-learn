import ProductTour from './getting-started/ProductTour';
import RetryIcon from './training/RetryIcon';
import type { RunnerGuide } from '../../shared/runner-tutorial';
import { useCallback, useEffect, useRef, useState } from 'react';
import useWorkflowChapter from './training/useWorkflowChapter';
/* eslint react/require-default-props: ["error", { "functions": "defaultArguments" }] */
import useTokenChapter from './training/useTokenChapter';
import useModelChapter from './training/useModelChapter';
import type { StudyState } from '../../shared/study';
import PreAssessmentPanel from './PreAssessmentPanel';
import PostAssessmentPanel from './PostAssessmentPanel';
import DailyReflectionForm from './training/DailyReflectionForm';
import ReflectionCompleted from './training/ReflectionCompleted';
import TrainingDialog from './training/TrainingDialog';
import TrainingAnnouncement from './training/TrainingAnnouncement';
import { loadMaterials } from './training/training-materials-cache';
import TrainingTaskDetail from './training/TrainingTaskDetail';
import DesignWorkshop, { type WorkshopState } from './training/DesignWorkshop';
import TrainingProgress from './training/TrainingProgress';
import ToolChapter from './training/ToolChapter';
import ContextChapter from './training/ContextChapter';
import TokenChapter from './training/TokenChapter';
import ModelChapter from './training/ModelChapter';
import WorkflowChapter from './training/WorkflowChapter';
import AgenticQuest, { agentLevels } from './training/AgenticQuest';
import GettingStarted from './getting-started/GettingStarted';
import { api } from './training/training-api';
import useTrainingState from './training/useTrainingState';
import useToolChapterProgress from './training/useToolChapterProgress';
import useContextChapterProgress from './training/useContextChapterProgress';
import './TrainingView.css';

export default function TrainingView({
  visible = true,
  refreshKey = 0,
  onOpenConnections,
  guideHighlight,
  guideLearningStep,
  firstGamePending = false,
}: {
  visible?: boolean;
  refreshKey?: number;
  onOpenConnections?: () => void;
  guideHighlight?: RunnerGuide['highlight'];
  guideLearningStep?: RunnerGuide['learningStep'];
  firstGamePending?: boolean;
}) {
  const [workshop, setWorkshop] = useState<WorkshopState>({ enrolled: false, completed: [] });
  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [enterCode, setEnterCode] = useState(false);
  const [joining, setJoining] = useState(false);
  const codeTrigger = useRef<HTMLButtonElement>(null);
  const timelineHeading = useRef<HTMLHeadingElement>(null);
  function closeCodeEntry(joinedCourse = false) {
    setEnterCode(false);
    setJoinError('');
    setCode('');
    requestAnimationFrame(() => (joinedCourse ? timelineHeading : codeTrigger).current?.focus());
  }
  const [adminBeforeEnrollment, setAdminBeforeEnrollment] = useState(false);
  const designActive = workshop.enrolled && !workshop.generalSelected;
  const joined = designActive || workshop.generalSelected === true;
  useEffect(() => {
    if (!visible) return undefined;
    let current = true;
    api('design-course-state').then(value => {
      if (!current || !value || typeof value.enrolled !== 'boolean') return;
      setWorkshop(value);
      if (!value.enrolled && !value.generalSelected) {
        void api('study-student-mode').then(mode => {
          if (current) setAdminBeforeEnrollment(mode?.available === true && !mode.enabled);
        }).catch(() => setAdminBeforeEnrollment(false));
      }
    }).catch(() => {});
    return () => { current = false; };
  }, [visible, refreshKey]);
  const { state, studentMode, adminAvailable, error, setError, refresh, hostedTrainingEnabled } = useTrainingState(
    visible && joined,
    refreshKey,
    designActive,
  );
  useEffect(() => {
    window.electron?.ipcRenderer.sendMessage('training-panel-visible', visible);
    return () => window.electron?.ipcRenderer.sendMessage('training-panel-visible', false);
  }, [visible]);
  const [notice, setNotice] = useState('');
  const [questOpen, setQuestOpen] = useState(false);
  const [questLevel, setQuestLevel] = useState(0);
  const [startingToolChat, setStartingToolChat] = useState(false);
  const [toolChatError, setToolChatError] = useState('');
  const [gettingStartedOpen, setGettingStartedOpen] = useState(false);
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on('getting-started-open-article', () => setGettingStartedOpen(true));
    return () => { if (typeof cleanup === 'function') cleanup(); };
  }, []);
  const [revealAgent101, setRevealAgent101] = useState(0);
  const revealedAgent101 = useRef(0);
  useEffect(() => {
    const off = window.electron?.ipcRenderer.on('open-training-panel', (value: unknown) => {
      const payload = value as { reveal?: string; resumeLearningStep?: RunnerGuide['learningStep'] } | null;
      const step = payload?.resumeLearningStep;
      if (payload?.reveal !== 'agent101' && !step) return;
      setGettingStartedOpen(false);
      setQuestOpen(false);
      setRevealAgent101(value => value + 1);
      if (step === 'new') {
        setQuestLevel(0);
        setQuestOpen(true);
      }
    });
    return () => { off?.(); };
  }, []);
  useEffect(() => {
    if (!visible || (guideHighlight !== 'tool' && revealedAgent101.current === revealAgent101)) return;
    revealedAgent101.current = revealAgent101;
    document.querySelector('[data-coaching-control="tool"]')?.scrollIntoView?.({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [revealAgent101, guideHighlight, visible]);
  useEffect(() => {
    const off = window.electron?.ipcRenderer.on('runner-focus-composer', () => setQuestOpen(false));
    return () => { off?.(); };
  }, []);
  const toolProgress = useToolChapterProgress();
  const contextProgress = useContextChapterProgress();
  const tokenProgress = useTokenChapter();
  const modelProgress = useModelChapter();
  const workflowProgress = useWorkflowChapter();
  const questComplete = Boolean(
    [
      toolProgress.completedAt,
      contextProgress.completedAt,
      tokenProgress.completedAt,
      modelProgress.completedAt,
      workflowProgress.completedAt,
    ][questLevel],
  );
  let questActionLabel = questLevel === 0 ? 'Side quest' : 'Start quest';
  if (startingToolChat) questActionLabel = 'Opening quest…';
  const [busy, setBusy] = useState(false);
  const [preAssessmentComplete, setPreAssessmentComplete] = useState(false);
  const [active, setActive] = useState<
    'pre' | 'post' | number | null
  >(null);
  const [reflectionDayNumber, setReflectionDayNumber] = useState<number | null>(
    null,
  );
  const [completedReflectionDay, setCompletedReflectionDay] = useState<
    number | null
  >(null);
  const handlePreAssessmentCompletion = useCallback((complete: boolean) => {
    setPreAssessmentComplete(complete);
  }, []);
  const act = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError('');
      setNotice('');
      try {
        await action();
        await refresh();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        setBusy(false);
      }
    },
    [refresh, setError],
  );
  const studentExperience = state?.role === 'participant' || studentMode;
  const canUseStudentMode = designActive
    ? adminAvailable
    : state?.role === 'admin' || state?.role === 'super_admin';
  const adminMode = canUseStudentMode && !studentMode;
  const allowReset = joined ? adminMode : adminBeforeEnrollment;
  const [resetError, setResetError] = useState('');
  const reset = async (mode: 'replay' | 'delete-progress') => {
    setBusy(true);
    setResetError('');
    try {
      await api('admin-reset-self', mode);
    } catch (reason) {
      setResetError(reason instanceof Error ? reason.message : 'Could not reset Coco.');
    } finally {
      setBusy(false);
    }
  };
  const trainingUnlocked = !studentExperience || preAssessmentComplete;
  const trainingComplete = Boolean(
    state?.days.length === 7 && state.days.every((day) => day.completed_at),
  );
  const postAssessmentUnlocked =
    adminMode ||
    (studentMode
      ? preAssessmentComplete && trainingComplete
      : (state?.post_assessment_unlocked ?? trainingComplete));
  const orderedDays = [...(state?.days ?? [])].sort((a, b) => a.day - b.day);
  const nextDay = orderedDays.find((day) => !day.completed_at);
  const selectedDay = state?.days.find((day) => day.day === active);
  const reflectionDay = state?.days.find(
    (day) => day.day === reflectionDayNumber,
  );
  const dayCanOpen = useCallback(
    (day: StudyState['days'][number]) =>
      Boolean(day.completed_at) ||
      (day.available &&
        (adminMode ||
          (trainingUnlocked &&
            (day.unlocked || (!state?.started_at && day.day === 1))))),
    [adminMode, trainingUnlocked, state?.started_at],
  );
  const prefetchTasks = JSON.stringify(
    visible && workshop.generalSelected && state
      ? state.days
          .filter((day) => day.available && dayCanOpen(day))
          .map((day) => [state.user_id, day.day, day.filename])
      : [],
  );
  useEffect(() => {
    let cancelled = false;
    const tasks = JSON.parse(prefetchTasks) as [
      string,
      number,
      string | null,
    ][];
    // One archive at a time; opening a task shares any in-flight request.
    tasks
      .reduce<Promise<void>>(async (previous, [userId, day, filename]) => {
        await previous;
        if (!cancelled) {
          await loadMaterials(userId, day, filename).catch(() => undefined);
        }
      }, Promise.resolve())
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [prefetchTasks]);
  useEffect(() => {
    if (
      typeof active === 'number' &&
      (!selectedDay || !dayCanOpen(selectedDay))
    ) {
      setActive(null);
      setReflectionDayNumber(null);
    }
    if (active === 'post' && !postAssessmentUnlocked) setActive(null);
  }, [
    active,
    selectedDay,
    dayCanOpen,
    postAssessmentUnlocked,
  ]);
  function openChapter(level: number) {
    setQuestLevel(level);
    setToolChatError('');
    setQuestOpen(true);
    if (level === 0) window.electron?.ipcRenderer.sendMessage('learning-tour-progress', 'tool-opened');
  }
  if (joined && gettingStartedOpen) {
    return (
      <main className="training-page training-page--getting-started">
        <GettingStarted view="article" onBack={() => setGettingStartedOpen(false)} onStart={() => setGettingStartedOpen(false)} />
      </main>
    );
  }
  return (
    <main className="training-page">
      <div
        className="training-home"
        inert={
          active !== null ||
          reflectionDayNumber !== null ||
          completedReflectionDay !== null ||
          questOpen
        }
      >
        {firstGamePending ? (
          <section className="product-tour product-tour-row" aria-label="First session">
            <strong>Finish your first game to start optional lessons.</strong>
            <button type="button" onClick={() => void api('runner-start').catch(() =>
              setError('Could not reopen your first game. Try again from Chat.'))}>Return to game</button>
          </section>
        ) : (
          <>
            {visible && <ProductTour />}
            <GettingStarted />
            <div id="onboarding-agent101">
              <AgenticQuest adminMode={adminMode} onOpen={openChapter} />
            </div>
          </>
        )}
        <section
          className="training-main-challenge"
          id="onboarding-training"
          aria-labelledby="training-challenge-title"
        >
          <header className="training-header">
            <div className="training-header-topline">
              <h1 id="training-challenge-title" ref={timelineHeading} tabIndex={-1}>AI Literacy Challenge</h1>
              {workshop.generalSelected && state && <TrainingAnnouncement />}
            </div>
            <p>{!joined ? 'Enter the training code from your facilitator to open your timeline.' :
              designActive ? 'Digital design workshop · Bring Attention Back to Everyday Life' :
              'Build your skills, one day at a time. Learn to work thoughtfully with AI.'}</p>
          </header>
          <div className="everyday-switch">
            {!joined || enterCode ? (
              <form onKeyDown={e => {
                if (e.key === 'Escape' && !joining) closeCodeEntry();
              }} onSubmit={async e => {
                e.preventDefault();
                if (joining || !code.trim()) return;
                setJoining(true);
                try {
                  const result = await api('design-course-join', code) as WorkshopState;
                  setWorkshop(result);
                  setNotice('');
                  closeCodeEntry(true);
                } catch {
                  setJoinError('Couldn’t open this training. Check your code and try again.');
                } finally {
                  setJoining(false);
                }
              }}>
                <div className="training-code-line">
                  <input autoFocus={enterCode}
                    aria-label="Code from your facilitator" placeholder="Training code"
                    autoComplete="off" spellCheck={false} value={code}
                    aria-invalid={Boolean(joinError)} aria-describedby={joinError ? 'training-code-error' : undefined}
                    onChange={e => { setCode(e.target.value); setJoinError(''); }} />
                  <button type="submit" disabled={joining || !code.trim()}>{joining ? 'Joining…' : 'Join'}</button>
                  {joined && <button type="button" className="training-code-cancel" aria-label="Cancel code entry"
                    disabled={joining} onClick={() => closeCodeEntry()}>×</button>}
                </div>
                {joinError && <p id="training-code-error" role="alert">{joinError}</p>}
              </form>
            ) : (
              <button type="button" ref={codeTrigger} className="training-code-trigger"
                onClick={() => setEnterCode(true)}>Change training code <span aria-hidden="true">→</span></button>
            )}
          </div>
          {designActive ? <DesignWorkshop
            state={workshop} update={setWorkshop} adminMode={adminMode} lessonVisible={visible && !questOpen}
            onOpenConnections={onOpenConnections}
            onOpenTool={() => openChapter(0)}
          /> : workshop.generalSelected && <>
          {(state || !hostedTrainingEnabled) && (
            <TrainingProgress
              preview={!hostedTrainingEnabled}
              selfPaced={state?.training_pacing === 'self_paced'}
              steps={[
                {
                  id: 'pre',
                  label: 'Start check-in',
                  accessibleLabel: 'Start check-in',
                  complete: preAssessmentComplete,
                  available: hostedTrainingEnabled && Boolean(state),
                  onClick: () => setActive('pre'),
                },
                ...Array.from({ length: 7 }, (_, index) => {
                  const day = orderedDays.find(
                    (item) => item.day === index + 1,
                  );
                  return {
                    id: `day-${index + 1}`,
                    label: `${index + 1}`,
                    accessibleLabel: `Day ${index + 1} Practice task`,
                    complete: Boolean(day?.completed_at),
                    available: Boolean(
                      day &&
                        dayCanOpen(day) &&
                        (adminMode ||
                          day.completed_at ||
                          day.day === nextDay?.day),
                    ),
                    onClick: () => setActive(index + 1),
                  };
                }),
                {
                  id: 'post',
                  label: 'Final check-in',
                  accessibleLabel: 'Final check-in',
                  complete: Boolean(state?.post_assessment_complete),
                  available: hostedTrainingEnabled && postAssessmentUnlocked,
                  onClick: () => setActive('post'),
                },
              ]}
            />
          )}
          {error && (
            <div role="alert" className="training-error">
              {/fetch failed|network|timed? ?out|abort/i.test(error)
                ? 'Unable to connect to the study server. Please check your connection and retry.'
                : error}
              <button type="button" onClick={() => act(refresh)}>
                Retry
              </button>
            </div>
          )}
          {notice && (
            <p role="status" className="training-notice">
              {notice}
            </p>
          )}
          {!hostedTrainingEnabled ? (
            <p role="status" className="training-info">
              Training tasks are offline. You can explore Agent 101 now, then sign
              in when the server is back to open tasks and sync your progress.
            </p>
          ) : !state ? (
            <p>
              {error
                ? 'Training could not be loaded.'
                : 'Loading your training…'}
            </p>
          ) : (
            <>
              {!state.tutoring_allowed && (
                <p className="training-info">
                  AI tutoring is disabled for your account. Your available
                  check-ins and tasks are still accessible.
                </p>
              )}
            </>
          )}
          </>}
          {designActive && error && <p role="alert" className="training-error">{error}</p>}
          {((joined && canUseStudentMode) || allowReset) && (
            <div className="training-toolbar">
              {allowReset && <>
                {resetError && <p role="alert" className="training-error">{resetError}</p>}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => reset('replay')}
                >Replay onboarding and clear caches</button>
                <button
                  type="button"
                  className="training-delete-progress"
                  disabled={busy}
                  onClick={() => reset('delete-progress')}
                >Delete all progress</button>
              </>}
              {joined && <button
                type="button"
                aria-pressed={studentMode}
                disabled={busy}
                onClick={() => act(() => api('study-student-mode', !studentMode))}
              >
                {studentMode ? 'Exit student mode' : 'Student mode'}
              </button>}
            </div>
          )}
        </section>
      </div>
      <TrainingDialog
        open={questOpen}
        title={`Chapter ${questLevel + 1} · ${agentLevels[questLevel].name}`}
        onClose={() => setQuestOpen(false)}
        busy={startingToolChat}
        headerAction={
          <>
            {questLevel === 0 && guideLearningStep === 'new' && (
              <button
                type="button"
                className="training-primary agentic-chapter-action"
                disabled={startingToolChat}
                onClick={async () => {
                  setStartingToolChat(true);
                  setToolChatError('');
                  try {
                    const result = await api('runner-start');
                    if (result?.error) throw new Error(result.error);
                    setQuestOpen(false);
                  } catch (reason) {
                    setToolChatError(reason instanceof Error ? reason.message : 'Could not open your game.');
                  } finally {
                    setStartingToolChat(false);
                  }
                }}
              >Start game</button>
            )}
            {questComplete && (
              <span className="agentic-quest-completed">Completed</span>
            )}
            <button
              type="button"
              className={
                questComplete || (questLevel === 0 && guideLearningStep === 'new')
                  ? questLevel === 0 ? 'agentic-chapter-action' : 'agentic-quest-retry'
                  : 'training-primary agentic-chapter-action'
              }
              data-coaching-control={questLevel === 0 ? 'side-quest' : undefined}
              title={questComplete ? (questLevel === 0 ? 'Revisit side quest' : 'revisit quest') : undefined}
              aria-label={questComplete && questLevel !== 0 ? 'revisit quest' : undefined}
              aria-busy={startingToolChat}
              disabled={startingToolChat}
              onClick={async () => {
                if (startingToolChat) return;
                setStartingToolChat(true);
                setToolChatError('');
                try {
                  const channels = [
                    'tool-chapter-start',
                    'context-chapter-start',
                    'token-chapter-start',
                    'model-chapter-start',
                    'workflow-chapter-start',
                  ] as const;
                  await api(channels[questLevel]);
                  setQuestOpen(false);
                } catch (reason) {
                  setToolChatError(
                    reason instanceof Error ? reason.message : String(reason),
                  );
                } finally {
                  setStartingToolChat(false);
                }
              }}
            >
              {questComplete && questLevel !== 0 ? (
                <RetryIcon />
              ) : (
                questActionLabel
              )}
            </button>
          </>
        }
      >
        <div>
          {questLevel === 0 && <ToolChapter />}
          {questLevel === 1 && <ContextChapter />}
          {questLevel === 2 && <TokenChapter />}
          {questLevel === 3 && <ModelChapter />}
          {questLevel === 4 && <WorkflowChapter />}
          {toolChatError && (
            <p role="alert" className="training-error">
              {toolChatError}
            </p>
          )}
        </div>
      </TrainingDialog>
      {workshop.generalSelected && state && (
        <>
          <TrainingDialog
            open={active === 'pre'}
            title="Start check-in"
            onClose={() => setActive(null)}
          >
            <PreAssessmentPanel
              canRetake={adminMode}
              onCompletionChange={handlePreAssessmentCompletion}
            />
          </TrainingDialog>
          <TrainingDialog
            open={active === 'post'}
            title="Final check-in"
            onClose={() => setActive(null)}
          >
            <PostAssessmentPanel
              canRetake={adminMode}
              unlocked={postAssessmentUnlocked}
              onSubmitted={refresh}
            />
          </TrainingDialog>
          {selectedDay && dayCanOpen(selectedDay) && (
            <TrainingDialog
              open={reflectionDayNumber === null}
              title={`Day ${selectedDay.day} Practice task`}
              onClose={() => setActive(null)}
              busy={busy}
            >
              {!adminMode && !state.started_at && !selectedDay.completed_at ? (
                <section>
                  <p>
                    Your practice days will use{' '}
                    {Intl.DateTimeFormat().resolvedOptions().timeZone}. This
                    cannot be changed after starting.
                  </p>
                  <button
                    className="training-primary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      act(() =>
                        api(
                          'study-start',
                          Intl.DateTimeFormat().resolvedOptions().timeZone,
                        ),
                      )
                    }
                  >
                    Start Day 1
                  </button>
                </section>
              ) : (
                <TrainingTaskDetail
                  key={`${state.user_id}:${selectedDay.day}`}
                  userId={state.user_id}
                  day={selectedDay}
                  busy={busy}
                  onReflect={() => setReflectionDayNumber(selectedDay.day)}
                />
              )}
              {error && (
                <p role="alert" className="training-error">
                  {error}
                </p>
              )}
            </TrainingDialog>
          )}
          {completedReflectionDay !== null && (
            <ReflectionCompleted
              day={completedReflectionDay}
              onClose={() => setCompletedReflectionDay(null)}
            />
          )}
          {reflectionDay &&
            !reflectionDay.completed_at &&
            dayCanOpen(reflectionDay) && (
              <DailyReflectionForm
                day={reflectionDay.day}
                busy={busy}
                error={error}
                onClose={() => setReflectionDayNumber(null)}
                onSubmit={async (answers) => {
                  let completed = false;
                  await act(async () => {
                    const result = (await api(
                      'study-complete',
                      reflectionDay.day,
                      state.user_id,
                      answers,
                    )) as { canceled?: boolean };
                    if (!result.canceled) {
                      completed = true;
                      setNotice(
                        reflectionDay.deliverable_required
                          ? `Day ${reflectionDay.day} complete — your results are available on this task.`
                          : `Day ${reflectionDay.day} complete — reflection submitted.`,
                      );
                    }
                  });
                  if (completed) {
                    setCompletedReflectionDay(reflectionDay.day);
                    setReflectionDayNumber(null);
                    setActive(null);
                  }
                }}
              />
            )}
        </>
      )}
    </main>
  );
}
