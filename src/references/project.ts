import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parse } from './bibtex/index.js';
import { referenceFromBibtex } from './match/index.js';
import type { ReferenceInput } from './resolve.js';

export interface ProjectInput {
  entries: ReferenceInput[];
  files: { file: string; sha256: string; entries: number }[];
  warnings: {
    file: string;
    code:
      | 'SYMLINK_SKIPPED'
      | 'DUPLICATE_ENTRY'
      | 'DUPLICATE_FIELD'
      | 'MALFORMED'
      | 'LIMIT'
      | 'INVALID_INPUT'
      | 'NOT_FOUND'
      | 'DUPLICATE';
    line?: number;
    column?: number;
  }[];
}
/** Reads inert .bib data only. Nested symlinks are skipped; no TeX/includes/process execution. */
export async function loadBibtexProject(
  directory: string,
): Promise<ProjectInput> {
  const root = await realpath(directory);
  if (!(await lstat(root)).isDirectory())
    throw new Error('INVALID_REFERENCE_PROJECT');
  const input: ProjectInput = { entries: [], files: [], warnings: [] };
  let scanned = 0,
    bytes = 0;
  async function walk(path: string, depth: number): Promise<void> {
    if (depth > 12) throw new Error('REFERENCE_PROJECT_LIMIT');
    const children: Dirent[] = [];
    for await (const child of await opendir(path)) {
      if (++scanned > 10000) throw new Error('REFERENCE_PROJECT_LIMIT');
      children.push(child);
    }
    children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const child of children) {
      const full = join(path, child.name),
        file = relative(root, full).replace(/\\/g, '/');
      if (file.length > 500) throw new Error('REFERENCE_PROJECT_LIMIT');
      if (child.isSymbolicLink()) {
        input.warnings.push({ file, code: 'SYMLINK_SKIPPED' });
        continue;
      }
      if (child.isDirectory()) {
        if (!['.git', '.tools', 'node_modules'].includes(child.name))
          await walk(full, depth + 1);
        continue;
      }
      if (!child.isFile() || !child.name.toLowerCase().endsWith('.bib'))
        continue;
      const handle = await open(full, 'r');
      let source: string;
      try {
        const stat = await handle.stat();
        if (
          !stat.isFile() ||
          stat.size > 2097152 ||
          bytes + stat.size > 16777216 ||
          input.files.length >= 100
        )
          throw new Error('REFERENCE_PROJECT_LIMIT');
        const buffer = Buffer.alloc(2097153);
        let size = 0;
        while (size < buffer.length) {
          const chunk = await handle.read(buffer, size, buffer.length - size);
          if (!chunk.bytesRead) break;
          size += chunk.bytesRead;
        }
        if (size > 2097152 || (bytes += size) > 16777216)
          throw new Error('REFERENCE_PROJECT_LIMIT');
        source = new TextDecoder('utf-8', {
          fatal: true,
          ignoreBOM: true,
        }).decode(buffer.subarray(0, size));
      } finally {
        await handle.close();
      }
      const parsed = parse(source);
      if (!parsed.ok) {
        input.warnings.push({
          file,
          code: parsed.error.code,
          line: parsed.error.line,
          column: parsed.error.column,
        });
        input.files.push({
          file,
          sha256: createHash('sha256').update(source).digest('hex'),
          entries: 0,
        });
        continue;
      }
      for (const warning of parsed.document.warnings)
        input.warnings.push({
          file,
          code: warning.code,
          line: warning.line,
          column: warning.column,
        });
      input.files.push({
        file,
        sha256: createHash('sha256').update(source).digest('hex'),
        entries: parsed.document.entries.length,
      });
      for (const entry of parsed.document.entries) {
        input.entries.push({
          key: entry.key,
          file,
          reference: referenceFromBibtex(entry),
        });
        if (input.entries.length > 1000)
          throw new Error('REFERENCE_PROJECT_LIMIT');
      }
    }
  }
  await walk(root, 0);
  if (!input.files.length) throw new Error('REFERENCE_BIBLIOGRAPHY_MISSING');
  return input;
}
