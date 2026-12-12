import { learningIntroduction, nextLearningStep } from '../shared/learning-introduction';

it('starts with a separate welcome before introducing Training', () => {
  const welcome = learningIntroduction('setup', 'welcome');
  expect(welcome).toMatchObject({text:'Welcome to Coco! Let me show you around.',actionLabel:'Let’s get started',action:'show-around'});
  expect(welcome.highlight).toBeUndefined();
  expect(nextLearningStep('welcome', 'tool-opened')).toBeNull();
  expect(nextLearningStep('welcome', 'training-understood')).toBe('training');
  expect(learningIntroduction('setup', 'training').text).not.toContain('Welcome');
});

it('moves straight from opening Tool to the game without a side quest', () => {
  expect(nextLearningStep('training', 'training-understood')).toBe('tool');
  expect(learningIntroduction('setup', 'tool')).toMatchObject({ highlight: 'tool' });
  expect(nextLearningStep('tool', 'tool-opened')).toBe('new');
  expect(learningIntroduction('setup', 'new')).toMatchObject({
    highlight: 'new', action: 'start-game', actionLabel: 'Start game',
  });
  expect(nextLearningStep('new', 'tool-opened')).toBeNull();
  expect(nextLearningStep(undefined, 'tool-opened')).toBeNull();
});
