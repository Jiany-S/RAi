import { expect, it } from 'vitest';
import { parseScoutPricing } from '../../src/workflows/collaborator-scout/pricing.js';

const manifest = {
  schemaVersion: 1,
  version: 'development-rates@1',
  model: {
    modelId: 'development-model',
    inputTokenBound: 'utf8-bytes-plus-128@1',
    inputUsdPerMillionTokens: 1,
    outputUsdPerMillionTokens: 2,
  },
};
it('loads an explicit model-matched pricing manifest with bound attestation and reproducible hash', () => {
  const rates = parseScoutPricing(
    JSON.stringify(manifest),
    'development-model',
  );
  expect(rates.model).toEqual(manifest.model);
  expect(rates.version).toBe(manifest.version);
  expect(rates.sha256).toMatch(/^[a-f0-9]{64}$/);
});
it('rejects malformed, widened, mismatched or unattested pricing manifests', () => {
  for (const value of [
    { ...manifest, schemaVersion: 2 },
    { ...manifest, extra: 1 },
    { ...manifest, model: { ...manifest.model, inputTokenBound: undefined } },
    { ...manifest, model: { ...manifest.model, inputUsdPerMillionTokens: -1 } },
    { ...manifest, model: { ...manifest.model, modelId: 'wrong' } },
  ])
    expect(() =>
      parseScoutPricing(JSON.stringify(value), 'development-model'),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
  expect(() => parseScoutPricing('not json', 'development-model')).toThrowError(
    expect.objectContaining({ code: 'INVALID_INPUT' }),
  );
});
