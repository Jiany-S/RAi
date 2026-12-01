import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const worktree = fileURLToPath(new URL('../../', import.meta.url));
export const results = join(worktree, 'results', 'retrieval-study');
export const defaultInboundSet = 'preflight-fixtures';
