import React from 'react';
import '@testing-library/jest-dom';
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { emptyContextProgress } from '../shared/context-training';
import { emptyToolProgress } from '../shared/tool-exploration';
import TrainingView from '../renderer/components/TrainingView';
import type { StudyState } from '../shared/study';
import type { PreAssessmentState } from '../shared/pre-assessment';
import type {
  PostAssessmentState,
  TaskRecorderState,
} from '../shared/post-assessment';

let toolProgress = emptyToolProgress();
let contextProgress = emptyContextProgress();
let tokenProgress: { completedAt: string | null } = { completedAt: null };
let modelProgress: { completedAt: string | null } = { completedAt: null };
let me: StudyState;
let invoke: jest.Mock;
let assessments: PreAssessmentState;
let studentMode: boolean;
let postAssessment: PostAssessmentState;
let taskRecorderState: TaskRecorderState;
const savedExecution = {
  completed_at: '2026-10-01T10:30:00Z',
  started_at: '2026-10-01T10:00:00Z',
  duration_seconds: 1800,
  outcome_filename: 'answer.pdf',
  interaction_log_filenames: [],
};
const completedAssessments = (): PreAssessmentState => ({
  complete: true,
  sets: {
    A: {
      set: 'A',
      score: 8,
      maxScore: 8,
      completedAt: '2026-09-23T00:00:00Z',
      answers: {},
    },
    E: {
      set: 'E',
      score: 4,
      maxScore: 4,
      completedAt: '2026-09-23T00:00:00Z',
      answers: { e1: 'answer', e2: 'source', e3: 'risk' },
    },
  },
});
beforeEach(() => {
  toolProgress = emptyToolProgress();
  contextProgress = emptyContextProgress();
  tokenProgress = { completedAt: null };
  modelProgress = { completedAt: null };
  me = {
    user_id: 'alice',
    role: 'participant',
    tutoring_allowed: false,
    pre_assessments_complete: false,
    started_at: '2026-09-24T00:00:00Z',
    timezone: 'Asia/Tokyo',
    days: Array.from({ length: 7 }, (_, index) => ({
      day: index + 1,
      title: `Task ${index + 1}`,
      available: true,
      filename: `${expect.getState().currentTestName}-task.pdf`,
      unlocked: index === 0,
      unlocks_at: null,
      completed_at: null,
    })),
  };
  assessments = { complete: false, sets: { A: null, E: null } };
  studentMode = false;
  postAssessment = {
    unlocked: false,
    complete: false,
    toolkit_available: true,
    toolkit_filename: 'post-assessment-toolkit.zip',
    sections: {
      self_efficacy: null,
      ai_literacy: null,
      execution: null,
    },
    execution_started_at: null,
  };
  taskRecorderState = {
    status: 'inactive',
    started_at: null,
    capture_count: 0,
    can_generate_log: false,
    last_error: null,
  };
  invoke = jest.fn(async (channel, ...args) => {
    if (channel === 'study-me') return me;
    if (channel === 'design-course-state') return { enrolled: false, generalSelected: true, completed: [] };
    if (channel === 'study-task-submission') return null;
    if (channel === 'study-task-materials')
      return {
        documents: [
          {
            id: 'instructions.md',
            name: 'instructions.md',
            kind: 'markdown',
            content: '# Your first task\nTry one useful prompt.',
          },
        ],
        files: [
          { id: 'instructions.md', name: 'instructions.md', size: 50 },
          {
            id: 'references/example.csv',
            name: 'references/example.csv',
            size: 20,
          },
        ],
      };
    if (channel === 'tool-chapter-progress') return toolProgress;
    if (channel === 'context-chapter-progress') return contextProgress;
    if (channel === 'token-chapter-progress') return tokenProgress;
    if (channel === 'model-chapter-progress') return modelProgress;
    if (channel === 'pre-assessment-state') return assessments;
    if (channel === 'pre-assessment-execution-state') return { ...postAssessment, unlocked: true };
    if (channel === 'pre-assessment-submit') {
      const set = args[0] as 'A' | 'E';
      const result = {
        set,
        score: set === 'A' ? 2 : 1,
        maxScore: set === 'A' ? 10 : 4,
        completedAt: '2026-09-23T00:00:00Z',
        answers: args[1] as Record<string, string>,
      };
      assessments.sets[set] = result;
      assessments.complete = Boolean(assessments.sets.A && assessments.sets.E);
      return result;
    }
    if (channel === 'study-student-mode') {
      const [enabled] = args;
      if (typeof enabled === 'boolean') studentMode = enabled;
      return {
        available: me.role !== 'participant',
        enabled: studentMode,
      };
    }
    if (channel === 'post-assessment-state') return postAssessment;
    if (channel === 'post-assessment-start-execution') {
      postAssessment.execution_started_at = '2026-10-07T12:00:00Z';
      taskRecorderState = {
        status: 'recording',
        started_at: postAssessment.execution_started_at,
        capture_count: 1,
        can_generate_log: true,
        last_error: null,
      };
      return postAssessment;
    }
    if (channel === 'post-assessment-recorder-start') {
      taskRecorderState = {
        status: 'recording',
        started_at: postAssessment.execution_started_at,
        capture_count: 1,
        can_generate_log: true,
        last_error: null,
      };
      return taskRecorderState;
    }
    if (channel === 'post-assessment-recorder-state') return taskRecorderState;
    return { success: true };
  });
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: {
      ipcRenderer: { invoke, on: jest.fn(() => () => {}), sendMessage: jest.fn() },
      webUtils: { getPathForFile: jest.fn(() => '/chosen/file') },
    },
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => jest.restoreAllMocks());

it('keeps Agent 101 and an offline training path visible without fetching hosted tasks', async () => {
  const original = invoke.getMockImplementation()!;
  invoke.mockImplementation((channel, ...args) =>
    channel === 'study-access'
      ? Promise.resolve({ hosted_training_enabled: false })
      : original(channel, ...args),
  );
  render(<TrainingView />);
  expect(await screen.findByText(/Training tasks are offline/)).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Side Quest: Agent 101' })).toBeVisible();
  const questHelp = screen.getByRole('button', { name: 'What is Agent 101?' });
  fireEvent.click(questHelp);
  expect(questHelp).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/Agent 101 is an optional, hands-on introduction/)).toHaveAttribute('data-open', 'true');
  fireEvent.keyDown(questHelp, { key: 'Escape' });
  expect(questHelp).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('heading', {name:'AI Literacy Challenge'})).toBeVisible();
  expect(screen.getByText('Training tasks')).toBeVisible();
  expect(screen.getByRole('button', {name:'Start check-in'})).toBeDisabled();
  for (let day = 1; day <= 7; day++) {
    const task = screen.getByRole('button', {name:`Day ${day} Practice task`});
    expect(task).toBeVisible();
    expect(task).toBeDisabled();
    fireEvent.click(task);
  }
  expect(screen.getByRole('button', {name:'Final check-in'})).toBeDisabled();
  expect(screen.queryByRole('button', {name:/^Follow-up/})).toBeNull();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Chapter 1: Tool. Available' })).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith('study-me');
  expect(invoke).not.toHaveBeenCalledWith('study-student-mode');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByText('Loading your training…')).not.toBeInTheDocument();
  expect(screen.queryByText('Training could not be loaded.')).not.toBeInTheDocument();
});

const answerConversation = (
  container: HTMLElement,
  answerFor: (index: number) => string,
) => {
  let index = 0;
  let textbox = within(container).queryByRole('textbox');
  while (textbox) {
    fireEvent.change(textbox, { target: { value: answerFor(index) } });
    fireEvent.click(
      within(container).getByRole('button', { name: 'Send answer' }),
    );
    index += 1;
    textbox = within(container).queryByRole('textbox');
  }
};

it('leaves Getting Started entry to the bubble without launching it automatically', async () => {
  render(<TrainingView />);
  await screen.findByRole('button', {name:/Day 1 Practice task/});
  expect(screen.queryByRole('button',{name:/Start Task/i})).not.toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith('runner-start');
  expect(screen.getByRole('heading',{name:'AI Literacy Challenge'})).toBeInTheDocument();
  expect(screen.queryByTitle('Your playable game')).not.toBeInTheDocument();
});

it('preserves reflection drafts when Training becomes inactive and is reopened', async () => {
  assessments = completedAssessments();
  const { rerender } = render(<TrainingView />);
  const task = await screen.findByRole('button', {
    name: /Day 1 Practice task/,
  });
  await waitFor(() => expect(task).toBeEnabled());
  fireEvent.click(task);
  fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' }));
  const dialog = screen.getByRole('dialog', {
    name: 'Tell us about your practice',
  });
  within(dialog)
    .getAllByRole('radiogroup')
    .forEach((group) => {
      fireEvent.click(within(group).getByRole('radio', { name: '4 — Agree' }));
    });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  const draft = within(dialog).getAllByRole('textbox')[0];
  fireEvent.change(draft, {
    target: { value: 'Keep my unfinished reflection.' },
  });
  rerender(<TrainingView visible={false} />);
  rerender(<TrainingView visible />);
  await waitFor(() =>
    expect(
      invoke.mock.calls.filter(([channel]) => channel === 'study-me'),
    ).toHaveLength(2),
  );
  expect(draft).toHaveValue('Keep my unfinished reflection.');
  expect(
    screen.getByRole('dialog', { name: 'Tell us about your practice' }),
  ).toBe(dialog);
});

it('retries instruction loading and closes the task with Escape', async () => {
  assessments = completedAssessments();
  const original = invoke.getMockImplementation()!;
  let failInstructions = true;
  invoke.mockImplementation(async (channel, ...args) => {
    if (channel === 'study-task-materials') {
      if (failInstructions) throw new Error('Could not load instructions');
    }
    return original(channel, ...args);
  });
  render(<TrainingView />);
  const task = await screen.findByRole('button', {
    name: /Day 1 Practice task/,
  });
  await waitFor(() => expect(task).toBeEnabled());
  task.focus();
  fireEvent.click(task);
  const dialog = screen.getByRole('dialog', { name: 'Day 1 Practice task' });
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Could not load instructions',
  );
  failInstructions = false;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
  expect(
    await within(dialog).findByText('Try one useful prompt.'),
  ).toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(task).toHaveFocus();
});

it.each(['cancel', 'error'])(
  'preserves reflection answers after a submission %s',
  async (outcome) => {
    assessments = completedAssessments();
    const original = invoke.getMockImplementation()!;
    invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'study-complete') {
        if (outcome === 'error') throw new Error('Submission failed');
        return { canceled: true };
      }
      return original(channel, ...args);
    });
    render(<TrainingView />);
    const task = await screen.findByRole('button', {
      name: /Day 1 Practice task/,
    });
    await waitFor(() => expect(task).toBeEnabled());
    fireEvent.click(task);
    expect(
      screen.queryByText(/When you’re ready, reflect on your practice/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Tell us about your practice',
    });
    const ratings = within(dialog).getAllByRole('radio');
    for (let index = 0; index < ratings.length; index += 5)
      fireEvent.click(ratings[index]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    answerConversation(dialog, () => 'Keep my answer');
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'study-complete',
        1,
        'alice',
        expect.any(Object),
      ),
    );
    expect(
      await within(dialog).findByRole('button', { name: 'Retry submission' }),
    ).toBeEnabled();
    expect(within(dialog).getAllByText('Keep my answer')).toHaveLength(3);
    expect(within(dialog).queryByRole('alert')?.textContent ?? '').toBe(
      outcome === 'error' ? 'Submission failed' : '',
    );
    expect(screen.queryByText(/100 XP earned/)).not.toBeInTheDocument();
  },
);

it('starts with a compact checklist and opens assessments only on click', async () => {
  me.started_at = null;
  render(<TrainingView />);
  const starting = await screen.findByRole('button', {
    name: /Start check-in/,
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('tab', { name: /Task understanding/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Day 1 Practice task/ }),
  ).toBeDisabled();
  expect(invoke).not.toHaveBeenCalledWith('study-task-materials', 1);
  fireEvent.click(starting);
  expect(
    await screen.findByRole('dialog', { name: 'Start check-in' }),
  ).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Start pre-assessment' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Start task' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Task understanding' })).toBeNull();
  expect(screen.queryByText('CHALLENGE 1')).not.toBeInTheDocument();
  expect(screen.queryByText('Ready')).not.toBeInTheDocument();
});

it('opens completed assessments directly into their questions and saved answers', async () => {
  assessments = completedAssessments();
  render(<TrainingView />);
  const row = await screen.findByRole('button', {
    name: 'Start check-in — Complete',
  });
  expect(row).toHaveClass('is-complete');
  fireEvent.click(row);
  const dialog = screen.getByRole('dialog', { name: 'Start check-in' });
  expect(
    within(dialog).queryByText('Complete your start check-in'),
  ).not.toBeInTheDocument();
  expect(dialog.querySelector('details')).toBeNull();
  expect(await within(dialog).findByText('8 / 8')).toBeInTheDocument();
  expect(
    within(dialog).getByText(/Your earlier start check-in is complete/),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
});

it('keeps an unsent reflection answer when going back to the ratings', async () => {
  assessments = completedAssessments();
  render(<TrainingView />);
  const task = await screen.findByRole('button', {
    name: /Day 1 Practice task/,
  });
  await waitFor(() => expect(task).toBeEnabled());
  fireEvent.click(task);
  fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' }));
  const dialog = screen.getByRole('dialog', {
    name: 'Tell us about your practice',
  });
  const ratings = within(dialog).getAllByRole('radio');
  for (let index = 0; index < ratings.length; index += 5)
    fireEvent.click(ratings[index]);
  const next = () => within(dialog).getByRole('button', { name: 'Next' });
  fireEvent.click(next());
  fireEvent.change(within(dialog).getByRole('textbox'), {
    target: { value: 'Not sent yet' },
  });
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Back to ratings' }),
  );
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  fireEvent.click(next());
  expect(within(dialog).getByRole('textbox')).toHaveValue('Not sent yet');
});

it('opens completed practice tasks with saved reflections and a screenshot', async () => {
  assessments = completedAssessments();
  me.days[0].completed_at = '2026-10-12T12:00:00Z';
  const original = invoke.getMockImplementation()!;
  invoke.mockImplementation(async (channel, ...args) => {
    if (channel === 'study-task-submission')
      return {
        answers: {
          q1: 5,
          q2: 4,
          q3: 3,
          q4: 2,
          q5: 1,
          q6: 'My saved reflection',
          q7: 'Checking facts',
          q8: 'More practice',
        },
        screenshotDataUrl: 'data:image/png;base64,c2NyZWVuc2hvdA==',
      };
    return original(channel, ...args);
  });
  render(<TrainingView />);
  const row = await screen.findByRole('button', {
    name: 'Day 1 Practice task — Complete',
  });
  await waitFor(() => expect(row).toBeEnabled());
  fireEvent.click(row);
  expect(screen.queryByText('Try one useful prompt.')).not.toBeInTheDocument();
  expect(await screen.findByText('My saved reflection')).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Back to task instructions' }),
  );
  expect(await screen.findByText('Try one useful prompt.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View submission' }));
  expect(await screen.findByText('My saved reflection')).toBeInTheDocument();
  expect(screen.getByText('5 — Strongly agree')).toBeInTheDocument();
  expect(
    screen.queryByRole('img', { name: 'Your submitted screenshot' }),
  ).not.toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('study-task-submission', 1);
  expect(
    screen.queryByRole('button', { name: 'Mark as finished' }),
  ).not.toBeInTheDocument();
});

it('explains when a completed task has no local submission copy', async () => {
  assessments = completedAssessments();
  me.days[0].completed_at = '2026-10-12T12:00:00Z';
  me.days[0].unlocked = false;
  render(<TrainingView />);
  const row = await screen.findByRole('button', {
    name: 'Day 1 Practice task — Complete',
  });
  await waitFor(() => expect(row).toBeEnabled());
  fireEvent.click(row);
  expect(
    await screen.findByText(
      /its saved submission isn’t available on this device/,
    ),
  ).toBeInTheDocument();
});

it('opens instructions and individual references without tutoring while locking future days', async () => {
  assessments = completedAssessments();
  render(<TrainingView />);
  const firstTask = await screen.findByRole('button', {
    name: /Day 1 Practice task/,
  });
  await waitFor(() => expect(firstTask).toBeEnabled());
  expect(
    screen.queryByRole('button', { name: /Day 2 Practice task/ }),
  ).toBeDisabled();
  expect(screen.getByText(/AI tutoring is disabled/)).toBeInTheDocument();
  expect(screen.queryByText('Administration')).not.toBeInTheDocument();
  fireEvent.click(firstTask);
  expect(
    await screen.findByRole('heading', { name: 'Your first task' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Try one useful prompt.')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Download task' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Download all reference files' }),
  );
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('study-save-references', 1),
  );
  expect(invoke).not.toHaveBeenCalledWith('study-download', 1);
  const submitTask = screen.getByRole('button', { name: 'Mark as finished' });
  await waitFor(() => expect(submitTask).toBeEnabled());
  fireEvent.click(submitTask);
  const reflection = await screen.findByRole('dialog', {
    name: 'Tell us about your practice',
  });
  expect(
    within(reflection).getByText(
      /The tasks I worked on in today’s session were relevant/,
    ),
  ).toBeInTheDocument();
  expect(
    within(reflection).getByRole('button', {
      name: 'Next',
    }),
  ).toBeDisabled();
  const ratings = within(reflection).getAllByRole('radio');
  for (let index = 0; index < ratings.length; index += 5)
    fireEvent.click(ratings[index]);
  fireEvent.click(
    within(reflection).getByRole('button', {
      name: 'Next',
    }),
  );
  expect(
    within(reflection).queryByText('DAY 1 REFLECTION'),
  ).not.toBeInTheDocument();
  expect(
    within(reflection).queryByText(/There are no right or wrong answers/),
  ).not.toBeInTheDocument();
  expect(
    within(reflection).getByRole('textbox').getAttribute('aria-label'),
  ).not.toMatch(/^\d+\./);
  expect(invoke).not.toHaveBeenCalledWith(
    'study-complete',
    expect.anything(),
    expect.anything(),
    expect.anything(),
  );
  expect(within(reflection).getAllByRole('textbox')).toHaveLength(1);
  answerConversation(reflection, (index) => `Reflection answer ${index + 1}`);
  expect(
    within(reflection).queryByRole('button', { name: /Edit answer/ }),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      'study-complete',
      1,
      'alice',
      expect.objectContaining({
        q1: 1,
        q5: 1,
        q6: 'Reflection answer 1',
        q8: 'Reflection answer 3',
      }),
    ),
  );
  expect(
    await screen.findByText('Day 1 complete — reflection submitted.'),
  ).toBeInTheDocument();
  const celebration = await screen.findByRole('dialog', {
    name: 'Practice complete',
  });
  expect(within(celebration).getByText('Congratulations!')).toBeInTheDocument();
  fireEvent.click(
    within(celebration).getByRole('button', { name: 'Back to camp' }),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('restores Task understanding after execution and shows the submitted score', async () => {
  assessments.execution = savedExecution;
  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Start check-in/ }),
  );
  expect(screen.queryByRole('tab', { name: /Task understanding/ })).toBeNull();
  const start = await screen.findByRole('button', { name: 'Start task understanding' });
  expect(screen.queryByRole('radio')).toBeNull();
  const switchView = screen.getByRole('button', { name: 'View execution task' });
  expect(switchView.closest('.training-dialog-actions')).toContainElement(screen.getByRole('button', { name: 'Close task details' }));
  expect(switchView).toHaveTextContent('');
  fireEvent.click(start);
  const challenge = (
    await screen.findByRole('heading', {
      name: 'Task understanding',
    })
  ).closest('section')!;
  const radios = within(challenge).getAllByRole('radio');
  for (let index = 0; index < radios.length; index += 4) {
    fireEvent.click(radios[index]);
  }
  const submit = within(challenge).getByRole('button', {
    name: 'Submit quiz & see my score',
  });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);

  expect(await screen.findByText('2 / 10')).toBeInTheDocument();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(
    screen.queryByRole('heading', { name: 'Anti-Blind-Acceptance' }),
  ).not.toBeInTheDocument();
});

it('combines assessment and daily completion in the clickable progress path', async () => {
  me.days[0].completed_at = '2026-09-24T01:00:00Z';
  me.days[1].unlocked = true;
  assessments = completedAssessments();
  render(<TrainingView />);
  await waitFor(() =>
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '2',
    ),
  );
  const progress = screen.getByRole('region', { name: 'Learning progress' });
  expect(screen.getByRole('progressbar')).toHaveAttribute(
    'aria-valuemax',
    '9',
  );
  expect(screen.getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    '2 of 9 challenge items complete',
  );
  expect(within(progress).queryByText('2/10 complete')).not.toBeInTheDocument();
  expect(within(progress).getAllByRole('button')).toHaveLength(9);
  expect(
    screen.queryByRole('list', { name: 'Practice checklist' }),
  ).not.toBeInTheDocument();
  const next = within(progress).getByRole('button', {
    name: 'Day 2 Practice task',
  });
  expect(next).toHaveAttribute('aria-current', 'step');
  expect(next).toBeEnabled();
  fireEvent.click(next);
  expect(
    await screen.findByRole('dialog', { name: 'Day 2 Practice task' }),
  ).toBeInTheDocument();
});

it('unlocks all three post-assessment sections only after day seven', async () => {
  me.days.forEach((day) => {
    day.completed_at = '2026-10-07T12:00:00Z';
    day.unlocked = true;
  });
  postAssessment.unlocked = true;

  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Final check-in/ }),
  );

  const postAssessmentPanel = (
    await screen.findByRole('heading', {
      name: 'Complete your post-assessment',
    })
  ).closest('section')!;
  expect(
    within(postAssessmentPanel).getByRole('tab', { name: /Self-assessment/ }),
  ).toBeInTheDocument();
  expect(within(postAssessmentPanel).queryByRole('tab', { name: /Task understanding/ })).toBeNull();
  const executionTab = within(postAssessmentPanel).getByRole('tab', {
    name: /Execution task/,
  });
  fireEvent.click(executionTab);
  expect(
    await screen.findByRole('heading', { name: 'Trust, But Verify' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Download all toolkit files' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start task' }));
  expect(
    screen.getByRole('dialog', {
      name: 'Task activity will be recorded',
    }),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Start task & recording' }),
  );
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('post-assessment-start-execution'),
  );
  expect(
    await screen.findByText('Recording task activity'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('timer')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /interaction logs/i }),
  ).not.toBeInTheDocument();
});

it('resumes the final task-understanding quiz after a saved execution submission', async () => {
  me.days.forEach(day => { day.completed_at = savedExecution.completed_at; day.unlocked = true; });
  postAssessment.unlocked = true;
  postAssessment.sections.execution = savedExecution;
  render(<TrainingView />);
  fireEvent.click(await screen.findByRole('button', { name: /Final check-in/ }));
  const start = await screen.findByRole('button', { name: 'Start task understanding' });
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.click(start);
  expect(screen.getAllByRole('radio').every(radio => !(radio as HTMLInputElement).checked)).toBe(true);
  expect(await screen.findByRole('heading', { name: 'Task understanding' })).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: /Task understanding/ })).toBeNull();
  expect(screen.getAllByRole('radio')).toHaveLength(40);
});

it('can start activity recording after the execution task is already running', async () => {
  me.days.forEach((day) => {
    day.completed_at = '2026-10-07T12:00:00Z';
    day.unlocked = true;
  });
  postAssessment.unlocked = true;
  postAssessment.execution_started_at = '2026-10-07T12:00:00Z';

  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Final check-in/ }),
  );

  fireEvent.click(await screen.findByRole('tab', { name: /Execution task/ }));
  expect(
    await screen.findByText('No task recording found'),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Start activity recording' }),
  );
  expect(
    screen.getByRole('dialog', {
      name: 'Task activity will be recorded',
    }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start recording now' }));

  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('post-assessment-recorder-start'),
  );
  expect(
    await screen.findByText('Recording task activity'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('timer')).not.toBeInTheDocument();
});

it.each(['participant', 'admin', 'super_admin'] as const)(
  'locks the final assessment until all seven days are complete in the %s student experience',
  async (role) => {
    me.role = role;
    studentMode = role !== 'participant';
    me.days.slice(0, 6).forEach((day) => {
      day.completed_at = '2026-10-07T12:00:00Z';
    });
    postAssessment.unlocked = true;
    render(<TrainingView />);
    await screen.findByRole('region', { name: 'Learning progress' });
    expect(
      screen.queryByRole('button', { name: /Final check-in/ }),
    ).toBeDisabled();
    expect(invoke).not.toHaveBeenCalledWith('post-assessment-state');
  },
);

it.each(['admin', 'super_admin'] as const)(
  'reveals every practice day and the final assessment in %s mode',
  async (role) => {
    me.role = role;
    render(<TrainingView />);
    await screen.findByRole('region', { name: 'Learning progress' });
    expect(
      screen.getAllByRole('button', { name: /Day \d Practice task/ }),
    ).toHaveLength(7);
    expect(
      screen.getByRole('button', { name: /Final check-in/ }),
    ).toBeInTheDocument();
  },
);

it('shows four stages and seven day markers without a separate checklist', async () => {
  render(<TrainingView />);
  const progress = await screen.findByRole('region', {
    name: 'Learning progress',
  });
  ['Start check-in', '7 learning sessions', 'Final check-in'].forEach(
    (label) => {
      expect(within(progress).getByText(label)).toBeInTheDocument();
    },
  );
  expect(
    within(progress).getAllByRole('button', { name: /Day \d Practice task/ }),
  ).toHaveLength(7);
  expect(
    screen.queryByRole('list', { name: 'Practice checklist' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText('How it works')).not.toBeInTheDocument();
});

it('lets admins preview every Agent 101 chapter and hides locked details in student mode', async () => {
  me.role = 'admin';
  render(<TrainingView />);
  const context = await screen.findByRole('button', {
    name: 'Chapter 2: Context. Available',
  });
  expect(context).toBeEnabled();
  expect(
    screen.getByRole('button', {
      name: 'Reward after chapter 2: Context button',
    }),
  ).toBeEnabled();
  fireEvent.click(context);
  expect(
    screen.getByRole('dialog', { name: 'Chapter 2 · Context' }),
  ).toBeInTheDocument();
  const diagram = screen.getByRole('region', { name: 'How Coco uses context' });
  expect(
    within(diagram).getByText(/You are Coco, the user's desktop assistant/),
  ).toBeInTheDocument();
  const history = within(diagram).getByRole('button', { name: 'Chat history' });
  fireEvent.click(history);
  expect(history).toHaveAttribute('aria-expanded', 'true');
  expect(
    within(diagram).getByText(/Recent Coco conversation:/),
  ).toBeInTheDocument();
  fireEvent.click(
    within(diagram).getByRole('button', { name: 'Tool results' }),
  );
  expect(within(diagram).getByText(/Review the budget/)).toBeInTheDocument();
  expect(
    within(diagram).queryByText(/Recent Coco conversation:/),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/Lesson preview/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close task details' }));
  fireEvent.click(screen.getByRole('button', { name: 'Student mode' }));
  await screen.findByRole('button', { name: 'Exit student mode' });
  expect(
    screen.getByRole('button', {
      name: 'Chapter 2: Locked, complete chapter 1 first',
    }),
  ).toBeDisabled();
  expect(
    screen.queryByRole('button', {
      name: 'Reward after chapter 2: Context button',
    }),
  ).not.toBeInTheDocument();
});

it('shows future practice days as locked markers', async () => {
  assessments = completedAssessments();
  me.days[0].completed_at = '2026-10-07T12:00:00Z';
  render(<TrainingView />);
  expect(
    await screen.findByRole('button', { name: /Day 1 Practice task/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Day 2 Practice task/ }),
  ).toBeDisabled();
  expect(screen.queryByRole('button', { name: /Day 3/ })).toBeDisabled();
});

it('does not begin training while materials are missing', async () => {
  me.started_at = null;
  me.days[0].available = false;
  render(<TrainingView />);
  expect(
    await screen.findByRole('button', { name: /Day 1 Practice task/ }),
  ).toBeDisabled();
});

it.each(['participant', 'admin', 'super_admin'] as const)(
  'shows tasks without desktop administration controls for %s accounts',
  async (role) => {
    me.role = role;
    assessments = completedAssessments();
    render(<TrainingView />);
    expect(
      await screen.findByRole('region', { name: 'Learning progress' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Administration' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'My tasks' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Choose file and upload' }),
    ).not.toBeInTheDocument();
    expect(
      invoke.mock.calls.some(([channel]) => channel.startsWith('study-admin-')),
    ).toBe(false);
  },
);

it('lets an admin enter and exit the gated student experience', async () => {
  me.role = 'admin';
  render(<TrainingView />);

  const enter = await screen.findByRole('button', { name: 'Student mode' });
  fireEvent.click(enter);

  expect(
    await screen.findByRole('button', { name: 'Exit student mode' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Administration' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Day 1 Practice task/ }),
  ).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: /Day 2 Practice task/ }),
  ).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: /Final check-in/ }),
  ).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Exit student mode' }));
  expect(
    await screen.findByRole('button', { name: 'Student mode' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Administration' }),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /Day 1 Practice task/ }),
    ).toBeEnabled(),
  );
  expect(
    screen.getAllByRole('button', { name: /Day \d Practice task/ }),
  ).toHaveLength(7);
  expect(
    screen.getByRole('button', { name: /Final check-in/ }),
  ).toBeInTheDocument();
});

it('starts Tool training in the regular chat before assessments while practice tasks stay locked', async () => {
  me.tutoring_allowed = true;
  render(<TrainingView />);
  expect(await screen.findByRole('button', { name: /Day 1 Practice task/ })).toBeDisabled();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Side quest' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('tool-chapter-start'),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Chapter 1 · Tool' }),
    ).not.toBeInTheDocument(),
  );
  expect(
    screen.queryByRole('button', { name: 'Compare answers' }),
  ).not.toBeInTheDocument();
});

it.each(['participant', 'admin', 'super_admin'] as const)(
  'unlocks Context after Tool is passed in the %s student experience',
  async (role) => {
    me.role = role;
    studentMode = role !== 'participant';
    toolProgress = {
      externalInformation: true,
      approved: true,
      denied: true,
      completedAt: '2026-10-27T00:00:00Z',
    };
    render(<TrainingView />);
    const context = await screen.findByRole('button', {
      name: 'Chapter 2: Context. Available',
    });
    expect(context).toBeEnabled();
    expect(context).toHaveAttribute('aria-current', 'step');
    expect(
      screen.getByRole('button', { name: 'Chapter 1: Tool. Complete' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', {
        name: 'Chapter 3: Locked, complete chapter 2 first',
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: 'Reward after chapter 1: Expand tool calls',
      }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Reward after chapter 2: Locked' }),
    ).toBeDisabled();
    fireEvent.click(context);
    expect(
      screen.getByRole('dialog', { name: 'Chapter 2 · Context' }),
    ).toBeInTheDocument();
  },
);

it('starts Context practice in normal chat from the chapter popup', async () => {
  toolProgress = {
    externalInformation: true,
    approved: true,
    denied: true,
    completedAt: '2026-10-27T00:00:00Z',
  };
  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Chapter 2: Context. Available',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start quest' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('context-chapter-start'),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Chapter 2 · Context' }),
    ).not.toBeInTheDocument(),
  );
});

it('unlocks Token and the Context reward after completing Context in student mode', async () => {
  toolProgress = {
    externalInformation: true,
    approved: true,
    denied: true,
    completedAt: '2026-10-27T00:00:00Z',
  };
  contextProgress = {
    workspaceSet: true,
    fileLinked: true,
    fileRead: true,
    completedAt: '2026-10-28T00:00:00Z',
  };
  render(<TrainingView />);
  const token = await screen.findByRole('button', {
    name: 'Chapter 3: Token. Available',
  });
  expect(token).toBeEnabled();
  expect(token).toHaveAttribute('aria-current', 'step');
  expect(
    screen.getByRole('button', { name: 'Chapter 2: Context. Complete' }),
  ).toBeEnabled();
  expect(
    screen.getByRole('button', {
      name: 'Reward after chapter 2: Context button',
    }),
  ).toBeEnabled();
  expect(
    screen.getByRole('button', {
      name: 'Chapter 4: Locked, complete chapter 3 first',
    }),
  ).toBeDisabled();
});

it.each([0, 1])(
  'allows revisiting completed chapter %i from its content panel',
  async (chapter) => {
    toolProgress = {
      externalInformation: true,
      approved: true,
      denied: true,
      completedAt: '2026-10-27T00:00:00Z',
    };
    contextProgress = {
      workspaceSet: true,
      fileLinked: true,
      fileRead: true,
      completedAt: '2026-10-28T00:00:00Z',
    };
    render(<TrainingView />);
    const name =
      chapter === 0
        ? 'Chapter 1: Tool. Complete'
        : 'Chapter 2: Context. Complete';
    fireEvent.click(await screen.findByRole('button', { name }));
    const completed = screen.getByRole('button', { name: chapter === 0 ? 'Side quest' : 'revisit quest' });
    expect(completed).toBeEnabled();
    expect(completed).toHaveAttribute('title', chapter === 0 ? 'Revisit side quest' : 'revisit quest');
    expect(completed).not.toHaveClass('training-primary');
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(completed.closest('.training-dialog-actions')).toContainElement(
      screen.getByRole('button', { name: 'Close task details' }),
    );
    fireEvent.click(completed);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        chapter === 0 ? 'tool-chapter-start' : 'context-chapter-start',
      ),
    );

    expect(
      screen.queryByRole('button', { name: 'Start quest' }),
    ).not.toBeInTheDocument();
  },
);

it('starts the Token quest from Chapter 3 and unlocks Models after completion', async () => {
  me.role = 'admin';
  const view = render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Chapter 3: Token. Available' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start quest' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('token-chapter-start'),
  );
  view.unmount();
  tokenProgress = { completedAt: '2026-10-29T00:00:00Z' };
  render(<TrainingView />);
  expect(
    await screen.findByRole('button', { name: 'Chapter 3: Token. Complete' }),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Chapter 3: Token. Complete' }),
  );
  expect(screen.getByRole('button', { name: 'revisit quest' })).toBeEnabled();
});

it('starts the Models comparison and reflects the saved picker reward', async () => {
  me.role = 'admin';
  const view = render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Chapter 4: Models. Available' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start quest' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('model-chapter-start'),
  );
  view.unmount();
  modelProgress = { completedAt: '2026-10-29T00:00:00Z' };
  render(<TrainingView />);
  expect(
    await screen.findByRole('button', { name: 'Chapter 4: Models. Complete' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', {
      name: 'Reward after chapter 4: Model picker',
    }),
  ).toBeEnabled();
});

it('starts the Workflow skill workshop from Chapter 5 in admin mode', async () => {
  me.role = 'admin';
  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Chapter 5: Workflow. Available',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start quest' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('workflow-chapter-start'),
  );
});

it('prefetches unlocked instructions and reuses them when opening the task', async () => {
  assessments = completedAssessments();
  render(<TrainingView />);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('study-task-materials', 1),
  );
  expect(
    invoke.mock.calls.filter(([channel]) => channel === 'study-task-materials'),
  ).toHaveLength(1);
  const task = await screen.findByRole('button', {
    name: /Day 1 Practice task/,
  });
  fireEvent.click(task);
  expect(await screen.findByText('Try one useful prompt.')).toBeInTheDocument();
  expect(
    invoke.mock.calls.filter(([channel]) => channel === 'study-task-materials'),
  ).toHaveLength(1);
});

it.each(['admin', 'super_admin'] as const)(
  'lets %s open and test every practice task without starting training',
  async (role) => {
    me.role = role;
    me.started_at = null;
    me.days.forEach((day) => {
      day.unlocked = false;
      day.deliverable_required = true;
    });
    render(<TrainingView />);
    await screen.findByRole('button', { name: 'Student mode' });
    for (let day = 1; day <= 7; day += 1) {
      const task = screen.getByRole('button', {
        name: `Day ${day} Practice task`,
      });
      expect(task).toBeEnabled();
      fireEvent.click(task);
      // eslint-disable-next-line no-await-in-loop
      const brief = await screen.findByText('Try one useful prompt.');
      expect(brief).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Start Day 1' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Submit work' })).toBeEnabled();
      fireEvent.click(
        screen.getByRole('button', { name: 'Close task details' }),
      );
    }
    expect(
      invoke.mock.calls.some(
        ([channel]) =>
          channel === 'study-start' || channel === 'study-complete',
      ),
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Student mode' }));
    await screen.findByRole('button', { name: 'Exit student mode' });
    expect(
      screen.getByRole('button', { name: 'Day 7 Practice task' }),
    ).toBeDisabled();
  },
);

it.each([
  [false, 7, false],
  [true, 6, false],
  [true, 7, true],
] as const)('gates self-paced student mode on start check-in %s and %i completed sessions', async (preComplete, daysComplete, expected) => {
  me.role = 'admin';
  me.training_pacing = 'self_paced';
  me.post_assessment_unlocked = true;
  if (preComplete) assessments = completedAssessments();
  me.days.slice(0, daysComplete).forEach(day => { day.completed_at = savedExecution.completed_at; });
  render(<TrainingView />);
  fireEvent.click(await screen.findByRole('button', { name: 'Student mode' }));
  await screen.findByRole('button', { name: 'Exit student mode' });
  await waitFor(() => expect(screen.getByRole('button', { name: /Final check-in/ })).toHaveProperty('disabled', !expected));
});

it('opens the final check-in before training when the server allows it', async () => {
  me.training_pacing = 'self_paced';
  me.post_assessment_unlocked = true;
  postAssessment.unlocked = true;
  render(<TrainingView />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Final check-in/ }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'Complete your post-assessment',
    }),
  ).toBeInTheDocument();
});

it('honors a server lock even when local training appears complete', async () => {
  me.days.forEach((day) => {
    day.completed_at = '2026-10-07T12:00:00Z';
  });
  me.post_assessment_unlocked = false;
  render(<TrainingView />);
  expect(
    await screen.findByRole('button', { name: /Final check-in/ }),
  ).toBeDisabled();
});

it('reveals Agent 101 without highlighting the section', async () => {
  render(<TrainingView />);
  await screen.findByRole('heading', {name:'AI Literacy Challenge'});
  const subscriptions = (window.electron.ipcRenderer.on as jest.Mock).mock.calls;
  const listener = subscriptions.find(([channel]) => channel === 'open-training-panel')?.[1];
  expect(listener).toBeDefined();
  act(() => listener({reveal:'agent101'}));
  expect(document.getElementById('onboarding-agent101')).not.toHaveClass('onboarding-agent101-highlight');
  expect(screen.queryByText(/Up next · Agent 101/)).not.toBeInTheDocument();
});


it.each([true, false])('advances the Tool tour only after the side quest opens successfully (%s)', async (succeeds) => {
  const original = invoke.getMockImplementation()!;
  let finish!: () => void;
  invoke.mockImplementation((channel, ...args) => channel === 'tool-chapter-start'
    ? new Promise((resolve, reject) => { finish = () => succeeds ? resolve({sessionId:'quest'}) : reject(new Error('Could not open quest')); })
    : original(channel, ...args));
  render(<TrainingView guideHighlight="tool" />);
  const tool = await screen.findByRole('button', {name:'Chapter 1: Tool. Available'});
  expect(tool).toHaveAttribute('data-coaching-control', 'tool');
  fireEvent.click(tool);
  expect(window.electron.ipcRenderer.sendMessage).toHaveBeenCalledWith('learning-tour-progress', 'tool-opened');
  const quest = screen.getByRole('button', {name:'Side quest'});
  expect(quest).toHaveAttribute('data-coaching-control', 'side-quest');
  fireEvent.click(quest);
  expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'side-quest-started');
  await act(async () => finish());
  if (succeeds) {
    expect(window.electron.ipcRenderer.sendMessage).toHaveBeenCalledWith('learning-tour-progress', 'side-quest-started');
  } else {
    expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'side-quest-started');
    expect(screen.getByText('Could not open quest')).toBeVisible();
    expect(quest).toBeEnabled();
  }
});

it.each(['tool-reading', 'tool-flow', 'side-quest'] as const)('reopens the Tool chapter when resuming at %s without advancing the tour', async step => {
  render(<TrainingView guideLearningStep={step} />);
  await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' });
  const subscriptions = (window.electron.ipcRenderer.on as jest.Mock).mock.calls;
  const resume = subscriptions.find(([channel]) => channel === 'open-training-panel')![1];
  await act(async () => resume({ resumeLearningStep: step }));
  expect(screen.getByRole('dialog', { name: 'Chapter 1 · Tool' })).toBeVisible();
  expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'tool-opened');
  expect(invoke).not.toHaveBeenCalledWith('tool-chapter-start');
});

it.each(['side-quest-intro', 'new'] as const)('reopens the existing side quest when resuming at %s', async step => {
  render(<TrainingView guideLearningStep={step} />);
  await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' });
  const subscriptions = (window.electron.ipcRenderer.on as jest.Mock).mock.calls;
  const resume = subscriptions.find(([channel]) => channel === 'open-training-panel')![1];
  await act(async () => resume({ resumeLearningStep: step }));
  expect(invoke).toHaveBeenCalledWith('tool-chapter-start');
  expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'side-quest-started');
});

it('does not automatically finish reading when the Tool page fits or is scrolled', async () => {
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(900);
  jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  render(<TrainingView />);
  const tool = await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' });
  fireEvent.click(tool);
  await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  const dialog = screen.getByRole('dialog', { name: 'Chapter 1 · Tool' });
  const content = dialog.querySelector('.training-dialog-content') as HTMLElement;
  fireEvent.scroll(content, { target: { scrollTop: 900 } });
  const send = window.electron.ipcRenderer.sendMessage as jest.Mock;
  expect(send.mock.calls.filter(([channel]) => channel === 'learning-tour-progress')).toEqual([
    ['learning-tour-progress', 'tool-opened'],
  ]);
});

it('waits 10 seconds on the Tool page before requesting the flow reminder', async () => {
  const { rerender } = render(<TrainingView guideLearningStep="tool-reading" />);
  const tool = await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' });
  jest.useFakeTimers();
  try {
    const send = window.electron.ipcRenderer.sendMessage as jest.Mock;
    fireEvent.click(tool);
    act(() => jest.advanceTimersByTime(9999));
    expect(send).not.toHaveBeenCalledWith('learning-tour-progress', 'tool-reminder-due');
    act(() => jest.advanceTimersByTime(1));
    expect(send.mock.calls.filter(([channel, event]) => channel === 'learning-tour-progress' && event === 'tool-reminder-due')).toHaveLength(1);
    rerender(<TrainingView guideLearningStep="tool-flow" />);
    act(() => jest.advanceTimersByTime(30000));
    expect(send.mock.calls.filter(([channel, event]) => channel === 'learning-tour-progress' && event === 'tool-reminder-due')).toHaveLength(1);
  } finally {
    jest.useRealTimers();
  }
});

it('cancels the flow reminder when the Tool page is closed or hidden', async () => {
  const { rerender } = render(<TrainingView guideLearningStep="tool-reading" />);
  const tool = await screen.findByRole('button', { name: 'Chapter 1: Tool. Available' });
  jest.useFakeTimers();
  try {
    fireEvent.click(tool);
    act(() => jest.advanceTimersByTime(5000));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Chapter 1 · Tool' })).getByRole('button', { name: 'Close task details' }));
    act(() => jest.advanceTimersByTime(30000));
    expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'tool-reminder-due');
    fireEvent.click(tool);
    act(() => jest.advanceTimersByTime(5000));
    rerender(<TrainingView guideLearningStep="tool-reading" visible={false} />);
    act(() => jest.advanceTimersByTime(30000));
    expect(window.electron.ipcRenderer.sendMessage).not.toHaveBeenCalledWith('learning-tour-progress', 'tool-reminder-due');
  } finally {
    jest.useRealTimers();
  }
});

it('opens the design workshop with a code and shows a day that needs no upload', async () => {
  me.role = 'admin';
  const original = invoke.getMockImplementation()!;
  invoke.mockImplementation((channel, ...args) => {
    if (channel === 'design-course-state') return Promise.resolve({ enrolled: false, completed: [] });
    if (channel === 'design-course-join') return Promise.resolve({ enrolled: true, completed: [1] });
    if (channel === 'design-course-finish') return Promise.resolve({ enrolled: true, completed: [1], pending: [2] });
    if (channel === 'design-course-reflect') return Promise.resolve({ enrolled: true, completed: [1, 2] });
    return original(channel, ...args);
  });
  render(<TrainingView />);
  expect(screen.queryByRole('region', { name: 'Learning progress' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Side Quest: Agent 101' })).toBeNull();
  fireEvent.change(screen.getByLabelText(/Code from your facilitator/), { target: { value: 'design' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  const enterStudentMode = await screen.findByRole('button', { name: 'Student mode' });
  expect(screen.getByRole('button', { name: /Day 7 —/ })).toBeEnabled();
  fireEvent.click(enterStudentMode);
  expect(await screen.findByRole('button', { name: 'Exit student mode' })).toBeVisible();
  expect(screen.getByRole('button', { name: /Day 3 —/ })).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: /Day 2 — Plan/ }));
  expect(await screen.findByRole('dialog', { name: /Day 2 — Plan/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Start check-in' })).toBeNull();
  const reminder = screen.getByText('Bring Attention Back to Everyday Life', { selector: 'summary' });
  expect(reminder.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(reminder);
  expect(within(reminder.closest('details')!).getByRole('link', { name: 'Seconds of Beauty' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText(/but it is important to do the first draft by yourself/, { selector: 'strong' })).toBeVisible();
  expect(screen.getByText(/Choose the order yourself before showing it to Coco/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Continue to reflection' }));
  const survey = await screen.findByRole('dialog', { name: 'Tell us about your practice' });
  fireEvent.click(within(survey).getByRole('button', { name: 'Close task details' }));
  expect(screen.getByRole('button', { name: /Day 3 —/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Day 2 — Plan/ }));
  const resumed = await screen.findByRole('dialog', { name: 'Tell us about your practice' });
  within(resumed).getAllByRole('radio').forEach((rating, index) => {
    if (index % 5 === 0) fireEvent.click(rating);
  });
  fireEvent.click(within(resumed).getByRole('button', { name: 'Next' }));
  answerConversation(resumed, i => 'Answer ' + i);
  fireEvent.click(await screen.findByRole('button', { name: 'Back to timeline' }));
  expect(await screen.findByRole('button', { name: /Day 2 — Plan.*Complete/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /Day 3 —/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /Day 4 —/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Day 2 — Plan.*Complete/ }));
  const completed = within(screen.getByRole('dialog', { name: /Day 2 — Plan/ }));
  expect(completed.getByText('Completed').closest('header')).toContainElement(completed.getByRole('button', { name: 'Close task details' }));
  fireEvent.click(completed.getByRole('button', { name: 'Next page' }));
  expect(completed.queryByText('Bring Attention Back to Everyday Life', { selector: 'summary' })).toBeNull();
  expect(completed.queryByRole('region', { name: 'Submit your work' })).toBeNull();
  expect(invoke).toHaveBeenCalledWith('design-course-finish', 2, '');
});

it('walks through the film brief before asking for the Day 1 screenshot', async () => {
  const original = invoke.getMockImplementation()!;
  invoke.mockImplementation((channel, ...args) => channel === 'design-course-state'
    ? Promise.resolve({ enrolled: true, completed: [] })
    : original(channel, ...args));
  const onOpenConnections = jest.fn();
  render(<TrainingView onOpenConnections={onOpenConnections} />);
  fireEvent.click(await screen.findByRole('button', { name: /Day 1 — Meet your video project/ }));
  let lesson = within(screen.getByRole('dialog', { name: /Day 1 —/ }));
  expect(lesson.getByRole('heading', { name: 'Bring Attention Back to Everyday Life' })).toBeVisible();
  expect(lesson.queryByRole('button', { name: 'Choose screenshot' })).toBeNull();
  expect(within(lesson.getByRole('region', { name: 'Film project brief' })).getByRole('link', { name: 'Seconds of Beauty' })).toBeVisible();
  fireEvent.click(lesson.getByRole('button', { name: /^Next/ }));
  fireEvent.click(lesson.getByRole('button', { name: 'Previous page' }));
  expect(lesson.getByText('Welcome to the Coco AI Literacy Upskilling Camp!', { selector: 'strong' }).closest('p')).toHaveFocus();
  expect(lesson.getByRole('region', { name: 'Film project brief' })).toBeVisible();
  expect(lesson.queryByText(/Page \d of \d/)).toBeNull();
  fireEvent.click(lesson.getByRole('button', { name: /^Next/ }));
  fireEvent.click(lesson.getByRole('button', { name: 'Settings → Connections' }));
  expect(onOpenConnections).toHaveBeenCalled();
  fireEvent.click(lesson.getByRole('button', { name: 'Tool chapter in Agent 101' }));
  const tool = await screen.findByRole('dialog', { name: 'Chapter 1 · Tool' });
  fireEvent.click(within(tool).getByRole('button', { name: 'Close task details' }));
  lesson = within(screen.getByRole('dialog', { name: /Day 1 —/ }));
  expect(lesson.getByRole('heading', { name: 'Connect Figma to Coco' })).toBeVisible();
  fireEvent.click(lesson.getByRole('button', { name: /^Next/ }));
  expect(lesson.getByText('Test Figma connection', { selector: 'strong' })).toBeVisible();
  expect(within(lesson.getByRole('region', { name: 'Submit your work' })).getByRole('button', { name: 'Choose screenshot' })).toBeEnabled();
  fireEvent.click(lesson.getByRole('button', { name: 'Close task details' }));
  expect(screen.getByRole('button', { name: /Day 2 — Plan/ })).toBeDisabled();
});

it.each(['admin', 'super_admin'] as const)('offers two separate self resets only in admin mode for %s', async role => {
  me.role = role;
  render(<TrainingView />);
  const replay = await screen.findByRole('button', {name: 'Replay onboarding and clear caches'});
  await act(async () => fireEvent.click(replay));
  expect(invoke).toHaveBeenCalledWith('admin-reset-self', 'replay');
  await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Delete all progress'})));
  expect(invoke).toHaveBeenCalledWith('admin-reset-self', 'delete-progress');
  fireEvent.click(screen.getByRole('button', {name: 'Student mode'}));
  await screen.findByRole('button', {name: 'Exit student mode'});
  expect(screen.queryByRole('button', {name: /Replay onboarding|Delete all progress/})).toBeNull();
});

it('hides admin reset controls for participants', async () => {
  render(<TrainingView />);
  await screen.findByRole('region', {name:'Learning progress'});
  expect(screen.queryByRole('button', {name: /Replay onboarding|Delete all progress/})).toBeNull();
});

it('allows an admin to replay without first joining a workshop', async () => {
  me.role = 'admin';
  const original = invoke.getMockImplementation()!;
  invoke.mockImplementation((channel, ...args) => channel === 'design-course-state'
    ? Promise.resolve({ enrolled: false, completed: [] }) : original(channel, ...args));
  render(<TrainingView />);
  expect(await screen.findByRole('button', {name: 'Replay onboarding and clear caches'})).toBeVisible();
  expect(invoke).not.toHaveBeenCalledWith('study-me');
});
