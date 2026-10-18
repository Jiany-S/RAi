import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const sha256Lf = (path: string) =>
  createHash('sha256').update(read(path).replace(/\r\n/g, '\n')).digest('hex');
const manifest = JSON.parse(
  read('evals/datasets/paper-relevance/manifest.json'),
) as {
  version: string;
  labelProvenance: string;
  results: unknown;
  pairedProfile: { path: string; sha256: string };
  splits: {
    development: {
      id: string;
      path: string;
      sha256: string;
      works: number;
      labelledWorks: number;
    };
    heldOut: Record<string, unknown>;
  };
};

it('keeps the development fixture hash in sync with the manifest', () => {
  const { development } = manifest.splits;
  expect(sha256Lf(development.path)).toBe(development.sha256);
});

it('keeps the paired project profile hash in sync with the manifest', () => {
  expect(sha256Lf(manifest.pairedProfile.path)).toBe(
    manifest.pairedProfile.sha256,
  );
});

it('describes the development fixture accurately', () => {
  const { development } = manifest.splits;
  const fixture = JSON.parse(read(development.path)) as {
    id: string;
    works: unknown[];
    labels: Record<string, number>;
  };
  expect(fixture.id).toBe(development.id);
  expect(fixture.works).toHaveLength(development.works);
  expect(Object.keys(fixture.labels)).toHaveLength(development.labelledWorks);
  for (const grade of Object.values(fixture.labels))
    expect([0, 1, 2, 3]).toContain(grade);
});

it('labels the data as synthetic and invents no held-out data or results', () => {
  expect(manifest.labelProvenance).toBe(
    'synthetic, author-written, not expert',
  );
  expect(manifest.splits.heldOut).toEqual({
    status: 'not collected',
    path: null,
    sha256: null,
    labels: null,
    results: null,
  });
  expect(manifest.results).toBeNull();
});
