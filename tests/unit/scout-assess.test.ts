import { expect, it } from 'vitest';
import {
  assessFit,
  assessIdentity,
  assessStaleness,
  normalizeName,
  projectTerms,
  resolvePriorContact,
  type UserContactFact,
} from '../../src/workflows/collaborator-scout/assess.js';
import { workWindow } from '../../src/workflows/collaborator-scout/dates.js';
import { paper } from '../helpers/radar.js';
import {
  authorWorks,
  researcher,
  scoutProject,
  source,
} from '../helpers/scout.js';

const orcid1 = '0000-0000-9000-0001';
const orcid2 = '0000-0000-9000-0002';
const window = workWindow('2026-10-21');

it('supports an identity only with an ORCID and works that list the author', () => {
  const r = researcher('https://openalex.org/A1', 'Synthetic Researcher One', {
    orcid: orcid1,
  });
  const result = assessIdentity({
    researcher: r,
    works: authorWorks('https://openalex.org/A1', [
      { id: 'W1', title: 'a' },
      { id: 'W2', title: 'b' },
    ]),
    others: [],
  });
  expect(result).toMatchObject({
    status: 'supported',
    matchedWorkIds: ['W1', 'W2'],
    mismatchedWorkIds: [],
    uncertainty: [],
  });
});

it('stays unverified without an ORCID or without matched works, whatever the name says', () => {
  const noOrcid = researcher(
    'https://openalex.org/A1',
    'Synthetic Researcher One',
  );
  expect(
    assessIdentity({
      researcher: noOrcid,
      works: authorWorks('https://openalex.org/A1', [{ id: 'W1', title: 'a' }]),
      others: [],
    }).status,
  ).toBe('unverified');
  const noWorks = researcher(
    'https://openalex.org/A1',
    'Synthetic Researcher One',
    {
      orcid: orcid1,
    },
  );
  expect(assessIdentity({ researcher: noWorks, others: [] }).status).toBe(
    'unverified',
  );
  expect(
    assessIdentity({
      researcher: noWorks,
      works: authorWorks('https://openalex.org/A1', []),
      others: [],
    }).status,
  ).toBe('unverified');
});

it('excludes works that do not list the author and reports the mismatch', () => {
  const r = researcher('https://openalex.org/A1', 'Synthetic Researcher One', {
    orcid: orcid1,
  });
  const result = assessIdentity({
    researcher: r,
    works: authorWorks('https://openalex.org/A1', [
      { id: 'W1', title: 'mine' },
      {
        id: 'W2',
        title: 'someone else',
        authorIds: ['https://openalex.org/A2'],
      },
    ]),
    others: [],
  });
  expect(result.matchedWorkIds).toEqual(['W1']);
  expect(result.mismatchedWorkIds).toEqual(['W2']);
  expect(result.reasons).toContain('author_work_mismatch');
  expect(result.status).toBe('supported');
});

it('never merges same-name people: it flags them and leaves each to its own ORCID and works', () => {
  const a = researcher(
    'https://openalex.org/A1',
    'Synthetic Researcher Jun Calder',
    {
      orcid: orcid1,
    },
  );
  const b = researcher(
    'https://openalex.org/A2',
    'synthetic researcher JUN  calder',
    {
      orcid: orcid2,
    },
  );
  const c = researcher(
    'https://openalex.org/A3',
    'Synthetic Researcher Jun Calder',
  );
  const withWorks = assessIdentity({
    researcher: a,
    works: authorWorks('https://openalex.org/A1', [{ id: 'W1', title: 'x' }]),
    others: [a, b, c],
  });
  expect(withWorks.status).toBe('supported');
  expect([...withWorks.sameNameIds].sort()).toEqual([
    'https://openalex.org/A2',
    'https://openalex.org/A3',
  ]);
  expect(withWorks.uncertainty).toEqual(['same_display_name_ambiguity']);
  // The record with no ORCID cannot be verified by its name and is ambiguous, not merged into A1.
  const unverifiable = assessIdentity({
    researcher: c,
    works: authorWorks('https://openalex.org/A3', [{ id: 'W9', title: 'y' }]),
    others: [a, b, c],
  });
  expect(unverifiable.status).toBe('ambiguous');
  expect(unverifiable.reasons).toEqual(
    expect.arrayContaining(['same_display_name', 'no_orcid']),
  );
  expect(unverifiable.matchedWorkIds).toEqual(['W9']);
});

it('reports a conflict when the provider lists another ORCID for the author on a work', () => {
  const r = researcher('https://openalex.org/A1', 'Synthetic Researcher One', {
    orcid: orcid1,
  });
  const result = assessIdentity({
    researcher: r,
    works: authorWorks('https://openalex.org/A1', [
      {
        id: 'W1',
        title: 'a',
        authorOrcids: { 'https://openalex.org/A1': orcid2 },
      },
    ]),
    others: [],
  });
  expect(result.status).toBe('conflicting');
  expect(result.reasons).toContain('orcid_mismatch_between_record_and_works');
});

it('supports distinct same-name coauthors with their own ORCIDs and keeps name uncertainty', () => {
  const a = researcher(
    'https://openalex.org/A1',
    'Synthetic Researcher Sana Whitlow',
    {
      orcid: orcid1,
    },
  );
  const b = researcher(
    'https://openalex.org/A2',
    'Synthetic Researcher Sana Whitlow',
    {
      orcid: orcid2,
    },
  );
  const result = assessIdentity({
    researcher: a,
    works: authorWorks('https://openalex.org/A1', [
      {
        id: 'W1',
        title: 'shared',
        authorIds: ['https://openalex.org/A1', 'https://openalex.org/A2'],
        authorOrcids: {
          'https://openalex.org/A1': orcid1,
          'https://openalex.org/A2': orcid2,
        },
      },
    ]),
    others: [a, b],
  });
  expect(result.status).toBe('supported');
  expect(result.uncertainty).toEqual(['same_display_name_ambiguity']);
  expect(result.reasons).not.toContain(
    'orcid_mismatch_between_record_and_works',
  );
  // A different person with a different name on the same work is not a conflict.
  const co = researcher(
    'https://openalex.org/A3',
    'Synthetic Researcher Other Person',
    {
      orcid: orcid2,
    },
  );
  expect(
    assessIdentity({
      researcher: a,
      works: authorWorks('https://openalex.org/A1', [
        {
          id: 'W1',
          title: 't',
          authorIds: ['https://openalex.org/A1', 'https://openalex.org/A3'],
        },
      ]),
      others: [a, co],
    }).status,
  ).toBe('supported');
});

it('honours a provider-reported conflict and flags overlapping affiliations', () => {
  const r = researcher('https://openalex.org/A1', 'x', {
    orcid: orcid1,
    identity: { status: 'conflicting', evidenceIds: [] },
    affiliations: [
      {
        name: { trust: 'untrusted', text: 'Inst X', source: 't' },
        observedOn: '2026-10-21',
        sourceDate: '2025-08-01',
        evidenceId: 'E1',
      },
      {
        name: { trust: 'untrusted', text: 'Inst Y', source: 't' },
        observedOn: '2026-10-21',
        sourceDate: '2025-08-15',
        evidenceId: 'E2',
      },
    ],
  });
  const result = assessIdentity({
    researcher: r,
    works: authorWorks('https://openalex.org/A1', [{ id: 'W1', title: 'a' }]),
    others: [],
  });
  expect(result.status).toBe('conflicting');
  expect(result.reasons).toContain('overlapping_affiliations');
});

it('normalizes names only for finding other records', () => {
  expect(normalizeName('  Jün  CALDER-Smith ')).toBe('jün calder smith');
  expect(normalizeName('A. B.')).toBe('a b');
});

const project = scoutProject();
const works = (...entries: [string, string, string?][]) =>
  entries.map(([id, title, abstract]) => ({
    paper: paper(id, title, abstract),
  }));

it('derives the topic and wanted-capability terms from the profile', () => {
  const { topic, capability } = projectTerms(project);
  expect(topic).toEqual([
    'cell',
    'segmentation',
    'microscopy',
    'low',
    'contrast',
    'deep',
    'learning',
    'image',
    'analysis',
  ]);
  // Aims add capability terms the keywords and methods do not already cover.
  expect(capability).toContain('uncertainty');
  expect(capability).not.toContain('segmentation');
});

it('separates complementary capability from topic similarity', () => {
  const similar = assessFit({
    project,
    works: works([
      'W1',
      'Cell segmentation in microscopy',
      'Deep learning for low contrast images.',
    ]),
  });
  expect(similar.class).toBe('similar');
  expect(similar.complementarity).toBe(0);
  expect(similar.topicSimilarity).toBeGreaterThan(0.5);
  const complementary = assessFit({
    project,
    works: works([
      'W2',
      'Uncertainty of segmentation masks',
      'We quantify uncertainty for cell segmentation.',
    ]),
  });
  expect(complementary.class).toBe('complementary');
  expect(complementary.matchedCapabilityTerms).toEqual(
    expect.arrayContaining(['uncertainty', 'quantify', 'masks']),
  );
  expect(complementary.capabilityWorkIds).toEqual(['W2']);
  const unsupported = assessFit({
    project,
    works: works(['W3', 'Volcanic ash dispersal', 'Ash models.']),
  });
  expect(unsupported).toMatchObject({
    class: 'unsupported',
    topicSimilarity: 0,
    complementarity: 0,
    topicWorkIds: [],
  });
});

it('does not call an author complementary on capability terms alone', () => {
  const offTopic = assessFit({
    project,
    works: works([
      'W4',
      'Uncertainty in volcano forecasts',
      'We quantify uncertainty.',
    ]),
  });
  expect(offTopic.class).toBe('unsupported');
  expect(offTopic.complementarity).toBeGreaterThan(0);
});

it('is deterministic and independent of work order and of anything but the works text', () => {
  const a = assessFit({
    project,
    works: works(['W1', 'Cell segmentation'], ['W2', 'Uncertainty of masks']),
  });
  const b = assessFit({
    project,
    works: works(['W2', 'Uncertainty of masks'], ['W1', 'Cell segmentation']),
  });
  expect({ ...a, topicWorkIds: [], capabilityWorkIds: [] }).toEqual({
    ...b,
    topicWorkIds: [],
    capabilityWorkIds: [],
  });
  expect(a.class).toBe(b.class);
  expect(assessFit({ project, works: [] })).toMatchObject({
    class: 'unsupported',
    topicSimilarity: 0,
  });
});

it('treats a lone commentary work as weak topical evidence', () => {
  const result = assessFit({
    project,
    works: works(
      ['W1', 'Scaling of language models'],
      ['W2', 'Pretraining data'],
      ['W3', 'A short note on cell segmentation in microscopy'],
    ),
  });
  expect(result.class).toBe('similar');
  expect(result.topicWorkIds).toEqual(['W3']);
  expect(result.topicSimilarity).toBeLessThan(0.5);
});

it('finds stale-only evidence when everything dated is before the window', () => {
  const result = assessStaleness({
    affiliations: [{ observedOn: '2026-10-21', years: [2012] }],
    works: [
      { publicationDate: '2012-05-05' },
      { publicationDate: '2011-09-09' },
    ],
    window,
  });
  expect(result).toMatchObject({
    staleOnly: true,
    recentItems: 0,
    staleItems: 3,
    recencyUnknown: false,
  });
});

it('is not stale-only when any dated evidence is inside the window, including the boundary dates', () => {
  expect(
    assessStaleness({
      affiliations: [],
      works: [{ publicationDate: '2021-10-21' }],
      window,
    }).staleOnly,
  ).toBe(false);
  expect(
    assessStaleness({
      affiliations: [],
      works: [{ publicationDate: '2026-10-21' }],
      window,
    }).staleOnly,
  ).toBe(false);
  expect(
    assessStaleness({
      affiliations: [],
      works: [{ publicationDate: '2021-10-20' }],
      window,
    }).staleOnly,
  ).toBe(true);
  expect(
    assessStaleness({
      affiliations: [{ observedOn: '2026-10-21', years: [2013] }],
      works: [{ publicationDate: '2025-01-01' }],
      window,
    }).staleOnly,
  ).toBe(false);
});

it('treats missing, malformed and future dates as unable to prove recency', () => {
  const none = assessStaleness({
    affiliations: [],
    works: [{}, { publicationDate: 'soon' }],
    window,
  });
  expect(none).toMatchObject({
    undatedItems: 2,
    staleOnly: false,
    recencyUnknown: true,
  });
  const future = assessStaleness({
    affiliations: [],
    works: [{ publicationDate: '2027-01-01' }],
    window,
  });
  expect(future).toMatchObject({
    futureDatedItems: 1,
    recencyUnknown: true,
    staleOnly: false,
  });
  // Undated items next to stale ones do not rescue them.
  expect(
    assessStaleness({
      affiliations: [],
      works: [{ publicationDate: '2012-01-01' }, {}],
      window,
    }),
  ).toMatchObject({ staleOnly: true, undatedItems: 1 });
});

const excluded: UserContactFact = {
  value: 'excluded_by_user',
  source,
  orcid: orcid1,
  displayName: 'Synthetic Researcher Mats Orrin',
};
const contacted: UserContactFact = {
  value: 'contacted',
  source,
  orcid: orcid2,
};

it('defaults prior contact to unknown and never invents "not contacted"', () => {
  expect(
    resolvePriorContact([], { id: 'https://openalex.org/A1', orcid: orcid1 }),
  ).toEqual({
    value: 'unknown',
  });
  expect(
    resolvePriorContact([excluded], { id: 'https://openalex.org/A9' }),
  ).toEqual({
    value: 'unknown',
  });
});

it('applies a fact only through ORCID or author ID, never through a display name', () => {
  expect(
    resolvePriorContact([excluded], {
      id: 'https://openalex.org/A1',
      orcid: orcid1,
    }),
  ).toEqual({
    value: 'excluded_by_user',
    source,
  });
  expect(
    resolvePriorContact(
      [
        {
          value: 'excluded_by_user',
          source,
          authorId: 'https://openalex.org/A5',
        },
      ],
      { id: 'https://openalex.org/A5' },
    ),
  ).toMatchObject({ value: 'excluded_by_user' });
  // Same display name, different ORCID: still unknown.
  expect(
    resolvePriorContact([excluded], {
      id: 'https://openalex.org/A2',
      orcid: orcid2,
    }),
  ).toEqual({
    value: 'unknown',
  });
  // A name-only fact matches nobody.
  const nameOnly: UserContactFact = {
    value: 'excluded_by_user',
    source,
    displayName: 'Synthetic Researcher Mats Orrin',
  };
  expect(
    resolvePriorContact([nameOnly], {
      id: 'https://openalex.org/A1',
      orcid: orcid1,
    }),
  ).toEqual({
    value: 'unknown',
  });
});

it('lets an explicit exclusion win over contacted and keeps the source reference', () => {
  const both = [contacted, { ...excluded, orcid: orcid2 }];
  expect(
    resolvePriorContact(both, { id: 'https://openalex.org/A2', orcid: orcid2 }),
  ).toEqual({
    value: 'excluded_by_user',
    source,
  });
  expect(
    resolvePriorContact([contacted], {
      id: 'https://openalex.org/A2',
      orcid: orcid2,
    }),
  ).toEqual({ value: 'contacted', source });
});

it.each(['ambiguous', 'conflicting'] as const)(
  'preserves provider identity %s despite matching ORCID and works',
  (status) => {
    const result = assessIdentity({
      researcher: researcher('https://openalex.org/A1', 'Synthetic One', {
        orcid: orcid1,
        identity: { status, reasons: ['same_display_name'], evidenceIds: [] },
      }),
      works: authorWorks('https://openalex.org/A1', [
        {
          id: 'W1',
          title: 'Own work',
          authorOrcids: { 'https://openalex.org/A1': orcid1 },
        },
      ]),
      others: [],
    });
    expect(result.status).toBe(status);
    expect(result.reasons).toContain('same_display_name');
    expect(result.reasons).not.toContain(
      'orcid_mismatch_between_record_and_works',
    );
  },
);

it('does not refresh old affiliation evidence when it is retrieved today', () => {
  const result = assessStaleness({
    affiliations: [{ observedOn: '2026-10-21', years: [2010] }],
    works: [{ publicationDate: '2010-02-01' }],
    window,
  });
  expect(result).toMatchObject({
    recentItems: 0,
    staleItems: 2,
    staleOnly: true,
  });
});

it.each([undefined, []])(
  'keeps affiliation recency unknown without source dates or years %j',
  (years) => {
    expect(
      assessStaleness({
        affiliations: [{ observedOn: '2026-10-21', years }],
        works: [],
        window,
      }),
    ).toMatchObject({ recentItems: 0, undatedItems: 1, recencyUnknown: true });
  },
);

it('uses exact affiliation source dates while preserving retrieval dates separately', () => {
  expect(
    assessStaleness({
      affiliations: [{ observedOn: '2026-10-21', sourceDate: '2010-02-01' }],
      works: [],
      window,
    }),
  ).toMatchObject({ recentItems: 0, staleItems: 1, staleOnly: true });
  expect(
    assessStaleness({
      affiliations: [{ observedOn: '2026-10-21', sourceDate: window.start }],
      works: [],
      window,
    }),
  ).toMatchObject({ recentItems: 1, staleOnly: false });
});

it('does not invent exact dates for affiliation source years at window boundaries', () => {
  for (const year of [2021, 2026])
    expect(
      assessStaleness({
        affiliations: [{ observedOn: '2026-10-21', years: [year] }],
        works: [],
        window,
      }),
    ).toMatchObject({ recentItems: 0, undatedItems: 1, recencyUnknown: true });
  expect(
    assessStaleness({
      affiliations: [{ observedOn: '2026-10-21', years: [2025] }],
      works: [],
      window,
    }),
  ).toMatchObject({ recentItems: 1, undatedItems: 0 });
  expect(
    assessStaleness({
      affiliations: [{ observedOn: '2026-10-21', years: [2027] }],
      works: [],
      window,
    }),
  ).toMatchObject({
    recentItems: 0,
    futureDatedItems: 1,
    recencyUnknown: true,
  });
});
