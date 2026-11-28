import { createHash } from 'node:crypto';

export const genericCitationReviewInstruction = {
  version: 'generic@2',
  text: [
    'Review the manuscript paragraph by paragraph for claims that need citations and for existing citations that point to the wrong work or do not support the claim as written.',
    'Read enough surrounding text to recognize nearby attribution, common knowledge in the field, and the authors’ own results. Avoid flagging these without a specific reason.',
    'Use the available tools to find candidate sources and check the cited work, its version, and the material you can inspect. Distinguish contradictory evidence from insufficient or unavailable evidence. Leave uncertain cases unresolved and explain why.',
    'For supported corrections, identify the claim and propose a specific citation, replacement, or wording change. Use the available citation preview when applicable. Record the paragraphs you assessed and summarize any remaining issues or unreviewed portions.',
  ].join(' '),
} as const;

const digest = (text: string) =>
  createHash('sha256').update(text).digest('hex');

/** Split table cells without changing escaped pipes or inline code contents. */
function cells(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return;
  const result: string[] = [];
  let cell = '',
    codeTicks = 0;
  const content = trimmed.slice(1, -1);
  for (let i = 0; i < content.length; i++) {
    const char = content[i]!;
    if (char === '\\' && !codeTicks && i + 1 < content.length) {
      cell += char + content[++i];
    } else if (char === '`') {
      let length = 1;
      while (content[i + length] === '`') length++;
      cell += '`'.repeat(length);
      if (!codeTicks) codeTicks = length;
      else if (codeTicks === length) codeTicks = 0;
      i += length - 1;
    } else if (char === '|' && !codeTicks) {
      result.push(cell.trim());
      cell = '';
    } else cell += char;
  }
  result.push(cell.trim());
  return result;
}

/** API text only: normalize line endings and remove verified Markdown table presentation. */
function compactTables(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'),
    output: string[] = [];
  let fence: { char: string; length: number } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!,
      marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      output.push(line);
      if (
        marker &&
        marker[1]![0] === fence.char &&
        marker[1]!.length >= fence.length &&
        !marker[2]!.trim()
      )
        fence = undefined;
      continue;
    }
    if (marker) {
      fence = { char: marker[1]![0]!, length: marker[1]!.length };
      output.push(line);
      continue;
    }
    // Compact only unindented tables. Indented content may be literal code
    // inside a list/container even when fewer than four spaces precede it.
    if (/^[ \t]/u.test(line)) {
      output.push(line);
      continue;
    }
    const header = cells(line),
      separatorLine = lines[i + 1] ?? '',
      separator = /^[ \t]/u.test(separatorLine)
        ? undefined
        : cells(separatorLine);
    if (
      !header ||
      header.length < 2 ||
      separator?.length !== header.length ||
      !separator.every((cell) => /^:?-{3,}:?$/.test(cell))
    ) {
      output.push(line);
      continue;
    }
    const prefix = /^\s*/.exec(line)![0];
    output.push(prefix + header.join('|'));
    i++;
    while (i + 1 < lines.length) {
      if (/^[ \t]/u.test(lines[i + 1]!)) break;
      const row = cells(lines[i + 1]!);
      if (!row || row.length !== header.length) break;
      output.push(/^\s*/.exec(lines[++i]!)![0] + row.join('|'));
    }
  }
  return output.join('\n');
}

/**
 * Canonical API instruction composition, distinct from literal host Markdown
 * loading. All substantive wording, ordering and code are retained. Only line
 * endings, table-cell padding, border pipes and table separator rows are normalized.
 * Pin the returned version/hash as the effective instruction, not the raw-file
 * hash. Source hashes/byte counts separately retain exact input provenance.
 * At repository 430a436 the 12,314-byte LF bundle composes to 11,232 bytes
 * (SHA-256 fb08c9c6b3cba16a6b8d9425b5b422ee3ad4729bde7f65960ae8b4487d8781a0).
 * This is presentation compaction, not a guarantee that arbitrary reports fit:
 * the controller still rejects an overlarge latest result without truncation.
 */
export function composeCitationReviewInstruction(parts: {
  skill: string;
  policy: string;
  tools: string;
}) {
  const inputs = [
    ['SKILL.md', parts.skill],
    ['references/policy.md', parts.policy],
    ['references/tools.md', parts.tools],
  ] as const;
  const text = inputs.map(([, value]) => compactTables(value)).join('\n\n');
  const sha256 = digest(text);
  return {
    composition: 'citation-review-instruction@1' as const,
    version: 'review-citations-api@1:' + sha256,
    text,
    sha256,
    bytes: Buffer.byteLength(text),
    sourceBundleSha256: digest(inputs.map(([, value]) => value).join('\n\n')),
    sourceBytes: inputs.reduce(
      (sum, [, value]) => sum + Buffer.byteLength(value),
      4,
    ),
    sources: inputs.map(([name, value]) => ({
      name,
      sha256: digest(value),
      bytes: Buffer.byteLength(value),
    })),
  };
}
