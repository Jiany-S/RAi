import { AuthClient } from '@auth0/auth0-auth-js';
import { AuthenticationClient } from 'auth0/legacy';
import { createRemoteJWKSet, jwtVerify, customFetch as jwksFetch } from 'jose';
import type { IdentityProvider } from './contracts.js';
import { ApplicationError } from '../domain/errors.js';

/** Official Auth0 SDK owns authorization URL construction, PKCE and the code exchange.
 * RAi adds its server-side transaction binding and immutable internal UUID sessions.
 */
export function createOidcProvider(options: {
  issuer: string;
  clientId: string;
  clientSecret: string;
  origin: string;
  customFetch?: typeof fetch;
}): IdentityProvider {
  const issuer = new URL(options.issuer);
  const boundedFetch: typeof fetch = async (input, init) => {
    const abort = AbortSignal.timeout(5000);
    return (options.customFetch ?? fetch)(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, abort]) : abort,
      redirect: 'error',
    });
  };
  const client = new AuthClient({
    domain: issuer.host,
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    authorizationParams: {
      redirect_uri: options.origin + '/auth/callback',
      scope: 'openid email profile',
    },
    customFetch: boundedFetch,
  });
  // The v7 compatibility API exposes nonce validation; auth-js 1.18's getTokenByCode
  // does not accept expectedState/expectedNonce. Do not weaken callback validation.
  const exchange = new AuthenticationClient({
    domain: issuer.host,
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    fetch: boundedFetch,
    timeoutDuration: 5000,
    retry: { enabled: false },
    idTokenSigningAlg: 'RS256',
  });
  const jwks = createRemoteJWKSet(new URL('.well-known/jwks.json', issuer), {
    timeoutDuration: 5000,
    cooldownDuration: 30000,
    [jwksFetch]: boundedFetch,
  });
  return {
    async begin({ state, nonce, signup }) {
      const result = await client.buildAuthorizationUrl({
        authorizationParams: {
          state,
          nonce,
          ...(signup ? { screen_hint: 'signup' } : {}),
        },
      });
      return {
        url: result.authorizationUrl.href,
        verifier: result.codeVerifier,
      };
    },
    async complete(url, checks) {
      if (
        url.origin !== options.origin ||
        url.pathname !== '/auth/callback' ||
        url.searchParams.getAll('state').length !== 1 ||
        url.searchParams.get('state') !== checks.state
      )
        throw new ApplicationError('UNAUTHORIZED');
      const code = url.searchParams.get('code');
      if (
        !code ||
        url.searchParams.getAll('code').length !== 1 ||
        url.searchParams.has('error')
      )
        throw new ApplicationError('UNAUTHORIZED');
      const { data: tokens } = await exchange.oauth.authorizationCodeGrant(
        {
          code,
          redirect_uri: options.origin + '/auth/callback',
          code_verifier: checks.verifier,
        },
        { idTokenValidateOptions: { nonce: checks.nonce } },
      );
      if (!tokens.id_token) throw new ApplicationError('UNAUTHORIZED');
      const { payload } = await jwtVerify(tokens.id_token, jwks, {
        issuer: options.issuer,
        audience: options.clientId,
        algorithms: ['RS256'],
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'nonce'],
        maxTokenAge: '5 minutes',
      });
      if (
        payload.nonce !== checks.nonce ||
        typeof payload.sub !== 'string' ||
        (Array.isArray(payload.aud) &&
          payload.aud.length > 1 &&
          payload.azp !== options.clientId)
      )
        throw new ApplicationError('UNAUTHORIZED');
      return { issuer: options.issuer, subject: payload.sub };
    },
    async logoutUrl() {
      return (await client.buildLogoutUrl({ returnTo: options.origin + '/' }))
        .href;
    },
  };
}
