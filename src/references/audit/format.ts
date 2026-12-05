import { publicEvidenceUrl } from './public-web-url.js';
import { addEntry, parse, write } from '../bibtex/index.js';
import {
  referenceFromBibtex,
  referenceUrlFromBibtex,
  matchRecord,
} from '../match/index.js';
import type { Draft, Gap } from './scan.js';
import {
  draftRevision,
  fingerprint,
  openDraft,
  prepareCitationParagraphs,
} from './scan.js';
import type { SourceEvidence } from './evidence.js';
import { workIdentifiers } from './evidence.js';
import { existingBibliographyBindingMatches } from './bibliography-binding.js';

export interface ConfirmedTemplate {
  id: string;
  citationCommand: 'cite' | 'citep' | 'parencite' | 'autocite';
  punctuation: 'before' | 'after';
  bibliography?: string;
  /** Common metadata required by the confirmed venue. */
  required: readonly ('authors' | 'year' | 'venue')[];
  /** Extra BibTeX fields required by the venue, keyed by entry type. */
  requiredBibFields?: Readonly<Record<string, readonly string[]>>;
}

/** Trusted evaluation configuration for the agreed 2608.19857v2 smoke. */
export const fairmetaSmokeTemplate = {
  id: 'fairmeta-plainnat-2608.19857v2-1',
  citationCommand: 'citep',
  punctuation: 'before',
  required: ['authors', 'year'],
} as const satisfies ConfirmedTemplate;

export interface CitationEdit {
  file: string;
  start: number;
  end: number;
  before: string;
  after: string;
}

export type CitationPreview =
  | { status: 'review-needed'; reason: string }
  | {
      status: 'proposed';
      revision: string;
      claimId: string;
      evidenceId: string;
      template: string;
      key: string;
      edits: CitationEdit[];
      unresolvedFields: string[];
    };

const keyPattern = /^[A-Za-z0-9:._/-]{1,160}$/;
/** Syntax only. This does not establish support, bibliography identity or author approval. */
export function citationCommand(
  command: ConfirmedTemplate['citationCommand'],
  key: string,
): string | null {
  return ['cite', 'citep', 'parencite', 'autocite'].includes(command) &&
    keyPattern.test(key)
    ? '\\' + command + '{' + key + '}'
    : null;
}
const safeText = (s: string) =>
  s.replace(
    /[\\{}%$&#_^~\x00-\x1f]/gu,
    (c) =>
      ({
        '\\': '\\textbackslash{}',
        '{': '\\{',
        '}': '\\}',
        '%': '\\%',
        $: '\\$',
        '&': '\\&',
        '#': '\\#',
        _: '\\_',
        '^': '\\textasciicircum{}',
        '~': '\\textasciitilde{}',
      })[c] ?? ' ',
  );

const typeFields: Record<string, [string, string | null]> = {
  'journal-article': ['article', 'journal'],
  article: ['article', 'journal'],
  'proceedings-article': ['inproceedings', 'booktitle'],
  'conference-paper': ['inproceedings', 'booktitle'],
  inproceedings: ['inproceedings', 'booktitle'],
  book: ['book', 'publisher'],
  dissertation: ['phdthesis', 'school'],
  report: ['techreport', 'institution'],
  preprint: ['misc', null],
  'posted-content': ['misc', null],
  webpage: ['misc', null],
};

function fairmetaVenueField(type: string) {
  if (type === 'article') return 'journal';
  if (type === 'inproceedings') return 'booktitle';
  return undefined;
}

function insideMathOrOptionalArgument(prose: string) {
  const mathEnvironment =
    /^(?:math|displaymath|equation|eqnarray|align(?:ed|at|edat)?|flalign|gather(?:ed)?|multline|split|(?:[bBpPvV]|small)?matrix|cases|array)\*?$/u;
  const tokens =
    /\\(begin|end)\s*\{\s*([A-Za-z]+\*?)\s*\}|\\.|[$]{1,2}|\[|\]/gu;
  const mathClosers: string[] = [];
  let optionalDepth = 0;
  for (const [token, command, environment] of prose.matchAll(tokens)) {
    const closer = mathClosers.at(-1);
    if (token === closer || (command === 'end' && environment === closer)) {
      mathClosers.pop();
    } else if (
      command === 'begin' &&
      environment &&
      mathEnvironment.test(environment)
    ) {
      mathClosers.push(environment);
    } else if (token === '\\(' || token === '\\[') {
      mathClosers.push(token === '\\(' ? '\\)' : '\\]');
    } else if (!closer) {
      if (token === '$' || token === '$$') mathClosers.push(token);
      if (token === '[') optionalDepth++;
      if (token === ']') optionalDepth = Math.max(0, optionalDepth - 1);
    }
  }
  return mathClosers.length > 0 || optionalDepth > 0;
}

export function formatCitation(
  draft: Draft,
  gap: Gap,
  evidence: SourceEvidence,
  template?: ConfirmedTemplate,
): CitationPreview {
  const review = (reason: string): CitationPreview => ({
    status: 'review-needed',
    reason,
  });
  if (
    !template?.id ||
    !['cite', 'citep', 'parencite', 'autocite'].includes(
      template.citationCommand,
    )
  )
    return review('confirm-template');
  const fairmeta = template.id === fairmetaSmokeTemplate.id;
  if (
    fairmeta &&
    (template.citationCommand !== fairmetaSmokeTemplate.citationCommand ||
      template.punctuation !== fairmetaSmokeTemplate.punctuation ||
      (template.bibliography !== undefined &&
        template.bibliography !== 'references.bib'))
  )
    return review('template-profile-mismatch');
  const revision = draftRevision(draft);
  if (
    revision !== gap.revision ||
    evidence.revision !== revision ||
    evidence.claimId !== gap.id
  )
    return review('stale-evidence');
  if (
    gap.ambiguous ||
    !evidence.record ||
    evidence.identity !== 'verified' ||
    evidence.support !== 'supported' ||
    evidence.relevance !== 'candidate' ||
    !evidence.passage
  )
    return review('evidence-or-attribution-needs-review');
  if (
    gap.kind === 'possible-omission' ||
    gap.kind === 'partial-claim' ||
    (fairmeta && gap.kind === 'missing-credit') ||
    evidence.role === 'secondary-report' ||
    (gap.kind === 'original-attribution' && evidence.role !== 'original-result')
  )
    return review('author-decision-required');

  const project = openDraft(draft);
  if (!project || project.warnings.length || !project.files.includes(gap.file))
    return review('ambiguous-project');
  const root = project.proseSources[project.root]!;
  if (
    fairmeta &&
    (project.root !== 'paper.tex' ||
      project.bibliographies.length !== 1 ||
      project.bibliographies[0] !== 'references.bib' ||
      !/^[ \t]*\\documentclass(?:[ \t]*\[[^\]\r\n]*\])?[ \t]*\{fairmeta\}[ \t]*\r?$/mu.test(
        root,
      ) ||
      !/^[ \t]*\\bibliographystyle[ \t]*\{assets\/plainnat\}[ \t]*\r?$/mu.test(
        root,
      ))
  )
    return review('template-profile-mismatch');
  const source = project.sources[gap.file]!;
  if (
    source.slice(gap.start, gap.end) !== gap.claim ||
    project.proseSources[gap.file]?.slice(gap.start, gap.end) !== gap.claim ||
    /[\\{}$]/.test(gap.claim.replace(/\\[$%&#_]/gu, ''))
  )
    return review('ambiguous-insertion');
  // Generic templates also allow a citation at a plain clause boundary.
  const ending = fairmeta ? /[.!?]$/ : /[.!?,;:]$/;
  const terminal = ending.test(gap.claim) ? gap.end - 1 : gap.end;
  const punctuation = source[terminal] ?? '';
  const clauseBoundary = !fairmeta && /[,;:]/.test(punctuation);
  if (
    (!clauseBoundary && !/[.!?]/.test(punctuation)) ||
    !/^(?:\s|$)/u.test(source.slice(terminal + 1)) ||
    project.citations.some(
      (c) =>
        c.file === gap.file &&
        c.commandSpan.start <= terminal &&
        terminal < c.commandSpan.end,
    )
  )
    return review('ambiguous-insertion');
  if (fairmeta) {
    const paragraph = prepareCitationParagraphs(draft).paragraphs.find(
      (p) => p.file === gap.file && p.start <= gap.start && p.end > terminal,
    );
    const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
    if (
      !paragraph ||
      ![...sentences.segment(paragraph.text)].some(
        ({ index, segment }) =>
          paragraph.start + index === gap.start &&
          paragraph.start + index + segment.trimEnd().length === terminal + 1,
      )
    )
      return review('author-decision-required');
  }
  const beforePoint = project.proseSources[gap.file]!.slice(0, terminal);
  const groupDepth = [...beforePoint.matchAll(/\\.|[{}]/g)].reduce(
    (depth, token) =>
      depth + (token[0] === '{' ? 1 : token[0] === '}' ? -1 : 0),
    0,
  );
  if (
    groupDepth !== 0 ||
    (clauseBoundary && insideMathOrOptionalArgument(beforePoint))
  )
    return review('ambiguous-insertion');

  const record = evidence.record;
  const unresolvedFields = [
    ...(!record.authors.length ? ['authors'] : []),
    ...(record.year === null ? ['year'] : []),
    ...(!record.venue ? ['venue'] : []),
  ];
  const required = fairmeta
    ? fairmetaSmokeTemplate.required
    : template.required;
  if (
    required.some((field) => unresolvedFields.includes(field)) ||
    (fairmeta &&
      (!record.title.trim() ||
        record.authors.some((author) => !author.trim()) ||
        !Number.isInteger(record.year)))
  )
    return review('template-required-metadata');
  const ids = workIdentifiers(record);
  const bound = evidence.existingBibliography;
  const webUrl =
    !fairmeta &&
    record.source === 'public-web' &&
    record.type === 'webpage' &&
    evidence.scope === 'full-text-passage' &&
    publicEvidenceUrl(record.sourceUrl) === record.sourceUrl
      ? record.sourceUrl
      : undefined;
  if (
    bound &&
    (fairmeta ||
      ids.length ||
      evidence.scope !== 'full-text-passage' ||
      !existingBibliographyBindingMatches(draft, record, bound))
  )
    return review('existing-bibliography-binding-mismatch');
  if (!ids.length && !bound && !webUrl)
    return review('identifier-required-for-insertion');
  const doi = fairmeta
    ? record.doi
    : ids.find((id) => id.startsWith('doi:'))?.slice(4);
  // The exact arXiv version follows its base identifier when a version is known.
  const arxivId = fairmeta
    ? (ids
        .find((id) => id.startsWith('arxiv:') && /v[1-9]\d*$/.test(id))
        ?.slice(6) ?? record.arxivId)
    : ids.findLast((id) => id.startsWith('arxiv:'))?.slice(6);
  const existing: string[] = [];
  const occupied = new Set<string>();
  for (const file of project.bibliographies) {
    const bib = parse(project.sources[file]!);
    if (!bib.ok || bib.document.warnings.length)
      return review('ambiguous-bibliography');
    for (const entry of bib.document.entries) {
      if (occupied.has(entry.key)) return review('ambiguous-bibliography');
      occupied.add(entry.key);
      const reference = referenceFromBibtex(entry);
      const entryIds = workIdentifiers(reference);
      const sharedId = entryIds.some((id) => ids.includes(id));
      const boundEntry =
        !!bound &&
        file === bound.binding.file &&
        entry.key === bound.binding.key;
      if (
        sharedId &&
        (entryIds.some((id) => !ids.includes(id)) ||
          matchRecord(reference, record).classification !== 'match')
      )
        return review('conflicting-bibliography-record');
      const entryUrl = webUrl ? referenceUrlFromBibtex(entry) : undefined;
      const sharedUrl = !!entryUrl && publicEvidenceUrl(entryUrl) === webUrl;
      if (
        sharedUrl &&
        (entryIds.length ||
          matchRecord(reference, record).classification !== 'match')
      )
        return review('conflicting-bibliography-record');
      if (sharedId || boundEntry || sharedUrl) {
        // Existing unversioned arXiv entries may identify the same work and are
        // reused unchanged. Explicit conflicting/unknown versions fail above.
        const fields = template.requiredBibFields?.[entry.type] ?? [];
        const venueField = fairmetaVenueField(entry.type);
        if (
          fields.some((name) => !entry.fields.some((f) => f.name === name)) ||
          (fairmeta &&
            (!reference.title?.trim() ||
              !reference.authors?.length ||
              reference.authors.some((author) => !author.trim()) ||
              !reference.year ||
              (venueField &&
                !entry.fields.some(
                  ({ name, expression }) =>
                    name === venueField && !/^[\s{}"]*$/u.test(expression),
                ))))
        )
          return review('template-required-metadata');
        existing.push(entry.key);
      }
    }
  }
  if (existing.length > 1) return review('ambiguous-bibliography');
  let key = existing[0];
  const edits: CitationEdit[] = [];
  if (key && gap.citationKeys.includes(key))
    return review('citation-already-in-context');
  if (!key) {
    if (bound) return review('existing-bibliography-binding-mismatch');
    const file =
      template.bibliography ??
      (project.bibliographies.length === 1
        ? project.bibliographies[0]
        : undefined);
    if (!file || !project.bibliographies.includes(file))
      return review('select-bibliography');
    if (!Object.hasOwn(typeFields, record.type))
      return review('unsupported-source-type');
    const [type, venueField] = typeFields[record.type]!;
    if (fairmeta && fairmetaVenueField(type) && !record.venue?.trim())
      return review('template-required-metadata');
    let versionedArxivUrl: string | undefined;
    if (fairmeta && type === 'misc') {
      if (
        !arxivId ||
        !/^(?:\d{4}\.\d{4,5}|[a-z][a-z0-9.-]*\/\d{7})v[1-9]\d{0,4}$/u.test(
          arxivId,
        )
      )
        return review('versioned-arxiv-required');
      versionedArxivUrl = 'https://arxiv.org/abs/' + arxivId;
    }
    if (
      !record.title.trim() ||
      (!fairmeta && doi === '') ||
      [doi, arxivId].some((id) => id && /[\\{}%$&#^~\s]/.test(id))
    )
      return review('unrenderable-record');
    // Share new keys across claims with the same verified identifier set.
    const keyDigest = fairmeta
      ? evidence.id
      : fingerprint(
          webUrl
            ? ['citation-web-key@1', webUrl]
            : ['citation-work-key@1', ids],
        );
    key = 'rai-' + keyDigest.slice(0, 12);
    if (occupied.has(key)) return review('key-collision');
    const old = project.sources[file]!;
    const bib = parse(old);
    if (!bib.ok) return review('ambiguous-bibliography');
    const fields = [
      'title = {{' + safeText(record.title) + '}}',
      ...(record.authors.length
        ? [
            'author = {' +
              record.authors
                .map((a) =>
                  safeText(a.replace(/\band\b/g, '{and}')).replace(
                    /\\\{and\\\}/g,
                    '{and}',
                  ),
                )
                .join(' and ') +
              '}',
          ]
        : []),
      ...(record.year === null ? [] : ['year = {' + record.year + '}']),
      ...(venueField && record.venue
        ? [venueField + ' = {' + safeText(record.venue) + '}']
        : []),
      ...(doi ? ['doi = {' + doi + '}'] : []),
      ...(arxivId
        ? ['eprint = {' + arxivId + '}', 'archivePrefix = {arXiv}']
        : []),
      ...(webUrl || versionedArxivUrl
        ? ['url = {' + (webUrl ?? versionedArxivUrl) + '}']
        : []),
    ];
    const added = addEntry(
      bib.document,
      '@' + type + '{' + key + ',\n  ' + fields.join(',\n  ') + '\n}',
    );
    if (!added.ok) return review('unrenderable-record');
    const fieldsRequired = template.requiredBibFields?.[type] ?? [];
    const addedEntry = added.document.entries.find(
      (entry) => entry.key === key,
    )!;
    if (
      fieldsRequired.some(
        (name) => !addedEntry.fields.some((field) => field.name === name),
      )
    )
      return review('template-required-metadata');
    const rendered = write(added.document);
    if (!rendered.startsWith(old))
      return review('unexpected-bibliography-edit');
    edits.push({
      file,
      start: old.length,
      end: old.length,
      before: '',
      after: rendered.slice(old.length),
    });
  }
  if (!keyPattern.test(key)) return review('unsupported-citation-key');
  const start = terminal + (template.punctuation === 'after' ? 1 : 0);
  edits.unshift({
    file: gap.file,
    start,
    end: start,
    before: '',
    after: ' ' + citationCommand(template.citationCommand, key)!,
  });
  return {
    status: 'proposed',
    revision,
    claimId: gap.id,
    evidenceId: evidence.id,
    template: template.id,
    key,
    edits,
    unresolvedFields,
  };
}
