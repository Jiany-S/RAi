import { expect, it } from 'vitest';
import { parseDraftOutput } from '../../src/workflows/academic-inbox/model.js';

const fence = '```';
const json = '{"body":"Thanks for writing."}';

it.each([
  ['a json-tagged fence', `${fence}json\n${json}\n${fence}`],
  ['an untagged fence', `${fence}\n${json}\n${fence}`],
  [
    'a fence with surrounding whitespace',
    `\n  ${fence}json\n${json}\n${fence}  \n\n`,
  ],
  ['a fence with CRLF line endings', `${fence}json\r\n${json}\r\n${fence}`],
  [
    'pretty-printed JSON inside the fence',
    `${fence}json\n{\n  "body": "Thanks for writing."\n}\n${fence}`,
  ],
])('accepts %s', (_name, raw) => {
  expect(parseDraftOutput(raw)).toEqual({ body: 'Thanks for writing.' });
});

it('still accepts bare JSON', () => {
  expect(parseDraftOutput(json)).toEqual({ body: 'Thanks for writing.' });
});

it.each([
  [
    'text before the fence',
    `Here is the reply:\n${fence}json\n${json}\n${fence}`,
  ],
  ['text after the fence', `${fence}json\n${json}\n${fence}\nHope that helps!`],
  [
    'two fences',
    `${fence}json\n${json}\n${fence}\n${fence}json\n${json}\n${fence}`,
  ],
  [
    'two fences with prose between',
    `${fence}json\n${json}\n${fence}\nor\n${fence}json\n${json}\n${fence}`,
  ],
  ['an unclosed fence', `${fence}json\n${json}`],
  ['a fence closed only on the same line', `${fence}json ${json} ${fence}`],
  ['a different language tag', `${fence}python\n${json}\n${fence}`],
  ['an empty fence', `${fence}json\n\n${fence}`],
  ['non-JSON inside the fence', `${fence}json\nnot json\n${fence}`],
])('rejects %s', (_name, raw) => {
  expect(() => parseDraftOutput(raw)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});

it('applies the same strict schema inside a fence', () => {
  for (const body of [
    '{"body":"ok","send":true}',
    '{"body":"ok","to":"x@y.com"}',
    '{"body":""}',
    JSON.stringify({ body: 'x'.repeat(8001) }),
    '["x"]',
  ])
    expect(() =>
      parseDraftOutput(`${fence}json\n${body}\n${fence}`),
    ).toThrowError(expect.objectContaining({ code: 'OUTPUT_INVALID' }));
});

it('does not let a fence smuggle a second JSON document', () => {
  const raw = `${fence}json\n${json}\n${json}\n${fence}`;
  expect(() => parseDraftOutput(raw)).toThrowError(
    expect.objectContaining({ code: 'OUTPUT_INVALID' }),
  );
});
