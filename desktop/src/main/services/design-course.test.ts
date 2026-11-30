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
  const completed: number[] = [];
  let rejectCompletion = false;
  const gateway = {
    requestJson: jest.fn(async (route: string, method: string) => {
      if (method === 'GET') return { completed: [...completed] };
      if (route.endsWith('/complete')) {
        if (rejectCompletion) throw new Error('offline');
        completed.push(Number(route.split('/')[5]));
      }
      return {};
    }),
    submitDesignWork: jest.fn().mockResolvedValue({}),
  };
  registerDesignCourse({ handle: (key, handler) => handlers.set(key, handler) } as Pick<IpcMain, 'handle'>, () => root, () => user, () => adminMode, () => gateway);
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
    await fs.writeFile(movie, '');
    await fs.truncate(movie, 512_000_001);
    (dialog.showOpenDialog as jest.Mock).mockResolvedValue({ canceled: false, filePaths: [movie] });
    await expect(call('finish', 7, 'Title')).rejects.toThrow('Export a smaller copy of 512 MB or less');
    expect((await call('state')).pending).toBeUndefined();
    await fs.writeFile(movie, 'test video bytes');
    (dialog.showOpenDialog as jest.Mock).mockResolvedValue({ canceled: false, filePaths: [movie] });
    gateway.submitDesignWork.mockRejectedValueOnce(new Error('Upload interrupted'));
    await expect(call('finish', 7, 'Morning light. My film description.')).rejects.toThrow('Upload interrupted');
    expect((await call('state')).retryUploads).toEqual([7]);
    await call('finish', 7, 'Morning light. My film description.');
    const [firstUpload, retry] = gateway.submitDesignWork.mock.calls.slice(-2);
    expect(retry[1]).toBe(firstUpload[1]);
    expect(await retry[3].text()).toBe('test video bytes');
    expect((await call('state')).pending).toEqual([7]);
    rejectCompletion = true;
    await expect(call('reflect', 7, answers)).rejects.toThrow('offline');
    expect((await call('state')).pending).toEqual([7]);
    rejectCompletion = false;
    await call('reflect', 7, answers);
    expect(gateway.submitDesignWork).toHaveBeenCalledTimes(3);
    expect(gateway.requestJson).toHaveBeenLastCalledWith('/api/study/design/days/7/complete', 'POST', {
      submission: expect.any(String), reflection: answers, description: 'Morning light. My film description.',
    });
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

it('unlocks Day 2 on a second computer only after Day 1 and its reflection reach the server', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'design-devices-'));
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  let device = 'first';
  let completed: number[] = [];
  const gateway = {
    requestJson: jest.fn(async (route: string) => {
      if (route.endsWith('/progress')) return { completed: [...completed] };
      if (route.endsWith('/1/complete')) completed = [1];
      return {};
    }),
    submitDesignWork: jest.fn().mockResolvedValue({}),
  };
  registerDesignCourse(
    { handle: (key, handler) => handlers.set(key, handler) } as Pick<IpcMain, 'handle'>,
    () => path.join(root, device), () => 'learner', () => false, () => gateway,
  );
  const call = (name: string, ...args: unknown[]) => handlers.get('design-course-' + name)!(null, ...args);
  try {
    await call('join', 'DESIGN');
    const screenshot = path.join(root, 'flower.png');
    await fs.writeFile(screenshot, 'image bytes');
    (dialog.showOpenDialog as jest.Mock).mockResolvedValue({ filePaths: [screenshot] });
    await call('finish', 1);
    device = 'second';
    expect((await call('join', 'DESIGN')).completed).toEqual([]);
    await expect(call('finish', 2)).rejects.toThrow('Finish the earlier days');
    device = 'first';
    await call('reflect', 1, { q1: 1, q2: 2, q3: 3, q4: 4, q5: 5, q6: 'A', q7: 'B', q8: 'C' });
    device = 'second';
    expect((await call('state')).completed).toEqual([1]);
    expect(await call('finish', 2)).toEqual({ enrolled: true, completed: [1], pending: [2] });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
