/**
 * Workspace views addressed by real paths through the History API, e.g. /workspace/connections
 * and /workspace/projects/<uuid>.
 *
 * Why History API rather than hash routes: fragments are already in use for in-page targets (the
 * skip link's #content and the project section index), so hash routing would make those links
 * change the view. Real paths also give clean deep links. The server serves the same static,
 * data-free index.html for the fixed set of paths in src/workspace/routes.ts with the same
 * headers as /workspace; every data request is still authorized by the API, so a path never
 * grants access by itself. Project IDs in the path are only a lookup key: an unknown ID, another
 * user's ID, and an ID of the right shape that the API rejects all render the same "Project not
 * found" state. A path that is not ID-shaped at all makes no request and is "Page not found", which
 * depends only on the text of the address.
 */
export type Route =
  | { view: 'projects' }
  | { view: 'project'; id: string }
  | { view: 'connections' }
  | { view: 'chatgpt' }
  | { view: 'evaluation' }
  | { view: 'not_found' };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/workspace') return { view: 'projects' };
  if (path === '/workspace/connections') return { view: 'connections' };
  if (path === '/workspace/chatgpt') return { view: 'chatgpt' };
  if (path === '/workspace/evaluation') return { view: 'evaluation' };
  const project = /^\/workspace\/projects\/([^/]+)$/.exec(path);
  if (project) {
    let id = '';
    try {
      id = decodeURIComponent(project[1]!);
    } catch {
      return { view: 'not_found' };
    }
    return uuid.test(id)
      ? { view: 'project', id: id.toLowerCase() }
      : { view: 'not_found' };
  }
  return { view: 'not_found' };
}

export function routePath(route: Route): string {
  switch (route.view) {
    case 'project':
      return '/workspace/projects/' + encodeURIComponent(route.id);
    case 'connections':
    case 'chatgpt':
    case 'evaluation':
      return '/workspace/' + route.view;
    default:
      return '/workspace';
  }
}

export function sameRoute(a: Route, b: Route): boolean {
  return routePath(a) === routePath(b) && a.view === b.view;
}
