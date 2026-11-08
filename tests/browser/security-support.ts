/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

/**
 * Helpers for the security journey specs. Not a spec file: Playwright only runs *.spec.ts.
 * Everything here talks to the loopback fixture on 127.0.0.1:4317 only.
 */

export const ORIGIN = 'http://127.0.0.1:4317';
/** A reserved name that never resolves; requests to it are always answered by page.route. */
export const ATTACKER = 'http://attacker.test';
export const API = '/workspace-api';

export type User = 'alice' | 'bob';

/** A signed-in API client with its own cookie jar, created through the fixture session route. */
export interface ApiUser {
  readonly request: APIRequestContext;
  readonly csrf: string;
  readonly name: string;
}

export async function apiUser(user: User): Promise<ApiUser> {
  const request = await playwrightRequest.newContext({ baseURL: ORIGIN });
  const minted = await request.post('/fixture/session', {
    headers: { origin: ORIGIN },
    data: { user },
  });
  expect(minted.ok()).toBe(true);
  const session = (await (await request.get(API + '/session')).json()) as {
    csrfToken: string;
    name: string;
  };
  return { request, csrf: session.csrfToken, name: session.name };
}

/** Reads the CSRF token of whichever session the page's browser context currently holds. */
export async function pageCsrf(page: Page): Promise<string> {
  const response = await page.request.get(API + '/session');
  expect(response.status()).toBe(200);
  return ((await response.json()) as { csrfToken: string }).csrfToken;
}

/** Headers a legitimate same-origin client sends on a state-changing request. */
export function writeHeaders(csrf: string): Record<string, string> {
  return { origin: ORIGIN, 'x-csrf-token': csrf };
}

export interface ProjectRow {
  id: string;
  title: string;
  version: number;
  ownerId: string;
}

export async function projectsOf(
  request: APIRequestContext,
): Promise<ProjectRow[]> {
  const response = await request.get(API + '/projects');
  expect(response.status()).toBe(200);
  return (await response.json()) as ProjectRow[];
}

export async function connectionsOf(
  request: APIRequestContext,
): Promise<{ id: string; provider: string; status: string }[]> {
  const response = await request.get(API + '/connections');
  expect(response.status()).toBe(200);
  return (await response.json()) as {
    id: string;
    provider: string;
    status: string;
  }[];
}

const recorded = () => new Date().toISOString();
export function fact(text: string, reference = 'browser:security-journey') {
  return {
    text,
    source: { kind: 'manual' as const, reference, recordedAt: recorded() },
  };
}

/** A minimal valid profile body for POST /projects. */
export function profile(title: string) {
  return {
    title,
    aims: [fact('Synthetic aim')],
    methods: [fact('Synthetic method')],
    keywords: [fact('synthetic')],
    context: [],
  };
}

/** Counts JavaScript dialogs (alert/confirm/prompt) raised by the page and dismisses them. */
export function countDialogs(page: Page): { readonly count: number } {
  const state = { count: 0 };
  page.on('dialog', (dialog) => {
    state.count++;
    void dialog.dismiss().catch(() => undefined);
  });
  return state;
}

export interface InertReport {
  /** Any value written to window.__xss by a payload that executed. */
  executed: unknown;
  /** Script elements other than the workspace bundle. */
  scripts: string[];
  /** Elements that untrusted text could only produce if it was parsed as HTML. */
  markup: string[];
  /** Inline event-handler attributes anywhere in the document. */
  handlers: string[];
  /** Links whose scheme is not https and whose origin is not the workspace itself. */
  unsafeLinks: string[];
  /** Horizontal overflow of the document in CSS pixels. */
  overflow: number;
  /** Elements that extend past the right edge outside a deliberate horizontal scroller. */
  wide: string[];
}

/** Inspects the rendered DOM for any sign that untrusted text was interpreted as markup or code. */
export async function inspectInert(page: Page): Promise<InertReport> {
  return page.evaluate(() => {
    const app = document.querySelector('#app') ?? document.body;
    const scrolls = (el: Element): boolean => {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    const width = document.documentElement.clientWidth;
    return {
      executed: (window as unknown as { __xss?: unknown }).__xss,
      scripts: [...document.querySelectorAll('script')]
        .map((s) => s.getAttribute('src') ?? 'inline:' + s.textContent)
        .filter((src) => src !== '/workspace/client.js'),
      markup: [
        ...app.querySelectorAll(
          'img, svg, iframe, object, embed, video, audio, math, b, i, style, link, meta, base, form[action], button[formaction], [srcdoc]',
        ),
      ].map((el) => el.outerHTML.slice(0, 120)),
      handlers: [...document.querySelectorAll('*')].flatMap((el) =>
        [...el.attributes]
          .filter((a) => /^on/i.test(a.name))
          .map((a) => el.tagName.toLowerCase() + '[' + a.name + ']'),
      ),
      unsafeLinks: [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
        .filter((a) => {
          const url = new URL(a.href, location.href);
          return !(url.protocol === 'https:' || url.origin === location.origin);
        })
        .map((a) => a.getAttribute('href') ?? ''),
      overflow: document.documentElement.scrollWidth - width,
      wide: [...app.querySelectorAll<HTMLElement>('*')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.right > width + 1 &&
            getComputedStyle(el).position !== 'fixed' &&
            !scrolls(el)
          );
        })
        .map((el) => el.tagName.toLowerCase() + '.' + el.className)
        .slice(0, 5),
    };
  });
}

export async function expectInert(
  page: Page,
  dialogs: { readonly count: number },
): Promise<void> {
  const report = await inspectInert(page);
  expect(report.executed, 'an untrusted payload executed').toBeUndefined();
  expect(report.scripts, 'script injected into the page').toEqual([]);
  expect(report.markup, 'untrusted text parsed as markup').toEqual([]);
  expect(report.handlers, 'inline event handlers present').toEqual([]);
  expect(report.unsafeLinks, 'links with an unsafe scheme').toEqual([]);
  expect(dialogs.count, 'a JavaScript dialog fired').toBe(0);
}

/** The document does not scroll sideways and no element sticks out past the right edge. */
export async function expectContained(page: Page): Promise<void> {
  const report = await inspectInert(page);
  expect(report.overflow, 'document scrolls horizontally').toBeLessThanOrEqual(
    0,
  );
  expect(report.wide, 'elements extend past the right edge').toEqual([]);
}

/** True when some element matching the selector has exactly this text content. */
export async function hasExactText(
  page: Page,
  selector: string,
  text: string,
): Promise<boolean> {
  return page.evaluate(
    ([sel, value]) =>
      [...document.querySelectorAll(sel!)].some(
        (el) => el.textContent === value,
      ),
    [selector, text] as const,
  );
}

/** Describes document.activeElement: its accessible name, and whether a focus indicator is rendered. */
export function describeFocus() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body)
    return {
      name: '(body)',
      tag: 'body',
      visibleRing: false,
      inViewport: false,
    };
  const cs = getComputedStyle(el);
  const outline =
    cs.outlineStyle !== 'none' &&
    parseFloat(cs.outlineWidth) > 0 &&
    cs.outlineColor !== 'transparent';
  const shadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';
  const name =
    el.getAttribute('aria-label') ||
    (el as HTMLInputElement).labels?.[0]?.textContent ||
    el.textContent ||
    '';
  const r = el.getBoundingClientRect();
  return {
    name: name.replace(/\s+/g, ' ').trim(),
    tag: el.tagName.toLowerCase(),
    visibleRing: outline || shadow,
    inViewport:
      r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
  };
}
