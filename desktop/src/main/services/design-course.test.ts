import type { IpcMain } from 'electron';
import { dialog } from 'electron';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import registerDesignCourse from './design-course';

jest.mock('electron', () => ({ dialog: { showOpenDialog: jest.fn() }, shell: {} }));

it('requires enrollment per account and saves the film and description together', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'design-course-'));
  const previous = process.env.COCO_DESIGN_TRAINING_CODE;
  process.env.COCO_DESIGN_TRAINING_CODE = 'workshop';
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  let user = 'teacher';
  let adminMode = false;
  registerDesignCourse({ handle: (key, handler) => handlers.set(key, handler) } as Pick<IpcMain, 'handle'>, () => root, () => user, () => adminMode);
  const call = (name: string, ...args: unknown[]) => handlers.get('design-course-' + name)!(null, ...args);
  try {
    await expect(call('join', 'wrong')).rejects.toThrow('Code not recognized');
    await expect(call('finish', 2)).rejects.toThrow();
    await call('join', ' Workshop ');
    delete process.env.COCO_DESIGN_TRAINING_CODE;
    await expect(call('join', 'EVERYDAY-7')).rejects.toThrow('Code not recognized');
    await call('join', ' design ');
    await expect(call('finish', 2)).rejects.toThrow('Finish the earlier days');
    adminMode = true;
    const answers = { q1: 3, q2: 4, q3: 5, q4: 1, q5: 2, q6: 'A', q7: 'B', q8: 'C' };
    expect(await call('finish', 2)).toEqual({ enrolled: true, completed: [], pending: [2] });
    await expect(call('reflect', 2, {})).rejects.toThrow('Please answer every reflection question');
    expect(await call('reflect', 2, answers)).toEqual({ enrolled: true, completed: [2] });
    (dialog.showOpenDialog as jest.Mock).mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await call('finish', 7, 'Title')).toEqual({ enrolled: true, completed: [2] });
    const movie = path.join(root, 'film.mp4');
    await fs.writeFile(movie, 'test video bytes');
    (dialog.showOpenDialog as jest.Mock).mockResolvedValue({ canceled: false, filePaths: [movie] });
    await call('finish', 7, 'Morning light. My film description.');
    expect((await call('state')).pending).toEqual([7]);
    await call('reflect', 7, answers);
    const [account] = await fs.readdir(path.join(root, 'design-workshops'));
    const dest = path.join(root, 'design-workshops', account, 'Day 7');
    expect(JSON.parse(await fs.readFile(path.join(dest, 'Reflection.json'), 'utf8')).answers).toEqual(answers);
    expect(await fs.readFile(path.join(dest, 'film.mp4'), 'utf8')).toBe('test video bytes');
    expect(await fs.readFile(path.join(dest, 'Film description.txt'), 'utf8')).toContain('Morning light');
    expect(await call('join', ' General ')).toEqual({ generalSelected: true, enrolled: true, completed: [2, 7] });
    expect((await call('state')).generalSelected).toBe(true);
    expect(await call('join', 'DESIGN')).toEqual({ enrolled: true, completed: [2, 7] });
    user = 'another teacher';
    expect(await call('state')).toEqual({ enrolled: false, completed: [] });
  } finally {
    if (previous === undefined) delete process.env.COCO_DESIGN_TRAINING_CODE;
    else process.env.COCO_DESIGN_TRAINING_CODE = previous;
    await fs.rm(root, { recursive: true, force: true });
  }
});
