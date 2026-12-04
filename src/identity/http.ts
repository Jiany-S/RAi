import type { FastifyInstance, FastifyRequest } from 'fastify';
import type {} from '@fastify/cookie';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { IdentityService } from './service.js';
import { ApplicationError } from '../domain/errors.js';
import { projectLoginReturnPath } from './project-return.js';

export const sessionCookie = '__Host-rai_session',
  csrfCookie = '__Host-rai_csrf',
  loginCookie = '__Host-rai_login';
const cookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
};
export function browserCredentials(
  request: FastifyRequest,
  name = sessionCookie,
) {
  return {
    session: request.cookies[name],
    csrf: request.headers['x-csrf-token'],
    origin: request.headers.origin,
    method: request.method,
  };
}
export function registerIdentityRoutes(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse>,
  identity: IdentityService,
  origin: string,
  destination: false | string = false,
) {
  const secure = origin.startsWith('https:');
  const names = secure
    ? { session: sessionCookie, csrf: csrfCookie, login: loginCookie }
    : {
        session: 'rai_local_session',
        csrf: 'rai_local_csrf',
        login: 'rai_local_login',
      };
  const cookies = { ...cookieOptions, secure };
  app.register(async (scope) => {
    scope.addHook('onRequest', async (_req, reply) => {
      reply
        .header('cache-control', 'no-store')
        .header('referrer-policy', 'no-referrer')
        .header('x-content-type-options', 'nosniff');
    });
    const limited = {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    };
    scope.get('/auth/login', limited, async (request, reply) => {
      const query = request.query as Record<string, unknown>;
      const target = projectLoginReturnPath
        .optional()
        .safeParse(query.returnTo);
      if (
        Object.keys(query).some(
          (key) => key !== 'signup' && key !== 'returnTo',
        ) ||
        (query.signup !== undefined && query.signup !== '1') ||
        !target.success ||
        (target.data !== undefined && destination !== '/projects')
      )
        throw new ApplicationError('INVALID_INPUT');
      const result = await identity.begin(query.signup === '1', target.data);
      reply.setCookie(names.login, result.cookie, { ...cookies, maxAge: 300 });
      return reply.redirect(result.url);
    });
    scope.get('/auth/callback', limited, async (request, reply) => {
      const url = new URL(request.raw.url!, origin);
      reply.clearCookie(names.login, cookies);
      const result = await identity.complete(
        request.cookies[names.login],
        url,
        request.cookies[names.session],
      );
      reply.setCookie(names.session, result.session, {
        ...cookies,
        maxAge: 8 * 3600,
      });
      reply.setCookie(names.csrf, result.csrf, {
        ...cookies,
        httpOnly: false,
        sameSite: 'strict',
        maxAge: 8 * 3600,
      });
      return reply.redirect(
        (destination === '/projects' && result.returnTo) ||
          destination ||
          '/auth/session',
      );
    });
    scope.get('/auth/session', async (request) => {
      const actor = await identity.authenticate(
        browserCredentials(request, names.session),
      );
      return { userId: actor.subject, csrfToken: request.cookies[names.csrf] };
    });
    scope.post('/auth/logout', limited, async (request, reply) => {
      const result = await identity.logout(
        browserCredentials(request, names.session),
      );
      reply.clearCookie(names.session, cookies).clearCookie(names.csrf, {
        ...cookies,
        httpOnly: false,
        sameSite: 'strict',
      });
      return { loggedOut: true, ...result };
    });
    scope.get('/auth/logged-out', async () => ({ loggedOut: true }));
    scope.get('/', async (_request, reply) =>
      destination
        ? reply.redirect(destination)
        : {
            service: 'rai',
            login: '/auth/login',
            signup: '/auth/login?signup=1',
            session: '/auth/session',
            logout: {
              method: 'POST',
              path: '/auth/logout',
              csrfHeader: 'x-csrf-token',
            },
          },
    );
  });
}
