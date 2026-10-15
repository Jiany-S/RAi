import type { RequestContext } from '../domain/context.js';
import type { Email, EmailLookup } from '../domain/email/lookup.js';
export type { Email } from '../domain/email/lookup.js';
export interface EmailRepository extends EmailLookup {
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
}
