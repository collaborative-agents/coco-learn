import { createHash, randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { CocoGatewayClient } from './services/gateway-client';

export type ResetMode = 'replay' | 'delete-progress';

type ResetContext = {
  currentAdmin: () => string | null;
  busy: () => boolean;
  gateway: Pick<CocoGatewayClient, 'requestJson'>;
  confirm: (mode: ResetMode, user: string) => Promise<boolean>;
  clearCaches: () => Promise<void>;
  root: string;
  finish: (warning?: string) => void;
};

// Never derive a path from a renderer argument or a saved workspace location.
function planReset(root: string, user: string, mode: ResetMode) {
  const encoded = encodeURIComponent(user);
  const studyId = user.trim().toLowerCase();
  if (!user.trim() || /^\.+$/.test(encoded)) throw Error('Invalid account.');
  const remove = new Set<string>();
  const sessions = new Set<string>();
  const local = (...parts: string[]) => {
    let target = root;
    for (const part of parts) {
      if (
        !part ||
        path.basename(part) !== part ||
        part === '.' ||
        part === '..'
      )
        throw Error('Invalid reset path.');
      target = path.join(target, part);
      if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error('Unexpected link in Coco data. No reset was started.');
    }
    return target;
  };
  const read = (file: string) =>
    fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const remember = (id: unknown) => {
    if (typeof id === 'string' && id) sessions.add(id);
  };
  const profile = local('coco-profile.json');
  if (read(profile)?.participantId === user) remove.add(profile);
  for (const prefix of ['learning-introduction', 'getting-started', 'product-tour']) {
    const name = `${prefix}-${encoded}.json`;
    remove.add(local(name));
    remove.add(local(`${name}.tmp`));
  }
  const runner = local('runner-tutorial', encoded);
  const game = read(local('runner-tutorial', encoded, 'state.json'));
  if (game && game.user !== user)
    throw Error('Game belongs to a different account.');
  remember(game?.sessionId);
  remove.add(runner);
  if (mode === 'delete-progress') {
    const digest = createHash('sha256').update(user).digest('hex');
    for (const folder of [
      'agent101-tracking',
      'tool-chapter',
      'context-chapter',
      'token-chapter',
      'model-chapter',
    ]) {
      const file = local(folder, `${digest}.json`);
      const state = read(file);
      remember(state?.session?.sessionId);
      if (Array.isArray(state?.sessions)) state.sessions.forEach(remember);
      remove.add(file);
      remove.add(local(folder, `${digest}.json.tmp`));
    }
    remember(
      read(local('workflow-chapter', digest, 'state.json'))?.session?.sessionId,
    );
    for (const folder of ['workflow-chapter', 'design-workshops'])
      remove.add(local(folder, digest));
    for (const folder of [
      'tool-training-sessions',
      'context-training-sessions',
    ]) {
      const directory = local(folder);
      if (!fs.existsSync(directory)) continue;
      for (const name of fs.readdirSync(directory)) {
        if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
        const file = local(folder, name);
        if (read(file)?.user !== user) continue;
        remember(name.slice(0, -5));
        remove.add(file);
      }
    }
    const folder = studyId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
    for (let day = 1; day <= 7; day += 1) {
      const reflection = local(
        'training-reflections',
        folder,
        `day-${day}.json`,
      );
      if (read(reflection)?.user_id !== studyId) continue;
      remove.add(reflection);
      for (const ext of ['png', 'jpg', 'jpeg', 'webp'])
        remove.add(local('training-screenshots', folder, `day-${day}.${ext}`));
    }
  }

  // Some older stores contain multiple accounts. Only remove attributable rows.
  const updates: Array<() => void> = [];
  const replace = (file: string, contents: () => string) =>
    updates.push(() => {
      const tmp = `${file}.${randomUUID()}.tmp`;
      fs.writeFileSync(tmp, contents(), { flag: 'wx', mode: 0o600 });
      fs.renameSync(tmp, file);
    });
  if (mode === 'delete-progress') {
    const assessments = local('pre-assessments.json');
    const data = read(assessments);
    if (data?.users && Object.hasOwn(data.users, user)) {
      delete data.users[user];
      replace(assessments, () => JSON.stringify(data));
    }
    const recaps = local('learning-recaps.json');
    const items = read(recaps);
    if (Array.isArray(items)) {
      const kept = items.filter((item) => {
        if (item.userId !== user) return true;
        remember(item.sessionId);
        return false;
      });
      replace(recaps, () => JSON.stringify(kept));
    }
    const events = local('session-events.jsonl');
    if (fs.existsSync(events)) {
      const kept = fs
        .readFileSync(events, 'utf8')
        .split('\n')
        .filter((line) => {
          if (!line) return false;
          try {
            const event = JSON.parse(line);
            if (event.user_id !== user) return true;
            remember(event.session_id);
            return false;
          } catch {
            return true;
          }
        });
      replace(events, () => (kept.length ? kept.join('\n') + '\n' : ''));
    }
    const chats = local('chat-conversations.json');
    const conversations = read(chats);
    if (Array.isArray(conversations))
      replace(chats, () =>
        JSON.stringify(conversations.filter((c) => !sessions.has(c.sessionId))),
      );
  }

  return (cloudSessions: string[]) => {
    cloudSessions.forEach(remember);
    for (const update of updates) update();
    for (const target of remove)
      fs.rmSync(target, { force: true, recursive: true });
  };
}

export async function resetAdmin(mode: unknown, context: ResetContext) {
  const user = context.currentAdmin();
  if (!user || (mode !== 'replay' && mode !== 'delete-progress'))
    throw Error(
      'Only an administrator in admin mode can reset their own account.',
    );
  const ensureReady = () => {
    if (context.currentAdmin() !== user)
      throw Error('The signed-in account or mode changed.');
    if (context.busy())
      throw Error('Wait for the current task to finish before resetting.');
  };
  ensureReady();
  if (!(await context.confirm(mode, user))) return;
  ensureReady();
  const me = await context.gateway.requestJson('/api/study/me', 'GET');
  if (
    me.user_id !== user.trim().toLowerCase() ||
    (me.role !== 'admin' && me.role !== 'super_admin')
  )
    throw Error('Could not verify this admin account.');
  ensureReady();
  // Check the local stores before any destructive request. Read them again after network I/O.
  planReset(context.root, user, mode);
  await context.clearCaches();
  ensureReady();
  let ids: string[] = [];
  if (mode === 'delete-progress') {
    const result = await context.gateway
      .requestJson(
        '/api/study/admin/reset-my-progress',
        'POST',
        { confirm: 'DELETE MY PROGRESS' },
        60000,
      )
      .catch((error) => {
        if (error?.status === 404)
          throw Error(
            'This Gateway does not support deleting progress yet. Local progress was kept.',
          );
        throw error;
      });
    if (
      result.success !== true ||
      result.user_id !== me.user_id ||
      !Array.isArray(result.session_ids) ||
      !result.session_ids.every((id) => typeof id === 'string')
    )
      throw Error('Cloud reset was not confirmed. Local progress was kept.');
    ids = result.session_ids;
  }
  ensureReady();
  let warning: string | undefined;
  try {
    const result = await context.gateway.requestJson(
      '/api/auth/logout',
      'POST',
    );
    if (result.success !== true) throw Error('Unconfirmed logout');
  } catch {
    warning =
      'The local reset finished, but Coco could not confirm cloud sign-out. Your previous server session may still be active.';
  }
  // Do not leave a network wait between deleting local progress and relaunch.
  // Otherwise a pending renderer update could repopulate a just-cleared store.
  try {
    ensureReady();
    planReset(context.root, user, mode)(ids);
  } catch {
    warning = [
      warning,
      'Local cleanup was incomplete. Sign back in and retry the reset.',
    ]
      .filter(Boolean)
      .join(' ');
  }
  context.finish(warning);
}
