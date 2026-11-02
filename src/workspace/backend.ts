import type { RequestContext, Actor } from '../domain/context.js';
import type {
  Project,
  ProjectProfile,
} from '../domain/project-profile/contracts.js';
import type { MemoryService } from '../domain/project-memory/service.js';

export interface WorkspaceSession {
  actor: Actor;
  csrfToken: string;
  name: string;
  expiresAt: string;
}
export interface ConnectionView {
  id: string;
  epoch?: number;
  provider: 'google-drive' | 'overleaf' | 'onedrive';
  status:
    | 'pending'
    | 'active'
    | 'expired'
    | 'reconnect_required'
    | 'revoking'
    | 'revoked'
    | 'error';
  scopes: string[];
  syncEnabled: boolean;
  jobState:
    | 'queued'
    | 'running'
    | 'succeeded'
    | 'partial'
    | 'paused'
    | 'failed'
    | 'cancelled';
  lastSuccessAt: string | null;
  errorCode: string | null;
}
export interface DocumentView {
  id: string;
  connectionId: string | null;
  title: string;
  revision: string;
  selected: boolean;
  available: boolean;
}
/** Required production adapters: no development bearer token or fixture fallback. */
export interface WorkspaceBackend {
  mode: 'fixture' | 'live';
  /** True only in the explicit live-Radar fixture, where Radar makes a real public paper search. */
  liveRadar?: boolean;
  loginPath: string | null;
  session(
    cookie: string | undefined,
    signal: AbortSignal,
  ): Promise<WorkspaceSession | undefined>;
  logout(
    cookie: string | undefined,
    signal: AbortSignal,
  ): Promise<{ redirect?: string | undefined }>;
  projects(context: RequestContext): Promise<Project[]>;
  project(context: RequestContext, projectId: string): Promise<Project>;
  createProject(
    context: RequestContext,
    profile: ProjectProfile,
  ): Promise<Project>;
  updateProject(
    context: RequestContext,
    projectId: string,
    expectedVersion: number,
    profile: ProjectProfile,
  ): Promise<Project>;
  deleteProject(
    context: RequestContext,
    projectId: string,
    expectedVersion: number,
  ): Promise<void>;
  connections(context: RequestContext): Promise<ConnectionView[]>;
  connection(
    context: RequestContext,
    id: string,
    action: 'reconnect' | 'disconnect' | 'enable_sync' | 'pause_sync' | 'retry',
  ): Promise<void>;
  documents(
    context: RequestContext,
    projectId: string,
  ): Promise<DocumentView[]>;
  select(
    context: RequestContext,
    projectId: string,
    documentId: string,
    selected: boolean,
  ): Promise<void>;
  run(
    context: RequestContext,
    projectId: string,
    kind: 'radar' | 'inbox' | 'scout',
    input: {
      expectedProjectVersion: number;
      eml?: string | undefined;
      authorized?: boolean | undefined;
    },
  ): Promise<unknown>;
  scoutEvent(
    context: RequestContext,
    kind: 'present' | 'feedback',
    input: unknown,
  ): Promise<unknown>;
  memory: MemoryService;
}
