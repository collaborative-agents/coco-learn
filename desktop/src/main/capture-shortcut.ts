import fs from 'fs';
import {
  DEFAULT_CAPTURE_SHORTCUT,
  normalizeCaptureShortcut,
  type CaptureShortcutState,
} from '../shared/capture-shortcut';

interface Shortcuts {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

/** Register a replacement before releasing the previous, working shortcut. */
export default class CaptureShortcut {
  private state: CaptureShortcutState = {
    accelerator: DEFAULT_CAPTURE_SHORTCUT,
    registered: false,
    tested: false,
  };

  private readonly filename: string;

  private readonly shortcuts: Shortcuts;

  private readonly activate: () => void;

  private readonly mac: boolean;

  constructor(
    filename: string,
    shortcuts: Shortcuts,
    activate: () => void,
    mac: boolean,
  ) {
    this.filename = filename;
    this.shortcuts = shortcuts;
    this.activate = activate;
    this.mac = mac;
  }

  get() {
    return { ...this.state };
  }

  private identity(value: string) {
    return value.replace('CommandOrControl', this.mac ? 'Command' : 'Control');
  }

  start() {
    let accelerator = DEFAULT_CAPTURE_SHORTCUT;
    try {
      accelerator = normalizeCaptureShortcut(
        JSON.parse(fs.readFileSync(this.filename, 'utf8')).accelerator,
      );
    } catch {
      /* Use the default on first launch or invalid settings. */
    }
    this.state.accelerator = accelerator;
    try {
      this.state.registered = this.shortcuts.register(
        accelerator,
        this.activate,
      );
    } catch {
      this.state.registered = false;
    }
    if (!this.state.registered)
      this.state.error =
        'This shortcut is unavailable. Choose another combination.';
    return this.get();
  }

  save(value: unknown) {
    const accelerator = normalizeCaptureShortcut(value);
    const identity = this.identity(accelerator);
    if (
      [
        this.identity('CommandOrControl+Shift+I'),
        this.identity('CommandOrControl+Shift+H'),
      ].includes(identity)
    )
      throw new Error(
        'Coco already uses this shortcut. Choose another combination.',
      );
    if (
      this.state.registered &&
      identity === this.identity(this.state.accelerator)
    )
      return this.get();
    let registered = false;
    try {
      registered = this.shortcuts.register(accelerator, this.activate);
    } catch {
      /* Treat unsupported accelerators like conflicts. */
    }
    if (!registered)
      throw new Error(
        'This shortcut is unavailable or used by another app. Try another combination.',
      );
    try {
      // Atomic replacement avoids leaving a partial preferences file on crash.
      fs.writeFileSync(
        `${this.filename}.tmp`,
        `${JSON.stringify({ accelerator }, null, 2)}\n`,
        'utf8',
      );
      fs.renameSync(`${this.filename}.tmp`, this.filename);
    } catch {
      this.shortcuts.unregister(accelerator);
      throw new Error(
        'Could not save this shortcut. Your previous shortcut is unchanged.',
      );
    }
    if (this.state.registered)
      this.shortcuts.unregister(this.state.accelerator);
    this.state = { accelerator, registered: true, tested: false };
    return this.get();
  }

  confirmTest(success = true) {
    this.state.tested = success && this.state.registered;
    return this.get();
  }
}
