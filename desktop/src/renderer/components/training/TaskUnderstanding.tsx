import { useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import TrainingDialogActions from './TrainingDialogActions';

export function AssessmentViewSwitch({
  reviewingTask,
  onSwitch,
}: {
  reviewingTask: boolean;
  onSwitch: () => void;
}) {
  const header = useContext(TrainingDialogActions);
  const label = reviewingTask
    ? 'Back to task understanding'
    : 'View execution task';
  const button = (
    <button
      type="button"
      className="training-dialog-back assessment-view-switch"
      title={label}
      aria-label={label}
      onClick={onSwitch}
    >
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
        {reviewingTask ? (
          <path d="M19 12H5m6-6-6 6 6 6" />
        ) : (
          <path d="M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6" />
        )}
      </svg>
    </button>
  );
  return header ? createPortal(button, header) : button;
}

export function TaskUnderstandingStart({
  submitted,
  children,
}: {
  submitted: boolean;
  children: ReactNode;
}) {
  const [started, setStarted] = useState(false);
  if (submitted || started) return <>{children}</>;
  return (
    <section className="post-assessment-section">
      <h3>Congratulations on completing the task!</h3>
      <p>
        Now take a moment to check your understanding of the work you did with
        AI. As AI becomes part of everyday work, knowing how you reached a
        decision helps you spot mistakes, explain your reasoning, and decide
        what to trust.
      </p>
      <button
        type="button"
        className="pre-assessment-submit"
        onClick={() => setStarted(true)}
      >
        Start task understanding
      </button>
    </section>
  );
}
