import { locate } from '../references/latex/index.js';
import type { Project } from '../references/latex/index.js';
import { draftInput, hostedDraftInput } from '../review-ui/contracts.js';
import type { Draft } from '../references/audit/scan.js';

export type SourceRepresentation =
  'original-source-zip@1' | 'reachable-source-zip@2';
export class SourcePreparationError extends Error {
  constructor(
    readonly code:
      | 'ROOT_SELECTION_REQUIRED'
      | 'SOURCE_SELECTION_LIMIT'
      | 'SOURCE_INVALID'
      | 'SOURCE_SCOPE_AMBIGUOUS',
  ) {
    super(code);
  }
}

/** Archive safety is enforced before this call. No source execution or external reads. */
export function prepareSourceFiles(
  files: readonly { path: string; bytes: Uint8Array }[],
  representation: SourceRepresentation = 'reachable-source-zip@2',
): {
  draft: Draft;
  project: Project;
  representation: SourceRepresentation;
  sourceBytes: number;
  excludedFiles: number;
} {
  const selected = files.filter((file) => /\.(tex|bib)$/iu.test(file.path));
  const sources: Record<string, string> = {};
  try {
    for (const file of selected) {
      const text = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(file.bytes);
      if (!Buffer.from(text, 'utf8').equals(Buffer.from(file.bytes)))
        throw new Error('INVALID_SOURCE_ENCODING');
      sources[file.path] = text;
    }
  } catch {
    throw new SourcePreparationError('SOURCE_INVALID');
  }
  const found = locate(sources);
  if (!found.ok)
    throw new SourcePreparationError(
      found.error.code === 'ROOT_AMBIGUOUS' ||
        found.error.code === 'ROOT_NOT_FOUND'
        ? 'ROOT_SELECTION_REQUIRED'
        : 'SOURCE_INVALID',
    );
  const reachable = new Set([
    ...found.project.files,
    ...found.project.bibliographies,
  ]);
  const prepared =
    representation === 'original-source-zip@1'
      ? sources
      : Object.fromEntries(
          Object.entries(sources).filter(([path]) => reachable.has(path)),
        );
  const parsed = (
    representation === 'original-source-zip@1' ? draftInput : hostedDraftInput
  ).safeParse({ sources: prepared, root: found.project.root });
  if (!parsed.success)
    throw new SourcePreparationError('SOURCE_SELECTION_LIMIT');
  // Removing unlinked files must never resolve an ambiguous include or change warnings,
  // citations or reachable file order. Refuse instead of silently changing interpretation.
  if (representation !== 'original-source-zip@1') {
    const projected = locate(prepared, { root: found.project.root });
    const semantics = (project: Project) =>
      JSON.stringify([
        project.files,
        project.bibliographies,
        project.citations,
        project.warnings,
      ]);
    if (
      !projected.ok ||
      semantics(projected.project) !== semantics(found.project)
    )
      throw new SourcePreparationError('SOURCE_SCOPE_AMBIGUOUS');
  }
  return {
    draft: { sources: parsed.data.sources, root: found.project.root },
    project: found.project,
    representation,
    sourceBytes: Object.values(prepared).reduce(
      (total, text) => total + Buffer.byteLength(text),
      0,
    ),
    excludedFiles: selected.length - Object.keys(prepared).length,
  };
}
