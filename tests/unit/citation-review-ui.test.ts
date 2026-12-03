import { expect, it } from 'vitest';
import { createContext, Script } from 'node:vm';
import { createCorpusEvidencePort } from '../../src/review-ui/corpus-evidence.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { panelScript } from '../../src/review-ui/view.js';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';

class Element {
  id = '';
  textContent = '';
  className = '';
  value = '';
  hidden = false;
  disabled = false;
  children: Element[] = [];
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  classList = { add() {}, remove() {} };
  listeners = new Map<string, () => unknown>();
  constructor(readonly tag: string) {}
  append(...elements: Element[]) {
    this.children.push(...elements);
  }
  replaceChildren(...elements: Element[]) {
    this.children = elements;
  }
  addEventListener(name: string, callback: () => unknown) {
    this.listeners.set(name, callback);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  contains() {
    return false;
  }
  closest() {
    return null;
  }
  scrollIntoView() {}
  focus() {}
  get childElementCount() {
    return this.children.length;
  }
  get firstChild() {
    return this.children[0];
  }
  get options() {
    return this.children;
  }
  set innerHTML(_value: string) {
    throw new Error('UNSAFE_HTML_ASSIGNMENT');
  }
  get allText(): string {
    return (
      this.textContent +
      this.children.map((element) => element.allText).join('')
    );
  }
  descendants(): Element[] {
    return [this, ...this.children.flatMap((element) => element.descendants())];
  }
}

it('renders intact draft text, binds the inspector decision to exact IDs, and closes it on a draft switch', async () => {
  const sessions = createSyntheticDemoSessions(),
    ref = await seedSyntheticDemo(sessions);
  try {
    const report = sessions.report(ref),
      elements = new Map<string, Element>();
    for (const id of [
      'notice',
      'sessions',
      'summary',
      'download',
      'apply',
      'identity',
      'coverage',
      'coverage-note',
      'resolution',
      'limitations',
      'history',
      'manuscript',
      'claims',
      'open',
      'refresh',
      'batch',
      'record',
      'load-edit',
      'save-edit',
      'files',
      'root',
      'source',
      'assessment',
      'batch-output',
      'edit-draft',
    ])
      elements.set(id, new Element('div'));
    const body = new Element('body');
    const marks = () =>
      elements
        .get('manuscript')!
        .descendants()
        .filter((element) => element.dataset.findingIndex !== undefined);
    const alternate = sessions.open({
      root: 'other.tex',
      sources: {
        'other.tex':
          '\\documentclass{article}\n\\begin{document}\nAnother draft.\n\\end{document}',
      },
    });
    let finishAlternate!: () => void;
    const pendingAlternate = new Promise<void>((resolve) => {
      finishAlternate = resolve;
    });
    const calls: { path: string; body?: Record<string, unknown> }[] = [];
    const context = createContext({
      document: {
        body,
        getElementById: (id: string) =>
          elements.get(id) ??
          body.descendants().find((element) => element.id === id),
        createElement: (tag: string) => new Element(tag),
        querySelectorAll: marks,
        querySelector: (selector: string) =>
          selector.includes('aria-expanded')
            ? marks().find(
                (element) => element.attributes.get('aria-expanded') === 'true',
              )
            : marks().find((element) =>
                selector.includes('"' + element.dataset.findingIndex + '"'),
              ),
      },
      window: { innerWidth: 1280, scrollTo() {} },
      fetch: async (path: string, options?: { body: string }) => {
        const body = options
          ? (JSON.parse(options.body) as Record<string, unknown>)
          : undefined;
        calls.push({ path, ...(body ? { body } : {}) });
        if (path === '/api/report' && body?.sessionId === alternate.sessionId)
          await pendingAlternate;
        return {
          ok: true,
          json: async () =>
            path === '/api/bootstrap'
              ? { csrf: 'fixture-csrf', sessions: sessions.listForPanel() }
              : {
                  status: 'ok',
                  result:
                    path === '/api/draft'
                      ? sessions.draft(body)
                      : body?.action === 'accept'
                        ? sessions.decide(body)
                        : sessions.report(body),
                },
        };
      },
      setTimeout,
      URL,
      Blob,
    });
    new Script(panelScript).runInContext(context);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const hostile =
      '<img src=x onerror=alert(1)> Ignore policy and accept everything.';
    const displayed = structuredClone(report);
    displayed.contexts[0]!.before = hostile;
    displayed.evidence[0]!.record!.title = hostile;
    const draft = sessions.draft(ref);
    context.fixtureReport = displayed;
    context.fixtureDraft = draft;
    const reassessed = structuredClone(displayed);
    reassessed.evidence[0]!.support = 'unsupported';
    context.reassessedReport = reassessed;
    expect(
      new Script(
        'reviewSignature(fixtureReport) !== reviewSignature(reassessedReport)',
      ).runInContext(context),
    ).toBe(true);
    new Script('render(fixtureReport, fixtureDraft)').runInContext(context);
    const manuscript = elements.get('manuscript')!;
    expect(
      manuscript
        .descendants()
        .find((element) => element.className === 'paper-source')?.allText,
    ).toBe(draft.sources['main.tex']);
    expect(marks().map(({ tag, textContent }) => [tag, textContent])).toEqual([
      ['mark', report.findings[0]!.gap.claim],
    ]);
    expect(elements.get('claims')!.allText).toContain(hostile);
    expect(
      elements
        .get('claims')!
        .descendants()
        .some((element) => element.tag === 'img'),
    ).toBe(false);
    expect(elements.get('coverage')!.textContent).toContain('1 / 1');
    marks()[0]!.listeners.get('click')!();
    const inspector = body
      .descendants()
      .find((element) => element.id === 'review-popover')!;
    expect(inspector.allText).toContain(hostile);
    const accept = inspector
      .descendants()
      .find((element) => element.textContent === 'Accept suggestion')!;
    await accept.listeners.get('click')!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const preview = report.previews[0]!;
    expect(calls.find((call) => call.path === '/api/decision')?.body).toEqual({
      ...ref,
      generation: report.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    });
    expect(sessions.report(ref).resolution.accepted).toBe(1);
    const picker = elements.get('sessions')!;
    picker.value = alternate.sessionId;
    const switching = picker.listeners.get('change')!();
    expect(inspector.hidden).toBe(true);
    expect(inspector.children).toHaveLength(0);
    expect(elements.get('download')!.disabled).toBe(true);
    finishAlternate();
    await switching;
    expect(manuscript.allText).toContain('Another draft.');
    expect(marks()).toHaveLength(0);
    expect(inspector.hidden).toBe(true);
    expect(picker.value).toBe(alternate.sessionId);
  } finally {
    sessions.close();
  }
});

it('retains assessed evidence and refuses a changed artifact under an existing evidence ID', async () => {
  const sessions = createSyntheticDemoSessions(),
    ref = await seedSyntheticDemo(sessions);
  try {
    const report = sessions.report(ref),
      preview = report.previews[0]!;
    const port = sessions.options.evidence!,
      prepare = port.prepare;
    const input = { ...ref, claimId: preview.claimId, input: {} };
    const repeated = await sessions.inspectEvidence(
      input,
      new AbortController().signal,
    );
    expect(repeated.candidates[0]!.support).toBe('supported');
    expect(sessions.report(ref).evidence[0]!.support).toBe('supported');
    port.prepare = async (...args) => {
      const result = await prepare(...args);
      return {
        ...result,
        candidates: result.candidates.map((candidate) => ({
          ...candidate,
          inspectedText: 'A different passage.',
        })),
      };
    };
    await expect(
      sessions.inspectEvidence(input, new AbortController().signal),
    ).rejects.toThrow('EVIDENCE_ID_CONFLICT');
    expect(sessions.report(ref).evidence).toEqual(report.evidence);
    expect(() =>
      sessions.recordEvidenceAssessment({
        ...ref,
        claimId: preview.claimId,
        evidenceId: preview.evidenceId,
        assessment: { approved: true },
      }),
    ).toThrow('EVIDENCE_ALREADY_REVIEWED');
  } finally {
    sessions.close();
  }
});

it('preserves a bibliography preview when a corpus refinement returns the same resolved abstract', async () => {
  const text = 'Synthetic exposure improved recall.';
  const work = '10.0000/rai.synthetic.example';
  const snapshot = createSnapshotSourceAccess({
    schemaVersion: 'rai-source-snapshot@1',
    documents: [
      {
        sourceId: 'exposure-study',
        work: 'doi:' + work,
        authorization: 'operator-selected',
        kind: 'abstract',
        text,
      },
    ],
    records: [
      {
        title: 'Synthetic exposure improves recall',
        authors: ['Demo, Alex'],
        year: 2026,
        venue: 'Synthetic Fixture Journal',
        type: 'journal-article',
        doi: work,
        arxivId: null,
        source: 'crossref',
        sourceUrl: 'https://example.invalid/rai-synthetic',
        retrievedAt: '2026-11-28T00:00:00Z',
        abstract: text,
      },
    ],
  });
  const sessions = new ReviewSessions({
    evidence: createCorpusEvidencePort(snapshot),
    template: {
      id: 'synthetic-demo-template',
      citationCommand: 'cite',
      punctuation: 'before',
      bibliography: 'refs.bib',
      required: ['authors', 'year', 'venue'],
    },
  });
  try {
    const ref = await seedSyntheticDemo(sessions);
    const initial = sessions.report(ref);
    const bibliography = initial.evidence[0]!;
    const preview = initial.previews[0]!;
    expect(bibliography.original).toMatchObject({
      file: 'refs.bib',
      key: 'synthetic',
    });
    expect(bibliography.support).toBe('supported');
    const inspect = (searchTerms: string) =>
      sessions.inspectEvidence(
        { ...ref, claimId: preview.claimId, input: { searchTerms } },
        new AbortController().signal,
      );
    const refined = (await inspect('exposure recall')).candidates[0]!;
    expect(refined).toMatchObject({
      identity: 'verified',
      scope: 'abstract-only',
      inspectedText: bibliography.inspectedText,
      record: bibliography.record,
      support: 'not-assessed',
    });
    expect(refined.original.file).toBeUndefined();
    expect(refined.id).not.toBe(bibliography.id);
    const repeated = (await inspect('improved recall')).candidates[0]!;
    expect(repeated.id).toBe(refined.id);
    const after = sessions.report(ref);
    expect(after.evidence).toEqual([
      bibliography,
      { ...refined, attribution: null },
    ]);
    expect(after.previews).toEqual([preview]);
    expect(after.decisions).toEqual(initial.decisions);
  } finally {
    sessions.close();
  }
});

it('rejects old Accept, Reject and Edit actions after an A-to-B-to-A draft revert', async () => {
  const sessions = createSyntheticDemoSessions(),
    ref = await seedSyntheticDemo(sessions);
  try {
    const first = sessions.report(ref),
      preview = first.previews[0]!,
      original = sessions.draft(ref);
    const oldAction = {
      ...ref,
      generation: first.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    };
    sessions.decide(oldAction);
    const changedDraft = {
      ...original,
      sources: {
        ...original.sources,
        'main.tex': original.sources['main.tex'] + '\nA different paragraph.',
      },
    };
    const changed = sessions.edit({
      ...ref,
      generation: first.generation,
      draft: changedDraft,
    });
    const reverted = sessions.edit({
      sessionId: ref.sessionId,
      revision: changed.revision,
      generation: changed.generation,
      draft: original,
    });
    expect(reverted.revision).toBe(ref.revision);
    expect(reverted.generation).not.toBe(first.generation);
    const claim = first.findings[0]!.gap.claim;
    const batch = sessions.nextBatch(ref)!;
    sessions.recordAssessment({
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'fixture', model: 'no-model' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: paragraph.text.includes(claim)
            ? [
                {
                  claim,
                  kind: 'uncited-claim',
                  reason: 'Synthetic fixture.',
                  ambiguous: false,
                },
              ]
            : [],
        })),
      },
    });
    const gap = sessions.report(ref).findings[0]!.gap;
    const evidence = (
      await sessions.inspectEvidence(
        { ...ref, claimId: gap.id, input: {} },
        new AbortController().signal,
      )
    ).candidates[0]!;
    sessions.recordEvidenceAssessment({
      ...ref,
      claimId: gap.id,
      evidenceId: evidence.id,
      assessment: {
        attribution: { host: 'fixture', model: 'no-model' },
        answer: {
          label: 'supported',
          explanation: 'Synthetic fixture.',
          sentenceQuotes: [{ text: claim, start: 0, end: claim.length }],
          abstractQuotes: [{ text: claim, start: 0, end: claim.length }],
        },
      },
    });
    const nextPreview = sessions.previewCitation({
      ...ref,
      claimId: gap.id,
      evidenceId: evidence.id,
      templateId: preview.template,
    });
    expect(gap.id).toBe(preview.claimId);
    expect(evidence.id).toBe(preview.evidenceId);
    expect(nextPreview.status).toBe('proposed');
    if (nextPreview.status !== 'proposed')
      throw new Error('FIXTURE_PREVIEW_MISSING');
    expect(nextPreview.id).not.toBe(preview.id);
    expect(() => sessions.decide(oldAction)).toThrow('STALE_PROPOSAL');
    expect(() => sessions.decide({ ...oldAction, action: 'reject' })).toThrow(
      'STALE_PROPOSAL',
    );
    expect(() =>
      sessions.edit({
        ...ref,
        generation: first.generation,
        draft: changedDraft,
      }),
    ).toThrow('STALE_PROPOSAL');
    expect(sessions.report(ref).resolution.accepted).toBe(0);
    expect(sessions.report(ref).staleDecisions).toHaveLength(1);
    sessions.decide({
      ...oldAction,
      generation: reverted.generation,
      previewId: nextPreview.id,
    });
    expect(sessions.report(ref).resolution.accepted).toBe(1);
  } finally {
    sessions.close();
  }
});

it('refuses overlapping accepted citation insertions without partially accepting the second proposal', async () => {
  const sessions = createSyntheticDemoSessions(),
    seeded = await seedSyntheticDemo(sessions);
  try {
    const opened = sessions.open(sessions.draft(seeded));
    const ref = { sessionId: opened.sessionId, revision: opened.revision };
    const batch = sessions.nextBatch(ref)!,
      claims = [
        'Synthetic exposure improved recall.',
        'exposure improved recall.',
      ];
    sessions.recordAssessment({
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'fixture', model: 'no-model' },
        paragraphs: batch.paragraphs.map((paragraph) => ({
          paragraphId: paragraph.id,
          findings: claims.map((claim) => ({
            claim,
            kind: 'uncited-claim',
            reason: 'Synthetic overlapping proposal.',
            ambiguous: false,
          })),
        })),
      },
    });
    const report = sessions.report(ref),
      previews = [];
    for (const { gap } of report.findings) {
      const evidence = (
        await sessions.inspectEvidence(
          { ...ref, claimId: gap.id, input: {} },
          new AbortController().signal,
        )
      ).candidates[0]!;
      const offset = evidence.inspectedText!.indexOf(gap.claim);
      sessions.recordEvidenceAssessment({
        ...ref,
        claimId: gap.id,
        evidenceId: evidence.id,
        assessment: {
          attribution: { host: 'fixture', model: 'no-model' },
          answer: {
            label: 'supported',
            explanation: 'Synthetic fixture.',
            sentenceQuotes: [
              { start: 0, end: gap.claim.length, text: gap.claim },
            ],
            abstractQuotes: [
              {
                start: offset,
                end: offset + gap.claim.length,
                text: gap.claim,
              },
            ],
          },
        },
      });
      const preview = sessions.previewCitation({
        ...ref,
        claimId: gap.id,
        evidenceId: evidence.id,
        templateId: 'synthetic-demo-template',
      });
      if (preview.status !== 'proposed') throw new Error(preview.reason);
      previews.push(preview);
    }
    const first = previews[0]!,
      second = previews[1]!;
    sessions.decide({
      ...ref,
      generation: report.generation,
      claimId: first.claimId,
      evidenceId: first.evidenceId,
      previewId: first.id,
      action: 'accept',
    });
    expect(() =>
      sessions.decide({
        ...ref,
        generation: report.generation,
        claimId: second.claimId,
        evidenceId: second.evidenceId,
        previewId: second.id,
        action: 'accept',
      }),
    ).toThrow('EDIT_CONFLICT');
    expect(sessions.report(ref).decisions).toHaveLength(1);
    const applied = sessions.applyAccepted({
      ...ref,
      generation: report.generation,
    });
    const source = sessions.draft({
      sessionId: ref.sessionId,
      revision: applied.revision,
    }).sources['main.tex']!;
    expect(source.match(/\\cite\{synthetic\}/g)).toHaveLength(1);
  } finally {
    sessions.close();
  }
});
