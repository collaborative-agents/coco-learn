import { app, dialog } from 'electron';
import log from 'electron-log';
import fs from 'fs/promises';
import path from 'path';
import type { IpcMain } from 'electron';
import type { CocoGatewayClient } from './gateway-client';
import validReflection from './valid-reflection';
import ActivityLogTooLargeError from '../activity-log-too-large-error';
import type { StudyState } from '../../shared/study';
import registerTrainingMaterialsIpc from './training-materials-ipc';
import registerTrainingSubmissionIpc from './training-submission-ipc';
import {
  type AiLiteracyAnswers,
  type ExecutionQuestionnaire,
  type SelfEfficacyAnswers,
} from '../../shared/post-assessment';
import {
  createPostAssessmentActivityRecorder,
  type PostAssessmentActivityRecorder,
} from '../post-assessment-recorder';

type StudyActivityRecorder = Pick<
  PostAssessmentActivityRecorder,
  | 'begin'
  | 'restore'
  | 'pause'
  | 'resume'
  | 'captures'
  | 'removeCapture'
  | 'buildAutomaticLog'
  | 'completeAndDelete'
>;

const MAX_POST_ASSESSMENT_FILE_BYTES = 64 * 1024 * 1024;
const MAX_POST_ASSESSMENT_TOTAL_BYTES = 72 * 1024 * 1024;
// Match the production proxy's request limit, including base64 and JSON.
const MAX_EXECUTION_REQUEST_BYTES = 28 * 1024 * 1024;
const MAX_DELIVERABLE_BYTES = 20 * 1024 * 1024;
const MAX_DELIVERABLE_FILES = 5;

function validQuestionnaire(raw: unknown): ExecutionQuestionnaire {
  if (!raw || typeof raw !== 'object')
    throw new Error('Please answer every questionnaire question.');
  const candidate = raw as Partial<ExecutionQuestionnaire>;
  const textKeys = [
    'decision',
    'reasoning',
    'aiUse',
    'alternatives',
    'challenge',
  ] as const;
  const answers = Object.fromEntries(
    textKeys.map((key) => [
      key,
      typeof candidate[key] === 'string' ? candidate[key]!.trim() : '',
    ]),
  ) as unknown as Omit<ExecutionQuestionnaire, 'ownership'>;
  if (
    textKeys.some((key) => !answers[key] || answers[key].length > 5000) ||
    !Number.isInteger(candidate.ownership) ||
    Number(candidate.ownership) < 1 ||
    Number(candidate.ownership) > 10
  )
    throw new Error('Please answer every questionnaire question.');
  return { ...answers, ownership: Number(candidate.ownership) };
}

// The named export keeps registration explicit at the main-process composition root.
// eslint-disable-next-line import/prefer-default-export
export function registerStudyIpc(
  ipc: Pick<IpcMain, 'handle'>,
  gateway: () => CocoGatewayClient | null,
  activityRecorder: StudyActivityRecorder = createPostAssessmentActivityRecorder(),
  onPostAssessmentActiveChange: (active: boolean) => void = () => undefined,
) {
  const request = (
    route: string,
    method?: 'GET' | 'POST' | 'PATCH',
    body?: object,
    timeoutMs?: number,
  ) => {
    const client = gateway();
    if (!client) throw new Error('Please sign in to use Training.');
    if (timeoutMs !== undefined)
      return client.requestJson(
        `/api/study${route}`,
        method ?? 'GET',
        body,
        timeoutMs,
      );
    return client.requestJson(`/api/study${route}`, method ?? 'GET', body);
  };
  const dayNumber = (day: unknown): number => {
    if (!Number.isInteger(day) || Number(day) < 1 || Number(day) > 7)
      throw new Error('Invalid training day.');
    return Number(day);
  };
  const userPath = (id: string) => {
    if (typeof id !== 'string' || !id.trim())
      throw new Error('Username is required.');
    return `/admin/users/${encodeURIComponent(id.trim())}`;
  };
  ipc.handle('study-me', () => request('/me'));
  registerTrainingSubmissionIpc(ipc, () => request('/me'));
  registerTrainingMaterialsIpc(ipc, (day) =>
    request(`/days/${dayNumber(day)}/download`),
  );
  ipc.handle('study-start', (_event, timezone: string) =>
    request('/start', 'POST', { timezone }),
  );
  ipc.handle(
    'study-complete',
    async (_event, day: number, userId: string, rawReflection: unknown) => {
      const validDay = dayNumber(day);
      if (typeof userId !== 'string' || !userId.trim())
        throw new Error('Username is required.');
      const reflection = validReflection(rawReflection);
      const userFolder = userId
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 100);
      const reflectionFolder = path.join(
        app.getPath('userData'),
        'training-reflections',
        userFolder,
      );
      await fs.mkdir(reflectionFolder, { recursive: true });
      await fs.writeFile(
        path.join(reflectionFolder, `day-${validDay}.json`),
        `${JSON.stringify(
          {
            day: validDay,
            user_id: userId.trim(),
            submitted_at: new Date().toISOString(),
            answers: reflection,
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      return request(`/days/${validDay}/complete`, 'POST', {
        completed: true,
        reflection,
      });
    },
  );
  ipc.handle('study-submit-deliverable', async (_event, day: unknown) => {
    const validDay = dayNumber(day);
    const selected = await dialog.showOpenDialog({
      title: 'Choose your finished work',
      buttonLabel: 'Submit files',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Your work',
          extensions: ['pdf', 'docx', 'xlsx', 'csv', 'txt', 'md'],
        },
      ],
    });
    if (selected.canceled || !selected.filePaths.length)
      return { canceled: true };
    if (selected.filePaths.length > MAX_DELIVERABLE_FILES)
      throw new Error(`Choose up to ${MAX_DELIVERABLE_FILES} files.`);
    const sizes = await Promise.all(
      selected.filePaths.map(async (file) => (await fs.stat(file)).size),
    );
    if (sizes.reduce((total, size) => total + size, 0) > MAX_DELIVERABLE_BYTES)
      throw new Error('Your files must total 20 MiB or less.');
    const files = await Promise.all(
      selected.filePaths.map(async (file) => ({
        filename: path.basename(file),
        data: (await fs.readFile(file)).toString('base64'),
      })),
    );
    return request(`/days/${validDay}/submission`, 'POST', { files }, 120000);
  });
  const gradeTask = (taskId: unknown) => {
    if (typeof taskId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(taskId))
      throw new Error('Invalid task.');
    return taskId;
  };
  const attemptQuery = (attemptId: unknown) => {
    if (attemptId === undefined) return '';
    if (typeof attemptId !== 'string' || !/^[a-f0-9]{32}$/.test(attemptId))
      throw new Error('Invalid submission attempt.');
    return `attempt_id=${encodeURIComponent(attemptId)}`;
  };
  ipc.handle('study-grade', (_event, taskId: unknown, attemptId?: unknown) => {
    const query = attemptQuery(attemptId);
    return request(`/grades/${gradeTask(taskId)}${query ? `?${query}` : ''}`);
  });
  ipc.handle('study-submission-attempts', (_event, taskId: unknown) =>
    request(`/grades/${gradeTask(taskId)}/attempts`),
  );
  ipc.handle(
    'study-grade-report',
    (_event, taskId: unknown, message: unknown) => {
      if (typeof message !== 'string' || !message.trim())
        throw new Error('Describe the problem before sending.');
      return request(`/grades/${gradeTask(taskId)}/report`, 'POST', {
        message: message.trim().slice(0, 2000),
      });
    },
  );
  ipc.handle('study-admin-users', (_event, after = '') =>
    request(`/admin/users?after=${encodeURIComponent(after)}`),
  );
  ipc.handle('study-admin-role', (_event, id: string, admin: boolean) =>
    request(`${userPath(id)}/role`, 'PATCH', { admin }),
  );
  ipc.handle('study-admin-tutoring', (_event, id: string, disabled: boolean) =>
    request(`${userPath(id)}/tutoring`, 'PATCH', { disabled }),
  );
  const saveDownload = async (
    route: string,
    title: string,
    maxBase64Bytes = 28 * 1024 * 1024,
  ) => {
    const file = await request(route);
    if (
      typeof file.filename !== 'string' ||
      path.basename(file.filename) !== file.filename ||
      /[\\\\]/.test(file.filename) ||
      file.filename.includes('\0') ||
      typeof file.data !== 'string' ||
      file.data.length > maxBase64Bytes
    )
      throw new Error('Invalid training file.');
    const destination = await dialog.showSaveDialog({
      title,
      defaultPath: file.filename,
    });
    if (destination.canceled || !destination.filePath)
      return { canceled: true };
    await fs.writeFile(destination.filePath, Buffer.from(file.data, 'base64'));
    return { success: true };
  };
  ipc.handle('study-download', async (_event, day: number) =>
    saveDownload(`/days/${dayNumber(day)}/download`, 'Save training task'),
  );
  ipc.handle(
    'study-download-submission',
    async (_event, taskId: unknown, filename: unknown, attemptId?: unknown) => {
      if (
        typeof taskId !== 'string' ||
        !/^(day-[1-7]|pre-assessment|post-assessment)$/.test(taskId)
      )
        throw new Error('Invalid submission.');
      if (
        typeof filename !== 'string' ||
        !filename ||
        path.basename(filename) !== filename ||
        /[\\\0]/.test(filename)
      )
        throw new Error('Invalid submitted filename.');
      const query = attemptQuery(attemptId);
      return saveDownload(
        `/submissions/${taskId}/download?filename=${encodeURIComponent(filename)}${query ? `&${query}` : ''}`,
        'Save submitted file',
        90 * 1024 * 1024,
      );
    },
  );
  ipc.handle('study-upload', async (_event, day: number, title: string) => {
    dayNumber(day);
    const me = (await request('/me')) as unknown as StudyState;
    if (me.role === 'participant')
      throw new Error('Administrator access required.');
    const selected = await dialog.showOpenDialog({
      title: 'Select training material (up to 20 MiB)',
      properties: ['openFile'],
      filters: [{ name: 'Training material', extensions: ['pdf', 'zip'] }],
    });
    if (selected.canceled || !selected.filePaths[0]) return { canceled: true };
    const file = selected.filePaths[0];
    if ((await fs.stat(file)).size > 20 * 1024 * 1024)
      throw new Error('File exceeds 20 MiB.');
    return request(`/admin/materials/${day}`, 'POST', {
      title,
      filename: path.basename(file),
      data: (await fs.readFile(file)).toString('base64'),
    });
  });
  let assessmentGeneration = 0;
  const activeAssessments = new Set<string>();
  const refreshExecution = new Map<string, () => Promise<unknown>>();
  (['pre-assessment', 'post-assessment'] as const).forEach((assessment) => {
    let selectedOutcomePath: string | null = null;
    const recorder =
      assessment === 'post-assessment'
        ? activityRecorder
        : createPostAssessmentActivityRecorder(assessment);
    let revision = 0;
    const setActive = (active: boolean) => {
      revision += 1;
      if (active) activeAssessments.add(assessment);
      else activeAssessments.delete(assessment);
      onPostAssessmentActiveChange(activeAssessments.size > 0);
    };
    ipc.handle(
      `${assessment}-retake`,
      (_event, section: string, completedAt: string) =>
        request(
          `/${assessment}/retake/${encodeURIComponent(section)}`,
          'POST',
          {
            completed_at: completedAt,
          },
        ),
    );
    ipc.handle(`study-upload-${assessment}-toolkit`, async () => {
      const me = (await request('/me')) as unknown as StudyState;
      if (me.role === 'participant')
        throw new Error('Administrator access required.');
      const selected = await dialog.showOpenDialog({
        title: `Select ${assessment} toolkit ZIP (up to 20 MiB)`,
        properties: ['openFile'],
        filters: [{ name: 'Post-assessment toolkit', extensions: ['zip'] }],
      });
      if (selected.canceled || !selected.filePaths[0])
        return { canceled: true };
      const file = selected.filePaths[0];
      if (path.extname(file).toLowerCase() !== '.zip')
        throw new Error('Post-assessment toolkit must be a ZIP file.');
      if ((await fs.stat(file)).size > 20 * 1024 * 1024)
        throw new Error('File exceeds 20 MiB.');
      return request(
        `/admin/${assessment}/toolkit`,
        'POST',
        {
          filename: path.basename(file),
          data: (await fs.readFile(file)).toString('base64'),
        },
        60000,
      );
    });
    const loadExecution = async () => {
      const generation = assessmentGeneration;
      const version = revision;
      const state = (await request(`/${assessment}`)) as {
        complete?: unknown;
        execution_started_at?: unknown;
        sections?: { execution?: unknown };
      };
      if (generation === assessmentGeneration && version === revision) {
        setActive(Boolean(state.execution_started_at && !state.sections?.execution && !state.complete));
      }
      return state;
    };
    refreshExecution.set(assessment, loadExecution);
    ipc.handle(
      assessment === 'pre-assessment' ? 'pre-assessment-execution-state' : 'post-assessment-state',
      loadExecution,
    );
    ipc.handle(
      `${assessment}-submit-self-efficacy`,
      (_event, answers: SelfEfficacyAnswers) =>
        request(`/${assessment}/self-efficacy`, 'POST', {
          responses: answers,
        }),
    );
    ipc.handle(
      `${assessment}-submit-ai-literacy`,
      (_event, answers: AiLiteracyAnswers) =>
        request(`/${assessment}/ai-literacy`, 'POST', { responses: answers }),
    );
    ipc.handle(`${assessment}-start-execution`, async () => {
      const generation = assessmentGeneration;
      const result = (await request(
        `/${assessment}/execution/start`,
        'POST',
      )) as { execution_started_at?: unknown };
      if (typeof result.execution_started_at !== 'string')
        throw new Error('The study server did not return the task start time.');
      selectedOutcomePath = null;
      if (generation !== assessmentGeneration) throw Error('Account changed.');
      setActive(true);
      await recorder.begin(result.execution_started_at);
      return result;
    });
    ipc.handle(`${assessment}-recorder-state`, (_event, startedAt: unknown) =>
      recorder.restore(typeof startedAt === 'string' ? startedAt : null),
    );
    ipc.handle(`${assessment}-recorder-start`, async () => {
      const generation = assessmentGeneration;
      const state = (await request(`/${assessment}`)) as {
        execution_started_at?: unknown;
        sections?: { execution?: unknown };
      };
      if (state.sections?.execution)
        throw new Error('The execution task has already been submitted.');
      if (typeof state.execution_started_at !== 'string')
        throw new Error('Start the execution task first.');
      if (generation !== assessmentGeneration) throw Error('Account changed.');
      setActive(true);
      return recorder.begin(state.execution_started_at);
    });
    ipc.handle(`${assessment}-recorder-pause`, () => recorder.pause());
    ipc.handle(`${assessment}-recorder-resume`, () => recorder.resume());
    ipc.handle(`${assessment}-recorder-captures`, () => recorder.captures());
    ipc.handle(
      `${assessment}-recorder-remove-capture`,
      (_event, captureId: unknown) => {
        if (typeof captureId !== 'string' || !captureId)
          throw new Error('Invalid task capture.');
        return recorder.removeCapture(captureId);
      },
    );
    ipc.handle(`${assessment}-download-toolkit`, () =>
      saveDownload(
        `/${assessment}/toolkit/download`,
        `Save ${assessment} toolkit`,
      ),
    );
    ipc.handle(
      `${assessment}-submit-execution`,
      async (_event, rawQuestionnaire: unknown) => {
        const questionnaire = validQuestionnaire(rawQuestionnaire);
        if (!selectedOutcomePath)
          throw new Error('Choose your completed answer sheet as a PDF.');
        let automaticLog:
          | Awaited<ReturnType<StudyActivityRecorder['buildAutomaticLog']>>
          | undefined;
        let recordingTooLarge = false;
        try {
          automaticLog = await recorder.buildAutomaticLog();
        } catch (error) {
          if (!(error instanceof ActivityLogTooLargeError)) throw error;
          recordingTooLarge = true;
        }
        if (!automaticLog && !recordingTooLarge)
          throw new Error(
            'Task activity recording is required before submitting. Start or resume recording and try again.',
          );
        const outcomeSize = await fs.stat(selectedOutcomePath);
        if (
          outcomeSize.size < 1 ||
          outcomeSize.size > MAX_POST_ASSESSMENT_FILE_BYTES
        )
          throw new Error(
            'Each submission file must be between 1 byte and 64 MiB.',
          );
        const outcomeData = await fs.readFile(selectedOutcomePath);
        const body = {
          questionnaire: {
            decision: questionnaire.decision,
            reasoning: questionnaire.reasoning,
            ai_use: questionnaire.aiUse,
            alternatives: questionnaire.alternatives,
            challenge: questionnaire.challenge,
            ownership: questionnaire.ownership,
          },
          outcome: {
            filename: path.basename(selectedOutcomePath),
            data: outcomeData.toString('base64'),
          },
          interaction_logs: [] as { filename: string; data: string }[],
        };
        const bodyBytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
        if (bodyBytes > MAX_EXECUTION_REQUEST_BYTES)
          throw new Error(
            'The answer sheet is too large to upload. Save a smaller PDF and try again.',
          );
        if (automaticLog) {
          // Check the encoded request size before encoding or uploading the log.
          const logFile = { filename: automaticLog.filename, data: '' };
          const logBytes =
            Buffer.byteLength(JSON.stringify(logFile), 'utf8') +
            4 * Math.ceil(automaticLog.data.length / 3);
          if (
            bodyBytes + logBytes <= MAX_EXECUTION_REQUEST_BYTES &&
            outcomeData.length + automaticLog.data.length <=
              MAX_POST_ASSESSMENT_TOTAL_BYTES
          ) {
            body.interaction_logs.push({
              ...logFile,
              data: automaticLog.data.toString('base64'),
            });
          } else recordingTooLarge = true;
        }
        if (recordingTooLarge)
          log.info(
            `[${assessment}] Omitting oversized activity recording; submitting answer sheet and questionnaire.`,
          );
        const generation = assessmentGeneration;
        const result = await request(
          `/${assessment}/execution`,
          'POST',
          body,
          300000,
        );
        if (generation !== assessmentGeneration) throw Error('Account changed.');
        setActive(false);
        selectedOutcomePath = null;
        try {
          await recorder.completeAndDelete();
        } catch (error) {
          log.warn(
            `[Post-assessment] Submission succeeded but local recording cleanup failed: ${String(error)}`,
          );
        }
        return result;
      },
    );
    ipc.handle(
      `${assessment}-select-execution-files`,
      async (_event, kind: unknown) => {
        if (kind !== 'outcome')
          throw new Error(`Unknown ${assessment} file type.`);
        const selected = await dialog.showOpenDialog({
          title: 'Select completed answer sheet PDF',
          buttonLabel: 'Use answer sheet',
          properties: ['openFile'],
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (selected.canceled || selected.filePaths.length === 0)
          return { canceled: true };
        if (path.extname(selected.filePaths[0]).toLowerCase() !== '.pdf')
          throw new Error('Choose your completed answer sheet as a PDF.');
        [selectedOutcomePath] = selected.filePaths;
        return {
          success: true,
          filenames: [path.basename(selectedOutcomePath)],
        };
      },
    );
  });
  return {
    reset() {
      assessmentGeneration += 1;
      activeAssessments.clear();
      onPostAssessmentActiveChange(false);
    },
    async restore(policy: StudyState) {
      // Only restore potentially active executions. A pending questionnaire
      // or an unlocked assessment alone must not block proactive help.
      const checks = [];
      if (!policy.pre_assessments_complete) checks.push(refreshExecution.get('pre-assessment')!());
      if (policy.post_assessment_unlocked && !policy.post_assessment_complete)
        checks.push(refreshExecution.get('post-assessment')!());
      await Promise.allSettled(checks);
    },
  };
}
