import type {
  Project,
  ProjectProfile,
} from '../src/domain/project-profile/contracts.js';
import type { FactProposal } from '../src/domain/project-memory/contracts.js';
import type { ConnectionView, DocumentView } from '../src/workspace/backend.js';

type Session = {
  name: string;
  csrfToken: string;
  expiresAt: string;
  mode: 'fixture' | 'live';
};
type Proposal = FactProposal & { available: boolean };
const root = document.querySelector<HTMLDivElement>('#app')!;
let session: Session | undefined,
  mode = 'live',
  liveRadar = false,
  loginPath: string | null = null;
let page: 'projects' | 'connections' | 'chatgpt' | 'evaluation' = 'projects',
  project: Project | undefined,
  projects: Project[] = [],
  connections: ConnectionView[] = [],
  documents: DocumentView[] = [],
  proposals: Proposal[] = [];
let controller = new AbortController(),
  generation = 0,
  status = '',
  busy = false;
const errors: Record<string, string> = {
  UNAUTHORIZED: 'Your session expired. Sign in again.',
  FORBIDDEN: 'The request could not be verified. Reload and try again.',
  VERSION_CONFLICT:
    'The project or source changed. Reload and review the current version.',
  SOURCE_UNAVAILABLE: 'This source is disconnected, unselected or unavailable.',
  REVIEW_REQUIRED:
    'Accepted context has an unavailable source. Review it before running a workflow.',
  REVIEW_CONFLICT:
    'This decision was already recorded or changed. Reload to see its current state.',
  NOT_FOUND: 'This resource is not available to your account.',
  WORKSPACE_UNAVAILABLE:
    'The workspace service is unavailable. Please try again.',
};
function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  cls?: string,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function button(text: string, action: () => void, cls = 'button secondary') {
  const b = element('button', text, cls);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}
function field(label: string, value = '', multiline = false) {
  const wrapper = element('label', undefined, 'field'),
    caption = element('span', label);
  const input = multiline ? element('textarea') : element('input');
  input.value = value;
  input.required = true;
  input.maxLength = multiline ? 12000 : 200;
  wrapper.append(caption, input);
  return { wrapper, input };
}
function resetView() {
  controller.abort();
  controller = new AbortController();
  generation++;
  busy = false;
  status = '';
}
function clearPrivate() {
  resetView();
  session = undefined;
  page = 'projects';
  project = undefined;
  projects = [];
  connections = [];
  documents = [];
  proposals = [];
}
async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const epoch = generation;
  const response = await fetch('/workspace-api' + path, {
    method,
    credentials: 'same-origin',
    signal: controller.signal,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(method !== 'GET' && session
        ? { 'x-csrf-token': session.csrfToken }
        : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload: unknown = await response.json();
  if (epoch !== generation)
    throw new DOMException('Navigation changed', 'AbortError');
  if (!response.ok) {
    const code =
      payload && typeof payload === 'object' && 'code' in payload
        ? String(payload.code)
        : 'WORKSPACE_UNAVAILABLE';
    if (response.status === 401) {
      const expired = Boolean(session);
      clearPrivate();
      status = expired ? errors.UNAUTHORIZED! : '';
      render();
    }
    throw new Error(code in errors ? code : 'WORKSPACE_UNAVAILABLE');
  }
  return payload as T;
}
async function perform(work: () => Promise<void>) {
  if (busy) return;
  busy = true;
  const epoch = generation;
  for (const b of root.querySelectorAll<HTMLButtonElement>(
    'button[type=submit]',
  ))
    b.disabled = true;
  try {
    await work();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    if (epoch === generation) {
      status =
        errors[error instanceof Error ? error.message : ''] ??
        'The request failed. Please try again.';
      render();
    }
  } finally {
    if (epoch === generation) {
      busy = false;
      for (const b of root.querySelectorAll<HTMLButtonElement>(
        'button[type=submit]',
      ))
        b.disabled = false;
    }
  }
}
async function reload() {
  const epoch = generation;
  const [nextProjects, nextConnections] = await Promise.all([
    api<Project[]>('/projects'),
    api<ConnectionView[]>('/connections'),
  ]);
  if (epoch !== generation) return;
  projects = nextProjects;
  connections = nextConnections;
  if (project) {
    const id = project.id;
    const [p, d, f] = await Promise.all([
      api<Project>('/projects/' + id),
      api<DocumentView[]>('/projects/' + id + '/documents'),
      api<Proposal[]>('/projects/' + id + '/proposals'),
    ]);
    if (epoch !== generation) return;
    project = p;
    documents = d;
    proposals = f;
  }
  render();
}
function navigate(next: typeof page) {
  resetView();
  page = next;
  project = undefined;
  documents = [];
  proposals = [];
  render();
  void perform(reload);
}
function shell() {
  root.replaceChildren();
  const layout = element('div', undefined, 'layout');
  const side = element('aside', undefined, 'sidebar');
  side.append(
    element('a', 'RAi', 'wordmark'),
    element('p', 'Your research, connected.', 'muted'),
  );
  const nav = element('nav');
  nav.setAttribute('aria-label', 'Main navigation');
  for (const [key, label] of [
    ['projects', 'Projects'],
    ['connections', 'Connections'],
    ['chatgpt', 'ChatGPT setup'],
    ...(liveRadar ? ([['evaluation', 'Evaluation']] as const) : []),
  ] as const) {
    const b = button(
      label,
      () => navigate(key),
      'nav-item' + (page === key ? ' active' : ''),
    );
    if (page === key) b.setAttribute('aria-current', 'page');
    nav.append(b);
  }
  side.append(nav);
  if (session) {
    side.append(
      element('p', session.name, 'account'),
      button('Sign out', () => {
        const token = session!.csrfToken;
        clearPrivate();
        const logoutGeneration = generation;
        render();
        void fetch('/workspace-api/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': token,
          },
          body: '{}',
          signal: AbortSignal.timeout(5000),
        })
          .then(async (response) => {
            if (generation !== logoutGeneration) return;
            if (!response.ok) {
              status =
                'Private UI cleared, but server logout failed. Retry before leaving a shared device.';
              render();
              return;
            }
            const result: unknown = await response.json();
            if (generation !== logoutGeneration) return;
            if (
              result &&
              typeof result === 'object' &&
              'redirect' in result &&
              typeof result.redirect === 'string'
            ) {
              const url = new URL(result.redirect);
              if (url.protocol !== 'https:' || url.username || url.password)
                throw new Error('INVALID_LOGOUT_REDIRECT');
              window.location.assign(url.href);
            }
          })
          .catch(() => {
            if (generation !== logoutGeneration) return;
            status =
              'Private UI cleared, but server logout could not be confirmed.';
            render();
          });
      }),
    );
  }
  const main = element('main');
  main.id = 'content';
  main.tabIndex = -1;
  if (mode === 'fixture') {
    const banner = element(
      'div',
      liveRadar
        ? 'Live research data. Papers from Research Radar are real and come from OpenAlex. Users, projects and documents are fictional, and nothing is saved or sent.'
        : 'Local fixture. Fictional users and documents. Connections, jobs and workflow outputs are simulated. Nothing is synced, sent or persisted to a real account.',
      'fixture-banner',
    );
    main.append(banner);
  }
  if (status) {
    const message = element('p', status, 'notice');
    message.setAttribute('role', 'status');
    main.append(message);
  }
  layout.append(side, main);
  root.append(layout);
  return main;
}
function heading(main: HTMLElement, title: string, description: string) {
  main.append(element('h1', title), element('p', description, 'lead'));
}
function signedOut(page: HTMLElement) {
  const main = element('div', undefined, 'landing-copy');
  const art = element('div', undefined, 'field-view');
  art.setAttribute('aria-hidden', 'true');
  const landing = element('div', undefined, 'landing');
  landing.append(main, art);
  page.append(landing);
  heading(
    main,
    'Make room for your research.',
    'Connect selected sources, review what they say, and keep every decision traceable.',
  );
  if (mode === 'fixture') {
    for (const name of ['Alice', 'Bob'])
      main.append(
        button(
          'Use synthetic ' + name,
          () =>
            void perform(async () => {
              const response = await fetch('/fixture/session', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ user: name.toLowerCase() }),
              });
              if (!response.ok) throw new Error('WORKSPACE_UNAVAILABLE');
              await startSession();
            }),
          'button primary',
        ),
      );
  } else if (
    loginPath &&
    loginPath.startsWith('/') &&
    !loginPath.startsWith('//')
  ) {
    const a = element('a', 'Sign in securely', 'button primary');
    a.href = loginPath;
    main.append(a);
  } else
    main.append(
      element(
        'p',
        'Hosted sign-in is not configured. The workspace stays closed until a server session adapter is installed.',
        'notice',
      ),
    );
}
function profileForm(main: HTMLElement, existing?: Project) {
  const form = element('form', undefined, 'card profile-form');
  form.append(element('h2', existing ? 'Edit profile' : 'New project'));
  const title = field('Project title', existing?.title),
    aims = field(
      'Aims — one per line',
      existing?.aims.map((f) => f.text).join('\n'),
      true,
    ),
    methods = field(
      'Methods — one per line',
      existing?.methods.map((f) => f.text).join('\n'),
      true,
    ),
    keywords = field(
      'Keywords — one per line',
      existing?.keywords.map((f) => f.text).join('\n'),
      true,
    ),
    context = field(
      'Context — optional, one fact per line',
      existing?.context.map((f) => f.text).join('\n'),
      true,
    );
  context.input.required = false;
  for (const f of [title, aims, methods, keywords, context])
    form.append(f.wrapper);
  form.append(
    element(
      'p',
      'Start with at least one aim, method and keyword. Document suggestions are reviewed separately.',
      'muted',
    ),
  );
  const submit = element(
    'button',
    existing ? 'Save changes' : 'Create project',
    'button primary',
  );
  submit.type = 'submit';
  form.append(submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void perform(async () => {
      const now = new Date().toISOString();
      const facts = (
        value: string,
        key: 'aims' | 'methods' | 'keywords' | 'context',
      ) =>
        value
          .split('\n')
          .map((v) => v.trim())
          .filter(Boolean)
          .map(
            (text) =>
              existing?.[key].find((f) => f.text === text) ?? {
                text,
                source: {
                  kind: 'manual' as const,
                  reference: 'browser:explicit-profile-entry',
                  recordedAt: now,
                },
              },
          );
      const payload: ProjectProfile = {
        title: title.input.value.trim(),
        aims: facts(aims.input.value, 'aims'),
        methods: facts(methods.input.value, 'methods'),
        keywords: facts(keywords.input.value, 'keywords'),
        context: facts(context.input.value, 'context'),
      };
      project = await api<Project>(
        existing ? '/projects/' + existing.id : '/projects',
        existing ? 'PUT' : 'POST',
        existing ? { ...payload, expectedVersion: existing.version } : payload,
      );
      await reload();
    });
  });
  main.append(form);
}
function projectList(main: HTMLElement) {
  heading(
    main,
    'Projects',
    'A focused workspace for your questions, sources and next decisions.',
  );
  const attention = connections.filter((c) =>
      ['expired', 'reconnect_required', 'error'].includes(c.status),
    ).length,
    connected = connections.filter((c) => c.status === 'active').length;
  const plural = (n: number, one: string) =>
    n + ' ' + one + (n === 1 ? '' : 's');
  if (projects.length) {
    const summary = element('ul', undefined, 'summary-row');
    const stat = (value: number, one: string, many: string, badge?: string) => {
      const item = element('li', undefined, 'summary-item');
      item.append(
        element('span', String(value), 'summary-value'),
        element('span', value === 1 ? one : many, 'summary-label'),
      );
      if (badge) item.append(element('span', badge, 'badge badge-warn'));
      summary.append(item);
    };
    stat(projects.length, 'project', 'projects');
    stat(connected, 'source connected', 'sources connected');
    stat(
      attention,
      'source unavailable',
      'sources unavailable',
      attention ? 'Needs reconnecting' : undefined,
    );
    main.append(summary);
  }
  const grid = element('div', undefined, 'project-grid');
  for (const p of projects) {
    const card = element('article', undefined, 'card project-card');
    const open = () => {
      resetView();
      project = p;
      render();
      void perform(reload);
    };
    const keywords = p.keywords
      .slice(0, 3)
      .map((k) => k.text)
      .join(', ');
    const counts = element('div', undefined, 'badge-row');
    counts.append(
      element('span', plural(p.aims.length, 'aim'), 'badge'),
      element('span', plural(p.methods.length, 'method'), 'badge'),
      element('span', plural(p.keywords.length, 'keyword'), 'badge'),
    );
    card.append(
      element('h2', p.title),
      element('p', 'Version ' + p.version, 'card-version'),
      element('p', p.aims[0]?.text ?? 'No aims recorded yet.', 'muted'),
    );
    if (keywords)
      card.append(element('p', 'Keywords: ' + keywords, 'card-keywords'));
    card.append(counts, button('Open project', open, 'button primary'));
    card.addEventListener('click', (event) => {
      if (!(event.target as HTMLElement).closest('button, a, input')) open();
    });
    grid.append(card);
  }
  main.append(grid);
  if (!projects.length)
    main.append(
      element(
        'p',
        'Your workspace is empty. Create a project to begin.',
        'empty',
      ),
    );
  profileForm(main);
}
function sourceImport(section: HTMLElement, p: Project) {
  const form = element('form'),
    file = element('input'),
    label = element('label', 'Upload an authorized project ZIP (up to 10 MiB)');
  file.type = 'file';
  file.accept = '.zip,application/zip';
  file.required = true;
  label.append(file);
  const submit = element('button', 'Import project ZIP', 'button secondary');
  submit.type = 'submit';
  form.append(
    element(
      'p',
      'Manual uploads are stored as manual sources. They do not connect to Overleaf or enable background synchronization.',
      'muted',
    ),
    label,
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void perform(async () => {
      const upload = file.files?.[0];
      if (!upload || upload.size > 10 * 1024 * 1024) {
        status = 'Choose a project ZIP up to 10 MiB.';
        render();
        return;
      }
      const bytes = new Uint8Array(await upload.arrayBuffer());
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 16384)
        binary += String.fromCharCode(
          ...bytes.subarray(offset, offset + 16384),
        );
      const result = await api<{ status: string; failedFiles?: number }>(
        '/projects/' + p.id + '/sources/manual',
        'POST',
        { expectedProjectVersion: p.version, archive: btoa(binary) },
      );
      await reload();
      status =
        result.status === 'partial'
          ? `Imported some documents; ${result.failedFiles ?? 0} files were not imported.`
          : 'Project ZIP imported. Review suggestions before using source facts.';
      render();
    });
  });
  section.append(form);
  const google = connections.filter(
    (c) =>
      c.provider === 'google-drive' &&
      c.status === 'active' &&
      c.epoch !== undefined,
  );
  if (google.length) {
    const selectForm = element('form'),
      connection = element('select'),
      candidate = field('Permitted Google Drive file ID');
    connection.setAttribute('aria-label', 'Google Drive connection');
    for (const c of google) {
      const option = element('option', c.provider + ' · ' + c.id.slice(0, 8));
      option.value = c.id;
      connection.append(option);
    }
    const select = element(
      'button',
      'Select permitted Drive file',
      'button secondary',
    );
    select.type = 'submit';
    selectForm.append(
      element(
        'p',
        'Only files already permitted to this app by drive.file can be selected. Picker setup and real provider verification are pending.',
        'muted',
      ),
      connection,
      candidate.wrapper,
      select,
    );
    selectForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void perform(async () => {
        const c = google.find((c) => c.id === connection.value)!;
        await api('/projects/' + p.id + '/sources/google', 'POST', {
          expectedProjectVersion: p.version,
          connectionId: c.id,
          expectedEpoch: c.epoch,
          candidateFileId: candidate.input.value.trim(),
        });
        await reload();
        status =
          'File selected. Enable sync on Connections to fetch its permitted content.';
        render();
      });
    });
    section.append(selectForm);
  }
}
function projectView(main: HTMLElement) {
  const p = project!;
  heading(
    main,
    p.title,
    'Version ' +
      p.version +
      ' · Review sources before they become project context.',
  );
  main.append(
    button('← All projects', () => navigate('projects')),
    button('Reload current version', () => {
      resetView();
      void perform(reload);
    }),
  );
  const workspace = element('div', undefined, 'project-workspace'),
    mainCol = element('div', undefined, 'project-main'),
    asideCol = element('div', undefined, 'project-aside');
  const overview = element('section', undefined, 'card quiet');
  overview.id = 'project-profile';
  overview.append(element('h2', 'Project profile'));
  for (const key of ['aims', 'methods', 'keywords', 'context'] as const) {
    overview.append(element('h3', key[0]!.toUpperCase() + key.slice(1)));
    const list = element('ul');
    for (const fact of p[key]) list.append(element('li', fact.text));
    overview.append(list);
  }
  asideCol.append(overview);
  const sources = element('section', undefined, 'card');
  sources.id = 'project-sources';
  sources.append(
    element('h2', 'Selected sources'),
    element(
      'p',
      'Selection permits ingestion. It does not accept any fact automatically.',
      'muted',
    ),
  );
  if (!documents.length)
    sources.append(
      element(
        'p',
        'No documents are available. Connect a supported service first.',
      ),
    );
  for (const doc of documents) {
    const row = element('div', undefined, 'source-row'),
      label = element('label'),
      check = element('input');
    check.type = 'checkbox';
    check.checked = doc.selected;
    const canReselect = connections.some(
      (connection) =>
        connection.id === doc.connectionId &&
        connection.provider === 'google-drive' &&
        connection.status === 'active',
    );
    check.disabled = !doc.selected && !doc.available && !canReselect;
    check.setAttribute('aria-label', 'Select ' + doc.title);
    check.addEventListener(
      'change',
      () =>
        void perform(async () => {
          await api('/projects/' + p.id + '/selections', 'POST', {
            documentId: doc.id,
            selected: check.checked,
          });
          await reload();
        }),
    );
    label.append(
      check,
      document.createTextNode(
        doc.title +
          ' · ' +
          doc.revision +
          (doc.available ? '' : ' · unavailable'),
      ),
    );
    row.append(label);
    const ingest = button(
      'Extract suggestions',
      () =>
        void perform(async () => {
          await api('/projects/' + p.id + '/ingest', 'POST', {
            documentId: doc.id,
            expectedProjectVersion: p.version,
          });
          await reload();
        }),
    );
    ingest.disabled = !doc.selected || !doc.available;
    row.append(ingest);
    sources.append(row);
  }
  if (mode !== 'fixture') sourceImport(sources, p);
  mainCol.append(sources);
  const review = element('section', undefined, 'card lead-panel');
  review.id = 'project-review';
  review.append(
    element('h2', 'Review suggested facts'),
    element(
      'p',
      'Source statements and inferred conclusions are labeled separately. Accept only the current version.',
      'muted',
    ),
  );
  if (!proposals.length)
    review.append(
      element(
        'p',
        'No suggestions yet. Select a document and extract its structured facts.',
        'empty',
      ),
    );
  for (const proposal of proposals) {
    const card = element('article', undefined, 'proposal');
    card.append(
      element(
        'p',
        proposal.field.toUpperCase() +
          ' · ' +
          proposal.classification +
          ' · ' +
          proposal.state +
          (proposal.available ? '' : ' · source unavailable'),
        'eyebrow',
      ),
      element('p', proposal.text),
      element(
        'small',
        proposal.source.reference +
          ' · ' +
          (proposal.source.locator ?? '') +
          ' · ' +
          proposal.extractorVersion,
      ),
    );
    if (
      proposal.available &&
      ['proposed', 'conflicting'].includes(proposal.state)
    ) {
      const replaces = new Set<string>();
      const older = proposals.filter(
        (row) =>
          row.state === 'accepted' &&
          !row.available &&
          row.documentId === proposal.documentId &&
          row.field === proposal.field &&
          row.text !== proposal.text,
      );
      if (older.length) {
        const choices = element('fieldset');
        choices.append(
          element('legend', 'Replace older accepted facts (optional)'),
        );
        for (const previous of older) {
          const label = element('label'),
            replace = element('input');
          replace.type = 'checkbox';
          replace.setAttribute('aria-label', 'Replace ' + previous.text);
          replace.addEventListener('change', () => {
            if (replace.checked) replaces.add(previous.id);
            else replaces.delete(previous.id);
          });
          label.append(replace, document.createTextNode(previous.text));
          choices.append(label);
        }
        card.append(choices);
      }
      for (const decision of ['accept', 'reject'] as const)
        card.append(
          button(
            decision === 'accept' ? 'Accept fact' : 'Reject suggestion',
            () =>
              void perform(async () => {
                await api('/projects/' + p.id + '/reviews', 'POST', {
                  proposalId: proposal.id,
                  decisionId: crypto.randomUUID(),
                  expectedProjectVersion: p.version,
                  decision,
                  ...(decision === 'accept' && replaces.size
                    ? { replaces: [...replaces] }
                    : {}),
                });
                await reload();
              }),
            decision === 'accept' ? 'button primary' : 'button secondary',
          ),
        );
    }
    review.append(card);
  }
  mainCol.append(review);
  const memory = element('section', undefined, 'card quiet'),
    search = element('form');
  memory.id = 'project-memory';
  memory.append(element('h2', 'Reviewed project memory'));
  const query = field('Search accepted, available facts');
  const searchButton = element('button', 'Search memory', 'button secondary');
  searchButton.type = 'submit';
  search.append(query.wrapper, searchButton);
  const found = element('div');
  search.addEventListener('submit', (e) => {
    e.preventDefault();
    void perform(async () => {
      const rows = await api<Proposal[]>(
        '/projects/' + p.id + '/search',
        'POST',
        { query: query.input.value, limit: 10 },
      );
      found.replaceChildren();
      for (const row of rows)
        found.append(element('p', row.text + ' · ' + row.source.locator));
      if (!rows.length)
        found.append(element('p', 'No matching reviewed and available facts.'));
    });
  });
  memory.append(search, found);
  asideCol.append(memory);
  workflowPanel(mainCol, p);
  const manage = element('div', undefined, 'project-manage');
  manage.id = 'project-manage';
  const edit = element('details');
  edit.append(element('summary', 'Edit project profile'));
  profileForm(edit, p);
  manage.append(edit);
  const danger = element('details', undefined, 'card danger');
  danger.append(element('summary', 'Delete project'));
  const confirm = field('Type DELETE to confirm');
  danger.append(
    confirm.wrapper,
    button(
      'Delete this project',
      () =>
        void perform(async () => {
          if (confirm.input.value !== 'DELETE') {
            status = 'Type DELETE to confirm deletion.';
            render();
            return;
          }
          await api('/projects/' + p.id, 'DELETE', {
            expectedVersion: p.version,
          });
          project = undefined;
          await reload();
        }),
    ),
  );
  manage.append(danger);
  asideCol.append(manage);
  workspace.append(mainCol, asideCol);
  main.append(projectSummary(p), projectSections(), workspace);
}
function projectSummary(p: Project) {
  const strip = element('ul', undefined, 'glance');
  strip.setAttribute('aria-label', 'Project summary');
  const add = (count: number, text: string, attention = false) => {
    const item = element('li', undefined, attention ? 'attention' : '');
    item.append(
      element('strong', String(count)),
      document.createTextNode(' ' + text),
    );
    strip.append(item);
  };
  add(
    documents.filter((d) => d.selected).length,
    'of ' + documents.length + ' sources selected',
  );
  const waiting = proposals.filter(
    (x) => x.available && ['proposed', 'conflicting'].includes(x.state),
  ).length;
  add(
    waiting,
    waiting === 1 ? 'suggestion to review' : 'suggestions to review',
    waiting > 0,
  );
  add(
    proposals.filter((x) => x.state === 'accepted').length,
    'accepted in project memory',
  );
  add(
    p.aims.length + p.methods.length + p.keywords.length + p.context.length,
    'profile facts',
  );
  const missing = documents.filter((d) => !d.available).length;
  if (missing)
    add(
      missing,
      missing === 1 ? 'source unavailable' : 'sources unavailable',
      true,
    );
  return strip;
}
function projectSections() {
  const nav = element('nav', undefined, 'section-nav');
  nav.setAttribute('aria-label', 'Project sections');
  const list = element('ul');
  for (const [id, label] of [
    ['project-sources', 'Sources'],
    ['project-review', 'Review'],
    ['project-workflows', 'Workflows'],
    ['project-profile', 'Profile'],
    ['project-memory', 'Memory'],
    ['project-manage', 'Manage project'],
  ] as const) {
    const item = element('li'),
      link = element('a', label);
    link.href = '#' + id;
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: 'start' });
      const focusable = target.querySelector<HTMLElement>('h2, summary');
      if (focusable) {
        focusable.tabIndex = -1;
        focusable.focus({ preventScroll: true });
      }
    });
    item.append(link);
    list.append(item);
  }
  nav.append(list);
  return nav;
}
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function readable(value: unknown): string {
  return typeof value === 'string'
    ? value.slice(0, 4000)
    : typeof record(value).text === 'string'
      ? String(record(value).text).slice(0, 4000)
      : '';
}
function resultCards(output: HTMLElement, data: Record<string, unknown>) {
  const modeLabel =
    data.mode === 'synthetic_fixture'
      ? 'Simulated result'
      : data.mode === 'live'
        ? 'Live provider evidence'
        : data.mode === 'recorded'
          ? 'Recorded live evidence'
          : 'Offline evidence';
  output.append(
    element('p', modeLabel + ' · ' + readable(data.status), 'badge'),
  );
  if (readable(data.summary))
    output.append(element('p', readable(data.summary)));
  const retrieval = record(data.retrieval);
  if (readable(retrieval.status))
    output.append(
      element(
        'p',
        'Retrieval: ' + readable(retrieval.status),
        retrieval.status === 'partial' ? 'notice' : 'muted',
      ),
    );
  if (Array.isArray(retrieval.warnings))
    for (const warning of retrieval.warnings.slice(0, 20))
      output.append(
        element(
          'p',
          readable(warning) || readable(record(warning).code),
          'notice',
        ),
      );
  const recommendations = Array.isArray(data.recommendations)
    ? data.recommendations.slice(0, 50)
    : [];
  for (const value of recommendations) {
    const item = record(value),
      paper = record(item.paper),
      card = element('article', undefined, 'proposal');
    card.append(
      element(
        'h3',
        readable(paper.title) ||
          readable(item.title) ||
          readable(item.researcherId) ||
          'Recommendation',
      ),
    );
    const byline = [
      Array.isArray(paper.authors)
        ? paper.authors
            .slice(0, 3)
            .map((a) => readable(a))
            .filter(Boolean)
            .join(', ') + (paper.authors.length > 3 ? ' et al.' : '')
        : '',
      typeof paper.year === 'number' ? String(paper.year) : '',
    ]
      .filter(Boolean)
      .join(', ');
    if (byline) card.append(element('p', byline, 'muted'));
    const explanation = readable(item.explanation);
    if (explanation)
      card.append(element('p', 'Why this was suggested: ' + explanation));
    if (typeof item.score === 'number')
      card.append(element('p', 'Match score: ' + item.score, 'muted'));
    if (Array.isArray(item.evidence) && item.evidence.length) {
      const refs = item.evidence
        .slice(0, 5)
        .map((e) => readable(record(e).reference))
        .filter(Boolean);
      if (refs.length)
        card.append(element('small', 'Evidence: ' + refs.join(', ')));
    }
    const fit = readable(item.fit) || readable(record(item.fit).class);
    if (fit) card.append(element('p', 'Assessed fit: ' + fit));
    if (Array.isArray(item.uncertainty))
      for (const warning of item.uncertainty.slice(0, 10))
        card.append(element('p', readable(warning), 'notice'));
    const link =
      typeof paper.url === 'string'
        ? paper.url
        : typeof paper.id === 'string'
          ? paper.id
          : '';
    try {
      const url = new URL(link);
      if (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        ![...url.searchParams.keys()].some((key) =>
          /token|key|secret|code|credential|signature/i.test(key),
        )
      ) {
        const anchor = element('a', 'View source · ' + url.hostname);
        anchor.href = url.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        card.append(anchor);
      }
    } catch {
      /* An absent or unsafe URL remains plain evidence data. */
    }
    output.append(card);
  }
  const draft = record(data.draft);
  if (readable(draft.content)) {
    output.append(
      element('h3', 'Internal draft — pending review'),
      element('p', readable(draft.content)),
      element(
        'p',
        'Use the trusted review channel for an internal decision. No email has been sent.',
        'muted',
      ),
    );
  }
  if (Array.isArray(data.evidence)) {
    const references = element('details');
    references.append(
      element('summary', 'Source evidence (' + data.evidence.length + ')'),
    );
    for (const value of data.evidence.slice(0, 256)) {
      const evidence = record(value),
        source = record(evidence.source);
      references.append(
        element(
          'p',
          [
            readable(evidence.id),
            readable(source.reference),
            readable(source.locator),
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      );
    }
    output.append(references);
  }
  const technical = element('details');
  technical.append(
    element('summary', 'Execution details'),
    element('pre', JSON.stringify(data, null, 2).slice(0, 32000)),
  );
  output.append(technical);
}
function workflowPanel(main: HTMLElement, p: Project) {
  const panel = element('section', undefined, 'card');
  panel.id = 'project-workflows';
  panel.append(
    element('h2', 'Research workflows'),
    element(
      'p',
      'Results retain evidence, uncertainty and execution mode. Internal drafts cannot send mail.',
      'muted',
    ),
  );
  const eml = field('Authorized manual EML for Inbox', '', true);
  eml.input.required = false;
  const auth = element('input');
  auth.type = 'checkbox';
  const consent = element('label', 'I am authorized to import this EML.');
  consent.prepend(auth);
  panel.append(eml.wrapper, consent);
  const output = element('div');
  for (const kind of ['radar', 'inbox', 'scout'] as const)
    panel.append(
      button(
        kind === 'radar'
          ? 'Run Research Radar'
          : kind === 'inbox'
            ? 'Run Academic Inbox'
            : 'Run Collaborator Scout',
        () =>
          void perform(async () => {
            const epoch = generation;
            const data = await api<Record<string, unknown>>(
              '/projects/' + p.id + '/run/' + kind,
              'POST',
              {
                expectedProjectVersion: p.version,
                ...(kind === 'inbox'
                  ? { eml: eml.input.value, authorized: auth.checked }
                  : {}),
              },
            );
            if (epoch !== generation) return;
            const resultsHeading = element(
              'h3',
              (kind === 'radar'
                ? 'Research Radar'
                : kind === 'inbox'
                  ? 'Academic Inbox'
                  : 'Collaborator Scout') + ' results',
            );
            resultsHeading.tabIndex = -1;
            output.replaceChildren(resultsHeading);
            resultCards(output, data);
            resultsHeading.scrollIntoView({ block: 'start' });
            resultsHeading.focus({ preventScroll: true });
            if (
              kind === 'scout' &&
              typeof data.runId === 'string' &&
              typeof data.contentHash === 'string' &&
              Array.isArray(data.recommendations) &&
              data.recommendations.length
            ) {
              const ref = {
                projectId: p.id,
                runId: data.runId,
                expectedProjectVersion: p.version,
              };
              const exposureId = crypto.randomUUID();
              let shown = false;
              const mark = button(
                'Acknowledge these recommendations are shown',
                () =>
                  void perform(async () => {
                    await api('/scout/present', 'POST', {
                      ...ref,
                      eventId: exposureId,
                      recommendationIds: (
                        data.recommendations as { id: string }[]
                      ).map((r) => r.id),
                      contentHash: data.contentHash,
                      acknowledged: true,
                      provenance:
                        mode === 'fixture'
                          ? 'synthetic_fixture'
                          : 'human_acknowledged',
                    });
                    shown = true;
                    mark.textContent = 'Display acknowledged';
                  }),
              );
              output.append(mark);
              const rating = element('select');
              rating.setAttribute('aria-label', 'Recommendation rating');
              for (let i = 0; i < 5; i++) {
                const option = element('option', String(i));
                option.value = String(i);
                rating.append(option);
              }
              const feedbackId = crypto.randomUUID();
              output.append(
                rating,
                button(
                  'Save rating',
                  () =>
                    void perform(async () => {
                      if (!shown) {
                        status =
                          'Acknowledge the displayed recommendations before recording feedback.';
                        render();
                        return;
                      }
                      await api('/scout/feedback', 'POST', {
                        ...ref,
                        eventId: feedbackId,
                        exposureId,
                        recommendationId: (
                          data.recommendations as { id: string }[]
                        )[0]!.id,
                        kind: 'rating',
                        rating: Number(rating.value),
                        rubricVersion: 'workspace-rating@1',
                        provenance:
                          mode === 'fixture'
                            ? 'synthetic_fixture'
                            : 'human_acknowledged',
                      });
                      output.append(
                        element(
                          'p',
                          'Feedback recorded. A rating is not a verified research outcome.',
                        ),
                      );
                    }),
                ),
              );
            }
          }),
        'button secondary',
      ),
    );
  panel.append(output);
  main.append(panel);
}
function connectionPage(main: HTMLElement) {
  heading(
    main,
    'Connections',
    'Choose what RAi can read. Connecting a service is separate from signing in.',
  );
  const begin = async (connectionId?: string) => {
    const result = await api<{ authorizationUrl: string }>(
      '/connections/begin',
      'POST',
      { provider: 'google_drive', ...(connectionId ? { connectionId } : {}) },
    );
    const url = new URL(result.authorizationUrl);
    if (
      url.origin !== 'https://accounts.google.com' ||
      url.username ||
      url.password
    )
      throw new Error('WORKSPACE_UNAVAILABLE');
    window.location.assign(url.href);
  };
  if (mode !== 'fixture')
    main.append(
      element(
        'p',
        'Connecting permits access only to files authorized for this app. Sync remains off until you enable it.',
        'muted',
      ),
      button('Connect Google Drive', () => void perform(() => begin())),
    );
  for (const c of connections) {
    const card = element('section', undefined, 'card');
    card.append(
      element('h2', c.provider),
      element('p', c.status, 'badge'),
      element('p', 'Granted scopes: ' + (c.scopes.join(', ') || 'none')),
      element(
        'p',
        'Sync: ' + (c.syncEnabled ? 'enabled' : 'off') + ' · ' + c.jobState,
      ),
      element('p', 'Last successful sync: ' + (c.lastSuccessAt ?? 'never')),
    );
    if (c.errorCode)
      card.append(element('p', 'Status: ' + c.errorCode, 'notice'));
    for (const [action, label] of [
      ['reconnect', 'Connect / reconnect'],
      ['disconnect', 'Disconnect'],
      [
        c.syncEnabled ? 'pause_sync' : 'enable_sync',
        c.syncEnabled ? 'Pause sync' : 'Enable sync',
      ],
      ['retry', 'Retry failed sync'],
    ] as const) {
      const control = button(
        label,
        () =>
          void perform(async () => {
            if (mode !== 'fixture' && action === 'reconnect') {
              await begin(c.id);
              return;
            }
            await api('/connections/' + c.id, 'POST', { action });
            await reload();
          }),
      );
      control.disabled =
        (action === 'retry' &&
          (!c.syncEnabled || !['failed', 'partial'].includes(c.jobState))) ||
        (['enable_sync', 'pause_sync'].includes(action) &&
          c.status !== 'active');
      card.append(control);
    }
    main.append(card);
  }
}
function chatgptPage(main: HTMLElement) {
  heading(
    main,
    'Connect RAi to ChatGPT',
    'Use an authenticated staging connection after the remote MCP service has been verified.',
  );
  const card = element('section', undefined, 'card');
  card.append(
    element('h2', 'Setup is not yet verified'),
    element(
      'p',
      'ChatGPT linking is awaiting verification on the hosted RAi service. Your administrator will provide its HTTPS address and supported account requirements after a successful authorized tool call.',
    ),
    element(
      'p',
      'Do not paste provider credentials or the internal review secret into ChatGPT. Your existing project ownership and no-send controls still apply.',
    ),
  );
  main.append(card);
}
/**
 * Figures from docs/scifact-results.md (frozen protocol, executed 2026-10-24). Shown only in the
 * live-Radar demo. Update this table from that document, never from a new run, so the page stays
 * a faithful copy of the reviewed record.
 */
const evaluationRows = [
  ['Development', 'Keyword baseline', '0.3761', '0.1500', '0.5000', '4 of 8'],
  ['Development', 'BM25', '0.4959', '0.1500', '0.5000', '4 of 8'],
  ['Validation', 'Keyword baseline', '0.7500', '0.1500', '0.7500', '6 of 8'],
  ['Validation', 'BM25', '0.7500', '0.1500', '0.7500', '6 of 8'],
] as const;
function evaluationPage(main: HTMLElement) {
  heading(
    main,
    'How well does Research Radar rank papers?',
    'A small frozen test, reported as it was measured, including what it cannot show.',
  );
  const card = element('section', undefined, 'card');
  card.append(
    element('h2', 'Ranking results on the SciFact pilot'),
    element(
      'p',
      'Each split has eight scientific claims. The keyword method Radar uses and a second method (BM25) each ranked a fixed pool of 5,183 papers, and the top five were scored against the known supporting or refuting papers.',
      'muted',
    ),
  );
  const table = element('table', undefined, 'data-table');
  table.append(
    element(
      'caption',
      'Ranking quality at the top five results, all eight claims per split',
    ),
  );
  const head = element('tr');
  for (const label of [
    'Split',
    'Method',
    'nDCG@5',
    'Precision@5',
    'Recall@5',
    'Claims with known evidence',
  ]) {
    const th = element('th', label);
    th.scope = 'col';
    head.append(th);
  }
  const thead = element('thead');
  thead.append(head);
  const body = element('tbody');
  for (const row of evaluationRows) {
    const tr = element('tr');
    row.forEach((value, i) => {
      const cell = element(i < 2 ? 'th' : 'td', value);
      if (i < 2) cell.scope = 'row';
      tr.append(cell);
    });
    body.append(tr);
  }
  table.append(thead, body);
  card.append(table);
  main.append(card);
  const limits = element('section', undefined, 'card quiet');
  limits.append(
    element('h2', 'What this does and does not show'),
    element(
      'p',
      'BM25 ranks better on the development claims and ties on validation. With eight claims per split, this cannot establish general relevance or how inspiring a recommendation is.',
    ),
    element(
      'p',
      'A paper without a label is not known to be irrelevant, and six of the sixteen claims have no recorded evidence at all, so they count as zero. No settings were tuned after the validation run. The live demo uses the keyword baseline.',
    ),
  );
  main.append(limits);
}
function render() {
  const main = shell();
  if (!session) {
    signedOut(main);
    return;
  }
  if (page === 'connections') connectionPage(main);
  else if (page === 'chatgpt') chatgptPage(main);
  else if (page === 'evaluation') evaluationPage(main);
  else if (project) projectView(main);
  else projectList(main);
}
async function startSession() {
  resetView();
  session = await api<Session>('/session');
  mode = session.mode;
  await reload();
}
async function boot() {
  try {
    const bootstrap = await api<{
      mode: string;
      loginPath: string | null;
      liveRadar?: boolean;
    }>('/bootstrap');
    mode = bootstrap.mode;
    liveRadar = bootstrap.liveRadar === true;
    loginPath = bootstrap.loginPath;
    await startSession();
  } catch {
    render();
  }
}
void boot();
