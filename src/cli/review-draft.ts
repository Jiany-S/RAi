import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { z } from 'zod';
import { loadConfig } from '../security/config.js';
import { resolve } from 'node:path';
import {
  ReviewCredentialError,
  readReviewEnv,
  resolveReviewActor,
} from '../security/review-credential.js';
import { createRunContext } from '../observability/context.js';
import { draftContentSchema } from '../domain/approvals/content.js';
import { validated } from '../domain/project-profile/service.js';
import { ApplicationError, safeError } from '../domain/errors.js';

async function main() {
  // No piped/scripted approval mode: proof issuance is absent from REST and MCP tools.
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new ApplicationError('APPROVAL_INVALID');
  const [
    { createDatabase },
    { createPostgresDraftRepository },
    { createLogger },
  ] = await Promise.all([
    import('../db/client.js'),
    import('../db/repositories/drafts.js'),
    import('../observability/logger.js'),
  ]);
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { edit: { type: 'string' } },
  });
  const [projectId, draftId] = validated(
    z.tuple([z.uuid(), z.uuid()]),
    positionals,
  );
  // Only this command reads .env.review (relative to the working directory); it is merged in
  // memory and never written back to the process environment.
  const config = loadConfig({
    ...process.env,
    ...readReviewEnv(resolve('.env.review')),
  });
  // Review uses its own credential, never the MCP/agent token.
  const actor = resolveReviewActor(config);
  const database = createDatabase(
    config.DATABASE_URL,
    config.DB_TIMEOUT_MS,
    createLogger('silent'),
  );
  const controller = new AbortController();
  const abort = () =>
    controller.abort(new ApplicationError('OPERATION_CANCELLED'));
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  const context = { ...createRunContext(), actor, signal: controller.signal };
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const repository = createPostgresDraftRepository(database.db);
    let draft = await repository.getOwned(context, projectId, draftId);
    if (!draft) throw new ApplicationError('DRAFT_NOT_FOUND');
    if (values.edit) {
      if (statSync(values.edit).size > 32000)
        throw new ApplicationError('INVALID_INPUT');
      const content = new TextDecoder('utf-8', { fatal: true })
        .decode(readFileSync(values.edit))
        .replace(/\r\n/g, '\n');
      draft = await repository.edit(context, {
        projectId,
        draftId,
        contentHash: draft.contentHash,
        content,
      });
    }
    validated(draftContentSchema, draft.content);
    process.stdout.write(
      `Project: ${projectId}\nDraft: ${draftId}\nProfile version: ${draft.projectVersion}\nContent SHA-256: ${draft.contentHash}\nExpires: ${draft.expiresAt.toISOString()}\n\n${draft.content}\n\n`,
    );
    const decision = (
      await terminal.question(
        'Type APPROVE or REJECT for an internal-only decision, or CANCEL: ',
        { signal: controller.signal },
      )
    ).trim();
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      process.stdout.write('Review cancelled; no decision recorded.\n');
      return;
    }
    const operation = {
      ...context,
      signal: AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(config.OPERATION_TIMEOUT_MS),
      ]),
    };
    const request = {
      projectId,
      draftId,
      expectedProjectVersion: draft.projectVersion,
      contentHash: draft.contentHash,
    };
    const token = await repository.issueProof(operation, request);
    const result = await repository.review(operation, {
      ...request,
      humanReviewToken: token,
      decisionId: randomUUID(),
      decision: decision === 'APPROVE' ? 'approve' : 'reject',
    });
    // The proof is never printed, saved to a file, returned to an agent, or sent externally.
    process.stdout.write(
      JSON.stringify({
        draftId: result.draftId,
        status: result.status,
        delivery: result.delivery,
        decisionId: result.decisionId,
      }) + '\n',
    );
  } finally {
    terminal.close();
    await database.close();
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  }
}
main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify(
      error instanceof ReviewCredentialError
        ? { status: 'error', code: error.code, message: error.message }
        : { status: 'error', code: safeError(error).code },
    ) + '\n',
  );
  process.exitCode = 1;
});
