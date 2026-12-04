import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { expect, it, vi } from 'vitest';
import {
  reviewPageHtml,
  reviewPageScript,
} from '../../src/citation-projects/review-view.js';
import { paperPageScript } from '../../src/citation-projects/supporting-papers-view.js';
import {
  escapePortalText,
  projectPageHtml,
  projectPageScript,
} from '../../src/citation-projects/view.js';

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
  href = '';
  hidden = false;
  disabled = false;
  onclick?: Listener;
  attributes: Record<string, string> = {};
  readonly focus = vi.fn();
  readonly scrollIntoView = vi.fn();
  setAttribute(key: string, value: string) {
    this.attributes[key] = value;
  }
  set innerHTML(_value: string) {
    throw Error('UNSAFE_HTML');
  }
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
  timeout?: true;
  delayMs?: number;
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
  mediaType?: string;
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
type ProjectFixture = typeof project & {
  activeSnapshotId?: string;
  updatedAt?: string;
};
interface PortalFixtures {
  project?: ProjectFixture;
  catalog?: ProjectFixture[];
  drafts?: Record<string, PendingSnapshot[]>;
  reviews?: Outcome[];
  projectListOnly?: boolean;
  clipboardFails?: boolean;
}

async function harness(
  snapshots: PendingSnapshot[] = [],
  activeSnapshotId?: string,
  options: PortalFixtures = {},
) {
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
  const ownedProject = {
    ...(options.project ?? project),
    ...(activeSnapshotId ? { activeSnapshotId } : {}),
  };
  const reviewRequests: string[] = [];
  const copied = vi.fn<(request: string) => Promise<void>>(async () => {
    if (options.clipboardFails) throw Error('Clipboard unavailable');
  });
  const navigated: string[] = [];
  const transports: Upload[] = [];
  let failRefresh: 'catalog' | 'detail' | undefined;
  let interval: (() => void) | undefined,
    intervalCleared = false;
  const receiptReads: string[] = [],
    receiptOutcomes = new Map<string, Outcome[]>();
  class Upload {
    upload: {
      onprogress?: (event: {
        lengthComputable: boolean;
        loaded: number;
        total: number;
      }) => void;
      onload?: () => void;
    } = {};
    timeout = 0;
    status = 0;
    responseText = '';
    onerror?: () => void;
    ontimeout?: () => void;
    onload?: () => void;
    open() {}
    setRequestHeader() {}
    send(text: string) {
      requests.push(JSON.parse(text) as UploadRequest);
      transports.push(this);
      const outcome = outcomes.shift();
      if (!outcome) throw Error('MISSING_UPLOAD_OUTCOME');
      let finished = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        if (outcome.timeout) this.ontimeout?.();
        else if (outcome.networkError) this.onerror?.();
        else {
          this.status = outcome.status ?? 200;
          this.responseText = JSON.stringify(outcome.body);
          this.onload?.();
        }
      };
      if (outcome.delayMs) {
        timeout = setTimeout(() => {
          if (finished) return;
          finished = true;
          this.ontimeout?.();
        }, this.timeout);
        setTimeout(finish, outcome.delayMs);
      } else finish();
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
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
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
    if (path.includes('/chat-reviews?')) {
      reviewRequests.push(path);
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('same-origin');
      const response = options.reviews?.shift();
      if (!response)
        return Response.json({ code: 'REVIEW_NOT_FOUND' }, { status: 404 });
      if (typeof response.body === 'string')
        return new Response(response.body, { status: response.status ?? 200 });
      return Response.json(response.body, { status: response.status ?? 200 });
    }
    const catalog = path.startsWith('/api/citation-projects?');
    if (failRefresh === (catalog ? 'catalog' : 'detail'))
      return Response.json({ code: 'STORAGE_UNAVAILABLE' }, { status: 503 });
    return Response.json(
      catalog
        ? { projects: options.catalog ?? [ownedProject] }
        : {
            project:
              options.catalog?.find((item) => path.endsWith('/' + item.id)) ??
              ownedProject,
            snapshots: options.drafts?.[path.split('/').at(-1)!] ?? snapshots,
          },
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
      pathname:
        '/projects' +
        (!options.projectListOnly && snapshots.length
          ? '/' + ownedProject.id
          : ''),
      assign(path: string) {
        navigated.push(path);
      },
    },
    navigator: { clipboard: { writeText: copied } },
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
    copied,
    navigated,
    reviewRequests,
    requests,
    outcomes,
    transports,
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

it('explains preserved unlinked files and normal recovery from an older blocked ZIP receipt', async () => {
  const snapshots = [
    {
      id: randomUUID(),
      importId: randomUUID(),
      projectId: project.id,
      filename: 'source.zip',
      mediaType: 'application/zip',
      state: 'blocked',
      limitations: [
        'SOURCE_SELECTION_LIMIT:choose at most 40 files',
        'SOURCE_UNLINKED_FILES:168',
      ],
    },
  ];
  const h = await harness(snapshots, snapshots[0]!.id);
  const texts = h
    .el('snapshots')
    .children.flatMap((item) => [
      item.textContent,
      ...item.children.map((child) => child.textContent),
    ])
    .join(' ');
  expect(texts).toContain('168 unlinked TeX/BibTeX files are preserved');
  expect(texts).toContain(
    'select the original ZIP again, choose Create a new project',
  );
  expect(texts).toContain('original versions are kept');
});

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
  expect(h.el('upload-status').textContent).toContain('Draft stored');
});

it('keeps an upload active past one minute and separates transfer progress from a delayed intake confirmation', async () => {
  vi.useFakeTimers();
  try {
    const h = await harness();
    h.select();
    h.outcomes.push({ ...created, delayMs: 75000 });
    const completed = h.submit();
    await vi.advanceTimersByTimeAsync(0);
    const transfer = h.transports[0]!;
    transfer.upload.onprogress?.({
      lengthComputable: true,
      loaded: 25,
      total: 100,
    });
    expect(h.el('upload-status').textContent).toContain('25% sent');
    await vi.advanceTimersByTimeAsync(61000);
    expect(h.el('submit')).toMatchObject({ disabled: true });
    expect(h.el('file').files).toEqual([selectedFile]);
    expect(h.replaced).toEqual([]);
    transfer.upload.onload?.();
    expect(h.el('upload-status').textContent).toBe(
      'Upload sent. Waiting for RAi to confirm it…',
    );
    expect(h.el('upload-status').textContent).not.toContain('Draft stored');
    await vi.advanceTimersByTimeAsync(14000);
    await completed;
    expect(h.el('upload-status').textContent).toContain('Draft stored');
    expect(h.replaced).toEqual(['/projects/' + project.id]);
    expect(h.el('submit')).toMatchObject({ disabled: false });
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});

it('retains the file and exact upload identity after an uncertain timeout and reuses it on retry', async () => {
  const h = await harness();
  h.select();
  h.el('target').value = 'new';
  h.outcomes.push({ timeout: true }, created);
  await h.submit();
  expect(h.el('file').files).toEqual([selectedFile]);
  expect(h.el('upload-status').textContent).toContain('before RAi confirmed');
  expect(h.el('upload-status').textContent).not.toContain('Draft stored');
  expect(h.el('submit')).toMatchObject({ disabled: false });
  await h.submit();
  expect(h.requests).toHaveLength(2);
  expect(h.requests[1]!.input).toEqual(h.requests[0]!.input);
  expect(h.el('upload-status').textContent).toContain('Draft stored');
});

it('distinguishes the legacy source path from saved native PDF reviews and escapes shared text in both HTML views', () => {
  for (const html of [projectPageHtml, reviewPageHtml]) {
    expect(html).toContain(
      'This portal&#39;s review page is the legacy LaTeX/BibTeX source-review path.',
    );
    expect(html).toContain(
      'Native PDF reviews and decisions are saved in ChatGPT&#39;s RAi app and are not shown here yet.',
    );
    expect(html).toContain(
      'rai-review.html contains page-anchored recommendations and all decisions.',
    );
    expect(html).not.toContain("ChatGPT's RAi app");
  }
  for (const asset of [
    projectPageHtml,
    projectPageScript,
    reviewPageHtml,
    reviewPageScript,
  ])
    expect(asset).not.toMatch(
      /chat-only|do not update this platform|reading in ChatGPT only/i,
    );
  expect(escapePortalText(`<'"&>`)).toBe('&lt;&#39;&quot;&amp;&gt;');
});

it('explains where manuscript PDF reviews are saved before upload and on the existing project', async () => {
  const snapshot = {
    ...pendingSnapshots(1)[0]!,
    state: 'partial',
    mediaType: 'application/pdf',
  };
  const h = await harness([snapshot], snapshot.id);
  const entry = h.el('project-next-action');
  expect(entry.children[0]).toMatchObject({
    textContent: 'Read PDF in ChatGPT',
    href: '/projects/' + project.id + '/review',
  });
  expect(entry.children[1]!.textContent).toContain(
    "Native PDF reviews and decisions are saved in ChatGPT's RAi app and are not shown here yet.",
  );
  h.select();
  await h.el('file').dispatch('change');
  expect(h.el('file-guidance').textContent).toContain(
    'rai-review.html contains page-anchored recommendations and all decisions.',
  );
  h.el('file').files = [
    { ...selectedFile, name: 'source.zip', type: 'application/zip' },
  ];
  await h.el('file').dispatch('change');
  expect(h.el('file-guidance').textContent).toContain(
    'source ZIP for the legacy source review',
  );
  expect(h.el('file-guidance').textContent).not.toContain(
    'Native PDF reviews and decisions',
  );
  expect(h.requests).toEqual([]);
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
      'Import created · Queued · Draft stored',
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
  expect(h.el('upload-status').textContent).toBe('Import status · Text ready');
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
  expect(h.el('upload-status').textContent).toBe('Import status · Text ready');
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
  expect(h.el('upload-status').textContent).toBe('Import status · Text ready');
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
  expect(h.el('upload-status').textContent).toBe('Import status · Text ready');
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

it('places review status, progress and findings before the supporting-paper form', () => {
  const order = [
    'id="draft"',
    'id="status"',
    'id="progress-heading"',
    'id="findings-heading"',
    'id="paper-section"',
    '<form id="paper-upload">',
  ].map((marker) => reviewPageHtml.indexOf(marker));
  expect(order[0]).toBeGreaterThan(-1);
  for (let index = 1; index < order.length; index++)
    expect(order[index]).toBeGreaterThan(order[index - 1]!);
  expect(reviewPageHtml).toContain(
    'id="manage-supporting-papers" href="#papers-heading"',
  );
  expect(reviewPageHtml).toContain('id="papers-heading" tabindex="-1"');
  expect(reviewPageHtml).toContain('Paper identity (supplied by you)');
  expect(reviewPageHtml).toContain(
    '<fieldset id="paper-metadata" hidden disabled>',
  );
  expect(reviewPageHtml).toContain(
    '<input id="paper-title" maxlength="1000" required>',
  );
  expect(reviewPageHtml).toContain(
    'Upload permitted, searchable PDFs up to 10 MB each. RAi extracts up to 20 pages of text across 10 supporting papers and up to 40,000 text characters per PDF. Larger or incomplete extractions are marked partial. No OCR.',
  );
});

class PaperElement extends Element {
  dataset: Record<string, string> = {};
  required = false;
  checked = false;
  open = false;
  validationMessage = '';
  get options() {
    return this.children;
  }
  get childElementCount() {
    return this.children.length;
  }
  setCustomValidity(message: string) {
    this.validationMessage = message;
  }
  insertBefore(item: Element, before: Element) {
    this.children.splice(this.children.indexOf(before), 0, item);
  }
}

const paperFilename = '<img src=x onerror=alert(1)>.pdf';
const paperTitle = '<b>Compiler study</b>';
const paperFence = {
  snapshotId: '70000000-0000-4000-8000-000000000001',
  expectedVersion: 3,
  sourceGeneration: 4,
};
const storedPaper = {
  id: '80000000-0000-4000-8000-000000000001',
  filename: paperFilename,
  identity: {
    title: paperTitle,
    bibliographyKey: 'study',
    authors: ['J. Researcher'],
    year: 2026,
    doi: '10.1234/study',
  },
  projection: {
    status: 'partial',
    limitations: ['TEXT_LIMIT', 'PAGE_LIMIT', 'Text only.'],
    extraction: {
      text: '<i>Exact page text.</i>',
      locators: [{ label: 'page 1', start: 0, end: 23 }],
      pageCoverage: { totalPages: 2, emptyPages: [2] },
    },
  },
};

async function paperHarness(
  papers: (Omit<typeof storedPaper, 'projection'> & {
    projection: Omit<typeof storedPaper.projection, 'extraction'> & {
      extraction: typeof storedPaper.projection.extraction | null;
      errorCode?: string;
    };
  })[] = [],
) {
  const elements = new Map<string, PaperElement>();
  const el = (id: string) => {
    let value = elements.get(id);
    if (!value) {
      value = new PaperElement(id);
      elements.set(id, value);
    }
    return value;
  };
  class Option extends PaperElement {
    constructor(label: string, value: string) {
      super('option', value);
      this.textContent = label;
    }
  }
  el('paper-bib').append(
    new Option('Choose a bibliography entry or enter details', ''),
    new Option('Enter paper details', 'details'),
  );
  el('paper-bib').required = true;
  el('paper-title').required = true;
  el('paper-metadata').hidden = true;
  el('paper-metadata').disabled = true;
  el('manage-supporting-papers').hidden = true;
  el('paper-section').hidden = true;
  let evidenceNeededChanged = () => {};
  class Reader {
    result = '';
    onload?: () => void;
    readAsDataURL(file: SelectedFile) {
      this.result = 'data:' + file.type + ';base64,' + file.contentBase64;
      this.onload?.();
    }
  }
  const writes: { method: string; path: string; body: unknown }[] = [];
  const reload = vi.fn();
  const base = '/api/citation-projects/' + project.id + '/papers';
  const fetch = vi.fn(async (path: string, options: RequestInit) => {
    if (path === '/auth/session')
      return Response.json({ csrfToken: 'fixture' });
    if (path !== base && !path.startsWith(base + '/'))
      throw Error('UNEXPECTED_REQUEST');
    if (options.method === 'GET') {
      return Response.json({
        ...paperFence,
        papers,
        bibliography: [
          { key: 'study', doi: '10.1234/study', title: paperTitle },
        ],
        sections: [],
      });
    }
    writes.push({
      path,
      method: options.method!,
      body: JSON.parse(options.body as string),
    });
    return Response.json({ code: 'PROCESSING_CONFLICT' }, { status: 409 });
  });
  new Script(paperPageScript).runInNewContext({
    document: {
      getElementById: el,
      createElement: (tag: string) => new PaperElement(tag),
    },
    location: { pathname: '/projects/' + project.id + '/review', reload },
    MutationObserver: class {
      constructor(callback: () => void) {
        evidenceNeededChanged = callback;
      }
      observe() {}
    },
    FileReader: Reader,
    Option,
    AbortSignal,
    confirm: () => true,
    fetch,
  });
  await vi.waitFor(() =>
    expect(el('manage-supporting-papers').hidden).toBe(false),
  );
  return {
    el,
    writes,
    reload,
    base,
    evidenceNeeded(needed: boolean) {
      el('findings').dataset.evidenceNeeded = String(needed);
      evidenceNeededChanged();
    },
  };
}

it('opens and focuses paper management and offers one add action when findings lack evidence and no papers are attached', async () => {
  const h = await paperHarness();
  const action = h.el('manage-supporting-papers');
  expect(action.textContent).toBe('Manage supporting papers');
  expect(h.el('paper-management').open).toBe(false);
  h.evidenceNeeded(true);
  expect(action.textContent).toBe('Add a supporting paper');
  const preventDefault = vi.fn();
  await action.onclick!({ preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(h.el('paper-management').open).toBe(true);
  expect(h.el('papers-heading').focus).toHaveBeenCalledWith({
    preventScroll: true,
  });
  expect(h.el('papers-heading').scrollIntoView).toHaveBeenCalledWith({
    block: 'start',
  });
  expect(action.attributes['aria-expanded']).toBe('true');
  h.evidenceNeeded(false);
  expect(action.textContent).toBe('Manage supporting papers');
});

it('keeps the single bibliography choice explicit, reveals required manual fields, and retains a failed upload', async () => {
  const h = await paperHarness();
  const bib = h.el('paper-bib'),
    metadata = h.el('paper-metadata');
  expect(bib.required).toBe(true);
  expect(bib.value).toBe('');
  expect(bib.options.map((item) => [item.value, item.textContent])).toEqual([
    ['', 'Choose a bibliography entry or enter details'],
    ['bib:study', paperTitle + ' (study)'],
    ['details', 'Enter paper details'],
  ]);
  expect(metadata.hidden).toBe(true);
  expect(metadata.disabled).toBe(true);
  h.el('paper-file').files = [selectedFile];
  h.el('paper-permitted').checked = true;
  await h.el('paper-upload').dispatch('submit');
  expect(h.writes).toHaveLength(0);

  bib.value = 'details';
  await bib.dispatch('change');
  expect(metadata.hidden).toBe(false);
  expect(metadata.disabled).toBe(false);
  expect(h.el('paper-title').required).toBe(true);
  expect(h.el('paper-doi').required).toBe(true);
  expect(h.el('paper-doi').validationMessage).toBe(
    'Enter a DOI or a versioned arXiv ID.',
  );
  h.el('paper-arxiv').value = '2612.01234v1';
  await h.el('paper-arxiv').dispatch('input');
  expect(h.el('paper-doi').required).toBe(false);
  expect(h.el('paper-doi').validationMessage).toBe('');
  h.el('paper-title').value = paperTitle;
  await h.el('paper-upload').dispatch('submit');
  expect(h.writes[0]).toEqual({
    path: h.base,
    method: 'POST',
    body: {
      input: {
        ...paperFence,
        filename: selectedFile.name,
        permitted: true,
        metadata: {
          title: paperTitle,
          authors: [],
          year: null,
          doi: null,
          arxivId: '2612.01234v1',
        },
      },
      contentBase64: selectedFile.contentBase64,
    },
  });
  expect(h.el('paper-status').textContent).toBe(
    'Another PDF is being read. Wait a moment and retry.',
  );
  expect(h.el('paper-title').value).toBe(paperTitle);
  expect(h.el('paper-file').files).toEqual([selectedFile]);
  expect(h.el('paper-arxiv').value).toBe('2612.01234v1');
  expect(bib.value).toBe('details');
  expect(h.reload).not.toHaveBeenCalled();

  bib.value = 'bib:study';
  await bib.dispatch('change');
  expect(metadata.hidden).toBe(true);
  expect(metadata.disabled).toBe(true);
  await h.el('paper-upload').dispatch('submit');
  expect(h.writes[1]!.body).toEqual({
    input: {
      ...paperFence,
      filename: selectedFile.name,
      permitted: true,
      bibliographyKey: 'study',
    },
    contentBase64: selectedFile.contentBase64,
  });
});

it('renders paper data as text and keeps replace and remove behind the existing fence', async () => {
  const h = await paperHarness([storedPaper]);
  h.evidenceNeeded(true);
  expect(h.el('manage-supporting-papers').textContent).toBe(
    'Manage supporting papers',
  );
  const listItem = h.el('papers').children[0] as PaperElement;
  expect(listItem.children[0]!.textContent).toBe(paperTitle);
  expect(listItem.children[1]!.textContent).toBe(
    paperFilename + ' · Partial text extracted · identity supplied by you',
  );
  expect(
    listItem.children.some(
      (item) => item.textContent === 'Available physical pages: 1 of 2',
    ),
  ).toBe(true);
  expect(
    listItem.children.some((item) => item.textContent === 'No text on pages 2'),
  ).toBe(true);
  const inspected = listItem.children.find(
    (item) => item.children[0]?.textContent === 'Inspect available page text',
  )!;
  expect(inspected.children[2]!.textContent).toBe(
    storedPaper.projection.extraction.text,
  );
  const technical = listItem.children.find(
    (item) => item.children[0]?.textContent === 'Technical details',
  )!;
  expect(technical.children.slice(1).map((item) => item.textContent)).toEqual([
    'TEXT_LIMIT',
    'PAGE_LIMIT',
  ]);

  const replace = listItem.children.find(
    (item) => item.textContent === 'Replace PDF',
  ) as PaperElement;
  await replace.onclick!({ preventDefault() {} });
  expect(h.el('paper-form-title').textContent).toBe('Replace ' + paperFilename);
  expect(h.el('paper-bib').value).toBe('');
  expect(h.el('paper-metadata').hidden).toBe(true);
  h.el('paper-bib').value = 'bib:study';
  await h.el('paper-bib').dispatch('change');
  h.el('paper-file').files = [selectedFile];
  h.el('paper-permitted').checked = true;
  await h.el('paper-upload').dispatch('submit');
  expect(h.writes[0]!.body).toEqual({
    input: {
      ...paperFence,
      filename: selectedFile.name,
      permitted: true,
      bibliographyKey: 'study',
      replaceId: storedPaper.id,
    },
    contentBase64: selectedFile.contentBase64,
  });

  const remove = listItem.children.find(
    (item) => item.textContent === 'Remove paper',
  ) as PaperElement;
  await remove.onclick!({ preventDefault() {} });
  expect(h.writes[1]).toEqual({
    method: 'DELETE',
    path: h.base + '/' + storedPaper.id,
    body: paperFence,
  });
});

interface ReviewListFixture {
  schemaVersion: string;
  project: {
    id: string;
    title: string;
    activeSnapshotId: string;
    sourceGeneration: number;
  };
  reviews: {
    handle: string;
    version: number;
    savedAt: string;
    manuscript: { name: string; format: 'pdf' | 'latex' };
    sourceStatus: 'current' | 'stale';
  }[];
  nextCursor: string | null;
}

function readListFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(
        '../../docs/plans/chatgpt-ux-20261204/fixtures/review-list-' +
          name +
          '.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as unknown;
}
const currentList = readListFixture('current') as ReviewListFixture;
const staleList = readListFixture('stale') as ReviewListFixture;
const catalogProject = {
  ...project,
  ...currentList.project,
  updatedAt: '2026-12-04T10:15:00Z',
};
const draft = {
  ...pendingSnapshots(1)[0]!,
  id: catalogProject.activeSnapshotId,
  projectId: catalogProject.id,
  filename: 'calibration.zip',
  mediaType: 'application/zip',
  state: 'ready',
};
const firstReviewPagePath =
  '/api/citation-projects/' + catalogProject.id + '/chat-reviews?limit=10';

function listHarness(reviews: Outcome[], options: PortalFixtures = {}) {
  return harness([draft], draft.id, {
    project: catalogProject,
    reviews,
    ...options,
  });
}
const clickEvent = { preventDefault() {} };

it('brings the selected project detail and next action above import and owned projects and focuses its heading', async () => {
  const detail = projectPageHtml.indexOf('id="detail-heading" tabindex="-1"');
  expect(detail).toBeGreaterThan(0);
  expect(detail).toBeLessThan(projectPageHtml.indexOf('id="upload-heading"'));
  expect(detail).toBeLessThan(projectPageHtml.indexOf('id="projects-heading"'));
  const h = await listHarness([{ body: readListFixture('empty') }]);
  expect(h.el('detail-heading').textContent).toBe(catalogProject.title);
  expect(h.el('detail-heading').focus).toHaveBeenCalledWith({
    preventScroll: true,
  });
  expect(h.el('detail-heading').scrollIntoView).toHaveBeenCalledWith({
    block: 'start',
  });
  expect(h.el('current-draft').textContent).toBe(
    'Current draft: calibration.zip · LaTeX',
  );
  expect(h.el('last-changed').textContent).toBe(
    'Last changed 4 Dec 2026, 10:15:00 UTC',
  );
  expect(h.el('project-next-action').children[0]!.textContent).toBe(
    'Open citation review',
  );
  expect(h.el('last-changed').textContent).not.toContain('Last reviewed');
  expect(reviewPageHtml).toContain('Legacy saved reports');
});

it('distinguishes identical project titles using the current filename and last-changed time', async () => {
  const second = {
    ...catalogProject,
    id: '00000000-0000-4000-8000-000000000052',
    activeSnapshotId: '00000000-0000-4000-8000-000000000053',
    updatedAt: '2026-12-04T11:15:00Z',
  };
  const nextDraft = {
    ...draft,
    id: second.activeSnapshotId,
    projectId: second.id,
    filename: 'extended.pdf',
  };
  const h = await listHarness([{ body: currentList }], {
    catalog: [catalogProject, second],
    drafts: { [second.id]: [nextDraft] },
  });
  const rows = h.el('projects').children;
  expect(rows).toHaveLength(2);
  expect(rows[0]!.children[0]!.textContent).toBe(
    rows[1]!.children[0]!.textContent,
  );
  expect(rows[0]!.children[1]!.textContent).toBe(
    ' — calibration.zip · Last changed 4 Dec 2026, 10:15:00 UTC',
  );
  await vi.waitFor(() =>
    expect(rows[1]!.children[1]!.textContent).toBe(
      ' — extended.pdf · Last changed 4 Dec 2026, 11:15:00 UTC',
    ),
  );
  expect(rows[1]!.children[0]!.href).toBe('/projects/' + second.id);
  expect(h.el('target').children[4]!.textContent).toContain(
    'extended.pdf · Last changed',
  );
});

it('renders a current saved review as text and copies only human-readable review identifiers', async () => {
  const payload = structuredClone(currentList);
  const name = '<img src=x onerror=alert(1)> Manuscript';
  payload.reviews[0]!.manuscript = { name, format: 'pdf' };
  const h = await listHarness([{ body: payload }]);
  await vi.waitFor(() =>
    expect(h.el('saved-chatgpt-items').children).toHaveLength(1),
  );
  const row = h.el('saved-chatgpt-items').children[0]!;
  expect(h.reviewRequests).toEqual([firstReviewPagePath]);
  expect(row.children[0]).toMatchObject({ id: 'strong', textContent: name });
  expect(row.children[1]!.textContent).toBe(
    'PDF · Saved 4 Dec 2026, 10:00:00 UTC · Current',
  );
  const [copy, link] = row.children[2]!.children;
  expect(copy!.textContent).toBe('Continue in ChatGPT');
  expect(link).toMatchObject({
    textContent: 'Open ChatGPT',
    href: 'https://chatgpt.com/',
  });
  await copy!.onclick!(clickEvent);
  const request = h.copied.mock.calls[0]![0];
  expect(request).toContain(
    'Use RAi to reopen my saved review of "' +
      name +
      '" from 4 Dec 2026, 10:00:00 UTC in project "' +
      catalogProject.title +
      '".',
  );
  expect(request).not.toContain(currentList.reviews[0]!.handle);
  expect(request).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|https?:\/\//i);
  expect(h.el('saved-chatgpt-copy').textContent).toContain('Request copied.');
});

it('offers a fresh ChatGPT review for stale history and exposes a manual copy if the clipboard is unavailable', async () => {
  const h = await listHarness([{ body: staleList }], { clipboardFails: true });
  await vi.waitFor(() =>
    expect(h.el('saved-chatgpt-items').children).toHaveLength(1),
  );
  const row = h.el('saved-chatgpt-items').children[0]!;
  expect(row.children[1]!.textContent).toBe(
    'LaTeX · Saved 4 Dec 2026, 10:00:00 UTC · Source changed – history only',
  );
  expect(row.children[2]!.textContent).toContain(
    'Decisions are kept as history.',
  );
  const copy = row.children[3]!.children[0]!;
  expect(copy.textContent).toBe('Start a fresh review');
  await copy.onclick!(clickEvent);
  const request = h.copied.mock.calls[0]![0];
  expect(request).toBe(
    'Use RAi to start a fresh review of the current draft in project "' +
      catalogProject.title +
      '". Keep the older review and its decisions as history.',
  );
  expect(request).not.toContain(staleList.reviews[0]!.handle);
  expect(h.el('saved-chatgpt-copy').textContent).toContain(request);
});

it.each([
  [
    200,
    readListFixture('empty'),
    'No saved ChatGPT reviews for this project yet.',
  ],
  [
    200,
    readListFixture('tool-result'),
    "Saved ChatGPT reviews aren't available on this server yet.",
  ],
  [
    401,
    { code: 'UNAUTHORIZED' },
    'Your session expired. Sign in again to see saved ChatGPT reviews.',
  ],
  [
    404,
    { code: 'REVIEW_NOT_FOUND' },
    "Saved ChatGPT reviews aren't available on this server yet.",
  ],
  [
    404,
    '<html>Route not found</html>',
    "Saved ChatGPT reviews aren't available on this server yet.",
  ],
] as const)(
  'handles a %s list response without losing the project detail',
  async (status, body, message) => {
    const h = await listHarness([{ status, body }]);
    await vi.waitFor(() =>
      expect(h.el('saved-chatgpt-status').textContent).toBe(message),
    );
    expect(h.el('saved-chatgpt-items').children).toHaveLength(0);
    expect(h.el('detail').hidden).toBe(false);
    expect(h.navigated).toEqual([]);
    if (status === 401)
      expect(h.el('saved-chatgpt-status').children.at(-1)!.href).toBe(
        '/auth/login?returnTo=' +
          encodeURIComponent('/projects/' + catalogProject.id),
      );
  },
);

it('follows an opaque cursor and restarts at the first page after a list-changed response', async () => {
  const cursor = 'next /+?';
  const h = await listHarness([
    { body: { ...currentList, nextCursor: cursor } },
    { status: 409, body: readListFixture('changed') },
    { body: { ...currentList, nextCursor: cursor } },
    { body: staleList },
  ]);
  const action = h.el('saved-chatgpt-action');
  await vi.waitFor(() => expect(action.textContent).toBe('Show more'));
  await action.onclick!(clickEvent);
  expect(h.el('saved-chatgpt-status').textContent).toBe(
    'The saved reviews changed. Refresh the list.',
  );
  expect(h.el('saved-chatgpt-items').children).toHaveLength(0);
  expect(action.textContent).toBe('Refresh');
  await action.onclick!(clickEvent);
  expect(action.textContent).toBe('Show more');
  await action.onclick!(clickEvent);
  expect(h.el('saved-chatgpt-items').children).toHaveLength(2);
  expect(action.hidden).toBe(true);
  expect(h.reviewRequests).toEqual([
    firstReviewPagePath,
    firstReviewPagePath + '&after=' + encodeURIComponent(cursor),
    firstReviewPagePath,
    firstReviewPagePath + '&after=' + encodeURIComponent(cursor),
  ]);
});

it('keeps the loaded page on storage failure and retries the same cursor explicitly', async () => {
  const cursor = 'later';
  const h = await listHarness([
    { body: { ...currentList, nextCursor: cursor } },
    { status: 503, body: readListFixture('unavailable') },
    { body: staleList },
  ]);
  const action = h.el('saved-chatgpt-action');
  await vi.waitFor(() => expect(action.textContent).toBe('Show more'));
  await action.onclick!(clickEvent);
  expect(h.el('saved-chatgpt-items').children).toHaveLength(1);
  expect(h.el('saved-chatgpt-status').textContent).toBe(
    "Saved reviews couldn't be loaded. Try again.",
  );
  expect(action.textContent).toBe('Retry');
  await action.onclick!(clickEvent);
  expect(h.el('saved-chatgpt-items').children).toHaveLength(2);
  expect(h.reviewRequests).toEqual([
    firstReviewPagePath,
    firstReviewPagePath + '&after=later',
    firstReviewPagePath + '&after=later',
  ]);
});
