export const DEFAULT_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+Space';

export interface CaptureShortcutState {
  accelerator: string;
  registered: boolean;
  tested: boolean;
  error?: string;
}

const MODIFIERS = [
  'CommandOrControl',
  'Command',
  'Control',
  'Alt',
  'Shift',
  'Super',
];
const KEY =
  /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Return|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/;

export function normalizeCaptureShortcut(value: unknown): string {
  if (typeof value !== 'string' || value.length > 100)
    throw new Error(
      'Choose a keyboard shortcut with Ctrl, Command, Alt or the Windows key.',
    );
  const parts = value.split('+');
  const key = parts.pop() ?? '';
  if (
    !KEY.test(key) ||
    !parts.length ||
    parts.some((part) => !MODIFIERS.includes(part)) ||
    new Set(parts).size !== parts.length ||
    !parts.some((part) => part !== 'Shift') ||
    (parts.includes('CommandOrControl') &&
      (parts.includes('Command') || parts.includes('Control')))
  )
    throw new Error(
      'Use Ctrl, Command, Alt or the Windows key plus a letter, number, Space or navigation key.',
    );
  return [
    ...MODIFIERS.filter((modifier) => parts.includes(modifier)),
    key,
  ].join('+');
}

export function captureShortcutLabel(value: string, mac: boolean): string {
  return value
    .split('+')
    .map(
      (part) =>
        ({
          CommandOrControl: mac ? 'Cmd' : 'Ctrl',
          Command: 'Cmd',
          Control: 'Ctrl',
          Alt: mac ? 'Option' : 'Alt',
          Super: mac ? 'Cmd' : 'Win',
          Return: 'Enter',
          Up: '↑',
          Down: '↓',
          Left: '←',
          Right: '→',
        })[part] ?? part,
    )
    .join(' + ');
}

export function captureShortcutFromKey(
  event: {
    key: string;
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  },
  mac: boolean,
): string | null {
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return null;
  let key =
    {
      ' ': 'Space',
      Enter: 'Return',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
    }[event.key] ?? event.key;
  if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
  else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
  return normalizeCaptureShortcut(
    [
      ...(event.metaKey ? [mac ? 'Command' : 'Super'] : []),
      ...(event.ctrlKey ? ['Control'] : []),
      ...(event.altKey ? ['Alt'] : []),
      ...(event.shiftKey ? ['Shift'] : []),
      key,
    ].join('+'),
  );
}
