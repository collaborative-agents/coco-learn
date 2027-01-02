import fs from 'fs';
import path from 'path';
import type { RunnerTutorialState } from '../shared/runner-tutorial';
import type { LearningStep } from '../shared/learning-introduction';

export type LearningProgress = LearningStep | 'game' | 'complete';
const steps: readonly string[] = ['welcome', 'training', 'tool', 'new', 'game', 'complete'];
const file = (root: string, user: string) => path.join(root, `learning-introduction-${encodeURIComponent(user)}.json`);

export const gettingStartedStatusPath = (root: string, user: string) =>
  path.join(root, `getting-started-${encodeURIComponent(user)}.json`);

export function hasCompletedGame(root: string, user: string): boolean {
  try {
    const saved = JSON.parse(fs.readFileSync(gettingStartedStatusPath(root, user), 'utf8'));
    return saved?.participantId === user && saved.activity === 'agent-game' && Boolean(saved.completedAt);
  } catch {
    return false;
  }
}

export function readLearningProgress(root: string, user: string): LearningProgress | null {
  // Older installations may have saved only the Getting Started completion.
  if (hasCompletedGame(root, user)) return 'complete';
  try {
    const saved = JSON.parse(fs.readFileSync(file(root, user), 'utf8'));
    if (saved.participantId !== user) return null;
    // Anyone at a former reading or side quest step already opened Tool.
    if (['tool-reading', 'tool-flow', 'side-quest', 'side-quest-intro'].includes(saved.step)) return 'new';
    return steps.includes(saved.step) ? saved.step : null;
  } catch {
    return null;
  }
}

export function saveLearningProgress(root: string, user: string, step: LearningProgress) {
  fs.mkdirSync(root, { recursive: true });
  const target = file(root, user);
  fs.writeFileSync(`${target}.tmp`, JSON.stringify({ participantId: user, step }), 'utf8');
  fs.renameSync(`${target}.tmp`, target);
}

export function reminderStep(
  progress: LearningProgress | null,
  tutorial: Pick<RunnerTutorialState, 'tour' | 'starterBuild'> | null,
): 'game' | 'tool' | null {
  if (progress === 'complete' || tutorial?.tour === 'finished' ||
      tutorial?.starterBuild === 'ready' || tutorial?.starterBuild === 'building') return null;
  return progress === 'game' || progress === 'new' || tutorial?.tour === 'meet' ? 'game' : 'tool';
}

// Optional product tour is independent of game and Agent 101 completion.
export function productTourProgress(root: string, user: string, update?: unknown): number {
  const target = path.join(root, `product-tour-${encodeURIComponent(user)}.json`);
  const valid = (step: unknown): step is number =>
    typeof step === 'number' && Number.isInteger(step) && step >= 0 && step <= 3;
  if (update !== undefined) {
    if (!valid(update)) throw Error('Invalid tour step.');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(`${target}.tmp`, JSON.stringify({ participantId: user, step: update }));
    fs.renameSync(`${target}.tmp`, target);
    return update;
  }
  try {
    const saved = JSON.parse(fs.readFileSync(target, 'utf8'));
    return saved.participantId === user && valid(saved.step) ? saved.step : 0;
  } catch { return 0; }
}
