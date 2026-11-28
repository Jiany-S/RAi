import * as oidc from 'openid-client';
import type { IdentityProvider } from './contracts.js';
import { ApplicationError } from '../domain/errors.js';

/** One maintained OIDC client owns code exchange, PKCE and signed ID-token validation. */
export function createOidcProvider(options: {
  issuer: string;
  clientId: string;
  clientSecret: string;
  origin: string;
  customFetch?: typeof fetch;
}): IdentityProvider {
  const issuer = new URL(options.issuer);
  const callback = options.origin + '/auth/callback';
  if (issuer.protocol !== 'https:' || options.issuer !== issuer.origin + '/')
    throw new ApplicationError('INVALID_INPUT');
  const boundedFetch: oidc.CustomFetch = async (url, init) => {
    // This deployment uses one configured issuer. Discovery cannot redirect credentials elsewhere.
    if (new URL(url).origin !== issuer.origin)
      throw new ApplicationError('UNAUTHORIZED');
    const { body, ...rest } = init;
    return (options.customFetch ?? fetch)(url, {
      ...rest,
      ...(body !== undefined ? { body } : {}),
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(5000)])
        : AbortSignal.timeout(5000),
      redirect: 'error',
    });
  };
  let pending: Promise<oidc.Configuration> | undefined;
  const configuration = () => {
    pending ??= oidc
      .discovery(
        issuer,
        options.clientId,
        {
          client_secret: options.clientSecret,
          id_token_signed_response_alg: 'RS256',
        },
        oidc.ClientSecretPost(options.clientSecret),
        {
          [oidc.customFetch]: boundedFetch,
          timeout: 5,
          execute: [oidc.enableNonRepudiationChecks],
        },
      )
      .then((config) => {
        const metadata = config.serverMetadata();
        for (const value of [
          metadata.authorization_endpoint,
          metadata.token_endpoint,
          metadata.jwks_uri,
          metadata.end_session_endpoint,
        ]) {
          if (value && new URL(value).origin !== issuer.origin)
            throw new ApplicationError('UNAUTHORIZED');
        }
        if (!metadata.code_challenge_methods_supported?.includes('S256'))
          throw new ApplicationError('UNAUTHORIZED');
        return config;
      })
      .catch(() => {
        pending = undefined;
        throw new ApplicationError('UNAUTHORIZED');
      });
    return pending;
  };
  return {
    async begin({ state, nonce, signup }) {
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(await configuration(), {
        redirect_uri: callback,
        response_type: 'code',
        scope: 'openid',
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        ...(signup ? { screen_hint: 'signup' } : {}),
      });
      return { url: url.href, verifier };
    },
    async complete(url, checks) {
      try {
        if (
          url.origin + url.pathname !== callback ||
          url.searchParams.getAll('state').length !== 1 ||
          url.searchParams.getAll('code').length !== 1 ||
          url.searchParams.has('error')
        )
          throw new Error('INVALID_CALLBACK');
        const tokens = await oidc.authorizationCodeGrant(
          await configuration(),
          url,
          {
            expectedState: checks.state,
            expectedNonce: checks.nonce,
            pkceCodeVerifier: checks.verifier,
            idTokenExpected: true,
          },
        );
        const claims = tokens.claims();
        if (!claims?.sub || claims.sub.length > 512)
          throw new Error('INVALID_IDENTITY');
        return { issuer: options.issuer, subject: claims.sub };
      } catch {
        throw new ApplicationError('UNAUTHORIZED');
      }
    },
    async logoutUrl() {
      const config = await configuration();
      if (!config.serverMetadata().end_session_endpoint) return undefined;
      return oidc.buildEndSessionUrl(config, {
        client_id: options.clientId,
        post_logout_redirect_uri: options.origin + '/',
      }).href;
    },
  };
}
