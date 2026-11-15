// Semantic field value <-> BibTeX value expression (RC-04).
// The gold manifest stores field contents, for example `Long Short-Term Memory`.
// The parser's setField takes an expression, for example `{Long Short-Term Memory}`.

export type ValueStyle = 'brace' | 'quote' | 'number' | 'concat';
export interface DecodedValue {
  value: string;
  style: ValueStyle;
}

function splitConcat(expression: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < expression.length; i++) {
    const c = expression[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '"' && depth === 0) quoted = !quoted;
    else if (c === '#' && depth === 0 && !quoted) {
      parts.push(expression.slice(start, i));
      start = i + 1;
    }
    if (depth < 0) return null;
  }
  if (depth !== 0 || quoted) return null;
  parts.push(expression.slice(start));
  return parts.map((part) => part.trim());
}

function decodePart(part: string): DecodedValue | null {
  if (part.length >= 2 && part.startsWith('{') && part.endsWith('}'))
    return { value: part.slice(1, -1), style: 'brace' };
  if (part.length >= 2 && part.startsWith('"') && part.endsWith('"'))
    return { value: part.slice(1, -1), style: 'quote' };
  if (/^\d+$/.test(part)) return { value: part, style: 'number' };
  // A bare name is an @string macro. Its text is not in the expression.
  return null;
}

/** Field contents, or null when the expression uses a macro or is malformed. */
export function decodeValue(expression: string): DecodedValue | null {
  const parts = splitConcat(expression.trim());
  if (!parts) return null;
  const decoded = parts.map(decodePart);
  if (decoded.some((part) => part === null)) return null;
  if (decoded.length === 1) return decoded[0]!;
  return {
    value: decoded.map((part) => part!.value).join(''),
    style: 'concat',
  };
}

export function bracesBalanced(value: string) {
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

function hasBareQuote(value: string) {
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '"' && depth === 0) return true;
  }
  return false;
}

/**
 * Expression for a value. `style` asks for the delimiters of an existing
 * expression, so a repair can reproduce the original bytes. Braces are the
 * fallback whenever the requested style cannot hold the value.
 */
export function encodeValue(value: string, style: ValueStyle = 'brace') {
  if (!bracesBalanced(value)) throw new Error('BIB_VALUE_UNBALANCED');
  if (style === 'number' && /^\d+$/.test(value)) return value;
  if (style === 'quote' && !hasBareQuote(value)) return `"${value}"`;
  return `{${value}}`;
}
