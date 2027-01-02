import { useEffect, useState } from 'react';
import './FirstSession.css';

const steps = [
  ['Chat', 'Start a new chat for a different task. Open Chat in the sidebar to return to a saved conversation.'],
  ['Proactive support', 'When Coco notices a useful next step, advice appears beside Coco or in a desktop notification. Use Sleep to pause observation.'],
  ['Training', 'Open Agent 101 to practice with tools, or enter a training code to join a course. You can come back whenever you like.'],
];

export default function ProductTour() {
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    void window.electron?.ipcRenderer.invoke('product-tour-progress').then(value => {
      if (live && Number.isInteger(value)) setStep(value);
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, []);
  const go = (next: number) => {
    setStep(next);
    setOpen(next < steps.length);
    setError(false);
    void window.electron?.ipcRenderer.invoke('product-tour-progress', next).catch(() => setError(true));
  };
  return <section className="product-tour" aria-label="Product tour">
    <div className="product-tour-row">
      <strong>Product tour</strong>
      <span>{step === steps.length ? 'Completed' : 'Optional'}</span>
      {open
        ? <button type="button" onClick={() => setOpen(false)}>Maybe later</button>
        : <button type="button" onClick={() => go(step === steps.length ? 0 : step)}>
            {step === steps.length ? 'Replay tour' : step ? 'Resume tour' : 'Start tour'}
          </button>}
    </div>
    {open && steps[step] && <div aria-live="polite">
      <h3>{step + 1} of {steps.length} · {steps[step][0]}</h3>
      <p>{steps[step][1]}</p>
      <button type="button" onClick={() => go(step + 1)}>{step === steps.length - 1 ? 'Finish tour' : 'Next'}</button>
    </div>}
    {error && <small role="status">Tour progress is unavailable.</small>}
  </section>;
}
