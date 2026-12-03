import type {
  CitationProject,
  DeleteProjectInput,
  DocumentSnapshot,
  ImportReceipt,
  IntakeResult,
  ListProjectsInput,
  ProcessingOutcome,
  ProjectDetail,
  ProjectPage,
  RenameProjectInput,
  SnapshotMetadata,
  UploadMediaType,
} from './contracts.js';
import type { SupportingPaper } from './supporting-papers.js';

/** Server-held bytes only. Never serialize this value into tools, logs or model results. */
export interface PreparedImport {
  idempotencyKey: string;
  projectId?: string;
  expectedVersion?: number;
  newProject: boolean;
  title: string;
  filename: string;
  role: 'draft';
  mediaType: UploadMediaType;
  byteLength: number;
  rawHash: string;
  requestHash: string;
  bytes: Uint8Array;
}

export interface CitationProjectRepository {
  /**
   * One transaction owns target authorization, request-key admission, exact-byte
   * resolution, quota checks and private asset/project/document/snapshot/receipt
   * writes. No preflight list followed by an unlocked create is sufficient.
   * Check explicit target existence/ownership first, including on retries.
   * Known bytes reuse the canonical receipt/snapshot without moving active head.
   * Unbound unique exact matches reuse; ambiguous/new bytes with existing projects
   * return needs_target and publish nothing. Explicit newProject honors new intent.
   */
  importFile(
    ownerId: string,
    upload: PreparedImport,
    signal: AbortSignal,
  ): Promise<IntakeResult>;
  list(
    ownerId: string,
    input: ListProjectsInput,
    signal: AbortSignal,
  ): Promise<ProjectPage>;
  get(
    ownerId: string,
    projectId: string,
    signal: AbortSignal,
  ): Promise<ProjectDetail | undefined>;
  rename(
    ownerId: string,
    input: RenameProjectInput,
    signal: AbortSignal,
  ): Promise<CitationProject | undefined>;
  delete(
    ownerId: string,
    input: DeleteProjectInput,
    signal: AbortSignal,
  ): Promise<boolean>;
  getImport(
    ownerId: string,
    importId: string,
    signal: AbortSignal,
  ): Promise<ImportReceipt | undefined>;
  getSnapshot(
    ownerId: string,
    projectId: string,
    snapshotId: string,
    signal: AbortSignal,
  ): Promise<DocumentSnapshot | undefined>;
}

/** Privileged worker capability; never expose these methods as model tools. */
export interface ProcessingClaim {
  claimToken: string;
  leaseExpiresAt: string;
  receipt: ImportReceipt;
  snapshot: SnapshotMetadata;
  bytes: Uint8Array;
}
export interface CitationProjectProcessingRepository {
  /** Claim received or expired-processing work; a live claim or terminal result is not claimable. */
  claimProcessing(
    ownerId: string,
    importId: string,
    signal: AbortSignal,
  ): Promise<ProcessingClaim | undefined>;
  /**
   * CAS on owned import/snapshot, claim token and unexpired lease; reject deleted
   * projects and obsolete claims. Validate raw hash/derived hash and bounded output
   * before an immutable terminal write. Never move activeSnapshotId here: a late
   * result may finish its own historical snapshot but cannot replace a newer head.
   * Reprocessing with a changed extractor requires a new append-only derived
   * representation operation; this initial worker contract does not overwrite one.
   */
  finishProcessing(
    ownerId: string,
    importId: string,
    claimToken: string,
    outcome: ProcessingOutcome,
    signal: AbortSignal,
  ): Promise<ImportReceipt>;
}
export interface CitationProjectStore
  extends
    CitationProjectRepository,
    CitationProjectProcessingRepository,
    CitationProjectReviewRepository {}

/** Private bridge capability. Raw archive bytes must never be a tool result. */
export interface CurrentReviewSnapshot {
  sourceGeneration?: number;
  supportingPapers?: SupportingPaper[];
  project: CitationProject;
  snapshot: DocumentSnapshot;
  archive: Uint8Array | null;
}
export interface CitationProjectReviewRepository {
  /** Owner/live/current-head admission and the snapshot read share one transaction. */
  getCurrentReviewSnapshot(
    ownerId: string,
    projectId: string,
    snapshotId: string,
    includeArchive: boolean,
    signal: AbortSignal,
  ): Promise<CurrentReviewSnapshot | undefined>;
}
