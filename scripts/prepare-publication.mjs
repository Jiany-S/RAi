import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  lstatSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import {
  resolve,
  relative,
  dirname,
  sep,
  isAbsolute,
  basename,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

export function isContainedChild(
  base,
  target,
  paths = { relative, sep, isAbsolute },
) {
  const child = paths.relative(base, target);
  return (
    child !== '' &&
    child !== '..' &&
    !child.startsWith('..' + paths.sep) &&
    !paths.isAbsolute(child)
  );
}

// Refuse junction/symlink ancestors before mkdir or write can follow them.
function assertNoOutputLinks(target) {
  for (let path = target; ; path = dirname(path)) {
    let entry;
    try {
      entry = lstatSync(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (entry?.isSymbolicLink())
      throw new Error('PUBLICATION_OUTPUT_LINK_REFUSED');
    if (path === dirname(path)) break;
  }
}

export function preparePublication(argv = process.argv.slice(2)) {
  // The invoked checkout is the authority boundary. Aliases above that root may
  // be legitimate; links inside it must not redirect package inputs elsewhere.
  const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
  const git = (args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  if (
    relative(root, realpathSync(git(['rev-parse', '--show-toplevel']).trim()))
  )
    throw new Error('PUBLICATION_INPUT_ROOT_MUST_BE_GIT_ROOT');
  const commit = git(['rev-parse', 'HEAD']).trim();
  const sourcePathKey = (path) =>
    process.platform === 'win32' ? path.toLowerCase() : path;
  // An ignored file does not make `git status` dirty. Only regular files in
  // this exact HEAD may enter the public package, even for local previews.
  const trackedFiles = new Set(
    git(['ls-tree', '-rz', '--full-tree', commit])
      .split('\0')
      .flatMap((entry) => {
        const match = /^100(?:644|755) blob [a-f0-9]+\t([\s\S]+)$/u.exec(entry);
        return match ? [sourcePathKey(match[1])] : [];
      }),
  );
  const plugin = resolve(root, 'plugins/rai-citation-review');
  const hash = (data) => createHash('sha256').update(data).digest('hex');
  const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
  const publicInput = (path, directory = false) => {
    const target = resolve(root, path);
    if (!isContainedChild(root, target))
      throw new Error('PUBLICATION_INPUT_OUTSIDE_ROOT');
    let ancestor = root;
    for (const part of relative(root, target).split(sep)) {
      ancestor = resolve(ancestor, part);
      if (lstatSync(ancestor).isSymbolicLink())
        throw new Error('PUBLICATION_SYMLINK_REFUSED');
    }
    const canonical = realpathSync(target);
    if (!isContainedChild(root, canonical))
      throw new Error('PUBLICATION_INPUT_OUTSIDE_ROOT');
    const entry = lstatSync(canonical);
    if (directory ? !entry.isDirectory() : !entry.isFile())
      throw new Error('UNSUPPORTED_PUBLICATION_FILE');
    if (
      !directory &&
      !trackedFiles.has(
        sourcePathKey(relative(root, canonical).split(sep).join('/')),
      )
    )
      throw new Error('PUBLICATION_INPUT_NOT_TRACKED');
    return canonical;
  };
  const read = (path) => readFileSync(publicInput(path));
  const privatePackagePath = (path) =>
    /(?:^|\/)\.env(?:\.[^/]*)?(?:\/|$)/iu.test(path) ||
    /\.(?:env|pem|key)$/iu.test(path) ||
    /(?:^|\/)(?:\.git|node_modules|\.tools)(?:\/|$)/iu.test(path);
  // Git may use CRLF on Windows. Normalize known public text so the same
  // reviewed commit has stable package bytes across platforms.
  const publicBytes = (path, bytes) =>
    /(?:^LICENSE$|\.(?:md|svg|tex|bib)$)/u.test(path)
      ? Buffer.from(
          new TextDecoder('utf-8', { fatal: true })
            .decode(bytes)
            .replace(/\r\n/gu, '\n'),
        )
      : bytes;
  const readFixture = (path) =>
    publicBytes(path, read('docs/publication/fixtures/' + path));
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)(?:=(.*))?$/u.exec(argument);
    if (
      !match ||
      ![
        'origin',
        'issuer',
        'client-id',
        'out',
        'for-submission',
        'evidence',
      ].includes(match[1]) ||
      args.has(match[1])
    )
      throw new Error('INVALID_PUBLICATION_ARGUMENT');
    if ((match[1] === 'for-submission') !== (match[2] === undefined))
      throw new Error('INVALID_PUBLICATION_ARGUMENT');
    args.set(match[1], match[2] ?? true);
  }
  const supplied = args.has('evidence')
    ? JSON.parse(readFileSync(resolve(root, args.get('evidence')), 'utf8'))
    : {};
  const httpsOrigin = (value) => {
    if (typeof value !== 'string')
      throw new Error('INVALID_PUBLICATION_ORIGIN');
    const u = new URL(value);
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !['', '/'].includes(u.pathname)
    )
      throw new Error('INVALID_PUBLICATION_ORIGIN');
    return u.origin;
  };
  const manifest = JSON.parse(read('plugins/rai-citation-review/plugin.json'));
  const mcp = JSON.parse(read('plugins/rai-citation-review/mcp.json'));
  const cases = JSON.parse(read('docs/publication/review-cases.json'));
  const configuredOrigin = httpsOrigin(new URL(mcp.mcpServers.rai.url).origin);
  const origin = httpsOrigin(args.get('origin') ?? configuredOrigin);
  if (
    origin !== configuredOrigin &&
    (!args.has('issuer') || !args.has('client-id'))
  )
    throw new Error('PUBLICATION_ORIGIN_REQUIRES_EXPLICIT_OAUTH');
  const issuer = httpsOrigin(
    args.get('issuer') ??
      new URL(mcp.mcpServers.rai.extensions['com.openai'].auth.authorizationUrl)
        .origin,
  );
  const clientId =
    args.get('client-id') ??
    mcp.mcpServers.rai.extensions['com.openai'].auth.client.clientId;
  if (
    typeof clientId !== 'string' ||
    !/^[A-Za-z0-9._-]{1,512}$/u.test(clientId)
  )
    throw new Error('INVALID_PUBLICATION_CLIENT');
  manifest.homepage = origin + '/about';
  const listing = manifest.extensions['com.openai'].interface;
  for (const [field, path] of Object.entries({
    websiteURL: '/about',
    supportURL: '/support',
    privacyPolicyURL: '/privacy',
    termsOfServiceURL: '/terms',
  }))
    listing[field] = origin + path;
  manifest.extensions['com.openai'].review.test_cases = cases;
  if (supplied.demoRecordingUrl) {
    const recording = new URL(supplied.demoRecordingUrl);
    if (
      recording.protocol !== 'https:' ||
      recording.username ||
      recording.password
    )
      throw new Error('INVALID_RECORDING_URL');
    manifest.extensions['com.openai'].review.demo_recording_url =
      recording.href;
  }
  mcp.mcpServers.rai.url = origin + '/mcp';
  const auth = mcp.mcpServers.rai.extensions['com.openai'].auth;
  auth.client.clientId = clientId;
  auth.authorizationUrl = issuer + '/authorize';
  auth.tokenUrl = issuer + '/oauth/token';
  if (cases.positive.length !== 5 || cases.negative.length !== 3)
    throw new Error('INVALID_REVIEW_CASE_COUNT');
  for (const [kind, values] of Object.entries(cases))
    for (const c of values) {
      if (
        typeof c.description !== 'string' ||
        !c.description ||
        typeof c.prompt !== 'string' ||
        !c.prompt ||
        typeof c.expected_behavior !== 'string' ||
        !c.expected_behavior ||
        (kind === 'positive' && !c.tools_triggered)
      )
        throw new Error('INVALID_REVIEW_CASE');
    }
  if (
    listing.displayName.length > 30 ||
    listing.shortDescription.length > 30 ||
    listing.longDescription.length > 4000
  )
    throw new Error('INVALID_LISTING_LENGTH');
  const forbiddenKeys = new Set([
    'clientSecret',
    'client_secret',
    'access_token',
    'refresh_token',
    'password',
    'test_credentials',
    'reviewer_instructions',
  ]);
  const checkSecrets = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (forbiddenKeys.has(key))
        throw new Error('PRIVATE_FIELD_IN_PUBLIC_PACKAGE');
      checkSecrets(item);
    }
  };
  checkSecrets(manifest);
  checkSecrets(mcp);
  if (
    auth.client.mode !== 'provided' ||
    auth.client.tokenEndpointAuthMethod !== 'none' ||
    mcp.mcpServers.rai.headers
  )
    throw new Error('INVALID_PUBLIC_OAUTH_PACKAGE');

  // A small stored ZIP writer: UTF-8 names, fixed 1980 timestamp and original bytes.
  // No shell/archive utility, recursive directory copy or secret-bearing root files.
  function zip(entries) {
    const local = [],
      central = [];
    let offset = 0;
    for (const [path, content] of entries) {
      if (
        !/^[A-Za-z0-9._/-]+$/u.test(path) ||
        path.startsWith('/') ||
        path.split('/').some((p) => p === '..' || p === '.' || !p)
      )
        throw new Error('UNSAFE_PUBLICATION_PATH');
      const name = Buffer.from(path),
        data = Buffer.from(content),
        crc = crc32(data);
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x800, 6);
      header.writeUInt16LE(33, 12);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(data.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(name.length, 26);
      const directory = Buffer.alloc(46);
      directory.writeUInt32LE(0x02014b50);
      directory.writeUInt16LE(20, 4);
      directory.writeUInt16LE(20, 6);
      directory.writeUInt16LE(0x800, 8);
      directory.writeUInt16LE(33, 14);
      directory.writeUInt32LE(crc, 16);
      directory.writeUInt32LE(data.length, 20);
      directory.writeUInt32LE(data.length, 24);
      directory.writeUInt16LE(name.length, 28);
      directory.writeUInt32LE(offset, 42);
      local.push(header, name, data);
      central.push(directory, name);
      offset += header.length + name.length + data.length;
    }
    const c = Buffer.concat(central),
      end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(c.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, c, end]);
  }
  const entries = [
    ['plugin.json', json(manifest)],
    ['mcp.json', json(mcp)],
  ];
  function collect(directory, prefix) {
    directory = publicInput(directory, true);
    for (const item of readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name, 'en'),
    )) {
      const path = prefix + '/' + item.name;
      if (privatePackagePath(path))
        throw new Error('PRIVATE_MATERIAL_IN_PUBLIC_PACKAGE');
      const file = publicInput(
        resolve(directory, item.name),
        item.isDirectory(),
      );
      if (item.isDirectory()) collect(file, path);
      else if (item.isFile()) {
        const bytes = readFileSync(file);
        if (item.name === 'SKILL.md') {
          const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(
            bytes.toString(),
          );
          const name = frontmatter?.[1].match(
            /^name:[\t ]*([a-z0-9]+(?:-[a-z0-9]+)*)[\t ]*$/mu,
          )?.[1];
          if (!name || name.length > 64 || name !== basename(directory))
            throw new Error('INVALID_PUBLICATION_SKILL_NAME');
        }
        entries.push([path, publicBytes(path, bytes)]);
      } else throw new Error('UNSUPPORTED_PUBLICATION_FILE');
    }
  }
  for (const path of [
    'assets',
    'skills/get-started',
    'skills/review-native-citations',
  ])
    collect(resolve(plugin, path), path);
  entries.push(['LICENSE', publicBytes('LICENSE', read('LICENSE'))]);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, bytes] of entries) {
    if (
      privatePackagePath(path) ||
      /-----BEGIN [^-]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}\./u.test(
        bytes.toString(),
      )
    )
      throw new Error('PRIVATE_MATERIAL_IN_PUBLIC_PACKAGE');
  }
  const archive = zip(entries);
  const sample = zip(
    ['main.tex', 'references.bib'].map((path) => [path, readFixture(path)]),
  );
  const dirty =
    execFileSync(
      'git',
      [
        '--no-optional-locks',
        'status',
        '--porcelain',
        '--untracked-files=normal',
      ],
      {
        cwd: root,
        encoding: 'utf8',
      },
    ).trim() !== '';
  const out = resolve(
    root,
    args.get('out') ??
      `output/publication/${commit.slice(0, 12)}-${hash(archive).slice(0, 10)}`,
  );
  const outputBase = resolve(root, 'output/publication');
  if (!isContainedChild(outputBase, out))
    throw new Error('PUBLICATION_OUTPUT_MUST_BE_A_CHILD_OF_OUTPUT_PUBLICATION');
  assertNoOutputLinks(out);
  const sourceManifest = entries.map(([path, bytes]) => ({
    path,
    byteLength: bytes.length,
    sha256: hash(bytes),
  }));
  const gateNames = [
    'freshPlusReview',
    'freshDirectoryInstallOnPlus',
    'nativeReviewCases',
    'mobileWorkflow',
    'reviewerLogin',
    'demoRecording',
    'publisherVerification',
    'domainVerification',
    'publicPolicyUrls',
    'retentionAndPolicyApproval',
    'finalCodeReview',
  ];
  const gates = Object.fromEntries(
    gateNames.map((name) => [name, { status: 'pending', evidence: null }]),
  );
  const candidate = {
    sourceCommit: commit,
    expectedRuntimeCommit: commit,
    origin,
    issuer: issuer + '/',
    clientId,
    packageSha256: hash(archive),
  };
  const bindingProblems = Object.keys(candidate)
    .filter((name) => supplied.candidate?.[name] !== candidate[name])
    .map((name) => 'candidate.' + name);
  const deployment = supplied.deployment;
  for (const [name, expected] of Object.entries({
    runtimeCommit: candidate.expectedRuntimeCommit,
    origin: candidate.origin,
    issuer: candidate.issuer,
    clientId: candidate.clientId,
  }))
    if (deployment?.[name] !== expected)
      bindingProblems.push('deployment.' + name);
  if (
    typeof deployment?.deploymentId !== 'string' ||
    !/^[A-Za-z0-9._:-]{1,200}$/u.test(deployment.deploymentId)
  )
    bindingProblems.push('deployment.deploymentId');
  if (!/^sha256:[a-f0-9]{64}$/u.test(deployment?.imageDigest ?? ''))
    bindingProblems.push('deployment.imageDigest');
  if (supplied.schema !== 'rai-publication-evidence@2')
    bindingProblems.push('schema');
  const bound = bindingProblems.length === 0;
  for (const name of gateNames) {
    const evidence = supplied.gates?.[name];
    if (
      bound &&
      evidence?.status === 'passed' &&
      typeof evidence.evidence === 'string' &&
      evidence.evidence.trim()
    )
      gates[name] = { status: 'passed', evidence: evidence.evidence };
  }
  // A local fixture/Pro connection cannot satisfy Plus or published-install acceptance.
  if (
    supplied.plus?.plan !== 'Plus' ||
    supplied.plus?.freshAccount !== true ||
    supplied.plus?.completedReview !== true ||
    !['custom-mcp', 'public-directory'].includes(
      supplied.plus?.installationRoute,
    ) ||
    !/^[a-f0-9]{64}$/u.test(supplied.plus?.downloadSha256 ?? '') ||
    !bound
  ) {
    gates.freshPlusReview = { status: 'pending', evidence: null };
  }
  if (
    gates.freshPlusReview.status !== 'passed' ||
    supplied.plus?.installationRoute !== 'public-directory' ||
    typeof supplied.plus?.publishedPluginUrl !== 'string' ||
    !/^https:\/\/(?:www\.)?chatgpt\.com\/(?:plugins|apps)\/[^\s?#]+$/u.test(
      supplied.plus.publishedPluginUrl,
    )
  )
    gates.freshDirectoryInstallOnPlus = { status: 'pending', evidence: null };
  // Normal directory installation is an AFTER-publication check, never a circular submission prerequisite.
  const blockers = Object.entries(gates)
    .filter(
      ([name, value]) =>
        name !== 'freshDirectoryInstallOnPlus' && value.status !== 'passed',
    )
    .map(([name]) => name);
  if (
    !manifest.extensions['com.openai'].review.demo_recording_url &&
    !blockers.includes('demoRecording')
  )
    blockers.push('demoRecording');
  if (dirty) blockers.push('cleanTrackedReleaseCommit');
  if (!bound) blockers.push('matchingCandidateAndDeploymentEvidence');
  const readiness = {
    schema: 'rai-publication-preparation@2',
    sourceCommit: commit,
    expectedRuntimeCommit: candidate.expectedRuntimeCommit,
    runtimeCommit: bound ? deployment.runtimeCommit : null,
    deploymentId: bound ? deployment.deploymentId : null,
    imageDigest: bound ? deployment.imageDigest : null,
    dirty,
    origin,
    issuer: candidate.issuer,
    clientId,
    packageSha256: hash(archive),
    candidate,
    bindingProblems,
    status: blockers.length
      ? 'prepared-awaiting-external-evidence'
      : 'ready-for-owner-submission',
    readyForSubmission: blockers.length === 0,
    postPublicationChecks: ['freshDirectoryInstallOnPlus'],
    // Detailed receipts may contain private reviewer links or account details.
    // Share evaluated statuses only; retain details in the supplied private file.
    gates: Object.fromEntries(
      Object.entries(gates).map(([name, { status }]) => [name, { status }]),
    ),
    blockers,
    schemaNote:
      'The documented OpenAI MCP auth extension is checked separately from the portable Agent Plugins schema, which currently omits this extension.',
  };
  mkdirSync(out, { recursive: true });
  assertNoOutputLinks(out);
  const save = (path, bytes) => {
    const target = resolve(out, path);
    if (!isContainedChild(out, target))
      throw new Error('UNSAFE_PUBLICATION_OUTPUT');
    assertNoOutputLinks(target);
    mkdirSync(dirname(target), { recursive: true });
    assertNoOutputLinks(target);
    if (existsSync(target)) {
      if (!readFileSync(target).equals(bytes))
        throw new Error('EXISTING_PUBLICATION_OUTPUT_DIFFERS');
    } else writeFileSync(target, bytes, { flag: 'wx' });
  };
  save('rai-citation-review.zip', archive);
  save('package-manifest.json', json(sourceManifest));
  save('test-inputs/manuscript.zip', sample);
  save(
    'test-inputs/manifest.json',
    json({
      source: 'original intentionally flawed test material',
      zipSha256: hash(sample),
      files: ['main.tex', 'references.bib'].map((path) => {
        const bytes = readFixture(path);
        return { path, sha256: hash(bytes), byteLength: bytes.length };
      }),
    }),
  );
  save('review-cases.json', json(cases));
  save('readiness.json', json(readiness));
  console.log(
    JSON.stringify(
      {
        output: out,
        sourceCommit: commit,
        packageSha256: hash(archive),
        files: entries.length,
        readiness: readiness.status,
        blockers,
      },
      null,
      2,
    ),
  );
  if (args.has('for-submission') && !readiness.readyForSubmission)
    process.exitCode = 2;
  return readiness;
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  preparePublication();
