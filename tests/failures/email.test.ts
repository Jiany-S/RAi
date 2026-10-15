import { expect, it, vi } from 'vitest';
import { parseEml } from '../../src/email/parse.js';
import { eml, emailHarness } from '../helpers/email.js';
import { context, profile } from '../helpers/platform.js';

it.each([
  eml('=?UTF-8?Q?Research=0D=0AX-Priority:_1?='),
  eml('=?UTF-8?B?UmVzZWFyY2gKTmV3IGhlYWRlcg==?='),
  eml('Research', 'first=0Dsecond').replace('8bit', 'quoted-printable'),
  eml('Research', Buffer.from('first\rsecond').toString('base64')).replace(
    '8bit',
    'base64',
  ),
])(
  'rejects encoded header newlines and decoded bare CR (%#)',
  async (input) => {
    await expect(
      parseEml(input, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  },
);
it.each([
  '',
  'not an email',
  eml().replace('Subject:', 'Bad Header:'),
  eml().replace('charset=utf-8', 'charset=koi8-r'),
  eml().replace('text/plain', 'text/html'),
  eml().replace('text/plain', 'application/octet-stream'),
  eml().replace('8bit', 'binary'),
  eml('Header\u0000'),
  eml('=?UTF-8?B?broken!?='),
  eml('=?UNKNOWN?Q?hello?='),
  eml('=?UTF-8?Q?bad=zz?='),
  eml('=?UTF-8?B?/w==?='),
  eml('x'.repeat(1000)),
  eml('Subject', ''),
  eml().replace('Content-Type:', 'Subject: duplicate\nContent-Type:'),
  eml('Subject', '\u0000 binary'),
  eml('Subject', '%%%%').replace('8bit', 'base64'),
  eml('Subject', '/w==').replace('8bit', 'base64'),
  eml('Subject', 'bad=zz').replace('8bit', 'quoted-printable'),
  eml('Subject', 'é'.repeat(128001)),
  eml('Subject', 'x'.repeat(100001)),
  eml().replace('researcher@example.invalid', 'invalid-address'),
  eml().replace('<synthetic-1@example.invalid>', 'malformed-id'),
  eml(
    'Subject',
    'text',
    'Content-Disposition: attachment; filename="secret.txt"',
  ),
  eml('Subject', 'text', 'Content-ID: <inline>'),
  eml('Subject', 'text', 'Date: not-a-date'),
  eml().replace('<synthetic-1@example.invalid>', 'synthetic-1@example.invalid'),
])(
  'rejects malformed, unsupported, binary or oversized EML case %# safely',
  async (input) => {
    await expect(
      parseEml(input, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  },
);
it.each(['missing-close', 'nested', 'attachment'] as const)(
  'rejects %s MIME structure',
  async (kind) => {
    const type =
      kind === 'nested'
        ? 'multipart/alternative; boundary=inner'
        : kind === 'attachment'
          ? 'application/pdf'
          : 'text/plain';
    const body = `--bound\nContent-Type: ${type}\n\ncontent\n${kind === 'missing-close' ? '' : '--bound--'}`;
    const input = eml('Subject', body).replace(
      'Content-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: 8bit',
      'Content-Type: multipart/alternative; boundary=bound',
    );
    await expect(
      parseEml(input, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  },
);
it('never persists a pre-cancelled import', async () => {
  const { platform, repository } = emailHarness();
  const project = await platform.create(context(), profile);
  const write = vi.spyOn(repository, 'import');
  const controller = new AbortController();
  controller.abort();
  await expect(
    platform.run({ ...context(), signal: controller.signal }, 'importEmail', {
      projectId: project.id,
      authorized: true,
      eml: eml(),
    }),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  expect(write).not.toHaveBeenCalled();
});
it('rejects stale supplied profiles in the core importer', async () => {
  const { platform, workflow } = emailHarness();
  const project = await platform.create(context(), profile);
  await platform.update(
    context(),
    { projectId: project.id },
    { ...profile, expectedVersion: 1, title: 'Changed' },
  );
  await expect(
    workflow(context(), project, {
      projectId: project.id,
      authorized: true,
      eml: eml(),
    }),
  ).rejects.toMatchObject({ code: 'STALE_PROJECT' });
});
