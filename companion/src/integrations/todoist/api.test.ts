import assert from 'node:assert/strict';
import test from 'node:test';

import { createTodoistClient, TodoistError, type FetchLike } from './api.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stub(handler: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { calls, fetchImpl };
}

test('listProjects follows next_cursor and marks the Inbox', async () => {
  const { calls, fetchImpl } = stub((url) => {
    const cursor = new URL(url).searchParams.get('cursor');
    if (cursor === 'next') {
      return json({
        results: [{ id: 'work', name: 'Work', inbox_project: false }],
        next_cursor: null,
      });
    }
    return json({
      results: [{ id: 'inbox', name: 'Inbox', inbox_project: true }],
      next_cursor: 'next',
    });
  });

  const projects = await createTodoistClient('token', fetchImpl).listProjects();

  assert.deepEqual(projects, [
    { id: 'inbox', name: 'Inbox', inbox: true },
    { id: 'work', name: 'Work', inbox: false },
  ]);
  assert.equal(calls.length, 2);
  assert.ok(calls[1]!.url.includes('cursor=next'));
  assert.deepEqual(calls[0]!.init?.headers, {
    Authorization: 'Bearer token',
  });
});

test('listSections asks for one project', async () => {
  const { calls, fetchImpl } = stub((url) => {
    assert.equal(new URL(url).searchParams.get('project_id'), 'work 1');
    return json({
      results: [{ id: 'today', name: 'Today', project_id: 'work 1' }],
      next_cursor: null,
    });
  });

  const sections = await createTodoistClient('token', fetchImpl).listSections('work 1');

  assert.deepEqual(sections, [{ id: 'today', name: 'Today', projectId: 'work 1' }]);
  assert.equal(calls.length, 1);
});

test('createTask sends the destination and the note id as a request id', async () => {
  const { calls, fetchImpl } = stub(() => json({ id: 'task 9' }));

  const task = await createTodoistClient('token', fetchImpl).createTask({
    content: 'Buy milk',
    description: 'Full transcript',
    projectId: 'work',
    sectionId: 'today',
    requestId: 'note-1',
  });

  assert.deepEqual(task, { id: 'task 9' });
  assert.equal(calls[0]!.url, 'https://api.todoist.com/api/v1/tasks');
  assert.equal(calls[0]!.init?.method, 'POST');
  const headers = calls[0]!.init?.headers as Record<string, string>;
  assert.equal(headers['X-Request-Id'], 'note-1');
  assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {
    content: 'Buy milk',
    description: 'Full transcript',
    project_id: 'work',
    section_id: 'today',
  });
});

test('createTask carries labels and priority when set', async () => {
  const { calls, fetchImpl } = stub(() => json({ id: 'task 1' }));

  await createTodoistClient('token', fetchImpl).createTask({
    content: 'Buy milk',
    description: 'Full transcript',
    labels: ['voice', 'bozo'],
    priority: 4,
  });

  assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {
    content: 'Buy milk',
    description: 'Full transcript',
    labels: ['voice', 'bozo'],
    priority: 4,
  });
});

test('quickAdd sends the natural-language text and request id', async () => {
  const { calls, fetchImpl } = stub(() => json({ id: 'task 1' }));

  const task = await createTodoistClient('token', fetchImpl).quickAdd(
    'Call the dentist tomorrow #Work @voice p1',
    'note-1'
  );

  assert.deepEqual(task, { id: 'task 1' });
  assert.equal(calls[0]!.url, 'https://api.todoist.com/api/v1/tasks/quick');
  assert.equal(calls[0]!.init?.method, 'POST');
  const headers = calls[0]!.init?.headers as Record<string, string>;
  assert.equal(headers['X-Request-Id'], 'note-1');
  assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {
    text: 'Call the dentist tomorrow #Work @voice p1',
  });
});

test('updateTask posts the new transcript to the task', async () => {
  const { calls, fetchImpl } = stub(() => json({}));

  await createTodoistClient('token', fetchImpl).updateTask('task 1', {
    content: 'Buy milk',
    description: 'Corrected transcript',
  });

  assert.equal(calls[0]!.url, 'https://api.todoist.com/api/v1/tasks/task%201');
  assert.equal(calls[0]!.init?.method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {
    content: 'Buy milk',
    description: 'Corrected transcript',
  });
});

test('uploadFile sends a multipart part and normalizes the file url', async () => {
  const { calls, fetchImpl } = stub((url) => {
    assert.equal(url, 'https://api.todoist.com/api/v1/uploads');
    return json({
      file_url: 'files.todoist.com/a.wav',
      file_name: 'bozo.wav',
      file_type: 'audio/wav',
      resource_type: 'file',
    });
  });

  const upload = await createTodoistClient('token', fetchImpl).uploadFile(
    { uri: 'file:///notes/a.wav', name: 'bozo.wav', type: 'audio/wav' },
    'work'
  );

  assert.deepEqual(upload, {
    fileUrl: 'https://files.todoist.com/a.wav',
    fileName: 'bozo.wav',
    fileType: 'audio/wav',
  });

  const body = calls[0]!.init?.body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('project_id'), 'work');
  assert.equal(body.get('file_name'), 'bozo.wav');
  /* Node stringifies the URI part; React Native stores {uri,name,type} and the
   * native multipart writer reads it. */
  assert.ok(body.get('file'));
});

test('createComment attaches the uploaded file to the task', async () => {
  const { calls, fetchImpl } = stub(() => json({ id: 'comment 1' }));

  const comment = await createTodoistClient('token', fetchImpl).createComment(
    'task 1',
    'Audio recording · 12s',
    {
      fileUrl: 'https://files.todoist.com/a.wav',
      fileName: 'bozo.wav',
      fileType: 'audio/wav',
    },
    'note-1:audio'
  );

  assert.deepEqual(comment, { id: 'comment 1' });
  const headers = calls[0]!.init?.headers as Record<string, string>;
  assert.equal(headers['X-Request-Id'], 'note-1:audio');
  assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {
    task_id: 'task 1',
    content: 'Audio recording · 12s',
    attachment: {
      resource_type: 'file',
      file_url: 'https://files.todoist.com/a.wav',
      file_type: 'audio/wav',
      file_name: 'bozo.wav',
    },
  });
});

test('a refused token is not retryable; a server fault is', async () => {
  const refused = createTodoistClient('bad', async () => json({ error: 'no' }, 401));
  await assert.rejects(
    () => refused.listProjects(),
    (err) =>
      err instanceof TodoistError &&
      err.status === 401 &&
      err.retryable === false &&
      err.message === 'Todoist refused that token.'
  );

  const down = createTodoistClient('token', async () => json({}, 503));
  await assert.rejects(
    () => down.listProjects(),
    (err) => err instanceof TodoistError && err.status === 503 && err.retryable
  );
});

test('a dead network becomes a retryable TodoistError', async () => {
  const offline = createTodoistClient('token', async () => {
    throw new TypeError('Network request failed');
  });

  await assert.rejects(
    () => offline.listProjects(),
    (err) =>
      err instanceof TodoistError &&
      err.status === 0 &&
      err.retryable &&
      err.message === 'Todoist is unreachable.'
  );
});
