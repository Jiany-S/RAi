import type { RequestContext } from '../context.js';
import { requireActor } from '../context.js';
import {
  profileSchema,
  projectIdSchema,
  type Project,
} from '../project-profile/contracts.js';
import {
  ingestSchema,
  reviewSchema,
  MemoryError,
  parseMemory,
  selectedDocumentSchema,
  proposalSchema,
  type FactProposal,
  type SelectedDocument,
} from './contracts.js';
import { extractFacts, hashMemory } from './extract.js';
import type { MemoryRepository, MemoryTransaction } from './repository.js';

function check(context: RequestContext) {
  requireActor(context);
  if (
    context.signal.aborted ||
    (context.deadlineAt !== undefined && Date.now() >= context.deadlineAt)
  )
    throw new MemoryError('CANCELLED');
}
async function source(
  tx: MemoryTransaction,
  context: RequestContext,
  id: string,
): Promise<SelectedDocument> {
  check(context);
  const raw = await tx.getDocument(id);
  check(context);
  if (!raw) throw new MemoryError('SOURCE_UNAVAILABLE');
  const doc = parseMemory(selectedDocumentSchema, raw);
  if (
    doc.ownerId !== context.actor.subject ||
    doc.projectId !== tx.project.id ||
    !doc.selected ||
    !doc.available ||
    hashMemory(doc.content) !== doc.contentHash
  )
    throw new MemoryError('SOURCE_UNAVAILABLE');
  return doc;
}
function sameSource(proposal: FactProposal, doc: SelectedDocument) {
  return (
    proposal.sourceRevision === doc.revision &&
    proposal.sourceEpoch === doc.epoch &&
    proposal.contentHash === doc.contentHash
  );
}
export function createMemoryService(
  repository: MemoryRepository,
  now: () => string = () => new Date().toISOString(),
) {
  return {
    async ingest(context: RequestContext, input: unknown) {
      check(context);
      const request = parseMemory(ingestSchema, input);
      return repository.transaction(context, request.projectId, async (tx) => {
        if (tx.project.version !== request.expectedProjectVersion)
          throw new MemoryError('VERSION_CONFLICT');
        const doc = await source(tx, context, request.documentId);
        const old = await tx.list();
        for (const proposal of old) {
          if (
            proposal.documentId === doc.id &&
            !sameSource(proposal, doc) &&
            ['proposed', 'conflicting'].includes(proposal.state)
          )
            await tx.save({ ...proposal, state: 'superseded' });
        }
        const proposals: FactProposal[] = [];
        for (const candidate of extractFacts(doc, tx.project.version, now())) {
          const rejected = old.find(
            (row) =>
              row.state === 'rejected' &&
              row.documentId === candidate.documentId &&
              row.contentHash === candidate.contentHash &&
              row.field === candidate.field &&
              row.text === candidate.text,
          );
          proposals.push(
            rejected ??
              (await tx.insert(parseMemory(proposalSchema, candidate))),
          );
        }
        check(context);
        return {
          proposals,
          status: proposals.length
            ? ('review_required' as const)
            : ('no_structured_facts' as const),
        };
      });
    },
    async list(context: RequestContext, input: unknown) {
      check(context);
      const { projectId } = parseMemory(projectIdSchema, input);
      return repository.transaction(context, projectId, async (tx) => {
        const rows = await tx.list();
        const result = [];
        for (const proposal of rows) {
          let available = false;
          try {
            available = sameSource(
              proposal,
              await source(tx, context, proposal.documentId),
            );
          } catch (error) {
            if (
              !(error instanceof MemoryError) ||
              error.code !== 'SOURCE_UNAVAILABLE'
            )
              throw error;
          }
          result.push({ ...proposal, available });
        }
        return result;
      });
    },
    async review(context: RequestContext, input: unknown) {
      check(context);
      const request = parseMemory(reviewSchema, input);
      if (request.decision !== 'accept' && request.replaces?.length)
        throw new MemoryError('INVALID_INPUT');
      return repository.transaction(context, request.projectId, async (tx) => {
        const proposal = await tx.get(request.proposalId);
        if (
          !proposal ||
          proposal.ownerId !== context.actor.subject ||
          proposal.projectId !== tx.project.id
        )
          throw new MemoryError('NOT_FOUND');
        const doc = await source(tx, context, proposal.documentId);
        if (!sameSource(proposal, doc))
          throw new MemoryError('VERSION_CONFLICT');
        const requestHash = hashMemory(JSON.stringify(request));
        const prior = await tx.decision(request.decisionId);
        if (prior) {
          if (prior.requestHash !== requestHash)
            throw new MemoryError('REVIEW_CONFLICT');
          return prior.result;
        }
        if (tx.project.version !== request.expectedProjectVersion)
          throw new MemoryError('VERSION_CONFLICT');
        if (proposal.state !== 'proposed' && proposal.state !== 'conflicting')
          throw new MemoryError('REVIEW_CONFLICT');
        let version = tx.project.version;
        if (request.decision === 'accept') {
          const history = await tx.list();
          const requested = new Set(request.replaces ?? []);
          for (const id of requested) {
            const previous = history.find((row) => row.id === id);
            if (
              !previous ||
              previous.ownerId !== context.actor.subject ||
              previous.projectId !== tx.project.id ||
              previous.documentId !== proposal.documentId ||
              previous.field !== proposal.field
            )
              throw new MemoryError('NOT_FOUND');
            if (previous.state !== 'accepted' || sameSource(previous, doc))
              throw new MemoryError('REVIEW_CONFLICT');
          }
          // Identical facts can move to the reviewed current source binding. A
          // changed fact replaces older content only when the user names it.
          const superseded = history.filter(
            (row) =>
              row.state === 'accepted' &&
              row.documentId === proposal.documentId &&
              row.field === proposal.field &&
              !sameSource(row, doc) &&
              (row.text === proposal.text || requested.has(row.id)),
          );
          const {
            id: _id,
            ownerId: _owner,
            version: _version,
            createdAt: _created,
            updatedAt: _updated,
            ...profile
          } = tx.project;
          void _id;
          void _owner;
          void _version;
          void _created;
          void _updated;
          const cloned = structuredClone(profile);
          const facts = cloned[proposal.field];
          for (let index = facts.length - 1; index >= 0; index--)
            if (
              superseded.some(
                (row) =>
                  facts[index]!.source.kind === row.source.kind &&
                  facts[index]!.text === row.text &&
                  facts[index]!.source.reference === row.source.reference,
              )
            )
              facts.splice(index, 1);
          if (
            !facts.some(
              (fact) =>
                fact.text === proposal.text &&
                fact.source.reference === proposal.source.reference,
            )
          )
            facts.push({ text: proposal.text, source: proposal.source });
          version = await tx.updateProfile(parseMemory(profileSchema, cloned));
          for (const previous of superseded)
            await tx.save({ ...previous, state: 'superseded' });
        }
        const state =
          request.decision === 'accept'
            ? ('accepted' as const)
            : ('rejected' as const);
        await tx.save({ ...proposal, state, reviewedAt: now() });
        if (state === 'accepted')
          for (const other of await tx.list()) {
            if (
              other.id !== proposal.id &&
              other.state === 'proposed' &&
              other.expectedProjectVersion !== version
            )
              await tx.save({ ...other, state: 'conflicting' });
          }
        const result = {
          proposalId: proposal.id,
          decisionId: request.decisionId,
          state,
          projectVersion: version,
        };
        await tx.recordDecision(request.decisionId, proposal.id, {
          requestHash,
          result,
        });
        check(context);
        return result;
      });
    },
    async retrieve(
      context: RequestContext,
      input: { projectId: string; query: string; limit?: number | undefined },
    ) {
      const { z } = await import('zod');
      const request = parseMemory(
        z.strictObject({
          projectId: z.uuid(),
          query: z.string().trim().min(1).max(200),
          limit: z.number().int().min(1).max(20).default(10),
        }),
        input,
      );
      const terms = [
        ...new Set(
          request.query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [],
        ),
      ].slice(0, 20);
      check(context);
      return repository.transaction(context, request.projectId, async (tx) => {
        const result = [];
        for (const row of await tx.search(terms)) {
          try {
            if (
              row.state === 'accepted' &&
              sameSource(row, await source(tx, context, row.documentId))
            )
              result.push({
                ...row,
                available: true,
                score: terms.filter((term) =>
                  row.text.toLowerCase().includes(term),
                ).length,
              });
          } catch (error) {
            if (
              !(error instanceof MemoryError) ||
              error.code !== 'SOURCE_UNAVAILABLE'
            )
              throw error;
          }
        }
        return result
          .filter((row) => row.score > 0)
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
          .slice(0, request.limit);
      });
    },
    async workflowProject(
      context: RequestContext,
      project: Project,
    ): Promise<Project> {
      if (project.ownerId !== context.actor.subject)
        throw new MemoryError('NOT_FOUND');
      check(context);
      return repository.transaction(context, project.id, async (tx) => {
        if (tx.project.version !== project.version)
          throw new MemoryError('VERSION_CONFLICT');
        const unavailable = new Set<string>();
        const currentReviewed = new Set<string>();
        const binding = (
          field: FactProposal['field'],
          text: string,
          reference: string,
        ) => JSON.stringify([field, text, reference]);
        for (const row of await tx.list())
          if (row.state === 'accepted') {
            try {
              if (sameSource(row, await source(tx, context, row.documentId)))
                currentReviewed.add(
                  binding(row.field, row.text, row.source.reference),
                );
              else
                unavailable.add(
                  binding(row.field, row.text, row.source.reference),
                );
            } catch (error) {
              if (
                !(error instanceof MemoryError) ||
                error.code !== 'SOURCE_UNAVAILABLE'
              )
                throw error;
              unavailable.add(
                binding(row.field, row.text, row.source.reference),
              );
            }
          }
        if (
          ['aims', 'methods', 'keywords', 'context'].some((field) =>
            tx.project[field as FactProposal['field']].some(
              (fact) =>
                (fact.source.kind === 'document' ||
                  unavailable.has(
                    binding(
                      field as FactProposal['field'],
                      fact.text,
                      fact.source.reference,
                    ),
                  )) &&
                !currentReviewed.has(
                  binding(
                    field as FactProposal['field'],
                    fact.text,
                    fact.source.reference,
                  ),
                ),
            ),
          )
        )
          throw new MemoryError('REVIEW_REQUIRED');
        return structuredClone(tx.project);
      });
    },
  };
}
export type MemoryService = ReturnType<typeof createMemoryService>;
