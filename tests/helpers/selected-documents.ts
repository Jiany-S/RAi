import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

/** Fresh synthetic cluster, never an environment-supplied or existing user database. */
export async function syntheticDocumentPostgres(): Promise<{
  uri: string;
  stop(): Promise<void>;
}> {
  const bin = 'C:/Program Files/PostgreSQL/18/bin';
  if (process.platform !== 'win32' || !existsSync(join(bin, 'initdb.exe'))) {
    const container = await new PostgreSqlContainer(
      'postgres:17-alpine',
    ).start();
    return {
      uri: container.getConnectionUri(),
      stop: () => container.stop().then(() => {}),
    };
  }
  const directory = await mkdtemp(
    join(tmpdir(), 'rai-selected-documents-synthetic-'),
  );
  const removeSyntheticDirectory = async () => {
    const target = await realpath(resolve(directory));
    const expectedParent = await realpath(resolve(tmpdir()));
    if (
      dirname(target) !== expectedParent ||
      !basename(target).startsWith('rai-selected-documents-synthetic-') ||
      (await lstat(resolve(directory))).isSymbolicLink()
    )
      throw new Error('SYNTHETIC_CLUSTER_CLEANUP_PATH');
    await rm(target, { recursive: true, force: true });
  };
  const execute = promisify(execFile);
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('SYNTHETIC_CLUSTER_PORT');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  let started = false;
  try {
    await execute(
      join(bin, 'initdb.exe'),
      [
        '-D',
        directory,
        '-U',
        'rai_synthetic',
        '-A',
        'trust',
        '--locale=C',
        '--encoding=UTF8',
      ],
      { windowsHide: true, timeout: 30000 },
    );
    await execute(
      join(bin, 'pg_ctl.exe'),
      [
        '-D',
        directory,
        '-l',
        join(directory, 'server.log'),
        '-o',
        `-p ${port} -h 127.0.0.1`,
        '-w',
        'start',
      ],
      { windowsHide: true, timeout: 30000 },
    );
    started = true;
    return {
      uri: `postgresql://rai_synthetic:synthetic-unused@127.0.0.1:${port}/postgres`,
      async stop() {
        await execute(
          join(bin, 'pg_ctl.exe'),
          ['-D', directory, '-m', 'fast', '-w', 'stop'],
          { windowsHide: true, timeout: 15000 },
        );
        await removeSyntheticDirectory();
      },
    };
  } catch (error) {
    if (started)
      await execute(
        join(bin, 'pg_ctl.exe'),
        ['-D', directory, '-m', 'fast', '-w', 'stop'],
        { windowsHide: true, timeout: 15000 },
      ).catch(() => {});
    await removeSyntheticDirectory();
    throw error;
  }
}
