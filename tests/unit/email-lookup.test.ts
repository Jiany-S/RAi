import { expect, it } from 'vitest';
import { memoryEmailLookup } from '../helpers/email-lookup.js';
import { email, emailId, projectId } from '../helpers/inbox.js';
import { alice, bob } from '../helpers/platform.js';

const lookup = memoryEmailLookup([
  { ownerId: alice.subject, projectId, email: email() },
]);

it('returns an owned email', async () => {
  const found = await lookup.getOwned(alice.subject, projectId, emailId);
  expect(found?.id).toBe(emailId);
});

it('returns a copy that cannot mutate stored state', async () => {
  const found = await lookup.getOwned(alice.subject, projectId, emailId);
  found!.subject.text = 'changed';
  const again = await lookup.getOwned(alice.subject, projectId, emailId);
  expect(again?.subject.text).toBe('Meeting request');
});

it('treats foreign owner, foreign project and unknown id identically', async () => {
  const other = '70000000-0000-4000-8000-000000000001';
  const results = await Promise.all([
    lookup.getOwned(bob.subject, projectId, emailId),
    lookup.getOwned(alice.subject, other, emailId),
    lookup.getOwned(alice.subject, projectId, other),
  ]);
  expect(results).toEqual([undefined, undefined, undefined]);
});
