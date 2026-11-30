import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  assertionDigest,
  assertionUtf16Boundary,
} from './assertion-review-preflight.js';

export const assertionParagraphBridgeVersion =
  'assertion-dataset-to-latex-bridge@1';

/**
 * Explicit experiment representation bridge, never a repair of an old paragraph.
 * The unchanged dataset container remains the review target. Only previously
 * unescaped percent signs acquire a LaTeX escape; every UTF-16 boundary is mapped.
 * Both compared arms must receive the SAME original and bridge/source-map pins.
 */
export function bridgeAssertionDatasetParagraph(original: string) {
  if (
    !original ||
    original.includes('\0') ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
      original,
    )
  )
    throw new Error('ASSERTION_BRIDGE_INPUT_INVALID');
  const prefix = '\\begin{document}\n';
  let text = prefix;
  const boundaries = [prefix.length];
  const insertedEscapes: { originalOffset: number; nativeOffset: number }[] =
    [];
  for (let index = 0; index < original.length; index++) {
    if (original[index] === '%') {
      let slashes = 0;
      for (
        let previous = index - 1;
        previous >= 0 && original[previous] === '\\';
        previous--
      )
        slashes++;
      if (slashes % 2 === 0) {
        insertedEscapes.push({
          originalOffset: index,
          nativeOffset: text.length,
        });
        text += '\\';
      }
    }
    text += original[index];
    boundaries.push(text.length);
  }
  text += '\n\\end{document}';
  const draft = {
    root: 'selected-excerpt.tex',
    sources: { 'selected-excerpt.tex': text },
  };
  const native = prepareCitationParagraphs(draft);
  if (native.paragraphs.length !== 1 || native.totalParagraphs !== 1)
    throw new Error('ASSERTION_BRIDGE_REQUIRES_ONE_PARAGRAPH');
  const sourceMap = {
    version: assertionParagraphBridgeVersion,
    originalSha256: assertionDigest(original),
    nativeFileSha256: assertionDigest(text),
    offsetUnit: 'UTF-16-code-units',
    originalLength: original.length,
    nativeFile: 'selected-excerpt.tex',
    boundaryMap: boundaries,
    insertedEscapes,
    originalWhitespaceAndDuplicatesPreserved: true,
    transformation:
      'prepend LaTeX document wrapper; escape only unescaped percent; append wrapper; native paragraph trimming/masking remains explicit',
  };
  function toNative(start: number, end: number) {
    if (
      !assertionUtf16Boundary(original, start) ||
      !assertionUtf16Boundary(original, end) ||
      end <= start
    )
      throw new Error('ASSERTION_BRIDGE_SPAN_INVALID');
    const mappedStart = boundaries[start]!;
    const mappedEnd = boundaries[end]!;
    return {
      start: mappedStart,
      end: mappedEnd,
      text: text.slice(mappedStart, mappedEnd),
    };
  }
  function toOriginal(start: number, end: number) {
    if (
      !assertionUtf16Boundary(text, start) ||
      !assertionUtf16Boundary(text, end) ||
      end <= start
    )
      throw new Error('ASSERTION_BRIDGE_SPAN_INVALID');
    const originalStart = boundaries.indexOf(start);
    const originalEnd = boundaries.indexOf(end);
    if (
      originalStart < 0 ||
      originalEnd <= originalStart ||
      !assertionUtf16Boundary(original, originalStart) ||
      !assertionUtf16Boundary(original, originalEnd)
    )
      throw new Error('ASSERTION_BRIDGE_SPAN_INVALID');
    return {
      start: originalStart,
      end: originalEnd,
      text: original.slice(originalStart, originalEnd),
    };
  }
  return {
    original,
    draft,
    paragraph: native.paragraphs[0]!,
    revision: native.revision,
    sourceMap,
    sourceMapSha256: assertionDigest(JSON.stringify(sourceMap)),
    toNative,
    toOriginal,
  };
}
