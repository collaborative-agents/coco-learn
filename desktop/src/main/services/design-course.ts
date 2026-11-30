import { dialog, type IpcMain } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import { canOpenDesignDay } from '../../shared/design-course';
import validReflection from './valid-reflection';
import { createHash, randomUUID } from 'crypto';
import { openAsBlob } from 'node:fs';
import type { CocoGatewayClient } from './gateway-client';

const fileTypes: Record<number, string[]> = {
  1: ['png', 'jpg', 'jpeg', 'webp'],
  3: ['png', 'jpg', 'jpeg', 'webp'],
  6: ['mp4', 'mov'],
  7: ['mp4'],
};
const digest = (s: string) => createHash('sha256').update(s).digest('hex');

export default function registerDesignCourse(
  ipc: Pick<IpcMain, 'handle'>,
  root: () => string,
  user: () => string | null,
  canSkipPrerequisites: () => boolean,
  gateway: () => Pick<
    CocoGatewayClient,
    'requestJson' | 'submitDesignWork'
  > | null,
) {
  function folder() {
    const id = user();
    if (!id) throw new Error('Sign in to join your workshop.');
    return path.join(root(), 'design-workshops', digest(id));
  }
  function client(dir: string) {
    if (folder() !== dir)
      throw new Error('Your account changed. Open your workshop again.');
    const connection = gateway();
    if (!connection)
      throw new Error('Connect to the training server to submit your work.');
    return connection;
  }
  async function progress(dir: string, knownCompleted?: number[]) {
    const entries: string[] = await fs
      .readdir(dir)
      .catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return [];
        throw e;
      });
    const days = [1, 2, 3, 4, 5, 6, 7];
    const enrolled = entries.includes('joined');
    const generalSelected = entries.includes('general');
    let completed =
      knownCompleted ?? days.filter((day) => entries.includes('Day ' + day));
    let syncFailed = false;
    if (enrolled && !generalSelected && !knownCompleted) {
      try {
        const result = await client(dir).requestJson(
          '/api/study/design/progress',
          'GET',
        );
        const remote = result.completed;
        if (
          !Array.isArray(remote) ||
          !remote.every((day) => days.includes(day))
        )
          throw new Error('Invalid workshop progress.');
        completed = days.filter((day) => remote.includes(day));
      } catch {
        syncFailed = true;
      }
      if (folder() !== dir)
        throw new Error('Your account changed. Open your workshop again.');
    }
    const pending = days.filter(
      (day) => !completed.includes(day) && entries.includes('Pending ' + day),
    );
    const retryUploads: number[] = [];
    for (const day of pending.filter((n) => n >= 6)) {
      const files = await fs.readdir(path.join(dir, 'Pending ' + day));
      if (!files.includes('Submitted')) retryUploads.push(day);
    }
    return {
      ...(retryUploads.length ? { retryUploads } : {}),
      ...(syncFailed ? { syncFailed } : {}),
      ...(pending.length ? { pending } : {}),
      ...(generalSelected ? { generalSelected: true } : {}),
      enrolled,
      completed,
    };
  }
  ipc.handle('design-course-state', () => progress(folder()));
  ipc.handle('design-course-join', async (_, code: unknown) => {
    const dir = folder();
    if (typeof code === 'string' && code.trim().toUpperCase() === 'GENERAL') {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'general'), '');
      return progress(dir);
    }
    const expected =
      process.env.COCO_DESIGN_TRAINING_CODE?.trim().toUpperCase();
    if (
      typeof code !== 'string' ||
      digest(code.trim().toUpperCase()) !==
        (expected
          ? digest(expected)
          : '195059f59e3a4fecf56356af11d1c104b0e4592ad5c26f79f58844c57fb7984c')
    ) {
      throw new Error(
        'Code not recognized. Check the code from your facilitator.',
      );
    }
    await fs.mkdir(dir, { recursive: true });
    await client(dir).requestJson('/api/study/design/start', 'POST');
    await fs.writeFile(path.join(dir, 'joined'), '');
    await fs.rm(path.join(dir, 'general'), { force: true });
    return progress(dir);
  });
  const saving = new Set<string>();
  function handleDay(
    channel: string,
    action: (
      dir: string,
      day: number,
      input: unknown,
      state: Awaited<ReturnType<typeof progress>>,
    ) => Promise<Awaited<ReturnType<typeof progress>>>,
  ) {
    ipc.handle(channel, async (_, day: number, input: unknown) => {
      const dir = folder();
      if (!Number.isInteger(day) || day < 1 || day > 7)
        throw new Error('Invalid workshop day.');
      const key = path.join(dir, String(day));
      if (saving.has(key))
        throw new Error('Your work is still saving. Try again in a moment.');
      saving.add(key);
      try {
        const state = await progress(dir);
        if (!state.enrolled || state.generalSelected)
          throw new Error('Open your design workshop first.');
        if (state.syncFailed)
          throw new Error(
            'Couldn’t sync your workshop progress. Check your connection and try again.',
          );
        if (!canOpenDesignDay(day, state.completed, canSkipPrerequisites()))
          throw new Error(
            'Finish the earlier days and their reflections first.',
          );
        return await action(dir, day, input, state);
      } finally {
        saving.delete(key);
      }
    });
  }
  async function submitWork(dir: string, day: number, pending: string) {
    const receipt = path.join(pending, 'Submission.id');
    let id: string;
    try {
      id = await fs.readFile(receipt, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      id = randomUUID();
      await fs.writeFile(receipt, id);
    }
    const files = await fs.readdir(pending);
    if (!files.includes('Submitted')) {
      const filename = files.find((name) =>
        fileTypes[day]?.includes(path.extname(name).slice(1).toLowerCase()),
      );
      if (fileTypes[day] && !filename)
        throw new Error('Your workshop file is missing.');
      const media = filename
        ? await openAsBlob(path.join(pending, filename))
        : undefined;
      await client(dir).submitDesignWork(day, id, filename ?? '', media);
      await fs.writeFile(path.join(pending, 'Submitted'), '');
    }
    return id;
  }
  handleDay('design-course-reflect', async (dir, day, answers, state) => {
    if (state.completed.includes(day)) return state;
    if (!state.pending?.includes(day))
      throw new Error('Finish the task before starting your reflection.');
    const reflection = validReflection(answers);
    const source = path.join(dir, 'Pending ' + day);
    await fs.writeFile(
      path.join(source, 'Reflection.json'),
      JSON.stringify(
        { day, submitted_at: new Date().toISOString(), answers: reflection },
        null,
        2,
      ),
    );
    const description =
      day === 7
        ? await fs.readFile(path.join(source, 'Film description.txt'), 'utf8')
        : '';
    const submission = await submitWork(dir, day, source);
    await client(dir).requestJson(
      `/api/study/design/days/${day}/complete`,
      'POST',
      {
        submission,
        reflection,
        description,
      },
    );
    await fs.rename(source, path.join(dir, 'Day ' + day));
    return progress(
      dir,
      [...state.completed, day].sort((a, b) => a - b),
    );
  });
  handleDay('design-course-finish', async (dir, day, description, state) => {
    if (state.completed.includes(day)) return state;
    if (state.pending?.includes(day)) {
      await submitWork(dir, day, path.join(dir, 'Pending ' + day));
      return progress(dir, state.completed);
    }
    if (day === 7 && (typeof description !== 'string' || !description.trim()))
      throw new Error('Add your title and description first.');
    if (day === 7 && String(description).trim().length > 20000)
      throw new Error('Keep the film description under 20,000 characters.');
    const dest = path.join(dir, 'Pending ' + day);
    let file: string | undefined;
    if (fileTypes[day]) {
      const choice = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [
          { name: day < 4 ? 'Image' : 'Video', extensions: fileTypes[day] },
        ],
      });
      if (choice.canceled || !choice.filePaths[0]) return state;
      [file] = choice.filePaths;
      const { size } = await fs.stat(file);
      if (day >= 6 && size > 512_000_000)
        throw new Error(
          `Your video is ${(size / 1_000_000).toFixed(2)} MB (${size.toLocaleString()} bytes). Export a smaller copy of 512 MB or less.`,
        );
      if (!size) throw new Error('Choose a non-empty file.');
      if (day < 6 && size > 256 * 1024 * 1024)
        throw new Error('Choose a non-empty file of 256 MiB or less.');
      if (!fileTypes[day].includes(path.extname(file).slice(1).toLowerCase()))
        throw new Error('Choose a supported file type.');
    }
    if (folder() !== dir)
      throw new Error('Your account changed. Open your workshop again.');
    const staging = await fs.mkdtemp(path.join(dir, '.saving-'));
    try {
      if (file)
        await fs.copyFile(file, path.join(staging, path.basename(file)));
      if (day === 7)
        await fs.writeFile(
          path.join(staging, 'Film description.txt'),
          String(description).trim(),
        );
      await fs.rename(staging, dest);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
    await submitWork(dir, day, path.join(dir, 'Pending ' + day));
    return progress(dir, state.completed);
  });
}
