import fs from 'fs';
import os from 'os';
import path from 'path';
import CaptureShortcut from './capture-shortcut';
import {
  DEFAULT_CAPTURE_SHORTCUT,
  captureShortcutFromKey,
  normalizeCaptureShortcut,
} from '../shared/capture-shortcut';

let directory: string;
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-shortcut-'));
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(directory, { recursive: true, force: true });
});

function setup() {
  const keys = new Map<string, () => void>();
  const shortcuts = {
    register: jest.fn((key: string, callback: () => void) => {
      if (keys.has(key)) return false;
      keys.set(key, callback);
      return true;
    }),
    unregister: jest.fn((key: string) => {
      keys.delete(key);
    }),
  };
  const activate = jest.fn();
  const filename = path.join(directory, 'capture-shortcut.json');
  const controller = new CaptureShortcut(filename, shortcuts, activate, false);
  controller.start();
  return { keys, shortcuts, activate, filename, controller };
}

it('persists a replacement, releases the previous shortcut and restores it on restart', () => {
  const { controller, keys, filename, activate } = setup();
  expect(controller.get().accelerator).toBe(DEFAULT_CAPTURE_SHORTCUT);
  controller.confirmTest();
  expect(controller.save('Control+Alt+K')).toEqual({
    accelerator: 'Control+Alt+K',
    registered: true,
    tested: false,
  });
  expect(keys.has(DEFAULT_CAPTURE_SHORTCUT)).toBe(false);
  keys.get('Control+Alt+K')?.();
  expect(activate).toHaveBeenCalledTimes(1);
  const register = jest.fn(() => true);
  new CaptureShortcut(
    filename,
    { register, unregister: jest.fn() },
    jest.fn(),
    false,
  ).start();
  expect(register).toHaveBeenCalledWith('Control+Alt+K', expect.any(Function));
});

it('preserves the working binding and proof of practice when another app owns the new one', () => {
  const { controller, keys, filename } = setup();
  controller.confirmTest();
  keys.set('Control+Alt+K', () => {});
  expect(() => controller.save('Control+Alt+K')).toThrow('unavailable');
  expect(keys.has(DEFAULT_CAPTURE_SHORTCUT)).toBe(true);
  expect(controller.get().tested).toBe(true);
  expect(fs.existsSync(filename)).toBe(false);
});

it('rolls back registration if saving fails', () => {
  const { controller, keys } = setup();
  jest.spyOn(fs, 'renameSync').mockImplementation(() => {
    throw new Error('disk full');
  });
  expect(() => controller.save('Control+Alt+K')).toThrow(
    'previous shortcut is unchanged',
  );
  expect(keys.has(DEFAULT_CAPTURE_SHORTCUT)).toBe(true);
  expect(keys.has('Control+Alt+K')).toBe(false);
});

it('treats the platform-specific spelling of the current default as unchanged', () => {
  const { controller, shortcuts } = setup();
  controller.confirmTest();
  expect(controller.save('Control+Shift+Space').tested).toBe(true);
  expect(shortcuts.register).toHaveBeenCalledTimes(1);
});

it('reports a startup conflict without claiming the shortcut works', () => {
  const controller = new CaptureShortcut(
    path.join(directory, 'missing.json'),
    { register: () => false, unregister: jest.fn() },
    jest.fn(),
    false,
  );
  expect(controller.start()).toMatchObject({
    registered: false,
    tested: false,
    error: expect.stringContaining('unavailable'),
  });
});

it.each(['Control+Shift+I', 'CommandOrControl+Shift+H'])(
  'rejects Coco’s reserved binding %s',
  (value) => {
    const { controller } = setup();
    expect(() => controller.save(value)).toThrow('Coco already uses');
  },
);

it.each([
  'K',
  'Shift+K',
  'Control+Control+K',
  'Control+?',
  'CommandOrControl+Control+K',
  null,
])('rejects invalid combinations %s', (value) => {
  expect(() => normalizeCaptureShortcut(value)).toThrow();
});

it('records physical letter keys on non-Latin layouts and distinguishes Mac Command from Control', () => {
  const event = {
    key: 'л',
    code: 'KeyK',
    ctrlKey: true,
    altKey: true,
    metaKey: false,
    shiftKey: false,
  };
  expect(captureShortcutFromKey(event, false)).toBe('Control+Alt+K');
  expect(
    captureShortcutFromKey({ ...event, ctrlKey: false, metaKey: true }, true),
  ).toBe('Command+Alt+K');
  expect(
    captureShortcutFromKey(
      { ...event, key: 'Control', code: 'ControlLeft' },
      false,
    ),
  ).toBeNull();
});
