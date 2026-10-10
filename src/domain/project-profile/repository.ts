import type { Project, ProjectProfile, ProjectQuery } from './contracts.js';

export interface ProjectRepository {
  create(ownerId: string, profile: ProjectProfile): Promise<Project>;
  get(ownerId: string, projectId: string): Promise<Project | undefined>;
  list(ownerId: string, query: ProjectQuery): Promise<readonly Project[]>;
  update(
    ownerId: string,
    projectId: string,
    expectedVersion: number,
    profile: ProjectProfile,
  ): Promise<Project | undefined>;
}
