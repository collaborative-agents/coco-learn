/* eslint-disable react/require-default-props -- React 19 uses default function parameters. */
import React, { useCallback, useEffect, useState } from 'react';
import {
  SET_A_QUESTIONS,
  type PreAssessmentResult,
  type PreAssessmentSet,
  type PreAssessmentState,
  type SetAAnswers,
  type SetEAnswers,
} from '../../shared/pre-assessment';
import PreExecutionPanel from './PreExecutionPanel';
import {
  AssessmentViewSwitch,
  TaskUnderstandingStart,
} from './training/TaskUnderstanding';
import GradeResultView from './training/GradeResultView';
import AssessmentCompleted from './training/AssessmentCompleted';

const invoke = (
  channel: Parameters<typeof window.electron.ipcRenderer.invoke>[0],
  ...args: unknown[]
) => window.electron.ipcRenderer.invoke(channel, ...args);

function ScoreCard({ result }: { result: PreAssessmentResult }) {
  if (result.score === null)
    return (
      <div className="pre-assessment-score pre-assessment-score--growing">
        <span className="pre-assessment-score-icon" aria-hidden>
          ✦
        </span>
        <div>
          <h3>Grading your answers…</h3>
          <p>Your score will appear here when grading finishes.</p>
        </div>
      </div>
    );
  const strong = result.score / result.maxScore >= 0.75;
  return (
    <div
      className={`pre-assessment-score pre-assessment-score--${strong ? 'strong' : 'growing'}`}
    >
      <span className="pre-assessment-score-icon" aria-hidden>
        {strong ? '★' : '✦'}
      </span>
      <div>
        <h3>
          Task understanding:{' '}
          <span>
            {result.score} / {result.maxScore}
          </span>
        </h3>
        <p>
          {strong
            ? 'Excellent work! You already have a strong foundation for working thoughtfully with AI.'
            : 'Nice start! The camp will help you build on this foundation—every challenge is a chance to grow.'}
        </p>
      </div>
    </div>
  );
}

function SetAChallenge({
  result,
  onSubmit,
  busy,
}: {
  result: PreAssessmentResult | null;
  onSubmit: (set: PreAssessmentSet, answers: SetAAnswers) => Promise<void>;
  busy: boolean;
}) {
  const [answers, setAnswers] = useState<SetAAnswers>({});
  const allAnswered = SET_A_QUESTIONS.every(
    (question) => answers[String(question.id)],
  );

  if (result) return <ScoreCard result={result} />;

  return (
    <section className="post-assessment-section pre-assessment-challenge">
      <div className="pre-assessment-challenge-header">
        <div>
          <h3>Task understanding</h3>
          <p>Choose the one best answer for each question.</p>
        </div>
      </div>
      <div className="pre-assessment-questions">
        {SET_A_QUESTIONS.map((question) => {
          return (
            <fieldset key={question.id} className="pre-assessment-question">
              <legend>
                <span>{question.id}</span>
                {question.question}
              </legend>
              <div className="pre-assessment-options">
                {question.options.map((option) => {
                  return (
                    <label
                      key={option.id}
                      htmlFor={`set-a-${question.id}-${option.id}`}
                    >
                      <input
                        id={`set-a-${question.id}-${option.id}`}
                        type="radio"
                        name={`set-a-${question.id}`}
                        value={option.id}
                        checked={answers[String(question.id)] === option.id}
                        disabled={busy}
                        onChange={() =>
                          setAnswers((current) => ({
                            ...current,
                            [String(question.id)]: option.id,
                          }))
                        }
                      />
                      <strong>{option.id}</strong>
                      <span>{option.text}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>

      <button
        type="button"
        className="pre-assessment-submit"
        disabled={busy || !allAnswered}
        onClick={() => onSubmit('A', answers)}
      >
        {busy ? 'Checking answers…' : 'Submit quiz & see my score'}
      </button>
    </section>
  );
}

export default function PreAssessmentPanel({
  onCompletionChange,
  canRetake = false,
}: {
  onCompletionChange: (complete: boolean) => void;
  canRetake?: boolean;
}) {
  const [state, setState] = useState<PreAssessmentState | null>(null);
  const [retakeCount, setRetakeCount] = useState(0);
  const [reviewTask, setReviewTask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const next = (await invoke('pre-assessment-state')) as PreAssessmentState;
    setState(next);
    onCompletionChange(next.complete);
  }, [onCompletionChange]);

  useEffect(() => {
    load().catch((reason) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }, [load]);

  const submit = async (
    set: PreAssessmentSet,
    answers: SetAAnswers | SetEAnswers,
  ) => {
    setBusy(true);
    setError('');
    try {
      await invoke('pre-assessment-submit', set, answers);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const legacyTask = Boolean(state?.sets.E && !state.execution);
  const taskSubmitted = Boolean(state?.execution || legacyTask);
  const activeSet = taskSubmitted && !reviewTask ? 'A' : 'execution';
  const completedAt =
    activeSet === 'A'
      ? state?.sets.A?.completedAt
      : state?.execution?.completed_at;
  const retake = async () => {
    setBusy(true);
    setError('');
    try {
      await invoke('pre-assessment-retake', activeSet, completedAt);
      setReviewTask(false);
      setRetakeCount((count) => count + 1);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const challengeContent = state ? (
    <>
      {legacyTask && state.complete && !canRetake && (
        <p>
          Your earlier start check-in is complete. You do not need to submit the
          new execution task.
        </p>
      )}
      {taskSubmitted && (!legacyTask || canRetake) && (
        <AssessmentViewSwitch
          reviewingTask={reviewTask}
          onSwitch={() => setReviewTask(!reviewTask)}
        />
      )}
      <div key={retakeCount}>
        {taskSubmitted && (
          <div hidden={activeSet !== 'A'}>
            <TaskUnderstandingStart submitted={Boolean(state.sets.A)}>
              <SetAChallenge
                result={state.sets.A}
                onSubmit={submit}
                busy={busy}
              />
            </TaskUnderstandingStart>
            {state.sets.A && !reviewTask && (
              <GradeResultView
                taskId={state.execution ? 'pre-assessment' : 'set-e'}
                resultLabel="Submission grade"
                awaitingSubmission
              />
            )}
          </div>
        )}
        {activeSet === 'execution' && (
          <PreExecutionPanel
            onSubmitted={load}
            onExecutionSubmitted={() => setReviewTask(false)}
          />
        )}
      </div>
    </>
  ) : (
    <p>Loading your pre-assessments…</p>
  );

  return (
    <section
      className={`training-card pre-assessment post-assessment${state?.complete ? ' pre-assessment--complete post-assessment--complete' : ''}`}
      aria-label="Starting assessment"
    >
      {(state?.complete || (canRetake && completedAt)) && (
        <AssessmentCompleted
          onRetake={canRetake && completedAt ? retake : undefined}
          disabled={busy}
        />
      )}
      {error && (
        <p className="training-error" role="alert">
          {error}
        </p>
      )}
      {challengeContent}
    </section>
  );
}
