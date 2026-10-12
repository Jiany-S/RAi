import type { z } from 'zod';
import type { emailSchema } from '../../workflows/contracts.js';

export type Email = z.infer<typeof emailSchema>;

/**
 * Owner- and project-scoped email read for draft generation. Absent, foreign-owner and
 * foreign-project emails are indistinguishable: all resolve to undefined.
 * The PostgreSQL implementation waits for the email table from issue #5.
 */
export interface EmailLookup {
  getOwned(
    ownerId: string,
    projectId: string,
    emailId: string,
  ): Promise<Email | undefined>;
}
