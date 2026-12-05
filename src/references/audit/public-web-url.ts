/** The public evidence adapter accepts stable HTTPS paths without query credentials. */
export function publicEvidenceUrl(value: string): string | undefined {
  if (
    value.length > 2000 ||
    !/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9._/-]*(?:#[A-Za-z0-9._-]+)?$/u.test(
      value,
    )
  )
    return undefined;
  const url = URL.parse(value);
  if (!url) return undefined;
  url.hash = '';
  const canonical = url.href;
  return canonical === value.split('#')[0] ? canonical : undefined;
}
