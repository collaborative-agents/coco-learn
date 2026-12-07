import { useState } from 'react';
import { ReplyMarkdown } from '../chat/MessageContent';

export interface PracticeCapture {
  id: string;
  image: string;
}

export default function ScreenshotQuestion({ capture, canAsk }: { capture: PracticeCapture; canAsk: boolean }) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');

  return (
    <section className="screenshot-question" aria-label="Try your screenshot with Coco">
      <img src={capture.image} alt="Your captured screen" />
      {canAsk ? (
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !question.trim()) return;
          setBusy(true);
          setReply('');
          setError('');
          try {
            const result = await window.electron.ipcRenderer.invoke('ask-onboarding-screenshot', capture.id, question.trim());
            if (!result?.answer) throw Error(result?.error || 'Coco couldn’t answer. Try again.');
            setReply(result.answer);
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Could not reach Coco. Try again.');
          } finally {
            setBusy(false);
          }
        }}>
          <label htmlFor="practice-question">Ask Coco about this screenshot</label>
          <input id="practice-question" placeholder="What should I do next?" maxLength={4000}
            value={question} disabled={busy} onChange={event => setQuestion(event.target.value)} />
          <button type="submit" className="ob-btn ob-btn-primary" disabled={busy || !question.trim()}>Ask Coco</button>
          <div aria-live="polite">{busy && 'Coco is looking at your screenshot…'}
            {reply && (
              <div className="screenshot-answer">
                <b>Coco</b>
                <div className="chat-markdown"><ReplyMarkdown text={reply} /></div>
              </div>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : <p>You can ask Coco about a screenshot once tutoring is available for your account.</p>}
    </section>
  );
}
