/** @jest-environment node */
import fs from 'fs';
import os from 'os';
import path from 'path';
import WorkspacePermissions from './workspace-permissions';
import PiHarness from './pi-harness';
import { loadPiRuntime } from './pi-runtime-loader';
import type { AgentActivity } from '../../shared/agent-execution';

jest.mock('electron', () => ({
  app: { getPath: () => '/tmp/coco-test', getAppPath: () => path.resolve(__dirname, '../../..') },
}));
jest.mock('./pi-runtime-loader', () => ({ loadPiRuntime: jest.fn() }));
let decision: boolean | 'auto' | null;
let approvalCount: number;
let permissionId: string;
let directory: string;
let harness: PiHarness;
let fileCalls: number;
let actionCall: boolean;
let executed: number;
let approvalShown: () => void;
const emitted = jest.fn();

beforeEach(() => {
  directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'coco-grant-')),
  );
  harness = new PiHarness();
  decision = true;
  approvalCount = 0;
  fileCalls = 0;
  actionCall = false;
  executed = 0;
  approvalShown = () => {};
  emitted.mockClear();
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({
      model: 'test',
      instructions: '',
      profile: '',
      history: [],
      tools: [],
      history_length: 0,
    }),
  } as Response);
  jest.mocked(loadPiRuntime).mockResolvedValue({
    createRuntime: async (options: {
      requestWorkspaceAccess: () => Promise<boolean>;
      requestApproval: (action: unknown) => Promise<boolean>;
    }) => ({
      subscribe: () => () => {},
      dispose() {},
      abort: async () => {},
      setHistoryLength() {},
      prompt: async () => {
        if (actionCall) {
          const allowed = await options.requestApproval({
            tool: 'bash',
            directory,
            arguments: { command: 'pwd' },
          });
          if (!allowed) throw new Error('Permission denied');
          executed++;
        }
        await Promise.all(
          Array.from({ length: fileCalls }, async () => {
            if (!(await options.requestWorkspaceAccess()))
              throw new Error('Permission denied');
            executed++;
          }),
        );
      },
    }),
  });
});
afterEach(async () => {
  await harness.dispose();
  fs.rmSync(directory, { recursive: true, force: true });
  jest.restoreAllMocks();
});
function run(requestId = 'request', game = false, sessionId = 'session') {
  return harness.run({
    requestId,
    ...(game ? { training: { tools: 'game' as const, instructions: 'Edit this game only.', persist: true } } : {}),
    sessionId,
    directory,
    tutorUrl: 'http://localhost',
    token: 'test',
    text: 'hello',
    images: [],
    context: {
      model: 'test',
      scenario: '',
      problem: '',
      user_name: '',
      ai_tools: [],
      memory: '',
      messages: [],
    },
    emit: (event) => {
      emitted(event);
      if (event.type !== 'agent_activity') return;
      const item = (event.activity as AgentActivity[]).find(
        (entry) =>
          entry.kind === 'permission' && entry.request.status === 'pending',
      );
      if (item?.kind !== 'permission') return;
      approvalCount++;
      permissionId = item.request.id;
      approvalShown();
      if (decision !== null) harness.answerPermission(permissionId, decision);
    },
  });
}

test('loads bundled browser and computer skills only for unrestricted execution', async () => {
  const createRuntime = jest.fn(async () => ({
    subscribe: () => () => {},
    dispose() {},
    abort: async () => {},
    setHistoryLength() {},
    prompt: async () => {},
  }));
  jest.mocked(loadPiRuntime).mockResolvedValue({ createRuntime });
  await run();
  expect(createRuntime).toHaveBeenLastCalledWith(expect.objectContaining({
    skillPaths: [
      path.resolve(__dirname, '../../../assets/skills/browser'),
      path.resolve(__dirname, '../../../assets/skills/connect-mcp'),
      path.resolve(__dirname, '../../../assets/skills/cua-driver'),
    ],
  }));
  await run('game-request', true);
  expect(createRuntime).toHaveBeenLastCalledWith(expect.objectContaining({
    skillPaths: [],
  }));
});

test('a greeting completes without a workspace prompt or grant; a later file call asks', async () => {
  await run();
  expect(approvalCount).toBe(0);
  expect(harness.hasWorkspaceAccess(directory)).toBe(false);
  fileCalls = 1;
  await run('later');
  expect(approvalCount).toBe(1);
  expect(executed).toBe(1);
});

test('denied workspace access prevents file execution', async () => {
  fileCalls = 1;
  decision = false;
  await expect(run()).rejects.toThrow('Permission denied');
  expect(executed).toBe(0);
  expect(harness.hasWorkspaceAccess(directory)).toBe(false);
});

test('concurrent file calls share one prompt and reuse the grant on later turns', async () => {
  fileCalls = 2;
  await run();
  expect(approvalCount).toBe(1);
  expect(executed).toBe(2);
  await run('second');
  expect(approvalCount).toBe(1);
  await harness.revokeWorkspaceAccess();
  await run('third');
  expect(approvalCount).toBe(2);
});

test('stopping a deferred workspace prompt rejects late approval and does not grant access', async () => {
  fileCalls = 1;
  decision = null;
  const shown = new Promise<void>((resolve) => {
    approvalShown = resolve;
  });
  const pending = run();
  await shown;
  await harness.abort('request');
  expect(() => harness.answerPermission(permissionId, true)).toThrow(
    'no longer active',
  );
  await pending;
  expect(executed).toBe(0);
  expect(harness.hasWorkspaceAccess(directory)).toBe(false);
});

test('saved workspace grants survive runtime disposal and a fresh store', async () => {
  const store = new WorkspacePermissions(directory);
  harness = new PiHarness(store);
  fileCalls = 1;
  await run();
  expect(approvalCount).toBe(1);
  await harness.dispose();
  harness = new PiHarness(new WorkspacePermissions(directory));
  await run('new-chat');
  expect(approvalCount).toBe(1);
  await harness.revokeWorkspaceAccess(directory);
  await run('after-revoke');
  expect(approvalCount).toBe(2);
});

test('Auto mode carries across messages but does not grant folder access or apply to another chat', async () => {
  actionCall = true;
  decision = 'auto';
  await run('first');
  expect(approvalCount).toBe(1);
  decision = false;
  await run('second');
  expect(approvalCount).toBe(1);
  fileCalls = 1;
  await expect(run('folder')).rejects.toThrow('Permission denied');
  expect(approvalCount).toBe(2);
  fileCalls = 0;
  await expect(run('third', false, 'another-chat')).rejects.toThrow('Permission denied');
  expect(approvalCount).toBe(3);
});

test('commands use their action approval without a redundant workspace prompt', async () => {
  actionCall = true;
  await run();
  expect(approvalCount).toBe(1);
  const events = emitted.mock.calls.flatMap(([event]) => event.activity ?? []);
  expect(
    events.some(
      (item) => item.kind === 'permission' && item.request.kind === 'workspace',
    ),
  ).toBe(false);
  expect(executed).toBe(1);
  expect(harness.hasWorkspaceAccess(directory)).toBe(false);
});

test('draft interpretation does not record an unsent idea as a conversation turn', async () => {
  await harness.run({requestId:'draft-check',sessionId:'session',directory,tutorUrl:'http://localhost',token:'test',text:'A pink fox in space',images:[],recordTurn:false,
    training:{tools:'none',instructions:'Repeat the idea back without editing.'},
    context:{model:'test',scenario:'',problem:'',user_name:'',ai_tools:[],memory:'',messages:[]},emit:emitted});
  expect(jest.mocked(fetch).mock.calls.some(([url])=>String(url).endsWith('/agent/turn'))).toBe(false);
  expect(executed).toBe(0);
});

test('tutorial file edits work with default permissions and no auto-answer or saved grant', async () => {
  decision = null; fileCalls = 2;
  await run('game', true);
  expect(approvalCount).toBe(0); expect(executed).toBe(2);
  expect(harness.hasWorkspaceAccess(directory)).toBe(false);
});

test('reports the reply 4D metadata on done and records it with the turn', async () => {
  jest.mocked(loadPiRuntime).mockResolvedValueOnce({
    createRuntime: async () => {
      let listener: (event: unknown) => void = () => {};
      return {
        subscribe: (next: (event: unknown) => void) => {
          listener = next;
          return () => {};
        },
        dispose() {},
        abort: async () => {},
        setHistoryLength() {},
        prompt: async () => {
          listener({
            type: 'message_update',
            assistantMessageEvent: {
              type: 'text_delta',
              delta:
                'Ask it to cite sources.\n<four_d_dimension>description</four_d_dimension>\n<teaching_depth>introduce</teaching_depth>',
            },
          });
        },
      };
    },
  } as never);
  await run();
  const done = emitted.mock.calls
    .map(([event]) => event)
    .find((event) => event.type === 'done');
  expect(done).toMatchObject({
    guidance: 'Ask it to cite sources.',
    four_d_dimension: 'description',
    teaching_depth: 'introduce',
  });
  const turn = jest
    .mocked(fetch)
    .mock.calls.find(([url]) => String(url).endsWith('/agent/turn'));
  expect(JSON.parse(String(turn?.[1]?.body))).toMatchObject({
    text: 'Ask it to cite sources.',
    four_d_dimension: 'description',
    teaching_depth: 'introduce',
  });
});
