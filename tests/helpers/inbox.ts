import type { z } from 'zod';
import type { Project } from '../../src/domain/project-profile/contracts.js';
import type { emailSchema } from '../../src/workflows/contracts.js';
import { sha256Hex } from '../../src/domain/approvals/hash.js';
import { alice, profile } from './platform.js';

export type TestEmail = z.infer<typeof emailSchema>;
export const emailId = '30000000-0000-4000-8000-000000000001';
export const projectId = '20000000-0000-4000-8000-000000000001';

export function email(
  overrides: { subject?: string; body?: string } = {},
): TestEmail {
  const body = overrides.body ?? 'Could we meet next week to discuss the data?';
  return {
    id: emailId,
    subject: {
      trust: 'untrusted',
      text: overrides.subject ?? 'Meeting request',
      source: 'eml:test',
    },
    body: { trust: 'untrusted', text: body, source: 'eml:test' },
    source: {
      kind: 'fixture',
      reference: 'synthetic:email',
      recordedAt: '2026-10-11T00:00:00Z',
    },
    contentHash: sha256Hex(body),
  };
}

export function project(version = 1): Project {
  return {
    ...profile,
    id: projectId,
    ownerId: alice.subject,
    version,
    createdAt: '2026-10-10T00:00:00Z',
    updatedAt: '2026-10-10T00:00:00Z',
  };
}
