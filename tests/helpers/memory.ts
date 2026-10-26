import { randomUUID } from 'node:crypto';
import { createFixtureMemoryRepository } from '../../src/domain/project-memory/fixture.js';
import { createMemoryService } from '../../src/domain/project-memory/service.js';
import { hashMemory } from '../../src/domain/project-memory/extract.js';
import type { SelectedDocument } from '../../src/domain/project-memory/contracts.js';
import type { Project } from '../../src/domain/project-profile/contracts.js';
import { profile, alice, context } from './platform.js';

export function memoryFixture(options: { beforeCommit?: () => void } = {}) {
  const now = '2026-10-25T12:00:00.000Z';
  const project: Project = {
    ...structuredClone(profile),
    id: randomUUID(),
    ownerId: alice.subject,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const content =
    '# Aims\n- Map microscopy changes\n# Methods\n- Compare segmentation methods\n# Keywords\n- microscopy\n';
  const document: SelectedDocument = {
    id: randomUUID(),
    ownerId: alice.subject,
    projectId: project.id,
    connectionId: randomUUID(),
    selectionId: randomUUID(),
    revision: 'r1',
    epoch: 1,
    contentHash: hashMemory(content),
    observedAt: now,
    mediaType: 'text/markdown',
    content,
    selected: true,
    available: true,
  };
  const fixture = createFixtureMemoryRepository({
    projects: [project],
    documents: [document],
    ...options,
  });
  const service = createMemoryService(fixture.repository, () => now);
  const ingest = {
    projectId: project.id,
    documentId: document.id,
    expectedProjectVersion: 1,
  };
  return {
    project,
    document,
    fixture,
    service,
    ingest,
    context: context(),
    now,
  };
}
