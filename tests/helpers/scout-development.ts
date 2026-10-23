import {
  parseAction,
  type ScoutAction,
} from '../../src/workflows/collaborator-scout/actions.js';
import {
  ModelRefused,
  type ScoutModel,
} from '../../src/workflows/collaborator-scout/model.js';
import {
  SCOUT_PROMPT_VERSION,
  SCOUT_PROMPT_SHA256,
  type ScoutObservation,
} from '../../src/workflows/collaborator-scout/observation.js';
import { researcherFixtureSchema } from '../../src/connectors/openalex/researcher-offline.js';

export const devAuthorId = 'https://openalex.org/A701';
const checksumOrcid = (digits: string) => {
  const total = [...digits].reduce(
    (sum, digit) => (sum + Number(digit)) * 2,
    0,
  );
  const check = (12 - (total % 11)) % 11;
  return (digits + (check === 10 ? 'X' : String(check)))
    .match(/.{4}/g)!
    .join('-');
};
export const devOrcid = checksumOrcid('000000000000701');
export const devOtherOrcid = checksumOrcid('000000000000702');
export const devDate = '2026-10-21';
/** Newly authored development-only data; no benchmark case or final split is loaded here. */
export function developmentFixture(
  options: {
    years?: number[];
    bylineOrcid?: string | null;
    title?: string;
    name?: string;
    coauthors?: number;
    date?: string | null;
  } = {},
) {
  const name = options.name ?? 'Synthetic Dana Field';
  const byline = {
    id: devAuthorId,
    display_name: name,
    ...(options.bylineOrcid === null
      ? {}
      : { orcid: options.bylineOrcid ?? devOrcid }),
  };
  const profile = {
    ...byline,
    orcid: devOrcid,
    affiliations: [
      {
        institution: {
          display_name: 'Development Lab',
          id: 'https://openalex.org/I701',
        },
        years: options.years ?? [2025],
      },
    ],
  };
  const work = {
    id: 'https://openalex.org/W701',
    title: options.title ?? 'Uncertainty for cell segmentation in microscopy',
    ...(options.date === null
      ? {}
      : { publication_date: options.date ?? '2025-03-14' }),
    authorships: [
      { author: byline },
      ...Array.from({ length: options.coauthors ?? 0 }, (_, i) => ({
        author: {
          id: `https://openalex.org/A${800 + i}`,
          display_name: `Synthetic Coauthor ${i}`,
          orcid: devOtherOrcid,
        },
      })),
    ],
    topics: [{ display_name: 'Microscopy' }],
    cited_by_count: 99999,
  };
  return researcherFixtureSchema.parse({
    schemaVersion: 1,
    id: 'scout-development-v1',
    recordedAt: `${devDate}T12:00:00.000Z`,
    discoveryWorks: [{ ...work, authorships: [{ author: byline }] }],
    authors: { [devAuthorId]: profile },
    authorWorks: { [devAuthorId]: [work] },
  });
}

export type DevelopmentDecision =
  unknown | ((observation: ScoutObservation) => unknown);
export function developmentModel(decisions: readonly DevelopmentDecision[]) {
  const observations: ScoutObservation[] = [];
  const model: ScoutModel = {
    id: 'development-model',
    version: 'development-model@1',
    promptVersion: SCOUT_PROMPT_VERSION,
    promptSha256: SCOUT_PROMPT_SHA256,
    async decide({ signal }, observation, ledger) {
      signal.throwIfAborted();
      observations.push(structuredClone(observation));
      const reserved = ledger.reserveModel({
        inputTokensUpperBound: 100,
        maxOutputTokens: 20,
        paid: false,
      });
      if (!reserved.ok) throw new ModelRefused();
      const item = decisions[observation.step];
      let action: ScoutAction;
      try {
        action = parseAction(
          typeof item === 'function' ? item(observation) : item,
        );
      } catch (error) {
        ledger.settleModel(
          reserved.ticket,
          { outcome: 'invalid_output', inputTokens: 100, outputTokens: 20 },
          'synthetic',
        );
        throw error;
      }
      ledger.settleModel(
        reserved.ticket,
        { outcome: 'success', inputTokens: 100, outputTokens: 20 },
        'synthetic',
      );
      return {
        action,
        usage: {
          provider: 'offline_replay',
          provenance: 'synthetic',
          retries: 0,
          inputTokens: 100,
          outputTokens: 20,
        },
      };
    },
  };
  return { model, observations };
}
export const developmentSearch = {
  action: 'search_authors',
  keywordIndexes: [0],
  methodIndexes: [],
  limit: 3,
  rationale: 'find supported expertise',
};
export const developmentInspect = {
  action: 'inspect_author',
  authorId: devAuthorId,
  rationale: 'check candidate identity',
};
export const developmentWorks = {
  action: 'inspect_works',
  authorId: devAuthorId,
  since: '2021-10-21',
  limit: 5,
  rationale: 'check authorship and capability',
};
export const developmentAbstain = {
  action: 'abstain',
  reason: 'INSUFFICIENT_EVIDENCE',
  rationale: 'no supported next step',
};
