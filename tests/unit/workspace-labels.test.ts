import { describe, expect, it } from 'vitest';
import {
  connectionActions,
  connectionStatus,
  failureMessage,
  failureMessages,
  providerName,
  relativeTime,
  syncSummary,
} from '../../web/labels.js';
import { parseRoute, routePath } from '../../web/router.js';

const base = {
  provider: 'google-drive',
  status: 'active',
  syncEnabled: false,
  jobState: 'paused',
  lastSuccessAt: null,
  errorCode: null,
} as const;

describe('workspace display labels', () => {
  it('maps providers and states to display text and never echoes unknown values', () => {
    expect(providerName('google-drive')).toBe('Google Drive');
    expect(providerName('overleaf')).toBe('Overleaf');
    expect(providerName('<script>')).toBe('Connected service');
    expect(connectionStatus('reconnect_required')).toEqual({
      label: 'Reconnect required',
      tone: 'warn',
    });
    expect(connectionStatus('active').label).toBe('Connected');
    expect(connectionStatus('revoked').label).toBe('Disconnected');
    expect(connectionStatus('UNKNOWN_STATE').label).toBe('Status unknown');
  });

  it('describes sync in plain words with relative times and mapped problems', () => {
    const now = Date.parse('2026-11-08T12:00:00Z');
    expect(syncSummary(base, now)).toMatchObject({
      label: 'Sync off',
      last: 'Never synced',
    });
    expect(
      syncSummary({ ...base, syncEnabled: true, jobState: 'paused' }, now)
        .label,
    ).toBe('Sync paused');
    expect(
      syncSummary(
        {
          ...base,
          syncEnabled: true,
          jobState: 'succeeded',
          lastSuccessAt: '2026-11-08T11:55:00Z',
        },
        now,
      ),
    ).toMatchObject({ label: 'Sync on', last: 'Last synced 5 minutes ago' });
    const partial = syncSummary(
      {
        ...base,
        syncEnabled: true,
        jobState: 'partial',
        errorCode: 'NEVER_SEEN_BEFORE',
      },
      now,
    );
    expect(partial.problem).toBe('Sync reported a problem.');
    expect(JSON.stringify(partial)).not.toContain('NEVER_SEEN_BEFORE');
    expect(relativeTime('2026-11-08T11:59:50Z', now)).toBe('just now');
    expect(relativeTime('2026-11-06T12:00:00Z', now)).toBe('2 days ago');
  });

  it('offers only state-valid connection actions with reasons for disabled ones', () => {
    const names = (c: Parameters<typeof connectionActions>[0]) =>
      connectionActions(c, 'fixture').map(
        (a) =>
          a.label + (a.disabledReason ? ' (' + a.disabledReason + ')' : ''),
      );
    expect(names({ ...base, status: 'reconnect_required' })).toEqual([
      'Reconnect Google Drive',
      'Enable sync (Reconnect Google Drive first.)',
      'Disconnect',
    ]);
    expect(names(base)).toEqual(['Enable sync', 'Disconnect']);
    expect(names({ ...base, syncEnabled: true, jobState: 'failed' })).toEqual([
      'Pause sync',
      'Retry failed sync',
      'Disconnect',
    ]);
    expect(names({ ...base, status: 'revoked' })).toEqual([
      'Connect Google Drive',
      'Enable sync (Connect Google Drive first.)',
    ]);
    expect(names({ ...base, status: 'revoking' })).toEqual([]);
    expect(
      connectionActions(
        { ...base, provider: 'overleaf', status: 'expired' },
        'live',
      )[0]!.disabledReason,
    ).toBe('Connecting Overleaf is not available here yet.');
  });

  it('distinguishes failure categories without exposing server text', () => {
    expect(failureMessage(403, 'FORBIDDEN')).toBe(failureMessages.forbidden);
    expect(failureMessage(403, undefined)).toBe(failureMessages.forbidden);
    expect(failureMessage(401, 'UNAUTHORIZED')).toBe(failureMessages.session);
    expect(failureMessage(404, undefined)).toBe(failureMessages.not_found);
    expect(failureMessage(429, undefined)).toBe(failureMessages.rate_limited);
    expect(failureMessage(503, 'RATE_LIMITED')).toBe(
      failureMessages.rate_limited,
    );
    expect(failureMessage(500, 'SOMETHING_INTERNAL')).toBe(
      failureMessages.unavailable,
    );
    expect(failureMessage(undefined, undefined)).toBe(
      failureMessages.unavailable,
    );
    expect(failureMessage(409, 'REVIEW_REQUIRED')).toContain(
      'Accepted context has an unavailable source',
    );
  });
});

describe('workspace routes', () => {
  it('parses and builds view paths, rejecting malformed project IDs', () => {
    const id = '10000000-0000-4000-8000-000000000001';
    expect(parseRoute('/workspace')).toEqual({ view: 'projects' });
    expect(parseRoute('/workspace/')).toEqual({ view: 'projects' });
    expect(parseRoute('/workspace/connections')).toEqual({
      view: 'connections',
    });
    expect(parseRoute('/workspace/projects/' + id)).toEqual({
      view: 'project',
      id,
    });
    expect(parseRoute('/workspace/projects/not-an-id')).toEqual({
      view: 'not_found',
    });
    expect(parseRoute('/workspace/projects/%E0%A4%A')).toEqual({
      view: 'not_found',
    });
    expect(parseRoute('/workspace/projects/' + id + '/extra')).toEqual({
      view: 'not_found',
    });
    expect(routePath({ view: 'project', id })).toBe(
      '/workspace/projects/' + id,
    );
    expect(routePath({ view: 'chatgpt' })).toBe('/workspace/chatgpt');
  });
});
