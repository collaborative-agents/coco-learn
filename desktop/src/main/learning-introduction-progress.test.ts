import fs from 'fs';
import os from 'os';
import path from 'path';
import { readLearningProgress, saveLearningProgress, type LearningProgress } from './learning-introduction-progress';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-tour-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

it.each<LearningProgress>(['welcome', 'training', 'tool', 'tool-reading', 'tool-flow', 'side-quest', 'side-quest-intro', 'new', 'game', 'complete'])(
  'restores %s from disk after returning to the app', step => {
    saveLearningProgress(root, 'alice', step);
    expect(readLearningProgress(root, 'alice')).toBe(step);
    expect(readLearningProgress(root, 'bob')).toBeNull();
  },
);

it('keeps only the latest checkpoint and isolates accounts', () => {
  saveLearningProgress(root, 'alice', 'training');
  saveLearningProgress(root, 'bob', 'new');
  saveLearningProgress(root, 'alice', 'tool-reading');
  expect(readLearningProgress(root, 'alice')).toBe('tool-reading');
  expect(readLearningProgress(root, 'bob')).toBe('new');
});

it('ignores malformed checkpoints and mismatched accounts', () => {
  const target = path.join(root, 'learning-introduction-alice.json');
  for (const contents of ['{', JSON.stringify({participantId:'bob', step:'new'}), JSON.stringify({participantId:'alice', step:'invalid'})]) {
    fs.writeFileSync(target, contents);
    expect(readLearningProgress(root, 'alice')).toBeNull();
  }
});
