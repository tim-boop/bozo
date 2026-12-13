/* The only file that names Todoist's API. `fetch` is the only dependency, so the
 * client runs under bare `node --test` with a stubbed fetch, like google-api.ts. */

const BASE = 'https://api.todoist.com/api/v1';
const TIMEOUT_MS = 15_000;

export interface TodoistProject {
  id: string;
  name: string;
  /** Todoist's built-in Inbox. It has no sections. */
  inbox: boolean;
}

export interface TodoistSection {
  id: string;
  name: string;
  projectId: string;
}

export interface TodoistTask {
  id: string;
}

export interface NewTask {
  content: string;
  description: string;
  projectId?: string;
  sectionId?: string;
  /** Label names; Todoist matches them by name. */
  labels?: string[];
  /** Todoist API priority: 1 normal, 4 urgent. */
  priority?: number;
  /** Stable per note; Todoist discards a retry that reuses it. */
  requestId?: string;
}

export interface TaskPatch {
  content?: string;
  description?: string;
  labels?: string[];
  priority?: number;
}

export interface TodoistFile {
  /** A file:// uri from expo-file-system. */
  uri: string;
  name: string;
  type: string;
}

export interface TodoistUpload {
  fileUrl: string;
  fileName: string;
  fileType: string;
}

export interface TodoistComment {
  id: string;
}

export class TodoistError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TodoistError';
    this.status = status;
  }

  /** Weather, not a decision: the next sweep may retry it. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface Page<T> {
  results?: T[];
  next_cursor?: string | null;
}

interface RequestOptions {
  method?: string;
  body?: string | FormData;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface TodoistLabel {
  id: string;
  name: string;
}

export interface TodoistClient {
  listProjects(): Promise<TodoistProject[]>;
  listSections(projectId: string): Promise<TodoistSection[]>;
  listLabels(): Promise<TodoistLabel[]>;
  createLabel(name: string): Promise<TodoistLabel>;
  createTask(task: NewTask): Promise<TodoistTask>;
  quickAdd(text: string, requestId?: string): Promise<TodoistTask>;
  updateTask(taskId: string, patch: TaskPatch): Promise<void>;
  uploadFile(file: TodoistFile, projectId?: string): Promise<TodoistUpload>;
  createComment(
    taskId: string,
    content: string,
    attachment: TodoistUpload,
    requestId?: string
  ): Promise<TodoistComment>;
}

export function createTodoistClient(token: string, fetchImpl: FetchLike = fetch): TodoistClient {
  return {
    async listProjects() {
      const raw = await pages<RawProject>(token, fetchImpl, '/projects?limit=200');
      return raw
        .map((p) => ({
          id: typeof p.id === 'string' ? p.id : '',
          name: typeof p.name === 'string' ? p.name : '',
          inbox: p.inbox_project === true || p.is_inbox_project === true,
        }))
        .filter((p) => p.id !== '');
    },

    async listSections(projectId) {
      const raw = await pages<RawSection>(
        token,
        fetchImpl,
        `/sections?project_id=${encodeURIComponent(projectId)}&limit=200`
      );
      return raw
        .map((s) => ({
          id: typeof s.id === 'string' ? s.id : '',
          name: typeof s.name === 'string' ? s.name : '',
          projectId: typeof s.project_id === 'string' ? s.project_id : projectId,
        }))
        .filter((s) => s.id !== '');
    },

    async listLabels() {
      const raw = await pages<RawLabel>(token, fetchImpl, '/labels?limit=200');
      return raw
        .map((label) => ({
          id: typeof label.id === 'string' ? label.id : '',
          name: typeof label.name === 'string' ? label.name : '',
        }))
        .filter((label) => label.id !== '' && label.name !== '');
    },

    async createLabel(name) {
      const created = await request<{ id?: unknown; name?: unknown }>(token, fetchImpl, '/labels', {
        method: 'POST',
        body: JSON.stringify({ name }),
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 30_000,
      });
      const id = typeof created?.id === 'string' ? created.id : '';
      if (!id) throw new TodoistError(500, 'Todoist created the label without an id.');
      return {
        id,
        name: typeof created?.name === 'string' ? created.name : name,
      };
    },

    async createTask(task) {
      const body: Record<string, unknown> = {
        content: task.content,
        description: task.description,
      };
      if (task.projectId) body.project_id = task.projectId;
      if (task.sectionId) body.section_id = task.sectionId;
      if (task.labels?.length) body.labels = task.labels;
      if (task.priority) body.priority = task.priority;

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (task.requestId) headers['X-Request-Id'] = task.requestId;

      const created = await request<{ id?: unknown }>(token, fetchImpl, '/tasks', {
        method: 'POST',
        body: JSON.stringify(body),
        headers,
      });
      const id = typeof created?.id === 'string' ? created.id : '';
      if (!id) throw new TodoistError(500, 'Todoist created the task without an id.');
      return { id };
    },

    async quickAdd(text, requestId) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (requestId) headers['X-Request-Id'] = requestId;

      const created = await request<{ id?: unknown }>(token, fetchImpl, '/tasks/quick', {
        method: 'POST',
        body: JSON.stringify({ text }),
        headers,
        timeoutMs: 30_000,
      });
      const id = typeof created?.id === 'string' ? created.id : '';
      if (!id) throw new TodoistError(500, 'Todoist created the task without an id.');
      return { id };
    },

    async updateTask(taskId, patch) {
      const body: Record<string, unknown> = {};
      if (patch.content !== undefined) body.content = patch.content;
      if (patch.description !== undefined) body.description = patch.description;
      if (patch.labels !== undefined) body.labels = patch.labels;
      if (patch.priority !== undefined) body.priority = patch.priority;

      await request<unknown>(token, fetchImpl, `/tasks/${encodeURIComponent(taskId)}`, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 30_000,
      });
    },

    async uploadFile(file, projectId) {
      const form = new FormData();
      if (projectId) form.append('project_id', projectId);
      form.append('file_name', file.name);
      /* React Native's FormData takes a {uri,name,type} part; the cast is only
       * because the DOM type says Blob. */
      form.append('file', {
        uri: file.uri,
        name: file.name,
        type: file.type,
      } as unknown as Blob);

      const raw = await request<RawUpload>(token, fetchImpl, '/uploads', {
        method: 'POST',
        body: form,
        timeoutMs: 60_000,
      });
      const fileUrl = absoluteUrl(typeof raw.file_url === 'string' ? raw.file_url : '');
      if (!fileUrl) throw new TodoistError(500, 'Todoist uploaded the file without a URL.');

      return {
        fileUrl,
        fileName: typeof raw.file_name === 'string' ? raw.file_name : file.name,
        fileType: typeof raw.file_type === 'string' ? raw.file_type : file.type,
      };
    },

    async createComment(taskId, content, attachment, requestId) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (requestId) headers['X-Request-Id'] = requestId;

      const created = await request<{ id?: unknown }>(token, fetchImpl, '/comments', {
        method: 'POST',
        body: JSON.stringify({
          task_id: taskId,
          content,
          attachment: {
            resource_type: 'file',
            file_url: attachment.fileUrl,
            file_type: attachment.fileType,
            file_name: attachment.fileName,
          },
        }),
        headers,
        timeoutMs: 30_000,
      });
      const id = typeof created?.id === 'string' ? created.id : '';
      if (!id) throw new TodoistError(500, 'Todoist created the comment without an id.');
      return { id };
    },
  };
}

interface RawUpload {
  file_url?: unknown;
  file_name?: unknown;
  file_type?: unknown;
}

function absoluteUrl(url: string): string {
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

interface RawProject {
  id?: unknown;
  name?: unknown;
  inbox_project?: unknown;
  is_inbox_project?: unknown;
}

interface RawSection {
  id?: unknown;
  name?: unknown;
  project_id?: unknown;
}

interface RawLabel {
  id?: unknown;
  name?: unknown;
}

async function pages<T>(token: string, fetchImpl: FetchLike, path: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;

  do {
    const separator = path.includes('?') ? '&' : '?';
    const url: string = cursor ? `${path}${separator}cursor=${encodeURIComponent(cursor)}` : path;
    const page: Page<T> | T[] = await request<Page<T> | T[]>(token, fetchImpl, url);
    if (Array.isArray(page)) {
      out.push(...page);
      cursor = null;
    } else {
      out.push(...(page.results ?? []));
      cursor = page.next_cursor ?? null;
    }
  } while (cursor);

  return out;
}

async function request<T>(
  token: string,
  fetchImpl: FetchLike,
  path: string,
  opts: RequestOptions = {}
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      method: opts.method,
      body: opts.body,
      headers: { Authorization: `Bearer ${token}`, ...opts.headers },
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new TodoistError(
      0,
      aborted ? 'Todoist took too long to answer.' : 'Todoist is unreachable.'
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* The status is the useful part when the body is not JSON. */
  }

  if (!res.ok) throw new TodoistError(res.status, errorMessage(res.status, body));
  return body as T;
}

function errorMessage(status: number, body: unknown): string {
  if (status === 401 || status === 403) return 'Todoist refused that token.';
  if (status === 404) return 'Todoist could not find that project or section.';
  if (status === 429) return 'Todoist is rate limiting; try again later.';

  const json = body as { error?: unknown; message?: unknown } | null;
  const detail =
    typeof json?.error === 'string'
      ? json.error
      : typeof json?.message === 'string'
        ? json.message
        : '';
  return detail || `Todoist refused the request (HTTP ${status}).`;
}
