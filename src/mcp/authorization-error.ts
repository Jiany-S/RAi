export class McpAuthorizationError extends Error {
  constructor(
    readonly status: 401 | 403,
    readonly challenge: string,
  ) {
    super(status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
  }
}
