import {
  mkdtempSync,
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  cpSync,
  symlinkSync,
  readdirSync,
} from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';

const script = resolve('scripts/prepare-publication.mjs');
const parent = resolve('output/publication');
const run = (selectedScript: string, args: string[], cwd = process.cwd()) =>
  spawnSync(process.execPath, [selectedScript, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  });
const output = () => {
  mkdirSync(parent, { recursive: true });
  return mkdtempSync(resolve(parent, 'test-'));
};
const readReady = (out: string) =>
  JSON.parse(readFileSync(resolve(out, 'readiness.json'), 'utf8'));
const packageWith = (evidence: unknown, args: string[] = []) => {
  const out = output();
  const receipt = resolve(out, 'private-test-evidence.json');
  writeFileSync(receipt, JSON.stringify(evidence));
  const result = run(script, [
    '--out=' + out,
    '--evidence=' + receipt,
    '--for-submission',
    ...args,
  ]);
  expect([0, 2], result.stderr).toContain(result.status);
  return { result, readiness: readReady(out), out };
};
let matchedEvidence: ReturnType<typeof readReady>;
beforeAll(() => {
  const sample = JSON.parse(
    readFileSync('docs/publication/release-evidence.example.json', 'utf8'),
  );
  const demoRecordingUrl = 'https://example.invalid/synthetic-recording';
  const { readiness } = packageWith({ demoRecordingUrl });
  matchedEvidence = {
    ...sample,
    candidate: readiness.candidate,
    deployment: {
      runtimeCommit: readiness.expectedRuntimeCommit,
      deploymentId: 'synthetic-deployment-1',
      imageDigest: 'sha256:' + 'd'.repeat(64),
      origin: readiness.origin,
      issuer: readiness.issuer,
      clientId: readiness.clientId,
    },
    demoRecordingUrl,
    plus: {
      plan: 'Plus',
      freshAccount: true,
      installationRoute: 'custom-mcp',
      completedReview: true,
      downloadSha256: 'b'.repeat(64),
    },
    gates: Object.fromEntries(
      Object.keys(sample.gates).map((name) => [
        name,
        {
          status: 'passed',
          evidence: 'Synthetic test receipt; no real account used.',
        },
      ]),
    ),
  };
});

const fixtureInputPaths = [
  'scripts/prepare-publication.mjs',
  'LICENSE',
  'plugins/rai-citation-review/plugin.json',
  'plugins/rai-citation-review/mcp.json',
  'plugins/rai-citation-review/assets',
  'plugins/rai-citation-review/skills/get-started',
  'plugins/rai-citation-review/skills/review-native-citations',
  'docs/publication/review-cases.json',
  'docs/publication/fixtures/main.tex',
  'docs/publication/fixtures/references.bib',
];
function fixtureGit(root: string, args: string[]) {
  const result = spawnSync(
    'git',
    [
      '-c',
      'core.hooksPath=' + resolve(root, '.no-hooks'),
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=RAi publication fixture',
      '-c',
      'user.email=publication-fixture@example.invalid',
      ...args,
    ],
    { cwd: root, encoding: 'utf8', timeout: 10_000, windowsHide: true },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}
function isolatedSource(omit?: string) {
  const root = resolve(output(), 'source');
  for (const path of fixtureInputPaths) {
    if (path === omit || (omit && path.startsWith(omit + '/'))) continue;
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(resolve(path), target, { recursive: true });
  }
  writeFileSync(
    resolve(root, '.gitignore'),
    '.env\n.env.*\n.ENV.*\n*.log\noutput/\n',
  );
  fixtureGit(root, ['init', '--quiet', '--initial-branch=fixture']);
  fixtureGit(root, ['config', 'core.autocrlf', 'false']);
  fixtureGit(root, ['add', '--all', '--', '.']);
  fixtureGit(root, [
    'commit',
    '--quiet',
    '-m',
    'Synthetic publication fixture',
  ]);
  return root;
}

it('produces identical plugin and fixture bytes from LF and CRLF checkouts of the same source', () => {
  const root = isolatedSource();
  const selectedScript = resolve(root, 'scripts/prepare-publication.mjs');
  const lf = resolve(root, 'output/publication/lf');
  expect(run(selectedScript, ['--out=' + lf], root).status).toBe(0);
  const convert = (directory: string) => {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, item.name);
      if (item.isDirectory()) convert(path);
      else if (/\.(?:md|svg|tex|bib)$/u.test(path) || item.name === 'LICENSE')
        writeFileSync(
          path,
          readFileSync(path, 'utf8').replace(/\r?\n/gu, '\r\n'),
        );
    }
  };
  convert(resolve(root, 'plugins'));
  convert(resolve(root, 'docs/publication/fixtures'));
  writeFileSync(
    resolve(root, 'LICENSE'),
    readFileSync(resolve(root, 'LICENSE'), 'utf8').replace(/\r?\n/gu, '\r\n'),
  );
  const crlf = resolve(root, 'output/publication/crlf');
  expect(run(selectedScript, ['--out=' + crlf], root).status).toBe(0);
  for (const path of [
    'rai-citation-review.zip',
    'package-manifest.json',
    'test-inputs/manuscript.zip',
    'test-inputs/manifest.json',
  ])
    expect(readFileSync(resolve(crlf, path))).toEqual(
      readFileSync(resolve(lf, path)),
    );
});

it('refuses a junction at an allowlisted package directory before copying outside files', () => {
  const relativeAssets = 'plugins/rai-citation-review/assets';
  const root = isolatedSource(relativeAssets);
  const outside = output();
  writeFileSync(resolve(outside, 'outside.txt'), 'Synthetic private marker');
  const assets = resolve(root, relativeAssets);
  mkdirSync(dirname(assets), { recursive: true });
  symlinkSync(
    outside,
    assets,
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const out = resolve(root, 'output/publication/rejected');
  const result = run(
    resolve(root, 'scripts/prepare-publication.mjs'),
    ['--out=' + out],
    root,
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('PUBLICATION_SYMLINK_REFUSED');
  expect(existsSync(resolve(out, 'rai-citation-review.zip'))).toBe(false);
});

it.each([
  'plugins',
  'plugins/rai-citation-review',
  'plugins/rai-citation-review/skills',
  'docs',
  'docs/publication',
  'docs/publication/fixtures',
])(
  'refuses an intermediate package-input junction at %s before producing a public ZIP',
  (path) => {
    const root = isolatedSource(path);
    const outside = resolve(output(), 'outside');
    mkdirSync(outside);
    for (const input of fixtureInputPaths.filter((item) =>
      item.startsWith(path + '/'),
    )) {
      const target = resolve(outside, input.slice(path.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      cpSync(resolve(input), target, { recursive: true });
    }
    const link = resolve(root, path);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(
      outside,
      link,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const out = resolve(root, 'output/publication/rejected');
    const result = run(
      resolve(root, 'scripts/prepare-publication.mjs'),
      ['--out=' + out],
      root,
    );
    expect(result.status, result.stdout).not.toBe(0);
    expect(result.stderr).toContain('PUBLICATION_SYMLINK_REFUSED');
    expect(existsSync(resolve(out, 'rai-citation-review.zip'))).toBe(false);
  },
);

it.each([
  'plugins/rai-citation-review/assets/.env.local',
  'plugins/rai-citation-review/assets/.ENV.production',
  'plugins/rai-citation-review/skills/review-native-citations/.env.Staging',
])(
  'refuses ignored dotenv variant %s without publishing its synthetic sentinel',
  (path) => {
    const root = isolatedSource();
    const sentinel = 'SYNTHETIC_PRIVATE_ENVIRONMENT_SENTINEL_ONLY';
    writeFileSync(resolve(root, path), 'PRIVATE_TEST_VALUE=' + sentinel + '\n');
    expect(fixtureGit(root, ['status', '--porcelain'])).toBe('');
    const out = resolve(root, 'output/publication/rejected');
    const result = run(
      resolve(root, 'scripts/prepare-publication.mjs'),
      ['--out=' + out],
      root,
    );
    const zip = resolve(out, 'rai-citation-review.zip');
    const leakedSentinel =
      existsSync(zip) && readFileSync(zip).includes(Buffer.from(sentinel));
    expect(
      result.status,
      'synthetic sentinel present in public ZIP: ' + leakedSentinel,
    ).not.toBe(0);
    expect(result.stderr).toContain('PRIVATE_MATERIAL_IN_PUBLIC_PACKAGE');
    expect(existsSync(zip)).toBe(false);
  },
);

it.each([
  ['assets/debug.log', 'ignored'],
  ['assets/unreviewed.txt', 'untracked'],
  ['assets/staged.txt', 'staged'],
])(
  'refuses non-HEAD input %s without publishing its synthetic sentinel',
  (path, state) => {
    const root = isolatedSource();
    const sentinel = 'SYNTHETIC_UNREVIEWED_PLAINTEXT_SENTINEL_ONLY';
    const target = 'plugins/rai-citation-review/' + path;
    writeFileSync(
      resolve(root, target),
      'PRIVATE_TEST_VALUE=' + sentinel + '\n',
    );
    if (state === 'staged') fixtureGit(root, ['add', '--', target]);
    const status = fixtureGit(root, ['status', '--porcelain']);
    if (state === 'ignored') expect(status).toBe('');
    else expect(status).toContain(target);
    const out = resolve(root, 'output/publication/rejected');
    const result = run(
      resolve(root, 'scripts/prepare-publication.mjs'),
      ['--out=' + out],
      root,
    );
    const zip = resolve(out, 'rai-citation-review.zip');
    const leakedSentinel =
      existsSync(zip) && readFileSync(zip).includes(Buffer.from(sentinel));
    expect(
      result.status,
      'synthetic sentinel present in public ZIP: ' + leakedSentinel,
    ).not.toBe(0);
    expect(result.stderr).toContain('PUBLICATION_INPUT_NOT_TRACKED');
    expect(existsSync(zip)).toBe(false);
  },
);

it.each(['.GiT', 'NODE_MODULES', '.TOOLS'])(
  'refuses private directory case variant %s before collecting files',
  (name) => {
    const root = isolatedSource();
    const directory = resolve(root, 'plugins/rai-citation-review/assets', name);
    mkdirSync(directory);
    writeFileSync(
      resolve(directory, 'synthetic.txt'),
      'Synthetic private marker',
    );
    const out = resolve(root, 'output/publication/rejected');
    const result = run(
      resolve(root, 'scripts/prepare-publication.mjs'),
      ['--out=' + out],
      root,
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('PRIVATE_MATERIAL_IN_PUBLIC_PACKAGE');
    expect(existsSync(resolve(out, 'rai-citation-review.zip'))).toBe(false);
  },
);

it('reads an explicit private evidence file without packaging it or requiring it in HEAD', () => {
  const root = isolatedSource();
  const receipt = resolve(output(), 'private-evidence.json');
  const sentinel = 'SYNTHETIC_PRIVATE_EVIDENCE_SENTINEL_ONLY';
  writeFileSync(receipt, JSON.stringify({ privateTestMarker: sentinel }));
  const out = resolve(root, 'output/publication/valid');
  const result = run(
    resolve(root, 'scripts/prepare-publication.mjs'),
    ['--out=' + out, '--evidence=' + receipt],
    root,
  );
  expect(result.status, result.stderr).toBe(0);
  expect(readReady(out).dirty).toBe(false);
  expect(
    readFileSync(resolve(out, 'rai-citation-review.zip')).includes(
      Buffer.from(sentinel),
    ),
  ).toBe(false);
});

it('accepts an authorized root alias without refusing unrelated ancestors outside that root', () => {
  const root = isolatedSource();
  const alias = resolve(output(), 'alias');
  symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const out = resolve(root, 'output/publication/valid');
  const result = run(
    resolve(alias, 'scripts/prepare-publication.mjs'),
    ['--out=' + out],
    root,
  );
  expect(result.status, result.stderr).toBe(0);
  expect(existsSync(resolve(out, 'rai-citation-review.zip'))).toBe(true);
});

it('packages only public native workflow files and refuses to pass submission without live evidence', async () => {
  const out = output();
  const result = spawnSync(
    process.execPath,
    ['scripts/prepare-publication.mjs', '--out=' + out, '--for-submission'],
    { encoding: 'utf8' },
  );
  expect(result.status, result.stderr).toBe(2);
  const files = await readProjectArchive(
    readFileSync(resolve(out, 'rai-citation-review.zip')),
    new AbortController().signal,
  );
  expect(files.some((f) => f.path === 'skills/get-started/SKILL.md')).toBe(
    true,
  );
  expect(
    files.some((f) => f.path === 'skills/review-native-citations/SKILL.md'),
  ).toBe(true);
  expect(files.some((f) => f.path.startsWith('skills/review-citations/'))).toBe(
    false,
  );
  expect(
    files.some((f) => /\.env|node_modules|\.tools|credentials/u.test(f.path)),
  ).toBe(false);
  const mcp = JSON.parse(
    Buffer.from(files.find((f) => f.path === 'mcp.json')!.bytes).toString(),
  );
  expect(mcp.mcpServers.rai.extensions['com.openai'].auth.client).toEqual({
    mode: 'provided',
    clientId: 'tpc_apwajPFcdV16frGxPbGt36',
    tokenEndpointAuthMethod: 'none',
  });
  expect(mcp.mcpServers.rai.headers).toBeUndefined();
  for (const file of files.filter((f) => f.path.endsWith('/SKILL.md'))) {
    const name = Buffer.from(file.bytes)
      .toString()
      .match(/^name: (.+)$/mu)?.[1];
    expect(name).toBe(basename(dirname(file.path)));
  }
  const readiness = JSON.parse(
    readFileSync(resolve(out, 'readiness.json'), 'utf8'),
  );
  expect(readiness.readyForSubmission).toBe(false);
  expect(readiness.blockers).toContain('freshPlusReview');
  expect(readiness.blockers).toContain('reviewerLogin');
  expect(readiness.blockers).not.toContain('freshDirectoryInstallOnPlus');
  expect(readiness.postPublicationChecks).toContain(
    'freshDirectoryInstallOnPlus',
  );
  expect(existsSync(resolve(out, 'test-inputs/manuscript.zip'))).toBe(true);
  const again = spawnSync(
    process.execPath,
    ['scripts/prepare-publication.mjs', '--out=' + out],
    { encoding: 'utf8' },
  );
  expect(again.status, again.stderr).toBe(0);
});

it('credits matching deployed evidence without sharing private gate receipts', () => {
  const privateMarker = 'SYNTHETIC_PRIVATE_GATE_RECEIPT_7d1a630e29f54cae';
  const evidence = structuredClone(matchedEvidence);
  for (const name of Object.keys(evidence.gates))
    evidence.gates[name].evidence = privateMarker;
  const { readiness, result, out } = packageWith(evidence);
  expect(readiness.bindingProblems).toEqual([]);
  expect(readiness.gates.freshPlusReview.status).toBe('passed');
  expect(readiness.gates.freshDirectoryInstallOnPlus.status).toBe('pending');
  expect(readiness.runtimeCommit).toBe(readiness.sourceCommit);
  expect(readiness.deploymentId).toBe('synthetic-deployment-1');
  expect(readiness.readyForSubmission).toBe(!readiness.dirty);
  expect(result.status).toBe(readiness.dirty ? 2 : 0);
  expect(
    readFileSync(resolve(out, 'private-test-evidence.json'), 'utf8'),
  ).toContain(privateMarker);
  expect(result.stdout).not.toContain(privateMarker);
  expect(result.stderr).not.toContain(privateMarker);
  // The explicitly supplied private input is not a generated, shareable artifact.
  for (const path of [
    'rai-citation-review.zip',
    'package-manifest.json',
    'test-inputs/manuscript.zip',
    'test-inputs/manifest.json',
    'review-cases.json',
    'readiness.json',
  ])
    expect
      .soft(
        readFileSync(resolve(out, path)).includes(Buffer.from(privateMarker)),
        'private gate receipt copied into ' + path,
      )
      .toBe(false);
  for (const name of Object.keys(readiness.gates))
    expect.soft(readiness.gates[name]).toEqual({
      status: readiness.gates[name].status,
    });
});

it.each([
  ['sourceCommit', '0'.repeat(40)],
  ['expectedRuntimeCommit', '0'.repeat(40)],
  ['origin', 'https://other.example'],
  ['issuer', 'https://other.example/'],
  ['clientId', 'other-client'],
  ['packageSha256', '0'.repeat(64)],
])('does not reuse evidence from a different candidate %s', (name, value) => {
  const evidence = structuredClone(matchedEvidence);
  evidence.candidate[name] = value;
  const { readiness, result } = packageWith(evidence);
  expect(result.status).toBe(2);
  expect(readiness.bindingProblems).toContain('candidate.' + name);
  expect(readiness.gates.freshPlusReview.status).toBe('pending');
  expect(readiness.blockers).toContain(
    'matchingCandidateAndDeploymentEvidence',
  );
});

it.each([
  '--origin=https://other.example',
  '--issuer=https://other.example',
  '--client-id=other-client',
])('invalidates a saved receipt when the actual package changes: %s', (arg) => {
  const originChanged = arg.startsWith('--origin=');
  const args = originChanged
    ? [
        arg,
        '--issuer=' + matchedEvidence.candidate.issuer,
        '--client-id=' + matchedEvidence.candidate.clientId,
      ]
    : [arg];
  const { readiness, result } = packageWith(matchedEvidence, args);
  expect(result.status).toBe(2);
  expect(readiness.bindingProblems).toContain('candidate.packageSha256');
  if (originChanged)
    expect(readiness.bindingProblems).toContain('candidate.origin');
  expect(readiness.gates.freshPlusReview.status).toBe('pending');
});

it('keeps the observed older staging runtime separate from the publication candidate', () => {
  const evidence = structuredClone(matchedEvidence);
  evidence.candidate.expectedRuntimeCommit = evidence.deployment.runtimeCommit =
    '4e22c2f9b823b1fda9b379d2e1740846bde0fe80';
  const { readiness, result } = packageWith(evidence);
  expect(result.status).toBe(2);
  expect(readiness.bindingProblems).toContain('deployment.runtimeCommit');
  expect(readiness.gates.freshPlusReview.status).toBe('pending');
  expect(readiness.runtimeCommit).toBeNull();
});

it.each([
  'runtimeCommit',
  'deploymentId',
  'imageDigest',
  'origin',
  'issuer',
  'clientId',
])('requires the deployed candidate receipt field %s', (name) => {
  const evidence = structuredClone(matchedEvidence);
  delete evidence.deployment[name];
  const { readiness } = packageWith(evidence);
  expect(readiness.bindingProblems).toContain('deployment.' + name);
  expect(readiness.gates.nativeReviewCases.status).toBe('pending');
});

it.each([
  ['plan', 'Pro'],
  ['completedReview', false],
])(
  'does not credit a directory installation as a completed Plus review when %s differs',
  (name, value) => {
    const evidence = structuredClone(matchedEvidence);
    evidence.plus[name] = value;
    evidence.plus.installationRoute = 'public-directory';
    evidence.plus.publishedPluginUrl =
      'https://chatgpt.com/plugins/test-fixture';
    const { readiness } = packageWith(evidence);
    expect(readiness.gates.freshPlusReview.status).toBe('pending');
    expect(readiness.gates.freshDirectoryInstallOnPlus.status).toBe('pending');
  },
);

it('requires an actual ChatGPT installation route for Plus acceptance', () => {
  const evidence = structuredClone(matchedEvidence);
  evidence.plus.installationRoute = 'api';
  const { readiness } = packageWith(evidence);
  expect(readiness.gates.freshPlusReview.status).toBe('pending');
});

it('rejects a non-conformant packaged skill before writing any artifacts', () => {
  const root = isolatedSource();
  const path = resolve(
    root,
    'plugins/rai-citation-review/skills/get-started/SKILL.md',
  );
  writeFileSync(
    path,
    readFileSync(path, 'utf8').replace('name: get-started', 'name: mismatch'),
  );
  const out = resolve(root, 'output/publication/rejected');
  const result = run(
    resolve(root, 'scripts/prepare-publication.mjs'),
    ['--out=' + out],
    root,
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('INVALID_PUBLICATION_SKILL_NAME');
  expect(existsSync(out)).toBe(false);
});

it('rejects cross-drive Windows output paths without a filesystem write', () => {
  const probe = `import { win32 } from 'node:path';
    const { isContainedChild } = await import(${JSON.stringify(pathToFileURL(script).href)});
    console.log(JSON.stringify([
      isContainedChild('C:/repo/output/publication', 'D:/unrelated', win32),
      isContainedChild('C:/repo/output/publication', 'C:/repo/output/publication/release', win32),
      isContainedChild('C:/Repo/Output/Publication', 'c:/repo/output/publication/release', win32),
      isContainedChild('C:/repo/output/publication', 'C:/repo/output/publication-foreign/release', win32),
      isContainedChild('C:/repo/output/publication', 'C:/repo/output/publication/../foreign', win32)
    ]));`;
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', probe],
    { encoding: 'utf8' },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual([false, true, true, false, false]);
});

it.each(['output', 'output/publication/link'])(
  'refuses an output junction/symlink ancestor at %s before creating artifacts',
  (path) => {
    const root = isolatedSource();
    const outside = resolve(output(), 'outside');
    mkdirSync(outside, { recursive: true });
    const link = resolve(root, path);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(
      outside,
      link,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const out = resolve(
      root,
      path === 'output' ? 'output/publication/rejected' : path + '/rejected',
    );
    const result = run(
      resolve(root, 'scripts/prepare-publication.mjs'),
      ['--out=' + out],
      root,
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('PUBLICATION_OUTPUT_LINK_REFUSED');
    expect(existsSync(resolve(outside, 'rejected'))).toBe(false);
    expect(existsSync(resolve(outside, 'publication'))).toBe(false);
  },
);

it.each([
  { missing: 'issuer and client', oauthArgs: [] },
  {
    missing: 'client',
    oauthArgs: ['--issuer=https://release-identity.example.invalid'],
  },
  { missing: 'issuer', oauthArgs: ['--client-id=reviewed-release-client'] },
])(
  'rejects a custom publication origin without explicit $missing settings',
  ({ oauthArgs }) => {
    const out = output();
    const result = run(script, [
      '--out=' + out,
      '--origin=https://release.example.invalid',
      ...oauthArgs,
    ]);
    expect(result.status, result.stderr).not.toBe(0);
    expect(result.stderr).toContain(
      'PUBLICATION_ORIGIN_REQUIRES_EXPLICIT_OAUTH',
    );
    expect(readdirSync(out)).toEqual([]);
  },
);

it('packages a custom publication origin with its explicit issuer and client', async () => {
  const out = output();
  const result = run(script, [
    '--out=' + out,
    '--origin=https://release.example.invalid',
    '--issuer=https://release-identity.example.invalid/',
    '--client-id=reviewed-release-client',
  ]);
  expect(result.status, result.stderr).toBe(0);
  const files = await readProjectArchive(
    readFileSync(resolve(out, 'rai-citation-review.zip')),
    new AbortController().signal,
  );
  const mcp = JSON.parse(
    Buffer.from(
      files.find((file) => file.path === 'mcp.json')!.bytes,
    ).toString(),
  );
  expect(mcp.mcpServers.rai.url).toBe('https://release.example.invalid/mcp');
  expect(mcp.mcpServers.rai.extensions['com.openai'].auth).toMatchObject({
    authorizationUrl: 'https://release-identity.example.invalid/authorize',
    tokenUrl: 'https://release-identity.example.invalid/oauth/token',
    client: {
      clientId: 'reviewed-release-client',
      tokenEndpointAuthMethod: 'none',
    },
  });
  const manifest = JSON.parse(
    Buffer.from(
      files.find((file) => file.path === 'plugin.json')!.bytes,
    ).toString(),
  );
  expect(manifest.homepage).toBe('https://release.example.invalid/about');
  expect(manifest.extensions['com.openai'].interface).toMatchObject({
    websiteURL: 'https://release.example.invalid/about',
    supportURL: 'https://release.example.invalid/support',
    privacyPolicyURL: 'https://release.example.invalid/privacy',
    termsOfServiceURL: 'https://release.example.invalid/terms',
  });
  expect(readReady(out)).toMatchObject({
    origin: 'https://release.example.invalid',
    issuer: 'https://release-identity.example.invalid/',
    clientId: 'reviewed-release-client',
  });
});

it('keeps the canonical staging origin compatible with its reviewed default OAuth settings', () => {
  const out = output();
  const result = run(script, [
    '--out=' + out,
    '--origin=https://web-production-95553.up.railway.app:443/',
  ]);
  expect(result.status, result.stderr).toBe(0);
  expect(readReady(out)).toMatchObject({
    origin: 'https://web-production-95553.up.railway.app',
    clientId: 'tpc_apwajPFcdV16frGxPbGt36',
  });
});

it('rejects insecure origins and output paths outside the publication artifact directory', () => {
  for (const arg of [
    '--origin=http://example.com',
    '--origin=https://user:password@example.com',
    '--out=src',
  ]) {
    const result = spawnSync(
      process.execPath,
      ['scripts/prepare-publication.mjs', arg],
      { encoding: 'utf8' },
    );
    expect(result.status).not.toBe(0);
  }
});
