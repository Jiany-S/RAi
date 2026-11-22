import { parse, type Document } from '../../references/bibtex/index.js';
import { xml, type Node } from './xml.js';

const TEI = 'http://www.tei-c.org/ns/1.0';
const bad = (): never => {
  throw new Error('INVALID_TEI');
};
const children = (node: Node, name: string) =>
  node.children.filter((c) => c.name === name && c.ns === TEI);
function single(node: Node, name: string) {
  const found = children(node, name);
  if (found.length > 1) return bad();
  return found[0];
}
function text(node: Node | undefined): string | null {
  if (!node) return null;
  const collect = (n: Node): string => {
    if (n.ns !== TEI) return bad();
    return n.content
      .map((c) => (typeof c === 'string' ? c : collect(c)))
      .join('');
  };
  const value = collect(node).replace(/\s+/g, ' ').trim();
  if (value.length > 16384) return bad();
  return value || null;
}
function descendants(node: Node, name: string): Node[] {
  return node.children.flatMap((c) => [
    ...(c.ns === TEI && c.name === name ? [c] : []),
    ...descendants(c, name),
  ]);
}
/** Literal display text to a bounded, inert BibTeX expression, never raw TeX. */
function literal(value: string) {
  const escapes: Record<string, string> = {
    '\\': '\\textbackslash{}',
    '{': '\\{',
    '}': '\\}',
    '%': '\\%',
    '#': '\\#',
    $: '\\$',
    '&': '\\&',
    _: '\\_',
    '^': '\\textasciicircum{}',
    '~': '\\textasciitilde{}',
  };
  return `{${value.replace(/[\\{}%#$&_^~]/g, (c) => escapes[c]!)}}`;
}
export interface PdfReference {
  /** Stable report-local key; never a key from a source .bib file. */
  key: string;
  teiId: string | null;
  rawCitation: string | null;
}
export interface PdfReferenceReport {
  kind: 'pdf-reference-report';
  patchable: false;
  provenance: {
    format: 'grobid-tei';
    spanOrigin: 'generated-bibtex';
    pdfLocationsAvailable: false;
  };
  /** Entries use RC07 Entry/Field and spans refer only to this generated source. */
  document: Document;
  references: readonly PdfReference[];
  count: number;
}
/** Throws a static error on malformed, unsupported or resource-exhausting TEI. */
export function parseReferencesTei(source: string): PdfReferenceReport {
  const root = xml(source);
  if (root.name !== 'TEI' || root.ns !== TEI) return bad();
  const body = single(root, 'text');
  const back = body && single(body, 'back');
  const lists = back ? descendants(back, 'listBibl') : [];
  if (lists.length !== 1) return bad();
  const list = lists[0]!;
  // Unknown records must not silently become a successful empty extraction.
  if (
    list.children.some((c) => c.ns !== TEI || c.name !== 'biblStruct') ||
    list.content.some((c) => typeof c === 'string' && c.trim())
  )
    return bad();
  const records = children(list, 'biblStruct');
  if (
    records.length > 1000 ||
    descendants(back!, 'biblStruct').length !== records.length
  )
    return bad();
  const references: PdfReference[] = [];
  const entries = records.map((record, i) => {
    const key = `pdf_ref_${i + 1}`;
    const analytic = single(record, 'analytic');
    const monogr = single(record, 'monogr');
    const imprint = monogr && single(monogr, 'imprint');
    const fields: Record<string, string> = {};
    const put = (name: string, value: string | null | undefined) => {
      if (!value) return;
      if (fields[name] && fields[name] !== value) return bad();
      fields[name] = value;
    };
    const checkTitles = (titles: Node[]) => {
      const seen = new Map<string, string>();
      for (const title of titles) {
        const level = title.attributes.level ?? '';
        const value = text(title);
        if (value && seen.has(level) && seen.get(level) !== value) return bad();
        if (value) seen.set(level, value);
      }
    };
    if (analytic) checkTitles(children(analytic, 'title'));
    const analyticTitle =
      analytic &&
      children(analytic, 'title').find((n) => n.attributes.level === 'a');
    const monogrTitles = monogr ? children(monogr, 'title') : [];
    checkTitles(monogrTitles);
    const workTitle =
      analyticTitle ?? monogrTitles.find((n) => n.attributes.level !== 'j');
    put('title', text(workTitle));
    const encodedAuthors: string[] = [];
    const authors = (
      analytic
        ? children(analytic, 'author')
        : monogr
          ? children(monogr, 'author')
          : []
    )
      .map((a) => {
        const person = single(a, 'persName');
        if (!person) {
          const value = text(a);
          if (value) encodedAuthors.push(literal(value));
          return value;
        }
        const family = children(person, 'surname')
          .map(text)
          .filter(Boolean)
          .join(' ');
        const given = children(person, 'forename')
          .map(text)
          .filter(Boolean)
          .join(' ');
        const value = family
          ? `${family}${given ? `, ${given}` : ''}`
          : text(person);
        if (value) encodedAuthors.push(literal(value).slice(1, -1));
        return value;
      })
      .filter((a): a is string => !!a);
    if (authors.length > 1000) return bad();
    if (authors.length) fields.author = authors.join(' and ');
    put('journal', text(monogrTitles.find((n) => n.attributes.level === 'j')));
    if (analyticTitle)
      put(
        'booktitle',
        text(monogrTitles.find((n) => n.attributes.level === 'm')),
      );
    if (imprint) {
      const dates = children(imprint, 'date').filter(
        (n) => n.attributes.type === 'published',
      );
      const years = dates
        .map((n) => n.attributes.when ?? text(n) ?? '')
        .map((d) => /^(\d{4})(?:$|[-/])/.exec(d)?.[1])
        .filter((year): year is string => !!year);
      for (const year of years) put('year', year);
      put('publisher', text(single(imprint, 'publisher')));
      for (const scope of children(imprint, 'biblScope')) {
        const unit = scope.attributes.unit;
        if (unit === 'volume' || unit === 'issue')
          put(unit === 'issue' ? 'number' : unit, text(scope));
        if (unit === 'page')
          put(
            'pages',
            text(scope) ??
              (scope.attributes.from
                ? `${scope.attributes.from}${scope.attributes.to && scope.attributes.to !== scope.attributes.from ? `--${scope.attributes.to}` : ''}`
                : null),
          );
      }
    }
    for (const id of descendants(record, 'idno')) {
      if (id.attributes.type?.toLowerCase() === 'doi') put('doi', text(id));
      if (id.attributes.type?.toLowerCase() === 'arxiv') {
        const value = text(id);
        put('eprint', value);
        if (value) fields.archiveprefix = 'arXiv';
      }
    }
    const raw = children(record, 'note').filter(
      (n) => n.attributes.type === 'raw_reference',
    );
    if (raw.length > 1) return bad();
    const rawCitation = text(raw[0]);
    if (!Object.keys(fields).length && !rawCitation) return bad();
    references.push({
      key,
      teiId: record.attributes['xml:id'] ?? null,
      rawCitation,
    });
    const type = fields.journal
      ? 'article'
      : fields.booktitle
        ? 'inproceedings'
        : !analytic && fields.title
          ? 'book'
          : 'misc';
    return `@${type}{${key},\n${Object.entries(fields)
      .map(
        ([name, value]) =>
          `  ${name} = ${name === 'author' ? '{' + encodedAuthors.join(' and ') + '}' : literal(value)},`,
      )
      .join('\n')}\n}`;
  });
  const result = parse(entries.join('\n\n'));
  if (!result.ok || result.document.warnings.length) return bad();
  return {
    kind: 'pdf-reference-report',
    patchable: false,
    provenance: {
      format: 'grobid-tei',
      spanOrigin: 'generated-bibtex',
      pdfLocationsAvailable: false,
    },
    document: result.document,
    references,
    count: references.length,
  };
}
