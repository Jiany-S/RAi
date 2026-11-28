import { randomUUID } from 'node:crypto';
import { Script } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { projectPageScript } from '../../src/citation-projects/view.js';

// Runs the actual static script with a minimal DOM/network double. This proves
// client control flow, not browser rendering, file selection or host acceptance.
type Listener = (event: { preventDefault(): void }) => void | Promise<void>;
interface SelectedFile {
  name: string;
  type: string;
  size: number;
  contentBase64: string;
}
class Element {
  files: SelectedFile[] = [];
  children: Element[] = [];
  listeners = new Map<string, Listener>();
  textContent = '';
  hidden = false;
  private currentValue: string;
  constructor(
    readonly id = '',
    value = '',
  ) {
    this.currentValue = value;
  }
  get value() {
    return this.currentValue;
  }
  set value(value: string) {
    this.currentValue = value;
    if (this.id === 'file' && value === '') this.files = [];
  }
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, listener);
  }
  append(...nodes: Element[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Element[]) {
    this.children = nodes;
  }
  async dispatch(name: string) {
    const listener = this.listeners.get(name);
    if (!listener) throw Error('MISSING_FIXTURE_LISTENER');
    await listener({ preventDefault() {} });
  }
}
interface Outcome {
  status?: number;
  body?: unknown;
  networkError?: true;
}
interface UploadRequest {
  input: Record<string, unknown>;
  contentBase64: string;
}
const project = {
  id: '20000000-0000-4000-8000-000000000001',
  documentId: '30000000-0000-4000-8000-000000000001',
  title: 'Compiler draft',
  version: 1,
};
const receipt = {
  id: '50000000-0000-4000-8000-000000000001',
  state: 'received',
};
const selectedFile: SelectedFile = {
  name: 'draft.pdf',
  type: 'application/pdf',
  size: 16,
  contentBase64: Buffer.from('%PDF-1.7 fixture').toString('base64'),
};
const created = { status: 200, body: { status: 'created', project, receipt } };
interface PendingSnapshot {
  id: string;
  importId: string;
  projectId: string;
  filename: string;
  state: string;
  limitations: string[];
}
const pendingSnapshots = (count: number): PendingSnapshot[] =>
  Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    importId: randomUUID(),
    projectId: project.id,
    filename: 'draft-' + index + '.pdf',
    state: 'received',
    limitations: [],
  }));
async function harness(snapshots: PendingSnapshot[] = []) {
  const elements = new Map<string, Element>();
  const el = (id: string) => {
    let value = elements.get(id);
    if (!value) {
      value = new Element(id, id === 'target' ? 'auto' : '');
      elements.set(id, value);
    }
    return value;
  };
  const requests: UploadRequest[] = [],
    outcomes: Outcome[] = [],
    replaced: string[] = [];
  let failRefresh: 'catalog' | 'detail' | undefined;
  let interval: (() => void) | undefined,
    intervalCleared = false;
  const receiptReads: string[] = [],
    receiptOutcomes = new Map<string, Outcome[]>();
  class Upload {
    upload = {};
    status = 0;
    responseText = '';
    onerror?: () => void;
    onload?: () => void;
    open() {}
    setRequestHeader() {}
    send(text: string) {
      requests.push(JSON.parse(text) as UploadRequest);
      const outcome = outcomes.shift();
      if (!outcome) throw Error('MISSING_UPLOAD_OUTCOME');
      if (outcome.networkError) {
        this.onerror?.();
        return;
      }
      this.status = outcome.status ?? 200;
      this.responseText = JSON.stringify(outcome.body);
      this.onload?.();
    }
  }
  class Reader {
    result = '';
    onload?: () => void;
    readAsDataURL(file: SelectedFile) {
      this.result = 'data:' + file.type + ';base64,' + file.contentBase64;
      this.onload?.();
    }
  }
  const fetch = vi.fn(async (path: string) => {
    if (path === '/auth/session')
      return Response.json({ csrfToken: 'synthetic-csrf' });
    if (path === '/api/citation-account')
      return Response.json({ id: 'synthetic-owner' });
    if (path.startsWith('/api/citation-imports/')) {
      const id = path.slice('/api/citation-imports/'.length);
      receiptReads.push(id);
      const choices = receiptOutcomes.get(id);
      const result =
        choices && choices.length > 1 ? choices.shift() : choices?.[0];
      if (!result) throw Error('MISSING_RECEIPT_OUTCOME');
      if (result.networkError) throw Error('SYNTHETIC_NETWORK_FAILURE');
      return Response.json(result.body, { status: result.status ?? 200 });
    }
    const catalog = path.startsWith('/api/citation-projects?');
    if (failRefresh === (catalog ? 'catalog' : 'detail'))
      return Response.json({ code: 'STORAGE_UNAVAILABLE' }, { status: 503 });
    return Response.json(
      catalog ? { projects: [project] } : { project, snapshots },
    );
  });
  new Script(projectPageScript).runInNewContext({
    document: {
      getElementById: el,
      createElement: (tag: string) => new Element(tag),
    },
    Option: class extends Element {
      constructor(text: string, value: string) {
        super('', value);
        this.textContent = text;
      }
    },
    location: {
      pathname: '/projects' + (snapshots.length ? '/' + project.id : ''),
      assign() {},
    },
    history: {
      replaceState: (_state: unknown, _title: string, path: string) => {
        replaced.push(path);
      },
    },
    crypto: { randomUUID },
    AbortSignal,
    FileReader: Reader,
    XMLHttpRequest: Upload,
    setInterval: (callback: () => void) => {
      interval = callback;
      return 1;
    },
    clearInterval() {
      interval = undefined;
      intervalCleared = true;
    },
    addEventListener() {},
    confirm: () => false,
    fetch,
  });
  await vi.waitFor(() =>
    expect(el('message').textContent).toBe(
      'Choose a project or import a selected draft.',
    ),
  );
  return {
    el,
    requests,
    outcomes,
    replaced,
    receiptReads,
    receiptOutcomes,
    intervalCleared: () => intervalCleared,
    poll: async () => {
      interval?.();
      await new Promise<void>((resolve) => setImmediate(resolve));
    },
    failRefresh: (value: 'catalog' | 'detail') => {
      failRefresh = value;
    },
    select: () => {
      el('file').files = [selectedFile];
    },
    submit: () => el('upload').dispatch('submit'),
  };
}

it('keeps automatic target resolution, a lost-response retry key and the selected file through a target question', async () => {
  const h = await harness();
  h.select();
  h.outcomes.push(
    { networkError: true },
    {
      body: {
        status: 'needs_target',
        reason: 'target_required',
        projects: [project],
      },
    },
    created,
  );
  await h.submit();
  expect(h.el('file').files).toEqual([selectedFile]);
  await h.submit();
  expect(h.requests).toHaveLength(2);
  expect(h.requests[0]!.input.idempotencyKey).toBe(
    h.requests[1]!.input.idempotencyKey,
  );
  for (const request of h.requests) {
    expect(request.input).not.toHaveProperty('projectId');
    expect(request.input).not.toHaveProperty('newProject');
  }
  expect(h.el('target').value).toBe('');
  expect(h.el('file').files).toEqual([selectedFile]);
  expect(h.el('upload-status').textContent).toContain('Destination required');
  h.el('target').value = 'new';
  await h.submit();
  expect(h.requests[2]!.input).toMatchObject({ newProject: true });
  expect(h.requests[2]!.input.idempotencyKey).not.toBe(
    h.requests[1]!.input.idempotencyKey,
  );
  expect(h.el('file').files).toEqual([]);
  expect(h.el('upload-status').textContent).toContain(receipt.id);
});

it.each(['catalog', 'detail'] as const)(
  'preserves a successful intake receipt when the post-upload %s refresh fails',
  async (target) => {
    const h = await harness();
    h.select();
    h.failRefresh(target);
    h.outcomes.push(created);
    await h.submit();
    expect(h.requests).toHaveLength(1);
    expect(h.el('upload-status').textContent).toBe(
      'Import created · Queued · ' + receipt.id,
    );
    expect(h.el('message').textContent).toBe(
      'Draft stored. The project view could not refresh. Reload this page to see the saved import.',
    );
    expect(h.el('file').files).toEqual([]);
    expect(h.replaced).toEqual(['/projects/' + project.id]);
    expect(
      h.el('upload-status').textContent + h.el('message').textContent,
    ).not.toMatch(/Upload did not|Retry keeps/);
    expect(h.el('submit')).toMatchObject({ disabled: false });
  },
);

it('retires a missing first receipt and updates the next one without resurrecting either from stale detail metadata', async () => {
  const snapshots = pendingSnapshots(2),
    h = await harness(snapshots),
    [missing, valid] = snapshots;
  h.receiptOutcomes.set(missing!.importId, [
    { status: 404, body: { code: 'NOT_FOUND' } },
  ]);
  h.receiptOutcomes.set(valid!.importId, [
    { body: { id: valid!.importId, state: 'ready' } },
  ]);
  await h.poll();
  expect(h.receiptReads).toEqual([missing!.importId, valid!.importId]);
  expect(h.el('upload-status').textContent).toBe(
    'Import ' + valid!.importId + ' · Text ready',
  );
  await h.poll();
  expect(h.receiptReads).toHaveLength(2);
});

it('retries a transient receipt failure while updating later receipts in the same bounded cycle', async () => {
  const snapshots = pendingSnapshots(2),
    h = await harness(snapshots),
    [retry, valid] = snapshots;
  h.receiptOutcomes.set(retry!.importId, [
    { networkError: true },
    { body: { id: retry!.importId, state: 'ready' } },
  ]);
  h.receiptOutcomes.set(valid!.importId, [
    { body: { id: valid!.importId, state: 'partial' } },
  ]);
  await h.poll();
  expect(h.receiptReads).toEqual([retry!.importId, valid!.importId]);
  expect(h.el('upload-status').textContent).toContain('Text ready with limits');
  await h.poll();
  expect(h.receiptReads).toEqual([
    retry!.importId,
    valid!.importId,
    retry!.importId,
  ]);
  expect(h.el('upload-status').textContent).toBe(
    'Import ' + retry!.importId + ' · Text ready',
  );
});

it('rotates five persistent transient failures so the sixth receipt gets polled and attempts stay bounded', async () => {
  const snapshots = pendingSnapshots(6),
    h = await harness(snapshots);
  for (const snapshot of snapshots.slice(0, 5))
    h.receiptOutcomes.set(snapshot.importId, [
      { status: 503, body: { code: 'STORAGE_UNAVAILABLE' } },
    ]);
  const sixth = snapshots[5]!;
  h.receiptOutcomes.set(sixth.importId, [
    { body: { id: sixth.importId, state: 'ready' } },
  ]);
  await h.poll();
  expect(h.receiptReads).toEqual(
    snapshots.slice(0, 5).map((snapshot) => snapshot.importId),
  );
  await h.poll();
  expect(h.receiptReads).toHaveLength(10);
  expect(h.receiptReads[5]).toBe(sixth.importId);
  expect(h.el('upload-status').textContent).toBe(
    'Import ' + sixth.importId + ' · Text ready',
  );
  await h.poll();
  expect(h.receiptReads).toHaveLength(15);
  for (const snapshot of snapshots.slice(0, 5))
    expect(
      h.receiptReads.filter((id) => id === snapshot.importId).length,
    ).toBeGreaterThanOrEqual(2);
  expect(h.receiptReads.filter((id) => id === sixth.importId)).toHaveLength(1);
});

it('keeps a successful receipt status distinct from a later detail-refresh failure', async () => {
  const snapshots = pendingSnapshots(1),
    h = await harness(snapshots),
    id = snapshots[0]!.importId;
  h.receiptOutcomes.set(id, [{ body: { id, state: 'ready' } }]);
  h.failRefresh('detail');
  await h.poll();
  expect(h.el('upload-status').textContent).toBe(
    'Import ' + id + ' · Text ready',
  );
  expect(h.el('message').textContent).toBe(
    'Import status updated. The project view could not refresh. Reload this page to see the latest details.',
  );
  await h.poll();
  expect(h.receiptReads).toEqual([id]);
});

it('pauses polling for sign-in when the session expires instead of attempting later private receipts', async () => {
  const snapshots = pendingSnapshots(2),
    h = await harness(snapshots),
    id = snapshots[0]!.importId;
  h.receiptOutcomes.set(id, [{ status: 401, body: { code: 'UNAUTHORIZED' } }]);
  await h.poll();
  expect(h.receiptReads).toEqual([id]);
  expect(h.intervalCleared()).toBe(true);
  expect(h.el('message').textContent).toBe(
    'Your session expired. Reload this page to sign in again.',
  );
  await h.poll();
  expect(h.receiptReads).toEqual([id]);
});
