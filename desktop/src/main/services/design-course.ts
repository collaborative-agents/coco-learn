import { dialog, type IpcMain } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import { canOpenDesignDay } from '../../shared/design-course';
import validReflection from './valid-reflection';
import { createHash } from 'crypto';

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
) {
  function folder() {
    const id = user();
    if (!id) throw new Error('Sign in to join your workshop.');
    return path.join(root(), 'design-workshops', digest(id));
  }
  async function progress(dir: string) {
    const entries: string[] = await fs
      .readdir(dir)
      .catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return [];
        throw e;
      });
    const days = [1, 2, 3, 4, 5, 6, 7];
    const pending = days.filter((day) => entries.includes('Pending ' + day));
    return {
      ...(pending.length ? { pending } : {}),
      ...(entries.includes('general') ? { generalSelected: true } : {}),
      enrolled: entries.includes('joined'),
      completed: days.filter((n) => entries.includes('Day ' + n)),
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
        if (!canOpenDesignDay(day, state.completed, canSkipPrerequisites()))
          throw new Error('Finish the earlier days and their reflections first.');
        return await action(dir, day, input, state);
      } finally {
        saving.delete(key);
      }
    });
  }
  handleDay('design-course-reflect', async (dir, day, answers, state) => {
    if (state.completed.includes(day)) return state;
    if (!state.pending?.includes(day))
      throw new Error('Finish the task before starting your reflection.');
    const reflection = validReflection(answers);
    const pending = path.join(dir, 'Pending ' + day);
    await fs.writeFile(
      path.join(pending, 'Reflection.json'),
      JSON.stringify(
        {
          day,
          submitted_at: new Date().toISOString(),
          answers: reflection,
        },
        null,
        2,
      ),
    );
    await fs.rename(pending, path.join(dir, 'Day ' + day));
    return progress(dir);
  });
  handleDay('design-course-finish', async (dir, day, description, state) => {
    if (state.completed.includes(day) || state.pending?.includes(day))
      return state;
    if (day === 7 && (typeof description !== 'string' || !description.trim()))
      throw new Error('Add your title and description first.');
    const dest = path.join(dir, 'Pending ' + day);
    let file: string | undefined;
    if (fileTypes[day]) {
      const choice = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [
          { name: day < 4 ? 'Image' : 'Video', extensions: fileTypes[day] },
        ],
      });
      if (choice.canceled || !choice.filePaths[0]) return progress(dir);
      [file] = choice.filePaths;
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
    return progress(dir);
  });
}
