import type { z } from 'zod';
import type { emailSchema } from '../workflows/contracts.js';
import type { RequestContext } from '../domain/context.js';
export type Email = z.infer<typeof emailSchema>;
export interface EmailRepository {
  import(
    context: RequestContext,
    input: {
      projectId: string;
      projectVersion: number;
      authorized: true;
      identityHash: string;
      contentHash: string;
      subject: string;
      body: string;
    },
  ): Promise<{ email: Email; duplicate: boolean }>;
  /** Future drafting must use an owned project/email association, never an unscoped ID. */
  get(
    ownerId: string,
    projectId: string,
    emailId: string,
  ): Promise<Email | undefined>;
}
