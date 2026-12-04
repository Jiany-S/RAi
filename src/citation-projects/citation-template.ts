import type { ConfirmedTemplate } from '../references/audit/format.js';
import { openDraft } from '../references/audit/scan.js';
import type { Draft } from '../references/audit/scan.js';
import { resolveTexInclude } from '../references/latex/index.js';
import type { Project } from '../references/latex/index.js';

const genericId =
  /^(?:operator|manuscript)-generic-(cite|citep|parencite|autocite)@1$/u;

/** Read masked, top-level preamble declarations in literal include order, without TeX execution. */
function packages(project: Project): Set<string> {
  const found = new Set<string>();
  const visited = new Set<string>();
  let depth = 0;
  let conditionalDepth = 0;
  let body = false;
  const visit = (file: string) => {
    if (visited.has(file)) return;
    visited.add(file);
    const preamble = project.proseSources[file];
    if (preamble === undefined) return;
    let end = preamble.length;
    for (let index = 0; index < end; index++) {
      const character = preamble[index];
      if (character === '{') depth++;
      if (character === '}') depth--;
      if (character !== '\\') continue;
      const command = /^\\([A-Za-z@]+|[^\r\n])/u.exec(preamble.slice(index));
      if (!command) continue;
      index += command[0].length - 1;
      const name = command[1]!;
      if (depth !== 0) continue;
      if (/^if/u.test(name)) conditionalDepth++;
      if (name === 'fi') conditionalDepth = Math.max(0, conditionalDepth - 1);
      if (conditionalDepth) continue;
      if (name === 'endinput') {
        // TeX finishes the current line before ending the included file.
        const lineEnd = preamble.slice(index + 1).search(/[\r\n]/u);
        if (lineEnd >= 0) end = index + 1 + lineEnd;
        continue;
      }
      const rest = preamble.slice(index + 1, end);
      if (name === 'begin' && /^\s*\{\s*document\s*\}/u.test(rest)) {
        body = true;
        return;
      }
      if (name === 'input' || name === 'include' || name === 'subfile') {
        const argument =
          /^\s*\{([^{}]*)\}/u.exec(rest) ??
          (name === 'input' ? /^\s*([^\s\\{}%]+)/u.exec(rest) : null);
        if (!argument) continue;
        const target = resolveTexInclude(project, file, argument[1]!);
        if (target) visit(target);
        if (body) return;
        index += argument[0].length;
        continue;
      }
      if (name !== 'usepackage' && name !== 'RequirePackage') continue;
      // Dynamic names and nested options are deliberately not treated as declarations.
      const argument =
        /^\s*(?:\[[^\[\]{}\\]*\]\s*)?\{\s*([A-Za-z0-9._/,\s-]+)\s*\}/u.exec(
          rest,
        );
      if (!argument) continue;
      for (const value of argument[1]!.split(',')) found.add(value.trim());
    }
  };
  visit(project.root);
  return found;
}

/**
 * Offset where TeX stops reading a file: the end of the line holding its first
 * top-level \endinput, using the same brace and conditional rules as packages().
 */
function activeLength(text: string): number {
  let depth = 0;
  let conditionalDepth = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '{') depth++;
    if (character === '}') depth--;
    if (character !== '\\') continue;
    const command = /^\\([A-Za-z@]+|[^\r\n])/u.exec(text.slice(index));
    if (!command) continue;
    index += command[0].length - 1;
    const name = command[1]!;
    if (depth !== 0) continue;
    if (/^if/u.test(name)) conditionalDepth++;
    if (name === 'fi') conditionalDepth = Math.max(0, conditionalDepth - 1);
    if (conditionalDepth || name !== 'endinput') continue;
    // TeX finishes the current line before ending the included file.
    const lineEnd = text.slice(index + 1).search(/[\r\n]/u);
    return lineEnd >= 0 ? index + 1 + lineEnd : text.length;
  }
  return text.length;
}

function commands(draft: Draft): Set<string> | undefined {
  const project = openDraft(draft);
  if (!project) return undefined;
  const root = project.proseSources[project.root];
  if (root === undefined) return undefined;
  const available = new Set<string>(['cite']);
  const active = new Map<string, number>();
  for (const citation of project.citations) {
    if (!citation.inText) continue;
    // Text after an included file's \endinput is never typeset, so its
    // citations cannot show which commands the manuscript actually defines.
    const text = project.proseSources[citation.file];
    if (text === undefined) continue;
    if (!active.has(citation.file))
      active.set(citation.file, activeLength(text));
    if (citation.commandSpan.start >= active.get(citation.file)!) continue;
    available.add(citation.command.replace(/\*$/u, ''));
  }
  const loaded = packages(project);
  if (loaded.has('natbib')) available.add('citep');
  if (loaded.has('biblatex')) {
    available.add('parencite');
    available.add('autocite');
  }
  return available;
}

/** Hosted generic defaults follow literal manuscript conventions; venue templates stay explicit. */
export function manuscriptCitationTemplate(
  draft: Draft,
  configured?: ConfirmedTemplate,
): ConfirmedTemplate | undefined {
  if (!configured) return undefined;
  const match = genericId.exec(configured.id);
  if (!match) return configured;
  const available = commands(draft);
  if (!available || match[1] !== configured.citationCommand) return undefined;
  if (available.has(configured.citationCommand)) return configured;
  return {
    ...configured,
    id: 'manuscript-generic-cite@1',
    citationCommand: 'cite',
  };
}

/** Do not repair a saved acceptance silently: its original template must still be usable. */
export function savedCitationTemplateCompatible(
  draft: Draft,
  template: ConfirmedTemplate | null,
): boolean {
  if (!template) return false;
  const match = genericId.exec(template.id);
  if (!match) return true;
  return (
    match[1] === template.citationCommand &&
    commands(draft)?.has(template.citationCommand) === true
  );
}
