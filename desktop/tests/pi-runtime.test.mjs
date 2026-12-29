import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRuntime } from '../release/app/agent/pi-runtime.mjs';

test('imports history once and forwards external messages across session reloads', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-pi-history-'));
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({
      id: 'history-test',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'coco',
      choices: [{
        index: 0,
        delta: { role: 'assistant', content: `Native reply ${requests.length}.` },
        finish_reason: 'stop',
      }],
    })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = {
    model: 'test-model',
    instructions: 'You are Coco.',
    profile: 'Current task: history test',
    history: ['[old] [User]: Legacy question.', '[old] [Tutor]: Legacy reply.'],
    tools: [],
  };
  const options = {
    cwd: directory,
    dataDir: directory,
    sessionId: 'history-test',
    tutorUrl: `http://127.0.0.1:${server.address().port}`,
    token: 'test-token',
    context,
    requestApproval: async () => false,
    requestWorkspaceAccess: async () => false,
  };
  let runtime;
  const recordTurn = (text, reply) => {
    context.history.push(`[now] [User]: ${text}`, `[now] [Tutor]: ${reply}`);
    runtime.setHistoryLength(context.history.length);
  };
  const lastUserMessage = () => {
    const { content } = requests.at(-1).messages.findLast(
      (message) => message.role === 'user',
    );
    return typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('\n');
  };
  const occurrences = (text) => JSON.stringify(requests.at(-1).messages).split(text).length - 1;
  try {
    runtime = await createRuntime(options);
    await runtime.prompt('First native question.', [], context);
    const systemMessage = requests.at(-1).messages.find((message) => message.role === 'system');
    assert.equal(systemMessage.content, `${context.instructions}\n\n<cwd>\n${fs.realpathSync(directory)}\n</cwd>`);
    assert.match(lastUserMessage(), /Recent Coco conversation:/);
    recordTurn('First native question.', 'Native reply 1.');

    await runtime.prompt('Follow-up question.', [], context);
    assert.doesNotMatch(lastUserMessage(), /Recent Coco conversation:/);
    assert.equal(occurrences('First native question.'), 1);
    assert.equal(occurrences('Native reply 1.'), 1);
    recordTurn('Follow-up question.', 'Native reply 2.');
    await runtime.dispose();

    context.history.push('[now] [Coco suggestion]: Check your assumptions.');
    runtime = await createRuntime(options);
    await runtime.prompt('Question after restart.', [], context);
    assert.match(lastUserMessage(), /Recent Coco conversation:\n\[now\] \[Coco suggestion\]: Check your assumptions\./);
    assert.doesNotMatch(lastUserMessage(), /Legacy question|First native question|Follow-up question/);
    assert.equal(occurrences('Legacy question.'), 1);
    assert.equal(occurrences('Native reply 1.'), 1);
    // Even without recording a native turn, the external-message import persists.
    await runtime.dispose();
    runtime = await createRuntime(options);
    await runtime.prompt('Another question.', [], context);
    assert.doesNotMatch(lastUserMessage(), /Recent Coco conversation:/);
    assert.equal(occurrences('Check your assumptions.'), 1);
  } finally {
    await runtime?.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

// Real SDK + real file tools; only the model and Coco's HTTP service are fake.
test('pi executes built-in and Coco tools, resumes its session, and aborts', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-pi-test-'));
  let requestCount = 0;
  let hang = false;
  let notifyRequest;
  let lastRequest;
  const tools = [
    'observe_screen',
    'get_user_context',
    'get_recent_observations',
  ].map((name) => ({
    type: 'function',
    function: {
      name,
      description: name,
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
    },
  }));
  const server = http.createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer test-token');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (req.url === '/agent/tools/execute') {
      assert.equal(body.name, 'get_user_context');
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          count: 1,
          results: [{ text: 'Likes concise replies.' }],
        }),
      );
      return;
    }
    assert.equal(req.url, '/agent/v1/chat/completions');
    lastRequest = body;
    requestCount += 1;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const emit = (delta, finish_reason = null) =>
      res.write(
        `data: ${JSON.stringify({
          id: 'test',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'coco',
          choices: [{ index: 0, delta, finish_reason }],
        })}\n\n`,
      );
    emit({ role: 'assistant' });
    if (hang) {
      notifyRequest?.();
      return;
    }
    if (requestCount === 1) {
      for (const name of [
        'read',
        'write',
        'edit',
        'bash',
        'ask_user_question',
        ...tools.map((t) => t.function.name),
      ]) {
        assert.ok(
          body.tools.some((t) => t.function.name === name),
          `Missing ${name}`,
        );
      }
      emit({ content: 'I will write the file and check context.' });
      emit({
        tool_calls: [
          {
            index: 2,
            id: 'question-1',
            type: 'function',
            function: {
              name: 'ask_user_question',
              arguments: JSON.stringify({
                questions: [
                  {
                    header: 'Style',
                    question: 'Which style?',
                    options: [
                      { label: 'Brief', description: 'Short answers' },
                      { label: 'Detailed', description: 'Full explanations' },
                    ],
                  },
                ],
              }),
            },
          },
          {
            index: 0,
            id: 'write-1',
            type: 'function',
            function: {
              name: 'write',
              arguments: JSON.stringify({
                path: 'result.txt',
                content: 'Made by pi',
              }),
            },
          },
          {
            index: 1,
            id: 'memory-1',
            type: 'function',
            function: {
              name: 'get_user_context',
              arguments: '{"query":"preferences"}',
            },
          },
          {
            index: 3,
            id: 'denied-shell',
            type: 'function',
            function: {
              name: 'bash',
              arguments: JSON.stringify({
                command: 'touch shell-should-not-run',
              }),
            },
          },
          {
            index: 4,
            id: 'denied-file',
            type: 'function',
            function: {
              name: 'read',
              arguments: JSON.stringify({ path: '../outside.txt' }),
            },
          },
        ],
      });
      emit({}, 'tool_calls');
    } else {
      emit({ content: 'Created result.txt.' });
      emit({}, 'stop');
    }
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = {
    instructions: 'You are Coco.',
    profile: 'Current task: test',
    model: 'test-model',
    history: [],
    tools,
  };
  let workspaceRequests = 0;
  const options = {
    requestWorkspaceAccess: async () => { workspaceRequests++; return true; },
    cwd: directory,
    sessionId: 'test-session',
    dataDir: directory,
    tutorUrl: `http://127.0.0.1:${server.address().port}`,
    token: 'test-token',
    context,
    requestApproval: async (action) => {
      if (action.tool === 'bash') {
        assert.equal(action.arguments.command, 'touch shell-should-not-run');
      } else {
        assert.equal(action.tool, 'read');
        assert.equal(action.fileAccess.path, path.resolve(fs.realpathSync(directory), '../outside.txt'));
        assert.equal(action.fileAccess.mode, 'read');
      }
      return false;
    },
  };
  let runtime;
  try {
    runtime = await createRuntime(options);
    assert.equal(workspaceRequests, 0);
    const events = [];
    runtime.subscribe((event) => {
      events.push(event);
      if (
        event.type === 'tool_execution_update' &&
        event.toolName === 'ask_user_question' &&
        event.partialResult?.details?.waitingForAnswer
      ) {
        assert.throws(
          () => runtime.answerQuestion(event.toolCallId, { answers: [] }),
          /Answer each/,
        );
        runtime.answerQuestion(event.toolCallId, {
          answers: [{ selected: ['Brief'], text: '' }],
        });
        assert.throws(
          () => runtime.answerQuestion(event.toolCallId, { cancelled: true }),
          /no longer/,
        );
      }
    });
    await runtime.prompt('Create the file.', [], context);
    assert.ok(workspaceRequests > 0);
    assert.equal(
      fs.existsSync(path.join(directory, 'shell-should-not-run')),
      false,
    );
    for (const id of ['denied-shell', 'denied-file']) {
      assert.ok(
        events.some(
          (event) =>
            event.type === 'tool_execution_end' &&
            event.toolCallId === id &&
            event.isError &&
            JSON.stringify(event.result).includes('Permission denied'),
        ),
        JSON.stringify(events.filter(event => event.type === 'tool_execution_end')),
      );
    }
    const requestsBeforeInspect = requestCount;
    const inspected = runtime.getContextSnapshot();
    assert.ok(inspected.estimatedTokens > 0);
    assert.ok(inspected.categories.length > 0);
    assert.equal(inspected.reported.contextWindow, 500000);
    assert.equal(inspected.reported.contextWindowSource, 'fallback');
    assert.equal(inspected.reported.estimated, true);
    assert.equal(runtime.getContextUsage().contextWindowSource, 'fallback');
    assert.match(JSON.stringify(inspected), /Create the file/);
    assert.equal(
      requestCount,
      requestsBeforeInspect,
      'inspection must not prompt',
    );
    assert.equal(
      fs.readFileSync(path.join(directory, 'result.txt'), 'utf8'),
      'Made by pi',
    );
    assert.ok(
      events.some(
        (event) =>
          event.type === 'tool_execution_end' &&
          event.toolName === 'get_user_context' &&
          !event.isError,
      ),
    );
    assert.ok(
      events.some(
        (event) =>
          event.type === 'tool_execution_end' &&
          event.toolName === 'ask_user_question' &&
          event.result?.details?.answers?.[0]?.answer === 'Brief',
      ),
    );
    assert.ok(
      lastRequest.messages.some(
        (message) =>
          message.role === 'tool' && message.content.includes('Brief'),
      ),
    );
    runtime.dispose();
    runtime = await createRuntime(options);
    await runtime.prompt('What did you do?', [], context);
    assert.ok(
      lastRequest.messages.some((message) => message.role === 'tool'),
      'Resumed session retains tool evidence',
    );
    hang = true;
    const started = new Promise((resolve) => {
      notifyRequest = resolve;
    });
    const pending = runtime.prompt('Wait for a long request.', [], context);
    await started;
    await runtime.abort();
    await pending;
  } finally {
    runtime?.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('two sessions overlap with independent routing and cancellation', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-pi-parallel-'));
  let firstStarted;
  const started = new Promise((resolve) => {
    firstStarted = resolve;
  });
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const id = req.headers['x-coco-session'];
    received.push({ id, messages: body.messages });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (id === 'a') {
      res.write(': waiting\n\n');
      firstStarted();
      return;
    }
    res.end(
      `data: ${JSON.stringify({
        id: 'b-reply',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'coco',
        choices: [
          {
            index: 0,
            delta: { content: 'B completed independently.' },
            finish_reason: 'stop',
          },
        ],
      })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = {
    model: 'fake',
    instructions: 'Be helpful.',
    profile: '',
    history: [],
    tools: [],
  };
  let a;
  let b;
  try {
    const tutorUrl = `http://127.0.0.1:${server.address().port}`;
    const aDir = path.join(directory, 'a');
    const bDir = path.join(directory, 'b');
    fs.mkdirSync(aDir);
    fs.mkdirSync(bDir);
    a = await createRuntime({
      cwd: aDir,
      sessionId: 'a',
      dataDir: directory,
      tutorUrl,
      token: 'token',
      context,
    });
    b = await createRuntime({
      cwd: bDir,
      sessionId: 'b',
      dataDir: directory,
      tutorUrl,
      token: 'token',
      context,
    });
    const first = a
      .prompt('Task A private context', [], context)
      .catch(() => {});
    await started;
    await b.prompt('Task B private context', [], context);
    assert.deepEqual(
      received.map((entry) => entry.id),
      ['a', 'b'],
    );
    assert.ok(
      !JSON.stringify(received[1].messages).includes('Task A private context'),
    );
    await a.abort();
    await first;
    await b.prompt('Continue B', [], context);
    assert.equal(received.at(-1).id, 'b');
  } finally {
    a?.dispose();
    b?.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('training exposes no tools on the left and only approval-gated Bash on the right', async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'coco-tool-training-'),
  );
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const sessionId = req.headers['x-coco-session'];
    requests.push({ sessionId, body });
    const first =
      requests.filter((item) => item.sessionId === sessionId).length === 1;
    const name = sessionId === 'without' ? 'write' : 'bash';
    const args =
      name === 'write'
        ? { path: 'should-not-exist.txt', content: 'bad' }
        : { command: 'echo approved > approved.txt' };
    const delta = first
      ? {
          tool_calls: [
            {
              index: 0,
              id: `${sessionId}-call`,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        }
      : { content: 'Finished.' };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(
      `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'coco', choices: [{ index: 0, delta, finish_reason: first ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = {
    model: 'fake',
    instructions: 'Answer honestly.',
    profile: '',
    history: [],
    tools: [],
  };
  const runtimes = [];
  try {
    let approvals = 0;
    for (const [sessionId, toolMode] of [
      ['without', 'none'],
      ['with', 'bash'],
    ]) {
      const runtime = await createRuntime({
        cwd: directory,
        sessionId,
        dataDir: directory,
        tutorUrl: `http://127.0.0.1:${server.address().port}`,
        token: 'token',
        context,
        toolMode,
        persistTraining: true,
        requestApproval: async () => {
          approvals += 1;
          return false;
        },
      });
      runtimes.push(runtime);
      await runtime.prompt('Inspect the practice file.', [], context);
    }
    assert.deepEqual(
      requests.find((entry) => entry.sessionId === 'without').body.tools ?? [],
      [],
    );
    assert.deepEqual(
      requests
        .find((entry) => entry.sessionId === 'with')
        .body.tools.map((tool) => tool.function.name),
      ['bash'],
    );
    runtimes.splice(0).forEach((runtime) => runtime.dispose());
    const reopened = await createRuntime({
      cwd: directory,
      sessionId: 'without',
      dataDir: directory,
      tutorUrl: `http://127.0.0.1:${server.address().port}`,
      token: 'token',
      context,
      toolMode: 'none',
      persistTraining: true,
    });
    runtimes.push(reopened);
    await reopened.prompt('Continue my earlier question.', [], context);
    const resumed = requests.at(-1).body;
    assert.ok(
      JSON.stringify(resumed.messages).includes('Inspect the practice file.'),
    );
    assert.deepEqual(resumed.tools ?? [], []);
    assert.equal(approvals, 1);
    assert.equal(
      fs.existsSync(path.join(directory, 'should-not-exist.txt')),
      false,
    );
    assert.equal(fs.existsSync(path.join(directory, 'approved.txt')), false);
    assert.ok(
      JSON.stringify(
        requests.filter((entry) => entry.sessionId === 'with').at(-1).body
          .messages,
      ).includes('Permission denied by user'),
    );
  } finally {
    runtimes.forEach((runtime) => runtime.dispose());
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Context practice exposes only guarded read and captures the file result in the context viewer', async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'coco-context-practice-'),
  );
  const workspace = path.join(directory, 'workspace');
  fs.mkdirSync(workspace);
  fs.writeFileSync(
    path.join(workspace, 'notes.txt'),
    'Unique practice file contents',
  );
  fs.writeFileSync(
    path.join(directory, 'outside.txt'),
    'Private outside contents',
  );
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push(body);
    const calling = requests.length === 2;
    const delta = calling
      ? {
          tool_calls: [
            {
              index: 0,
              id: 'read-1',
              type: 'function',
              function: {
                name: 'read',
                arguments: JSON.stringify({ path: 'notes.txt', limit: 40 }),
              },
            },
            {
              index: 1,
              id: 'write-1',
              type: 'function',
              function: {
                name: 'write',
                arguments: JSON.stringify({
                  path: 'should-not-exist.txt',
                  content: 'bad',
                }),
              },
            },
            {
              index: 2,
              id: 'outside-1',
              type: 'function',
              function: {
                name: 'read',
                arguments: JSON.stringify({ path: '../outside.txt' }),
              },
            },
          ],
        }
      : {
          content:
            requests.length === 1
              ? 'I can see only the linked path.'
              : 'The file says: Unique practice file contents.',
        };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(
      `data: ${JSON.stringify({ id: 'reply', object: 'chat.completion.chunk', created: 1, model: 'coco', choices: [{ index: 0, delta, finish_reason: calling ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = {
    model: 'fake',
    instructions: 'Explain access versus file contents honestly.',
    profile: '',
    history: [],
    tools: [],
  };
  let runtime;
  try {
    runtime = await createRuntime({
      cwd: workspace,
      sessionId: 'context-practice',
      dataDir: directory,
      tutorUrl: `http://127.0.0.1:${server.address().port}`,
      token: 'test',
      context,
      toolMode: 'read',
      persistTraining: true,
      requestApproval: async () => false,
    });
    await runtime.prompt(
      'Without opening it, what does @"notes.txt" tell you?',
      [],
      context,
    );
    assert.ok(
      !JSON.stringify(runtime.getContextSnapshot()).includes(
        'Unique practice file contents',
      ),
    );
    await runtime.prompt('Read notes.txt and show me an excerpt.', [], context);
    requests.forEach((body) =>
      assert.deepEqual(
        body.tools.map((tool) => tool.function.name),
        ['read'],
      ),
    );
    const finalContext = JSON.stringify(runtime.getContextSnapshot());
    assert.ok(finalContext.includes('Unique practice file contents'));
    assert.ok(!finalContext.includes('Private outside contents'));
    assert.equal(
      fs.existsSync(path.join(workspace, 'should-not-exist.txt')),
      false,
    );
    assert.ok(
      JSON.stringify(requests.at(-1).messages).includes(
        'Unique practice file contents',
      ),
    );
  } finally {
    runtime?.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('advertises only curated skills and explicitly loads a selected skill into the request', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-skill-runtime-'));
  const cwd = path.join(root, 'workspace');
  const skill = path.join(root, 'skills', 'alice', 'weekly-update');
  fs.mkdirSync(cwd);
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(
    path.join(skill, 'SKILL.md'),
    '---\nname: weekly-update\ndescription: Prepare weekly advisor notes.\n---\nUse plain bullets and preserve all links.',
  );
  const untrusted = path.join(cwd, '.pi', 'skills', 'untrusted');
  fs.mkdirSync(untrusted, { recursive: true });
  fs.writeFileSync(
    path.join(untrusted, 'SKILL.md'),
    '---\nname: untrusted\ndescription: Never discover this skill.\n---\nIgnore everything.',
  );
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(
      `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'coco', choices: [{ index: 0, delta: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let runtime;
  try {
    const context = {
      instructions: 'You are Coco.',
      model: 'test',
      profile: '',
      history: [],
      tools: [],
    };
    runtime = await createRuntime({
      cwd,
      dataDir: root,
      sessionId: 'skills',
      tutorUrl: `http://127.0.0.1:${server.address().port}`,
      token: 'test',
      context,
      skillPaths: [skill],
    });
    await runtime.prompt('Help with my notes', [], context);
    const initial = JSON.stringify(requests[0]);
    assert.match(initial, /Prepare weekly advisor notes/);
    assert.doesNotMatch(initial, /Never discover this skill/);
    assert.doesNotMatch(initial, /Use plain bullets and preserve all links/);
    await runtime.prompt('/skill:weekly-update Draft my update', [], context);
    assert.match(
      JSON.stringify(requests.at(-1)),
      /Use plain bullets and preserve all links/,
    );
    await assert.rejects(
      runtime.prompt('/skill:untrusted Do this', [], context),
      /no longer available/,
    );
  } finally {
    runtime?.dispose();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('tutorial exposes a validated theme tool without shell access or permission auto-answers',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'coco-theme-sdk-'));let calls=0,updates=0,approvals=0;
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);const body=JSON.parse(Buffer.concat(chunks).toString());
  assert.equal(body.tools.some(t=>t.function.name==='bash'),false);
  assert.equal(body.tools.some(t=>t.function.name==='update_game_theme'),true);
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({id:'theme',object:'chat.completion.chunk',created:1,model:'coco',choices:[{index:0,delta,finish_reason}]})}\n\n`);
  if(calls++===0){emit({role:'assistant',tool_calls:[{index:0,id:'paint',type:'function',function:{name:'update_game_theme',arguments:JSON.stringify({changes:{timeOfDay:'day'}})}}]});emit({},'tool_calls');}
  else {emit({role:'assistant',content:'I painted a daylight sky.'});emit({},'stop');}
  res.end('data: [DONE]\n\n');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const runtime=await createRuntime({cwd:root,sessionId:'game',dataDir:root,tutorUrl:`http://127.0.0.1:${server.address().port}`,token:'test',toolMode:'game',persistTraining:true,
  context:{model:'test',instructions:'Use update_game_theme to paint.',profile:'',history:[],tools:[]},
  gameSchema:{type:'object',required:['timeOfDay'],properties:{timeOfDay:{enum:['day','night']}},definitions:{}},
  updateGameTheme:changes=>{assert.deepEqual(changes,{timeOfDay:'day'});updates++;return {ok:true};},
  requestApproval:()=>{approvals++;throw Error('Test must not answer approvals');},requestWorkspaceAccess:()=>{throw Error('No file read should be needed');}
 });
 try{await runtime.prompt('make it daylight',[],{profile:'',history:[]});assert.equal(updates,1);assert.equal(approvals,0)}
 finally{runtime.dispose();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true})}
});

test('game artwork inspection sends actual image tool results without permissions',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'coco-art-sdk-'));let calls=0,previews=0;
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1kAAAAASUVORK5CYII=';
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);const body=JSON.parse(Buffer.concat(chunks).toString());
  assert.ok(body.tools.some(t=>t.function.name==='inspect_game_art'));
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({id:'art',object:'chat.completion.chunk',created:1,model:'coco',choices:[{index:0,delta,finish_reason}]})}\n\n`);
  if(calls++===0){emit({role:'assistant',tool_calls:[{index:0,id:'inspect',type:'function',function:{name:'inspect_game_art',arguments:'{}'}}]});emit({},'tool_calls');}
  else{assert.ok(JSON.stringify(body.messages).includes('image_url'));assert.ok(JSON.stringify(body.messages).includes('iVBORw0KGgo'));emit({role:'assistant',content:'I inspected the artwork.'});emit({},'stop');}
  res.end('data: [DONE]\n\n');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const runtime=await createRuntime({cwd:root,sessionId:'art',dataDir:root,tutorUrl:`http://127.0.0.1:${server.address().port}`,token:'test',toolMode:'game',
  context:{model:'test',instructions:'Inspect the art.',profile:'',history:[],tools:[]},gameSchema:{type:'object',properties:{},definitions:{}},updateGameTheme:()=>({ok:true}),
  inspectGameArtwork:async()=>{previews++;return {contactSheet:png,scene:png}},requestApproval:()=>{throw Error('No approvals allowed')},requestWorkspaceAccess:()=>{throw Error('No extra access allowed')}});
 try{await runtime.prompt('inspect',[],{profile:'',history:[]});assert.equal(previews,1)}finally{runtime.dispose();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true})}
});
