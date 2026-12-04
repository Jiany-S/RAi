import { expect, it } from 'vitest';
import { createContext, Script } from 'node:vm';
import { panelScript } from '../../src/review-ui/view.js';
import {
  createSyntheticDemoSessions,
  seedSyntheticDemo,
} from '../../src/review-ui/demo.js';

it('keeps a newer operator acceptance when an older poll finishes afterwards', async () => {
  const sessions = createSyntheticDemoSessions();
  try {
    const ref = await seedSyntheticDemo(sessions);
    const before = sessions.report(ref);
    let finish!: (value: unknown) => void;
    let started!: () => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const requested = new Promise<void>((resolve) => {
      started = resolve;
    });
    const context = createContext({
      document: { hidden: false },
      current: before,
      csrf: 'synthetic-fixture',
      switching: false,
      switchVersion: 0,
      bulkRunning: false,
      knownDrafts: [{ sessionId: ref.sessionId }],
      fetch: async () => ({
        ok: true,
        json: async () => ({ sessions: [{ sessionId: ref.sessionId }] }),
      }),
      api: () => {
        started();
        return pending;
      },
      updateReport: async (action: () => Promise<unknown>) => {
        context.current = await action();
      },
      refresh: () => {
        throw new Error('UNEXPECTED_REFRESH');
      },
    });
    // Run the actual shipped poll, without rendering or scheduling browser timers.
    const start = panelScript.indexOf('function reviewSignature(');
    const end = panelScript.indexOf('if (typeof setInterval', start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    new Script(panelScript.slice(start, end)).runInContext(context);
    const polling = new Script('pollReview()').runInContext(context);
    await requested;
    const preview = before.previews[0]!;
    const accepted = sessions.decide({
      ...ref,
      generation: before.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    });
    expect(accepted.resolution.accepted).toBe(1);
    context.current = accepted;
    finish(before);
    await polling;
    expect(context.current).toBe(accepted);
    expect(context.current.resolution.accepted).toBe(1);
  } finally {
    sessions.close();
  }
});

it('keeps a newer operator acceptance while a poll loads the changed manuscript', async () => {
  const sessions = createSyntheticDemoSessions();
  try {
    const ref = await seedSyntheticDemo(sessions);
    const before = sessions.report(ref);
    const draft = sessions.draft(ref);
    const preview = before.previews[0]!;
    const accepted = sessions.decide({
      ...ref,
      generation: before.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    });
    let finishDraft!: () => void;
    let startDraft!: () => void;
    const pendingDraft = new Promise<void>((resolve) => {
      finishDraft = resolve;
    });
    const requestedDraft = new Promise<void>((resolve) => {
      startDraft = resolve;
    });
    const context = createContext({
      document: { hidden: false },
      current: { ...before, revision: 'previous-draft-revision' },
      currentDraft: draft,
      currentReading: null,
      csrf: 'synthetic-fixture',
      switching: false,
      switchVersion: 0,
      bulkRunning: false,
      knownDrafts: [{ sessionId: ref.sessionId }],
      fetch: async () => ({
        ok: true,
        json: async () => ({ sessions: [{ sessionId: ref.sessionId }] }),
      }),
      api: async (path: string) => {
        if (path === 'report') return before;
        expect(path).toBe('draft');
        startDraft();
        await pendingDraft;
        return draft;
      },
      $: () => null,
      reportRef: () => ref,
      render: (report: unknown) => {
        context.current = report;
      },
      notice: () => {},
      refresh: () => {
        throw new Error('UNEXPECTED_REFRESH');
      },
    });
    const updateStart = panelScript.indexOf('async function updateReport(');
    const updateEnd = panelScript.indexOf('async function load()', updateStart);
    const pollStart = panelScript.indexOf('function reviewSignature(');
    const pollEnd = panelScript.indexOf('if (typeof setInterval', pollStart);
    new Script(
      panelScript.slice(updateStart, updateEnd) +
        panelScript.slice(pollStart, pollEnd),
    ).runInContext(context);
    const polling = new Script('pollReview()').runInContext(context);
    await requestedDraft;
    context.current = accepted;
    finishDraft();
    await polling;
    expect(context.current).toBe(accepted);
    expect(context.current.resolution.accepted).toBe(1);
  } finally {
    sessions.close();
  }
});
