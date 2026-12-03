import type { ConfirmedTemplate } from '../references/audit/format.js';
import { openDraft } from '../references/audit/scan.js';
import type { Draft } from '../references/audit/scan.js';

const genericId =
  /^(?:operator|manuscript)-generic-(cite|citep|parencite|autocite)@1$/u;

/** Read a literal package list from parser-masked, top-level root preamble only. */
function packages(preamble: string): Set<string> {
  const found = new Set<string>();
  let depth = 0;
  let conditionalDepth = 0;
  for (let index = 0; index < preamble.length; index++) {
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
    const rest = preamble.slice(index + 1);
    if (name === 'begin' && /^\s*\{\s*document\s*\}/u.test(rest)) break;
    if (name !== 'usepackage' && name !== 'RequirePackage') continue;
    // Dynamic names and nested options are deliberately not treated as declarations.
    const argument =
      /^\s*(?:\[[^\[\]{}\\]*\]\s*)?\{\s*([A-Za-z0-9._/,\s-]+)\s*\}/u.exec(rest);
    if (!argument) continue;
    for (const value of argument[1]!.split(',')) found.add(value.trim());
  }
  return found;
}

function commands(draft: Draft): Set<string> | undefined {
  const project = openDraft(draft);
  if (!project) return undefined;
  const root = project.proseSources[project.root];
  if (root === undefined) return undefined;
  const available = new Set<string>(['cite']);
  for (const citation of project.citations) {
    if (citation.inText) available.add(citation.command.replace(/\*$/u, ''));
  }
  const loaded = packages(root);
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
