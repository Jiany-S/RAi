import { isAbsolute } from 'node:path';
import {
  OVERLEAF_LIMITS,
  OverleafFailure,
  observedFile,
  permittedText,
  publicIpv4,
  safePath,
  selectedProject,
} from './policy.js';
import type { OverleafObservation } from './policy.js';

/** Trusted infrastructure boundary; never implement this with an unrestricted spawn.
 * The host must enforce total disk, memory/CPU, process and wall-time limits, kill
 * the process tree, isolate the new writable directory and restrict egress to the
 * supplied HTTPS address. stdout is byte-bounded, stderr is discarded. It must not
 * log/persist environment values. No inherited Git/proxy/config environment.
 */
export interface IsolatedGitHost {
  resolveCloudIpv4(signal: AbortSignal): Promise<readonly string[]>;
  open(options: {
    deadlineMs: number;
    diskBytes: number;
    address: string;
    signal: AbortSignal;
  }): Promise<{
    directory: string;
    run(
      args: readonly string[],
      options: {
        environment: Readonly<Record<string, string>>;
        maxOutputBytes: number;
        signal: AbortSignal;
      },
    ): Promise<Uint8Array>;
    /** Kill all children and remove the complete private directory, including on failure. */
    dispose(): Promise<void>;
  }>;
}

export interface SelectedGitRead {
  url: string;
  projectId: string;
  /** Server-side authority must reload ownership, selection and revocation epoch.
   * Called before credentials/network and before returning bytes. Never a body boolean.
   */
  assertAuthorized(): Promise<void>;
  /** Resolve only through the reviewed connection credential service. */
  token(): Promise<string>;
  signal?: AbortSignal;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

export async function readSelectedOverleaf(
  request: SelectedGitRead,
  host: IsolatedGitHost,
): Promise<OverleafObservation> {
  const projectId = selectedProject(request.url, request.projectId);
  const signal = AbortSignal.any([
    AbortSignal.timeout(OVERLEAF_LIMITS.deadlineMs),
    ...(request.signal ? [request.signal] : []),
  ]);
  // Authority/credential ports do not own the resource host's process deadline.
  // Bound their result even if the implementation never settles on cancellation.
  const interruptible = async <T>(work: () => Promise<T>): Promise<T> => {
    if (signal.aborted) throw new OverleafFailure('cancelled');
    let abort: (() => void) | undefined;
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(new OverleafFailure('cancelled'));
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      const result = await Promise.race([work(), stopped]);
      if (signal.aborted) throw new OverleafFailure('cancelled');
      return result;
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
    }
  };
  const check = async () => {
    if (signal.aborted) throw new OverleafFailure('cancelled');
    await interruptible(() => request.assertAuthorized());
    if (signal.aborted) throw new OverleafFailure('cancelled');
  };
  let session: Awaited<ReturnType<IsolatedGitHost['open']>> | undefined;
  try {
    await check();
    const addresses = await host.resolveCloudIpv4(signal);
    if (
      addresses.length === 0 ||
      addresses.length > 16 ||
      addresses.some((a) => !publicIpv4(a))
    ) {
      throw new OverleafFailure('unsafe_source');
    }
    session = await host.open({
      deadlineMs: OVERLEAF_LIMITS.deadlineMs,
      diskBytes: OVERLEAF_LIMITS.sandboxBytes,
      address: addresses[0]!,
      signal,
    });
    if (!isAbsolute(session.directory))
      throw new OverleafFailure('unsafe_source');
    // Directory is newly created by the trusted host, never a selected repository.
    const environment: Record<string, string> = {
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ATTR_NOSYSTEM: '1',
      GIT_LFS_SKIP_SMUDGE: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_ALLOW_PROTOCOL: 'https',
      GIT_PROTOCOL_FROM_USER: '0',
    };
    const config = [
      'core.hooksPath=/dev/null',
      'core.attributesFile=/dev/null',
      'core.fsmonitor=false',
      'credential.helper=',
      'credential.interactive=false',
      'credential.username=git',
      'http.followRedirects=false',
      'http.sslVerify=true',
      'http.proxy=',
      `http.curloptResolve=git.overleaf.com:443:${addresses[0]!}`,
      'protocol.allow=never',
      'protocol.https.allow=always',
      'fetch.recurseSubmodules=false',
      'submodule.recurse=false',
      'gc.auto=0',
      'maintenance.auto=false',
      'fetch.writeCommitGraph=false',
      'transfer.fsckObjects=true',
      'fetch.fsckObjects=true',
    ];
    const run = async (args: string[], maxOutputBytes: number) => {
      await check();
      const output = await session!.run(
        [...config.flatMap((value) => ['-c', value]), ...args],
        { environment, maxOutputBytes, signal },
      );
      if (output.byteLength > maxOutputBytes)
        throw new OverleafFailure('limit_exceeded');
      await check();
      return output;
    };
    await run(['init', '--bare', '--template=', session.directory], 4096);
    await check();
    const token = await interruptible(() => request.token());
    if (!token || token.length > 4096 || /[\r\n\0]/.test(token)) {
      throw new OverleafFailure('reconnect_required');
    }
    // Header travels through the process environment, never argv, URL or repository config.
    environment.GIT_CONFIG_COUNT = '1';
    environment.GIT_CONFIG_KEY_0 = 'http.https://git.overleaf.com/.extraHeader';
    environment.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${Buffer.from(`git:${token}`).toString('base64')}`;
    try {
      await run(
        [
          '--git-dir',
          session.directory,
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          '--depth=1',
          '--no-write-fetch-head',
          request.url,
          // Overleaf now uses main; older projects may still use master.
          // Fetch only the remote default, into our fixed private local ref.
          '+HEAD:refs/rai/selected',
        ],
        4096,
      );
    } finally {
      delete environment.GIT_CONFIG_COUNT;
      delete environment.GIT_CONFIG_KEY_0;
      delete environment.GIT_CONFIG_VALUE_0;
    }
    const revision = decoder
      .decode(
        await run(
          [
            '--git-dir',
            session.directory,
            'rev-parse',
            '--verify',
            'refs/rai/selected^{commit}',
          ],
          128,
        ),
      )
      .trim();
    if (!/^[a-f0-9]{40}$/.test(revision))
      throw new OverleafFailure('unsafe_source');
    const tree = decoder.decode(
      await run(
        ['--git-dir', session.directory, 'ls-tree', '-r', '-z', '-l', revision],
        OVERLEAF_LIMITS.treeBytes,
      ),
    );
    const entries = tree.split('\0');
    if (entries.pop() !== '' || entries.length > OVERLEAF_LIMITS.files) {
      throw new OverleafFailure('limit_exceeded');
    }
    let total = 0;
    const files = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const match =
        /^(100644|100755) blob ([a-f0-9]{40}) +([0-9]+)\t(.+)$/.exec(entry);
      // Reject symlinks/submodules/invalid paths even when they have a skipped extension.
      if (!match || !safePath(match[4]!))
        throw new OverleafFailure('unsafe_source');
      const oid = match[2]!;
      const sizeText = match[3]!;
      const path = match[4]!;
      if (seen.has(path.toLowerCase()))
        throw new OverleafFailure('unsafe_source');
      seen.add(path.toLowerCase());
      if (!permittedText(path)) continue;
      const size = Number(sizeText);
      total += size;
      if (
        !Number.isSafeInteger(size) ||
        size > OVERLEAF_LIMITS.fileBytes ||
        total > OVERLEAF_LIMITS.contentBytes
      ) {
        throw new OverleafFailure('limit_exceeded');
      }
      const bytes = await run(
        ['--git-dir', session.directory, 'cat-file', 'blob', oid],
        size,
      );
      if (bytes.byteLength !== size) throw new OverleafFailure('unsafe_source');
      files.push(observedFile(path, bytes));
    }
    await check();
    return {
      provenance: 'overleaf_git',
      sourceId: projectId,
      revision,
      observedAt: new Date().toISOString(),
      files,
    };
  } catch (error) {
    if (error instanceof OverleafFailure) throw error;
    if (signal.aborted) throw new OverleafFailure('cancelled');
    // Raw Git errors may contain remote bodies or secrets. Never return a cause.
    throw new OverleafFailure('unavailable');
  } finally {
    if (session) {
      try {
        await session.dispose();
      } catch {
        throw new OverleafFailure('unavailable');
      }
    }
  }
}
