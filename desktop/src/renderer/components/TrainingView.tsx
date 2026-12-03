import type { RunnerGuide } from '../../shared/runner-tutorial';
import { useCallback, useEffect, useRef, useState } from 'react';
import useWorkflowChapter from './training/useWorkflowChapter';
/* eslint react/require-default-props: ["error", { "functions": "defaultArguments" }] */
import useTokenChapter from './training/useTokenChapter';
import useModelChapter from './training/useModelChapter';
import type { StudyState } from '../../shared/study';
import PreAssessmentPanel from './PreAssessmentPanel';
import FollowUpAssessmentPanel from './FollowUpAssessmentPanel';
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
}: {
  visible?: boolean;
  refreshKey?: number;
  onOpenConnections?: () => void;
  guideHighlight?: RunnerGuide['highlight'];
  guideLearningStep?: RunnerGuide['learningStep'];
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
  const designActive = workshop.enrolled && !workshop.generalSelected;
  const joined = designActive || workshop.generalSelected === true;
  useEffect(() => {
    if (!visible) return undefined;
    let current = true;
    api('design-course-state').then(value => {
      if (current && value && typeof value.enrolled === 'boolean') setWorkshop(value);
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
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const followUp = state?.follow_up_assessment;
  useEffect(() => {
    if (!followUp?.unlocks_at) return undefined;
    const receivedAt = Date.now();
    const remaining =
      Date.parse(followUp.unlocks_at) - Date.parse(followUp.server_now);
    const tick = () =>
      setCountdownSeconds(
        Math.max(0, Math.ceil((remaining - (Date.now() - receivedAt)) / 1000)),
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [followUp]);
  const countdown = `${Math.floor(countdownSeconds / 86400)}d ${Math.floor((countdownSeconds % 86400) / 3600)}h ${Math.floor((countdownSeconds % 3600) / 60)}m ${countdownSeconds % 60}s`;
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
      if (step && ['tool-reading', 'tool-flow', 'side-quest'].includes(step)) {
        setQuestLevel(0);
        setQuestOpen(true);
      }
      if (step === 'side-quest-intro' || step === 'new') {
        setStartingToolChat(true);
        setToolChatError('');
        void api('tool-chapter-start').catch(reason => {
          setQuestLevel(0);
          setQuestOpen(true);
          setToolChatError(reason instanceof Error ? reason.message : 'Could not reopen your side quest. Please try again.');
        }).finally(() => setStartingToolChat(false));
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
    if (!visible || !questOpen || questLevel !== 0 || guideLearningStep !== 'tool-reading') return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleReminder = () => {
      clearTimeout(timer);
      if (!document.hidden) {
        timer = setTimeout(() => {
          window.electron?.ipcRenderer.sendMessage('learning-tour-progress', 'tool-reminder-due');
        }, 10000);
      }
    };
    scheduleReminder();
    document.addEventListener('visibilitychange', scheduleReminder);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', scheduleReminder);
    };
  }, [visible, questOpen, questLevel, guideLearningStep]);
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
    'pre' | 'post' | 'follow-up' | number | null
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
  const followUpUnlocked =
    adminMode ||
    Boolean(
      followUp?.unlocked &&
        followUp.unlocks_at &&
        Date.parse(followUp.unlocks_at) <= Date.parse(followUp.server_now),
    );
  const trainingUnlocked = !studentExperience || preAssessmentComplete;
  const trainingComplete = Boolean(
    state?.days.length === 7 && state.days.every((day) => day.completed_at),
  );
  const postAssessmentUnlocked =
    adminMode ||
    (studentMode
      ? state?.training_pacing === 'self_paced' || trainingComplete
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
    if (active === 'follow-up' && !followUpUnlocked) setActive(null);
    if (active === 'post' && !postAssessmentUnlocked) setActive(null);
  }, [
    active,
    selectedDay,
    dayCanOpen,
    postAssessmentUnlocked,
    followUpUnlocked,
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
        {joined && <>
        <GettingStarted />
        <div id="onboarding-agent101">
        <AgenticQuest
          adminMode={adminMode}
          onOpen={openChapter}
        />
        </div>
        </>}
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
                  setNotice(result.generalSelected ? 'General training selected.' : '');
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
                {
                  id: 'follow-up',
                  label: 'Follow-up',
                  accessibleLabel: followUpUnlocked
                    ? 'Follow-up'
                    : `Follow-up${followUp?.unlocks_at ? ` — unlocks in ${countdown}` : ' — unlocks after final check-in'}`,
                  complete: Boolean(followUp?.complete),
                  available:
                    followUpUnlocked &&
                    (adminMode || Boolean(followUp?.visible)),
                  onClick: () => setActive('follow-up'),
                },
              ]}
            />
          )}
          <div className="training-challenge-details">
            <details className="training-about">
              <summary>How it works</summary>
              <p>
                {state?.training_pacing === 'self_paced'
                  ? 'Complete the seven AI collaboration tasks at your own pace. Each task unlocks as soon as you finish the previous one. Take the final check-in whenever you feel ready.'
                  : 'During the three-week AI Literacy Camp, you’ll try a new AI collaboration task each day in the first week. Start and final check-ins help you see how your skills grow.'}{' '}
                A follow-up unlocks 14 days after your final check-in.
              </p>
            </details>
          </div>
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
          {joined && canUseStudentMode && (
            <div className="training-toolbar">
              <button
                type="button"
                aria-pressed={studentMode}
                disabled={busy}
                onClick={() => act(() => api('study-student-mode', !studentMode))}
              >
                {studentMode ? 'Exit student mode' : 'Student mode'}
              </button>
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
            {questComplete && (
              <span className="agentic-quest-completed">Completed</span>
            )}
            <button
              type="button"
              className={
                questComplete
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
                  if (questLevel === 0) window.electron?.ipcRenderer.sendMessage('learning-tour-progress', 'side-quest-started');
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
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 11a9 9 0 1 1 2.6 7.4" />
                  <path d="M3 4v7h7" />
                </svg>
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
              required={studentExperience}
              onCompletionChange={handlePreAssessmentCompletion}
            />
          </TrainingDialog>
          <TrainingDialog
            open={active === 'post'}
            title="Final check-in"
            onClose={() => setActive(null)}
          >
            <PostAssessmentPanel
              unlocked={postAssessmentUnlocked}
              onSubmitted={refresh}
            />
          </TrainingDialog>
          {followUpUnlocked && (
            <TrainingDialog
              open={active === 'follow-up'}
              title="Follow-up"
              onClose={() => setActive(null)}
            >
              <FollowUpAssessmentPanel onSubmitted={refresh} />
            </TrainingDialog>
          )}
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
