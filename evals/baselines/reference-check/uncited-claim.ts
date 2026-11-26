import type { Project } from '../../../src/references/latex/index.js';
import type { Additions } from '../../benchmarks/reference-check/additions/schema.js';
import {
  commands,
  readCommand,
} from '../../benchmarks/reference-check/blind/tex.js';

const CUE =
  /\b(?:has been shown|prior work|state[- ]of[- ]the[- ]art|datasets?|methods?)\b/i;
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const CITATION = '\uFFFC';

export function uncitedClaim(
  project: Project,
  candidates: Additions['paperWide'],
): Additions['gaps'] {
  const gaps: Additions['gaps'] = [];
  const suggestions = candidates
    .slice(0, 5)
    .map((work) => ({ ...work, evidence: [] }));
  for (const file of project.files) {
    const source = project.sources[file]!;
    const headings = [...commands(source)].filter(
      ({ name }) => name === 'section' || name === 'chapter',
    );
    const citations = project.citations.filter(
      (citation) => citation.file === file && citation.inText,
    );
    for (const [i, heading] of headings.entries()) {
      const command = readCommand(source, heading.at);
      const title = command.args.find(({ kind }) => kind === 'required');
      if (
        !title ||
        !/^(?:introduction|related[ -]work(?:s)?)$/i.test(
          source.slice(title.start + 1, title.end - 1).trim(),
        )
      )
        continue;
      const next = headings[i + 1]?.at ?? source.length;
      // Mask command spans to keep punctuation inside citations out of sentence
      // segmentation. Offsets remain aligned with the original source.
      const section = source.slice(command.end, next);
      const masked = section.split('');
      for (const { commandSpan } of citations) {
        if (commandSpan.start < command.end || commandSpan.end > next) continue;
        masked.fill(
          CITATION,
          commandSpan.start - command.end,
          commandSpan.end - command.end,
        );
      }
      for (const { segment, index } of segmenter.segment(masked.join(''))) {
        if (segment.includes(CITATION) || !CUE.test(segment)) continue;
        const claim = segment.trim();
        if (!claim) continue;
        const start = command.end + index + segment.indexOf(claim);
        const before = source.slice(0, start);
        const line = before.split('\n').length;
        const column = start - before.lastIndexOf('\n');
        gaps.push({
          location: { file, line, column },
          claimSpan: claim,
          suggestions,
          insertion: null,
        });
      }
    }
  }
  return gaps.slice(0, 2000);
}
