import type { Project } from '../domain/project-profile/contracts.js';
import type { SourceReference } from '../domain/project-profile/contracts.js';
import type { WorkflowOutput } from '../workflows/contracts.js';
import type { parseEml } from './parse.js';

export const TRIAGE_VERSION = 'academic-keywords-v1';
const stop = new Set([
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'are',
  'from',
  'your',
  'our',
  'you',
  'into',
  'using',
]);
function tokens(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (term) => term.length >= 3 && term.length <= 100 && !stop.has(term),
    ),
  );
}
export function triage(
  email: Awaited<ReturnType<typeof parseEml>>,
  project: Project,
) {
  const fields = { subject: tokens(email.subject), body: tokens(email.body) };
  const rules = [
    [
      'opportunity',
      ['scholarship', 'fellowship', 'grant', 'funding', 'internship'],
    ],
    [
      'administrative',
      [
        'invoice',
        'registration',
        'enrollment',
        'tuition',
        'committee',
        'administration',
      ],
    ],
    [
      'research',
      [
        'research',
        'paper',
        'manuscript',
        'experiment',
        'dataset',
        'publication',
        'reviewer',
        'microscopy',
      ],
    ],
  ] as const;
  const categoryRule = rules.find(([, terms]) =>
    terms.some((term) => fields.subject.has(term) || fields.body.has(term)),
  );
  const category = categoryRule?.[0] ?? 'other';
  const categorySignals = categoryRule
    ? Object.entries(fields).flatMap(([field, words]) =>
        categoryRule[1]
          .filter((term) => words.has(term))
          .map((term) => field + ':' + term),
      )
    : [];
  const high = ['urgent', 'deadline', 'overdue'].filter((term) =>
    fields.subject.has(term),
  );
  const priority =
    high.length || email.declaredPriority === 'high'
      ? 'high'
      : email.declaredPriority === 'low'
        ? 'low'
        : 'normal';
  const signals: WorkflowOutput<'importEmail'>['projectMatch']['signals'] = [];
  const emailTerms = new Set([...fields.subject, ...fields.body]);
  for (const field of [
    'title',
    'aims',
    'methods',
    'keywords',
    'context',
  ] as const) {
    const facts: { text: string; source?: SourceReference }[] =
      field === 'title' ? [{ text: project.title }] : project[field];
    for (const [index, fact] of facts.entries()) {
      const terms = [...tokens(fact.text)]
        .filter((term) => emailTerms.has(term))
        .sort()
        .slice(0, 10);
      if (terms.length && signals.length < 20)
        signals.push({
          field,
          index,
          terms,
          ...(fact.source ? { source: fact.source } : {}),
        });
    }
  }
  const explanation = `${TRIAGE_VERSION}. Category ${category}: ${categorySignals.join(', ') || 'no category signal'}. Priority ${priority}: ${high.map((term) => 'subject:' + term).join(', ') || 'declared header/default:' + email.declaredPriority} (unverified text, not authority). Project match: ${signals.map((signal) => `${signal.field}[${signal.index}]=${signal.terms.join(',')}`).join('; ') || 'no shared terms'}.`;
  return {
    category,
    priority,
    projectMatch: { matched: signals.length > 0, signals },
    explanation,
  };
}
