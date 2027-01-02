import fs from 'fs';
import os from 'os';
import path from 'path';
import { productTourProgress, reminderStep, readLearningProgress, saveLearningProgress, type LearningProgress } from './learning-introduction-progress';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-tour-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

it.each<LearningProgress>(['welcome', 'training', 'tool', 'new', 'game', 'complete'])(
  'restores %s from disk after returning to the app', step => {
    saveLearningProgress(root, 'alice', step);
    expect(readLearningProgress(root, 'alice')).toBe(step);
    expect(readLearningProgress(root, 'bob')).toBeNull();
  },
);

it('keeps only the latest checkpoint and isolates accounts', () => {
  saveLearningProgress(root, 'alice', 'training');
  saveLearningProgress(root, 'bob', 'new');
  saveLearningProgress(root, 'alice', 'tool');
  expect(readLearningProgress(root, 'alice')).toBe('tool');
  expect(readLearningProgress(root, 'bob')).toBe('new');
});

it.each(['tool-reading', 'tool-flow', 'side-quest', 'side-quest-intro'])(
  'allows returning users at %s to go straight to the game', step => {
    const target = path.join(root, 'learning-introduction-alice.json');
    fs.writeFileSync(target, JSON.stringify({ participantId: 'alice', step }));
    expect(readLearningProgress(root, 'alice')).toBe('new');
  },
);

it('ignores malformed checkpoints and mismatched accounts', () => {
  const target = path.join(root, 'learning-introduction-alice.json');
  for (const contents of ['{', JSON.stringify({participantId:'bob', step:'new'}), JSON.stringify({participantId:'alice', step:'invalid'})]) {
    fs.writeFileSync(target, contents);
    expect(readLearningProgress(root, 'alice')).toBeNull();
  }
});

it('honors a saved game completion even with an older walkthrough checkpoint', () => {
  saveLearningProgress(root, 'alice', 'tool');
  const target = path.join(root, 'getting-started-alice.json');
  const saved = { participantId: 'alice', completedAt: '2026-01-01', activity: 'agent-game' };
  fs.writeFileSync(target, JSON.stringify(saved));
  expect(readLearningProgress(root, 'alice')).toBe('complete');
  fs.writeFileSync(target, JSON.stringify({ ...saved, activity: 'article' }));
  expect(readLearningProgress(root, 'alice')).toBe('tool');
  fs.writeFileSync(target, JSON.stringify({ ...saved, participantId: 'bob' }));
  expect(readLearningProgress(root, 'alice')).toBe('tool');
});

it('offers the next unfinished step and stays quiet while building or after completion', () => {
  expect(reminderStep('tool', null)).toBe('tool');
  expect(reminderStep('new', null)).toBe('game');
  expect(reminderStep(null, { tour: 'meet', starterBuild: 'error' })).toBe('game');
  expect(reminderStep('game', { starterBuild: 'building' })).toBeNull();
  expect(reminderStep('game', { starterBuild: 'ready', tour: 'active' })).toBeNull();
  expect(reminderStep(null, { tour: 'finished' })).toBeNull();
  expect(reminderStep('complete', null)).toBeNull();
});

it('keeps optional tour progress separate across users and first game completion', () => {
  productTourProgress(root, 'alice', 1);
  saveLearningProgress(root, 'alice', 'complete');
  expect(productTourProgress(root, 'alice')).toBe(1);
  expect(productTourProgress(root, 'bob')).toBe(0);
  productTourProgress(root, 'bob', 3);
  expect(readLearningProgress(root, 'bob')).toBeNull();
  expect(() => productTourProgress(root, 'bob', 9)).toThrow();
});
