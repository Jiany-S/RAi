type Line = { prefix: ' ' | '+' | '-'; text: string };

// LF is the diff record separator. A source CR is data, including in CRLF files.
const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const marked = (prefix: Line['prefix'], text: readonly string[]): Line[] =>
  text.map((text) => ({ prefix, text }));

/** Bounded Myers line diff; large rewrites fall back to one replacement region. */
function middle(old: readonly string[], next: readonly string[]): Line[] {
  const v = new Map<number, number>([[1, 0]]);
  const trace: Map<number, number>[] = [];
  for (let d = 0; d <= Math.min(256, old.length + next.length); d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))
          ? (v.get(k + 1) ?? 0)
          : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < old.length && y < next.length && old[x] === next[y]) {
        x++;
        y++;
      }
      v.set(k, x);
      if (x < old.length || y < next.length) continue;
      const result: Line[] = [];
      for (let depth = d; depth >= 0; depth--) {
        const previous = trace[depth]!;
        const diagonal = x - y;
        const previousDiagonal =
          diagonal === -depth ||
          (diagonal !== depth &&
            (previous.get(diagonal - 1) ?? -1) <
              (previous.get(diagonal + 1) ?? -1))
            ? diagonal + 1
            : diagonal - 1;
        const previousX = previous.get(previousDiagonal) ?? 0;
        const previousY = previousX - previousDiagonal;
        while (x > previousX && y > previousY) {
          result.push({ prefix: ' ', text: old[--x]! });
          y--;
        }
        if (!depth) break;
        if (x === previousX) result.push({ prefix: '+', text: next[--y]! });
        else result.push({ prefix: '-', text: old[--x]! });
      }
      return result.reverse();
    }
  }
  return [...marked('-', old), ...marked('+', next)];
}

/** One hunk per changed file, with unchanged lines between edits as context. */
export function fileDiff(
  file: string,
  before: string,
  after: string,
  comments: readonly string[],
): string {
  if (before === after) return '';
  const old = lines(before),
    next = lines(after);
  let prefix = 0,
    suffix = 0;
  while (
    prefix < Math.min(old.length, next.length) &&
    old[prefix] === next[prefix]
  )
    prefix++;
  while (
    suffix < Math.min(old.length, next.length) - prefix &&
    old[old.length - suffix - 1] === next[next.length - suffix - 1]
  )
    suffix++;
  const start = Math.max(0, prefix - 3);
  const contextEnd = Math.min(3, suffix);
  const body = [
    ...marked(' ', old.slice(start, prefix)),
    ...middle(
      old.slice(prefix, old.length - suffix),
      next.slice(prefix, next.length - suffix),
    ),
    ...marked(
      ' ',
      old.slice(old.length - suffix, old.length - suffix + contextEnd),
    ),
  ];
  const oldCount = body.filter((line) => line.prefix !== '+').length;
  const newCount = body.filter((line) => line.prefix !== '-').length;
  const a = JSON.stringify(`a/${file}`),
    b = JSON.stringify(`b/${file}`);
  return (
    comments.map((line) => `# ${line}\n`).join('') +
    `diff --git ${a} ${b}\n--- ${a}\n+++ ${b}\n` +
    `@@ -${oldCount ? start + 1 : start},${oldCount} +${newCount ? start + 1 : start},${newCount} @@\n` +
    body
      .map(
        ({ prefix, text }) =>
          prefix +
          text +
          (text.endsWith('\n') ? '' : '\n\\ No newline at end of file\n'),
      )
      .join('')
  );
}
