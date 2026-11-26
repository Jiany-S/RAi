import type { JsonValue } from './types.js';

const credentialField =
  /^(?:api[-_]?key|x-api[-_]?key|authorization|proxy-authorization|cookie|set-cookie)$/i;

/** The CLI supplies the repo-root dotenv file using Node's startup option. */
export function openAlexKey() {
  return process.execArgv.includes('--env-file-if-exists=.env')
    ? process.env.OPENALEX_API_KEY?.trim() || undefined
    : undefined;
}

export function openAlexHeaders(key: string | undefined) {
  return key ? { authorization: 'Bearer ' + key } : {};
}

export function publicQueryUrl(value: string | URL) {
  const url = new URL(value);
  for (const name of [...url.searchParams.keys()])
    if (credentialField.test(name)) url.searchParams.delete(name);
  return url;
}

export function redactCredential(text: string, key: string | undefined) {
  if (!key) return text;
  const encoded = encodeURIComponent(key);
  const form = new URLSearchParams({ key }).toString().slice(4);
  const escaped = JSON.stringify(key).slice(1, -1);
  for (const value of new Set([key, encoded, form, escaped]))
    text = text.replaceAll(value, '[redacted]');
  return text;
}

export function publicMetadataPayload(
  value: JsonValue,
  key: string | undefined,
): JsonValue {
  if (typeof value === 'string') return redactCredential(value, key);
  if (Array.isArray(value))
    return value.map((item) => publicMetadataPayload(item, key));
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([name]) => !credentialField.test(name))
        .map(([name, item]) => [
          redactCredential(name, key),
          publicMetadataPayload(item, key),
        ]),
    );
  return value;
}

export function diagnosticHeaders(headers: Headers, key: string | undefined) {
  return Object.fromEntries(
    [...headers].flatMap(([name, value]) =>
      credentialField.test(name)
        ? []
        : [[redactCredential(name, key), redactCredential(value, key)]],
    ),
  );
}
