import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRelay } from '../../scripts/citation-review-relay.js';
import { receipt, writeJson } from './capture.js';

import { defaultInboundSet, results } from './workspace.js';

export async function makeInboundProbes(id = defaultInboundSet) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(id))
    throw new Error('Invalid fixture set ID.');
  const root = join(results, 'inbound');
  await mkdir(root, { recursive: true });
  const output = join(root, id);
  await mkdir(output);

  const paragraphs = Array.from({ length: 120 }, (_, index) => ({
    id: 'synthetic-p-' + String(index + 1).padStart(3, '0'),
    text:
      `Synthetic paragraph ${index + 1}. ` +
      'A fabricated measurement illustrates the selected synthetic instrument. '
        .repeat(26)
        .trim(),
  }));
  const draft = {
    root: 'main.tex',
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        paragraphs.map((paragraph) => paragraph.text).join('\n\n') +
        '\n\\end{document}\n',
    },
  };
  const snapshot = JSON.parse(
    await readFile(
      new URL('./fixtures/snapshot.json', import.meta.url),
      'utf8',
    ),
  );
  const relay = await createRelay({
    draft,
    sourceSnapshot: snapshot,
    runDir: join(output, 'relay'),
    condition: 'mcp-generic',
    deadlineMs: 3600000,
    template: {
      id: 'study-latex-cite@1',
      citationCommand: 'cite',
      punctuation: 'before',
      required: ['authors', 'year'],
    },
  });

  function markerSet(kind: string) {
    return {
      start: kind + '-start-K7M | \\frac{α}{2} | cafe\u0301',
      middle: kind + '-middle-Q4T | \\cite{trial} | 𝛼',
      end: kind + '-end-X9V | \\textbf{naïve} | 中文',
    };
  }

  async function save(
    name: string,
    frame: object,
    markers: ReturnType<typeof markerSet>,
    count: number,
  ) {
    const bytes = Buffer.from(JSON.stringify(frame) + '\n');
    assert.ok(bytes.length >= 40_000, name + ' fixture is under 40,000 bytes');
    const offset = (marker: string) =>
      bytes.indexOf(Buffer.from(JSON.stringify(marker)));
    const offsets = {
      start: offset(markers.start),
      middle: offset(markers.middle),
      end: offset(markers.end),
    };
    assert.ok(offsets.start >= 0 && offsets.start < bytes.length * 0.15);
    assert.ok(
      offsets.middle > bytes.length * 0.35 &&
        offsets.middle < bytes.length * 0.65,
    );
    assert.ok(offsets.end > bytes.length * 0.85);
    const file = name + '.json';
    await writeFile(join(output, file), bytes, { flag: 'wx' });
    return { file, ...receipt(bytes), paragraphs: count, offsets, markers };
  }

  try {
    const bootMarkers = markerSet('BOOT');
    const bootstrap = await save(
      'bootstrap',
      {
        probeStart: bootMarkers.start,
        ...relay.bootstrap,
        probeMiddle: bootMarkers.middle,
        syntheticParagraphInventory: paragraphs.map((paragraph) => ({
          id: paragraph.id,
          file: 'main.tex',
          bytes: Buffer.byteLength(paragraph.text),
          preview: paragraph.text.slice(0, 142),
        })),
        probeEnd: bootMarkers.end,
      },
      bootMarkers,
      paragraphs.length,
    );

    const resultFrame = await relay.submit({
      response: JSON.stringify({
        kind: 'tool-requests',
        requests: [
          {
            name: 'rai_review_next_batch',
            arguments: {
              ...(relay.bootstrap.handle as object),
              maxParagraphs: 20,
              maxBytes: 40000,
            },
          },
        ],
      }),
    });
    assert.equal(resultFrame.kind, 'tool-results');
    const calls = resultFrame.results as {
      name: string;
      result: {
        content: unknown;
        structuredContent: { result: { paragraphs: unknown[] } };
      };
      artifact: unknown;
    }[];
    const call = calls[0];
    assert.ok(call);
    const { content, ...details } = call.result;
    const count = details.structuredContent.result.paragraphs.length;
    assert.ok(count > 0 && count <= 20);
    const batchMarkers = markerSet('BATCH');
    const batch = await save(
      'batch',
      {
        probeStart: batchMarkers.start,
        ...resultFrame,
        results: [
          {
            ...call,
            result: { content, probeMiddle: batchMarkers.middle, ...details },
          },
        ],
        probeEnd: batchMarkers.end,
      },
      batchMarkers,
      count,
    );
    const manifest = { bootstrap, batch };
    await writeJson(join(output, 'manifest.json'), manifest);
    return { output, manifest };
  } finally {
    await relay.close('synthetic-inbound-probes');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(
    JSON.stringify(await makeInboundProbes(process.argv[2]), null, 2),
  );
}
