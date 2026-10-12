import { expect, it } from 'vitest';
import { buildRadarQuery } from '../../src/workflows/research-radar/query.js';
import { profile } from '../helpers/platform.js';

it('never puts aims or context text into the public-API query', () => {
  const source = profile.aims[0]!.source;
  const query = buildRadarQuery({
    keywords: profile.keywords,
    methods: profile.methods,
    // Extra fields must not be read even if a full project is passed.
    ...({
      aims: [{ text: 'confidentialaimzebra', source }],
      context: [{ text: 'privatecontextquokka', source }],
    } as object),
  });
  expect(query).not.toMatch(/confidentialaimzebra|privatecontextquokka/);
  expect(query).toBe('microscopy computer vision');
});
