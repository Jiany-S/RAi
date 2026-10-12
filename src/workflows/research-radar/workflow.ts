import type { PaperProvider } from '../../connectors/papers.js';
import { checkCancellation } from '../../connectors/papers.js';
import { ApplicationError } from '../../domain/errors.js';
import type { WorkflowBindings } from '../contracts.js';
import { buildRadarQuery } from './query.js';
import { RADAR_STRATEGY_VERSION, rankPapers } from './rank.js';

const MAX_CANDIDATES = 50;
const CANDIDATE_MULTIPLIER = 3;

/**
 * Offline and live retrieval are separate, explicit modes. A missing or mismatched provider fails
 * with WORKFLOW_UNAVAILABLE; this workflow never substitutes one mode for the other.
 */
export function createRadarWorkflow(providers: {
  live?: PaperProvider;
  offline: PaperProvider;
}): NonNullable<WorkflowBindings['radar']> {
  return async (context, project, input) => {
    const provider = input.mode === 'live' ? providers.live : providers.offline;
    if (!provider || provider.mode !== input.mode)
      throw new ApplicationError('WORKFLOW_UNAVAILABLE');
    checkCancellation(context.signal);
    const result = await provider.search(context, {
      query: buildRadarQuery(project),
      limit: Math.min(MAX_CANDIDATES, input.limit * CANDIDATE_MULTIPLIER),
    });
    checkCancellation(context.signal);
    if (result.mode !== input.mode)
      throw new ApplicationError('OUTPUT_INVALID');
    // Open question (docs/proposals/radar-retrieval-status.md): a partial result keeps its
    // recommendations, but the radar output contract has no field for result.status/warnings, so
    // callers cannot currently see that retrieval was partial. Do not change the contract here.
    return {
      projectId: project.id,
      projectVersion: project.version,
      mode: input.mode,
      strategyVersion: RADAR_STRATEGY_VERSION,
      recommendations: rankPapers(result.papers, project, input.limit),
      usage: result.usage,
    };
  };
}
