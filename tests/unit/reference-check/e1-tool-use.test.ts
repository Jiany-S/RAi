import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  converse,
  GenerationLedger,
  readEntryText,
} from '../../../evals/benchmarks/reference-check/e1-bedrock.js';

const titleOnly = { abstract: false, keywords: false };
const title = 'Hierarchical transport estimates for porous materials';
const tool = (input: unknown) => ({
  toolUse: { name: 'submit_entry_text', input },
});
const response = (...content: unknown[]) => ({
  output: { message: { content } },
});

describe('Converse entry-text tool', () => {
  it('forces the tool and reads a valid response using template fields', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'reference-check-tool-'));
    try {
      const ledger = await GenerationLedger.open(
        join(directory, 'ledger.json'),
      );
      const fields = { abstract: true, keywords: false };
      const input = {
        title,
        abstract: 'We estimate transport in porous media.',
      };
      const attempt = await converse(
        {
          token: 'fixture-key',
          model: 'fixture',
          region: 'test-region',
          inputPrice: 1,
          outputPrice: 1,
        },
        ledger,
        'test-entry',
        'Write a title.',
        'Citing context',
        100,
        fields,
        async (_url, initial) => {
          const body = JSON.parse(String(initial?.body));
          expect(body.toolConfig).toMatchObject({
            tools: [
              {
                toolSpec: {
                  name: 'submit_entry_text',
                  inputSchema: {
                    json: {
                      type: 'object',
                      properties: {
                        title: { type: 'string' },
                        abstract: { type: 'string' },
                      },
                      required: ['title', 'abstract'],
                      additionalProperties: false,
                    },
                  },
                },
              },
            ],
            toolChoice: { tool: { name: 'submit_entry_text' } },
          });
          expect(
            Object.keys(
              body.toolConfig.tools[0].toolSpec.inputSchema.json.properties,
            ),
          ).toEqual(['title', 'abstract']);
          return Response.json(response(tool(input)));
        },
      );
      expect(readEntryText(attempt.response, fields)).toEqual(input);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ['missing toolUse', [{ text: JSON.stringify({ title }) }]],
    ['extra field', [tool({ title, keywords: 'transport' })]],
    ['wrong type', [tool({ title: 17 })]],
    ['two toolUse blocks', [tool({ title }), tool({ title })]],
    ['wrong tool', [{ toolUse: { name: 'other', input: { title } } }]],
  ])('rejects %s', (_label, blocks) => {
    expect(
      readEntryText(JSON.stringify(response(...blocks)), titleOnly),
    ).toBeUndefined();
  });

  it('rejects a token-limit stop even with one otherwise valid tool block', () => {
    const capped = { ...response(tool({ title })), stopReason: 'max_tokens' };
    expect(readEntryText(JSON.stringify(capped), titleOnly)).toBeUndefined();
  });
});
