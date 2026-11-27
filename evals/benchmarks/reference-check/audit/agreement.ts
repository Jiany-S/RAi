import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';

const itemList = z.array(
  z.object({
    id: z.string().trim().min(1),
    kind: z.string().trim().min(1),
  }),
);
const itemFile = z.union([itemList, z.object({ items: itemList })]);
const categories = ['yes', 'no', 'unsure'] as const;
type Answer = (typeof categories)[number];
type Item = z.infer<typeof itemList>[number];
type Row = Item & { jad: Answer | null; amir: Answer | null };

function cells(line: string) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return [];
  return trimmed
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

function parseRows(markdown: string, items: readonly Item[]): Row[] {
  const byId = new Map(items.map(({ id, kind }) => [id, kind]));
  if (byId.size !== items.length) throw new Error('AUDIT_DUPLICATE_ITEM_ID');
  const lines = markdown.split(/\r?\n/);
  const header = lines.findIndex((line, i) => {
    const names = cells(line).map((cell) => cell.toLowerCase());
    const separator = cells(lines[i + 1] ?? '');
    return (
      names.includes('jad') &&
      names.includes('amir') &&
      separator.length === names.length &&
      separator.every((cell) => /^:?-{3,}:?$/.test(cell))
    );
  });
  if (header < 0) throw new Error('AUDIT_ANSWER_TABLE_MISSING');
  const names = cells(lines[header]!).map((cell) => cell.toLowerCase());
  const idColumn = names.findIndex((name) =>
    ['id', 'item', 'item id'].includes(name),
  );
  if (idColumn < 0) throw new Error('AUDIT_ITEM_COLUMN_MISSING');
  const jadColumn = names.indexOf('jad');
  const amirColumn = names.indexOf('amir');
  const answer = (cell: string) => {
    const value = cell.toLowerCase();
    if (value === '') return null;
    if (value === 'yes' || value === 'no' || value === 'unsure') return value;
    throw new Error('AUDIT_INVALID_ANSWER');
  };
  const rows: Row[] = [];
  for (const line of lines.slice(header + 2)) {
    const row = cells(line);
    if (!row.length) break;
    if (row.length !== names.length) throw new Error('AUDIT_INVALID_ROW');
    const id = row[idColumn]!;
    const kind = byId.get(id);
    if (!kind) throw new Error('AUDIT_UNKNOWN_OR_DUPLICATE_ROW_ID');
    byId.delete(id);
    rows.push({
      id,
      kind,
      jad: answer(row[jadColumn]!),
      amir: answer(row[amirColumn]!),
    });
  }
  if (byId.size) throw new Error('AUDIT_ITEM_ROW_MISSING');
  return rows;
}

function errorRate(answers: readonly (Answer | null)[]) {
  const count = (answer: Answer | null) =>
    answers.filter((value) => value === answer).length;
  const errors = count('no');
  const determined = errors + count('yes');
  const result = {
    errors,
    determined,
    unsure: count('unsure'),
    unanswered: count(null),
  };
  if (!determined) return { ...result, rate: null, wilson95: null };
  const rate = errors / determined;
  const z95 = 1.959963984540054;
  const zSquared = z95 * z95;
  const scale = 1 + zSquared / determined;
  const center = (rate + zSquared / (2 * determined)) / scale;
  const half =
    (z95 / scale) *
    Math.sqrt((rate * (1 - rate) + zSquared / (4 * determined)) / determined);
  return {
    ...result,
    rate,
    wilson95: {
      low: Math.max(0, center - half),
      high: Math.min(1, center + half),
    },
  };
}

function summarize(rows: readonly Row[]) {
  const pairs = rows.filter(({ jad, amir }) => jad !== null && amir !== null);
  const agrees = pairs.filter(({ jad, amir }) => jad === amir).length;
  // Work in counts so a single-category unanimous sheet is exactly degenerate.
  const chance = categories.reduce(
    (sum, answer) =>
      sum +
      pairs.filter(({ jad }) => jad === answer).length *
        pairs.filter(({ amir }) => amir === answer).length,
    0,
  );
  const possible = pairs.length ** 2;
  return {
    rows: rows.length,
    paired: pairs.length,
    agrees,
    disagrees: pairs.length - agrees,
    unanswered: rows.length - pairs.length,
    kappa:
      possible === chance
        ? null
        : (agrees * pairs.length - chance) / (possible - chance),
    errorRate: {
      jad: errorRate(rows.map(({ jad }) => jad)),
      amir: errorRate(rows.map(({ amir }) => amir)),
    },
  };
}

/**
 * Kappa uses paired yes/no/unsure answers. Error rates use each rater's
 * determinate answers (no / (yes + no)), including singly answered rows.
 */
export function auditAgreement(markdown: string, metadata: unknown) {
  const parsed = itemFile.parse(metadata);
  const rows = parseRows(
    markdown,
    Array.isArray(parsed) ? parsed : parsed.items,
  );
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.kind) ?? [];
    group.push(row);
    groups.set(row.kind, group);
  }
  return {
    sheet: summarize(rows),
    byKind: Object.fromEntries(
      [...groups].map(([kind, group]) => [kind, summarize(group)]),
    ),
    disagreements: rows.filter(
      ({ jad, amir }) => jad !== null && amir !== null && jad !== amir,
    ),
    unanswered: rows.filter(({ jad, amir }) => jad === null || amir === null),
  };
}

async function main() {
  const { values } = parseArgs({
    options: { sheet: { type: 'string' }, items: { type: 'string' } },
  });
  if (!values.sheet || !values.items)
    throw new Error('Usage: agreement.ts --sheet <markdown> --items <json>');
  const [sheet, items] = await Promise.all([
    readFile(values.sheet, 'utf8'),
    readFile(values.items, 'utf8'),
  ]);
  process.stdout.write(
    JSON.stringify(auditAgreement(sheet, JSON.parse(items)), null, 2) + '\n',
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error: unknown) => {
    process.stderr.write(
      (error instanceof Error ? error.message : 'AUDIT_AGREEMENT_FAILED') +
        '\n',
    );
    process.exitCode = 1;
  });
