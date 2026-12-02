import { createHash } from 'node:crypto';
import { z } from 'zod';

export const offlinePairVersion = 'citation-review-offline-pair@1';
export const pairSha256 = z.string().regex(/^[a-f0-9]{64}$/u);

export function pairDigest(value: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_, part: unknown) => {
        if (part === null || typeof part !== 'object' || Array.isArray(part))
          return part;
        return Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        );
      }),
    )
    .digest('hex');
}

/** Condition, output location and first-run ledger creation are lane-specific. */
export function matchedSettings<
  T extends {
    condition: string;
    outputDir: string;
    ledger: { create: boolean };
  },
>(manifest: T) {
  const settings = Object.fromEntries(
    Object.entries(manifest).filter(
      ([key]) => key !== 'condition' && key !== 'outputDir' && key !== 'ledger',
    ),
  );
  const ledger = Object.fromEntries(
    Object.entries(manifest.ledger).filter(([key]) => key !== 'create'),
  );
  return { ...settings, ledger };
}

export const pairProvenance = z.strictObject({
  version: z.literal(offlinePairVersion),
  settingsSha256: pairSha256,
  implementationSha256: pairSha256,
  catalogSha256: pairSha256,
  actionSchemaSha256: pairSha256,
  instructionSha256: pairSha256,
});
