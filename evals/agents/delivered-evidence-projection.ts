import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { referenceTargetSchema } from '../../src/references/audit/evidence.js';

const MAX_INPUT_WINDOWS = 256;
const MAX_INPUT_BYTES = 1_000_000;
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const scalarText = (text: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\0/u.test(
    text,
  );
const nonemptyText = z.string().min(1).refine(scalarText);
const windowSchema = z
  .looseObject({
    id: digest,
    sourceId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u),
    work: nonemptyText.nullable(),
    authorization: z.enum(['operator-selected', 'open-license']),
    kind: z.enum(['source-text', 'abstract']),
    sourceTextSha256: digest,
    start: z.int().nonnegative(),
    end: z.int().positive(),
    text: nonemptyText,
    page: z.int().positive().optional(),
    section: nonemptyText.optional(),
    role: z
      .enum(['original-result', 'secondary-report', 'synthesis'])
      .optional(),
    references: z.array(
      z.looseObject({
        marker: nonemptyText,
        offset: z.int().nonnegative(),
        target: referenceTargetSchema,
      }),
    ),
    availableScope: z.literal('supplied-text-unit'),
    limitations: z.array(nonemptyText),
  })
  .refine(
    ({ start, end, text, references }) =>
      end - start === text.length &&
      references.every(({ marker, offset }) => text.startsWith(marker, offset)),
  );

export type DeliveredEvidenceWindow = z.infer<typeof windowSchema>;

interface DeliveredEvidenceGroup {
  work: string | null;
  sourceId: string;
  sourceTextSha256: string;
  windows: DeliveredEvidenceWindow[];
}

interface DeliveredEvidenceProjection {
  groups: DeliveredEvidenceGroup[];
  counts: {
    inputWindows: number;
    uniqueWindows: number;
    duplicateWindows: number;
    includedWindows: number;
    omittedWindows: number;
  };
  limitations: string[];
}

type ProjectionError =
  | 'invalid-limits'
  | 'input-limit'
  | 'invalid-window'
  | 'receipt-conflict'
  | 'output-limit';

export type DeliveredEvidenceProjectionResult =
  | { ok: true; value: DeliveredEvidenceProjection }
  | { ok: false; code: ProjectionError };

function failure(code: ProjectionError): DeliveredEvidenceProjectionResult {
  return { ok: false, code };
}

/**
 * Rearrange already-delivered JSON windows into a bounded first-seen prefix.
 * The caller owns delivery provenance, authorization, and revision fencing.
 * maxBytes bounds the UTF-8 JSON of the complete successful result.
 */
export function projectDeliveredEvidence(
  windows: readonly unknown[],
  {
    maxWindows = 24,
    maxBytes = 32_000,
  }: {
    maxWindows?: number;
    maxBytes?: number;
  } = {},
): DeliveredEvidenceProjectionResult {
  if (
    !Number.isSafeInteger(maxWindows) ||
    maxWindows < 0 ||
    maxWindows > MAX_INPUT_WINDOWS ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > MAX_INPUT_BYTES
  ) {
    return failure('invalid-limits');
  }
  if (windows.length > MAX_INPUT_WINDOWS) return failure('input-limit');

  const receipts = new Map<string, DeliveredEvidenceWindow>();
  let inputBytes = 2 + Math.max(0, windows.length - 1); // Array brackets and commas.
  for (const window of windows) {
    try {
      const json = JSON.stringify(window);
      if (json === undefined) return failure('invalid-window');
      inputBytes += Buffer.byteLength(json, 'utf8');
      if (inputBytes > MAX_INPUT_BYTES) return failure('input-limit');

      const copy: unknown = JSON.parse(json);
      if (
        !isDeepStrictEqual(window, copy) ||
        !windowSchema.safeParse(copy).success
      )
        return failure('invalid-window');

      // Keep the JSON copy rather than Zod's parsed output so every delivered
      // field, including PDF scope and page intersections, stays unchanged.
      const delivered = copy as DeliveredEvidenceWindow;
      const previous = receipts.get(delivered.id);
      if (previous && !isDeepStrictEqual(previous, delivered))
        return failure('receipt-conflict');
      if (!previous) receipts.set(delivered.id, delivered);
    } catch {
      return failure('invalid-window');
    }
  }

  const groupsBySource = new Map<string, DeliveredEvidenceGroup>();
  const result = (
    includedWindows: number,
  ): DeliveredEvidenceProjectionResult => ({
    ok: true,
    value: {
      groups: [...groupsBySource.values()],
      counts: {
        inputWindows: windows.length,
        uniqueWindows: receipts.size,
        duplicateWindows: windows.length - receipts.size,
        includedWindows,
        omittedWindows: receipts.size - includedWindows,
      },
      limitations: [
        'delivered-windows-only',
        'first-seen-order-not-relevance',
        'no-semantic-or-source-completeness-attestation',
        ...(includedWindows < receipts.size ? ['projection-limit'] : []),
      ],
    },
  });
  const fits = (includedWindows: number) =>
    Buffer.byteLength(JSON.stringify(result(includedWindows)), 'utf8') <=
    maxBytes;
  let includedWindows = 0;
  for (const delivered of receipts.values()) {
    if (includedWindows === maxWindows) break;
    const { work, sourceId, sourceTextSha256 } = delivered;
    const sourceKey = JSON.stringify([work, sourceId, sourceTextSha256]);
    const existing = groupsBySource.get(sourceKey);
    const group = existing ?? { work, sourceId, sourceTextSha256, windows: [] };
    if (!existing) groupsBySource.set(sourceKey, group);
    group.windows.push(delivered);
    if (!fits(includedWindows + 1)) {
      group.windows.pop();
      if (!existing) groupsBySource.delete(sourceKey);
      break;
    }
    includedWindows += 1;
  }

  return fits(includedWindows)
    ? result(includedWindows)
    : failure('output-limit');
}
