import { expect, it, vi } from 'vitest';
import { openReviewArtifactLink } from '../../src/chatgpt-review/artifact-links.js';

const url = 'https://rai.example/chatgpt/download/' + 'a'.repeat(43);

it('preserves the exact one-use attachment URL when ChatGPT also advertises standard links', async () => {
  const openExternal = vi.fn(async () => undefined);
  const openStandardLink = vi.fn(async () => ({}));
  expect(
    await openReviewArtifactLink(url, { openExternal, openStandardLink }),
  ).toEqual({});
  expect(openExternal).toHaveBeenCalledExactlyOnceWith({
    href: url,
    redirectUrl: false,
  });
  expect(openStandardLink).not.toHaveBeenCalled();
});

it('preserves a direct refusal or failure without retrying through the standard opener', async () => {
  const openExternal = vi.fn(async (): Promise<unknown> => ({ isError: true }));
  const openStandardLink = vi.fn(async () => ({}));
  expect(
    await openReviewArtifactLink(url, { openExternal, openStandardLink }),
  ).toEqual({ isError: true });
  openExternal.mockRejectedValueOnce(Error('host refused'));
  await expect(
    openReviewArtifactLink(url, { openExternal, openStandardLink }),
  ).rejects.toThrow('host refused');
  expect(openStandardLink).not.toHaveBeenCalled();
});

it('supports the standard opener on other MCP app hosts and retains their refusal', async () => {
  const openStandardLink = vi.fn(async () => ({ isError: true }));
  expect(await openReviewArtifactLink(url, { openStandardLink })).toEqual({
    isError: true,
  });
  expect(openStandardLink).toHaveBeenCalledExactlyOnceWith(url);
});

it('fails explicitly when the host has no link delivery method', async () => {
  await expect(openReviewArtifactLink(url, {})).rejects.toThrow(
    'DOWNLOAD_UNAVAILABLE',
  );
});
