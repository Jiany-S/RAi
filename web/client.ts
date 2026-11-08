import type {
  Project,
  ProjectProfile,
} from '../src/domain/project-profile/contracts.js';
import type { FactProposal } from '../src/domain/project-memory/contracts.js';
import type { ConnectionView, DocumentView } from '../src/workspace/backend.js';
import {
  connectionActions,
  connectionStatus,
  failureKind,
  failureMessage,
  failureMessages,
  proposalLabel,
  providerName,
  syncSummary,
  type ConnectionAction,
  type FailureKind,
  type Tone,
} from './labels.js';
import { parseRoute, routePath, sameRoute, type Route } from './router.js';
import { alertError, announce, clearAnnouncements } from './announce.js';

type Session = {
  name: string;
  csrfToken: string;
  expiresAt: string;
  mode: 'fixture' | 'live';
};
type Proposal = FactProposal & { available: boolean };
type Notice = { text: string; tone: 'info' | 'error' };
const root = document.querySelector<HTMLDivElement>('#app')!;
let session: Session | undefined,
  mode = 'live',
  liveRadar = false,
  loginPath: string | null = null;
let route: Route = parseRoute(location.pathname),
  project: Project | undefined,
  projectMissing = false,
  projects: Project[] = [],
  connections: ConnectionView[] = [],
  documents: DocumentView[] = [],
  proposals: Proposal[] = [];
let controller = new AbortController(),
  generation = 0,
  notice: Notice | undefined,
  busy = false,
  focusHeading = false,
  listsLoaded = false,
  loadFailed = false,
  logoutRetry: string | undefined;

/** A failed workspace request. Its message is always one of our own sentences, never server text. */
class WorkspaceFailure extends Error {
  readonly kind: FailureKind;
  constructor(status?: number, code?: string) {
    super(failureMessage(status, code));
    this.kind = failureKind(status, code);
  }
}
function setNotice(text: string, tone: Notice['tone'] = 'info') {
  notice = { text, tone };
  if (tone === 'error') alertError(text);
  else announce(text);
}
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
/**
 * An untrusted inline value. <bdi> isolates it, so a direction override inside one value cannot
 * reorder the fixed text or the other values on the same line.
 */
function bdi(text: string) {
  return element('bdi', text);
}
/** Builds a line from fixed strings and isolated values. Strings become text nodes, never HTML. */
function line<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string | undefined,
  ...parts: (string | Node)[]
) {
  const n = element(tag, undefined, cls);
  n.append(...parts);
  return n;
}
/** Isolated values with a fixed separator between them. */
function isolatedList(values: string[], separator: string): (string | Node)[] {
  return values.flatMap((value, i) =>
    i ? [separator, bdi(value)] : [bdi(value)],
  );
}
function badge(text: string, tone: Tone) {
  return element('span', text, 'badge badge-' + tone);
}
let reasonCount = 0;
/** Disables a control and ties a visible reason to it, so the reason is read with the control. */
function disableWithReason(
  control: HTMLButtonElement | HTMLInputElement,
  reason: string,
  existing?: HTMLElement,
): HTMLElement {
  control.disabled = true;
  const note = existing ?? element('p', reason, 'reason');
  if (!note.id) note.id = 'reason-' + ++reasonCount;
  control.setAttribute('aria-describedby', note.id);
  return note;
}
function resetView() {
  controller.abort();
  controller = new AbortController();
  generation++;
  busy = false;
  notice = undefined;
  loadFailed = false;
}
function clearPrivate() {
  resetView();
  session = undefined;
  project = undefined;
  projectMissing = false;
  listsLoaded = false;
  logoutRetry = undefined;
  projects = [];
  connections = [];
  documents = [];
  proposals = [];
  clearAnnouncements();
}
async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const epoch = generation,
    signal = controller.signal;
  let response: Response;
  try {
    response = await fetch('/workspace-api' + path, {
      method,
      credentials: 'same-origin',
      signal,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method !== 'GET' && session
          ? { 'x-csrf-token': session.csrfToken }
          : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    // A network failure: report it as unavailable, never the browser's own message.
    throw new WorkspaceFailure();
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    payload = undefined;
  }
  if (epoch !== generation) throw superseded();
  if (!response.ok) {
    const raw =
      payload && typeof payload === 'object' && 'code' in payload
        ? payload.code
        : undefined;
    const code =
      typeof raw === 'string' && /^[A-Z_]{1,64}$/.test(raw) ? raw : undefined;
    const failure = new WorkspaceFailure(response.status, code);
    if (failure.kind === 'session') {
      const expired = Boolean(session);
      clearPrivate();
      if (expired) setNotice(failure.message, 'error');
      render();
    }
    throw failure;
  }
  if (payload === undefined) throw new WorkspaceFailure(502);
  return payload as T;
}
/**
 * Runs one user action. `progress` is announced politely when it starts; a failure is shown on the
 * page and announced assertively.
 */
async function perform(work: () => Promise<void>, progress?: string) {
  if (busy) return;
  busy = true;
  const epoch = generation;
  if (progress) announce(progress);
  for (const b of root.querySelectorAll<HTMLButtonElement>(
    'button[type=submit]',
  ))
    b.disabled = true;
  try {
    await work();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    // A refused write or a missing item can mean this tab's session is no longer the browser's.
    if (
      epoch === generation &&
      error instanceof WorkspaceFailure &&
      (error.kind === 'forbidden' || error.kind === 'not_found') &&
      (await verifySession()) === 'changed'
    )
      return;
    if (epoch === generation) {
      loadFailed = true;
      setNotice(
        error instanceof WorkspaceFailure
          ? error.message
          : failureMessages.unavailable,
        'error',
      );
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
function superseded() {
  return new DOMException('Navigation changed', 'AbortError');
}
/** Replaces everything private held for the old session: the tab now belongs to `next`, or nobody. */
function adoptSession(next: Session | undefined, message?: Notice) {
  const previousName = session?.name;
  clearPrivate();
  if (!next) {
    // Same outcome as a 401 from any other request.
    setNotice(failureMessages.session, 'error');
    render();
    return;
  }
  session = next;
  mode = next.mode;
  // The old address may name the previous account's project; it means nothing to this one.
  route = { view: 'projects' };
  window.history.replaceState(null, '', routePath(route));
  // Without a subject in the session data, an equal name is all that can be told apart.
  const text =
    message?.text ??
    (next.name === previousName
      ? 'This tab was updated to the current session. Showing its projects.'
      : 'The signed-in account changed. Showing its projects.');
  setNotice(text, message?.tone);
  render();
  void perform(reload);
}
/** Whose session the browser holds now. `undefined` means no answer, which is never a sign-out. */
async function readSession(): Promise<Session | 'none' | undefined> {
  try {
    const response = await fetch('/workspace-api/session', {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401) return 'none';
    if (!response.ok) return undefined;
    const payload = (await response.json()) as Partial<Session> | null;
    return typeof payload?.csrfToken === 'string'
      ? (payload as Session)
      : undefined;
  } catch {
    return undefined;
  }
}
let sessionChecks = 0;
/**
 * Asks the server whose session this browser now holds, because another tab can sign out or switch
 * account while this one still shows the old account's data. The CSRF token is per session, so an
 * equal token means the same session. Only a definite answer changes anything: a network error,
 * timeout, or server failure is 'unknown' and never signs the user out.
 *
 * Each call makes its own request, because a caller is asking about the moment after its read or
 * write, and a request already in flight may have been answered before that. Only the shown-again
 * trigger shares one. Callers never re-check on 'same', so this cannot loop.
 */
async function verifySession(): Promise<'same' | 'changed' | 'unknown'> {
  if (!session) return 'unknown';
  const expected = session.csrfToken;
  sessionChecks++;
  try {
    const next = await readSession();
    if (next === undefined) return 'unknown';
    // This tab signed in or out while the check was running: the answer is about an older state.
    if (session?.csrfToken !== expected) return 'unknown';
    if (next !== 'none' && next.csrfToken === expected) return 'same';
    adoptSession(next === 'none' ? undefined : next);
    return 'changed';
  } finally {
    sessionChecks--;
  }
}
let sessionCheckTimer: ReturnType<typeof setTimeout> | undefined;
/** Showing a tab can raise several events at once; together they make one request. */
function scheduleSessionCheck() {
  clearTimeout(sessionCheckTimer);
  sessionCheckTimer = setTimeout(() => {
    if (!sessionChecks) void verifySession();
  }, 200);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') scheduleSessionCheck();
});
// `persisted` means a page restored from the back/forward cache; a normal load already boots fresh.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) scheduleSessionCheck();
});
/**
 * Loads the current view in the order read, verify, then show. The check starts after the reads
 * finish, so it is about a moment later than they are, and nothing read is kept until it answers:
 * a tab never shows one account's data under another account's name. If the check gives no answer
 * the reads are discarded and the view stays as it is, with an error and a way to try again.
 */
async function reload() {
  const epoch = generation,
    current = route;
  const [nextProjects, nextConnections] = await Promise.all([
    api<Project[]>('/projects'),
    api<ConnectionView[]>('/connections'),
  ]);
  if (epoch !== generation) throw superseded();
  let loaded: [Project, DocumentView[], Proposal[]] | undefined;
  let missing = false;
  if (current.view === 'project') {
    const id = current.id;
    try {
      loaded = await Promise.all([
        api<Project>('/projects/' + id),
        api<DocumentView[]>('/projects/' + id + '/documents'),
        api<Proposal[]>('/projects/' + id + '/proposals'),
      ]);
    } catch (error) {
      // These requests carry only the ID, so 'invalid' means the API rejected its form. Missing,
      // another account's and rejected IDs must all look the same.
      if (
        !(error instanceof WorkspaceFailure) ||
        (error.kind !== 'not_found' && error.kind !== 'invalid')
      )
        throw error;
      missing = true;
    }
    if (epoch !== generation) throw superseded();
  }
  const identity = await verifySession();
  if (identity === 'changed' || epoch !== generation) throw superseded();
  if (missing || current.view !== 'project') {
    // Nothing of a missing project may stay on screen, whoever the session belongs to.
    project = undefined;
    documents = [];
    proposals = [];
    projectMissing = missing;
  }
  if (identity === 'unknown') {
    if (!missing) throw new WorkspaceFailure(undefined, 'SESSION_UNVERIFIED');
    render();
    return;
  }
  projects = nextProjects;
  connections = nextConnections;
  listsLoaded = true;
  if (loaded) {
    [project, documents, proposals] = loaded;
    projectMissing = false;
  }
  render();
}
/** The body of a view whose private data has not arrived: progress, or a failure with a retry. */
function notLoaded(main: HTMLElement, what: string) {
  if (!loadFailed) {
    main.append(element('p', 'Loading ' + what + '\u2026', 'muted'));
    return;
  }
  main.append(
    button(
      'Try again',
      () => {
        resetView();
        render();
        void perform(reload);
      },
      'button primary',
    ),
  );
}
function viewName(): string {
  if (route.view === 'project')
    return project
      ? project.title
      : projectMissing
        ? 'Project not found'
        : 'Project';
  if (route.view === 'connections') return 'Connections';
  if (route.view === 'chatgpt') return 'ChatGPT setup';
  if (route.view === 'evaluation' && liveRadar) return 'Evaluation';
  if (route.view === 'projects') return 'Projects';
  return 'Page not found';
}
/**
 * Changes the view. `history` is 'push' for a user navigation, 'replace' when the current entry is
 * no longer valid (e.g. a deleted project) and 'none' for Back/Forward, which already moved.
 */
function go(
  next: Route,
  history: 'push' | 'replace' | 'none' = 'push',
  done?: string,
) {
  if (history === 'push' && !sameRoute(next, route))
    window.history.pushState(null, '', routePath(next));
  else if (history === 'replace')
    window.history.replaceState(null, '', routePath(next));
  resetView();
  route = next;
  projectMissing = false;
  // Data held from earlier is not shown again until this load has confirmed the session.
  projects = [];
  connections = [];
  listsLoaded = false;
  if (next.view !== 'project' || project?.id !== next.id) {
    project = undefined;
    documents = [];
    proposals = [];
  }
  focusHeading = true;
  render();
  window.scrollTo(0, 0);
  void perform(async () => {
    await reload();
    // A not-found page is announced by moving focus to its heading, not as something loaded.
    if (done) announce(done);
    else if (!projectMissing && route.view !== 'not_found')
      announce(viewName() + ' loaded');
  });
}
window.addEventListener('popstate', () => {
  const next = parseRoute(location.pathname);
  // A fragment link (the skip link, section index) also fires popstate; the view is unchanged.
  if (sameRoute(next, route)) return;
  if (!session) {
    route = next;
    return;
  }
  go(next, 'none');
});
function signOut() {
  const token = session!.csrfToken;
  clearPrivate();
  route = { view: 'projects' };
  window.history.replaceState(null, '', routePath(route));
  render();
  attemptLogout(token);
}
/** Keeps the token this tab held for a retry, and says plainly that sign-out is not confirmed. */
function logoutUnconfirmed(token: string, text: string) {
  logoutRetry = token;
  setNotice(text, 'error');
  render();
}
/**
 * A refused sign-out is usually a stale tab: its token belongs to a session that has ended, while
 * the browser holds another. That session is not this tab's to end, so it is never sent any token
 * but the one the tab already held. The tab shows it instead, where the user can sign out properly.
 */
async function logoutRefused(token: string, logoutGeneration: number) {
  const current = await readSession();
  if (generation !== logoutGeneration) return;
  if (current === undefined)
    logoutUnconfirmed(
      token,
      'Private UI cleared, but the server refused to sign out and we could not check who is signed in. Retry before leaving a shared device.',
    );
  else if (current === 'none') {
    setNotice('You are signed out.');
    render();
  } else
    adoptSession(current, {
      tone: 'error',
      text:
        current.csrfToken === token
          ? 'Sign-out was refused. You are still signed in as ' +
            current.name +
            '. Use Sign out to try again.'
          : 'This tab was out of date, so nothing was signed out. ' +
            current.name +
            ' is still signed in. Use Sign out to end that session.',
    });
}
function attemptLogout(token: string) {
  logoutRetry = undefined;
  notice = undefined;
  const logoutGeneration = generation;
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
      if (response.status === 403)
        return logoutRefused(token, logoutGeneration);
      // A 401 says there is no session left to end, which is what signing out asks for.
      if (response.status === 401) {
        announce('Signed out');
        return;
      }
      if (!response.ok) {
        logoutUnconfirmed(
          token,
          'Private UI cleared, but server logout failed. Retry before leaving a shared device.',
        );
        return;
      }
      announce('Signed out');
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
      logoutUnconfirmed(
        token,
        'Private UI cleared, but server logout could not be confirmed.',
      );
    });
}
function currentNav(): string | undefined {
  if (route.view === 'projects' || route.view === 'project') return 'projects';
  if (route.view === 'evaluation') return liveRadar ? 'evaluation' : undefined;
  if (route.view === 'not_found') return undefined;
  return route.view;
}
function shell() {
  root.replaceChildren();
  const layout = element('div', undefined, 'layout');
  const side = element('aside', undefined, 'sidebar');
  side.append(
    element('a', 'RAi', 'wordmark'),
    element('p', 'Your research, connected.', 'muted'),
  );
  // The navigation is private workspace chrome: it is not shown before sign-in.
  if (session) {
    const nav = element('nav');
    nav.setAttribute('aria-label', 'Main navigation');
    const current = currentNav();
    for (const [key, label] of [
      ['projects', 'Projects'],
      ['connections', 'Connections'],
      ['chatgpt', 'ChatGPT setup'],
      ...(liveRadar ? ([['evaluation', 'Evaluation']] as const) : []),
    ] as const) {
      // Buttons, not links: the History API keeps each view's URL, and buttons stay in the Tab
      // order in every engine (WebKit leaves links out of it by default).
      const b = button(
        label,
        () => go({ view: key }),
        'nav-item' + (current === key ? ' active' : ''),
      );
      if (current === key) b.setAttribute('aria-current', 'page');
      nav.append(b);
    }
    side.append(
      nav,
      element('p', session.name, 'account'),
      button('Sign out', signOut),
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
  // Shown on the page; screen readers already heard it through the live regions (announce.ts).
  if (notice)
    main.append(
      element(
        'p',
        notice.text,
        notice.tone === 'error' ? 'notice notice-error' : 'notice',
      ),
    );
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
  if (logoutRetry) {
    const token = logoutRetry;
    main.append(
      button(
        'Retry sign-out',
        () => {
          attemptLogout(token);
          render();
        },
        'button primary',
      ),
    );
  }
  if (mode === 'fixture') {
    for (const name of ['Alice', 'Bob'])
      main.append(
        button(
          'Use synthetic ' + name,
          () =>
            void perform(async () => {
              let response: Response;
              try {
                response = await fetch('/fixture/session', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ user: name.toLowerCase() }),
                });
              } catch {
                throw new WorkspaceFailure();
              }
              if (!response.ok) throw new WorkspaceFailure(response.status);
              await startSession();
              announce('Signed in as synthetic ' + name);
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
    void perform(
      async () => {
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
        const saved = await api<Project>(
          existing ? '/projects/' + existing.id : '/projects',
          existing ? 'PUT' : 'POST',
          existing
            ? { ...payload, expectedVersion: existing.version }
            : payload,
        );
        if (!existing) {
          project = saved;
          go({ view: 'project', id: saved.id }, 'push', 'Project created');
          return;
        }
        project = saved;
        await reload();
        announce('Project saved as version ' + saved.version);
      },
      existing ? 'Saving project' : 'Creating project',
    );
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
    const open = () => go({ view: 'project', id: p.id });
    const keywords = p.keywords.slice(0, 3).map((k) => k.text);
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
    if (keywords.length)
      card.append(
        line(
          'p',
          'card-keywords',
          'Keywords: ',
          ...isolatedList(keywords, ', '),
        ),
      );
    card.append(counts, button('Open project', open, 'button primary'));
    card.addEventListener('click', (event) => {
      if (!(event.target as HTMLElement).closest('button, a, input')) open();
    });
    grid.append(card);
  }
  main.append(grid);
  if (!listsLoaded) notLoaded(main, 'projects');
  else if (!projects.length)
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
        setNotice('Choose a project ZIP up to 10 MiB.', 'error');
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
      setNotice(
        result.status === 'partial'
          ? `Imported some documents; ${result.failedFiles ?? 0} files were not imported.`
          : 'Project ZIP imported. Review suggestions before using source facts.',
      );
      render();
    }, 'Importing project ZIP');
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
      const option = element(
        'option',
        providerName(c.provider) + ' · ' + c.id.slice(0, 8),
      );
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
        setNotice(
          'File selected. Enable sync on Connections to fetch its permitted content.',
        );
        render();
      }, 'Selecting Drive file');
    });
    section.append(selectForm);
  }
}
/**
 * Why a document cannot be used right now, phrased with its fix. Sync state comes from the
 * document's connection: the workspace API does not report sync state per document.
 */
function unavailableReason(
  doc: DocumentView,
  c: ConnectionView | undefined,
): string | undefined {
  if (doc.available) return undefined;
  if (!c)
    return doc.connectionId
      ? 'Source unavailable: its connection was removed. Select the file again from a connected service.'
      : 'Source unavailable: upload the project ZIP again.';
  const name = providerName(c.provider);
  if (c.status === 'revoked')
    return `Source unavailable: connect ${name} again.`;
  if (c.status === 'pending')
    return `Source unavailable: finish connecting ${name}.`;
  if (c.status !== 'active') return `Source unavailable: reconnect ${name}.`;
  if (!c.syncEnabled)
    return `Source not fetched yet: enable sync for ${name} on Connections.`;
  if (c.jobState === 'queued' || c.jobState === 'running')
    return 'Source not fetched yet: wait for the current sync to finish.';
  if (c.jobState === 'failed' || c.jobState === 'partial')
    return 'Source unavailable: the last sync failed. Retry it on Connections.';
  return `Source unavailable: check ${name} on Connections.`;
}
function sourceRow(doc: DocumentView, p: Project) {
  const c = connections.find((x) => x.id === doc.connectionId);
  const row = element('div', undefined, 'source-row'),
    label = element('label', undefined, 'check'),
    check = element('input');
  check.type = 'checkbox';
  check.checked = doc.selected;
  check.setAttribute('aria-label', 'Select ' + doc.title);
  check.addEventListener(
    'change',
    () =>
      void perform(
        async () => {
          await api('/projects/' + p.id + '/selections', 'POST', {
            documentId: doc.id,
            selected: check.checked,
          });
          await reload();
          announce(check.checked ? 'Source selected' : 'Source deselected');
        },
        check.checked ? 'Selecting source' : 'Deselecting source',
      ),
  );
  label.append(check, line('span', 'source-title', bdi(doc.title)));
  row.append(label);
  const meta = element('p', undefined, 'source-meta');
  meta.append(
    doc.available
      ? badge('Available', 'ok')
      : badge('Unavailable', c && c.status === 'active' ? 'warn' : 'error'),
    ' ' + (c ? providerName(c.provider) : 'Manual upload') + ' · revision ',
    bdi(doc.revision),
  );
  row.append(meta);
  if (c) {
    const sync = syncSummary(c);
    const line = element(
      'p',
      'Connection sync: ' + sync.label + ' · ' + sync.last,
      'source-sync',
    );
    row.append(line);
    if (sync.problem)
      row.append(
        element(
          'p',
          'Last sync problem: ' +
            sync.problem +
            (sync.retry ? ' ' + sync.retry + ' Use Connections to retry.' : ''),
          'reason',
        ),
      );
  } else row.append(element('p', 'Not synced: manual upload', 'source-sync'));
  const ingest = button(
    'Extract suggestions',
    () =>
      void perform(async () => {
        const result = await api<{ proposals: unknown[]; status: string }>(
          '/projects/' + p.id + '/ingest',
          'POST',
          {
            documentId: doc.id,
            expectedProjectVersion: p.version,
          },
        );
        await reload();
        announce(
          result.status === 'no_structured_facts'
            ? 'No structured facts were found in this source.'
            : result.proposals.length +
                (result.proposals.length === 1
                  ? ' suggestion is ready for review.'
                  : ' suggestions are ready for review.'),
        );
      }, 'Extracting suggestions'),
  );
  const actions = element('div', undefined, 'source-actions');
  actions.append(ingest);
  const blocked = unavailableReason(doc, c);
  const canReselect = c?.provider === 'google-drive' && c.status === 'active';
  const reason =
    blocked ?? (doc.selected ? undefined : 'Select this source first.');
  if (reason) {
    const note = disableWithReason(ingest, reason);
    if (!doc.selected && !doc.available && !canReselect)
      disableWithReason(check, reason, note);
    actions.append(note);
    if (blocked && c)
      actions.append(
        button('Go to Connections', () => go({ view: 'connections' })),
      );
  }
  row.append(actions);
  return row;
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
    button('← All projects', () => go({ view: 'projects' })),
    button('Reload current version', () => {
      resetView();
      void perform(async () => {
        await reload();
        if (project) announce('Project reloaded at version ' + project.version);
      }, 'Reloading project');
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
    if (!p[key].length) {
      overview.append(element('p', 'No ' + key + ' yet.', 'muted'));
      continue;
    }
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
  if (!documents.length) {
    sources.append(
      element(
        'p',
        'No documents are available. Connect a supported service first.',
      ),
    );
    sources.append(
      button('Go to Connections', () => go({ view: 'connections' })),
    );
  }
  for (const doc of documents) sources.append(sourceRow(doc, p));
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
    card.append(element('p', proposalLabel(proposal), 'eyebrow'));
    if (!proposal.available)
      card.append(
        element(
          'p',
          'Source unavailable: this fact cannot be used until its source is available again.',
          'reason',
        ),
      );
    card.append(
      element('p', proposal.text),
      line(
        'small',
        undefined,
        ...isolatedList(
          [
            proposal.source.reference,
            proposal.source.locator ?? '',
            proposal.extractorVersion,
          ],
          ' · ',
        ),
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
          const label = element('label', undefined, 'check'),
            replace = element('input');
          replace.type = 'checkbox';
          replace.setAttribute('aria-label', 'Replace ' + previous.text);
          replace.addEventListener('change', () => {
            if (replace.checked) replaces.add(previous.id);
            else replaces.delete(previous.id);
          });
          label.append(replace, line('span', undefined, bdi(previous.text)));
          choices.append(label);
        }
        card.append(choices);
      }
      for (const decision of ['accept', 'reject'] as const)
        card.append(
          button(
            decision === 'accept' ? 'Accept fact' : 'Reject suggestion',
            () =>
              void perform(
                async () => {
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
                  announce(
                    decision === 'accept'
                      ? 'Fact accepted into project memory'
                      : 'Suggestion rejected',
                  );
                },
                decision === 'accept'
                  ? 'Accepting fact'
                  : 'Rejecting suggestion',
              ),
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
        found.append(
          line(
            'p',
            undefined,
            ...isolatedList([row.text, row.source.locator ?? ''], ' · '),
          ),
        );
      if (!rows.length)
        found.append(element('p', 'No matching reviewed and available facts.'));
      announce(
        rows.length === 1
          ? '1 matching fact found'
          : rows.length + ' matching facts found',
      );
    }, 'Searching project memory');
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
            setNotice('Type DELETE to confirm deletion.', 'error');
            render();
            return;
          }
          await api('/projects/' + p.id, 'DELETE', {
            expectedVersion: p.version,
          });
          project = undefined;
          // The deleted project's URL is no longer valid, so it is replaced rather than kept in history.
          go({ view: 'projects' }, 'replace', 'Project deleted');
        }, 'Deleting project'),
    ),
  );
  manage.append(danger);
  asideCol.append(manage);
  workspace.append(mainCol, asideCol);
  main.append(projectSummary(p), projectSections(), workspace);
}
function notFound(main: HTMLElement, what: 'project' | 'page') {
  heading(
    main,
    what === 'project' ? 'Project not found' : 'Page not found',
    what === 'project'
      ? 'This project does not exist, was deleted, or is not available to your account.'
      : 'This workspace address does not match a page.',
  );
  main.append(
    button(
      'Go to all projects',
      () => go({ view: 'projects' }),
      'button primary',
    ),
  );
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
function resultStatus(data: Record<string, unknown>): string {
  const status = readable(data.status);
  return status === 'completed' || status === 'complete'
    ? 'Completed'
    : status === 'partial'
      ? 'Partial results'
      : status === 'pending_review'
        ? 'Pending review'
        : 'Status not reported';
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
  output.append(element('p', modeLabel + ' · ' + resultStatus(data), 'badge'));
  if (readable(data.summary))
    output.append(element('p', readable(data.summary)));
  const retrieval = record(data.retrieval);
  if (readable(retrieval.status))
    output.append(
      line(
        'p',
        retrieval.status === 'partial' ? 'notice' : 'muted',
        'Retrieval: ',
        bdi(readable(retrieval.status)),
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
    const authors = Array.isArray(paper.authors)
      ? paper.authors
          .slice(0, 3)
          .map((a) => readable(a))
          .filter(Boolean)
      : [];
    const year = typeof paper.year === 'number' ? String(paper.year) : '';
    if (authors.length || year)
      card.append(
        line(
          'p',
          'muted',
          ...isolatedList(authors, ', '),
          (Array.isArray(paper.authors) && paper.authors.length > 3
            ? ' et al.'
            : '') +
            (authors.length && year ? ', ' : '') +
            year,
        ),
      );
    const explanation = readable(item.explanation);
    if (explanation)
      card.append(
        line('p', undefined, 'Why this was suggested: ', bdi(explanation)),
      );
    if (typeof item.score === 'number')
      card.append(element('p', 'Match score: ' + item.score, 'muted'));
    if (Array.isArray(item.evidence) && item.evidence.length) {
      const refs = item.evidence
        .slice(0, 5)
        .map((e) => readable(record(e).reference))
        .filter(Boolean);
      if (refs.length)
        card.append(
          line('small', undefined, 'Evidence: ', ...isolatedList(refs, ', ')),
        );
    }
    const fit = readable(item.fit) || readable(record(item.fit).class);
    if (fit) card.append(line('p', undefined, 'Assessed fit: ', bdi(fit)));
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
        line(
          'p',
          undefined,
          ...isolatedList(
            [
              readable(evidence.id),
              readable(source.reference),
              readable(source.locator),
            ].filter(Boolean),
            ' · ',
          ),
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
  const consent = element('label', undefined, 'check');
  consent.append(auth, element('span', 'I am authorized to import this EML.'));
  panel.append(eml.wrapper, consent);
  const output = element('div');
  for (const kind of ['radar', 'inbox', 'scout'] as const) {
    const name =
      kind === 'radar'
        ? 'Research Radar'
        : kind === 'inbox'
          ? 'Academic Inbox'
          : 'Collaborator Scout';
    panel.append(
      button(
        'Run ' + name,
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
            const resultsHeading = element('h3', name + ' results');
            resultsHeading.tabIndex = -1;
            output.replaceChildren(resultsHeading);
            resultCards(output, data);
            resultsHeading.scrollIntoView({ block: 'start' });
            resultsHeading.focus({ preventScroll: true });
            announce(name + ' finished. ' + resultStatus(data) + '.');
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
                    announce('Display acknowledged');
                  }, 'Recording acknowledgement'),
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
                        const text =
                          'Acknowledge the displayed recommendations before recording feedback.';
                        alertError(text);
                        output.append(
                          element('p', text, 'notice notice-error'),
                        );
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
                      announce('Rating saved');
                    }, 'Saving rating'),
                ),
              );
            }
          }, 'Running ' + name),
        'button secondary',
      ),
    );
  }
  panel.append(output);
  main.append(panel);
}
const scopeNames: Record<string, string> = {
  'https://www.googleapis.com/auth/drive.file': 'Only files you choose for RAi',
  'synthetic:selected-read': 'Simulated read access to selected files',
};
function scopeText(scopes: string[]): string {
  if (!scopes.length) return 'No access granted';
  const known = scopes.flatMap((s) => (scopeNames[s] ? [scopeNames[s]] : []));
  const other = scopes.length - known.length;
  return [
    ...known,
    ...(other
      ? [other === 1 ? '1 other permission' : other + ' other permissions']
      : []),
  ].join('; ');
}
const statusHelp: Partial<Record<ConnectionView['status'], string>> = {
  pending: 'Authorization was started but not finished.',
  expired: 'Access expired. Reconnect to keep using its documents.',
  reconnect_required:
    'RAi cannot read this service until you reconnect. Its documents stay unavailable until then.',
  error: 'The connection reported a problem. Reconnect it or disconnect it.',
  revoking: 'Disconnecting. Pending sync work is being cancelled.',
  revoked:
    'Disconnected. Its documents and the facts derived from them are unavailable.',
};
function timeElement(prefix: string, iso: string | null, text: string) {
  const p = element('p', undefined, 'sync-time');
  if (!iso) {
    p.textContent = text;
    return p;
  }
  const time = element('time', text);
  time.dateTime = iso;
  time.title = new Date(iso).toLocaleString();
  p.append(document.createTextNode(prefix), time);
  return p;
}
function connectionCard(
  c: ConnectionView,
  begin: (connectionId?: string) => Promise<void>,
) {
  const name = providerName(c.provider),
    state = connectionStatus(c.status),
    sync = syncSummary(c);
  const card = element('section', undefined, 'card connection-card');
  const title = element('h2', name);
  title.id = 'connection-' + c.id;
  card.setAttribute('aria-labelledby', title.id);
  const badges = element('p', undefined, 'badge-row');
  badges.append(badge(state.label, state.tone));
  if (mode === 'fixture') badges.append(badge('Simulated', 'neutral'));
  card.append(title, badges);
  const help = statusHelp[c.status];
  if (help) card.append(element('p', help, 'muted'));
  card.append(element('p', 'Access: ' + scopeText(c.scopes)));
  const syncBlock = element('div', undefined, 'sync-status');
  syncBlock.append(element('h3', 'Sync'), element('p', undefined, 'badge-row'));
  syncBlock.lastElementChild!.append(badge(sync.label, sync.tone));
  syncBlock.append(
    c.lastSuccessAt
      ? timeElement(
          'Last synced ',
          c.lastSuccessAt,
          sync.last.replace(/^Last synced /, ''),
        )
      : timeElement('', null, sync.last),
  );
  if (sync.problem)
    syncBlock.append(
      element(
        'p',
        (c.jobState === 'partial'
          ? 'Last partial failure: '
          : 'Last problem: ') + sync.problem,
        'reason',
      ),
    );
  if (sync.retry && c.status === 'active')
    syncBlock.append(element('p', sync.retry, 'muted'));
  if (!c.syncEnabled)
    syncBlock.append(
      element(
        'p',
        'Sync is off by default. Nothing is fetched in the background until you enable it.',
        'muted',
      ),
    );
  card.append(syncBlock);
  const actions = element('div', undefined, 'connection-actions');
  const done: Record<ConnectionAction, string> = {
    reconnect: name + ' connected',
    disconnect: name + ' disconnected',
    enable_sync: 'Sync enabled for ' + name,
    pause_sync: 'Sync paused for ' + name,
    retry: 'Retry requested for ' + name,
  };
  const progress: Record<ConnectionAction, string> = {
    reconnect: 'Connecting ' + name,
    disconnect: 'Disconnecting ' + name,
    enable_sync: 'Enabling sync for ' + name,
    pause_sync: 'Pausing sync for ' + name,
    retry: 'Retrying sync for ' + name,
  };
  for (const option of connectionActions(c, mode)) {
    const control = button(
      option.label,
      () =>
        void perform(async () => {
          if (mode !== 'fixture' && option.action === 'reconnect') {
            await begin(c.id);
            return;
          }
          await api('/connections/' + c.id, 'POST', {
            action: option.action,
          });
          await reload();
          announce(
            done[option.action] + (mode === 'fixture' ? ' (simulated)' : ''),
          );
        }, progress[option.action]),
      option.primary ? 'button primary' : 'button secondary',
    );
    const group = element('div', undefined, 'action');
    group.append(control);
    if (option.disabledReason)
      group.append(disableWithReason(control, option.disabledReason));
    actions.append(group);
  }
  if (actions.childElementCount) card.append(actions);
  return card;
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
      throw new WorkspaceFailure(502);
    window.location.assign(url.href);
  };
  if (mode !== 'fixture')
    main.append(
      element(
        'p',
        'Connecting permits access only to files authorized for this app. Sync remains off until you enable it.',
        'muted',
      ),
      button(
        'Connect Google Drive',
        () => void perform(() => begin(), 'Connecting Google Drive'),
      ),
    );
  if (!listsLoaded) notLoaded(main, 'connections');
  else if (!connections.length)
    main.append(element('p', 'No services are connected yet.', 'empty'));
  for (const c of connections) main.append(connectionCard(c, begin));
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
/** Identifies the focused control so focus survives a re-render that rebuilds the DOM. */
function focusKey(el: Element | null): string | undefined {
  if (!el || el === document.body || !root.contains(el)) return undefined;
  if (el.tagName === 'H1') return 'h1';
  if (el.id) return '#' + el.id;
  const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
  return el.tagName + '|' + (el.closest('[id]')?.id ?? '') + '|' + name;
}
function restoreFocus(key: string | undefined) {
  if (!key || (document.activeElement && root.contains(document.activeElement)))
    return;
  let target: HTMLElement | null | undefined;
  if (key === 'h1') {
    target = root.querySelector('h1');
    if (target) target.tabIndex = -1;
  } else if (key.startsWith('#'))
    target = document.getElementById(key.slice(1));
  else {
    const tag = key.slice(0, key.indexOf('|'));
    target = [...root.querySelectorAll<HTMLElement>(tag)].find(
      (el) => focusKey(el) === key,
    );
  }
  if (target && !(target as HTMLButtonElement).disabled)
    target.focus({ preventScroll: true });
}
function render() {
  const previous = focusKey(document.activeElement);
  const main = shell();
  if (!session) {
    document.title = 'RAi · Research workspace';
    signedOut(main);
  } else if (route.view === 'connections') connectionPage(main);
  else if (route.view === 'chatgpt') chatgptPage(main);
  else if (route.view === 'evaluation' && liveRadar) evaluationPage(main);
  else if (route.view === 'project') {
    if (project && project.id === route.id) projectView(main);
    else if (projectMissing) notFound(main, 'project');
    else if (loadFailed) {
      heading(main, 'Project not loaded', 'The current version did not load.');
      notLoaded(main, 'project');
    } else heading(main, 'Loading project', 'Fetching the current version.');
  } else if (route.view === 'projects') projectList(main);
  else notFound(main, 'page');
  if (session) document.title = viewName() + ' · RAi';
  if (focusHeading) {
    focusHeading = false;
    const h1 = root.querySelector<HTMLElement>('h1');
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  } else restoreFocus(previous);
}
async function startSession() {
  resetView();
  logoutRetry = undefined;
  clearAnnouncements();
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
  } catch (error) {
    if (session && error instanceof WorkspaceFailure)
      setNotice(error.message, 'error');
    render();
  }
}
void boot();
