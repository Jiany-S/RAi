import type { Draft } from '../references/audit/scan.js';
import { locate } from '../references/latex/index.js';

function fitReadingText(source: string, display: string) {
  return display.length <= source.length
    ? display.padEnd(source.length, '\u200B')
    : source;
}

/** Preserve source offsets so the panel can reuse revision-bound finding spans. */
export function readingSources(draft: Draft): Record<string, string> | null {
  const parsed = locate(draft.sources, draft.root ? { root: draft.root } : {});
  if (!parsed.ok) return null;
  return Object.fromEntries(
    parsed.project.files.map((file) => {
      const text = parsed.project.proseSources[file]!;
      const blank = (value: string) => value.replace(/[^\r\n]/g, ' ');
      const prose = text
        .replace(/^[\s\S]*?\\begin\s*\{document\}/, blank)
        .replace(/\\end\s*\{document\}[\s\S]*$/, blank)
        .replace(
          /^[\t ]*\\(?:maketitle|tableofcontents|printbibliography(?:\[[^\]\r\n]*\])?|bibliography(?:style)?\s*\{[^{}\r\n]*\}|(?:input|include)\s*\{[^{}\r\n]*\})[\t ]*$/gm,
          blank,
        )
        .replace(
          /\\(?:part|chapter|section|subsection|subsubsection|paragraph|emph|textit|textbf)\*?\s*\{([^{}\r\n]*)\}/g,
          (match: string, inner: string) =>
            blank(match.slice(0, match.indexOf('{') + 1)) + inner + ' ',
        )
        .replace(
          /\\(?:begin|end)\s*\{(?:figure\*?|table\*?|subfigure|subtable|abstract|document|quote|quotation|center|itemize|enumerate)\}(?:\[[^\]\r\n]*\])?(?:\{[\d.]+\\(?:textwidth|linewidth)\})?/g,
          blank,
        )
        .replace(/\\(?:centering|hfill|smallskip|medskip|bigskip)\b/g, blank)
        .replace(
          /\\pgfplotstabletypeset\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g,
          blank,
        )
        .replace(/\\item\b/g, (match) => fitReadingText(match, '• '))
        .replace(
          /\\(?:includegraphics|label)(?:\[[^\]\r\n]*\])?\s*\{[^{}\r\n]*\}/g,
          blank,
        )
        .replace(
          /\\(?:caption|footnote)(?:\[[^\]\r\n]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
          (match, content: string) =>
            '\u200B'.repeat(match.length - content.length - 2) +
            '(' +
            content +
            ')',
        )
        .replace(
          /\\(?:texttt|url)\s*\{([^{}\r\n]*)\}/g,
          (match, content: string) =>
            '\u200B'.repeat(match.length - content.length - 1) +
            content +
            '\u200B',
        )
        .replace(
          /\\(?:cite[pt]?|parencite|textcite|autocite)\*?(?:\[[^\]\r\n]*\]){0,2}\s*\{([^{}\r\n]*)\}/g,
          (match, keys: string) => fitReadingText(match, '[' + keys + ']'),
        )
        .replace(/\\(?:ref|eqref|pageref)\s*\{[^{}\r\n]*\}/g, (match) =>
          fitReadingText(match, '[ref.]'),
        )
        .replace(/\\(?:LaTeX|TeX)\b\\?(?:\{\})?/g, (match) =>
          fitReadingText(match, match.startsWith('\\LaTeX') ? 'LaTeX' : 'TeX'),
        )
        .replace(
          /\\(rlnum(?:sci)?)\{([+-]?(?:\d+(?:\.\d*)?|\.\d+))\}\{(\d{1,2})\}/g,
          (match, command: string, value: string, precision: string) => {
            const number = Number(value);
            if (!Number.isFinite(number) || Number(precision) > 20)
              return fitReadingText(match, value);
            const display =
              command === 'rlnumsci'
                ? number.toExponential(Number(precision))
                : number.toFixed(Number(precision));
            return fitReadingText(match, display);
          },
        )
        .replace(
          /\\(?:rlgetvalue|rlgetvariable|rlgetnum|rlgetnumsci)(?:\{[^{}\r\n]*\})+/g,
          (match) => fitReadingText(match, '[data value]'),
        )
        .replace(/\\([%&#_$])|~/g, (match, escaped: string | undefined) =>
          fitReadingText(match, escaped ?? ' '),
        );
      return [file, prose];
    }),
  );
}
