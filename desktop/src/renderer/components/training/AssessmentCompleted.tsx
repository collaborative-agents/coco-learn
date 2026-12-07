import { useContext } from 'react';
import { createPortal } from 'react-dom';
import TrainingDialogActions from './TrainingDialogActions';

import RetryIcon from './RetryIcon';

export default function AssessmentCompleted({
  onRetake,
  disabled = false,
}: {
  onRetake?: () => void;
  disabled?: boolean;
}) {
  const headerActions = useContext(TrainingDialogActions);
  const label = (
    <>
      <span className="agentic-quest-completed">Completed</span>
      {onRetake && (
        <button
          type="button"
          className="agentic-quest-retry"
          title="Retake this section"
          aria-label="Retake this section"
          disabled={disabled}
          onClick={onRetake}
        >
          <RetryIcon />
        </button>
      )}
    </>
  );
  return headerActions ? createPortal(label, headerActions) : label;
}
