import fs from 'fs';
import path from 'path';
import type { LearningStep } from '../shared/learning-introduction';

export type LearningProgress = LearningStep | 'game' | 'complete';
const steps: readonly string[] = ['welcome', 'training', 'tool', 'tool-reading', 'tool-flow', 'side-quest', 'side-quest-intro', 'new', 'game', 'complete'];
const file = (root: string, user: string) => path.join(root, `learning-introduction-${encodeURIComponent(user)}.json`);

export function readLearningProgress(root: string, user: string): LearningProgress | null {
  try {
    const saved = JSON.parse(fs.readFileSync(file(root, user), 'utf8'));
    return saved.participantId === user && steps.includes(saved.step) ? saved.step : null;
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
