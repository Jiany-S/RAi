export interface ArtifactLinkHost {
  openExternal?(input: { href: string; redirectUrl: false }): Promise<unknown>;
  openStandardLink?(url: string): Promise<{ isError?: boolean | undefined }>;
}

/**
 * Called only after the bridge validates a private, one-use artifact URL.
 * ChatGPT's standard link opener adds a return URL. Prefer its documented
 * no-redirect extension so the strict attachment endpoint receives the exact
 * issued URL. A declined request must never trigger a second delivery method.
 */
export async function openReviewArtifactLink(
  url: string,
  host: ArtifactLinkHost,
): Promise<{ isError?: boolean | undefined }> {
  if (host.openExternal) {
    const response = await host.openExternal({ href: url, redirectUrl: false });
    return response &&
      typeof response === 'object' &&
      'isError' in response &&
      response.isError === true
      ? { isError: true }
      : {};
  }
  if (host.openStandardLink) return host.openStandardLink(url);
  throw Error('DOWNLOAD_UNAVAILABLE');
}
