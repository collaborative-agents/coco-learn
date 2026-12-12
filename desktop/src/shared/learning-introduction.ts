import type { RunnerGuide } from './runner-tutorial';

export type LearningStep = NonNullable<RunnerGuide['learningStep']>;
export type LearningEvent = 'training-understood' | 'tool-opened';

/** Advance only from the expected action; merely clicking Start is not success. */
export function nextLearningStep(step: LearningStep | undefined, event: LearningEvent): LearningStep | null {
  if (step === 'welcome' && event === 'training-understood') return 'training';
  if (step === 'training' && event === 'training-understood') return 'tool';
  if (step === 'tool' && event === 'tool-opened') return 'new';
  return null;
}

export function learningIntroduction(sessionId: string, step: LearningStep | 'agent101'): RunnerGuide {
  const learningStep = step === 'agent101' ? 'tool' : step;
  const base = { sessionId, learningStep, milestone: 'show-around' as const };
  switch (learningStep) {
    case 'welcome':
      return {
        ...base, label: 'WELCOME TO COCO',
        text: 'Welcome to Coco! Let me show you around.',
        action: 'show-around', actionLabel: 'Let’s get started',
      };
    case 'training':
      return {
        ...base, highlight: 'training', label: 'TRAINING TASKS',
        text: 'Training tasks are where you build real skills for working with agents. Short check-ins before and after show you how much you’ve grown.',
        action: 'show-around', actionLabel: 'Got it',
      };
    case 'tool':
      return {
        ...base, highlight: 'tool', label: 'AGENT 101 · TOOL',
        text: 'Click Tool to see how Coco uses tools. The side quest is optional.',
      };
    case 'new':
      return {
        ...base, highlight: 'new', label: 'BUILD YOUR FIRST GAME',
        text: 'You can come back to the Tool chapter anytime. Start a game with me to finish onboarding.',
        action: 'start-game', actionLabel: 'Start game',
      };
  }
}

/** The reminder never replaces the saved walkthrough step. */
export function onboardingReminder(sessionId: string, step: 'profile' | 'tool' | 'game'): RunnerGuide {
  const text = {
    profile: 'Finish setting up Coco, then build your first game with me.',
    tool: 'Open the Tool chapter, then build your first game with me. The side quest is optional.',
    game: 'Let’s finish your first game. Once it’s ready, onboarding is complete.',
  };
  return {
    sessionId, label: 'FINISH ONBOARDING', text: text[step],
    action: 'resume-onboarding', actionLabel: 'Continue onboarding',
  };
}
