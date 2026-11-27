/** Index candidates are evidence, never a match or fabrication verdict. */
export interface ResolvedRecord {
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  type: string;
  doi: string | null;
  arxivId: string | null;
  source: string;
  sourceUrl: string;
  retrievedAt: string;
  /** Untrusted provider abstract, possibly JATS/HTML; absent/null means unknown. */
  abstract?: string | null;
}
export type ResolverResult =
  | { status: 'found'; records: ResolvedRecord[] }
  | { status: 'not-found' }
  | {
      status: 'unreachable';
      /** invalid-input/unsupported-id are inapplicable lookups, not index outages. */
      reason:
        | 'invalid-input'
        | 'unsupported-id'
        | 'timeout'
        | 'cancelled'
        | 'network'
        | 'rate-limited'
        | 'http-error'
        | 'invalid-response'
        | 'busy';
    };
export interface ResolverOptions {
  signal?: AbortSignal;
}
export interface ReferenceResolver {
  lookupById(
    input: { doi?: string; arxivId?: string },
    options?: ResolverOptions,
  ): Promise<ResolverResult>;
  lookupByEntry(
    input: {
      title?: string;
      authors?: string[];
      year?: number;
      venue?: string;
    },
    options?: ResolverOptions,
  ): Promise<ResolverResult>;
}
