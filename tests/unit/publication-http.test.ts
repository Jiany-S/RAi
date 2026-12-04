import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { registerPublicationRoutes } from '../../src/publication/http.js';

it('publishes the staging client only with the staging endpoint', async () => {
  for (const origin of [
    'https://web-production-95553.up.railway.app',
    'https://release.example.invalid',
    'https://web-production-95553.up.railway.app.other.invalid',
  ]) {
    const app = Fastify();
    registerPublicationRoutes(app, { origin });
    try {
      const response = await app.inject('/get-started');
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain(origin + '/mcp');
      if (origin === 'https://web-production-95553.up.railway.app') {
        expect(response.body).toContain('tpc_apwajPFcdV16frGxPbGt36');
        expect(response.body).toContain('no client secret');
      } else {
        expect(response.body).not.toContain('tpc_apwajPFcdV16frGxPbGt36');
        expect(response.body).toContain(
          'Manual OAuth client settings have not been published for this deployment',
        );
      }
    } finally {
      await app.close();
    }
  }
});

it('serves public policies without disclosing private state or claiming a completed launch', async () => {
  const app = Fastify();
  registerPublicationRoutes(app, { origin: 'https://rai.example' });
  try {
    for (const url of [
      '/about',
      '/privacy',
      '/terms',
      '/support',
      '/get-started',
    ]) {
      const r = await app.inject({ method: 'GET', url });
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-type']).toContain('text/html');
      expect(r.headers['content-security-policy']).toContain(
        "default-src 'none'",
      );
      expect(r.body).toContain('jianysamara@gmail.com');
      expect(r.body).toContain('Publication preparation');
      expect(r.body).not.toMatch(/<script|access_token|client_secret=/u);
    }
    expect(
      (await app.inject('/.well-known/openai-apps-challenge')).statusCode,
    ).toBe(404);
  } finally {
    await app.close();
  }
});

it('returns only an explicitly configured proof and requires retention disclosures before policy approval', async () => {
  const app = Fastify();
  const token = 'public-domain-proof_123456';
  registerPublicationRoutes(app, {
    origin: 'https://rai.example',
    domainChallenge: token,
    policyApproved: true,
    backupRetentionDays: 7,
    logRetentionDays: 30,
  });
  try {
    const proof = await app.inject('/.well-known/openai-apps-challenge');
    expect(proof.body).toBe(token);
    expect(proof.headers['content-type']).toContain('text/plain');
    for (const url of ['/privacy', '/terms']) {
      const approved = await app.inject(url);
      expect(approved.body).toContain('Effective December 4, 2026');
      expect(approved.body).not.toMatch(
        /Draft prepared|Publication preparation/u,
      );
    }
    const page = await app.inject('/privacy');
    expect(page.body).toContain('RAi-managed backup copies is 7 days');
    expect(page.body).toContain(
      'RAi-managed operational log copies is 30 days',
    );
    expect(page.body).toContain(
      'dashboard visibility alone does not establish permanent deletion',
    );
  } finally {
    await app.close();
  }
  expect(() =>
    registerPublicationRoutes(Fastify(), {
      origin: 'https://rai.example',
      domainChallenge: 'token\r\ninjected',
    }),
  ).toThrow('INVALID_PUBLICATION_CONFIGURATION');
  expect(() =>
    registerPublicationRoutes(Fastify(), {
      origin: 'https://rai.example',
      policyApproved: true,
    }),
  ).toThrow('INVALID_PUBLICATION_CONFIGURATION');
});
