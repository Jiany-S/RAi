import type { RequestContext } from '../context.js';
import type { Project, ProjectProfile } from '../project-profile/contracts.js';
import type {
  FactProposal,
  SelectedDocument,
  StoredDecision,
} from './contracts.js';

/** The implementation locks the owned project and source authority until commit/rollback. */
export interface MemoryTransaction {
  readonly project: Project;
  getDocument(id: string): Promise<SelectedDocument | undefined>;
  list(): Promise<FactProposal[]>;
  search(terms: readonly string[]): Promise<FactProposal[]>;
  get(id: string): Promise<FactProposal | undefined>;
  insert(proposal: FactProposal): Promise<FactProposal>;
  save(proposal: FactProposal): Promise<void>;
  decision(id: string): Promise<StoredDecision | undefined>;
  recordDecision(
    id: string,
    proposalId: string,
    decision: StoredDecision,
  ): Promise<void>;
  updateProfile(profile: ProjectProfile): Promise<number>;
}
export interface MemoryRepository {
  transaction<T>(
    context: RequestContext,
    projectId: string,
    body: (tx: MemoryTransaction) => Promise<T>,
  ): Promise<T>;
}
