const PREFIX = 'PREFIX dblp: <https://dblp.org/rdf/schema#>\n';
/** A SPARQL short string, never query syntax or a caller-controlled IRI. */
const literal = (value: string) => JSON.stringify(value);
/** DOI equivalence folds ASCII letters only; Unicode case stays significant. */
export const foldDoi = (value: string) =>
  value.replace(/[A-Z]/g, (char) => char.toLowerCase());
export function caseEquivalentDoiQuery(doi: string) {
  const pattern =
    '^' +
    [...('https://doi.org/' + doi)]
      .map((char) =>
        /[A-Za-z]/.test(char)
          ? `[${char.toLowerCase()}${char.toUpperCase()}]`
          : char.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'),
      )
      .join('') +
    '$';
  return query(
    `?pub dblp:doi ?matchedDoi . FILTER(REGEX(STR(?matchedDoi), ${literal(pattern)}))`,
  );
}
export function normalizeDoi(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
  if (
    value.length > 2048 ||
    !/^10\.\d{4,9}\/[^\s\\?#<>"\x00-\x1f\x7f]+$/i.test(value)
  )
    return null;
  if (
    value
      .split('/')
      .some((part) => ['.', '..'].includes(part.replace(/%2e/gi, '.')))
  )
    return null;
  return value;
}
export function metadataQuery(ids: readonly string[]) {
  const values = `VALUES ?pub { ${ids.map((id) => '<' + id + '>').join(' ')} }`;
  return (
    PREFIX +
    `SELECT ?pub ?title ?year ?type ?doi ?venue ?author ?ordinal ?creatorName WHERE {
  ${values}
  ?pub dblp:title ?title .
  OPTIONAL { ?pub dblp:yearOfPublication ?year }
  OPTIONAL { ?pub dblp:bibtexType ?type }
  OPTIONAL { ?pub dblp:doi ?doi }
  OPTIONAL { ${values} ?pub dblp:publishedInStream ?stream . ?stream dblp:primaryStreamTitle ?venue }
  OPTIONAL {
    ${values} ?pub dblp:hasSignature ?signature .
    ?signature a dblp:AuthorSignature ; dblp:signatureDblpName ?author ; dblp:signatureOrdinal ?ordinal .
  }
  OPTIONAL { ${values} ?pub dblp:hasSignature ?signature . ?signature a dblp:AuthorSignature ; dblp:signatureCreator ?creator . ?creator dblp:primaryCreatorName ?creatorName }
} ORDER BY ?pub ?ordinal LIMIT 5001`
  );
}
function query(selector: string) {
  return (
    PREFIX + `SELECT DISTINCT ?pub WHERE { ${selector} } ORDER BY ?pub LIMIT 5`
  );
}
export function titleQuery(title: string): string {
  const clean = title.trim();
  const titles = [
    ...new Set([clean, clean.endsWith('.') ? clean.slice(0, -1) : clean + '.']),
  ].filter(Boolean);
  return query(`VALUES ?matchedTitle { ${titles.map(literal).join(' ')} }
    ?pub dblp:title ?matchedTitle .`);
}
export function doiQuery(doi: string): string {
  const variants = [
    ...new Set([
      doi,
      foldDoi(doi),
      doi.replace(/[a-z]/g, (char) => char.toUpperCase()),
    ]),
  ];
  return query(`VALUES ?rawDoi { ${variants.map((value) => literal('https://doi.org/' + value)).join(' ')} }
    BIND(IRI(?rawDoi) AS ?matchedDoi)
    ?pub dblp:doi ?matchedDoi .`);
}
